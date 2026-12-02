const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const M = require('./model.js');
const R = require('./refresh.js');

const REPO = path.resolve(__dirname, '..', '..');
const FIX = path.join(__dirname, 'fixtures');
const FORECAST = path.join(FIX, 'forecast.json');
const TODAY = '2026-12-01';
const sandbox = {window: {}};
vm.runInNewContext(fs.readFileSync(path.join(REPO, 'forecast-model.js'), 'utf8'), sandbox, {filename: 'forecast-model.js'});
const F = sandbox.window.ForecastModel;

let failed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fts-refresh-'));
const quiet = {log: () => {}, sleep: async () => {}, now: () => new Date(TODAY + 'T08:00:00Z')};
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
async function runFixture(name, extra) {
  const out = tmp();
  const code = await R.run(['--forecast', FORECAST, '--fixtures', path.join(FIX, name), '--today', TODAY, '--out', out, '--max-retries', '1'].concat(extra || []), quiet);
  const report = readJson(path.join(out, 'change-report.json'));
  const candFile = path.join(out, 'forecast.candidate.json');
  return {out, code, report, md: fs.readFileSync(path.join(out, 'change-report.md'), 'utf8'), candidate: fs.existsSync(candFile) ? readJson(candFile) : null};
}
const rowOf = (file, id) => file.items.find((r) => r.id === id);

let ok;

test('clean fixture run writes a candidate and a report, and leaves the forecast untouched', async () => {
  const before = sha(FORECAST);
  const realBefore = sha(path.join(REPO, 'forecast.json'));
  ok = await runFixture('ok');
  assert.equal(ok.code, 0);
  assert.equal(ok.report.status, 'OK');
  assert.ok(ok.candidate, 'candidate written');
  assert.equal(sha(FORECAST), before);
  assert.equal(sha(path.join(REPO, 'forecast.json')), realBefore);
  assert.equal(ok.report.forecast.unchanged, true);
  assert.equal(ok.candidate.refresh.mode, 'dry-run (fixtures)');
});

test('every existing row ID and every existing link (including BiP) survives in the candidate', () => {
  const original = readJson(FORECAST);
  for (const row of original.items) {
    const now = rowOf(ok.candidate, row.id);
    assert.ok(now, row.id + ' kept');
    const urls = new Set(M.allUrls(now));
    for (const u of M.allUrls(row)) assert.ok(urls.has(u), row.id + ' keeps ' + u);
    assert.equal(now.bip_url, row.bip_url);
    assert.deepEqual(now.bip_urls, row.bip_urls);
    assert.equal(now.relevance, row.relevance, 'triage fields untouched');
    assert.equal(now.reason, row.reason);
  }
  assert.ok(rowOf(ok.candidate, 'FC-001').bip_urls.length === 4);
});

test('an early notice that becomes a UK4 tender under the same procurement ID is upgraded to an open tender', () => {
  const row = rowOf(ok.candidate, 'FC-008');
  assert.equal(row.kind, 'tender');
  assert.equal(row.deadline, '2027-02-10');
  assert.equal(F.signalOf(row, TODAY), 'Live tender');
  const u = ok.report.changes.updated.find((x) => x.row === 'FC-008');
  assert.equal(u.signal_before, 'Early notice');
  assert.equal(u.signal_after, 'Open tender');
});

test('a tender deadline extension updates the deadline and adds the official notice links', () => {
  const row = rowOf(ok.candidate, 'FC-036');
  assert.equal(row.deadline, '2027-01-19');
  assert.ok(row.sources.some((s) => s.url.endsWith('/Notice/110950-2026')));
});

test('distinct lots of a new procurement become distinct rows with their own lot IDs', () => {
  const l1 = rowOf(ok.candidate, 'FTS-07d101-L1');
  const l2 = rowOf(ok.candidate, 'FTS-07d101-L2');
  assert.ok(l1 && l2);
  assert.equal(l1.lot_id, '1');
  assert.equal(l2.lot_id, '2');
  assert.equal(l1.value_gbp, 7000000);
  assert.equal(l1.refresh.needs_triage, true);
  assert.equal(l1.relevance, 'Monitor');
});

test('distinct awards stay distinct, and an award is an estimated renewal, not a confirmed re-tender', () => {
  const row = rowOf(ok.candidate, 'FTS-07d106');
  assert.equal(row.kind, 'expiry');
  assert.equal(row.fts_awards.length, 2);
  assert.deepEqual(row.suppliers, ['Midland Homes CIC', 'Shelter Partners Ltd']);
  assert.equal(F.signalOf(row, TODAY), 'Predicted');
  assert.match(row.refresh.signal, /not a confirmed re-tender/);
});

test('existing row whose lots end on different dates is flagged, not split or re-dated', () => {
  const row = rowOf(ok.candidate, 'FC-005');
  const original = rowOf(readJson(FORECAST), 'FC-005');
  assert.equal(row.end, original.end);
  assert.equal(row.fts_lots.awards.length, 2);
  assert.ok(ok.report.changes.review.some((v) => v.row === 'FC-005' && /different dates/.test(v.reason)));
});

test('similar title from the same buyer under a new procurement ID is flagged, not merged or added', () => {
  const v = ok.report.changes.review.find((x) => x.ocid === 'ocds-h6vhtk-07d103');
  assert.ok(v);
  assert.deepEqual(v.similar_rows, ['FC-001']);
  assert.ok(!ok.candidate.items.some((r) => r.ocid === 'ocds-h6vhtk-07d103'));
  assert.deepEqual(rowOf(ok.candidate, 'FC-001').merged_ids, rowOf(readJson(FORECAST), 'FC-001').merged_ids);
});

test('a closed tender is never added as live, and non-accommodation notices are skipped', () => {
  assert.ok(!ok.candidate.items.some((r) => r.ocid === 'ocds-h6vhtk-07d105'));
  assert.ok(ok.report.changes.skipped.some((s) => s.ocid === 'ocds-h6vhtk-07d105' && /closed/.test(s.reason)));
  assert.ok(!ok.candidate.items.some((r) => r.ocid === 'ocds-h6vhtk-07d104'));
});

test('a cancelled procurement is flagged and the row kept as it was', () => {
  const row = rowOf(ok.candidate, 'FTS-006');
  assert.equal(row.kind, rowOf(readJson(FORECAST), 'FTS-006').kind);
  assert.ok(ok.report.changes.review.some((v) => v.row === 'FTS-006' && /cancelled/.test(v.reason)));
});

test('a row that combines two procurement IDs is not re-dated from one of them', () => {
  assert.equal(rowOf(ok.candidate, 'FC-047').end, '2028-03-31');
  assert.ok(ok.report.changes.review.some((v) => v.row === 'FC-047' && /combines 2 procurement IDs/.test(v.reason)));
});

test('rows matched by notice ID only keep their wording', () => {
  const row = rowOf(ok.candidate, 'PCS-CT1875');
  assert.equal(row.notice_type, 'F21 Contract notice');
  assert.ok(row.sources.some((s) => s.name === 'Public Contracts Scotland'));
});

test('the candidate still builds in ForecastModel', () => {
  const out = F.build(ok.candidate, 'GM', TODAY);
  assert.ok(out.rows.some((r) => r.id === 'FTS-07d101-L1'));
  assert.ok(out.rows.some((r) => r.id === 'FC-008' && r.signal === 'Live tender'));
});

test('re-running gives the same new row IDs', async () => {
  const again = await runFixture('ok');
  assert.deepEqual(again.report.changes.added.map((a) => a.row), ok.report.changes.added.map((a) => a.row));
});

test('rate-limited source: FAILED, no candidate, older candidate removed, and not reported as no changes', async () => {
  const out = tmp();
  fs.writeFileSync(path.join(out, 'forecast.candidate.json'), '{"stale":true}');
  const code = await R.run(['--forecast', FORECAST, '--fixtures', path.join(FIX, 'rate-limited'), '--today', TODAY, '--out', out, '--max-retries', '1'], quiet);
  const report = readJson(path.join(out, 'change-report.json'));
  assert.equal(code, 2);
  assert.equal(report.status, 'FAILED');
  assert.equal(report.candidate, null);
  assert.ok(!fs.existsSync(path.join(out, 'forecast.candidate.json')));
  assert.ok(report.errors.some((e) => e.kind === 'rate-limited'));
  assert.ok(report.source.rateLimited > 0);
  const md = fs.readFileSync(path.join(out, 'change-report.md'), 'utf8');
  assert.match(md, /Status: \*\*FAILED\*\* \(this is not a "no changes" result\)/);
  assert.match(md, /Candidate written: \*\*no\*\*/);
});

test('partial source (truncated JSON, missing record, 503 on a later page): INCOMPLETE and no candidate', async () => {
  const r = await runFixture('partial');
  assert.equal(r.code, 3);
  assert.equal(r.report.status, 'INCOMPLETE');
  assert.equal(r.candidate, null);
  const kinds = r.report.errors.map((e) => e.kind).sort();
  assert.deepEqual(kinds, ['http', 'invalid-json', 'not-found']);
  assert.match(r.md, /Provisional/);
});

test('real forecast.json with fixtures that lack most records is INCOMPLETE and untouched', async () => {
  const real = path.join(REPO, 'forecast.json');
  const before = sha(real);
  const out = tmp();
  const code = await R.run(['--fixtures', path.join(FIX, 'ok'), '--today', TODAY, '--out', out, '--no-discover', '--max-retries', '0'], quiet);
  assert.equal(code, 3);
  assert.equal(sha(real), before);
  assert.ok(!fs.existsSync(path.join(out, 'forecast.candidate.json')));
});

test('client honours Retry-After on 429 and then succeeds; gives up on repeated 500s', async () => {
  const waits = [];
  let n = 0;
  const responses = [{status: 429, h: {'retry-after': '7'}}, {status: 200, body: '{"ok":true}'}];
  const fetchImpl = async () => { const r = responses[n++]; return {ok: r.status === 200, status: r.status, headers: {get: (k) => (r.h || {})[k] ?? null}, text: async () => r.body || ''}; };
  const c = R.makeClient({fetchImpl, delayMs: 0, maxRetries: 2, timeoutMs: 1000, sleep: async (ms) => waits.push(ms)});
  assert.deepEqual(await c.getJson('https://example.test/x'), {ok: true});
  assert.ok(waits.includes(7000));
  const c2 = R.makeClient({fetchImpl: async () => ({ok: false, status: 500, headers: {get: () => null}, text: async () => ''}), delayMs: 0, maxRetries: 1, timeoutMs: 1000, sleep: async () => {}});
  await assert.rejects(c2.getJson('https://example.test/y'), (e) => e.kind === 'http');
});

test('model: an older stage, a missing tender deadline or a closed tender never makes a row live', () => {
  const file = {updated: '2026-11-30', items: [
    {id: 'X1', title: 'Award row', buyer: 'B', kind: 'expiry', end: '2028-01-01', published: '2026-01-01', ocid: 'ocds-h6vhtk-000001', sources: [], bip_urls: ['https://app.bipintelligence.com/ui/opportunities/award/1'], bip_url: 'https://app.bipintelligence.com/ui/opportunities/award/1'},
    {id: 'X2', title: 'Engagement row', buyer: 'B', kind: 'engagement', published: '2026-01-01', ocid: 'ocds-h6vhtk-000002', sources: [], bip_urls: []},
    {id: 'X3', title: 'Tender row', buyer: 'B', kind: 'tender', deadline: '2026-12-20', published: '2026-11-01', ocid: 'ocds-h6vhtk-000003', sources: [], bip_urls: []}
  ]};
  const snapshot = JSON.stringify(file);
  const base = {buyer: 'B', title: 'T', description: '', cpvs: [], lots: [], awards: [], notices: [], published: '2026-11-20', region: 'GM'};
  const {candidate, report} = M.compare(file, [
    Object.assign({}, base, {ocid: 'ocds-h6vhtk-000001', kind: 'tender', notice_code: 'UK4', notice_type: 'UK4 Tender', deadline: '2027-01-01'}),
    Object.assign({}, base, {ocid: 'ocds-h6vhtk-000002', kind: 'tender', notice_code: 'UK4', notice_type: 'UK4 Tender', deadline: null}),
    Object.assign({}, base, {ocid: 'ocds-h6vhtk-000003', kind: 'tender', notice_code: 'UK4', notice_type: 'UK4 Tender', deadline: '2026-11-25'})
  ], {today: TODAY});
  assert.equal(JSON.stringify(file), snapshot, 'input not mutated');
  assert.equal(rowOf(candidate, 'X1').kind, 'expiry');
  assert.equal(rowOf(candidate, 'X2').kind, 'engagement');
  assert.equal(F.signalOf(rowOf(candidate, 'X3'), TODAY), 'Closed tender');
  assert.ok(report.review.some((v) => v.row === 'X1' && /earlier stage/.test(v.reason)));
  assert.ok(report.review.some((v) => v.row === 'X2' && /no published deadline/.test(v.reason)));
  assert.equal(rowOf(candidate, 'X1').bip_url, file.items[0].bip_url);
});

test('model: a procurement ID on two rows is flagged and neither row changes', () => {
  const file = {items: [
    {id: 'A', title: 'A', kind: 'engagement', ocid: 'ocds-h6vhtk-0000aa', sources: []},
    {id: 'B', title: 'B', kind: 'engagement', sources: [{name: 'Find a Tender', url: 'https://www.find-tender.service.gov.uk/procurement/ocds-h6vhtk-0000aa', ref: 'ocds-h6vhtk-0000aa'}]}
  ]};
  const p = {ocid: 'ocds-h6vhtk-0000aa', kind: 'tender', notice_code: 'UK4', notice_type: 'UK4 Tender', deadline: '2027-03-01', lots: [], awards: [], notices: [], cpvs: []};
  const {candidate, report} = M.compare(file, [p], {today: TODAY});
  assert.deepEqual(candidate.items.map((r) => r.kind), ['engagement', 'engagement']);
  assert.deepEqual(report.review[0].rows, ['A', 'B']);
});

test('model: new row IDs never collide with existing IDs', () => {
  const file = {items: [{id: 'FTS-0000bb', title: 'x', kind: 'expiry', sources: []}]};
  const p = {ocid: 'ocds-h6vhtk-0000bb', title: 'Temporary accommodation', description: '', buyer: 'Z', region: 'GM', kind: 'pipeline', notice_code: 'UK1', notice_type: 'UK1 Pipeline', published: TODAY, lots: [], awards: [], notices: [], cpvs: []};
  const {candidate} = M.compare(file, [p], {today: TODAY, discovered: [p.ocid]});
  assert.deepEqual(candidate.items.map((r) => r.id), ['FTS-0000bb', 'FTS-0000bb-2']);
});

test('model: notice types are classified without guessing', () => {
  assert.equal(M.kindOf('UK1'), 'pipeline');
  assert.equal(M.kindOf('UK2'), 'engagement');
  assert.equal(M.kindOf('UK3'), 'engagement');
  assert.equal(M.kindOf('UK4'), 'tender');
  assert.equal(M.kindOf('UK6'), 'expiry');
  assert.equal(M.kindOf('UK10'), null);
  assert.equal(M.noticeTypeOf({tag: ['tender'], tender: {documents: [{noticeType: 'UK12'}]}}).code, 'CANCELLED');
  assert.equal(M.noticeTypeOf({tag: ['planning']}).label, 'Early notice (type not stated)');
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('PASS ' + name); } catch (error) { failed += 1; console.log('FAIL ' + name); console.log(error.stack); }
  }
  if (failed) process.exit(1);
})();
