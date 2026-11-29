/* playhead-gate.js - blocking head script. Enables the one-time hero "playhead reveal" (playhead.css)
   by adding html.ph-on. Runs only once per tab session, never on hash links, ?noph, automation,
   reduced motion, or when fx-gate already took over (internal page transition). */
(function () {
  try {
    var d = document.documentElement;
    if (!window.matchMedia || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
    if (navigator.webdriver) return;
    if (location.hash) return;
    if (/[?&]noph(=|&|$)/.test(location.search)) return;
    if (d.classList.contains('fx-arrived')) return;
    if (sessionStorage.getItem('yly_ph_seen')) return;
    sessionStorage.setItem('yly_ph_seen', '1');
    d.classList.add('ph-on');
  } catch (e) {}
})();
