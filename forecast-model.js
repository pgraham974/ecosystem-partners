/* ForecastModel: contract forecast for one region from forecast.json. Pure: no DOM, network or storage.
 * Signals, strongest first:
 *   Live tender  - a tender notice with a deadline still ahead.
 *   Likely       - a pipeline, market engagement or planned procurement notice is on file.
 *   Predicted    - only a contract or framework end date is known. The re-tender notice window is
 *                  estimated as 12 to 6 months before the end of a framework and 9 to 3 months before
 *                  the end of a contract. If an extension is published, the later window is also shown.
 * A predicted window is an estimate from the end date, not a published notice.
 */
(function (root) {
  'use strict';
  const LEAD = Object.freeze({framework: [12, 6], contract: [9, 3]});
  const HORIZON_MONTHS = 24;
  const SIGNAL_ORDER = {'Live tender': 0, 'Likely': 1, 'Predicted': 2};
  const REL_ORDER = {'Pursue': 0, 'Monitor': 1, 'Ignore': 2};
  function iso(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  }
  function addMonths(day, months) {
    const [y, m, d] = day.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1 + months, 1));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(d, last));
    return date.toISOString().slice(0, 10);
  }
  function windowFor(end, framework) {
    const lead = framework ? LEAD.framework : LEAD.contract;
    return {from: addMonths(end, -lead[0]), to: addMonths(end, -lead[1])};
  }
  function signalOf(item, today) {
    const kind = String(item.kind || '');
    if (kind === 'tender') return iso(item.deadline) && item.deadline < today ? 'Closed tender' : 'Live tender';
    if (kind === 'pipeline' || kind === 'engagement') return 'Likely';
    if (kind === 'expiry') return 'Predicted';
    return 'Not yet recorded';
  }
  function prepare(item, today) {
    const signal = signalOf(item, today);
    const end = iso(item.end);
    const extEnd = iso(item.extension_end);
    let keyDate = null;
    let keyLabel = '';
    let predicted = null;
    let predictedIfExtended = null;
    if (signal === 'Live tender' || signal === 'Closed tender') {
      keyDate = iso(item.deadline);
      keyLabel = 'Deadline';
    } else if (signal === 'Likely') {
      keyDate = iso(item.start) || iso(item.published);
      keyLabel = iso(item.start) ? 'Expected start' : 'Notice published';
    }
    // An early notice can carry a dated next step (engagement deadline or estimated tender date).
    // Once that date passes, say so: the notice is not evidence that a tender is now open.
    let nextStep = null;
    if (signal === 'Likely' && iso(item.next_date)) {
      const tenderDate = /tender|transparency/i.test(String(item.next_date_type || ''));
      const passed = item.next_date < today;
      nextStep = {date: item.next_date, type: String(item.next_date_type || 'Next date'), passed,
        note: passed ? (tenderDate ? 'Expected tender date passed. Check for a new notice' : 'Engagement deadline passed') : ''};
    } else if (signal === 'Predicted' && end) {
      predicted = windowFor(end, item.framework === true);
      if (extEnd && extEnd > end) predictedIfExtended = windowFor(extEnd, item.framework === true);
      keyDate = predicted.from;
      keyLabel = 'Predicted notice window';
    }
    return Object.assign({}, item, {signal, keyDate, keyLabel, predicted, predictedIfExtended, nextStep});
  }
  function inRegion(item, regionId) {
    if (!regionId || regionId === 'National') return true;
    return item.region === regionId || item.region === 'National';
  }
  function build(file, regionId, today, options) {
    const opts = options || {};
    const horizon = addMonths(today, HORIZON_MONTHS);
    const all = ((file && file.items) || []).map((item) => prepare(item, today)).filter((item) => inRegion(item, regionId));
    const kept = all.filter((item) => {
      if (item.signal === 'Closed tender') return false;
      if (item.signal === 'Predicted') {
        if (!item.predicted) return false;
        const end = iso(item.extension_end) && item.extension_end > item.end ? item.extension_end : item.end;
        if (end < today) return false;
        return item.predicted.from <= horizon;
      }
      return true;
    });
    const counts = {
      total: kept.length,
      relevance: {Pursue: 0, Monitor: 0, Ignore: 0},
      signal: {'Live tender': 0, 'Likely': 0, 'Predicted': 0},
      mackNamed: kept.filter((item) => item.mack_named === true).length
    };
    for (const item of kept) {
      if (counts.relevance[item.relevance] != null) counts.relevance[item.relevance] += 1;
      if (counts.signal[item.signal] != null) counts.signal[item.signal] += 1;
    }
    const rel = opts.relevance || '';
    const sig = opts.signal || '';
    const rows = kept
      .filter((item) => (!rel || item.relevance === rel) && (!sig || item.signal === sig))
      .sort((a, b) => (REL_ORDER[a.relevance] ?? 3) - (REL_ORDER[b.relevance] ?? 3)
        || (SIGNAL_ORDER[a.signal] ?? 3) - (SIGNAL_ORDER[b.signal] ?? 3)
        || String(a.keyDate || '9999').localeCompare(String(b.keyDate || '9999'))
        || String(a.title).localeCompare(String(b.title)));
    return {today, horizon, updated: (file && file.updated) || '', source: (file && file.source) || '', counts, rows};
  }
  root.ForecastModel = Object.freeze({LEAD, HORIZON_MONTHS, addMonths, windowFor, signalOf, prepare, build});
})(typeof window !== 'undefined' ? window : globalThis);
