/* reveal.js – Blur-up für Bilder (.bu). Kein Inline-Code (strikte CSP).
   Bilder bleiben nie unsichtbar/verschwommen: load, error, bereits geladen (complete) und ein Zeitlimit lösen den scharfen Zustand aus. */
(function () {
  'use strict';
  var root = document.documentElement;

  root.classList.add('bu-on');
  function buDone(img) { img.classList.add('bu-in'); }
  function buScan(scope) {
    var list = (scope.matches && scope.matches('img.bu')) ? [scope] : [];
    if (scope.querySelectorAll) list = list.concat([].slice.call(scope.querySelectorAll('img.bu')));
    list.forEach(function (img) {
      if (img.classList.contains('bu-in')) return;
      if (img.complete) buDone(img);                       // cached / already loaded (also broken images: complete = true)
      else setTimeout(function () { buDone(img); }, 4000); // failsafe: never stay blurred/grey if no load/error event arrives
    });
  }
  document.addEventListener('load', function (e) { var t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('bu')) buDone(t); }, true);
  document.addEventListener('error', function (e) { var t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('bu')) buDone(t); }, true);
  buScan(document);

  function boot() {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) buScan(n); });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();
