// =====================================================================================
//  PANEL UI — tabs, the phone bottom sheet and "n on" badges (first visits: tutorial.js).
//  Loaded last; shares the inline script's globals (map). Only moves the interface:
//  every layer still listens on its own input, so nothing here changes what is drawn.
// =====================================================================================
(() => {
  const $ = id => document.getElementById(id);
  // the inline script declares `const map` at top level: a global binding, not a window property
  const M = typeof map !== "undefined" ? map : null;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode: not remembered */ } }
  };
  const body = document.body;
  const phone = window.matchMedia("(max-width: 640px)");
  const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
  const panelBody = $("panel-body");
  const handle = $("sheet-handle"), handleText = $("sheet-handle-text");
  const label = tab => tab.querySelector("span").textContent;
  const current = () => tabs.find(t => t.getAttribute("aria-selected") === "true") || tabs[0];

  // ---------- phone sheet: peek (a strip), half, full ----------
  const SHEETS = ["peek", "half", "full"];
  function setSheet(s) {
    if (!phone.matches) s = "half";             // desktop: the sidebar is always open
    body.dataset.sheet = s;
    const open = s !== "peek";
    handle.setAttribute("aria-expanded", String(open));
    handleText.textContent = open ? `${label(current())} · tap to show the map` : `${label(current())} · tap to open`;
    // the map's container changes size with the sheet on phones
    setTimeout(() => M?.invalidateSize({ pan: false }), 240);
  }
  handle.addEventListener("click", () => setSheet(SHEETS[(SHEETS.indexOf(body.dataset.sheet) + 1) % SHEETS.length]));

  // ---------- tabs ----------
  function select(tab, { focus = false } = {}) {
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    store.set("map-tool-tab", tab.id);
    panelBody.scrollTop = 0;
    if (focus) tab.focus();
    if (phone.matches) handleText.textContent = `${label(tab)} · ${body.dataset.sheet === "peek" ? "tap to open" : "tap to show the map"}`;
  }
  tabs.forEach(tab => tab.addEventListener("click", () => {
    if (!phone.matches) return select(tab);
    // phone: a tab opens the sheet; tapping the open tab again puts it away
    if (body.dataset.sheet !== "peek" && tab === current()) return setSheet("peek");
    select(tab);
    if (body.dataset.sheet === "peek") setSheet("half");
  }));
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

  // On phones, get the sheet out of the way whenever the map itself should be seen.
  const peekOnPhone = () => { if (phone.matches && body.dataset.sheet !== "peek") setSheet("peek"); };
  ["zoom-xai", "reset", "tl-play", "rec-add"].forEach(id => $(id)?.addEventListener("click", peekOnPhone));
  document.querySelector(".xr-list")?.addEventListener("click", peekOnPhone);
  if (M) M.on("popupopen", peekOnPhone);
  phone.addEventListener("change", () => setSheet(phone.matches ? "peek" : "half"));
  setSheet(phone.matches ? "peek" : "half");

  // Skip link: land in the tabs, and open the sheet on phones.
  document.querySelector(".skip-link")?.addEventListener("click", e => {
    e.preventDefault();
    if (phone.matches && body.dataset.sheet === "peek") setSheet("half");
    current().focus();
  });

  // Buttons that jump to another tab ("Change the weighting →").
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (!b || b.getAttribute("role") === "tab") return;
    const tab = $(b.dataset.tab);
    if (tab) { select(tab, { focus: true }); if (phone.matches && body.dataset.sheet === "peek") setSheet("half"); }
  });
  // Open one Layers group and bring it into view (used by the ZIP card's "permits and legal actions").
  window.openLayerGroup = id => {
    select($("tab-layers"));
    const g = $(id);
    if (!g) return;
    g.open = true;
    if (phone.matches && body.dataset.sheet === "peek") setSheet("half");
    requestAnimationFrame(() => g.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  // A ZIP search puts its card at the top of the panel; on phones, open the sheet so it can be read.
  document.addEventListener("zip:change", e => {
    if (!e.detail?.zip) return;
    if (phone.matches && body.dataset.sheet === "peek") setSheet("half");
    panelBody.scrollTop = 0;
  });

  // ---------- for the guided tour (tutorial.js), which replaced the first-visit card ----------
  // show() opens a tab without the phone's "tap the open tab to put it away" toggle.
  window.panelUI = {
    show(tabId, sheet = "half") {
      const tab = $(tabId);
      if (tab && tab !== current()) select(tab);
      if (phone.matches) setSheet(sheet);
    },
    setSheet(s) { if (phone.matches && body.dataset.sheet !== s) setSheet(s); },
    openGroup: id => window.openLayerGroup(id)
  };

  // ---------- "n on" badge on each card, so a closed card still says what it shows ----------
  function countOn() {
    document.querySelectorAll(".panel details.more").forEach(card => {
      const n = [...card.querySelectorAll(".layer-toggle > input:checked")].length +
        [...card.querySelectorAll("select")].filter(s => s.id !== "air-var" && s.value && s.value !== "off").length +
        [...card.querySelectorAll('input[name="tract-view"]:checked')].length;
      const badge = card.querySelector(".on-count");
      if (!badge) return;
      badge.hidden = n === 0;
      badge.textContent = `${n} on`;
    });
  }
  const panel = $("panel");
  panel.addEventListener("change", countOn);
  ["score:change", "score:ready"].forEach(ev => document.addEventListener(ev, countOn));
  countOn();
  setTimeout(countOn, 1500);                      // after the URL state and score.js have filled in
  setTimeout(countOn, 5000);
})();
