/*
 * Geometry engine for the wooden pyramid puzzle. No DOM, no Three.js.
 * All lengths are millimetres. Every number on the page comes from here.
 *
 * A piece is a convex solid, stored as the planes that bound it. Moving every
 * plane inwards gives the real piece (fit gap) and then its cavity (board
 * thickness), so cut sizes, bevels and volumes can never disagree.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Geo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPS = 1e-7;
  const DEG = 180 / Math.PI;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a) => mul(a, 1 / len(a));
  const mean = (pts) => mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);

  // ---------- The pyramid and its lattice ----------

  // Regular tetrahedron with edge 1, standing on y = 0.
  const S3 = Math.sqrt(3);
  const CORNERS = [
    [-0.5, 0, -0.5 / S3],
    [0.5, 0, -0.5 / S3],
    [0, 0, 1 / S3],
    [0, Math.sqrt(2 / 3), 0],
  ];

  // [a,b,c,d] are whole steps towards each corner and sum to n.
  function latticePoint(q) {
    const n = q[0] + q[1] + q[2] + q[3];
    return CORNERS.reduce((p, c, i) => add(p, mul(c, q[i] / n)), [0, 0, 0]);
  }

  const E4 = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  const plus = (...qs) => qs.reduce((s, q) => s.map((x, i) => x + q[i]), [0, 0, 0, 0]);
  const PAIRS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

  const upTet = (p) => E4.map((e) => plus(p, e));
  const octa = (q) => PAIRS.map(([i, j]) => plus(q, E4[i], E4[j]));
  const downTet = () => E4.map((e) => [1, 1, 1, 1].map((x, i) => x - e[i]));

  function uniquePoints(list) {
    const seen = new Map();
    list.forEach((q) => seen.set(q.join(), q));
    return [...seen.values()];
  }

  const O0 = [0, 0, 0, 0];
  const mid = (i, j) => plus(E4[i], E4[j]);
  const A = 0, B = 1, C = 2, D = 3;
  const tets2 = [A, B, C, D].map((i) => upTet(E4[i]));
  // A quarter of the central octahedron, split along the axis AB-CD.
  const quarter = (p, q) => [mid(A, B), mid(C, D), p, q];
  const withTets = (k, others) =>
    uniquePoints([...octa(E4[k]), ...others.flatMap((j) => upTet(plus(E4[k], E4[j])))]);

  // `ways` = different solutions, counted in tests/solutions.test.js.
  const MODELS = [
    { id: 5, ways: 1, pieces: [...tets2, octa(O0)] },
    {
      id: 6,
      ways: 7,
      pieces: [
        uniquePoints([...tets2[A], ...quarter(mid(C, A), mid(A, D))]),
        uniquePoints([...tets2[B], ...quarter(mid(B, C), mid(B, D))]),
        quarter(mid(A, D), mid(B, D)),
        quarter(mid(B, C), mid(C, A)),
        tets2[C],
        tets2[D],
      ],
    },
    {
      id: 8,
      ways: 2,
      pieces: [
        ...tets2,
        quarter(mid(C, A), mid(A, D)),
        quarter(mid(A, D), mid(B, D)),
        quarter(mid(B, D), mid(B, C)),
        quarter(mid(B, C), mid(C, A)),
      ],
    },
    {
      id: 9,
      ways: 3,
      pieces: [
        withTets(A, [A, B, C, D]),
        withTets(B, [B, C]),
        octa(E4[C]),
        octa(E4[D]),
        upTet([0, 0, 2, 0]),
        upTet([0, 0, 0, 2]),
        upTet([0, 1, 0, 1]),
        upTet([0, 0, 1, 1]),
        downTet(),
      ],
    },
    {
      id: 15,
      ways: 1,
      pieces: [
        ...[A, B, C, D].map((i) => upTet(plus(E4[i], E4[i]))),
        ...PAIRS.map(([i, j]) => upTet(plus(E4[i], E4[j]))),
        downTet(),
        ...E4.map((e) => octa(e)),
      ],
    },
  ];

  // ---------- Convex solids ----------

  // Bounding planes {n, c} with n pointing out and n.x <= c inside.
  function hullPlanes(pts) {
    const planes = [];
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        for (let k = j + 1; k < pts.length; k++) {
          let n = cross(sub(pts[j], pts[i]), sub(pts[k], pts[i]));
          if (len(n) < EPS) continue;
          n = unit(n);
          const side = pts.map((p) => dot(n, sub(p, pts[i])));
          const hi = Math.max(...side), lo = Math.min(...side);
          if (hi > EPS && lo < -EPS) continue;
          if (hi > EPS) n = mul(n, -1);
          const c = dot(n, pts[i]);
          if (!planes.some((q) => dot(q.n, n) > 1 - EPS)) planes.push({ n, c });
        }
    return planes;
  }

  function meet(p, q, r) {
    const qr = cross(q.n, r.n);
    const det = dot(p.n, qr);
    if (Math.abs(det) < EPS) return null;
    return mul(add(add(mul(qr, p.c), mul(cross(r.n, p.n), q.c)), mul(cross(p.n, q.n), r.c)), 1 / det);
  }

  // The solid left after moving every plane `inset` mm inwards, or null if nothing is left.
  function solid(planes, inset) {
    const tol = 1e-5;
    const P = planes.map((p) => ({ n: p.n, c: p.c - (inset || 0) }));
    const verts = [];
    for (let i = 0; i < P.length; i++)
      for (let j = i + 1; j < P.length; j++)
        for (let k = j + 1; k < P.length; k++) {
          const v = meet(P[i], P[j], P[k]);
          if (!v || P.some((p) => dot(p.n, v) > p.c + tol)) continue;
          if (!verts.some((w) => len(sub(w, v)) < 10 * tol)) verts.push(v);
        }
    if (verts.length < 4) return null;
    const centre = mean(verts);
    let volume = 0;
    const faces = P.map((p) => {
      const on = verts.filter((v) => Math.abs(dot(p.n, v) - p.c) < 10 * tol);
      if (on.length < 3) return null;
      const m = mean(on);
      const u = unit(sub(on[0], m));
      const w = cross(p.n, u);
      const ang = (v) => Math.atan2(dot(sub(v, m), w), dot(sub(v, m), u));
      on.sort((a, b) => ang(a) - ang(b)); // counter-clockwise seen from outside
      let s = [0, 0, 0];
      on.forEach((v, i) => { s = add(s, cross(v, on[(i + 1) % on.length])); });
      const area = Math.abs(dot(s, p.n)) / 2;
      volume += (area * (p.c - dot(p.n, centre))) / 3;
      return { normal: p.n, points: on, area };
    });
    if (faces.some((f) => !f) || volume < 1) return null;
    return { planes: P, vertices: verts, faces, volume };
  }

  // Face -> 2D, seen from outside, first edge along x.
  function flatten(face, frame) {
    const o = frame ? frame.o : face.points[0];
    const x = frame ? frame.x : unit(sub(face.points[1], face.points[0]));
    const y = cross(face.normal, x);
    return { frame: { o, x }, points: face.points.map((p) => [dot(sub(p, o), x), dot(sub(p, o), y)]) };
  }

  // ---------- Boards ----------

  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const rot = (arr, k) => arr.map((_, i) => arr[(i + k) % arr.length]);
  const sides = (pts) => pts.map((p, i) => dist2(p, pts[(i + 1) % pts.length]));
  function area2(pts) {
    let s = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; });
    return Math.abs(s) / 2;
  }
  function corners2(pts) {
    const n = pts.length;
    return pts.map((p, i) => {
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      const u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]];
      return Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * DEG;
    });
  }

  // Solid square-cut panels for the unfinished view. Each inside face is
  // extruded outwards by the measured thickness, leaving the seams open.
  function squarePanels(cavity, thickness) {
    return cavity.faces.map(({ points, normal }) => {
      const top = points.map((p) => add(p, mul(normal, thickness)));
      const sides = points.map((p, i) => {
        const j = (i + 1) % points.length;
        return { points: [p, points[j], top[j], top[i]], normal: unit(cross(sub(points[j], p), normal)) };
      });
      return { vertices: [...points, ...top], faces: [
        { points: top, normal }, { points: [...points].reverse(), normal: mul(normal, -1) }, ...sides,
      ] };
    });
  }

  // One board per face. `outer` is the visible side, `inner` the glued side.
  function boardsOf(outer, cavity) {
    return outer.faces.map((f, fi) => {
      const o = flatten(f);
      const edges = f.points.map((p, i) => {
        const q = f.points[(i + 1) % f.points.length];
        const other = outer.planes.findIndex(
          (pl, pi) => pi !== fi && Math.abs(dot(pl.n, p) - pl.c) < 1e-3 && Math.abs(dot(pl.n, q) - pl.c) < 1e-3);
        const dihedral = 180 - Math.acos(Math.max(-1, Math.min(1, dot(f.normal, outer.planes[other].n)))) * DEG;
        return { length: len(sub(q, p)), dihedral, tilt: 90 - dihedral / 2 };
      });
      // Match the inner outline to the outer one corner by corner.
      const raw = flatten(cavity.faces[fi], o.frame).points;
      const inner = o.points.map((p) => raw.reduce((best, q) => (dist2(p, q) < dist2(p, best) ? q : best)));
      return { outer: o.points, inner, edges };
    });
  }

  const key = (vals) => {
    const all = vals.map((_, k) => rot(vals, k).join('|')).sort();
    return all[0];
  };
  // Boards are interchangeable when outline and bevels match by rotation. A bevelled board
  // cannot be flipped over, so its mirror image is a different board; a square-cut one can.
  function boardKeys(b, method) {
    const pts = method === 'square' ? b.inner : b.outer;
    const s = sides(pts), c = corners2(pts), n = pts.length;
    const tag = (i, t) => `${s[i].toFixed(2)},${t.toFixed(1)}`;
    const fwd = s.map((_, i) => tag(i, method === 'square' ? 0 : b.edges[i].tilt) + ',' + c[(i + 1) % n].toFixed(1));
    const bwd = s.map((_, k) => {
      const i = (2 * n - 1 - k) % n;
      return tag(i, method === 'square' ? 0 : b.edges[i].tilt) + ',' + c[i].toFixed(1);
    });
    return { own: key(fwd), mirror: key(bwd) };
  }

  // ---------- Moving pieces apart ----------

  // Does convex solid p, sliding along d for ever, pass through convex solid q?
  function sweepHits(p, q, d) {
    let from = 0, to = Infinity;
    const test = (axis) => {
      const l = len(axis);
      if (l < 1e-6) return true;
      const a = mul(axis, 1 / l);
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const v of p.vertices) { const t = dot(a, v); if (t < p0) p0 = t; if (t > p1) p1 = t; }
      for (const v of q.vertices) { const t = dot(a, v); if (t < q0) q0 = t; if (t > q1) q1 = t; }
      const s = dot(a, d), slack = 1e-4;
      const lo = q0 - p1 + slack, hi = q1 - p0 - slack; // overlap while lo < s*t < hi
      if (Math.abs(s) < 1e-9) return lo < 0 && hi > 0;
      from = Math.max(from, Math.min(lo / s, hi / s));
      to = Math.min(to, Math.max(lo / s, hi / s));
      return from < to;
    };
    for (const f of p.planes) if (!test(f.n)) return false;
    for (const f of q.planes) if (!test(f.n)) return false;
    for (const e of p.dirs) for (const g of q.dirs) if (!test(cross(e, g))) return false;
    return true;
  }

  function edgeDirs(s) {
    const dirs = [];
    s.faces.forEach((f) => f.points.forEach((p, i) => {
      const e = unit(sub(f.points[(i + 1) % f.points.length], p));
      if (!dirs.some((x) => Math.abs(dot(x, e)) > 1 - 1e-6)) dirs.push(e);
    }));
    return dirs;
  }

  // Directions a hand can pull: never down through the table. Most upright first.
  const PULLS = (() => {
    const out = [[0, 1, 0]];
    [75, 60, 45, 35.264, 30, 19.471, 10, 0].forEach((el) => {
      for (let az = 0; az < 360; az += 15) {
        const r = Math.cos(el / DEG);
        out.push([r * Math.cos(az / DEG), Math.sin(el / DEG), r * Math.sin(az / DEG)]);
      }
    });
    return out;
  })();

  // Take the pyramid apart from the top, one straight pull at a time, then reverse it.
  function assemblyOrder(solids) {
    const S = solids.map((s) => ({ ...s, dirs: edgeDirs(s), y: mean(s.vertices)[1] }));
    let left = S.map((_, i) => i);
    const out = [];
    while (left.length) {
      const byHeight = [...left].sort((a, b) => S[b].y - S[a].y || b - a);
      let found = null;
      for (const i of byHeight) {
        const others = left.filter((j) => j !== i);
        const d = PULLS.find((dir) => !others.some((j) => sweepHits(S[i], S[j], dir)));
        if (d) { found = { piece: i, pull: d }; break; }
      }
      if (!found) return null;
      out.push(found);
      left = left.filter((j) => j !== found.piece);
    }
    return out.reverse();
  }

  // ---------- The whole plan ----------

  const SHAPE_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו'];

  function shapeKey(s) {
    const d = [];
    s.vertices.forEach((v, i) => s.vertices.slice(i + 1).forEach((w) => d.push(len(sub(v, w)))));
    return d.sort((a, b) => a - b).map((x) => x.toFixed(2)).join();
  }

  /*
   * opts: model, edge, thickness, gap (between two neighbouring pieces),
   *       method 'bevel' | 'square', woodDensity, fillDensity, puttyDensity (g/cm3), fill (0..1)
   */
  function plan(opts) {
    const model = MODELS.find((m) => m.id === opts.model);
    const groups = new Map();
    const solids = [];
    const pieces = model.pieces.map((qs, index) => {
      const planes = hullPlanes(qs.map(latticePoint)).map((p) => ({ n: p.n, c: p.c * opts.edge }));
      const nominal = solid(planes, 0);
      solids.push(nominal);
      const k = shapeKey(nominal);
      if (!groups.has(k)) groups.set(k, { index: groups.size, letter: SHAPE_LETTERS[groups.size], nominal, planes, pieces: [] });
      const shape = groups.get(k);
      shape.pieces.push(index);
      return {
        index, shape: shape.index, label: shape.letter + shape.pieces.length, nominal,
        outer: solid(planes, opts.gap / 2), cavity: solid(planes, opts.gap / 2 + opts.thickness),
      };
    });

    const shapes = [...groups.values()];
    const tooThick = shapes.filter((s) => !pieces[s.pieces[0]].cavity).map((s) => s.letter);
    const result = { opts, pieces, shapes, solids, tooThick, boards: [] };
    if (tooThick.length) return result;

    const t = opts.thickness;
    const types = new Map();
    shapes.forEach((s) => {
      const { outer, cavity } = pieces[s.pieces[0]];
      s.boards = [];
      s.faceTypes = []; // board number of every face, in face order
      boardsOf(outer, cavity).forEach((b) => {
        const keys = boardKeys(b, opts.method);
        let type = types.get(keys.own) || (opts.method === 'square' ? types.get(keys.mirror) : null);
        if (!type) {
          const cut = opts.method === 'square' ? b.inner : b.outer;
          type = {
            ...b, key: keys.own, mirrorKey: keys.mirror, cut, area: area2(cut), sides: sides(cut),
            corners: corners2(cut), number: types.size + 1, count: 0, uses: [],
          };
          types.set(keys.own, type);
        }
        type.count += s.pieces.length;
        s.faceTypes.push(type.number);
        const own = s.boards.find((x) => x.type === type);
        if (own) own.count += 1; else s.boards.push({ type, count: 1 });
      });
      const cm3 = (x) => x / 1000;
      const boardVolume = s.boards.reduce((v, b) => v + b.type.area * b.count * t, 0);
      const shell = outer.volume - cavity.volume;
      s.outerVolume = cm3(outer.volume);
      s.cavityVolume = cm3(cavity.volume);
      // Bevelled boards fill the whole shell. Square-cut ones leave open corners for putty.
      s.woodVolume = cm3(opts.method === 'square' ? boardVolume : shell);
      s.cornerVolume = cm3(opts.method === 'square' ? shell - boardVolume : 0);
      s.fillVolume = s.cavityVolume * opts.fill;
      s.fillWeight = s.fillVolume * opts.fillDensity;
      s.woodWeight = s.woodVolume * opts.woodDensity;
      s.puttyWeight = s.cornerVolume * (opts.puttyDensity ?? 1);
      s.weight = s.woodWeight + s.fillWeight + s.puttyWeight;
      s.boards.forEach((b) => b.type.uses.push({ letter: s.letter, perPiece: b.count }));
    });
    result.boards = [...types.values()];
    result.boards.forEach((b) => {
      const m = b.mirrorKey !== b.key && types.get(b.mirrorKey);
      b.mirrorOf = m && opts.method === 'bevel' ? m.number : null;
    });
    const total = (f) => shapes.reduce((sum, s) => sum + f(s) * s.pieces.length, 0);
    // Insetting all four boundary planes by gap/2 also shrinks the envelope.
    // For a regular tetrahedron r = edge / (2√6) and height = 4r.
    const nominalHeight = opts.edge * Math.sqrt(2 / 3);
    const openings = result.boards.flatMap((b) => b.edges.map((e) =>
      opts.method === 'square' ? 2 * t * Math.cos(e.dihedral / (2 * DEG)) : 0));
    result.totals = {
      nominalHeight,
      height: nominalHeight - 2 * opts.gap,
      baseEdge: opts.edge - Math.sqrt(6) * opts.gap,
      minOpening: Math.min(...openings),
      maxOpening: Math.max(...openings),
      woodWeight: total((s) => s.woodWeight),
      puttyWeight: total((s) => s.puttyWeight),
      boards: result.boards.reduce((n, b) => n + b.count, 0),
      boardArea: result.boards.reduce((n, b) => n + b.count * b.area, 0) / 100,
      cavity: total((s) => s.cavityVolume),
      corner: total((s) => s.cornerVolume),
      fillVolume: total((s) => s.fillVolume),
      fillWeight: total((s) => s.fillWeight),
      weight: total((s) => s.weight),
      maxTilt: Math.max(...result.boards.flatMap((b) => b.edges.map((e) => e.tilt))),
      shortest: Math.min(...result.boards.flatMap((b) => sides(b.inner))),
    };
    return result;
  }

  // ---------- Folding a piece from a flat net ----------

  const turnAbout = (p, o, k, a) => { // Rodrigues: p around the line o + t*k
    const v = sub(p, o), c = Math.cos(a), s = Math.sin(a);
    return add(o, add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))));
  };

  // Which board hangs on which. The last one is the lid: nothing hangs on it.
  function netTree(s) {
    const shared = (a, b) => s.faces[a].points.filter((p) => s.faces[b].points.some((q) => len(sub(p, q)) < 1e-3));
    const root = s.faces.reduce((m, f, i) => (f.area > s.faces[m].area + 1e-3 ? i : m), 0);
    const tree = [{ face: root, parent: -1 }];
    for (let i = 0; i < tree.length; i++)
      s.faces.forEach((_, j) => {
        if (tree.some((t) => t.face === j)) return;
        const e = shared(tree[i].face, j);
        if (e.length === 2) tree.push({ face: j, parent: tree[i].face, edge: e });
      });
    return tree;
  }

  // Faces in space when board i is opened by open(i): 0 = closed piece, 1 = flat with its parent.
  function unfold(s, tree, open) {
    const moves = {};
    return tree.map(({ face, parent, edge }) => {
      let own = (p) => p;
      if (parent >= 0) {
        const a = s.faces[face].normal, b = s.faces[parent].normal;
        const k = unit(cross(a, b)), angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * open(face);
        own = (p) => moves[parent](turnAbout(p, edge[0], k, angle));
      }
      moves[face] = own;
      const points = s.faces[face].points.map(own);
      return { face, points, edge: edge && edge.map(own), normal: unit(cross(sub(points[1], points[0]), sub(points[2], points[1]))) };
    });
  }

  // ---------- Laying boards on a sheet ----------

  const spin = (pts, a) => pts.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
  function toOrigin(pts) {
    const x = Math.min(...pts.map((p) => p[0])), y = Math.min(...pts.map((p) => p[1]));
    return pts.map((p) => [p[0] - x, p[1] - y]);
  }
  const size = (pts) => [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  // At the first fitting angle, either a pair of vertices spans the page
  // width or a pair spans its height. Solve these equalities modulo π.
  function fitPage(pts, width, height) {
    const angles = [0];
    pts.forEach(([x, y], i) => pts.slice(i + 1).forEach(([u, v]) => {
      const d = Math.hypot(u - x, v - y), a = Math.atan2(v - y, u - x);
      for (const [limit, axis] of [[width, 0], [height, Math.PI / 2]]) {
        if (d < limit) continue;
        const delta = Math.acos(limit / d);
        angles.push(axis - a + delta, axis - a - delta);
      }
    }));
    for (const angle of angles) {
      const points = toOrigin(spin(pts, angle)), [w, h] = size(points);
      if (w <= width + EPS && h <= height + EPS) return { points, w, h, angle };
    }
    return null;
  }

  function span(pts, y) { // x range of a convex outline at height y
    let lo = Infinity, hi = -Infinity;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if (y < Math.min(p[1], q[1]) - 1e-9 || y > Math.max(p[1], q[1]) + 1e-9) return;
      const xs = Math.abs(p[1] - q[1]) < 1e-9 ? [p[0], q[0]] : [p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])];
      xs.forEach((x) => { lo = Math.min(lo, x); hi = Math.max(hi, x); });
    });
    return [lo, hi];
  }

  // Rows of boards, every second one turned half a circle so triangles interlock.
  function nest(boards, sheetWidth, spacing) {
    const placed = [];
    let y = spacing, x = spacing, rowH = 0, row = [], width = 0;
    const sorted = boards
      .map((b) => {
        const s = sides(b.cut), i = s.indexOf(Math.max(...s));
        const p = b.cut[i], q = b.cut[(i + 1) % b.cut.length];
        let flat = -Math.atan2(q[1] - p[1], q[0] - p[0]);
        // The minimum width of a convex polygon occurs with an edge
        // parallel to the side of the sheet. Keep the usual rows if possible.
        if (size(toOrigin(spin(b.cut, flat)))[0] + 2 * spacing > sheetWidth + EPS) {
          let narrowest = Infinity;
          b.cut.forEach(([x, y], k) => {
            const [u, v] = b.cut[(k + 1) % b.cut.length];
            const angle = Math.PI / 2 - Math.atan2(v - y, u - x);
            const w = size(toOrigin(spin(b.cut, angle)))[0];
            if (w < narrowest - EPS) { narrowest = w; flat = angle; }
          });
        }
        const a = toOrigin(spin(b.cut, flat)), c = toOrigin(spin(b.cut, flat + Math.PI));
        return { b, a, c, h: size(a)[1] };
      })
      .sort((m, n) => n.h - m.h);
    let fits = true;
    sorted.forEach(({ b, a, c, h }) => {
      for (let i = 0; i < b.count; i++) {
        let pts = row.length % 2 ? c : a;
        const start = () => {
          let left = spacing;
          row.forEach((r) => {
            const ys = [...r.map((p) => p[1]), ...pts.map((p) => p[1])];
            ys.forEach((yy) => {
              const s1 = span(r, yy), s2 = span(pts, yy);
              if (s1[1] > -Infinity && s2[0] < Infinity) left = Math.max(left, s1[1] - s2[0] + spacing * 2);
            });
          });
          return left;
        };
        x = start();
        if (row.length && x + size(pts)[0] + spacing > sheetWidth) {
          y += rowH + spacing; row = []; rowH = 0; pts = a; x = spacing;
        }
        if (x + size(pts)[0] + spacing > sheetWidth + 1e-6) fits = false;
        const moved = pts.map((p) => [p[0] + x, p[1]]);
        row.push(moved);
        rowH = Math.max(rowH, h);
        width = Math.max(width, x + size(pts)[0] + spacing);
        placed.push({ number: b.number, points: moved.map((p) => [p[0], p[1] + y]) });
      }
    });
    // SVG y grows downwards: flip, so each board is seen from its outer side and not mirrored.
    const height = y + rowH + spacing;
    placed.forEach((p) => { p.points = p.points.map((q) => [q[0], height - q[1]]); });
    return { placed, width: fits ? sheetWidth : width, height, fits };
  }

  return { MODELS, plan, assemblyOrder, nest, fitPage, squarePanels, netTree, unfold, turnAbout, solid, hullPlanes, latticePoint, sweepHits, edgeDirs, sides, corners2, area2,
    vec: { add, sub, mul, dot, cross, len, unit, mean } };
});
