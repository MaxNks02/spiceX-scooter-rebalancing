const CASE_RE = /^(easy|medium|hard)_(morning|daytime|evening|night)_s(\d+)$/;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function caseParts(id) {
  const m = CASE_RE.exec(id || '');
  return m ? {level: m[1], period: m[2], seed: m[3]} : null;
}

function caseLabel(id) {
  const p = caseParts(id);
  if (p) return `${p.level} · s${p.seed}`;
  return id.replace(/^edge_/, '').replace(/_/g, ' ');
}

function caseTitle(id) {
  const p = caseParts(id);
  return p ? `${p.level} · ${p.period} · s${p.seed}` : caseLabel(id);
}

function buildTopBar() {
  const methods = $('methods');
  METHODS.forEach(m => {
    const b = el('button', null, m);
    b.type = 'button';
    b.dataset.m = m;
    b.title = METHOD_TITLES[m];
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.onclick = () => setMethod(m);
    methods.append(b);
  });
  const periods = $('periods');
  PERIODS.forEach((p, i) => {
    const b = el('button', null, p);
    b.type = 'button';
    b.dataset.p = p;
    b.title = `${p} traffic (key ${i + 1})`;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.onclick = () => switchPeriod(i);
    periods.append(b);
  });
}

async function fetchCases() {
  state.groups = await api('GET', '/cases');
  Object.values(state.groups).forEach(ids => ids.forEach(id => state.ids.add(id)));
}

function fillCases() {
  const select = $('case');
  const now = caseParts(state.caseId);
  const period = now ? now.period : 'night';
  select.textContent = '';
  LEVELS.forEach(level => {
    const ids = (state.groups[level] || []).filter(id => level === 'reference' || (caseParts(id) || {}).period === period);
    if (!ids.length) return;
    const group = el('optgroup');
    group.label = level === 'reference' ? 'reference cases' : `${level} · ${period}`;
    ids.forEach(id => {
      const option = el('option', null, caseLabel(id));
      option.value = id;
      group.append(option);
    });
    select.append(group);
  });
  select.value = state.caseId;
}

async function loadCase(id) {
  const token = ++state.token;
  setBusy(`Loading ${caseTitle(id)}…`);
  try {
    const c = await api('GET', '/case/' + encodeURIComponent(id));
    if (token !== state.token) return;
    const world = buildWorld(c);
    cityPrepare(world);
    const keep = sameGraph(state.world, world) && state.sides.length > 0;
    if (keep) {
      world.roads.forEach(r => {
        const old = state.world.byEdge[r.ids[0]];
        r.f0 = old ? old.f0 + (old.f - old.f0) * state.traffic.v : r.f;
      });
      state.traffic.v = 0;
      if (window.gsap) gsap.to(state.traffic, {v: 1, duration: 1.4, ease: 'power1.inOut'});
      else state.traffic.v = 1;
    }
    state.caseId = id;
    state.world = world;
    state.closedMemo = null;
    fillCases();
    setText('caseinfo', `${c.stations.length} zones · ${c.trucks.length} vans`);
    await reload(keep);
  } catch (e) {
    if (token !== state.token) return;
    setBusy(null);
    toast(`Could not load ${caseTitle(id)}`, 'bad', e.message);
  }
}

function switchPeriod(k) {
  if (state.busy) return;
  const p = caseParts(state.caseId);
  if (!p) return toast('Periods apply to easy, medium and hard cases');
  if (p.period === PERIODS[k]) return;
  let id = `${p.level}_${PERIODS[k]}_s${p.seed}`;
  if (!state.ids.has(id)) {
    id = (state.groups[p.level] || []).find(x => (caseParts(x) || {}).period === PERIODS[k]);
    if (!id) return toast(`No ${p.level} case for the ${PERIODS[k]}`);
    toast(`${caseTitle(id)}`, 'info', `s${p.seed} has no ${PERIODS[k]} variant`);
  }
  loadCase(id);
}

function syncControls() {
  const ours = state.race ? ourMethod() : state.method;
  document.querySelectorAll('#methods button').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.m === ours));
    b.disabled = state.race && b.dataset.m === 'greedy';
  });
  const p = caseParts(state.caseId);
  document.querySelectorAll('#periods button').forEach(b => {
    b.setAttribute('aria-checked', String(!!p && b.dataset.p === p.period));
    b.disabled = !p;
  });
  $('race').classList.toggle('on', state.race);
  $('race').setAttribute('aria-pressed', String(state.race));
  $('astar').classList.toggle('on', !!state.wave);
  $('astar').setAttribute('aria-pressed', String(!!state.wave));
  $('optimize').classList.toggle('on', !$('opt').hidden);
  $('follow').classList.toggle('on', !!state.follow);
  $('view2d').setAttribute('aria-checked', String(!state.mode3d));
  $('view3d').setAttribute('aria-checked', String(state.mode3d));
  document.body.classList.toggle('three', state.mode3d);
}

function setBusy(text) {
  if (!text) {
    $('busy').hidden = true;
    return;
  }
  setText('busyText', text);
  $('busy').hidden = false;
}

function toast(title, kind, detail) {
  const box = $('toasts');
  const item = el('div', 'toast ' + (kind || 'info'));
  const body = el('div');
  body.append(el('b', null, title));
  if (detail) body.append(el('span', null, detail));
  item.append(el('i'), body);
  box.append(item);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => {
    item.classList.add('out');
    setTimeout(() => item.remove(), 320);
  }, kind === 'bad' ? 5500 : 3800);
}

function toggleKeys(open) {
  const overlay = $('keysOverlay');
  const show = open === undefined ? overlay.hidden : open;
  if (show === !overlay.hidden) return;
  overlay.hidden = !show;
  if (show) $('keysClose').focus();
}

function buildSidebar() {
  const side = state.sides[state.main];
  const list = $('vans');
  list.textContent = '';
  state.vanEls = side.vans.map(v => {
    const row = el('li', 'van');
    row.style.setProperty('--c', v.hex);
    const who = el('div', 'who');
    const doing = el('span', 'doing');
    who.append(el('b', null, v.id), doing);
    const load = el('div', 'load');
    const bar = el('div', 'bar');
    const fill = el('i');
    bar.append(fill);
    const num = el('span', 'num');
    load.append(bar, num);
    row.append(el('i', 'swatch'), who, load);
    list.append(row);
    return {row, doing, fill, num, done: null};
  });
  cityPips(side);
  setText('vanCount', side.vans.length + (state.race ? ' · ' + side.method : ''));
  state.feedKey = '';
  renderTotals();
  renderCompare();
}

function renderTotals() {
  const side = state.sides[state.main];
  if (!side || !side.tl) return;
  setText('kmOf', `of ${fmt(side.tl.distance_km, 1)} km`);
  setText('minOf', `of ${fmt(side.end, 1)} min`);
  setText('missingOf', `of ${side.missing0} at the start`);
}

function renderCompare() {
  const side = state.sides[state.main];
  const vs = $('vs');
  vs.classList.remove('good', 'bad');
  const g = state.race ? state.sides[0].tl : state.greedy;
  if (!state.race && state.method === 'greedy') {
    setTextEl(vs, 'baseline');
    return setText('vsNote', 'greedy is the reference');
  }
  if (!side || !side.tl || g === 'loading' || !g) {
    setTextEl(vs, '…');
    return setText('vsNote', 'solving greedy');
  }
  if (g === 'none' || !(g.distance_km > 0)) {
    setTextEl(vs, '–');
    return setText('vsNote', 'greedy found no plan');
  }
  const pct = (side.tl.distance_km - g.distance_km) / g.distance_km * 100;
  setTextEl(vs, signed(pct, 0) + ' %');
  if (Math.abs(pct) >= 0.5) vs.classList.add(pct < 0 ? 'good' : 'bad');
  setText('vsNote', `greedy ${fmt(g.distance_km, 1)} km`);
}

function updateSidebar(frame, t) {
  const {side, vans, memo} = frame;
  const km = vans.reduce((s, v) => s + v.km, 0);
  setText('km', km.toFixed(1));
  setText('kpiMin', Math.min(t, side.end).toFixed(1));
  setText('missing', String(memo.missing));
  const f = side.missing0 ? 1 - memo.missing / side.missing0 : 1;
  setStyle($('missingBar'), 'transform', `scaleX(${f.toFixed(3)})`);
  vans.forEach((v, i) => {
    const e = state.vanEls[i];
    if (!e) return;
    setTextEl(e.doing, v.doing);
    setTextEl(e.num, `${v.load}/${v.capacity}`);
    setStyle(e.fill, 'transform', `scaleX(${(v.load / v.capacity).toFixed(3)})`);
    if (e.done !== v.done) {
      e.done = v.done;
      e.row.classList.toggle('done', v.done);
    }
  });
  renderFeed(side, t);
  cityHud(frame);
}

function buildFeed(side) {
  const items = [];
  side.vans.forEach(v => {
    v.visits.forEach(x => {
      if (x.drop) items.push({at: x.at_minute, kind: 'drop', color: v.hex, text: `${v.id} drops ${x.drop} at ${x.station_id}`});
      if (x.pickup) items.push({at: x.at_minute, kind: 'pick', color: v.hex, text: `${v.id} picks up ${x.pickup} at ${x.station_id}`});
    });
    v.reroutes.forEach(r => items.push({at: r.at_minute, kind: 'replan', text: `${v.id} re-routed at ${r.node_id}`}));
    if (v.legs.length) items.push({at: v.finish, kind: 'done', color: v.hex, text: `${v.id} done · ${fmt(v.km, 1)} km`});
  });
  closureList().forEach(c => {
    const road = c.ids.map(id => state.world.byEdge[id]).find(Boolean);
    if (road) items.push({at: c.at, kind: 'closed', text: `road ${roadName(road)} closed`});
  });
  state.replans.forEach(r => items.push({at: r.at, kind: 'replan', text: r.text}));
  return items.map((item, i) => Object.assign(item, {i})).sort((a, b) => a.at - b.at || a.i - b.i);
}

function renderFeed(side, t) {
  let n = 0;
  while (n < side.feed.length && side.feed[n].at <= t + 1e-9) n++;
  const key = side.version + ':' + side.feed.length + ':' + n;
  if (key === state.feedKey) return;
  const grew = state.feedKey.startsWith(side.version + ':' + side.feed.length + ':') && n > state.feedCount;
  const fresh = grew ? n - state.feedCount : 0;
  state.feedKey = key;
  state.feedCount = n;
  const list = $('feed');
  list.textContent = '';
  const shown = side.feed.slice(Math.max(0, n - 40), n).reverse();
  if (!shown.length) {
    list.append(el('li', 'ev empty', 'Pickups, drops, closures and re-plans appear here as the day runs.'));
    return;
  }
  shown.forEach((item, i) => {
    const li = el('li', 'ev ' + item.kind + (i < fresh ? ' new' : ''));
    if (item.color) li.style.setProperty('--c', item.color);
    li.append(el('span', 'at num', item.at.toFixed(1)), el('i', 'mark'), el('span', 'what', item.text));
    list.append(li);
  });
}

function buildTimeline() {
  const end = state.end;
  const slider = $('time');
  slider.max = String(end);
  slider.value = String(state.t);
  state.sliderT = state.t;
  setText('end', end.toFixed(1));
  const box = $('ticks');
  box.textContent = '';
  const left = at => (Math.min(at, end) / end * 100).toFixed(3) + '%';
  closureList().forEach(c => {
    if (c.at > end) return;
    const tick = el('i', 'tick');
    tick.style.left = left(c.at);
    box.append(tick);
  });
  const side = state.sides[state.main];
  if (!side) return;
  side.vans.forEach(v => {
    if (!v.legs.length) return;
    const mark = el('i', 'fin');
    mark.style.left = left(v.finish);
    mark.style.setProperty('--c', v.hex);
    box.append(mark);
  });
}

function updateTimeline(t) {
  setText('minute', t.toFixed(1));
  const f = (state.end > 0 ? Math.min(1, t / state.end) : 0).toFixed(4);
  setStyle($('fill'), 'transform', `scaleX(${f})`);
  setStyle($('knob'), 'transform', `translateX(${(f * 100).toFixed(2)}%)`);
  if (!state.dragging && state.sliderT !== t) {
    $('time').value = String(t);
    state.sliderT = t;
  }
  if (state.followIcon !== state.follow) {
    state.followIcon = state.follow;
    $('follow').classList.toggle('on', !!state.follow);
  }
  if (state.playIcon !== state.playing) {
    state.playIcon = state.playing;
    $('play').classList.toggle('playing', state.playing);
    $('play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
  }
  const hint = ready() && t === 0 && !state.playing && !state.busy && !state.wave && !state.preview && !state.story && $('opt').hidden;
  if ($('hint').hidden === hint) $('hint').hidden = !hint;
}
