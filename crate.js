/* Crate digging: Plattenkiste oben im Shop. Produkte kommen von shop.js (window.YLYShop + Event "yly:shop-products"),
   keine eigene Supabase-Abfrage. Audio: ein HTMLAudioElement, Event "yly:audio" (who:"crate") wie auf der ganzen Seite. */
(function () {
  "use strict";
  var root = document.getElementById("crate"), body = document.getElementById("crate-body");
  if (!root || !body) return;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var mq = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  var MUTE_KEY = "yly-crate-muted";
  var items = [], cur = 0, interacted = false, muted = false, built = false;
  var CART_IC = '<svg class="ic-add" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2.3l2.1 11h10.4l2.1-8H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/><path d="M12.5 8.5v4M10.5 10.5h4"/></svg><svg class="ic-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>';
  try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch (_) {}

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

  function modelOf(p) {
    var m = parseJson(p && p.model3d);
    return m && typeof m === "object" && ((m.front && (m.type === "book" || m.type === "card")) || m.type === "orb") ? m : null;
  }

  /* 3D model: one at a time, in its own layer above the active sleeve (outside the transformed sleeves) */
  var modelLayer = null, modelH = null, modelT = 0;
  function dropModel() {
    clearTimeout(modelT);
    if (modelH) { try { modelH.destroy(); } catch (_) {} modelH = null; }
    if (modelLayer) modelLayer.innerHTML = "";
    sleeves.forEach(function (el) { el.classList.remove("has-model"); });
  }
  function showModel() {
    dropModel();
    var it = items[cur];
    if (!modelLayer || !it || !it.model || !window.Product3D) return;
    var idx = cur;
    modelT = setTimeout(function () { /* debounce while flipping quickly */
      if (idx !== cur || !modelLayer) return;
      var host = document.createElement("div"); host.className = "crate-model-in";
      modelLayer.appendChild(host);
      var sl = sleeves[idx];
      try { modelH = window.Product3D.mount(host, it.model, { size: "small", alt: it.title, onfail: function () { if (host.parentNode) host.parentNode.removeChild(host); if (sl) sl.classList.remove("has-model"); } }); } catch (_) {}
      if (modelH && sl) sl.classList.add("has-model"); // Huelle wird zur ruhigen Rueckwand, das Modell schwebt davor
    }, 180);
  }

  function prep(S) {
    var catName = {};
    (S.cats || []).forEach(function (c) { catName[c.slug] = c.name; });
    return (S.products || []).map(function (p) {
      var t = tracksOf(p), guide = isGuide(p);
      var first = t[0], src = first ? String(first.url || first.file) : "";
      if (src && !/^https:\/\//i.test(src) && S.img) src = S.img(src);
      return {
        p: p, id: String(p.id), title: String(p.title || ""), cat: catName[p.category] || "",
        cover: p.image_url ? S.img(p.image_url) : "", guide: guide, audio: guide ? "" : (/^https:\/\//i.test(src) ? src : ""),
        url: S.link(p.id), price: S.money(p.price_cents, p.currency), free: Number(p.price_cents) === 0,
        cur: String(p.currency || "chf").toLowerCase(), model: modelOf(p)
      };
    });
  }

  /* ---------- Audio ---------- */
  var audio = null, fadeT = 0, startT = 0, playing = false;
  function fadeOut(a) {
    if (!a) return;
    var n = 0, iv = setInterval(function () {
      n++; try { a.volume = Math.max(0, a.volume - 0.14); } catch (_) {}
      if (n > 8 || a.volume <= 0.02) { clearInterval(iv); try { a.pause(); } catch (_) {} }
    }, 30);
  }
  function stopAudio(fast) {
    clearTimeout(startT);
    var a = audio; audio = null;
    if (a) { if (fast) { try { a.pause(); } catch (_) {} } else fadeOut(a); }
    setPlaying(false);
  }
  function setPlaying(v) {
    playing = v; var n = body.querySelector(".crate-now");
    if (n) n.textContent = v ? "Playing preview" : "";
  }
  function startAudio() {
    stopAudio(false);
    var it = items[cur];
    if (window.YLYRadio && YLYRadio.active()) return; // radio is the only player while it runs
    if (!interacted || muted || !it || !it.audio) return;
    var idx = cur;
    startT = setTimeout(function () {
      if (idx !== cur) return;
      var a = new Audio(); a.preload = "auto"; a.src = it.audio; a.volume = 0;
      audio = a;
      try { window.dispatchEvent(new CustomEvent("yly:audio", { detail: { who: "crate" } })); } catch (_) {}
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () { if (audio === a) { audio = null; setPlaying(false); } });
      a.addEventListener("playing", function () { if (audio === a) { setPlaying(true); var n = 0, iv = setInterval(function () { n++; try { a.volume = Math.min(0.85, n * 0.12); } catch (_) {} if (n > 8 || audio !== a) clearInterval(iv); }, 30); } });
      a.addEventListener("ended", function () { if (audio === a) { audio = null; setPlaying(false); } });
      a.addEventListener("error", function () { if (audio === a) { audio = null; setPlaying(false); } });
    }, 280);
  }
  window.addEventListener("yly:audio", function (e) { if (e.detail && e.detail.who !== "crate") stopAudio(true); });
  window.addEventListener("pagehide", function () { stopAudio(true); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) stopAudio(true); });

  /* ---------- Rendering ---------- */
  var stage, sleeves = [], infoEl, prevB, nextB, muteB, counter;
  function sleeveHtml(it, i) {
    var inner = it.cover
      ? '<img src="' + esc(it.cover) + '" alt="" width="400" height="400" decoding="async"' + (i > 6 ? ' loading="lazy"' : "") + ">"
      : '<span class="cs-title">' + esc(it.title) + "</span>";
    return '<div class="crate-sleeve' + (it.guide ? " is-guide" : "") + '" data-i="' + i + '" aria-hidden="true">' + inner + "</div>";
  }
  function build() {
    built = true;
    body.innerHTML =
      '<div class="crate-stage-wrap">' +
        '<div class="crate-stage" id="crate-stage" tabindex="0" role="group" aria-roledescription="carousel" aria-label="Product crate. Use the arrow keys to flip.">' +
          '<div class="crate-sleeves">' + items.map(sleeveHtml).join("") + "</div>" +
          '<div class="crate-model" aria-hidden="true"></div>' +
          '<div class="crate-lip" aria-hidden="true"></div>' +
        "</div>" +
        '<div class="crate-ctrl">' +
          '<button class="crate-btn" type="button" data-act="prev" aria-label="Previous product">Previous</button>' +
          '<span class="crate-count muted" aria-hidden="true"></span>' +
          '<button class="crate-btn" type="button" data-act="next" aria-label="Next product">Next</button>' +
          '<button class="crate-btn crate-mute" type="button" data-act="mute" aria-pressed="false"></button>' +
        "</div>" +
      "</div>" +
      '<div class="crate-info"></div>';
    stage = body.querySelector(".crate-stage");
    modelLayer = body.querySelector(".crate-model");
    sleeves = [].slice.call(body.querySelectorAll(".crate-sleeve"));
    infoEl = body.querySelector(".crate-info");
    prevB = body.querySelector('[data-act="prev"]'); nextB = body.querySelector('[data-act="next"]');
    muteB = body.querySelector('[data-act="mute"]'); counter = body.querySelector(".crate-count");
    bind();
  }
  function flat() { return !!(mq && mq.matches); }
  function layout() {
    var n = items.length;
    for (var i = 0; i < n; i++) {
      var d = i - cur, el = sleeves[i], t, o = 1, z = n - Math.abs(d);
      if (flat()) { t = ""; o = d === 0 ? 1 : 0; }
      else if (d === 0) t = "translate3d(0,-10%,40px) rotateX(-4deg)";
      else if (d < 0) { var a = -d; t = "translate3d(0," + (4 + a * 2) + "%," + (24 - a * 4) + "px) rotateX(-72deg)"; o = a > 3 ? 0 : 1; }
      else { t = "translate3d(0," + (-d * 4) + "%," + (-d * 34) + "px) rotateX(9deg)"; o = d > 5 ? 0 : 1; }
      el.style.transform = t; el.style.opacity = o; el.style.zIndex = d <= 0 ? 100 + i : 100 + n - i;
      el.style.pointerEvents = o && !flat() ? "auto" : "none";
      el.classList.toggle("is-active", d === 0);
    }
    prevB.disabled = cur <= 0; nextB.disabled = cur >= n - 1;
    counter.textContent = (cur + 1) + " / " + n;
  }
  function muteUi() {
    muteB.setAttribute("aria-pressed", muted ? "true" : "false");
    muteB.textContent = muted ? "Sound off" : "Sound on";
    muteB.setAttribute("aria-label", muted ? "Turn preview sound on" : "Turn preview sound off");
  }
  function info() {
    var it = items[cur], p = it.p;
    var cartBtn = '<button class="button crate-add" type="button" data-cart-add="' + esc(it.id) + '" data-cart-title="' + esc(it.title) + '" data-cart-price="' + esc(p.price_cents) + '" data-cart-currency="' + esc(it.cur) + '" data-cart-cover="' + esc(it.cover) + '" aria-label="Add ' + esc(it.title) + ' to cart">' + CART_IC + '<span class="cart-lbl">Add to cart</span></button>';
    infoEl.innerHTML =
      '<div class="crate-live" aria-live="polite" aria-atomic="true">' +
        '<h3 class="crate-name">' + esc(it.title) + "</h3>" +
        '<p class="crate-meta muted">' + (it.cat ? esc(it.cat) : (it.guide ? "Guide" : "Sound kit")) + (it.guide ? " · PDF" : "") + "</p>" +
      "</div>" +
      '<p class="crate-price">' + (it.free ? "Free" : esc(it.price)) + "</p>" +
      '<div class="crate-actions"><a class="outline crate-view" href="' + esc(it.url) + '">View<span class="sr-only"> ' + esc(it.title) + "</span></a>" + cartBtn + "</div>" +
      '<p class="crate-now muted" aria-hidden="true"></p>';
    if (playing) setPlaying(true);
  }
  var last = -1;
  function go(i, user) {
    i = Math.max(0, Math.min(items.length - 1, i));
    if (user) interacted = true;
    if (i === cur && last !== -1) { if (user && !audio) startAudio(); return; }
    cur = i; last = i;
    layout(); info(); showModel();
    if (user && window.YLYRadio && YLYRadio.active() && items[cur] && items[cur].audio) { stopAudio(true); YLYRadio.jumpTo(items[cur].id); return; }
    startAudio();
  }

  /* ---------- Input ---------- */
  var wheelAcc = 0, wheelT = 0, wheelLock = 0;
  function bind() {
    body.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act]");
      if (b) {
        interacted = true;
        var a = b.getAttribute("data-act");
        if (a === "prev") go(cur - 1, true);
        else if (a === "next") go(cur + 1, true);
        else {
          muted = !muted; try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch (_) {}
          muteUi(); if (muted) stopAudio(false); else startAudio();
        }
        return;
      }
      var s = e.target.closest && e.target.closest(".crate-sleeve");
      if (s && !dragged) { go(+s.getAttribute("data-i"), true); }
    });
    stage.addEventListener("keydown", function (e) {
      var k = e.key, d = 0;
      if (k === "ArrowRight" || k === "ArrowDown") d = 1; else if (k === "ArrowLeft" || k === "ArrowUp") d = -1;
      else if (k === "Home") { e.preventDefault(); go(0, true); return; } else if (k === "End") { e.preventDefault(); go(items.length - 1, true); return; }
      if (!d) return;
      e.preventDefault(); go(cur + d, true);
    });
    stage.addEventListener("wheel", function (e) {
      var horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      var delta = horiz ? e.deltaX : e.deltaY, dir = delta > 0 ? 1 : -1;
      if (!delta) return;
      var atEnd = (dir > 0 && cur >= items.length - 1) || (dir < 0 && cur <= 0);
      if (atEnd && !horiz) return;       // an den Enden scrollt die Seite weiter
      if (atEnd) return;
      e.preventDefault(); interacted = true;
      var now = Date.now();
      if (now - wheelT > 220) wheelAcc = 0;
      wheelT = now; wheelAcc += delta;
      if (now < wheelLock) return;
      if (Math.abs(wheelAcc) >= 40) { wheelAcc = 0; wheelLock = now + 240; go(cur + dir, true); }
    }, { passive: false });

    var sx = 0, sy = 0, active = false, id = null, dragged = false;
    stage.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button) return;
      interacted = true; active = true; dragged = false; id = e.pointerId; sx = e.clientX; sy = e.clientY;
    });
    stage.addEventListener("pointermove", function (e) {
      if (!active || e.pointerId !== id) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        dragged = true; sx = e.clientX; sy = e.clientY;
        go(cur + (dx < 0 ? 1 : -1), true);
      }
    });
    var end = function (e) { if (e.pointerId === id) { active = false; setTimeout(function () { dragged = false; }, 0); } };
    stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
    stage.addEventListener("dragstart", function (e) { e.preventDefault(); });
    if (mq && mq.addEventListener) mq.addEventListener("change", layout);
  }

  function init() {
    var S = window.YLYShop;
    if (!S || !Array.isArray(S.products)) return;
    var list = prep(S);
    if (!list.length) { root.hidden = true; return; }
    stopAudio(true); dropModel(); items = list;
    if (cur >= items.length) cur = 0;
    last = -1; build(); muteUi(); go(cur, false);
    root.hidden = false;
  }
  window.YLYCrate = { go: function (id) { for (var i = 0; i < items.length; i++) if (items[i].id === String(id)) { if (built) go(i, false); return true; } return false; } };
  window.addEventListener("yly:shop-products", init);
  if (window.YLYShop) init();
})();
