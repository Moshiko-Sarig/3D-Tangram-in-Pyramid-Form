// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../geometry.js');
const { sub, dot, len, mean } = G.vec;
const base = { model: 6, edge: 360, thickness: 6, gap: 0, method: 'bevel', woodDensity: 0.68, fillDensity: 1.6, fill: 0.45 };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const IDS = G.MODELS.map((m) => m.id);

for (const id of IDS) {
  test(`model ${id}: pieces fill the pyramid exactly, without overlap`, () => {
    const p = G.plan({ ...base, model: id });
    assert.equal(p.pieces.length, id);
    const whole = 360 ** 3 / (6 * Math.SQRT2);
    near(p.pieces.reduce((s, x) => s + x.nominal.volume, 0), whole, whole * 1e-9, 'volume');
    // every random point of the pyramid is inside exactly one piece
    const corners = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]].map((q) => G.latticePoint(q).map((x) => x * 360));
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 4000; i++) {
      const w = [0, 0, 0, 0].map(() => -Math.log(rnd())); const s = w.reduce((a, b) => a + b);
      const pt = [0, 1, 2].map((k) => corners.reduce((a, c, j) => a + (c[k] * w[j]) / s, 0));
      assert.equal(p.pieces.filter((x) => x.nominal.planes.every((f) => dot(f.n, pt) < f.c)).length, 1);
    }
  });

  test(`model ${id}: boards close up into each piece`, () => {
    for (const gap of [0, 0.6]) for (const thickness of [4, 6, 9]) {
      const p = G.plan({ ...base, model: id, gap, thickness });
      assert.deepEqual(p.tooThick, []);
      p.pieces.forEach((x) => {
        // Euler: closed solid; both skins have the same faces
        const E = x.outer.faces.reduce((n, f) => n + f.points.length, 0) / 2;
        assert.equal(x.outer.vertices.length - E + x.outer.faces.length, 2);
        x.outer.faces.forEach((f, i) => assert.equal(f.points.length, x.cavity.faces[i].points.length));
      });
      // shell volume = sum of prismatoids between the two outlines of every board
      p.shapes.forEach((s) => {
        const v = s.boards.reduce((sum, { type: b, count }) => {
          const m = b.outer.map((q, i) => [(q[0] + b.inner[i][0]) / 2, (q[1] + b.inner[i][1]) / 2]);
          return sum + (count * thickness * (G.area2(b.outer) + 4 * G.area2(m) + G.area2(b.inner))) / 6;
        }, 0) / 1000;
        near(v, s.outerVolume - s.cavityVolume, 1e-3, 'shell');
      });
      // inner outline really is inset by t / tan(dihedral/2) on every edge
      p.boards.forEach((b) => b.edges.forEach((e, i) => {
        const a = b.outer[i], c = b.outer[(i + 1) % b.outer.length], q = b.inner[i];
        const d = Math.abs((c[0] - a[0]) * (q[1] - a[1]) - (c[1] - a[1]) * (q[0] - a[0])) / e.length;
        near(d, thickness / Math.tan((e.dihedral * Math.PI) / 360), 1e-3, 'inset');
      }));
    }
  });

  test(`model ${id}: can be built by straight slides, none from below the table`, () => {
    const p = G.plan({ ...base, model: id });
    const order = G.assemblyOrder(p.solids);
    assert.ok(order, 'no assembly order');
    assert.deepEqual(order.map((o) => o.piece).sort((a, b) => a - b), p.pieces.map((x) => x.index));
    // brute-force check of every slide, independent of the sweep test: shrunken corners never enter a placed piece
    order.forEach((o, k) => {
      assert.ok(o.pull[1] >= -1e-9);
      const me = p.solids[o.piece], c = mean(me.vertices);
      const probes = [c, ...me.vertices, ...me.faces.map((f) => mean(f.points))].map((v) => v.map((x, i) => c[i] + (x - c[i]) * 0.98));
      order.slice(0, k).forEach((q) => {
        for (let t = 0; t < 400; t += 4) probes.forEach((v) => {
          const w = v.map((x, i) => x + o.pull[i] * t);
          assert.ok(!p.solids[q.piece].planes.every((f) => dot(f.n, w) < f.c - 1e-3), `piece ${o.piece} hits ${q.piece}`);
        });
      });
    });
  });

  test(`model ${id}: sheet layout keeps boards apart and inside`, () => {
    for (const method of ['bevel', 'square']) {
      const p = G.plan({ ...base, model: id, gap: 0.6, method });
      const n = G.nest(p.boards, 600, 4);
      assert.equal(n.placed.length, p.totals.boards);
      n.placed.forEach((a) => a.points.forEach(([x, y]) => assert.ok(x > 3.9 && y > 3.9 && x < n.width - 3.9 && y < n.height - 3.9)));
      const seg = (p0, a, b) => { const d = [b[0] - a[0], b[1] - a[1]]; const t = Math.max(0, Math.min(1, ((p0[0] - a[0]) * d[0] + (p0[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2))); return Math.hypot(p0[0] - a[0] - t * d[0], p0[1] - a[1] - t * d[1]); };
      const inside = (q, P) => P.every((a, i) => { const b = P[(i + 1) % P.length]; return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0; });
      n.placed.forEach((a, i) => n.placed.slice(i + 1).forEach((b) => {
        for (const [P, Q] of [[a.points, b.points], [b.points, a.points]]) P.forEach((v) => {
          assert.ok(!inside(v, Q), 'overlap');
          Q.forEach((s, k) => assert.ok(seg(v, s, Q[(k + 1) % Q.length]) > 3.9, 'too close'));
        });
      }));
    }
  });
}

test('known values: regular tetrahedron, edge 180, 6 mm boards', () => {
  const p = G.plan({ ...base, model: 5 });
  const tet = p.shapes[0], r = 180 / (2 * Math.sqrt(6));
  near(tet.outerVolume, 180 ** 3 / (6 * Math.SQRT2) / 1000, 1e-6);
  near(tet.cavityVolume / tet.outerVolume, (1 - 6 / r) ** 3, 1e-9);
  tet.boards[0].type.edges.forEach((e) => { near(e.length, 180, 1e-6); near(e.dihedral, 70.5288, 1e-3); near(e.tilt, 54.7356, 1e-3); });
});

test('fit gap: two neighbouring faces end up exactly `gap` apart', () => {
  const p = G.plan({ ...base, model: 8, gap: 0.6 });
  const r = 180 / (2 * Math.sqrt(6));
  near(p.shapes[0].boards[0].type.edges[0].length, 180 * (1 - 0.3 / r), 1e-6);
});

test('six-piece model: the joint the old page missed, and left/right boards', () => {
  const p = G.plan(base);
  assert.deepEqual(p.shapes.map((s) => s.pieces.length), [2, 2, 2]);
  const ang = new Set(p.shapes[0].boards.flatMap((b) => b.type.edges.map((e) => e.dihedral.toFixed(1))));
  assert.deepEqual([...ang].sort(), ['125.3', '54.7', '70.5', '90.0']);
  const hand = p.boards.filter((b) => b.mirrorOf);
  assert.equal(hand.length, 2);
  assert.equal(G.plan({ ...base, method: 'square' }).boards.filter((b) => b.mirrorOf).length, 0);
});

test('boards too thick for a piece are reported, not drawn', () => {
  const p = G.plan({ ...base, model: 15, edge: 240, thickness: 18 });
  assert.ok(p.tooThick.length > 0);
});

test('sheet layout shows boards from outside, not mirrored (y grows down in SVG)', () => {
  const p = G.plan(base);
  G.nest(p.boards, 600, 4).placed.forEach(({ number, points }) => {
    const b = p.boards.find((x) => x.number === number);
    const signed = (P) => P.reduce((s, a, i) => { const c = P[(i + 1) % P.length]; return s + a[0] * c[1] - c[0] * a[1]; }, 0);
    assert.ok(signed(b.cut) > 0);
    assert.ok(signed(points) < 0, 'mirrored');
    G.sides(points).forEach((s, i) => near(s, b.sides[i], 1e-6, 'side'));
  });
});

for (const id of IDS) test(`model ${id}: every net is flat, connected and does not overlap`, () => {
  const p = G.plan({ ...base, model: id, gap: 0.6 });
  p.shapes.forEach((s) => ['outer', 'cavity'].forEach((skin) => {
    const solid = p.pieces[s.pieces[0]][skin], tree = G.netTree(solid);
    assert.equal(tree.length, solid.faces.length);
    const lid = tree[tree.length - 1].face;
    assert.ok(!tree.some((t) => t.parent === lid));
    assert.equal(s.faceTypes.length, solid.faces.length);
    G.unfold(solid, tree, () => 0).forEach((f) => f.points.forEach((q, i) => near(len(sub(q, solid.faces[f.face].points[i])), 0, 1e-6)));
    const flat = G.unfold(solid, tree, () => 1), n = flat[0].normal, o = flat[0].points[0];
    flat.forEach((f) => {
      near(dot(f.normal, n), 1, 1e-6, 'same side up');
      f.points.forEach((q) => near(dot(sub(q, o), n), 0, 1e-4, 'flat'));
    });
    const inside = (q, f) => f.points.every((a, i) => dot(G.vec.cross(sub(f.points[(i + 1) % f.points.length], a), sub(q, a)), n) > 1e-2);
    flat.forEach((f) => {
      const c = mean(f.points);
      const probes = [c];
      f.points.forEach((a, i) => { const b = f.points[(i + 1) % f.points.length]; for (const u of [0.01, 0.25, 0.5, 0.75]) for (const w of [0.02, 0.3, 0.6]) probes.push(a.map((x, k) => (x * (1 - u) + b[k] * u) * (1 - w) + c[k] * w)); });
      flat.forEach((g) => { if (g !== f) probes.forEach((q) => assert.ok(!inside(q, g), `shape ${s.letter} net overlaps`)); });
    });
  }));
});
