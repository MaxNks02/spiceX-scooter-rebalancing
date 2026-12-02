const S = 100;
const PERIODS = ['morning', 'daytime', 'evening', 'night'];
const LEVELS = ['hard', 'medium', 'easy', 'reference'];
const VAN_COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2'];
const SLOW = [1.4, 3.6];
const FONT = 'Inter, system-ui, "Segoe UI", sans-serif';
const PAD = 56;
const LEGEND_W = 230;
const MINUS = '−';
const TILT = {rx: 50, orbit: -22};
const ADD = {
  blend: true, depthWriteEnabled: false, blendColorOperation: 'add', blendColorSrcFactor: 'src-alpha',
  blendColorDstFactor: 'one', blendAlphaOperation: 'add', blendAlphaSrcFactor: 'one', blendAlphaDstFactor: 'one',
};
const ON_TOP = {depthCompare: 'always', depthWriteEnabled: false};
const THEMES = {
  dark: {
    road: [50, 60, 92], tint: [214, 140, 64], text: [236, 241, 255], ink: [11, 16, 32], glow: true,
    hover: [141, 155, 255, 230], surplus: [235, 87, 87], deficit: [77, 141, 255], target: [52, 199, 120],
    plan: 40, closed: [255, 77, 87], astar: [56, 214, 240], ucs: [214, 96, 236], neutral: [96, 108, 146],
  },
  light: {
    road: [190, 198, 214], tint: [232, 140, 60], text: [17, 24, 39], ink: [247, 248, 251], glow: false,
    hover: [63, 79, 216, 230], surplus: [214, 54, 64], deficit: [37, 99, 235], target: [22, 163, 74],
    plan: 70, closed: [220, 38, 38], astar: [8, 145, 178], ucs: [192, 38, 211], neutral: [150, 160, 184],
  },
};

const state = {
  groups: {}, ids: new Set(), caseId: null, world: null, sides: [], main: 0, view: null, viewVersion: 0,
  race: false, method: 'sa', closures: [], replans: [], t: 0, end: 1, playing: false, speed: 2, rate: 0, last: 0,
  busy: false, token: 0, theme: 'dark', wave: null, preview: null, points: [], chart: null, chartColors: null,
  raceDone: false, closedMemo: null, drawError: false, greedy: null, compareToken: 0, hover: null,
  vanEls: [], feedKey: '', feedCount: 0, dragging: false, sliderT: -1, playIcon: null, dash: null,
  mode3d: false, viewKind: 'ortho', views: null, cam: {rx: 90, orbit: 0, grow: 0}, camTween: null,
  fly: null, follow: null, followZoom: 0, heightTick: 0, traffic: {v: 1}, story: null, skin: 'dark', dt: 0,
};

const $ = id => document.getElementById(id);
const lastStyle = new WeakMap();

function sleep(ms) {
  return new Promise(done => setTimeout(done, ms));
}

function fmt(value, digits) {
  return Number.isFinite(+value) ? (+value).toFixed(digits) : '-';
}

function signed(value, digits) {
  const text = Math.abs(value).toFixed(digits);
  if (+text === 0) return text;
  return (value < 0 ? MINUS : '+') + text;
}

function setTextEl(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function setText(id, text) {
  setTextEl($(id), text);
}

function setStyle(el, key, value) {
  if (!el) return;
  const seen = lastStyle.get(el) || {};
  if (seen[key] === value) return;
  seen[key] = value;
  lastStyle.set(el, seen);
  el.style[key] = value;
}

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, f) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * f));
}

function theme() {
  return THEMES[state.skin];
}

function trafficColor(f) {
  const th = theme();
  return mix(th.road, th.tint, f * 0.65);
}

function trafficWord(f) {
  return f < 0.34 ? 'light traffic' : f < 0.67 ? 'busy' : 'heavy traffic';
}

function zoneColor(diff) {
  const th = theme();
  return diff > 0 ? th.surplus : diff < 0 ? th.deficit : th.target;
}

function zoneRadius(diff) {
  return diff === 0 ? 4.5 : 11 + Math.min(Math.abs(diff), 10) * 1.1;
}

async function api(method, url, body) {
  const options = {method};
  if (body) {
    options.headers = {'Content-Type': 'application/json'};
    options.body = JSON.stringify(body);
  }
  const res = await fetch(url, options);
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  if (!res.ok) {
    const why = data && (data.error || data.detail);
    const error = new Error(why ? (typeof why === 'string' ? why : JSON.stringify(why)) : res.status + ' ' + res.statusText);
    error.status = res.status;
    throw error;
  }
  return data;
}

function buildWorld(c) {
  const pos = {};
  const flat = c.nodes.every(n => Number.isFinite(n.x_km) && Number.isFinite(n.y_km));
  c.nodes.forEach((n, i) => {
    const a = 2 * Math.PI * i / c.nodes.length;
    pos[n.id] = flat ? [n.x_km * S, n.y_km * S] : [150 * Math.cos(a), 150 * Math.sin(a)];
  });
  const edges = {};
  const pairs = {};
  const byEdge = {};
  const roads = [];
  c.edges.forEach(e => {
    edges[e.id] = e;
    const key = e.from < e.to ? e.from + '|' + e.to : e.to + '|' + e.from;
    if (!pairs[key]) {
      const a = pos[e.from];
      const b = pos[e.to];
      pairs[key] = {key, ids: [], path: [a, b], mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], slow: 0};
      roads.push(pairs[key]);
    }
    const road = pairs[key];
    road.ids.push(e.id);
    road.slow = Math.max(road.slow, e.travel_minutes[c.period] / e.distance_km);
    byEdge[e.id] = road;
  });
  roads.forEach(r => {
    r.f = Math.min(1, Math.max(0, (r.slow - SLOW[0]) / (SLOW[1] - SLOW[0])));
    r.f0 = r.f;
  });
  const trucks = {};
  c.trucks.forEach((t, i) => {
    const hex = VAN_COLORS[i % VAN_COLORS.length];
    const color = rgb(hex);
    const light = (0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]) / 255 > 0.45;
    trucks[t.id] = {
      id: t.id, index: i, node: t.start_node_id, start: pos[t.start_node_id], hex, color,
      label: light ? [11, 16, 32] : [255, 255, 255], capacity: t.capacity || 10,
    };
  });
  const zones = c.stations.map(s => ({id: s.id, node: s.node_id, pos: pos[s.node_id], available: s.available, target: s.target}));
  const pts = Object.values(pos);
  const xs = pts.map(p => p[0]);
  const ys = pts.map(p => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const lengths = roads.map(r => Math.hypot(r.path[1][0] - r.path[0][0], r.path[1][1] - r.path[0][1])).sort((a, b) => a - b);
  const cell = Math.max(10, lengths[Math.floor(lengths.length / 2)] || 50);
  return {c, pos, edges, byEdge, roads, trucks, zones, box, cell};
}

function sameGraph(a, b) {
  if (!a || !b || a.c.nodes.length !== b.c.nodes.length) return false;
  return Object.keys(b.pos).every(id => a.pos[id] && a.pos[id][0] === b.pos[id][0] && a.pos[id][1] === b.pos[id][1]);
}

function roadName(road) {
  return road.key.replace('|', '–');
}

function views() {
  if (!state.views) {
    state.views = {
      ortho: new deck.OrthographicView({id: 'map', flipY: false}),
      orbit: new deck.OrbitView({id: 'map', orbitAxis: 'Z', fovy: 35}),
      city: new deck.OrbitView({id: 'map', orbitAxis: 'Z', fovy: 50, near: 0.03, far: 400}),
    };
  }
  return state.views[cityMode() ? 'city' : state.viewKind];
}

function setView(view) {
  state.view = view;
  state.viewVersion++;
}

function fitView(el, pad) {
  const [x0, y0, x1, y1] = state.world.box;
  const p = Object.assign({top: PAD, right: PAD, bottom: PAD, left: PAD}, pad);
  const w = Math.max(el.clientWidth, 200);
  const h = Math.max(el.clientHeight, 200);
  const dx = Math.max(x1 - x0, 1);
  const dy = Math.max(y1 - y0, 1);
  const scale = Math.max(0.01, Math.min((w - p.left - p.right) / dx, (h - p.top - p.bottom) / dy));
  const cx = (x0 + x1) / 2 - (p.left - p.right) / 2 / scale;
  const cy = (y0 + y1) / 2 + (p.top - p.bottom) / 2 / scale;
  return {target: [cx, cy, 0], zoom: Math.log2(scale), minZoom: -4, maxZoom: 8, width: dx * scale};
}

function openCard() {
  if (!$('opt').hidden) return $('opt');
  if (!$('wavecard').hidden) return $('wavecard');
  return null;
}

function homeView(depth) {
  if (depth && cityMode()) return state.city.pending ? cityAbove() : cityHome();
  const el = state.sides[0].map;
  const card = openCard();
  const pad = state.race ? {top: 40, bottom: 136} : {bottom: 84};
  if (state.story) pad.bottom = 150;
  if (card) pad.left = card.offsetWidth + 44;
  let view = fitView(el, pad);
  if (!state.race && !card && !state.story && (el.clientWidth - view.width) / 2 < LEGEND_W + 20) {
    view = fitView(el, Object.assign({}, pad, {left: LEGEND_W + 30}));
  }
  delete view.width;
  if (depth) {
    view.zoom -= 0.42;
    view.target = [view.target[0], view.target[1] - state.world.cell * 0.45, 0];
    view.rotationX = TILT.rx;
    view.rotationOrbit = TILT.orbit;
    view.minRotationX = 10;
    view.maxRotationX = 90;
  }
  return view;
}

function refit() {
  if (!state.world || !state.sides.length) return;
  state.sides.forEach(s => {
    s.width = s.map.clientWidth;
    s.height = s.map.clientHeight;
  });
  if (state.camTween && state.camTween.isActive()) return;
  if (state.fly) state.fly.kill();
  state.follow = null;
  state.city.home = true;
  setView(homeView(state.viewKind === 'orbit'));
}

function camTo(view, seconds, done) {
  if (state.camTween) state.camTween.kill();
  if (!window.gsap) {
    setView(view);
    if (done) done();
    return;
  }
  const from = state.view;
  const cam = {
    x: from.target[0], y: from.target[1], zoom: from.zoom,
    rx: from.rotationX === undefined ? 90 : from.rotationX, orbit: from.rotationOrbit || 0,
  };
  state.camTween = gsap.to(cam, {
    x: view.target[0], y: view.target[1], zoom: view.zoom,
    rx: view.rotationX === undefined ? 90 : view.rotationX, orbit: view.rotationOrbit || 0,
    duration: seconds, ease: 'power2.inOut',
    onUpdate: () => {
      const next = Object.assign({}, view, {target: [cam.x, cam.y, 0], zoom: cam.zoom});
      if (state.viewKind === 'orbit') Object.assign(next, {rotationX: cam.rx, rotationOrbit: cam.orbit, minRotationX: view.minRotationX || 10, maxRotationX: 90});
      setView(next);
    },
    onComplete: done,
  });
}

function set3d(on, seconds) {
  if (!state.world || !state.sides.length || on === state.mode3d) return;
  state.mode3d = on;
  state.follow = null;
  state.city.pending = false;
  state.city.home = true;
  state.city.orbit = CITY.orbit;
  if (state.fly) state.fly.kill();
  if (window.gsap) gsap.killTweensOf(state.cam);
  const time = seconds === undefined ? 1.2 : seconds;
  if (on) {
    state.viewKind = 'orbit';
    setView(Object.assign({}, state.view, {rotationX: 90, rotationOrbit: 0, minRotationX: 10, maxRotationX: 90}));
    if (window.gsap) gsap.to(state.cam, {grow: 1, duration: time, ease: 'power2.inOut'});
    else state.cam.grow = 1;
    camTo(homeView(true), time);
  } else {
    if (window.gsap) gsap.to(state.cam, {grow: 0, duration: time * 0.8, ease: 'power2.inOut'});
    else state.cam.grow = 0;
    const flat = homeView(false);
    camTo(Object.assign({}, flat, {rotationX: 90, rotationOrbit: 0}), time, () => {
      state.viewKind = 'ortho';
      setView(homeView(false));
    });
  }
  syncControls();
}

function flyTo(pos, hold) {
  if (!window.gsap || !state.view || state.follow) return;
  const home = state.view;
  const cam = {x: home.target[0], y: home.target[1], zoom: home.zoom};
  if (state.fly) state.fly.kill();
  const apply = () => setView(Object.assign({}, state.view, {target: [cam.x, cam.y, 0], zoom: cam.zoom}));
  state.fly = gsap.timeline({onUpdate: apply})
    .to(cam, {x: pos[0], y: pos[1], zoom: home.zoom + 0.9, duration: 0.9, ease: 'power2.inOut'})
    .to(cam, {x: home.target[0], y: home.target[1], zoom: home.zoom, duration: 1.1, ease: 'power2.inOut'}, '+=' + (hold || 1.8));
}

function followNext() {
  const side = state.sides[state.main];
  if (!ready() || !side.trips.length) return;
  const ids = side.trips.map(v => v.id);
  const i = state.follow ? ids.indexOf(state.follow) + 1 : 0;
  if (i >= ids.length) return stopFollow();
  if (state.fly) state.fly.kill();
  state.follow = ids[i];
  state.followZoom = cityMode() ? cityZoom(2.4) : homeView(state.viewKind === 'orbit').zoom + 1.3;
  state.city.home = false;
  toast(`Following ${ids[i]}`, 'info', i + 1 < ids.length ? 'F: next van · Esc: stop' : 'F or Esc: back to the whole map');
  syncControls();
}

function stopFollow() {
  if (!state.follow) return;
  state.follow = null;
  state.city.home = true;
  camTo(homeView(state.viewKind === 'orbit'), 0.9);
  syncControls();
}

function followStep(vans) {
  const van = vans.find(v => v.id === state.follow);
  if (!van || !state.view) return;
  const v = state.view;
  const k = 0.12;
  const x = v.target[0] + (van.pos[0] - v.target[0]) * k;
  const y = v.target[1] + (van.pos[1] - v.target[1]) * k;
  const next = Object.assign({}, v, {target: [x, y, 0], zoom: v.zoom + (state.followZoom - v.zoom) * k});
  if (cityMode()) {
    next.rotationX = v.rotationX + (16.5 - v.rotationX) * 0.05;
    next.rotationOrbit = (v.rotationOrbit || 0) + state.dt * 4.5;
  }
  setView(next);
}

function onViewChange(e) {
  const user = e.interactionState && (e.interactionState.isDragging || e.interactionState.isZooming || e.interactionState.isRotating || e.interactionState.isPanning);
  if (user) {
    if (state.fly) state.fly.kill();
    if (state.camTween) state.camTween.kill();
    state.follow = null;
    state.city.home = false;
    state.city.hold = performance.now() + 6000;
  }
  setView(e.viewState);
}

function makeDeck(side) {
  return new deck.Deck({
    parent: side.map,
    views: views(),
    viewState: state.view,
    controller: true,
    pickingRadius: 6,
    useDevicePixels: !state.city.on,
    deviceProps: {webgl: {antialias: !state.race, preserveDrawingBuffer: false}},
    onAfterRender: () => cityBloom(side),
    onViewStateChange: onViewChange,
    onHover: info => onHover(side, info),
    getCursor: e => (e.isHovering ? 'pointer' : e.isDragging ? 'grabbing' : 'grab'),
    layers: [],
  });
}

function blankSide(method, pane, map, tip, old, keep) {
  return {
    method, pane, map, tip, bloom: map.querySelector('canvas.bloom'), deck: old ? old.deck : null,
    version: old ? old.version + 1 : 0, viewVersion: -1, tl: null, vans: [], trips: [], visits: [], feed: [], end: 0,
    ghost: null, width: old ? old.width : 0, height: old ? old.height : 0,
    heights: old && keep ? old.heights : {}, flashes: [], ripples: [],
  };
}

function layout(methods, keep) {
  state.hover = null;
  const stage = $('stage');
  const same = state.sides.length === methods.length && state.sides.every((s, i) => s.method === methods[i] && s.deck);
  if (same) {
    state.sides = state.sides.map(s => blankSide(s.method, s.pane, s.map, s.tip, s, keep));
    if (!keep) refit();
    return;
  }
  state.sides.forEach(s => s.deck && s.deck.finalize());
  stage.querySelectorAll('.pane').forEach(p => p.remove());
  stage.classList.toggle('two', methods.length > 1);
  state.main = methods.length > 1 ? 1 : 0;
  state.sides = methods.map(method => {
    const pane = document.createElement('section');
    pane.className = 'pane';
    const map = document.createElement('div');
    map.className = 'map';
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    const bloom = document.createElement('canvas');
    bloom.className = 'bloom';
    bloom.hidden = true;
    map.append(tip, bloom);
    pane.append(map);
    stage.insertBefore(pane, $('legend'));
    return blankSide(method, pane, map, tip, null);
  });
  if (state.race) state.sides.forEach(buildHead);
  if (!state.view) state.view = {target: [0, 0, 0], zoom: 0};
  state.sides.forEach(s => s.deck = makeDeck(s));
  refit();
}

function onHover(side, info) {
  const id = info && info.layer && info.layer.id;
  const ok = info && info.object && ['zones', 'columns', 'vans', 'roads', 'closed', 'closed-icons'].includes(id);
  state.hover = ok ? {side, id, object: info.object, x: info.x, y: info.y} : null;
}

function tipText(h, vans, counts) {
  const o = h.object;
  if (h.id === 'zones' || h.id === 'columns') return `${o.id} · ${counts[o.id]} now · target ${o.target}`;
  if (h.id === 'vans') {
    const v = vans.find(x => x.id === o.id) || o;
    return `${v.id} · load ${v.load} / ${v.capacity} · ${v.doing}`;
  }
  if (h.id === 'closed' || h.id === 'closed-icons') return `${roadName(o)} · closed`;
  if (h.id === 'roads') {
    if (state.wave || state.preview || state.story) return '';
    if (isClosed(o, state.t)) return `${roadName(o)} · closed`;
    return `${roadName(o)} · ${trafficWord(o.f)} · click to close`;
  }
  return '';
}

function updateTip(side, vans, counts) {
  const h = state.hover && state.hover.side === side ? state.hover : null;
  const text = h ? tipText(h, vans, counts) : '';
  if (!text) {
    if (!side.tip.hidden) side.tip.hidden = true;
    return;
  }
  setTextEl(side.tip, text);
  if (side.tip.hidden) side.tip.hidden = false;
  const flip = side.width && h.x > side.width - 340;
  const x = Math.round(flip ? h.x - 14 : h.x + 16);
  setStyle(side.tip, 'transform', `translate(${x}px, ${Math.round(h.y + 18)}px)` + (flip ? ' translateX(-100%)' : ''));
}

function roadLayer() {
  const th = theme();
  const live = !state.wave && !state.preview && !state.story;
  const m = state.traffic.v;
  return new deck.PathLayer({
    id: 'roads', data: state.world.roads, getPath: d => d.path, getColor: d => trafficColor(d.f0 + (d.f - d.f0) * m),
    getWidth: 3, widthUnits: 'pixels', capRounded: true, pickable: live, autoHighlight: live,
    highlightColor: th.hover, onClick: info => onRoad(info.object), updateTriggers: {getColor: state.skin + m},
  });
}

function countsAt(side, t) {
  let n = 0;
  while (n < side.visits.length && side.visits[n].at_minute <= t) n++;
  const key = side.version + ':' + n;
  const prev = side.countMemo;
  if (prev && prev.key === key) return prev;
  const counts = {};
  state.world.zones.forEach(z => counts[z.id] = z.available);
  for (let i = 0; i < n; i++) {
    const v = side.visits[i];
    if (v.station_id in counts) counts[v.station_id] += (v.drop || 0) - (v.pickup || 0);
  }
  const off = state.world.zones.filter(z => counts[z.id] !== z.target);
  const missing = state.world.zones.reduce((s, z) => s + Math.max(0, z.target - counts[z.id]), 0);
  side.countMemo = {key, counts, off, missing, n};
  countsMoved(side, prev, side.countMemo);
  return side.countMemo;
}

function countsMoved(side, prev, memo) {
  const forward = prev && memo.n > prev.n && prev.key.split(':')[0] === memo.key.split(':')[0];
  const now = performance.now();
  state.world.zones.forEach(z => {
    const count = memo.counts[z.id];
    let h = side.heights[z.id];
    if (!h) {
      side.heights[z.id] = {v: count};
      return;
    }
    if (h.to === count || (h.to === undefined && h.v === count)) return;
    h.to = count;
    if (window.gsap) gsap.to(h, {v: count, duration: 0.7, ease: 'power2.out', onUpdate: () => state.heightTick++});
    else h.v = count;
    if (forward && count === z.target && prev.counts[z.id] !== z.target && state.playing) {
      side.flashes.push({pos: z.pos, start: now});
    }
  });
  state.heightTick++;
}

function columnHeight(count) {
  return count * (cityMode() ? state.city.unit : state.world.cell * 0.1);
}

function ringPath(z, side) {
  const r = state.world.cell * 0.2;
  const zt = columnHeight(z.target) * state.cam.grow;
  const out = [];
  for (let i = 0; i <= 24; i++) {
    const a = i / 24 * 2 * Math.PI;
    out.push([z.pos[0] + r * Math.cos(a), z.pos[1] + r * Math.sin(a), zt]);
  }
  return out;
}

function columnLayers(side, memo) {
  const th = theme();
  const counts = memo.counts;
  const grow = state.cam.grow;
  const key = memo.key + ':' + state.skin;
  const tick = state.heightTick + ':' + grow.toFixed(3);
  const h = z => (side.heights[z.id] ? side.heights[z.id].v : counts[z.id]);
  return [
    new deck.ColumnLayer({
      id: 'columns', data: state.world.zones, getPosition: d => d.pos, diskResolution: 28,
      radius: state.world.cell * 0.15, extruded: true, getElevation: d => columnHeight(Math.max(0.15, h(d))),
      elevationScale: Math.max(0.001, grow), getFillColor: d => zoneColor(counts[d.id] - d.target),
      pickable: true, onClick: info => onZone(info.object), material: {ambient: 0.55, diffuse: 0.55, shininess: 24},
      updateTriggers: {getElevation: tick, getFillColor: key},
    }),
    new deck.PathLayer({
      id: 'targets', data: state.world.zones, getPath: d => ringPath(d, side), getColor: th.text.concat(190),
      getWidth: 2, widthUnits: 'pixels', parameters: ON_TOP, updateTriggers: {getPath: grow.toFixed(3), getColor: state.skin},
    }),
    new deck.TextLayer({
      id: 'zone-counts', data: memo.off, getPosition: d => [d.pos[0], d.pos[1], columnHeight(Math.max(h(d), d.target)) * grow + 4],
      getText: d => String(counts[d.id]), getSize: 15, getColor: th.text, getPixelOffset: [0, -12],
      fontFamily: FONT, fontWeight: 700, fontSettings: {sdf: true}, outlineWidth: 4, outlineColor: th.ink,
      parameters: ON_TOP, updateTriggers: {getText: key, getPosition: tick, getColor: state.skin},
    }),
  ];
}

function zoneLayers(side, memo) {
  const th = theme();
  const counts = memo.counts;
  const key = memo.key + ':' + state.skin;
  if (state.wave) {
    return [new deck.ScatterplotLayer({
      id: 'zones', data: state.world.zones, getPosition: d => d.pos, getRadius: 7, radiusUnits: 'pixels',
      getFillColor: th.neutral, stroked: true, getLineColor: th.ink, lineWidthUnits: 'pixels', getLineWidth: 2,
      pickable: true, autoHighlight: true, highlightColor: th.hover, onClick: info => onZone(info.object),
      billboard: state.viewKind === 'orbit', parameters: cityMode() ? ON_TOP : {},
      updateTriggers: {getFillColor: state.skin, getLineColor: state.skin},
    })];
  }
  if (state.viewKind === 'orbit') return columnLayers(side, memo);
  return [
    new deck.ScatterplotLayer({
      id: 'zones', data: state.world.zones, getPosition: d => d.pos,
      getRadius: d => zoneRadius(counts[d.id] - d.target), radiusUnits: 'pixels',
      getFillColor: d => zoneColor(counts[d.id] - d.target), stroked: true, getLineColor: th.ink,
      lineWidthUnits: 'pixels', getLineWidth: 2, pickable: true, onClick: info => onZone(info.object),
      updateTriggers: {getRadius: key, getFillColor: key, getLineColor: state.skin},
    }),
    new deck.TextLayer({
      id: 'zone-counts', data: memo.off, getPosition: d => d.pos, getText: d => String(counts[d.id]),
      getSize: 15, getColor: [255, 255, 255], fontFamily: FONT, fontWeight: 700,
      getTextAnchor: 'middle', getAlignmentBaseline: 'center', updateTriggers: {getText: key},
    }),
  ];
}

function flashLayer(side, now) {
  side.flashes = side.flashes.filter(f => now - f.start < 900);
  const th = theme();
  const items = side.flashes.map(f => ({pos: f.pos, a: (now - f.start) / 900}));
  return new deck.ScatterplotLayer({
    id: 'flashes', data: items, getPosition: d => d.pos, getRadius: d => 10 + 34 * d.a, radiusUnits: 'pixels',
    filled: true, stroked: true, getFillColor: d => th.target.concat(Math.round(90 * (1 - d.a))),
    getLineColor: d => th.target.concat(Math.round(255 * (1 - d.a))), lineWidthUnits: 'pixels', getLineWidth: 3,
    billboard: state.viewKind === 'orbit', parameters: ON_TOP,
  });
}

function planLayer(side) {
  const alpha = theme().plan;
  return new deck.PathLayer({
    id: 'plans', data: side.trips, getPath: d => d.path, getColor: d => d.color.concat(alpha),
    getWidth: 2, widthUnits: 'pixels', jointRounded: true, updateTriggers: {getColor: state.skin},
  });
}

function tripsLayers(side, t) {
  const glow = theme().glow;
  const common = {
    data: side.trips, getPath: d => d.path, getTimestamps: d => d.times, capRounded: true, jointRounded: true,
    widthUnits: 'pixels', fadeTrail: true, currentTime: t,
  };
  return [
    new deck.TripsLayer(Object.assign({}, common, {
      id: 'trip-glow', getColor: d => d.color.concat(glow ? 70 : 45), getWidth: 20, trailLength: 10,
      parameters: glow ? ADD : {depthWriteEnabled: false},
    })),
    new deck.TripsLayer(Object.assign({}, common, {
      id: 'trips', getColor: d => d.color, getWidth: 7, trailLength: 14, opacity: glow ? 0.85 : 0.95,
      parameters: glow ? ADD : {depthWriteEnabled: false},
    })),
  ];
}

function popLayer(side, t) {
  const span = Math.max(0.4, (state.rate || SPEEDS[state.speed]) * 1.3);
  const zones = state.world.zones;
  const lift = state.viewKind === 'orbit';
  const items = [];
  for (let i = side.visits.length - 1; state.playing && i >= 0; i--) {
    const v = side.visits[i];
    if (v.at_minute > t) continue;
    if (v.at_minute < t - span) break;
    const zone = zones.find(z => z.id === v.station_id);
    const net = (v.drop || 0) - (v.pickup || 0);
    if (!zone || !net) continue;
    const top = lift ? columnHeight(Math.max(zone.target, (side.heights[zone.id] || {v: 0}).v)) * state.cam.grow : 0;
    items.push({pos: [zone.pos[0], zone.pos[1], top], text: (net > 0 ? '+' : MINUS) + Math.abs(net), color: v.color, f: (t - v.at_minute) / span});
  }
  const th = theme();
  return new deck.TextLayer({
    id: 'pops', data: items, getPosition: d => d.pos, getText: d => d.text, getSize: 20,
    getColor: d => d.color.concat(Math.round(255 * Math.min(1, 1.6 * (1 - d.f)))),
    getPixelOffset: d => [0, -30 - 22 * d.f], fontFamily: FONT, fontWeight: 700, characterSet: 'auto',
    fontSettings: {sdf: true}, outlineWidth: 4, outlineColor: th.ink.concat(230), parameters: ON_TOP,
  });
}

function vanLayers(vans) {
  const th = theme();
  const up = state.viewKind === 'orbit';
  const lifted = vans.map(v => Object.assign({}, v, {at: [v.pos[0], v.pos[1], up ? 3 : 0]}));
  return [
    new deck.ScatterplotLayer({
      id: 'van-halo', data: lifted, getPosition: d => d.at, getRadius: 24, radiusUnits: 'pixels',
      getFillColor: d => d.color.concat(th.glow ? 80 : 60), billboard: up,
      parameters: th.glow ? ADD : ON_TOP, updateTriggers: {getFillColor: state.skin},
    }),
    new deck.ScatterplotLayer({
      id: 'vans', data: lifted, getPosition: d => d.at, getRadius: 12, radiusUnits: 'pixels',
      getFillColor: d => d.color, stroked: true, getLineColor: [255, 255, 255], lineWidthUnits: 'pixels',
      getLineWidth: 3, pickable: true, billboard: up, parameters: ON_TOP,
    }),
    new deck.TextLayer({
      id: 'van-loads', data: lifted, getPosition: d => d.at, getText: d => String(d.load), getSize: 14,
      getColor: d => d.label, fontFamily: FONT, fontWeight: 700,
      getTextAnchor: 'middle', getAlignmentBaseline: 'center', parameters: ON_TOP,
    }),
  ];
}
