/* motion.js – weiche Bewegung: Scroll-Blur, Einblenden, Wellen, Karten-Neigung.
   Greift nur auf Optik zu, fasst keine Formulare/Speicher an und überschreibt keine Globals. */
(function () {
  'use strict';
  try {
    var doc = document;
    var root = doc.documentElement;
    var reduce = false;
    try { reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}

    // CSS blendet .rv nur aus, wenn diese Klasse existiert
    root.classList.add('js-motion');

    /* WAVEBAR: the animated wave progress bar at the very top (coloured per area) stays on. */
    var WAVEBAR = true;

    /* ---------- Schallwellen-Leiste oben (ersetzt den Scroll-Balken) ---------- */
    function makeWave(body) {
      var cv, ctx;
      try {
        cv = doc.createElement('canvas');
        cv.className = 'wavebar';
        cv.setAttribute('aria-hidden', 'true');
        ctx = cv.getContext('2d');
        if (!ctx) return null;
        body.appendChild(cv);
      } catch (e) { return null; }
      var W = 0, H = 12, dpr = 1, prog = 0, shown = false, lastY = null, vel = 0, raf = 0, last = 0, phase = 0, T = 0;
      function size() {
        var r = cv.getBoundingClientRect();
        W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
        dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      function yAt(x, t, amp, headX) {
        var env = 0.8 + 0.2 * (Math.sin(x * 0.006 + t * 0.35) * 0.5 + Math.sin(x * 0.0137 - t * 0.23 + 1.3) * 0.3 + Math.sin(x * 0.0031 + t * 0.11 + 2.1) * 0.2) * 1.0;
        env = Math.max(0.6, Math.min(1, env));
        var k = 2 * Math.PI / 17;
        var taper = 1;
        if (headX != null) taper = Math.max(0, Math.min(1, (headX - x) / 30));
        // sanfter Auslauf zu den Rändern (flache Enden)
        var edge = Math.min(1, x / 30, (W - x) / 30);
        return (H / 2) + amp * env * taper * edge * Math.sin(k * x + phase);
      }
      function path(x0, x1, t, amp, headX) {
        ctx.beginPath();
        for (var x = x0; x <= x1; x += 1.5) {
          var y = yAt(x, t, amp, headX);
          if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      var _wc;
      /* Header wavebar colour per area (service pink, shop brass, free teal, lab lilac-blue); null = default purple (home/legal).
         Same colours as before the redesign: shop/free/lab read --accent-rgb (unslop.css body[data-area]), service stays fixed pink. */
      function waveCol() {
        if (_wc !== undefined) return _wc;
        _wc = null;
        try {
          var a = document.body && document.body.getAttribute('data-area');
          if (a === 'service') _wc = { s: '#d3a1ce', f: 'rgba(211,161,206,.18)', sh: '#b070a9' };
          else if (a === 'shop' || a === 'free' || a === 'lab') {
            var v = getComputedStyle(document.body).getPropertyValue('--accent-rgb').trim().split(',').map(Number);
            if (v.length === 3 && v.every(isFinite)) _wc = { s: 'rgb(' + v.join(',') + ')', f: 'rgba(' + v.join(',') + ',.18)', sh: 'rgb(' + v.map(function (x) { return Math.round(x * 0.72); }).join(',') + ')' };
          }
        } catch (e) {}
        return _wc;
      }
      function draw() {
        ctx.clearRect(0, 0, W, H);
        var maxA = W < 720 ? 3 : 3.5;
        var amp = maxA * (1 + Math.min(0.25, vel)) * (reduce ? 0.8 : 1 + 0.04 * Math.sin(T * 17));
        amp = Math.min(maxA * 1.25, amp);
        var headX = prog * W;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.shadowBlur = 0;
        var wc = waveCol();
        ctx.strokeStyle = wc ? wc.f : 'rgba(188,160,233,.18)'; ctx.lineWidth = 1;
        path(Math.max(0, headX - 1), W, T, amp * 0.35, null);
        if (headX > 1) {
          ctx.strokeStyle = wc ? wc.s : '#bca0e9'; ctx.lineWidth = 1.75;
          ctx.shadowColor = wc ? wc.sh : '#8944bb'; ctx.shadowBlur = 6;
          path(0, headX, T, amp, headX);
          ctx.shadowBlur = 0;
        }
      }
      function frame(now) {
        raf = 0;
        if (!shown || doc.hidden) return;
        var dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016; last = now;
        vel *= Math.exp(-dt * 3);
        T += dt; phase += dt * (1.2 + vel * 6);
        draw();
        raf = requestAnimationFrame(frame);
      }
      function kick() { if (!reduce && !raf && shown && !doc.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
      doc.addEventListener('visibilitychange', function () {
        if (doc.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } } else kick();
      });
      window.addEventListener('resize', function () { size(); if (shown) draw(); }, { passive: true });
      size();
      return {
        set: function (p, y) {
          if (p < 0) { shown = false; cv.style.display = 'none'; if (raf) { cancelAnimationFrame(raf); raf = 0; } return; }
          if (!shown) { shown = true; cv.style.display = ''; size(); }
          prog = p;
          if (lastY !== null) vel = Math.min(1, vel + Math.min(1, Math.abs(y - lastY) / 120) * 0.25);
          lastY = y;
          if (reduce) { phase = 0.6; draw(); } else kick();
        }
      };
    }

    function init() {
      var body = doc.body;
      if (!body) return;

      /* ---------- Hintergrund & Fortschritt ---------- */
      var bar = null, topbar = null;
      bar = WAVEBAR ? makeWave(body) : null;

      /* ---------- Handy: Navigation aus der Kopfzeile lösen ----------
         iOS Safari zeigt eine fixierte Leiste innerhalb des (sticky) Headers
         teils nicht an. Darum hängt sie auf Handys direkt am <body>. */
      try {
        var nav = doc.querySelector('.topbar nav[aria-label="Main"]');
        var navHome = nav && nav.parentNode, navNext = nav && nav.nextSibling;
        var mq = window.matchMedia && window.matchMedia('(max-width: 720px)');
        var placeNav = function () {
          if (!nav || !mq) return;
          if (mq.matches) { if (nav.parentNode !== body) body.appendChild(nav); }
          else if (nav.parentNode !== navHome) navHome.insertBefore(nav, navNext);
        };
        placeNav();
        if (mq) { if (mq.addEventListener) mq.addEventListener('change', placeNav); else if (mq.addListener) mq.addListener(placeNav); }
      } catch (e) {}

      var ticking = false;
      function update() {
        ticking = false;
        try {
          var y = window.scrollY || window.pageYOffset || 0;
          var max = Math.max(1, root.scrollHeight - window.innerHeight);
          // Fortschrittsbalken oben
          if (bar) bar.set(max < 40 ? -1 : Math.min(1, y / max), y);
          // Kopfzeile wird kompakter
          if (!topbar || !topbar.isConnected) topbar = doc.querySelector('.topbar');
          if (topbar) topbar.classList.toggle('scrolled', y > 12);
        } catch (e) {}
      }
      function onScroll() {
        if (ticking) return;
        ticking = true;
        (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(update);
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
      window.addEventListener('load', onScroll);
      update();

      /* ---------- Einblenden beim Scrollen ---------- */
      var RV_SEL = '.section-head, .product, .service-card, .track, .cp, .free-nav a, .pd-section, .product-detail, .mc, .drop, .free-kit, .acc-card, .steps li, .upload-card, .bl, .cm, .bl-cta, .about-box, .legal, .pf-head, .fineprint, .home-section > .section-head, .service-grid > *, .mc-tiles > *';
      // Stagger-Raster: 16tel-Noten bei 140 BPM = 60000/140/4 = ~107 ms pro Schritt
      var RV_STEP = 107;
      var RV_SKIP = '.pd-sticky, .live-pill, dialog, .cm-roll, .bl-grid';

      if (!reduce && 'IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            var el = en.target;
            el.classList.add('in');
            io.unobserve(el);
            // Verzögerung entfernen, damit Hover-Effekte später nicht träge sind
            if (el.style.transitionDelay) {
              setTimeout(function () { el.style.transitionDelay = ''; }, 1200);
            }
          });
        }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });

        var scanQueued = false, initialScan = true;
        var scan = function () {
          scanQueued = false;
          try {
            var found = [], inView = [];
            var list = body.querySelectorAll(RV_SEL);
            for (var i = 0; i < list.length; i++) {
              var el = list[i];
              if (el.dataset.rv === '1') continue;
              if (el.classList.contains('hero')) continue;
              if (el.hasAttribute('data-hs')) continue; // home-scroll.js animiert dieses Element selbst
              if (el.closest(RV_SKIP)) continue;
              // Tab im Hintergrund: nichts verstecken (IntersectionObserver/rAF laufen dort verzögert -> leere Karten)
              if (doc.hidden) { inView.push(el); continue; }
              // Elemente im ersten Viewport starten im Endzustand (kein Einblenden/Verschieben)
              if (initialScan || performance.now() < 3000) {
                var br = el.getBoundingClientRect();
                if (br.bottom > 0 && br.top < window.innerHeight) { inView.push(el); continue; }
              }
              found.push(el);
            }
            for (var iv = 0; iv < inView.length; iv++) inView[iv].dataset.rv = '1';   // writes after all reads (no layout thrash)
            // Gruppen je Elternelement für die Staffelung
            var parents = [];
            var groups = [];
            found.forEach(function (el) {
              var idx = parents.indexOf(el.parentNode);
              if (idx < 0) { parents.push(el.parentNode); groups.push([el]); }
              else groups[idx].push(el);
            });
            groups.forEach(function (g) {
              g.forEach(function (el, n) {
                el.dataset.rv = '1';
                el.classList.add('rv');
                if (g.length > 1) el.style.transitionDelay = ((n % 4) * RV_STEP) + 'ms'; // quantisiert aufs 16tel-Raster (max. 3 Schritte = 321 ms)
                io.observe(el);
              });
            });
          } catch (e) {}
        };
        var queueScan = function () {
          if (scanQueued) return;
          scanQueued = true;
          requestAnimationFrame(scan);
        };
        scan();
        initialScan = false;
        // Später gerenderte Listen (Shop, Community, Mix Check) einsammeln
        try {
          new MutationObserver(queueScan).observe(body, { childList: true, subtree: true });
        } catch (e) {}

        // Sicherheitsnetz: sichtbare Elemente nie versteckt lassen (nach dem Laden, beim Scrollen, beim Zurückkehren in den Tab)
        var revealVisible = function () {
          try {
            var hidden = doc.querySelectorAll('.rv:not(.in)');
            for (var i = 0; i < hidden.length; i++) {
              if (hidden[i].getBoundingClientRect().top < window.innerHeight) hidden[i].classList.add('in');
            }
          } catch (e) {}
        };
        setTimeout(revealVisible, 1200);
        var rvT = null;
        window.addEventListener('scroll', function () { if (rvT) return; rvT = setTimeout(function () { rvT = null; revealVisible(); }, 250); }, { passive: true });
        doc.addEventListener('visibilitychange', function () { if (!doc.hidden) revealVisible(); });
      }
    }

    if (doc.body) init();
    else doc.addEventListener('DOMContentLoaded', init);
  } catch (err) { /* Seite darf nie wegen Animationen kaputtgehen */ }
})();
