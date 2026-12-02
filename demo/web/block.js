const NO_ENTRY = {
  id: 'no-entry', width: 64, height: 64,
  url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="28" fill="#e5363f" stroke="#ffffff" stroke-width="5"/>' +
    '<rect x="15" y="27" width="34" height="10" rx="2.5" fill="#ffffff"/></svg>'),
};

function dashExtension() {
  if (!state.dash) state.dash = new deck.PathStyleExtension({dash: true});
  return state.dash;
}

function closureList() {
  const events = (state.world.c.events || []).map(e => ({ids: e.edge_ids, at: e.at_minute}));
  return events.concat(state.closures.map(c => ({ids: c.ids, at: c.at_minute})));
}

function closedAt(t) {
  const roads = [];
  const seen = new Set();
  closureList().forEach(c => {
    if (c.at > t) return;
    c.ids.forEach(id => {
      const road = state.world.byEdge[id];
      if (road && !seen.has(road.key)) {
        seen.add(road.key);
        roads.push(road);
      }
    });
  });
  const key = roads.map(r => r.key).join(',');
  const memo = state.closedMemo;
  if (memo && memo.key === key && memo.world === state.world) return memo;
  state.closedMemo = {key, world: state.world, roads};
  return state.closedMemo;
}

function isClosed(road, t) {
  return closedAt(t).roads.includes(road);
}

function closedIds(t) {
  return [].concat(...closedAt(t).roads.map(r => r.ids));
}

function closureLayers(t) {
  const th = theme();
  const roads = closedAt(t).roads;
  const now = performance.now();
  const hot = state.closures.filter(c => c.flash && now - c.flash < 1600).map(c => state.world.byEdge[c.edge_id]).filter(Boolean);
  const pulse = hot.length ? 0.5 + 0.5 * Math.sin(now / 90) : 0;
  const k = cityMode() ? 1.7 : 1;
  const layers = [
    new deck.PathLayer({
      id: 'closed-glow', data: roads, getPath: d => d.path, getColor: th.closed.concat(55),
      getWidth: 14 * k, widthUnits: 'pixels', capRounded: true, updateTriggers: {getColor: state.skin},
    }),
    new deck.PathLayer({
      id: 'closed', data: roads, getPath: d => d.path, getColor: th.closed, getWidth: 4 * k, widthUnits: 'pixels',
      extensions: [dashExtension()], getDashArray: [2.2, 1.4], dashJustified: true, pickable: true,
      updateTriggers: {getColor: state.skin},
    }),
  ];
  if (hot.length) {
    layers.unshift(new deck.PathLayer({
      id: 'closed-flash', data: hot, getPath: d => d.path, getColor: th.closed.concat(Math.round(90 + 140 * pulse)),
      getWidth: 26 * k, widthUnits: 'pixels', capRounded: true, updateTriggers: {getColor: pulse},
    }));
  }
  return layers;
}

function closureIcons(t) {
  const lift = cityMode() ? CITY.sign * state.city.data.u : 0;
  return new deck.IconLayer({
    id: 'closed-icons', data: closedAt(t).roads, getPosition: d => [d.mid[0], d.mid[1], lift], getIcon: () => NO_ENTRY,
    getSize: lift ? 30 : 24, sizeUnits: 'pixels', pickable: true, parameters: ON_TOP, updateTriggers: {getPosition: lift},
  });
}

function ghostLayers(side, now) {
  const g = side.ghost;
  if (!g) return [];
  const age = (now - g.start) / 1000;
  const glow = (now - g.freshAt) / 1000;
  if (age > 6 && glow > 3.5) {
    side.ghost = null;
    return [];
  }
  const layers = [new deck.PathLayer({
    id: 'ghost', data: g.old, getPath: d => d.path, getColor: d => d.color, getWidth: 4, widthUnits: 'pixels',
    extensions: [dashExtension()], getDashArray: [2, 1.6], opacity: Math.max(0, 1 - age / 6),
  })];
  if (glow >= 0) {
    const fresh = Math.max(0, 1 - glow / 3.5);
    layers.push(
      new deck.PathLayer({
        id: 'fresh-glow', data: g.fresh, getPath: d => d.path, getColor: d => d.color.concat(90), getWidth: 20,
        widthUnits: 'pixels', jointRounded: true, capRounded: true, opacity: fresh, parameters: theme().glow ? ADD : {},
      }),
      new deck.PathLayer({
        id: 'fresh', data: g.fresh, getPath: d => d.path, getColor: d => d.color, getWidth: 6,
        widthUnits: 'pixels', jointRounded: true, capRounded: true, opacity: fresh,
      }),
    );
  }
  return layers;
}

function rippleLayers(side, now) {
  side.ripples = side.ripples.filter(r => now - r.start < r.life);
  if (!side.ripples.length) return [];
  const th = theme();
  const items = [];
  side.ripples.forEach(r => r.nodes.forEach(n => {
    const age = (now - r.start - n.i * r.step) / 1000;
    if (age < 0 || age > 1.3) return;
    items.push({pos: n.pos, a: age / 1.3});
  }));
  return [new deck.ScatterplotLayer({
    id: 'ripples', data: items, getPosition: d => d.pos, getRadius: d => 6 + 26 * d.a, radiusUnits: 'pixels',
    stroked: true, getFillColor: d => th.astar.concat(Math.round(150 * (1 - d.a))),
    getLineColor: d => th.astar.concat(Math.round(255 * (1 - d.a))), lineWidthUnits: 'pixels', getLineWidth: 2,
    billboard: state.viewKind === 'orbit', parameters: ON_TOP,
  })];
}

function pathOfLegs(legs) {
  return [legs[0].a].concat(legs.map(l => l.b));
}

function nextStop(van, at) {
  const visit = van.visits.find(x => x.at_minute > at);
  const zone = visit && state.world.zones.find(z => z.id === visit.station_id);
  return zone ? zone.node : null;
}

function swap(side, tl, at) {
  const old = side.vans;
  prepare(side, tl);
  const ghosts = [];
  const fresh = [];
  side.changes = [];
  side.vans.forEach(v => {
    const o = old.find(x => x.id === v.id);
    const before = o ? o.legs.filter(l => l.r > at) : [];
    const after = v.legs.filter(l => l.r > at);
    let k = 0;
    while (k < before.length && k < after.length && before[k].id === after[k].id) k++;
    if (k === before.length && k === after.length) return;
    const pale = mix(v.color, [255, 255, 255], 0.3).concat(235);
    if (before.length > k) ghosts.push({path: pathOfLegs(before.slice(k)), color: pale});
    if (after.length > k) fresh.push({path: pathOfLegs(after.slice(k)), color: v.color});
    const oldKm = o ? o.km : 0;
    side.changes.push({id: v.id, from: after[k] ? after[k].from : null, to: nextStop(v, at), extra: v.km - oldKm, at: after[k] ? after[k].a : null});
  });
  const now = performance.now();
  side.ghost = side.changes.length ? {old: ghosts, fresh, start: now, freshAt: now} : null;
  return side.changes.length;
}

async function replanWaves(side, at, token) {
  const jobs = (side.changes || []).filter(c => c.from && c.to && c.from !== c.to).slice(0, 3);
  if (!jobs.length || !side.ghost) return [];
  const ghost = side.ghost;
  ghost.freshAt = Infinity;
  const shut = closedIds(at + 1e-6).join(',');
  const ask = c => api('GET', `/astar?case_id=${encodeURIComponent(state.caseId)}&src=${encodeURIComponent(c.from)}&dst=${encodeURIComponent(c.to)}&closed=${encodeURIComponent(shut)}`).catch(() => null);
  const found = await Promise.all(jobs.map(ask));
  const now = performance.now();
  if (token !== state.token) return [];
  let longest = 0;
  found.forEach(r => {
    if (!r) return;
    const nodes = waveNodes(r.astar);
    const step = Math.min(90, 1400 / Math.max(1, nodes.length));
    side.ripples.push({nodes, start: now, step, life: nodes.length * step + 1400});
    longest = Math.max(longest, nodes.length * step + 300);
  });
  ghost.freshAt = now + longest;
  return found;
}

function vansWord(n) {
  return n === 1 ? '1 van' : n + ' vans';
}

async function closeRoads(roads, how) {
  if (!roads.length || state.busy || !ready()) return null;
  const names = roads.map(roadName);
  const open = roads.filter(r => !isClosed(r, state.t));
  if (!open.length) {
    toast(`Road ${names[0]} is already closed`);
    return null;
  }
  const at = Math.max(0.01, Math.floor(state.t * 100) / 100);
  if (at >= state.world.c.deadline_minutes) {
    toast('Too late in the day to close a road', 'bad');
    return null;
  }
  const previous = state.closures.map(c => ({edge_id: c.edge_id, at_minute: c.at_minute}));
  const stamp = performance.now();
  const added = open.map(r => ({edge_id: r.ids[0], ids: r.ids, at_minute: at, flash: stamp}));
  const token = state.token;
  state.closures.push(...added);
  state.busy = true;
  setBusy(open.length > 1 ? `Closing ${open.length} roads, re-planning…` : `Closing ${names[0]}, re-planning…`);
  if (open.length === 1 && !state.story) flyTo(open[0].mid, 2);
  try {
    const body = s => ({case_id: state.caseId, method: s.method, edge_ids: added.map(c => c.edge_id), at_minute: at, closures: previous});
    const tls = await Promise.all(state.sides.map(s => api('POST', '/block', body(s))));
    if (token !== state.token) return null;
    const changed = state.sides.map((s, i) => swap(s, tls[i], at));
    const n = changed[state.main];
    const label = open.length > 1 ? `${open.length} roads` : open.map(roadName)[0];
    state.replans.push({at, text: n ? `re-planned ${vansWord(n)} around ${label}` : `no van needed ${label}`});
    state.sides.forEach(s => s.feed = buildFeed(s));
    state.feedKey = '';
    state.end = endOf();
    if (state.t > state.end) state.t = state.end;
    buildTimeline();
    renderTotals();
    renderCompare();
    state.busy = false;
    setBusy(null);
    state.sides.forEach(s => replanWaves(s, at, token));
    if (how === 'chaos') toast(`Chaos at minute ${at.toFixed(1)}: ${open.length} roads closed`, 'good', `${vansWord(n)} re-planned on the fly`);
    else if (!state.story) toast(`Road ${label} closed at minute ${at.toFixed(1)}`, 'good', n ? `${vansWord(n)} re-routed around it` : 'no van was going to use it');
    if (!state.race && state.method !== 'greedy') compareGreedy(token);
    return {at, changed: n, side: state.sides[state.main]};
  } catch (e) {
    if (token !== state.token) return null;
    state.closures = state.closures.filter(c => !added.includes(c));
    if (e.status === 409) toast(open.length > 1 ? 'No detour around one of these roads' : `No detour around ${names[0]}`, 'bad', 'The roads stay open');
    else toast('Could not close the road', 'bad', e.message);
    return null;
  } finally {
    if (token === state.token && state.busy) {
      state.busy = false;
      setBusy(null);
    }
  }
}

function block(edgeId) {
  const road = state.world && state.world.byEdge[edgeId];
  if (!road) return null;
  return closeRoads([road], 'click');
}

function onRoad(road) {
  if (!road || state.wave || state.preview || state.story) return;
  closeRoads([road], 'click');
}

function roadsAhead(side, t, per) {
  const out = [];
  side.vans.forEach(v => {
    const roads = [];
    v.legs.filter(l => l.d > t + 0.05).slice(0, per).forEach(l => {
      const road = state.world.byEdge[l.id];
      if (road && !isClosed(road, t) && !roads.includes(road)) roads.push(road);
    });
    if (roads.length) out.push({van: v, roads});
  });
  return out;
}

function randomBlock() {
  if (!ready() || state.busy || state.wave || state.story) return;
  const options = [].concat(...roadsAhead(state.sides[state.main], state.t, 4).map(x => x.roads));
  if (!options.length) return toast('No van has a road ahead to block');
  closeRoads([options[Math.floor(Math.random() * options.length)]], 'key');
}

function chaos() {
  if (!ready() || state.busy || state.wave || state.preview || state.story) return;
  const groups = roadsAhead(state.sides[state.main], state.t, 5).sort(() => Math.random() - 0.5);
  const picks = [];
  groups.forEach(g => {
    const free = g.roads.filter(r => !picks.includes(r));
    if (picks.length < 3 && free.length) picks.push(free[Math.floor(Math.random() * free.length)]);
  });
  const rest = [].concat(...groups.map(g => g.roads)).filter(r => !picks.includes(r));
  while (picks.length < 3 && rest.length) picks.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
  if (!picks.length) return toast('No van has a road ahead to close');
  closeRoads(picks, 'chaos');
}
