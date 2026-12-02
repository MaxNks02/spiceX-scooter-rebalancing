const TEAM = 'spiceX — Grigorii Altukhov · To Chi Nian Khong · Maman Torebaev · Alexandra Pokhvalova';
const SCENES = [
  {title: 'After the morning rush', run: sceneRush},
  {title: 'Greedy: one zone to one zone', run: sceneGreedy},
  {title: 'Our plan: several zones per trip', run: sceneOurs},
  {title: 'The result', run: sceneResult},
  {title: 'Road closed: A* finds a detour', run: sceneClosure},
  {title: 'Simulated annealing at work', run: sceneAnneal},
  {title: 'spiceX', run: sceneFinal},
];

function alive(token) {
  return !!state.story && state.story.token === token;
}

async function wait(ms) {
  let left = ms;
  while (left > 0) {
    const step = Math.min(left, 50);
    await sleep(step);
    if (!(state.story && state.story.paused)) left -= step;
  }
}

async function waitFor(check, token, ms) {
  let left = ms || 60000;
  while (alive(token) && left > 0 && !check()) {
    await sleep(60);
    if (!state.story.paused) left -= 60;
  }
  return alive(token);
}

function storyCase() {
  const p = caseParts(state.caseId);
  if (p && p.level === 'hard') return state.caseId;
  if (state.ids.has('hard_night_s11')) return 'hard_night_s11';
  return (state.groups.hard || [])[0] || state.caseId;
}

function caption(text, title) {
  setText('capText', text);
  if (title !== undefined) setText('capTitle', title);
}

function renderSteps() {
  const st = state.story;
  setText('capStep', `${st.i + 1} / ${SCENES.length}`);
  const dots = $('capDots');
  dots.textContent = '';
  SCENES.forEach((s, i) => dots.append(el('i', i === st.i ? 'on' : i < st.i ? 'seen' : '')));
}

async function startStory() {
  if (state.story || state.busy || !state.world) return;
  const id = storyCase();
  stopWave(true);
  closeOpt(true);
  toggleKeys(false);
  state.follow = null;
  state.story = {i: -1, token: 0, paused: false, caseId: id, greedy: null, ours: null, hud: null, pulse: false, search: null};
  document.body.classList.add('story');
  $('caption').hidden = false;
  caption('Preparing the show…', 'Demo');
  setText('capStep', '');
  state.race = false;
  state.method = 'sa';
  await loadCase(id);
  if (!state.story) return;
  if (!ready()) {
    toast('The demo needs the solver', 'bad', 'the server did not answer');
    return stopStory();
  }
  state.story.ours = state.sides[0].tl;
  try {
    state.story.greedy = await api('POST', '/solve', {case_id: id, method: 'greedy'});
  } catch (e) {
    toast('Greedy did not solve', 'bad', e.message);
  }
  if (!state.story) return;
  goScene(0);
}

function resetScene() {
  const st = state.story;
  st.hud = null;
  st.pulse = false;
  $('hud').hidden = true;
  $('storycard').hidden = true;
  document.body.classList.remove('dim');
  hideBanner();
  closeOpt(true);
  syncControls();
  if (state.camTween) state.camTween.kill();
  if (state.fly) state.fly.kill();
  state.follow = null;
  state.rate = 0;
  state.playing = false;
  if (window.gsap) gsap.globalTimeline.resume();
}

function goScene(i) {
  const st = state.story;
  if (!st || i < 0 || i >= SCENES.length) return;
  st.i = i;
  st.paused = false;
  const token = ++st.token;
  resetScene();
  renderSteps();
  caption('', SCENES[i].title);
  SCENES[i].run(token).catch(e => {
    if (!alive(token)) return;
    toast(`Scene ${i + 1} skipped`, 'bad', e.message);
    if (i + 1 < SCENES.length) goScene(i + 1);
  });
}

function pauseStory() {
  const st = state.story;
  st.paused = !st.paused;
  if (st.paused) {
    st.wasPlaying = state.playing;
    state.playing = false;
    if (window.gsap) gsap.globalTimeline.pause();
  } else {
    if (window.gsap) gsap.globalTimeline.resume();
    state.playing = st.wasPlaying;
  }
  document.body.classList.toggle('paused', st.paused);
}

function storyKey(e) {
  if (e.key === 'ArrowRight' || e.key === 'PageDown') {
    e.preventDefault();
    goScene(state.story.i + 1);
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault();
    goScene(state.story.i - 1);
  } else if (e.code === 'Space') {
    e.preventDefault();
    pauseStory();
  }
}

function stopStory() {
  if (!state.story) return;
  state.story.token++;
  if (state.story.paused && window.gsap) gsap.globalTimeline.resume();
  resetScene();
  state.story = null;
  document.body.classList.remove('story', 'paused', 'dim');
  $('caption').hidden = true;
  state.race = false;
  state.method = 'sa';
  reload();
}

function showTimelines(list) {
  const methods = list.map(x => x.method);
  state.race = list.length > 1;
  state.method = methods[methods.length - 1];
  state.closures = [];
  state.replans = [];
  state.closedMemo = null;
  state.preview = null;
  state.raceDone = false;
  layout(methods);
  syncControls();
  state.sides.forEach((s, i) => prepare(s, list[i].tl));
  state.end = endOf();
  state.t = 0;
  state.greedy = state.story.greedy;
  buildSidebar();
  buildTimeline();
}

function playScene(seconds, token) {
  state.rate = Math.max(0.5, state.end / seconds);
  state.t = 0;
  state.playing = true;
  return waitFor(() => state.t >= state.end - 1e-6, token, seconds * 1000 + 30000);
}

function totalKm(vans) {
  return vans.reduce((s, v) => s + v.km, 0);
}

function storyFrame(frames, t) {
  const st = state.story;
  if (!st || !st.hud) return;
  const f = frames[st.hud.side] || frames[0];
  setText('hudLabel', st.hud.label);
  setText('hudValue', totalKm(f.vans).toFixed(1) + ' km');
}

function storyLayers(side, now) {
  const st = state.story;
  if (!st || !st.pulse || !side.countMemo) return [];
  const th = theme();
  const counts = side.countMemo.counts;
  const items = [];
  state.world.zones.forEach((z, i) => {
    const diff = counts[z.id] - z.target;
    if (!diff) return;
    const phase = ((now / 1400) + i * 0.13) % 1;
    const a = diff > 0 ? phase : 1 - phase;
    items.push({pos: z.pos, a, color: diff > 0 ? th.surplus : th.deficit, size: Math.min(Math.abs(diff), 8)});
  });
  return [new deck.ScatterplotLayer({
    id: 'story-pulse', data: items, getPosition: d => d.pos, getRadius: d => 10 + (16 + d.size * 3) * d.a,
    radiusUnits: 'pixels', filled: false, stroked: true, lineWidthUnits: 'pixels', getLineWidth: 3,
    getLineColor: d => d.color.concat(Math.round(230 * (1 - Math.abs(d.a - 0.35) / 0.65))),
    billboard: false, parameters: ON_TOP, updateTriggers: {getRadius: now, getLineColor: now},
  })];
}

async function sceneRush(token) {
  const ours = state.story.ours;
  showTimelines([{method: 'sa', tl: ours}]);
  const zones = state.world.zones;
  const misplaced = zones.reduce((s, z) => s + Math.max(0, z.available - z.target), 0);
  const full = zones.filter(z => z.available > z.target).length;
  const dry = zones.filter(z => z.available < z.target).length;
  caption(`After the morning rush ${misplaced} scooters stand in the wrong place: ${full} zones overflow, ${dry} zones run dry.`);
  if (!state.mode3d) set3d(true, 0.01);
  await sleep(60);
  if (cityMode()) {
    cityIntro();
    state.story.pulse = true;
    await wait(4900);
  } else {
    const home = homeView(true);
    setView(Object.assign({}, home, {zoom: home.zoom - 1.4, rotationX: 82, rotationOrbit: -75}));
    camTo(home, 3.2);
    state.story.pulse = true;
    await wait(3400);
  }
  if (!alive(token)) return;
  caption(`Red columns are zones with too many scooters, blue rings are zones that are short. ${state.world.c.trucks.length} vans with room for 10 each have to fix it.`);
}

async function sceneGreedy(token) {
  const greedy = state.story.greedy;
  if (!greedy) throw new Error('no greedy plan');
  showTimelines([{method: 'greedy', tl: greedy}]);
  state.story.hud = {label: 'greedy has driven', side: 0};
  $('hud').hidden = false;
  caption('Greedy takes the fullest zone and drives it to the emptiest one, one trip at a time.');
  if (!(await playScene(9, token))) return;
  caption(`Greedy needs ${fmt(greedy.distance_km, 1)} km and ${fmt(greedy.makespan_minutes, 1)} minutes to put every scooter back.`);
}

async function sceneOurs(token) {
  const {greedy, ours} = state.story;
  if (!greedy || !ours) throw new Error('missing a plan');
  showTimelines([{method: 'greedy', tl: greedy}, {method: 'sa', tl: ours}]);
  caption('Our plan loads up to 10 scooters from several zones per trip. Same vans, same clock, columns turn green when a zone is right.');
  await playScene(11, token);
}

function countUp(node, to, format, seconds) {
  const box = {v: 0};
  if (!window.gsap) return setTextEl(node, format(to));
  gsap.to(box, {v: to, duration: seconds, ease: 'power2.out', onUpdate: () => setTextEl(node, format(box.v))});
}

async function sceneResult(token) {
  const {greedy, ours} = state.story;
  if (!greedy || !ours) throw new Error('missing a plan');
  if (!state.race) showTimelines([{method: 'greedy', tl: greedy}, {method: 'sa', tl: ours}]);
  state.t = state.end;
  const pct = (ours.distance_km - greedy.distance_km) / greedy.distance_km * 100;
  const times = greedy.makespan_minutes / Math.max(0.01, ours.makespan_minutes);
  const card = $('storycard');
  card.textContent = '';
  card.className = 'card result';
  const row = el('div', 'big-row');
  const km = el('div', 'big');
  const kmValue = el('b', 'num good', '0 %');
  km.append(kmValue, el('span', null, 'km driven'), el('small', 'num', `${fmt(ours.distance_km, 1)} vs ${fmt(greedy.distance_km, 1)} km`));
  const fast = el('div', 'big');
  const fastValue = el('b', 'num good', '1.0×');
  fast.append(fastValue, el('span', null, 'faster'), el('small', 'num', `${fmt(ours.makespan_minutes, 1)} vs ${fmt(greedy.makespan_minutes, 1)} min`));
  row.append(km, fast);
  card.append(el('h3', null, `${caseTitle(state.caseId)} · ours (sa) against greedy`), row);
  card.hidden = false;
  if (window.gsap) gsap.fromTo(card, {y: 30, opacity: 0}, {y: 0, opacity: 1, duration: 0.6, ease: 'power3.out'});
  countUp(kmValue, pct, v => `${signed(v, 0)} %`, 1.8);
  countUp(fastValue, times, v => `${Math.max(1, v).toFixed(1)}×`, 1.8);
  caption(`Same scooters, same vans: ${signed(pct, 0)} % km and ${times.toFixed(1)} times faster than greedy.`);
}

function closureTarget(side) {
  const end = side.end;
  const options = [];
  side.vans.forEach(v => v.legs.forEach((l, j) => {
    if (j < 2 || l.d < end * 0.2 || l.d > end * 0.6) return;
    const prev = v.legs[j - 1];
    if (l.d - prev.d < 0.4 || !nextStop(v, l.d - 0.25)) return;
    const road = state.world.byEdge[l.id];
    if (!road || isClosed(road, l.d)) return;
    options.push({van: v, road, at: Math.max(prev.d + 0.1, l.d - 0.3), score: Math.abs(l.d - end * 0.35)});
  }));
  return options.sort((a, b) => a.score - b.score);
}

async function sceneClosure(token) {
  const ours = state.story.ours;
  showTimelines([{method: 'sa', tl: ours}]);
  const side = state.sides[0];
  const options = closureTarget(side).slice(0, 4);
  if (!options.length) throw new Error('no van is driving');
  caption('Halfway through the day a road closes. Nobody knew it in advance.');
  for (const pick of options) {
    state.t = Math.max(0, pick.at - 5);
    state.rate = 3;
    state.playing = true;
    if (!(await waitFor(() => state.t >= pick.at, token, 20000))) return;
    state.playing = false;
    state.t = pick.at;
    if (cityMode()) cityLook(pick.road.mid, 1.4);
    else flyTo(pick.road.mid, 4.5);
    await wait(cityMode() ? 1300 : 700);
    if (!alive(token)) return;
    const done = await closeRoads([pick.road], 'story');
    if (!alive(token)) return;
    if (!done) continue;
    const change = (done.side.changes || []).find(c => c.id === pick.van.id) || (done.side.changes || [])[0];
    const extra = change ? change.extra : 0;
    const stats = await searchStats();
    if (!alive(token)) return;
    const fewer = searchText(stats);
    caption(`Minute ${pick.at.toFixed(1)}: road ${roadName(pick.road)} closes in front of ${pick.van.id}. A* finds a detour of ${signed(extra, 2)} km` +
      (fewer ? `, and on this map A* expands ${fewer} fewer nodes than Dijkstra.` : '.'));
    await wait(3600);
    if (!alive(token)) return;
    state.rate = 4;
    state.playing = true;
    if (cityMode()) cityChase(change ? change.id : pick.van.id);
    return;
  }
  throw new Error('no detour found');
}

async function sceneAnneal(token) {
  showTimelines([{method: 'sa', tl: state.story.ours}]);
  caption('Simulated annealing keeps changing the plan and keeps every change that saves kilometres.');
  const result = await runOptimise('sa', () => alive(token));
  if (!alive(token)) return;
  if (!result) throw new Error('the optimizer sent nothing');
  caption(`${result.iterations.toLocaleString('en-US')} iterations: ${fmt(result.first, 1)} → ${fmt(result.last, 1)} km, the routes on the map are the final plan.`);
}

function searchStats() {
  const st = state.story;
  if (!st.search) st.search = api('GET', '/astar_stats?case_id=' + encodeURIComponent(state.caseId)).catch(() => null);
  return st.search;
}

function searchText(stats) {
  return stats && stats.ratio ? `${stats.ratio.toFixed(1)}×` : '';
}

async function sceneFinal(token) {
  const {greedy, ours} = state.story;
  const calm = cityMode() && !!ours;
  if (calm) {
    showTimelines([{method: 'sa', tl: ours}]);
    state.t = state.end;
    cityPull(6);
    caption(`The plan is done at minute ${fmt(ours.makespan_minutes, 1)}: ${fmt(ours.distance_km, 1)} km for the whole fleet.`);
  }
  const results = await Promise.all([api('GET', '/summary').catch(() => null), searchStats(), calm ? wait(2800) : null]);
  if (!alive(token)) return;
  const [summary, search] = results;
  const card = $('storycard');
  card.textContent = '';
  card.className = 'card final';
  document.body.classList.add('dim');
  card.append(el('h3', 'final-title', 'spiceX'));
  const facts = el('div', 'facts');
  const fact = (value, label, note) => {
    const box = el('div');
    box.append(el('b', 'num', value), el('span', null, label));
    if (note) box.append(el('small', 'num', note));
    facts.append(box);
  };
  if (greedy && ours) {
    fact(`${signed((ours.distance_km - greedy.distance_km) / greedy.distance_km * 100, 0)} %`, 'km on this case');
    fact(`${(greedy.makespan_minutes / Math.max(0.01, ours.makespan_minutes)).toFixed(1)}×`, 'faster on this case');
  }
  if (search && search.ratio) {
    fact(searchText(search), 'fewer nodes: A* vs Dijkstra', `avg ${search.astar_avg.toFixed(1)} vs ${search.ucs_avg.toFixed(1)} per search`);
  }
  card.append(facts);
  const levels = summary && summary.available ? summary.levels.filter(l => l.methods.sa && l.methods.greedy) : [];
  if (levels.length) {
    const table = el('div', 'levels');
    levels.forEach(level => {
      const sa = level.methods.sa;
      const cell = el('div');
      cell.append(
        el('span', null, level.level),
        el('b', 'num', sa.saved_pct === null ? '–' : `${signed(-sa.saved_pct, 0)} %`),
        el('small', 'num', `median ${fmt(sa.median_km, 1)} vs ${fmt(level.methods.greedy.median_km, 1)} km`),
        el('small', 'num', `${sa.complete} / ${sa.runs} cases complete`),
      );
      table.append(cell);
    });
    card.append(el('p', 'muted', 'sa vs greedy per level: mean km change per case, median km'), table);
  }
  if (summary && summary.available) {
    card.append(el('p', 'total num', `${summary.complete.toLocaleString('en-US')} / ${summary.runs.toLocaleString('en-US')} benchmark runs complete`));
  }
  card.append(el('p', 'team', TEAM));
  card.hidden = false;
  if (window.gsap) gsap.fromTo(card, {scale: 0.94, opacity: 0}, {scale: 1, opacity: 1, duration: 0.7, ease: 'power3.out'});
  if (summary && summary.available) caption(`${summary.runs.toLocaleString('en-US')} benchmark runs, ${summary.complete.toLocaleString('en-US')} of them complete. Thank you.`);
  else caption('These are the numbers of this case. Thank you.');
}
