/* gumball.js - UI for the Gumball Lab tool. Talks ONLY to window.GumballEngine (see gumball-engine.js). */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const Engine = window.GumballEngine;
  const yr = $("year"); if (yr) yr.textContent = new Date().getFullYear();

  // ---------------------------------------------------------------- constants
  const MAX_TRACKS = 8, MAX_SECONDS = 180;
  const EXT_RE = /\.(wav|mp3|aiff?|m4a)$/i;
  const UNLOCK_KEY = "yly_gumball_unlocked";
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  // pack folders: numbered so DAW browsers keep the order. Fine types (what a card says) map onto them.
  const GROUPS = [
    ["kicks", "01 Kicks", "Kicks"], ["808s", "02 808s", "808s"], ["snaresclaps", "03 Snares & Claps", "Snares & Claps"],
    ["hats", "04 Hats", "Hats"], ["percsfx", "05 Percs & FX", "Percs & FX"], ["melodies", "06 Melodies", "Melodies"], ["vocals", "07 Vocals", "Vocals"]
  ];
  const G = {}; GROUPS.forEach(([id, folder, label], i) => { G[id] = { id, folder, label, order: i }; });
  const TYPES = [   // [id, group, filename word, card label]; array order = sort order
    ["kick", "kicks", "Kick", "Kick"], ["808", "808s", "808", "808"], ["melody", "melodies", "Melody", "Melody"], ["snare", "snaresclaps", "Snare", "Snare"], ["clap", "snaresclaps", "Clap", "Clap"],
    ["hat", "hats", "Hat", "Hat"], ["openhat", "hats", "OpenHat", "Open hat"], ["perc", "percsfx", "Perc", "Perc"], ["fx", "percsfx", "FX", "FX"],
    ["vocal", "vocals", "Vocal", "Vocal"]
  ];
  const T = {}; TYPES.forEach(([id, group, sing, label], i) => { T[id] = { id, group, folder: G[group].folder, sing, label, order: i }; });
  const RARITY = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" };
  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/></svg>',
    dice: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    wave: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h1.5M8 8v8M12 5v14M16 8v8M20 11v2"/></svg>'
  };
  // Umami events via the site helper (nav.js). Only counts and generic labels: never file names or emails.
  const track = (n, d) => { try { if (window.ylyTrack) { if (d) window.ylyTrack(n, d); else window.ylyTrack(n); } } catch (_) {} };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const reduceMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmtDur = s => (s == null ? "–" : Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0"));
  const fmtSize = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1048576).toFixed(1) + " MB";

  // ---------------------------------------------------------------- state
  const S = {
    step: 1, files: [], nextId: 1, scanning: false, session: null, dirty: true,
    picks: [],            // [{key, hitId, variantId|null}] in pick order
    cur: {},              // hitId -> variantId|null currently shown on the card
    variants: {},         // hitId -> {variantId: variant}
    filter: "all",
    typeOverride: {},     // hitId -> type id the user corrected on the card
    unlocked: false, built: null, building: false,
    mode: "drums", stepBy: { drums: 1, field: 1 }, nameBy: { drums: "", field: "" }
  };
  // Field recordings mode keeps its own state; the pack bar, step 3 and the ZIP writer are shared and read the active one through M().
  const FROLES = [   // [id, folder, chip label, file name word, card label]; array order = sort order
    ["roomtone", "00 Room Tone", "Room tone", "RoomTone", "Room tone"], ["impact", "01 Impacts", "Impacts", "Impact", "Impact"],
    ["perc", "02 Percs & Ticks", "Percs & Ticks", "Perc", "Perc"], ["tonal", "03 Tonal", "Tonal", "Tonal", "Tonal"],
    ["texture", "04 Textures & Atmos", "Textures & Atmos", "Texture", "Texture"], ["whoosh", "05 Whooshes & FX", "Whooshes & FX", "Whoosh", "Whoosh"]
  ];
  const FR = {}; FROLES.forEach(([id, folder, chip, word, label], i) => { FR[id] = { id, folder, chip, word, label, order: i }; });
  const MIN_ROOM_SECONDS = 10, FIELD_CAP_SECONDS = 190;
  const F = {
    room: null,           // {file, loc, duration, status}
    tracks: [], nextId: 1, strength: 60, session: null, dirty: true,
    items: [], byId: {}, picks: [], ab: {}, roleOverride: {}, filter: "all", built: null, building: false
  };
  const M = () => (S.mode === "field" ? F : S);
  try { S.unlocked = localStorage.getItem(UNLOCK_KEY) === "1"; } catch (_) {}

  // ---------------------------------------------------------------- announcements
  let liveT = 0;
  function say(msg) { const el = $("gb-live"); el.textContent = ""; clearTimeout(liveT); liveT = setTimeout(() => { el.textContent = msg; }, 40); }

  // ---------------------------------------------------------------- pack naming + ZIP (from the working pick.html prototype)
  const WORDS_A = ["Velvet", "Dusty", "Neon", "Sunken", "Hazy", "Mellow", "Rusty", "Cosmic", "Paper", "Midnight", "Honey", "Lazy", "Electric", "Frosted", "Golden", "Hollow", "Wobbly", "Silver", "Cherry", "Dizzy"];
  const WORDS_B = ["Rodeo", "Lantern", "Comet", "Orchard", "Carousel", "Harbor", "Mirage", "Pinball", "Satellite", "Lagoon", "Jukebox", "Meadow", "Arcade", "Monsoon", "Marble", "Caravan", "Voyage", "Cactus", "Gumdrop", "Moonlight"];
  function genName() {
    const cur = $("gb-pname").value.trim();
    for (let i = 0; i < 12; i++) {
      const n = WORDS_A[Math.floor(Math.random() * WORDS_A.length)] + " " + WORDS_B[Math.floor(Math.random() * WORDS_B.length)];
      if (n !== cur) return n;
    }
    return "Velvet Rodeo";
  }
  function sanitizeName(s, fb) {
    s = String(s || "").replace(/[\/\\:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim();
    if (s.length > 60) s = s.slice(0, 60).trim();
    s = s.replace(/[. ]+$/, "");
    return s || fb;
  }
  const stemOf = name => name.replace(/[^A-Za-z0-9 ]/g, "-").replace(/ /g, "_");
  function packName() {
    if (S.mode === "field") return sanitizeName($("gb-pname").value, "Field Pack");
    return sanitizeName($("gb-pname").value, S.session ? sanitizeName(S.session.suggestedName, "Gumball Pack") : "Gumball Pack");
  }
  const hitById = id => S.session.hits.find(h => h.id === id);
  const typeOf = h => S.typeOverride[h.id] || h.type;   // current type: engine guess unless the user corrected it

  /* file plan: folder per group (see GROUPS), numbering per fine type in pick order, note suffix only for tonal hits. */
  function buildPlan() {
    const name = packName(), stem = stemOf(name), counter = {}, entries = [];
    for (const p of S.picks) {
      const h = hitById(p.hitId); if (!h) continue;
      const ty = typeOf(h), num = (counter[ty] = (counter[ty] || 0) + 1), nn = String(num).padStart(2, "0");
      let fn = stem + "_" + T[ty].sing + "_" + nn;
      if (h.tonal && h.note) fn += "_" + h.note.replace(/[0-9\-]+$/, "");
      fn += ".wav";
      const v = p.variantId ? (S.variants[p.hitId] || {})[p.variantId] : null;
      entries.push({ key: p.key, hitId: p.hitId, variantId: p.variantId, type: ty, folder: T[ty].folder, file: fn, path: T[ty].folder + "/" + fn, variant: v });
    }
    entries.sort((a, b) => (G[T[a.type].group].order - G[T[b.type].group].order) || (T[a.type].order - T[b.type].order));   // stable: keeps pick order inside a folder
    return { name, zipName: name + ".zip", entries };
  }
  let CRC = null;
  function crc32(u8) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0;
  }
  /* STORE-only ZIP writer (WAV does not compress well). files: [{name, data:Uint8Array}] */
  function makeZip(files) {
    const enc = new TextEncoder(), d = new Date();
    const dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    let total = 22; files.forEach(f => { total += f.data.length + 2 * enc.encode(f.name).length + 76; });
    if (total >= 0xFFFFFFFF) throw new Error("This pack is larger than 4 GB. Pick fewer sounds.");
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const nb = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      const lh = new Uint8Array(30 + nb.length), v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true); v.setUint16(10, tm, true); v.setUint16(12, dt, true);
      v.setUint32(14, crc, true); v.setUint32(18, sz, true); v.setUint32(22, sz, true); v.setUint16(26, nb.length, true); v.setUint16(28, 0, true); lh.set(nb, 30);
      parts.push(lh, f.data);
      const ch = new Uint8Array(46 + nb.length), c = new DataView(ch.buffer);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, tm, true); c.setUint16(14, dt, true);
      c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true); ch.set(nb, 46); central.push(ch);
      off += lh.length + sz;
    }
    let cs = 0; central.forEach(c => { parts.push(c); cs += c.length; });
    const e = new Uint8Array(22), ev = new DataView(e.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cs, true); ev.setUint32(16, off, true);
    parts.push(e);
    return parts;
  }

  // ---------------------------------------------------------------- steps
  const stepEls = { 1: $("gb-s1"), 2: $("gb-s2"), 3: $("gb-s3") }, s2Field = $("gf-s2");
  function setStep(n, opts) {
    opts = opts || {};
    S.step = n; S.stepBy[S.mode] = n;
    stepEls[1].classList.toggle("hidden", n !== 1); stepEls[3].classList.toggle("hidden", n !== 3);
    stepEls[2].classList.toggle("hidden", !(n === 2 && S.mode !== "field"));
    s2Field.classList.toggle("hidden", !(n === 2 && S.mode === "field"));
    refreshStepper();
    refreshBar();
    if (n !== 2) stopPlay();
    if (n === 3) renderStep3();
    if (n === 2 && S.mode === "field" && F.session) refreshFLocs();   // Location labels can change on step 1
    if (opts.focus !== false) {
      const h = $(n === 2 && S.mode === "field" ? "gf-h2" : "gb-h" + n);
      try { h.focus({ preventScroll: true }); } catch (_) {}
      const top = $("gumball").getBoundingClientRect().top + window.scrollY - 140;
      window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion() ? "auto" : "smooth" });
    }
  }
  function refreshStepper() {
    const doneUpTo = S.step - 1 + (S.step === 3 && M().built ? 1 : 0);
    document.querySelectorAll("#gb-stepper li").forEach(li => {
      const n = +li.dataset.step, b = li.querySelector("button");
      const done = n <= doneUpTo, cur = n === S.step;
      li.classList.toggle("done", done && !cur); li.classList.toggle("current", cur);
      li.classList.toggle("busy", cur && (S.scanning || M().building));
      const reachable = (n === 1) || (n === 2 && !!M().session) || (n === 3 && !!M().session && M().picks.length > 0 && !!M().built);
      b.disabled = cur ? false : !(reachable && !S.scanning);
      if (cur) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      // keep the number visible for the current step even when done (step 3 after success)
      if (done && cur) li.classList.add("done");
    });
    refreshModeUI();
  }
  $("gb-stepper").addEventListener("click", e => {
    const li = e.target.closest("li"); if (!li) return;
    const n = +li.dataset.step; if (n === S.step || e.target.closest("button").disabled) return;
    setStep(n);
  });

  // ---------------------------------------------------------------- Step 1: files
  const slotsEl = $("gb-slots"), errEl = $("gb-errors");
  function addError(msg, kind, into) {
    track("gumball-error", { kind: kind || "file" });
    const list = into || errEl, li = document.createElement("li"); li.textContent = msg; list.appendChild(li);
    while (list.children.length > 5) list.removeChild(list.firstChild);
  }
  function clearErrors() { errEl.textContent = ""; }

  function readDuration(file) {
    return new Promise(res => {
      let done = false, url;
      const fin = v => { if (done) return; done = true; try { URL.revokeObjectURL(url); } catch (_) {} a.removeAttribute("src"); res(v); };
      const a = new Audio(); a.preload = "metadata";
      try { url = URL.createObjectURL(file); } catch (_) { return res(null); }
      a.onloadedmetadata = () => fin(isFinite(a.duration) ? a.duration : null);
      a.onerror = () => fin(null);
      setTimeout(() => fin(null), 3500);
      a.src = url;
    });
  }

  async function addFiles(list) {
    if (S.scanning) return;
    clearErrors();
    const incoming = Array.from(list || []);
    let tooMany = 0; const before = S.files.filter(x => !x.demo).length;
    for (const f of incoming) {
      if (!EXT_RE.test(f.name)) { addError(`"${f.name}" is not a supported format. Use WAV, MP3, AIFF or M4A.`); continue; }
      if (S.files.some(x => x.file && x.file.name === f.name && x.file.size === f.size)) { addError(`"${f.name}" is already in your list.`); continue; }
      if (S.files.length >= MAX_TRACKS) { tooMany++; continue; }
      const dur = await readDuration(f);
      if (dur != null && dur > MAX_SECONDS) { addError(`"${f.name}" is ${fmtDur(dur)} long. Tracks can be up to 3 minutes. Trim it or bounce a shorter section.`); continue; }
      if (S.files.length >= MAX_TRACKS) { tooMany++; continue; }
      if (S.files.some(x => x.demo)) S.files = S.files.filter(x => !x.demo); // dropping your own files replaces the demo set
      S.files.push({ id: S.nextId++, file: f, name: f.name.replace(/\.[^.]+$/, ""), duration: dur, status: "ready", progress: 0 });
      S.dirty = true;
    }
    const added = S.files.filter(x => !x.demo).length - before;
    if (added > 0) track("gumball-add-tracks", { count: added });
    if (tooMany) addError(`Gumball takes up to ${MAX_TRACKS} tracks at a time. ${tooMany} file${tooMany > 1 ? "s were" : " was"} skipped.`);
    renderSlots();
  }

  function renderSlots() {
    const rows = [];
    for (let i = 0; i < MAX_TRACKS; i++) {
      const f = S.files[i];
      if (!f) { rows.push(`<li class="gb-slot is-empty"><span class="gb-slot-n">${i + 1}</span><span class="gb-slot-name">Empty slot</span></li>`); continue; }
      const st = f.status;
      rows.push(`<li class="gb-slot ${st === "analysing" ? "is-busy" : ""} ${st === "done" ? "is-done" : ""}" data-id="${f.id}">
        <span class="gb-slot-n">${i + 1}</span>
        <span class="gb-slot-main"><span class="gb-slot-name" title="${esc(f.name)}">${esc(f.name)}</span>
          <span class="gb-slot-meta">${f.demo ? "Demo stem · " : ""}${fmtDur(f.duration)}${st === "analysing" ? " · analysing" : st === "done" ? " · done" : ""}</span>
          ${st === "analysing" || st === "done" ? `<span class="gb-slot-bar" aria-hidden="true"><i style="width:${Math.round(f.progress * 100)}%"></i></span>` : ""}
        </span>
        <button type="button" class="gb-icon-btn" data-remove="${f.id}" aria-label="Remove ${esc(f.name)}" ${S.scanning ? "disabled" : ""}>${ICON.x}</button>
      </li>`);
    }
    slotsEl.innerHTML = rows.join("");
    $("gb-count").textContent = `${S.files.length} of ${MAX_TRACKS}`;
    const find = $("gb-find");
    if (S.scanning) { find.disabled = true; find.textContent = "Analysing …"; }
    else if (S.session && !S.dirty) { find.disabled = false; find.textContent = "Continue to sounds"; }
    else { find.disabled = S.files.length === 0; find.textContent = "Find sounds"; }
    $("gb-demo").disabled = S.scanning; $("gb-demo-m").disabled = S.scanning;
    $("gb-drop").classList.toggle("is-disabled", S.scanning);
    $("gb-file").disabled = S.scanning;
    refreshStepper();
  }
  slotsEl.addEventListener("click", e => {
    const b = e.target.closest("[data-remove]"); if (!b || S.scanning) return;
    const id = +b.dataset.remove, i = S.files.findIndex(f => f.id === id);
    if (i >= 0) { const name = S.files[i].name; S.files.splice(i, 1); S.dirty = true; renderSlots(); say(`Removed ${name}.`); }
  });

  const drop = $("gb-drop"), fileIn = $("gb-file");
  fileIn.addEventListener("change", () => { addFiles(fileIn.files); fileIn.value = ""; });
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); if (!S.scanning) drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
  // a file dropped next to the zone must not navigate away from the page
  ["dragover", "drop"].forEach(ev => window.addEventListener(ev, e => { if (!drop.contains(e.target)) e.preventDefault(); }));

  $("gb-find").addEventListener("click", () => {
    if (S.session && !S.dirty) { setStep(2); return; }
    runScan();
  });
  $("gb-demo").addEventListener("click", startDemo);
  $("gb-demo-m").addEventListener("click", startDemo);

  async function startDemo() {
    if (S.scanning) return;
    clearErrors(); $("gb-scan-err").classList.add("hidden");
    track("gumball-demo");
    try {
      const tracks = await Engine.demoTracks();
      S.files = tracks.map(t => ({ id: S.nextId++, demo: true, meta: t, name: t.name, duration: t.duration, status: "ready", progress: 0 }));
      S.dirty = true; renderSlots();
      runScan();
    } catch (e) { showScanError(e); }
  }

  function showScanError(e) {
    track("gumball-error", { kind: e && e.code === "engine-unavailable" ? "engine" : "scan" });
    const el = $("gb-scan-err");
    el.textContent = (e && e.message ? e.message : "Something went wrong.") + (e && e.noRetry ? "" : " Please try again.");
    el.classList.remove("hidden");
  }

  async function runScan() {
    if (S.scanning || !S.files.length) return;
    S.scanning = true; $("gb-scan-err").classList.add("hidden");
    S.files.forEach(f => { f.status = "ready"; f.progress = 0; });
    const scanBox = $("gb-scan"); scanBox.classList.remove("hidden");
    const n = S.files.length, t0 = performance.now();
    const upd = () => {
      const sum = S.files.reduce((a, f) => a + f.progress, 0) / n, pct = Math.round(sum * 100);
      const done = S.files.filter(f => f.status === "done").length;
      $("gb-scan-fill").style.width = pct + "%"; $("gb-scan-pct").textContent = pct + "%";
      $("gb-scan-text").textContent = `Analysing track ${Math.min(done + 1, n)} of ${n} …`;
    };
    renderSlots(); upd();
    try {
      const session = await Engine.scan(S.files.map(f => f.file || f.meta), p => {
        const f = S.files[p.index]; if (!f) return;
        f.progress = p.progress; f.status = p.progress >= 1 ? "done" : "analysing";
        upd(); renderSlots();
      });
      S.files.forEach(f => { f.status = "done"; f.progress = 1; });
      Object.keys(bufCache).forEach(k => { delete bufCache[k]; }); Object.keys(peaksCache).forEach(k => { delete peaksCache[k]; }); // hit ids repeat between scans
      S.session = session; S.dirty = false; S.picks = []; S.cur = {}; S.variants = {}; S.typeOverride = {}; S.built = null; S.filter = "all";
      S.scanning = false;
      scanBox.classList.add("hidden");
      renderSlots(); buildResults();
      say(`Found ${session.hits.length} sounds.`);
      track("gumball-scan-done", { sounds: session.hits.length, tracks: n, seconds: Math.round((performance.now() - t0) / 100) / 10, demo: !!session.demo });
      setStep(2);
    } catch (e) {
      S.scanning = false; scanBox.classList.add("hidden");
      S.files.forEach(f => { f.status = "ready"; f.progress = 0; });
      renderSlots(); showScanError(e);
    }
  }

  // ---------------------------------------------------------------- Step 2: results
  const grid = $("gb-grid"); const cards = {};
  const peaksCache = {};   // "hitId|variantId" -> peaks
  let ACCENT = "#a4b0ea", MUTED = "#c5c0cb";
  function readColors() { const cs = getComputedStyle(document.body); ACCENT = cs.getPropertyValue("--accent").trim() || ACCENT; MUTED = cs.getPropertyValue("--muted").trim() || MUTED; }

  function sortedHits() {
    return S.session.hits.slice().sort((a, b) => (G[T[typeOf(a)].group].order - G[T[typeOf(b)].group].order) || (T[typeOf(a)].order - T[typeOf(b)].order) || (b.quality - a.quality) || (b.merged - a.merged));
  }
  function buildResults() {
    readColors();
    const hits = sortedHits();
    $("gb-summary").textContent = `Found ${hits.length} sound${hits.length === 1 ? "" : "s"} in ${S.files.length} track${S.files.length === 1 ? "" : "s"}`;
    const demo = !!S.session.demo;
    $("gb-banner").classList.toggle("hidden", !demo);
    $("gb-banner-extra").innerHTML = `these sounds come from <a href="${esc("clouds-vol-01.html")}">Clouds Vol. 01</a>, our drum kit. Drop your own stems to analyse them for real.`;
    grid.innerHTML = ""; Object.keys(cards).forEach(k => delete cards[k]);
    if (!hits.length) {
      grid.innerHTML = "";
      $("gb-empty").textContent = "Gumball did not find any one-shots in these tracks. Try single-sound stems or recordings."; $("gb-empty").classList.remove("hidden");
    } else $("gb-empty").classList.add("hidden");
    hits.forEach(h => {
      const el = document.createElement("article");
      el.className = "gb-card"; el.tabIndex = 0; el.setAttribute("role", "listitem"); el.dataset.id = h.id;
      el.innerHTML = `
        <div class="gb-card-top">${typeSelect(h)}<span class="gb-meta">${h.tonal && h.note ? esc(h.note) + " · " : ""}${h.dur.toFixed(2)} s</span></div>
        <div class="gb-wave">
          <button type="button" class="gb-play" tabindex="-1" aria-label="Play ${esc(T[typeOf(h)].label)} from ${esc(h.trackName)}">${ICON.play}</button>
          <div class="gb-canvas"><canvas width="240" height="64" aria-hidden="true"></canvas><i class="gb-playhead" aria-hidden="true"></i></div>
        </div>
        <p class="gb-src" title="${esc(h.trackName)}">${esc(h.trackName)}</p>
        ${h.merged > 1 ? `<p class="gb-merged">merged from ${h.merged}</p>` : ""}
        <div class="gb-flav hidden">
          <div class="gb-flav-row"><span class="gb-fname"></span><span class="gb-rar"></span></div>
          <p class="gb-fdesc"></p>
        </div>
        <p class="gb-also hidden"></p>
        <div class="gb-card-foot">
          <button type="button" class="gb-dice" tabindex="-1" aria-label="Roll a flavour for this ${esc(T[typeOf(h)].label)}">${ICON.dice}<span>Roll flavour</span></button>
          <button type="button" class="gb-orig hidden" tabindex="-1">Original</button>
          <button type="button" class="gb-pick" tabindex="-1" aria-pressed="false">${ICON.plus}<span>Add to pack</span></button>
        </div>`;
      grid.appendChild(el); cards[h.id] = el;
      S.cur[h.id] = null;
      drawWave(h.id);
      updateCard(h.id);
    });
    buildChips();
    applyFilter();
    refreshBar();
  }

  function peaksFor(hitId) {
    const vid = S.cur[hitId], key = hitId + "|" + (vid || "");
    if (peaksCache[key]) return peaksCache[key];
    return hitById(hitId).thumb;   // variants show the original shape until their audio has been decoded
  }
  function drawWave(hitId) {
    const card = cards[hitId]; if (!card) return;
    const cv = card.querySelector("canvas"), ctx = cv.getContext("2d"), W = cv.width, H = cv.height, mid = H / 2;
    const p = peaksFor(hitId), bins = Math.floor(p.length / 2), bw = W / bins;
    ctx.clearRect(0, 0, W, H);
    const picked = isPicked(hitId, S.cur[hitId]) || playing.hitId === hitId;
    ctx.fillStyle = picked ? ACCENT : MUTED; ctx.globalAlpha = picked ? 0.95 : 0.7;
    for (let b = 0; b < bins; b++) {
      const mn = p[b * 2], mx = p[b * 2 + 1];
      const top = mid - Math.max(0.04, mx) * (mid - 3), bot = mid - Math.min(-0.04, mn) * (mid - 3);
      ctx.fillRect(b * bw + 1, top, Math.max(1.5, bw - 2), Math.max(2, bot - top));
    }
    ctx.globalAlpha = 1;
  }
  function peaksFromBuffer(buf) {
    const d = buf.getChannelData(0), bins = 48, step = Math.max(1, Math.floor(d.length / bins)), out = [];
    let big = 1e-6;
    for (let b = 0; b < bins; b++) {
      let mn = 0, mx = 0;
      for (let i = b * step, e = Math.min(d.length, i + step); i < e; i++) { if (d[i] < mn) mn = d[i]; if (d[i] > mx) mx = d[i]; }
      out.push(mn, mx); big = Math.max(big, -mn, mx);
    }
    return out.map(v => +(v / big).toFixed(3));
  }

  const keyOf = (hitId, vid) => hitId + ":" + (vid || "o");
  const isPicked = (hitId, vid) => S.picks.some(p => p.key === keyOf(hitId, vid));
  const anyPicked = hitId => S.picks.some(p => p.hitId === hitId);

  const typeSelect = h => `<select class="gb-type" aria-label="Sound type. Change it if Gumball got it wrong">${TYPES.map(t => `<option value="${t[0]}"${t[0] === typeOf(h) ? " selected" : ""}>${esc(t[3])}</option>`).join("")}</select>`;
  function retype(hitId, to) {
    const h = hitById(hitId); if (!h || !T[to]) return;
    const from = typeOf(h); if (from === to) return;
    if (to === h.type) delete S.typeOverride[hitId]; else S.typeOverride[hitId] = to;
    const sel = cards[hitId].querySelector(".gb-type");
    refreshCardLabels(hitId);
    // cards follow the group order; moving a node drops focus, so put it back on the select
    const hadFocus = document.activeElement === sel;
    sortedHits().forEach(x => grid.appendChild(cards[x.id]));
    buildChips(); applyFilter(); packChanged(); updateCard(hitId);
    const moved = T[from].group !== T[to].group;
    if (cards[hitId].hidden) { const next = grid.querySelector(".gb-card:not([hidden])"); if (next) next.focus({ preventScroll: true }); }
    else if (hadFocus) sel.focus({ preventScroll: true });
    track("gumball-retype", { from, to });
    say(`Set to ${T[to].label}.` + (moved ? ` Now in ${G[T[to].group].label}.` : ""));
  }
  function refreshCardLabels(hitId) {
    const el = cards[hitId], h = hitById(hitId), lb = T[typeOf(h)].label;
    el.querySelector(".gb-type").value = typeOf(h);
    el.querySelector(".gb-dice").setAttribute("aria-label", "Roll a flavour for this " + lb);
    el.querySelector(".gb-play").setAttribute("aria-label", (el.classList.contains("is-playing") ? "Stop " : "Play ") + lb + " from " + h.trackName);
  }

  function updateCard(hitId) {
    const el = cards[hitId]; if (!el) return;
    const h = hitById(hitId), vid = S.cur[hitId], v = vid ? S.variants[hitId][vid] : null;
    const picked = isPicked(hitId, vid);
    el.classList.toggle("is-picked", picked);
    const pk = el.querySelector(".gb-pick");
    pk.setAttribute("aria-pressed", picked ? "true" : "false");
    pk.innerHTML = (picked ? ICON.check : ICON.plus) + `<span>${picked ? "In pack" : "Add to pack"}</span>`;
    pk.setAttribute("aria-label", (picked ? "Remove from pack: " : "Add to pack: ") + (v ? v.flavour + " " : "Original ") + T[typeOf(h)].label);
    const fl = el.querySelector(".gb-flav"); fl.classList.toggle("hidden", !v);
    el.querySelector(".gb-orig").classList.toggle("hidden", !v);
    if (v) {
      el.querySelector(".gb-fname").textContent = v.flavour;
      const r = el.querySelector(".gb-rar"); r.textContent = RARITY[v.rarity] || v.rarity; r.dataset.rarity = v.rarity;
      el.querySelector(".gb-fdesc").textContent = v.desc || "";
    }
    el.dataset.rarity = v ? v.rarity : "";
    const also = el.querySelector(".gb-also");
    const others = S.picks.filter(p => p.hitId === hitId && p.key !== keyOf(hitId, vid));
    if (!picked || others.length) {
      if (others.length) { also.textContent = others.length === 1 ? (others[0].variantId ? "A flavour of this sound is in your pack" : "The original is in your pack") : others.length + " other versions are in your pack"; also.classList.remove("hidden"); }
      else also.classList.add("hidden");
    } else also.classList.add("hidden");
    drawWave(hitId);
  }

  function buildChips() {
    const counts = {}; S.session.hits.forEach(h => { const g = T[typeOf(h)].group; counts[g] = (counts[g] || 0) + 1; });
    const total = S.session.hits.length;
    const chips = [["all", "All", total]].concat(GROUPS.filter(g => counts[g[0]]).map(g => [g[0], g[2], counts[g[0]]]));
    if (S.filter !== "all" && !counts[S.filter]) S.filter = "all";
    $("gb-chips").innerHTML = chips.map(([id, label, n]) => `<button type="button" class="cm-pill gb-chip${S.filter === id ? " active" : ""}" data-f="${id}" aria-pressed="${S.filter === id}">${esc(label)} <span>${n}</span></button>`).join("");
  }
  $("gb-chips").addEventListener("click", e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    S.filter = b.dataset.f; buildChips(); applyFilter();
    say(b.textContent.trim() + " shown.");
  });
  function applyFilter() {
    let visible = 0;
    Object.keys(cards).forEach(id => {
      const h = hitById(id), show = S.filter === "all" || T[typeOf(h)].group === S.filter;
      cards[id].hidden = !show; if (show) visible++;
    });
    $("gb-empty").classList.toggle("hidden", visible > 0 || !S.session.hits.length);
    if (!visible && S.session.hits.length) $("gb-empty").textContent = "No sounds in this group. Try another filter.";
  }

  // ---- audio playback (one sound at a time)
  let actx = null; const bufCache = {}; let playing = { hitId: null, src: null, token: 0 };
  function ctx() {
    if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error("Your browser cannot play audio here."); actx = new AC(); }
    if (actx.state === "suspended") actx.resume();
    return actx;
  }
  async function decoded(hitId, vid) {
    const key = hitId + "|" + (vid || "");
    if (!bufCache[key]) {
      bufCache[key] = (async () => {
        const ab = await Engine.getAudio(hitId, vid || null);
        const buf = await new Promise((res, rej) => { const p = ctx().decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
        peaksCache[key] = peaksFromBuffer(buf);
        return buf;
      })().catch(e => { delete bufCache[key]; throw e; });
    }
    return bufCache[key];
  }
  function stopPlay() {
    const prev = playing.hitId, wasField = playing.field;
    playing.token++;
    if (playing.src) { try { playing.src.onended = null; playing.src.stop(); } catch (_) {} }
    playing = { hitId: null, src: null, token: playing.token };
    if (prev) { if (wasField) setFPlayUI(prev, false); else if (cards[prev]) setPlayUI(prev, false); }
  }
  function setPlayUI(hitId, on, dur) {
    const el = cards[hitId]; if (!el) return;
    el.classList.toggle("is-playing", on);
    const b = el.querySelector(".gb-play");
    b.innerHTML = on ? ICON.stop : ICON.play;
    const h = hitById(hitId);
    b.setAttribute("aria-label", (on ? "Stop " : "Play ") + T[typeOf(h)].label + " from " + h.trackName);
    const ph = el.querySelector(".gb-playhead");
    ph.style.animation = "none"; void ph.offsetWidth;
    if (on && dur) ph.style.animation = `gb-sweep ${dur}s linear forwards`;
    drawWave(hitId);
  }
  async function play(hitId, force) {
    if (!force && playing.hitId === hitId) { stopPlay(); return; }
    stopPlay();
    const token = ++playing.token, vid = S.cur[hitId], el = cards[hitId];
    el.classList.add("is-loading");
    try {
      const buf = await decoded(hitId, vid);
      if (token !== playing.token || S.cur[hitId] !== vid) return;  // user moved on
      const src = ctx().createBufferSource(); src.buffer = buf; src.connect(ctx().destination);
      src.onended = () => { if (playing.src === src) { playing = { hitId: null, src: null, token: playing.token }; setPlayUI(hitId, false); } };
      playing = { hitId, src, token };
      src.start(0);
      setPlayUI(hitId, true, buf.duration);
      drawWave(hitId);
    } catch (e) {
      track("gumball-error", { kind: "play" });
      say("Could not play this sound. " + (e && e.message ? e.message : ""));
      el.classList.add("has-error");
      setTimeout(() => el.classList.remove("has-error"), 2500);
    } finally { el.classList.remove("is-loading"); }
  }

  async function roll(hitId) {
    const el = cards[hitId]; if (!el || el.classList.contains("is-rolling")) return;
    el.classList.add("is-rolling"); el.setAttribute("aria-busy", "true");
    try {
      const [v] = await Promise.all([Engine.roll(hitId, null), wait(reduceMotion() ? 0 : 420)]);
      if (S.cur[hitId] === v.id) { backToOriginal(hitId); say("Back to the original."); return; }   // demo: one flavour per sound, rolling again toggles it
      (S.variants[hitId] = S.variants[hitId] || {})[v.id] = v;
      S.cur[hitId] = v.id;
      track("gumball-roll", { flavour: v.flavour, rarity: v.rarity });
      updateCard(hitId);
      say(`${v.flavour}, ${RARITY[v.rarity] || v.rarity}.`);
      await play(hitId, true);
      drawWave(hitId); // peaks of the variant are known once decoded
    } catch (e) {
      track("gumball-error", { kind: "roll" });
      say("Could not roll a flavour. " + (e && e.message ? e.message : ""));
    } finally { el.classList.remove("is-rolling"); el.removeAttribute("aria-busy"); }
  }
  function backToOriginal(hitId) { S.cur[hitId] = null; updateCard(hitId); play(hitId, true); }

  function togglePick(hitId) {
    const vid = S.cur[hitId], k = keyOf(hitId, vid), i = S.picks.findIndex(p => p.key === k), h = hitById(hitId);
    const label = (vid ? S.variants[hitId][vid].flavour + " " : "") + T[typeOf(h)].label;
    if (i >= 0) { S.picks.splice(i, 1); say(`${label} removed. ${S.picks.length} in pack.`); }
    else { S.picks.push({ key: k, hitId, variantId: vid }); say(`${label} added. ${S.picks.length} in pack.`); track("gumball-pick", { type: typeOf(h), flavoured: !!vid }); }
    packChanged(); updateCard(hitId);
  }
  function removePick(key) {
    const m = M(), i = m.picks.findIndex(p => p.key === key); if (i < 0) return;
    const hitId = m.picks[i].hitId; m.picks.splice(i, 1);
    packChanged();
    if (S.mode === "field") { if (fcards[hitId]) updateFCard(hitId); } else if (cards[hitId]) updateCard(hitId);
    say(`Removed from pack. ${m.picks.length} in pack.`);
  }
  function packChanged() { const m = M(); m.built = null; refreshBar(); if (S.step === 3) { if (!m.picks.length) setStep(2, { focus: false }); else renderStep3(); } refreshStepper(); }

  $("gb-best").addEventListener("click", () => {
    const best = {};
    sortedHits().forEach(h => { const g = T[typeOf(h)].group; if (!best[g]) best[g] = h; });
    let added = 0;
    Object.values(best).forEach(h => { if (!isPicked(h.id, null)) { S.picks.push({ key: keyOf(h.id, null), hitId: h.id, variantId: null }); added++; } });
    Object.keys(cards).forEach(updateCard); packChanged();
    say(added ? `Picked the best sound of each group. ${S.picks.length} in pack.` : "The best of each group are already in your pack.");
  });
  $("gb-clear").addEventListener("click", () => {
    if (!S.picks.length) return;
    S.picks = []; Object.keys(cards).forEach(updateCard); packChanged(); say("Pack cleared.");
  });
  $("gb-back1").addEventListener("click", () => setStep(1));
  $("gb-back2").addEventListener("click", () => setStep(2));

  // ---- card interaction
  grid.addEventListener("click", e => {
    const card = e.target.closest(".gb-card"); if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest(".gb-type")) return;   // the type select handles itself
    if (e.target.closest(".gb-pick")) { togglePick(id); return; }
    if (e.target.closest(".gb-dice")) { roll(id); return; }
    if (e.target.closest(".gb-orig")) { backToOriginal(id); return; }
    card.focus({ preventScroll: true });
    play(id);
  });
  grid.addEventListener("keydown", e => {
    const card = e.target.closest(".gb-card"); if (!card) return;
    if (e.target.closest(".gb-type")) return;   // arrows, space, enter and d belong to the select
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const id = card.dataset.id, onBtn = e.target.closest("button");
    const vis = Array.from(grid.querySelectorAll(".gb-card:not([hidden])")), i = vis.indexOf(card);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = vis[i + (e.key === "ArrowRight" ? 1 : -1)]; if (n) n.focus(); e.preventDefault(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const r = card.getBoundingClientRect(), dir = e.key === "ArrowDown" ? 1 : -1; let best = null, bd = 1e9;
      vis.forEach(c => { const q = c.getBoundingClientRect(); if (dir > 0 ? q.top > r.bottom - 4 : q.bottom < r.top + 4) { const d = Math.abs(q.top - r.top) * 3 + Math.abs(q.left - r.left); if (d < bd) { bd = d; best = c; } } });
      if (best) best.focus(); e.preventDefault();
    }
    else if (e.key === " " && !onBtn) { play(id); e.preventDefault(); }
    else if (e.key === "Enter" && !onBtn) { togglePick(id); e.preventDefault(); }
    else if ((e.key === "d" || e.key === "D") && !e.shiftKey) { roll(id); e.preventDefault(); }
  });
  grid.addEventListener("change", e => { const sel = e.target.closest(".gb-type"); if (sel) retype(sel.closest(".gb-card").dataset.id, sel.value); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && playing.hitId) stopPlay(); });

  // ---------------------------------------------------------------- Pack bar
  const bar = $("gb-bar"), panel = $("gb-panel"), nameIn = $("gb-pname");
  function refreshBar() {
    const m = M(), show = !!m.session && (S.step === 2 || (S.step === 3 && !m.built));
    bar.classList.toggle("hidden", !show);
    document.body.classList.toggle("gb-has-bar", show);
    const n = m.picks.length;
    $("gb-n").textContent = n === 1 ? "1 sound" : n + " sounds";
    $("gb-dl").disabled = n === 0 || m.building;
    $("gb-toggle").disabled = n === 0;
    if (S.mode === "field") nameIn.placeholder = "Field Pack";
    else if (S.session) nameIn.placeholder = sanitizeName(S.session.suggestedName, "Pack name");
    if (!n) setPanel(false);
    if (!panel.classList.contains("hidden")) renderTree($("gb-panel-list"), true);
    if (S.step === 3) renderTree($("gb-tree"), false);
  }
  // phones: the pack name moves into the sheet so the bar is one row ("N sounds" + Download)
  const mqPhone = window.matchMedia("(max-width:720px)");
  function placeName() {
    const nm = document.querySelector(".gb-name"), row = document.querySelector(".gb-bar-row");
    if (mqPhone.matches) { if (nm.parentNode !== panel) panel.insertBefore(nm, panel.firstChild); }
    else if (nm.parentNode !== row) row.insertBefore(nm, row.firstChild);
  }
  if (mqPhone.addEventListener) mqPhone.addEventListener("change", placeName); else if (mqPhone.addListener) mqPhone.addListener(placeName);
  placeName();
  function setPanel(open) {
    panel.classList.toggle("hidden", !open);
    $("gb-toggle").setAttribute("aria-expanded", open ? "true" : "false");
    if (open) renderTree($("gb-panel-list"), true);
  }
  $("gb-toggle").addEventListener("click", () => setPanel(panel.classList.contains("hidden")));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.classList.contains("hidden")) { setPanel(false); $("gb-toggle").focus(); } });

  function renderTree(el, removable) {
    const field = S.mode === "field", plan = field ? buildFieldPlan() : buildPlan();
    if (!plan.entries.length) { el.innerHTML = `<p class="gb-tree-empty muted">Nothing picked yet. Add sounds with the Add to pack button.</p>`; return; }
    const by = {}; plan.entries.forEach(en => { (by[en.folder] = by[en.folder] || []).push(en); });
    const folders = field ? FROLES.map(r => [r[0], r[1]]) : GROUPS;
    el.innerHTML = `<p class="gb-tree-root">${esc(plan.name)}/</p>` + folders.filter(g => by[g[1]]).map(g => `
      <div class="gb-folder"><p class="gb-folder-name">${esc(g[1])}/ <span>${by[g[1]].length}</span></p>
      <ul>${by[g[1]].map(en => `<li><span class="gb-file"><span class="gb-fn">${esc(en.file)}</span><span class="gb-fv">${esc(en.label != null ? en.label : (en.variant ? en.variant.flavour : "Original"))}</span></span>${removable ? `<button type="button" class="gb-icon-btn" data-rm="${esc(en.key)}" aria-label="Remove ${esc(en.file)} from pack">${ICON.x}</button>` : ""}</li>`).join("")}</ul></div>`).join("");
  }
  $("gb-panel").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (b) removePick(b.dataset.rm); });

  let nameT = 0;
  nameIn.addEventListener("input", () => { M().built = null; clearTimeout(nameT); nameT = setTimeout(refreshBar, 120); });
  $("gb-gen").addEventListener("click", () => { nameIn.value = genName(); M().built = null; refreshBar(); say("Pack name: " + nameIn.value); nameIn.focus(); });

  $("gb-dl").addEventListener("click", () => {
    if (!M().picks.length) return;
    if (!nameIn.value.trim()) nameIn.value = packName();
    setPanel(false);
    if (S.step !== 3) setStep(3);
    else renderStep3();
  });

  // ---------------------------------------------------------------- Step 3: email + build
  function renderStep3() {
    const m = M(), n = m.picks.length, name = packName();
    $("gb-s3-intro").textContent = m.built ? "" : `${name}: ${n} sound${n === 1 ? "" : "s"}, ready to build.`;
    ["gb-fail"].forEach(id => $(id).classList.add("hidden"));
    $("gb-done").classList.toggle("hidden", !m.built);
    $("gb-next").classList.toggle("hidden", !m.built);
    $("gb-build").classList.toggle("hidden", !m.building);
    $("gb-mail").classList.add("hidden");
    $("gb-back2").classList.toggle("hidden", !!m.built);
    renderTree($("gb-tree"), false);
    $("gb-share-box").classList.toggle("hidden", S.mode === "field" || !n || !!(S.session && S.session.demo));   // demo sounds are not shared; field packs have no preview yet
    if (m.built) { fillDone(); }
    else if (!m.building) {
      if (S.unlocked) buildZip();
      else {
        $("gb-mail").classList.remove("hidden");
        $("gb-s3-intro").textContent = `${name}: ${n} sound${n === 1 ? "" : "s"}. One quick step before the download.`;
      }
    }
    refreshBar(); refreshStepper();
  }

  $("gb-mail").addEventListener("submit", async e => {
    e.preventDefault();
    const st = $("gb-mail-status"), btn = $("gb-send"), email = $("gb-email").value.trim();
    st.classList.remove("danger"); st.textContent = "";
    if (!EMAIL_RE.test(email)) { st.textContent = "Please enter a valid email address."; st.classList.add("danger"); $("gb-email").focus(); return; }
    const label = btn.textContent; btn.disabled = true; btn.textContent = "Sending …";
    try {
      const consentTicked = $("gb-consent").checked;
      await registerEmail(email, consentTicked);
      try { localStorage.setItem(UNLOCK_KEY, "1"); } catch (_) {}
      track("gumball-unlock"); track("freekit-signup");
      S.unlocked = true; $("gb-email").value = ""; $("gb-consent").checked = false;
      st.textContent = "Done. Essentials Lite is on its way to your inbox." + (consentTicked ? " Please confirm your subscription in that email." : "") + " Building your pack …";
      btn.textContent = "Done";
      await buildZip();
      return;
    } catch (err) {
      track("gumball-error", { kind: "email" });
      st.textContent = ((err && err.message) || "Something went wrong") .replace(/[.!?\s]*$/, "") + ". Please try again."; st.classList.add("danger");
    } finally { btn.disabled = false; if (btn.textContent !== "Done") btn.textContent = label; else btn.textContent = label; }
  });

  // Same call as the other free tools: the free-kit function also emails the free Essentials Lite kit, so the card copy says so.
  async function registerEmail(email, marketing_consent) {
    const cfg = window.APP_CONFIG || {};
    if (!window.supabase) throw new Error("Service is not available right now.");
    const db = (window.YLY && window.YLY.db) || (gbDb = gbDb || window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY));
    const { data, error } = await db.functions.invoke("free-kit", { body: { email, marketing_consent } });
    if (error) { let m = error.message; try { const j = await error.context.json(); if (j?.error) m = j.error; } catch (_) {} throw new Error(m); }
    if (!data?.ok) throw new Error(data?.error || "Something went wrong.");
    return data;
  }
  let gbDb = null;

  async function buildZip() {
    if (S.mode === "field") return buildFieldZip();
    if (S.building) return;
    S.building = true; S.built = null;
    $("gb-fail").classList.add("hidden"); $("gb-done").classList.add("hidden"); $("gb-next").classList.add("hidden");
    $("gb-build").classList.remove("hidden"); refreshBar(); refreshStepper();
    const plan = buildPlan(), total = plan.entries.length;
    const setP = (i, txt) => {
      const pct = Math.round((i / total) * 100);
      $("gb-build-fill").style.width = pct + "%"; $("gb-build-pct").textContent = pct + "%";
      $("gb-build-text").textContent = txt;
    };
    setP(0, `Building your pack … 0 / ${total}`);
    try {
      const files = [], enc = new TextEncoder();
      for (let i = 0; i < total; i++) {
        const en = plan.entries[i];
        const ab = await Engine.getAudio(en.hitId, en.variantId || null);
        files.push({ name: plan.name + "/" + en.path, data: new Uint8Array(ab) });
        setP(i + 1, `Building your pack … ${i + 1} / ${total}`);
        await wait(0);
      }
      const manifest = {
        pack_name: plan.name, preview_demo_sounds: !!(S.session && S.session.demo), key: S.session.key,
        files: plan.entries.map(en => { const o = { file: en.path, folder: en.folder, hit: en.hitId, type: en.type, variant: en.variantId ? en.variant.flavour : "Original" }; if (en.variant) { o.rarity = en.variant.rarity; o.seed = en.variant.seed; } return o; })
      };
      files.push({ name: plan.name + "/pack_manifest.json", data: enc.encode(JSON.stringify(manifest, null, 2)) });
      const parts = makeZip(files);
      const blob = new Blob(parts, { type: "application/zip" });
      S.built = { blob, zipName: plan.zipName, name: plan.name, count: total, size: blob.size };
      S.building = false;
      $("gb-build").classList.add("hidden");
      saveBuilt();
      track("gumball-download", { sounds: total, size_kb: Math.round(blob.size / 1024) });
      renderStep3();
      say(`Your pack is ready. ${total} files, ${fmtSize(blob.size)}.`);
      try { $("gb-done-name").focus({ preventScroll: true }); } catch (_) {}
    } catch (e) {
      S.building = false; $("gb-build").classList.add("hidden");
      track("gumball-error", { kind: "build" });
      $("gb-mail").classList.add("hidden");
      $("gb-fail-text").textContent = ((e && e.message) || "The pack could not be built").replace(/[.!?\s]*$/, "") + ".";
      $("gb-fail").classList.remove("hidden"); refreshBar(); refreshStepper();
    }
  }
  $("gb-retry").addEventListener("click", () => buildZip());

  function saveBuilt() {
    const built = M().built; if (!built) return;
    const url = URL.createObjectURL(built.blob), a = document.createElement("a");
    a.href = url; a.download = built.zipName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function fillDone() {
    const b = M().built;
    $("gb-done-name").textContent = b.name;
    $("gb-done-name").tabIndex = -1;
    $("gb-done-meta").textContent = `${b.count} file${b.count === 1 ? "" : "s"} · ${fmtSize(b.size)} · ${b.zipName}`;
    $("gb-s3-intro").textContent = "";
  }
  $("gb-next").addEventListener("click", e => { if (e.target.closest('a[href="/mixing"]')) track("gumball-cta-mixing"); });
  $("gb-again").addEventListener("click", saveBuilt);
  $("gb-new").addEventListener("click", () => {
    stopPlay();
    if (S.mode === "field") { resetField(); say("Started a new pack."); return; }
    S.files = []; S.session = null; S.dirty = true; S.picks = []; S.cur = {}; S.variants = {}; S.typeOverride = {}; S.built = null; S.building = false; S.filter = "all";
    Object.keys(cards).forEach(k => delete cards[k]); grid.innerHTML = "";
    nameIn.value = ""; clearErrors(); setPanel(false);
    renderSlots(); setStep(1);
    say("Started a new pack.");
  });

  // ---------------------------------------------------------------- Share to Lab
  // Short preview (max 30 s): the picked sounds one after another with small gaps, rendered offline.
  const SHARE_RATE = 44100, SHARE_MAX = 30, SHARE_GAP = 0.22, SHARE_SOUND_MAX = 2.5;
  async function renderPreview() {
    const plan = buildPlan(), items = [];
    let t = 0;
    for (const en of plan.entries) {
      const buf = await decoded(en.hitId, en.variantId || null);
      const len = Math.min(buf.duration, SHARE_SOUND_MAX);
      if (t + len > SHARE_MAX) break;
      items.push({ buf, at: t, len, en });
      t += len + SHARE_GAP;
    }
    if (!items.length) throw new Error("Nothing to preview.");
    const total = Math.min(SHARE_MAX, Math.max(0.5, t - SHARE_GAP));
    const oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.ceil(total * SHARE_RATE), SHARE_RATE);
    for (const it of items) {
      const src = oc.createBufferSource(), g = oc.createGain();
      src.buffer = it.buf; src.connect(g); g.connect(oc.destination);
      const end = it.at + it.len;
      g.gain.setValueAtTime(1, it.at); g.gain.setValueAtTime(1, Math.max(it.at, end - 0.03)); g.gain.linearRampToValueAtTime(0, end);   // short fade, no click
      src.start(it.at); src.stop(end);
    }
    const out = await oc.startRendering();
    let peak = 0;
    for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; } }
    if (peak > 0) { const k = 0.9 / peak; for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; } }
    return { buffer: out, sounds: items.map(it => T[it.en.type].label + (it.en.variant ? " (" + it.en.variant.flavour + ")" : "")) };
  }
  $("gb-share").addEventListener("click", async () => {
    const btn = $("gb-share"), st = $("gb-share-status");
    st.classList.remove("danger"); st.textContent = "";
    if (!window.LabUpload) { st.textContent = "Sharing is not available right now."; st.classList.add("danger"); return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = "Rendering \u2026";
    try {
      const r = await renderPreview();
      track("gumball-share");
      await window.LabUpload.open({ buffer: r.buffer, type: "gumball", title: packName(), sounds: r.sounds, sourceLabel: "Preview of your pack" });
    } catch (e) { st.textContent = (e && e.message) || "The preview could not be made."; st.classList.add("danger"); }
    finally { btn.disabled = false; btn.textContent = label; }
  });

  // ================================================================ Field recordings mode
  // Step 1: a room tone + up to 8 recordings, each with an editable Location label (used in the file names).
  // Step 2: cards grouped by role with a Before / After toggle. Audio is re-rendered lazily (engine.fieldPcm) at the current noise removal strength.
  const cleanLabel = (s, fb) => {   // letters / digits / '-', no '_' (same as the CLI): this is what ends up in file names
    let o = "", dash = false;
    for (const ch of String(s || "")) {
      if (/[A-Za-z0-9]/.test(ch)) { if (dash && o) o += "-"; dash = false; o += ch; } else dash = true;
    }
    if (o.length > 40) o = o.slice(0, 40);
    return o || fb;
  };
  const csvField = s => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const fErrEl = $("gf-errors"), fRoomErr = $("gf-room-errors"), fSlotsEl = $("gf-slots"), fGrid = $("gf-grid");
  const fcards = {}, fpeaks = {};   // fpeaks: "id|variant|strength" -> peaks of the decoded audio
  let fScanRoom = null, fScanTracks = [];   // what the session was analysed from (item.track indexes into this)
  const fRoleOf = it => { const r = it.role === "roomtone" ? "roomtone" : (F.roleOverride[it.id] || it.role); return FR[r] ? r : "perc"; };
  const fVariantOf = it => (it.denoisable ? (F.ab[it.id] || "den") : "den");
  const locOf = it => (it.track >= 0 && fScanTracks[it.track] ? cleanLabel(fScanTracks[it.track].loc, "Field") : cleanLabel(fScanRoom ? fScanRoom.loc : "", "RoomTone"));
  const srcOf = it => (it.track >= 0 && fScanTracks[it.track] ? fScanTracks[it.track].file.name : (fScanRoom ? fScanRoom.file.name : ""));
  const fSorted = () => F.items.slice().sort((a, b) => (FR[fRoleOf(a)].order - FR[fRoleOf(b)].order) || (b.q - a.q) || (a.idx - b.idx));
  const fDur = it => (it.dur < 10 ? it.dur.toFixed(2) : it.dur.toFixed(1)) + " s";
  const fAnyBusy = () => S.scanning || F.building;

  function addFieldError(msg, kind, into) { addError(msg, kind || "file", into || fErrEl); }
  function fieldChanged() { F.dirty = true; renderFieldSlots(); }

  async function addFieldRoom(list) {
    if (S.scanning) return;
    fRoomErr.textContent = "";
    const f = Array.from(list || [])[0]; if (!f) return;
    if (!EXT_RE.test(f.name)) { addFieldError(`"${f.name}" is not a supported format. Use WAV, MP3, AIFF or M4A.`, "file", fRoomErr); return; }
    const dur = await readDuration(f);
    if (dur != null && dur < MIN_ROOM_SECONDS) {
      track("gumball-error", { kind: "room-short" });
      addFieldError(`This room tone is only ${dur.toFixed(1)} s long. Gumball needs at least 10 s of the place with nothing happening.`, "room-short", fRoomErr); return;
    }
    F.room = { file: f, loc: cleanLabel(f.name.replace(/\.[^.]+$/, ""), "RoomTone"), duration: dur, status: "ready", progress: 0 };
    fieldChanged(); say("Room tone added.");
  }

  async function addFieldTracks(list) {
    if (S.scanning) return;
    fErrEl.textContent = "";
    const incoming = Array.from(list || []); let tooMany = 0, added = 0;
    for (const f of incoming) {
      if (!EXT_RE.test(f.name)) { addFieldError(`"${f.name}" is not a supported format. Use WAV, MP3, AIFF or M4A.`); continue; }
      if (F.tracks.some(x => x.file.name === f.name && x.file.size === f.size) || (F.room && F.room.file.name === f.name && F.room.file.size === f.size)) { addFieldError(`"${f.name}" is already in your list.`); continue; }
      if (F.tracks.length >= MAX_TRACKS) { tooMany++; continue; }
      const dur = await readDuration(f);
      if (F.tracks.length >= MAX_TRACKS) { tooMany++; continue; }
      F.tracks.push({ id: F.nextId++, file: f, loc: cleanLabel(f.name.replace(/\.[^.]+$/, ""), "Field"), duration: dur, status: "ready", progress: 0, long: dur != null && dur > MAX_SECONDS });
      added++;
    }
    if (added) track("gumball-add-tracks", { count: added });
    if (tooMany) addFieldError(`Gumball takes up to ${MAX_TRACKS} recordings at a time. ${tooMany} file${tooMany > 1 ? "s were" : " was"} skipped.`);
    fieldChanged();
  }

  function slotRow(n, kind, x, canEdit) {
    const st = x.status, id = kind === "room" ? "room" : x.id;
    return `<span class="gb-slot-n">${n}</span>
      <span class="gb-slot-main"><span class="gb-slot-file" title="${esc(x.file.name)}">${esc(x.file.name)}</span>
        <span class="gb-slot-meta">${fmtDur(x.duration)}${st === "analysing" ? " · analysing" : st === "done" ? " · done" : ""}</span>
        ${st === "analysing" || st === "done" ? `<span class="gb-slot-bar" aria-hidden="true"><i style="width:${Math.round((x.progress || 0) * 100)}%"></i></span>` : ""}
        ${x.long ? `<span class="gb-slot-warn">Longer than 3 minutes: only the first ${FIELD_CAP_SECONDS} s are analysed.</span>` : ""}
        <span class="gf-loc-wrap"><label for="gf-loc-${id}">Location</label><input class="gf-loc" id="gf-loc-${id}" data-loc="${id}" type="text" maxlength="40" value="${esc(x.loc)}" autocomplete="off" spellcheck="false"${canEdit ? "" : " disabled"}></span>
      </span>
      <button type="button" class="gb-icon-btn" data-fremove="${id}" aria-label="Remove ${esc(x.file.name)}" ${S.scanning ? "disabled" : ""}>${ICON.x}</button>`;
  }
  function renderFieldSlots() {
    const rs = $("gf-room-slot"), rd = $("gf-room-drop");
    rs.classList.toggle("hidden", !F.room); rd.classList.toggle("hidden", !!F.room);
    if (F.room) {
      // keep the focused Location input alive while the list re-renders only when nothing is typing: re-render replaces nodes
      rs.innerHTML = `<div class="gb-slot has-loc ${F.room.status === "analysing" ? "is-busy" : ""} ${F.room.status === "done" ? "is-done" : ""}">${slotRow("R", "room", F.room, !S.scanning)}</div>`;
    }
    const rows = [];
    for (let i = 0; i < MAX_TRACKS; i++) {
      const f = F.tracks[i];
      if (!f) { rows.push(`<li class="gb-slot is-empty"><span class="gb-slot-n">${i + 1}</span><span class="gb-slot-name">Empty slot</span></li>`); continue; }
      rows.push(`<li class="gb-slot has-loc ${f.status === "analysing" ? "is-busy" : ""} ${f.status === "done" ? "is-done" : ""}" data-id="${f.id}">${slotRow(i + 1, "track", f, !S.scanning)}</li>`);
    }
    fSlotsEl.innerHTML = rows.join("");
    $("gf-count").textContent = `${F.tracks.length} of ${MAX_TRACKS}`;
    const find = $("gf-find"), hint = $("gf-find-hint");
    if (S.scanning) { find.disabled = true; find.textContent = "Analysing …"; }
    else if (F.session && !F.dirty) { find.disabled = false; find.textContent = "Continue to sounds"; }
    else { find.disabled = !(F.room && F.tracks.length); find.textContent = "Analyse recordings"; }
    hint.classList.toggle("hidden", !find.disabled || S.scanning);
    hint.textContent = !F.room ? "Add a room tone and at least one recording to start." : "Add at least one recording to start.";
    $("gf-room-drop").classList.toggle("is-disabled", S.scanning);
    $("gf-room-file").disabled = S.scanning; $("gf-file").disabled = S.scanning; $("gf-drop").classList.toggle("is-disabled", S.scanning);
    refreshStepper();
  }
  // Location inputs: keep the label in state without re-rendering (typing must not lose focus)
  $("gb-s1-field").addEventListener("input", e => {
    const inp = e.target.closest("[data-loc]"); if (!inp) return;
    const t = inp.dataset.loc === "room" ? F.room : F.tracks.find(x => String(x.id) === inp.dataset.loc);
    if (t) { t.loc = inp.value; F.built = null; }
  });
  $("gb-s1-field").addEventListener("change", e => {
    const inp = e.target.closest("[data-loc]"); if (!inp) return;
    if (!inp.value.trim()) { inp.value = inp.dataset.loc === "room" ? "RoomTone" : "Field"; inp.dispatchEvent(new Event("input", { bubbles: true })); }
  });
  $("gb-s1-field").addEventListener("click", e => {
    const b = e.target.closest("[data-fremove]"); if (!b || S.scanning) return;
    if (b.dataset.fremove === "room") { F.room = null; fRoomErr.textContent = ""; fieldChanged(); say("Room tone removed."); $("gf-room-file").focus(); return; }
    const i = F.tracks.findIndex(t => String(t.id) === b.dataset.fremove);
    if (i >= 0) { const nm = F.tracks[i].file.name; F.tracks.splice(i, 1); fieldChanged(); say(`Removed ${nm}.`); }
  });

  const roomIn = $("gf-room-file"), fileInF = $("gf-file"), dropRoom = $("gf-room-drop"), dropF = $("gf-drop");
  roomIn.addEventListener("change", () => { addFieldRoom(roomIn.files); roomIn.value = ""; });
  fileInF.addEventListener("change", () => { addFieldTracks(fileInF.files); fileInF.value = ""; });
  [[dropRoom, addFieldRoom], [dropF, addFieldTracks]].forEach(([el, fn]) => {
    ["dragenter", "dragover"].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); if (!S.scanning) el.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.remove("over"); }));
    el.addEventListener("drop", e => { if (e.dataTransfer && e.dataTransfer.files && !S.scanning) fn(e.dataTransfer.files); });
  });

  // ---- strength (one value, two sliders)
  let strengthT = 0;
  function setStrength(v, fromEl) {
    F.strength = Math.max(0, Math.min(100, Math.round(+v || 0)));
    ["gf-strength", "gf-strength2"].forEach(id => { const el = $(id); if (el !== fromEl) el.value = F.strength; $(id + "-val").textContent = F.strength + "%"; });
    clearTimeout(strengthT); strengthT = setTimeout(applyStrength, 250);
  }
  function applyStrength() {
    if (!F.session) return;
    F.built = null; refreshBar(); if (S.step === 3) renderStep3();
    // a denoised sound that is playing is rendered again at the new strength; everything else is rendered when it is played or downloaded
    if (playing.field && playing.hitId && fVariantOf(F.byId[playing.hitId]) === "den") fPlay(playing.hitId, true, true);
    Object.keys(fcards).forEach(id => drawFWave(id));
  }
  ["gf-strength", "gf-strength2"].forEach(id => {
    const el = $(id);
    el.addEventListener("input", () => setStrength(el.value, el));
    el.addEventListener("change", () => { track("gumball-field-strength", { value: Math.round(F.strength / 10) * 10 }); say("Noise removal " + F.strength + " percent."); });
  });

  // ---- scan
  function showFieldScanError(e) {
    const code = e && e.code === "engine-unavailable" ? "engine" : e && e.code === "room-tone" ? "room-tone" : "scan";
    track("gumball-error", { kind: code });
    const el = $("gf-scan-err");
    el.textContent = (e && e.message ? e.message : "Something went wrong.") + (e && (e.noRetry || e.code === "room-tone") ? "" : " Please try again.");
    el.classList.remove("hidden");
  }
  $("gf-find").addEventListener("click", () => {
    if (F.session && !F.dirty) { setStep(2); return; }
    runFieldScan();
  });
  async function runFieldScan() {
    if (S.scanning || !F.room || !F.tracks.length) return;
    S.scanning = true; $("gf-scan-err").classList.add("hidden");
    F.room.status = "ready"; F.room.progress = 0; F.tracks.forEach(f => { f.status = "ready"; f.progress = 0; });
    const box = $("gf-scan"); box.classList.remove("hidden");
    const n = F.tracks.length, t0 = performance.now(); let roomPhase = true;
    const upd = () => {
      const sum = F.tracks.reduce((a, f) => a + f.progress, 0) / n, pct = Math.round(roomPhase ? (F.room.progress || 0) * 5 : 5 + sum * 95);
      const done = F.tracks.filter(f => f.status === "done").length;
      $("gf-scan-fill").style.width = pct + "%"; $("gf-scan-pct").textContent = pct + "%";
      $("gf-scan-text").textContent = roomPhase ? "Learning the noise from the room tone …" : `Analysing recording ${Math.min(done + 1, n)} of ${n} …`;
    };
    renderFieldSlots(); upd();
    try {
      const session = await Engine.fieldScan(F.room.file, F.tracks.map(f => f.file), { strength: F.strength / 100 }, p => {
        if (p.index < 0) { F.room.progress = p.progress; F.room.status = p.progress >= 1 ? "done" : "analysing"; if (p.progress >= 1) roomPhase = false; upd(); renderFieldSlots(); return; }
        roomPhase = false;
        const f = F.tracks[p.index]; if (!f) return;
        f.progress = p.progress; f.status = p.progress >= 1 ? "done" : "analysing";
        upd(); renderFieldSlots();
      });
      F.room.status = "done"; F.room.progress = 1; F.tracks.forEach(f => { f.status = "done"; f.progress = 1; });
      Object.keys(fpeaks).forEach(k => { delete fpeaks[k]; }); Object.keys(fbuf).forEach(k => { delete fbuf[k]; });
      fScanRoom = F.room; fScanTracks = F.tracks.slice();
      F.items = session.items.map((it, i) => Object.assign({ idx: i }, it)); F.byId = {}; F.items.forEach(it => { F.byId[it.id] = it; });
      F.session = session; F.dirty = false; F.picks = []; F.ab = {}; F.roleOverride = {}; F.built = null; F.filter = "all";
      S.scanning = false; box.classList.add("hidden");
      renderFieldSlots(); buildFieldResults();
      const sounds = F.items.filter(it => it.role !== "roomtone").length;
      say(`Found ${sounds} sound${sounds === 1 ? "" : "s"}.`);
      track("gumball-field-scan-done", { sounds, tracks: n, seconds: Math.round((performance.now() - t0) / 100) / 10 });
      setStep(2);
    } catch (e) {
      S.scanning = false; box.classList.add("hidden");
      F.room.status = "ready"; F.tracks.forEach(f => { f.status = "ready"; f.progress = 0; });
      renderFieldSlots(); showFieldScanError(e);
    }
  }

  // ---- step 2
  const FOPTS = FROLES.filter(r => r[0] !== "roomtone");
  const fRoleSelect = it => it.role === "roomtone"
    ? `<span class="gf-role-static">Room tone</span>`
    : `<select class="gb-type gf-role" aria-label="Sound type. Change it if Gumball got it wrong">${FOPTS.map(r => `<option value="${r[0]}"${r[0] === fRoleOf(it) ? " selected" : ""}>${esc(r[4])}</option>`).join("")}</select>`;
  function fTags(it) {
    const t = [`<span class="gf-tag">${esc(it.band)}</span>`];
    if (it.key) t.push(`<span class="gf-tag key" title="${it.keyKind === "key" ? "Detected key" : "Detected note"}">${it.keyKind === "key" ? "Key " : "Note "}${esc(it.key)}</span>`);
    if (it.loop) t.push(`<span class="gf-tag loop">Loop</span>`);
    return t.join("");
  }
  function buildFieldResults() {
    readColors();
    const items = fSorted(), sounds = F.items.filter(it => it.role !== "roomtone").length;
    $("gf-summary").textContent = `Found ${sounds} sound${sounds === 1 ? "" : "s"} in ${F.tracks.length} track${F.tracks.length === 1 ? "" : "s"}, plus a room tone clip`;
    const longN = F.session.tracks.filter(t => t.truncated).length, note = $("gf-note");
    note.classList.toggle("hidden", !longN);
    note.textContent = longN ? `${longN} recording${longN === 1 ? " is" : "s are"} longer than about 3 minutes: only the first ${FIELD_CAP_SECONDS} seconds ${longN === 1 ? "was" : "were"} analysed.` : "";
    fGrid.innerHTML = ""; Object.keys(fcards).forEach(k => delete fcards[k]);
    items.forEach(it => {
      const el = document.createElement("article");
      el.className = "gb-card gf-card"; el.tabIndex = 0; el.setAttribute("role", "listitem"); el.dataset.id = it.id;
      el.innerHTML = `
        <div class="gb-card-top">${fRoleSelect(it)}<span class="gb-meta">${fDur(it)}</span></div>
        <div class="gb-wave">
          <button type="button" class="gb-play" tabindex="-1" aria-label="Play">${ICON.play}</button>
          <div class="gb-canvas"><canvas width="240" height="64" aria-hidden="true"></canvas><i class="gb-playhead" aria-hidden="true"></i></div>
        </div>
        <div class="gf-tags">${fTags(it)}</div>
        <p class="gb-src gf-loc-label" title=""></p>
        <div class="gb-card-foot">
          ${it.denoisable && it.role !== "roomtone" ? `<div class="gf-ab" role="group" aria-label="Compare before and after noise removal"><button type="button" tabindex="-1" data-ab="raw" aria-pressed="false">Before</button><button type="button" tabindex="-1" data-ab="den" aria-pressed="true">After</button></div>` : ""}
          <button type="button" class="gb-pick" tabindex="-1" aria-pressed="false">${ICON.plus}<span>Add to pack</span></button>
        </div>`;
      fGrid.appendChild(el); fcards[it.id] = el;
      updateFCard(it.id);
    });
    refreshFLocs(); buildFChips(); applyFFilter(); refreshBar();
  }
  function refreshFLocs() {
    F.items.forEach(it => { const el = fcards[it.id]; if (!el) return; const p = el.querySelector(".gf-loc-label"), l = locOf(it); p.textContent = l; p.title = srcOf(it); });
  }
  const isFPicked = id => F.picks.some(p => p.key === id);
  function fPeaksFor(id) {
    const it = F.byId[id], v = fVariantOf(it), k = id + "|" + v + "|" + (v === "den" ? F.strength : 0);
    return fpeaks[k] || it.thumb;
  }
  function drawFWave(id) {
    const card = fcards[id]; if (!card) return;
    const cv = card.querySelector("canvas"), ctx2 = cv.getContext("2d"), W = cv.width, H = cv.height, mid = H / 2;
    const p = fPeaksFor(id), bins = Math.floor(p.length / 2), bw = W / bins;
    ctx2.clearRect(0, 0, W, H);
    const picked = isFPicked(id) || (playing.field && playing.hitId === id);
    ctx2.fillStyle = picked ? ACCENT : MUTED; ctx2.globalAlpha = picked ? 0.95 : 0.7;
    for (let b = 0; b < bins; b++) {
      const mn = p[b * 2], mx = p[b * 2 + 1];
      const top = mid - Math.max(0.04, mx) * (mid - 3), bot = mid - Math.min(-0.04, mn) * (mid - 3);
      ctx2.fillRect(b * bw + 1, top, Math.max(1.5, bw - 2), Math.max(2, bot - top));
    }
    ctx2.globalAlpha = 1;
  }
  function fLabel(it) { return FR[fRoleOf(it)].label + " from " + locOf(it); }
  function updateFCard(id) {
    const el = fcards[id]; if (!el) return;
    const it = F.byId[id], picked = isFPicked(id), v = fVariantOf(it);
    el.classList.toggle("is-picked", picked);
    const pk = el.querySelector(".gb-pick");
    pk.setAttribute("aria-pressed", picked ? "true" : "false");
    pk.innerHTML = (picked ? ICON.check : ICON.plus) + `<span>${picked ? "In pack" : "Add to pack"}</span>`;
    pk.setAttribute("aria-label", (picked ? "Remove from pack: " : "Add to pack: ") + fLabel(it));
    el.querySelectorAll("[data-ab]").forEach(b => b.setAttribute("aria-pressed", b.dataset.ab === v ? "true" : "false"));
    const sel = el.querySelector(".gf-role"); if (sel) sel.value = fRoleOf(it);
    el.querySelector(".gb-play").setAttribute("aria-label", (el.classList.contains("is-playing") ? "Stop " : "Play ") + fLabel(it));
    drawFWave(id);
  }
  function buildFChips() {
    const counts = {}; F.items.forEach(it => { const r = fRoleOf(it); counts[r] = (counts[r] || 0) + 1; });
    const chips = [["all", "All", F.items.length]].concat(FROLES.filter(r => counts[r[0]]).map(r => [r[0], r[2], counts[r[0]]]));
    if (F.filter !== "all" && !counts[F.filter]) F.filter = "all";
    $("gf-chips").innerHTML = chips.map(([id, label, n]) => `<button type="button" class="cm-pill gb-chip${F.filter === id ? " active" : ""}" data-f="${id}" aria-pressed="${F.filter === id}">${esc(label)} <span>${n}</span></button>`).join("");
  }
  $("gf-chips").addEventListener("click", e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    F.filter = b.dataset.f; buildFChips(); applyFFilter(); say(b.textContent.trim() + " shown.");
  });
  function applyFFilter() {
    let visible = 0;
    Object.keys(fcards).forEach(id => { const show = F.filter === "all" || fRoleOf(F.byId[id]) === F.filter; fcards[id].hidden = !show; if (show) visible++; });
    $("gf-empty").classList.toggle("hidden", visible > 0);
  }
  function retypeF(id, to) {
    const it = F.byId[id]; if (!it || !FR[to] || to === "roomtone") return;
    if (fRoleOf(it) === to) return;
    if (to === it.role) delete F.roleOverride[id]; else F.roleOverride[id] = to;
    const sel = fcards[id].querySelector(".gf-role"), hadFocus = document.activeElement === sel;
    fSorted().forEach(x => fGrid.appendChild(fcards[x.id]));
    buildFChips(); applyFFilter(); packChanged(); updateFCard(id);
    if (fcards[id].hidden) { const next = fGrid.querySelector(".gb-card:not([hidden])"); if (next) next.focus({ preventScroll: true }); }
    else if (hadFocus) sel.focus({ preventScroll: true });
    say(`Set to ${FR[to].label}.`);
  }

  // ---- field playback (shares stopPlay / the audio context with the drum cards)
  const fbuf = {};   // "id|variant|strength" -> AudioBuffer
  function toBuffer(pcm) {
    const b = ctx().createBuffer(2, pcm.L.length, pcm.sr);
    b.copyToChannel(pcm.L, 0); b.copyToChannel(pcm.R, 1);
    return b;
  }
  function setFPlayUI(id, on, dur, loop, offset) {
    const el = fcards[id]; if (!el) return;
    el.classList.toggle("is-playing", on);
    const b = el.querySelector(".gb-play"), it = F.byId[id];
    b.innerHTML = on ? ICON.stop : ICON.play;
    b.setAttribute("aria-label", (on ? "Stop " : "Play ") + fLabel(it));
    const ph = el.querySelector(".gb-playhead");
    ph.style.animation = "none"; ph.style.animationDelay = ""; void ph.offsetWidth;
    if (on && dur) { ph.style.animation = `gb-sweep ${dur}s linear ${loop ? "infinite" : "forwards"}`; if (offset) ph.style.animationDelay = "-" + offset + "s"; }
    drawFWave(id);
  }
  async function fPlay(id, force, keepPos) {
    if (!force && playing.field && playing.hitId === id) { stopPlay(); return; }
    let offset = 0;
    if (keepPos && playing.field && playing.hitId === id && playing.buf && playing.loop) offset = (ctx().currentTime - playing.t0 + playing.off) % playing.buf.duration;
    stopPlay();
    const token = ++playing.token, it = F.byId[id], v = fVariantOf(it), pct = F.strength, el = fcards[id];
    el.classList.add("is-loading");
    try {
      const pcm = await Engine.fieldPcm(id, v, pct);
      if (token !== playing.token) return;   // user moved on
      if (fVariantOf(it) !== v || (v === "den" && F.strength !== pct)) { el.classList.remove("is-loading"); fPlay(id, true); return; }
      const key = id + "|" + v + "|" + (v === "den" ? pct : 0);
      const buf = fbuf[key] || (fbuf[key] = toBuffer(pcm));
      if (!fpeaks[key]) fpeaks[key] = peaksFromBuffer(buf);
      const src = ctx().createBufferSource(); src.buffer = buf; src.loop = !!it.loop; src.connect(ctx().destination);
      src.onended = () => { if (playing.src === src) { playing = { hitId: null, src: null, token: playing.token }; setFPlayUI(id, false); } };
      const off = it.loop ? offset % buf.duration : 0;
      playing = { hitId: id, src, token, field: true, buf, loop: !!it.loop, t0: ctx().currentTime, off };
      src.start(0, off);
      setFPlayUI(id, true, buf.duration, !!it.loop, off);
    } catch (e) {
      track("gumball-error", { kind: "play" });
      say("Could not play this sound. " + (e && e.message ? e.message : ""));
      el.classList.add("has-error");
      setTimeout(() => el.classList.remove("has-error"), 2500);
    } finally { el.classList.remove("is-loading"); }
  }
  function setAB(id, v) {
    const it = F.byId[id]; if (!it || !it.denoisable || it.role === "roomtone") return;
    if (fVariantOf(it) === v) { fPlay(id, true, true); return; }
    F.ab[id] = v; F.built = isFPicked(id) ? null : F.built;
    track("gumball-field-ab", { to: v });
    updateFCard(id); if (isFPicked(id)) packChanged();
    say(v === "raw" ? "Before: the recording as it is." : "After: noise removed.");
    fPlay(id, true, true);
  }
  function toggleFPick(id) {
    const i = F.picks.findIndex(p => p.key === id), it = F.byId[id];
    if (i >= 0) { F.picks.splice(i, 1); say(`${fLabel(it)} removed. ${F.picks.length} in pack.`); }
    else { F.picks.push({ key: id, hitId: id, variantId: null }); say(`${fLabel(it)} added. ${F.picks.length} in pack.`); }
    packChanged(); updateFCard(id);
  }
  $("gf-best").addEventListener("click", () => {
    const best = {};
    fSorted().forEach(it => { const r = fRoleOf(it); if (!best[r]) best[r] = it; });
    let added = 0;
    Object.values(best).forEach(it => { if (!isFPicked(it.id)) { F.picks.push({ key: it.id, hitId: it.id, variantId: null }); added++; } });
    Object.keys(fcards).forEach(updateFCard); packChanged();
    say(added ? `Picked the best sound of each group. ${F.picks.length} in pack.` : "The best of each group are already in your pack.");
  });
  $("gf-clear").addEventListener("click", () => {
    if (!F.picks.length) return;
    F.picks = []; Object.keys(fcards).forEach(updateFCard); packChanged(); say("Pack cleared.");
  });
  $("gf-back1").addEventListener("click", () => setStep(1));

  fGrid.addEventListener("click", e => {
    const card = e.target.closest(".gb-card"); if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest(".gf-role")) return;
    if (e.target.closest(".gb-pick")) { toggleFPick(id); return; }
    const ab = e.target.closest("[data-ab]"); if (ab) { setAB(id, ab.dataset.ab); return; }
    card.focus({ preventScroll: true });
    fPlay(id);
  });
  fGrid.addEventListener("keydown", e => {
    const card = e.target.closest(".gb-card"); if (!card) return;
    if (e.target.closest(".gf-role")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const id = card.dataset.id, onBtn = e.target.closest("button");
    const vis = Array.from(fGrid.querySelectorAll(".gb-card:not([hidden])")), i = vis.indexOf(card);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = vis[i + (e.key === "ArrowRight" ? 1 : -1)]; if (n) n.focus(); e.preventDefault(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const r = card.getBoundingClientRect(), dir = e.key === "ArrowDown" ? 1 : -1; let best = null, bd = 1e9;
      vis.forEach(c => { const q = c.getBoundingClientRect(); if (dir > 0 ? q.top > r.bottom - 4 : q.bottom < r.top + 4) { const d = Math.abs(q.top - r.top) * 3 + Math.abs(q.left - r.left); if (d < bd) { bd = d; best = c; } } });
      if (best) best.focus(); e.preventDefault();
    }
    else if (e.key === " " && !onBtn) { fPlay(id); e.preventDefault(); }
    else if (e.key === "Enter" && !onBtn) { toggleFPick(id); e.preventDefault(); }
    else if ((e.key === "b" || e.key === "B") && !e.shiftKey) { const it = F.byId[id]; if (it.denoisable && it.role !== "roomtone") setAB(id, fVariantOf(it) === "den" ? "raw" : "den"); e.preventDefault(); }
  });
  fGrid.addEventListener("change", e => { const sel = e.target.closest(".gf-role"); if (sel) retypeF(sel.closest(".gb-card").dataset.id, sel.value); });

  // ---- pack plan + ZIP (names match the desktop CLI: PACK_Location_Role_NN_Band[_Key][_Loop].wav)
  function buildFieldPlan() {
    const name = packName(), stem = stemOf(name), counter = {}, entries = [];
    FROLES.forEach(([role, folder, , word]) => {
      F.picks.forEach(p => {
        const it = F.byId[p.hitId]; if (!it || fRoleOf(it) !== role) return;
        const nn = String(counter[role] = (counter[role] || 0) + 1).padStart(2, "0");
        let fn = stem + "_" + locOf(it) + "_" + word + "_" + nn + "_" + it.band;
        const key = String(it.key || "").replace(/[^A-Za-z0-9#]/g, ""); if (key) fn += "_" + key;
        if (role === "texture" && it.loop) fn += "_Loop";
        fn += ".wav";
        const v = fVariantOf(it);
        const label = role === "roomtone" ? "Room tone, as recorded" : !it.denoisable ? "As recorded" : v === "raw" ? "Before, as recorded" : "After, " + F.strength + "% noise removal";
        entries.push({ key: p.key, hitId: it.id, role, folder, file: fn, path: folder + "/" + fn, item: it, variant: v, label });
      });
    });
    return { name, zipName: name + ".zip", entries };
  }
  async function buildFieldZip() {
    if (F.building) return;
    F.building = true; F.built = null;
    $("gb-fail").classList.add("hidden"); $("gb-done").classList.add("hidden"); $("gb-next").classList.add("hidden");
    $("gb-build").classList.remove("hidden"); refreshBar(); refreshStepper();
    const plan = buildFieldPlan(), total = plan.entries.length;
    const setP = (i, txt) => {
      const pct = Math.round((i / total) * 100);
      $("gb-build-fill").style.width = pct + "%"; $("gb-build-pct").textContent = pct + "%";
      $("gb-build-text").textContent = txt;
    };
    setP(0, `Building your pack … 0 / ${total}`);
    try {
      const files = [], enc = new TextEncoder(), date = todayStr();
      let csv = "file,folder,location,role,band,key,duration_s,loop,source_file,source_start_s,date\n", raw = 0;
      for (let i = 0; i < total; i++) {
        const en = plan.entries[i], it = en.item;
        const pcm = await Engine.fieldPcm(it.id, en.variant, F.strength);
        files.push({ name: plan.name + "/" + en.path, data: new Uint8Array(Engine.encodeWav24(pcm.L, pcm.R, pcm.sr)) });
        if (en.variant === "raw" && it.denoisable) raw++;
        csv += [csvField(en.file), csvField(en.folder), csvField(locOf(it)), en.role, it.band, csvField(it.key || ""), it.dur.toFixed(3), it.loop ? "yes" : "no", csvField(srcOf(it)), it.start.toFixed(3), date].join(",") + "\n";
        setP(i + 1, `Building your pack … ${i + 1} / ${total}`);
        await wait(0);
      }
      files.push({ name: plan.name + "/pack-info.csv", data: enc.encode(csv) });
      const blob = new Blob(makeZip(files), { type: "application/zip" });
      F.built = { blob, zipName: plan.zipName, name: plan.name, count: total, size: blob.size, files: files.map(f => f.name) };
      F.building = false;
      $("gb-build").classList.add("hidden");
      saveBuilt();
      track("gumball-field-download", { sounds: total, size_kb: Math.round(blob.size / 1024), strength: Math.round(F.strength / 10) * 10, before: raw });
      renderStep3();
      say(`Your pack is ready. ${total} files, ${fmtSize(blob.size)}.`);
      try { $("gb-done-name").focus({ preventScroll: true }); } catch (_) {}
    } catch (e) {
      F.building = false; $("gb-build").classList.add("hidden");
      track("gumball-error", { kind: "build" });
      $("gb-mail").classList.add("hidden");
      $("gb-fail-text").textContent = ((e && e.message) || "The pack could not be built").replace(/[.!?\s]*$/, "") + ".";
      $("gb-fail").classList.remove("hidden"); refreshBar(); refreshStepper();
    }
  }
  function resetField() {
    stopPlay();
    F.room = null; F.tracks = []; F.session = null; F.dirty = true; F.items = []; F.byId = {}; F.picks = []; F.ab = {}; F.roleOverride = {}; F.filter = "all"; F.built = null; F.building = false;
    Object.keys(fcards).forEach(k => delete fcards[k]); fGrid.innerHTML = ""; fScanRoom = null; fScanTracks = [];
    Object.keys(fpeaks).forEach(k => { delete fpeaks[k]; }); Object.keys(fbuf).forEach(k => { delete fbuf[k]; });
    nameIn.value = ""; S.nameBy.field = ""; fErrEl.textContent = ""; fRoomErr.textContent = ""; $("gf-scan-err").classList.add("hidden"); setPanel(false);
    renderFieldSlots(); setStep(1);
  }

  // ================================================================ Mode switch (Drums | Field recordings)
  const INTRO = {
    drums: "Drop your stems and Gumball finds the one-shots hiding in them: kicks, snares, hats, 808s, melodies and more. Pick your favourites, roll a flavour on any of them, and take the pack home.",
    field: "Turn recordings of a place into a pack. Gumball learns the noise from a room tone and removes it, finds the impacts, ticks, tonal sounds, textures and whooshes, and tells you the note or key of the tonal ones."
  };
  const MOBILE_TEXT = {
    drums: "That is where your stems are. You can still play with sounds from our Clouds Vol. 01 drum kit here.",
    field: "That is where your recordings are, and the analysis needs memory and time. Field recordings mode is made for a computer."
  };
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  function refreshModeUI() {
    const field = S.mode === "field", busy = S.scanning || F.building || S.building;
    document.querySelectorAll('#gb-modes input[name="gb-mode"]').forEach(r => { r.checked = r.value === S.mode; r.disabled = busy; });
    $("gb-s1-drums").classList.toggle("hidden", field); $("gb-s1-field").classList.toggle("hidden", !field);
    setText($("gb-h1"), field ? "Add your recordings" : "Add your tracks");
    setText($("gb-intro"), INTRO[S.mode]); setText($("gb-mobile-text"), MOBILE_TEXT[S.mode]);
    $("gb-demo-m").classList.toggle("hidden", field);
  }
  function setMode(m) {
    if (m !== "drums" && m !== "field") return;
    if (m === S.mode) { refreshModeUI(); return; }
    if (S.scanning || F.building || S.building) { refreshModeUI(); return; }
    S.nameBy[S.mode] = nameIn.value; stopPlay(); setPanel(false);
    S.mode = m; nameIn.value = S.nameBy[m] || "";
    try {
      const u = new URL(location.href);
      if (m === "field") u.searchParams.set("mode", "field"); else u.searchParams.delete("mode");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (_) {}
    track("gumball-mode", { mode: m });
    const mm = M(); let n = S.stepBy[m];
    if (n === 3 && !mm.built) n = 2;
    if (n === 2 && !mm.session) n = 1;
    setStep(n, { focus: false });
    say(m === "field" ? "Field recordings mode." : "Drums mode.");
  }
  $("gb-modes").addEventListener("change", e => { const r = e.target.closest('input[name="gb-mode"]'); if (r) setMode(r.value); });

  // ---------------------------------------------------------------- init
  try { if (new URLSearchParams(location.search).get("mode") === "field") S.mode = "field"; } catch (_) {}
  renderSlots(); renderFieldSlots(); refreshStepper();
  window.addEventListener("pageshow", readColors);
})();
