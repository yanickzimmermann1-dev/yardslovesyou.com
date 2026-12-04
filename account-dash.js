/* =====================================================================
   account-dash.js - Kunden-Dashboard auf account.html (Tabs per URL-Hash, Uebersicht, Kaeufe, Service-Bestellungen, Updates)
   window.AccDash = { init(m), set(key, val), stopMedia() }
   - init(m): einmal pro Anmeldung aufrufen (account.js); laedt "my-account" (Kaeufe + Bestellungen) und neue Shop-Produkte
   - set("posts"|"prod", val): account.js / account-prod.js melden ihre Daten (fuer Kacheln und Updates)
   Braucht: community-core.js (YLY), states.js (YLYState); optional products-map.js, media.js
   ===================================================================== */
window.AccDash = (() => {
  const Y = window.YLY, { db, $, esc, timeAgo } = Y;
  const TABS = ["overview", "purchases", "orders", "productions", "updates", "profile", "admin"];
  const STEPS = [["received", "Received"], ["in_progress", "In progress"], ["delivered", "Delivered"], ["completed", "Completed"]];
  const SERVICES = { mixing: "Mixing", mastering: "Mastering", "stem-mastering": "Stem mastering", "mix-master": "Mixing + mastering", "mix-feedback": "Mix feedback" };
  const STEP_TEXT = { received: "was received", in_progress: "is in progress", revision: "is in revision", delivered: "has been delivered", completed: "is completed" };
  const fmtDate = iso => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  const pluralize = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  const prodUrl = id => (window.YLYProducts ? window.YLYProducts.url(id) : "product.html?id=" + encodeURIComponent(id));
  const mediaUrl = u => (window.YLYMedia ? window.YLYMedia.url(u) : u);

  const D = { m: null, uid: null, admin: false, tab: null, acct: { state: "loading" }, posts: null, prod: { state: "loading", row: null }, releases: [], seen: 0, viewSeen: 0, likeStored: null, likeView: null };
  let bound = false;

  const seenKey = () => "yly-acc-seen-" + D.uid;
  const likeKey = () => "yly-acc-likes-" + D.uid;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  const skel = n => '<div class="dash-skel" aria-hidden="true">' + '<div class="sk dash-sk"></div>'.repeat(n) + "</div>";
  const stateBox = (id, o) => { const el = $(id); if (el && window.YLYState) window.YLYState.render(el, o); else if (el) el.textContent = o.title || ""; };
  const soon = id => stateBox(id, { icon: "clock", title: "Coming soon", text: "This section is being set up and will be available shortly.", compact: true });
  const failed = (id, msg) => stateBox(id, { error: true, icon: "alert", title: "This could not be loaded", text: msg || "Please check your connection and try again.", actions: [{ label: "Retry", onClick: loadAcct }], compact: true });

  // ---------- Tabs (URL-Hash) ----------
  function applyHash() {
    const h = (location.hash || "").replace(/^#/, "");
    let tab = TABS.includes(h) ? h : "overview";
    if (tab === "admin" && !D.admin) tab = "overview";
    showTab(tab);
  }
  function showTab(tab) {
    const prev = D.tab; D.tab = tab;
    document.querySelectorAll("#acc-edit .dash-pane").forEach(p => p.classList.toggle("hidden", p.dataset.pane !== tab));
    document.querySelectorAll("#dash-nav a").forEach(a => {
      const on = a.dataset.tab === tab;
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      if (on && prev !== tab) { try { a.scrollIntoView({ block: "nearest", inline: "center" }); } catch (_) {} }
    });
    if (prev === "productions" && tab !== "productions") stopMedia();
    if (tab === "updates" && prev !== "updates") openUpdates();
    else if (prev === "updates" && tab !== "updates") { D.viewSeen = D.seen; D.likeView = D.likeStored; renderUpdateViews(); }
    if (prev && prev !== tab) window.scrollTo(0, 0);
  }
  function stopMedia() { if (window.AccProd && window.AccProd.stop) window.AccProd.stop(); }

  // ---------- Daten ----------
  async function loadAcct() {
    const uid = D.uid;
    D.acct = { state: "loading" }; renderData();
    let r;
    try { r = await db.functions.invoke("my-account", { body: {} }); } catch (e) { r = { error: e }; }
    if (uid !== D.uid) return;
    if (r.error || !r.data || r.data.error) {
      const status = r.error && r.error.context && r.error.context.status;
      let msg = "";
      if (r.error && r.error.context && typeof r.error.context.json === "function") {
        try { const j = await r.error.context.json(); msg = (j && j.error) || ""; } catch (_) {}
      }
      D.acct = status === 404 ? { state: "soon" } : { state: "error", msg: msg || (r.data && r.data.error) || "" };
    } else {
      D.acct = { state: "ok", purchases: Array.isArray(r.data.purchases) ? r.data.purchases : [], orders: Array.isArray(r.data.orders) ? r.data.orders : [] };
    }
    renderData();
  }
  async function loadReleases() {
    const uid = D.uid, since = D.m && D.m.user && D.m.user.created_at;
    if (!since) return;
    try {
      const { data } = await db.from("shop_products").select("id,title,created_at").eq("published", true).gt("created_at", since).order("created_at", { ascending: false }).limit(5);
      if (uid !== D.uid) return;
      D.releases = data || [];
    } catch (_) { D.releases = []; }
    renderUpdateViews(); renderBadge();
  }

  // ---------- Kacheln ----------
  function renderStats() {
    const a = D.acct, ok = a.state === "ok";
    const owned = ok ? a.purchases.length : "–";
    const active = ok ? a.orders.filter(o => o.progress !== "completed").length : "–";
    const prod = D.prod.state === "ready" ? (D.prod.row ? "Used" : "Empty") : "–";
    const posts = D.posts ? D.posts.length : "–";
    $("ov-stats").innerHTML = [
      ["#purchases", owned, "Products owned"], ["#orders", active, "Active service orders"],
      ["#productions", prod, "Production slot"], ["#profile", posts, "Community posts"],
    ].map(([h, v, l]) => `<a class="dash-stat" href="${h}"><strong>${esc(v)}</strong><span>${esc(l)}</span></a>`).join("");
  }

  // ---------- Updates ----------
  function buildItems(seenTs, likeBase) {
    const items = [], a = D.acct;
    if (a.state === "ok") {
      a.orders.forEach(o => {
        const ts = Date.parse(o.paid_at || o.created_at) || 0, name = SERVICES[o.service_type] || "Service";
        items.push({ ts, kind: "Order", text: `Your ${esc(name)} order ${STEP_TEXT[o.progress] || "was received"}`, href: o.status_token ? "status.html?t=" + encodeURIComponent(o.status_token) : "#orders", isNew: ts > seenTs });
      });
      a.purchases.forEach(p => {
        const ts = Date.parse(p.created) || 0;
        items.push({ ts, kind: "Purchase", text: `You bought ${esc(p.title)}`, href: "#purchases", isNew: ts > seenTs });
      });
    }
    D.releases.forEach(r => {
      const ts = Date.parse(r.created_at) || 0;
      items.push({ ts, kind: "New in the shop", text: esc(r.title), href: prodUrl(r.id), isNew: ts > seenTs });
    });
    (D.posts || []).forEach(p => {
      const n = +p.like_count || 0; if (!n) return;
      const isNew = !!likeBase && n > (likeBase[p.id] || 0);
      items.push({ ts: Date.parse(p.created_at) || 0, kind: "Likes", text: `${esc(p.title)} has ${pluralize(n, "like")}`, href: "/lab?post=" + encodeURIComponent(p.id), isNew });
    });
    return items.sort((x, y) => y.ts - x.ts);
  }
  const itemsHtml = list => '<ul class="up-list">' + list.map(i => `
    <li class="up-item"><span class="up-kind">${esc(i.kind)}</span><a href="${esc(i.href)}">${i.text}</a><span class="muted up-time">${i.ts ? esc(timeAgo(new Date(i.ts).toISOString())) : ""}</span>${i.isNew ? '<span class="up-new">New</span>' : ""}</li>`).join("") + "</ul>";
  const noUpdates = id => stateBox(id, { icon: "mail", title: "Nothing new yet", text: "Order progress, purchases, new releases and likes on your posts show up here.", compact: true });

  function renderUpdateViews() {
    const loading = D.acct.state === "loading", err = D.acct.state === "error";
    const list = buildItems(D.viewSeen, D.likeView);
    [["ov-updates", 4], ["up-body", 50]].forEach(([id, max]) => {
      if (loading && !list.length) { $(id).innerHTML = skel(id === "up-body" ? 4 : 3); return; }
      if (err && !list.length) { failed(id, D.acct.msg); return; }
      if (!list.length) { noUpdates(id); return; }
      $(id).innerHTML = itemsHtml(list.slice(0, max)) + (err ? '<p class="muted dash-sub">Orders and purchases could not be loaded. <button type="button" class="cp-link" data-retry>Retry</button></p>' : "");
    });
  }
  function renderBadge() {
    const n = D.tab === "updates" ? 0 : buildItems(D.seen, D.likeStored).filter(i => i.isNew).length;
    const el = $("dash-upd-n");
    el.textContent = n > 9 ? "9+" : String(n); el.hidden = !n;
    el.setAttribute("aria-label", n + " new");
  }
  function storeLikes() {
    if (!D.posts) return;
    const map = {}; D.posts.forEach(p => { map[p.id] = +p.like_count || 0; });
    D.likeStored = map; lsSet(likeKey(), JSON.stringify(map));
  }
  function openUpdates() {
    D.viewSeen = D.seen; D.likeView = D.likeStored;
    D.seen = Date.now(); lsSet(seenKey(), String(D.seen));
    storeLikes();
    renderUpdateViews(); renderBadge();
  }

  // ---------- Kaeufe ----------
  function renderPurchases() {
    const a = D.acct, el = $("pu-body");
    if (a.state === "loading") { el.innerHTML = skel(3); return; }
    if (a.state === "soon") return soon("pu-body");
    if (a.state === "error") return failed("pu-body", a.msg);
    if (!a.purchases.length) {
      return stateBox("pu-body", { icon: "box", title: "No purchases yet", text: "Sound kits and guides you buy show up here with a download button.", actions: [{ label: "Visit the shop", href: "shop.html" }] });
    }
    el.innerHTML = '<ul class="pu-grid">' + a.purchases.map(p => `
      <li class="pu-card" data-sid="${esc(p.session_id)}" data-pid="${esc(p.product_id)}">
        <a class="pu-cover" href="${esc(prodUrl(p.product_id))}" tabindex="-1" aria-hidden="true">${p.cover ? `<img src="${esc(mediaUrl(p.cover))}" alt="" width="88" height="88" loading="lazy" decoding="async">` : `<span>${esc((p.title || "?").charAt(0).toUpperCase())}</span>`}</a>
        <div class="pu-info">
          <strong>${esc(p.title)}</strong>
          <span class="muted">Bought ${esc(fmtDate(p.created))}</span>
        </div>
        <div class="pu-actions">
          <button type="button" class="button" data-dl>Download</button>
          <a class="outline" href="${esc(prodUrl(p.product_id))}">View product</a>
        </div>
        <p class="status pu-msg" role="status"></p>
      </li>`).join("") + "</ul>";
  }
  async function download(btn, sid, pid, msgEl) {
    btn.disabled = true; msgEl.classList.remove("danger"); msgEl.textContent = "Preparing download…";
    let r;
    try { r = await db.functions.invoke("download-zip", { body: { session_id: sid, product_id: pid } }); } catch (e) { r = { error: e }; }
    btn.disabled = false;
    let serverMsg = "";
    if (r.error && r.error.context && typeof r.error.context.json === "function") {
      try { const j = await r.error.context.json(); serverMsg = (j && j.error) || ""; } catch (_) {}
    }
    if (r.error || !r.data || !r.data.url) {
      msgEl.classList.add("danger");
      msgEl.textContent = "Download not available: " + ((r.data && r.data.error) || serverMsg || (r.error && r.error.message) || "Please try again.");
      return;
    }
    if (!/^https:\/\//i.test(String(r.data.url))) { msgEl.classList.add("danger"); msgEl.textContent = "Download not available."; return; }
    msgEl.textContent = "Your download is starting…";
    location.href = r.data.url;
  }

  // ---------- Service-Bestellungen ----------
  function renderOrders() {
    const a = D.acct, el = $("or-body");
    if (a.state === "loading") { el.innerHTML = skel(2); return; }
    if (a.state === "soon") return soon("or-body");
    if (a.state === "error") return failed("or-body", a.msg);
    if (!a.orders.length) {
      return stateBox("or-body", { icon: "wave", title: "No service orders yet", text: "Mixing, mastering and mix feedback orders show up here, so you can follow their progress.", actions: [{ label: "Get a track mixed", href: "/mixing" }] });
    }
    el.innerHTML = '<ul class="or-list">' + a.orders.map(o => {
      const idx = Math.max(0, STEPS.findIndex(s => s[0] === (o.progress === "revision" ? "in_progress" : o.progress)));
      const label = o.progress === "revision" ? "In revision" : STEPS[idx][1];
      const songs = +o.songs || 1;
      const link = o.status_token ? `<a class="outline" href="status.html?t=${encodeURIComponent(o.status_token)}">Track order</a>` : "";
      return `
      <li class="or-card">
        <div class="or-top"><strong>${esc(SERVICES[o.service_type] || "Service")}</strong><span class="st-badge${idx === 3 ? " done" : ""}">${esc(label)}</span></div>
        <p class="muted or-meta">${esc(pluralize(songs, "song"))}${o.rush ? " · Rush" : ""} · Ordered ${esc(fmtDate(o.paid_at || o.created_at))}</p>
        <div class="or-bar" role="progressbar" aria-valuemin="1" aria-valuemax="4" aria-valuenow="${idx + 1}" aria-label="Order progress: ${esc(label)}"><div class="or-fill" style="width:${(idx + 1) * 25}%"></div></div>
        <p class="muted or-step">Step ${idx + 1} of 4</p>
        ${link ? `<div class="or-act">${link}</div>` : ""}
      </li>`;
    }).join("") + "</ul>";
  }

  function renderData() { renderStats(); renderPurchases(); renderOrders(); renderUpdateViews(); renderBadge(); }

  // ---------- Einstieg ----------
  function bind() {
    if (bound) return; bound = true;
    window.addEventListener("hashchange", () => { if (D.m) applyHash(); });
    $("pu-body").addEventListener("click", e => {
      const b = e.target.closest("[data-dl]"); if (!b) return;
      const card = b.closest(".pu-card");
      download(b, card.dataset.sid, card.dataset.pid, card.querySelector(".pu-msg"));
    });
    document.getElementById("acc-edit").addEventListener("click", e => { if (e.target.closest("[data-retry]")) loadAcct(); });
  }
  function init(m) {
    bind();
    D.m = m; D.uid = m.user.id; D.admin = !!m.admin;
    D.releases = []; D.posts = null;
    const created = Date.parse(m.user.created_at) || Date.now();
    D.seen = +lsGet(seenKey()) || created; D.viewSeen = D.seen;
    try { D.likeStored = JSON.parse(lsGet(likeKey()) || "null"); } catch (_) { D.likeStored = null; }
    D.likeView = D.likeStored;
    $("ov-handle").textContent = "@" + (m.profile ? m.profile.handle : "you");
    $("dash-nav-admin").classList.toggle("hidden", !D.admin);
    D.tab = null;
    applyHash();
    loadAcct(); loadReleases();
    if (window.AccProd) window.AccProd.init(m);
  }
  function set(key, val) {
    if (key === "posts") { D.posts = val; if (D.tab === "updates") storeLikes(); }
    else if (key === "prod") D.prod = val;
    renderStats(); renderUpdateViews(); renderBadge();
  }

  return { init, set, stopMedia };
})();
