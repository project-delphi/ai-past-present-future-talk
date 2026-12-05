// Live three.js visuals for the deck. Each <canvas class="viz3d" data-scene="..."> runs
// only while its slide is the current one (section.present), so hidden slides cost nothing.
// A scene is make(scene, camera, canvas) -> { update(t, dt), reset?() }. If it has reset(),
// it restarts from t = 0 every time its slide is re-entered, so a narrated story starts at the top.
(function () {
  var COL = { o: 0xf0a868, t: 0x63b3a6, b: 0x7aa0e0, g: 0x8b919a, d: 0x3a3f48, r: 0xe06c75, bg: 0x1c1c1c };

  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function smooth(x) { x = clamp01(x); return x * x * (3 - 2 * x); }
  function sphere(r, color, seg) {
    return new THREE.Mesh(new THREE.SphereGeometry(r, seg || 14, seg || 14), new THREE.MeshBasicMaterial({ color: color }));
  }
  // Depth cue: things further from the camera fade towards the slide background.
  function fog(scene) { scene.fog = new THREE.Fog(COL.bg, 1, 100); }
  // Camera distance at which a sphere of radius R just fits, whatever the canvas aspect.
  function fit(camera, R) {
    var v = camera.fov * Math.PI / 360, h = Math.atan(Math.tan(v) * camera.aspect);
    return R / Math.sin(Math.min(v, h));
  }
  // Put the camera on a sphere around (0, ty, 0) that keeps radius R in frame, and pin the fog to it.
  function orbit(scene, camera, R, az, el, ty) {
    var d = fit(camera, R);
    camera.position.set(Math.sin(az) * Math.cos(el) * d, ty + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
    camera.lookAt(0, ty, 0);
    if (scene.fog) { scene.fog.near = d - R * 0.2; scene.fog.far = d + R * 2.6; }
  }
  // Small HTML overlay on top of a canvas (labels, readouts). Sizes are in slide pixels.
  function overlay(canvas) {
    var wrap = canvas.parentNode;
    if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
    return function el(tag, css, html, parent) {
      var e = document.createElement(tag); e.style.cssText = css;
      if (html) e.innerHTML = html;
      (parent || wrap).appendChild(e); return e;
    };
  }
  var CAPTION = 'position:absolute;left:10px;top:7px;font-size:13px;line-height:1.3;color:#e3e6ec;pointer-events:none;' +
    'background:rgba(20,22,26,0.72);padding:4px 8px;border-radius:5px;transition:opacity .25s;';

  var scenes = {};

  // 1. Connectionists: a real forward pass. Each pulse feeds a fresh input through fixed random
  //    weights (ReLU); edges glow by their contribution, orange excitatory and blue inhibitory,
  //    and the winning output unit flares.
  scenes.network = function (scene, camera) {
    fog(scene);
    var sizes = [4, 6, 6, 3], NL = sizes.length, r = rng(7), group = new THREE.Group(), L = [], W = [], E = [], i, j, li;
    scene.add(group);
    sizes.forEach(function (n, l) {
      var row = [];
      for (i = 0; i < n; i++) {
        var m = sphere(0.15, COL.d, 16);
        m.position.set((l - (NL - 1) / 2) * 2.05, (i - (n - 1) / 2) * 0.72, (r() - 0.5) * 1.2);
        group.add(m); row.push({ m: m, a: 0 });
      }
      L.push(row);
    });
    for (li = 0; li < NL - 1; li++) {
      W.push([]);
      for (i = 0; i < sizes[li]; i++) { W[li].push([]); for (j = 0; j < sizes[li + 1]; j++) W[li][i].push(gauss(r)); }
    }
    var pos = [];
    for (li = 0; li < NL - 1; li++) for (i = 0; i < sizes[li]; i++) for (j = 0; j < sizes[li + 1]; j++) {
      var a = L[li][i].m.position, b = L[li + 1][j].m.position;
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z); E.push({ li: li, i: i, j: j, w: W[li][i][j], c: 0 });
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
    var PASS = 3.4, pass = -1, win = 0;
    function forward() {
      L[0].forEach(function (n) { n.a = r() < 0.25 ? 0 : 0.25 + 0.75 * r(); });
      for (li = 0; li < NL - 1; li++) {
        var out = [], mx = 1e-6;
        for (j = 0; j < sizes[li + 1]; j++) {
          var s = 0; for (i = 0; i < sizes[li]; i++) s += L[li][i].a * W[li][i][j];
          out.push(Math.max(0, s)); mx = Math.max(mx, s);
        }
        for (j = 0; j < sizes[li + 1]; j++) L[li + 1][j].a = out[j] / mx;
      }
      var mc = sizes.slice(1).map(function () { return 1e-6; });
      E.forEach(function (e) { e.c = L[e.li][e.i].a * e.w; mc[e.li] = Math.max(mc[e.li], Math.abs(e.c)); });
      E.forEach(function (e) { e.c /= mc[e.li]; });
      win = 0; L[NL - 1].forEach(function (n, k) { if (n.a > L[NL - 1][win].a) win = k; });
    }
    var idle = new THREE.Color(0x4a5361), hot = new THREE.Color(COL.o), cold = new THREE.Color(COL.b), tmp = new THREE.Color();
    return {
      update: function (t) {
        var k = Math.floor(t / PASS);
        if (k !== pass) { pass = k; forward(); }
        var p = (t % PASS) / PASS * (NL + 1.2), fade = 1 - smooth((p - (NL + 0.3)) / 0.7);
        L.forEach(function (row, l) {
          row.forEach(function (n, q) {
            var s = n.a * smooth((p - l) / 0.35) * fade, champ = l === NL - 1 && q === win;
            n.m.material.color.copy(idle).lerp(hot, s);
            n.m.scale.setScalar(1 + 0.55 * s + (champ ? 0.6 * s * (1 + 0.25 * Math.sin(t * 14)) : 0));
          });
        });
        var c = g.attributes.color, v = 0;
        E.forEach(function (e) {
          var travel = p > e.li && p < e.li + 1 ? Math.sin(Math.PI * (p - e.li)) : 0;
          var after = p >= e.li + 1 ? 0.22 : 0, amt = Math.abs(e.c) * Math.min(1, travel + after) * fade;
          tmp.setRGB(0.15, 0.17, 0.21).multiplyScalar(0.8 + 0.25 * Math.abs(e.w)).lerp(e.c > 0 ? hot : cold, amt);
          c.setXYZ(v++, tmp.r, tmp.g, tmp.b); c.setXYZ(v++, tmp.r, tmp.g, tmp.b);
        });
        c.needsUpdate = true;
        orbit(scene, camera, 3.9, Math.sin(t * 0.3) * 0.5, 0.12, 0);
      }
    };
  };

  // 2. Evolutionaries: a population climbing a fitness landscape by selection + crossover + mutation.
  //    The four elites (carried over unchanged) are pale; a white ring marks the best point found so far.
  scenes.landscape = function (scene, camera) {
    fog(scene);
    var peaks = [[1.5, 1.0, 1.7, 0.8], [-1.6, -1.2, 1.1, 0.7], [-1.2, 1.7, 0.7, 0.55], [1.8, -1.8, 0.9, 0.5]];
    function height(x, z) {
      var h = 0.08 * Math.sin(3 * x) * Math.cos(3 * z);
      peaks.forEach(function (p) { h += p[2] * Math.exp(-((x - p[0]) * (x - p[0]) + (z - p[1]) * (z - p[1])) / (2 * p[3] * p[3])); });
      return h;
    }
    var N = 48, geo = new THREE.PlaneGeometry(6, 6, N, N), pa = geo.attributes.position, colors = [], i;
    geo.rotateX(-Math.PI / 2);
    var lo = new THREE.Color(COL.b), mid = new THREE.Color(COL.t), hi = new THREE.Color(COL.o), c = new THREE.Color();
    for (i = 0; i < pa.count; i++) {
      var h = height(pa.getX(i), pa.getZ(i));
      pa.setY(i, h);
      var u = clamp01(h / 1.8);
      c.copy(lo).lerp(mid, Math.min(1, u * 2)).lerp(hi, Math.max(0, u * 2 - 1));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45 })));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.3 })));

    var P = 22, ELITE = 4, GEN = 1.25, MOVE = 0.9, r = rng(11), pop = [], meshes = [], gen = 0, gt = 0, best = null;
    for (i = 0; i < P; i++) { var m = sphere(0.085, COL.o, 10); scene.add(m); meshes.push(m); }
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.22, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; scene.add(ring);
    function reset() {
      pop = []; gen = 0; best = null;
      for (i = 0; i < P; i++) { var x = (r() - 0.5) * 5.6, z = (r() - 0.5) * 5.6; pop.push({ fx: x, fz: z, x: x, z: z, elite: false }); }
    }
    function nextGen(t) {
      var ranked = pop.slice().sort(function (a, b) { return height(b.x, b.z) - height(a.x, a.z); });
      var parents = ranked.slice(0, P / 2), next = [];
      for (i = 0; i < P; i++) {
        var el = i < ELITE, a = el ? ranked[i] : parents[Math.floor(r() * parents.length)], b = parents[Math.floor(r() * parents.length)];
        var x = el ? a.x : (a.x + b.x) / 2 + gauss(r) * 0.3, z = el ? a.z : (a.z + b.z) / 2 + gauss(r) * 0.3;
        next.push({ fx: a.x, fz: a.z, x: Math.max(-2.9, Math.min(2.9, x)), z: Math.max(-2.9, Math.min(2.9, z)), elite: el });
      }
      pop = next; gen++; gt = t;
    }
    reset();
    return {
      update: function (t) {
        if (t - gt > GEN) { if (gen >= 12) { reset(); } else { nextGen(t); } if (gen === 0) gt = t; }
        var e = smooth((t - gt) / MOVE);
        pop.forEach(function (p, k) {
          var x = p.fx + (p.x - p.fx) * e, z = p.fz + (p.z - p.fz) * e, y = height(x, z);
          meshes[k].position.set(x, y + 0.1, z);
          meshes[k].material.color.setHex(p.elite ? 0xffe2c4 : COL.o);
          if (e > 0.99 && (!best || y > best.y)) best = { x: x, y: y, z: z };
        });
        ring.visible = !!best;
        if (best) ring.position.set(best.x, best.y + 0.04, best.z);
        orbit(scene, camera, 4.1, 0.6 + t * 0.18, 0.62, 0.3);
      }
    };
  };

  // 3. Analogizers: the kernel trick. Lift tangled 2-D points into 3-D (height = r^2), where a flat
  //    plane separates them. Stems from the floor make the lift readable from any angle.
  scenes.kernel = function (scene, camera) {
    fog(scene);
    var r = rng(21), pts = [], i, K = 0.36, n = 150;
    for (i = 0; i < n; i++) {
      var inner = i < 55, ang = r() * Math.PI * 2, rad = inner ? Math.sqrt(r()) * 0.95 : 1.75 + r() * 0.8;
      var m = sphere(0.075, inner ? COL.t : COL.o, 10);
      m.userData = { x: Math.cos(ang) * rad, z: Math.sin(ang) * rad, r2: rad * rad, inner: inner };
      scene.add(m); pts.push(m);
    }
    var stemPos = new Float32Array(n * 6), stemCol = [], ct = new THREE.Color(COL.t), co = new THREE.Color(COL.o);
    pts.forEach(function (m) { var cc = m.userData.inner ? ct : co; stemCol.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b); });
    var sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(stemPos, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(stemCol, 3));
    var stems = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0 }));
    stems.frustumCulled = false; scene.add(stems);
    scene.add(new THREE.GridHelper(6, 12, 0x555a63, 0x33373e));
    var plane = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), new THREE.MeshBasicMaterial({ color: COL.b, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2; plane.position.y = 0.68; scene.add(plane);
    var ring = new THREE.Mesh(new THREE.RingGeometry(1.34, 1.39, 64), new THREE.MeshBasicMaterial({ color: COL.b, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; scene.add(ring);
    return {
      update: function (t) {
        var T = t % 11, s = smooth((T - 2) / 2.4) * (1 - smooth((T - 8) / 2.4));
        pts.forEach(function (m, k) {
          var d = m.userData, y = K * d.r2 * s;
          m.position.set(d.x, y, d.z);
          var o = k * 6; stemPos[o] = stemPos[o + 3] = d.x; stemPos[o + 1] = 0; stemPos[o + 4] = y; stemPos[o + 2] = stemPos[o + 5] = d.z;
        });
        sg.attributes.position.needsUpdate = true;
        stems.material.opacity = 0.32 * s;
        plane.material.opacity = 0.28 * smooth((s - 0.85) / 0.15);
        ring.material.opacity = 0.9 * smooth((s - 0.85) / 0.15);
        orbit(scene, camera, 3.6, 0.7 + t * 0.14, 0.42 + 0.08 * s, 0.4 * s);
      },
      reset: function () {}   // pure function of t: restarting t (done by start) replays the lift
    };
  };

  // 4. Unsupervised learning: real k-means on a 3-D point cloud, one assign/update step at a time.
  //    Spokes show which centroid owns each point; trails show the centroids walking to the means.
  scenes.cluster = function (scene, camera) {
    fog(scene);
    var group = new THREE.Group(), r = rng(5), data = [], pts = [], cents = [], i, j;
    scene.add(group);
    var centres = [[-1.7, 0.6, 0.2], [1.6, 1.0, -0.8], [0.1, -1.5, 1.0]], palette = [COL.o, COL.t, COL.b];
    centres.forEach(function (c) {
      for (i = 0; i < 34; i++) {
        var p = [c[0] + gauss(r) * 0.5, c[1] + gauss(r) * 0.5, c[2] + gauss(r) * 0.5];
        data.push(p); var m = sphere(0.075, COL.g, 10); m.position.set(p[0], p[1], p[2]); group.add(m); pts.push(m);
      }
    });
    var spokePos = new Float32Array(data.length * 6), spokeCol = new Float32Array(data.length * 6);
    var sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(spokePos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(spokeCol, 3));
    var spokes = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.32 }));
    spokes.frustumCulled = false; group.add(spokes);
    for (j = 0; j < 3; j++) {
      var o = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), new THREE.MeshBasicMaterial({ color: palette[j] }));
      o.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.23), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true })));
      var tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
      var trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: palette[j], transparent: true, opacity: 0.75 }));
      trail.frustumCulled = false;
      group.add(o); group.add(trail);
      cents.push({ mesh: o, trail: trail, hist: [], pos: [0, 0, 0], tgt: [0, 0, 0], col: new THREE.Color(palette[j]) });
    }
    var assign = [], pop = data.map(function () { return 0; }), phase = 0, last = 0, STEP = 0.69, TURNS = 5;   // 15% slower than 0.6; 5 assign+update rounds
    function init() {
      var used = [];
      for (j = 0; j < 3; j++) {
        var ix; do { ix = Math.floor(r() * data.length); } while (used.indexOf(ix) >= 0);
        used.push(ix); cents[j].pos = data[ix].slice(); cents[j].tgt = data[ix].slice(); cents[j].hist = [data[ix].slice()];
      }
      assign = data.map(function () { return -1; }); pop = data.map(function () { return 0; }); phase = 0;
      pts.forEach(function (m) { m.material.color.setHex(COL.g); });
    }
    function step() {
      if (phase % 2 === 0) {
        data.forEach(function (p, k) {
          var best = 0, bd = 1e9;
          cents.forEach(function (c, q) { var d = Math.pow(p[0] - c.tgt[0], 2) + Math.pow(p[1] - c.tgt[1], 2) + Math.pow(p[2] - c.tgt[2], 2); if (d < bd) { bd = d; best = q; } });
          if (assign[k] !== best) pop[k] = 1; assign[k] = best; pts[k].material.color.setHex(palette[best]);
        });
      } else {
        cents.forEach(function (c, q) {
          var s = [0, 0, 0], n = 0;
          data.forEach(function (p, k) { if (assign[k] === q) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; n++; } });
          if (n) { c.tgt = [s[0] / n, s[1] / n, s[2] / n]; c.hist.push(c.tgt.slice()); }
        });
      }
      phase++;
    }
    init();
    return {
      update: function (t, dt) {
        if (t - last > STEP) { last = t; if (phase >= 2 * TURNS) { init(); } else { step(); } }
        cents.forEach(function (c) {
          for (var k = 0; k < 3; k++) c.pos[k] += (c.tgt[k] - c.pos[k]) * Math.min(1, dt * 7.8);
          c.mesh.position.set(c.pos[0], c.pos[1], c.pos[2]); c.mesh.rotation.y += dt * 1.5;
          var a = c.trail.geometry.attributes.position, h0 = Math.max(0, c.hist.length - 15), q;
          for (q = h0; q < c.hist.length; q++) a.setXYZ(q - h0, c.hist[q][0], c.hist[q][1], c.hist[q][2]);
          a.setXYZ(c.hist.length - h0, c.pos[0], c.pos[1], c.pos[2]); a.needsUpdate = true;
          c.trail.geometry.setDrawRange(0, c.hist.length - h0 + 1);
        });
        data.forEach(function (p, k) {
          var q = assign[k], e = q < 0 ? p : cents[q].pos, cc = q < 0 ? null : cents[q].col, o = k * 6;
          spokePos[o] = p[0]; spokePos[o + 1] = p[1]; spokePos[o + 2] = p[2]; spokePos[o + 3] = e[0]; spokePos[o + 4] = e[1]; spokePos[o + 5] = e[2];
          if (cc) { spokeCol[o] = spokeCol[o + 3] = cc.r; spokeCol[o + 1] = spokeCol[o + 4] = cc.g; spokeCol[o + 2] = spokeCol[o + 5] = cc.b; }
        });
        pts.forEach(function (m, k) { pop[k] = Math.max(0, pop[k] - dt * 2.6); m.scale.setScalar(1 + 1.2 * pop[k]); });
        sg.attributes.position.needsUpdate = true; sg.attributes.color.needsUpdate = true;
        group.rotation.y = t * 0.5;
        orbit(scene, camera, 3.3 - 0.3 * Math.sin(t * 0.6), 0, 0.2 + 0.15 * Math.sin(t * 0.45), 0);
      }
    };
  };

  // 5. Supervised learning, from probability model to optimiser, told in five steps:
  //    (1) labelled data (x, y) appear on a panel; (2) a probability model p(y | x, θ) = N(y; sin(ωx + φ), σ²)
  //    is proposed, and a candidate curve (with its ±2σ noise band) sweeps through θ = (ω, φ); (3) MLE scores each
  //    θ by how probable it makes the data, so the candidate grows residual bars and a −log L readout; (4) the panel
  //    docks and the loss surface NLL(θ) rises over the (ω, φ) plane, the sweeping θ riding on it; (5) gradient
  //    descent with momentum: three balls are dropped at random starts, round after round. Each ball is a θ, its
  //    curve is drawn on the panel in its colour, and the balls settle in different valleys. The white ring is the
  //    global minimum, the MLE.
  //    Data are synthetic: y = sin(1.8x + 0.3) + N(0, 0.2²), 16 points, fixed seed (numpy default_rng(4)).
  //    With σ fixed, NLL = Σ (y − ŷ)² / 2σ² + n log(σ√2π), so the height drawn is the NLL up to scale and offset.
  //    Each round's three starts are random and every path is a real descent, but a round is redrawn if all three
  //    balls find the global minimum or none does, and no ball touches the rim of the plotted window (an edge of
  //    the picture, not of the loss: φ wraps around).
  scenes.descent = function (scene, camera, canvas) {
    fog(scene);
    var D = [[0.43, 0.50], [0.88, 1.17], [1.60, -0.11], [1.91, -0.74], [2.65, -1.07], [3.16, -0.42], [3.87, 0.91], [4.26, 0.97],
      [5.05, 0.33], [5.53, -1.11], [6.22, -0.88], [6.67, -0.43], [7.24, 0.85], [7.93, 0.48], [8.57, -0.08], [8.96, -0.62]];
    var SIG = 0.2, H = 1.8, r = rng(33), i, k;
    // The plane (X, Z) in [-3, 3]² is the parameter space: ω = 1.8 + X/2 in [0.3, 3.3], φ = 0.3 + Zπ/3 (one full period).
    function om(X) { return 1.8 + X * 0.5; }
    function ph(Z) { return 0.3 + Z * Math.PI / 3; }
    function sse(X, Z) {
      var w = om(X), p = ph(Z), s = 0;
      for (var q = 0; q < D.length; q++) { var e = D[q][1] - Math.sin(w * D[q][0] + p); s += e * e; }
      return s;
    }
    var lo = 1e9, hi = -1e9, best = [0, 0], gx, gz;
    for (gx = -3; gx <= 3.0001; gx += 0.03) for (gz = -3; gz <= 3.0001; gz += 0.03) {
      var v = sse(gx, gz); if (v < lo) { lo = v; best = [gx, gz]; } if (v > hi) hi = v;
    }
    function F(X, Z) { return (sse(X, Z) - lo) / (hi - lo) * H; }    // surface height: the NLL, rescaled
    function nll(X, Z) { return sse(X, Z) / (2 * SIG * SIG); }      // −log L(θ) without the constant

    // ---- the loss surface (hidden until step 4, then it rises out of the flat parameter plane) ----
    var N = 60, geo = new THREE.PlaneGeometry(6, 6, N, N), pa = geo.attributes.position, base = [], colors = [];
    geo.rotateX(-Math.PI / 2);
    var cLo = new THREE.Color(COL.t), cHi = new THREE.Color(COL.b), c = new THREE.Color();
    for (i = 0; i < pa.count; i++) {
      var h = F(pa.getX(i), pa.getZ(i)); base.push(h); pa.setY(i, 0);
      c.copy(cLo).lerp(cHi, clamp01(h / H)); colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    var fillMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    var wireMat = new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0 });
    scene.add(new THREE.Mesh(geo, fillMat)); scene.add(new THREE.Mesh(geo, wireMat));
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0 }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(best[0], 0.03, best[1]); scene.add(ring);
    var axMat = new THREE.LineBasicMaterial({ color: 0x9aa0aa, transparent: true, opacity: 0 });
    function axis(a, b) {
      var l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2])]), axMat);
      l.frustumCulled = false; scene.add(l);
    }
    axis([-3, 0, 3.15], [3, 0, 3.15]); axis([3.15, 0, 3], [3.15, 0, -3]); axis([-3.15, 0, 3.15], [-3.15, H, 3.15]);
    var marker = sphere(0.11, COL.o, 12); marker.visible = false; scene.add(marker);

    // ---- the balls: three models per round doing gradient descent; paths are computed up front, then replayed ----
    var BALL = [COL.o, COL.r, 0xf2cc3d], NB = BALL.length, STEPS = 300, DT = 0.022, balls = [];
    for (i = 0; i < NB; i++) {
      var m = sphere(0.12, BALL[i], 12); m.visible = false; scene.add(m);
      var tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEPS * 3), 3)); tg.setDrawRange(0, 0);
      var tl = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: BALL[i], transparent: true, opacity: 0.8 })); tl.frustumCulled = false; scene.add(tl);
      balls.push({ m: m, tg: tg, path: null });
    }
    function roll(X, Z) {
      var vx = 0, vz = 0, e = 0.01, path = [X, Z], hit = false;
      for (var s = 1; s < STEPS; s++) {
        var gX = (F(X + e, Z) - F(X - e, Z)) / (2 * e), gZ = (F(X, Z + e) - F(X, Z - e)) / (2 * e);
        vx = 0.82 * vx - 0.3 * gX; vz = 0.82 * vz - 0.3 * gZ; X += vx; Z += vz;
        if (Math.abs(X) > 2.95) { X = 2.95 * Math.sign(X); vx = 0; hit = true; }
        if (Math.abs(Z) > 2.95) { Z = 2.95 * Math.sign(Z); vz = 0; hit = true; }
        path.push(X, Z);
      }
      path.hit = hit;
      return path;
    }
    function pick() {   // three random drops; redraw the round unless it shows both outcomes
      var got = [], round, tries, cand, nG, p, ex, ez;
      for (round = 0; round < 50; round++) {
        cand = []; nG = 0; tries = 0;
        while (cand.length < NB && tries++ < 200) {
          p = roll((r() - 0.5) * 5.4, (r() - 0.5) * 5.4); ex = p[p.length - 2]; ez = p[p.length - 1];
          if (p.hit || Math.abs(ex) > 2.9 || Math.abs(ez) > 2.9) continue;   // touched the rim: the clamp, not the loss, shaped it
          if (Math.abs(ex - best[0]) + Math.abs(ez - best[1]) < 0.3) nG++;
          cand.push(p);
        }
        if (cand.length === NB) { got = cand; if (nG > 0 && nG < NB) break; }   // keep the last full round, in case
      }
      while (got.length < NB) got.push(roll((r() - 0.5) * 5.4, (r() - 0.5) * 5.4));   // unreachable with this data
      got.forEach(function (path, b) {
        var a = balls[b].tg.attributes.position;
        for (var s = 0; s < STEPS; s++) a.setXYZ(s, path[2 * s], F(path[2 * s], path[2 * s + 1]) + 0.1, path[2 * s + 1]);
        a.needsUpdate = true; balls[b].path = path;
      });
    }

    // ---- HTML overlay: data panel (big for steps 1-3, docked top-right from step 4), axis labels, caption ----
    var el = overlay(canvas), NS = 'http://www.w3.org/2000/svg';
    var BIG = ['5%', '20%', '90%'], DOCK = ['49%', '2%', '49%'];
    var panel = el('div', 'position:absolute;left:5%;top:20%;width:90%;background:rgba(20,22,26,0.82);border-radius:6px;pointer-events:none;' +
      'transition:left .9s ease,top .9s ease,width .9s ease;');
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 300 150'); svg.style.cssText = 'width:100%;display:block;';
    panel.appendChild(svg);
    function sv(tag, attrs) {
      var e = document.createElementNS(NS, tag);
      for (var a in attrs) e.setAttribute(a, attrs[a]);
      svg.appendChild(e); return e;
    }
    function px(x) { return 22 + x / 9.4 * 268; }
    function py(y) { return 75 - y * 38; }
    sv('line', { x1: 22, y1: 75, x2: 292, y2: 75, stroke: '#4a505a', 'stroke-width': 0.8 });
    sv('line', { x1: 22, y1: 10, x2: 22, y2: 140, stroke: '#4a505a', 'stroke-width': 0.8 });
    sv('text', { x: 286, y: 86, fill: '#9aa0aa', 'font-size': 10, 'font-style': 'italic' }).textContent = 'x';
    sv('text', { x: 10, y: 18, fill: '#9aa0aa', 'font-size': 10, 'font-style': 'italic' }).textContent = 'y';
    var band = sv('path', { fill: '#f0a868', 'fill-opacity': 0.13, stroke: 'none' });
    var resid = sv('path', { stroke: '#e3e6ec', 'stroke-opacity': 0.45, 'stroke-width': 1, fill: 'none' });
    var cand = sv('path', { stroke: '#f0a868', 'stroke-width': 2, fill: 'none' });
    var curves = BALL.map(function (col) {
      return sv('path', { stroke: '#' + new THREE.Color(col).getHexString(), 'stroke-width': 1.6, fill: 'none', 'stroke-opacity': 0.9 });
    });
    var dots = D.map(function (d) { return sv('circle', { cx: px(d[0]), cy: py(d[1]), r: 3.4, fill: '#e3e6ec' }); });
    var readout = sv('text', { x: 288, y: 146, fill: '#f0a868', 'font-size': 10, 'text-anchor': 'end' });
    function wave(X, Z) {
      var w = om(X), p = ph(Z), s = '';
      for (var q = 0; q <= 120; q++) { var x = q / 120 * 9.4; s += (q ? 'L' : 'M') + px(x).toFixed(1) + ' ' + py(Math.sin(w * x + p)).toFixed(1); }
      return s;
    }
    function bandPath(X, Z) {
      var w = om(X), p = ph(Z), up = '', dn = '', q, x;
      for (q = 0; q <= 120; q++) { x = q / 120 * 9.4; up += (q ? 'L' : 'M') + px(x).toFixed(1) + ' ' + py(Math.sin(w * x + p) + 2 * SIG).toFixed(1); }
      for (q = 120; q >= 0; q--) { x = q / 120 * 9.4; dn += 'L' + px(x).toFixed(1) + ' ' + py(Math.sin(w * x + p) - 2 * SIG).toFixed(1); }
      return up + dn + 'Z';
    }
    function residPath(X, Z) {
      var w = om(X), p = ph(Z), s = '';
      D.forEach(function (d) { s += 'M' + px(d[0]).toFixed(1) + ' ' + py(d[1]).toFixed(1) + 'V' + py(Math.sin(w * d[0] + p)).toFixed(1); });
      return s;
    }
    var LAB = 'position:absolute;transform:translate(-50%,-50%);font-size:13px;color:#c9ced6;pointer-events:none;transition:opacity .4s;opacity:0;white-space:nowrap;';
    var labW = el('div', LAB, '<i>ω</i> (frequency)'), labP = el('div', LAB, '<i>φ</i> (phase)'), labN = el('div', LAB, 'NLL');
    var cap = el('div', CAPTION.replace('top:7px;', 'bottom:7px;') + 'max-width:94%;'), lastCap = 0;
    var CAPS = [
      '<b>① Data</b> — every input <i>x</i> comes with its answer <i>y</i>',
      '<b>② Model</b> — <i>p</i>(<i>y</i> | <i>x</i>, θ): a wave sin(<i>ωx</i> + <i>φ</i>), plus Gaussian noise',
      '<b>③ MLE</b> — score each θ = (<i>ω</i>, <i>φ</i>) by how probable it makes the data: <i>L</i>(θ) = ∏ <i>p</i>(<i>y<sub>i</sub></i> | <i>x<sub>i</sub></i>, θ)',
      '<b>④ Loss = NLL</b> — −log <i>L</i>(θ) = Σ (<i>y<sub>i</sub></i> − <i>ŷ<sub>i</sub></i>)² / 2σ² + const: a height for every θ',
      '<b>⑤ Optimise</b> — drop three models at random, roll downhill. Some reach the ring (the MLE), others stall in local valleys'
    ];
    cap.innerHTML = CAPS[0];   // so the caption is never an empty box before the first frame
    var v3 = new THREE.Vector3();
    function place(lab, x, y, z) {
      v3.set(x, y, z).project(camera);
      var w = canvas.clientWidth, h = canvas.clientHeight, half = lab.offsetWidth / 2 + 4;   // keep labels inside the canvas
      lab.style.left = Math.max(half, Math.min(w - half, (v3.x + 1) / 2 * w)).toFixed(1) + 'px';
      lab.style.top = Math.max(10, Math.min(h - 10, (1 - v3.y) / 2 * h)).toFixed(1) + 'px';
    }

    var T2 = 3.2, T3 = 7, T4 = 10.5, T5 = 14, DROP = 0.7, STAGGER = 0.45, RUN = 9.8, cycle = -1, docked = false;
    function sweep(s) { return [2.3 * Math.sin(0.31 * s + 0.4), 2.4 * Math.sin(0.47 * s + 1.3)]; }
    function dock(on, snap) {
      if (on === docked && !snap) return;
      docked = on;
      var v = on ? DOCK : BIG;
      if (snap) panel.style.transition = 'none';
      panel.style.left = v[0]; panel.style.top = v[1]; panel.style.width = v[2];
      if (snap) { void panel.offsetWidth; panel.style.transition = 'left .9s ease,top .9s ease,width .9s ease'; }
    }
    function reset() { cycle = -1; dock(false, true); }
    return {
      reset: reset,
      update: function (t) {
        var stage = t < T2 ? 0 : t < T3 ? 1 : t < T4 ? 2 : t < T5 ? 3 : 4;
        if (stage !== lastCap) { cap.innerHTML = CAPS[stage]; lastCap = stage; }
        dock(stage >= 3, false);
        // data points pop in one by one
        dots.forEach(function (d, q) { var a = clamp01((t - 0.3 - q * 0.15) / 0.3); d.setAttribute('opacity', a); d.setAttribute('r', (3.4 * (1 + 0.8 * (1 - a) * a * 4)).toFixed(2)); });
        // the candidate θ (steps 2-4)
        var sw = sweep(Math.max(0, t - T2)), showC = stage >= 1 && stage <= 3;
        cand.setAttribute('d', showC ? wave(sw[0], sw[1]) : '');
        band.setAttribute('d', showC ? bandPath(sw[0], sw[1]) : '');
        resid.setAttribute('d', stage === 2 || stage === 3 ? residPath(sw[0], sw[1]) : '');
        readout.textContent = stage === 2 || stage === 3 ? '−log L(θ) = ' + nll(sw[0], sw[1]).toFixed(1) + ' + const' : '';
        // the surface rises out of the plane (step 4) and stays
        var rise = smooth((t - T4) / 2.5);
        if (rise !== geo.userData.rise) {
          for (i = 0; i < pa.count; i++) pa.setY(i, base[i] * rise);
          pa.needsUpdate = true; geo.userData.rise = rise;
        }
        fillMat.opacity = 0.4 * rise; wireMat.opacity = 0.3 * rise; axMat.opacity = 0.7 * rise;
        ring.material.opacity = 0.85 * smooth((t - T4 - 2) / 1); ring.scale.setScalar(1 + 0.25 * Math.sin(t * 6));
        marker.visible = stage === 3;
        if (marker.visible) marker.position.set(sw[0], F(sw[0], sw[1]) * rise + 0.11, sw[1]);
        // gradient descent (step 5), replayed from the precomputed paths, a fresh set of starts every RUN seconds
        if (stage === 4) {
          var cy = Math.floor((t - T5) / RUN), u = (t - T5) - cy * RUN;
          if (cy !== cycle) { cycle = cy; pick(); }
          balls.forEach(function (b, q) {
            var d = u - q * STAGGER, X0 = b.path[0], Z0 = b.path[1], f0 = F(X0, Z0) + 0.12;
            if (d < 0) { b.m.visible = false; b.tg.setDrawRange(0, 0); curves[q].setAttribute('d', ''); return; }
            b.m.visible = true; curves[q].setAttribute('d', wave(X0, Z0));
            if (d < DROP) {   // falling from above: a random start lands on the surface
              var f = d / DROP;
              b.m.position.set(X0, f0 + 1.6 * (1 - f * f), Z0); b.m.scale.set(0.85, 1.25, 0.85); b.tg.setDrawRange(0, 0);
              return;
            }
            var s = Math.min(STEPS - 1, Math.floor((d - DROP) / DT)), X = b.path[2 * s], Z = b.path[2 * s + 1], s0 = Math.max(0, s - 1);
            var sp = Math.min(1, (Math.abs(X - b.path[2 * s0]) + Math.abs(Z - b.path[2 * s0 + 1])) * 18);
            var land = Math.max(0, 1 - (d - DROP) / 0.25), sq = 1 + 0.5 * sp;   // a brief squash on landing
            b.m.position.set(X, F(X, Z) + 0.12, Z); b.m.scale.set(sq * (1 + 0.35 * land), sq * (1 - 0.35 * land), sq * (1 + 0.35 * land));
            b.tg.setDrawRange(0, s + 1);
            curves[q].setAttribute('d', wave(X, Z));
          });
        } else {
          balls.forEach(function (b, q) { b.m.visible = false; b.tg.setDrawRange(0, 0); curves[q].setAttribute('d', ''); });
        }
        orbit(scene, camera, 4.4, 0.55 + 0.3 * Math.sin(t * 0.21), 0.6 + 0.08 * Math.sin(t * 0.37), 0.9);
        camera.updateMatrixWorld();
        var lv = 0.9 * rise;
        labW.style.opacity = labP.style.opacity = labN.style.opacity = lv;
        place(labW, 0, 0, 3.55); place(labP, 3.6, 0, 0); place(labN, -3.15, H + 0.25, 3.15);
      }
    };
  };

  // 6. Reinforcement learning: real tabular Q-learning on a grid. Tiles rise as value spreads back
  //    from the reward, and arrows show the greedy policy forming, tile by tile.
  scenes.gridworld = function (scene, camera) {
    fog(scene);
    var G = 5, goal = [4, 4], pits = [[2, 1], [1, 3], [3, 2]], r = rng(17), i, j;
    var Q = [], tiles = [], arrows = [];
    for (i = 0; i < G * G; i++) Q.push([0, 0, 0, 0]);
    var moves = [[1, 0], [-1, 0], [0, 1], [0, -1]], yaw = [0, Math.PI, -Math.PI / 2, Math.PI / 2];
    function isPit(x, y) { return pits.some(function (p) { return p[0] === x && p[1] === y; }); }
    function isGoal(x, y) { return x === goal[0] && y === goal[1]; }
    var base = new THREE.Color(0x2b2f36), good = new THREE.Color(COL.t), bad = new THREE.Color(COL.r), tmp = new THREE.Color();
    var coneGeo = new THREE.ConeGeometry(0.11, 0.34, 10); coneGeo.rotateZ(-Math.PI / 2);
    for (i = 0; i < G; i++) for (j = 0; j < G; j++) {
      var geo = new THREE.BoxGeometry(0.88, 1, 0.88); geo.translate(0, 0.5, 0);
      var m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: base }));
      m.position.set(i - (G - 1) / 2, 0, j - (G - 1) / 2); m.scale.y = 0.06;
      scene.add(m); tiles.push(m);
      var ar = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xeef1f5, transparent: true, opacity: 0 }));
      ar.position.copy(m.position); scene.add(ar); arrows.push(ar);
    }
    var agent = sphere(0.2, COL.o, 14); scene.add(agent);
    var TR = 14, trailPos = new Float32Array(TR * 3), hist = [];
    var tgeo = new THREE.BufferGeometry(); tgeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    var trail = new THREE.Line(tgeo, new THREE.LineBasicMaterial({ color: COL.o, transparent: true, opacity: 0.55 }));
    trail.frustumCulled = false; scene.add(trail);
    var st = [0, 0], steps = 0, acc = 0, eps = 0.3;
    function V(x, y) { return Math.max.apply(null, Q[x * G + y]); }
    function greedy(s) { var a = 0; for (var k = 1; k < 4; k++) if (Q[s][k] > Q[s][a]) a = k; return a; }
    function reset() { st = [0, 0]; steps = 0; hist = []; }
    function stepOnce() {
      var s = st[0] * G + st[1], a;
      if (r() < eps) a = Math.floor(r() * 4); else { a = 0; for (var k = 1; k < 4; k++) if (Q[s][k] > Q[s][a] + 1e-9 || (Math.abs(Q[s][k] - Q[s][a]) < 1e-9 && r() < 0.3)) a = k; }
      var nx = Math.max(0, Math.min(G - 1, st[0] + moves[a][0])), ny = Math.max(0, Math.min(G - 1, st[1] + moves[a][1]));
      var rew = -0.02, done = false;
      if (isGoal(nx, ny)) { rew = 1; done = true; } else if (isPit(nx, ny)) { rew = -1; done = true; }
      var target = rew + (done ? 0 : 0.95 * V(nx, ny));
      Q[s][a] += 0.5 * (target - Q[s][a]);
      st = [nx, ny]; steps++;
      hist.push([nx, ny]); if (hist.length > TR) hist.shift();
      if (done || steps > 60) { reset(); eps = Math.max(0.08, eps * 0.985); }
    }
    var epochT = 0;
    return {
      reset: function () { Q.forEach(function (q) { q[0] = q[1] = q[2] = q[3] = 0; }); eps = 0.3; epochT = 0; acc = 0; reset(); },
      update: function (t, dt) {
        acc += dt; epochT += dt;
        while (acc > 0.03) { acc -= 0.03; stepOnce(); }
        if (epochT > 40) { epochT = 0; Q.forEach(function (q) { q[0] = q[1] = q[2] = q[3] = 0; }); eps = 0.3; reset(); }
        tiles.forEach(function (m, k) {
          var x = Math.floor(k / G), y = k % G, v = Math.max(0, V(x, y)), target, ar = arrows[k];
          if (isGoal(x, y)) { target = 0.9; tmp.copy(good); }
          else if (isPit(x, y)) { target = 0.12; tmp.copy(bad); }
          else { target = 0.06 + Math.min(0.8, v * 0.9); tmp.copy(base).lerp(good, Math.min(1, v * 1.1)); }
          m.scale.y += (target - m.scale.y) * 0.2; m.material.color.copy(tmp);
          var terminal = isGoal(x, y) || isPit(x, y);
          ar.material.opacity = terminal ? 0 : 0.9 * smooth((v - 0.02) / 0.15);
          ar.rotation.y = yaw[greedy(k)];
          ar.position.y = m.scale.y + 0.12;
        });
        function top(p) { return tiles[p[0] * G + p[1]].scale.y; }
        hist.forEach(function (p, q) { trailPos[q * 3] = p[0] - (G - 1) / 2; trailPos[q * 3 + 1] = top(p) + 0.25; trailPos[q * 3 + 2] = p[1] - (G - 1) / 2; });
        tgeo.attributes.position.needsUpdate = true; tgeo.setDrawRange(0, hist.length);
        agent.position.set(st[0] - (G - 1) / 2, top(st) + 0.25, st[1] - (G - 1) / 2);
        orbit(scene, camera, 3.8, 0.5 + t * 0.12, 0.82, 0.2);
      }
    };
  };

  // 7. Knowledge as compression: a rolled-up sheet unrolls into the two numbers that actually matter.
  //    Points are the data; the faint sheet is the manifold they lie on. Colour = position along the roll.
  scenes.roll = function (scene, camera) {
    fog(scene);
    var r = rng(9), S = 0.2, NU = 48, NH = 6, HH = 1.3, WID = 5.2;
    // rolled: a spiral sheet (axis vertical); flat: the same sheet laid out as a strip facing the camera
    function at(u, h, k, out) {
      var tt = 1.5 * Math.PI + u * 3 * Math.PI, rx = S * tt * Math.cos(tt), rz = S * tt * Math.sin(tt);
      out[0] = rx + ((u - 0.5) * WID - rx) * k; out[1] = h; out[2] = rz * (1 - k); return out;
    }
    var ca = new THREE.Color(COL.o), cb = new THREE.Color(COL.t), cc = new THREE.Color(COL.b);
    function hue(u, out) { return u < 0.5 ? out.copy(ca).lerp(cb, u * 2) : out.copy(cb).lerp(cc, u * 2 - 1); }
    // sheet surface + grid lines
    var sheet = new THREE.PlaneGeometry(1, 1, NU, NH), sp = sheet.attributes.position, scol = [], tmp = new THREE.Color(), i, j;
    for (i = 0; i < sp.count; i++) { hue(i % (NU + 1) / NU, tmp); scol.push(tmp.r, tmp.g, tmp.b); }
    sheet.setAttribute('color', new THREE.Float32BufferAttribute(scol, 3));
    scene.add(new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })));
    var lines = [], lcol = [];
    for (j = 0; j <= NH; j += 2) for (i = 0; i < NU; i++) lines.push([i / NU, j, (i + 1) / NU, j]);
    for (i = 0; i <= NU; i += 6) for (j = 0; j < NH; j++) lines.push([i / NU, j, i / NU, j + 1]);
    var lp = new Float32Array(lines.length * 6);
    lines.forEach(function (l) { hue(l[0], tmp); lcol.push(tmp.r, tmp.g, tmp.b); hue(l[2], tmp); lcol.push(tmp.r, tmp.g, tmp.b); });
    var lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(lcol, 3));
    var grid = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35 }));
    grid.frustumCulled = false; scene.add(grid);
    // data points
    var pts = [];
    for (i = 0; i < 220; i++) {
      var u = r(), h = (r() - 0.5) * 2 * HH, m = sphere(0.06, 0xffffff, 8);
      hue(u, m.material.color); m.userData = { u: u, h: h }; scene.add(m); pts.push(m);
    }
    var v3 = [0, 0, 0];
    return {
      update: function (t) {
        var T = t % 13, k = smooth((T - 2.5) / 3) * (1 - smooth((T - 9.5) / 2.5));
        for (i = 0; i < sp.count; i++) {
          var col = i % (NU + 1), row = Math.floor(i / (NU + 1));
          at(col / NU, HH - 2 * HH * row / NH, k, v3); sp.setXYZ(i, v3[0], v3[1], v3[2]);
        }
        sp.needsUpdate = true;
        lines.forEach(function (l, q) {
          at(l[0], HH - 2 * HH * l[1] / NH, k, v3); lp[q * 6] = v3[0]; lp[q * 6 + 1] = v3[1]; lp[q * 6 + 2] = v3[2];
          at(l[2], HH - 2 * HH * l[3] / NH, k, v3); lp[q * 6 + 3] = v3[0]; lp[q * 6 + 4] = v3[1]; lp[q * 6 + 5] = v3[2];
        });
        lg.attributes.position.needsUpdate = true;
        pts.forEach(function (m) { at(m.userData.u, m.userData.h, k, v3); m.position.set(v3[0], v3[1], v3[2]); });
        // Rolled: look down on the spiral from above. Unrolled: swing round to face the flat sheet.
        orbit(scene, camera, 3.2, (1 - k) * (0.5 + 0.6 * Math.sin(t * 0.25)), 0.95 - 0.8 * k, 0);
      },
      reset: function () {}   // pure function of t: restarting t (done by start) replays the unroll
    };
  };

  // 8. Causal inference: Pearl's sprinkler network -- the diagram beside it -- as a Mumbai garden, one real
  //    day at a time. Every day sets all five nodes: Season (sun, or monsoon cloud), Sprinkler (spray), Rain
  //    (streaks -- the real record for that date), Grass wet (the grass darkens) and Grass slippery (a caution
  //    sign goes up). First we SEE: a gardener decides by the season, watering most dry-season days but few
  //    monsoon ones. Then we DO, at random: randomization sets the sprinkler, blind to the season. The panel is
  //    the data table: each day lands in its row (sprinkler on / off) and its column (dry / monsoon), so you can
  //    see why the answers differ -- seeing compares mostly-dry days with mostly-monsoon ones; randomization gives
  //    both rows the same seasons. If the canvas names a diagram (data-dag), its nodes and edges light up with
  //    each day's mechanism, in causal order: season, then the decision and the rain, then wet, then slippery.
  //    Rain is real: NOAA GHCN-Daily, Bombay/Santacruz (IN012070800), rain = at least 1 mm that day. Each phase
  //    walks one year, the 15th of every month (or the nearest clear-cut day), so the monsoon (Jun-Sep) is a third of
  //    the days, as on the calendar. The gardener's choices and the random draws are made up, in exact proportion
  //    (checked below). Wet grass is always slippery. Over every day of 1961-1990 (rain on 3.0% of Oct-May days and
  //    66.8% of Jun-Sep days), P(slippery | off) = 41% seeing but P(slippery | do(off)) = 24%: the next slides work
  //    that through.
  scenes.garden = function (scene, camera, canvas) {
    function pct(x) { return Math.round(x * 100); }
    // [phase, monsoon?, sprinkler on?, rain that day in mm (real), date], in the order shown. Every day is clear-cut:
    // 0.0 mm or at least 5 mm, so no day hangs on the 1 mm rain-day threshold. Rain is the PRCP column (tenths of a
    // mm, so 1199 = 119.9 mm) of https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/IN012070800.csv
    // for those dates, all with blank quality flags. The 1961-90 rates on the next slides come from the same file:
    // rain >= 1 mm on 174 of 5824 Oct-May days and 1992 of 2983 Jun-Sep days, again skipping quality-flagged rows.
    var DAYS = [
      ['see', 0, 1, 0, '15 Jan 1987'], ['see', 0, 1, 0, '15 Feb 1987'], ['see', 0, 0, 0, '15 Mar 1987'], ['see', 0, 1, 0, '15 Apr 1987'],
      ['see', 0, 1, 0, '15 May 1987'], ['see', 1, 0, 119.9, '15 Jun 1987'], ['see', 1, 1, 35.1, '15 Jul 1987'], ['see', 1, 0, 16.0, '15 Aug 1987'],
      ['see', 1, 0, 0, '15 Sep 1987'], ['see', 0, 1, 0, '15 Oct 1987'], ['see', 0, 0, 0, '15 Nov 1987'], ['see', 0, 1, 0, '15 Dec 1987'],
      ['do', 0, 0, 0, '15 Jan 1988'], ['do', 0, 1, 0, '15 Feb 1988'], ['do', 0, 1, 0, '15 Mar 1988'], ['do', 0, 0, 0, '15 Apr 1988'],
      ['do', 0, 0, 0, '15 May 1988'], ['do', 1, 0, 0, '15 Jun 1988'], ['do', 1, 1, 32.0, '15 Jul 1988'], ['do', 1, 0, 9.9, '14 Aug 1988'],
      ['do', 1, 1, 24.9, '17 Sep 1988'], ['do', 0, 1, 0, '15 Oct 1988'], ['do', 0, 0, 0, '15 Nov 1988'], ['do', 0, 1, 0, '15 Dec 1988']
    ];
    var M = { pMonsoon: 1 / 3, gardener: [0.75, 0.25], random: 0.5 };   // gardener: P(on | dry season), P(on | monsoon)
    function rained(d) { return d[3] >= 1; }                      // a rain day: at least 1 mm
    function slippery(d) { return !!(d[2] || rained(d)); }       // wet from the sprinkler or the rain, and wet grass is slippery
    ['see', 'do'].forEach(function (ph) {
      var days = DAYS.filter(function (d) { return d[0] === ph; });
      [0, 1].forEach(function (mon) {
        [0, 1].forEach(function (on) {
          var pOn = ph === 'see' ? M.gardener[mon] : M.random, want = (mon ? M.pMonsoon : 1 - M.pMonsoon) * (on ? pOn : 1 - pOn);
          var got = days.filter(function (d) { return d[1] === mon && d[2] === on; }).length / days.length;
          if (Math.abs(got - want) > 1e-9) console.warn('garden: DAYS no longer split the seasons as the gardener / randomization would', ph, mon ? 'monsoon' : 'dry', on ? 'on' : 'off', got, want);
        });
      });
    });
    // rows of the table: See on / off, Do on / off; each day's cell is (row, season). Tiles sit in
    // their cell in the order the days are shown.
    var cell = [], ROWS = [['see', 1], ['see', 0], ['do', 1], ['do', 0]].map(function (q, ri) {
      var n = 0, slip = 0;
      DAYS.forEach(function (d, k) {
        if (d[0] !== q[0] || d[2] !== q[1]) return;
        cell[k] = { row: ri, col: d[1] }; n++; if (slippery(d)) slip++;
      });
      return { n: n, p: slip / n };
    });
    // The slide's aria-label and speaker notes quote these shares (100% vs 40% seeing, 100% vs 17% under randomization)
    var QUOTED = [1, 0.4, 1, 1 / 6];
    ROWS.forEach(function (row, ri) {
      if (Math.abs(row.p - QUOTED[ri]) > 1e-9) console.warn('garden: row ' + ri + ' now shows ' + pct(row.p) + '%, but the slide text quotes ' + pct(QUOTED[ri]) + '%');
    });

    // ---- timeline: a short lead-in, the See days, a pause to switch, the Do days, a hold ----
    var NSEE = DAYS.filter(function (d) { return d[0] === 'see'; }).length;
    var D = 1.5, VU = 0.85, DRAW = 0.4, LEAD = 0.25, SWITCH = 1.8, HOLD = 3.6;   // VU: when the day's verdict lands
    function dayStart(k) { return LEAD + k * D + (k >= NSEE ? SWITCH : 0); }
    var L = dayStart(DAYS.length) + HOLD, LAST = DAYS.length - 1;
    function at(T) {
      for (var k = LAST; k >= 0; k--) if (T >= dayStart(k)) {
        var u = T - dayStart(k);
        return u < D ? { k: k, u: u, d: DAYS[k] } : { k: k, u: u, d: null, gap: k === LAST ? 'hold' : 'switch' };
      }
      return { k: -1, u: T, d: null, gap: 'lead' };
    }
    var DO = '<span style="color:#f0a868;font-weight:700;">', SEE = '<span style="color:#9ab4dd;font-weight:700;">', DIM = '<span style="opacity:.75">';
    function caption(w) {
      if (w.gap === 'lead') return SEE + 'See</span> &middot; Mumbai, real rain<br>' + DIM + 'the gardener decides, by the season</span>';
      if (w.gap === 'switch') return DO + 'Now do, at random</span><br>' + DIM + 'randomization sets the sprinkler, whatever the season</span>';
      if (w.gap === 'hold') return 'Same city, same seasons &mdash;<br>' + DIM + 'only who decides changed</span>';
      var d = w.d, head = ' &middot; ' + d[4] + ' &middot; ' + (d[1] ? 'monsoon' : 'dry season') + ', ' + (d[3] ? Math.round(d[3]) + ' mm' : 'no rain') + '<br>';
      // "so" when the gardener follows the season, "but" on the days they don't -- the decision depends on the season
      if (d[0] === 'see') return SEE + 'See</span>' + head + DIM + (d[1] ? (d[2] ? 'monsoon, but the gardener waters anyway' : 'monsoon, so the gardener skips')
        : (d[2] ? 'sunny, so the gardener waters' : 'sunny, but the gardener skips a day')) + '</span>';
      var o = d[2] ? 'on' : 'off';
      return DO + 'Do</span>' + head + DIM + 'randomized: ' + o + ' &rarr; </span>' + DO + 'do(sprinkler = ' + o + ')</span>';
    }

    // ---- HTML overlay: night dimmer, verdict tag, caption (bottom-left), data-table panel (right) ----
    var el = overlay(canvas), PANEL_W = 234, YEL = '#f2cc3d', GREY = '#6b727d';
    var night = el('div', 'position:absolute;left:0;top:0;right:0;bottom:0;border-radius:8px;background:#000;opacity:0;pointer-events:none;');
    var tag = el('div', 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);font-size:12.5px;font-weight:700;padding:1px 7px;' +
      'border-radius:4px;white-space:nowrap;pointer-events:none;opacity:0;');
    // on Do days a random draw, not a person, sets the sprinkler: this badge flickers ON / OFF above it, then settles
    var draw = el('div', 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);font-size:13px;font-weight:700;padding:1px 9px 2px;' +
      'border-radius:5px;white-space:nowrap;pointer-events:none;opacity:0;background:#f0a868;color:#1a1a1a;text-align:center;line-height:1.1;');
    // the caption stops short of the panel: left 10px + 16px of padding + a 14px gap
    var cap = el('div', CAPTION + 'max-width:calc(100% - ' + (PANEL_W + 40) + 'px);top:auto;bottom:7px;');
    var panel = el('div', 'position:absolute;right:7px;top:7px;bottom:7px;width:' + PANEL_W + 'px;box-sizing:border-box;padding:6px 10px;' +
      'background:rgba(20,22,26,0.84);border-radius:6px;font-size:12.5px;line-height:1.22;color:#cfd4dc;pointer-events:none;');
    var TILE = 'display:inline-block;width:9px;height:9px;border-radius:2px;box-sizing:border-box;vertical-align:-1px;';
    var TROW = 'display:flex;align-items:center;margin:2px 0;', LAB = 'width:44px;white-space:nowrap;',
      DRY = 'width:70px;display:flex;gap:2px;', RAINY = 'width:44px;display:flex;gap:2px;padding-left:5px;border-left:1px solid #3a404a;',
      VAL = 'margin-left:auto;font-variant-numeric:tabular-nums;font-weight:600;color:#fff;';
    el('div', 'font-weight:700;color:#fff;font-size:13.5px;', 'P(grass slippery)', panel);
    el('div', 'opacity:.62;font-size:11.5px;', 'one tile per day: <span style="' + TILE + 'background:' + YEL + ';"></span> slippery ' +
      '<span style="' + TILE + 'background:' + GREY + ';"></span> not', panel);
    var hdr = el('div', TROW + 'margin-top:4px;font-size:11px;opacity:.62;', null, panel);
    el('span', LAB, '', hdr); el('span', DRY, 'dry', hdr); el('span', RAINY, 'monsoon', hdr); el('span', 'margin-left:auto;', 'slippery', hdr);
    function head(title, col) { el('div', 'margin-top:3px;font-weight:700;color:' + col + ';', title, panel); }
    function row(label, ri, col) {
      var rw = el('div', TROW, null, panel);
      el('span', LAB + (col ? 'color:' + col + ';' : ''), label, rw);
      var cols = [el('span', DRY, null, rw), el('span', RAINY, null, rw)];
      var val = el('span', VAL, '', rw);
      return { rw: rw, cols: cols, val: val, tiles: [], tx: '', op: '' };
    }
    function verdict() { return el('div', 'font-size:11.5px;opacity:0;transition:opacity .4s;margin-top:1px;line-height:1.2;', '', panel); }
    head('See &middot; gardener decides', '#9ab4dd');
    var R = [row('on', 0), row('off', 1)], vSee = verdict();
    head('Do &middot; randomized', '#f0a868');
    R.push(row('do(on)', 2, '#f0c49a'), row('do(off)', 3, '#f0c49a')); var vDo = verdict();
    // one tile element per day, created in its cell in arrival order
    var tileOf = DAYS.map(function (d, k) { var c = cell[k]; return el('span', TILE, null, R[c.row].cols[c.col]); });
    var dSee = pct(ROWS[0].p) - pct(ROWS[1].p), dDo = pct(ROWS[2].p) - pct(ROWS[3].p);
    function pts(d) { return (d > 0 ? '+' : '') + d + (Math.abs(d) === 1 ? ' pt' : ' pts'); }
    vSee.innerHTML = 'on &minus; off: <b style="color:#fff">' + pts(dSee) + '</b><br><span style="opacity:.7">its off days are mostly monsoon</span>';
    vDo.innerHTML = 'on &minus; off: <b style="color:#f0a868">' + pts(dDo) + '</b><br><span style="opacity:.7">both rows get the same seasons</span>';
    var TILE_ST = { pend: 'border:1.5px solid #3a404a;background:transparent;', slip: 'border:1.5px solid ' + YEL + ';background:' + YEL + ';',
      not: 'border:1.5px solid ' + GREY + ';background:' + GREY + ';' };

    // ---- 3-D garden ----
    var LX = 2.6, LZ = 1.2, SPR = [0, 0], SIGN = [1.45, 0.38], r = rng(3), i;
    var RX = LX - Math.abs(SPR[0]) - 0.1, RZ = LZ - Math.abs(SPR[1]) - 0.08;   // the ellipse the spray lands in
    var bgDry = new THREE.Color(0x241f19), bgWet = new THREE.Color(0x161a21);
    scene.background = bgDry.clone();
    var soil = new THREE.Mesh(new THREE.BoxGeometry(LX * 2, 0.12, LZ * 2), new THREE.MeshBasicMaterial({ color: 0x3a4d2c }));
    soil.position.y = -0.06; scene.add(soil);
    // How much of the sprinkler's water reaches (x, z): all of the ellipse the spray lands in, a little beyond, not the corners.
    function reach(x, z) { var d = Math.hypot((x - SPR[0]) / RX, (z - SPR[1]) / RZ); return 1 - smooth((d - 1) / 0.3); }
    // grass blades
    var NB = 1500, bp = [], bc = new Float32Array(NB * 6), blades = [];
    for (i = 0; i < NB; i++) {
      var x = (r() * 2 - 1) * LX * 0.98, z = (r() * 2 - 1) * LZ * 0.96, hgt = 0.04 + 0.06 * r();
      bp.push(x, 0, z, x + (r() - 0.5) * 0.05, hgt, z + (r() - 0.5) * 0.05); blades.push({ p: reach(x, z), tone: 0.85 + 0.3 * r() });
    }
    var bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bgeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    scene.add(new THREE.LineSegments(bgeo, new THREE.LineBasicMaterial({ vertexColors: true })));
    // wet sheen (additive, so it only ever brightens)
    var sheen = new THREE.PlaneGeometry(LX * 2, LZ * 2, 52, 24); sheen.rotateX(-Math.PI / 2);
    var shc = new Float32Array(sheen.attributes.position.count * 3), shp = [];
    for (i = 0; i < sheen.attributes.position.count; i++) shp.push(reach(sheen.attributes.position.getX(i), sheen.attributes.position.getZ(i)));
    sheen.setAttribute('color', new THREE.BufferAttribute(shc, 3));
    var sheenMesh = new THREE.Mesh(sheen, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sheenMesh.position.y = 0.012; scene.add(sheenMesh);
    // sun and cloud
    var sun = new THREE.Group(), sunCore = sphere(0.26, COL.o, 20), sunGlow = sphere(0.46, COL.o, 20);
    sunGlow.material.transparent = true; sunCore.material.transparent = true;
    sun.add(sunCore); sun.add(sunGlow); sun.position.set(-1.5, 1.5, -1.1); scene.add(sun);
    var cloud = new THREE.Group(), puffs = [];
    [[-2.0, 0, 0.32], [-1.45, 0.12, 0.42], [-0.85, 0.02, 0.36], [-0.25, 0.14, 0.46], [0.4, 0.03, 0.38], [1.0, 0.13, 0.44], [1.65, 0, 0.34], [2.15, 0.06, 0.28]].forEach(function (c) {
      var p = sphere(c[2], 0x8f97a3, 16); p.material.transparent = true; p.position.set(c[0], c[1], (r() - 0.5) * 0.3); cloud.add(p); puffs.push(p);
    });
    cloud.position.set(0, 1.62, -0.8); scene.add(cloud);
    // rain streaks
    var NR = 260, rp = new Float32Array(NR * 6), drops = [];
    for (i = 0; i < NR; i++) drops.push({ x: (r() * 2 - 1) * LX, z: (r() * 2 - 1) * LZ, y: r() * 1.55, v: 3.8 + r() * 1.2 });
    var rgeo = new THREE.BufferGeometry(); rgeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    var rain = new THREE.LineSegments(rgeo, new THREE.LineBasicMaterial({ color: 0x9ab8ec, transparent: true, opacity: 0 }));
    rain.frustumCulled = false; scene.add(rain);
    // sprinkler, its supply hose and the tap
    var grey = 0x9aa0aa;
    var post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.18, 10), new THREE.MeshBasicMaterial({ color: grey }));
    post.position.set(SPR[0], 0.09, SPR[1]); scene.add(post);
    var sprinklerHead = sphere(0.055, 0xc9ced6, 12); sprinklerHead.position.set(SPR[0], 0.19, SPR[1]); scene.add(sprinklerHead);
    var hoseCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(-2.7, 0.2, -1.12), new THREE.Vector3(-2.6, 0.03, -1.0), new THREE.Vector3(-1.5, 0.03, -0.98), new THREE.Vector3(-0.6, 0.03, -0.55), new THREE.Vector3(SPR[0] - 0.05, 0.03, SPR[1] - 0.05)]);
    var hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 60, 0.024, 6), new THREE.MeshBasicMaterial({ color: 0x5f8f5a }));
    scene.add(hose);
    var tap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.1), new THREE.MeshBasicMaterial({ color: grey }));
    tap.position.set(-2.78, 0.21, -1.15); scene.add(tap);
    var tapRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32), new THREE.MeshBasicMaterial({ color: COL.o, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    tapRing.rotation.x = -Math.PI / 2; tapRing.position.set(-2.78, 0.02, -1.15); scene.add(tapRing);
    // spray droplets: parabolic arcs landing all over the lawn (an ellipse inside its edges)
    var NS = 220, spp = new Float32Array(NS * 3), spray = [], FLY = 0.75, G = 6;
    for (i = 0; i < NS; i++) spray.push({ born: -10, ang: 0, rad: 0 });
    var sgeo = new THREE.BufferGeometry(); sgeo.setAttribute('position', new THREE.BufferAttribute(spp, 3));
    var sprayPts = new THREE.Points(sgeo, new THREE.PointsMaterial({ color: COL.t, size: 0.05, transparent: true, opacity: 0.95 }));
    sprayPts.frustumCulled = false; scene.add(sprayPts);
    // Grass slippery: a yellow A-frame caution sign that springs up on slippery days
    var sign = new THREE.Group(), SH = 0.56, TILT = 0.2, signFace = document.createElement('canvas');
    signFace.width = 128; signFace.height = 176;
    (function (g) {
      g.fillStyle = YEL; g.fillRect(0, 0, 128, 176); g.strokeStyle = '#1a1a1a'; g.lineWidth = 8; g.strokeRect(6, 6, 116, 164);
      g.lineJoin = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(64, 30); g.lineTo(112, 122); g.lineTo(16, 122); g.closePath(); g.stroke();
      g.fillStyle = '#1a1a1a'; g.fillRect(58, 58, 12, 38); g.fillRect(58, 102, 12, 11);
    })(signFace.getContext('2d'));
    [-1, 1].forEach(function (side) {   // side -1: the front leaf, facing the camera; +1: the back leaf
      var pv = new THREE.Group(); pv.position.y = SH * Math.cos(TILT); pv.rotation.x = side * TILT;
      var leaf = new THREE.Mesh(new THREE.BoxGeometry(0.38, SH, 0.014), new THREE.MeshBasicMaterial({ color: YEL })); leaf.position.y = -SH / 2; pv.add(leaf);
      if (side < 0) {
        var face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, SH * 0.97), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(signFace) }));
        face.position.set(0, -SH / 2, 0.009); pv.add(face);
      }
      sign.add(pv);
    });
    sign.position.set(SIGN[0], 0, SIGN[1]); sign.rotation.y = -0.3; sign.visible = false; scene.add(sign);
    function backOut(x) { x = clamp01(x); var c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }

    var state = { sprWet: 0, rainWet: 0, rainAmt: 0, rainyS: 0 }, prevT = 0;
    // Grass and sheen wetness at a spot p of the sprinkler's reach: rain everywhere, the sprinkler where it reaches.
    function wet(p) { return 1 - (1 - state.sprWet * p) * (1 - state.rainWet); }
    function clearAll() { spray.forEach(function (d) { d.born = -10; }); state.sprWet = state.rainWet = state.rainAmt = state.rainyS = 0; }
    function approach(v, target, up, down, dt) { return v + (target - v) * Math.min(1, (target > v ? up : down) * dt); }
    var dryG = new THREE.Color(0x88a64c), wetG = new THREE.Color(0x2c8a82), tmp = new THREE.Color(), sheenC = new THREE.Color(COL.b), proj = new THREE.Vector3();
    var lastCap = '', lastTag = '', lastTagOp = '', lastNight = '', lastDraw = '', lastDrawOp = '', lastSW = -1, lastRW = -1, sheenOff = false;

    // ---- the causal diagram beside the canvas: each day lights up in causal order -- the season, then the decision
    //      (the gardener's, or the random draw's) and the rain, then wet grass, then slippery. Colours match the garden.
    var dag = canvas.dataset.dag ? document.getElementById(canvas.dataset.dag) : null, dagKey = '', dagRef = {};
    if (dag && !(dag.querySelector('[data-p="see"]') && dag.querySelector('[data-p="do"]'))) {
      console.warn('garden: diagram #' + canvas.dataset.dag + ' needs data-p="see" and data-p="do" groups; not lighting it'); dag = null;
    }
    if (dag) ['see', 'do'].forEach(function (p) {
      var g = dag.querySelector('[data-p="' + p + '"]'), r = dagRef[p] = { g: g, n: {}, e: {} };
      Array.prototype.forEach.call(g.querySelectorAll('[data-n]'), function (n) { r.n[n.dataset.n] = { g: n, ell: n.querySelector('ellipse'), txt: n.querySelector('text') }; });
      Array.prototype.forEach.call(g.querySelectorAll('[data-e]'), function (e) { r.e[e.dataset.e] = e; });
    });
    var NODE = { base: ['#3f6aa0', '#fff'], dry: ['#a8793a', '#fff'], monsoon: ['#6b7686', '#fff'], yes: ['#2f8a80', '#fff'],   // sun, cloud, water
      no: ['#262a31', '#9aa0aa'], rain: ['#5b93dd', '#fff'], slip: [YEL, '#1a1a1a'] };                                       // dry, rain, the sign
    function paintNode(r, n, look, op) {
      var nd = r.n[n]; if (!nd) return;
      if (look) { nd.ell.setAttribute('fill', NODE[look][0]); nd.txt.setAttribute('fill', NODE[look][1]); }
      nd.g.setAttribute('opacity', op);
    }
    function dagPaint(w) {
      if (!dag) return;
      var d = w.d, u = w.u, ph = d ? d[0] : null;
      // when each node's value is settled: rain at dawn (nature does not wait for the draw), the decision when the gardener
      // or the random draw makes it, wet grass once water has landed, slippery at the day's verdict
      var on = !!(d && d[2]), rain = !!(d && rained(d)), wetToday = on || rain;
      var tRain = 0.15, tDecide = ph === 'do' ? DRAW : 0.15, tWet = rain ? 0.45 : tDecide + 0.3;
      var seen = d ? [u >= 0, u >= tRain, u >= tDecide, u >= tWet, u >= VU] : [];
      var key = (d ? w.k : w.gap) + ':' + seen.join();
      if (key === dagKey) return; dagKey = key;
      var focus = d ? ph : w.gap === 'lead' ? 'see' : w.gap === 'switch' ? 'do' : null;
      ['see', 'do'].forEach(function (p) {
        var r = dagRef[p], live = !!(d && ph === p);
        r.g.setAttribute('opacity', !focus || focus === p ? '1' : '0.3');
        if (!live) {   // resting look: the plain diagram
          ['season', 'rain', 'sprinkler', 'wet', 'slip'].forEach(function (n) { paintNode(r, n, 'base', '1'); });
          if (p === 'see') paintNode(r, 'decider', 'base', '1');
          Object.keys(r.e).forEach(function (e) { r.e[e].setAttribute('opacity', '1'); });
          return;
        }
        function once(ok, look) { return ok ? [look, '1'] : ['base', '0.4']; }   // a node shows its value once settled
        [['season', once(seen[0], d[1] ? 'monsoon' : 'dry')], ['rain', once(seen[1], rain ? 'rain' : 'no')],
         ['sprinkler', once(seen[2], on ? 'yes' : 'no')], ['wet', once(seen[3], wetToday ? 'yes' : 'no')],
         ['slip', once(seen[4], wetToday ? 'slip' : 'no')]].forEach(function (x) { paintNode(r, x[0], x[1][0], x[1][1]); });
        if (p === 'see') { var dz = once(seen[2], on ? 'yes' : 'no'); paintNode(r, 'decider', dz[0], dz[1]); }
        else paintNode(r, 'decider', null, '1');   // randomization keeps its orange
        var lit = { 'season-decider': seen[2], 'decider-sprinkler': seen[2], 'season-rain': seen[1] && rain,
          'sprinkler-wet': on && u >= tDecide + 0.3, 'rain-wet': rain && seen[3], 'wet-slip': seen[4] && wetToday };
        Object.keys(r.e).forEach(function (e) { r.e[e].setAttribute('opacity', lit[e] ? '1' : '0.22'); });
      });
    }
    return {
      reset: function () { clearAll(); lastSW = -1; dagKey = ''; dagPaint({ k: -1, u: 0, d: null, gap: 'lead' }); },
      update: function (t, dt) {
        var T = t % L, w = at(T), d = w.d, u = w.u;
        if (T < prevT) { clearAll(); lastSW = -1; }   // loop wrap: start the next loop on a dry lawn, as the caption says
        prevT = T;
        // frame the garden in the part of the canvas the panel doesn't cover (first, so labels can be projected)
        // H is the half-height in view; widen it if needed so the free part still spans 2.25 world units each side of the lawn's centre
        var cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1, frac = (PANEL_W + 10) / cw, el2 = 0.6;
        var H = Math.max(1.7, 2.25 / ((1 - frac) * camera.aspect));
        var dist = H / Math.tan(camera.fov * Math.PI / 360), shift = frac * H * camera.aspect;
        camera.position.set(shift, 0.7 + Math.sin(el2) * dist, 0.2 + Math.cos(el2) * dist);
        camera.lookAt(shift, 0.7, 0.2); camera.updateMatrixWorld();

        var monsoon = d ? d[1] : 0, raining = d && rained(d) ? 1 : 0, sprOn = !!(d && d[2]), drawn = !!(d && d[0] === 'do');
        var go = drawn ? DRAW + 0.03 : 0.08, spraying = sprOn && u > go && u < D - 0.25;   // the draw must settle before the water flows
        state.rainyS = approach(state.rainyS, monsoon, 2.5, 2.5, dt);    // sky: the season
        state.rainAmt = approach(state.rainAmt, raining, 3.0, 3.0, dt);  // streaks and wet grass: that day's real rain
        state.rainWet = approach(state.rainWet, raining, 2.5, 6.0, dt);
        if (!sprOn) state.sprWet = approach(state.sprWet, 0, 0, 6.0, dt);   // a dry day dries the lawn well before its verdict
        else if (u > go + 0.04) state.sprWet = approach(state.sprWet, 1, 4.0, 0, dt);
        var html = caption(w); if (html !== lastCap) { cap.innerHTML = html; lastCap = html; }
        dagPaint(w);

        // ---- panel: each day's tile lands in its cell with its verdict; a row's share shows once all its days are in ----
        var landed = [0, 0, 0, 0];
        DAYS.forEach(function (dd, k) {
          var age = T - dayStart(k) - VU, st = age < 0 ? 'pend' : slippery(dd) ? 'slip' : 'not';
          if (age >= 0) landed[cell[k].row]++;
          var sc = age >= 0 && age < 0.4 ? (1 + 0.8 * (1 - smooth(age / 0.4))).toFixed(2) : '1', key = st + sc;
          if (key !== tileOf[k].key) { tileOf[k].key = key; tileOf[k].style.cssText = TILE + TILE_ST[st] + 'transform:scale(' + sc + ');'; }
        });
        R.forEach(function (row, ri) {
          var tx = landed[ri] === ROWS[ri].n ? pct(ROWS[ri].p) + '%' : '', op = d && cell[w.k].row === ri ? '1' : '0.72';
          if (tx !== row.tx) { row.val.textContent = tx; row.tx = tx; }
          if (op !== row.op) { row.rw.style.opacity = op; row.op = op; }
        });
        var os = T > dayStart(NSEE - 1) + VU + 0.5 ? '1' : '0', od = T > dayStart(LAST) + VU + 0.5 ? '1' : '0';
        if (vSee.style.opacity !== os) vSee.style.opacity = os;
        if (vDo.style.opacity !== od) vDo.style.opacity = od;

        // ---- sky, sun, cloud, rain ----
        scene.background.copy(bgDry).lerp(bgWet, state.rainyS);
        sunCore.material.opacity = 1 - state.rainyS; sunGlow.material.opacity = 0.16 * (1 - state.rainyS);
        sun.position.y = 1.5 + 0.25 * state.rainyS; sunGlow.scale.setScalar(1 + 0.06 * Math.sin(t * 3));
        puffs.forEach(function (p) { p.material.opacity = 0.92 * state.rainyS; });
        cloud.position.x = (1 - state.rainyS) * -0.8;
        rain.visible = state.rainAmt > 0.003;
        if (rain.visible) {
          for (i = 0; i < NR; i++) {
            var dr = drops[i]; dr.y -= dr.v * dt; if (dr.y < 0) { dr.y += 1.55; dr.x = (r() * 2 - 1) * LX; dr.z = (r() * 2 - 1) * LZ; }
            var o = i * 6; rp[o] = dr.x; rp[o + 1] = dr.y; rp[o + 2] = dr.z; rp[o + 3] = dr.x + 0.03; rp[o + 4] = dr.y + 0.17; rp[o + 5] = dr.z;
          }
          rgeo.attributes.position.needsUpdate = true; rain.material.opacity = 0.75 * state.rainAmt;
        }
        // ---- the random draw: flickers ON / OFF at dawn on Do days, settles on the day's setting, then fades ----
        var dOpN = drawn ? smooth(u / 0.08) * (1 - smooth((u - (VU + 0.05)) / 0.3)) : 0, dOp = dOpN > 0.005 ? dOpN.toFixed(2) : '0';
        var dHtml = drawn ? '<span style="font-size:10px;font-weight:600;opacity:.75;">random</span><br>' +
          ((u < DRAW ? Math.floor(u / 0.07) % 2 === 0 : d[2]) ? 'ON' : 'OFF') : lastDraw;
        if (dHtml !== lastDraw) { draw.innerHTML = dHtml; lastDraw = dHtml; }
        if (dOp !== lastDrawOp) { draw.style.opacity = dOp; lastDrawOp = dOp; }
        if (dOp !== '0') {
          proj.set(SPR[0], 0.62, SPR[1]).project(camera);
          draw.style.left = ((proj.x + 1) / 2 * cw).toFixed(1) + 'px'; draw.style.top = ((1 - proj.y) / 2 * ch).toFixed(1) + 'px';
        }
        // ---- spray ----
        var spin = t * 1.7, emit = spraying ? 300 : 0, k = 0, sp;
        for (i = 0; i < NS && emit; i++) {
          sp = spray[i];
          if (t - sp.born > FLY && r() < emit * dt / NS * 4) { sp.born = t; sp.ang = spin + (r() - 0.5) * 1.4 + (r() < 0.5 ? 0 : Math.PI); sp.rad = 0.2 + 0.8 * Math.sqrt(r()); }
        }
        var vy = (0.5 * G * FLY * FLY - 0.19) / FLY;
        for (i = 0; i < NS; i++) {
          sp = spray[i]; var tau = t - sp.born;
          if (tau >= 0 && tau < FLY) {
            var fl = tau / FLY; spp[k * 3] = SPR[0] + Math.cos(sp.ang) * RX * sp.rad * fl; spp[k * 3 + 1] = 0.19 + vy * tau - 0.5 * G * tau * tau; spp[k * 3 + 2] = SPR[1] + Math.sin(sp.ang) * RZ * sp.rad * fl; k++;
          }
        }
        sgeo.setDrawRange(0, k); sgeo.attributes.position.needsUpdate = true;
        // Do: tap and hose glow orange while randomization, not the gardener, sets the sprinkler
        var forced = drawn || w.gap === 'switch' ? 1 : 0;
        tap.material.color.setHex(forced ? COL.o : grey); hose.material.color.setHex(forced ? 0xc98b55 : 0x5f8f5a);
        tapRing.material.opacity = forced * (0.55 + 0.35 * Math.sin(t * 5)); tapRing.scale.setScalar(1 + 0.25 * Math.sin(t * 5));
        // ---- Grass wet: grass colour and sheen ----
        if (Math.abs(state.sprWet - lastSW) + Math.abs(state.rainWet - lastRW) > 0.002 || lastSW < 0) {
          lastSW = state.sprWet; lastRW = state.rainWet;
          var avgW = 0;
          for (i = 0; i < NB; i++) {
            var b = blades[i], ww = wet(b.p), o6 = i * 6; avgW += ww;
            tmp.copy(dryG).lerp(wetG, ww).multiplyScalar(b.tone);
            bc[o6] = tmp.r * 0.55; bc[o6 + 1] = tmp.g * 0.55; bc[o6 + 2] = tmp.b * 0.55; bc[o6 + 3] = tmp.r; bc[o6 + 4] = tmp.g; bc[o6 + 5] = tmp.b;
          }
          bgeo.attributes.color.needsUpdate = true;
          soil.material.color.setHex(0x3a4d2c).lerp(tmp.setHex(0x1f3a3c), avgW / NB);
        }
        var dry = state.sprWet < 0.003 && state.rainWet < 0.003;
        if (!dry || !sheenOff) {
          for (i = 0; i < shp.length; i++) {
            var sw = dry ? 0 : wet(shp[i]), glint = sw * (0.22 + 0.06 * Math.sin(t * 2 + i * 0.37));
            shc[i * 3] = sheenC.r * glint; shc[i * 3 + 1] = sheenC.g * glint; shc[i * 3 + 2] = sheenC.b * glint;
          }
          sheen.attributes.color.needsUpdate = true; sheenOff = dry;
        }
        // ---- Grass slippery: the day's verdict -- the sign springs up on slippery days; a tag names wet and slippery ----
        var shown = d && u >= VU, out = d ? smooth((u - (D - 0.22)) / 0.17) : 1, slip = !!(d && slippery(d));
        var s = shown && slip ? backOut((u - VU) / 0.3) * (1 - out) : 0;
        sign.visible = s > 0.002; if (sign.visible) sign.scale.setScalar(s);
        var tagHtml = shown ? (slip ? 'wet &middot; slippery' : 'dry &middot; not slippery') : lastTag;
        if (tagHtml !== lastTag) {
          lastTag = tagHtml;
          tag.innerHTML = tagHtml;
          tag.style.background = slip ? YEL : 'rgba(34,38,46,0.9)'; tag.style.color = slip ? '#1a1a1a' : '#cfd4dc';
        }
        var to = shown ? (smooth((u - VU) / 0.15) * (1 - out)).toFixed(2) : '0';
        if (to !== lastTagOp) { tag.style.opacity = to; lastTagOp = to; }
        if (shown) {
          proj.set(SIGN[0], SH + 0.22, SIGN[1]).project(camera);
          tag.style.left = ((proj.x + 1) / 2 * cw).toFixed(1) + 'px'; tag.style.top = ((1 - proj.y) / 2 * ch).toFixed(1) + 'px';
        }
        // ---- night between consecutive days, so each day reads as its own ----
        var dawn = d && w.k !== 0 && w.k !== NSEE ? 1 - smooth(u / 0.2) : 0, dusk = d && w.k !== NSEE - 1 && w.k !== LAST ? smooth((u - (D - 0.2)) / 0.2) : 0;
        var no = (0.24 * Math.max(dawn, dusk)).toFixed(3);
        if (no !== lastNight) { night.style.opacity = no; lastNight = no; }
      }
    };
  };

  // 9. System 1 / System 2: a crystal of knowledge. Familiar questions flash straight through it
  //    (System 1: one fast pass of inference). A novel question has nowhere to go, so the crystal
  //    slowly grows towards it (System 2: learning). Once grown, that question flashes through too.
  scenes.crystal = function (scene, camera, canvas) {
    fog(scene);
    var el = overlay(canvas), cap = el('div', CAPTION + 'max-width:80%;'), lastCap = '';
    var SP = 0.36, group = new THREE.Group(), r = rng(13), DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    scene.add(group);
    var MAXE = 1200, epos = new Float32Array(MAXE * 6), ecol = new Float32Array(MAXE * 6);
    var eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(epos, 3)); eg.setAttribute('color', new THREE.BufferAttribute(ecol, 3));
    var elines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ vertexColors: true }));
    elines.frustumCulled = false; group.add(elines);
    var nodeGeo = new THREE.SphereGeometry(0.06, 10, 10), nodes, index, adj, edges;
    var baseN = new THREE.Color(0x7396d0), baseE = new THREE.Color(0x44587c), fresh = new THREE.Color(COL.t), tmp = new THREE.Color();
    function key(c) { return c.join(','); }
    function addNode(c, born) {
      var m = new THREE.Mesh(nodeGeo, new THREE.MeshBasicMaterial({ color: baseN }));
      m.position.set(c[0] * SP, c[1] * SP, c[2] * SP); group.add(m);
      var n = { c: c, m: m, born: born, id: nodes.length };
      nodes.push(n); index[key(c)] = n; adj.push([]);
      DIRS.forEach(function (d) {
        var o = index[key([c[0] + d[0], c[1] + d[1], c[2] + d[2]])];
        if (o && edges.length < MAXE) { edges.push({ a: n, b: o, born: born }); adj[n.id].push(o.id); adj[o.id].push(n.id); }
      });
      return n;
    }
    function build() {
      if (nodes) nodes.forEach(function (n) { group.remove(n.m); n.m.material.dispose(); });
      nodes = []; index = {}; adj = []; edges = [];
      for (var x = -5; x <= 5; x++) for (var y = -3; y <= 3; y++) for (var z = -3; z <= 3; z++) {
        var q = (x / 4.4) * (x / 4.4) + (y / 3.0) * (y / 3.0) + (z / 2.4) * (z / 2.4);
        if (q <= 1 - 0.12 * r()) addNode([x, y, z], null);
      }
    }
    function surface(sign) {   // nodes on the left (-1) or right (+1) face of the original crystal
      var best = {};
      nodes.forEach(function (n) {
        if (n.born !== null) return;
        var k2 = n.c[1] + ',' + n.c[2], b = best[k2];
        if (!b || sign * n.c[0] > sign * b.c[0]) best[k2] = n;
      });
      return Object.keys(best).map(function (k2) { return best[k2]; }).filter(function (n) { return Math.abs(n.c[1]) <= 1 && Math.abs(n.c[2]) <= 1; });
    }
    function bfs(a, b) {
      var prev = {}, seen = {}, q = [a.id]; seen[a.id] = 1;
      while (q.length) {
        var u = q.shift(); if (u === b.id) break;
        var nb = adj[u].slice();
        for (var fy = nb.length - 1; fy > 0; fy--) { var sw = Math.floor(r() * (fy + 1)), tv = nb[fy]; nb[fy] = nb[sw]; nb[sw] = tv; }   // Fisher-Yates
        nb.forEach(function (v) { if (!seen[v]) { seen[v] = 1; prev[v] = u; q.push(v); } });
      }
      if (!seen[b.id]) return null;
      var path = [], cur = b.id;
      while (cur !== undefined) { path.unshift(nodes[cur]); cur = prev[cur]; }
      return path;
    }
    // sparks: a query travelling a polyline, leaving a glowing wake
    var sparks = [], near = [];
    // Sparks come and go every second, so they share geometry and materials instead of leaking them.
    var sparkGeo = new THREE.SphereGeometry(0.085, 12, 12), sparkHaloGeo = new THREE.SphereGeometry(0.17, 12, 12);
    var sparkMat = new THREE.MeshBasicMaterial({ color: COL.o }), sparkHaloMat = new THREE.MeshBasicMaterial({ color: COL.o, transparent: true, opacity: 0.3 });
    var novelGeo = new THREE.SphereGeometry(0.09, 12, 12), novelHaloGeo = new THREE.SphereGeometry(0.2, 12, 12);
    var novelMat = new THREE.MeshBasicMaterial({ color: 0xffffff }), novelHaloMat = new THREE.MeshBasicMaterial({ color: COL.t, transparent: true, opacity: 0.35 });
    function spark(points, dur, color) {
      var m = new THREE.Mesh(sparkGeo, sparkMat), halo = new THREE.Mesh(sparkHaloGeo, sparkHaloMat);
      m.add(halo); group.add(m);
      var lg = new THREE.BufferGeometry().setFromPoints(points);
      var line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: 0 }));
      line.frustumCulled = false; group.add(line);
      var lens = [0]; for (var k = 1; k < points.length; k++) lens.push(lens[k - 1] + points[k].distanceTo(points[k - 1]));
      sparks.push({ m: m, line: line, pts: points, lens: lens, t0: now, dur: dur });
    }
    function dropSpark(s) {
      group.remove(s.m); group.remove(s.line); s.line.geometry.dispose(); s.line.material.dispose();
    }
    function along(s, f, out) {
      var d = f * s.lens[s.lens.length - 1], k = 1;
      while (k < s.lens.length - 1 && s.lens[k] < d) k++;
      var a = s.pts[k - 1], b = s.pts[k], seg = s.lens[k] - s.lens[k - 1] || 1;
      return out.copy(a).lerp(b, (d - s.lens[k - 1]) / seg);
    }
    function pos(n) { return n.m.position.clone(); }
    function familiar(forceExit) {
      var ins = surface(-1), outs = surface(1), a = ins[Math.floor(r() * ins.length)], b = forceExit || outs[Math.floor(r() * outs.length)];
      var path = bfs(a, b); if (!path) return;
      var pts = [pos(a).add(new THREE.Vector3(-1.0, 0, 0))].concat(path.map(pos));
      var out = forceExit ? pos(b).normalize().multiplyScalar(1.0) : new THREE.Vector3(1.0, 0, 0);
      pts.push(pos(b).add(out));
      spark(pts, 0.75, COL.o);
    }
    // novel question: where it sits, and the lattice cells that learning will add to reach it
    var TARGETS = [[7, 2, 0], [-7, -2, 1], [2, 5, -1]], loop = -1, novel = null, plan = null, probes = [];
    for (var pi = 0; pi < 3; pi++) {
      var pl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: COL.t, transparent: true, opacity: 0 }));
      pl.frustumCulled = false; group.add(pl); probes.push(pl);
    }
    function planGrowth(T) {
      var best = null, bd = 1e9;
      nodes.forEach(function (n) { var d = Math.hypot(n.c[0] - T[0], n.c[1] - T[1], n.c[2] - T[2]); if (d < bd) { bd = d; best = n; } });
      var cur = best.c.slice(), cells = [], seen = {};
      while (cur[0] !== T[0] || cur[1] !== T[1] || cur[2] !== T[2]) {
        var ax = 0; for (var k = 1; k < 3; k++) if (Math.abs(T[k] - cur[k]) > Math.abs(T[ax] - cur[ax])) ax = k;
        cur[ax] += Math.sign(T[ax] - cur[ax]); cells.push(cur.slice()); seen[key(cur)] = 1;
        if (r() < 0.55) {
          var d = DIRS[Math.floor(r() * 6)], sc = [cur[0] + d[0], cur[1] + d[1], cur[2] + d[2]];
          if (!index[key(sc)] && !seen[key(sc)] && d[ax] === 0) { cells.push(sc); seen[key(sc)] = 1; }
        }
      }
      var tp = new THREE.Vector3(T[0] * SP, T[1] * SP, T[2] * SP);
      return { cells: cells, done: 0, target: T, tp: tp, outward: tp.clone().normalize() };
    }
    var now = 0, LOOP = 15, fired = {}, EARLY = [0.3, 1.2, 2.1, 3.0, 3.9], LATE = [11.7, 12.6, 13.5];
    function once(k, fn) { if (!fired[k]) { fired[k] = 1; fn(); } }
    function dropNovel() { if (novel) { group.remove(novel.m); novel = null; } }
    function start() { build(); sparks.forEach(dropSpark); sparks = []; loop = -1; dropNovel(); plan = null; fired = {}; }
    start();
    return {
      reset: start,
      update: function (t) {
        now = t;
        var L = Math.floor(t / LOOP), tau = t % LOOP, text;
        if (L !== loop || !plan) {
          loop = L; fired = {};
          if (L > 0 && L % 3 === 0) build();
          dropNovel(); plan = planGrowth(TARGETS[L % 3]);
        }
        for (var ka = 0; ka < EARLY.length; ka++) if (tau > EARLY[ka] && !fired['a' + ka]) { fired['a' + ka] = 1; familiar(); }
        var tgt = plan.target, tp = plan.tp, outward = plan.outward;
        if (tau > 4.6) once('novel', function () {
          var m = new THREE.Mesh(novelGeo, novelMat), halo = new THREE.Mesh(novelHaloGeo, novelHaloMat);
          m.add(halo); group.add(m); novel = { m: m, halo: halo, from: tp.clone().add(outward.clone().multiplyScalar(1.2)) };
        });
        if (novel) {
          var arrive = smooth((tau - 4.6) / 0.9), gone = tau > 10.7;
          novel.m.visible = !gone;
          novel.m.position.copy(novel.from).lerp(tp, arrive);
          novel.halo.scale.setScalar(1 + 0.35 * Math.sin(t * 6));
        }
        // System 2: grow the lattice towards the novel question, one cell at a time
        var growing = tau > 5.6 && tau < 10.6;
        if (growing) {
          var want = Math.min(plan.cells.length, Math.floor((tau - 5.6) / 4.6 * plan.cells.length) + 1);
          while (plan.done < want) { var c = plan.cells[plan.done++]; if (!index[key(c)]) addNode(c, t); }
        }
        near.length = 0;
        if (growing) nodes.forEach(function (n) {   // keep the three nearest (insertion into a list of at most 3)
          var d = n.m.position.distanceToSquared(tp), k = near.length;
          if (k < 3 || d < near[k - 1].d) { if (k === 3) near.pop(); near.push({ n: n, d: d }); near.sort(function (a, b) { return a.d - b.d; }); }
        });
        probes.forEach(function (p, k) {
          var on = growing && near[k] && near[k].d > 1e-4, q = on && near[k].n.m.position;
          p.material.opacity = on ? 0.15 + 0.45 * (0.5 + 0.5 * Math.sin(t * 37 + k * 2.1)) : 0;
          if (on) { var a = p.geometry.attributes.position; a.setXYZ(0, tp.x, tp.y, tp.z); a.setXYZ(1, q.x, q.y, q.z); a.needsUpdate = true; }
        });
        if (tau > 10.7) once('learned', function () {
          var tn = index[key(tgt)], ins = surface(-1), a = ins[Math.floor(r() * ins.length)], path = tn && bfs(a, tn);
          if (path) spark([pos(a).add(new THREE.Vector3(-1.0, 0, 0))].concat(path.map(pos)).concat([tp.clone().add(outward.clone().multiplyScalar(1.0))]), 0.75, COL.o);
        });
        for (var kb = 0; kb < LATE.length; kb++) if (tau > LATE[kb] && !fired['b' + kb]) { fired['b' + kb] = 1; familiar(kb === 1 ? index[key(tgt)] : null); }
        // captions
        if (tau < 4.6) text = '<b style="color:#f0a868">System 1</b> &middot; inference: one fast pass through what is known';
        else if (tau < 5.6) text = 'A new kind of question &mdash; nothing to recall';
        else if (tau < 10.7) text = '<b style="color:#63b3a6">System 2</b> &middot; learning: slow, effortful growth';
        else if (tau < 11.7) text = 'Learned &mdash; now it is <b style="color:#f0a868">System 1</b>';
        else text = '<b style="color:#f0a868">System 1</b> &middot; the crystal is bigger now';
        if (text !== lastCap) { cap.innerHTML = text; lastCap = text; }
        // sparks
        sparks = sparks.filter(function (s) {
          var f = (t - s.t0) / s.dur;
          if (f < 1) { along(s, f, s.m.position); s.line.material.opacity = 0.85; return true; }
          s.m.visible = false; s.line.material.opacity = 0.85 * (1 - smooth((f - 1) / 1.1));
          if (f > 2.1) { dropSpark(s); return false; }
          return true;
        });
        // colours: freshly grown cells glow teal, then cool into the crystal
        nodes.forEach(function (n) {
          var age = n.born === null ? 99 : t - n.born, g = 1 - smooth((age - 1.5) / 3);
          n.m.material.color.copy(baseN).lerp(fresh, g);
          n.m.scale.setScalar(Math.min(1, age / 0.35) * (1 + 0.5 * g));
        });
        edges.forEach(function (e, k) {
          var age = e.born === null ? 99 : t - e.born, g = 1 - smooth((age - 1.5) / 3), grow = Math.min(1, age / 0.35);
          var a = e.a.m.position, b = e.b.m.position;
          var o = k * 6;
          epos[o] = b.x + (a.x - b.x) * grow; epos[o + 1] = b.y + (a.y - b.y) * grow; epos[o + 2] = b.z + (a.z - b.z) * grow;
          epos[o + 3] = b.x; epos[o + 4] = b.y; epos[o + 5] = b.z;
          tmp.copy(baseE).lerp(fresh, g);
          ecol[o] = ecol[o + 3] = tmp.r; ecol[o + 1] = ecol[o + 4] = tmp.g; ecol[o + 2] = ecol[o + 5] = tmp.b;
        });
        eg.setDrawRange(0, edges.length * 2);
        eg.attributes.position.needsUpdate = true; eg.attributes.color.needsUpdate = true;
        group.rotation.y = Math.sin(t * 0.22) * 0.45;
        orbit(scene, camera, 1.95, 0, 0.36, 0.05);
      }
    };
  };

  function start(canvas) {
    var make = scenes[canvas.dataset.scene];
    if (!make || typeof THREE === 'undefined') return;
    var renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); } catch (e) { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    var scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    var api = make(scene, camera, canvas), sec = canvas.closest('section'), last = performance.now(), t = 0, lw = 0, lh = 0, shown = false;
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.max(0, Math.min((now - last) / 1000, 0.1)); last = now;   // rAF time can precede boot time
      if (!sec || !sec.classList.contains('present')) { shown = false; return; }
      if (!shown) { shown = true; if (api.reset && t > 0) { api.reset(); t = 0; } }
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (w !== lw || h !== lh) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); lw = w; lh = h; }
      t += dt; api.update(t, dt); renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  }

  function boot() { Array.prototype.forEach.call(document.querySelectorAll('canvas.viz3d'), start); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
