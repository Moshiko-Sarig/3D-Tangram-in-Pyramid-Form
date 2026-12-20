/* The picture guide. Every drawing is projected from the solids in geometry.js. */
(function () {
  'use strict';
  const { add, sub, mul, dot, cross, len, unit, mean } = Geo.vec;
  const INK = '#131816', WOOD = '#f0dfc1', FILL = '#d3ad68';

  // ---------- Projection ----------
  function camera(azimuth, elevation) {
    const a = (azimuth * Math.PI) / 180, e = (elevation * Math.PI) / 180;
    const eye = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; // towards the viewer
    const right = unit(cross([0, 1, 0], eye));
    return { eye, right, up: cross(eye, right) };
  }
  function facing(normal) { // look straight at a flat board
    const right = unit(cross(Math.abs(normal[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], normal));
    return { eye: normal, right, up: cross(normal, right) };
  }
  const flat = (cam, p) => [dot(p, cam.right), -dot(p, cam.up)];
  const spinTo = (from, to) => { // rotation that carries one direction onto another
    const c = dot(from, to);
    if (c > 1 - 1e-9) return (p) => p;
    const k = c < -1 + 1e-9 ? unit(cross(from, Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])) : unit(cross(from, to));
    return (p) => Geo.turnAbout(p, [0, 0, 0], k, Math.acos(Math.max(-1, Math.min(1, c))));
  };

  // Collects shapes in mm, then scales them into a fixed picture.
  function sketch(w, h, pad = 14) {
    const items = [], pts = [];
    const api = {
      poly(p, style) { items.push({ p, style }); pts.push(...p); return api; },
      line(p, style) { items.push({ p, style, open: true }); pts.push(...p); return api; },
      mark(p, html) { items.push({ p: [p], html }); return api; },
      reach(p) { pts.push(...p); return api; },
      svg(label) {
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
        const at = (p) => [(p[0] - (x0 + x1) / 2) * k + w / 2, (p[1] - (y0 + y1) / 2) * k + h / 2];
        const body = items.map((i) => {
          const q = i.p.map(at);
          if (i.html) return i.html(q[0]);
          return `<path d="M${q.map((a) => `${a[0].toFixed(1)} ${a[1].toFixed(1)}`).join('L')}${i.open ? '' : 'Z'}" ${i.style}/>`;
        }).join('');
        return `<svg viewBox="0 0 ${w} ${h}" direction="ltr" role="img" aria-label="${label}">${body}</svg>`;
      },
    };
    return api;
  }
  const stroke = (fill, width = 2) => `fill="${fill}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round"`;
  const badge = (text, color) => (p) =>
    `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="14" fill="${color}"/><text x="${p[0].toFixed(1)}" y="${(p[1] + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="600" fill="#fff">${text}</text>`;
  const digit = (text) => (p) =>
    `<text x="${p[0].toFixed(1)}" y="${(p[1] + 7).toFixed(1)}" text-anchor="middle" font-size="20" font-weight="600" fill="${INK}">${text}</text>`;

  // ---------- Making one piece ----------
  const tiltsDiffer = (s, plan) => plan.opts.method === 'bevel' && new Set(s.boards.flatMap((b) => b.type.edges.map((e) => e.tilt.toFixed(1)))).size > 1;
  function makeDrawings(s, plan) {
    const square = plan.opts.method === 'square';
    const piece = plan.pieces[s.pieces[0]];
    const skin = square ? piece.cavity : piece.outer; // the side on which the boards touch when flat
    const tree = Geo.netTree(skin), lid = tree[tree.length - 1].face;

    // Flat net. Bevelled boards lie outside up; square-cut ones lie inside up.
    const net = Geo.unfold(skin, tree, () => 1);
    const cam = facing(square ? mul(net[0].normal, -1) : net[0].normal);
    const a = sketch(430, 400, 6);
    net.forEach((f) => a.poly(f.points.map((p) => flat(cam, p)), stroke(f.face === lid ? '#fff' : WOOD)));
    net.forEach((f) => {
      if (!f.edge) return;
      const [p, q] = f.edge, along = unit(sub(q, p)), over = cross(net[0].normal, along), L = len(sub(q, p));
      [0.27, 0.73].forEach((t) => {
        const m = add(p, mul(along, L * t)), u = mul(along, L * 0.045), v = mul(over, L * 0.11);
        a.poly([add(add(m, u), v), add(sub(m, u), v), sub(sub(m, u), v), sub(add(m, u), v)].map((x) => flat(cam, x)), 'fill="#8fb8c4" stroke="#1b6c80" stroke-width="1"');
      });
    });
    net.forEach((f) => a.mark(flat(cam, mean(f.points)), digit(s.faceTypes[f.face])));
    // A bevelled board fits only one way round, so show the tilt of every edge that differs.
    if (tiltsDiffer(s, plan)) net.forEach((f) => {
      const own = skin.faces[f.face], c = mean(f.points);
      f.points.forEach((p, i) => {
        const q = own.points[(i + 1) % own.points.length], o = own.points[i];
        const other = skin.faces.find((x) => x !== own && [o, q].every((v) => x.points.some((y) => len(sub(v, y)) < 1e-3)));
        const tilt = (Math.acos(dot(own.normal, other.normal)) * 90) / Math.PI;
        const m = mul(add(p, f.points[(i + 1) % f.points.length]), 0.5), along = unit(sub(f.points[(i + 1) % f.points.length], p));
        const inward = flat(cam, cross(f.normal, along)); // towards the middle of the board, in the picture
        a.mark(flat(cam, m), (z) => `<text x="${(z[0] + inward[0] * 17).toFixed(1)}" y="${(z[1] + inward[1] * 14 + 5).toFixed(1)}" text-anchor="middle" font-size="14" fill="#8c2a1c">${Math.round(tilt)}°</text>`);
      });
    });

    // Half folded, standing on its first board.
    const half = Geo.unfold(skin, tree, (i) => (i === lid ? 0.75 : 0.5));
    const down = spinTo(half[0].normal, [0, -1, 0]);
    const c2 = camera(25, 38), b = sketch(340, 250);
    half.map((f) => ({ ...f, points: f.points.map(down), normal: down(f.normal) }))
      .sort((m, n) => dot(mean(m.points), c2.eye) - dot(mean(n.points), c2.eye))
      .forEach((f) => b.poly(f.points.map((p) => flat(c2, p)), stroke(dot(f.normal, c2.eye) > 0 ? '#fff' : WOOD)));

    // Everything closed but the lid, opening upwards, hinge at the back.
    const ajar = Geo.unfold(skin, tree, (i) => (i === lid ? 0.8 : 0));
    const up = spinTo(skin.faces[lid].normal, [0, 1, 0]);
    const hinge = sub(mean(tree[tree.length - 1].edge), mean(skin.faces[lid].points));
    const back = up(hinge), c3 = camera((Math.atan2(-back[0], -back[2]) * 180) / Math.PI + 18, 32);
    const c = sketch(340, 250);
    const put = (f) => f.points.map((p) => flat(c3, up(p)));
    const lidFace = ajar.find((f) => f.face === lid);
    c.poly(put(lidFace), stroke(WOOD));
    ajar.filter((f) => f !== lidFace && dot(up(f.normal), c3.eye) > 1e-6).forEach((f) => c.poly(put(f), stroke('#fff')));
    const rim = skin.faces[lid], mid = mean(rim.points);
    c.poly(put(rim), stroke(WOOD));
    c.poly(rim.points.map((p) => flat(c3, up(add(mid, mul(sub(p, mid), 0.78))))), `fill="${FILL}" stroke="${INK}" stroke-width="1.5"`);
    c.mark(flat(c3, up(mid)), (p) => `<path d="M${p[0]} ${p[1] - 62}v44m-9 -10l9 11l9 -11" fill="none" stroke="#1b6c80" stroke-width="4"/>`);

    // Finished piece, on its largest board.
    const done = piece.outer, sit = spinTo(done.faces[tree[0].face].normal, [0, -1, 0]), c4 = camera(28, 24), d = sketch(340, 250, 34);
    done.faces.filter((f) => dot(sit(f.normal), c4.eye) > 1e-6).forEach((f) => d.poly(f.points.map((p) => flat(c4, sit(p))), stroke(WOOD, 2.5)));
    d.mark(flat(c4, sit(mean(done.vertices))), badge(s.letter, s.color));

    return {
      net: a.svg(`פריסה שטוחה של צורה ${s.letter}`), fold: b.svg(`קיפול צורה ${s.letter}`),
      fill: c.svg(`מילוי צורה ${s.letter}`), done: d.svg(`צורה ${s.letter} גמורה`),
    };
  }

  function boardIcon(type) {
    // Longest edge down, as in the cutting drawings.
    const i = type.sides.indexOf(Math.max(...type.sides)), p = type.cut[i], q = type.cut[(i + 1) % type.cut.length];
    const t = Math.atan2(q[1] - p[1], q[0] - p[0]), g = sketch(96, 76, 5);
    const pts = type.cut.map(([x, y]) => [x * Math.cos(t) + y * Math.sin(t), x * Math.sin(t) - y * Math.cos(t)]);
    g.poly(pts, stroke(WOOD));
    g.mark(mean(pts.map((v) => [v[0], v[1], 0])).slice(0, 2), digit(type.number));
    return g.svg(`פלטה מסוג ${type.number}`);
  }

  // ---------- Putting the pyramid together ----------
  function buildDrawing(plan, order, k) {
    const cam = camera(27, 24), lift = k === 0 ? 0 : plan.opts.edge * 0.5;
    const shown = order.slice(0, k + 1).map((o, i) => {
      const s = plan.pieces[o.piece].outer, move = i === k ? mul(o.pull, lift) : [0, 0, 0];
      return { piece: plan.pieces[o.piece], now: i === k, s, planes: s.planes, dirs: Geo.edgeDirs(s), vertices: s.vertices.map((v) => add(v, move)), move };
    });
    // Back to front: a piece that would hit another on its way to the eye is behind it.
    const rest = [...shown], sorted = [];
    while (rest.length) {
      let i = rest.findIndex((x) => !rest.some((y) => y !== x && Geo.sweepHits(y, x, cam.eye)));
      if (i < 0) i = 0;
      sorted.push(rest.splice(i, 1)[0]);
    }
    const g = sketch(340, 300, 16), whole = [];
    plan.pieces.forEach(({ outer: s }) => s.vertices.forEach((v) => whole.push(flat(cam, v))));
    g.reach(whole).reach([flat(cam, [0, plan.opts.edge * 1.05, 0])]);
    sorted.forEach((x) => {
      const color = plan.shapes[x.piece.shape].color;
      x.s.faces.filter((f) => dot(f.normal, cam.eye) > 1e-6).forEach((f) =>
        g.poly(f.points.map((p) => flat(cam, add(p, x.move))), x.now ? `fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"` : stroke('#fff', 1.5)));
    });
    const me = shown[k];
    if (lift) {
      me.s.faces.filter((f) => dot(f.normal, cam.eye) > 1e-6).forEach((f) =>
        g.poly(f.points.map((p) => flat(cam, p)), `fill="none" stroke="${plan.shapes[me.piece.shape].color}" stroke-width="1.5" stroke-dasharray="5 4"`));
      const c = mean(me.s.vertices), low = Math.min(...me.s.vertices.map((v) => v[1])), top = add([c[0], low, c[2]], me.move);
      // pull points out of the model. Project the reverse motion and
      // rotate the local downward arrow in SVG coordinates (y down).
      const [dx, dy] = flat(cam, mul(me.move, -1));
      const angle = Math.atan2(-dx, dy) * 180 / Math.PI;
      const arrow = 'M0 8v34m-9 -10l9 11l9 -11';
      g.mark(flat(cam, top), ([x, y]) =>
        `<g class="insertion" transform="translate(${x} ${y}) rotate(${angle.toFixed(3)})"><path d="${arrow}" fill="none" stroke="#fff" stroke-width="8"/><path d="${arrow}" fill="none" stroke="${INK}" stroke-width="3.5"/></g>`);
    }
    g.mark(flat(cam, add(mean(me.s.vertices), me.move)), (p) =>
      `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="15" fill="#fff" stroke="${INK}" stroke-width="1.5"/><text x="${p[0].toFixed(1)}" y="${(p[1] + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="600" fill="${INK}">${me.piece.label}</text>`);
    return g.svg(`הרכבה, חלק ${me.piece.label}`);
  }

  // ---------- Tools, drawn once ----------
  const T = (d) => `<svg viewBox="0 0 64 64" aria-hidden="true" fill="#fff" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${d}</svg>`;
  const TOOLS = {
    caliper: [T('<path d="M6 20h52v8H6zM10 28v22l8-10V28zM30 28v12l8 10V28z"/><path d="M44 20v4M50 20v4" fill="none"/>'), 'קליבר'],
    tape: [T('<circle cx="30" cy="30" r="22"/><circle cx="30" cy="30" r="10"/><path d="M30 52h28v-8H47"/>'), 'סרט הדבקה לנגרים'],
    glue: [T('<path d="M28 6h8l3 14H25zM20 20h24l3 8v30H17V28z"/><path d="M17 36h30M17 48h30" fill="none"/>'), 'דבק נגרים'],
    paper: [T('<path d="M8 22l36-10 12 30-36 10z"/><path d="M18 28h.1M28 24h.1M38 22h.1M22 36h.1M32 33h.1M42 30h.1M26 44h.1M36 41h.1M46 38h.1" fill="none"/>'), 'נייר שיוף'],
    putty: [T('<path d="M26 6h12v26H26zM16 32h32l-6 24H22z"/>'), 'מרק עץ ושפכטל'],
    scale: [T('<path d="M10 44h44v12H10zM14 36h36l4 8H10z"/><path d="M26 50h12" fill="none"/><path d="M18 14h28l-4 16H22z"/>'), 'משקל מטבח'],
  };

  const FILL_STEP = {
    sand: (w) => `מעמידים בקערה כדי שהפתח יפנה למעלה. מוסיפים חול ודבק בשכבות דקות ומייבשים כל שכבה. היעד אחרי ייבוש הוא ${w} מילוי.`,
    sawdust: (w) => `מעמידים בקערה כדי שהפתח יפנה למעלה. מוסיפים נסורת ודבק בשכבות דקות ומייבשים כל שכבה. היעד אחרי ייבוש הוא ${w} מילוי.`,
    xps: (w, v) => `חותכים קלקר קשיח לפי החלל, ${v} לחלק, ומדביקים בפנים בדבק שמתאים לקלקר.`,
    pu: () => 'מרססים מעט קצף, נותנים לו להתפשט עד הסוף ולהתייבש, וחותכים את העודף. רק אז סוגרים.',
  };

  window.renderGuide = function (el, plan, order, cfg, t) {
    if (plan.tooThick.length) { el.innerHTML = '<h1>מדריך בנייה</h1><p>החלל קטן מדי לחלוקה הזאת או נעלם. צריך לשנות את העובי או את הגודל בהגדרות.</p>'; return; }
    const square = cfg.method === 'square', filled = cfg.fill > 0 && cfg.filler !== 'none';
    const tools = ['caliper', 'tape', 'glue', 'paper', ...(square ? ['putty'] : []), ...(filled ? ['scale'] : [])];
    const times = (n) => (n === 1 ? 'פעם אחת' : `${n} פעמים`);
    const panel = (n, picture, text, wide) => `<li class="panel${wide ? ' wide' : ''}"><b class="big">${n}</b>${picture}<p>${text}</p></li>`;

    const making = plan.shapes.map((s) => {
      const d = makeDrawings(s, plan), steps = [];
      steps.push([`<div class="kit">${s.boards.map((b) => `<span>${boardIcon(b.type)}<b>${b.count}×</b></span>`).join('')}</div>`, `אוספים את הפלטות לחלק אחד. המספר הוא סוג הפלטה מלשונית החיתוך.`]);
      steps.push([d.net, square
        ? 'מניחים את הפלטות צמודות, כשהצד הפנימי למעלה, ומחברים בסרט הדבקה. הלבנה היא המכסה.'
        : 'מניחים את הפלטות צמודות, כשהצד החיצוני למעלה, ומחברים בסרט הדבקה. הלבנה היא המכסה.' + (tiltsDiffer(s, plan) ? ' המספרים האדומים הם הטיית הקצה: מסובבים כל פלטה עד שהם מתאימים.' : '')]);
      steps.push([d.fold, square
        ? 'מקפלים פנימה לפי הזוויות בתוכנית. מחזקים את התפרים מבפנים לפני המילוי ובודקים את החיבור. משאירים את המכסה פתוח עד לייבוש.'
        : 'הופכים, מורחים דבק בחריצים ומקפלים פנימה. משאירים את המכסה פתוח עד שהדבק מתייבש.']);
      if (filled) steps.push([d.fill, FILL_STEP[cfg.filler](t.weight(s.fillWeight), t.volume(s.cavityVolume * cfg.fill / 100))]);
      steps.push([d.done, square
        ? `מחברים ומחזקים את המכסה, משלימים את הפינות במרק עץ (כ־${t.volume(s.cornerVolume)}, ${t.weight(s.puttyWeight)} לאחר ייבוש) ומשייפים לפי המעטפת. מסמנים ${s.letter}.`
        : `מדביקים את המכסה, מסירים את הסרט ומשייפים בעדינות. מסמנים ${s.letter}.`]);
      return `<section class="make"><header>${t.chip(s, s.letter)}<h3>${s.name}</h3><b class="repeat">לבנות ${times(s.pieces.length)}</b></header>
        <ol class="panels">${steps.map((x, i) => panel(i + 1, x[0], x[1], i === 1)).join('')}</ol></section>`;
    }).join('');

    el.innerHTML = `
      <div class="cover"><div><h1><span class="num">TÄNGRAM</span></h1><p>מדריך בנייה לפירמידה עם צלע נומינלית של ${t.num(cfg.edge, cfg.edge % 1 ? 1 : 0)} ס"מ, ${cfg.model} חלקים. במודל הסגור צלע הבסיס היא ${t.num(plan.totals.baseEdge, 1)} מ״מ והגובה ${t.num(plan.totals.height, 1)} מ״מ.</p>
        <p class="noprint"><button class="btn" data-go="cut">לשרטוטי החיתוך</button> <button class="btn" data-go="build">להדמיה בתלת-ממד</button></p></div>
        ${buildDrawing(plan, order, order.length - 1)}</div>
      <section><h2>מה צריך</h2><ul class="tools">${tools.map((k) => `<li>${TOOLS[k][0]}<span>${TOOLS[k][1]}</span></li>`).join('')}</ul></section>
      <section><h2>הפלטות</h2><div class="kit all">${plan.boards.map((b) => `<span>${boardIcon(b)}<b>${b.count}×</b></span>`).join('')}</div>
        <p class="muted">סך הכול ${plan.totals.boards} פלטות. סופרים לפני שמתחילים להדביק.</p>
        <p>בחיתוך ישר המגע בין הלוחות הוא לאורך קו בלבד. רוחב הפתח החיצוני נע בין ${t.num(plan.totals.minOpening, 2)} ל־${t.num(plan.totals.maxOpening, 2)} מ״מ. בדקו חיבור מחוזק לדוגמה לפני חיתוך הסדרה. מרק מעצב את הפינה ואינו תחליף לחיזוק.</p>
        <p>לכל הערכה נדרשים כ־${t.volume(plan.totals.corner)} מרק בנפח סופי, במשקל יבש משוער של ${t.weight(plan.totals.puttyWeight)} לפי ${t.num(cfg.putty, 3)} גרם לסמ״ק. התאימו את כמות המילוי לחיזוקים שתופסים נפח בחלל.</p></section>
      <section><h2>בונים את החלקים</h2>${making}</section>
      <section class="solve"><h2>מרכיבים את הפירמידה</h2><p class="muted">החצים מראים את כיוון ההכנסה. האיורים מציגים מיקום מתוכנן, ללא חישוב שקיעה ויציבות.</p>
        <ol class="panels">${order.map((o, k) => panel(k + 1, buildDrawing(plan, order, k), `${plan.pieces[o.piece].label}, ${plan.shapes[plan.pieces[o.piece].shape].name}. ${t.restsOn(k)}. מכניסים ${t.direction(o)}.`)).join('')}</ol></section>`;
    el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => t.go(b.dataset.go); });
  };
})();
