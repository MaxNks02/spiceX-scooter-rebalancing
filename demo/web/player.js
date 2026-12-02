const SPEEDS = [1, 2, 5, 10, 20, 40];
const METHODS = ['greedy', 'construct', 'hc', 'sa', 'tabu'];
const METHOD_TITLES = {
  greedy: 'greedy baseline', construct: 'construction heuristic', hc: 'hill climbing', sa: 'simulated annealing',
  tabu: 'tabu search',
};

function idleVan(truck) {
  return {
    id: truck.id, color: truck.color, hex: truck.hex, label: truck.label, capacity: truck.capacity,
    start: truck.start, legs: [], visits: [], reroutes: [], finish: 0, km: 0, path: [], times: [],
  };
}

function prepare(side, tl) {
  const w = state.world;
  side.tl = tl;
  side.version++;
  side.countMemo = null;
  side.end = Math.max(0.1, tl.makespan_minutes || 0);
  const routes = {};
  (tl.routes || []).forEach(r => routes[r.truck_id] = r);
  const trucks = Object.values(w.trucks).sort((a, b) => a.index - b.index);
  side.vans = trucks.map(truck => {
    const r = routes[truck.id];
    const van = idleVan(truck);
    if (!r) return van;
    const legs = (r.traversals || []).filter(x => w.edges[x.edge_id]).map(x => {
      const e = w.edges[x.edge_id];
      return {id: e.id, from: e.from, to: e.to, a: w.pos[e.from], b: w.pos[e.to], d: x.depart_minute, r: x.arrive_minute, km: e.distance_km};
    });
    van.legs = legs;
    van.start = legs.length ? legs[0].a : truck.start;
    van.visits = (r.visits || []).map(x => Object.assign({}, x, {truck: truck.id, color: truck.color}));
    van.reroutes = r.reroutes || [];
    van.finish = legs.length ? legs[legs.length - 1].r : 0;
    van.km = +r.distance_km || legs.reduce((s, l) => s + l.km, 0);
    van.path = [van.start].concat(legs.map(l => l.b));
    van.times = [legs.length ? legs[0].d : 0].concat(legs.map(l => l.r));
    return van;
  });
  side.trips = side.vans.filter(v => v.legs.length > 0);
  side.visits = [].concat(...side.vans.map(v => v.visits)).sort((a, b) => a.at_minute - b.at_minute);
  side.missing0 = w.zones.reduce((s, z) => s + Math.max(0, z.target - z.available), 0);
  side.feed = buildFeed(side);
}

function doingText(x) {
  const parts = [];
  if (x.drop) parts.push('drop ' + x.drop);
  if (x.pickup) parts.push('pick ' + x.pickup);
  return `→ ${x.station_id} · ${parts.join(' · ') || 'pass'}`;
}

function vanAt(v, t) {
  let pos = v.start;
  let km = 0;
  let way = v.legs[0];
  for (const l of v.legs) {
    if (t >= l.r) {
      km += l.km;
      pos = l.b;
      way = l;
      continue;
    }
    if (t > l.d) {
      const f = (t - l.d) / (l.r - l.d);
      km += l.km * f;
      pos = [l.a[0] + (l.b[0] - l.a[0]) * f, l.a[1] + (l.b[1] - l.a[1]) * f];
      way = l;
    }
    break;
  }
  const span = way ? Math.hypot(way.b[0] - way.a[0], way.b[1] - way.a[1]) : 0;
  const dir = span ? [(way.b[0] - way.a[0]) / span, (way.b[1] - way.a[1]) / span] : [1, 0];
  let load = 0;
  let next = null;
  for (const x of v.visits) {
    if (x.at_minute > t) {
      next = x;
      break;
    }
    load = x.load_after;
  }
  const done = !next && (!v.legs.length || t >= v.finish);
  const doing = next ? doingText(next) : !v.legs.length ? 'idle' : done ? 'done' : 'driving';
  return {id: v.id, color: v.color, label: v.label, capacity: v.capacity, pos, dir, km, load, doing, done};
}

function endOf() {
  return Math.max(0.1, ...state.sides.map(s => s.end || 0));
}

function ready() {
  return state.world && state.sides.length > 0 && state.sides.every(s => s.tl);
}

function flatLayers(side, i, vans, memo, t, now) {
  const live = !state.wave && !state.preview;
  const layers = [roadLayer(), ...closureLayers(t)];
  if (live) layers.push(planLayer(side), ...ghostLayers(side, now), ...tripsLayers(side, t));
  if (state.preview && i === state.main) layers.push(...previewLayers());
  layers.push(...rippleLayers(side, now), ...zoneLayers(side, memo), flashLayer(side, now));
  if (state.wave && i === state.main) layers.push(...waveLayers());
  layers.push(closureIcons(t));
  if (live) layers.push(popLayer(side, t), ...vanLayers(vans));
  if (state.story) layers.push(...storyLayers(side, now));
  return layers;
}

function draw(now) {
  if (!state.world || !state.sides.length) return;
  citySkin();
  const t = state.t;
  const city = cityMode();
  const full = ready();
  const vansOf = state.sides.map(side => side.vans.map(v => vanAt(v, t)));
  if (state.follow) followStep(vansOf[state.main]);
  const frames = state.sides.map((side, i) => {
    const vans = vansOf[i];
    const memo = countsAt(side, t);
    const layers = city ? cityLayers(side, i === state.main, vans, memo, t, now) : flatLayers(side, i, vans, memo, t, now);
    if (!city) side.ground = null;
    const props = {layers};
    cityProps(side, props);
    if (side.viewVersion !== state.viewVersion) {
      props.views = views();
      props.viewState = state.view;
      side.viewVersion = state.viewVersion;
    }
    side.deck.setProps(props);
    updateTip(side, vans, memo.counts);
    return {side, vans, memo};
  });
  if (full) {
    updateSidebar(frames[state.main], t);
    if (state.race) updateRace(frames, t);
    checkRace(t);
    if (state.story) storyFrame(frames, t);
  }
  if (state.wave) updateWaveCard();
  updateTimeline(t);
}

function frame(now) {
  const dt = state.last ? Math.min(0.1, (now - state.last) / 1000) : 0;
  state.last = now;
  state.dt = dt;
  cityTick(now);
  if (state.playing && !state.busy && state.world) {
    state.t = Math.min(state.end, state.t + dt * (state.rate || SPEEDS[state.speed]));
    if (state.t >= state.end) state.playing = false;
  }
  try {
    cityCamera(dt, now);
    draw(now);
  } catch (e) {
    if (!state.drawError) toast('Drawing failed', 'bad', e.message);
    state.drawError = true;
  }
  requestAnimationFrame(frame);
}

async function reload(keep) {
  const token = ++state.token;
  state.busy = true;
  state.playing = false;
  state.t = 0;
  state.closures = [];
  state.replans = [];
  state.closedMemo = null;
  state.preview = null;
  state.raceDone = false;
  state.greedy = null;
  stopWave(true);
  closeOpt(true);
  hideBanner();
  layout(methodsNow(), keep);
  syncControls();
  const names = state.sides.map(s => s.method).join(' and ');
  setBusy(`Solving with ${names}…`);
  if (!state.race && state.method !== 'greedy') compareGreedy(token);
  try {
    const tls = await Promise.all(state.sides.map(s => api('POST', '/solve', {case_id: state.caseId, method: s.method})));
    if (token !== state.token) return;
    state.sides.forEach((s, i) => prepare(s, tls[i]));
    state.end = endOf();
    state.t = 0;
    buildSidebar();
    buildTimeline();
    if (state.race && !state.story) {
      state.playing = true;
      state.played = true;
    }
    const tl = tls[state.main];
    if (!tl.complete) toast('This plan leaves zones off target', 'bad', `${tl.unmet_target} scooters still missing at the end`);
  } catch (e) {
    if (token === state.token) toast('Could not solve this case', 'bad', e.message);
  } finally {
    if (token === state.token) {
      state.busy = false;
      setBusy(null);
    }
  }
}

async function compareGreedy(token) {
  const mine = ++state.compareToken;
  state.greedy = 'loading';
  renderCompare();
  const list = state.closures.map(c => ({edge_id: c.edge_id, at_minute: c.at_minute}));
  let result = 'none';
  try {
    if (!list.length) {
      result = await api('POST', '/solve', {case_id: state.caseId, method: 'greedy'});
    } else {
      const last = list[list.length - 1];
      result = await api('POST', '/block', {
        case_id: state.caseId, method: 'greedy', edge_id: last.edge_id, at_minute: last.at_minute, closures: list.slice(0, -1),
      });
    }
  } catch (e) {
    result = 'none';
  }
  if (token !== state.token || mine !== state.compareToken) return;
  state.greedy = result;
  renderCompare();
}

function togglePlay() {
  if (!ready()) return;
  if (state.wave) stopWave();
  if (state.preview || !$('opt').hidden) closeOpt();
  if (!state.playing && state.t >= state.end - 1e-6) state.t = 0;
  state.playing = !state.playing;
  state.played = true;
}

function seek(t) {
  state.t = Math.max(0, Math.min(state.end, t));
  state.sliderT = state.t;
}

function setSpeed(i) {
  state.speed = Math.max(0, Math.min(SPEEDS.length - 1, i));
  setText('speed', SPEEDS[state.speed] + ' min/s');
}

function setMethod(m) {
  if (state.busy || !state.world) return;
  if (state.race && m === 'greedy') return;
  if (m === (state.race ? ourMethod() : state.method)) return;
  state.method = m;
  reload();
}

function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.body.classList.toggle('light', state.theme === 'light');
  state.city.bright = state.theme === 'light';
  state.chartColors = null;
  if (state.chart) chartSet(state.points);
}

function escape() {
  if (!$('keysOverlay').hidden) return toggleKeys(false);
  if (state.story) return stopStory();
  if (state.follow) return stopFollow();
  if (state.wave) return stopWave();
  if (!$('opt').hidden) return closeOpt();
  cityBack();
}

function onKey(e) {
  const target = e.target || {};
  const tag = target.tagName;
  if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && target.type !== 'range')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') return escape();
  if (e.key === '?') {
    e.preventDefault();
    return toggleKeys();
  }
  if (!$('keysOverlay').hidden) return;
  if (tag === 'BUTTON' && (e.code === 'Space' || e.key === 'Enter')) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === 'q') return cityCycle();
  if (key === 'p') return cityBright();
  if (state.story) return storyKey(e);
  if (key === 'd') return startStory();
  if (key === 'v') return set3d(!state.mode3d);
  if (key === 'f') return followNext();
  if (key === 'c') return chaos();
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'b' || e.key === 'B') {
    randomBlock();
  } else if (e.key === 'r' || e.key === 'R') {
    toggleRace();
  } else if (e.key >= '1' && e.key <= '4') {
    switchPeriod(+e.key - 1);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    setSpeed(state.speed - 1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    setSpeed(state.speed + 1);
  }
}

function bind() {
  $('play').onclick = togglePlay;
  $('slower').onclick = () => setSpeed(state.speed - 1);
  $('faster').onclick = () => setSpeed(state.speed + 1);
  $('theme').onclick = toggleTheme;
  $('keys').onclick = () => toggleKeys();
  $('keysClose').onclick = () => toggleKeys(false);
  $('keysOverlay').onclick = e => {
    if (e.target === $('keysOverlay')) toggleKeys(false);
  };
  $('block').onclick = randomBlock;
  $('chaos').onclick = chaos;
  $('follow').onclick = () => followNext();
  $('story').onclick = () => startStory();
  $('view2d').onclick = () => set3d(false);
  $('view3d').onclick = () => set3d(true);
  $('race').onclick = toggleRace;
  $('optimize').onclick = optimize;
  $('astar').onclick = toggleWave;
  $('optClose').onclick = () => closeOpt();
  $('waveClose').onclick = () => stopWave();
  const slider = $('time');
  slider.oninput = e => seek(+e.target.value);
  slider.onpointerdown = () => state.dragging = true;
  slider.onpointerup = () => state.dragging = false;
  slider.onchange = () => state.dragging = false;
  $('case').onchange = e => {
    e.target.blur();
    loadCase(e.target.value);
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', e => {
    const button = e.target.closest && e.target.closest('button');
    if (button && e.detail > 0) button.blur();
  });
}

async function loadFonts() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 16px Inter`)));
  } catch (e) {
    return;
  }
}

async function start() {
  buildTopBar();
  bind();
  setSpeed(state.speed);
  if (!window.deck) return toast('The map library did not load', 'bad', 'demo/web/vendor/deck.min.js is missing');
  new ResizeObserver(() => refit()).observe($('stage'));
  await loadFonts();
  requestAnimationFrame(frame);
  try {
    await fetchCases();
  } catch (e) {
    return toast('Server not reachable', 'bad', e.message);
  }
  const first = state.ids.has('hard_night_s11') ? 'hard_night_s11' : [...state.ids][0];
  if (first) await loadCase(first);
  if (state.city.pending) cityIntro();
}

window.addEventListener('DOMContentLoaded', start);
