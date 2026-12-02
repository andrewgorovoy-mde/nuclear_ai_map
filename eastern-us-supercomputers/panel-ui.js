// =====================================================================================
//  PANEL UI — the two views of the side panel, the tabs under More, the phone bottom sheet
//  and the "n on" badges. Loaded last; shares map-core.js's globals (map) and ZIP.
//  Only moves the interface: every layer still listens on its own input, so nothing here
//  changes what is drawn.
//
//  Views: "home" (one question: where do you live? then the answer) and "more" (every layer,
//  the method, notes and sources, in tabs). Home is the default; More is one button away.
// =====================================================================================
(() => {
  const $ = id => document.getElementById(id);
  // map-core.js declares `const map` at top level: a global binding, not a window property
  const M = typeof map !== "undefined" ? map : null;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode: not remembered */ } }
  };
  const body = document.body;
  const phone = window.matchMedia("(max-width: 640px)");
  const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
  const home = $("home"), more = $("more-view"), moreBtn = $("more-open");
  const handle = $("sheet-handle"), handleText = $("sheet-handle-text");
  const current = () => tabs.find(t => t.getAttribute("aria-selected") === "true") || tabs[0];

  // ---------- the two views ----------
  function setView(v, { focus = false } = {}) {
    body.dataset.view = v;
    home.hidden = v !== "home";
    more.hidden = v !== "more";
    moreBtn.hidden = v === "more";                  // More has its own "Back" link at the top
    syncHandle();
    if (phone.matches && body.dataset.sheet === "peek" && v === "more") setSheet("half");
    if (focus) (v === "more" ? more.querySelector(".more-back") : $("zip-input"))?.focus();
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-view]");
    if (b && b !== body) setView(b.dataset.view, { focus: true });
  });

  // ---------- phone sheet: peek (the question), half, full ----------
  const SHEETS = ["peek", "half", "full"];
  function syncHandle() {
    const open = body.dataset.sheet !== "peek";
    handle.setAttribute("aria-expanded", String(open));
    handleText.textContent = body.dataset.view === "more" ? "More layers and method"
      : ZIP.current ? `ZIP ${ZIP.current}` : "What changed near you since xAI arrived?";
  }
  function setSheet(s) {
    if (!phone.matches) s = "half";               // desktop: the sidebar is always open
    body.dataset.sheet = s;
    syncHandle();
    if (s === "peek") home.scrollTop = 0;         // the peek strip shows the ZIP box
    setTimeout(() => M?.invalidateSize({ pan: false }), 240);   // the map's container changes size with the sheet
  }
  handle.addEventListener("click", () => setSheet(SHEETS[(SHEETS.indexOf(body.dataset.sheet) + 1) % SHEETS.length]));

  // ---------- tabs (under More) ----------
  function select(tab, { focus = false } = {}) {
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    store.set("map-tool-tab", tab.id);
    // Keep the tabs where they are: scroll back only if the reader had scrolled past them.
    const pinned = tab.parentElement.offsetTop;
    if (more.scrollTop > pinned) more.scrollTop = pinned;
    if (focus) tab.focus();
  }
  tabs.forEach(tab => tab.addEventListener("click", () => select(tab)));
  document.querySelector(".tabs").addEventListener("keydown", e => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(tabs[(next + tabs.length) % tabs.length], { focus: true });
  });
  const saved = $(store.get("map-tool-tab") || "");
  if (saved && tabs.includes(saved)) select(saved);

  // Buttons that jump to a tab ("Change the weighting →").
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (!b || b.getAttribute("role") === "tab") return;
    const tab = $(b.dataset.tab);
    if (tab) { setView("more"); select(tab, { focus: true }); }
  });

  // On phones, get the sheet out of the way whenever the map itself should be seen.
  const showMap = () => { if (phone.matches && body.dataset.sheet !== "peek") setSheet("peek"); };
  ["zoom-xai", "reset", "tl-play", "rec-add", "when-before", "when-today"].forEach(id => $(id)?.addEventListener("click", showMap));
  if (M) M.on("popupopen", showMap);
  phone.addEventListener("change", () => setSheet(phone.matches ? "peek" : "half"));

  // A ZIP answer shows on the home view; on phones, open the sheet so it can be read.
  document.addEventListener("zip:change", e => {
    if (e.detail?.zip) {
      if (body.dataset.view !== "home") setView("home");
      if (phone.matches && body.dataset.sheet === "peek") setSheet("half");
    }
    syncHandle();
  });

  // Skip link: land on the ZIP box (opening the sheet on phones).
  document.querySelector(".skip-link")?.addEventListener("click", e => {
    e.preventDefault();
    setView("home");
    if (phone.matches && body.dataset.sheet === "peek") setSheet("half");
    $("zip-input").focus();
  });

  // ---------- for the other scripts ----------
  window.panelUI = {
    // Open a tab under More.
    show(tabId) {
      setView("more");
      const tab = $(tabId);
      if (tab && tab !== current()) select(tab);
    },
    // Open one Layers group and bring it into view (the ZIP card's "See every permit and court filing").
    openGroup(id) {
      this.show("tab-layers");
      const g = $(id);
      if (!g) return;
      g.open = true;
      requestAnimationFrame(() => g.scrollIntoView({ block: "start", behavior: "smooth" }));
    },
    showMap,
    setSheet(s) { if (phone.matches && body.dataset.sheet !== s) setSheet(s); }
  };

  // ---------- "n on" badge on each Layers group, so a closed group still says what it shows ----------
  function countOn() {
    document.querySelectorAll(".panel details.more").forEach(card => {
      const n = [...card.querySelectorAll(".layer-toggle > input:checked")].length +
        [...card.querySelectorAll("select")].filter(s => s.id !== "air-var" && s.value && s.value !== "off").length;
      const badge = card.querySelector(".on-count");
      if (!badge) return;
      badge.hidden = n === 0;
      badge.textContent = `${n} on`;
    });
  }
  $("panel").addEventListener("change", countOn);
  ["score:change", "score:ready"].forEach(ev => document.addEventListener(ev, countOn));

  setView("home");
  setSheet(phone.matches ? "peek" : "half");
  countOn();
  setTimeout(countOn, 1500);                      // after the URL state and score.js have filled in
})();
