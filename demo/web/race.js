function ourMethod() {
  return state.method === 'greedy' ? 'sa' : state.method;
}

function methodsNow() {
  return state.race ? ['greedy', ourMethod()] : [state.method];
}

function sideLabel(side) {
  if (!state.race) return side.method;
  return side.method === 'greedy' ? 'greedy' : 'ours · ' + side.method;
}

function buildHead(side) {
  const base = side.method === 'greedy';
  side.pane.classList.toggle('base', base);
  const head = el('header', 'pane-head');
  const name = el('div', 'name');
  name.append(el('span', null, base ? 'greedy' : 'ours'), el('span', 'tag', base ? 'baseline' : side.method));
  const winner = el('span', 'tag winner', 'winner');
  winner.hidden = true;
  name.append(winner);
  const delta = el('span', 'delta num', '');
  delta.hidden = base;
  const meters = el('div', 'meters');
  const row = label => {
    const bar = el('div', 'meter');
    const fill = el('i');
    bar.append(fill);
    const val = el('span', 'val num');
    meters.append(el('span', 'label', label), bar, val);
    return {fill, val};
  };
  const km = row('km');
  const min = row('min');
  head.append(name, delta, meters);
  side.pane.prepend(head);
  side.headEls = {km, min, delta, winner};
}

function updateRace(frames, t) {
  const kmMax = Math.max(0.1, ...frames.map(f => +f.side.tl.distance_km || 0));
  const kms = frames.map(f => f.vans.reduce((s, v) => s + v.km, 0));
  frames.forEach((f, i) => {
    const els = f.side.headEls;
    if (!els) return;
    const min = Math.min(t, f.side.end);
    setTextEl(els.km.val, kms[i].toFixed(1) + ' km');
    setStyle(els.km.fill, 'transform', `scaleX(${(kms[i] / kmMax).toFixed(4)})`);
    setTextEl(els.min.val, min.toFixed(1) + ' min');
    setStyle(els.min.fill, 'transform', `scaleX(${(min / state.end).toFixed(4)})`);
  });
  const ours = frames[1].side.headEls;
  if (!ours) return;
  const greedyKm = kms[0];
  let text = 'ours: – km';
  let cls = 'delta num';
  if (greedyKm > 0.5) {
    const pct = (kms[1] - greedyKm) / greedyKm * 100;
    text = `ours: ${signed(pct, 0)} % km`;
    if (Math.abs(pct) >= 0.5) cls += pct < 0 ? ' good' : ' bad';
  }
  setTextEl(ours.delta, text);
  if (ours.delta.className !== cls) ours.delta.className = cls;
}

async function toggleRace() {
  if (state.busy || !state.world) return;
  state.race = !state.race;
  await reload();
}

function winnerOf(a, b) {
  const x = a.tl;
  const y = b.tl;
  if (x.complete !== y.complete) return x.complete ? a : b;
  if (Math.abs(x.distance_km - y.distance_km) > 1e-6) return x.distance_km < y.distance_km ? a : b;
  if (Math.abs(x.makespan_minutes - y.makespan_minutes) > 1e-6) return x.makespan_minutes < y.makespan_minutes ? a : b;
  return null;
}

function raceResult() {
  const [g, o] = state.sides;
  const w = winnerOf(g, o);
  const line = `ours ${fmt(o.tl.distance_km, 1)} km in ${fmt(o.tl.makespan_minutes, 1)} min · greedy ${fmt(g.tl.distance_km, 1)} km in ${fmt(g.tl.makespan_minutes, 1)} min`;
  if (!w) return {title: 'A tie', delta: '', line, w};
  const l = w === o ? g : o;
  const lk = l.tl.distance_km;
  const pct = lk > 0 ? (w.tl.distance_km - lk) / lk * 100 : 0;
  const who = w === o ? `Ours (${o.method}) wins` : 'Greedy wins';
  return {title: who, delta: pct < -0.5 ? `${signed(pct, 0)} % km` : '', line, w};
}

function showBanner(r) {
  const box = $('banner');
  box.textContent = '';
  const title = el('strong', null, r.title + (r.delta ? ' · ' : ''));
  if (r.delta) title.append(el('em', null, r.delta));
  box.append(el('small', null, 'race finished'), title, el('span', 'num', r.line));
  box.hidden = false;
  if (window.gsap) gsap.fromTo(box, {y: 24, opacity: 0}, {y: 0, opacity: 1, duration: 0.5, ease: 'power3.out'});
}

function hideBanner() {
  $('banner').hidden = true;
  state.sides.forEach(s => {
    s.pane.classList.remove('win');
    if (s.headEls) s.headEls.winner.hidden = true;
  });
}

function checkRace(t) {
  const done = state.race && !state.story && state.sides.length === 2 && t >= state.end - 1e-9;
  if (done && !state.raceDone) {
    state.raceDone = true;
    const r = raceResult();
    if (r.w) {
      r.w.pane.classList.add('win');
      if (r.w.headEls) r.w.headEls.winner.hidden = false;
    }
    showBanner(r);
  } else if (!done && state.raceDone) {
    state.raceDone = false;
    hideBanner();
  }
}
