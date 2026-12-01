'use strict';
/* Find a Tender dry-run refresh: pure comparison logic. No network, file or DOM access here.
 *
 * Input:  the existing forecast file ({updated, source, items}) and a list of normalised
 *         Find a Tender procurements (one per OCID, built from OCDS records/releases).
 * Output: a candidate forecast (a copy, never the original object) and a change report.
 *
 * Matching is on official identifiers only: the procurement ID (OCID, ocds-h6vhtk-xxxxxx),
 * Find a Tender notice IDs (NNNNNN-YYYY) and, inside a procurement, lot IDs and award IDs.
 * Title similarity is only ever used to raise a review flag. It never merges or updates a row.
 */

const FTS_BASE = 'https://www.find-tender.service.gov.uk';
const OCID_RE = /^ocds-[a-z0-9]+-[a-z0-9]+$/i;
const NOTICE_RE = /^\d{6}-\d{4}$/;
const KIND_RANK = {pipeline: 0, engagement: 0, tender: 1, expiry: 2};

// Fields the refresh may change on an existing row. Everything else (relevance, reason, accom_type,
// mack_named, links, BiP links, extension text, values from other sources) is left exactly as it is.
const UPDATABLE = ['kind', 'notice_type', 'published', 'deadline', 'start', 'end'];

// Discovery filter for new notices: accommodation-related CPV codes or wording.
const CPV_PREFIXES = ['98341', '85311', '70333', '85312', '55250', '55270', '55100', '70130', '70310'];
const KEYWORDS = /\b(accommodation|housing|homeless\w*|supported living|asylum|refuge|hostel|temporary accommodation|leased homes?|dwellings?)\b/i;
const EXCLUDE = /\b(office accommodation|student accommodation|accommodation works|school accommodation|modular classroom)\b/i;

// ITL/NUTS codes to forecast region codes. Anything else is left for review.
const REGION_BY_ITL = [
  ['UKD3', 'GM'], ['TLD3', 'GM'], ['UKD7', 'LIV'], ['TLD7', 'LIV'], ['UKD6', 'CHS'], ['TLD6', 'CHS'],
  ['UKG3', 'BIR'], ['TLG3', 'BIR'], ['UKK1', 'BRS'], ['TLK1', 'BRS'], ['UKK13', 'GLOS'], ['TLK13', 'GLOS'],
  ['UKM75', 'EDI'], ['TLM75', 'EDI'], ['UKM82', 'GLA'], ['TLM82', 'GLA'], ['UK', 'National'], ['TL', 'National']
];

const isoDay = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const clone = (v) => JSON.parse(JSON.stringify(v));
const norm = (t) => String(t || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const procurementUrl = (ocid) => FTS_BASE + '/procurement/' + ocid;
const noticeUrl = (id) => FTS_BASE + '/Notice/' + id;

/* ---------- Normalising Find a Tender OCDS data ---------- */

function noticeTypeOf(release) {
  const hinted = [release.noticeType, ...((release.tender && release.tender.documents) || []).map((d) => d && d.noticeType),
    ...((release.planning && release.planning.documents) || []).map((d) => d && d.noticeType)].find((v) => typeof v === 'string' && /^(UK\d+|F\d+)/i.test(v));
  const tags = (release.tag || []).map(String);
  const status = release.tender && release.tender.status;
  if (hinted) {
    const code = hinted.toUpperCase().match(/^(UK\d+|F\d+)/)[1];
    if (code === 'UK12') return {code: 'CANCELLED', label: 'UK12 Procurement termination'};
    return {code, label: ({UK1: 'UK1 Pipeline', UK2: 'UK2 Preliminary market engagement', UK3: 'UK3 Planned procurement', UK4: 'UK4 Tender', UK5: 'UK5 Transparency notice', UK6: 'Contract award', UK7: 'Contract award', UK11: 'UK11 Contract termination', F02: 'F02 Contract notice', F21: 'F21 Contract notice', F03: 'Contract award', F25: 'Contract award'})[code] || code + ' notice'};
  }
  if (tags.includes('tenderCancellation') || status === 'cancelled' || status === 'withdrawn') return {code: 'CANCELLED', label: 'Procurement cancelled or withdrawn'};
  if (tags.some((t) => /^(award|awardUpdate|contract|contractUpdate|contractAmendment)$/.test(t))) return {code: 'AWARD', label: 'Contract award'};
  if (tags.some((t) => /^(tender|tenderUpdate|tenderAmendment)$/.test(t))) return {code: 'TENDER', label: 'Tender notice'};
  if (tags.some((t) => /^(planning|planningUpdate)$/.test(t))) return {code: 'PLANNING', label: 'Early notice (type not stated)'};
  return {code: 'UNKNOWN', label: 'Notice type not stated'};
}

function kindOf(code) {
  if (code === 'UK1') return 'pipeline';
  if (code === 'UK2' || code === 'UK3' || code === 'PLANNING') return 'engagement';
  if (code === 'UK4' || code === 'TENDER' || /^F(02|05|21|22|23|24)$/.test(code)) return 'tender';
  if (code === 'UK6' || code === 'UK7' || code === 'AWARD' || /^F(03|06|25)$/.test(code)) return 'expiry';
  return null;
}

function regionOf(release) {
  const codes = [];
  for (const p of release.parties || []) {
    if ((p.roles || []).includes('buyer') && p.address && p.address.region) codes.push(String(p.address.region).toUpperCase());
  }
  for (const it of (release.tender && release.tender.items) || []) {
    for (const a of it.deliveryAddresses || []) if (a.region) codes.push(String(a.region).toUpperCase());
  }
  for (const code of codes) {
    const hit = REGION_BY_ITL.find(([prefix]) => code.startsWith(prefix) && (prefix.length > 2 || code.length <= 3));
    if (hit) return hit[1];
  }
  return null;
}

function cpvsOf(release) {
  const t = release.tender || {};
  const list = [t.classification, ...(t.additionalClassifications || []), ...((t.items || []).flatMap((i) => [i.classification, ...(i.additionalClassifications || [])]))];
  return [...new Set(list.filter((c) => c && c.id).map((c) => String(c.id)))];
}

/* Build one procurement summary from all releases under an OCID. Returns {procurement, problems}.
 * problems are data gaps that make this OCID's data incomplete (not just "nothing changed"). */
function normaliseRecord(record) {
  const problems = [];
  const ocid = record && record.ocid;
  if (!ocid || !OCID_RE.test(ocid)) return {procurement: null, problems: ['Record has no valid OCID']};
  let releases = Array.isArray(record.releases) ? record.releases.filter((r) => r && typeof r === 'object' && r.tag) : [];
  if (!releases.length && record.compiledRelease) releases = [record.compiledRelease];
  if (!releases.length) return {procurement: null, problems: [ocid + ': record returned no notices']};
  releases = releases.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const notices = releases.map((r) => ({id: NOTICE_RE.test(String(r.id || '')) ? String(r.id) : null, date: isoDay(r.date), type: noticeTypeOf(r)}));
  const latest = releases[releases.length - 1];
  // The stage comes from the latest notice that sets one (pipeline, engagement, tender, award, cancellation).
  // Later change, payment or performance notices (e.g. UK8-UK10) do not move the stage.
  const stageRelease = [...releases].reverse().find((r) => { const t = noticeTypeOf(r); return kindOf(t.code) || t.code === 'CANCELLED'; }) || latest;
  const latestType = noticeTypeOf(stageRelease);
  const terminated = releases.some((r) => noticeTypeOf(r).code === 'UK11');
  const lastTender = [...releases].reverse().find((r) => r.tender && (r.tender.title || r.tender.tenderPeriod || r.tender.lots)) || {};
  const tender = lastTender.tender || {};
  const buyerParty = (latest.parties || []).find((p) => (p.roles || []).includes('buyer'));
  const buyer = (latest.buyer && latest.buyer.name) || (buyerParty && buyerParty.name) || (lastTender.buyer && lastTender.buyer.name) || null;

  // Awards and contracts keyed by their own IDs; the latest release for an ID wins. Distinct awards stay distinct.
  const awards = new Map();
  for (const r of releases) {
    for (const a of r.awards || []) {
      if (!a || a.id == null) { problems.push(ocid + ': an award has no ID'); continue; }
      const contract = (r.contracts || []).find((c) => String(c.awardID) === String(a.id));
      const period = (contract && contract.period) || a.contractPeriod || {};
      awards.set(String(a.id), {
        award_id: String(a.id),
        lot_ids: (a.relatedLots || []).map(String),
        status: a.status || null,
        suppliers: (a.suppliers || []).map((s) => s && s.name).filter(Boolean),
        start: isoDay(period.startDate),
        end: isoDay(period.endDate),
        max_extent: isoDay(period.maxExtentDate),
        value_gbp: (contract && contract.value && contract.value.amount) ?? (a.value && a.value.amount) ?? null,
        notice_id: NOTICE_RE.test(String(r.id || '')) ? String(r.id) : null
      });
    }
  }
  const lots = (tender.lots || []).map((l) => ({
    lot_id: String(l.id),
    title: l.title || null,
    status: l.status || null,
    start: isoDay(l.contractPeriod && l.contractPeriod.startDate),
    end: isoDay(l.contractPeriod && l.contractPeriod.endDate),
    value_gbp: (l.value && l.value.amount) ?? null
  }));

  const title = tender.title || latest.title || null;
  if (!title) problems.push(ocid + ': no title in any notice');
  if (!buyer) problems.push(ocid + ': no buyer name in the latest notice');
  if (!latest.date) problems.push(ocid + ': latest notice has no publication date');

  const procurement = {
    ocid,
    title,
    description: tender.description || '',
    buyer,
    region: regionOf(latest) || regionOf(lastTender),
    cpvs: cpvsOf(lastTender),
    notice_type: latestType.label,
    notice_code: latestType.code,
    kind: kindOf(latestType.code),
    tender_status: tender.status || null,
    terminated,
    published: isoDay(latest.date),
    deadline: isoDay(tender.tenderPeriod && tender.tenderPeriod.endDate),
    start: isoDay(tender.contractPeriod && tender.contractPeriod.startDate),
    end: isoDay(tender.contractPeriod && tender.contractPeriod.endDate),
    value_gbp: (tender.value && tender.value.amount) ?? null,
    framework: !!(tender.techniques && tender.techniques.hasFrameworkAgreement),
    lots,
    awards: [...awards.values()],
    notices
  };
  return {procurement, problems};
}

function isAccommodation(p) {
  const text = (p.title || '') + ' ' + (p.description || '');
  if (EXCLUDE.test(text)) return false;
  return p.cpvs.some((c) => CPV_PREFIXES.some((x) => c.startsWith(x))) || KEYWORDS.test(text);
}

/* ---------- Indexing the existing forecast ---------- */

function refsOf(row) {
  const ocids = new Set();
  const notices = new Set();
  if (row.ocid && OCID_RE.test(row.ocid)) ocids.add(row.ocid.toLowerCase());
  if (row.fts && NOTICE_RE.test(row.fts)) notices.add(row.fts);
  for (const s of row.sources || []) {
    const url = String(s.url || '');
    let m = url.match(/find-tender\.service\.gov\.uk\/procurement\/(ocds-[a-z0-9]+-[a-z0-9]+)/i);
    if (m) ocids.add(m[1].toLowerCase());
    m = url.match(/find-tender\.service\.gov\.uk\/Notice\/(\d{6}-\d{4})/i);
    if (m) notices.add(m[1]);
  }
  return {ocids: [...ocids], notices: [...notices]};
}

function indexForecast(items) {
  const byOcid = new Map();
  const byNotice = new Map();
  const push = (map, key, row) => { if (!map.has(key)) map.set(key, []); if (!map.get(key).includes(row)) map.get(key).push(row); };
  for (const row of items) {
    const r = refsOf(row);
    r.ocids.forEach((k) => push(byOcid, k, row));
    r.notices.forEach((k) => push(byNotice, k, row));
  }
  return {byOcid, byNotice};
}

function allUrls(row) {
  return [row.bip_url, ...(row.bip_urls || []), row.source_url, ...((row.sources || []).map((s) => s.url))].filter(Boolean);
}

/* ---------- Comparing ---------- */

function signalLabel(kind, deadline, today) {
  if (kind === 'tender') return deadline && deadline < today ? 'Closed tender' : (deadline ? 'Open tender' : 'Tender (deadline not published)');
  if (kind === 'pipeline' || kind === 'engagement') return 'Early notice';
  if (kind === 'expiry') return 'Estimated renewal (from contract end, not a confirmed re-tender)';
  return 'Not classified';
}

function differentEnds(p) {
  const ends = new Set([...p.awards.map((a) => a.end), ...p.lots.map((l) => l.end)].filter(Boolean));
  return ends.size > 1;
}

function proposedFields(p, row) {
  const out = {};
  if (!p.kind) return out;
  out.kind = p.kind;
  // Keep the forecast's own wording when it already names the same notice code (e.g. "F21 Contract notice").
  out.notice_type = row && row.kind === p.kind && /^(UK\d+|F\d+)$/.test(p.notice_code) && String(row.notice_type || '').startsWith(p.notice_code + ' ') ? row.notice_type : p.notice_type;
  out.published = p.published;
  if (p.kind === 'tender') {
    if (p.deadline) out.deadline = p.deadline;
    if (p.start) out.start = p.start;
    if (p.end) out.end = p.end;
  } else if (p.kind === 'expiry') {
    out.deadline = null;
    // Lots or awards with different end dates are not collapsed into one row-level date.
    if (!differentEnds(p)) {
      const a = p.awards.find((x) => x.end || x.start) || {};
      if (a.start || p.start) out.start = a.start || p.start;
      if (a.end || p.end) out.end = a.end || p.end;
    }
  } else {
    if (p.start) out.start = p.start;
    if (p.end) out.end = p.end;
  }
  // Never blank an existing value because the source omitted it.
  for (const k of Object.keys(out)) if ((out[k] == null || out[k] === '') && row && row[k] != null && k !== 'deadline') delete out[k];
  return out;
}

function lotDetail(p) {
  if (p.lots.length < 2 && p.awards.length < 2) return null;
  return {
    lots: p.lots,
    awards: p.awards.map((a) => ({award_id: a.award_id, lot_ids: a.lot_ids, status: a.status, suppliers: a.suppliers, start: a.start, end: a.end, notice_id: a.notice_id}))
  };
}

function appendSources(row, p) {
  const have = new Set((row.sources || []).map((s) => s.url));
  const added = [];
  const add = (src) => { if (!have.has(src.url)) { row.sources.push(src); have.add(src.url); added.push(src.url); } };
  row.sources = row.sources || [];
  add({name: 'Find a Tender', url: procurementUrl(p.ocid), ref: p.ocid});
  for (const n of p.notices) if (n.id) add({name: 'Find a Tender', url: noticeUrl(n.id), ref: n.id});
  return added;
}

function similarRows(p, items) {
  const buyer = norm(p.buyer);
  const words = new Set(norm(p.title).split(' ').filter((w) => w.length > 3));
  if (!buyer || !words.size) return [];
  return items.filter((row) => {
    if (norm(row.buyer) !== buyer) return false;
    const other = norm(row.title).split(' ').filter((w) => w.length > 3);
    const shared = other.filter((w) => words.has(w)).length;
    return shared >= 2 && shared / Math.max(words.size, other.length) >= 0.3;
  }).map((row) => row.id);
}

function newRowId(p, lot, taken) {
  const tail = p.ocid.split('-').pop();
  let id = 'FTS-' + tail + (lot ? '-L' + String(lot).replace(/[^A-Za-z0-9]/g, '') : '');
  let n = 2;
  while (taken.has(id)) id = 'FTS-' + tail + (lot ? '-L' + lot : '') + '-' + n++;
  taken.add(id);
  return id;
}

function newRows(p, today, taken) {
  const base = {
    title: p.title,
    buyer: p.buyer,
    region: p.region || 'Unassigned',
    kind: p.kind,
    notice_type: p.notice_type,
    published: p.published,
    deadline: p.kind === 'tender' ? p.deadline : null,
    start: p.start,
    end: p.end,
    extension_text: '',
    extension_end: null,
    value_gbp: p.value_gbp,
    value_basis: p.value_gbp != null ? 'Estimated or awarded value on Find a Tender (not committed spend)' : '',
    framework: p.framework,
    suppliers: [],
    supplier_count: 0,
    accom_type: '',
    homes_or_units: null,
    lease_or_term_text: '',
    self_contained: null,
    relevance: 'Monitor',
    reason: 'Added by the Find a Tender dry-run refresh. Not yet triaged.',
    mack_named: false,
    ocid: p.ocid,
    fts: (p.notices.filter((n) => n.id).pop() || {}).id || '',
    source: 'Find a Tender',
    source_url: procurementUrl(p.ocid),
    checked: today,
    bip_url: '',
    bip_urls: [],
    sources: []
  };
  // Distinct lots become distinct rows, each carrying its own lot ID and its own awards.
  const lotIds = p.lots.length > 1 ? p.lots.map((l) => l.lot_id) : [null];
  return lotIds.map((lotId) => {
    const row = clone(base);
    row.id = newRowId(p, lotId, taken);
    row.merged_ids = [row.id];
    if (lotId) {
      const lot = p.lots.find((l) => l.lot_id === lotId);
      row.lot_id = lotId;
      row.title = p.title + (lot.title ? ' - Lot ' + lotId + ': ' + lot.title : ' - Lot ' + lotId);
      if (lot.start) row.start = lot.start;
      if (lot.end) row.end = lot.end;
      if (lot.value_gbp != null) { row.value_gbp = lot.value_gbp; row.value_basis = 'Lot value on Find a Tender (not committed spend)'; }
    }
    const awards = p.awards.filter((a) => !lotId || !a.lot_ids.length || a.lot_ids.includes(lotId));
    if (p.kind === 'expiry' && awards.length) {
      row.suppliers = [...new Set(awards.flatMap((a) => a.suppliers))];
      row.supplier_count = row.suppliers.length;
      const ends = [...new Set(awards.map((a) => a.end).filter(Boolean))].sort();
      if (ends.length) row.end = ends[0];
      const starts = awards.map((a) => a.start).filter(Boolean).sort();
      if (starts.length) row.start = starts[0];
      if (ends.length > 1) row.extension_text = awards.length + ' awards end ' + ends.join(', ') + '. The window shown uses the earliest';
      if (awards.length > 1) row.fts_awards = awards.map((a) => ({award_id: a.award_id, suppliers: a.suppliers, start: a.start, end: a.end}));
    }
    appendSources(row, p);
    row.refresh = {status: 'added', needs_triage: true, signal: signalLabel(row.kind, row.deadline, today)};
    return row;
  });
}

/* Main comparison. Returns {candidate, report}. Never mutates `forecast`. */
function compare(forecast, procurements, options) {
  const today = options.today;
  const discovered = new Set(options.discovered || []);
  const candidate = clone(forecast);
  const items = candidate.items;
  const index = indexForecast(items);
  const taken = new Set(items.map((r) => r.id));
  const report = {added: [], updated: [], linked: [], review: [], unchanged: [], skipped: []};

  for (const p of procurements) {
    const key = p.ocid.toLowerCase();
    let rows = index.byOcid.get(key) || [];
    if (!rows.length) {
      // A notice ID match is also an official match (rows that only carry a /Notice/ link).
      const viaNotice = [...new Set(p.notices.filter((n) => n.id).flatMap((n) => index.byNotice.get(n.id) || []))];
      rows = viaNotice;
    }

    if (rows.length > 1) {
      report.review.push({ocid: p.ocid, title: p.title, reason: 'Procurement ID is on more than one forecast row (' + rows.map((r) => r.id).join(', ') + '). Not changed; check whether the rows are distinct lots or a duplicate.', rows: rows.map((r) => r.id)});
      continue;
    }

    if (rows.length === 1) {
      const row = rows[0];
      const flags = [];
      if (p.notice_code === 'CANCELLED') flags.push('The latest notice says the procurement was cancelled or withdrawn' + (/^UK/.test(p.notice_type) ? ' (' + p.notice_type + ')' : '') + '. The row is kept; decide whether to remove it.');
      else if (!p.kind) flags.push('Latest notice type is "' + p.notice_type + '", which the refresh cannot classify. Not changed.');
      if (p.terminated) flags.push('A contract termination notice (UK11) is on file, so the end date may be earlier than shown.');
      if (p.kind && KIND_RANK[p.kind] < KIND_RANK[row.kind]) flags.push('Latest notice (' + p.notice_type + ') is an earlier stage than the row (' + row.kind + '). Not changed.');
      if (p.kind === 'tender' && !p.deadline) flags.push('Tender notice has no published deadline, so it is not marked as open. Not changed.');
      if (differentEnds(p)) flags.push('Lots or awards end on different dates (' + [...new Set([...p.awards, ...p.lots].map((x) => x.end).filter(Boolean))].sort().join(', ') + '). Row-level dates not changed; consider splitting the row by lot.');
      if (row.published && p.published && p.published < row.published) flags.push('Find a Tender\'s latest notice (' + p.published + ') is older than the row (' + row.published + '). Not changed.');

      const blocking = flags.some((f) => /Not changed|cancelled or withdrawn/.test(f));
      const proposed = blocking ? {} : proposedFields(p, row);
      const changes = [];
      for (const k of UPDATABLE) {
        if (!(k in proposed)) continue;
        const before = row[k] == null ? null : row[k];
        const after = proposed[k] == null ? null : proposed[k];
        if (before !== after) changes.push({field: k, before, after});
      }
      const mergedCount = refsOf(row).ocids.length;
      if (mergedCount > 1 && changes.length) {
        flags.push('Row combines ' + mergedCount + ' procurement IDs; this one suggests ' + changes.map((c) => c.field + ' ' + c.before + ' -> ' + c.after).join(', ') + '. Not changed automatically.');
        changes.length = 0;
      }
      const beforeSignal = signalLabel(row.kind, row.deadline, today);
      for (const c of changes) row[c.field] = c.after;
      const addedSources = appendSources(row, p);
      if (!row.ocid) { row.ocid = p.ocid; changes.push({field: 'ocid', before: null, after: p.ocid}); }
      const detail = lotDetail(p);
      if (detail && JSON.stringify(row.fts_lots || null) !== JSON.stringify(detail)) { row.fts_lots = detail; changes.push({field: 'fts_lots', before: null, after: detail.lots.length + ' lots, ' + detail.awards.length + ' awards'}); }
      row.checked = today;
      const afterSignal = signalLabel(row.kind, row.deadline, today);

      if (flags.length) report.review.push({ocid: p.ocid, row: row.id, title: row.title, reason: flags.join(' '), notice_type: p.notice_type, published: p.published});
      if (changes.length) {
        report.updated.push({row: row.id, ocid: p.ocid, title: row.title, changes, added_sources: addedSources, signal_before: beforeSignal, signal_after: afterSignal});
      } else if (addedSources.length) {
        report.linked.push({row: row.id, ocid: p.ocid, title: row.title, added_sources: addedSources});
      } else if (!flags.length) {
        report.unchanged.push({row: row.id, ocid: p.ocid});
      }
      continue;
    }

    // Not in the forecast yet.
    if (!discovered.has(p.ocid)) { report.skipped.push({ocid: p.ocid, reason: 'Requested but not in the forecast'}); continue; }
    if (!isAccommodation(p)) { report.skipped.push({ocid: p.ocid, title: p.title, reason: 'Not accommodation-related by CPV or wording'}); continue; }
    if (!p.kind || p.notice_code === 'CANCELLED') { report.review.push({ocid: p.ocid, title: p.title, reason: 'New procurement with notice type "' + p.notice_type + '". Not added.'}); continue; }
    if (p.kind === 'tender' && p.deadline && p.deadline < today) { report.skipped.push({ocid: p.ocid, title: p.title, reason: 'Tender closed on ' + p.deadline + ' and no award yet. Not added as live.'}); continue; }
    if (p.kind === 'expiry' && !p.awards.some((a) => a.end) && !p.end) { report.review.push({ocid: p.ocid, title: p.title, reason: 'Award notice with no contract end date, so no renewal can be estimated. Not added.'}); continue; }

    const similar = similarRows(p, forecast.items);
    const created = newRows(p, today, taken);
    if (similar.length) {
      // Possible re-tender or cross-post of an existing row. Not merged; held for review and not added to the candidate.
      report.review.push({ocid: p.ocid, title: p.title, reason: 'New procurement ID, but same buyer and a similar title to ' + similar.join(', ') + '. Could be a re-tender, a separate lot or a duplicate. Not merged and not added.', similar_rows: similar, proposed_rows: created});
      continue;
    }
    if (!p.region) report.review.push({ocid: p.ocid, title: p.title, reason: 'Added, but the buyer region could not be mapped to a forecast region (set to "Unassigned").', rows: created.map((r) => r.id)});
    items.push(...created);
    report.added.push(...created.map((r) => ({row: r.id, ocid: p.ocid, lot_id: r.lot_id || null, title: r.title, buyer: r.buyer, region: r.region, kind: r.kind, signal: r.refresh.signal, deadline: r.deadline, end: r.end, sources: r.sources.map((s) => s.url)})));
  }

  // Safety net: every original link and row ID must still be in the candidate.
  const candidateById = new Map(items.map((r) => [r.id, r]));
  const lost = [];
  for (const row of forecast.items) {
    const now = candidateById.get(row.id);
    if (!now) { lost.push(row.id + ' (row missing)'); continue; }
    const kept = new Set(allUrls(now));
    for (const u of allUrls(row)) if (!kept.has(u)) lost.push(row.id + ' ' + u);
  }
  if (lost.length) throw new Error('Refresh would drop existing rows or links: ' + lost.slice(0, 5).join('; '));

  candidate.refresh = {
    generated: options.generatedAt || today,
    mode: options.mode || 'dry-run',
    source: 'Find a Tender (OCDS API)',
    based_on_forecast_updated: forecast.updated || null,
    note: 'Candidate only. forecast.json was not changed. Review the change report before replacing anything.'
  };
  return {candidate, report};
}

module.exports = {FTS_BASE, OCID_RE, NOTICE_RE, normaliseRecord, noticeTypeOf, kindOf, isAccommodation, refsOf, indexForecast, signalLabel, compare, allUrls};
