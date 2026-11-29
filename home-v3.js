/* home-v3.js - index.html (home): 3 latest tracks, newest product as a 3D model in the shop tile, newsletter signup (footer).
   Needs config.js, media.js, community-core.js and portfolio.js before it (all deferred, in this order). No autoplay. No inline code (CSP). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.APP_CONFIG || {};

  /* ---------- portfolio ---------- */
  if (window.YLYPortfolio) {
    window.YLYPortfolio.renderGrid($('work-grid'), { limit: 3 });
  }

  /* ---------- shop tile: newest published product, floating in 3D (static cover as fallback; stays hidden on any failure) ---------- */
  (function () {
    var stage = $('shop-stage');
    var Y = window.YLY;
    if (!stage || !Y || !Y.db || String(cfg.SUPABASE_URL || '').indexOf('https://') !== 0) return;
    var db = Y.db;
    // explicit columns, never storage_path (see PRODUCT_COLS in shop.js)
    var COLS = 'id,title,image_url,model3d,price_cents,currency,created_at';
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function model(p) {
      var m = p && p.model3d;
      if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { m = null; } }
      return m && typeof m === 'object' && ((m.front && (m.type === 'book' || m.type === 'card')) || m.type === 'orb') ? m : null;
    }
    function imgUrl(u) {
      var r = /^https:\/\//i.test(u) ? u : db.storage.from('coverart-products').getPublicUrl(u).data.publicUrl;
      return window.YLYMedia ? window.YLYMedia.url(r) : r;
    }
    db.from('shop_products').select(COLS).eq('published', true).order('created_at', { ascending: false }).limit(1)
      .then(function (r) {
        var p = r && r.data && r.data[0];
        if (r.error || !p) return;
        var m = model(p);
        if (!m && !p.image_url) return;
        var href = window.YLYProducts ? window.YLYProducts.url(p.id) : 'product.html?id=' + encodeURIComponent(p.id);
        stage.setAttribute('href', href);
        stage.setAttribute('aria-label', p.title + ' (newest product)');
        stage.removeAttribute('tabindex');
        stage.innerHTML = p.image_url ? '<img src="' + esc(imgUrl(p.image_url)) + '" alt="" width="300" height="300" decoding="async">' : '';
        stage.hidden = false;
        var mount = function () {
          if (!m || !window.Product3D) return;
          try { window.Product3D.mount(stage, m, { size: 'small', alt: p.title }); } catch (e) {}
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
      }).catch(function () {});
  })();

  /* ---------- newsletter: same edge functions as free.html (free-kit + sound-drop) ---------- */
  (function () {
    var form = $('nl-form'); if (!form) return;
    var email = $('nl-email'), consent = $('nl-consent'), btn = $('nl-btn'), status = $('nl-status');
    var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    function fail(msg) { status.textContent = msg; status.classList.add('danger'); }
    function call(fn, body) {
      var h = { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_PUBLISHABLE_KEY };
      if (String(cfg.SUPABASE_PUBLISHABLE_KEY).split('.').length === 3) h.Authorization = 'Bearer ' + cfg.SUPABASE_PUBLISHABLE_KEY;
      return fetch(cfg.SUPABASE_URL + '/functions/v1/' + fn, { method: 'POST', headers: h, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j && j.ok, j: j || {} }; }); });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      status.classList.remove('danger'); status.textContent = '';
      var addr = email.value.trim();
      if (!EMAIL_RE.test(addr)) { fail('Please enter a valid email address.'); email.focus(); return; }
      var news = !!consent.checked; // optional: the kit comes either way, news only with the box ticked
      if (!cfg.SUPABASE_URL) { fail('Service is not available right now. Please try again.'); return; }
      var label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending …';
      call('free-kit', { email: addr, marketing_consent: news }).then(function (res) {
        if (!res.ok) throw new Error(res.j.error || 'Something went wrong.');
        try { if (window.ylyTrack) window.ylyTrack('freekit-signup'); } catch (x) {}
        // monthly Sound Drop subscription; the kit mail is already out, so a failure here is not shown as an error
        if (!news) return res;
        return call('sound-drop', { email: addr, marketing_consent: true, action: 'subscribe' }).catch(function () {}).then(function () { return res; });
      }).then(function (res) {
        status.textContent = res.j.already_sent ? 'We just sent it to you. Please check your inbox (and spam folder).' : 'Done! Check your inbox (and spam folder) for the download link.' + (news ? ' Please confirm your subscription in that email.' : '');
        email.value = ''; consent.checked = false;
      }).catch(function (err) {
        var m = String(err && err.message || 'Something went wrong.');
        fail(/try again|try another/i.test(m) ? m : m.replace(/[.!?\s]*$/, '') + '. Please try again.');
      }).then(function () { btn.disabled = false; btn.textContent = label; });
    });
  })();
})();
