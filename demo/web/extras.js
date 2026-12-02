const WAVE_STEP = 0.11;

function previewOf(paths) {
  if (!paths) return null;
  const w = state.world;
  return Object.keys(paths).map(tid => {
    const truck = w.trucks[tid];
    if (!truck || !Array.isArray(paths[tid])) return null;
    const pts = [truck.start];
    paths[tid].forEach(id => {
      const e = w.edges[id];
      if (e) pts.push(w.pos[e.to]);
    });
    return {path: pts, color: truck.color};
  }).filter(p => p && p.path.length > 1);
}

function previewLayers() {
  return [
    new deck.PathLayer({
      id: 'preview-glow', data: state.preview, getPath: d => d.path, getColor: d => d.color.concat(60),
      getWidth: 12, widthUnits: 'pixels', jointRounded: true, capRounded: true,
    }),
    new deck.PathLayer({
      id: 'preview', data: state.preview, getPath: d => d.path, getColor: d => d.color,
      getWidth: 4, widthUnits: 'pixels', jointRounded: true, capRounded: true,
    }),
  ];
}

function cssColors() {
  const css = getComputedStyle(document.body);
  const get = name => css.getPropertyValue(name).trim();
  return {muted: get('--muted'), line: get('--line'), accent: get('--accent'), fg: get('--fg')};
}

function shortNumber(v) {
  return Math.abs(v) >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : String(v);
}

function chartSet(points) {
  if (!state.chart) return;
  if (!state.chartColors) state.chartColors = cssColors();
  const c = state.chartColors;
  const axis = {
    axisLabel: {color: c.muted, fontSize: 16, fontFamily: FONT},
    axisLine: {lineStyle: {color: c.line}}, axisTick: {show: false},
  };
  state.chart.setOption({
    animation: false,
    textStyle: {fontFamily: FONT},
    grid: {left: 52, right: 18, top: 16, bottom: 30},
    xAxis: Object.assign({type: 'value', min: 'dataMin', max: 'dataMax', splitLine: {show: false}}, axis, {
      axisLabel: Object.assign({}, axis.axisLabel, {formatter: shortNumber}),
    }),
    yAxis: Object.assign({type: 'value', scale: true, splitNumber: 3, splitLine: {lineStyle: {color: c.line}}}, axis, {
      axisLabel: Object.assign({}, axis.axisLabel, {formatter: v => v.toFixed(0)}),
    }),
    series: [{
      type: 'line', data: points, step: 'end', showSymbol: false, smooth: false,
      lineStyle: {width: 3, color: c.accent}, itemStyle: {color: c.accent}, areaStyle: {color: c.accent, opacity: 0.12},
    }],
  });
}

function openOpt(method) {
  $('opt').hidden = false;
  setText('optTitle', `Live optimisation · ${method}`);
  setText('optStatus', `Running ${METHOD_TITLES[method] || method} on ${caseTitle(state.caseId)}…`);
  setText('optIter', '');
  setText('optDelta', '');
  setText('optNote', '');
  state.points = [];
  if (window.echarts) {
    if (!state.chart) state.chart = echarts.init($('optChart'));
    state.chart.resize();
    chartSet([]);
  }
  syncControls();
  refit();
}

function closeOpt(quiet) {
  state.optToken = (state.optToken || 0) + 1;
  const was = !$('opt').hidden || state.preview;
  $('opt').hidden = true;
  state.preview = null;
  if (!quiet && was) {
    syncControls();
    refit();
  }
}

async function optimize() {
  if (state.busy || !ready()) return;
  if (state.race) return toast('Live optimisation runs in the single view', 'info', 'Press R to leave the race');
  if (!$('opt').hidden) return closeOpt();
  if (state.wave) stopWave(true);
  await runOptimise(ourMethod(), () => true);
}

async function runOptimise(method, alive) {
  const token = state.token;
  closeOpt(true);
  const mine = state.optToken;
  state.playing = false;
  openOpt(method);
  state.busy = true;
  setBusy(`Optimising with ${method}…`);
  let snaps = null;
  try {
    snaps = await api('POST', '/optimize', {case_id: state.caseId, method});
  } catch (e) {
    toast('Optimisation failed', 'bad', e.message);
  }
  if (token === state.token) {
    state.busy = false;
    setBusy(null);
  }
  const live = () => token === state.token && mine === state.optToken && alive();
  if (!live()) return null;
  if (!Array.isArray(snaps) || !snaps.length) {
    setText('optStatus', 'The optimizer sent no progress.');
    return null;
  }
  setText('optStatus', `${snaps.length} improvements, replayed`);
  const step = Math.min(900, 5000 / snaps.length);
  let x = 0;
  for (let i = 0; i < snaps.length; i++) {
    if (!live()) return null;
    const s = snaps[i];
    x = Number.isFinite(+s.iteration) ? +s.iteration : i;
    state.points.push([x, +s.km]);
    chartSet(state.points);
    state.preview = previewOf(s.paths) || state.preview;
    setText('optIter', `iteration ${x.toLocaleString('en-US')} · ${fmt(s.km, 1)} km`);
    await wait(step);
  }
  const first = +snaps[0].km;
  const last = +snaps[snaps.length - 1].km;
  const saved = first - last;
  setText('optStatus', state.story ? `${snaps.length} improvements` : `${snaps.length} improvements · Space plays the final plan`);
  setText('optDelta', saved > 0.005 ? `${MINUS}${saved.toFixed(1)} km` : '0 km');
  setText('optNote', `${fmt(first, 1)} → ${fmt(last, 1)} km` + (first > 0 ? ` · ${signed(-saved / first * 100, 0)} %` : ''));
  return {first, last, iterations: x, count: snaps.length};
}

function toggleWave() {
  if (!ready()) return;
  if (state.race) return toast('The A* wave works in the single view', 'info', 'Press R to leave the race');
  if (state.wave) return stopWave();
  closeOpt(true);
  state.wave = {picks: [], k: 0};
  state.playing = false;
  $('wavecard').hidden = true;
  showGuide('A* wave: click the start zone');
  syncControls();
  refit();
}

function showGuide(text) {
  setText('guideText', text);
  $('guide').hidden = false;
}

function stopWave(quiet) {
  const w = state.wave;
  if (w && w.tween) w.tween.kill();
  state.wave = null;
  $('guide').hidden = true;
  const was = !$('wavecard').hidden;
  $('wavecard').hidden = true;
  if (!quiet) {
    syncControls();
    if (was) refit();
  }
}

function waveNodes(ids) {
  return (ids || []).filter(id => state.world.pos[id]).map((id, i) => ({id, i, pos: state.world.pos[id]}));
}

function pathOf(src, edgeIds) {
  const w = state.world;
  const pts = [w.pos[src]];
  edgeIds.forEach(id => {
    const e = w.edges[id];
    if (e) pts.push(w.pos[e.to]);
  });
  return pts;
}

async function onZone(zone) {
  if (!state.wave || !zone) return;
  if (state.wave.astar) {
    if (state.wave.tween) state.wave.tween.kill();
    state.wave = {picks: [], k: 0};
  }
  const wave = state.wave;
  if (wave.picks.length >= 2) return;
  if (wave.picks.length === 1 && wave.picks[0].id === zone.id) return;
  wave.picks.push(zone);
  if (wave.picks.length < 2) return showGuide(`Start ${zone.id} · now click the goal zone`);
  const [a, b] = wave.picks;
  showGuide(`${a.id} → ${b.id} · searching…`);
  const q = `case_id=${encodeURIComponent(state.caseId)}&src=${encodeURIComponent(a.node)}&dst=${encodeURIComponent(b.node)}`;
  try {
    const r = await api('GET', '/astar?' + q);
    if (state.wave !== wave) return;
    wave.astar = waveNodes(r.astar);
    wave.ucs = waveNodes(r.ucs);
    wave.path = pathOf(a.node, r.edge_ids || []);
    wave.minutes = r.minutes;
    wave.km = r.km;
    wave.k = 0;
    wave.shown = '';
    const total = Math.max(wave.astar.length, wave.ucs.length) + 1;
    if (window.gsap) wave.tween = gsap.to(wave, {k: total, duration: Math.min(10, WAVE_STEP * total + 0.3), ease: 'none'});
    else wave.k = total;
    showGuide(`${a.id} → ${b.id} · click two zones for a new search`);
    $('wavecard').hidden = false;
    refit();
  } catch (e) {
    if (state.wave === wave) {
      state.wave = {picks: [], k: 0};
      showGuide('A* wave: click the start zone');
    }
    toast('The search failed', 'bad', e.message);
  }
}

function waveCounts(w) {
  const k = Math.floor(w.k);
  return {na: Math.min(w.astar.length, k), nu: Math.min(w.ucs.length, k)};
}

function updateWaveCard() {
  const w = state.wave;
  if (!w || !w.astar) return;
  const {na, nu} = waveCounts(w);
  setText('waveA', String(na));
  setText('waveU', String(nu));
  const done = na >= w.astar.length && nu >= w.ucs.length;
  let note = '';
  if (na >= w.astar.length && w.path.length > 1) note = `path ${fmt(w.minutes, 1)} min · ${fmt(w.km, 2)} km`;
  if (done && w.ucs.length > w.astar.length) {
    note += ` · A* expanded ${Math.round((1 - w.astar.length / w.ucs.length) * 100)} % fewer nodes`;
  }
  setText('waveNote', note);
}

function waveLayers() {
  const w = state.wave;
  const th = theme();
  const layers = [];
  if (w.astar) {
    const k = w.k;
    const {na, nu} = waveCounts(w);
    const pulse = d => Math.max(0, 1 - (k - d.i) / 2.5);
    layers.push(
      new deck.ScatterplotLayer({
        id: 'ucs', data: w.ucs.slice(0, nu), getPosition: d => d.pos, getRadius: d => 14 + 8 * pulse(d), radiusUnits: 'pixels',
        filled: false, stroked: true, getLineColor: th.ucs, lineWidthUnits: 'pixels', getLineWidth: 3,
        updateTriggers: {getRadius: k, getLineColor: state.theme},
      }),
      new deck.ScatterplotLayer({
        id: 'astar', data: w.astar.slice(0, na), getPosition: d => d.pos, getRadius: d => 8 + 7 * pulse(d), radiusUnits: 'pixels',
        getFillColor: th.astar, updateTriggers: {getRadius: k, getFillColor: state.theme},
      }),
    );
    if (na >= w.astar.length && w.path.length > 1) {
      layers.push(
        new deck.PathLayer({
          id: 'apath-glow', data: [{path: w.path}], getPath: d => d.path, getColor: th.astar.concat(70),
          getWidth: 16, widthUnits: 'pixels', capRounded: true, jointRounded: true,
        }),
        new deck.PathLayer({
          id: 'apath', data: [{path: w.path}], getPath: d => d.path, getColor: th.text,
          getWidth: 5, widthUnits: 'pixels', capRounded: true, jointRounded: true,
        }),
      );
    }
  }
  const picks = w.picks.map((z, i) => ({pos: z.pos, text: i ? 'goal' : 'start'}));
  layers.push(
    new deck.ScatterplotLayer({
      id: 'picks', data: picks, getPosition: d => d.pos, getRadius: 19, radiusUnits: 'pixels',
      filled: false, stroked: true, getLineColor: th.text, lineWidthUnits: 'pixels', getLineWidth: 3,
      updateTriggers: {getLineColor: state.theme},
    }),
    new deck.TextLayer({
      id: 'pick-labels', data: picks, getPosition: d => d.pos, getText: d => d.text, getSize: 16,
      getColor: th.text, getPixelOffset: [0, -34], fontFamily: FONT, fontWeight: 700,
      fontSettings: {sdf: true}, outlineWidth: 4, outlineColor: th.ink, updateTriggers: {getColor: state.theme},
    }),
  );
  return layers;
}
