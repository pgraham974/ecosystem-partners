#!/usr/bin/env node
'use strict';
/* Dry-run Find a Tender refresh for the accommodation contract forecast.
 *
 * Reads forecast.json (read-only), pulls public Find a Tender OCDS data for every procurement ID
 * already in the forecast plus recently updated notices, and writes, in the output folder:
 *   forecast.candidate.json  - only when the pull completed cleanly
 *   change-report.md / .json - always, including on failure
 * forecast.json is never written. See tools/fts-refresh/README.md.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const M = require('./model.js');

const API = M.FTS_BASE + '/api/1.0';
const REPO = path.resolve(__dirname, '..', '..');

class SourceError extends Error {
  constructor(kind, message, url) { super(message); this.kind = kind; this.url = url; }
}

function parseArgs(argv) {
  const opts = {forecast: path.join(REPO, 'forecast.json'), out: path.join(__dirname, 'out'), fixtures: null, today: null, since: null,
    discover: true, delayMs: 1000, maxRetries: 3, maxPages: 40, timeoutMs: 30000};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { const v = argv[++i]; if (v == null) throw new Error(a + ' needs a value'); return v; };
    if (a === '--forecast') opts.forecast = path.resolve(next());
    else if (a === '--out') opts.out = path.resolve(next());
    else if (a === '--fixtures') opts.fixtures = path.resolve(next());
    else if (a === '--today') opts.today = next();
    else if (a === '--since') opts.since = next();
    else if (a === '--no-discover') opts.discover = false;
    else if (a === '--delay-ms') opts.delayMs = Number(next());
    else if (a === '--max-pages') opts.maxPages = Number(next());
    else if (a === '--max-retries') opts.maxRetries = Number(next());
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error('Unknown option ' + a);
  }
  for (const k of ['today', 'since']) if (opts[k] && !/^\d{4}-\d{2}-\d{2}$/.test(opts[k])) throw new Error('--' + k + ' must be YYYY-MM-DD');
  return opts;
}

/* A fetch stand-in that serves files from a fixtures folder:
 *   records/<ocid>.json                  for /ocdsRecordPackages/<ocid>
 *   releases.json, releases-<cursor>.json for /ocdsReleasePackages (cursor from links.next)
 * A file containing {"__status": 429, "__headers": {...}} simulates that HTTP response. Missing file = 404. */
function fixtureFetch(dir) {
  return async (url) => {
    const u = new URL(url);
    let file;
    const rec = u.pathname.match(/\/ocdsRecordPackages\/([^/]+)$/);
    if (rec) file = path.join(dir, 'records', decodeURIComponent(rec[1]) + '.json');
    else if (/\/ocdsReleasePackages$/.test(u.pathname)) file = path.join(dir, u.searchParams.get('cursor') ? 'releases-' + u.searchParams.get('cursor') + '.json' : 'releases.json');
    const respond = (status, body, headers) => ({ok: status >= 200 && status < 300, status, headers: {get: (h) => (headers || {})[h.toLowerCase()] ?? null}, text: async () => body});
    if (!file || !fs.existsSync(file)) return respond(404, '{}');
    const body = fs.readFileSync(file, 'utf8');
    let parsed = null;
    try { parsed = JSON.parse(body); } catch (_) { return respond(200, body); }
    if (parsed && parsed.__status) return respond(parsed.__status, JSON.stringify(parsed.__body || {}), parsed.__headers);
    return respond(200, body);
  };
}

function makeClient({fetchImpl, delayMs, maxRetries, timeoutMs, sleep}) {
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const stats = {requests: 0, retries: 0, rateLimited: 0};
  let last = 0;
  async function getJson(url) {
    for (let attempt = 0; ; attempt++) {
      const gap = last + delayMs - Date.now();
      if (gap > 0) await wait(gap);
      last = Date.now();
      stats.requests++;
      let res;
      try {
        res = await fetchImpl(url, {headers: {accept: 'application/json'}, signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined});
      } catch (error) {
        if (attempt < maxRetries) { stats.retries++; await wait(2000 * 2 ** attempt); continue; }
        throw new SourceError('network', 'Network error: ' + (error && error.message) + (error && error.cause && error.cause.message ? ' (' + error.cause.message + ')' : ''), url);
      }
      if (res.status === 429) {
        stats.rateLimited++;
        if (attempt < maxRetries) { stats.retries++; const ra = Number(res.headers.get('retry-after')); await wait(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 5000 * 2 ** attempt, 60000)); continue; }
        throw new SourceError('rate-limited', 'Rate-limited by Find a Tender (HTTP 429) after ' + (maxRetries + 1) + ' attempts', url);
      }
      if (res.status >= 500) {
        if (attempt < maxRetries) { stats.retries++; await wait(2000 * 2 ** attempt); continue; }
        throw new SourceError('http', 'Find a Tender returned HTTP ' + res.status, url);
      }
      if (res.status === 404) throw new SourceError('not-found', 'Not found on Find a Tender (HTTP 404)', url);
      if (!res.ok) throw new SourceError('http', 'Find a Tender returned HTTP ' + res.status, url);
      const text = await res.text();
      try { return JSON.parse(text); } catch (_) { throw new SourceError('invalid-json', 'Response was not valid JSON (possibly truncated)', url); }
    }
  }
  return {getJson, stats};
}

async function pull(forecast, opts, client) {
  const errors = [];
  const procurements = new Map();
  const discovered = new Set();
  let succeeded = 0;

  const known = [...new Set(forecast.items.flatMap((r) => M.refsOf(r).ocids))].sort();

  const BREAKER = 5;
  let consecutive = 0;
  let stopped = false;
  async function loadRecord(ocid) {
    if (stopped) return;
    try {
      const pkg = await client.getJson(API + '/ocdsRecordPackages/' + encodeURIComponent(ocid));
      const record = ((pkg && pkg.records) || []).find((r) => r && String(r.ocid).toLowerCase() === ocid.toLowerCase());
      if (!record) { errors.push({ocid, kind: 'incomplete', message: 'Record package did not contain this procurement'}); return; }
      const {procurement, problems} = M.normaliseRecord(record);
      problems.forEach((m) => errors.push({ocid, kind: 'incomplete', message: m}));
      if (procurement && !problems.length) { procurements.set(procurement.ocid, procurement); succeeded++; }
      consecutive = 0;
    } catch (error) {
      errors.push({ocid, kind: error.kind || 'error', message: error.message, url: error.url});
      if (/^(network|rate-limited|http)$/.test(error.kind) && ++consecutive >= BREAKER) {
        stopped = true;
        errors.push({kind: 'stopped', message: 'Stopped after ' + BREAKER + ' consecutive source failures; remaining procurement IDs were not checked'});
      } else if (!/^(network|rate-limited|http)$/.test(error.kind)) consecutive = 0;
    }
  }

  for (const ocid of known) await loadRecord(ocid);

  let discovery = {ran: false};
  if (opts.discover && !stopped) {
    discovery = {ran: true, since: opts.since, to: opts.today, pages: 0, releases: 0, candidates: 0, complete: false};
    const knownSet = new Set(known.map((k) => k.toLowerCase()));
    const byOcid = new Map();
    let url = API + '/ocdsReleasePackages?limit=100&updatedFrom=' + opts.since + 'T00:00:00&updatedTo=' + opts.today + 'T23:59:59';
    const seenUrls = new Set();
    try {
      while (url) {
        if (seenUrls.has(url)) throw new SourceError('incomplete', 'Pagination repeated a page; stopped', url);
        if (discovery.pages >= opts.maxPages) throw new SourceError('incomplete', 'Stopped after ' + opts.maxPages + ' pages; more notices were available (raise --max-pages)', url);
        seenUrls.add(url);
        const page = await client.getJson(url);
        if (!page || !Array.isArray(page.releases)) throw new SourceError('incomplete', 'Release page had no releases array', url);
        discovery.pages++;
        discovery.releases += page.releases.length;
        for (const rel of page.releases) {
          if (!rel || !rel.ocid) { errors.push({kind: 'incomplete', message: 'A discovered notice had no procurement ID', url}); continue; }
          if (knownSet.has(String(rel.ocid).toLowerCase())) continue;
          if (!byOcid.has(rel.ocid)) byOcid.set(rel.ocid, []);
          byOcid.get(rel.ocid).push(rel);
        }
        const next = page.links && page.links.next;
        url = next ? new URL(next, API + '/').href : null;
      }
      discovery.complete = true;
    } catch (error) {
      errors.push({kind: error.kind || 'error', message: 'Discovery: ' + error.message, url: error.url});
    }
    for (const [ocid, releases] of byOcid) {
      const {procurement} = M.normaliseRecord({ocid, releases});
      if (procurement && M.isAccommodation(procurement)) { discovered.add(ocid); }
    }
    discovery.candidates = discovered.size;
    for (const ocid of [...discovered].sort()) await loadRecord(ocid);
    if (discovery.complete) succeeded++;
  }

  return {procurements: [...procurements.values()], discovered: [...discovered], errors, known, discovery, succeeded};
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

const cell = (v) => String(v == null || v === '' ? '-' : v).replace(/\|/g, '\\|').replace(/\n/g, ' ');

function renderMarkdown(r) {
  const L = [];
  L.push('# Find a Tender dry-run refresh', '');
  L.push('Status: **' + r.status + '**' + (r.status === 'OK' ? '' : ' (this is not a "no changes" result)'), '');
  L.push('- Run: ' + r.generated + ' (today = ' + r.today + ')' + (r.fixtures ? ' using **fixtures** from `' + r.fixtures + '`, not the live API' : ' against the live Find a Tender API'));
  L.push('- Forecast read: `' + r.forecast.path + '` (updated ' + r.forecast.updated + ', ' + r.forecast.rows + ' rows), unchanged: ' + (r.forecast.unchanged ? 'yes' : '**NO**'));
  L.push('- Candidate written: ' + (r.candidate ? '`' + r.candidate + '`' : '**no**, because the refresh was ' + r.status + '. The last good forecast stays in place.'));
  L.push('- Procurement IDs checked: ' + r.source.known + ' already in the forecast' + (r.source.discovery.ran ? '; discovery from ' + r.source.discovery.since + ': ' + r.source.discovery.pages + ' page(s), ' + r.source.discovery.releases + ' notices, ' + r.source.discovery.candidates + ' new accommodation procurements' : '; discovery off'));
  L.push('- Requests: ' + r.source.requests + ', retries: ' + r.source.retries + ', rate-limited responses: ' + r.source.rateLimited, '');
  L.push('| Added | Updated | Links only | Flagged for review | Unchanged | Source problems |', '|---|---|---|---|---|---|');
  L.push('| ' + [r.counts.added, r.counts.updated, r.counts.linked, r.counts.review, r.counts.unchanged, r.errors.length].join(' | ') + ' |', '');
  if (r.errors.length) {
    L.push('## Source problems', '');
    for (const e of r.errors) L.push('- ' + (e.ocid ? '`' + e.ocid + '` ' : '') + '[' + e.kind + '] ' + e.message + (e.url ? ' (' + e.url + ')' : ''));
    L.push('');
  }
  if (r.status !== 'OK') L.push('> Provisional: the lists below come only from the parts of the source that loaded. Nothing was written to a candidate file.', '');
  L.push('## Would be added', '');
  if (!r.changes.added.length) L.push('None.');
  else {
    L.push('| Row ID | Lot | Title | Buyer | Region | Signal | Deadline | End | Source |', '|---|---|---|---|---|---|---|---|---|');
    for (const a of r.changes.added) L.push('| ' + [a.row, a.lot_id, a.title, a.buyer, a.region, a.signal, a.deadline, a.end, a.sources[0]].map(cell).join(' | ') + ' |');
  }
  L.push('', '## Would be updated', '');
  if (!r.changes.updated.length) L.push('None.');
  for (const u of r.changes.updated) {
    L.push('- **' + u.row + '** ' + u.title + ' (`' + u.ocid + '`)' + (u.signal_before !== u.signal_after ? ' - signal: ' + u.signal_before + ' -> ' + u.signal_after : ''));
    for (const c of u.changes) L.push('  - ' + c.field + ': ' + cell(c.before) + ' -> ' + cell(c.after));
    for (const s of u.added_sources) L.push('  - source added: ' + s);
  }
  if (r.changes.linked.length) {
    L.push('', '## Official links added (no other change)', '');
    for (const u of r.changes.linked) L.push('- **' + u.row + '** ' + u.title + ': ' + u.added_sources.join(', '));
  }
  L.push('', '## Flagged for review (not merged or changed)', '');
  if (!r.changes.review.length) L.push('None.');
  for (const v of r.changes.review) L.push('- ' + (v.row ? '**' + v.row + '** ' : '') + cell(v.title) + ' (`' + v.ocid + '`): ' + v.reason);
  if (r.changes.skipped.length) {
    L.push('', '## Skipped', '');
    for (const s of r.changes.skipped) L.push('- `' + s.ocid + '` ' + cell(s.title) + ': ' + s.reason);
  }
  L.push('', 'Existing row IDs, source links and BiP links are all kept; the refresh refuses to produce a candidate that drops any of them.');
  return L.join('\n') + '\n';
}

async function run(argv, deps) {
  const d = deps || {};
  const opts = parseArgs(argv);
  if (opts.help) { (d.log || console.log)(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8')); return 0; }
  const log = d.log || console.log;
  const now = d.now ? d.now() : new Date();
  opts.today = opts.today || now.toISOString().slice(0, 10);

  const before = sha256(opts.forecast);
  const forecast = JSON.parse(fs.readFileSync(opts.forecast, 'utf8'));
  if (!forecast || !Array.isArray(forecast.items)) throw new Error('Forecast file has no items array');
  if (!opts.since) {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(forecast.updated || '') ? forecast.updated : opts.today;
    const dt = new Date(base + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() - 14); opts.since = dt.toISOString().slice(0, 10);
  }

  fs.mkdirSync(opts.out, {recursive: true});
  const candidatePath = path.join(opts.out, 'forecast.candidate.json');
  if (fs.existsSync(candidatePath)) fs.unlinkSync(candidatePath); // never leave an older candidate looking current

  const fetchImpl = d.fetch || (opts.fixtures ? fixtureFetch(opts.fixtures) : globalThis.fetch);
  const client = makeClient({fetchImpl, delayMs: opts.fixtures ? 0 : opts.delayMs, maxRetries: opts.maxRetries, timeoutMs: opts.timeoutMs, sleep: d.sleep});

  let pulled;
  let status;
  let result = {candidate: null, report: {added: [], updated: [], linked: [], review: [], unchanged: [], skipped: []}};
  try {
    pulled = await pull(forecast, opts, client);
    status = pulled.succeeded === 0 ? 'FAILED' : pulled.errors.length ? 'INCOMPLETE' : 'OK';
    result = M.compare(forecast, pulled.procurements, {today: opts.today, discovered: pulled.discovered, generatedAt: now.toISOString(), mode: opts.fixtures ? 'dry-run (fixtures)' : 'dry-run'});
  } catch (error) {
    status = 'FAILED';
    pulled = pulled || {errors: [], known: [], discovery: {ran: false}};
    pulled.errors.push({kind: 'error', message: error.message});
  }

  const unchanged = sha256(opts.forecast) === before;
  if (!unchanged) { status = 'FAILED'; pulled.errors.push({kind: 'error', message: 'forecast.json changed during the run'}); }
  if (status === 'OK') fs.writeFileSync(candidatePath, JSON.stringify(result.candidate, null, 1) + '\n');

  const rep = result.report;
  const report = {
    status, generated: now.toISOString(), today: opts.today, fixtures: opts.fixtures ? path.relative(REPO, opts.fixtures) : null,
    forecast: {path: path.relative(REPO, opts.forecast) || opts.forecast, updated: forecast.updated, rows: forecast.items.length, sha256: before, unchanged},
    candidate: status === 'OK' ? path.relative(REPO, candidatePath) : null,
    source: {known: (pulled.known || []).length, discovery: pulled.discovery, requests: client.stats.requests, retries: client.stats.retries, rateLimited: client.stats.rateLimited},
    counts: {added: rep.added.length, updated: rep.updated.length, linked: rep.linked.length, review: rep.review.length, unchanged: rep.unchanged.length, skipped: rep.skipped.length},
    errors: pulled.errors,
    changes: rep
  };
  fs.writeFileSync(path.join(opts.out, 'change-report.json'), JSON.stringify(report, null, 1) + '\n');
  fs.writeFileSync(path.join(opts.out, 'change-report.md'), renderMarkdown(report));
  log('Find a Tender dry-run refresh: ' + status + (opts.fixtures ? ' (fixtures, live source not used)' : ''));
  log('  added ' + report.counts.added + ', updated ' + report.counts.updated + ', links only ' + report.counts.linked + ', review ' + report.counts.review + ', unchanged ' + report.counts.unchanged + ', source problems ' + report.errors.length);
  log('  report: ' + path.relative(process.cwd(), path.join(opts.out, 'change-report.md')));
  log('  candidate: ' + (report.candidate ? path.relative(process.cwd(), candidatePath) : 'not written (' + status + '); forecast.json left as it was'));
  return status === 'OK' ? 0 : status === 'INCOMPLETE' ? 3 : 2;
}

module.exports = {run, parseArgs, makeClient, fixtureFetch, renderMarkdown, SourceError};

if (require.main === module) {
  run(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error('Refresh failed: ' + error.message); process.exitCode = 2; });
}
