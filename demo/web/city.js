const CITY_ARGS = new URLSearchParams(location.search);
const QUALITY = {
  high: {ring: 3, windows: 8000, wire: true, far: 5000, glow: true, bloom: true},
  medium: {ring: 3, windows: 4000, wire: true, far: 2500, glow: true, bloom: false},
  low: {ring: 2, windows: 0, wire: false, far: 1200, glow: false, bloom: false},
};
const QUALITY_NAMES = ['high', 'medium', 'low'];
const GROUND = {depthWriteEnabled: false, depthCompare: 'always'};
const GLOW = Object.assign({}, ADD, {depthCompare: 'always'});
const SOFT = {depthWriteEnabled: false};
const CITY = {tilt: 25, orbit: -30, scooter: 26, peak: 420, radius: 38, beam: 300, sign: 240, matter: {ambient: 0.34, diffuse: 0.74, shininess: 24, specularColor: [14, 20, 36]}};

state.city = {
  on: CITY_ARGS.get('city') !== '0', ok: false, data: null, rev: 0,
  level: QUALITY[CITY_ARGS.get('q')] ? CITY_ARGS.get('q') : 'high', auto: !QUALITY[CITY_ARGS.get('q')], samples: [],
  bright: CITY_ARGS.get('projector') === '1', pending: CITY_ARGS.get('intro') !== '0', showFps: CITY_ARGS.get('fps') === '1',
  rise: 1, orbit: CITY.orbit, home: true, hold: 0, frames: 0, since: 0, fps: 0, effects: new WeakMap(), pips: [], skinKey: '',
};

if (state.city.on) {
  state.mode3d = true;
  state.viewKind = 'orbit';
  state.cam.grow = state.city.pending ? 0.01 : 1;
  document.body.classList.add('cityon');
}

function cityMode() {
  const c = state.city;
  return c.on && c.ok && state.viewKind === 'orbit';
}

function cityLevel() {
  return state.race ? 'low' : state.city.level;
}

function cityRandom(seed) {
  let a = seed | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function cityGrid(world) {
  const pts = Object.values(world.pos);
  const uniq = k => [...new Set(pts.map(p => Math.round(p[k] * 100) / 100))].sort((a, b) => a - b);
  const xs = uniq(0);
  const ys = uniq(1);
  if (xs.length < 2 || ys.length < 2 || xs.length * ys.length !== pts.length) return null;
  const step = xs[1] - xs[0];
  const even = list => list.every((v, i) => !i || Math.abs(v - list[i - 1] - step) < step * 0.02);
  if (!(step > 0) || !even(xs) || !even(ys)) return null;
  const straight = world.roads.every(r => {
    const dx = Math.abs(r.path[0][0] - r.path[1][0]);
    const dy = Math.abs(r.path[0][1] - r.path[1][1]);
    return Math.abs(dx + dy - step) < step * 0.02 && Math.min(dx, dy) < step * 0.02;
  });
  if (!straight) return null;
  return {x0: xs[0], y0: ys[0], nx: xs.length, ny: ys.length, step, key: [xs.length, ys.length, xs[0], ys[0], step, world.c.seed || 0].join(':')};
}

function cityDepth(on) {
  if (window.gsap) gsap.killTweensOf(state.cam);
  state.mode3d = on;
  state.viewKind = on ? 'orbit' : 'ortho';
  state.cam.grow = on ? 1 : 0;
  state.follow = null;
}

function cityPrepare(world) {
  const c = state.city;
  c.ok = false;
  if (!c.on) return;
  const grid = cityGrid(world);
  if (!grid) {
    if (state.mode3d) {
      c.flat = true;
      cityDepth(false);
    }
    return;
  }
  c.ok = true;
  c.rev++;
  c.unit = Math.min(CITY.scooter, CITY.peak / Math.max(1, ...world.zones.map(z => Math.max(z.available, z.target)))) * grid.step / 650;
  if (c.flat) {
    c.flat = false;
    cityDepth(true);
  }
  if (c.data && c.data.key === grid.key) {
    c.data.world = world;
    return;
  }
  c.data = buildCity(world, grid);
}

function thin(list, n) {
  if (list.length <= n) return list;
  const k = list.length / n;
  return Array.from({length: n}, (x, i) => list[Math.floor(i * k)]);
}

function buildCity(world, grid) {
  const u = grid.step / 650;
  const R = cityRandom((world.c.seed || world.c.nodes.length) * 31 + 7);
  const B = 650;
  const rings = 3;
  const W = (grid.nx - 1) * B;
  const H = (grid.ny - 1) * B;
  const P = (x, y) => [grid.x0 + x * u, grid.y0 + y * u];
  const P3 = (x, y, z) => [grid.x0 + x * u, grid.y0 + y * u, z * u];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const tight = clamp(Math.max(W, H) / (7 * B), 0.5, 1);
  const hills = [[0.56, 0.54, 1050, 400], [0.18, 0.82, 640, 200], [0.86, 0.14, 580, 170]]
    .map(g => ({x: W * g[0], y: H * g[1], r: g[2] * tight, top: g[3]}));
  const height = (x, y) => hills.reduce((s, g) => s + g.top * Math.exp(-((x - g.x) ** 2 + (y - g.y) ** 2) / (g.r * g.r)), 46);
  const fogTone = [7, 9, 22];
  const fogLit = [18, 23, 50];
  const tones = [[30, 38, 70], [36, 42, 78], [25, 33, 62], [20, 44, 70], [42, 38, 76]];
  const kinds = {};
  world.c.stations.forEach(s => kinds[s.node_id] = s.kind);
  const nodeAt = {};
  Object.keys(world.pos).forEach(id => {
    const p = world.pos[id];
    nodeAt[Math.round((p[0] - grid.x0) / grid.step) + ':' + Math.round((p[1] - grid.y0) / grid.step)] = id;
  });
  const all = [];
  const strips = [];
  const beacons = [];
  const parks = [];
  const trees = [];
  const rect = (x0, y0, x1, y1) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
  const light = (x0, y0, x1, y1, z0, z1) => {
    const faces = [[x0, y0, x1, y0, 0, -1], [x1, y0, x1, y1, 1, 0], [x1, y1, x0, y1, 0, 1], [x0, y1, x0, y0, -1, 0]];
    faces.forEach(f => {
      for (let z = z0 + 9; z < z1 - 5; z += 13) {
        if (R() > 0.44) continue;
        const a = R() * 0.62;
        const b = Math.min(0.97, a + 0.12 + R() * 0.7);
        const alpha = Math.round(110 + R() * 130);
        const warm = R() < 0.74;
        strips.push({
          s: P3(f[0] + (f[2] - f[0]) * a + f[4] * 1.5, f[1] + (f[3] - f[1]) * a + f[5] * 1.5, z),
          t: P3(f[0] + (f[2] - f[0]) * b + f[4] * 1.5, f[1] + (f[3] - f[1]) * b + f[5] * 1.5, z),
          c: warm ? [255, Math.round(200 + R() * 36), Math.round(130 + R() * 50), alpha] : [150, 212, 255, alpha],
        });
      }
    });
  };
  const raise = (x0, y0, x1, y1, top, fog, ring) => {
    const tone = tones[Math.floor(R() * tones.length)];
    const c = mix(tone, fogTone, fog * 0.86);
    const b = mix(tone.map(v => Math.min(255, v * 1.5)), fogLit, fog * 0.8);
    const e = mix([96, 140, 230], fogTone, fog).concat(150);
    const add = (p, h, k) => all.push({p, h: h * u, c: mix(c, [70, 90, 150], k), b: mix(b, [120, 150, 230], k), e, ring});
    if (top <= 140) {
      add(rect(x0, y0, x1, y1), top, 0);
      if (!ring) light(x0, y0, x1, y1, 0, top);
      return;
    }
    const base = top * (0.34 + R() * 0.2);
    const ix = (x1 - x0) * (0.14 + R() * 0.1);
    const iy = (y1 - y0) * (0.14 + R() * 0.1);
    add(rect(x0, y0, x1, y1), base, 0);
    add(rect(x0 + ix, y0 + iy, x1 - ix, y1 - iy), top, 0.25);
    if (!ring) {
      light(x0, y0, x1, y1, 0, base);
      light(x0 + ix, y0 + iy, x1 - ix, y1 - iy, base, top);
    }
    let tip = top + 8;
    if (top > 250) {
      const sx = (x1 - x0) * 0.36;
      const sy = (y1 - y0) * 0.36;
      tip = top + 26 + R() * 40;
      add(rect(x0 + sx, y0 + sy, x1 - sx, y1 - sy), tip, 0.3);
      tip += 6;
    }
    if (top > 300) beacons.push({p: P3((x0 + x1) / 2, (y0 + y1) / 2, tip)});
  };
  for (let bx = -rings; bx < grid.nx - 1 + rings; bx++) {
    for (let by = -rings; by < grid.ny - 1 + rings; by++) {
      const X = bx * B;
      const Y = by * B;
      const ring = Math.max(0, -bx, bx - (grid.nx - 2), -by, by - (grid.ny - 2));
      const fog = ring ? Math.min(1, ring / rings * 1.3 + 0.22) : 0;
      const inset = ring ? 38 : 52;
      const x0 = X + inset;
      const y0 = Y + inset;
      const x1 = X + B - inset;
      const y1 = Y + B - inset;
      const leisure = ring ? 0 : [[bx, by], [bx + 1, by], [bx, by + 1], [bx + 1, by + 1]].filter(q => kinds[nodeAt[q[0] + ':' + q[1]]] === 'leisure').length;
      if ((leisure >= 2 && R() < 0.3) || R() < 0.02) {
        parks.push({p: rect(x0, y0, x1, y1), c: mix([10, 34, 30], fogTone, fog), ring});
        for (let k = 0; k < 46; k++) trees.push({p: P(x0 + 20 + R() * (x1 - x0 - 40), y0 + 20 + R() * (y1 - y0 - 40)), c: mix([24, 84, 64], fogTone, fog), ring});
        continue;
      }
      const sx = x0 + (x1 - x0) * (0.4 + R() * 0.2);
      const sy = y0 + (y1 - y0) * (0.4 + R() * 0.2);
      const lane = 14;
      const subs = [[x0, y0, sx - lane, sy - lane], [sx + lane, y0, x1, sy - lane], [x0, sy + lane, sx - lane, y1], [sx + lane, sy + lane, x1, y1]];
      subs.forEach(q => {
        const nx = (ring ? 2 : 3) + Math.floor(R() * 1.5);
        const ny = (ring ? 2 : 3) + Math.floor(R() * 1.5);
        const gap = 10;
        const w = (q[2] - q[0] - gap * (nx - 1)) / nx;
        const d = (q[3] - q[1] - gap * (ny - 1)) / ny;
        for (let i = 0; i < nx; i++) {
          for (let j = 0; j < ny; j++) {
            if (R() < 0.06) continue;
            const lx = q[0] + i * (w + gap);
            const ly = q[1] + j * (d + gap);
            const mx = lx + w / 2;
            const my = ly + d / 2;
            const field = height(mx, my);
            let top = field * (0.42 + 0.98 * R() ** 2.3) * (1 - fog * 0.55);
            if (!ring && R() < 0.035) top *= 1.6;
            const street = Math.min(mx - X, X + B - mx, my - Y, Y + B - my);
            const corner = Math.min(Math.hypot(mx - X, my - Y), Math.hypot(mx - X - B, my - Y), Math.hypot(mx - X, my - Y - B), Math.hypot(mx - X - B, my - Y - B));
            top = clamp(Math.min(top, 30 + street * 1.75, 6 + corner * 0.78), 12, 430);
            if (!ring && street > 150 && field > 190 && R() < 0.3) top = clamp(field * (0.95 + R() * 0.5), 200, 520);
            raise(lx + R() * 5, ly + R() * 5, lx + w - R() * 5, ly + d - R() * 5, top, fog, ring);
          }
        }
      });
    }
  }
  all.filter(x => !x.ring).sort((a, b) => b.h - a.h).slice(0, 300).forEach(x => x.tall = true);
  const towers = all.filter(x => x.tall);
  const rest = all.filter(x => !x.tall);
  const lamps = [];
  const outer = [];
  const row = (list, a, b, n, fog, ring) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    for (let k = 0; k < n; k++) {
      const d = 70 * u + (len - 140 * u) * k / (n - 1);
      [-1, 1].forEach(s => list.push({p: [a[0] + dx / len * d - dy / len * 34 * u * s, a[1] + dy / len * d + dx / len * 34 * u * s], a: 1 - fog * 0.75, ring}));
    }
  };
  world.roads.forEach(r => row(lamps, r.path[0], r.path[1], 8, 0, 0));
  const side = (i, j, n, m) => {
    if (i >= 0 && i <= n - 1 && j >= 0 && j <= m - 2) return -1;
    return Math.max(0, -i, i - (n - 1), -j, j - (m - 2));
  };
  for (let i = -rings; i <= grid.nx - 1 + rings; i++) {
    for (let j = -rings; j < grid.ny - 1 + rings; j++) {
      const ring = side(i, j, grid.nx, grid.ny);
      if (ring >= 0) row(outer, P(i * B, j * B), P(i * B, (j + 1) * B), 5, Math.min(1, (ring + 0.5) / rings), Math.max(1, ring));
    }
  }
  for (let j = -rings; j <= grid.ny - 1 + rings; j++) {
    for (let i = -rings; i < grid.nx - 1 + rings; i++) {
      const ring = side(j, i, grid.ny, grid.nx);
      if (ring >= 0) row(outer, P(i * B, j * B), P((i + 1) * B, j * B), 5, Math.min(1, (ring + 0.5) / rings), Math.max(1, ring));
    }
  }
  const far = [];
  const reach = Math.hypot(W, H) * 0.4;
  for (let k = 0; k < 11000 && far.length < 5000; k++) {
    const a = R() * 6.2832;
    const r = reach + 11000 * R() ** 2.2;
    const x = W / 2 + Math.cos(a) * r;
    const y = H / 2 + Math.sin(a) * r;
    if (x > -rings * B - 40 && x < W + rings * B + 40 && y > -rings * B - 40 && y < H + rings * B + 40) continue;
    far.push({p: P(x, y), c: R() < 0.8 ? [255, 190, 120, Math.round(40 + R() * 150)] : [160, 200, 255, Math.round(40 + R() * 120)]});
  }
  const lines = r => {
    const out = [];
    for (let i = -r; i <= grid.nx - 1 + r; i++) out.push([P(i * B, -r * B), P(i * B, H + r * B)]);
    for (let j = -r; j <= grid.ny - 1 + r; j++) out.push([P(-r * B, j * B), P(W + r * B, j * B)]);
    return out;
  };
  const cut = (list, r) => list.filter(x => x.ring <= r);
  const sets = {};
  [2, 3].forEach(r => sets[r] = {rest: cut(rest, r), parks: cut(parks, r), trees: cut(trees, r), lamps: lamps.concat(cut(outer, r)), lines: lines(r)});
  const cx = grid.x0 + W * u / 2;
  const cy = grid.y0 + H * u / 2;
  const plate = [Array.from({length: 72}, (x, k) => [cx + Math.cos(k / 72 * 6.2832) * 24000 * u, cy + Math.sin(k / 72 * 6.2832) * 24000 * u])];
  const windows = thin(strips, 8000);
  return {
    key: grid.key, world, u, step: grid.step, w: W * u, h: H * u, cx, cy, plate, sets, towers, beacons, far,
    windows: {8000: windows, 4000: thin(windows, 4000)}, count: all.length,
  };
}

function cityEffect(side, bright) {
  const c = state.city;
  const key = bright ? 'bright' : 'night';
  const mine = c.effects.get(side.deck) || {};
  c.effects.set(side.deck, mine);
  if (!mine[key]) {
    mine[key] = new deck.LightingEffect({
      sky: new deck.AmbientLight({color: [140, 165, 255], intensity: bright ? 1.25 : 0.74}),
      moon: new deck.DirectionalLight({color: [110, 165, 255], intensity: bright ? 2.9 : 2.1, direction: [1, 0.12, -0.2]}),
      rim: new deck.DirectionalLight({color: [255, 84, 170], intensity: bright ? 2 : 1.5, direction: [0.12, 1, -0.18]}),
      fill: new deck.DirectionalLight({color: [60, 200, 220], intensity: bright ? 1 : 0.6, direction: [-1, -0.2, -0.14]}),
    });
  }
  return mine[key];
}

function citySkin() {
  const c = state.city;
  const on = cityMode();
  state.skin = on ? 'dark' : state.theme;
  const key = on + ':' + c.bright;
  if (c.skinKey === key) return;
  c.skinKey = key;
  document.body.classList.toggle('cityview', on);
  document.body.classList.toggle('bright', on && c.bright);
}

function cityProps(side, props) {
  const c = state.city;
  const key = cityMode() ? (c.bright ? 'bright' : 'night') : 'off';
  if (side.cityKey === key) return;
  side.cityKey = key;
  props.effects = key === 'off' ? [] : [cityEffect(side, c.bright)];
}

function cityTint(f) {
  if (f < 0.45) return mix([60, 150, 255], [90, 220, 255], f / 0.45);
  if (f < 0.75) return mix([90, 220, 255], [255, 190, 90], (f - 0.45) / 0.3);
  return mix([255, 190, 90], [255, 80, 70], (f - 0.75) / 0.25);
}

function cityGround(side, level) {
  const c = state.city;
  const d = c.data;
  const q = QUALITY[level];
  const set = d.sets[q.ring];
  const lit = c.bright;
  const key = [d.key, c.rev, level, lit].join('|');
  if (side.ground && side.ground.key === key) return side.ground.layers;
  const u = d.u;
  const layers = [
    new deck.SolidPolygonLayer({id: 'city-plate', data: d.plate, getPolygon: p => p, getFillColor: lit ? [13, 17, 36] : [5, 7, 15], parameters: GROUND}),
    new deck.ScatterplotLayer({
      id: 'city-far', data: d.far.slice(0, q.far), getPosition: p => p.p, getFillColor: p => p.c, getRadius: 9 * u,
      radiusMinPixels: 0.7, radiusMaxPixels: 2.2, parameters: GROUND,
    }),
    new deck.SolidPolygonLayer({id: 'city-parks', data: set.parks, getPolygon: p => p.p, getFillColor: p => (lit ? mix(p.c, [40, 110, 90], 0.35) : p.c), parameters: GROUND}),
    new deck.ScatterplotLayer({id: 'city-trees', data: set.trees, getPosition: p => p.p, getFillColor: p => p.c, getRadius: 13 * u, parameters: GROUND}),
    new deck.PathLayer({id: 'city-lanes', data: set.lines, getPath: p => p, getColor: lit ? [30, 38, 76] : [15, 19, 38], getWidth: 44 * u, widthUnits: 'common', parameters: GROUND}),
    new deck.PathLayer({
      id: 'city-roads', data: d.world.roads, getPath: p => p.path, getColor: lit ? [52, 66, 128] : [28, 36, 74], getWidth: 66 * u,
      widthUnits: 'common', capRounded: true, parameters: GROUND,
    }),
  ];
  if (q.bloom) {
    layers.push(new deck.ScatterplotLayer({
      id: 'city-pools', data: set.lamps, getPosition: p => p.p, getFillColor: p => [255, 176, 110, Math.round(11 * p.a)], getRadius: 46 * u, parameters: GLOW,
    }));
  }
  layers.push(new deck.ScatterplotLayer({
    id: 'city-lamps', data: set.lamps, getPosition: p => p.p, getFillColor: p => [255, 206, 150, Math.round(235 * p.a)], getRadius: 4.2 * u,
    radiusMinPixels: 0.9, radiusMaxPixels: 3, parameters: GROUND,
  }));
  side.ground = {key, layers};
  return layers;
}

function cityRoads(level, live) {
  const c = state.city;
  const d = c.data;
  const u = d.u;
  const m = state.traffic.v;
  const lit = c.bright;
  const tint = r => cityTint(r.f0 + (r.f - r.f0) * m);
  const key = m + ':' + lit + ':' + c.rev;
  const layers = [];
  if (QUALITY[level].glow) {
    layers.push(new deck.PathLayer({
      id: 'city-road-glow', data: d.world.roads, getPath: r => r.path, getColor: r => tint(r).concat(lit ? 46 : 26), getWidth: 170 * u,
      widthUnits: 'common', parameters: GLOW, updateTriggers: {getColor: key},
    }));
  }
  layers.push(
    new deck.PathLayer({
      id: 'city-road-line', data: d.world.roads, getPath: r => r.path, getColor: r => tint(r).concat(lit ? 235 : 170), getWidth: (lit ? 8 : 4) * u,
      widthUnits: 'common', widthMinPixels: lit ? 1.6 : 1, parameters: GROUND, updateTriggers: {getColor: key},
    }),
    new deck.PathLayer({
      id: 'roads', data: d.world.roads, getPath: r => r.path, getColor: [255, 255, 255, 1], getWidth: 18, widthUnits: 'pixels',
      capRounded: true, pickable: live, autoHighlight: live, highlightColor: theme().hover, onClick: info => onRoad(info.object), parameters: GROUND,
    }),
  );
  return layers;
}

function cityBlocks(level, grow, now) {
  const c = state.city;
  const d = c.data;
  const q = QUALITY[level];
  const rise = Math.max(0.004, grow * c.rise);
  const fill = c.bright ? (x => x.b) : (x => x.c);
  const common = {extruded: true, getPolygon: x => x.p, getElevation: x => x.h, elevationScale: rise, getFillColor: fill, material: CITY.matter, updateTriggers: {getFillColor: c.bright}};
  const layers = [
    new deck.SolidPolygonLayer(Object.assign({id: 'city-blocks', data: d.sets[q.ring].rest}, common)),
    new deck.SolidPolygonLayer(Object.assign({id: 'city-towers', data: d.towers, wireframe: q.wire, getLineColor: x => x.e}, common)),
  ];
  if (q.windows && rise > 0.9) {
    layers.push(new deck.LineLayer({
      id: 'city-windows', data: d.windows[q.windows], getSourcePosition: x => x.s, getTargetPosition: x => x.t, getColor: x => x.c,
      getWidth: 3.4 * d.u, widthUnits: 'common', widthMinPixels: 0.8, widthMaxPixels: 2.6, opacity: Math.min(1, (rise - 0.9) / 0.1),
    }));
  }
  layers.push(new deck.ScatterplotLayer({
    id: 'city-beacons', data: d.beacons, getPosition: x => [x.p[0], x.p[1], x.p[2] * rise], getFillColor: [255, 48, 48], getRadius: 6 * d.u,
    radiusMinPixels: 1.4, radiusMaxPixels: 2.8, billboard: true, opacity: 0.6 + 0.4 * Math.sin(now / 380), updateTriggers: {getPosition: rise},
  }));
  return layers;
}

function cityRing(z, r, grow) {
  const key = r + ':' + grow.toFixed(3) + ':' + state.city.rev;
  if (z.ringKey === key) return z.ring;
  const top = columnHeight(z.target) * grow;
  z.ringKey = key;
  z.ring = [];
  for (let i = 0; i <= 28; i++) {
    const a = i / 28 * 2 * Math.PI;
    z.ring.push([z.pos[0] + r * Math.cos(a), z.pos[1] + r * Math.sin(a), top]);
  }
  return z.ring;
}

function cityStock(side, memo) {
  const th = theme();
  const h = z => (side.heights[z.id] ? side.heights[z.id].v : memo.counts[z.id]);
  const off = z => h(z) - z.target;
  return {
    h, off,
    tone: z => (off(z) > 0 ? mix(th.target, th.surplus, Math.min(1, off(z) / 1.2)) : mix(th.target, th.deficit, Math.min(1, -off(z) / 1.2))),
    heat: z => Math.min(1, Math.abs(off(z)) / 3),
    hot: z => Math.min(1, Math.abs(off(z)) / 0.8),
  };
}

function cityZoneGround(side, memo, level) {
  const u = state.city.data.u;
  const s = cityStock(side, memo);
  const tick = state.heightTick + ':' + memo.key;
  const layers = [];
  if (QUALITY[level].glow) {
    layers.push(new deck.ScatterplotLayer({
      id: 'zone-halo', data: state.world.zones, getPosition: z => z.pos, getFillColor: z => s.tone(z).concat(Math.round(8 + 70 * s.heat(z))),
      getRadius: z => (90 + 170 * s.heat(z)) * u, parameters: GLOW, updateTriggers: {getFillColor: tick, getRadius: tick},
    }));
  }
  layers.push(new deck.ScatterplotLayer({
    id: 'zone-base', data: state.world.zones, getPosition: z => z.pos, stroked: true, filled: false, getRadius: 64 * u,
    getLineColor: z => s.tone(z).concat(Math.round(110 + 120 * s.hot(z))), getLineWidth: 5 * u, lineWidthMinPixels: 1,
    parameters: GROUND, updateTriggers: {getLineColor: tick},
  }));
  return layers;
}

function cityZones(side, memo, level) {
  const th = theme();
  const c = state.city;
  const u = c.data.u;
  const s = cityStock(side, memo);
  const grow = state.cam.grow;
  const tick = state.heightTick + ':' + memo.key + ':' + grow.toFixed(3) + ':' + c.bright;
  const r = CITY.radius * u * (c.bright ? 1.3 : 1);
  const top = z => columnHeight(Math.max(0.3, s.h(z))) * grow;
  const layers = [
    new deck.ColumnLayer({
      id: 'columns', data: state.world.zones, getPosition: z => z.pos, diskResolution: 20, radius: r, extruded: true,
      getElevation: z => columnHeight(Math.max(0.3, s.h(z))), elevationScale: Math.max(0.001, grow),
      getFillColor: z => mix(s.tone(z), [8, 12, 26], (c.bright ? 0.2 : 0.45) * (1 - s.hot(z))), material: false, pickable: true,
      onClick: info => onZone(info.object), updateTriggers: {getElevation: tick, getFillColor: tick},
    }),
    new deck.ScatterplotLayer({
      id: 'zone-caps', data: state.world.zones, getPosition: z => [z.pos[0], z.pos[1], top(z) + 0.6 * u], getRadius: r,
      getFillColor: z => mix(s.tone(z), [255, 255, 255], 0.25 + 0.3 * s.hot(z)), updateTriggers: {getPosition: tick, getFillColor: tick},
    }),
  ];
  if (QUALITY[level].glow) {
    layers.push(new deck.ColumnLayer({
      id: 'zone-glass', data: state.world.zones, getPosition: z => z.pos, diskResolution: 20, radius: r * 1.22, extruded: true,
      getElevation: z => columnHeight(Math.max(0.3, z.target)), elevationScale: Math.max(0.001, grow), getFillColor: [190, 215, 255, 20],
      material: false, parameters: ADD, updateTriggers: {getElevation: c.rev},
    }));
  }
  layers.push(
    new deck.PathLayer({
      id: 'targets', data: state.world.zones, getPath: z => cityRing(z, r * 1.4, grow), getColor: [240, 246, 255, 235], getWidth: 4 * u,
      widthUnits: 'common', widthMinPixels: c.bright ? 2 : 1.3, parameters: SOFT, updateTriggers: {getPath: grow.toFixed(3) + ':' + r + ':' + c.rev},
    }),
    new deck.TextLayer({
      id: 'zone-counts', data: memo.off, getPosition: z => [z.pos[0], z.pos[1], columnHeight(Math.max(s.h(z), z.target)) * grow + 30 * u],
      getText: z => signed(memo.counts[z.id] - z.target, 0), getSize: c.bright ? 19 : 15, getPixelOffset: [0, -6],
      getColor: z => mix(s.tone(z), [255, 255, 255], 0.35), fontFamily: FONT, fontWeight: 700, characterSet: 'auto',
      fontSettings: {sdf: true}, outlineWidth: 4, outlineColor: th.ink.concat(230),
      updateTriggers: {getText: memo.key, getPosition: tick, getColor: tick},
    }),
  );
  return layers;
}

function cityTrips(side, t, level) {
  const c = state.city;
  const u = c.data.u * (c.bright ? 1.4 : 1);
  const tone = d => mix(d.color, [255, 255, 255], 0.2);
  const common = {
    data: side.trips, getPath: d => d.path, getTimestamps: d => d.times, capRounded: true, jointRounded: true,
    widthUnits: 'common', fadeTrail: true, currentTime: t, trailLength: 8, getColor: tone,
  };
  const layers = [];
  if (level !== 'low') {
    layers.push(new deck.TripsLayer(Object.assign({}, common, {id: 'trip-ghost', getWidth: 18 * u, widthMinPixels: 2, opacity: 0.3, parameters: GLOW})));
  }
  layers.push(
    new deck.TripsLayer(Object.assign({}, common, {id: 'trip-glow', getWidth: 78 * u, widthMinPixels: 6, opacity: 0.3, parameters: ADD})),
    new deck.TripsLayer(Object.assign({}, common, {id: 'trips', getWidth: 22 * u, widthMinPixels: 2.8, parameters: ADD})),
  );
  if (level !== 'low') {
    layers.push(new deck.TripsLayer(Object.assign({}, common, {
      id: 'trip-core', getColor: [255, 255, 255], getWidth: 6 * u, widthMinPixels: 1, trailLength: 2.6, parameters: ADD,
    })));
  }
  return layers;
}

function cityPulses(side, t) {
  if (!state.playing) return [];
  const u = state.city.data.u;
  const span = Math.max(0.8, (state.rate || SPEEDS[state.speed]) * 1.1);
  const items = [];
  for (let i = side.visits.length - 1; i >= 0; i--) {
    const v = side.visits[i];
    if (v.at_minute > t) continue;
    if (v.at_minute < t - span) break;
    const zone = state.world.zones.find(z => z.id === v.station_id);
    if (zone) items.push({pos: zone.pos, color: v.color, f: (t - v.at_minute) / span});
  }
  return [new deck.ScatterplotLayer({
    id: 'city-pulse', data: items, getPosition: d => d.pos, stroked: true, filled: false,
    getRadius: d => (40 + 300 * d.f * (2 - d.f)) * u, getLineColor: d => d.color.concat(Math.round(255 * (1 - d.f))),
    getLineWidth: d => (14 * (1 - d.f) + 2) * u, lineWidthMinPixels: 1.5, parameters: GLOW,
  })];
}

function citySigns(t) {
  const top = CITY.sign * state.city.data.u;
  return [new deck.LineLayer({
    id: 'closed-beam', data: closedAt(t).roads, getSourcePosition: d => [d.mid[0], d.mid[1], 0], getTargetPosition: d => [d.mid[0], d.mid[1], top],
    getColor: theme().closed.concat(230), getWidth: 3, parameters: SOFT,
  })];
}

function cityVans(vans, level) {
  if (!vans.length) return [];
  const c = state.city;
  const u = c.data.u;
  const top = CITY.beam * u;
  const items = vans.map(v => {
    const d = v.dir;
    const at = (a, b) => [v.pos[0] + (d[0] * a + d[1] * b) * u, v.pos[1] + (d[1] * a - d[0] * b) * u];
    return Object.assign({}, v, {
      tone: mix(v.color, [255, 255, 255], 0.2), box: [at(-36, -17), at(36, -17), at(36, 17), at(-36, 17)],
      cone: [at(34, 0), at(230, 80), at(230, -80)],
    });
  });
  const layers = [];
  if (level !== 'low') {
    layers.push(new deck.SolidPolygonLayer({
      id: 'van-cone', data: items.filter(d => !d.done), getPolygon: d => d.cone, getFillColor: [255, 240, 200, 44], parameters: GLOW,
    }));
  }
  layers.push(
    new deck.ScatterplotLayer({
      id: 'van-halo', data: items, getPosition: d => d.pos, getFillColor: d => d.color.concat(d.done ? 20 : 70), getRadius: 80 * u, parameters: GLOW,
    }),
    new deck.LineLayer({
      id: 'van-beam-glow', data: items, getSourcePosition: d => d.pos, getTargetPosition: d => [d.pos[0], d.pos[1], top],
      getColor: d => d.color.concat(d.done ? 20 : 70), getWidth: c.bright ? 12 : 9, parameters: ADD,
    }),
    new deck.LineLayer({
      id: 'van-beam', data: items, getSourcePosition: d => d.pos, getTargetPosition: d => [d.pos[0], d.pos[1], top],
      getColor: d => mix(d.color, [255, 255, 255], 0.4).concat(d.done ? 60 : 255), getWidth: c.bright ? 3.2 : 2.2, parameters: ADD,
    }),
    new deck.SolidPolygonLayer({
      id: 'van-box', data: items, extruded: true, getPolygon: d => d.box, getElevation: 34 * u, getFillColor: d => d.tone, material: false,
    }),
    new deck.ScatterplotLayer({
      id: 'vans', data: items, getPosition: d => [d.pos[0], d.pos[1], 36 * u], getFillColor: [255, 255, 255], stroked: true,
      getLineColor: d => d.color, getRadius: 9 * u, radiusMinPixels: 3.6, radiusMaxPixels: 7, getLineWidth: 4 * u, lineWidthMinPixels: 1.6,
      pickable: true, billboard: true, parameters: ON_TOP,
    }),
    new deck.TextLayer({
      id: 'van-loads', data: items, getPosition: d => [d.pos[0], d.pos[1], top], getText: d => d.id + ' · ' + d.load + '/' + d.capacity,
      getSize: d => (d.done ? 10 : c.bright ? 17 : 14), getColor: d => d.label, fontFamily: FONT, fontWeight: 700, characterSet: 'auto', fontSettings: {sdf: true},
      background: true, getBackgroundColor: d => d.color.concat(d.done ? 120 : 245), backgroundPadding: [8, 4], getPixelOffset: [0, -14],
      parameters: ON_TOP, updateTriggers: {getSize: c.bright},
    }),
  );
  return layers;
}

function cityLayers(side, main, vans, memo, t, now) {
  const level = cityLevel();
  const live = !state.wave && !state.preview;
  const flat = l => l.clone({parameters: GROUND});
  const soft = l => l.clone({parameters: SOFT});
  const layers = cityGround(side, level).concat(cityRoads(level, live && !state.story), closureLayers(t).map(flat));
  if (!state.wave) layers.push(...cityZoneGround(side, memo, level));
  if (live) layers.push(flat(planLayer(side)), ...ghostLayers(side, now).map(flat));
  layers.push(...cityBlocks(level, state.cam.grow, now));
  if (live) layers.push(...cityTrips(side, t, level));
  if (state.preview && main) layers.push(...previewLayers().map(soft));
  layers.push(...rippleLayers(side, now));
  layers.push(...(state.wave ? zoneLayers(side, memo) : cityZones(side, memo, level)), flashLayer(side, now));
  if (state.wave && main) layers.push(...waveLayers().map(soft));
  layers.push(...citySigns(t), closureIcons(t));
  if (live) layers.push(...cityPulses(side, t), popLayer(side, t), ...cityVans(vans, level));
  if (state.story) layers.push(...storyLayers(side, now));
  return layers;
}

function cityHome() {
  const c = state.city;
  const d = c.data;
  const side = state.sides[0];
  const w = Math.max(side.width || side.map.clientWidth, 200);
  const h = Math.max(side.height || side.map.clientHeight, 200);
  const card = openCard();
  const story = state.story && !state.race;
  const x0 = card ? card.offsetWidth + 44 : 50;
  const x1 = w - 60;
  const y0 = story ? 70 : 36;
  const y1 = h - (story ? 150 : 66);
  const view = {
    target: [d.cx, d.cy, 0], zoom: Math.log2(Math.min(w, h) / Math.hypot(d.w, d.h)),
    rotationX: state.race ? 40 : CITY.tilt, rotationOrbit: c.orbit, minRotationX: 4, maxRotationX: 90, minZoom: -4, maxZoom: 8,
  };
  const pts = [];
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(q => {
    const x = d.cx + q[0] * d.w / 2;
    const y = d.cy + q[1] * d.h / 2;
    pts.push([x, y, 0], [x, y, CITY.beam * d.u]);
  });
  for (let i = 0; i < 12; i++) {
    const port = state.views.city.makeViewport({width: w, height: h, viewState: view});
    const at = pts.map(p => port.project(p));
    const xs = at.map(p => p[0]);
    const ys = at.map(p => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const from = port.unproject([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
    const to = port.unproject([(x0 + x1) / 2, (y0 + y1) / 2]);
    const k = Math.min((x1 - x0) / (box[2] - box[0]), (y1 - y0) / (box[3] - box[1]));
    view.target = [view.target[0] + from[0] - to[0], view.target[1] + from[1] - to[1], 0];
    view.zoom = Math.min(2.1, view.zoom + Math.log2(k) * 0.8);
  }
  return view;
}

function cityZoom(blocks) {
  const side = state.sides[0];
  return Math.log2(Math.max(side.height || side.map.clientHeight, 200) / (blocks * state.city.data.step));
}

function cityAbove() {
  const d = state.city.data;
  const home = cityHome();
  return Object.assign(home, {target: [d.cx, d.cy, 0], zoom: cityZoom(Math.hypot(d.w, d.h) / d.step * 1.5), rotationX: 72, rotationOrbit: home.rotationOrbit - 40});
}

function cityIntro() {
  const c = state.city;
  c.pending = false;
  if (!window.gsap || !cityMode() || !state.sides.length) {
    state.cam.grow = state.mode3d ? 1 : 0;
    return;
  }
  if (state.fly) state.fly.kill();
  gsap.killTweensOf(state.cam);
  state.follow = null;
  state.cam.grow = 0.01;
  setView(cityAbove());
  gsap.to(state.cam, {grow: 1, duration: 3.2, ease: 'power3.out', delay: 0.4});
  c.home = true;
  camTo(cityHome(), 4.5);
}

function cityLook(pos, seconds) {
  const c = state.city;
  const home = cityHome();
  c.home = false;
  camTo(Object.assign(home, {target: [pos[0], pos[1], 0], zoom: cityZoom(3), rotationX: 30, rotationOrbit: c.orbit + 25}), seconds);
}

function cityChase(id) {
  if (state.camTween) state.camTween.kill();
  if (state.fly) state.fly.kill();
  state.city.home = false;
  state.follow = id;
  state.followZoom = cityZoom(2.8);
}

function cityPull(seconds) {
  const c = state.city;
  const d = c.data;
  const home = cityHome();
  c.home = false;
  camTo(Object.assign(home, {target: [d.cx, d.cy, 0], zoom: cityZoom(Math.hypot(d.w, d.h) / d.step), rotationX: 21, rotationOrbit: c.orbit + 30}), seconds);
}

function cityBack() {
  if (!cityMode() || state.city.home || state.follow) return false;
  state.city.home = true;
  camTo(cityHome(), 1.1);
  return true;
}

function cityCamera(dt, now) {
  const c = state.city;
  if (!cityMode() || !state.view || !state.sides.length) return;
  const flat = state.wave || state.preview ? 0.1 : 1;
  c.rise += (flat - c.rise) * Math.min(1, dt * 3.5);
  if (Math.abs(flat - c.rise) < 0.002) c.rise = flat;
  const moving = (state.camTween && state.camTween.isActive()) || (state.fly && state.fly.isActive());
  const still = c.pending || state.race || state.wave || state.preview || now < c.hold || (state.story && state.story.paused);
  if (moving || state.follow || still) {
    if (state.view.rotationOrbit !== undefined) c.orbit = state.view.rotationOrbit;
    return;
  }
  c.orbit = (state.view.rotationOrbit || 0) + dt * 1.4;
  setView(c.home ? cityHome() : Object.assign({}, state.view, {rotationOrbit: c.orbit}));
}

function cityQuality(level, why) {
  const c = state.city;
  c.level = level;
  c.samples = [];
  toast('Quality: ' + level, 'info', why);
}

function cityCycle() {
  const c = state.city;
  if (!cityMode()) return;
  c.auto = false;
  cityQuality(QUALITY_NAMES[(QUALITY_NAMES.indexOf(c.level) + 1) % QUALITY_NAMES.length], state.race ? 'the race always runs at low' : 'Q: next level');
}

function cityBright() {
  const c = state.city;
  if (!cityMode()) return;
  c.bright = !c.bright;
  toast(c.bright ? 'Projector contrast on' : 'Projector contrast off', 'info', 'P switches it');
}

function cityTick(now) {
  const c = state.city;
  c.frames++;
  if (!c.since) c.since = now;
  if (now - c.since < 1000) return;
  c.fps = c.frames * 1000 / (now - c.since);
  c.frames = 0;
  c.since = now;
  if (c.showFps) {
    if ($('fps').hidden) $('fps').hidden = false;
    setText('fps', c.fps.toFixed(0) + ' fps' + (cityMode() ? ' · ' + cityLevel() : ''));
  }
  if (!c.auto || !cityMode() || state.race || document.hidden || c.pending || c.level === 'low') {
    c.samples = [];
    return;
  }
  c.samples.push(c.fps);
  if (c.samples.length < 3) return;
  const fps = (c.samples[1] + c.samples[2]) / 2;
  c.samples = [];
  if (fps >= (c.level === 'high' ? 45 : 30)) {
    c.auto = false;
    return;
  }
  cityQuality(QUALITY_NAMES[QUALITY_NAMES.indexOf(c.level) + 1], Math.round(fps) + ' fps measured · Q changes it');
}

function cityBloom(side) {
  const canvas = side.bloom;
  if (!canvas) return;
  const on = cityMode() && QUALITY[cityLevel()].bloom;
  if (canvas.hidden === on) canvas.hidden = !on;
  if (!on) return;
  side.bloomTick = (side.bloomTick || 0) + 1;
  if (side.bloomTick % 2) return;
  const src = side.deck && side.deck.getCanvas();
  if (!src || !src.width) return;
  const w = Math.max(2, Math.round(src.clientWidth / 4));
  const h = Math.max(2, Math.round(src.clientHeight / 4));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    side.bloomInk = null;
  }
  if (!side.bloomInk) {
    side.bloomInk = canvas.getContext('2d');
    side.bloomInk.globalCompositeOperation = 'copy';
  }
  side.bloomInk.drawImage(src, 0, 0, w, h);
}

function cityPips(side) {
  const box = $('citypips');
  box.textContent = '';
  state.city.pips = side.vans.map(v => {
    const row = el('li');
    row.style.setProperty('--c', v.hex);
    const dots = el('span', 'dots');
    const cells = [];
    for (let i = 0; i < Math.min(20, v.capacity); i++) {
      cells.push(el('i'));
      dots.append(cells[i]);
    }
    const num = el('span', 'num');
    row.append(el('i', 'swatch'), el('b', null, v.id), dots, num);
    box.append(row);
    return {row, cells, num, load: -1, done: null};
  });
}

function cityHud(frame) {
  const show = !!state.story && cityMode() && !state.race;
  if ($('cityhud').hidden === show) {
    $('cityhud').hidden = !show;
    $('citypips').hidden = !show;
  }
  if (!show) return;
  const {side, vans, memo} = frame;
  setText('chMissing', String(memo.missing));
  setText('chMissingOf', 'of ' + side.missing0 + ' at the start');
  setText('chKm', vans.reduce((s, v) => s + v.km, 0).toFixed(1));
  setText('chKmOf', sideLabel(side) + ' · of ' + fmt(side.tl.distance_km, 1) + ' km');
  setText('chVs', $('vs').textContent);
  setText('chVsNote', $('vsNote').textContent);
  $('chVs').classList.toggle('good', $('vs').classList.contains('good'));
  vans.forEach((v, i) => {
    const p = state.city.pips[i];
    if (!p) return;
    if (p.load !== v.load) {
      p.load = v.load;
      p.cells.forEach((cell, k) => cell.classList.toggle('on', k < v.load));
      setTextEl(p.num, v.load + '/' + v.capacity);
    }
    if (p.done !== v.done) {
      p.done = v.done;
      p.row.classList.toggle('done', v.done);
    }
  });
}
