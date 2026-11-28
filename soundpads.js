/* soundpads.js - tappable one-shot preview pads for sound kits (shop cards + product page).
   Products opt in via shop_products.sound_preview = {bucket, folder, count, files?}.
   Web Audio: one shared AudioContext, decoded buffers, master gain + soft limiter. No inline code (CSP). */
(() => {
  "use strict";
  const AUDIO_RE = /\.(wav|mp3|ogg|m4a|aac|flac|aif|aiff)$/i;
  const reduce = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const stats = { started: 0, ctxState: () => (ctx ? ctx.state : "none") };

  const PAD_IC = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>';

  /* ---------- audio engine (shared) ---------- */
  let ctx = null, master = null;
  const voices = new Set(); // {src, g}
  function getCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      const lim = ctx.createDynamicsCompressor(); // soft limiter
      lim.threshold.value = -10; lim.knee.value = 12; lim.ratio.value = 14; lim.attack.value = 0.003; lim.release.value = 0.18;
      master = ctx.createGain(); master.gain.value = 0.85;
      master.connect(lim); lim.connect(ctx.destination);
    } catch (_) { ctx = null; }
    return ctx;
  }
  function stopAll() {
    voices.forEach(v => { try { v.src.stop(); } catch (_) {} });
    voices.clear();
    seqStops.forEach(f => { try { f(); } catch (_) {} });
  }
  window.addEventListener("pagehide", stopAll);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopAll(); });

  /* ---------- sound lists (cached per product) ---------- */
  const listCache = new Map(), rawCache = new Map(), bufCache = new Map();
  const cfgOf = p => {
    let s = p && p.sound_preview;
    if (typeof s === "string") { try { s = JSON.parse(s); } catch (_) { s = null; } }
    return s && typeof s === "object" && (Array.isArray(s.files) ? s.files.length : (s.bucket && s.folder != null)) ? s : null;
  };
  const pick = (names, k) => { // evenly spaced selection from sorted names
    const a = names.slice().sort();
    if (a.length <= k) return a;
    if (k <= 1) return [a[0]];
    const out = [];
    for (let i = 0; i < k; i++) out.push(a[Math.round(i * (a.length - 1) / (k - 1))]);
    return out.filter((n, i) => out.indexOf(n) === i);
  };
  function resolve(db, p, k) {
    const s = cfgOf(p), key = String(p.id) + ":" + k;
    if (listCache.has(key)) return listCache.get(key);
    const bucket = s.bucket || "coverart-products", folder = String(s.folder || "").replace(/^\/+|\/+$/g, "");
    const urlOf = n => { const u = db.storage.from(bucket).getPublicUrl((folder ? folder + "/" : "") + n).data.publicUrl; return window.YLYMedia ? window.YLYMedia.url(u) : u; };
    const pr = (async () => {
      let names, ordered = false;
      if (Array.isArray(s.files) && s.files.length) { names = s.files.filter(n => typeof n === "string" && AUDIO_RE.test(n)); ordered = true; }
      else {
        const { data, error } = await db.storage.from(bucket).list(folder, { limit: 1000, sortBy: { column: "name", order: "asc" } });
        if (error) throw error;
        names = (data || []).filter(x => x && x.id && x.name && x.name !== ".emptyFolderPlaceholder" && AUDIO_RE.test(x.name)).map(x => x.name);
      }
      return (ordered ? names.slice(0, k) : pick(names, k)).map(n => ({ name: n, url: urlOf(n) }));
    })();
    listCache.set(key, pr);
    pr.catch(() => listCache.delete(key));
    return pr;
  }
  const raw = url => {
    if (!rawCache.has(url)) {
      const pr = fetch(url).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); });
      rawCache.set(url, pr); pr.catch(() => rawCache.delete(url));
    }
    return rawCache.get(url);
  };
  const decoded = url => { // decode only inside a gesture-created context
    if (!bufCache.has(url)) {
      const pr = raw(url).then(ab => new Promise((ok, no) => {
        const c = getCtx(); if (!c) return no(new Error("no audio"));
        const p = c.decodeAudioData(ab.slice(0), ok, no); if (p && p.catch) p.catch(no);
      })).then(buf => {
        let pk = 0; for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
        return { buf, gain: pk > 0.9 ? 0.9 / pk : 1 };
      });
      bufCache.set(url, pr); pr.catch(() => bufCache.delete(url));
    }
    return bufCache.get(url);
  };

  const LABELS = { HiHat: "Hi-hat", OpenHat: "Open hat" };
  const labelOf = name => { const m = /^[A-Z0-9]+_([A-Za-z0-9]+)_/.exec(String(name || "")); return m ? (LABELS[m[1]] || m[1]) : ""; };

  const tracked = new Set();
  const track = p => {
    const id = String(p.id); if (tracked.has(id)) return; tracked.add(id);
    window.ylyTrack && ylyTrack("soundpad-play", { product: id });
  };

  /* ---------- one widget = a set of pads for one product ---------- */
  function wire(root, padsEl, db, p, k, o) {
    o = o || {};
    const pads = [...padsEl.querySelectorAll(".sp-pad")];
    const active = {}; // pad index -> voice
    let entries = null, loading = null, prefetched = false;

    const ensure = () => {
      if (!loading) {
        pads.forEach(b => b.classList.add("sp-loading"));
        loading = resolve(db, p, k).then(list => {
          entries = list;
          pads.forEach((b, i) => {
            if (!list[i]) { b.hidden = true; return; }
            if (o.labels) {
              const lb = labelOf(list[i].name), t = b.querySelector(".sp-lab");
              if (lb && t) {
                t.textContent = lb; b.classList.add("sp-labeled");
                const key = b.dataset.key;
                b.setAttribute("aria-label", "Play " + lb + (key ? " (key " + key + ")" : ""));
              }
            }
          });
          return list;
        }).catch(() => { entries = []; pads.forEach(b => { b.classList.add("sp-err"); b.title = "Sounds not available"; }); return []; })
          .finally(() => pads.forEach(b => b.classList.remove("sp-loading")));
      }
      return loading;
    };
    const prefetch = () => {
      if (prefetched) return; prefetched = true;
      ensure().then(list => list.forEach((e, i) => {
        pads[i] && pads[i].classList.add("sp-loading");
        raw(e.url).catch(() => { pads[i] && pads[i].classList.add("sp-err"); }).finally(() => pads[i] && pads[i].classList.remove("sp-loading"));
      }));
    };
    root.addEventListener("pointerenter", prefetch);
    root.addEventListener("focusin", prefetch);
    root.addEventListener("touchstart", prefetch, { passive: true });

    const flash = b => {
      b.classList.remove("sp-hit"); void b.offsetWidth; b.classList.add("sp-lit");
      if (!reduce) {
        b.classList.add("sp-hit");
        const r = document.createElement("span"); r.className = "sp-ripple"; r.setAttribute("aria-hidden", "true"); b.appendChild(r);
        setTimeout(() => r.remove(), 600);
      }
      clearTimeout(b._spT); b._spT = setTimeout(() => b.classList.remove("sp-lit", "sp-hit"), reduce ? 160 : 420);
    };

    async function play(i) {
      const b = pads[i]; if (!b) return;
      const c = getCtx(); if (!c) return;
      try { if (c.state !== "running") c.resume(); } catch (_) {}
      flash(b);
      track(p);
      try {
        const list = await ensure(); const e = list[i]; if (!e) return;
        b.classList.add("sp-loading");
        let d; try { d = await decoded(e.url); } finally { b.classList.remove("sp-loading"); }
        if (c.state !== "running") { try { await c.resume(); } catch (_) {} }
        const prev = active[i];
        if (prev) { try { prev.g.gain.cancelScheduledValues(c.currentTime); prev.g.gain.setValueAtTime(prev.g.gain.value, c.currentTime); prev.g.gain.linearRampToValueAtTime(0, c.currentTime + 0.03); prev.src.stop(c.currentTime + 0.04); } catch (_) {} }
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = d.buf; g.gain.value = d.gain;
        src.connect(g); g.connect(master);
        const v = { src, g }; voices.add(v); active[i] = v;
        src.onended = () => { voices.delete(v); if (active[i] === v) delete active[i]; try { g.disconnect(); } catch (_) {} };
        src.start(); stats.started++;
      } catch (_) { b.classList.add("sp-err"); b.title = "Sound not available"; }
    }

    pads.forEach((b, i) => {
      let touched = 0;
      b.addEventListener("pointerdown", e => { if (e.button) return; touched = Date.now(); e.preventDefault(); e.stopPropagation(); play(i); });
      b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); if (Date.now() - touched > 700) play(i); }); // keyboard / assistive click
    });
    if (o.labels) ensure(); // labels need the list (names only, no audio fetch)
    root.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "")) return;
      const i = +e.key - 1; if (!pads[i] || pads[i].hidden) return;
      play(i);
    });
    return { play, prefetch, ensure, pads };
  }

  const padHtml = (n, title, cls) => Array.from({ length: n }, (_, i) =>
    `<button type="button" class="sp-pad${cls || ""}" aria-label="Play sound ${i + 1} of ${esc(title)}"><span class="sp-num" aria-hidden="true">${i + 1}</span></button>`).join("");

  /* ---------- shop cards ---------- */
  function attach(box, products, opts) {
    const db = opts && opts.db; if (!db || !box) return;
    box.querySelectorAll("article.product").forEach(card => {
      if (card.querySelector(".sp-layer")) return;
      const cover = card.querySelector(".cover[data-pid],.cover");
      const btn = card.querySelector("[data-buy]");
      const p = btn && products.find(x => String(x.id) === btn.dataset.buy);
      const s = p && cfgOf(p); if (!s) return;
      const k = Math.max(1, Math.min(6, Number(s.count) || 6, Array.isArray(s.files) && s.files.length ? s.files.length : 6));
      const layer = document.createElement("div");
      layer.className = "sp-layer";
      layer.innerHTML = `<button type="button" class="sp-pill" aria-expanded="false" aria-label="Play sounds of ${esc(p.title)}">${PAD_IC}<span>Play sounds</span></button><div class="sp-pads" role="group" aria-label="Sound preview pads">${padHtml(k, p.title)}</div>`;
      (card.querySelector(".p-under") || card).appendChild(layer);
      const pill = layer.querySelector(".sp-pill");
      pill.addEventListener("click", e => {
        e.preventDefault(); e.stopPropagation();
        const on = layer.classList.toggle("sp-open"); pill.setAttribute("aria-expanded", on ? "true" : "false");
      });
      wire(card, layer.querySelector(".sp-pads"), db, p, k);
    });
  }
  document.addEventListener("pointerdown", e => { // tap outside closes opened pad rows
    document.querySelectorAll(".sp-layer.sp-open").forEach(l => {
      if (!l.contains(e.target)) { l.classList.remove("sp-open"); const b = l.querySelector(".sp-pill"); if (b) b.setAttribute("aria-expanded", "false"); }
    });
  });

  /* ---------- step sequencer (product page, under the pads) ---------- */
  const STEPS = 16, LOOK = 0.1, TICK_MS = 25;
  const hits = a => { const r = new Array(STEPS).fill(0); a.forEach(i => { r[i] = 1; }); return r; };
  // kind: preset pattern + GM drum note by (lowercase) pad label; first match wins
  const KINDS = [
    { re: /open|ohat|\boh\b/, kind: "open", note: 46, pat: [14] },
    { re: /hi-?\s?hat|hat|\bhh\b/, kind: "hat", note: 42, pat: [0, 2, 4, 6, 8, 10, 12, 13, 14, 15] },
    { re: /808|sub|bass/, kind: "808", note: 35, pat: [0, 7, 11] },
    { re: /kick|bd\b|bassdrum/, kind: "kick", note: 36, pat: [0, 6, 10] },
    { re: /snare|snr/, kind: "snare", note: 38, pat: [4, 12] },
    { re: /clap/, kind: "clap", note: 39, pat: [4, 12] },
    { re: /rim|snap|click|stick/, kind: "rim", note: 37, pat: [7, 15] },
    { re: /tom/, kind: "tom", note: 45, pat: [11, 13] },
    { re: /crash|cymbal|ride/, kind: "crash", note: 49, pat: [0] },
    { re: /shaker|perc|bell|tamb/, kind: "perc", note: 70, pat: [3, 9, 11] }
  ];
  const kindOf = label => { const l = String(label || "").toLowerCase(); return KINDS.find(k => k.re.test(l)) || null; };
  function presetFor(labels) { // second pad of the same kind gets a sparse variation
    const seen = {};
    return labels.map((lb, i) => {
      const k = kindOf(lb);
      if (!k) return hits(i % 2 ? [13] : [5, 14]);
      seen[k.kind] = (seen[k.kind] || 0) + 1;
      return seen[k.kind] > 1 ? hits([k.pat[Math.min(1, k.pat.length - 1)] + 0, 9].filter((v, j, a) => a.indexOf(v) === j)) : hits(k.pat);
    });
  }
  const seqStops = new Set();
  const slugOf = p => {
    const s = window.YLYProducts && window.YLYProducts.slugs && window.YLYProducts.slugs[p.id];
    return String(s || p.title || "pattern").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pattern";
  };

  function buildMidi(rows, bpm) { // SMF format 0, 96 ppq, pattern repeated for 4 bars, GM drums on channel 10
    const PPQ = 96, STEP = PPQ / 4, BARS = 4, ev = [];
    rows.forEach(r => { for (let b = 0; b < BARS; b++) r.on.forEach((v, s) => { if (v) { const t = (b * STEPS + s) * STEP; ev.push([t, 1, r.note]); ev.push([t + STEP / 2, 0, r.note]); } }); });
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // note-off before note-on at the same tick
    const out = [];
    const vlq = n => { const a = [n & 0x7f]; while ((n >>= 7)) a.unshift((n & 0x7f) | 0x80); return a; };
    const us = Math.round(60000000 / bpm);
    out.push(0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255);
    out.push(0, 0xff, 0x58, 4, 4, 2, 24, 8);
    let last = 0;
    ev.forEach(([t, on, n]) => { out.push(...vlq(t - last), on ? 0x99 : 0x89, n, on ? 100 : 0); last = t; });
    out.push(...vlq(BARS * STEPS * STEP - last), 0xff, 0x2f, 0);
    const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    return new Uint8Array([0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, 0, PPQ, 0x4d, 0x54, 0x72, 0x6b, ...u32(out.length), ...out]);
  }

  function mountSeq(el, p, api, k) {
    api.ensure().then(list => {
      if (!list || !list.length || el.querySelector(".sq")) return;
      const n = Math.min(list.length, k, 8);
      const labels = Array.from({ length: n }, (_, i) => labelOf(list[i].name) || "Sound " + (i + 1));
      const preset = presetFor(labels);
      const notes = labels.map((lb, i) => { const kd = kindOf(lb); return kd ? kd.note : Math.min(127, 47 + i); });
      let grid = preset.map(r => r.slice()), bpm = 140;
      const KEY = "yly-seq-" + String(p.id);
      try {
        const sv = JSON.parse(localStorage.getItem(KEY) || "null");
        if (sv && sv.v === 1 && Array.isArray(sv.rows) && sv.rows.length === n && sv.rows.every(r => Array.isArray(r) && r.length === STEPS)) {
          grid = sv.rows.map(r => r.map(v => (v ? 1 : 0))); if (sv.bpm >= 60 && sv.bpm <= 200) bpm = Math.round(sv.bpm);
        }
      } catch (_) {}
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, bpm, rows: grid })); } catch (_) {} };

      const box = document.createElement("div"); box.className = "sq";
      const rowsHtml = labels.map((lb, r) => `<div class="sq-row" role="group" aria-label="${esc(lb)}"><button type="button" class="sq-lab" aria-label="Preview ${esc(lb)}">${esc(lb)}</button>${
        Array.from({ length: STEPS }, (_, s) => `<button type="button" class="sq-cell${s % 4 === 0 && s ? " sq-g" : ""}${(s >> 2) % 2 ? " sq-alt" : ""}" data-r="${r}" data-s="${s}" tabindex="${r || s ? -1 : 0}" aria-pressed="false" aria-label="${esc(lb)}, step ${s + 1}"></button>`).join("")}</div>`).join("");
      box.innerHTML = `<h3 class="sq-title">Make a beat with this kit</h3><p class="fineprint sq-hint">Tap the grid, hit play. Export the pattern as MIDI.</p>
<div class="sq-bar"><button type="button" class="sq-btn sq-play">Play</button><label class="sq-bpm"><span>BPM</span><input type="range" min="60" max="200" step="1" value="${bpm}" aria-label="Tempo in BPM"><output>${bpm}</output></label><span class="sq-tools"><button type="button" class="sq-btn sq-clear">Clear</button><button type="button" class="sq-btn sq-reset">Reset pattern</button><button type="button" class="sq-btn sq-midi">Export MIDI</button></span></div>
<div class="sq-scroll"><div class="sq-grid" role="group" aria-label="Step sequencer, 16 steps">${rowsHtml}</div></div><p class="fineprint sq-hint sq-keys">Arrow keys move, Enter or Space toggles a step, Shift+Space plays.</p>`;
      el.appendChild(box);

      const cells = Array.from({ length: n }, (_, r) => [...box.querySelectorAll('.sq-cell[data-r="' + r + '"]')]);
      const playBtn = box.querySelector(".sq-play"), range = box.querySelector("input"), out = box.querySelector("output");
      const paint = (r, s) => { const c = cells[r][s], on = !!grid[r][s]; c.classList.toggle("sq-on", on); c.setAttribute("aria-pressed", on ? "true" : "false"); };
      const paintAll = () => grid.forEach((row, r) => row.forEach((_, s) => paint(r, s)));
      paintAll();

      /* audio */
      const bufs = new Array(n).fill(null), levels = new Array(n).fill(null);
      let playing = false, timer = 0, raf = 0, next = 0, step = 0, shown = -1, q = [], sv2 = new Set(), loadingBufs = null;
      const loadBufs = () => loadingBufs || (loadingBufs = Promise.all(list.slice(0, n).map((e, i) => decoded(e.url).then(d => { bufs[i] = d; }, () => {}))).then(() => bufs.some(Boolean)));
      function hit(r, t, vel) {
        const c = ctx, d = bufs[r]; if (!c || !d) return;
        const src = c.createBufferSource(), g = c.createGain(), lvl = d.gain * (vel || 1);
        src.buffer = d.buf; g.gain.value = lvl; src.connect(g); g.connect(master);
        const pv = levels[r];
        if (pv) { try { pv.g.gain.setValueAtTime(pv.lvl, t); pv.g.gain.linearRampToValueAtTime(0, t + 0.02); pv.src.stop(t + 0.03); } catch (_) {} }
        const v = { src, g, lvl }; levels[r] = v; voices.add(v); sv2.add(v);
        src.onended = () => { voices.delete(v); sv2.delete(v); if (levels[r] === v) levels[r] = null; try { g.disconnect(); } catch (_) {} };
        src.start(t); stats.started++;
      }
      function sched() {
        const c = ctx; if (!playing || !c) return;
        while (next < c.currentTime + LOOK) {
          for (let r = 0; r < n; r++) if (grid[r][step]) hit(r, next, 1);
          q.push({ s: step, t: next });
          next += 60 / bpm / 4; step = (step + 1) % STEPS;
        }
        timer = setTimeout(sched, TICK_MS);
      }
      function mark(s) {
        if (s === shown) return;
        if (shown >= 0) cells.forEach(row => row[shown].classList.remove("sq-now"));
        if (s >= 0) cells.forEach(row => row[s].classList.add("sq-now"));
        shown = s;
      }
      function frame() {
        if (!playing) return;
        const c = ctx; let s = shown;
        while (q.length && q[0].t <= c.currentTime) s = q.shift().s;
        mark(s); raf = requestAnimationFrame(frame);
      }
      async function start() {
        if (playing) return;
        const c = getCtx(); if (!c) return;
        playing = true; playBtn.disabled = true; playBtn.textContent = "Loading";
        try { if (c.state !== "running") await c.resume(); } catch (_) {}
        const ok = await loadBufs();
        playBtn.disabled = false;
        if (!playing) { playBtn.textContent = "Play"; return; }
        if (!ok) { playing = false; playBtn.textContent = "Play"; return; }
        try { window.dispatchEvent(new CustomEvent("yly:audio", { detail: { who: "seq" } })); } catch (_) {}
        track(p);
        playBtn.textContent = "Stop"; playBtn.setAttribute("aria-pressed", "true");
        step = 0; q = []; next = c.currentTime + 0.06;
        sched(); raf = requestAnimationFrame(frame);
      }
      function stop() {
        const was = playing; playing = false;
        clearTimeout(timer); cancelAnimationFrame(raf); q = [];
        const c = ctx;
        if (c) sv2.forEach(v => { try { v.g.gain.cancelScheduledValues(c.currentTime); v.g.gain.setValueAtTime(v.g.gain.value, c.currentTime); v.g.gain.linearRampToValueAtTime(0, c.currentTime + 0.03); v.src.stop(c.currentTime + 0.04); } catch (_) {} });
        mark(-1);
        playBtn.disabled = false; playBtn.textContent = "Play"; playBtn.setAttribute("aria-pressed", "false");
        return was;
      }
      seqStops.add(stop);
      const toggle = () => (playing ? stop() : start());
      playBtn.addEventListener("click", toggle);
      window.addEventListener("yly:audio", e => { if (playing && e.detail && e.detail.who !== "seq") stop(); });

      async function audition(r) {
        const c = getCtx(); if (!c) return;
        try { if (c.state !== "running") await c.resume(); } catch (_) {}
        if (!bufs[r]) { try { bufs[r] = await decoded(list[r].url); } catch (_) { return; } }
        try { window.dispatchEvent(new CustomEvent("yly:audio", { detail: { who: "seq" } })); } catch (_) {}
        hit(r, c.currentTime + 0.005, 1);
      }

      /* editing */
      const cellAt = (x, y) => { const t = document.elementFromPoint(x, y); return t && t.closest ? t.closest(".sq-cell") : null; };
      const setCell = (c, v) => { const r = +c.dataset.r, s = +c.dataset.s; if (!!grid[r][s] === v) return; grid[r][s] = v ? 1 : 0; paint(r, s); if (v && !playing) audition(r); };
      let drawing = null;
      box.querySelector(".sq-grid").addEventListener("pointerdown", e => {
        const c = e.target.closest && e.target.closest(".sq-cell"); if (!c || e.button) return;
        drawing = !grid[+c.dataset.r][+c.dataset.s]; setCell(c, drawing);
      });
      box.querySelector(".sq-grid").addEventListener("pointermove", e => {
        if (drawing === null) return;
        const c = cellAt(e.clientX, e.clientY); if (c && box.contains(c)) setCell(c, drawing);
      });
      const endDraw = () => { if (drawing !== null) { drawing = null; save(); } };
      window.addEventListener("pointerup", endDraw); window.addEventListener("pointercancel", endDraw);
      box.addEventListener("click", e => {
        const c = e.target.closest && e.target.closest(".sq-cell");
        if (c && e.detail === 0) { setCell(c, !grid[+c.dataset.r][+c.dataset.s]); save(); } // keyboard / assistive click
        const l = e.target.closest && e.target.closest(".sq-lab");
        if (l) audition([...box.querySelectorAll(".sq-lab")].indexOf(l));
      });
      let focusCell = cells[0][0];
      const roving = c => { focusCell.tabIndex = -1; c.tabIndex = 0; focusCell = c; c.focus(); };
      box.addEventListener("focusin", e => { const c = e.target.closest && e.target.closest(".sq-cell"); if (c && c !== focusCell) { focusCell.tabIndex = -1; c.tabIndex = 0; focusCell = c; } });
      box.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === " " && e.shiftKey) { e.preventDefault(); toggle(); return; }
        const c = e.target.closest && e.target.closest(".sq-cell"); if (!c) return;
        let r = +c.dataset.r, s = +c.dataset.s;
        if (e.key === "ArrowRight") s = Math.min(STEPS - 1, s + 1);
        else if (e.key === "ArrowLeft") s = Math.max(0, s - 1);
        else if (e.key === "ArrowDown") r = Math.min(n - 1, r + 1);
        else if (e.key === "ArrowUp") r = Math.max(0, r - 1);
        else if (e.key === "Home") s = 0;
        else if (e.key === "End") s = STEPS - 1;
        else return;
        e.preventDefault(); roving(cells[r][s]);
      });
      range.addEventListener("input", () => { bpm = +range.value; out.textContent = bpm; save(); });
      box.querySelector(".sq-clear").addEventListener("click", () => { grid = grid.map(r => r.map(() => 0)); paintAll(); save(); });
      box.querySelector(".sq-reset").addEventListener("click", () => { grid = preset.map(r => r.slice()); bpm = 140; range.value = bpm; out.textContent = bpm; paintAll(); try { localStorage.removeItem(KEY); } catch (_) {} });
      box.querySelector(".sq-midi").addEventListener("click", () => {
        try {
          const data = buildMidi(grid.map((on, r) => ({ on, note: notes[r] })), bpm);
          const url = URL.createObjectURL(new Blob([data], { type: "audio/midi" }));
          const a = document.createElement("a"); a.href = url; a.download = slugOf(p) + "-pattern.mid"; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          window.ylyTrack && ylyTrack("sequencer-midi", { product: String(p.id) });
        } catch (_) {}
      });
      // warm the buffers once the user shows interest (no audio decode before a gesture: ctx is created lazily)
      box.addEventListener("pointerenter", () => api.prefetch(), { once: true });
    }).catch(() => {});
  }

  /* ---------- product page: drum pad with optional keyboard play ---------- */
  const KEYS = ["Q", "W", "E", "R", "A", "S", "D", "F"];
  let activeKb = null; // {off} of the currently armed drum pad on this page
  const kbTracked = new Set();
  function mountProduct(el, p, opts) {
    const db = opts && opts.db; const s = p && cfgOf(p);
    if (!el || !db || !s) return;
    const base = Math.max(1, Number(s.count) || 6);
    const k = Math.min(8, base + 2, Array.isArray(s.files) && s.files.length ? s.files.length : 8);
    const pads = Array.from({ length: k }, (_, i) =>
      `<button type="button" class="sp-pad sp-pad-lg" data-key="${KEYS[i]}" aria-keyshortcuts="${KEYS[i]} ${i + 1}" aria-label="Play sound ${i + 1} of ${esc(p.title)} (key ${KEYS[i]})"><span class="sp-num" aria-hidden="true">${i + 1}</span><span class="sp-lab" aria-hidden="true"></span><span class="sp-key" aria-hidden="true">${KEYS[i]}</span></button>`).join("");
    el.className = "sp-row sp-drum";
    el.innerHTML = `<div class="sp-head"><p class="eyebrow">Try the sounds</p><button type="button" class="sp-kb" aria-pressed="false"><span class="sp-kb-dot" aria-hidden="true"></span><span class="sp-kb-t">Play with keyboard</span></button></div><div class="sp-pads sp-pads-lg" role="group" aria-label="Sound preview pads">${pads}</div><p class="fineprint sp-hint"><span class="sp-hint-kb">Tap a pad, or turn on the keyboard and play with Q W E R / A S D F.</span><span class="sp-hint-touch">Tap a pad to hear a one-shot from this kit.</span></p>`;
    const api = wire(el, el.querySelector(".sp-pads"), db, p, k, { labels: true });
    mountSeq(el, p, api, k);
    const btn = el.querySelector(".sp-kb"), txt = el.querySelector(".sp-kb-t");
    let on = false;
    const onKey = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { if (on) { e.preventDefault(); set(false); } return; }
      if (e.repeat) return;
      const t = e.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "") || t.isContentEditable)) return;
      const i = KEYS.indexOf(String(e.key).toUpperCase());
      if (i < 0 || i >= k || !api.pads[i] || api.pads[i].hidden) return;
      e.preventDefault(); api.play(i);
    };
    const onVis = () => { if (document.hidden) set(false); };
    function set(v) {
      if (v === on) return; on = v;
      btn.setAttribute("aria-pressed", v ? "true" : "false");
      txt.textContent = v ? "Keyboard on \u00b7 Esc to stop" : "Play with keyboard";
      el.classList.toggle("sp-armed", v);
      if (v) {
        if (activeKb && activeKb !== handle) activeKb.off();
        activeKb = handle;
        const c = getCtx(); try { if (c && c.state !== "running") c.resume(); } catch (_) {}
        api.prefetch();
        document.addEventListener("keydown", onKey);
        document.addEventListener("visibilitychange", onVis);
        const id = String(p.id);
        if (!kbTracked.has(id)) { kbTracked.add(id); window.ylyTrack && ylyTrack("soundpad-keys", { product: id }); }
      } else {
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("visibilitychange", onVis);
        if (activeKb === handle) activeKb = null;
      }
    }
    const handle = { off: () => set(false) };
    btn.addEventListener("click", () => set(!on));
  }

  window.SoundPads = { attach, mountProduct, stopAll, stats };
})();
