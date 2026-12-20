/* The 3D view. Draws what geometry.js computed; calculates no sizes of its own. */
(function () {
  'use strict';
  const { add, sub, mul, dot, cross, unit, mean } = Geo.vec;

  function woodTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#e3c79c'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#a97c45';
    let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) {
      const y0 = (i / 90) * 512, amp = 2 + rnd() * 6, ph = rnd() * 6.28, k = 1 + Math.floor(rnd() * 2);
      g.globalAlpha = 0.1 + rnd() * 0.2; g.lineWidth = 0.6 + rnd() * 2;
      g.beginPath();
      for (let x = 0; x <= 512; x += 16) g.lineTo(x, y0 + Math.sin((x / 512) * 6.283 * k + ph) * amp);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  }

  function meshGeometry(solid) {
    const pos = [], uv = [], nor = [];
    solid.faces.forEach((f) => {
      const x = unit(sub(f.points[1], f.points[0])), y = cross(f.normal, x);
      for (let i = 1; i < f.points.length - 1; i++)
        [f.points[0], f.points[i], f.points[i + 1]].forEach((p) => {
          pos.push(...p); nor.push(...f.normal);
          uv.push(dot(sub(p, f.points[0]), x) / 220, dot(sub(p, f.points[0]), y) / 220);
        });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  window.createView = function (host, onPick) {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9eeed');
    const camera = new THREE.PerspectiveCamera(35, 1, 10, 8000);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.enablePan = false;
    scene.add(new THREE.HemisphereLight('#ffffff', '#b9c4c1', 0.95));
    const sun = new THREE.DirectionalLight('#ffffff', 0.85);
    sun.position.set(500, 1100, 700); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 100, far: 3000 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1;
    scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.ShadowMaterial({ opacity: 0.14 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.5; floor.receiveShadow = true;
    scene.add(floor);

    const wood = woodTexture();
    let items = [], centre = [0, 0, 0], edge = 360, state = {}, queued = false;

    function draw() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
    }
    controls.addEventListener('change', draw);

    // Frame everything that can be on screen: the opened pyramid, or a piece on its way in.
    function home() {
      const open = state.build ? 0 : state.explode, h = edge * Math.sqrt(2 / 3);
      const top = state.build ? h + edge * 0.35 : h * (1 + open * 1.1) + edge * open * 0.3;
      const wide = edge * (1.1 + open * 1.1), half = Math.tan((camera.fov * Math.PI) / 360);
      const d = Math.max((top * (camera.aspect < 1.2 ? 0.95 : 0.72)) / half, (wide * 0.62) / (half * camera.aspect));
      controls.target.set(0, top * 0.4, 0);
      camera.position.set(d * 0.42, top * 0.4 + d * 0.3, d * 0.86);
      controls.minDistance = edge * 0.6; controls.maxDistance = d * 2.5;
      controls.update(); draw();
    }

    function resize() {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      draw();
    }
    new ResizeObserver(resize).observe(host);

    function setPlan(plan, colors) {
      items.forEach((it) => { scene.remove(it.group); it.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); });
      edge = plan.opts.edge;
      centre = [0, (edge * Math.sqrt(2 / 3)) / 4, 0];
      items = plan.pieces.map((p) => {
        const group = new THREE.Group(), geo = meshGeometry(p.outer);
        const skin = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colors[p.shape] }));
        skin.castShadow = skin.receiveShadow = true; skin.userData.piece = p.index;
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 5), new THREE.LineBasicMaterial({ color: '#1d2523' }));
        const core = p.cavity && new THREE.Mesh(meshGeometry(p.cavity), new THREE.MeshLambertMaterial({ color: new THREE.Color('#d8b978').convertSRGBToLinear() }));
        let panels = null, seams = null;
        if (core && !plan.tooThick.length) {
          const faces = Geo.squarePanels(p.cavity, plan.opts.thickness).flatMap((b) => b.faces);
          panels = new THREE.Mesh(meshGeometry({ faces }), skin.material.clone());
          panels.userData.piece = p.index;
          seams = new THREE.LineSegments(new THREE.EdgesGeometry(panels.geometry, 5), line.material.clone());
          group.add(panels, seams);
        }
        group.add(skin, line); if (core) group.add(core);
        scene.add(group);
        return { p, group, skin, line, core, panels, seams, color: colors[p.shape], out: sub(mean(p.nominal.vertices), centre) };
      });
      update(state);
    }

    // s: explode 0..1, paint, xray, only, shape, build: null | { order, step, t }
    function update(s) {
      state = s;
      items.forEach((it) => {
        let move = mul(it.out, s.explode * 1.5), visible = true, dim = false;
        if (s.build) {
          const k = s.build.order.findIndex((o) => o.piece === it.p.index);
          visible = k <= s.build.step;
          const ease = 1 - Math.pow(1 - s.build.t, 3);
          move = k === s.build.step ? mul(s.build.order[k].pull, (1 - ease) * edge * 0.9) : [0, 0, 0];
        } else {
          // Nothing sinks into the table when it opens up.
          move = add(move, [0, s.explode * edge * 0.3, 0]);
          if (s.only) visible = it.p.shape === s.shape;
          dim = !s.only && s.shape !== null && it.p.shape !== s.shape && s.focus;
        }
        it.group.visible = visible;
        it.group.position.set(...move);
        const bare = !!(s.bare && it.panels);
        it.skin.visible = it.line.visible = !bare;
        if (it.panels) it.panels.visible = it.seams.visible = bare;
        const active = bare ? it.panels : it.skin;
        const m = active.material;
        m.map = s.paint ? null : wood; m.color.set(s.paint ? it.color : '#ffffff').convertSRGBToLinear();
        m.transparent = s.xray || dim; m.opacity = s.xray ? 0.22 : dim ? 0.3 : 1; m.depthWrite = !(s.xray || dim);
        m.needsUpdate = true;
        active.castShadow = !dim; active.receiveShadow = !s.xray;
        if (it.core) it.core.visible = s.xray;
      });
      draw();
    }

    let down = null;
    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const r = el.getBoundingClientRect(), ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const hit = ray.intersectObjects(items.filter((i) => i.group.visible).map((i) => i.skin.visible ? i.skin : i.panels))[0];
      if (hit) onPick(hit.object.userData.piece);
    });
    resize();
    return { setPlan, update, home, resize };
  };
})();
