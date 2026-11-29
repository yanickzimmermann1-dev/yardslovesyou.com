/* Shop radio: one quiet listening bar. Queue = shop products with a preview. State lives in sessionStorage ("yly-radio")
   so the bar carries over from shop.html to product pages. One Audio element, event "yly:audio" (who:"radio"). */
(function () {
  "use strict";
  var KEY = "yly-radio";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var mq = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  var IC = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l9 6-9 6zM17 6h2.5v12H17z" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  var queue = [], idx = 0, wantPlay = false, audio = null, bar = null, built = false, active = false;
  var els = {}, lastSave = 0, pendingTime = 0;

  /* ---------- queue from the shop ---------- */
  function parseJson(v) { if (typeof v === "string") { try { return JSON.parse(v); } catch (_) { return null; } } return v; }
  function tracksOf(p) {
    var l = parseJson(p.preview_tracks);
    l = Array.isArray(l) ? l.map(function (t) { return typeof t === "string" ? { file: t } : t; }).filter(function (t) { return t && (t.file || t.url); }) : [];
    if (!l.length && p.preview_audio) l = [{ file: p.preview_audio }];
    return l;
  }
  function isGuide(p) {
    var g = parseJson(p.guide);
    return !!(g && (Array.isArray(g.chapters) ? g.chapters.length : Object.keys(g).length)) || String(p.file_kind || "").toLowerCase() === "pdf";
  }
  function buildQueue(S) {
    var out = [];
    (S.products || []).forEach(function (p) {
      if (isGuide(p)) return;
      tracksOf(p).forEach(function (t) { // alle Hoerproben eines Produkts, nicht nur die erste
        var src = String(t.url || t.file);
        if (!/^https:\/\//i.test(src) && S.img) src = S.img(src);
        if (!/^https:\/\//i.test(src)) return;
        out.push({ id: String(p.id), title: String(p.title || ""), track: t.title ? String(t.title) : "", cover: p.image_url ? S.img(p.image_url) : "", url: src, link: S.link(p.id) });
      });
    });
    return out;
  }

  /* ---------- state ---------- */
  function save() {
    lastSave = Date.now();
    if (!active) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ queue: queue, index: idx, currentTime: audio ? audio.currentTime || 0 : 0, playing: !!wantPlay })); } catch (_) {}
  }
  function load() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (!s || !Array.isArray(s.queue) || !s.queue.length) return null;
      var q = s.queue.filter(function (t) { return t && t.id && t.url && /^https:\/\//i.test(String(t.url)); });
      if (!q.length) return null;
      s.queue = q; s.index = Math.max(0, Math.min(q.length - 1, +s.index || 0));
      return s;
    } catch (_) { return null; }
  }
  function clearState() { try { sessionStorage.removeItem(KEY); } catch (_) {} }

  /* ---------- bar ---------- */
  function build() {
    if (built) return; built = true;
    bar = document.createElement("div");
    bar.className = "yly-radio"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Shop radio"); bar.hidden = true;
    bar.innerHTML =
      '<div class="yr-cover" aria-hidden="true"><img alt="" width="40" height="40" decoding="async"></div>' +
      '<div class="yr-text" aria-live="polite" aria-atomic="true"><span class="yr-title"></span><span class="yr-meta"></span></div>' +
      '<div class="yr-ctrl">' +
        '<button class="yr-btn yr-play" type="button" data-yr="toggle" aria-label="Play">' + IC.play + "</button>" +
        '<button class="yr-btn" type="button" data-yr="next" aria-label="Next track">' + IC.next + "</button>" +
        '<a class="yr-view" href="#">View<span class="sr-only"> product</span></a>' +
        '<button class="yr-btn yr-close" type="button" data-yr="close" aria-label="Close shop radio">' + IC.close + "</button>" +
      "</div>" +
      '<div class="yr-line" aria-hidden="true"><span class="yr-fill"></span></div>';
    document.body.appendChild(bar);
    els.img = bar.querySelector("img"); els.cover = bar.querySelector(".yr-cover");
    els.title = bar.querySelector(".yr-title"); els.meta = bar.querySelector(".yr-meta");
    els.play = bar.querySelector(".yr-play"); els.view = bar.querySelector(".yr-view"); els.fill = bar.querySelector(".yr-fill");
    bar.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-yr]"); if (!b) return;
      var a = b.getAttribute("data-yr");
      if (a === "toggle") toggle(); else if (a === "next") next(); else close();
    });
    measureSticky();
    // .pd-sticky entsteht erst nach dem Rendern von product.js: bei jedem Scroll neu messen (rAF-gedrosselt)
    var rq = 0, kick = function () { if (!rq) rq = requestAnimationFrame(function () { rq = 0; measureSticky(); }); };
    document.addEventListener("scroll", kick, { passive: true, capture: true }); // auch wenn body/Container scrollt
    var obs = null;
    if (window.MutationObserver) { // Klassenwechsel der Kaufleiste (visible) sofort mitbekommen, sobald sie existiert
      var watch = function () { var st = document.querySelector(".pd-sticky"); if (st && !obs) { obs = new MutationObserver(kick); obs.observe(st, { attributes: true, attributeFilter: ["class"] }); kick(); return true; } return false; };
      if (!watch()) { var mo = new MutationObserver(function () { if (watch()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
    }
    window.addEventListener("resize", kick);
  }
  function measureSticky() {
    var s = document.querySelector(".pd-sticky");
    var v = s && s.classList.contains("visible") ? s.offsetHeight + "px" : "0px";
    if (document.documentElement.style.getPropertyValue("--radio-stk") !== v) document.documentElement.style.setProperty("--radio-stk", v);
  }
  function show(v) {
    build();
    if (v && bar.hidden) {
      bar.hidden = false;
      if (!(mq && mq.matches)) { bar.classList.add("yr-in"); setTimeout(function () { bar.classList.remove("yr-in"); }, 260); }
    } else if (!v) bar.hidden = true;
    document.body.classList.toggle("radio-on", !!v);
  }
  function render() {
    var t = queue[idx]; if (!t) return;
    els.title.textContent = t.track ? t.track + " \u00b7 " + t.title : t.title;
    els.meta.textContent = (wantPlay ? "Now playing" : "Paused") + " · " + (idx + 1) + " / " + queue.length;
    if (t.cover) { els.img.src = t.cover; els.cover.hidden = false; } else { els.img.removeAttribute("src"); els.cover.hidden = true; }
    els.view.href = t.link || "#";
    els.play.innerHTML = wantPlay ? IC.pause : IC.play;
    els.play.setAttribute("aria-label", wantPlay ? "Pause" : "Play");
    els.play.setAttribute("aria-pressed", wantPlay ? "true" : "false");
    progress();
  }
  function progress() {
    if (!els.fill) return;
    var d = audio && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    els.fill.style.width = d ? Math.min(100, (audio.currentTime / d) * 100) + "%" : "0%";
  }

  /* ---------- audio ---------- */
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio(); audio.preload = "auto";
    audio.addEventListener("timeupdate", function () { progress(); if (Date.now() - lastSave > 3000) save(); });
    audio.addEventListener("ended", next);
    audio.addEventListener("error", function () { if (active) next(); });
    audio.addEventListener("loadedmetadata", function () {
      if (pendingTime > 0 && isFinite(audio.duration) && pendingTime < audio.duration - 1) { try { audio.currentTime = pendingTime; } catch (_) {} }
      pendingTime = 0;
    });
    audio.addEventListener("pause", function () { if (active && wantPlay && !audio.ended && !switching && !leaving) { wantPlay = false; render(); save(); } });
    return audio;
  }
  var switching = false, leaving = false;
  function load_track(autoplay) {
    var t = queue[idx]; if (!t) return;
    var a = ensureAudio();
    switching = true; a.src = t.url; switching = false;
    wantPlay = !!autoplay; render();
    meta();
    if (autoplay) tryPlay();
    save();
  }
  function tryPlay() {
    var a = ensureAudio();
    try { window.dispatchEvent(new CustomEvent("yly:audio", { detail: { who: "radio" } })); } catch (_) {}
    var pr = a.play();
    wantPlay = true; render();
    if (pr && pr.catch) pr.catch(function () { wantPlay = false; render(); save(); });
  }
  function toggle() {
    if (!audio) return;
    if (audio.paused) tryPlay(); else { wantPlay = false; audio.pause(); render(); save(); }
  }
  function next() {
    if (idx >= queue.length - 1) { close(); return; }
    idx++; pendingTime = 0; load_track(true);
  }
  function close() {
    active = false; wantPlay = false;
    if (audio) { try { audio.pause(); } catch (_) {} audio.removeAttribute("src"); try { audio.load(); } catch (_) {} }
    clearState(); show(false);
    if (window.navigator.mediaSession) { try { navigator.mediaSession.playbackState = "none"; } catch (_) {} }
    syncBtn();
  }
  function meta() {
    var ms = navigator.mediaSession, t = queue[idx]; if (!ms || !t || typeof MediaMetadata === "undefined") return;
    try {
      ms.metadata = new MediaMetadata({ title: t.track || t.title, artist: "YARDSLOVESYOU", album: "Shop radio", artwork: t.cover ? [{ src: t.cover }] : [] });
      ms.setActionHandler("play", function () { if (audio && audio.paused) tryPlay(); });
      ms.setActionHandler("pause", function () { if (audio && !audio.paused) toggle(); });
      ms.setActionHandler("nexttrack", next);
    } catch (_) {}
  }
  function startRadio(q, i, time, autoplay) {
    queue = q; idx = i; pendingTime = time || 0; active = true;
    build(); show(true); syncBtn(); load_track(autoplay);
  }

  window.addEventListener("pageshow", function () { leaving = false; });
  window.addEventListener("yly:audio", function (e) {
    if (!active || !e.detail || e.detail.who === "radio") return;
    if (audio && !audio.paused) audio.pause();
    wantPlay = false; render(); save();
  });
  window.addEventListener("pagehide", function () { leaving = true; save(); if (audio) { try { audio.pause(); } catch (_) {} } });

  /* ---------- API ---------- */
  window.YLYRadio = {
    active: function () { return active; },
    jumpTo: function (id) {
      for (var i = 0; i < queue.length; i++) if (queue[i].id === String(id)) { idx = i; pendingTime = 0; load_track(true); return true; }
      return false;
    }
  };

  /* ---------- start button in the "All products" header ---------- */
  var startBtn = null;
  function syncBtn() { if (startBtn) startBtn.hidden = active; }
  function inject(tries) {
    var head = document.querySelector("#downloads"); // Kopf "All products", Knopf neben der Anzahl
    if (!head || startBtn) return;
    var S = window.YLYShop; if (!S || !Array.isArray(S.products)) return;
    var q = buildQueue(S); if (!q.length) return;
    startBtn = document.createElement("button");
    startBtn.type = "button"; startBtn.className = "yr-start"; startBtn.textContent = "Play the shop";
    startBtn.setAttribute("aria-label", "Play the shop: " + q.length + (q.length === 1 ? " preview" : " previews") + ", one after another");
    var cnt = document.getElementById("shop-count");
    var wrap = document.createElement("div"); wrap.className = "yr-head";
    if (cnt && cnt.parentNode === head) { head.insertBefore(wrap, cnt); wrap.appendChild(startBtn); wrap.appendChild(cnt); } else { head.appendChild(wrap); wrap.appendChild(startBtn); }
    syncBtn();
    startBtn.addEventListener("click", function () { startRadio(buildQueue(window.YLYShop), 0, 0, true); });
  }

  /* ---------- init ---------- */
  function restore() {
    var s = load(); if (!s) return;
    startRadio(s.queue, s.index, +s.currentTime || 0, !!s.playing);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", restore); else restore();
  window.addEventListener("yly:shop-products", function () { inject(0); });
  if (window.YLYShop) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { inject(0); }); else inject(0); }
})();
