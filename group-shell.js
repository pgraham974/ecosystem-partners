/* Joint Mack Living and Laurito Capital shell. Loads last and owns the navigation. */
(function () {
  'use strict';
  const COPY = GroupModel.COPY;
  const $ = window.$ || (s => document.querySelector(s));
  const esc = window.esc || (s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const NOTES_KEY = 'gh-monday-notes';
  const CHECKLIST_KEY = 'gh-checklist-v1';
  const state = {mode:'board', section:'', region:'GM', boardPick:'', positionFile:null, shortlist:false, setId:'current', weights:null, message:'', monday:null, evidence:null, scores:null, routes:null, living:null, v4:null, fwItems:null, lha:null, frameworks:0, competitors:null, compRegion:'', ax:{status:'', type:'', brma:'', open:''}, recOpen:'', watchOpen:'', watchJump:false, sharePick:'', shareGroup:'', shareEntities:false, partnersView:'share', signals:null, ml:{region:'GM', lease:'', status:'', sort:'deadline', focus:'', show:false}};
  let checklistDoc = null;
  let checklistMeta = {purpose:'', storageNote:''};
  let checklistMessage = '';
  const previous = viewMode;

  function asset(name) {
    const url = new URL(name, location.href);
    url.searchParams.set('v', 'board-20261201e');
    return url.href;
  }
  async function loadJson(name) {
    const response = await fetch(asset(name), {cache:'no-store'});
    if (!response.ok) throw new Error(name + ' failed to load (' + response.status + ')');
    return response.json();
  }
  function shown(value) {
    return esc(String(value ?? '').replace(/\s*;\s*/g, '. ').replace(/[\u2014\u2013]/g, ', '));
  }
  function money(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not yet recorded';
    return new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2}).format(value);
  }
  function countsOf(rows, keyFn) {
    const map = new Map();
    for (const row of rows) {
      const key = keyFn(row) || 'Not yet recorded';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return [...map.entries()].map(([label, count]) => ({id: label, label, count})).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'));
  }
  function barChart(rows, attr, active) {
    if (!rows.length) return '<p class="bd-empty">Not yet recorded</p>';
    const max = Math.max(1, ...rows.map((row) => row.count));
    return '<div class="an-chart" role="group">' + rows.map((row) => '<button type="button" class="bd-bar' + (active === row.id ? ' on' : '') + '" data-' + attr + '="' + esc(row.id) + '"><span>' + esc(row.label) + '</span><i><b style="width:' + Math.max(4, row.count / max * 100) + '%"></b></i><em>' + row.count + '</em></button>').join('') + '</div>';
  }
  function valueChart(rows, attr, active) {
    if (!rows.length) return '<p class="bd-empty">Not yet recorded</p>';
    const max = Math.max(1, ...rows.map((row) => row.amount));
    return '<div class="an-chart an-values" role="group">' + rows.map((row) => '<button type="button" class="bd-bar' + (active === row.id ? ' on' : '') + '" data-' + attr + '="' + esc(row.id) + '"><span>' + esc(row.label) + '</span><i><b style="width:' + Math.max(4, row.amount / max * 100) + '%"></b></i><em>' + esc(row.text) + '</em></button>').join('') + '</div>';
  }
  function kpiRow(items) {
    return '<div class="kpis">' + items.map((item) => {
      const blank = /not stated|not yet recorded|to confirm|not published/i.test(String(item.value));
      return '<div class="kpi"><small>' + esc(item.label) + '</small><b class="' + (blank ? 'is-blank' : '') + '">' + esc(item.value) + '</b></div>';
    }).join('') + '</div>';
  }
  function takeList(lines) {
    return '<ul class="an-takes">' + lines.filter(Boolean).map((line) => '<li>' + esc(line) + '</li>').join('') + '</ul>';
  }
  function fold(id, title, body, open) {
    return '<details class="ms-fold an-fold" id="' + id + '"' + (open ? ' open' : '') + '><summary>' + esc(title) + '</summary>' + body + '</details>';
  }
  function regionNow() {
    return BoardroomModel.regionById(state.region);
  }
  function competitorRegionName(id) {
    return {GM: 'Greater Manchester', BRS: 'Bristol', GLOS: 'Gloucestershire', National: 'England and Wales'}[id] || '';
  }
  function frameworksHere() {
    const region = regionNow();
    return (state.fwItems || []).filter((item) => {
      const list = item.regions || [];
      if (region.id === 'National') return list.includes('National');
      return list.includes(region.id);
    });
  }
  function ukWhen(iso) {
    if (!iso) return 'Not yet recorded';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const parts = String(iso).split('-');
    if (parts.length < 3) return iso;
    return Number(parts[2]) + ' ' + months[Number(parts[1]) - 1] + ' ' + parts[0];
  }
  function setHash(hash) {
    const url = new URL(location.href);
    url.hash = hash;
    history.replaceState(null, '', url);
  }
  function show(id) {
    document.querySelectorAll('[id$="_view"]').forEach((view) => view.classList.add('hidden'));
    const host = document.getElementById(id);
    if (host) host.classList.remove('hidden');
  }
  function datasetLines() {
    return (state.evidence.datasets || []).map((row) => '<li><b>' + esc(row.label) + '</b> ' + esc(row.updated) + (row.also ? ' <span class="foot">' + esc(row.also) + '</span>' : '') + ' <span class="foot">' + esc(row.file) + '</span></li>').join('');
  }
  function datasetBlock(open) {
    return '<details class="ms-fold"' + (open ? ' open' : '') + '><summary>' + esc(COPY.datasetsTitle) + '</summary><ul class="gh-dates">' + datasetLines() + '</ul></details>';
  }
  function activeLabel() {
    const set = state.scores.sets[state.setId];
    return set ? set.label : 'Current live weights';
  }
  function choose(id) {
    const set = state.scores.sets[id];
    if (!set) return;
    GroupModel.checkWeights(set.weights);
    state.setId = id;
    state.weights = {...set.weights};
    state.message = id === 'proposed' ? 'Proposed file weights loaded. Not agreed.' : 'Current live weights loaded.';
  }
  function remember(weights) {
    GroupModel.checkWeights(weights);
    state.weights = {...weights};
    state.message = 'Weights applied in this browser. They total 100.';
  }
  function resetActive() {
    choose(state.setId);
    state.message = state.setId === 'proposed' ? 'Proposed file weights restored. Not agreed.' : 'Current file weights restored.';
  }
  function settingsHtml() {
    const cfg = state.scores;
    const active = state.weights;
    const groups = cfg.groups.map((group) => {
      const points = group.keys.reduce((total, key) => total + active[key], 0);
      const inputs = group.keys.map((key) => {
        const test = cfg.tests.find((row) => row.key === key);
        return '<label>' + esc(test.label) + '<input id="mw_' + key + '" type="number" min="0" max="100" step="1" value="' + active[key] + '"> <small>points</small></label>';
      }).join('');
      return '<h3>' + esc(group.label) + ' <span class="foot">' + points + ' on this set</span></h3><div class="ms-weights">' + inputs + '</div>';
    }).join('');
    const rows = cfg.tests.map((test) => {
      const group = cfg.groups.find((item) => item.id === test.group);
      return '<tr><td class="l">' + esc(group.label) + '</td><td class="l">' + esc(test.label) + '</td><td>' + cfg.sets.current.weights[test.key] + '</td><td>' + cfg.sets.proposed.weights[test.key] + '</td></tr>';
    }).join('');
    const banner = state.setId === 'proposed'
      ? '<p class="gh-proposed"><b>Proposed weights. Not agreed.</b> Luke and Liza still have to confirm them.</p>'
      : '<p class="foot">Current live weights are in use. The proposed set is in the comparison and is not agreed.</p>';
    const thresholds = MarketScreen.state.thresholds;
    return '<details class="ms-fold"><summary>Scoring matrix · ' + esc(state.setId === 'proposed' ? 'Proposed weights, not agreed' : activeLabel()) + '</summary>' + banner
      + '<label>Weight set <select id="gh-set"><option value="current"' + (state.setId === 'current' ? ' selected' : '') + '>Current live weights</option><option value="proposed"' + (state.setId === 'proposed' ? ' selected' : '') + '>Proposed weights, not agreed</option></select></label>'
      + groups
      + '<details><summary>Current and proposed side by side</summary><div class="scroll"><table><thead><tr><th class="l">Group</th><th class="l">Test</th><th>Current</th><th>Proposed, not agreed</th></tr></thead><tbody>' + rows + '</tbody></table></div></details>'
      + '<details><summary>How scoring works today</summary><p>' + esc(cfg.engine) + '</p><p>' + esc(cfg.rationale.today) + '</p><p>' + esc(cfg.rationale.proposal) + '</p><p>' + esc(cfg.rationale.notThisScreen) + '</p><p>' + esc(cfg.thresholds.note) + '</p></details>'
      + '<div class="ctl"><label>Minimum trading years <input id="mt_years" type="number" min="0" value="' + thresholds.years + '"></label><label>Revenue £ <input id="mt_revenue" type="number" min="0" value="' + thresholds.revenue + '"></label><label>Net assets £ <input id="mt_assets" type="number" min="0" value="' + thresholds.assets + '"></label><label>Staff <input id="mt_staff" type="number" min="0" value="' + thresholds.staff + '"></label><label>Accounts age, months <input id="mt_accountsMaxMonths" type="number" min="1" value="' + thresholds.accountsMaxMonths + '"></label></div>'
      + '<p class="foot">' + esc(COPY.weightSession) + '</p><button class="btn" id="ms-apply" type="button">Apply matrix</button> <button class="btn sec" id="ms-reset" type="button">Reset this set</button><p role="status" id="ms-settings-status">' + esc(state.message) + '</p></details>';
  }
  window.GroupScores = {weights: () => ({...state.weights}), remember, resetActive, settingsHtml, message: () => state.message};

  function paint() {
    const nav = $('#nav2');
    if (!nav) return;
    const top = state.mode === 'directory' ? 'market' : state.mode;
    const items = [['board', 'Boardroom'], ['triage', 'Triage'], ['market', 'Market Screen'], ['partners', 'Partners'], ['analysis', 'Analysis Dashboard'], ['mack', 'Mack Living'], ['records', 'Records']];
    nav.innerHTML = '<div class="mainnav">' + items.map(([id, label]) => '<button type="button" class="mainb' + (top === id ? ' on' : '') + '" data-gh="' + id + '">' + label + '</button>').join('') + '</div><div id="gh-sub"></div>';
    nav.querySelectorAll('[data-gh]').forEach((button) => button.onclick = () => viewMode(button.dataset.gh));
    const sub = $('#gh-sub');
    if (top === 'market') {
      const topOn = state.mode === 'directory' && window.PartnersHub && PartnersHub.state.top;
      const buttons = [['market', 'Matrix', !state.shortlist && state.mode !== 'directory'], ['market/shortlist', 'Shortlist', state.shortlist], ['market/directory', 'Directory', state.mode === 'directory' && !topOn], ['market/top', 'Top 10', !!topOn]];
      sub.innerHTML = '<button type="button" class="subb" data-gh-go="board">Back to the boardroom</button>' + buttons.map(([hash, label, on]) => '<button type="button" class="subb' + (on ? ' on' : '') + '" data-gh-go="' + hash + '">' + label + '</button>').join('');
    } else if (top === 'analysis') {
      const evidenceOn = ['regions', 'top', 'lha', 'manchester', 'benchmarks'].includes(state.section) || String(state.section).indexOf('region/') === 0;
      const buttons = [['analysis/regions', 'Evidence', evidenceOn], ['records/frameworks', 'Framework records', false], ['records/opportunities', 'Opportunity records', false], ['records/workbook', 'Workbook', false]];
      sub.innerHTML = '<button type="button" class="subb" data-gh-go="board">Back to the boardroom</button>' + buttons.map(([hash, label, on]) => '<button type="button" class="subb' + (on ? ' on' : '') + '" data-gh-go="' + hash + '">' + label + '</button>').join('');
    } else if (top === 'records') {
      const buttons = [['records/position', 'Position', state.section === 'position'], ['records/assets', 'Assets', state.section === 'assets'], ['records/frameworks', 'Frameworks', state.section === 'frameworks'], ['records/opportunities', 'Opportunities', state.section === 'opportunities'], ['records/workbook', 'Workbook', state.section === 'workbook'], ['records/counterparties', 'Counterparties', state.section === 'counterparties']];
      sub.innerHTML = '<button type="button" class="subb" data-gh-go="board">Back to the boardroom</button>' + buttons.map(([hash, label, on]) => '<button type="button" class="subb' + (on ? ' on' : '') + '" data-gh-go="' + hash + '">' + label + '</button>').join('');
    } else if (top === 'partners') {
      const buttons = [['partners/demand', 'Demand', state.partnersView === 'demand'], ['partners/share', 'Market share', state.partnersView !== 'demand']];
      sub.innerHTML = '<button type="button" class="subb" data-gh-go="board">Back to the boardroom</button>' + buttons.map(([hash, label, on]) => '<button type="button" class="subb' + (on ? ' on' : '') + '" data-gh-go="' + hash + '">' + label + '</button>').join('');
    }
    else if (top === 'board' || top === 'triage') sub.innerHTML = '';
    else sub.innerHTML = '<button type="button" class="subb" data-gh-go="board">Back to the boardroom</button><span class="foot">' + esc(BoardroomModel.regionById(state.region).label) + ' only</span>';
    sub.querySelectorAll('[data-gh-go]').forEach((button) => button.onclick = () => viewMode(button.dataset.ghGo));
  }
  function brand() {
    const header = document.querySelector('header');
    if (!header) return;
    const mark = asset('laurito-lockup.png');
    header.innerHTML = '<div class="gh-brand"><a class="lc-brand" href="#board" id="gh-brand"><img src="' + esc(mark) + '" alt="Laurito Capital"></a><div class="gh-wordmark"><b>Mack Living</b></div></div><label class="gh-region">Area <select id="gh-region">' + BoardroomModel.REGIONS.map((row) => '<option value="' + row.id + '"' + (row.id === state.region ? ' selected' : '') + '>' + esc(row.label) + '</option>').join('') + '</select></label><a class="an-deals" href="https://pgrahamlc.github.io/ecosystem-deals/#entry/checklist" target="_blank" rel="noopener">Go / No-Go checklist</a><div id="status">Dated research, not credit approval</div>';
    $('#gh-brand').onclick = (event) => { event.preventDefault(); viewMode('board'); };
    $('#gh-region').onchange = () => setRegion($('#gh-region').value);
    document.title = 'Mack Living and Laurito Capital';
    const disclaimer = document.querySelector('aside.card');
    if (disclaimer) disclaimer.innerHTML = '<details><summary><b>Evidence only.</b> A blank is unknown, not a pass.</summary><p>' + esc(COPY.disclaimer) + '</p></details>';
  }
  function openMarket(shortlist) {
    state.mode = 'market';
    state.section = '';
    state.shortlist = !!shortlist;
    show('pscreen_view');
    paint();
    setHash(shortlist ? 'market/shortlist' : 'market');
    MarketScreen.render();
  }
  function openDirectory() {
    state.mode = 'directory';
    state.shortlist = false;
    previous('who');
    paint();
    setHash('market/directory');
  }
  function openMack(tail) {
    state.mode = 'mack';
    state.section = tail || '';
    state.shortlist = false;
    show('mack_view');
    renderMack();
    paint();
    setHash(tail ? 'mack/' + tail : 'mack');
    const anchor = tail === 'agenda' ? 'gh-agenda' : (tail ? 'ml-' + tail : '');
    if (anchor) { const node = document.getElementById(anchor); if (node) node.scrollIntoView({block:'start'}); }
  }
  function opportunityId(value) {
    return /^(GM|BR|GL)-[A-Z0-9-]+$/.test(value || '') ? value : '';
  }
  function openAnalysis(section) {
    const name = section || 'top';
    state.mode = 'analysis';
    state.section = name.indexOf('opportunities/') === 0 ? 'opportunities' : name;
    state.shortlist = false;
    if (name === 'frameworks') { previous('frameworks'); paint(); setHash('analysis/frameworks'); return; }
    if (name === 'opportunities' || name.indexOf('opportunities/') === 0) {
      const id = opportunityId(name.slice('opportunities/'.length));
      previous(id ? 'flow/' + id : 'flow');
      paint();
      setHash(id ? 'analysis/opportunities/' + id : 'analysis/opportunities');
      return;
    }
    if (name === 'workbook') { previous('sheets'); paint(); setHash('analysis/workbook'); return; }
    if (name === 'return') { previous('return'); paint(); setHash('analysis/return'); return; }
    show('analysis_view');
    renderAnalysis();
    paint();
    setHash(name === 'top' ? 'analysis' : 'analysis/' + name);
    const anchors = {contracts:'gh-contracts', competitors:'gh-competitors', regions:'gh-regions', lha:'gh-lha', manchester:'gh-manchester-cas', benchmarks:'gh-benchmarks'};
    const anchor = name.indexOf('region/') === 0 ? 'region-' + name.slice(7) : (anchors[name] || '');
    if (anchor) { const node = document.getElementById(anchor); if (node) node.scrollIntoView({block:'start'}); }
  }
  function dealField(label, value) {
    const text = value || MlCommercial.NOT_STATED;
    const blank = /not stated|not yet recorded|to confirm|not published/i.test(String(text));
    return '<div><dt>' + esc(label) + '</dt><dd class="' + (blank ? 'is-blank' : '') + '">' + esc(text) + '</dd></div>';
  }
  function renderMack() {
    const today = new Date().toISOString().slice(0, 10);
    const pack = MlCommercial.build({living: state.living, frameworks: {items: state.fwItems || []}, v4: state.v4, manchester: state.evidence && state.evidence.manchesterCas, today});
    const query = state.ml;
    const area = regionNow();
    const regionCards = MlCommercial.filterCards(pack.cards, {region: query.region, lease: '', status: ''});
    const summary = MlCommercial.summarise(regionCards, today);
    let visible = MlCommercial.sortCards(MlCommercial.filterCards(pack.cards, query), query.sort);
    if (query.focus) visible = visible.filter((row) => row.id === query.focus);
    const leases = countsOf(regionCards, (row) => row.leaseType);
    const statuses = countsOf(regionCards, (row) => row.bucket);
    const dated = regionCards.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.deadline || ''));
    const times = dated.map((row) => Date.parse(row.deadline));
    const min = times.length ? Math.min(...times) : 0;
    const span = times.length ? Math.max(1, Math.max(...times) - min) : 1;
    const timeline = dated.length ? '<div class="an-chart">' + dated.slice().sort((a, b) => a.deadline.localeCompare(b.deadline)).map((row) => {
      const left = (Date.parse(row.deadline) - min) / span * 92;
      return '<button type="button" class="bd-row' + (query.focus === row.id ? ' on' : '') + '" data-ml-focus="' + esc(row.id) + '"><span>' + esc(row.name) + '</span><i><b style="left:' + left + '%;width:8%"></b></i></button>';
    }).join('') + '</div>' : '<p class="bd-empty">No firm deadline is recorded in this area.</p>';
    const nearest = summary.nearest ? ukWhen(summary.nearest) : 'Not yet recorded';
    const host = $('#mack-body');
    host.innerHTML = '<div id="ml-charts"></div><div class="ms-hero"><p class="lc-kicker">Mack Living</p><h1>Lease picture for ' + esc(area.label) + '</h1><p class="lc-purpose">Length, rent, voids and repairs, shown only where a source states them. The area follows the header.</p></div>'
      + '<section class="card" id="ms-analytics">' + kpiRow([
        {label: 'Open records', value: String(summary.live)},
        {label: 'Nearest deadline', value: nearest},
        {label: 'Stated units', value: summary.units == null ? 'Not yet recorded' : String(summary.units)},
        {label: 'Longest stated term', value: summary.longest && summary.longest !== MlCommercial.NOT_STATED ? summary.longest : 'Not yet recorded'}
      ])
      + takeList([
        summary.live + ' open records in ' + area.label + '. Open excludes historical, forthcoming, appointed and to confirm rows.',
        summary.nearest ? 'The nearest dated deadline from today is ' + nearest + '.' : 'No deadline on or after today is recorded in this area.',
        (function () { const unitCards = regionCards.filter((row) => row.unitsNumber); return unitCards.length === 1 ? 'The only stated unit count in this view is ' + unitCards[0].unitsNumber + ' on ' + unitCards[0].name + '.' : (unitCards.length ? 'Stated unit counts in this view sum to ' + summary.units + '.' : 'No unit count is written on the records in this area.'); })()
      ])
      + '<div class="an-grid"><article><h2>Lease type</h2>' + barChart(leases, 'ml-lease', query.lease) + '</article><article><h2>Status</h2>' + barChart(statuses, 'ml-status', query.status) + '</article></div>'
      + '<h2>Deadlines</h2>' + timeline
      + (query.lease || query.status || query.focus ? '<p class="an-note"><button type="button" class="btn sec" id="ml-clear">Clear chart filter</button></p>' : '')
      + '</section>'
      + fold('gh-deals', 'Show detail', '<div class="ctl"><label>Sort <select id="ml-sort"><option value="deadline"' + (query.sort === 'deadline' ? ' selected' : '') + '>Deadline</option><option value="term"' + (query.sort === 'term' ? ' selected' : '') + '>Term length</option></select></label><span class="foot">' + visible.length + ' of ' + regionCards.length + ' in this area</span></div>'
        + (visible.length ? visible.map((row) => '<article class="gh-deal" id="ml-' + esc(row.id || '') + '"><div class="gh-deal-h"><h3>' + esc(row.name) + '</h3><span class="tag">' + esc(row.bucket) + '</span></div><p>' + esc(row.leaseType) + ', ' + esc(row.region) + ', ' + esc(row.source) + '</p><p class="foot">' + esc(row.status) + '</p><dl class="gh-deal-grid">' + dealField('Length', row.length) + dealField('Start', row.start) + dealField('End', row.end) + dealField('Breaks or extensions', row.breaks) + dealField('Rent basis', row.rentBasis) + dealField('Rent level', row.rentLevel) + dealField('Voids', row.voids) + dealField('Repairs', row.repairs) + dealField('Buyer', row.buyer) + dealField('Units sought', row.units) + dealField('Deadline', row.deadlineLabel) + '</dl><p><b>Next step. </b>' + esc(row.next) + '</p><p>BiP ' + ((row.bip || []).length ? row.bip.map((id) => '<button type="button" class="btn sec" data-bip="' + esc(id) + '">' + esc(id) + '</button>').join(' ') : esc(MlCommercial.NOT_STATED)) + '</p>' + (row.evidence ? '<details><summary>Source wording</summary><p>' + esc(row.evidence) + '</p></details>' : '') + '</article>').join('') : '<p class="bd-empty">No lease record matches this filter.</p>'), query.show)
      + fold('gh-agenda', 'Show Monday discussion', '<p>' + esc(state.monday.meeting.purpose) + '</p><ol>' + state.monday.agenda.map((item) => '<li><b>' + esc(item.item) + '</b><p>' + esc(item.note) + '</p></li>').join('') + '</ol><p class="foot">' + esc(state.monday.notesHelp) + '</p><label class="gh-notes">Shared file notes<textarea readonly>' + esc(state.monday.notes || '') + '</textarea></label><label class="gh-notes">' + esc(COPY.notesLocal) + '<textarea id="gh-local-notes">' + esc(state.localNotes) + '</textarea></label>', false);
    host.querySelectorAll('[data-bip]').forEach((button) => button.onclick = () => openBip(button.dataset.bip));
    host.querySelectorAll('[data-ml-lease]').forEach((button) => button.onclick = () => {
      state.ml.lease = state.ml.lease === button.dataset.mlLease ? '' : button.dataset.mlLease;
      state.ml.focus = '';
      state.ml.show = true;
      renderMack();
    });
    host.querySelectorAll('[data-ml-status]').forEach((button) => button.onclick = () => {
      state.ml.status = state.ml.status === button.dataset.mlStatus ? '' : button.dataset.mlStatus;
      state.ml.focus = '';
      state.ml.show = true;
      renderMack();
    });
    host.querySelectorAll('[data-ml-focus]').forEach((button) => button.onclick = () => {
      state.ml.focus = state.ml.focus === button.dataset.mlFocus ? '' : button.dataset.mlFocus;
      state.ml.show = true;
      renderMack();
    });
    const clearer = $('#ml-clear');
    if (clearer) clearer.onclick = () => { state.ml.lease = ''; state.ml.status = ''; state.ml.focus = ''; state.ml.show = false; renderMack(); };
    mountCharts(host, BoardroomModel.build(boardInput()), ['gaps']);
    const sort = $('#ml-sort');
    if (sort) sort.onchange = (event) => { state.ml.sort = event.target.value; state.ml.show = true; renderMack(); };
    const box = $('#gh-local-notes');
    if (box) box.oninput = () => { state.localNotes = box.value; try { localStorage.setItem(NOTES_KEY, box.value); } catch (error) {} };
    if (query.show) { const node = document.getElementById('gh-deals'); if (node) node.open = true; }
  }
  function lhaTable(rows) {
    return '<div class="scroll"><table id="lha-table"><thead><tr><th class="l">BRMA</th><th>Shared</th><th>1 bed</th><th>2 bed</th><th>3 bed</th><th>4 bed</th></tr></thead><tbody>'
      + rows.map((row) => '<tr><td class="l">' + esc(row.name) + '<small>' + esc(row.country) + '</small></td><td>' + money(row.SAR) + '</td><td>' + money(row['1']) + '</td><td>' + money(row['2']) + '</td><td>' + money(row['3']) + '</td><td>' + money(row['4']) + '</td></tr>').join('')
      + '</tbody></table></div>';
  }
  function renderAnalysis() {
    const area = regionNow();
    const compName = competitorRegionName(area.id);
    const frameworks = frameworksHere();
    const statuses = countsOf(frameworks, (item) => item.status_n || 'Not yet recorded');
    const allComps = (state.competitors && state.competitors.competitors) || [];
    const comps = GroupModel.filterCompetitors(allComps, compName);
    const types = countsOf(comps, (row) => row.type);
    const withBip = comps.filter((row) => (row.bip || []).length).length;
    const benches = (state.evidence.benchmarks || []).filter((row) => row.regionId === area.id);
    const missing = benches.filter((row) => row.value === 'to be supplied');
    const lhaNames = BoardroomModel.LHA_NAMES[area.id] || [];
    const lhaRows = lhaNames.map((label) => (state.lha.rates || []).find((row) => row.name === label && row.country === (area.country || 'England'))).filter(Boolean);
    const lhaBars = lhaRows.filter((row) => typeof row['2'] === 'number').map((row) => ({id: row.name, label: row.name, amount: row['2'], text: money(row['2'])}));
    const open = state.ax.open || (['lha', 'benchmarks', 'competitors'].includes(state.section) ? state.section : '');
    const fwShown = state.ax.status ? frameworks.filter((item) => (item.status_n || 'Not yet recorded') === state.ax.status) : frameworks;
    const compShown = state.ax.type ? comps.filter((row) => row.type === state.ax.type) : comps;
    const lhaShown = state.ax.brma ? lhaRows.filter((row) => row.name === state.ax.brma) : lhaRows;
    const topStatus = statuses[0];
    const bip = state.evidence.bip;
    let benchLine = !benches.length ? 'No commercial benchmark is recorded for this area.' : (missing.length ? missing.map((row) => row.topic).join(' and ') + (missing.length > 1 ? ' are still to be supplied.' : ' is still to be supplied.') : 'Every recorded benchmark in this area has a cited figure.');
    if (area.id === 'BRS' && state.ons && state.ons.areas && state.ons.areas['Bristol, City of']) benchLine += ' The council rent table and the ONS ' + ((state.ons.areas['Bristol, City of'] || {}).month || 'latest') + ' Bristol rents are different series, and the figures do not match.';
    const host = $('#analysis-body');
    host.innerHTML = '<div class="ms-hero"><p class="lc-kicker">Analysis Dashboard</p><h1>Evidence for ' + esc(area.label) + '</h1><p class="lc-purpose">Framework status, competitors and the LHA spread for this area. Lease cards stay on Mack Living. Rent gap stays on the boardroom.</p></div>'
      + '<section class="card" id="ms-analytics">' + kpiRow([
        {label: 'Framework records', value: String(frameworks.length)},
        {label: 'Competitors', value: String(comps.length)},
        {label: 'Competitors with a BiP award', value: String(withBip)},
        {label: 'Last BiP check', value: bip && (bip.refreshChecked || bip.built) ? ukWhen([bip.built, bip.refreshChecked].filter(Boolean).sort().pop()) : 'Not yet recorded'}
      ])
      + takeList([
        topStatus ? topStatus.count + ' of ' + frameworks.length + ' framework records that list ' + area.label + ' are ' + topStatus.label + '.' : 'No framework record lists ' + area.label + '.',
        comps.length + ' competitors are recorded for ' + (compName || area.label) + '. ' + (withBip === 1 ? '1 of them links a BiP award.' : withBip + ' of them link a BiP award.'),
        benchLine
      ])
      + '<div class="an-grid"><article><h2>Framework status</h2>' + barChart(statuses, 'an-status', state.ax.status) + '</article><article><h2>Competitor type</h2>' + barChart(types, 'an-type', state.ax.type) + '</article></div>'
      + '<h2>2 bed LHA in this area</h2>' + valueChart(lhaBars, 'an-brma', state.ax.brma)
      + '<p class="foot">DWP Universal Credit 2026/27 monthly rates. The boardroom shows one reference row. This chart is the 2 bed rate for each BRMA named for the area.</p>'
      + (bip ? '<p class="foot">BiP awards and spend stay on Framework records. Last build ' + esc(bip.built) + '.</p><button type="button" class="btn sec" data-gh-go="records/frameworks">' + esc(COPY.bipOpen) + '</button>' : '')
      + (state.ax.status || state.ax.type || state.ax.brma ? '<p class="an-note"><button type="button" class="btn sec" id="an-clear">Clear chart filter</button></p>' : '')
      + '</section>'
      + fold('gh-frameworks', 'Show detail', '<p class="foot">' + fwShown.length + ' framework records. ' + fwShown.filter((item) => TriageModel.frameworkUnverified(item)).length + ' are unverified. File ' + esc(state.frameworksUpdated) + '.</p><div class="scroll"><table><thead><tr><th class="l">Framework</th><th class="l">Status</th><th class="l">Record</th><th class="l">Route</th></tr></thead><tbody>'
        + fwShown.map((item) => '<tr><td class="l">' + shown(item.name) + '</td><td class="l">' + shown(item.status_n || 'Not yet recorded') + '</td><td class="l"><span class="' + (TriageModel.frameworkUnverified(item) ? 'is-blank' : '') + '">' + (TriageModel.frameworkUnverified(item) ? 'Unverified' : 'Confirmed') + '</span></td><td class="l">' + shown(item.investor_route || 'Not yet recorded') + '</td></tr>').join('')
        + '</tbody></table></div><p><button type="button" class="btn sec" data-gh-go="records/frameworks">Open the full framework records</button></p>', open === 'frameworks' || !!state.ax.status)
      + fold('gh-competitors', 'Show competitor detail', '<p class="foot">' + esc(COPY.competitorsIntro) + '</p>' + (compShown.length ? compShown.map((row) => {
        const awards = (row.bip || []).map((id) => '<button type="button" class="btn sec" data-bip="' + esc(id) + '">' + esc(id) + '</button>').join(' ');
        const opps = (row.competesOn || []).map((link) => link.id ? '<b>' + esc(link.id) + '</b> ' + esc(link.name) : esc(link.name) + ' <span class="foot">' + esc(COPY.noCurrentOpp) + '</span>').join('<br>');
        return '<article class="gh-comp"><h3>' + esc(row.name) + ' <span class="foot">' + esc(row.id) + '</span></h3><p>' + esc(row.entity || 'Not yet recorded') + '</p><p>' + esc(row.type) + '</p><p>BiP awards ' + (awards || 'Not yet recorded') + '</p><p>Competes on<br>' + (opps || 'Not yet recorded') + '</p><details><summary>Note</summary><p>' + shownText(row.note) + (row.also ? '</p><p class="foot">' + shownText(row.also) : '') + '</p></details></article>';
      }).join('') : '<p class="bd-empty">No competitor is recorded for this area.</p>'), open === 'competitors' || !!state.ax.type)
      + fold('gh-lha', 'Show LHA detail', '<p>' + esc(state.evidence.lha.guidance) + '</p>' + (lhaShown.length ? lhaTable(lhaShown) : '<p class="bd-empty">Not yet recorded</p>') + '<p><a href="' + esc(state.evidence.lha.publicationUrl) + '" target="_blank" rel="noopener">GOV.UK publication</a></p>', open === 'lha' || !!state.ax.brma)
      + fold('gh-benchmarks', 'Show benchmark detail', '<p>' + esc(COPY.benchmarksIntro) + '</p>' + (benches.length ? '<div class="scroll"><table><thead><tr><th class="l">Benchmark</th><th class="l">Figure</th><th class="l">Source</th><th>Date</th></tr></thead><tbody>'
        + benches.map((row) => '<tr><td class="l">' + esc(row.topic) + '</td><td class="l">' + esc(row.value) + '</td><td class="l">' + (row.sourceUrl ? '<a href="' + esc(row.sourceUrl) + '" target="_blank" rel="noopener">' + esc(row.sourceTitle || row.sourceUrl) + '</a>' : 'Not yet recorded') + '</td><td>' + esc(row.observedAt || 'Not yet recorded') + '</td></tr><tr><td class="l foot" colspan="4">' + esc(row.note || '') + '</td></tr>').join('')
        + '</tbody></table></div>' : '<p class="bd-empty">Not yet recorded</p>'), open === 'benchmarks');
    host.querySelectorAll('[data-gh-go]').forEach((button) => button.onclick = () => viewMode(button.dataset.ghGo));
    host.querySelectorAll('[data-bip]').forEach((button) => button.onclick = () => openBip(button.dataset.bip));
    host.querySelectorAll('[data-an-status]').forEach((button) => button.onclick = () => {
      state.ax.status = state.ax.status === button.dataset.anStatus ? '' : button.dataset.anStatus;
      state.ax.open = state.ax.status ? 'frameworks' : '';
      renderAnalysis();
    });
    host.querySelectorAll('[data-an-type]').forEach((button) => button.onclick = () => {
      state.ax.type = state.ax.type === button.dataset.anType ? '' : button.dataset.anType;
      state.ax.open = state.ax.type ? 'competitors' : '';
      renderAnalysis();
    });
    host.querySelectorAll('[data-an-brma]').forEach((button) => button.onclick = () => {
      state.ax.brma = state.ax.brma === button.dataset.anBrma ? '' : button.dataset.anBrma;
      state.ax.open = state.ax.brma ? 'lha' : '';
      renderAnalysis();
    });
    const clearer = $('#an-clear');
    if (clearer) clearer.onclick = () => { state.ax = {status:'', type:'', brma:'', open:''}; renderAnalysis(); };
    mountCharts(host, BoardroomModel.build(boardInput()), ['kpis', 'heatmap', 'gaps', 'gantt', 'donut', 'concentration', 'bubbles', 'partners']);
  }
  async function openBip(id) {
    state.mode = 'analysis';
    state.section = 'frameworks';
    state.shortlist = false;
    previous('frameworks');
    paint();
    setHash('analysis/frameworks');
    for (let i = 0; i < 40; i++) {
      const chip = document.querySelector('[data-rec="BIP:' + id + '"]');
      if (chip) { chip.scrollIntoView({block:'center'}); return; }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  function competitorSection() {
    const all = (state.competitors && state.competitors.competitors) || [];
    const regions = [...new Set(all.map((row) => row.region))].sort((a, b) => a.localeCompare(b, 'en'));
    const shown = GroupModel.filterCompetitors(all, state.compRegion);
    const cards = shown.map((row) => {
      const awards = (row.bip || []).map((id) => '<button type="button" class="btn sec" data-bip="' + esc(id) + '">' + esc(id) + '</button>').join(' ');
      const opps = (row.competesOn || []).map((link) => link.id ? '<b>' + esc(link.id) + '</b> ' + esc(link.name) : esc(link.name) + ' <span class="foot">' + esc(COPY.noCurrentOpp) + '</span>').join('<br>');
      return '<article class="gh-comp"><h3>' + esc(row.name) + ' <span class="foot">' + esc(row.id) + '</span></h3><p>' + esc(row.entity || COPY.blank) + '</p><p>' + esc(row.region) + ' · ' + esc(row.type) + '</p><p>BiP awards ' + (awards || esc(COPY.blank)) + '</p><p>Competes on<br>' + (opps || esc(COPY.blank)) + '</p><details><summary>Note</summary><p>' + shownText(row.note) + (row.also ? '</p><p class="foot">' + shownText(row.also) : '') + '</p></details></article>';
    }).join('');
    return '<section class="card" id="gh-competitors"><h2>' + esc(COPY.competitorsTitle) + '</h2><p>' + esc(COPY.competitorsIntro) + '</p><p class="foot">File ' + esc((state.competitors && state.competitors.updated) || '') + '.</p><div class="ctl"><label>Region <select id="gh-comp-region"><option value="">All regions</option>' + regions.map((region) => '<option value="' + esc(region) + '"' + (state.compRegion === region ? ' selected' : '') + '>' + esc(region) + '</option>').join('') + '</select></label><span class="foot">' + shown.length + ' of ' + all.length + ' shown</span></div>' + cards + '</section>';
  }
  function shownText(value) { return shown(value || COPY.blank); }
  function bipBlock(bip) {
    const last = [bip.built, bip.refreshChecked].filter(Boolean).sort().pop() || bip.built;
    const age = Math.floor((Date.now() - new Date(last + 'T00:00:00').getTime()) / 86400000);
    const stale = age > 7 ? '<p class="gh-proposed">Last BiP check ' + esc(last) + ' is ' + age + ' days old. Treat the awards and spend as dated.</p>' : '<p class="foot">Last BiP check ' + esc(last) + '. Spend samples can be older; see each record.</p>';
    return '<section class="card" id="gh-bip"><h2>' + esc(COPY.bipTitle) + '</h2><p>' + esc(bip.source) + '</p><p>' + esc(bip.where) + '</p><p class="foot">Refresh overlay checked ' + esc(bip.refreshChecked) + '.</p>' + stale + '<button type="button" class="btn sec" data-gh-go="' + esc(bip.view) + '">' + esc(COPY.bipOpen) + '</button></section>';
  }
  function decorateMarket() {
    const host = $('#ps_body');
    const hero = host && host.querySelector('.ms-hero');
    if (host && !host.querySelector('.an-pack-wrap')) mountCharts(host, BoardroomModel.build(boardInput()), ['heatmap', 'gaps']);
    if (!hero || host.querySelector('#gh-market-extra')) return;
    const setNote = state.setId === 'proposed' ? 'Proposed weights, not agreed.' : 'Current live weights.';
    const bip = state.evidence && state.evidence.bip;
    const anchor = host.querySelector('#ms-analytics') || hero;
    anchor.insertAdjacentHTML('beforeend', '<div id="gh-market-extra">' + (state.shortlist ? '<p class="gh-proposed">' + esc(COPY.shortlist) + (host.querySelectorAll('#ms-matrix tbody tr').length ? '' : ' ' + esc(COPY.shortlistEmpty)) + '</p>' : '') + '<p class="foot"><b>' + esc(COPY.weightsInUse) + '.</b> ' + esc(setNote) + '</p>' + (bip ? '<p class="foot">BiP awards stay on Framework records. Last build ' + esc(bip.built) + '.</p><button type="button" class="btn sec" data-gh-go="records/frameworks">' + esc(COPY.bipOpen) + '</button>' : '') + '</div>');
    const select = $('#gh-set');
    if (select) select.onchange = () => { choose(select.value); MarketScreen.render(); };
    host.querySelectorAll('#gh-market-extra [data-gh-go]').forEach((button) => button.onclick = () => viewMode(button.dataset.ghGo));
  }

  function saveChecklist() {
    try { localStorage.setItem(CHECKLIST_KEY, ChecklistModel.serialise(checklistDoc)); } catch (error) {}
  }
  function storedChecklist(seed) {
    const seeded = ChecklistModel.fromSeed(seed);
    try {
      const raw = localStorage.getItem(CHECKLIST_KEY);
      if (!raw) return seeded;
      const parsed = ChecklistModel.parseImport(raw);
      return parsed.error ? seeded : parsed.state;
    } catch (error) {
      return seeded;
    }
  }
  function checklistCount(done, total) {
    return done + ' of ' + total + ' done';
  }
  function checklistLink(link) {
    if (link.hash) return '<button type="button" class="btn sec" data-gh-go="' + esc(link.hash) + '">' + esc(link.label) + '</button>';
    return '<a class="btn sec" href="' + esc(link.href) + '" target="_blank" rel="noopener">' + esc(link.label) + '</a>';
  }
  function renderChecklist() {
    const host = $('#checklist-body');
    if (!host) return;
    if (!checklistDoc || !window.ChecklistModel) {
      host.innerHTML = '<p role="status">Loading the checklist...</p>';
      return;
    }
    const summary = ChecklistModel.summarise(checklistDoc);
    const statuses = ChecklistModel.STATUSES;
    const sections = checklistDoc.workstreams.map((ws) => {
      const count = summary.streams.find((row) => row.id === ws.id) || {done:0, total:0, percent:0};
      const items = ws.items.map((item) => {
        const options = statuses.map((row) => '<option value="' + row.id + '"' + (item.status === row.id ? ' selected' : '') + '>' + row.label + '</option>').join('');
        const links = (item.links || []).map(checklistLink).join('');
        return '<article class="gn-item' + (item.done ? ' done' : '') + '" id="gn-item-' + esc(ws.id) + '-' + esc(item.id) + '">'
          + '<div class="gn-top"><label class="gn-check"><input type="checkbox" data-gn-done="' + esc(ws.id) + '" data-gn-item="' + esc(item.id) + '"' + (item.done ? ' checked' : '') + '> Done</label>'
          + '<p class="gn-q">' + esc(item.text) + '</p></div>'
          + '<div class="gn-meta"><label>Status <select data-gn-status="' + esc(ws.id) + '" data-gn-item="' + esc(item.id) + '">' + options + '</select></label>'
          + '<label>Owner <input data-gn-owner="' + esc(ws.id) + '" data-gn-item="' + esc(item.id) + '" value="' + esc(item.owner) + '" placeholder="Name" autocomplete="off"></label>'
          + '<button type="button" class="btn sec" data-gn-del="' + esc(ws.id) + '" data-gn-item="' + esc(item.id) + '">Delete</button></div>'
          + '<label class="gn-notes">Notes or answer <textarea data-gn-notes="' + esc(ws.id) + '" data-gn-item="' + esc(item.id) + '" placeholder="Short answer">' + esc(item.notes) + '</textarea></label>'
          + (links ? '<div class="gn-links">' + links + '</div>' : '')
          + '</article>';
      }).join('');
      return '<section class="card" id="gn-' + esc(ws.id) + '"><div class="gn-ws-h"><h2>' + esc(ws.title) + '</h2><p class="foot" id="gn-prog-' + esc(ws.id) + '">' + checklistCount(count.done, count.total) + '</p></div>'
        + '<div class="gn-bar" aria-hidden="true"><span style="width:' + count.percent + '%"></span></div>'
        + items
        + '<form class="gn-add" data-gn-add="' + esc(ws.id) + '"><input placeholder="New checklist item" aria-label="New item in ' + esc(ws.title) + '" autocomplete="off"><button class="btn" type="submit">Add item</button></form>'
        + '<details><summary class="foot">Remove this workstream</summary><button type="button" class="btn sec" data-gn-del-ws="' + esc(ws.id) + '">Delete workstream</button></details>'
        + '</section>';
    }).join('');
    host.innerHTML = '<div class="ms-hero"><p class="lc-kicker">Go / No-Go</p><h1>Go / No-Go Checklist</h1><p class="lc-purpose">' + esc(checklistMeta.purpose) + '</p></div>'
      + '<div class="kpis"><div class="kpi"><small>Overall</small><b id="gn-overall">' + checklistCount(summary.done, summary.total) + '</b></div>'
      + summary.streams.map((row) => '<div class="kpi"><small>' + esc(row.title) + '</small><b>' + checklistCount(row.done, row.total) + '</b></div>').join('')
      + '</div>'
      + sections
      + '<section class="card" id="gn-share"><h2>Add a workstream</h2><form class="gn-add" id="gn-add-ws"><input id="gn-ws-name" placeholder="New workstream name" aria-label="New workstream name" autocomplete="off"><button class="btn" type="submit">Add workstream</button></form>'
      + '<div class="gn-tools"><button type="button" class="btn sec" id="gn-export">Export JSON</button><button type="button" class="btn sec" id="gn-import-btn">Import JSON</button><input id="gn-import" type="file" accept="application/json,.json" hidden></div>'
      + '<p role="status" id="gn-msg">' + esc(checklistMessage) + '</p>'
      + '<p class="foot">' + esc(checklistMeta.storageNote) + '</p></section>';
    wireChecklist(host);
  }
  function wireChecklist(host) {
    const say = (text) => { const msg = $('#gn-msg'); if (msg) msg.textContent = text; };
    host.querySelectorAll('[data-gh-go]').forEach((button) => button.onclick = () => viewMode(button.dataset.ghGo));
    host.querySelectorAll('[data-gn-done]').forEach((box) => box.onchange = () => {
      checklistMessage = '';
      checklistDoc = ChecklistModel.setDone(checklistDoc, box.dataset.gnDone, box.dataset.gnItem, box.checked);
      saveChecklist();
      renderChecklist();
    });
    host.querySelectorAll('[data-gn-status]').forEach((select) => select.onchange = () => {
      checklistMessage = '';
      checklistDoc = ChecklistModel.setStatus(checklistDoc, select.dataset.gnStatus, select.dataset.gnItem, select.value);
      saveChecklist();
      renderChecklist();
    });
    host.querySelectorAll('[data-gn-owner]').forEach((input) => input.oninput = () => {
      checklistDoc = ChecklistModel.setField(checklistDoc, input.dataset.gnOwner, input.dataset.gnItem, 'owner', input.value);
      saveChecklist();
    });
    host.querySelectorAll('[data-gn-notes]').forEach((input) => input.oninput = () => {
      checklistDoc = ChecklistModel.setField(checklistDoc, input.dataset.gnNotes, input.dataset.gnItem, 'notes', input.value);
      saveChecklist();
    });
    host.querySelectorAll('[data-gn-del]').forEach((button) => button.onclick = () => {
      checklistMessage = '';
      checklistDoc = ChecklistModel.deleteItem(checklistDoc, button.dataset.gnDel, button.dataset.gnItem).state;
      saveChecklist();
      renderChecklist();
    });
    host.querySelectorAll('[data-gn-del-ws]').forEach((button) => button.onclick = () => {
      checklistMessage = '';
      checklistDoc = ChecklistModel.deleteWorkstream(checklistDoc, button.dataset.gnDelWs).state;
      saveChecklist();
      renderChecklist();
      paint();
    });
    host.querySelectorAll('form[data-gn-add]').forEach((form) => form.onsubmit = (event) => {
      event.preventDefault();
      const result = ChecklistModel.addItem(checklistDoc, form.dataset.gnAdd, form.querySelector('input').value);
      checklistMessage = result.error || '';
      if (result.error) { say(result.error); return; }
      checklistDoc = result.state;
      saveChecklist();
      renderChecklist();
    });
    const addWs = $('#gn-add-ws');
    if (addWs) addWs.onsubmit = (event) => {
      event.preventDefault();
      const result = ChecklistModel.addWorkstream(checklistDoc, $('#gn-ws-name').value);
      checklistMessage = result.error || '';
      if (result.error) { say(result.error); return; }
      checklistDoc = result.state;
      saveChecklist();
      renderChecklist();
      paint();
    };
    const exportBtn = $('#gn-export');
    if (exportBtn) exportBtn.onclick = () => {
      const blob = new Blob([ChecklistModel.serialise(checklistDoc)], {type:'application/json'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'go-no-go-checklist.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    const importBtn = $('#gn-import-btn');
    const importFile = $('#gn-import');
    if (importBtn && importFile) {
      importBtn.onclick = () => importFile.click();
      importFile.onchange = () => {
        const file = importFile.files && importFile.files[0];
        importFile.value = '';
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const parsed = ChecklistModel.parseImport(String(reader.result || ''));
          if (parsed.error) { checklistMessage = parsed.error; renderChecklist(); return; }
          checklistDoc = parsed.state;
          checklistMessage = 'Checklist replaced from the file.';
          saveChecklist();
          renderChecklist();
          paint();
        };
        reader.readAsText(file);
      };
    }
  }
  function openChecklist(tail) {
    state.mode = 'checklist';
    state.section = tail || '';
    state.shortlist = false;
    show('checklist_view');
    renderChecklist();
    paint();
    setHash(tail ? 'checklist/' + tail : 'checklist');
    if (tail) { const node = document.getElementById('gn-' + tail); if (node) node.scrollIntoView({block:'start'}); }
  }

  function leaveBoard() {
    document.body.classList.remove('bd-on', 'bd-present');
  }
  function positionData() {
    const file = (state.positionFile && state.positionFile.regions) || {};
    let local = {};
    try { local = JSON.parse(localStorage.getItem('gh-position') || '{}'); } catch (error) { local = {}; }
    const merged = {};
    for (const region of BoardroomModel.REGIONS) {
      const base = file[region.id] || {};
      const saved = local[region.id] || {};
      merged[region.id] = Object.assign({}, base, saved, {omr: Object.assign({}, base.omr || {}, saved.omr || {})});
    }
    return merged;
  }
  function applyRegion() {
    const region = BoardroomModel.regionById(state.region);
    state.ml.region = region.id === 'National' ? '' : region.id;
    if (typeof FWF !== 'undefined') FWF.reg = region.id === 'National' ? '' : region.id;
    if (window.MarketScreen && MarketScreen.state) MarketScreen.state.city = region.city || '';
    if (window.PartnersHub && PartnersHub.state) PartnersHub.state.city = region.city || '';
    state.flowSynced = false;
  }
  function setRegion(id) {
    state.region = id;
    state.boardPick = '';
    state.ax = {status:'', type:'', brma:'', open:''};
    state.ml.focus = '';
    state.ml.lease = '';
    state.ml.status = '';
    state.ml.show = false;
    state.recOpen = '';
    state.watchOpen = '';
    state.sharePick = '';
    state.shareGroup = '';
    try { localStorage.setItem('gh-region', id); } catch (error) {}
    applyRegion();
    if (window.MarketScreen) {
      MarketScreen.state.testKey = '';
      MarketScreen.state.detailOpen = false;
      if (!state.shortlist) MarketScreen.state.status = '';
    }
    const header = document.getElementById('gh-region');
    if (header) header.value = id;
    if (state.mode === 'board') renderBoard();
    else if (state.mode === 'triage') renderTriage();
    else if (state.mode === 'partners') renderPartners();
    else if (state.mode === 'mack') renderMack();
    else if (state.mode === 'analysis') renderAnalysis();
    else if (state.mode === 'market' && window.MarketScreen) MarketScreen.render();
    else if (state.mode === 'records') viewMode('records/' + (state.section || 'position'));
    else if (state.mode === 'directory') viewMode(window.PartnersHub && PartnersHub.state.top ? 'market/top' : 'market/directory');
  }
  function tuck(root, selector, marker) {
    const node = root && root.querySelector(selector);
    if (!node || root.querySelector('[data-tuck="' + marker + '"]')) return false;
    const details = document.createElement('details');
    details.className = 'ms-fold';
    details.dataset.tuck = marker;
    details.innerHTML = '<summary>Show detail</summary>';
    node.parentNode.insertBefore(details, node);
    details.appendChild(node);
    return true;
  }
  function chartInto(host, rows, onPick) {
    if (!host || host.querySelector('.an-chart') || !rows.length) return;
    const box = document.createElement('div');
    box.className = 'an-chart';
    box.innerHTML = barChart(rows, 'tuck', '');
    host.insertBefore(box, host.firstChild);
    box.querySelectorAll('[data-tuck]').forEach((button) => button.onclick = () => onPick(button.dataset.tuck));
  }
  function tuckFrameworks() {
    const root = document.getElementById('fw_body');
    if (!root) return;
    const fw = document.getElementById('fw_reg');
    if (fw && typeof FWF !== 'undefined' && fw.value !== (FWF.reg || '')) fw.value = FWF.reg || '';
    const pieces = ['[data-v4-fw]', '[data-v4-fw2]', '.opgrid'].map((selector) => root.querySelector(selector));
    const lease = root.querySelector('#fwlt');
    if (lease) pieces.push(lease.closest('.card'));
    const loose = pieces.filter((node) => node && !node.closest('details'));
    if (!loose.length) return;
    let details = root.querySelector('details[data-tuck="fw"]');
    if (!details) {
      details = document.createElement('details');
      details.className = 'ms-fold';
      details.dataset.tuck = 'fw';
      details.innerHTML = '<summary>Show detail</summary>';
      const anchor = root.querySelector('#fw_detail');
      if (anchor && !anchor.closest('details')) root.insertBefore(details, anchor);
      else root.appendChild(details);
    }
    loose.forEach((node) => details.appendChild(node));
  }
  function tuckFlow() {
    const root = document.getElementById('flow_body');
    if (!root || !root.querySelector('#pf-table')) return;
    const select = root.querySelector('#pf-region');
    const want = {GM: 'Greater Manchester', BRS: 'Bristol', GLOS: 'Gloucestershire', National: ''}[state.region] || '';
    if (!state.flowSynced && select && [...select.options].some((option) => option.value === want) && select.value !== want) {
      state.flowSynced = true;
      select.value = want;
      select.dispatchEvent(new Event('change'));
      return;
    }
    state.flowSynced = true;
    if (root.querySelector('[data-tuck="flow"]')) return;
    const counts = new Map();
    root.querySelectorAll('#pf-table tbody tr').forEach((row) => {
      const badge = row.querySelector('.tag');
      const label = badge ? badge.textContent : 'Not yet recorded';
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    const rows = [...counts.entries()].map(([label, count]) => ({id: label, label, count})).sort((a, b) => b.count - a.count);
    const intro = root.querySelector('.pf-intro');
    if (intro) chartInto(intro, rows, (label) => {
      const map = {'Gate failed': 'failed', 'Demand paused': 'paused', 'Some demand paused': 'paused', 'Review overdue': 'review'};
      const filter = root.querySelector('#pf-filter');
      if (!filter) return;
      filter.value = map[label] || '';
      filter.dispatchEvent(new Event('change'));
    });
    tuck(root, '#pf-table', 'flow');
  }
  function tuckWho() {
    const root = document.getElementById('who_body');
    if (!root || !root.querySelector('#who-table') || root.querySelector('[data-tuck="who"]')) return;
    const card = root.querySelector('.card');
    if (card) {
      const counts = [...root.querySelectorAll('.kpi')].map((kpi) => ({id: kpi.querySelector('small') ? kpi.querySelector('small').textContent : '', label: kpi.querySelector('small') ? kpi.querySelector('small').textContent : '', count: Number(kpi.querySelector('b') && kpi.querySelector('b').textContent) || 0}));
      chartInto(card, counts.filter((row) => row.count), (label) => {
        const button = [...root.querySelectorAll('[data-seg]')].find((item) => item.textContent.indexOf(label.split(' ')[0]) === 0 || item.textContent.indexOf(label) !== -1);
        if (button) button.click();
      });
    }
    tuck(root, '#who-table', 'who');
  }
  function tuckSheets() {
    const root = document.getElementById('sheets_body');
    if (!root || !root.querySelector('#sheets_table') || !window.SHEETBOOKS) return;
    const book = window.SHEETBOOKS.books[Number(document.querySelector('#sheets_book') && document.querySelector('#sheets_book').value) || 0];
    if (book && !root.querySelector('.an-chart')) {
      const rows = book.sheets.map((sheet) => ({id: sheet.name, label: sheet.name, count: (sheet.rows || []).length}));
      const card = root.querySelector('.card');
      chartInto(card || root, rows, (name) => {
        const sheet = document.querySelector('#sheets_sheet');
        if (!sheet) return;
        const option = [...sheet.options].find((item) => item.textContent === name);
        if (!option) return;
        sheet.value = option.value;
        sheet.dispatchEvent(new Event('change'));
      });
    }
    tuck(root, '#sheets_table', 'sheets');
  }
  function watchSheets() {
    ['fw_body', 'flow_body', 'who_body', 'sheets_body'].forEach((id) => {
      const node = document.getElementById(id);
      if (!node || node.dataset.watch) return;
      node.dataset.watch = '1';
      new MutationObserver(() => {
        if (id === 'fw_body') tuckFrameworks();
        if (id === 'flow_body') tuckFlow();
        if (id === 'who_body') tuckWho();
        if (id === 'sheets_body') tuckSheets();
      }).observe(node, {childList: true});
    });
  }
  function togglePresent() {
    const on = document.body.classList.toggle('bd-present');
    if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    document.body.classList.remove('bd-present');
    const button = document.getElementById('bd-present');
    if (button) button.textContent = 'Present';
  });
  function boardInput() {
    return {today: new Date().toISOString().slice(0, 10), region: state.region, frameworks: {items: state.fwItems || []}, v4: state.v4, lha: state.lha, position: positionData(), ons: state.ons, auctions: state.auctions, hurdle: state.hurdle, signals: state.signals};
  }
  function chartPack(built) {
    if (!window.AnalyticsModel) return null;
    return AnalyticsModel.build({
      today: built.today,
      region: built.region && BoardroomModel.regionById(built.region.id),
      lha: state.lha,
      ons: state.ons,
      schemes: built.schemes,
      rates: built.rates,
      bip: state.v4 && state.v4.bip,
      opps: state.v4 && state.v4.opps,
      auctions: state.auctions,
      hurdle: state.hurdle,
      signals: state.signals
    });
  }
  function mountCharts(host, built, focus) {
    if (!host || !window.AnalyticsUI) return;
    const pack = chartPack(built);
    if (!pack) return;
    const html = AnalyticsUI.html(pack, focus);
    const slot = host.querySelector('#ml-charts, #rec-charts');
    if (slot) {
      slot.innerHTML = html;
      AnalyticsUI.bind(slot, setRegion);
      return;
    }
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    const node = wrap.firstElementChild;
    host.insertBefore(node, host.firstChild);
    AnalyticsUI.bind(node, setRegion);
  }
  function watchFor(screen, regionId) {
    const extra = TriageModel.signalItems ? TriageModel.signalItems(state.signals, regionId) : [];
    return TriageModel.mergeWatch ? TriageModel.mergeWatch(screen.watch, extra) : screen.watch;
  }
  async function refreshAuctions() {
    if (!window.AuctionCounts) return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      const [lotsRes, gatesRes] = await Promise.all([
        fetch(AuctionCounts.LIVE, {cache: 'no-store'}),
        fetch('https://raw.githubusercontent.com/pgrahamLC/ecosystem-deals/main/data/market-entry/gates.json', {cache: 'no-store'})
      ]);
      if (lotsRes.ok) state.auctions = AuctionCounts.pack(await lotsRes.json(), today, 'live');
      if (gatesRes.ok) state.hurdle = AuctionCounts.yieldOnCost(await gatesRes.json());
      if (state.mode === 'board') renderBoard();
      if (state.mode === 'triage') renderTriage();
      if (state.mode === 'analysis') renderAnalysis();
      if (state.mode === 'partners') renderPartners();
      if (state.mode === 'mack') renderMack();
      if (state.mode === 'records' && state.section !== 'assets') renderRecords();
      if (state.mode === 'market' && window.MarketScreen) MarketScreen.render();
    } catch (error) {}
  }
  function renderBoard() {
    document.body.classList.add('bd-on');
    const host = document.getElementById('board-body');
    const built = BoardroomModel.build(boardInput());
    BoardroomUI.render(host, built, {selected: state.boardPick, onRegion: setRegion, onPresent: togglePresent, onGo: (hash) => { if (hash === 'records/position') { state.recOpen = 'position'; viewMode(hash); return; } if (hash === 'triage') { state.watchJump = true; openTriage(); return; } viewMode(hash); }, onSelect: (id) => { state.boardPick = id; renderBoard(); }});
    const counts = host.querySelector('.bd-counts');
    if (counts && window.AnalyticsUI) {
      const holder = document.createElement('div');
      holder.innerHTML = AnalyticsUI.html(chartPack(built), ['heatmap', 'gaps', 'gantt', 'donut']);
      counts.insertAdjacentElement('afterend', holder.firstElementChild);
      AnalyticsUI.bind(host, setRegion);
    }
  }
  function moneyPlain(value) {
    return new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP', maximumFractionDigits:0}).format(value);
  }
  function renderTriage() {
    const area = regionNow();
    const today = new Date().toISOString().slice(0, 10);
    const built = BoardroomModel.build(boardInput());
    const pack = MlCommercial.build({living: state.living, frameworks: {items: state.fwItems || []}, v4: state.v4, manchester: state.evidence && state.evidence.manchesterCas, today});
    const cards = MlCommercial.filterCards(pack.cards, {region: area.id === 'National' ? '' : area.id, lease:'', status:''});
    const priceKey = area.price || '';
    const priceRow = state.prices && state.prices.cities && priceKey ? state.prices.cities[priceKey] : null;
    const screen = TriageModel.build({
      today,
      region: {id: area.id, label: area.label, opp: area.opp || BoardroomModel.regionById(area.id).opp},
      schemes: built.schemes,
      rates: built.rates,
      auctions: built.auctions,
      frameworks: frameworksHere(),
      opportunities: (state.v4 && state.v4.opps) || [],
      manchesterCas: area.id === 'GM' ? state.evidence.manchesterCas : null,
      operators: built.portfolio.operators,
      propertyRecords: cards.filter((row) => row.unitsNumber || TriageModel.publicLength(row.length)).map((row) => ({id: row.id, name: row.name, length: row.length, homes: row.unitsNumber || null})),
      median: priceRow && typeof priceRow.all === 'number' ? priceRow.all : null,
      feed: state.feed
    });
    screen.watch = watchFor(screen, area.id);
    const tone = screen.verdict === 'Do not pursue' ? 'stop' : (screen.verdict === 'Needs information' ? 'needs' : 'go');
    const watchNote = screen.watch.fallback ? 'No early notice is on file. These dates are contract ends, used as re-procurement signals.' : (screen.watch.items.length ? 'Notices or start dates inside 18 months.' : 'No notice and no firm end date inside 18 months.');
    const host = document.getElementById('triage-body');
    host.innerHTML = '<div class="bd-top"><div><p class="bd-kicker">Triage</p><h1>' + esc(area.label) + '</h1></div></div>'
      + '<p class="foot">Laurito Capital investment triage for this area. It also shows what Mack Living has and has not supplied. Contract rates, counterparty terms, names and emails are not on this screen.</p>'
      + '<div class="kpis"><div class="kpi"><small>Unverified records</small><b class="' + (screen.unverified ? 'is-blank' : '') + '">' + screen.unverified + '</b></div><div class="kpi"><small>Confirmed records</small><b>' + screen.confirmed + '</b></div><div class="kpi"><small>Schemes</small><b>' + screen.steps.position.schemes + '</b></div><div class="kpi"><small>Verdict</small><b>' + esc(screen.verdict) + '</b></div></div>'
      + (window.BoardroomUI && BoardroomUI.rentTable ? BoardroomUI.rentTable(built) : '')
      + '<div class="tr-steps">'
      + '<article class="tr-step"><h2>1. Mack Living position</h2><p>' + screen.steps.position.schemes + ' framework schemes. ' + screen.steps.position.withBip + ' link a BiP record. ' + screen.steps.position.operators + ' operator places. ' + screen.steps.position.past + ' firm end date' + (screen.steps.position.past === 1 ? ' is' : 's are') + ' already past.</p></article>'
      + '<article class="tr-step"><h2>2. Market context</h2><p>' + (screen.steps.market.gapKnown ? 'The LHA and open market matrix is above.' : 'Open market rent is not yet recorded.') + '</p><p>' + (screen.steps.market.matched == null ? 'Auction lots are not loaded.' : screen.steps.market.matched + ' current lots match 3 or 4 bed. ' + screen.steps.market.unknown + ' have no bed count.') + '</p>'
      + '<button type="button" class="btn sec" id="tr-example">' + (state.triageExample ? 'Hide the £5m example' : 'Show the £5m example') + '</button>'
      + (state.triageExample ? (screen.example ? '<p class="foot">Indicative only. £5m of equity at 60% LTV is a purchase pot of ' + moneyPlain(screen.example.pot) + '. Divided by the Land Registry median of ' + moneyPlain(screen.example.median) + ' (standard sales, October 2025 to August 2026) that is about ' + screen.example.homes + ' homes. This is not a valuation or a bid.</p>' : '<p class="is-blank">Not yet recorded. This example needs one Land Registry median for the area.</p>') : '')
      + '</article>'
      + '<article class="tr-step"><h2>3. Commercial terms</h2><p>' + screen.steps.terms.onFile + ' contract length' + (screen.steps.terms.onFile === 1 ? '' : 's') + ' on file. ' + screen.steps.terms.notSupplied + ' not yet supplied.</p><p>' + (screen.steps.terms.homes ? screen.steps.terms.homes + ' homes are stated on a public notice.' : 'No property count is on file.') + '</p><p class="foot">Rates, voids and counterparty terms are not shown.</p></article>'
      + '<article class="tr-step"><h2>4. Investment case</h2><p>Buy box status is not in this file.</p><p>' + (screen.steps.investment.matched == null ? 'Matching lots are not loaded.' : screen.steps.investment.matched + ' lots currently match 3 or 4 bed.') + '</p><p><a class="btn sec" href="' + esc(screen.steps.investment.deal) + '" target="_blank" rel="noopener">Fourteen gates scorecard</a> <a class="btn sec" href="' + esc(screen.steps.investment.auctions) + '" target="_blank" rel="noopener">Matching lots</a></p></article>'
      + '</div>'
      + '<article class="tr-verdict tr-' + tone + '"><h2>' + esc(screen.verdict) + '</h2><p>' + esc(screen.rule) + '</p>' + (screen.missing.length ? '<ul class="an-takes">' + screen.missing.map((line) => '<li>' + esc(line) + '</li>').join('') + '</ul>' : '') + '</article>'
      + '<div class="an-grid"><article class="tr-step" id="tr-watch"><h2>Upcoming frameworks watch</h2><p class="foot">' + esc(watchNote) + '</p>' + watchList(screen) + '</article>'
      + '<article class="tr-step"><h2>Mack Living data feed</h2><p>' + (screen.feed.awaiting ? 'Awaiting Mack Living feed.' : screen.feed.supplied + ' of ' + screen.feed.required + ' items supplied.') + '</p><p class="foot">' + (screen.feed.updated ? 'Last updated ' + esc(screen.feed.updated) + '.' : 'Last updated not yet recorded.') + '</p><ul>' + screen.feed.items.map((item) => '<li>' + esc(item.label) + ' <span class="' + (item.supplied ? '' : 'is-blank') + '">' + (item.supplied ? 'Supplied' : 'Awaiting Mack Living feed') + '</span></li>').join('') + '</ul><p class="foot">' + esc(screen.feed.weeklyTarget) + '</p></article></div>';
    try { host.querySelector('.tr-steps').insertAdjacentHTML('beforebegin', forecastBlock(area, today)); bindForecast(host); } catch (error) { console.warn('forecast', error); }
    const button = document.getElementById('tr-example');
    if (button) button.onclick = () => { state.triageExample = !state.triageExample; renderTriage(); };
    host.querySelectorAll('[data-watch]').forEach((row) => row.onclick = () => {
      state.watchOpen = state.watchOpen === row.dataset.watch ? '' : row.dataset.watch;
      renderTriage();
    });
    const closer = document.getElementById('tr-watch-close');
    if (closer) closer.onclick = () => { state.watchOpen = ''; renderTriage(); };
    const panel = document.getElementById('tr-watch-detail');
    if (panel) panel.focus();
    mountCharts(host, built, ['kpis', 'bubbles', 'gaps']);
  }

  const AS_KEY = 'laurito-contract-properties-v1';
  const AS_TYPES = ['Potential match','Existing service site','Supply requirement','Other'];
  const AS_EVIDENCE = [["ocds-h6vhtk-06e6b2","Named facility","Emergency Accommodation and Assessment Unit, Shawe Road, Urmston","Existing service site. The notice is about operating the service, not buying or leasing the building.","https://www.find-tender.service.gov.uk/Notice/078609-2026"],["ocds-h6vhtk-0788b2","Named service location","Henrietta Street, Bath","The award names the service location. No property number, unit count or availability is stated.","https://www.find-tender.service.gov.uk/Notice/097561-2026"],["ocds-h6vhtk-07c4d9","Requirement only","About 250 self-contained family homes in Bristol","Buyer is seeking secured access for more than ten years. No property addresses or available stock identified.","https://www.find-tender.service.gov.uk/Notice/112212-2026"],["ocds-h6vhtk-07c594","Requirement only","Up to 60 two-, three- and four-bedroom homes","Indicative South Gloucestershire requirement. No properties named.","https://www.find-tender.service.gov.uk/Notice/112525-2026"]];
  const asAll = () => (state.forecast && state.forecast.items) || [];
  const asNorm = (t) => String(t || '').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  function asAliases(r) {
    const key = (prefix,s) => s ? prefix + asNorm(s) : '';
    const u = [...(r.sources || []).filter(s => ['BiP','Find a Tender','Public Contracts Scotland','Contracts Finder'].includes(s.name)).map(s => s.url),r.bip_url,...(r.bip_urls || [])].map(v => {try {const p = new URL(v); return 'n:' + p.hostname.toLowerCase() + p.pathname.toLowerCase().replace(/\/$/,'') + (p.searchParams.has('ID') ? '?id=' + p.searchParams.get('ID').toLowerCase() : '');} catch (_) {return '';}});
    return [...new Set([key('o:',r.ocid),r.buyer_ref && key('b:',r.buyer+' '+r.buyer_ref),...u,key('t:',r.buyer+' '+r.title)].filter(Boolean))];
  }
  function asMatch(record, all = asAll()) {
    const keys = record.keys || [];
    const matches = all.map(r => {const current = asAliases(r); return {r, score: keys.reduce((acc,k) => Math.max(acc,current.includes(k) ? ({o:5,b:4,n:3,t:1}[k[0]] || 0) : 0),0)};}).filter(o=>o.score).sort((a,b)=>b.score-a.score);
    return matches.length && (!matches[1] || matches[0].score > matches[1].score) ? matches[0].r : null;
  }
  function asRead() {
    const data = JSON.parse(localStorage.getItem(AS_KEY) || '[]');
    if (!Array.isArray(data)) throw new Error('The local register could not be read.');
    return data;
  }
  function asTryRead() { try {return asRead();} catch (_) {return [];} }
  function asPublic(r) {
    return AS_EVIDENCE.filter(e => e[0] === r.ocid || asAliases(r).some(k => k.startsWith('n:www.find-tender.service.gov.uk/procurement/') && k.endsWith('/' + e[0])));
  }
  function asPublicHtml(item) {
    const [,tag,name,summary,source] = item;
    return '<article class="as-note"><b class="as-tag">' + esc(tag) + '</b><h3>' + esc(name) + '</h3><p>' + esc(summary) + '</p><a href="' + esc(source) + '" target="_blank" rel="noopener">Official notice ↗</a></article>';
  }
  function asLink(r) { return '<button type="button" class="as-open" data-as-row="' + esc(r.id) + '">Properties &amp; assets</button>'; }
  function asRendered(r) {
    const evidence = asPublic(r);
    return '<div class="as-inline">' + (evidence.length ? '<span class="as-tag">' + esc(evidence[0][1]) + '</span>' : '') + asLink(r) + '</div>';
  }
  function asSafeURL(s) { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (_) {return '';} }
  function asEntry(a,showContract) {
    const source = asSafeURL(a.source);
    const match = asMatch(a);
    return '<article class="as-note"><b class="as-tag">Manual · ' + esc(a.type) + '</b><h3>' + esc(a.name) + '</h3>' + (showContract ? '<p><b>Contract:</b> ' + esc(match ? match.title : a.contract) + (match ? '' : ' · not matched to the current forecast') + '</p>' : '') + (a.address ? '<p>' + esc(a.address) + '</p>' : '') + (a.units ? '<p>Units: ' + esc(a.units) + '</p>' : '') + (a.notes ? '<p class="as-notes">' + esc(a.notes) + '</p>' : '') + (source ? '<a href="' + esc(source) + '" target="_blank" rel="noopener">Saved source ↗</a> · ' : '') + '<button type="button" class="as-open" data-as-edit="' + esc(a.id) + '">Edit</button></article>';
  }
  function asForm(r,a) {
    const text = (k) => esc(a && a[k] != null ? a[k] : '');
    const options = AS_TYPES.map(s => '<option' + (a && a.type === s ? ' selected' : '') + '>' + esc(s) + '</option>').join('');
    const choices = asAll().slice().sort((x,y)=>x.title.localeCompare(y.title)).map(x => '<option value="' + esc(x.id) + '"' + (r && x.id === r.id ? ' selected' : '') + '>' + esc(x.title + ' · ' + x.buyer) + '</option>').join('');
    return '<form id="as-form"><h3>' + (a ? 'Edit property or asset' : 'Add a property or asset') + '</h3><div class="as-fields"><label class="as-wide">Linked contract<select name="contract" required><option value="">Choose a contract</option>' + choices + '</select></label><label>Name or label<input name="name" required maxlength="160" value="' + text('name') + '" placeholder="e.g. Candidate block"></label><label>Relationship<select name="type">' + options + '</select></label><label class="as-wide">Address or area (optional)<input name="address" maxlength="300" value="' + text('address') + '"></label><label>Units (optional)<input name="units" type="number" min="1" max="100000" step="1" value="' + text('units') + '"></label><label>Source URL (optional)<input name="source" type="url" maxlength="1000" value="' + text('source') + '"></label><label class="as-wide">Notes (optional)<textarea name="notes" maxlength="2000" rows="3">' + text('notes') + '</textarea></label></div><p class="as-actions"><button class="btn" type="submit">Save asset</button>' + (a ? '<button type="button" class="btn sec" data-as-remove>Remove asset</button><button type="button" class="btn sec" data-as-cancel>Cancel edit</button>' : '') + '</p></form>';
  }
  function asRenderAssets(host,r,editId) {
    let error = ''; let data = [];
    try {data = asRead();} catch (_) {error = 'This browser could not read the local register. Do not clear browser data if you need to recover previous entries.';}
    const editing = data.find(a=>a.id===editId);
    const evidence = r ? asPublic(r) : [];
    const saved = r ? data.filter(a=>asMatch(a)?.id===r.id) : data;
    const back = '<button class="as-open" type="button" data-as-reg>Open full asset register</button>';
    host.innerHTML = (r ? '<h2 id="as-title">Properties &amp; assets</h2><p>' + esc(r.title) + ' · ' + esc(r.buyer) + '</p>' : '<h1 id="as-title">Contract asset register</h1><p>Record a candidate property, a named service site or a buyer specification against a contract.</p>')
      + '<p class="as-privacy">Manual entries are saved in this browser across the Partners site. They are not published or synced to another device. Avoid saving sensitive details on a shared computer.</p>'
      + (r ? '<h3>What the notice says</h3>' + (evidence.length ? evidence.map(asPublicHtml).join('') : '<p>No separately verified property details are on file for this row. Check the source notice before assuming an asset is available.</p>') : '')
      + '<div class="as-status" role="status">' + esc(error) + '</div><h3>Saved manual entries</h3>' + (saved.length ? saved.map(a=>asEntry(a,!r)).join('') : '<p>No manual assets saved here yet.</p>') + (error ? '' : asForm(editing ? asMatch(editing) : r,editing)) + (r ? '<p>' + back + '</p>' : '');
    const refresh = (id) => asRenderAssets(host,r,id);
    host.querySelectorAll('[data-as-edit]').forEach(b=>b.onclick=()=>{refresh(b.dataset.asEdit);host.querySelector('[name="name"]')?.focus();});
    const f = host.querySelector('#as-form');
    const status = msg => {host.querySelector('.as-status').textContent = msg;};
    if (f) f.onsubmit = e => {
      e.preventDefault();
      const form = new FormData(f), val = k => String(form.get(k) || '').trim();
      const contract = asAll().find(x=>x.id===val('contract')), name=val('name'), address=val('address'), url=asSafeURL(val('source')), units=val('units');
      if (!contract || !name || !AS_TYPES.includes(val('type')) || (val('source') && !url) || (units && (!Number.isInteger(Number(units)) || Number(units) < 1 || Number(units) > 100000))) {status('Check the contract, asset name, units and source URL.');return;}
      try {
        const current = asRead();
        const keys = asAliases(contract);
        if (current.some(a=>a.id!==editId && asMatch(a)?.id===contract.id && asNorm(a.name)===asNorm(name) && asNorm(a.address)===asNorm(address))) {status('That asset is already saved against this contract. Edit its existing entry instead.');return;}
        if (editing && !current.some(a=>a.id===editing.id)) {status('This entry has changed in another tab. Reopen the register.');return;}
        const next = {id:editing ? editing.id : crypto.randomUUID(),keys,contract:contract.title,buyer:contract.buyer,name,address,type:val('type'),units:units ? Number(units) : null,source:url,notes:val('notes'),updated:new Date().toISOString()};
        localStorage.setItem(AS_KEY,JSON.stringify([next,...current.filter(a=>a.id!==next.id)])); refresh(); status('Asset saved in this browser.');
      } catch (_) {status('Not saved. Browser storage is unavailable. Please keep a copy of your details.');}
    };
    const cancel = host.querySelector('[data-as-cancel]'); if (cancel) cancel.onclick = ()=>refresh();
    const remove = host.querySelector('[data-as-remove]'); if (remove) remove.onclick = ()=>{if(!remove.dataset.confirm){remove.dataset.confirm='1';remove.textContent='Confirm removal';return;}try{localStorage.setItem(AS_KEY,JSON.stringify(asRead().filter(a=>a.id!==editId))); refresh();status('Asset removed.');}catch(_){status('Could not remove the asset.');}};
    const register = host.querySelector('[data-as-reg]'); if(register)register.onclick=()=>{document.getElementById('as-dialog')?.close();openRecords('assets');};
  }
  function asDialog(row,from) {
    const r = asAll().find(x=>x.id===row); if(!r)return;
    document.getElementById('as-dialog')?.remove();
    const dialog = document.createElement('dialog'); dialog.id='as-dialog'; dialog.className='as-dialog'; dialog.setAttribute('aria-labelledby','as-title');
    dialog.innerHTML = '<button type="button" class="btn sec as-close">Close</button><div class="as-body"></div>';
    document.body.appendChild(dialog); asRenderAssets(dialog.querySelector('.as-body'),r);
    dialog.querySelector('.as-close').onclick=()=>dialog.close(); dialog.onclose=()=>{dialog.remove();from?.focus();}; dialog.showModal();
  }
  function asOpenRegister() {
    leaveBoard();state.mode='records';state.section='assets';show('records_view');
    const host=document.getElementById('records-body');host.innerHTML='<section class="card as-register"><p><button type="button" class="as-open" data-as-back>Back to Records</button> · <button type="button" class="as-open" data-as-triage>Contract forecast</button></p><div class="as-body"></div></section>';
    host.querySelector('[data-as-back]').onclick=()=>openRecords();host.querySelector('[data-as-triage]').onclick=()=>{openTriage();document.getElementById('tr-forecast')?.scrollIntoView();};
    asRenderAssets(host.querySelector('.as-body'));paint();setHash('records/assets');
  }

  const FC_STYLE = "#tr-forecast{margin:16px 0 22px;padding:clamp(14px,2.5vw,25px);border:1px solid #d9e4e9;border-radius:18px;background:#f5f9fb;scroll-margin-top:95px;min-width:0;color:#152936}\n#tr-forecast .fc-header{background:#13343e;color:#fff;border-radius:13px;padding:clamp(14px,2.3vw,24px);display:flex;gap:12px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap}\n#tr-forecast .fc-header h2{font-size:clamp(26px,4vw,38px);letter-spacing:-.035em;line-height:1.12;margin:4px 0 8px;color:#fff}\n#tr-forecast .fc-header p{margin:0;color:#e3eef0}#tr-forecast .fc-header .fc-kicker{font-size:10px;font-weight:800;letter-spacing:.12em;color:#b2e7d9}\n.fc-stamp{display:grid;font-size:12px;font-weight:700;gap:3px;padding:7px 10px;background:#234853;border-radius:8px}.fc-stamp span{color:#dbebee;font-weight:400}\n.fc-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:13px 0 16px}.fc-live{--fc-ac:#176348;--fc-bg:#e9f7f0}.fc-early{--fc-ac:#78510e;--fc-bg:#fff3da}.fc-renew{--fc-ac:#244c89;--fc-bg:#eaf1fc}\n#tr-forecast .fc-tile{font:inherit;text-align:left;display:grid;align-content:start;gap:4px;background:var(--fc-bg);color:#152936;border:2px solid transparent;border-radius:11px;padding:11px 13px;cursor:pointer;min-width:0}#tr-forecast .fc-tile:hover,#tr-forecast .fc-tile[aria-pressed=true]{border-color:var(--fc-ac)}.fc-tile-head{display:flex;gap:6px;justify-content:space-between;align-items:center;color:var(--fc-ac);font-weight:800}.fc-tile-head b{font-size:25px;line-height:1.1}.fc-tile strong,.fc-tile small{font-size:12px}.fc-tile small{color:#425668}\n.fc-controls{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.fc-controls label{display:grid;gap:4px;color:#394e5a;font-size:12px;font-weight:700;min-width:0}.fc-search{flex:1 1 210px}#tr-forecast .fc-controls input,#tr-forecast .fc-controls select,#tr-forecast .fc-reset,#tr-forecast .fc-more{box-sizing:border-box;min-height:40px;background:#fff;border:1px solid #b8c8d1;border-radius:8px;padding:7px 11px;color:#183943;font:inherit}#tr-forecast .fc-controls input,#tr-forecast .fc-controls select{font-size:14px;width:100%}#tr-forecast .fc-reset,#tr-forecast .fc-more{font-weight:700;font-size:12px;cursor:pointer}#tr-forecast .fc-reset[aria-pressed=true]{background:#e5eef3}#tr-forecast .fc-more{width:100%;margin-top:8px}#tr-forecast .fc-more[hidden]{display:none}\n.fc-result-line{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0;color:#455966;font-size:12px}.fc-row{padding:13px 15px 10px;background:white;border:1px solid #d9e4e9;border-left:4px solid var(--fc-ac,#51606d);border-radius:11px;margin-bottom:9px;overflow-wrap:anywhere}.fc-row-main{display:grid;grid-template-columns:minmax(0,1fr) minmax(140px,24%);gap:12px}.fc-meta,.fc-links{display:flex;flex-wrap:wrap;align-items:center;gap:5px}.fc-type,.fc-relevance,.fc-link,.fc-date small{border-radius:5px;padding:3px 7px;font-size:11px;font-weight:700;background:#edf1f4;color:#435460}.fc-type,.fc-date small{background:var(--fc-bg,#edf1f4);color:var(--fc-ac,#435460)}#tr-forecast .fc-row h3{font-size:16px;line-height:1.3;color:#152936;margin:6px 0 2px}.fc-buyer,.fc-why{color:#485b67;margin:0;font-size:12px}.fc-why{font-size:13px;color:#263b46;margin-top:7px}.fc-date{background:#f2f6f8;border-radius:8px;padding:8px 10px;display:grid;gap:4px;align-self:start;justify-items:start}.fc-date span{font-size:11px;color:#485b67}.fc-date strong{font-size:13px}.fc-links{margin:8px 0 3px}#tr-forecast .fc-link{color:#174b62;text-decoration:none;padding:5px 8px}#tr-forecast a:hover{text-decoration:underline}.fc-evidence summary,.fc-method summary{cursor:pointer;font-size:12px;color:#244d61;font-weight:700;padding:6px 0}.fc-evidence dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:8px;margin:5px 0;font-size:12px}.fc-evidence dt{color:#465962;font-weight:700}.fc-evidence dd{margin:0}.fc-evidence ul{padding-left:18px;margin:8px 0}.fc-method{margin-top:9px;color:#465962;font-size:12px}.fc-method p{margin:4px 0}.fc-empty{background:white;border:1px dashed #afc0ca;border-radius:10px;padding:16px}.fc-empty p{margin:3px 0 0}#tr-forecast :is(button,a,input,select,summary):focus-visible{outline:2px solid #0b54bd;outline-offset:2px}\n@media(max-width:640px){.fc-tiles{gap:6px}#tr-forecast .fc-tile{padding:7px;gap:4px}.fc-tile-head{font-size:11px;align-items:start;flex-direction:column-reverse;gap:2px}.fc-tile-head b{font-size:21px}.fc-tile strong{display:none}.fc-tile small{font-size:10px}.fc-row-main{grid-template-columns:1fr;gap:7px}.fc-date{grid-template-columns:auto 1fr;align-items:center}.fc-date small{grid-column:2}.fc-controls{gap:6px}}\n";
  const FC_SIGNALS = [
    {key:'Live tender', label:'Open bids', action:'Review the tender', tone:'live', note:'Published tenders with a deadline still ahead.'},
    {key:'Likely', label:'Early notices', action:'Prepare before bidding opens', tone:'early', note:'Pipeline or engagement notices. Not yet open for bids.'},
    {key:'Predicted', label:'Expected renewals', action:'Watch for a new notice', tone:'renew', note:'Estimated from contract end dates. Not confirmed.'}
  ];
  function forecastSources(row) {
    const list = [...(row.sources || []), ...[...new Set([row.bip_url, ...(row.bip_urls || [])].filter(Boolean))].map(url => ({name:'BiP',url})), ...(row.fts ? [{name:'Find a Tender', url:'https://www.find-tender.service.gov.uk/Notice/' + encodeURIComponent(row.fts), ref:row.fts}] : [])];
    const seen = new Set();
    return list.filter(s => /^https?:\/\//i.test(s.url || '') && !seen.has(s.url) && seen.add(s.url));
  }
  function forecastChips(sources) {
    const short = {'Find a Tender':'FTS','Contracts Finder':'CF','Public Contracts Scotland':'PCS','Council register':'Council','Council pipeline':'Council','Cabinet forward plan':'Council'};
    const seen = new Set();
    return sources.filter(s => !seen.has(short[s.name] || s.name) && seen.add(short[s.name] || s.name)).map(s => '<a class="fc-link" href="' + esc(s.url) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(s.name) + ' source in a new tab">' + esc(short[s.name] || s.name) + ' ↗</a>').join('');
  }
  // Lease and rent terms as the BiP notice states them (2 Dec 2026 sweep). "Not stated" fields are left out, except lease type and where the full terms are.
  // The property the notice asks for (2 Dec 2026 sweep). "Not stated" fields are left out.
  function propFacts(d) {
    if (!d) return [];
    const said = (v) => v && !/^not stated/i.test(String(v).trim()) ? v : '';
    const types = (d.property_types || []).filter((t) => t !== 'Not stated').join(', ');
    return [['Property type', types || 'Not stated'], ['Property wording', said(d.property_wording)], ['Bed sizes', said(d.bed_sizes)], ['Units wanted', said(d.units)],
      ['Where', said(d.locations)], ['Postcodes', said(d.postcodes)], ['Who it is for', said(d.cohort)], ['Accessibility', said(d.accessibility)],
      ['Property standards', said(d.condition_standards)], ['Public documents', (d.public_documents || []).join(' ')]];
  }
  function leaseFacts(d) {
    if (!d) return [];
    const said = (v) => v && !/^not stated/i.test(String(v).trim()) ? v : '';
    return [['Lease type', d.lease_type || 'Not stated'], ['Who holds the lease', said(d.lease_holder)], ['Term (notice)', said(d.term)], ['Breaks and extensions', said(d.breaks_extensions)],
      ['Rent basis', said(d.rent_basis)], ['Rent stated', said(d.rent_level)], ['Units', said(d.units)], ['Repairs', said(d.repairs)], ['Voids', said(d.voids)], ['Furnishing and bills', said(d.furnishing_bills)],
      ['Where the full terms are', d.where_terms_live]];
  }
  function forecastRow(row, today) {
    const sig = FC_SIGNALS.find(s => s.key === row.signal);
    const date = row.predicted ? ukWhen(row.predicted.from) + ' to ' + ukWhen(row.predicted.to) : (row.keyDate ? ukWhen(row.keyDate) : 'Date not firm');
    const days = row.deadline ? Math.round((Date.parse(row.deadline) - Date.parse(today)) / 86400000) : null;
    const reminder = row.signal === 'Live tender' && days >= 0 && days <= 30 && days !== null ? (days === 0 ? 'Closes today' : 'Closes in ' + days + (days === 1 ? ' day' : ' days')) : (row.predicted && row.predicted.from <= today ? (row.predicted.to < today ? 'Estimate passed' : 'Estimated window open') : (row.nextStep && row.nextStep.passed ? row.nextStep.note : ''));
    const sources = forecastSources(row);
    const value = typeof row.value_gbp === 'number' ? moneyPlain(row.value_gbp) : 'Not published';
    const facts = [
      ['Notice type',row.notice_type],[row.nextStep ? row.nextStep.type : 'Next date',row.nextStep && (ukWhen(row.nextStep.date) + (row.nextStep.passed ? ' (passed)' : ''))],['Published',row.published && ukWhen(row.published)],['Start',row.start && ukWhen(row.start)],['End',row.end && ukWhen(row.end)],['Extensions',row.extension_text],
      ['If extended, estimated window',row.predictedIfExtended && (ukWhen(row.predictedIfExtended.from) + ' to ' + ukWhen(row.predictedIfExtended.to))],
      ['Current contract ends',row.incumbent_end && ukWhen(row.incumbent_end)],...propFacts(row.property_req),...leaseFacts(row.lease_detail),['Contract value',value],['Value basis',row.value_basis],['Homes or units stated',row.homes_or_units],['Term',row.lease_or_term_text],
      ['Current suppliers',(row.incumbent_suppliers && row.incumbent_suppliers.length ? row.incumbent_suppliers : (row.suppliers || [])).join(', ') + (row.supplier_count > (row.suppliers || []).length && (row.suppliers || []).length ? ' and ' + (row.supplier_count - row.suppliers.length) + ' more' : '')],['Buyer reference',row.buyer_ref],['Last checked',row.checked && ukWhen(row.checked)]
    ].filter(([,v]) => v).map(([k,v]) => '<div><dt>' + esc(k) + '</dt><dd>' + shown(v) + '</dd></div>').join('');
    return '<article class="fc-row fc-' + (sig ? sig.tone : 'other') + '" data-fc-id="' + esc(row.id) + '"><div class="fc-row-main"><div class="fc-row-copy"><div class="fc-meta"><span class="fc-type">' + esc(sig ? sig.label : row.signal) + '</span><span class="fc-relevance">' + esc(row.relevance || '') + '</span>' + (row.mack_named ? '<span class="fc-relevance">Mack named</span>' : '') + '</div><h3>' + shown(row.title) + '</h3><p class="fc-buyer">' + shown(row.buyer) + (row.region === 'National' ? ' · National' : '') + '</p><p class="fc-why">' + shown(row.reason || 'No reason recorded.') + '</p></div><div class="fc-date"><span>' + esc(row.keyLabel || 'Date') + '</span><strong>' + esc(date) + '</strong>' + (reminder ? '<small>' + esc(reminder) + '</small>' : '') + '</div></div><div class="fc-links">' + forecastChips(sources) + '</div>' + asRendered(row) + '<details class="fc-evidence"><summary>Evidence and terms</summary><dl>' + facts + '</dl>' + (sources.length ? '<ul aria-label="All source links">' + sources.map(s => '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + shown(s.name) + (s.ref ? ' · ' + shown(s.ref) : '') + ' ↗</a></li>').join('') + '</ul>' : '') + '</details></article>';
  }
  function forecastResults(area, today, f) {
    const out = ForecastModel.build(state.forecast, area.id, today, f);
    const norm = s => String(s || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
    const q = norm(f.query).split(' ').filter(Boolean);
    const rows = out.rows.filter(r => { const hay = norm([r.title,r.buyer,r.reason,r.accom_type,r.buyer_ref,r.ocid,r.fts,...(r.suppliers || []),...(r.sources || []).map(s => s.ref)].join(' ')); return q.every(t => hay.includes(t)); });
    const visible = rows.slice(0, f.limit);
    return {count: rows.length, visible: visible.length, html: visible.length ? visible.map(r => forecastRow(r,today)).join('') : '<div class="fc-empty"><strong>No matching opportunities</strong><p>Try another search or reset the filters to see the whole forecast.</p></div>'};
  }
  function forecastBlock(area, today) {
    if (!window.ForecastModel || !state.forecast) return '<section class="card fc-wrap" id="tr-forecast"><h2>Contract forecast</h2><p class="is-blank">The forecast file is not loaded.</p></section>';
    const f = state.forecastFilter || {relevance:'', signal:'', query:'', limit:8};
    const out = ForecastModel.build(state.forecast, area.id, today);
    const results = forecastResults(area,today,f);
    const next = out.rows.filter(r => r.signal === 'Live tender' && r.deadline).map(r => r.deadline).sort()[0];
    const tiles = FC_SIGNALS.map(s => '<button type="button" class="fc-tile fc-' + s.tone + '" data-fc-sig="' + s.key + '" aria-pressed="' + (f.signal === s.key) + '"><span class="fc-tile-head"><span>' + s.label + '</span><b>' + out.counts.signal[s.key] + '</b></span><strong>' + s.action + '</strong><small>' + (s.tone === 'live' && next ? 'Next deadline: ' + esc(ukWhen(next)) + '. ' : '') + s.note + '</small></button>').join('');
    const options = [['','All priorities'],['Pursue','Pursue'],['Monitor','Monitor'],['Ignore','Ignore']].map(([v,l]) => '<option value="' + v + '"' + (v === f.relevance ? ' selected' : '') + '>' + l + '</option>').join('');
    const style = '<style>' + FC_STYLE + '</style>';
    return style + '<section class="card fc-wrap" id="tr-forecast" aria-labelledby="fc-heading"><div class="fc-header"><div><p class="fc-kicker">PROCUREMENT WATCH · NEXT 24 MONTHS</p><h2 id="fc-heading">Contract forecast</h2><p>What can you bid for now, prepare for next, or watch for renewal?</p></div><span class="fc-stamp">' + shown(area.label) + (area.id === 'National' ? ' · All regions' : ' + national') + ' <span>Updated ' + esc(out.updated ? ukWhen(out.updated) : 'date unknown') + '</span></span></div><div class="fc-tiles" role="group" aria-label="Filter by procurement signal">' + tiles + '</div><p><a href="#records/assets" class="as-open">Open contract asset register</a></p><div class="fc-controls"><label class="fc-search">Search opportunities<input type="search" id="fc-search" placeholder="Try a council, contract or reference" value="' + esc(f.query || '') + '"></label><label>Priority<select id="fc-priority">' + options + '</select></label><button type="button" class="fc-reset" data-fc-reset>Reset filters</button></div><div class="fc-result-line"><span id="fc-count" role="status">' + forecastCount(results) + '</span><button type="button" class="fc-reset" data-fc-sig="" aria-pressed="' + !f.signal + '">All signals</button></div><div id="fc-results">' + results.html + '</div><button class="fc-more" data-fc-more type="button"' + (results.visible >= results.count ? ' hidden' : '') + '>Show more opportunities</button><details class="fc-method"><summary>How to read this forecast</summary><p><b>Open bids</b> have a published tender deadline. <b>Early notices</b> cover planning or market engagement, not confirmed tenders. <b>Expected renewals</b> are modelled 12 to 6 months before a framework ends or 9 to 3 months before a contract ends. Published extensions may move the window.</p><p>Priority is first-pass triage for Mack Living and Laurito. Contract values aren’t landlord rent. ' + shown(out.source) + '</p></details></section>';
  }
  function forecastCount(data) {
    return data.count ? 'Showing ' + data.visible + ' of ' + data.count + ' opportunities' : '0 matching opportunities';
  }
  function bindForecast(host) {
    const section = host.querySelector('#tr-forecast');
    if (!section || !section.querySelector('#fc-search')) return;
    const f = state.forecastFilter || (state.forecastFilter = {relevance:'', signal:'', query:'', limit:8});
    const area = regionNow();
    const today = new Date().toISOString().slice(0,10);
    const search = section.querySelector('#fc-search');
    const priority = section.querySelector('#fc-priority');
    const resultBox = section.querySelector('#fc-results');
    const more = section.querySelector('[data-fc-more]');
    resultBox.addEventListener('click', e => {const button = e.target.closest('[data-as-row]'); if (button) asDialog(button.dataset.asRow,button);});
    const update = (append = false) => {
      const countBefore = resultBox.children.length;
      const data = forecastResults(area,today,f);
      if (append) {
        const tmp = document.createElement('template');
        tmp.innerHTML = data.html;
        [...tmp.content.children].slice(countBefore).forEach(node => resultBox.append(node));
      } else resultBox.innerHTML = data.html;
      section.querySelector('#fc-count').textContent = forecastCount(data);
      more.hidden = data.visible >= data.count;
      section.querySelectorAll('[data-fc-sig]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.fcSig === f.signal)));
      if (append) resultBox.children[countBefore]?.querySelector('summary')?.focus({preventScroll:true});
    };
    search.oninput = () => {f.query = search.value; f.limit = 8; update();};
    priority.onchange = () => {f.relevance = priority.value; f.limit = 8; update();};
    section.querySelectorAll('[data-fc-sig]').forEach(b => b.onclick = () => {f.signal = f.signal === b.dataset.fcSig ? '' : b.dataset.fcSig; f.limit = 8; update();});
    section.querySelector('[data-fc-reset]').onclick = () => {Object.assign(f,{relevance:'',signal:'',query:'',limit:8}); search.value = ''; priority.value = ''; update();};
    more.onclick = () => {f.limit += 8; update(true);};
  }
  function watchBlank(value) {
    return value ? esc(value) : '<span class="is-blank">Not yet recorded</span>';
  }
  function watchList(screen) {
    const items = (screen.watch && screen.watch.items) || [];
    if (!items.length) return '<p class="is-blank">Nothing in the next 18 months is on file.</p>';
    return items.map((row) => {
      const open = state.watchOpen === row.id;
      const when = row.date ? ukWhen(row.date) : (row.when || 'Date not firm');
      return '<button type="button" class="tr-watch' + (open ? ' on' : '') + '" data-watch="' + esc(row.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '"><span>' + esc(row.name) + '</span><i><b style="width:100%"></b></i><em>' + esc(row.kind) + ' ' + esc(when) + '</em></button>' + (open ? watchDetail(row) : '');
    }).join('');
  }
  function watchDetail(row) {
    const operators = row.operators && row.operators.length ? row.operators.join(', ') : (row.operatorCount ? row.operatorCount + ' places, names not listed' : '');
    const value = row.value == null ? '' : moneyPlain(row.value) + (row.valueBasis ? ' (' + row.valueBasis + ')' : '');
    const dates = [row.start ? 'Start ' + ukWhen(row.start) : '', row.end ? 'End ' + ukWhen(row.end) : '', row.date ? row.kind + ' ' + ukWhen(row.date) : ''].filter(Boolean).join('. ');
    const sources = (row.sources || []).map((source) => '<li><a href="' + esc(source.url) + '" target="_blank" rel="noopener">' + esc(source.label) + '</a></li>').join('');
    return '<div class="tr-watch-detail" id="tr-watch-detail" role="region" aria-label="Framework detail" tabindex="-1"><button type="button" class="bd-back" id="tr-watch-close">Close</button><h3>' + esc(row.name) + '</h3><dl><dt>Authority</dt><dd>' + watchBlank(row.authority) + '</dd><dt>Region</dt><dd>' + watchBlank(row.region) + '</dd><dt>Notice type</dt><dd>' + esc(row.noticeType || 'Not yet recorded') + '</dd><dt>Key dates</dt><dd>' + watchBlank(dates) + '</dd><dt>Estimated value</dt><dd>' + watchBlank(value) + '</dd><dt>Operators</dt><dd>' + watchBlank(operators) + '</dd><dt>Status</dt><dd>' + esc(row.verified || 'Not yet recorded') + '</dd><dt>Why it matters</dt><dd>' + esc(row.why || 'Not yet recorded') + '</dd></dl>' + (sources ? '<ol>' + sources + '</ol>' : '<p class="is-blank">Source link not yet recorded.</p>') + '</div>';
  }
  function openTriage() {
    state.mode = 'triage';
    state.section = '';
    leaveBoard();
    show('triage_view');
    renderTriage();
    paint();
    setHash('triage');
    if (state.watchJump) {
      state.watchJump = false;
      const node = document.getElementById('tr-watch');
      if (node) node.scrollIntoView({block: 'start'});
    }
  }
  function openPartners() {
    state.mode = 'partners';
    state.section = '';
    leaveBoard();
    show('share_view');
    renderPartners();
    paint();
    setHash(state.partnersView === 'demand' ? 'partners/demand' : 'partners/share');
  }
  function renderPartners() {
    if (state.partnersView === 'demand') renderDemandSignals();
    else renderShare();
  }
  function demandCards() {
    const rows = TriageModel.demandItems ? TriageModel.demandItems(state.signals) : [];
    if (!rows.length) return '<p class="is-blank">Demand signals are not yet recorded.</p>';
    return rows.map((row) => '<article class="tr-watch-detail"><h3>' + esc(row.name) + '</h3><p>' + esc(row.signal) + '</p><p>' + esc(row.public) + '</p><p class="is-blank">' + esc(row.gap) + '</p><p class="foot">' + esc(row.verified) + '</p><ol>' + (row.sources || []).map((source) => '<li><a href="' + esc(source.url) + '" target="_blank" rel="noopener">' + esc(source.label) + '</a></li>').join('') + '</ol></article>').join('');
  }
  function renderDemandSignals() {
    const area = regionNow();
    const host = document.getElementById('share-body');
    host.innerHTML = '<div class="bd"><div class="bd-top"><div><p class="bd-kicker">Partners</p><h1>Demand, ' + esc(area.label) + '</h1></div></div>'
      + '<p class="bd-src">Public demand signals only. These are not a share of a contract and they are not a bid.</p>'
      + demandCards() + '</div>';
  }
  function shareAmount(contract, amount) {
    if (contract.metric === 'value') return moneyPlain(amount);
    if (contract.metric === 'lots') return amount + (amount === 1 ? ' lot place' : ' lot places');
    if (contract.metric === 'awards') return amount + (amount === 1 ? ' award' : ' awards');
    return String(amount);
  }
  function shareBar(groups, metric) {
    const colours = ['#1f4d3a', '#3d6b4f', '#6b8f71', '#c4a35a', '#b26a00', '#8a5a44', '#3d698e', '#6a5a8a'];
    const shown = groups.slice(0, 8);
    const rest = groups.slice(8);
    const restShare = Math.round(rest.reduce((sum, row) => sum + row.share, 0) * 10) / 10;
    const parts = shown.map((row, index) => '<i style="width:' + row.share + '%;background:' + colours[index % colours.length] + '" title="' + esc(row.name + ' ' + row.share + '%') + '"></i>');
    if (restShare > 0) parts.push('<i style="width:' + restShare + '%;background:#8b97a3" title="Other groups ' + restShare + '%"></i>');
    return '<span class="sh-bar" data-metric="' + esc(metric || '') + '">' + parts.join('') + '</span>';
  }
  function renderShare() {
    const area = regionNow();
    const built = window.ShareModel ? ShareModel.build({region: area, bip: (state.v4 && state.v4.bip) || {}, opps: (state.v4 && state.v4.opps) || []}) : null;
    const host = document.getElementById('share-body');
    if (!built) { host.innerHTML = '<p class="is-blank">Share is not yet recorded.</p>'; return; }
    const contract = built.contracts.find((row) => row.id === state.sharePick);
    const group = built.groups.find((row) => row.name === state.shareGroup);
    const tiles = '<div class="bd-tiles"><span><b>' + esc(built.top ? built.top.name : 'n/a') + '</b> top group' + (built.top ? ', ' + built.top.share + '%' : '') + '</span><span><b>' + (built.mack ? 'Rank ' + built.mack.rank + ', ' + built.mack.share + '%' : 'n/a') + '</b> Mack Living</span><span><b>' + (built.metric ? built.top3 + '%' : 'n/a') + '</b> top 3 share</span><span><b>' + (built.metric ? built.hhi : 'n/a') + '</b> ' + esc(built.hhiBand || 'HHI') + '</span></div>';
    const stacks = built.contracts.map((row) => '<button type="button" class="sh-stack" data-share-contract="' + esc(row.id) + '"><span>' + esc(row.title) + '</span>' + shareBar(row.groups, row.metricLabel) + '<em>' + esc(row.metricLabel) + '</em></button>').join('');
    const ranks = built.groups.map((row) => '<button type="button" class="bd-bed' + (state.shareGroup === row.name ? ' on' : '') + '" data-share-group="' + esc(row.name) + '"><span>' + esc(row.name) + (state.shareEntities ? '<small>' + esc(row.entities.join(', ')) + '</small>' : '') + '</span><i><b style="width:' + row.share + '%"></b></i><em>' + row.share + '%</em></button>').join('');
    const detail = contract
      ? '<article class="tr-watch-detail" id="sh-detail" tabindex="-1"><h3>' + esc(contract.title) + '</h3><p>' + esc(contract.metricLabel) + (contract.buyer ? '. ' + esc(contract.buyer) : '') + '</p><ul>' + contract.groups.map((row) => '<li>' + esc(row.name) + ': ' + esc(shareAmount(contract, row.amount)) + ' (' + row.share + '%)' + (state.shareEntities ? '. ' + esc(row.entities.join(', ')) : '') + '</li>').join('') + '</ul>' + (contract.url ? '<p><a href="' + esc(contract.url) + '" target="_blank" rel="noopener">BiP Tracker</a></p>' : '<p class="is-blank">Source link not yet recorded.</p>') + '</article>'
      : (group ? '<article class="tr-watch-detail" id="sh-detail" tabindex="-1"><h3>' + esc(group.name) + '</h3><p>' + esc(built.metricLabel) + '. Rank ' + group.rank + ', ' + group.share + '%.</p><ul>' + group.contracts.map((row) => '<li>' + esc(row.title) + ': ' + row.share + '% (' + esc(row.metric) + ')</li>').join('') + '</ul>' + (state.shareEntities ? '<p>' + esc(group.entities.join(', ')) + '</p>' : '') + '</article>' : '');
    const table = built.contracts.map((row) => row.groups.map((item) => '<tr><td>' + esc(row.title) + '</td><td>' + esc(item.name) + '</td><td>' + esc(shareAmount(row, item.amount)) + '</td><td>' + item.share + '%</td><td>' + esc(row.metricLabel) + '</td></tr>').join('')).join('');
    host.innerHTML = '<div class="bd"><div class="bd-top"><div><p class="bd-kicker">Partners</p><h1>Market share, ' + esc(area.label) + '</h1></div><button type="button" class="btn sec" id="sh-entities">' + (state.shareEntities ? 'Hide entities' : 'Show entities') + '</button></div>'
      + '<p class="bd-take">' + esc(built.takeaway) + '</p>' + tiles
      + '<p class="bd-src">Each bar uses one metric. A published ceiling is not divided across suppliers. Units are not on these BiP rows. ' + built.skipped.length + ' BiP rows in this area have no supplier split, so their share is not yet recorded.</p>'
      + '<section class="bd-targets"><h2>By contract</h2>' + (stacks || '<p class="is-blank">Not yet recorded</p>') + '</section>'
      + '<section class="bd-targets"><h2>Groups by ' + esc(built.metricLabel || 'share') + '</h2>' + (ranks || '<p class="is-blank">Not yet recorded</p>') + '</section>'
      + '<section class="bd-targets"><h2>Demand signals</h2>' + demandCards() + '</section>'
      + detail
      + '<details><summary>Show detail</summary><div class="bd-detail"><table><thead><tr><th>Contract</th><th>Group</th><th>Amount</th><th>Share</th><th>Metric</th></tr></thead><tbody>' + (table || '<tr><td colspan="5">Not yet recorded</td></tr>') + '</tbody></table></div></details></div>';
    const toggle = document.getElementById('sh-entities');
    if (toggle) toggle.onclick = () => { state.shareEntities = !state.shareEntities; renderShare(); };
    host.querySelectorAll('[data-share-contract]').forEach((button) => button.onclick = () => {
      state.sharePick = state.sharePick === button.dataset.shareContract ? '' : button.dataset.shareContract;
      state.shareGroup = '';
      renderShare();
    });
    host.querySelectorAll('[data-share-group]').forEach((button) => button.onclick = () => {
      state.shareGroup = state.shareGroup === button.dataset.shareGroup ? '' : button.dataset.shareGroup;
      state.sharePick = '';
      renderShare();
    });
    const opened = document.getElementById('sh-detail');
    if (opened) opened.focus();
    mountCharts(host, BoardroomModel.build(boardInput()), ['concentration', 'bubbles', 'partners']);
  }
  function openBoard() {
    state.mode = 'board';
    state.section = '';
    show('board_view');
    renderBoard();
    paint();
    setHash('board');
  }
  function renderRecords() {
    const area = regionNow();
    const pos = positionData()[area.id] || {};
    const deals = pos.dealsExecuted == null ? 'Not yet recorded' : String(pos.dealsExecuted);
    const held = pos.propertiesHeld == null ? 'Not yet recorded' : String(pos.propertiesHeld);
    const datasets = (state.evidence && state.evidence.datasets) || [];
    const dated = datasets.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.updated || ''));
    const times = dated.map((row) => Date.parse(row.updated));
    const min = times.length ? Math.min(...times) : 0;
    const span = times.length ? Math.max(1, Math.max(...times) - min) : 1;
    const timeline = dated.length ? '<div class="an-chart">' + dated.map((row) => {
      const left = (Date.parse(row.updated) - min) / span * 92;
      return '<button type="button" class="bd-row' + (state.recOpen === row.file ? ' on' : '') + '" data-rec-file="' + esc(row.file) + '"><span>' + esc(row.label) + '</span><i><b style="left:' + left + '%;width:8%"></b></i></button>';
    }).join('') + '</div>' : '<p class="bd-empty">Not yet recorded</p>';
    const counts = [
      {id: 'frameworks', label: 'Framework records', count: (state.fwItems || []).length},
      {id: 'competitors', label: 'Competitors', count: ((state.competitors && state.competitors.competitors) || []).length},
      {id: 'routes', label: 'Mack routes', count: (state.routes || []).length},
      {id: 'datasets', label: 'Dataset files', count: datasets.length}
    ];
    const newest = dated.slice().sort((a, b) => b.updated.localeCompare(a.updated))[0];
    const host = document.getElementById('records-body');
    host.innerHTML = '<div id="rec-charts"></div><div class="an-start"><p class="bd-kicker">Records</p><h1>Data appendix for ' + esc(area.label) + '</h1><p>Catalogue dates and the position sheet. Raw framework, opportunity and workbook rows open from a chart or a button.</p><p><a href="#records/assets" class="as-open">Contract asset register</a></p></div>'
      + '<section class="card">' + kpiRow([
        {label: 'Deals executed', value: deals},
        {label: 'Properties held', value: held},
        {label: 'Dataset files', value: String(datasets.length)},
        {label: 'Newest file date', value: newest ? ukWhen(newest.updated) : 'Not yet recorded'}
      ])
      + takeList([
        'Deals executed and properties held for ' + area.label + ' are ' + (pos.dealsExecuted == null && pos.propertiesHeld == null ? 'not yet recorded. Enter them under Show position sheet.' : 'taken from the position sheet in this browser.'),
        datasets.length + ' dataset files are catalogued. ' + (newest ? 'The newest date in the catalogue is ' + ukWhen(newest.updated) + ' on ' + newest.label + '.' : 'No catalogue date is recorded.'),
        'Framework records, opportunity records and the workbook are the raw tables. They stay off this page until you open them.'
      ])
      + '<h2>How many records are on file</h2>' + barChart(counts, 'rec-kind', '')
      + '<h2>When each dataset was last updated</h2>' + timeline
      + '</section>'
      + fold('gh-datasets', 'Show detail', '<ul class="gh-dates">' + datasets.map((row) => '<li id="rec-' + esc(row.file) + '"><b>' + esc(row.label) + '</b> ' + esc(row.updated) + (row.also ? ' <span class="foot">' + esc(row.also) + '</span>' : '') + ' <span class="foot">' + esc(row.file) + '</span></li>').join('') + '</ul>', state.recOpen === 'datasets' || datasets.some((row) => row.file === state.recOpen))
      + fold('gh-position', 'Show position sheet', '<div id="pos-slot"></div>', state.recOpen === 'position');
    mountCharts(host, BoardroomModel.build(boardInput()), ['kpis']);
    host.querySelectorAll('[data-rec-kind]').forEach((button) => button.onclick = () => {
      const kind = button.dataset.recKind;
      if (kind === 'datasets') { state.recOpen = 'datasets'; renderRecords(); return; }
      if (kind === 'frameworks') viewMode('records/frameworks');
      else if (kind === 'competitors') viewMode('analysis/competitors');
      else if (kind === 'routes') viewMode('mack');
    });
    host.querySelectorAll('[data-rec-file]').forEach((button) => button.onclick = () => {
      state.recOpen = button.dataset.recFile;
      renderRecords();
      const node = document.getElementById('rec-' + button.dataset.recFile);
      if (node) node.scrollIntoView({block:'center'});
    });
    BoardroomUI.positionForm(document.getElementById('pos-slot'), area.id, positionData(), (saved) => {
      if (!saved) { viewMode('board'); return; }
      const all = positionData();
      all[area.id] = saved;
      try { localStorage.setItem('gh-position', JSON.stringify(all)); } catch (error) {}
      state.recOpen = 'position';
      renderRecords();
    });
  }
  function openPosition() {
    leaveBoard();
    state.mode = 'records';
    state.section = 'position';
    show('records_view');
    renderRecords();
    paint();
    setHash('records/position');
  }
  function openRecords(section) {
    const name = section || 'position';
    if (name === 'assets') { asOpenRegister(); return; }
    if (name === 'position') { openPosition(); return; }
    leaveBoard();
    state.mode = 'records';
    const head = name.split('/')[0];
    state.section = head;
    if (head === 'opportunities') {
      const id = opportunityId(name.slice('opportunities/'.length));
      previous(id ? 'flow/' + id : 'flow');
      paint();
      setHash(id ? 'records/opportunities/' + id : 'records/opportunities');
      return;
    }
    if (head === 'workbook') { previous('sheets'); paint(); setHash('records/workbook'); return; }
    if (head === 'counterparties') { previous('who'); paint(); setHash('records/counterparties'); return; }
    previous('frameworks');
    paint();
    setHash('records/frameworks');
  }

  const mackView = document.createElement('div');
  mackView.id = 'mack_view';
  mackView.className = 'hidden';
  mackView.innerHTML = '<main id="mack-body"></main>';
  const analysisView = document.createElement('div');
  analysisView.id = 'analysis_view';
  analysisView.className = 'hidden';
  analysisView.innerHTML = '<main id="analysis-body"></main>';
  const checklistView = document.createElement('div');
  checklistView.id = 'checklist_view';
  checklistView.className = 'hidden';
  checklistView.innerHTML = '<main id="checklist-body"></main>';
  const boardView = document.createElement('div');
  boardView.id = 'board_view';
  boardView.className = 'hidden';
  boardView.innerHTML = '<main id="board-body"></main>';
  const recordsView = document.createElement('div');
  recordsView.id = 'records_view';
  recordsView.className = 'hidden';
  recordsView.innerHTML = '<main id="records-body"></main>';
  const triageView = document.createElement('div');
  triageView.id = 'triage_view';
  triageView.className = 'hidden';
  triageView.innerHTML = '<main id="triage-body"></main>';
  const shareView = document.createElement('div');
  shareView.id = 'share_view';
  shareView.className = 'hidden';
  shareView.innerHTML = '<main id="share-body"></main>';
  document.body.append(boardView, triageView, recordsView, mackView, analysisView, checklistView, shareView);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.querySelector('#as-dialog[open]')) return;
    if (state.watchOpen) { state.watchOpen = ''; if (state.mode === 'triage') renderTriage(); }
    else if (state.sharePick || state.shareGroup) { state.sharePick = ''; state.shareGroup = ''; if (state.mode === 'partners') renderPartners(); }
  });

  viewMode = function (mode) {
    const raw = String(mode || 'market');
    const parts = raw.split('/');
    const head = parts[0];
    const tail = parts.slice(1).join('/');
    if (!head || head === 'board' || head === 'analytics' || head === 'checklist') { openBoard(); return; }
    if (head === 'triage') { openTriage(); return; }
    if (head === 'partners' || head === 'share') { state.partnersView = tail === 'demand' ? 'demand' : 'share'; openPartners(); return; }
    if (head === 'records' || head === 'data') { openRecords(tail); return; }
    leaveBoard();
    if (head === 'lha' || head === 'rent') { openAnalysis('lha'); return; }
    if (head === 'mack') { openMack(tail); return; }
    if (head === 'analysis') { openAnalysis(tail === 'frameworks' ? 'regions' : tail); return; }
    if (head === 'market' || head === 'pscreen') {
      if (tail === 'directory' || tail === 'top') {
        if (window.PartnersHub) {
          PartnersHub.state.top = tail === 'top';
          if (tail === 'top' && PartnersHub.state.segment === 'all') PartnersHub.state.segment = 'rp';
        }
        openDirectory();
        if (tail === 'top') setHash('market/top');
      } else openMarket(tail === 'shortlist');
      return;
    }
    if (head === 'who' || head === 'rp' || head === 'operators') {
      if (tail === 'directory') openDirectory();
      else openMarket(false);
      return;
    }
    if (head === 'frameworks') { openRecords('frameworks'); return; }
    if (head === 'flow' || head === 'opportunities') { openRecords(opportunityId(tail) ? 'opportunities/' + tail : 'opportunities'); return; }
    if (head === 'sheets' || head === 'workbook') { openRecords('workbook'); return; }
    if (head === 'return') { openAnalysis('return'); return; }
    if (head === 'who') { openRecords('counterparties'); return; }
    openBoard();
  };
  window.viewMode = viewMode;
  window.addEventListener('hashchange', () => {
    const hash = location.hash.replace(/^#/, '');
    if (hash) viewMode(hash);
  });

  const originalRender = MarketScreen.render;
  MarketScreen.render = async function () {
    if (state.weights) MarketScreen.state.weights = {...state.weights};
    if (state.shortlist) {
      MarketScreen.state.status = 'Meets screen';
      MarketScreen.state.sort = 'score';
      MarketScreen.state.direction = -1;
    }
    await originalRender();
    decorateMarket();
  };

  try { state.localNotes = localStorage.getItem(NOTES_KEY) || ''; } catch (error) { state.localNotes = ''; }
  const ready = (async () => {
    const [scores, monday, evidence, living, lha, frameworks, competitors, v4, positionFile, auctions, feed, signals, ons, prices, forecast] = await Promise.all([
      loadJson('scoring-weights.json'), loadJson('mack-monday.json'), loadJson('analysis-evidence.json'), loadJson('mack-living.json'), loadJson('market-lha.json'), loadJson('frameworks.json'), loadJson('competitors.json'), loadJson('v4-enrich.json'), loadJson('portfolio-position.json'), loadJson('auction-targets.json'), loadJson('mack-feed.json'), loadJson('public-signals.json'),
      fetch('https://raw.githubusercontent.com/pgrahamLC/ecosystem-deals/main/rents.json', {cache: 'no-store'}).then((response) => response.ok ? response.json() : null).catch(() => null),
      fetch('https://raw.githubusercontent.com/pgrahamLC/ecosystem-deals/main/prices.json', {cache: 'no-store'}).then((response) => response.ok ? response.json() : null).catch(() => null),
      loadJson('forecast.json').catch(() => null)
    ]);
    state.positionFile = positionFile;
    state.auctions = auctions;
    state.hurdle = null;
    refreshAuctions();
    state.ons = ons;
    state.prices = prices;
    state.feed = feed;
    state.signals = signals;
    state.forecast = forecast;
    try { state.region = localStorage.getItem('gh-region') || 'GM'; } catch (error) { state.region = 'GM'; }
    applyRegion();
    state.scores = scores;
    state.monday = monday;
    state.evidence = evidence;
    state.competitors = competitors;
    state.v4 = v4;
    state.fwItems = frameworks.items || [];
    state.living = living;
    state.routes = living.contracts || [];
    state.routesUpdated = living.updated || '';
    state.lha = lha;
    state.frameworks = (frameworks.items || []).length;
    state.frameworksUpdated = frameworks.updated || '';
    choose('current');
    brand();
    paint();
  })();
  if (typeof sheetsStart === 'function') {
    const oldSheets = sheetsStart;
    sheetsStart = async function () {
      await oldSheets();
      tuckSheets();
    };
  }
  watchSheets();
  window.GroupHub = {ownsNav: true, ready, paint, get state() { return state; }};
})();
