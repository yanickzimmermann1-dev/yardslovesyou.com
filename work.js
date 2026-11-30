/* work.js - Work page: list of tracks (work-items.js) with inline audio players. */
(function () {
  'use strict';
  var data = window.YLYWork || { items: [], r2: '' };
  var grid = document.getElementById('wk-grid');
  if (!grid) return;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function url(f) { f = String(f || ''); return (/^https?:\/\//.test(f) || f.indexOf('/') > -1) ? f : data.r2 + f; }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // newest first, undated last (stable)
  var items = data.items.map(function (it, i) { it._i = i; return it; }).sort(function (a, b) {
    if (a.date && b.date) return a.date < b.date ? 1 : a.date > b.date ? -1 : a._i - b._i;
    if (a.date) return -1; if (b.date) return 1; return a._i - b._i;
  });

  // ---------- cards ----------
  var PLAY = '<svg class="wk-i-play" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,3.5 20,12 6,20.5"/></svg><svg class="wk-i-pause" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
  function meta(it) {
    var m = [];
    if (it.bpm) m.push(it.bpm + ' BPM'); if (it.key) m.push(it.key);
    if (it.date) m.push(it.date.slice(0, 7));
    return m.join(' · ');
  }
  function wave(it) {
    var h = hash(it.title || it.file), s = '';
    for (var i = 0; i < 28; i++) { h = (h * 1103515245 + 12345) & 0x7fffffff; s += '<span style="height:' + (22 + (h % 70)) + '%"></span>'; }
    return s;
  }
  function card(it, idx) {
    var cls = 'wk-item wk-audio wk-v' + (hash(it.title || it.file || String(idx)) % 3);
    var m = meta(it);
    var lz = idx < 6 ? '' : 'loading="lazy" '; // first cards are above the fold: load right away (lazy left them as grey boxes)
    var t = esc(it.title || '');
    var body = (it.cover ? '<div class="wk-cover"><img src="' + esc(url(it.cover)) + '" alt="" ' + lz + 'decoding="async" width="400" height="400"></div>' : '') +
      '<div class="wk-body"><h3 class="wk-title">' + t + '</h3>' + (m ? '<p class="wk-meta">' + esc(m) + '</p>' : '') +
      '<div class="wk-player"><audio preload="none" src="' + esc(url(it.file)) + '"></audio>' +
      '<button type="button" class="wk-play" aria-label="Play ' + t + '">' + PLAY + '</button>' +
      '<div class="wk-wave" aria-hidden="true">' + wave(it) + '</div></div>' +
      (it.note ? '<p class="wk-note">' + esc(it.note) + '</p>' : '') + '</div>';
    return '<article class="' + cls + '">' + body + '</article>';
  }

  grid.innerHTML = items.map(card).join('');

  // ---------- audio: one at a time ----------
  var cur = null;
  function stopAudio() { if (cur) { cur.a.pause(); cur.box.classList.remove('is-on'); cur = null; } }
  grid.addEventListener('click', function (e) {
    var btn = e.target.closest('.wk-play');
    if (btn) {
      var box = btn.closest('.wk-player'), a = box.querySelector('audio');
      if (cur && cur.a !== a) stopAudio();
      if (a.paused) {
        cur = { a: a, box: box }; box.classList.add('is-on'); wire(a, box, btn);
        var p = a.play(); if (p && p.catch) p.catch(function () { box.classList.remove('is-on'); });
      } else { a.pause(); box.classList.remove('is-on'); }
      return;
    }
    var w = e.target.closest('.wk-wave');
    if (w) {
      var a2 = w.parentNode.querySelector('audio'), r = w.getBoundingClientRect();
      if (a2.duration && r.width) a2.currentTime = ((e.clientX - r.left) / r.width) * a2.duration;
      return;
    }
  });
  function wire(a, box, btn) {
    if (a._w) return; a._w = 1;
    var bars = box.querySelectorAll('.wk-wave span');
    a.addEventListener('timeupdate', function () {
      if (!a.duration) return;
      var n = Math.floor(a.currentTime / a.duration * bars.length);
      for (var i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i <= n);
    });
    a.addEventListener('ended', function () { box.classList.remove('is-on'); [].forEach.call(bars, function (b) { b.classList.remove('on'); }); if (cur && cur.a === a) cur = null; });
    a.addEventListener('error', function () { box.classList.remove('is-on'); });
  }
})();
