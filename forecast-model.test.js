const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sandbox = {window: {}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'forecast-model.js'), 'utf8'), sandbox, {filename: 'forecast-model.js'});
const F = sandbox.window.ForecastModel;
let failed = 0;
function test(name, fn) { try { fn(); console.log('PASS ' + name); } catch (error) { failed += 1; console.log('FAIL ' + name); console.log(error.stack); } }
const today = '2026-11-30';
const file = {updated: '2026-11-30', items: [
  {id: 'A', title: 'Framework ending', region: 'GM', kind: 'expiry', framework: true, end: '2027-10-31', relevance: 'Pursue'},
  {id: 'B', title: 'Contract ending with extension', region: 'GM', kind: 'expiry', framework: false, end: '2027-06-30', extension_end: '2028-06-30', relevance: 'Monitor'},
  {id: 'C', title: 'Live tender', region: 'GM', kind: 'tender', deadline: '2027-01-05', relevance: 'Pursue'},
  {id: 'D', title: 'Closed tender', region: 'GM', kind: 'tender', deadline: '2026-11-16', relevance: 'Pursue'},
  {id: 'E', title: 'Pipeline', region: 'BRS', kind: 'pipeline', start: '2027-05-01', relevance: 'Pursue'},
  {id: 'F', title: 'National engagement', region: 'National', kind: 'engagement', published: '2026-09-29', relevance: 'Monitor'},
  {id: 'G', title: 'Ends too far out', region: 'GM', kind: 'expiry', framework: true, end: '2031-01-01', relevance: 'Pursue'},
  {id: 'H', title: 'Already ended', region: 'GM', kind: 'expiry', framework: false, end: '2026-10-01', relevance: 'Pursue'}
]};
test('framework window is 12 to 6 months before the end', () => {
  const w = F.windowFor('2027-10-31', true);
  assert.equal(w.from, '2026-10-31');
  assert.equal(w.to, '2027-04-30');
});
test('contract window is 9 to 3 months before the end, and the extension window is kept separately', () => {
  const row = F.prepare(file.items[1], today);
  assert.equal(row.predicted.from, '2026-09-30');
  assert.equal(row.predicted.to, '2027-03-30');
  assert.equal(row.predictedIfExtended.from, '2027-09-30');
});
test('closed tenders, ended contracts and windows beyond 24 months are dropped', () => {
  const out = F.build(file, 'GM', today);
  const ids = out.rows.map((r) => r.id);
  assert.ok(!ids.includes('D'));
  assert.ok(!ids.includes('G'));
  assert.ok(!ids.includes('H'));
});
test('region view keeps national items and hides other regions', () => {
  const ids = F.build(file, 'GM', today).rows.map((r) => r.id);
  assert.ok(ids.includes('F'));
  assert.ok(!ids.includes('E'));
});
test('Pursue sorts first, then live tender before predicted', () => {
  const rows = F.build(file, 'GM', today).rows;
  assert.equal(rows[0].id, 'C');
  assert.equal(rows[1].id, 'A');
});
test('relevance filter and counts', () => {
  const out = F.build(file, 'GM', today, {relevance: 'Pursue'});
  assert.equal(out.rows.every((r) => r.relevance === 'Pursue'), true);
  assert.equal(out.counts.relevance.Pursue, 2);
  assert.equal(out.counts.signal.Predicted, 2);
});
test('signals are labelled, not invented', () => {
  assert.equal(F.signalOf({kind: 'pipeline'}, today), 'Likely');
  assert.equal(F.signalOf({kind: 'expiry'}, today), 'Predicted');
  assert.equal(F.signalOf({kind: 'other'}, today), 'Not yet recorded');
});
test('an early notice whose next date has passed says so and stays an early notice', () => {
  const tender = F.prepare({kind: 'engagement', next_date: '2026-11-13', next_date_type: 'Tender Publication Date (estimated)'}, today);
  assert.equal(tender.signal, 'Likely');
  assert.equal(tender.nextStep.passed, true);
  assert.match(tender.nextStep.note, /Check for a new notice/);
  const engagement = F.prepare({kind: 'engagement', next_date: '2026-08-07', next_date_type: 'Engagement Deadline Date'}, today);
  assert.equal(engagement.nextStep.note, 'Engagement deadline passed');
  const future = F.prepare({kind: 'pipeline', next_date: '2027-02-01', next_date_type: 'Engagement Deadline Date'}, today);
  assert.equal(future.nextStep.passed, false);
  assert.equal(F.prepare({kind: 'expiry', end: '2028-01-01', next_date: '2026-01-01'}, today).nextStep, null);
});
if (failed) process.exit(1);
