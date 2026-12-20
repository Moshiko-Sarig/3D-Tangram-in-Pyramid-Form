// Run with node --test tests/*.test.js. No packages required.
const test = require('node:test');
const G = require('../geometry.js'),
  assert = require('node:assert/strict');
const sum = (a) => a.reduce((x, y) => x + y, 0),
  sub = (a, b) => a.map((x, i) => x - b[i]),
  dot = (a, b) => sum(a.map((x, i) => x * b[i])),
  len = (a) => Math.hypot(...a);
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const pairs = (A) => A.flatMap((a, i) => A.slice(i + 1).map((b) => [a, b]));
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b);
const defaults = {
  edge: 360,
  thickness: 6,
  gap: 0.6,
  woodDensity: 0.68,
  puttyDensity: 1,
  fillDensity: 1.6,
  fill: 0.45,
  method: 'square',
};
const plan = (model, x = {}) => G.plan({ ...defaults, model, ...x });

// Independent count. Map every input point to a lattice point of the big simplex,
// preserving all distances and orientation. For overlap use separating planes
// through triples of vertices (including mixed triples), in affine coordinates.
function count(model) {
  const n = sum(model.pieces[0][0]),
    grid = [];
  for (let a = 0; a <= n; a++)
    for (let b = 0; b <= n - a; b++) for (let c = 0; c <= n - a - b; c++) grid.push([a, b, c, n - a - b - c]);
  const dist = (a, b) => sum(sub(a, b).map((x) => x * x));
  const det = (a, b, c, d) => dot(cross(sub(b, a), sub(c, a)), sub(d, a).slice(0, 3));
  const key = (q) =>
    q
      .map((v) => v.join(''))
      .sort()
      .join('.');
  function places(piece) {
    const ans = new Map(),
      a = [];
    function visit(i) {
      if (i === piece.length) {
        ans.set(key(a), [...a]);
        return;
      }
      next: for (const v of grid) {
        for (let j = 0; j < i; j++) if (dist(v, a[j]) !== dist(piece[i], piece[j])) continue next;
        for (let j = 2; j < i; j++)
          if (det(a[0], a[1], a[j], v) !== det(piece[0], piece[1], piece[j], piece[i])) continue next;
        a.push(v);
        visit(i + 1);
        a.pop();
      }
    }
    visit(0);
    return ans;
  }
  const groups = new Map();
  for (const piece of model.pieces) {
    const P = places(piece),
      id = [...P.keys()].sort().join('/');
    if (!groups.has(id)) groups.set(id, { opts: [...P.values()], qty: 0 });
    groups.get(id).qty++;
  }
  const K = [...groups.values()].sort((a, b) => a.qty - b.qty);
  const cache = new Map();
  function separate(A, B) {
    const id = [key(A), key(B)].sort().join('_');
    if (cache.has(id)) return cache.get(id);
    const pts = [...A, ...B];
    for (let i = 0; i < pts.length; i++)
      for (let j = 0; j < i; j++)
        for (let k = 0; k < j; k++) {
          const u = cross(sub(pts[j], pts[i]), sub(pts[k], pts[i]));
          if (!u.some(Boolean)) continue;
          const d = (v) => dot(u, v),
            a = A.map(d),
            b = B.map(d);
          if (Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a)) {
            cache.set(id, true);
            return true;
          }
        }
    cache.set(id, false);
    return false;
  }
  const perms = (a) => (a.length ? a.flatMap((x) => perms(a.filter((y) => y !== x)).map((p) => [x, ...p])) : [[]]);
  const rotations = perms([0, 1, 2, 3]).filter((p) => pairs(p).filter(([x, y]) => x > y).length % 2 === 0);
  const found = new Set();
  function search(i, m, start, S) {
    if (i === K.length) {
      found.add(
        rotations
          .map((p) =>
            S.map((A) => key(A.map((v) => p.map((j) => v[j]))))
              .sort()
              .join('/')
          )
          .sort()[0]
      );
      return;
    }
    if (m === K[i].qty) return search(i + 1, 0, 0, S);
    for (let j = start; j <= K[i].opts.length - K[i].qty + m; j++) {
      const A = K[i].opts[j];
      if (S.every((B) => separate(A, B))) search(i, m + 1, j + 1, [...S, A]);
    }
  }
  search(0, 0, 0, []);
  return found.size;
}
test('Independent lattice placements and proper rotations reproduce every solution count', () => {
  for (const m of G.MODELS) {
    const ways = count(m);

    assert.equal(ways, m.ways);
  }
});

// Each row: number of copies, volume in small tetrahedra, face inventory.
// E equilateral, R right isosceles, D 60 degree rhombus, T half-hexagon.
const T = [1, { E: 4 }],
  O = [4, { E: 8 }],
  Q = [1, { R: 2, E: 2 }],
  P = [2, { E: 2, R: 2, D: 1 }],
  B = [6, { E: 2, D: 2, T: 2 }],
  L = [8, { L: 4 }];
const shapes = {
  5: [
    [4, T],
    [1, O],
  ],
  6: [
    [2, P],
    [2, Q],
    [2, T],
  ],
  8: [
    [4, T],
    [4, Q],
  ],
  9: [
    [1, L],
    [1, B],
    [2, O],
    [5, T],
  ],
  15: [
    [11, T],
    [4, O],
  ],
};
const eq = Math.sqrt(3) / 4;
const area = { E: eq, L: 4 * eq, R: 0.5, D: 2 * eq, T: 3 * eq };
const sides = { E: [1, 1, 1], L: [2, 2, 2], R: [1, 1, Math.SQRT2], D: [1, 1, 1, 1], T: [1, 1, 1, 2] };
const corners = {
  E: [60, 60, 60],
  L: [60, 60, 60],
  R: [45, 45, 90],
  D: [60, 60, 120, 120],
  T: [60, 60, 120, 120],
};
const sort = (a) => [...a].sort((x, y) => x - y);
test('Square cuts, dimensions, cavity and dry mass agree with analytic solids over 92,715 plans', (t) => {
  let cases = 0,
    valid = 0,
    empty = 0,
    threshold = 0,
    err = 0;
  function analytic(p) {
    const { model, edge, gap, thickness: t, fill, fillDensity, woodDensity, puttyDensity } = p.opts;
    const a = edge / (model >= 9 ? 3 : 2),
      v = a ** 3 / Math.sqrt(72);
    const data = shapes[model].map(([n, [m, F]]) => {
      const S = a * a * sum(Object.entries(F).map(([k, q]) => area[k] * q)),
        V = v * m,
        r = (3 * V) / S;
      const outer = 1 - gap / (2 * r),
        inner = outer - t / r;
      return { n, F, S, V, outer, inner };
    });
    cases++;
    if (data.some((x) => x.inner <= 0)) {
      assert.ok(p.tooThick.length);
      empty++;
      return;
    }
    if (data.some((x) => x.inner ** 3 * x.V < 1)) {
      assert.ok(p.tooThick.length);
      threshold++;
      return;
    }
    valid++;
    assert.equal(p.tooThick.length, 0);
    near(sum(data.map((x) => x.n * x.V)), edge ** 3 / Math.sqrt(72));
    near(p.totals.nominalHeight, edge * Math.sqrt(2 / 3));
    near(p.totals.height, edge * Math.sqrt(2 / 3) - 2 * gap);
    near(p.totals.baseEdge, edge - Math.sqrt(6) * gap);
    const ys = p.pieces.flatMap((x) => x.outer.vertices.map((v) => v[1]));
    near(Math.max(...ys) - Math.min(...ys), p.totals.height);
    const xs = p.pieces.flatMap((x) =>
      x.outer.vertices.filter((v) => Math.abs(v[1] - gap / 2) < 1e-6).map((v) => v[0])
    );
    near(Math.max(...xs) - Math.min(...xs), p.totals.baseEdge);
    let W = 0,
      C = 0,
      M = 0,
      N = 0;
    data.forEach(({ n, F, S, V, outer, inner }, i) => {
      const s = p.shapes[i],
        c = (V * inner ** 3) / 1000,
        w = (S * inner ** 2 * t) / 1000,
        m = (V * outer ** 3) / 1000 - c - w;
      assert.equal(s.pieces.length, n);
      near(s.nominal.volume, V);
      near(s.outerVolume, (V * outer ** 3) / 1000);
      near(s.cavityVolume, c);
      near(s.woodVolume, w);
      near(s.cornerVolume, m);
      near(s.fillWeight, c * fill * fillDensity);
      near(s.woodWeight, w * woodDensity);
      near(s.puttyWeight, m * puttyDensity);
      near(s.weight, c * fill * fillDensity + w * woodDensity + m * puttyDensity);
      const used = { ...F };
      for (const { type: b, count } of s.boards) {
        const k = Object.keys(F).find((k) => Math.abs(area[k] * (a * inner) ** 2 - b.area) < 1e-6);
        assert.ok(k);
        used[k] -= count;
        N += n * count;
        assert.equal(b.sides.length, sides[k].length);
        sort(b.sides).forEach((x, j) => {
          const d = Math.abs(x - a * inner * sides[k][j]);
          err = Math.max(err, d);
          near(d, 0);
        });
        sort(b.corners).forEach((x, j) => near(x, corners[k][j]));
      }
      assert.ok(Object.values(used).every((x) => x === 0));
      W += n * w;
      C += n * c;
      M += n * m;
    });
    near(p.totals.woodWeight, W * woodDensity);
    near(p.totals.puttyWeight, M * puttyDensity);
    near(p.totals.weight, W * woodDensity + C * fill * fillDensity + M * puttyDensity);
    near(p.totals.cavity, C);
    near(p.totals.corner, M);
    near(p.totals.fillVolume, C * fill);
    near(p.totals.fillWeight, C * fill * fillDensity);
    near(p.totals.boardArea, (W * 10) / t);
    near(p.totals.boards, N);
  }
  for (const { id } of G.MODELS) {
    analytic(plan(id));
    // Every allowed 5 mm edge step, 0.1 mm thickness step and 0.1 mm gap step
    // along the individual axes. Also test joint extremes and interior points.
    for (let edge = 240; edge <= 600; edge += 5) {
      for (let k = 20; k <= 180; k++) analytic(plan(id, { edge, thickness: k / 10, gap: 0 }));
      for (let k = 0; k <= 30; k++)
        for (const thickness of [2, 6, 18])
          analytic(
            plan(id, {
              edge,
              thickness,
              gap: k / 10,
              fill: k / 30,
              fillDensity: k / 10,
              woodDensity: 0.3 + 0.03 * k,
              puttyDensity: k / 15,
            })
          );
    }
  }
  assert.equal(cases, 92715);
  t.diagnostic(JSON.stringify({ cases, valid, empty, threshold, maxLengthError_mm: err }));
});

// Verify swept segments as convex hulls of both endpoints, including
// edge-edge axes, and check the minimum spacing in each layout.
const plus = (v, w) => v.map((x, i) => x + w[i]),
  scale = (v, t) => v.map((x) => x * t);
const unit = (v) => scale(v, 1 / len(v));
const span = (A, u) => {
  const p = A.map((v) => dot(v, u));
  return [Math.min(...p), Math.max(...p)];
};
function sat(A, B, d = [0, 0, 0]) {
  const edges = (x) => x.faces.flatMap((f) => f.points.map((v, i) => sub(f.points[(i + 1) % f.points.length], v)));
  const a = [...edges(A), d],
    b = edges(B);
  const axes = [...A.faces, ...B.faces]
    .map((f) => f.normal)
    .concat(
      a.map((e) => cross(e, d)),
      a.flatMap((e) => b.map((f) => cross(e, f)))
    );
  let best = -Infinity;
  for (const u of axes) {
    if (len(u) < 1e-8) continue;
    const N = unit(u),
      [x, y] = span(A.vertices, N),
      [r, s] = span(B.vertices, N),
      z = dot(d, N);
    best = Math.max(best, x + Math.min(0, z) - s, r - y - Math.max(0, z));
  }
  return best;
}
function layout(p, w) {
  const x = G.nest(p.boards, w, 4);
  let gap = Infinity;
  const distance = (v, a, b) => {
    const e = sub(b, a),
      q = sub(v, a);
    return len(sub(q, scale(e, Math.max(0, Math.min(1, dot(e, q) / dot(e, e))))));
  };
  assert.equal(x.placed.length, p.totals.boards);
  for (const { number, points } of x.placed)
    points.forEach(([a, b], i) => {
      assert.ok(Math.min(a, b, x.width - a, x.height - b) > 3.99999);
      near(len(sub([a, b], points[(i + 1) % points.length])), p.boards[number - 1].sides[i]);
    });
  for (const [{ points: P }, { points: Q }] of pairs(x.placed)) {
    let sep = -Infinity;
    for (const [A, B] of [
      [P, Q],
      [Q, P],
    ])
      A.forEach((v, i) => {
        const a = A[(i + 1) % A.length],
          [r, s] = sub(a, v),
          u = unit([-s, r]);
        const [x, y] = span(A, u),
          [z, w] = span(B, u);
        sep = Math.max(sep, x - w, z - y);
        for (const b of B) gap = Math.min(gap, distance(b, v, a));
      });
    assert.ok(sep > 0);
  }
  return gap;
}
test('Sheet spacing, swept assembly and exploded views avoid collisions', (t) => {
  let layouts = 0,
    minSpacing = Infinity,
    slides = 0,
    explosions = 0;
  for (const { id } of G.MODELS) {
    for (const edge of [240, 360, 540, 600])
      for (const thickness of [2, 6, 18])
        for (const gap of [0, 0.6, 3]) {
          const p = plan(id, { edge, thickness, gap });
          if (p.tooThick.length) continue;
          for (const w of [300, 600, 1220, 2500]) {
            const x = layout(p, w);
            minSpacing = Math.min(x, minSpacing);
            layouts++;
            assert.ok(x >= 3.999999, 'Spacing failure ' + [id, edge, thickness, gap, w, x]);
          }
        }
    for (const gap of [0, 0.6, 3]) {
      const p = plan(id, { gap }),
        order = G.assemblyOrder(p.solids);
      let min = Infinity;
      for (const [a, b] of pairs(p.pieces)) {
        const d = scale(
          sub(
            a.nominal.vertices.reduce(plus).map((x) => x / a.nominal.vertices.length),
            b.nominal.vertices.reduce(plus).map((x) => x / b.nominal.vertices.length)
          ),
          1.5
        );
        min = Math.min(min, sat(a.outer, b.outer));
        assert.ok(sat(a.outer, b.outer, d) >= -1e-6, 'Explosion collision ' + [id, gap, a.label, b.label]);
        explosions++;
      }
      near(min, gap);
      for (const [b, a] of pairs(order)) {
        const A = p.pieces[a.piece],
          B = p.pieces[b.piece];
        assert.ok(
          sat(A.outer, B.outer, scale(a.pull, 324)) >= -1e-6,
          'Slide collision ' + [id, gap, A.label, B.label]
        );
        slides++;
        if (id === 9 && A.label === 'א1' && ['ב1', 'ג1'].includes(B.label)) {
          assert.ok(a.pull[1] < 0.999);
          assert.ok(sat(A.outer, B.outer, [0, 324, 0]) < -1e-6);
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ layouts, minSpacing, slides, explosions }));
});
// Extrude the actual inside faces straight out along their own normals.
// Test board containment, collisions in guide poses and joint histogram.
function extrude(f, t) {
  const a = f.points,
    b = a.map((v) => plus(v, scale(f.normal, t)));
  const rim = a.map((v, i) => {
    const j = (i + 1) % a.length;
    return { points: [v, a[j], b[j], b[i]], normal: unit(cross(sub(a[j], v), f.normal)) };
  });
  return { vertices: a.concat(b), faces: [f, { points: b, normal: scale(f.normal, -1) }, ...rim] };
}
test('Square panels and joints match the drawing at four folding poses', (t) => {
  let poses = 0,
    joints = 0;
  for (const { id } of G.MODELS)
    for (const [edge, thickness, gap] of [
      [360, 6, 0.6],
      [240, 18, 3],
      [600, 2, 0],
      [300, 18, 3],
    ]) {
      const p = plan(id, { edge, thickness, gap });
      if (p.tooThick.length) continue;
      for (const s of p.shapes) {
        const { cavity, outer } = p.pieces[s.pieces[0]];
        const histogram = {};
        G.squarePanels(cavity, thickness).forEach((panel, i) => {
          const expected = extrude(cavity.faces[i], thickness);
          panel.vertices.forEach((v, j) => near(len(sub(v, expected.vertices[j])), 0));
          for (const f of panel.faces) {
            const [a, b, c] = f.points;
            near(dot(unit(cross(sub(b, a), sub(c, a))), f.normal), 1);
          }
        });
        for (const [f, g] of pairs(cavity.faces)) {
          if (f.points.filter((v) => g.points.includes(v)).length !== 2) continue;
          const a = ((Math.acos(-dot(f.normal, g.normal)) * 180) / Math.PI).toFixed(1);
          histogram[a] = (histogram[a] || 0) + 1;
          joints++;
        }
        for (const { type: b, count } of s.boards)
          for (const e of b.edges) histogram[e.dihedral.toFixed(1)] -= count / 2;
        assert.ok(Object.values(histogram).every((v) => v === 0));
        const tree = G.netTree(cavity),
          lid = tree.at(-1).face;
        for (const [open, cap] of [
          [0, 0],
          [0, 0.8],
          [0.5, 0.75],
          [1, 1],
        ]) {
          const boards = G.unfold(cavity, tree, (i) => (i === lid ? cap : open)).map((f) => extrude(f, thickness));
          poses++;
          for (const [a, b] of pairs(boards))
            assert.ok(sat(a, b) > -1e-6, 'Board collision ' + [id, edge, s.letter, open, cap]);
          if (!open && !cap)
            for (const b of boards)
              for (const v of b.vertices) for (const f of outer.planes) assert.ok(dot(v, f.n) < f.c + 1e-7);
        }
      }
    }
  t.diagnostic(JSON.stringify({ poses, joints }));
});

// Exercise the app output in Node with DOM stubs. No WebGL, printer or browser.
const fs = require('node:fs'),
  vm = require('node:vm');
function ui(hash = '') {
  const els = {},
    el = (id) =>
      (els[id] ??= {
        id,
        style: {},
        dataset: {},
        innerHTML: '',
        setAttribute() {},
        querySelectorAll() {
          return [];
        },
        querySelector: () => el('child'),
        addEventListener() {},
        click() {},
        showModal() {},
      });
  let svg;
  const ctx = {
    Geo: G,
    URLSearchParams,
    URL: {
      createObjectURL(b) {
        svg = b;
        return '';
      },
      revokeObjectURL() {},
    },
    Blob,
    document: {
      getElementById: el,
      querySelector: el,
      body: el('body'),
      querySelectorAll: () => [],
      createElement: el,
    },
    history: { replaceState() {} },
    location: { hash: '#' + hash },
    innerWidth: 1200,
    addEventListener() {},
    matchMedia() {
      return {};
    },
    setTimeout() {},
    window: {
      createView() {
        return { setPlan() {}, update() {}, home() {}, resize() {} };
      },
    },
  };
  for (const file of ['guide.js', 'app.js'])
    vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8'), ctx);
  el('svg').onclick?.();
  return { el, svg };
}
test('Five exported SVGs preserve cut dimensions to rounding tolerance', async () => {
  for (const { id } of G.MODELS) {
    const { el, svg } = ui('tab=guide&model=' + id);
    for (const k of ['guide', 'templates', 'cut'])
      assert.ok(el(k).innerHTML && !/NaN|undefined|Infinity/.test(el(k).innerHTML));
    const s = await svg.text(),
      p = plan(id);
    const paths = [...s.matchAll(/<path d="M([^Z]+)Z"/g)];
    assert.equal(paths.length, p.totals.boards);
    const L = G.nest(p.boards, 600, 4);
    paths.forEach((m, i) => {
      const pts = m[1].split('L').map((q) => q.split(' ').map(Number));
      pts.forEach((v, j) =>
        near(len(sub(v, pts[(j + 1) % pts.length])), p.boards[L.placed[i].number - 1].sides[j], 0.0015)
      );
    });
  }
});
test('No fill overrides stale inputs, without removing the putty mass', () => {
  for (const hash of ['filler=none', 'filler=none&fill=45&density=1.6']) {
    const { el } = ui(hash + '&tab=guide');
    for (const key of ['fill', 'density']) {
      assert.equal(el(key).value, 0);
      assert.ok(el(key).disabled);
    }
    assert.match(el('kpis').innerHTML, /1\.52/);
    assert.doesNotMatch(el('guide').innerHTML, /יעד אחרי ייבוש/);
  }
  assert.match(ui('filler=none&putty=0').el('kpis').innerHTML, /1\.18/);
  assert.match(ui('putty=1.25').el('kpis').innerHTML, /3\.98/);
  assert.match(ui('model=9&edge=24&gap=0&thickness=16').el('notes').innerHTML, /קטן מדי/);
});
test('Rotated cuts fit a 300 mm sheet and an A4 template', () => {
  const p = plan(9, { edge: 540 });
  assert.ok(G.nest(p.boards, 300, 4).fits);
  const narrow = G.nest(p.boards, 290, 4);
  assert.ok(!narrow.fits);
  near(narrow.width, 293.0405090335463);
  assert.doesNotMatch(ui('model=9&edge=54&sheet=30').el('cut').innerHTML, /צרה מדי/);
  const b = plan(6, { edge: 385 }).boards[1];
  const fit = G.fitPage(b.cut, 188, 225);
  assert.ok(fit.w <= 188 + 1e-7 && fit.h <= 225 + 1e-7);
  near(G.area2(fit.points), b.area);
  assert.equal(G.fitPage(b.cut, 100, 100), null);
  assert.match(ui('model=6&edge=38.5').el('templates').innerHTML, /תבנית 1:1, סוג 2,/);
});
test('Closed dimensions, joint opening and projected insertion directions', () => {
  const p = plan(6);
  near(p.totals.minOpening, 5.51641, 1e-5);
  near(p.totals.maxOpening, 10.65689, 1e-5);
  const { el } = ui('model=6');
  assert.match(el('cut').innerHTML, /גובה לצלע הארוכה <span class="num">110\.1<\/span>/);
  assert.match(el('kpis').innerHTML, /292\.7/);
  assert.match(el('subtitle').innerHTML, /358\.5/);
  const guide = ui('model=9&tab=guide').el('guide').innerHTML;
  assert.match(guide, /באלכסון/);
  const arrows = [...guide.matchAll(/class="insertion" transform="[^"]*rotate\(([-.0-9]+)\)/g)].map((m) =>
    Number(m[1])
  );
  const rad = Math.PI / 180,
    az = 27 * rad,
    elv = 24 * rad;
  const order = G.assemblyOrder(plan(9).solids);
  // The cover repeats the last step, and the first step has no arrow.
  assert.equal(arrows.length, order.length);
  for (let k = 1; k < order.length; k++) {
    const [x, y, z] = order[k].pull;
    const right = x * Math.cos(az) - z * Math.sin(az);
    const up = y * Math.cos(elv) - (x * Math.sin(az) + z * Math.cos(az)) * Math.sin(elv);
    near(arrows[k], Math.atan2(right, up) / rad, 0.001);
  }
});
