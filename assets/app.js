/* No More Papers — interactions. No trackers, no external requests. */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);

  /* ---------- Sound: synthesised paper, muted until the visitor turns it on ---------- */
  var Sound = (function () {
    var ctx = null, noise = null, on = store.get('nmp-sound') === '1', last = 0;
    function init() {
      if (ctx) return ctx;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      var len = Math.floor(ctx.sampleRate * 1.5);
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noise.getChannelData(0), b = 0;
      for (var i = 0; i < len; i++) { var w = Math.random() * 2 - 1; b = 0.82 * b + 0.18 * w; d[i] = w * 0.6 + b * 0.8; }
      return ctx;
    }
    function play(kind, strength) {
      if (!on) return;
      var c = init();
      if (!c) return;
      if (c.state === 'suspended') c.resume();
      var now = c.currentTime;
      if (now - last < (kind === 'whoosh' ? 0.18 : 0.07)) return;
      last = now;
      var s = Math.max(0.2, Math.min(1.4, strength == null ? 1 : strength));
      var src = c.createBufferSource(); src.buffer = noise; src.playbackRate.value = 0.75 + Math.random() * 0.5;
      var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 350;
      var bp = c.createBiquadFilter(); bp.type = 'bandpass';
      var g = c.createGain(); g.gain.setValueAtTime(0.0001, now);
      var pan = c.createStereoPanner ? c.createStereoPanner() : null;
      src.connect(hp); hp.connect(bp); bp.connect(g);
      if (pan) { pan.pan.value = Math.random() * 1.2 - 0.6; g.connect(pan); pan.connect(c.destination); } else g.connect(c.destination);
      var dur;
      if (kind === 'whoosh') {
        dur = 0.75;
        bp.Q.value = 0.8;
        bp.frequency.setValueAtTime(500, now);
        bp.frequency.exponentialRampToValueAtTime(2800, now + dur * 0.45);
        bp.frequency.exponentialRampToValueAtTime(700, now + dur);
        g.gain.exponentialRampToValueAtTime(0.16 * s, now + 0.16);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      } else {
        dur = 0.32;
        bp.Q.value = 1.4;
        bp.frequency.value = 2200 + Math.random() * 2600;
        var t = now;
        for (var k = 0; k < 7; k++) {
          var tt = t + k * 0.034 + Math.random() * 0.018;
          g.gain.exponentialRampToValueAtTime((0.025 + Math.random() * 0.07) * s, tt + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0008, tt + 0.028);
        }
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      }
      src.start(now, Math.random() * 0.6);
      src.stop(now + dur + 0.05);
    }
    return {
      play: play,
      isOn: function () { return on; },
      set: function (v) {
        on = !!v;
        store.set('nmp-sound', on ? '1' : '0');
        if (on) { var c = init(); if (c && c.state === 'suspended') c.resume(); }
      }
    };
  })();

  var sbtn = doc.querySelector('.snd');
  function paintSnd() {
    if (!sbtn) return;
    var lab = Sound.isOn() ? sbtn.getAttribute('data-on') : sbtn.getAttribute('data-off');
    sbtn.setAttribute('aria-pressed', Sound.isOn() ? 'true' : 'false');
    sbtn.setAttribute('aria-label', lab);
    sbtn.title = lab;
    var tx = sbtn.querySelector('.snd-t');
    if (tx) tx.textContent = lab;
  }
  if (sbtn) {
    paintSnd();
    sbtn.addEventListener('click', function () {
      Sound.set(!Sound.isOn());
      paintSnd();
      if (Sound.isOn()) Sound.play('rustle', 1.2);
    });
  }

  /* ---------- 3D paper sheets on canvas ---------- */
  function Papers(canvas) {
    var g = canvas.getContext('2d');
    if (!g) return null;
    var W = 0, H = 0, F = 800, DPR = 1, sheets = [], time = 0, lastT = 0, raf = 0, alive = true, inView = true;
    var mouse = { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0 };
    var gust = 0, scrollWind = 0, lastSnd = 0;
    var want = parseInt(canvas.getAttribute('data-count'), 10) || 16;
    var far = canvas.getAttribute('data-depth') === 'far', Z0 = far ? 350 : -150, Z1 = far ? 1300 : 900;
    var BG = [11, 18, 32];
    var L = norm([-0.35, -0.55, -0.76]);

    function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
    function rnd(a, b) { return a + Math.random() * (b - a); }

    function make(initial) {
      var w = rnd(70, 135);
      var s = {
        w: w, h: w * 1.414,
        x: 0, y: 0, z: rnd(Z0, Z1),
        vx: 0, vy: 0, vz: 0,
        a: rnd(-1.2, 1.2), b: rnd(-1.2, 1.2), c: rnd(-3.14, 3.14),
        va: rnd(-0.6, 0.6), vb: rnd(-0.7, 0.7), vc: rnd(-0.5, 0.5),
        bend: rnd(0.15, 0.45), ph: rnd(0, 6.28), fr: rnd(1.2, 2.6),
        kind: Math.random() < 0.18 ? 2 : (Math.random() < 0.5 ? 1 : 0),
        lines: [], kick: 0
      };
      var n = s.kind === 1 ? 6 : 8;
      for (var i = 0; i < n; i++) s.lines.push(rnd(0.35, 0.9));
      place(s, initial);
      return s;
    }
    function place(s, initial) {
      var sc = F / (F + s.z), hw = W / 2 / sc, hh = H / 2 / sc;
      if (initial) { s.x = rnd(-hw, hw); s.y = rnd(-hh, hh); }
      else if (Math.random() < 0.6) { s.x = rnd(-hw * 1.1, hw * 0.6); s.y = hh + s.h; }
      else { s.x = -hw - s.w; s.y = rnd(-hh * 0.2, hh); }
      s.vx = rnd(10, 40); s.vy = rnd(-50, -15); s.vz = 0;
    }
    function resize() {
      var r = canvas.getBoundingClientRect();
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      g.setTransform(DPR, 0, 0, DPR, 0, 0);
      F = Math.max(W, H) * 0.95;
      var n = W < 700 ? Math.ceil(want * 0.5) : want;
      if (sheets.length === 0) { for (var i = 0; i < n; i++) sheets.push(make(true)); }
      else { while (sheets.length > n) sheets.pop(); while (sheets.length < n) sheets.push(make(true)); }
      if (reduced) draw();
    }

    // rotate a local point by sheet angles (Z, then Y, then X)
    function xf(s, u, v, w, out) {
      var cc = Math.cos(s.c), sc = Math.sin(s.c), cb = Math.cos(s.b), sb = Math.sin(s.b), ca = Math.cos(s.a), sa = Math.sin(s.a);
      var x1 = u * cc - v * sc, y1 = u * sc + v * cc, z1 = w;
      var x2 = x1 * cb + z1 * sb, z2 = -x1 * sb + z1 * cb, y2 = y1;
      var y3 = y2 * ca - z2 * sa, z3 = y2 * sa + z2 * ca;
      out[0] = s.x + x2; out[1] = s.y + y3; out[2] = s.z + z3;
      return out;
    }
    function proj(p) {
      var k = F / (F + p[2]);
      return [W / 2 + p[0] * k, H / 2 + p[1] * k];
    }

    var COLS = 5;
    function sheetGeom(s) {
      // 3D points: grid (COLS+1) x 2 (top/bottom) with a curl along the width
      var pts = [], curl = s.bend * Math.sin(time * s.fr + s.ph) * s.w * 0.32;
      for (var i = 0; i <= COLS; i++) {
        var u = (i / COLS - 0.5);
        var bz = curl * (u * u * 4 - 0.33);
        pts.push(xf(s, u * s.w, -s.h / 2, bz, [0, 0, 0]), xf(s, u * s.w, s.h / 2, bz, [0, 0, 0]));
      }
      return pts;
    }
    function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

    function drawSheet(s) {
      var pts = sheetGeom(s), P = pts.map(proj);
      var fog = Math.max(0, Math.min(0.62, (s.z + 150) / 1600));
      var front = true;
      for (var i = 0; i < COLS; i++) {
        var p0 = pts[i * 2], p1 = pts[i * 2 + 2], p2 = pts[i * 2 + 1];
        var e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        var n = norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
        if (i === 2) front = n[2] < 0;
        var lit = 0.62 + 0.38 * Math.abs(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
        var base = n[2] < 0 ? [246, 243, 236] : [222, 216, 204];
        var r = base[0] * lit, gg = base[1] * lit, b = base[2] * lit;
        r = r + (BG[0] - r) * fog; gg = gg + (BG[1] - gg) * fog; b = b + (BG[2] - b) * fog;
        var col = 'rgb(' + (r | 0) + ',' + (gg | 0) + ',' + (b | 0) + ')';
        var a = P[i * 2], bq = P[i * 2 + 2], c = P[i * 2 + 3], d = P[i * 2 + 1];
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(bq[0], bq[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath();
        g.fillStyle = col; g.fill();
        g.strokeStyle = col; g.lineWidth = 0.8; g.stroke();
      }
      if (!front) return;
      var ink = 'rgba(11,18,32,' + (0.32 * (1 - fog)).toFixed(3) + ')';
      var orange = 'rgba(255,107,44,' + (0.9 * (1 - fog)).toFixed(3) + ')';
      // text lines across the sheet
      function lineAt(tv, from, to, color, wdt) {
        g.beginPath();
        var started = false;
        for (var i = 0; i <= COLS; i++) {
          var tu = i / COLS;
          if (tu < from - 0.001 || tu > to + 0.001) continue;
          var q = proj(lerp3(pts[i * 2], pts[i * 2 + 1], tv));
          if (!started) { g.moveTo(q[0], q[1]); started = true; } else g.lineTo(q[0], q[1]);
        }
        g.strokeStyle = color; g.lineWidth = wdt; g.stroke();
      }
      var k = F / (F + s.z), lw = Math.max(0.6, 2.2 * k);
      if (s.kind === 2) {
        // brand stamp: crossed circle drawn on the sheet surface
        var cx = 0.5, cy = 0.3, rr = 0.26;
        g.beginPath();
        for (var j = 0; j <= 24; j++) {
          var ang = j / 24 * Math.PI * 2, uu = cx + Math.cos(ang) * rr, vv = cy + Math.sin(ang) * rr * 0.707;
          var col0 = Math.max(0, Math.min(COLS - 1, Math.floor(uu * COLS))), fu = uu * COLS - col0;
          var top = lerp3(pts[col0 * 2], pts[col0 * 2 + 2], fu), bot = lerp3(pts[col0 * 2 + 1], pts[col0 * 2 + 3], fu);
          var q = proj(lerp3(top, bot, vv));
          if (j === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
        }
        g.strokeStyle = orange; g.lineWidth = lw * 1.4; g.stroke();
        for (var m = 0; m < 4; m++) lineAt(0.58 + m * 0.09, 0.2, 0.2 + s.lines[m] * 0.6, ink, lw);
      } else {
        lineAt(0.1, 0.2, 0.6, ink, lw * 1.8);
        var rows = s.kind === 1 ? 5 : 7;
        for (var r2 = 0; r2 < rows; r2++) lineAt(0.24 + r2 * (0.6 / rows), 0.2, 0.2 + s.lines[r2] * 0.6, ink, lw);
        if (s.kind === 1) lineAt(0.88, 0.6, 0.8, orange, lw * 1.8);
      }
    }

    function centerOf(s) { return proj([s.x, s.y, s.z]); }

    function step(dt) {
      time += dt;
      gust *= Math.pow(0.25, dt);
      var wx = 26 + scrollWind * 520 + gust * 600, wy = -34 - scrollWind * 420 - gust * 260;
      for (var i = 0; i < sheets.length; i++) {
        var s = sheets[i];
        var fx = Math.sin(time * 0.7 + s.ph) * 22, fy = Math.cos(time * 0.9 + s.ph * 1.3) * 16;
        var k = Math.min(1, 0.9 * dt);
        s.vx += (wx + fx - s.vx) * k;
        s.vy += (wy + fy - s.vy) * k;
        s.vz *= Math.pow(0.4, dt);
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        var spin = 1 + s.kick + scrollWind * 2.5;
        s.a += s.va * dt * spin; s.b += s.vb * dt * spin; s.c += s.vc * dt * spin;
        s.kick *= Math.pow(0.3, dt);
        if (s.z < -F * 0.6) { s.z = -F * 0.6; s.vz = Math.abs(s.vz); }
        var sc = F / (F + s.z), hw = W / 2 / sc + s.h * 1.2, hh = H / 2 / sc + s.h * 1.2;
        if (s.x > hw || s.y < -hh || s.x < -hw - s.w * 3 || s.y > hh + s.h * 3 || s.z > 2200) {
          s.z = rnd(Z0, Z1); s.kick = 0; s.vz = 0; place(s, false);
        }
        // pointer wind
        if (mouse.t > 0) {
          var c = centerOf(s), dx = c[0] - mouse.x, dy = c[1] - mouse.y, d2 = dx * dx + dy * dy, R = 170;
          if (d2 < R * R) {
            var f = (1 - Math.sqrt(d2) / R) / sc;
            s.vx += mouse.vx * f * 0.9; s.vy += mouse.vy * f * 0.9;
            s.kick = Math.min(4, s.kick + f * 0.06 * Math.hypot(mouse.vx, mouse.vy) / 60);
            var now = performance.now();
            if (now - lastSnd > 140 && Math.hypot(mouse.vx, mouse.vy) > 220) { lastSnd = now; Sound.play('rustle', 0.5 + f); }
          }
        }
      }
      mouse.t = Math.max(0, mouse.t - dt);
      mouse.vx *= 0.85; mouse.vy *= 0.85;
    }
    function draw() {
      g.clearRect(0, 0, W, H);
      sheets.sort(function (p, q) { return q.z - p.z; });
      for (var i = 0; i < sheets.length; i++) drawSheet(sheets[i]);
    }
    function frame(t) {
      raf = 0;
      if (!alive || !inView || doc.hidden) return;
      var dt = Math.min(0.05, Math.max(0.001, (t - (lastT || t)) / 1000));
      lastT = t;
      step(dt); draw();
      raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf && !reduced) { lastT = 0; raf = requestAnimationFrame(frame); } }

    var host = canvas.parentElement;
    host.addEventListener('pointermove', function (e) {
      var r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (mouse.x > -1e3) { mouse.vx = mouse.vx * 0.5 + (x - mouse.x) * 30 * 0.5; mouse.vy = mouse.vy * 0.5 + (y - mouse.y) * 30 * 0.5; }
      mouse.x = x; mouse.y = y; mouse.t = 0.25;
    }, { passive: true });
    host.addEventListener('pointerleave', function () { mouse.x = -1e4; mouse.y = -1e4; mouse.t = 0; });
    host.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a,button,.phone')) return;
      var r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      blast(x, y, 1);
    });
    function blast(x, y, power) {
      var hit = false;
      for (var i = 0; i < sheets.length; i++) {
        var s = sheets[i], c = centerOf(s), sc = F / (F + s.z), dx = c[0] - x, dy = c[1] - y, d = Math.hypot(dx, dy), R = Math.max(160, s.h * sc * 1.6);
        if (d < R) {
          var f = (1 - d / R) * power / sc;
          s.vx += (dx / (d || 1)) * 900 * f + 240 * f; s.vy += (dy / (d || 1)) * 900 * f - 420 * f; s.vz += rnd(-300, 300) * f;
          s.kick = Math.min(6, s.kick + 5 * f);
          hit = true;
        }
      }
      gust = Math.min(1.2, gust + 0.35 * power);
      Sound.play('whoosh', hit ? 1.1 : 0.7);
      start();
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { inView = es[0].isIntersecting; if (inView) start(); }).observe(canvas);
    }
    doc.addEventListener('visibilitychange', function () { if (!doc.hidden) start(); });
    window.addEventListener('resize', function () { resize(); }, { passive: true });
    resize();
    if (reduced) draw(); else start();

    return {
      blast: blast,
      setScroll: function (p) {
        var prev = scrollWind;
        scrollWind = Math.max(0, Math.min(1, p));
        if (scrollWind - prev > 0.06 && performance.now() - lastSnd > 900) { lastSnd = performance.now(); Sound.play('whoosh', 0.6); }
      },
      size: function () { return { w: W, h: H }; }
    };
  }

  var paperCanvas = doc.querySelector('canvas.papers'), papers = null;
  if (paperCanvas) papers = Papers(paperCanvas);

  /* ---------- header & scroll ---------- */
  var top = doc.querySelector('.top'), hero = doc.querySelector('.hero, .art-hero'), bar = doc.querySelector('.progress span');
  var ticking = false;
  function onScroll() {
    ticking = false;
    var y = window.scrollY || 0, hh = hero ? hero.offsetHeight : 0;
    if (top) top.classList.toggle('is-solid', y > Math.max(40, hh - 80));
    if (papers && hero) papers.setScroll(y / Math.max(1, hh * 0.8));
    if (bar) {
      var max = Math.max(1, doc.documentElement.scrollHeight - window.innerHeight);
      bar.style.transform = 'scaleX(' + Math.min(1, y / max).toFixed(4) + ')';
    }
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  /* ---------- Digistore24 affiliate attribution (no cookie, no storage, no external script) ---------- */
  (function () {
    var q = new URLSearchParams(location.search), aff = q.get('aff'), cam = q.get('cam') || q.get('campaignkey');
    if (!aff || !/^[\w.-]{1,64}$/.test(aff)) return;
    if (cam && !/^[\w.-]{1,64}$/.test(cam)) cam = null;
    doc.querySelectorAll('a[href]').forEach(function (a) {
      var u;
      try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return; }
      var ds = /(^|\.)checkout-ds24\.com$/.test(u.hostname), own = u.hostname === location.hostname && u.pathname !== location.pathname;
      if (!ds && !own) return;
      u.searchParams.set('aff', aff); if (cam) u.searchParams.set('cam', cam);
      a.setAttribute('href', u.toString());
    });
  })();

  /* ---------- reveal & fly-in ---------- */
  var anim = doc.querySelectorAll('.reveal, .fly');
  /* robots, screenshot tools and reviewers see the whole page at once */
  var botView = navigator.webdriver || /bot|crawl|spider|headless|lighthouse|preview|screenshot|slurp/i.test(navigator.userAgent || '');
  if ('IntersectionObserver' in window && !reduced && !botView) {
    var io = new IntersectionObserver(function (es) {
      var flew = false;
      es.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); if (e.target.classList.contains('fly')) flew = true; io.unobserve(e.target); }
      });
      if (flew) Sound.play('rustle', 0.8);
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });
    anim.forEach(function (el) { io.observe(el); });
  } else {
    anim.forEach(function (el) { el.classList.add('in'); });
  }

  /* ---------- tilt ---------- */
  if (finePointer && !reduced) {
    doc.querySelectorAll('[data-tilt]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.classList.add('tilting');
        el.style.setProperty('--rx', (-py * 9).toFixed(2) + 'deg');
        el.style.setProperty('--ry', (px * 11).toFixed(2) + 'deg');
      });
      el.addEventListener('pointerleave', function () {
        el.classList.remove('tilting');
        el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
      });
      el.addEventListener('pointerenter', function () { Sound.play('rustle', 0.45); });
    });
  }

  /* ---------- phone demo ---------- */
  var phone = doc.querySelector('.phone');
  if (phone) {
    var ok = phone.querySelector('.phone-ok');
    var live = function () { phone.classList.remove('is-gone'); void phone.offsetWidth; phone.classList.add('is-live'); };
    if ('IntersectionObserver' in window) {
      var pio = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { live(); pio.disconnect(); } });
      pio.observe(phone);
    } else live();
    if (ok) ok.addEventListener('click', function () {
      phone.classList.remove('is-live'); void phone.offsetWidth; phone.classList.add('is-gone');
      if (papers) {
        var r = ok.getBoundingClientRect(), c = paperCanvas.getBoundingClientRect();
        papers.blast(r.left - c.left + r.width / 2, r.top - c.top, 1.6);
      } else Sound.play('whoosh', 1);
      setTimeout(live, 2600);
    });
  }

  /* ---------- country & language ---------- */
  var CTY_LANGS = { ch: ['fr', 'de', 'it', 'en'], fr: ['fr'], be: ['fr', 'nl', 'de'], de: ['de'], it: ['it'], us: ['en'], ca: ['fr', 'en'] };
  var pageLang = root.getAttribute('lang') || 'fr';
  var chips = doc.querySelectorAll('.chips .chip');
  var det = doc.querySelector('.cty');
  function applyChip(ch, fx) {
    chips.forEach(function (o) { o.setAttribute('aria-pressed', o === ch ? 'true' : 'false'); });
    var set = function (sel, v) { doc.querySelectorAll(sel).forEach(function (n) { n.textContent = v; }); };
    set('.js-price', ch.getAttribute('data-price'));
    set('.js-pack', ch.getAttribute('data-pack'));
    set('.js-cname', ch.getAttribute('data-name'));
    var ul = doc.querySelector('.js-local');
    if (ul) {
      var tpl = ul.querySelector('svg');
      var svg = tpl ? tpl.outerHTML : '';
      ul.innerHTML = '';
      (ch.getAttribute('data-local') || '').split(';;').forEach(function (txt) {
        var li = doc.createElement('li');
        li.innerHTML = svg;
        var sp = doc.createElement('span'); sp.textContent = txt.trim();
        li.appendChild(sp); ul.appendChild(li);
      });
    }
    if (fx) {
      doc.querySelectorAll('.plan').forEach(function (p) {
        if (p.animate && !reduced) p.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-1.2deg) translateY(-4px)' }, { transform: 'rotate(0deg)' }], { duration: 420, easing: 'ease-out' });
      });
      Sound.play('rustle', 0.9);
    }
  }
  function setCountry(c, save, fx) {
    if (!CTY_LANGS[c] || CTY_LANGS[c].indexOf(pageLang) < 0) {
      c = 'ch';
      for (var key in CTY_LANGS) { if (CTY_LANGS[key].indexOf(pageLang) >= 0) { c = key; break; } }
    }
    if (save) store.set('nmp-country', c);
    var flag = doc.querySelector('.cty-row[data-c="' + c + '"] svg'), slot = doc.querySelector('.cty-f');
    if (flag && slot) { slot.innerHTML = ''; slot.appendChild(flag.cloneNode(true)); }
    doc.querySelectorAll('.cty-row').forEach(function (r) {
      var cur = r.getAttribute('data-c') === c;
      r.classList.toggle('is-cur', cur);
      r.querySelectorAll('a').forEach(function (a) { a.classList.toggle('is-on', cur && a.getAttribute('data-lang') === pageLang); });
    });
    var chip = doc.querySelector('.chips .chip[data-c="' + c + '"]');
    if (chip) applyChip(chip, fx);
  }
  (function () {
    var m = /[?&]c=([a-z]{2})(?:&|$)/.exec(location.search);
    var c = m ? m[1] : store.get('nmp-country');
    setCountry(c || 'ch', !!m, false);
    if (m && window.history && history.replaceState) {
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
    }
  })();
  chips.forEach(function (ch) {
    ch.addEventListener('click', function () { setCountry(ch.getAttribute('data-c'), true, true); });
  });
  if (det) {
    doc.addEventListener('click', function (e) { if (det.open && !det.contains(e.target)) det.open = false; });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && det.open) { det.open = false; var s = det.querySelector('summary'); if (s) s.focus(); } });
    det.addEventListener('toggle', function () { if (det.open) Sound.play('rustle', 0.7); });
  }

  /* ---------- language: remember the explicit choice, suggest gently ---------- */
  doc.querySelectorAll('a[data-lang]').forEach(function (a) {
    a.addEventListener('click', function () {
      store.set('nmp-lang', a.getAttribute('data-lang'));
      if (a.getAttribute('data-c')) store.set('nmp-country', a.getAttribute('data-c'));
    });
  });
  (function () {
    var page = root.getAttribute('lang') || 'fr';
    if (store.get('nmp-lang') || store.get('nmp-hint') === '0') return;
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    var want = nav.slice(0, 2).toLowerCase();
    var msg = { fr: 'Ce site existe aussi en français', de: 'Diese Seite gibt es auch auf Deutsch', it: 'Questo sito è anche in italiano', en: 'This site is also in English', nl: 'Deze website bestaat ook in het Nederlands' };
    if (!msg[want] || want === page) return;
    var link = doc.querySelector('.cty-row a[data-lang="' + want + '"]');
    if (!link) return;
    var box = doc.createElement('div');
    box.className = 'langhint';
    var a = doc.createElement('a');
    a.href = link.getAttribute('href');
    a.setAttribute('lang', want);
    var fl = link.closest('.cty-row') && link.closest('.cty-row').querySelector('svg');
    if (fl) a.appendChild(fl.cloneNode(true));
    a.appendChild(doc.createTextNode(msg[want] + ' →'));
    a.addEventListener('click', function () { store.set('nmp-lang', want); });
    var x = doc.createElement('button');
    x.type = 'button'; x.setAttribute('aria-label', '×'); x.textContent = '×';
    x.addEventListener('click', function () { store.set('nmp-hint', '0'); box.remove(); });
    box.appendChild(a); box.appendChild(x);
    doc.body.appendChild(box);
  })();

  /* ---------- cookie note (information only: no tracking here) ---------- */
  var ck = doc.querySelector('.cookie');
  if (ck && store.get('nmp-ck') !== '1') {
    ck.hidden = false;
    var b = ck.querySelector('button');
    if (b) b.addEventListener('click', function () { store.set('nmp-ck', '1'); ck.hidden = true; });
  }
})();
