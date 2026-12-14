/* Link-in-bio: haengt UTM-Parameter an alle internen Links.
   Standard: utm_source=bio&utm_medium=social. Hat die Seite eigene utm_*-Parameter
   (z.B. /links?utm_source=tiktok), werden diese uebernommen. */
(function () {
  'use strict';
  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
  var q = new URLSearchParams(location.search);
  var p = {};
  if (q.get('utm_source') || q.get('utm_medium') || q.get('utm_campaign')) {
    KEYS.forEach(function (k) { var v = q.get(k); if (v) p[k] = v; });
    if (!p.utm_medium) p.utm_medium = 'social';
  } else {
    p.utm_source = 'bio';
    p.utm_medium = 'social';
  }
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();
  var links = document.querySelectorAll('a[href]');
  for (var i = 0; i < links.length; i++) {
    var a = links[i];
    var h = a.getAttribute('href');
    if (!h || /^(https?:)?\/\//i.test(h) || /^(mailto:|tel:|#)/i.test(h)) continue;
    try {
      var u = new URL(h, location.href);
      if (u.origin !== location.origin) continue;
      Object.keys(p).forEach(function (k) { u.searchParams.set(k, p[k]); });
      a.setAttribute('href', u.pathname + u.search + u.hash);
    } catch (e) {}
  }
})();
