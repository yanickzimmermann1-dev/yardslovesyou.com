/* =====================================================================
   account-prod.js - private Produktion (ein Slot) im Kunden-Dashboard
   Datei waehlen -> im Browser nach .m4a wandeln (m4a-encode.js) -> per Edge Function "lab-upload"
   (action "production-upload") zu R2 hochladen -> Zeile in public.productions speichern.
   Neuer Upload ERSETZT die vorhandene Produktion (alte R2-Datei wird danach geloescht).
   window.AccProd = { init(m), stop() }
   Braucht: community-core.js (YLY), m4a-encode.js (M4A), vendor/mp4-muxer.min.js, account-dash.js
   ===================================================================== */
window.AccProd = (() => {
  const Y = window.YLY, { db, $, esc, toast } = Y;
  const MAX_SEC = 480, MAX_SRC_BYTES = 200 * 1024 * 1024, MAX_OUT_BYTES = 12 * 1024 * 1024;
  const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const ACCEPT = ".mp3,.wav,.m4a,.aac,.flac,.ogg,audio/*";
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const fmtDate = iso => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const PLAY = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';

  const P = { uid: null, state: "loading", row: null, replacing: false, editing: false };
  const U = { buffer: null, name: "", busy: false };   // aktueller Upload
  let audio = null, bound = false;

  const publish = () => window.AccDash && window.AccDash.set("prod", { state: P.state, row: P.row });
  const ST = [["wip", "Work in progress"], ["finished", "Finished"]];
  const stLabel = s => (ST.find(x => x[0] === s) || ST[0])[1];

  // ---------- Laden ----------
  async function load() {
    const uid = P.uid;
    P.state = "loading"; P.row = null; render(); publish();
    const { data, error } = await db.from("productions").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(1);
    if (uid !== P.uid) return;
    if (error) {
      P.state = (error.code === "PGRST205" || error.code === "42P01" || /does not exist|schema cache|Could not find the table/i.test(error.message || "")) ? "soon" : "error";
    } else { P.state = "ready"; P.row = (data && data[0]) || null; }
    render(); publish();
  }

  // ---------- Markup ----------
  const fields = (id, v) => `
    <label class="field"><span>Title</span><input id="${id}-title" type="text" maxlength="80" value="${esc(v.title || "")}" placeholder="e.g. Midnight demo v3" required></label>
    <div class="pr-two">
      <label class="field"><span>BPM <em>(optional)</em></span><input id="${id}-bpm" type="number" min="40" max="250" inputmode="numeric" value="${v.bpm ? esc(v.bpm) : ""}" placeholder="140"></label>
      <label class="field"><span>Key <em>(optional)</em></span><select id="${id}-key"><option value="">-</option>${NOTES.map(n => ["minor", "major"].map(t => { const k = n + " " + t; return `<option${v.music_key === k ? " selected" : ""}>${k}</option>`; }).join("")).join("")}</select></label>
    </div>
    <fieldset class="field pr-status"><legend>Status</legend>
      <div class="pr-opts">${ST.map(([k, l]) => `<label class="pr-opt"><input type="radio" name="${id}-status" value="${k}"${(v.status || "wip") === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
    </fieldset>
    <label class="field"><span>Notes <em>(optional)</em> <small class="hint" id="${id}-count">${(v.notes || "").length}/300</small></span><textarea id="${id}-notes" rows="3" maxlength="300" placeholder="What is this version, what do you want to fix?">${esc(v.notes || "")}</textarea></label>`;

  const uploadForm = v => `
    <form class="acc-card pr-form" id="pr-up-form" novalidate>
      <h3>${P.replacing ? "Replace your production" : "Upload your production"}</h3>
      <label class="pr-drop" id="pr-drop" for="pr-file">
        <input id="pr-file" type="file" accept="${ACCEPT}">
        <strong id="pr-drop-t">${U.buffer ? esc(U.name) : "Drop an audio file here"}</strong>
        <span id="pr-drop-s">${U.buffer ? fmt(U.buffer.duration) + " · tap to choose another file" : "or tap to choose one. MP3, WAV, M4A, FLAC or OGG, up to 8 minutes."}</span>
      </label>
      <div id="pr-up-fields" class="${U.buffer ? "" : "hidden"}">${fields("pr-up", v)}</div>
      <div class="pr-prog hidden" id="pr-prog" aria-live="polite"><div class="progress-head"><span id="pr-prog-t">Converting …</span></div><div class="progress-track"><div class="progress-fill" id="pr-prog-f"></div></div></div>
      <p class="status" id="pr-up-status" role="alert"></p>
      <div class="hero-actions">
        <button type="submit" class="button" id="pr-up-go"${U.buffer ? "" : " disabled"}>${P.replacing ? "Replace" : "Upload"}</button>
        ${P.replacing ? '<button type="button" class="outline" id="pr-cancel-replace">Cancel</button>' : ""}
      </div>
    </form>`;

  function filled(r) {
    const meta = [r.bpm ? r.bpm + " BPM" : "", r.music_key || "", r.duration_sec ? fmt(r.duration_sec) : ""].filter(Boolean).join(" · ");
    return `
    <div class="acc-card pr-card" data-id="${esc(r.id)}">
      <div class="pr-player">
        <button type="button" class="pr-play" id="pr-play" aria-label="Play">${PLAY}</button>
        <div class="pr-main">
          <div class="pr-top"><strong id="pr-title-t">${esc(r.title)}</strong><span class="st-badge${r.status === "finished" ? " done" : ""}">${esc(stLabel(r.status))}</span></div>
          <p class="muted pr-meta">${esc(meta)}${meta ? " · " : ""}Added ${esc(fmtDate(r.created_at))}</p>
          <div class="pr-seekrow"><input type="range" class="pr-seek" id="pr-seek" min="0" max="1000" value="0" aria-label="Seek"><span class="muted pr-time" id="pr-time">0:00</span></div>
        </div>
      </div>
      ${r.notes ? `<p class="pr-notes">${esc(r.notes)}</p>` : ""}
      <div class="hero-actions pr-actions">
        <a class="button" href="/mixing">Get it mixed</a>
        <a class="outline" href="/mixing?service=mix-feedback">Get feedback (CHF 29)</a>
      </div>
      <div class="hero-actions pr-actions">
        <button type="button" class="outline" id="pr-edit">${P.editing ? "Close editor" : "Edit details"}</button>
        <button type="button" class="outline" id="pr-replace">Replace with a new upload</button>
        <button type="button" class="outline danger-btn" id="pr-delete">Delete</button>
      </div>
      <p class="status" id="pr-msg" role="status"></p>
      ${P.editing ? `<form class="pr-edit" id="pr-edit-form" novalidate>${fields("pr-ed", r)}
        <p class="status" id="pr-ed-status" role="alert"></p>
        <div class="hero-actions"><button type="submit" class="button" id="pr-ed-go">Save</button><button type="button" class="outline" id="pr-ed-cancel">Cancel</button></div></form>` : ""}
    </div>
    `;
  }

  function render() {
    const el = $("pr-body"); if (!el) return;
    if (P.state === "loading") { el.innerHTML = '<div class="dash-skel" aria-hidden="true"><div class="sk dash-sk"></div><div class="sk dash-sk"></div></div>'; return; }
    if (P.state === "soon") { if (window.YLYState) window.YLYState.render(el, { icon: "clock", title: "Coming soon", text: "This section is being set up and will be available shortly.", compact: true }); return; }
    if (P.state === "error") { if (window.YLYState) window.YLYState.render(el, { error: true, title: "Your production could not be loaded", text: "Please check your connection and try again.", actions: [{ label: "Retry", onClick: load }], compact: true }); return; }
    stop();
    el.innerHTML = P.row && !P.replacing ? filled(P.row) : uploadForm(P.replacing && P.row ? P.row : {});
  }

  // ---------- Player (ein <audio>) ----------
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio(); audio.preload = "none";
    audio.addEventListener("timeupdate", () => {
      const s = $("pr-seek"), t = $("pr-time"); if (!s || !audio.duration) return;
      s.value = String(Math.round(audio.currentTime / audio.duration * 1000)); if (t) t.textContent = fmt(audio.currentTime) + " / " + fmt(audio.duration);
    });
    audio.addEventListener("ended", () => setPlaying(false));
    audio.addEventListener("error", () => { setPlaying(false); const m = $("pr-msg"); if (m) { m.classList.add("danger"); m.textContent = "This file could not be played."; } });
    return audio;
  }
  function setPlaying(on) { const b = $("pr-play"); if (b) { b.innerHTML = on ? PAUSE : PLAY; b.setAttribute("aria-label", on ? "Pause" : "Play"); } }
  function togglePlay() {
    if (!P.row) return;
    const a = ensureAudio();
    if (!a.src || a.src !== P.row.audio_url) a.src = P.row.audio_url;
    if (a.paused) { a.play().catch(() => {}); setPlaying(true); } else { a.pause(); setPlaying(false); }
  }
  function stop() { if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); } setPlaying(false); }

  // ---------- Formulare lesen ----------
  function read(id) {
    const title = $(id + "-title").value.trim(), bpmRaw = $(id + "-bpm").value.trim(), bpm = bpmRaw ? Math.round(+bpmRaw) : null;
    const st = document.querySelector(`input[name="${id}-status"]:checked`);
    if (!title) return { error: "Please give it a title.", focus: id + "-title" };
    if (bpmRaw && !(bpm >= 40 && bpm <= 250)) return { error: "BPM should be between 40 and 250.", focus: id + "-bpm" };
    return { v: { title: title.slice(0, 80), bpm, music_key: $(id + "-key").value || null, status: st ? st.value : "wip", notes: $(id + "-notes").value.trim().slice(0, 300) || null } };
  }
  const setStatus = (id, msg, bad = true) => { const el = $(id); if (el) { el.textContent = msg || ""; el.classList.toggle("danger", !!msg && bad); } };

  // ---------- Datei laden ----------
  async function loadFile(file) {
    setStatus("pr-up-status", "");
    if (file.size > MAX_SRC_BYTES) return setStatus("pr-up-status", "That file is too big (max 200 MB).");
    if (!/^audio\//.test(file.type) && !/\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(file.name)) return setStatus("pr-up-status", "Please choose an audio file (MP3, WAV, M4A, FLAC or OGG).");
    const drop = $("pr-drop"); drop.classList.add("busy"); $("pr-drop-t").textContent = "Reading your file …";
    try {
      const buf = await window.M4A.decode(await file.arrayBuffer());
      if (buf.duration > MAX_SEC + 0.5) throw new Error("That track is longer than 8 minutes. Please upload a shorter version.");
      U.buffer = buf; U.name = file.name;
      $("pr-drop-t").textContent = file.name; $("pr-drop-s").textContent = fmt(buf.duration) + " · tap to choose another file";
      $("pr-up-fields").classList.remove("hidden"); $("pr-up-go").disabled = false;
      const t = $("pr-up-title"); if (!t.value) t.value = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 80);
    } catch (e) {
      U.buffer = null;
      setStatus("pr-up-status", e.message || "That file could not be read.");
      $("pr-drop-t").textContent = "Drop an audio file here"; $("pr-drop-s").textContent = "or tap to choose one. MP3, WAV, M4A, FLAC or OGG, up to 8 minutes.";
      $("pr-up-fields").classList.add("hidden"); $("pr-up-go").disabled = true;
    } finally { drop.classList.remove("busy"); }
  }

  // ---------- Hochladen / Ersetzen ----------
  const progress = (text, ratio) => { $("pr-prog").classList.remove("hidden"); $("pr-prog-t").textContent = text; $("pr-prog-f").style.width = Math.round((ratio || 0) * 100) + "%"; };
  function putFile(url, blob, onProg) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open("PUT", url); x.setRequestHeader("Content-Type", "audio/mp4");
      x.upload.onprogress = e => { if (e.lengthComputable) onProg(e.loaded / e.total); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error("The upload failed (" + x.status + "). Please try again.")));
      x.onerror = () => rej(new Error("The upload was blocked. Please try again in a moment."));
      x.send(blob);
    });
  }
  async function submitUpload() {
    if (U.busy) return;
    if (!U.buffer) return setStatus("pr-up-status", "Choose an audio file first.");
    const f = read("pr-up"); if (f.error) { setStatus("pr-up-status", f.error); $(f.focus).focus(); return; }
    const M = window.M4A, old = P.replacing && P.row ? P.row : null;
    setStatus("pr-up-status", "");
    U.busy = true; $("pr-up-go").disabled = true;
    let newUrl = "";
    try {
      if (!(await M.supported())) throw new Error(M.NO_SUPPORT);
      const dur = Math.min(MAX_SEC, U.buffer.duration);
      progress("Converting …", 0);
      const blob = await M.encode(U.buffer, 0, dur, r => progress("Converting …", r * 0.6), MAX_SEC);
      await M.verify(blob);
      if (blob.size > MAX_OUT_BYTES) throw new Error("The converted file is too large (max 12 MB).");
      progress("Uploading …", 0.6);
      const j = await Y.labFn({ action: "production-upload", contentType: "audio/mp4", size: blob.size });
      await putFile(j.uploadUrl, blob, r => progress("Uploading …", 0.6 + r * 0.35));
      newUrl = j.publicUrl;
      progress("Saving …", 0.97);
      const row = Object.assign({}, f.v, { audio_url: newUrl, duration_sec: Math.round(dur * 10) / 10, size_bytes: blob.size });
      let error;
      if (old) ({ error } = await db.from("productions").update(row).eq("id", old.id));
      else ({ error } = await db.from("productions").insert(Object.assign({ user_id: P.uid }, row)));
      if (error) throw new Error(error.code === "23505" ? "You already have a production. Please reload the page." : (error.message || "Your production could not be saved."));
      newUrl = "";   // gespeichert: nicht mehr aufraeumen
      if (old) { try { await Y.labFn({ action: "delete", url: old.audio_url }); } catch (_) { /* alte Datei bleibt hoechstens liegen */ } }
      U.buffer = null; U.name = ""; P.replacing = false; P.editing = false;
      toast(old ? "Production replaced." : "Production uploaded.");
      await load();
    } catch (e) {
      setStatus("pr-up-status", e.message || "Something went wrong.");
      const pr = $("pr-prog"); if (pr) pr.classList.add("hidden");
      if (newUrl) { try { await Y.labFn({ action: "delete", url: newUrl }); } catch (_) {} }
      const go = $("pr-up-go"); if (go) go.disabled = false;
    } finally { U.busy = false; }
  }

  async function saveEdit() {
    const f = read("pr-ed"); if (f.error) { setStatus("pr-ed-status", f.error); $(f.focus).focus(); return; }
    const btn = $("pr-ed-go"); btn.disabled = true; setStatus("pr-ed-status", "");
    const { data, error } = await db.from("productions").update(f.v).eq("id", P.row.id).select("*").single();
    btn.disabled = false;
    if (error) return setStatus("pr-ed-status", error.message || "Could not save.");
    P.row = data; P.editing = false; render(); publish(); toast("Saved.");
  }
  async function remove() {
    if (!P.row || !confirm("Delete your production? The file is deleted and this can't be undone.")) return;
    const b = $("pr-delete"); b.disabled = true; stop();
    try { await Y.labFn({ action: "delete", url: P.row.audio_url }); } catch (_) { /* Datei evtl. schon weg */ }
    const { error } = await db.from("productions").delete().eq("id", P.row.id);
    if (error) { b.disabled = false; return setStatus("pr-msg", error.message || "Could not delete.") ; }
    P.row = null; P.editing = false; render(); publish(); toast("Production deleted.");
  }

  // ---------- Events (delegiert) ----------
  function bind() {
    if (bound) return; bound = true;
    const root = $("pr-body");
    root.addEventListener("click", e => {
      const id = (e.target.closest("button") || {}).id;
      if (id === "pr-play") togglePlay();
      else if (id === "pr-edit") { P.editing = !P.editing; render(); }
      else if (id === "pr-ed-cancel") { P.editing = false; render(); }
      else if (id === "pr-delete") remove();
      else if (id === "pr-replace") { if (confirm("This replaces your current production. The old file is deleted.")) { P.replacing = true; P.editing = false; U.buffer = null; U.name = ""; render(); } }
      else if (id === "pr-cancel-replace") { if (!U.busy) { P.replacing = false; U.buffer = null; render(); } }
    });
    root.addEventListener("submit", e => {
      e.preventDefault();
      if (e.target.id === "pr-up-form") submitUpload(); else if (e.target.id === "pr-edit-form") saveEdit();
    });
    root.addEventListener("change", e => { if (e.target.id === "pr-file") { const f = e.target.files[0]; if (f) loadFile(f); e.target.value = ""; } });
    root.addEventListener("input", e => {
      const t = e.target;
      if (t.id === "pr-seek" && audio && audio.duration) audio.currentTime = t.value / 1000 * audio.duration;
      else if (/-notes$/.test(t.id)) { const c = $(t.id.replace("-notes", "-count")); if (c) c.textContent = t.value.length + "/300"; }
    });
    ["dragenter", "dragover"].forEach(ev => root.addEventListener(ev, e => { const d = e.target.closest("#pr-drop"); if (d) { e.preventDefault(); d.classList.add("over"); } }));
    ["dragleave", "drop"].forEach(ev => root.addEventListener(ev, e => {
      const d = e.target.closest("#pr-drop"); if (!d) return;
      e.preventDefault(); d.classList.remove("over");
      if (ev === "drop" && e.dataTransfer && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
    }));
  }

  function init(m) {
    bind();
    if (P.uid !== m.user.id) { U.buffer = null; U.name = ""; P.replacing = false; P.editing = false; }
    P.uid = m.user.id;
    load();
  }
  return { init, stop };
})();
