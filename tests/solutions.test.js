// Counts how many different ways each set builds the pyramid (pieces on the lattice, turned
// but never mirrored; turning the whole pyramid or swapping identical pieces is not a new way).
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../geometry.js');

const CUBE = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
const toCube = (q) => [0, 1, 2].map((k) => q.reduce((s, x, i) => s + x * CUBE[i][k], 0));
const ROT = [];
for (const p of [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]])
  for (let s = 0; s < 8; s++) {
    const sg = [s & 1 ? -1 : 1, s & 2 ? -1 : 1, s & 4 ? -1 : 1];
    const even = [[0, 1, 2], [1, 2, 0], [2, 0, 1]].some((e) => e.join() === p.join());
    if (sg[0] * sg[1] * sg[2] * (even ? 1 : -1) === 1) ROT.push((v) => p.map((i, k) => sg[k] * v[i]));
  }

function count(model) {
  const n = model.pieces[0][0].reduce((a, b) => a + b);
  // atoms: small tetrahedra, and eighths of octahedra; centroid x 8 to stay in whole numbers
  const fine = []; const m15 = n === 3 ? G.MODELS.find((m) => m.id === 15).pieces : G.MODELS.find((m) => m.id === 5).pieces;
  m15.forEach((qs) => {
    const v = qs.map(toCube), sum = (a) => a.reduce((s, x) => s.map((y, i) => y + x[i]));
    if (v.length === 4) return fine.push(sum(v).map((x) => 2 * x));
    const twice = sum(v).map((x) => x / 3); // 2 x centre
    const ax = []; v.forEach((a) => { const o = twice.map((x, i) => x - a[i]); if (!ax.some((p) => p[1].join() === a.join())) ax.push([a, o]); });
    for (let s = 0; s < 8; s++) fine.push(sum([twice, ...ax.map((p, i) => p[(s >> i) & 1].map((x) => 2 * x))]));
  });
  const id = new Map(fine.map((c, i) => [c.join(), i]));
  const atomsOf = (qs) => { const pl = G.hullPlanes(qs.map(toCube)); return fine.filter((c) => pl.every((f) => G.vec.dot(f.n, c) < 8 * f.c - 1e-6)); };
  const kinds = new Map();
  model.pieces.forEach((qs) => {
    const at = atomsOf(qs), places = new Set();
    ROT.forEach((r) => { const t = at.map(r); fine.forEach((c) => {
      const d = c.map((x, i) => x - t[0][i]);
      if (d.some((x) => x % 8)) return;
      const ids = t.map((p) => id.get(p.map((x, i) => x + d[i]).join()));
      if (!ids.includes(undefined)) places.add(ids.sort((a, b) => a - b).join());
    }); });
    const k = [...places].sort().join(';');
    if (!kinds.has(k)) kinds.set(k, { places: [...places].map((p) => p.split(',').map(Number)), left: 0 });
    kinds.get(k).left++;
  });
  const list = [...kinds.values()], used = new Array(fine.length).fill(false), found = new Set();
  const whole = ROT.map((r) => fine.map((c) => id.get(r(c).join()))).filter((m) => !m.includes(undefined));
  assert.equal(whole.length, 12);
  (function go(sol) {
    const a = used.indexOf(false);
    if (a < 0) { found.add(whole.map((m) => sol.map((s) => s.map((x) => m[x]).sort((x, y) => x - y).join()).sort().join(';')).sort()[0]); return; }
    list.forEach((k) => { if (!k.left) return; k.places.forEach((p) => {
      if (!p.includes(a) || p.some((x) => used[x])) return;
      p.forEach((x) => { used[x] = true; }); k.left--; go([...sol, p]); k.left++; p.forEach((x) => { used[x] = false; });
    }); });
  })([]);
  return found.size;
}
const ways = Object.fromEntries(G.MODELS.map((m) => [m.id, count(m)]));
test('number of solutions shown on the page', () => G.MODELS.forEach((m) => assert.equal(m.ways, ways[m.id], `model ${m.id}`)));
