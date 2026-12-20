(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { dot, mean } = Geo.vec;

  const COLORS = ['#1b6c80', '#b57b1c', '#2f70bb', '#5d8a4a', '#94577c'];
  const SAW_LIMIT = 45; // degrees; the usual limit of a circular or table saw
  // Always square cuts: there is no bevel saw. The engine can still do 'bevel' if that changes.
  const DEFAULTS = { model: 6, edge: 36, thickness: 6, gap: 0.6, method: 'square', filler: 'sand', fill: 45, density: 1.6, wood: 0.68, putty: 1, sheet: 60 };
  const LIMITS = { edge: [24, 60], thickness: [2, 18], gap: [0, 3], fill: [0, 100], density: [0, 3], wood: [0.3, 1.2], putty: [0, Infinity], sheet: [30, 250] };
  const MODEL_TEXT = {
    5: 'התחלה קלה. תמניון אחד וארבע פינות',
    6: 'החלוקה המקורית. שלוש צורות, זוג מכל אחת',
    8: 'שתי צורות בלבד, בנפח שווה לפני המרווח',
    9: 'ארבע צורות בגדלים שונים מאוד',
    15: 'הרבה חלקים קטנים. כל הפלטות משולשים שווי-צלעות',
  };
  const FILLERS = {
    sand: ['חול ודבק נגרים', 1.6, 45, 'כבד ויציב. יוצקים בשכבות דקות ומייבשים לפני שסוגרים, כי הדבק לא מתייבש בתוך חלק אטום.'],
    sawdust: ['נסורת ודבק נגרים', 0.6, 100, 'יוצקים בשכבות דקות ומייבשים לפני שסוגרים את הפלטה האחרונה.'],
    xps: ['קלקר קשיח (XPS)', 0.035, 100, 'קל מאוד. חותכים לפי החלל הפנימי ומדביקים בדבק שמתאים לקלקר.'],
    pu: ['קצף פוליאוריטן', 0.04, 100, 'הקצף מתפשט ועלול לפתוח חיבורים. ממלאים מעט ומשאירים פתח יציאה.'],
    none: ['בלי מילוי', 0, 0, 'החלל נשאר ריק. המשקל עדיין כולל את מרק הפינות.'],
  };

  // ---------- Text helpers ----------
  const f = (x, d) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const num = (x, d = 0) => `<span class="num">${f(x, d)}</span>`;
  const deg = (x, d = 0) => `<span class="num">${f(x, d)}°</span>`;
  const mm = (x) => `${num(x, 1)} מ"מ`;
  const weight = (g) => (Math.round(g) >= 1000 ? `${num(g / 1000, 2)} ק"ג` : `${num(g)} גרם`);
  const volume = (c) => (c >= 1000 ? `${num(c / 1000, 2)} ליטר` : `${num(c)} סמ"ק`);
  const ways = (n) => (n === 1 ? 'פתרון אחד' : `${n} פתרונות`);
  const pieceCount = (n) => (n === 1 ? 'חלק אחד' : `${n} חלקים`);

  function shapeName(s, plan) {
    const n = s.nominal;
    if (n.faces.length === 8) return 'תמניון';
    if (n.faces.length === 6) return 'ארבעון בלי שתי פינות';
    if (n.faces.length === 5) return 'פירמידה על בסיס מעוין';
    const regular = (x) => x.faces.length === 4 && x.faces.every((q) => Math.abs(q.area - x.faces[0].area) < 1);
    if (!regular(n)) return 'רבע תמניון';
    const tets = plan.shapes.filter((x) => regular(x.nominal));
    if (tets.length < 2) return 'ארבעון';
    return n.volume === Math.max(...tets.map((x) => x.nominal.volume)) ? 'ארבעון גדול' : 'ארבעון קטן';
  }
  function boardName(b) {
    if (b.cut.length === 3) {
      const s = b.sides;
      return Math.max(...s) - Math.min(...s) < 0.05 ? 'משולש שווה-צלעות' : 'משולש ישר-זווית';
    }
    if (b.cut.length === 4) return Math.max(...b.sides) - Math.min(...b.sides) < 2 ? 'מעוין' : 'טרפז';
    return `מצולע עם ${b.cut.length} צלעות`;
  }

  // TODO(human): what is too heavy for the people who will use the puzzle?
  // Gets the weight of one piece in grams. Return a short Hebrew sentence to show
  // as a warning above the plan, or null when the weight is fine.
  function weightWarning(grams) {
    return null;
  }

  // ---------- State ----------
  let cfg = load();
  let plan, order;
  let tab = savedTab(), shape = 0, step = 0, stepT = 1, playing = false, timer = null;
  const look = { paint: true, xray: false, bare: false, only: false, explode: 0.35 };

  function clean(c) {
    const out = { ...DEFAULTS };
    if (Geo.MODELS.some((m) => m.id === +c.model)) out.model = +c.model;
    if (Object.hasOwn(FILLERS, c.filler)) {
      out.filler = c.filler;
      [, out.density, out.fill] = FILLERS[c.filler];
    }
    Object.entries(LIMITS).forEach(([k, [lo, hi]]) => {
      const v = parseFloat(c[k]);
      if (Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
    });
    if (out.filler === 'none') out.fill = out.density = 0;
    return out;
  }
  function savedTab() { const t = new URLSearchParams(location.hash.slice(1)).get('tab'); return ['plan', 'cut', 'guide', 'build', 'activities', 'concept'].includes(t) ? t : 'plan'; }
  function load() { return clean(Object.fromEntries(new URLSearchParams(location.hash.slice(1)))); }
  function save() { history.replaceState(null, '', '#' + new URLSearchParams({ ...cfg, tab })); }

  function compute() {
    plan = Geo.plan({
      model: cfg.model, edge: cfg.edge * 10, thickness: cfg.thickness, gap: cfg.gap, method: cfg.method,
      woodDensity: cfg.wood, puttyDensity: cfg.putty, fillDensity: cfg.density, fill: cfg.fill / 100,
    });
    plan.shapes.forEach((s) => { s.name = shapeName(s, plan); s.color = COLORS[s.index]; });
    order = Geo.assemblyOrder(plan.solids);
    if (shape >= plan.shapes.length) shape = 0;
    if (step >= order.length) step = 0;
  }

  // ---------- Settings ----------
  $('models').innerHTML = Geo.MODELS.map((m) =>
    `<label><input type="radio" name="model" value="${m.id}"><b class="num">${m.id}</b><span><span>${MODEL_TEXT[m.id]}</span><span class="small muted">${ways(m.ways)}</span></span></label>`).join('');
  $('filler').innerHTML = Object.entries(FILLERS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');

  function fillForm() {
    document.querySelector(`[name=model][value="${cfg.model}"]`).checked = true;
    ['edge', 'thickness', 'gap', 'fill', 'density', 'wood', 'putty', 'filler'].forEach((k) => { if (document.activeElement !== $(k) || k === 'filler') $(k).value = cfg[k]; });
    $('fill').disabled = $('density').disabled = cfg.filler === 'none';
    $('edge-range').value = cfg.edge;
    $('h-filler').textContent = FILLERS[cfg.filler][3];
  }
  function change(patch) { cfg = clean({ ...cfg, ...patch }); render(); }

  $('form').addEventListener('input', (e) => {
    const t = e.target;
    if (t.name === 'model') { shape = 0; step = 0; stop(); change({ model: t.value }); view && view.home(); }
    else if (t.id === 'edge-range') { $('edge').value = t.value; change({ edge: t.value }); }
    else if (t.id === 'filler') change({ filler: t.value, density: FILLERS[t.value][1], fill: FILLERS[t.value][2] });
    else if (t.type === 'number') {
      const [lo, hi] = LIMITS[t.id], v = parseFloat(t.value);
      if (v >= lo && v <= hi) change({ [t.id]: v }); // a half-typed number waits for `change`
    }
  });
  $('form').addEventListener('change', (e) => {
    if (e.target.type !== 'number') return;
    change({ [e.target.id]: e.target.value === '' ? cfg[e.target.id] : e.target.value });
    e.target.value = cfg[e.target.id];
    if (e.target.id === 'edge' && view) view.home();
  });
  $('edge-range').addEventListener('change', () => view && view.home());
  $('reset').addEventListener('click', () => { cfg = { ...DEFAULTS }; shape = 0; step = 0; render(); view && view.home(); });

  // ---------- Head ----------
  function renderHead() {
    const model = Geo.MODELS.find((m) => m.id === cfg.model), bad = plan.tooThick.length > 0;
    $('title').innerHTML = `פירמידה של ${cfg.model} חלקים · צלע נומינלית ${num(cfg.edge, cfg.edge % 1 ? 1 : 0)} ס"מ`;
    $('subtitle').innerHTML = `${plan.shapes.length} צורות שונות, ${ways(model.ways)}. פלטה ${num(cfg.thickness, 1)} מ"מ, מרווח ${num(cfg.gap, 1)} מ"מ, חיתוך ישר.`;
    const notes = [];
    if (bad) notes.push([`הפלטה עבה מדי לצורה ${plan.tooThick.join(', ')}: החלל הפנימי קטן מדי (פחות מ־1 מ״מ³) או נעלם. צריך פלטה דקה יותר או פירמידה גדולה יותר.`]);
    else {
      const t = plan.totals;
      if (t.shortest < 40) notes.push([`הצלע הפנימית הקצרה ביותר היא ${mm(t.shortest)}. קשה להחזיק פלטה כזאת בבטחה ליד מסור.`]);
      if (cfg.gap < 0.2) notes.push(['כמעט בלי מרווח. גם סטייה קטנה בחיתוך או שכבת לכה ימנעו מהחלקים להיכנס.']);
      plan.shapes.forEach((s) => { const w = weightWarning(s.weight); if (w) notes.push([`צורה ${s.letter}: ${w}`]); });
    }
    $('notes').innerHTML = notes.map(([t]) => `<div class="note"><span>${t}</span></div>`).join('');
    $('kpis').hidden = bad;
    if ($('bare')) $('bare').disabled = bad;
    if (bad) return;
    const t = plan.totals;
    $('subtitle').innerHTML += ` במודל הסגור צלע הבסיס היא ${mm(t.baseEdge)}. הגובה לפני הפחתת המרווח הוא ${mm(t.nominalHeight)}.`;
    $('kpis').innerHTML = [
      ['גובה במודל הסגור', f(t.height, 1), 'מ״מ'],
      ['פלטות לחיתוך', f(t.boards, 0), `ב-${plan.boards.length} סוגים`],
      ['שטח עץ נטו', f(t.boardArea / 10000, 2), 'מ"ר'],
      ['חומר מילוי', f(t.fillWeight / 1000, 2), 'ק"ג'],
      ['משקל כולל, הערכה', f(t.weight / 1000, 2), 'ק"ג'],
    ].map(([k, v, u]) => `<div><dt>${k}</dt><dd><span class="num">${v}</span> <small>${u}</small></dd></div>`).join('');
  }

  // ---------- Side panel ----------
  // Angles between glued boards; each edge is shared by two boards.
  function joints(s) {
    const n = new Map();
    s.boards.forEach((b) => b.type.edges.forEach((e) => { const k = e.dihedral.toFixed(1); n.set(k, (n.get(k) || 0) + b.count / 2); }));
    return [...n].sort((a, b) => b[1] - a[1]);
  }
  const jointText = (a, n) => `<span class="num">${a}°</span> ב${n === 1 ? 'חיבור אחד' : `-${n} חיבורים`}`;
  const boardsText = (n, type) => `${n === 1 ? 'פלטה אחת' : `${n} פלטות`} מסוג ${type}`;
  const chip = (s, text) => `<span class="chip" style="background:${s.color}">${text}</span>`;

  function renderShapes() {
    const s = plan.shapes[shape], bad = plan.tooThick.length > 0;
    $('side').innerHTML = `<h2>צורות</h2>` + plan.shapes.map((x) =>
      `<button class="shape" data-shape="${x.index}" aria-pressed="${x.index === shape}">${chip(x, x.letter)}<span>${x.name}<br><span class="small muted">${pieceCount(x.pieces.length)}</span></span><span>${bad ? '–' : weight(x.weight)}</span></button>`).join('') +
      (bad ? '' : `<dl class="facts">
        <dt>פלטות לחלק אחד</dt><dd>${s.boards.map((b) => boardsText(b.count, b.type.number)).join('<br>')}</dd>
        <dt>זוויות בין הפלטות</dt><dd>${joints(s).map(([a, n]) => jointText(a, n)).join('<br>')}</dd>
        <dt>נפח החלל הפנימי</dt><dd>${volume(s.cavityVolume)}</dd>
        <dt>מילוי לחלק אחד</dt><dd>${weight(s.fillWeight)}</dd>
        ${cfg.method === 'square' ? `<dt>מרק יבש לחלק</dt><dd>${volume(s.cornerVolume)} · ${weight(s.puttyWeight)}</dd>` : ''}
        <dt>עץ לחלק</dt><dd>${weight(s.woodWeight)}</dd>
        <dt>משקל חלק אחד, הערכה</dt><dd>${weight(s.weight)}</dd>
      </dl><div><button class="btn" id="to-cut">לשרטוטי החיתוך</button></div>`);
    $('side').querySelectorAll('[data-shape]').forEach((b) => { b.onclick = () => { shape = +b.dataset.shape; renderShapes(); $('side').querySelector(`[data-shape="${shape}"]`).focus(); paint(); }; });
    if ($('to-cut')) $('to-cut').onclick = () => go('cut');
  }

  // Identify neighbours in the nominal tiling. A nonzero gap leaves the actual pieces apart.
  function restsOn(k) {
    const me = plan.solids[order[k].piece], under = new Set();
    let table = false;
    me.faces.forEach((face) => {
      if (face.normal[1] > -0.01) return;
      if (face.normal[1] < -0.999 && Math.abs(face.points[0][1]) < 0.01) { table = true; return; }
      const c = mean(face.points);
      face.points.forEach((p, i) => {
        const q = face.points[(i + 1) % face.points.length];
        const probe = c.map((x, j) => (x + p[j] + q[j]) / 3 + face.normal[j] * 0.5);
        order.slice(0, k).forEach((o) => { if (plan.solids[o.piece].planes.every((pl) => dot(pl.n, probe) < pl.c)) under.add(plan.pieces[o.piece].label); });
      });
    });
    if (table) return under.size ? `בבסיס, ליד ${[...under].join(', ')}` : 'בבסיס';
    return `מעל ${[...under].join(', ')}`;
  }

  function direction(o) {
    const angle = Math.acos(Math.min(1, o.pull[1])) * 180 / Math.PI;
    return angle < 0.01 ? 'אנכית מלמעלה' : `באלכסון, ${deg(angle, 1)} מהאנך`;
  }

  function renderSteps() {
    $('side').innerHTML = `<h2>סדר הרכבה</h2><p class="small muted">כל חלק נע בקו ישר לפי הכיוון המצוין. ההדמיה מציגה מרווחים מתוכננים. היא אינה מדמה שקיעה, חיכוך או יציבות.</p><ol class="steps">` + order.map((o, k) => {
      const p = plan.pieces[o.piece], s = plan.shapes[p.shape];
      return `<li><button data-step="${k}" class="${k > step ? 'later' : ''}" ${k === step ? 'aria-current="step"' : ''}>${chip(s, p.label)}<span>${s.name}<br><span class="small muted">${restsOn(k)} · ${direction(o)}</span></span></button></li>`;
    }).join('') + '</ol>';
    $('side').querySelectorAll('[data-step]').forEach((b) => { b.onclick = () => { stop(); enter(+b.dataset.step); $('side').querySelector(`[data-step="${step}"]`).focus(); }; });
    $('step-label').textContent = `חלק ${step + 1} מתוך ${order.length}`;
    $('prev').disabled = step === 0; $('next').disabled = step === order.length - 1;
  }

  function drawGuide() { window.renderGuide($('guide'), plan, order, cfg, { num, weight, volume, chip, restsOn, direction, go }); }

  // ---------- Assembly playback ----------
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function enter(k) {
    step = k; renderSteps();
    const cur = $('side').querySelector('[aria-current]');
    if (innerWidth > 900 && cur) $('side').scrollTop = Math.max(0, cur.offsetTop - $('side').offsetTop - 160);
    cancelAnimationFrame(timer); clearTimeout(timer);
    if (still.matches) { stepT = 1; paint(); if (playing) timer = setTimeout(advance, 1200); return; }
    const t0 = performance.now();
    (function tick(now) {
      stepT = Math.min(1, Math.max(0, (now - t0) / 900)); paint();
      if (stepT < 1) timer = requestAnimationFrame(tick);
      else if (playing) timer = setTimeout(advance, 600);
    })(t0);
  }
  function advance() { if (step < order.length - 1) enter(step + 1); else stop(); }
  function stop() { playing = false; cancelAnimationFrame(timer); clearTimeout(timer); stepT = 1; $('play').textContent = 'הפעלה'; }
  $('play').onclick = () => {
    if (playing) { stop(); paint(); return; }
    playing = true; $('play').textContent = 'עצירה';
    enter(step === order.length - 1 ? 0 : step);
  };
  $('next').onclick = () => { stop(); if (step < order.length - 1) enter(step + 1); };
  $('prev').onclick = () => { stop(); if (step > 0) enter(step - 1); };

  // ---------- Cutting ----------
  const pathOf = (pts) => 'M' + pts.map((p) => `${p[0].toFixed(3)} ${p[1].toFixed(3)}`).join('L') + 'Z';
  const bounds = (pts) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  // Board seen from its outer side, longest edge down. y flips because SVG grows downwards.
  function upright(b) {
    const i = b.sides.indexOf(Math.max(...b.sides)), n = b.cut.length;
    const p = b.cut[i], q = b.cut[(i + 1) % n], a = -Math.atan2(q[1] - p[1], q[0] - p[0]);
    const turn = (pts) => pts.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), -(x * Math.sin(a) + y * Math.cos(a))]);
    return { cut: turn(b.cut), inner: turn(b.inner) };
  }

  function cutHeight(b) {
    // upright() places the longest edge horizontally, including the hypotenuse.
    const [, y0, , y1] = bounds(upright(b).cut);
    return y1 - y0;
  }

  function drawing(b) {
    const { cut, inner } = upright(b), [x0, y0, x1, y1] = bounds(cut);
    const W = 330, H = 230, k = Math.min((W - 130) / (x1 - x0), (H - 84) / (y1 - y0));
    const fit = (p) => [(p[0] - (x0 + x1) / 2) * k + W / 2, (p[1] - (y0 + y1) / 2) * k + H / 2 - 2];
    const C = cut.map(fit), I = inner.map(fit), bevel = cfg.method === 'bevel';
    const mid = [C.reduce((s, p) => s + p[0], 0) / C.length, C.reduce((s, p) => s + p[1], 0) / C.length];
    const labels = C.map((p, i) => {
      const q = C[(i + 1) % C.length], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      let nx = (q[1] - p[1]) / L, ny = -(q[0] - p[0]) / L;
      if (nx * (m[0] - mid[0]) + ny * (m[1] - mid[1]) < 0) { nx = -nx; ny = -ny; }
      const flat = Math.abs(nx) < 0.3;
      // Two lines of text beside a slanted edge: step out far enough for the line that is nearer.
      const lean = flat ? 0 : ny < 0 ? (bevel ? 17 : 2) * -ny / Math.abs(nx) : (10 * ny) / Math.abs(nx);
      const x = m[0] + nx * 9 + Math.sign(nx) * lean, anchor = flat ? 'middle' : nx > 0 ? 'start' : 'end';
      const y = flat ? (ny > 0 ? m[1] + 18 : m[1] - (bevel ? 22 : 8)) : m[1] + ny * 9;
      const tilt = b.edges[i].tilt;
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="14" font-weight="600" fill="#131816">${f(b.sides[i], 1)}<tspan font-size="11" font-weight="400" dx="3">מ"מ</tspan></text>` +
        (bevel ? `<text x="${x.toFixed(1)}" y="${(y + 15).toFixed(1)}" text-anchor="${anchor}" font-size="12" fill="${tilt > SAW_LIMIT + 0.05 ? '#b3261e' : '#55605e'}">${f(tilt, 1)}°</text>` : '');
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" direction="ltr" role="img" aria-label="פלטה מסוג ${b.number}: ${b.sides.map((s) => f(s, 1)).join(', ')} מילימטר">
      <path d="${pathOf(C)}" fill="#f0dfc1" stroke="#131816" stroke-width="1.5" stroke-linejoin="round"/>
      ${bevel ? `<path d="${pathOf(I)}" fill="none" stroke="#7a5a2b" stroke-dasharray="4 3"/>` : ''}
      <text x="${mid[0].toFixed(1)}" y="${(mid[1] + 7).toFixed(1)}" text-anchor="middle" font-size="20" font-weight="600" fill="#5c431d">${b.number}</text>${labels}</svg>`;
  }

  const usesText = (b) => b.uses.map((u) => `${u.perPiece} בכל ${u.letter}`).join(', ');
  const SPACING = 4;
  function layout() { return Geo.nest(plan.boards, cfg.sheet * 10, SPACING); }

  function renderCut() {
    const box = $('cut');
    if (plan.tooThick.length) { box.innerHTML = '<p class="muted">החלל הפנימי קטן מדי להפקת מידות חיתוך.</p>'; $('templates').innerHTML = ''; return; }
    const bevel = cfg.method === 'bevel', t = plan.totals, L = layout();
    box.innerHTML = `
    <section><div class="cut-head"><div><h2>פלטות לחיתוך</h2>
      <p class="muted">${bevel ? `אורכים במ"מ, בצד החיצוני של הפלטה. מתחת לכל אורך: הטיית המסור מהאנך, כך ש-${deg(0)} הוא חיתוך ישר. הקו המקווקו הוא הצד הפנימי, הקטן יותר.` : `אורכים במ"מ. כל הקצוות נחתכים ישר, ב-${deg(90)} לפני הפלטה.`}</p></div></div>
      <div class="boards">${plan.boards.map((b) => `<article class="board"><header><h3>סוג ${b.number}, ${boardName(b)}</h3><b>${b.count === 1 ? 'יחידה אחת' : `${b.count} יחידות`}</b></header>${drawing(b)}
        <p>${usesText(b)}${b.mirrorOf ? `. <strong>תמונת מראה של סוג ${b.mirrorOf}</strong>, ואי אפשר להפוך אחת לשנייה` : ''}</p>
        <p>בס"מ: <span class="num">${b.sides.map((x) => f(x / 10, 2)).join(' / ')}</span></p>
        <p class="small muted">גובה לצלע הארוכה ${mm(cutHeight(b))}</p>
        <p class="small muted">זוויות הפינות: <span class="num">${b.corners.map((c) => f(c, 1) + '°').join(' / ')}</span></p></article>`).join('')}</div></section>

    <section class="keep"><div class="cut-head"><div><h2>פריסה על פלטה</h2>
      <p class="muted">${L.fits ? `כל ${t.boards} הפלטות נכנסות ב-${num(cfg.sheet)} על ${num(Math.ceil(L.height / 10))} ס"מ, עם ${SPACING} מ"מ לפחות ביניהן.` : `הפלטה צרה מדי. רוחב נדרש כולל שוליים הוא ${mm(Math.ceil(L.width * 10 - 1e-6) / 10)} לפחות.`}</p></div>
      <div class="entry noprint"><label for="sheet">רוחב הפלטה</label><input type="number" id="sheet" min="30" max="250" step="1" value="${cfg.sheet}"><i>ס"מ</i><button class="btn" id="svg" ${L.fits ? '' : 'disabled'}>הורדת קובץ SVG</button></div></div>
      <div class="layout"><svg viewBox="0 0 ${L.width} ${L.height}" direction="ltr" role="img" aria-label="פריסת הפלטות"><rect width="${L.width}" height="${L.height}" fill="#fff" stroke="#b9c3c2" stroke-width="2"/>
      ${L.placed.map((p) => { const c = p.points.reduce((s, q) => [s[0] + q[0] / p.points.length, s[1] + q[1] / p.points.length], [0, 0]); return `<path d="${pathOf(p.points)}" fill="#f0dfc1" stroke="#131816" stroke-width="1.5"/><text x="${c[0]}" y="${c[1] + 8}" font-size="24" text-anchor="middle" fill="#5c431d">${p.number}</text>`; }).join('')}</svg></div>
      <p class="help">הקובץ בקנה מידה 1:1 במ"מ. רוחב החיתוך של הלייזר או הלהב לא מפוצה בו.${bevel ? ' הקווים הם הצד החיצוני, ואת ההטיה עושים במסור.' : ''}</p></section>

    <section><h2>חלקים, הדבקה ומילוי</h2><div class="scroll"><table><thead><tr><th>צורה</th><th class="n">כמות</th><th>פלטות לחלק</th><th>זוויות בין הפלטות</th><th class="n">חלל לחלק</th>${bevel ? '' : '<th class="n">מרק יבש לחלק</th>'}<th class="n">מילוי לחלק</th><th class="n">משקל חלק</th></tr></thead><tbody>
      ${plan.shapes.map((s) => `<tr><td>${s.letter}. ${s.name}</td><td class="n">${num(s.pieces.length)}</td><td>${s.boards.map((b) => boardsText(b.count, b.type.number)).join('<br>')}</td><td>${joints(s).map(([a, n]) => jointText(a, n)).join('<br>')}</td><td class="n">${volume(s.cavityVolume)}</td>${bevel ? '' : `<td class="n">${volume(s.cornerVolume)} · ${weight(s.puttyWeight)}</td>`}<td class="n">${weight(s.fillWeight)}</td><td class="n">${weight(s.weight)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>סך הכול</td><td class="n">${num(cfg.model)}</td><td>${t.boards} פלטות</td><td></td><td class="n">${volume(t.cavity)}</td>${bevel ? '' : `<td class="n">${volume(t.corner)} · ${weight(t.puttyWeight)}</td>`}<td class="n">${weight(t.fillWeight)}</td><td class="n">${weight(t.weight)}</td></tr></tfoot></table></div>
      <p class="help">מילוי: ${FILLERS[cfg.filler][0]}, <span class="num">${f(cfg.fill, 0)}%</span> מהחלל. המשקל כולל ${weight(t.woodWeight)} עץ, ${weight(t.fillWeight)} מילוי יבש ו־${weight(t.puttyWeight)} מרק יבש לפי ${num(cfg.putty, 3)} גרם לסמ״ק. ההערכה מניחה השלמת פינות מלאה ואינה כוללת דבק חיבורים, חיזוקים ולכה.</p></section>

    <section class="keep"><h2>לפני שחותכים הכול</h2><ul class="tips">
      <li>מודדים את עובי הפלטה בקליבר ומעדכנים בהגדרות. כל המידות משתנות איתו.</li>
      <li>בונים קודם את כל החלקים מקרטון בגודל מלא, כדי לוודא שהחלוקה ורמת הקושי מתאימות.</li>
      <li>חותכים ומדביקים חלק אחד מעץ, ומודדים אותו לפני שממשיכים לשאר.</li>
      <li>הפתח בין קצות הלוחות מבחוץ הוא ${mm(t.minOpening)} עד ${mm(t.maxOpening)}. הלוחות נוגעים רק בקו פנימי. בדקו חיזוק בגודל מלא לפני ייצור סדרתי. מרק משלים את הצורה ואינו תחליף לחיבור נושא עומס.</li>
      <li>למגש משולש עם צלע פנימית של ${mm(cfg.edge * 10)}, צלע הבסיס במודל היא ${mm(t.baseEdge)}. במרכוז נשארים ${num(cfg.gap / Math.SQRT2, 2)} מ״מ לכל דופן. מדדו אחרי גימור והתאימו מרווח הרכבה.</li>
    </ul></section>`;
    $('sheet').onchange = (e) => { change({ sheet: e.target.value || cfg.sheet }); $('sheet').focus(); };
    $('svg').onclick = download;
    renderTemplates();
  }

  // One page per board at true size, turned to fit A4 when it can.
  function renderTemplates() {
    const W = 188, H = 225, big = [];
    const pages = plan.boards.map((b) => {
      const { cut } = upright(b);
      const best = Geo.fitPage(cut, W, H);
      const head = `<h2>תבנית 1:1, סוג ${b.number}, לחתוך ${b.count}</h2>`;
      if (!best) { big.push(b.number); return ''; }
      const w = Math.max(best.w, 102) + 2, h = best.h + 14;
      return `<div class="template">${head}<p>מדפיסים ב-100%, בלי התאמה לדף. המרחק בין מרכזי סימוני הקצה למטה צריך להיות 100 מ״מ.</p>
        <svg direction="ltr" width="${w}mm" height="${h}mm" viewBox="-1 -1 ${w} ${h}"><path d="${pathOf(best.points)}" fill="none" stroke="#000" stroke-width=".25"/>
        <path d="M0 ${best.h + 8}h100m0 -2v4m-100 -4v4" stroke="#000" stroke-width=".3" fill="none"/></svg></div>`;
    }).join('');
    $('templates').innerHTML = (big.length ? `<p>אינן נכנסות לשטח ההדפסה שהוקצה בדף A4: סוג ${big.join(', ')}. בשבילן משתמשים בקובץ ה-SVG.</p>` : '') + pages;
  }

  function download() {
    const L = layout();
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}mm" height="${L.height.toFixed(3)}mm" viewBox="0 0 ${L.width} ${L.height.toFixed(3)}">\n<g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1">\n${L.placed.map((p) => `<path d="${pathOf(p.points)}"/>`).join('\n')}\n</g>\n<g id="labels" fill="#0000ff" font-family="Arial" font-size="8" text-anchor="middle">\n${L.placed.map((p) => `<text x="${(p.points.reduce((s, q) => s + q[0], 0) / p.points.length).toFixed(2)}" y="${(p.points.reduce((s, q) => s + q[1], 0) / p.points.length + 3).toFixed(2)}">${p.number}</text>`).join('\n')}\n</g>\n</svg>\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    a.download = `pyramid-${cfg.edge}cm-${cfg.model}pieces-${cfg.thickness}mm-${cfg.method}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- Tabs, view, actions ----------
  let view = null;
  try { view = window.createView($('view'), (i) => { if (tab === 'plan') { shape = plan.pieces[i].shape; renderShapes(); paint(); } }); }
  catch (err) {
    console.error(err);
    $('view').innerHTML = '<p class="fallback">התצוגה התלת-ממדית לא נטענה. מידות החיתוך והערות התכנון זמינות בלשונית החיתוך.</p><div hidden><input id="explode"><button id="play"></button><button id="prev"></button><button id="next"></button><span id="step-label"></span><i id="explode-bar"></i><i id="step-bar"></i></div>';
  }
  function paint() {
    if (view) view.update({ ...look, only: look.only && tab === 'plan', shape, build: tab === 'build' ? { order, step, t: stepT } : null });
  }
  function toggle(id, key) { if ($(id)) $(id).onclick = () => { look[key] = !look[key]; $(id).setAttribute('aria-pressed', look[key]); paint(); }; }
  toggle('paint', 'paint'); toggle('xray', 'xray'); toggle('bare', 'bare'); toggle('only', 'only');
  if (view) { $('home').onclick = () => view.home(); $('explode').oninput = (e) => { look.explode = e.target.value / 100; paint(); }; }

  function go(name) {
    const was = tab;
    if (was !== name) stop();
    tab = name; save();
    document.querySelectorAll('[data-tab]').forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    document.body.dataset.tab = tab;
    $('work').hidden = tab !== 'plan' && tab !== 'build';
    ['cut', 'guide', 'activities', 'concept'].forEach((k) => { $(k).hidden = tab !== k; });
    document.querySelector('.head').hidden = ['guide', 'activities', 'concept'].includes(tab);
    $('settings').hidden = tab === 'concept' || tab === 'activities';
    $('work').setAttribute('aria-labelledby', 'tab-' + (tab === 'build' ? 'build' : 'plan'));
    $('explode-bar').hidden = tab !== 'plan'; $('step-bar').hidden = tab !== 'build';
    if ($('only')) $('only').hidden = tab !== 'plan';
    if (tab === 'plan') renderShapes();
    if (tab === 'guide') drawGuide();
    if (tab === 'build') { if (was !== 'build') step = order.length - 1; renderSteps(); }
    document.querySelector('.sheet').scrollTop = 0;
    if (innerWidth <= 900 && was !== name) scrollTo(0, 0);
    paint();
    if (view && !$('work').hidden) { view.resize(); if (was !== name) view.home(); }
  }
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => go(b.dataset.tab);
    b.onkeydown = (e) => {
      const d = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
      if (!d) return;
      const all = [...document.querySelectorAll('[data-tab]')], n = all[(all.indexOf(b) + d + all.length) % all.length];
      go(n.dataset.tab); n.focus();
    };
  });

  function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 3500); }
  $('share').onclick = async () => {
    save();
    try { await navigator.clipboard.writeText(location.href); toast('הקישור הועתק, כולל כל ההגדרות'); }
    catch (e) { toast('ההעתקה נחסמה. אפשר להעתיק את הכתובת משורת הדפדפן'); }
  };
  // The guide and the concept print themselves; every other tab prints the cutting plan.
  let hidden = null;
  addEventListener('beforeprint', () => { hidden = $('cut').hidden; if (!['guide', 'activities', 'concept'].includes(tab)) $('cut').hidden = false; });
  addEventListener('afterprint', () => { $('cut').hidden = hidden; });
  $('print').onclick = () => window.print();
  addEventListener('hashchange', () => { cfg = load(); tab = savedTab(); render(); go(tab); });

  function render() {
    compute(); fillForm(); save(); renderHead(); renderCut();
    if (tab === 'plan') renderShapes(); else if (tab === 'build') renderSteps(); else if (tab === 'guide') drawGuide();
    if (view) { view.setPlan({ ...plan, pieces: plan.pieces }, COLORS); paint(); }
  }
  document.querySelectorAll('[data-model]').forEach((b) => { b.onclick = () => { shape = 0; step = 0; change({ model: b.dataset.model }); go('plan'); }; });

  // Greets once per visit; the logo brings it back.
  const hello = $('hello');
  const greeted = () => { try { return sessionStorage.getItem('hello'); } catch (e) { return null; } };
  $('brand').onclick = () => hello.showModal();
  hello.addEventListener('close', () => { try { sessionStorage.setItem('hello', '1'); } catch (e) { /* private window */ } });
  hello.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { hello.close(); go(b.dataset.open); }; });
  hello.addEventListener('click', (e) => { if (e.target === hello) hello.close(); });

  if (innerWidth <= 900) $('settings').open = false;
  addEventListener('resize', () => { if (innerWidth > 900) $('settings').open = true; });
  render();
  if (tab === 'build') step = order.length - 1;
  go(tab);
  if (view) view.home();
  if (!greeted()) hello.showModal();
})();
