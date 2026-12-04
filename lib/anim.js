// Lightweight 2-D animations for the deck: SVG (or HTML) diagrams that move. An element with
// data-anim="<name>" is driven by anims[name](el) -> { update(t), still }, where update is a pure function
// of t (seconds since the slide was entered). Like viz3d.js, an animation runs only while its slide is
// current (section.present) and restarts from t = 0 every time the slide is entered. Before that, and in
// print, it shows the frame at t = still, so a static copy of the deck still reads.
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var C = { o: '#f0a868', t: '#63b3a6', b: '#7aa0e0', y: '#e0b062', r: '#e06c75', g: '#9aa0aa', fg: '#e6e6e9', dim: '#b9bdc6', box: '#2b2f36' };

  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function smooth(x) { x = clamp01(x); return x * x * (3 - 2 * x); }
  function seg(t, a, b) { return smooth((t - a) / (b - a)); }
  function lin(t, a, b) { return clamp01((t - a) / (b - a)); }
  function lerp(a, b, f) { return a + (b - a) * f; }
  function bump(t, a, b, c, d) { return seg(t, a, b) * (1 - seg(t, c, d)); }   // fade in over a..b, out over c..d
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }

  function el(parent, tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e); return e;
  }
  function html(parent, tag, css, text) {
    var e = document.createElement(tag); e.style.cssText = css || '';
    if (text != null) e.textContent = text;
    parent.appendChild(e); return e;
  }
  function set(e, attrs) { for (var k in attrs) e.setAttribute(k, attrs[k]); }
  function q(root, k) { return root.querySelector('[data-k="' + k + '"]'); }
  function qa(root, k) { return Array.prototype.slice.call(root.querySelectorAll('[data-k="' + k + '"]')); }
  function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  // point a fraction f of the way along a polyline
  function along(pts, f) {
    var L = [0], i; for (i = 1; i < pts.length; i++) L.push(L[i - 1] + dist(pts[i - 1], pts[i]));
    var d = clamp01(f) * L[L.length - 1]; i = 1;
    while (i < pts.length - 1 && L[i] < d) i++;
    var s = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
    return [lerp(pts[i - 1][0], pts[i][0], s), lerp(pts[i - 1][1], pts[i][1], s)];
  }
  function cubic(p, f) {   // p = [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]
    var u = 1 - f, a = u * u * u, b = 3 * u * u * f, c = 3 * u * f * f, d = f * f * f;
    return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
  }
  function polyLen(pts) { var s = 0; for (var i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; }
  function ptsAttr(pts) { return pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }
  function dot(parent, r, fill) { return el(parent, 'circle', { r: r, fill: fill, opacity: 0 }); }
  function place(c, p, op) { set(c, { cx: p[0].toFixed(1), cy: p[1].toFixed(1), opacity: op.toFixed(3) }); }
  // a polyline that draws itself: call draw(f) with f in 0..1
  function drawer(line, pts) {
    var L = polyLen(pts); set(line, { points: ptsAttr(pts), 'stroke-dasharray': L + ' ' + L });
    return function (f) { line.setAttribute('stroke-dashoffset', (L * (1 - clamp01(f))).toFixed(1)); };
  }

  var anims = {};

  // Sentience vs. Sapience: "Today's AI" walks along the sapience axis, milestone by milestone,
  // and never leaves the floor of the sentience axis.
  anims.sapience = function (svg) {
    var P = [[62, 191], [104, 190], [140, 189], [178, 187], [208, 186]], T = [0.5, 2.0, 3.5, 5.0, 6.5];
    var dotE = q(svg, 'dot'), trail = q(svg, 'trail'), stops = qa(svg, 'stop'), ticks = qa(svg, 'tick'), label = q(svg, 'label');
    var L = [0]; for (var i = 1; i < P.length; i++) L.push(L[i - 1] + dist(P[i - 1], P[i]));
    var total = L[L.length - 1];
    set(trail, { points: ptsAttr(P), 'stroke-dasharray': total + ' ' + total });
    return {
      still: 9,
      update: function (t) {
        var k = 0; while (k < P.length - 1 && t >= T[k + 1]) k++;
        var f = k < P.length - 1 && t > T[k] ? smooth((t - T[k]) / (T[k + 1] - T[k])) : 0;
        var b = P[Math.min(k + 1, P.length - 1)], p = [lerp(P[k][0], b[0], f), lerp(P[k][1], b[1], f)];
        place(dotE, p, seg(t, 0, 0.4));
        trail.setAttribute('stroke-dashoffset', (total - (L[k] + f * ((L[k + 1] || L[k]) - L[k]))).toFixed(1));
        ticks.forEach(function (e, j) { e.setAttribute('opacity', seg(t, T[j] - 0.2, T[j] + 0.3).toFixed(3)); });
        stops.forEach(function (e, j) { e.setAttribute('opacity', (0.5 * seg(t, T[j] + 0.1, T[j] + 0.5)).toFixed(3)); });
        label.setAttribute('opacity', seg(t, 6.6, 7.2).toFixed(3));
      }
    };
  };

  // Octopus: orange signals from the brain out to the arm ganglia, and more, faster teal signals passed
  // arm to arm along the ring, with no brain involved. Ganglia swell as signals arrive.
  anims.octopus = function (svg) {
    var brain = [130, 60], G = qa(svg, 'g').map(function (c) { return [+c.getAttribute('cx'), +c.getAttribute('cy')]; });
    var gEls = qa(svg, 'g'), layer = q(svg, 'pulses'), spokes = [], ring = [], i;
    for (i = 0; i < G.length; i++) spokes.push({ c: dot(layer, 3.2, C.o), to: i, off: i * 0.6, per: 4.8, dur: 0.9 });
    var r = rng(8);
    for (i = 0; i < G.length - 1; i++) for (var k = 0; k < 2; k++) {
      var fwd = (i + k) % 2 === 0;
      ring.push({ c: dot(layer, 2.6, '#9fe0d4'), a: fwd ? i : i + 1, b: fwd ? i + 1 : i, off: r() * 2.2, per: 2.2 + r() * 0.6, dur: 0.55 });
    }
    function phase(p, t) { var u = t - p.off; if (u < 0) return -1; return u % p.per; }
    return {
      still: 2.2,
      update: function (t) {
        var glow = G.map(function () { return 0; });
        spokes.forEach(function (p) {
          var u = phase(p, t), on = u >= 0 && u < p.dur, f = on ? smooth(u / p.dur) : 0;
          place(p.c, [lerp(brain[0], G[p.to][0], f), lerp(brain[1], G[p.to][1], f)], on ? Math.min(1, u / 0.1) : 0);
          if (u >= 0) glow[p.to] = Math.max(glow[p.to], 1 - Math.abs(u - p.dur) / 0.3);
        });
        ring.forEach(function (p) {
          var u = phase(p, t), on = u >= 0 && u < p.dur, f = on ? smooth(u / p.dur) : 0, A = G[p.a], B = G[p.b];
          place(p.c, [lerp(A[0], B[0], f), lerp(A[1], B[1], f)], on ? 0.95 : 0);
          if (u >= 0) glow[p.b] = Math.max(glow[p.b], 1 - Math.abs(u - p.dur) / 0.25);
        });
        gEls.forEach(function (c, j) { c.setAttribute('r', (6 + 2.6 * clamp01(glow[j])).toFixed(2)); });
      }
    };
  };

  // Friston: the Bayes loop, live. Sense data rises into the likelihood, the posterior sharpens, and the
  // posterior is carried round the dashed arrow to become the next prior. Three observations, then reset.
  anims.friston = function (svg) {
    var prior = q(svg, 'prior'), post = q(svg, 'post'), xc = q(svg, 'x'), nLab = q(svg, 'n'), layer = q(svg, 'pulses');
    var sense = dot(layer, 3.4, C.t), mid = dot(layer, 3.4, C.o), loop = dot(layer, 3.6, C.o);
    var TAB = [[37, 48], [19, 36], [14, 31], [11.5, 28]];   // belief after n observations: half-width, peak y
    function belief(n) { var k = Math.min(2, Math.floor(n)), f = n - k; return [lerp(TAB[k][0], TAB[k + 1][0], f), lerp(TAB[k][1], TAB[k + 1][1], f)]; }
    function curve(x0, x1, cx, hw, pk) {
      var a = 0.57 * hw, b = 0.62 * hw;
      return 'M' + x0 + ',72 L' + (cx - hw).toFixed(1) + ',72 C' + (cx - a).toFixed(1) + ',72 ' + (cx - b).toFixed(1) + ',' + pk.toFixed(1) + ' ' + cx.toFixed(1) + ',' + pk.toFixed(1) +
        ' C' + (cx + b).toFixed(1) + ',' + pk.toFixed(1) + ' ' + (cx + a).toFixed(1) + ',72 ' + (cx + hw).toFixed(1) + ',72 L' + x1 + ',72';
    }
    function shift(n) { return 5 * n / (n + 1); }   // the belief drifts towards what the senses keep saying
    var LOOP = [[231, 80], [231, 142], [51, 142], [51, 84]], CYC = 4, PER = 14.4;
    return {
      still: 12.5,
      update: function (t) {
        var tt = t % PER, c = Math.min(2, Math.floor(tt / CYC)), u = tt - CYC * c, live = tt < 3 * CYC;
        var nP = live ? c + seg(u, 3.4, 3.9) : 3, opP = 1;
        if (tt >= 13.6) { opP = 1 - seg(tt, 13.6, 13.95); if (tt >= 13.95) { nP = 0; opP = seg(tt, 14.0, 14.4); } }
        var bp = belief(nP);
        set(prior, { d: curve(14, 88, 51 + shift(nP), bp[0], bp[1]), opacity: opP.toFixed(3) });
        var nQ = live ? c + 1 : 3, opQ = live ? seg(u, 1.25, 1.5) * (c < 2 ? 1 - seg(u, 3.6, 3.95) : 1) : 1 - seg(tt, 13.6, 13.95);
        var bq = belief(nQ);
        set(post, { d: curve(194, 268, 231 + shift(nQ), bq[0], bq[1]), opacity: opQ.toFixed(3) });
        nLab.textContent = 'n = ' + (tt >= 13.95 ? 0 : Math.floor(nP + 1e-6));
        place(sense, [140, lerp(98, 68, smooth((u - 0.2) / 0.7))], live ? bump(u, 0.2, 0.3, 0.8, 0.9) : 0);
        var fl = live ? bump(u, 0.85, 0.95, 1.1, 1.3) : 0;
        set(xc, { 'stroke-width': (1 + 2 * fl).toFixed(2) });
        place(mid, [lerp(156, 186, smooth((u - 1.0) / 0.4)), 51], live ? bump(u, 1.0, 1.05, 1.35, 1.45) : 0);
        place(loop, along(LOOP, smooth((u - 1.7) / 1.7)), live ? bump(u, 1.65, 1.75, 3.35, 3.5) : 0);
      }
    };
  };

  // Self-supervised learning: hide a word, and it becomes the label. The model guesses a distribution,
  // the guess is scored against the hidden word, and the loss is -log p(label). Cycles through sentences.
  anims.tokens = function (svg) {
    var S = [
      ['the cat sat on the', 'mat', [['mat', 0.62], ['floor', 0.18], ['sofa', 0.12], ['roof', 0.08]]],
      ['water boils at 100', 'degrees', [['degrees', 0.81], ['°C', 0.12], ['years', 0.04], ['km', 0.03]]],
      ['Messi plays for', 'Argentina', [['Barcelona', 0.38], ['Argentina', 0.31], ['Miami', 0.19], ['PSG', 0.12]]],
      ['Bogotá is the capital of', 'Colombia', [['Colombia', 0.93], ['Cundinamarca', 0.04], ['Spain', 0.02], ['Peru', 0.01]]]
    ];
    var F = 'sans-serif', D = 5.8;
    var defs = el(svg, 'defs', {});
    var mk = el(defs, 'marker', { id: 'tok-ar', markerWidth: 8, markerHeight: 8, refX: 6, refY: 3, orient: 'auto' });
    el(mk, 'path', { d: 'M0,0 L6,3 L0,6 Z', fill: C.g });
    var all = el(svg, 'g', {});
    var prefix = el(all, 'text', { x: 186, y: 30, fill: C.fg, 'font-size': 14, 'text-anchor': 'end', 'font-family': F });
    var slot = el(all, 'rect', { x: 192, y: 12, width: 86, height: 26, rx: 5, fill: C.box, stroke: C.o, 'stroke-width': 1.4 });
    var slotQ = el(all, 'text', { x: 235, y: 30, fill: C.o, 'font-size': 14, 'text-anchor': 'middle', 'font-family': F }, '?');
    var guess = el(all, 'text', { x: 235, y: 30, fill: C.o, 'font-size': 14, 'text-anchor': 'middle', 'font-family': F });
    el(all, 'line', { x1: 150, y1: 40, x2: 150, y2: 56, stroke: C.g, 'stroke-width': 1.5, 'marker-end': 'url(#tok-ar)' });
    var model = el(all, 'rect', { x: 108, y: 59, width: 84, height: 24, rx: 6, fill: C.box, stroke: C.o, 'stroke-width': 1 });
    el(all, 'text', { x: 150, y: 75, fill: C.o, 'font-size': 11.5, 'text-anchor': 'middle', 'font-family': F }, 'model');
    el(all, 'text', { x: 150, y: 101, fill: C.dim, 'font-size': 9, 'text-anchor': 'middle', 'font-family': F }, 'its guess: a probability for every word');
    var rows = [0, 1, 2, 3].map(function (i) {
      var y = 110 + i * 22;
      return {
        w: el(all, 'text', { x: 96, y: y + 11.5, fill: C.fg, 'font-size': 11, 'text-anchor': 'end', 'font-family': F }),
        bar: el(all, 'rect', { x: 102, y: y, height: 15, rx: 3, width: 0, fill: C.b }),
        p: el(all, 'text', { x: 106, y: y + 11.5, fill: C.dim, 'font-size': 10, 'font-family': F })
      };
    });
    el(all, 'text', { x: 132, y: 216, fill: C.dim, 'font-size': 10, 'text-anchor': 'end', 'font-family': F }, 'label = the hidden word:');
    var lbox = el(all, 'rect', { x: 138, y: 201, width: 86, height: 22, rx: 5, fill: 'none', stroke: C.t, 'stroke-width': 1.2, 'stroke-dasharray': '3 2' });
    var truth = el(all, 'text', { x: 235, y: 30, fill: C.fg, 'font-size': 14, 'text-anchor': 'middle', 'font-family': F });
    var verdict = el(all, 'text', { x: 150, y: 240, fill: C.fg, 'font-size': 11, 'text-anchor': 'middle', 'font-family': F });
    var cur = -1;
    function load(k) {
      var s = S[k]; cur = k;
      prefix.textContent = s[0]; truth.textContent = s[1]; guess.textContent = s[2][0][0];
      rows.forEach(function (r, i) { r.w.textContent = s[2][i][0]; });
      var p = s[2].filter(function (c) { return c[0] === s[1]; })[0][1], ok = s[2][0][0] === s[1];
      verdict.innerHTML = '';
      el(verdict, 'tspan', { fill: ok ? C.t : C.r, 'font-weight': 700 }, ok ? '✓ right  ' : '✗ wrong  ');
      el(verdict, 'tspan', {}, 'loss = −log ' + p.toFixed(2) + ' = ');
      el(verdict, 'tspan', { fill: C.o, 'font-weight': 700 }, (-Math.log(p)).toFixed(2));
      el(verdict, 'tspan', { fill: C.dim, 'font-size': 9.5 }, ok ? '  small: little to learn' : '  big: adjust the weights');
    }
    return {
      still: 4.4,
      update: function (t) {
        var k = Math.floor(t / D) % S.length, u = t % D, s;
        if (k !== cur) load(k);
        s = S[k];
        all.setAttribute('opacity', (seg(u, 0, 0.35) * (1 - seg(u, D - 0.45, D - 0.05))).toFixed(3));
        var lift = seg(u, 0.7, 1.5);
        set(truth, { x: lerp(235, 181, lift).toFixed(1), y: lerp(30, 216.5, lift).toFixed(1), 'font-size': lerp(14, 12.5, lift).toFixed(1) });
        truth.setAttribute('fill', lift > 0.5 ? C.t : C.fg);
        lbox.setAttribute('opacity', seg(u, 0.9, 1.4).toFixed(3));
        slot.setAttribute('stroke-dasharray', lift > 0.3 ? '4 3' : 'none');
        slot.setAttribute('stroke', lift > 0.3 ? C.o : '#5a6070');
        var showGuess = seg(u, 3.1, 3.5);
        slotQ.setAttribute('opacity', (seg(u, 1.1, 1.4) * (1 - showGuess)).toFixed(3));
        guess.setAttribute('opacity', showGuess.toFixed(3));
        model.setAttribute('stroke-width', (1 + 2 * bump(u, 1.5, 1.7, 1.9, 2.2)).toFixed(2));
        rows.forEach(function (r, i) {
          var p = s[2][i][1], g = seg(u, 1.9 + i * 0.12, 2.9 + i * 0.12), w = 150 * p * g, isTruth = s[2][i][0] === s[1];
          var hl = isTruth ? seg(u, 3.6, 4.0) : 0;
          set(r.bar, { width: w.toFixed(1), fill: hl > 0.5 ? C.t : (i === 0 && showGuess > 0.5 ? C.o : C.b) });
          set(r.p, { x: (106 + w).toFixed(1), opacity: g.toFixed(3) });
          r.p.textContent = Math.round(p * 100 * g) + '%';
          r.w.setAttribute('fill', hl > 0.5 ? C.t : C.fg);
        });
        verdict.setAttribute('opacity', seg(u, 3.8, 4.2).toFixed(3));
      }
    };
  };

  // Unifying View: LeCun's cake, built layer by layer -- the bulk of the signal is self-supervised,
  // supervision is the icing, reinforcement the cherry.
  anims.cake = function (svg) {
    var F = 'sans-serif';
    el(svg, 'ellipse', { cx: 85, cy: 190, rx: 76, ry: 11, fill: C.box });
    var sponge = el(svg, 'g', {}), body = el(sponge, 'rect', { x: 25, width: 120, fill: '#3d7d73' }), top = el(sponge, 'ellipse', { cx: 85, rx: 60, ry: 10, fill: C.t });
    var bottom = el(sponge, 'ellipse', { cx: 85, cy: 185, rx: 60, ry: 10, fill: '#3d7d73' });
    sponge.insertBefore(bottom, body);
    var icing = el(svg, 'g', {});
    el(icing, 'rect', { x: 23, y: 99, width: 124, height: 14, fill: '#5d82c0' });
    el(icing, 'ellipse', { cx: 85, cy: 113, rx: 62, ry: 10, fill: '#5d82c0' });
    [38, 60, 92, 121, 137].forEach(function (x, i) { el(icing, 'rect', { x: x - 3.5, y: 110, width: 7, height: 8 + (i % 2) * 7, rx: 3.5, fill: '#5d82c0' }); });
    el(icing, 'ellipse', { cx: 85, cy: 99, rx: 62, ry: 10, fill: C.b });
    var cherry = el(svg, 'g', {});
    el(cherry, 'path', { d: 'M86,82 C88,72 94,66 101,63', stroke: '#7fae6a', 'stroke-width': 2, fill: 'none' });
    el(cherry, 'circle', { cx: 85, cy: 88, r: 10, fill: C.r });
    el(cherry, 'circle', { cx: 81.5, cy: 84.5, r: 2.6, fill: '#f5b1b6' });
    function label(y, ly, col, name, sub) {
      var g = el(svg, 'g', {});
      el(g, 'line', { x1: 150, y1: y, x2: 162, y2: ly - 4, stroke: col, 'stroke-width': 1, opacity: 0.7 });
      el(g, 'text', { x: 166, y: ly, fill: col, 'font-size': 12, 'font-weight': 700, 'font-family': F }, name);
      el(g, 'text', { x: 166, y: ly + 13, fill: C.dim, 'font-size': 9.5, 'font-family': F }, sub);
      return g;
    }
    var lc = label(86, 66, C.r, 'Reinforcement', 'a few bits per trial');
    var li = label(106, 108, C.b, 'Supervised', '10 – 10,000 bits per example');
    var ls = label(150, 152, C.t, 'Self-supervised', 'millions of bits per example');
    el(svg, 'text', { x: 150, y: 214, fill: '#8b919a', 'font-size': 8.5, 'text-anchor': 'middle', 'font-family': F }, 'after Yann LeCun’s cake (NIPS 2016)');
    return {
      still: 6,
      update: function (t) {
        var h = 72 * seg(t, 0.3, 1.8);
        set(body, { y: (185 - h).toFixed(1), height: h.toFixed(1) });
        set(top, { cy: (185 - h).toFixed(1) });
        sponge.setAttribute('opacity', h > 0.5 ? 1 : 0);
        ls.setAttribute('opacity', seg(t, 1.4, 2.0).toFixed(3));
        var e = seg(t, 2.2, 2.8);
        set(icing, { transform: 'translate(0,' + (-50 * (1 - e)).toFixed(1) + ')', opacity: e.toFixed(3) });
        li.setAttribute('opacity', seg(t, 2.6, 3.2).toFixed(3));
        var d = seg(t, 3.6, 4.1), bounce = t > 4.1 ? -5 * Math.sin(Math.PI * clamp01((t - 4.1) / 0.3)) : 0;
        set(cherry, { transform: 'translate(0,' + (-70 * (1 - d) + bounce).toFixed(1) + ')', opacity: d.toFixed(3) });
        lc.setAttribute('opacity', seg(t, 4.2, 4.8).toFixed(3));
      }
    };
  };

  // Turing Test: Turing's own sample dialogue (1950) types itself out, pause and slip included.
  anims.turing = function (box) {
    var MSG = [
      ['Q', 'Please write me a sonnet on the subject of the Forth Bridge.', 0],
      ['A', 'Count me out on this one. I never could write poetry.', 0.9],
      ['Q', 'Add 34957 to 70764.', 0],
      ['A', '105621', 3.2]
    ];
    var rows = [], t0 = 0.4, k;
    MSG.forEach(function (m) {
      var q1 = m[0] === 'Q';
      var row = html(box, 'div', 'display:flex;gap:0.5em;align-items:flex-start;margin:0 0 0.45em;' + (q1 ? '' : 'flex-direction:row-reverse;'));
      html(row, 'div', 'flex:0 0 auto;font-weight:700;color:' + (q1 ? C.b : C.o) + ';', m[0]);
      var bub = html(row, 'div', 'padding:0.3em 0.6em;border-radius:8px;line-height:1.3;text-align:left;background:' + (q1 ? 'rgba(122,160,224,0.14)' : 'rgba(240,168,104,0.14)') + ';');
      var wait = m[2], start = t0 + wait, dur = m[1].length / (q1 ? 32 : 20);
      rows.push({ row: row, bub: bub, text: m[1], show: t0, start: start, end: start + dur, pause: wait > 2 });
      t0 = start + dur + 0.7;
    });
    var note = html(box, 'div', 'margin-top:0.35em;font-size:0.92em;color:' + C.dim + ';line-height:1.3;');
    note.innerHTML = 'Check the sum: 34957 + 70764 = <b style="color:#fff">105721</b>. The slow, wrong answer is in Turing’s own example.';
    var noteT = t0 + 0.4;
    return {
      still: 30,
      update: function (t) {
        rows.forEach(function (r) {
          r.row.style.opacity = seg(t, r.show, r.show + 0.25);
          var n = Math.floor(r.text.length * lin(t, r.start, r.end));
          if (t < r.start) r.bub.textContent = r.pause ? '…  (pauses about 30 seconds)' : '…';
          else r.bub.textContent = r.text.slice(0, n) + (n < r.text.length ? '▌' : '');
          r.bub.style.fontStyle = t < r.start && r.pause ? 'italic' : 'normal';
        });
        note.style.opacity = seg(t, noteT, noteT + 0.6);
      }
    };
  };

  // Russell & Norvig: the agent loop circulating -- a percept arrives, the agent consults what it
  // maximizes, acts, and the environment changes.
  anims.agent = function (svg) {
    var layer = q(svg, 'pulses'), agentR = q(svg, 'agent'), envR = q(svg, 'env');
    var ACT = [[104, 82], [135, 72], [138, 72], [164, 80]], PERC = [[166, 100], [138, 110], [135, 110], [106, 100]];
    var pd = dot(layer, 3.6, C.t), ud = dot(layer, 3.4, C.y), ad = dot(layer, 3.6, C.o), PER = 3.2;
    return {
      still: 0.5,
      update: function (t) {
        var u = t % PER;
        place(pd, cubic(PERC, smooth(u / 0.8)), bump(u, 0, 0.08, 0.72, 0.82));
        place(ud, [61, lerp(150, 113, smooth((u - 0.8) / 0.45))], bump(u, 0.8, 0.86, 1.18, 1.26));
        place(ad, cubic(ACT, smooth((u - 1.35) / 0.8)), bump(u, 1.35, 1.43, 2.07, 2.17));
        agentR.setAttribute('stroke-width', (2 + 2 * bump(u, 0.75, 0.9, 1.25, 1.45)).toFixed(2));
        envR.setAttribute('stroke-width', (1 + 2 * bump(u, 2.1, 2.2, 2.45, 2.7)).toFixed(2));
      }
    };
  };

  // One Definition of Knowledge: memorise vs compress. A curve through every point against a 3-number
  // parabola, both tested on points neither has seen. The compression keeps passing.
  anims.knowfit = function (svg) {
    var F = 'sans-serif', X0 = 30, X1 = 290, YB = 182, YT = 30;
    function X(x) { return X0 + (X1 - X0) * x; }
    function Y(v) { return YB - (YB - YT) * v; }
    function g(x) { return 0.15 + 1.9 * x - 1.55 * x * x; }
    var r = rng(12), xs = [], ys = [], i, j;
    for (i = 0; i < 9; i++) { xs.push(0.05 + i * 0.11 + (r() - 0.5) * 0.03); ys.push(g(xs[i]) + gauss(r) * 0.06); }
    var tx = [0.0, 0.2, 0.43, 0.66, 0.88, 1.0], ty = tx.map(function (x) { return g(x) + gauss(r) * 0.03; });
    function memo(x) {   // the interpolating polynomial through every training point
      var s = 0;
      for (i = 0; i < xs.length; i++) { var l = 1; for (j = 0; j < xs.length; j++) if (j !== i) l *= (x - xs[j]) / (xs[i] - xs[j]); s += ys[i] * l; }
      return s;
    }
    // least-squares parabola: solve the 3x3 normal equations
    var A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bv = [0, 0, 0];
    xs.forEach(function (x, k) { var p = [1, x, x * x]; for (i = 0; i < 3; i++) { bv[i] += p[i] * ys[k]; for (j = 0; j < 3; j++) A[i][j] += p[i] * p[j]; } });
    for (i = 0; i < 3; i++) for (var k2 = i + 1; k2 < 3; k2++) { var m = A[k2][i] / A[i][i]; for (j = i; j < 3; j++) A[k2][j] -= m * A[i][j]; bv[k2] -= m * bv[i]; }
    var co = [0, 0, 0]; for (i = 2; i >= 0; i--) { var s = bv[i]; for (j = i + 1; j < 3; j++) s -= A[i][j] * co[j]; co[i] = s / A[i][i]; }
    function comp(x) { return co[0] + co[1] * x + co[2] * x * x; }
    function curvePts(fn) { var p = []; for (var k = 0; k <= 160; k++) { var x = k / 160; p.push([X(x), Math.max(-40, Math.min(260, Y(fn(x))))]); } return p; }
    var rms = function (fn) { return Math.sqrt(tx.reduce(function (a, x, k) { return a + Math.pow(fn(x) - ty[k], 2); }, 0) / tx.length); };
    var eM = rms(memo), eC = rms(comp);

    var defs = el(svg, 'defs', {}), cp = el(defs, 'clipPath', { id: 'kf-clip' });
    el(cp, 'rect', { x: X0, y: YT - 6, width: X1 - X0, height: YB - YT + 6 });
    el(svg, 'line', { x1: X0, y1: YB, x2: X1, y2: YB, stroke: '#555a63' });
    el(svg, 'line', { x1: X0, y1: YB, x2: X0, y2: YT - 6, stroke: '#555a63' });
    var cap = el(svg, 'text', { x: 160, y: 15, fill: C.fg, 'font-size': 12, 'text-anchor': 'middle', 'font-family': F, 'font-weight': 700 });
    var clip = el(svg, 'g', { 'clip-path': 'url(#kf-clip)' });
    var errs = el(clip, 'g', {});
    var mLine = el(clip, 'polyline', { fill: 'none', stroke: C.o, 'stroke-width': 2 }), drawM = drawer(mLine, curvePts(memo));
    var cLine = el(clip, 'polyline', { fill: 'none', stroke: C.t, 'stroke-width': 2.4 }), drawC = drawer(cLine, curvePts(comp));
    var errLines = [];
    tx.forEach(function (x, k) {
      var ym = Math.max(YT - 6, Math.min(YB, Y(memo(x))));
      errLines.push(el(errs, 'line', { x1: X(x), y1: Y(ty[k]), x2: X(x), y2: ym, stroke: C.o, 'stroke-width': 1.3, 'stroke-dasharray': '3 2', opacity: 0 }));
      errLines.push(el(errs, 'line', { x1: X(x) + 2, y1: Y(ty[k]), x2: X(x) + 2, y2: Y(comp(x)), stroke: C.t, 'stroke-width': 1.6, opacity: 0 }));
    });
    var train = xs.map(function (x, k) { return el(svg, 'circle', { cx: X(x), cy: Y(ys[k]), r: 3.6, fill: C.fg, opacity: 0 }); });
    var test = tx.map(function (x, k) { return el(svg, 'circle', { cx: X(x), cy: Y(ty[k]), r: 3.8, fill: '#1c1c1c', stroke: '#f2cc3d', 'stroke-width': 1.8, opacity: 0 }); });
    var mTag = el(svg, 'text', { x: X1 - 4, y: YT + 8, fill: C.o, 'font-size': 10, 'text-anchor': 'end', 'font-family': F }, 'memorise: a curve through every point');
    var cTag = el(svg, 'text', { x: X1 - 4, y: YT + 21, fill: C.t, 'font-size': 10, 'text-anchor': 'end', 'font-family': F }, 'compress: 3 numbers, a parabola');
    var score = el(svg, 'text', { x: 160, y: 200, fill: C.dim, 'font-size': 10.5, 'text-anchor': 'middle', 'font-family': F });
    el(score, 'tspan', {}, 'error on unseen points:  ');
    el(score, 'tspan', { fill: C.o, 'font-weight': 700 }, 'memorise ' + eM.toFixed(2));
    el(score, 'tspan', {}, '   vs   ');
    el(score, 'tspan', { fill: C.t, 'font-weight': 700 }, 'compress ' + eC.toFixed(2));
    var CAPS = [[0, '1 · Data: nine observations'], [2.4, '2 · Memorise: pass through every point'], [4.6, '3 · Compress: three numbers'],
      [6.8, '4 · Predict: six points it has never seen'], [9.6, '5 · Knowledge: the compression keeps passing']];
    return {
      still: 11,
      update: function (t) {
        var c = 0; while (c < CAPS.length - 1 && t >= CAPS[c + 1][0]) c++;
        if (cap.textContent !== CAPS[c][1]) cap.textContent = CAPS[c][1];
        train.forEach(function (e, k) { e.setAttribute('opacity', seg(t, 0.3 + k * 0.2, 0.5 + k * 0.2).toFixed(3)); });
        drawM(lin(t, 2.6, 4.2)); drawC(lin(t, 4.8, 6.4));
        var fadeM = 1 - 0.7 * seg(t, 9.6, 10.4);
        mLine.setAttribute('opacity', fadeM.toFixed(3));
        mTag.setAttribute('opacity', (seg(t, 2.6, 3.0) * fadeM).toFixed(3));
        cTag.setAttribute('opacity', seg(t, 4.8, 5.2).toFixed(3));
        test.forEach(function (e, k) { e.setAttribute('opacity', seg(t, 7.0 + k * 0.22, 7.2 + k * 0.22).toFixed(3)); });
        errLines.forEach(function (e, k) { e.setAttribute('opacity', (seg(t, 8.4, 9.0) * (k % 2 ? 1 : fadeM)).toFixed(3)); });
        score.setAttribute('opacity', seg(t, 8.8, 9.3).toFixed(3));
      }
    };
  };

  // The Frontier Borrows From All Five: each tribe joins the LLM in turn, and its colour becomes part of the ring.
  anims.tribes = function (svg) {
    var F = 'sans-serif', CX = 150, CY = 118, R = 82, RING = 30;
    var T = [['Connectionists', 'the core: a deep network', C.o], ['Bayesians', 'uncertainty, sampling', C.b],
      ['Symbolists', 'tools, code, logic', C.t], ['Analogizers', 'embeddings, retrieval', C.y], ['Evolutionaries', 'search over programs', C.r]];
    var spokesG = el(svg, 'g', {}), ringG = el(svg, 'g', {}), pulseG = el(svg, 'g', {});
    el(svg, 'circle', { cx: CX, cy: CY, r: 24, fill: C.box, stroke: '#555a63' });
    el(svg, 'text', { x: CX, y: CY + 4.5, fill: '#fff', 'font-size': 13, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': F }, 'LLM');
    var items = T.map(function (d, k) {
      var a = (-90 + 72 * k) * Math.PI / 180, p = [CX + R * Math.cos(a), CY + R * Math.sin(a)], e = [CX + 33 * Math.cos(a), CY + 33 * Math.sin(a)];
      var sp = el(spokesG, 'line', { x1: p[0], y1: p[1], x2: p[0], y2: p[1], stroke: d[2], 'stroke-width': 1.6, opacity: 0.75 });
      var a0 = a - 0.5, a1 = a + 0.5, len = RING * 1.0;
      var arc = el(ringG, 'path', {
        d: 'M' + (CX + RING * Math.cos(a0)).toFixed(1) + ',' + (CY + RING * Math.sin(a0)).toFixed(1) + ' A' + RING + ',' + RING + ' 0 0 1 ' + (CX + RING * Math.cos(a1)).toFixed(1) + ',' + (CY + RING * Math.sin(a1)).toFixed(1),
        stroke: d[2], 'stroke-width': 5, fill: 'none', 'stroke-linecap': 'round', 'stroke-dasharray': len + ' ' + len, 'stroke-dashoffset': len
      });
      var node = el(svg, 'circle', { cx: p[0], cy: p[1], r: 9, fill: d[2], opacity: 0 });
      var cs = Math.cos(a), anchor = cs > 0.3 ? 'start' : cs < -0.3 ? 'end' : 'middle', lx, ly;
      if (k === 0) { lx = p[0]; ly = p[1] - 25; } else if (k === 2 || k === 3) { lx = p[0]; ly = p[1] + 23; } else { lx = p[0] + (cs > 0 ? 14 : -14); ly = p[1] - 1; }
      var lab = el(svg, 'g', { opacity: 0 });
      el(lab, 'text', { x: lx, y: ly, fill: d[2], 'font-size': 11, 'font-weight': 700, 'text-anchor': anchor, 'font-family': F }, d[0]);
      el(lab, 'text', { x: lx, y: ly + 12, fill: C.dim, 'font-size': 9, 'text-anchor': anchor, 'font-family': F }, d[1]);
      return { p: p, e: e, sp: sp, arc: arc, len: len, node: node, lab: lab, pulse: dot(pulseG, 2.8, d[2]), at: 0.4 + 1.2 * k };
    });
    return {
      still: 8,
      update: function (t) {
        items.forEach(function (it, k) {
          var a = it.at, s = seg(t, a, a + 0.4), gr = seg(t, a + 0.3, a + 0.9);
          set(it.node, { opacity: s.toFixed(3), r: (9 * (0.6 + 0.4 * s)).toFixed(2) });
          it.lab.setAttribute('opacity', seg(t, a + 0.2, a + 0.6).toFixed(3));
          set(it.sp, { x2: lerp(it.p[0], it.e[0], gr).toFixed(1), y2: lerp(it.p[1], it.e[1], gr).toFixed(1) });
          it.arc.setAttribute('stroke-dashoffset', (it.len * (1 - seg(t, a + 0.8, a + 1.1))).toFixed(1));
          var u = t - 6.6 - k * 0.5, ph = u >= 0 ? u % 2.5 : -1, on = ph >= 0 && ph < 0.8;
          place(it.pulse, [lerp(it.p[0], it.e[0], smooth(ph / 0.8)), lerp(it.p[1], it.e[1], smooth(ph / 0.8))], on ? 1 : 0);
        });
      }
    };
  };

  // Shared axes for the two learning-curve charts (accuracy against something on x).
  function chart(svg, F, ylab) {
    el(svg, 'line', { x1: 46, y1: 160, x2: 302, y2: 160, stroke: '#555a63' });
    el(svg, 'line', { x1: 46, y1: 160, x2: 46, y2: 20, stroke: '#555a63' });
    el(svg, 'text', { x: 42, y: 29, fill: C.dim, 'font-size': 9, 'text-anchor': 'end', 'font-family': F }, '100%');
    el(svg, 'text', { x: 42, y: 150, fill: C.dim, 'font-size': 9, 'text-anchor': 'end', 'font-family': F }, 'chance');
    el(svg, 'text', { x: 14, y: 92, fill: C.dim, 'font-size': 9.5, 'text-anchor': 'middle', 'font-family': F, transform: 'rotate(-90 14 92)' }, ylab);
  }
  function Ya(a) { return 160 - 1.35 * a; }

  // Generality, Efficiency, Reasoning: how many examples to learn a new concept, a child against a model.
  anims.efficiency = function (svg) {
    var F = 'sans-serif';
    function X(L) { return 46 + L / 6 * 254; }
    function child(L) { return 10 + 85 / (1 + Math.exp(-(L - 0.6) * 4.5)); }
    function model(L) { return 10 + 85 / (1 + Math.exp(-(L - 4.1) * 2.6)); }
    chart(svg, F, 'accuracy');
    ['1', '10', '100', '1k', '10k', '100k', '1M'].forEach(function (s, i) {
      el(svg, 'line', { x1: X(i), y1: 160, x2: X(i), y2: 164, stroke: '#555a63' });
      el(svg, 'text', { x: X(i), y: 174, fill: C.dim, 'font-size': 9, 'text-anchor': 'middle', 'font-family': F }, s);
    });
    el(svg, 'text', { x: 174, y: 188, fill: C.dim, 'font-size': 9.5, 'text-anchor': 'middle', 'font-family': F }, 'examples seen (log scale)');
    var cur = el(svg, 'line', { y1: 20, y2: 160, stroke: '#ffffff', 'stroke-width': 1, opacity: 0.25, 'stroke-dasharray': '3 3' });
    var cL = el(svg, 'polyline', { fill: 'none', stroke: C.o, 'stroke-width': 2.6 }), mL = el(svg, 'polyline', { fill: 'none', stroke: C.b, 'stroke-width': 2.6 });
    var count = el(svg, 'text', { x: 56, y: 16, fill: C.fg, 'font-size': 11, 'font-family': F });
    var cTag = el(svg, 'text', { x: X(0.75) + 8, y: Ya(38), fill: C.o, 'font-size': 11, 'font-weight': 700, 'font-family': F }, 'a child');
    var mTag = el(svg, 'text', { x: X(4.4) + 8, y: Ya(38), fill: C.b, 'font-size': 11, 'font-weight': 700, 'font-family': F }, 'a model');
    var gap = el(svg, 'g', { opacity: 0 }), l80c = 0.942, l80m = 4.693;
    el(gap, 'line', { x1: X(l80c) + 4, y1: Ya(80), x2: X(l80m) - 4, y2: Ya(80), stroke: '#fff', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' });
    el(gap, 'text', { x: (X(l80c) + X(l80m)) / 2, y: Ya(80) - 6, fill: '#fff', 'font-size': 10.5, 'text-anchor': 'middle', 'font-family': F }, 'thousands of times more examples');
    function fmt(n) { return n >= 1e6 ? '1,000,000' : Math.round(n).toLocaleString('en-US'); }
    return {
      still: 9,
      update: function (t) {
        var L = 6 * lin(t, 0.5, 7.0), pc = [], pm = [];
        for (var k = 0; k <= 90; k++) { var l = L * k / 90; pc.push([X(l), Ya(child(l))]); pm.push([X(l), Ya(model(l))]); }
        cL.setAttribute('points', ptsAttr(pc)); mL.setAttribute('points', ptsAttr(pm));
        set(cur, { x1: X(L), x2: X(L), opacity: t < 7.2 ? 0.25 : 0 });
        count.textContent = 'examples seen: ' + fmt(Math.pow(10, L));
        cTag.setAttribute('opacity', seg(L, 0.8, 1.2).toFixed(3));
        mTag.setAttribute('opacity', seg(L, 4.6, 5.0).toFixed(3));
        gap.setAttribute('opacity', seg(t, 7.3, 7.9).toFixed(3));
      }
    };
  };

  // Memory: catastrophic forgetting. Learn task A, then train on task B, and A is overwritten.
  anims.forgetting = function (svg) {
    var F = 'sans-serif';
    function X(s) { return 46 + 256 * s; }
    function A(s) { return s < 0.5 ? 10 + 85 * smooth(s / 0.32) : 95 - 70 * smooth((s - 0.5) / 0.2); }
    function B(s) { return s < 0.52 ? 10 : 10 + 85 * smooth((s - 0.52) / 0.3); }
    el(svg, 'rect', { x: X(0), y: 20, width: X(0.5) - X(0), height: 140, fill: C.o, opacity: 0.06 });
    el(svg, 'rect', { x: X(0.5), y: 20, width: X(1) - X(0.5), height: 140, fill: C.t, opacity: 0.06 });
    chart(svg, F, 'accuracy');
    el(svg, 'text', { x: X(0.25), y: 174, fill: C.o, 'font-size': 9.5, 'text-anchor': 'middle', 'font-family': F }, 'training on task A');
    el(svg, 'text', { x: X(0.75), y: 174, fill: C.t, 'font-size': 9.5, 'text-anchor': 'middle', 'font-family': F }, 'then on task B only');
    el(svg, 'text', { x: 174, y: 188, fill: C.dim, 'font-size': 9.5, 'text-anchor': 'middle', 'font-family': F }, 'training time →');
    var want = el(svg, 'line', { x1: X(0.5), y1: Ya(95), x2: X(1), y2: Ya(95), stroke: C.o, 'stroke-width': 1.6, 'stroke-dasharray': '5 4', opacity: 0 });
    var wTag = el(svg, 'text', { x: X(0.7), y: Ya(95) - 7, fill: C.dim, 'font-size': 10, 'text-anchor': 'middle', 'font-family': F, opacity: 0 }, 'what we want: keep A');
    var aL = el(svg, 'polyline', { fill: 'none', stroke: C.o, 'stroke-width': 2.6 }), bL = el(svg, 'polyline', { fill: 'none', stroke: C.t, 'stroke-width': 2.6 });
    var aTag = el(svg, 'text', { x: X(0.27), y: Ya(95) - 7, fill: C.o, 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': F }, 'task A');
    var bTag = el(svg, 'text', { x: X(0.93), y: Ya(80), fill: C.t, 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle', 'font-family': F }, 'task B');
    var forgot = el(svg, 'g', { opacity: 0 });
    el(forgot, 'text', { x: X(0.71) + 8, y: Ya(58), fill: C.r, 'font-size': 11, 'font-weight': 700, 'font-family': F }, 'A is forgotten');
    var cur = el(svg, 'line', { y1: 20, y2: 160, stroke: '#ffffff', 'stroke-width': 1, opacity: 0.25, 'stroke-dasharray': '3 3' });
    return {
      still: 9.5,
      update: function (t) {
        var s = lin(t, 0.5, 7.5), pa = [], pb = [];
        for (var k = 0; k <= 120; k++) { var x = s * k / 120; pa.push([X(x), Ya(A(x))]); pb.push([X(x), Ya(B(x))]); }
        aL.setAttribute('points', ptsAttr(pa)); bL.setAttribute('points', ptsAttr(pb));
        set(cur, { x1: X(s), x2: X(s), opacity: t < 7.6 ? 0.25 : 0 });
        aTag.setAttribute('opacity', seg(s, 0.2, 0.3).toFixed(3));
        bTag.setAttribute('opacity', seg(s, 0.85, 0.92).toFixed(3));
        forgot.setAttribute('opacity', seg(s, 0.66, 0.74).toFixed(3));
        want.setAttribute('opacity', (0.8 * seg(t, 8.0, 8.6)).toFixed(3));
        wTag.setAttribute('opacity', seg(t, 8.2, 8.8).toFixed(3));
      }
    };
  };

  function start(root) {
    var make = anims[root.dataset.anim];
    if (!make) return;
    var api = make(root), sec = root.closest('section'), last = performance.now(), t = 0, shown = false;
    api.update(api.still || 0);
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.max(0, Math.min((now - last) / 1000, 0.1)); last = now;
      if (!sec || !sec.classList.contains('present')) { if (shown) { shown = false; api.update(api.still || 0); } return; }
      if (!shown) { shown = true; t = 0; }
      t += dt; api.update(t);
    }
    requestAnimationFrame(frame);
  }
  function boot() { Array.prototype.forEach.call(document.querySelectorAll('[data-anim]'), start); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
