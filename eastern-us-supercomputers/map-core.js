// =====================================================================================
//  MAP CORE — the base map and every layer drawn on it, the timeline, the xAI record and notes.
//  Moved out of the map page (index.html, formerly explore.html) unchanged (Dec 2026). It is a classic script, not a module: its
//  top-level names (map, T, setMonth, xr, esc, prov, …) are globals the later scripts use.
//  Load order in index.html: Leaflet → map-core.js → score.js → insights.js → zip-search.js
//  → sources-guide.js → map-tool.js → panel-ui.js.
// =====================================================================================
  const SITES = [
    {
      id: "colossus",
      name: "Colossus",
      lat: 35.0600,
      lng: -90.1520,
      popup: `
        <div class="pop pop--colossus">
          <h2>Colossus</h2>
          <p class="sub">xAI · 3231 Paul R. Lowry Rd, Memphis, TN</p>
          <dl>
            <dt>Operator</dt><dd>xAI</dd>
            <dt>Site</dt><dd>Former Electrolux plant, southwest Memphis</dd>
            <dt>Hardware</dt><dd>NVIDIA GPU cluster; launched in 2024 with 100,000 H100s and since expanded</dd>
            <dt>Used for</dt><dd>Training xAI's Grok models</dd>
            <dt>Turbines</dt><dd>35 gas turbines (421.4 MW) on site by Mar 31, 2025, most without permits, as alleged in the NAACP complaint; SELC's aerial photos showed 35 on Apr 9, 2025
              <div class="prov"><b class="st st--alleged">Alleged</b><i>Official</i><i>as of Mar 31, 2025</i><a href="https://storage.courtlistener.com/recap/gov.uscourts.msnd.52261/gov.uscourts.msnd.52261.1.0.pdf" target="_blank" rel="noopener">NAACP complaint ↗</a></div></dd>
            <dt>Permit</dt><dd>15 permanent turbines permitted by the Shelby County Health Department on Jul 2, 2025<!-- SOURCE NEEDED: 247 MW is not in the Nov 2026 research package --> (247 MW). Appeals were dismissed as moot Dec 15, 2025
              <div class="prov"><b class="st st--permitted">Permitted</b><i>Secondary</i><i>as of Jul 2, 2025</i><a href="https://www.selc.org/news/inside-memphis-fight-against-xai/" target="_blank" rel="noopener">SELC timeline ↗</a></div></dd>
            <dt>Authority</dt><dd>Shelby County Health Dept (air permit); Memphis and Shelby County Air Pollution Control Board (appeals); TVA board (power over 100 MW); federal court (Clean Air Act suits)</dd>
            <dt>Colossus 2</dt><dd>Separate data center on Tulane Rd, Whitehaven, about 8 mi southeast, powered by xAI's turbines in Southaven, MS</dd>
          </dl>
          <p class="coords">35.0600° N, 90.1520° W</p>
          <a href="https://x.ai/colossus" target="_blank" rel="noopener">xAI: Colossus ↗</a>
        </div>`
    }
  ];

  const TVA_BOUNDS = L.latLngBounds([32.3, -90.4], [37.6, -81.6]);
  const XAI_BOUNDS = L.latLngBounds([34.94, -90.22], [35.10, -89.98]);
  // Shelby County, TN and DeSoto County, MS: where the neighborhood data are. The map opens here.
  const AREA_BOUNDS = L.latLngBounds([34.76, -90.31], [35.41, -89.64]);
  const markers = {};

  const panel = document.querySelector(".panel");
  const details = document.querySelector(".more");
  const timelineEl = document.getElementById("timeline");
  const phone = window.matchMedia("(max-width: 640px)");
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  if (phone.matches) details.open = false;

  // Keep fitted views and popups clear of the floating panel.
  function panelPadding() {
    // The map sits beside the sidebar (and above the phone sheet); the top clears the Before / Today switch.
    return L.point(24, 76);
  }
  // On phones an open sheet covers the bottom of the map: SHEET_HALF matches body[data-sheet="half"] in explore.css.
  const SHEET_HALF = 0.55;
  function fitOpts() {
    const size = map.getSize();
    const peek = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--peek-h")) || 0;
    const sheet = phone.matches && document.body.dataset.sheet !== "peek" ? Math.max(0, window.innerHeight * SHEET_HALF - peek) : 0;
    // Top: clear of the Before xAI / Today switch. Bottom: clear of the timeline or the sheet.
    const tl = L.point(24, 72), br = L.point(40, Math.max(timelineEl.offsetHeight, sheet) + 32);
    // On a tiny viewport the padding would eat the whole map; fit to the full map instead.
    if (size.x - tl.x - br.x < 100 || size.y - tl.y - br.y < 100) return { padding: L.point(8, 8) };
    return { paddingTopLeft: tl, paddingBottomRight: br };
  }

  const map = L.map("map", { zoomControl: false, minZoom: 3, maxZoom: 16, zoomSnap: 0.25 })
    .setView([36, -79], 5);
  L.control.zoom({ position: "bottomright" }).addTo(map);

  // Keep the home view framed until the visitor moves the map themselves.
  let autoFit = true, homeBounds = AREA_BOUNDS;
  const fitHome = () => { if (map.getSize().x > 0) map.fitBounds(homeBounds, { ...fitOpts(), animate: false }); };
  ["pointerdown", "wheel", "touchstart"].forEach(t =>
    map.getContainer().addEventListener(t, () => { autoFit = false; }, { passive: true }));
  map.on("resize", () => { if (autoFit) fitHome(); });
  new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer());
  fitHome();

  // Esri gray canvas: base below the state shading, labels above it.
  map.createPane("labels");
  map.getPane("labels").style.zIndex = 450;
  map.getPane("labels").style.pointerEvents = "none";
  const esri = (layer, isDark) =>
    `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${isDark ? "Dark" : "Light"}_Gray_${layer}/MapServer/tile/{z}/{y}/{x}`;
  const base = L.tileLayer(esri("Base", false), {
    maxZoom: 16,
    attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors'
  }).addTo(map);
  const labels = L.tileLayer(esri("Reference", false), { maxZoom: 16, pane: "labels" }).addTo(map);

  // Satellite view (the button on the map): Esri World Imagery, with Esri's white place labels made for imagery.
  // It swaps the grey canvas; every layer on top stays as it is. The PDF keeps its own street map (map-tool.js).
  // The pictures follow the map's date (Dec 2, 2026): Esri's World Imagery Wayback keeps every monthly-ish release
  // of the imagery, and the map shows the latest release on or before the end of the timeline's month. A release
  // date is when Esri published that mosaic; the photo of a given place can be older than that, never newer.
  // Releases from https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json, Dec 2018 on
  // ([release date, release number]); append new ones from that file to extend it.
  const IMAGERY = [
    ["2018-12-14",23448],["2019-01-09",6036],["2019-01-31",25944],["2019-02-21",17677],["2019-03-13",4383],
    ["2019-04-03",18691],["2019-04-24",18063],["2019-05-15",9598],["2019-06-05",12576],["2019-06-26",645],
    ["2019-07-17",16681],["2019-08-07",17216],["2019-08-28",30442],["2019-09-18",9892],["2019-10-09",11351],
    ["2019-10-30",11060],["2019-12-12",4756],["2020-01-08",23001],["2020-01-30",21485],["2020-02-20",8495],
    ["2020-03-23",16062],["2020-04-08",26751],["2020-04-29",15045],["2020-05-20",32645],["2020-06-10",11135],
    ["2020-07-01",18289],["2020-07-22",9549],["2020-08-12",6049],["2020-09-02",9181],["2020-09-23",19187],
    ["2020-10-14",119],["2020-11-18",20753],["2020-12-16",29260],["2021-01-13",1049],["2021-02-24",9812],
    ["2021-03-17",5359],["2021-04-08",6863],["2021-04-28",27659],["2021-05-19",15423],["2021-06-09",48376],
    ["2021-06-30",13534],["2021-07-21",8432],["2021-08-11",51423],["2021-09-01",47568],["2021-09-28",51313],
    ["2021-10-13",16749],["2021-11-03",42403],["2021-11-30",48624],["2021-12-21",26120],["2022-01-12",42663],
    ["2022-02-02",26083],["2022-02-24",10312],["2022-03-16",10321],["2022-04-06",48232],["2022-04-27",16245],
    ["2022-05-18",5314],["2022-06-08",44710],["2022-06-29",4905],["2022-07-21",13851],["2022-08-10",17825],
    ["2022-08-31",45441],["2022-09-21",47471],["2022-10-12",44988],["2022-11-02",7110],["2022-12-14",45134],
    ["2023-01-11",11475],["2023-02-23",57965],["2023-03-15",44873],["2023-04-05",37890],["2023-05-03",46399],
    ["2023-06-13",25982],["2023-06-29",47963],["2023-08-10",17632],["2023-08-31",64776],["2023-10-11",1034],
    ["2023-11-01",12457],["2023-12-07",56102],["2024-01-18",41468],["2024-02-08",37965],["2024-03-07",60013],
    ["2024-03-28",13968],["2024-05-09",52930],["2024-06-06",12428],["2024-06-27",39767],["2024-08-15",32553],
    ["2024-09-19",20337],["2024-10-10",56450],["2024-11-18",49849],["2024-12-12",16453],["2025-01-30",36557],
    ["2025-02-27",34007],["2025-03-27",6543],["2025-04-24",27982],["2025-05-29",25285],["2025-06-26",48925],
    ["2025-07-31",49999],["2025-09-04",52304],["2025-09-25",58924],["2025-10-23",20512],["2025-11-20",51127],
    ["2025-12-18",13192],["2026-01-29",22252],["2026-02-26",64001],["2026-03-26",22869],["2026-04-30",49059],
    ["2026-05-28",10842],["2026-06-30",32246],["2026-08-05",26334],["2026-09-24",63116],["2026-10-29",43291],
    ["2026-11-18",3692]
  ];
  const imageryFor = month => IMAGERY.filter(([d]) => d <= `${month}-31`).at(-1) || IMAGERY[0];
  const WAYBACK = "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{r}/{z}/{y}/{x}";
  const waybackTile = (r, c) => L.Util.template(WAYBACK, { r, ...c });
  // "Nov 2026" (fmtDate is defined further down, after this runs).
  const monYear = d => new Date(`${d.slice(0, 7)}-15T12:00:00`).toLocaleString("en-US", { month: "short", year: "numeric" });
  const satAttr = d => `Imagery &copy; <a href="https://www.esri.com/">Esri</a> World Imagery Wayback, ${monYear(d)} release: Esri, Vantor, Earthstar Geographics`;
  let imagery = IMAGERY.at(-1);
  const satBase = L.tileLayer(WAYBACK, { maxZoom: 16, r: imagery[1], attribution: satAttr(imagery[0]) });
  const satLabels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "labels" });
  const satMapToggle = document.getElementById("toggle-satmap");
  function syncBasemap() {
    if (document.body.classList.contains("exporting")) return;     // the PDF sets its own basemap
    const sat = satMapToggle.checked;
    [sat ? base : satBase, sat ? labels : satLabels].forEach(l => map.removeLayer(l));
    (sat ? satBase : base).addTo(map).bringToBack();
    (sat ? satLabels : labels).addTo(map);
    document.body.classList.toggle("sat-map", sat);
    satMapToggle.closest("label").title = sat ? "Show the plain map" : "Show the satellite view";
    satMapToggle.nextElementSibling.nextElementSibling.textContent = sat ? "Map" : "Satellite";
    syncImagery();
    syncSat();                                     // the "Satellite patches" layer is moot over imagery (defined below; runs on change)
  }
  satMapToggle.addEventListener("change", syncBasemap);
  // Point the imagery at the map's date. While the timeline plays, change it only when the year changes, so the
  // pictures don't reload every month.
  const satDate = document.getElementById("bm-date");
  function syncImagery() {
    const next = imageryFor(tMonth());
    if (next[1] !== imagery[1] && !(T.timer && next[0].slice(0, 4) === imagery[0].slice(0, 4))) {
      // Off and on again, not redraw(): in Leaflet 1.9 redraw() keeps a fractional zoom (14.5 with zoomSnap 0.25)
      // and asks for tiles at "z=14.5", which the imagery server answers with pictures of somewhere else.
      // Re-adding also swaps the credit line, which names the release.
      const on = map.hasLayer(satBase);
      if (on) map.removeLayer(satBase);
      imagery = next;
      satBase.options.attribution = satAttr(imagery[0]);
      satBase.options.r = imagery[1];
      if (on) satBase.addTo(map).bringToBack();
    }
    satDate.hidden = !satMapToggle.checked;
    satDate.textContent = `Photos: ${monYear(imagery[0])}`;
  }
  document.addEventListener("time:change", () => { if (satMapToggle.checked || printImagery) syncImagery(); });
  // The PDF's two maps are satellite photos at their own dates (map-tool.js printBasemap; Dec 2, 2026).
  let printImagery = false;
  function exportImagery(on) {
    printImagery = on;
    if (!on) return syncBasemap();
    [base, labels].forEach(l => map.removeLayer(l));
    syncImagery();
    if (!map.hasLayer(satBase)) satBase.addTo(map).bringToBack();
    if (!map.hasLayer(satLabels)) satLabels.addTo(map);
  }

  // States and transmission lines share one canvas so clicks reach whichever is on top.
  const canvas = L.canvas({ padding: 0.5, tolerance: 5 });
  const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  let palette;
  const readPalette = () => {
    palette = Object.fromEntries(["--muted", "--tn", "--v500", "--v230", "--v161", "--vlow", "--vna", "--seq1", "--seq2", "--seq3", "--seq4", "--seq5", "--surface-solid", "--text"].map(k => [k, cssVar(k)]));
  };
  readPalette();
  // Bump when any data file changes, so browsers never pair new code with a cached old file.
  const DATA_VERSION = "2026-11-27";
  const dataUrl = name => `${name}?v=${DATA_VERSION}`;
  const esc = t => String(t).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

  // One popup for longer reading: a card's "Learn more" (zip-search.js) and a decision's full record. A centred
  // card on desktop, a bottom sheet on phones (explore.css .zc-pop). The html should start with h3#info-title.
  const infoDialog = (() => {
    const d = document.createElement("dialog");
    d.className = "zc-pop";
    d.setAttribute("aria-labelledby", "info-title");
    document.body.append(d);
    d.addEventListener("click", e => { if (e.target === d || e.target.closest(".zp-close")) d.close(); });
    const show = html => {
      d.innerHTML = `<button class="zp-close" type="button" aria-label="Close">×</button>${html}`;
      if (!d.open) d.showModal();
      d.scrollTop = 0;
      d.querySelector(".zp-close").focus();
    };
    show.close = () => d.open && d.close();
    return show;
  })();

  // ---------- Provenance: every item says what kind of claim it is and where it comes from ----------
  // Vocabulary follows the research package's record schema. An allegation is never shown as a finding.
  const STATUS_LABEL = {
    alleged: "Alleged", filed_allegation: "Filed · allegation", applied: "Applied", permitted: "Permitted", approved: "Approved",
    regulator_stated: "Regulator-stated", observed: "Observed", reported: "Reported", ruled: "Ruled", estimated: "Estimated", documented: "Documented"
  };
  const TIER_LABEL = { official: "Official", community: "Community", self_reported: "Self-reported", secondary: "Secondary", derived: "Derived" };
  const fmtDate = d => {
    if (!d) return "";
    const [y, m, day] = String(d).split("-");
    const mon = m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m - 1] : "";
    return mon ? `${mon}${day ? ` ${+day},` : ""} ${y}` : y;
  };
  function prov(r) {
    const tiers = String(r.tier || "").split("+").map(t => TIER_LABEL[t.trim()]).filter(Boolean).join(" + ");
    return `<div class="prov">${[
      r.status && `<b class="st st--${r.status}">${STATUS_LABEL[r.status] || esc(r.status)}</b>`,
      tiers && `<i>${tiers}</i>`,
      r.as_of && `<i>as of ${esc(fmtDate(r.as_of))}</i>`,
      r.source_read === "excerpt" && `<i class="xr-excerpt" title="Checked only from a search excerpt; open the source before quoting">excerpt</i>`,
      r.verified_on ? `<i>verified ${esc(fmtDate(r.verified_on))}</i>` : r.status && `<i>not yet re-verified</i>`,
      r.source_url && `<a href="${esc(r.source_url)}" target="_blank" rel="noopener">${esc(r.source_name || "source")} ↗</a>`
    ].filter(Boolean).join("")}</div>`;
  }
  // Dataset-level provenance for the background layers.
  const DATASET = {
    plants: { tier: "official", as_of: "2025", source_name: "EIA-860 2025", source_url: "https://www.eia.gov/electricity/data/eia860/" },
    emissions: { tier: "official", as_of: "2025", source_name: "EPA Clean Air Markets", source_url: "https://campd.epa.gov/" },
    lines: { tier: "official", source_name: "HIFLD transmission lines", source_url: "https://hifld-geoplatform.hub.arcgis.com/" },
    linesEst: { tier: "official+derived", source_name: "HIFLD; year estimated", source_url: "https://hifld-geoplatform.hub.arcgis.com/" },
    counties: { tier: "official", as_of: "2024", source_name: "ACS 2020–2024", source_url: "https://www.census.gov/programs-surveys/acs/news/data-releases/2024/release.html" },
    air: { tier: "official", as_of: "2025", source_name: "EPA AirData", source_url: "https://www.epa.gov/outdoor-air-quality-data" },
    tva: { tier: "official", as_of: "2016-12-08", source_name: "TVA_Power_Service_Area", source_url: "https://www.tva.com/" }
  };

  // States: Tennessee shaded; any state is clickable.
  const stateStyle = (name, hover) => {
    const c = palette["--muted"];
    if (countyVar) return { color: c, weight: 1, opacity: 0.6, fillOpacity: 0 };
    return { color: c, weight: 1, opacity: 0.35, fillColor: c, fillOpacity: hover ? 0.16 : 0.04 };
  };
  let statesLayer = null;
  fetch("https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/states-10m.json")
    .then(r => r.json())
    .then(topo => {
      const states = topojson.feature(topo, topo.objects.states);
      statesLayer = L.geoJSON(states, {
        renderer: canvas,
        style: f => stateStyle(f.properties.name, false),
        onEachFeature: (f, layer) => {
          const n = f.properties.name;
          layer.on("mouseover", () => layer.setStyle(stateStyle(n, true)));
          layer.on("mouseout", () => layer.setStyle(stateStyle(n, false)));
          layer.on("click", e => {
            L.popup({ className: "state-popup", autoPanPaddingTopLeft: panelPadding() })
              .setLatLng(e.latlng)
              .setContent(`<div class="state-pop"><strong>${n}</strong></div>`)
              .openOn(map);
          });
        }
      }).addTo(map);
      statesLayer.bringToBack();
    })
    .catch(err => console.warn("State outlines unavailable:", err));

  // Transmission lines (HIFLD), clipped to the TVA service area; heavier lines for higher voltage.
  const LINE_CLASSES = {
    "500": { weight: 2, color: "--v500", opacity: 0.95, label: "500 kV" },
    "230": { weight: 1.4, color: "--v230", opacity: 0.85, label: "220–287 kV" },
    "161": { weight: 0.9, color: "--v161", opacity: 0.75, label: "100–161 kV" },
    // HIFLD covers 69 kV and up; this class is 69 kV lines, a few 46 kV ones, and some with no voltage listed.
    "lt100": { weight: 0.6, color: "--vlow", opacity: 0.65, label: "69 kV and below" },
    "na": { weight: 0.5, color: "--vna", opacity: 0.6, label: "" }
  };
  const lineStyle = (c, hover) => {
    const k = LINE_CLASSES[c];
    // Mycelial filaments: thin, round-jointed, brighter and thicker toward the high-voltage trunks.
    return { color: palette[k.color], weight: k.weight + (hover ? 2 : 0), opacity: hover ? 1 : k.opacity, dashArray: null, lineCap: "round", lineJoin: "round", smoothFactor: 1.5 };
  };
  function linePopup(p) {
    const kv = p.v ? `${p.v} kV` : LINE_CLASSES[p.c].label;
    const title = kv ? `${kv} transmission line` : "Transmission line";
    const ends = p.a && p.b ? `${esc(p.a)} → ${esc(p.b)}` : p.a || p.b ? `Connects to ${esc(p.a || p.b)}` : "";
    const rows = [
      !kv && "Voltage not listed",
      p.o && `Owner: ${esc(p.o)}`,
      ends,
      p.s && `Status: ${esc(p.s)}`
    ].filter(Boolean).map(r => `<span>${r}</span>`).join("");
    return `<div class="state-pop"><strong>${title}</strong>${rows}</div>`;
  }
  // ---------- One timeline for the whole map: Jan 2019 – Dec 2026, before and after xAI arrived ----------
  // It sets the neighborhood data year, the xAI record (counts and decisions through the end of the month),
  // the power plants in service (EIA data end in 2025) and which xAI sites are shown.
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const T = { months: [], i: 0, today: 0, timer: null, plantLatest: 2025 };
  for (let y = 2019; y <= 2026; y++) for (let m = 1; m <= 12; m++) T.months.push(`${y}-${String(m).padStart(2, "0")}`);
  {
    const d = new Date(), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    T.today = key < T.months[0] ? 0 : key > T.months.at(-1) ? T.months.length - 1 : T.months.indexOf(key);
    T.i = T.today;
  }
  const tMonth = () => T.months[T.i];
  const tYear = () => +tMonth().slice(0, 4);
  const gridYear = () => Math.min(tYear(), T.plantLatest);
  const monthLabel = key => { const [y, m] = key.split("-"); return `${MON[+m - 1]} ${y}`; };
  // When each xAI site starts to appear (docs/injustice-score-method.md: Colossus 1 mid-2024; Southaven turbines about Aug 2025).
  const MARKS = [
    { month: "2024-07", label: "Colossus 1", note: "mid-2024" },
    { month: "2025-08", label: "Southaven turbines", note: "Aug 2025" }
  ];

  // Today's network (HIFLD). It is drawn the same at every date: most in-service years are estimates
  // (only about a quarter of line-miles have a recorded year), and only ~120 lines date from 2019 or later.
  let linesLayer = null;
  const toggleLines = document.getElementById("toggle-lines");
  const linesGroup = document.getElementById("lines-group");
  const YEAR_SOURCE = [
    "Year recorded in OpenStreetMap",
    "Estimated: both ends were in service by then",
    "Estimated: branches off a substation in service by then, timed to nearby recorded lines",
    "Estimated: median of nearby recorded lines"
  ];
  const netStyle = (p, hover) => lineStyle(p.c, hover);
  function netPopup(p) {
    const when = p.m ? `In service: about ${p.y}` : `In service: ${p.y}${p.ya ? " (approximate)" : ""}`;
    return linePopup(p).slice(0, -"</div>".length) + `<span>${when}</span><span>${YEAR_SOURCE[p.m]}</span>${prov(p.m ? DATASET.linesEst : DATASET.lines)}</div>`;
  }
  fetch(dataUrl("tva-lines-timeline.geojson"))
    .then(r => r.json())
    .then(data => {
      linesLayer = L.geoJSON(data, {
        renderer: canvas,
        style: f => netStyle(f.properties, false),
        attribution: 'Transmission lines: HIFLD; build years &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (ODbL), others estimated',
        onEachFeature: (f, layer) => {
          layer.on("mouseover", () => layer.setStyle(netStyle(f.properties, true)));
          layer.on("mouseout", () => layer.setStyle(netStyle(f.properties, false)));
          layer.on("click", e => {
            L.popup({ autoPanPaddingTopLeft: panelPadding() })
              .setLatLng(e.latlng)
              .setContent(netPopup(f.properties))
              .openOn(map);
          });
        }
      });
      if (toggleLines.checked) linesLayer.addTo(map);
      restack();
    })
    .catch(err => console.warn("Transmission lines unavailable:", err));

  // One shared canvas: states stay at the back.
  function restack() {
    if (countiesLayer && map.hasLayer(countiesLayer)) countiesLayer.bringToBack();
    if (bgLayer && map.hasLayer(bgLayer)) bgLayer.bringToBack();  // declared below; restack only runs after load
    statesLayer?.bringToBack();
  }
  toggleLines.addEventListener("change", () => {
    linesGroup.classList.toggle("off", !toggleLines.checked);
    if (linesLayer) toggleLines.checked ? linesLayer.addTo(map) : map.removeLayer(linesLayer);
    restack();
  });

  // Power plants (EIA-860 generators): shape and color both encode fuel type, so type never rests on color alone.
  const STAR = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 4.2 : 9.5, a = Math.PI / 5 * i - Math.PI / 2;
    return `${(10 + r * Math.cos(a)).toFixed(2)} ${(10.8 + r * Math.sin(a)).toFixed(2)}`;
  }).join(" L");
  // Radiation trefoil: three 60° blades around a hub, one pointing down.
  const TREFOIL = [-150, -30, 90].map(deg => {
    const pt = (r, a) => `${(10 + r * Math.cos(a * Math.PI / 180)).toFixed(2)} ${(10 + r * Math.sin(a * Math.PI / 180)).toFixed(2)}`;
    return `M${pt(3.1, deg - 30)} L${pt(9.6, deg - 30)} A9.6 9.6 0 0 1 ${pt(9.6, deg + 30)} L${pt(3.1, deg + 30)} A3.1 3.1 0 0 0 ${pt(3.1, deg - 30)} Z`;
  }).join(" ") + " M8.1 10 a1.9 1.9 0 1 0 3.8 0 a1.9 1.9 0 1 0 -3.8 0 Z";
  const PLANT_TYPES = {
    nuclear: { label: "Nuclear", d: TREFOIL },
    coal: { label: "Coal", d: "M2.5 2.5 H17.5 V17.5 H2.5 Z" },
    gas: { label: "Natural gas", d: "M10 1.5 L19 18 H1 Z" },
    hydro: { label: "Hydro & pumped storage", d: "M1.5 10 a8.5 8.5 0 1 0 17 0 a8.5 8.5 0 1 0 -17 0 Z" },
    solar: { label: "Solar", d: `M${STAR} Z` },
    other: { label: "Biomass, oil & other", d: "M7 1.5 H13 V7 H18.5 V13 H13 V18.5 H7 V13 H1.5 V7 H7 Z" }
  };
  const TYPE_KEYS = Object.keys(PLANT_TYPES);
  const shapeSvg = (t, size, cls = "shape") =>
    `<svg class="${cls} t-${t}" viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true"><path d="${PLANT_TYPES[t].d}"/></svg>`;
  const fmtMW = mw => mw >= 1000 ? `${(mw / 1000).toFixed(1)} GW` : `${mw.toLocaleString("en-US", { maximumFractionDigits: mw < 10 ? 1 : 0 })} MW`;
  const plantSize = mw => Math.round(Math.min(34, 10 + Math.sqrt(mw) * 0.4));
  // Capacity online in a year, by fuel index: a generator counts from its operating year until its retirement year.
  const plantMix = (g, year) => {
    const mix = [0, 0, 0, 0, 0, 0];
    for (const [y0, y1, mw, t] of g) if (y0 <= year && (!y1 || year < y1)) mix[t] += mw;
    return mix;
  };

  function plantPopup(pl) {
    const gy = gridYear(), p = pl.p, mix = plantMix(p.g, gy);
    const now = mix.map((mw, i) => mw && `${PLANT_TYPES[TYPE_KEYS[i]].label} ${fmtMW(mw)}`).filter(Boolean).join(", ");
    const firstYear = Math.min(...p.g.map(g => g[0]));
    const retired = p.g.filter(g => g[1] && g[1] <= gy);
    const rows = [
      `In ${gy}${gy < tYear() ? " (latest EIA data)" : ""}: ${now || "not yet online"}`,
      `First unit online: ${firstYear}`,
      retired.length && `Units retired by ${gy}: ${retired.length} (last in ${Math.max(...retired.map(g => g[1]))})`,
      `Operator: ${esc(p.u)}`,
      esc(p.loc),
      p.out && "TVA-owned, just outside the service area",
      p.em && `2025 emissions (EPA): SO₂ ${p.em[0].toLocaleString("en-US")} t · NOx ${p.em[1].toLocaleString("en-US")} t · CO₂ ${(p.em[2] / 1e6).toFixed(2)} Mt`
    ].filter(Boolean).map(r => `<span>${r}</span>`).join("");
    return `<div class="state-pop"><strong class="pop-title">${shapeSvg(pl.t || "other", 13)}${esc(p.n)}</strong>${rows}${prov(DATASET.plants)}${p.em ? prov(DATASET.emissions) : ""}</div>`;
  }

  const plantGroups = Object.fromEntries(TYPE_KEYS.map(t => [t, L.layerGroup()]));
  const plantsLayer = L.layerGroup(Object.values(plantGroups), { attribution: "Power plants: EIA-860" });
  const togglePlants = document.getElementById("toggle-plants");
  const plantsGroup = document.getElementById("plants-group");
  const plants = [];
  fetch(dataUrl("tva-plants-timeline.geojson"))
    .then(r => r.json())
    .then(data => {
      T.plantLatest = data.properties.latest;
      data.features.forEach(f => {
        const pl = { p: f.properties, t: null, size: 0, mw: 0 };
        pl.marker = L.marker([f.geometry.coordinates[1], f.geometry.coordinates[0]], { title: "", alt: f.properties.n })
          .bindTooltip(() => `${esc(pl.p.n)} · ${fmtMW(pl.mw)}`, { direction: "top", className: "plant-tip" })
          .bindPopup(() => plantPopup(pl), { autoPanPaddingTopLeft: panelPadding() });
        // divIcons get no accessible name from `alt`; name each plant for screen readers
        const nameIcon = () => pl.marker.getElement()?.setAttribute("aria-label", `${pl.p.n}, power plant`);
        pl.marker.on("add", nameIcon);
        pl.nameIcon = nameIcon;
        plants.push(pl);
      });
      document.getElementById("plant-types").innerHTML = TYPE_KEYS.map(t => `
        <li><label><input type="checkbox" data-type="${t}" checked>${shapeSvg(t, 14)}${PLANT_TYPES[t].label}
          <span class="num" data-num="${t}"></span></label></li>`).join("");
      document.querySelectorAll("#plant-types input").forEach(box => box.addEventListener("change", () => {
        const g = plantGroups[box.dataset.type];
        box.checked ? plantsLayer.addLayer(g) : plantsLayer.removeLayer(g);
      }));
      if (togglePlants.checked) plantsLayer.addTo(map);
      updatePlants();
      renderStats();
      syncSat();
    })
    .catch(err => console.warn("Power plants unavailable:", err));
  togglePlants.addEventListener("change", () => {
    plantsGroup.classList.toggle("off", !togglePlants.checked);
    togglePlants.checked ? plantsLayer.addTo(map) : map.removeLayer(plantsLayer);
  });

  // Each plant shows as its largest fuel that year, sized by everything it has online.
  let yearTotals = { mw: 0, n: 0 };
  function updatePlants() {
    const stats = Object.fromEntries(TYPE_KEYS.map(t => [t, { n: 0, mw: 0 }]));
    yearTotals = { mw: 0, n: 0 };
    const gy = gridYear();
    plants.forEach(pl => {
      const mix = plantMix(pl.p.g, gy);
      const total = mix.reduce((a, b) => a + b, 0);
      if (!total) {
        if (pl.t) plantGroups[pl.t].removeLayer(pl.marker);
        pl.t = null;
        return;
      }
      const t = TYPE_KEYS[mix.indexOf(Math.max(...mix))];
      const size = plantSize(total);
      mix.forEach((mw, i) => { stats[TYPE_KEYS[i]].mw += mw; });
      stats[t].n += 1;
      yearTotals.mw += total;
      yearTotals.n += 1;
      pl.mw = total;
      if (t !== pl.t || size !== pl.size) {
        pl.marker.setIcon(L.divIcon({ className: "plant-icon", html: shapeSvg(t, size, ""), iconSize: [size, size], iconAnchor: [size / 2, size / 2] }));
        pl.nameIcon();
        pl.marker.getTooltip().options.offset = [0, -size / 2];
        if (pl.t !== t) {
          if (pl.t) plantGroups[pl.t].removeLayer(pl.marker);
          plantGroups[t].addLayer(pl.marker);
        }
        pl.t = t;
        pl.size = size;
      }
      // Smaller plants sit above larger ones; the two supercomputer pins stay on top.
      pl.marker.setZIndexOffset(-5000 - Math.round(total));
      if (pl.marker.isPopupOpen()) pl.marker.getPopup().setContent(plantPopup(pl));
    });
    TYPE_KEYS.forEach(t => {
      const el = document.querySelector(`[data-num="${t}"]`);
      if (el) el.textContent = `${stats[t].n} · ${fmtMW(stats[t].mw)}`;
    });
  }

  // ---------- Timeline bar: one date for the whole map ----------
  const playBtn = document.getElementById("tl-play");
  const rangeEl = document.getElementById("tl-range");
  const yearEl = document.getElementById("tl-year");
  const statsEl = document.getElementById("tl-stats");
  const exitBtn = document.getElementById("tl-exit");
  const bandEl = document.getElementById("tl-band");
  const PLAY_ICON = '<svg viewBox="0 0 12 12"><path d="M2 1 L11 6 L2 11 Z"/></svg>';
  const PAUSE_ICON = '<svg viewBox="0 0 12 12"><path d="M2 1 H5 V11 H2 Z M7 1 H10 V11 H7 Z"/></svg>';
  playBtn.innerHTML = PLAY_ICON;
  document.getElementById("tl-about").open = false;   // method note: opened on request
  rangeEl.max = T.months.length - 1;
  // Position of a month on the band, as a share of its width (the band is inset to match the slider's thumb travel).
  const at = i => `${(i / (T.months.length - 1) * 100).toFixed(3)}%`;
  let bandEvents = [];      // decision dates, filled in when the xAI record loads
  function buildBand() {
    const c1 = T.months.indexOf(MARKS[0].month);
    const years = [...new Set(T.months.map(m => +m.slice(0, 4)))];
    bandEl.innerHTML =
      `<div class="tl-phase tl-phase--before" style="left:0;right:calc(100% - ${at(c1)})"><span>Before xAI</span></div>` +
      `<div class="tl-phase tl-phase--after" style="left:${at(c1)};right:0"></div>` +
      MARKS.map(m => `<div class="tl-mark" style="left:${at(T.months.indexOf(m.month))}" title="${m.label}, ${m.note}"><span>${m.label}</span></div>`).join("") +
      bandEvents.map(e => `<i class="tl-tick" style="left:${at(e.i)}"></i>`).join("") +
      `<div class="tl-today" style="left:${at(T.today)}"><span>Today</span></div>` +
      `<div class="tl-cursor" id="tl-cursor"></div>`;
    document.getElementById("tl-cursor").style.left = at(T.i);
    // Year labels sit in the middle of their year.
    document.getElementById("tl-axis").innerHTML = years
      .map(y => `<span style="left:${at(T.months.indexOf(`${y}-06`) + 0.5)}">${y}</span>`).join("");
  }
  buildBand();

  function phaseText() {
    const m = tMonth(), after = MARKS.filter(k => m >= k.month);
    if (!after.length) return "Before xAI. Colossus 1 arrives in mid-2024.";
    return `After ${after.map(k => `${k.label} (${k.note})`).join(" and ")}.`;
  }
  function renderStats() {
    const bits = [`<b>${phaseText()}</b>`];
    if (T.i > T.today) bits.push("Future: only scheduled dates.");
    else if (T.i === T.today) bits.push("Press play or drag to compare with before.");
    statsEl.innerHTML = bits.join(" ");
  }
  document.getElementById("tl-note").textContent =
    "One timeline for the whole map, January 2019 to December 2026: before and after xAI arrived. " +
    "Neighborhood data follow the calendar year of the date shown. Turbine counts and legal decisions are shown through the end of the month. " +
    `Power plants: EIA-860 generators in service that year; the data end in ${T.plantLatest}. ` +
    "Transmission lines: today's network at every date, because most build years are estimates. " +
    "The combined neighborhood score is always shown for 2023, the last full year before xAI.";

  // ---------- Before xAI / Today: the one date control on the default screen ----------
  const BEFORE_MONTH = "2023-12";               // the last full year before Colossus 1 (score.js BEFORE_YEAR)
  const whenBefore = document.getElementById("when-before"), whenToday = document.getElementById("when-today");
  const whenOther = document.getElementById("when-other");
  function syncWhen() {
    const m = tMonth(), isBefore = m === BEFORE_MONTH, isToday = T.i === T.today;
    whenBefore.setAttribute("aria-pressed", String(isBefore));
    whenToday.setAttribute("aria-pressed", String(isToday));
    // A shared link can carry any month: say which, rather than pretend it is before or today.
    whenOther.hidden = isBefore || isToday;
    whenOther.textContent = isBefore || isToday ? "" : `Showing ${monthLabel(m)}`;
  }
  whenBefore.addEventListener("click", () => { stopPlaying(); setMonth(BEFORE_MONTH); });
  whenToday.addEventListener("click", () => { stopPlaying(); setMonth(T.today); });
  // The full 2019–2026 timeline: off by default, switched on under More (and kept in share links).
  const timelineToggle = document.getElementById("toggle-timeline");
  const syncTimeline = () => document.body.classList.toggle("tl-full", timelineToggle.checked);
  timelineToggle.addEventListener("change", syncTimeline);
  syncTimeline();

  // Set the map's date: a month index or "YYYY-MM". Everything that depends on time follows.
  function setMonth(x) {
    const i = typeof x === "string" ? T.months.indexOf(x) : x;
    if (!Number.isInteger(i) || i < 0) return;
    T.i = Math.min(T.months.length - 1, i);
    rangeEl.value = T.i;
    rangeEl.setAttribute("aria-valuetext", monthLabel(tMonth()));
    yearEl.textContent = monthLabel(tMonth());
    const cur = document.getElementById("tl-cursor");
    if (cur) cur.style.left = at(T.i);
    exitBtn.hidden = T.i === T.today;
    syncWhen();
    updatePlants();
    syncXai();
    scheduleSatRedraw();
    renderXr();
    renderStats();
    if (typeof SCORE !== "undefined") SCORE.setYear(tYear());
    document.dispatchEvent(new CustomEvent("time:change"));
  }

  // Scrubbing is throttled to one update per frame.
  let pendingMonth = null;
  function scrubTo(i) {
    stopPlaying();
    if (pendingMonth === null) requestAnimationFrame(() => { setMonth(pendingMonth); pendingMonth = null; });
    pendingMonth = Math.max(0, Math.min(T.months.length - 1, i));
  }
  rangeEl.addEventListener("input", () => scrubTo(+rangeEl.value));
  const monthAt = e => {
    const r = bandEl.getBoundingClientRect();
    return Math.round((e.clientX - r.left) / r.width * (T.months.length - 1));
  };
  bandEl.addEventListener("pointerdown", e => {
    bandEl.setPointerCapture(e.pointerId);
    scrubTo(monthAt(e));
  });
  bandEl.addEventListener("pointermove", e => { if (e.buttons) scrubTo(monthAt(e)); });

  function stopPlaying() {
    if (!T.timer) return;
    clearInterval(T.timer);
    T.timer = null;
    playBtn.innerHTML = PLAY_ICON;
    playBtn.setAttribute("aria-label", "Play the timeline");
    buildBand();
  }
  // Play runs month by month from wherever the date is to today (from Jan 2019 if already there).
  playBtn.addEventListener("click", () => {
    if (T.timer) return stopPlaying();
    if (T.i >= T.today) setMonth(0);
    playBtn.innerHTML = PAUSE_ICON;
    playBtn.setAttribute("aria-label", "Pause the timeline");
    T.timer = setInterval(() => (T.i >= T.today ? stopPlaying() : setMonth(T.i + 1)), 220);
  });
  exitBtn.addEventListener("click", () => {
    stopPlaying();
    setMonth(T.today);
  });

  // Adjustable height: drag the grip on the top edge (or arrow keys on it). Drag it all the way down, press Home,
  // or double-click to fold the timeline to one row: play, date and slider. The height is remembered in this browser.
  const grip = document.getElementById("tl-grip");
  const BAND = { min: 24, max: 160, def: 58, fold: 12, short: 50 };
  let bandH = BAND.def;
  try { const v = localStorage.getItem("map-tool-tl-band"); if (v !== null && Number.isFinite(+v)) bandH = +v; } catch (e) { /* storage blocked */ }
  function setBand(h, save = true) {
    bandH = h < BAND.fold ? 0 : Math.max(BAND.min, Math.min(BAND.max, Math.round(h)));
    timelineEl.style.setProperty("--tl-band-h", `${bandH}px`);
    timelineEl.classList.toggle("tl-folded", bandH === 0);
    timelineEl.classList.toggle("tl-short", bandH > 0 && bandH < BAND.short);
    grip.setAttribute("aria-valuenow", String(bandH));
    grip.setAttribute("aria-valuetext", bandH ? `${bandH} pixels tall` : "folded to one row");
    if (save) try { localStorage.setItem("map-tool-tl-band", String(bandH)); } catch (e) { /* storage blocked */ }
  }
  setBand(bandH, false);
  grip.addEventListener("pointerdown", e => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    grip.classList.add("dragging");
    const y0 = e.clientY, h0 = bandH;
    const move = ev => setBand(h0 + (y0 - ev.clientY), false);
    const up = () => {
      ["pointermove", "pointerup", "pointercancel"].forEach((t, k) => grip.removeEventListener(t, k ? up : move));
      grip.classList.remove("dragging");
      setBand(bandH);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });
  grip.addEventListener("keydown", e => {
    const step = { ArrowUp: 16, ArrowDown: -16, PageUp: 48, PageDown: -48 }[e.key];
    if (step) { e.preventDefault(); setBand(bandH + step); }
    else if (e.key === "Home") { e.preventDefault(); setBand(0); }
    else if (e.key === "End") { e.preventDefault(); setBand(BAND.max); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setBand(bandH ? 0 : BAND.def); }
  });
  grip.addEventListener("dblclick", () => setBand(bandH ? 0 : BAND.def));

  // Keep map controls clear of the timeline bar.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--tl-h", `${timelineEl.offsetHeight + 16}px`);
  }).observe(timelineEl);

  // ---------- xAI's off-grid gas turbines (Southaven, MS) and the Colossus 2 data center they power ----------
  const XAI_SOURCES = [
    ["https://earthjustice.org/document/naacp-sues-xai-for-clean-air-act-violations-complaint", "NAACP complaint"],
    ["https://www.scientificamerican.com/article/spacexais-colossus-data-center-is-fueling-a-massive-backlash/", "Scientific American"],
    ["https://ourtupelo.com/state-sets-dates-to-retire-temporary-xai-turbines-but-allows-some-to-go-past-original-deadline/", "Mississippi Today"]
  ].map(([url, name]) => `<a href="${url}" target="_blank" rel="noopener">${name} ↗</a>`).join(" · ");
  const XAI_SITES = [
    {
      id: "southaven", start: "2025-08", lat: 34.98203, lng: -90.04071, label: "xAI turbines", dir: "bottom",
      popup: `
        <div class="pop pop--colossus">
          <h2>xAI gas turbines</h2>
          <p class="sub">MZX Tech LLC (xAI) · 2875 Stanton Rd S, Southaven, MS · former Duke Energy plant site</p>
          <dl>
            <dt>Why</dt><dd>Power for Colossus 2, about 1.2 mi north across the Tennessee line, supplied directly rather than through the grid. MLGW and TVA could not deliver that much power on xAI's timeline</dd>
            <dt>Mobile units</dt><dd>18 by Aug 29, 2025; 27 by Jan 6, 2026; 69<!-- SOURCE NEEDED: "about 1,775 MW" (Scientific American) is not in the research package --> (about 1,775 MW) by Jul 15, 2026, per the inventory in MDEQ's Agreed Order. Use the date slider under "The xAI record" for every snapshot
              ${prov({ status: "regulator_stated", tier: "official", as_of: "2026-07-30", source_read: "full", source_name: "MDEQ Agreed Order", source_url: "https://opcgis.deq.state.ms.us/ensearchonline/get_doc.aspx?dt=order&id=1862315" })}</dd>
            <dt>State view</dt><dd>MDEQ's Jul 29, 2025 letter treated trailer-mounted turbines on site 12 months or less as "mobile sources" needing no air permit. In the Agreed Order, MDEQ and MZX Tech agree the operation has not violated Mississippi permitting requirements. The federal court has held, at the dismissal stage, that the turbines are not mobile sources; that question is not settled</dd>
            <dt>Permanent</dt><dd>41 turbines, about 1.2 GW, approved by the Mississippi Permit Board Mar 10, 2026 (issued Mar 11) with a NOx cap of 423 t/yr; SELC appealed Apr 9, 2026
              ${prov({ status: "permitted", tier: "secondary", as_of: "2026-03-10", source_read: "full", source_name: "Mississippi Free Press", source_url: "https://www.mississippifreepress.org/mississippi-permit-board-grants-xais-request-for-41-southaven-gas-turbines-to-power-memphis-data-center/" })}</dd>
            <dt>Phase-out</dt><dd>Mobile units retire Aug 18, 2026 – Jul 14, 2027 under the Agreed Order; 13 of the 14 SMT-130 units may run to Dec 31, 2026<!-- SOURCE NEEDED: "11 shut down Aug 31, 2026" is not in the research package -->; 11 shut down Aug 31, 2026</dd>
            <dt>Lawsuits</dt><dd>NAACP v. X.AI Corp. (N.D. Miss., 3:26-cv-00074), filed Apr 14, 2026. The court denied DOJ's motion to dismiss on Oct 19 and xAI's on Oct 30, 2026. No finding of liability; an injunction ruling is pending. A noise class action, Haley v. X.AI (3:26-cv-00148), was filed Jun 8, 2026
              ${prov({ status: "filed_allegation", tier: "official", as_of: "2026-10-30", source_name: "Complaint", source_read: "full", source_url: "https://storage.courtlistener.com/recap/gov.uscourts.msnd.52261/gov.uscourts.msnd.52261.1.0.pdf" })}</dd>
            <dt>Authority</dt><dd>MDEQ and the Mississippi Permit Board (air permits); federal court and EPA (Clean Air Act); DOJ intervened. MLGW and TDEC told reporters they have no authority over xAI's facility (reported; confirm)</dd>
            <dt>Nearby homes</dt><dd>MZX Tech reportedly bought three homes in the Colonial Hills area in Oct 2026. Shown at neighborhood scale only</dd>
          </dl>
          <p class="coords">34.9820° N, 90.0407° W · behind the meter, so not in EIA's plant data</p>
          ${XAI_SOURCES}
        </div>`
    },
    {
      id: "colossus2", start: "2025-01", lat: 34.99798, lng: -90.03487, label: "Colossus 2", dir: "right", dc: true,
      popup: `
        <div class="pop pop--colossus">
          <h2>Colossus 2</h2>
          <p class="sub">xAI data center · 5420 Tulane Rd, Whitehaven, Memphis, TN</p>
          <dl>
            <dt>Power</dt><dd>Mostly from xAI's own gas turbines in Southaven, MS, about 1.2 mi south. MLGW said in Jul 2025 it was not supplying power to the site</dd>
            <dt>Colossus 1</dt><dd>About 8 mi northwest on Paul R. Lowry Rd</dd>
            <dt>Authority</dt><dd>City of Memphis and Shelby County; the power comes from Mississippi, where MDEQ regulates the turbines</dd>
          </dl>
          <p class="coords">34.9980° N, 90.0349° W</p>
          ${XAI_SOURCES}
        </div>`
    }
  ];
  const xaiToggle = document.getElementById("toggle-xai");
  const xaiLayer = L.layerGroup().addTo(map);
  const xaiItems = XAI_SITES.map(site => {
    const icon = site.dc
      ? L.divIcon({ className: "site-icon", html: '<span class="pin pin--colossus"><span class="ring"></span><span class="dot"></span></span>', iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -10] })
      : L.divIcon({ className: "xai-icon", html: '<svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true"><path d="M10 1.5 L19 18 H1 Z"/></svg>', iconSize: [22, 22], iconAnchor: [11, 11] });
    const marker = L.marker([site.lat, site.lng], { icon, title: site.label, alt: site.label, zIndexOffset: 500 })
      .bindPopup(site.popup, { maxWidth: 320, minWidth: 260, autoPanPaddingTopLeft: panelPadding() })
      .bindTooltip(site.label, { permanent: true, direction: site.dir, offset: site.dir === "bottom" ? [0, 12] : [12, 0], className: "xai-label" });
    return { site, marker };
  });
  // The supply route is not public: a straight dashed line just ties the turbines to the data center they power.
  const xaiLink = L.polyline(XAI_SITES.map(s => [s.lat, s.lng]), { className: "xai-link", interactive: false });
  function syncXai() {
    const on = xaiToggle.checked;
    xaiItems.forEach(({ site, marker }) => {
      const want = on && tMonth() >= site.start;
      want ? xaiLayer.addLayer(marker) : xaiLayer.removeLayer(marker);
    });
    on && XAI_SITES.every(s => tMonth() >= s.start) ? xaiLayer.addLayer(xaiLink) : xaiLayer.removeLayer(xaiLink);
    if (markers.colossus) on && tMonth() >= MARKS[0].month ? xaiLayer.addLayer(markers.colossus) : xaiLayer.removeLayer(markers.colossus);
  }
  syncXai();
  xaiToggle.addEventListener("change", syncXai);

  // ---------- County census shading: ACS 2020–2024 5-year estimates, 2025 Gazetteer land area ----------
  let countiesLayer = null, countyVar = "", countyBreaks = [], countyData = null;
  const COUNTY_VARS = {
    dens: { full: v => `${Math.round(v).toLocaleString("en-US")} people per sq mi`, short: v => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`) },
    inc: { full: v => `$${Math.round(v).toLocaleString("en-US")} median household income`, short: v => `$${Math.round(v / 1000)}k` },
    pov: { full: v => `${v.toFixed(1)}% below the poverty line`, short: v => `${Math.round(v)}%` }
  };
  const SEQ = ["--seq1", "--seq2", "--seq3", "--seq4", "--seq5"];
  const countySelect = document.getElementById("county-var");
  const countyLegend = document.getElementById("county-legend");
  const countyClass = v => { let i = 0; while (i < countyBreaks.length && v >= countyBreaks[i]) i++; return i; };
  function countyStyle(p, hover) {
    const v = p[countyVar];
    return {
      color: hover ? palette["--text"] : palette["--surface-solid"], weight: hover ? 2 : 0.6, opacity: 1,
      fillColor: v == null ? palette["--muted"] : palette[SEQ[countyClass(v)]], fillOpacity: v == null ? 0.15 : 0.72
    };
  }
  function countyPopup(p) {
    const rows = [
      `Population: ${p.pop.toLocaleString("en-US")}`,
      p.dens != null && COUNTY_VARS.dens.full(p.dens),
      p.inc != null && COUNTY_VARS.inc.full(p.inc),
      p.pov != null && COUNTY_VARS.pov.full(p.pov),
      p.share < 0.95 && `About ${Math.round(p.share * 100)}% of the county is in the TVA area`,
      "ACS 2020–2024 5-year estimates"
    ].filter(Boolean).map(r => `<span>${r}</span>`).join("");
    return `<div class="state-pop"><strong>${esc(p.name)}</strong>${rows}${prov(DATASET.counties)}</div>`;
  }
  function applyCounties() {
    statesLayer?.eachLayer(l => l.setStyle(stateStyle(l.feature.properties.name, false)));
    if (!countyVar || !countyData) {
      if (countiesLayer) map.removeLayer(countiesLayer);
      countyLegend.hidden = true;
      return;
    }
    // Quintiles across the TVA-area counties: five classes with about the same number of counties each.
    const vals = countyData.features.map(f => f.properties[countyVar]).filter(v => v != null).sort((a, b) => a - b);
    countyBreaks = [0.2, 0.4, 0.6, 0.8].map(q => vals[Math.floor(q * vals.length)]);
    if (!countiesLayer) {
      countiesLayer = L.geoJSON(countyData, {
        renderer: canvas,
        attribution: "Counties: U.S. Census Bureau ACS 2020–2024 via Census Reporter",
        onEachFeature: (f, layer) => {
          layer.on("mouseover", () => layer.setStyle(countyStyle(f.properties, true)));
          layer.on("mouseout", () => layer.setStyle(countyStyle(f.properties, false)));
          layer.on("click", e => {
            L.popup({ autoPanPaddingTopLeft: panelPadding() }).setLatLng(e.latlng).setContent(countyPopup(f.properties)).openOn(map);
          });
        }
      });
    }
    countiesLayer.eachLayer(l => l.setStyle(countyStyle(l.feature.properties, false)));
    if (!map.hasLayer(countiesLayer)) countiesLayer.addTo(map);
    restack();
    countyLegend.innerHTML = SEQ.map(k => `<span style="background:${palette[k]}"></span>`).join("") +
      [vals[0], ...countyBreaks].map(v => `<em>${COUNTY_VARS[countyVar].short(v)}+</em>`).join("");
    countyLegend.hidden = false;
  }
  fetch(dataUrl("tva-counties.geojson"))
    .then(r => r.json())
    .then(data => { countyData = data; applyCounties(); })
    .catch(err => console.warn("County data unavailable:", err));
  countySelect.addEventListener("change", () => { countyVar = countySelect.value; applyCounties(); });

  // ---------- Air-quality monitors: EPA AirData 2025 annual summaries ----------
  const airToggle = document.getElementById("toggle-air");
  const airVarSel = document.getElementById("air-var");
  const airOpts = document.getElementById("air-opts");
  const airLayer = L.layerGroup([], { attribution: "Air monitors: U.S. EPA AirData 2025" });
  let airData = null;
  // Standards: PM2.5 annual mean 9.0 µg/m³; ozone 70 ppb. One year of data is indicative only.
  const AIR = {
    pm: { std: 9.0, text: v => v.toFixed(1) },
    o3: { std: 70, text: v => String(v) }
  };
  const airStatus = (kind, v) => (v > AIR[kind].std ? "over" : v >= 0.9 * AIR[kind].std ? "near" : "ok");
  // Monitors near Memphis and Southaven also say how far they sit from each turbine site.
  const TURBINE_SITES = [["Colossus 1 turbines", 35.05991, -90.15632], ["Southaven turbines", 34.98203, -90.04071]];
  function turbineDistances(ll) {
    return TURBINE_SITES.map(([n, lat, lng]) => [n, ll.distanceTo([lat, lng]) / 1609.344])
      .filter(([, mi]) => mi < 40).map(([n, mi]) => `${mi.toFixed(1)} mi from ${n}`).join(" · ");
  }
  function airPopup(p, ll) {
    const rows = [
      p.pm != null && `PM2.5 annual mean: ${p.pm.toFixed(1)} µg/m³ (standard 9.0)`,
      p.o3 != null && `Ozone, 4th-highest 8-hour: ${p.o3} ppb (standard 70)`,
      esc(p.county),
      turbineDistances(ll),
      "2025 only; official compliance uses 3-year averages",
      `EPA site ${esc(p.id)}`
    ].filter(Boolean).map(r => `<span>${r}</span>`).join("");
    return `<div class="state-pop"><strong>${esc(p.name)}</strong>${rows}${prov(DATASET.air)}</div>`;
  }
  function buildAir() {
    if (!airData) return;
    airLayer.clearLayers();
    const kind = airVarSel.value;
    airData.features.forEach(f => {
      const p = f.properties, v = p[kind];
      if (v == null) return;
      const st = airStatus(kind, v), ll = L.latLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
      L.marker(ll, {
        icon: L.divIcon({ className: "aq-icon", html: `<span class="aq aq--${st}">${st === "over" ? "▲ " : ""}${AIR[kind].text(v)}</span>`, iconSize: null }),
        title: "", alt: p.name, zIndexOffset: 200
      })
        .bindPopup(airPopup(p, ll), { autoPanPaddingTopLeft: panelPadding() })
        .addTo(airLayer);
    });
  }
  fetch(dataUrl("tva-air-monitors.geojson"))
    .then(r => r.json())
    .then(data => { airData = data; buildAir(); })
    .catch(err => console.warn("Air monitors unavailable:", err));
  airToggle.addEventListener("change", () => {
    airOpts.hidden = !airToggle.checked;
    airToggle.checked ? airLayer.addTo(map) : map.removeLayer(airLayer);
  });
  airVarSel.addEventListener("change", buildAir);

  // ---------- Transportation noise: U.S. DOT BTS National Transportation Noise Map 2022 (road, rail, aviation) ----------
  const noiseToggle = document.getElementById("toggle-noise");
  const noiseLayer = L.tileLayer(
    "https://tiles.arcgis.com/tiles/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Noise_2022_CONUS_aviation_rail_road/MapServer/tile/{z}/{y}/{x}",
    {
      maxNativeZoom: 12, maxZoom: 16, opacity: 0.65, zIndex: 2,
      attribution: 'Transportation noise only (road, rail, air; no turbines): <a href="https://www.bts.gov/geospatial/national-transportation-noise-map">U.S. DOT BTS National Transportation Noise Map</a> 2022, for trends, not for evaluating individual locations'
    }
  );
  noiseToggle.addEventListener("change", () => {
    document.getElementById("noise-legend").hidden = !noiseToggle.checked;
    noiseToggle.checked ? noiseLayer.addTo(map) : map.removeLayer(noiseLayer);
  });

  // ---------- Outside the TVA area: a pale veil ----------
  let outsideVeil = null;
  const veilStyle = () => ({ fillColor: "#f4f4f4", fillOpacity: 0.72 });

  // TVA power service area outline (from TVA's TVA_Power_Service_Area layer), drawn above the state shading.
  map.createPane("tva");
  map.getPane("tva").style.zIndex = 420;
  map.createPane("outside");
  map.getPane("outside").style.zIndex = 410;   // over states, counties and satellite patches; under the TVA border and markers
  map.getPane("outside").style.pointerEvents = "none";
  const tvaToggle = document.getElementById("toggle-tva");
  const tvaLayer = L.layerGroup();
  if (tvaToggle.checked) tvaLayer.addTo(map);
  tvaToggle.addEventListener("change", () => (tvaToggle.checked ? tvaLayer.addTo(map) : map.removeLayer(tvaLayer)));
  fetch(dataUrl("tva-service-area.geojson"))
    .then(r => r.json())
    .then(data => {
      // Outside the TVA zone the world recedes: a dark veil with a blurred, feathered edge.
      const parts = data.features[0].geometry.coordinates;
      const holes = parts.map(poly => poly[0].map(([x, y]) => [y, x]));
      outsideVeil = L.polygon([[[85, -179], [85, 179], [-85, 179], [-85, -179]], ...holes], {
        renderer: L.svg({ pane: "outside", padding: 1 }), interactive: false, stroke: false,
        ...veilStyle(), className: "outside-fade"
      }).addTo(tvaLayer);
      const sqmi = (Math.round(data.features[0].properties.sq_mi / 100) * 100).toLocaleString("en-US");
      const line = L.geoJSON(data, {
        pane: "tva",
        interactive: false,
        style: { className: "tva-line", fill: false, weight: 2.5 },
        attribution: 'Service area &copy; <a href="https://www.tva.com/">TVA</a>'
      }).addTo(tvaLayer);
      // A wide transparent copy of the border makes it easy to click.
      L.geoJSON(data, { pane: "tva", style: { className: "tva-hit", fill: false, weight: 14 } })
        .bindPopup(`<div class="state-pop"><strong>TVA power service area</strong><span>About ${sqmi} sq mi across 7 states. Colossus 1, Colossus 2 and the Southaven turbines are inside it.</span>` +
          `<span>Authority: the TVA board must approve any single load over 100 MW.</span>${prov(DATASET.tva)}</div>`,
          { autoPanPaddingTopLeft: panelPadding() })
        .on("mouseover", () => line.getLayers()[0].getElement().classList.add("is-hover"))
        .on("mouseout", () => line.getLayers()[0].getElement().classList.remove("is-hover"))
        .addTo(tvaLayer);
    })
    .catch(err => console.warn("TVA boundary unavailable:", err));

  SITES.forEach(s => {
    const icon = L.divIcon({
      className: "site-icon",
      html: `<span class="pin pin--${s.id}"><span class="ring"></span><span class="dot"></span></span>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -10]
    });
    const m = L.marker([s.lat, s.lng], { icon, title: s.name, alt: s.name, riseOnHover: true })
      .bindPopup(s.popup, { maxWidth: 300, minWidth: 240 })
      .bindTooltip("Colossus 1", { permanent: true, direction: "right", offset: [12, 0], className: "site-label" });
    markers[s.id] = m;
  });
  syncXai();


  // ---------- Satellite views: Esri World Imagery, fetched as one still image per site ----------
  const SAT_ATTR = "Imagery © Esri, Vantor, Earthstar Geographics";
  function satUrl(lat, lng, widthKm = 1.8) {
    const dx = widthKm / 2 / (111.32 * Math.cos(lat * Math.PI / 180)), dy = widthKm / 3 / 110.57;  // 3:2 frame
    return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?" +
      `bbox=${(lng - dx).toFixed(5)},${(lat - dy).toFixed(5)},${(lng + dx).toFixed(5)},${(lat + dy).toFixed(5)}` +
      "&bboxSR=4326&imageSR=3857&size=600,400&format=jpg&f=image";
  }
  const SAT_VIEWS = [
    { marker: markers.colossus, lat: 35.05991, lng: -90.15632, km: 1.6, title: "Colossus 1 · former Electrolux plant" },
    ...xaiItems.map(({ site, marker }) => ({ marker, lat: site.lat, lng: site.lng, km: site.dc ? 1.4 : 1.2, title: site.dc ? "Colossus 2 · Tulane Rd" : "xAI turbine yard · Southaven" }))
  ];
  const satCard = document.getElementById("sat-card");
  const satImg = satCard.querySelector("img"), satCap = satCard.querySelector("figcaption");
  function placeCard(e) {
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY, w = 300, h = satCard.offsetHeight || 240;
    satCard.style.left = `${Math.min(innerWidth - w - 12, x + 18)}px`;
    satCard.style.top = `${y - h - 18 < 8 ? y + 18 : y - h - 18}px`;
  }
  SAT_VIEWS.forEach(v => {
    const url = satUrl(v.lat, v.lng, v.km);
    new Image().src = url;  // warm the cache so the hover card appears instantly
    v.marker.on("mouseover", e => {
      satImg.src = url;
      satCap.innerHTML = `<b>${esc(v.title)}</b> · ${v.km} km across · ${SAT_ATTR}`;
      placeCard(e);
      satCard.classList.add("show");
    });
    v.marker.on("mousemove", placeCard);
    v.marker.on("mouseout popupopen", () => satCard.classList.remove("show"));
  });

  // ---------- Satellite patches: imagery bleeds through the dark map around plants, in organic, fungal-edged blobs ----------
  // Each tile is an Esri World Imagery tile, masked on a canvas by soft noisy blobs centred on generation sites.
  map.createPane("satpatch");
  map.getPane("satpatch").style.zIndex = 250;   // above the ash basemap, below states, lines and labels
  map.getPane("satpatch").style.pointerEvents = "none";
  const satToggle = document.getElementById("toggle-sat");
  // Deterministic pseudo-random numbers per site, so a blob keeps its shape across tiles and redraws.
  const rand = seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const hashStr = t => [...t].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 2147483647, 7) || 1;
  function patchSites() {
    const out = [];
    plants.forEach(pl => {
      const mw = plantMix(pl.p.g, gridYear()).reduce((a, b) => a + b, 0);
      if (mw) out.push({ ll: pl.marker.getLatLng(), km: 1.8 + Math.sqrt(mw) * 0.17, seed: hashStr(pl.p.n) });
    });
    const fixed = tMonth() >= MARKS[0].month ? [[35.05991, -90.15632, "colossus"]] : [];
    XAI_SITES.forEach(x => { if (tMonth() >= x.start) fixed.push([x.lat, x.lng, x.id]); });
    fixed.forEach(([lat, lng, id]) => out.push({ ll: L.latLng(lat, lng), km: 2.2, seed: hashStr(id) }));
    return out;
  }
  function drawBlob(ctx, cx, cy, R, seed) {
    const r = rand(seed), ph = [r() * 6.28, r() * 6.28, r() * 6.28], amp = [0.2 + r() * 0.1, 0.1 + r() * 0.08, 0.05];
    const shape = (cx0, cy0, R0) => {
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = i / 64 * Math.PI * 2;
        const k = 1 + amp[0] * Math.sin(3 * a + ph[0]) + amp[1] * Math.sin(7 * a + ph[1]) + amp[2] * Math.sin(13 * a + ph[2]);
        const x = cx0 + Math.cos(a) * R0 * k, y = cy0 + Math.sin(a) * R0 * k;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    };
    const soft = (x, y, R0) => {
      const g = ctx.createRadialGradient(x, y, R0 * 0.35, x, y, R0 * 1.25);
      g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.7, "rgba(0,0,0,0.75)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
    };
    soft(cx, cy, R); shape(cx, cy, R); ctx.fill();
    // Spores: a few small satellite islands scattered past the edge.
    const n = 3 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = R * (1.15 + r() * 0.7), rs = R * (0.08 + r() * 0.18);
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      soft(x, y, rs); shape(x, y, rs); ctx.fill();
    }
  }
  const SatPatches = L.GridLayer.extend({
    createTile(coords, done) {
      const size = this.getTileSize(), tile = document.createElement("canvas");
      tile.width = size.x; tile.height = size.y;
      const origin = coords.scaleBy(size), mPerPx = 40075016 * Math.cos(35 * Math.PI / 180) / (256 * 2 ** coords.z);
      const blobs = patchSites().map(b => {
        const pt = map.project(b.ll, coords.z).subtract(origin);
        return { x: pt.x, y: pt.y, R: Math.max(11, b.km * 1000 / mPerPx), seed: b.seed };
      }).filter(b => b.x > -b.R * 2.2 && b.y > -b.R * 2.2 && b.x < size.x + b.R * 2.2 && b.y < size.y + b.R * 2.2);
      if (!blobs.length) { setTimeout(() => done(null, tile)); return tile; }
      const img = new Image();
      img.onload = () => {
        const ctx = tile.getContext("2d");
        blobs.forEach(b => drawBlob(ctx, b.x, b.y, b.R, b.seed));
        ctx.globalCompositeOperation = "source-in";  // keep imagery only inside the blobs
        ctx.drawImage(img, 0, 0, size.x, size.y);
        done(null, tile);
      };
      img.onerror = () => done(null, tile);
      img.src = waybackTile(imageryFor(tMonth())[1], coords);   // the pictures as of the map's date
      return tile;
    }
  });
  const satLayer = new SatPatches({ pane: "satpatch", maxZoom: 16, updateWhenZooming: false,
    attribution: "Satellite: Esri, Vantor, Earthstar Geographics" });
  let satTimer = null;
  function scheduleSatRedraw() {
    if (!map.hasLayer(satLayer)) return;
    clearTimeout(satTimer);
    // Off and on again rather than redraw(), which keeps a fractional zoom in the tile requests (see syncImagery).
    satTimer = setTimeout(() => { if (map.hasLayer(satLayer)) { map.removeLayer(satLayer); satLayer.addTo(map); } }, T.timer ? 700 : 250);
  }
  const syncSat = () => (satToggle.checked && !satMapToggle.checked ? satLayer.addTo(map) : map.removeLayer(satLayer));
  satToggle.addEventListener("change", syncSat);

  // ---------- Records: reader-contributed testimony, observations and corrections ----------
  // Stored in this browser (localStorage). Export produces GeoJSON-like JSON for sharing or import elsewhere.
  const REC_KEY = "counter-map-records";
  const recLayer = L.layerGroup().addTo(map);
  const recList = document.getElementById("rec-list"), recAdd = document.getElementById("rec-add");
  const recBanner = document.getElementById("rec-banner"), recExport = document.getElementById("rec-export");
  const REC_TYPES = { testimony: "Testimony", observation: "Observation", correction: "Correction", memory: "Family memory" };
  let records = [];
  try { records = JSON.parse(localStorage.getItem(REC_KEY) || "[]"); } catch (e) { records = []; }
  const saveRecords = () => { try { localStorage.setItem(REC_KEY, JSON.stringify(records)); } catch (e) { /* storage blocked: records last for this visit */ } };
  const recIcon = r => L.divIcon({ className: "rec-icon", html: `<span>${r.type === "testimony" || r.type === "memory" ? "❝" : "＋"}</span>`, iconSize: [20, 20], iconAnchor: [10, 10] });
  // How the person knows: this sets the record's status when exported (seen or measured = observed; otherwise reported).
  const REC_HOW = { seen: "I saw or heard it myself", measured: "I measured it with a device", document: "From a document or news report", account: "Family or community account" };
  const recPopup = r => `<div class="rec-pop"><p class="t-kicker">${esc(REC_TYPES[r.type] || "Record")}${r.year ? " · " + esc(r.year) : ""} · private note, this browser only</p>
      <blockquote><b>${esc(r.title)}</b>${r.text ? "<br>" + esc(r.text) : ""}</blockquote>
      ${r.how ? `<p>${esc(REC_HOW[r.how] || r.how)}${r.device ? " · " + esc(r.device) : ""}</p>` : ""}
      <p>${r.name ? esc(r.name) + (r.shareName ? "" : " (not exported)") + " · " : ""}added ${esc(r.added.slice(0, 10))}</p>
      ${r.link ? `<p><a href="${esc(r.link)}" target="_blank" rel="noopener nofollow">source ↗</a></p>` : ""}
      <button type="button" data-del="${r.id}">Delete this record</button></div>`;
  function renderRecords() {
    recLayer.clearLayers();
    recList.innerHTML = "";
    records.forEach(r => {
      const m = L.marker([r.lat, r.lng], { icon: recIcon(r), title: r.title, zIndexOffset: 800 }).bindPopup(() => recPopup(r), { autoPanPaddingTopLeft: panelPadding() }).addTo(recLayer);
      const li = document.createElement("li");
      li.innerHTML = `<i></i><b>${esc(r.title)}</b><span>${esc(REC_TYPES[r.type] || "Record")}${r.year ? " · " + esc(r.year) : ""}</span>`;
      li.addEventListener("click", () => { autoFit = false; map.flyTo([r.lat, r.lng], Math.max(map.getZoom(), 11), { duration: 1.2 }); map.once("moveend", () => m.openPopup()); });
      recList.appendChild(li);
    });
    recExport.hidden = !records.length;
  }
  map.on("popupopen", e => {
    const btn = e.popup.getElement()?.querySelector("[data-del]");
    if (btn) btn.addEventListener("click", () => {
      records = records.filter(r => r.id !== btn.dataset.del); saveRecords(); map.closePopup(); renderRecords();
    });
  });
  // Placing: the next click on the map drops the record there (captured before any layer sees it).
  function setPlacing(on) {
    document.body.classList.toggle("placing", on);
    recBanner.hidden = !on;
    recAdd.setAttribute("aria-pressed", String(on));
    document.dispatchEvent(new CustomEvent("record:placing", { detail: { on } }));   // the guided tour listens
  }
  recAdd.addEventListener("click", () => setPlacing(!document.body.classList.contains("placing")));
  addEventListener("keydown", e => { if (e.key === "Escape") setPlacing(false); });
  map.getContainer().addEventListener("click", e => {
    if (!document.body.classList.contains("placing")) return;
    e.stopPropagation(); e.preventDefault();
    setPlacing(false);
    openRecordForm(map.mouseEventToLatLng(e));
  }, true);
  function openRecordForm(ll) {
    const form = L.DomUtil.create("form", "rec-form");
    form.innerHTML = `<b class="rec-form-title">New private note</b>
      <label>Type<select name="type">${Object.entries(REC_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label>Title<input name="title" required maxlength="90" placeholder="What happened here?"></label>
      <label>Account<textarea name="text" maxlength="1200" placeholder="In your words, or a source's"></textarea></label>
      <div class="rec-row"><label>Year<input name="year" inputmode="numeric" maxlength="4" placeholder="1943"></label>
      <label>Date observed<input name="observed" type="date"></label></div>
      <label>How do you know?<select name="how">${Object.entries(REC_HOW).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label>Device and method (if measured)<input name="device" maxlength="120" placeholder="e.g. phone sound app, indoors, 10 min"></label>
      <label>Source link (optional)<input name="link" type="url" maxlength="300" placeholder="https://"></label>
      <label>Name (optional)<input name="name" maxlength="60"></label>
      <label class="rec-check"><input type="checkbox" name="shareName">Include my name when I export. Left unticked, exports are anonymous.</label>
      <div class="rec-actions"><button type="submit">Save note</button><button type="button" class="ghost" data-cancel>Cancel</button></div>`;
    L.DomEvent.disableClickPropagation(form);
    // The form is taller than the map above the timeline on most screens: scroll it inside the popup
    // (Save and Cancel stay pinned at its foot) so Save is never hidden behind the timeline.
    const tlH = timelineEl.offsetHeight;
    const pop = L.popup({ minWidth: 260, maxHeight: Math.max(220, map.getSize().y - tlH - 90), autoPanPaddingTopLeft: panelPadding(),
      autoPanPaddingBottomRight: L.point(24, tlH + 24), closeOnClick: false }).setLatLng(ll).setContent(form).openOn(map);
    form.querySelector("[name=title]").focus();
    form.querySelector("[data-cancel]").addEventListener("click", () => map.closePopup(pop));
    form.addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(form);
      const link = String(f.get("link") || "").trim();
      records.push({
        id: Math.random().toString(36).slice(2, 10), lat: +ll.lat.toFixed(5), lng: +ll.lng.toFixed(5),
        type: f.get("type"), title: String(f.get("title")).trim(), text: String(f.get("text") || "").trim(),
        year: String(f.get("year") || "").trim(), name: String(f.get("name") || "").trim(), shareName: f.get("shareName") === "on",
        observed: String(f.get("observed") || ""), how: String(f.get("how") || ""), device: String(f.get("device") || "").trim(),
        link: /^https?:\/\//.test(link) ? link : "", added: new Date().toISOString()
      });
      saveRecords(); map.closePopup(pop); renderRecords();
      document.dispatchEvent(new CustomEvent("record:add"));
    });
  }
  // Exports follow the research package's record schema, so a note keeps its provenance wherever it goes.
  const exportRow = r => ({
    id: r.id, layer: "community", type: REC_TYPES[r.type] || r.type, title: r.title, summary: r.text,
    status: r.how === "seen" || r.how === "measured" ? "observed" : "reported", tier: "self_reported",
    as_of: r.observed || r.year || r.added.slice(0, 10), verified_on: null, source_url: r.link || "", source_read: null,
    how_known: REC_HOW[r.how] || "", device_method: r.device || "", submitted_by: r.shareName ? r.name : "",
    consent: r.shareName && r.name ? "name shared by submitter" : "anonymous", added: r.added,
    geometry_precision: "point", privacy: "public", lat: r.lat, lng: r.lng
  });
  function download(text, type, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  recExport.addEventListener("click", e => {
    const kind = e.target.closest("[data-export]")?.dataset.export;
    if (!kind) return;
    const rows = records.map(exportRow);
    if (kind === "geojson") {
      const fc = { type: "FeatureCollection", properties: { note: "Self-reported notes exported from the Counter Map. Not verified; not calibrated measurements." },
        features: rows.map(({ lat, lng, ...p }) => ({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: [lng, lat] } })) };
      download(JSON.stringify(fc, null, 2), "application/geo+json", "counter-map-notes.geojson");
    } else {
      const cols = Object.keys(exportRow({ added: "", id: "" }));
      const cell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      download([cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\n"), "text/csv", "counter-map-notes.csv");
    }
  });
  renderRecords();

  // ---------- The xAI record: turbine counts and decisions through the end of the timeline's month ----------
  const XR_SITES = {
    colossus1: { ll: [35.05991, -90.15632], name: "Colossus 1, Memphis" },
    southaven: { ll: [34.98203, -90.04071], name: "Southaven turbines" },
    colossus2: { ll: [34.99798, -90.03487], name: "Colossus 2, Whitehaven" }
  };
  const XR_JURIS = { tva: "TVA", ms: "Mississippi", tn: "Tennessee / Shelby County", federal: "Federal (EPA, DOJ, court)" };
  const xr = { counts: [], milestones: [], events: [], juris: new Set(Object.keys(XR_JURIS)) };
  const xrDate = document.getElementById("xr-date"), xrReadout = document.getElementById("xr-readout");
  const xrList = document.getElementById("xr-list");
  const toggleCounts = document.getElementById("toggle-counts"), toggleDecisions = document.getElementById("toggle-decisions");
  const xrEnd = () => `${tMonth()}-31`;
  const dateKey = d => (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-28` : d);
  const xrLabel = () => monthLabel(tMonth());
  const countsLayer = L.layerGroup().addTo(map), decisionsLayer = L.layerGroup().addTo(map);
  const countRow = c => `<li><b>${c.count}</b> · ${esc(c.label)}${prov({ ...c, as_of: c.date })}</li>`;
  // Latest count of each kind at a site, as of the slider date. Inventory = units added by a snapshot date.
  function countsAt(site) {
    const upto = xr.counts.filter(c => c.site === site && dateKey(c.date) <= xrEnd());
    const last = kind => upto.filter(c => c.kind === kind).at(-1);
    return { upto, inventory: last("inventory"), permit: last("permit"), report: last("report") };
  }
  function renderCounts() {
    countsLayer.clearLayers();
    if (!toggleCounts.checked) return;
    ["colossus1", "southaven"].forEach(site => {
      const { upto, inventory, report } = countsAt(site);
      // Southaven: the regulator's inventory leads. Colossus 1 has no inventory, so its latest record (the permit, from Jul 2025) leads.
      const head = site === "southaven" ? inventory || report : upto.at(-1);
      if (!head) return;
      const alleged = head.status === "alleged";
      const label = `${head.count}${alleged ? "*" : ""}`;
      L.marker(XR_SITES[site].ll, {
        icon: L.divIcon({ className: "count-icon", html: `<span class="${alleged ? "alleged" : ""}">${label}</span>`, iconSize: null, iconAnchor: [-14, 26] }),
        title: `${head.count} turbines`, zIndexOffset: 900
      }).bindPopup(() => sitePopup(site), SITE_POP).addTo(countsLayer);
    });
  }
  function renderReadout() {
    const s = countsAt("southaven"), c = countsAt("colossus1");
    const line = (name, r) => r ? `${name}: <b>${r.count}</b> <span>${esc(STATUS_LABEL[r.status] || r.status)} · ${esc(fmtDate(r.date))}</span>` : "";
    const next = xr.milestones.find(m => dateKey(m.date) > xrEnd());
    xrReadout.innerHTML = [
      line("Southaven mobile turbines (inventory)", s.inventory),
      xrEnd() >= dateKey(xr.milestones[0]?.date || "9999") && s.inventory && `<span>Units added to date. Retirements began ${esc(fmtDate(xr.milestones[0].date))}; how many are still running is not yet transcribed from the order.</span>`,
      s.permit && line("Southaven permanent turbines permitted", s.permit),
      c.upto.length && line(c.upto.at(-1).kind === "permit" ? "Colossus 1 turbines permitted" : "Colossus 1 turbines on site", c.upto.at(-1)),
      next && `<span>Next: ${esc(fmtDate(next.date))}, ${esc(next.label)}</span>`
    ].filter(Boolean).join("<br>") || "<span>No turbines on record yet at this date.</span>";
  }
  // Kind of legal event: matches tools/build_core_inputs.py (legal_weight).
  const legalKind = e => (/\b(moved for|denied|granted|motion for)\b.{0,40}\binjunction/i.test(e.title) ? "inj"
    : /court|notice|appeal/i.test(e.type) ? "case" : "permit");
  const eventsShown = () => xr.events.filter(e => xr.juris.has(e.jurisdiction) && dateKey(e.date) <= xrEnd());
  // A list row is the date, the kind and what happened (two lines at most); a click opens the whole record.
  const eventHtml = e => `<li data-ev="${e.id}" tabindex="0" role="button" aria-haspopup="dialog"><time>${esc(fmtDate(e.date))} · ${esc(e.type)}</time>
    <span class="xr-what">${esc(e.title)}</span></li>`;
  // What kind of record it is, in plain words. An allegation is never shown as a finding.
  const STATUS_PLAIN = {
    alleged: "A claim by one side. It isn't proven until a court decides.",
    filed_allegation: "A claim by one side. It isn't proven until a court decides.",
    applied: "An application. It hadn't been decided at this point.",
    permitted: "An official permit.", approved: "An official approval.", ruled: "A court's decision.",
    regulator_stated: "What the regulator says in its own order.",
    reported: "Reported in the news, not yet confirmed by an official record.",
    documented: "On the official record."
  };
  const XR_PLACE = { colossus1: "Colossus 1, Memphis", southaven: "Southaven turbines", colossus2: "Colossus 2, Whitehaven" };
  function openEvent(ev) {
    const TIER_PLAIN = { official: "official record", community: "from the community", self_reported: "self-reported", secondary: "news or advocacy group", derived: "worked out from official data" };
    const tier = String(ev.tier || "").split("+").map(t => TIER_PLAIN[t.trim()]).filter(Boolean).join(", ");
    infoDialog(`<h3 id="info-title">${esc(ev.type)}</h3>
      <p class="zp-sub">${esc(fmtDate(ev.date))}${ev.site ? ` · ${esc(XR_PLACE[ev.site] || "")}` : ""}</p>
      <p><b>Who.</b> ${esc(ev.actor)}</p>
      <p><b>What happened.</b> ${esc(ev.title)}</p>
      ${STATUS_PLAIN[ev.status] ? `<p><b>What kind of record.</b> ${esc(STATUS_PLAIN[ev.status])}</p>` : ""}
      ${ev.source_url ? `<p><a href="${esc(ev.source_url)}" target="_blank" rel="noopener">Read the source ↗</a>${tier ? ` <span class="zp-tier">(${esc(tier)})</span>` : ""}</p>` : ""}
      ${ev.note ? `<p class="zp-src">About the source: ${esc(ev.note)}</p>` : ""}
      ${ev.site ? `<p class="zp-act"><button class="btn" type="button" data-ev-map="${esc(ev.id)}">Show it on the map</button></p>` : ""}`);
  }
  function showEventOnMap(ev) {
    const m = decisionsLayer.getLayers().find(l => l.site === ev.site);
    autoFit = false;
    map.flyTo(XR_SITES[ev.site].ll, Math.max(map.getZoom(), 12), { duration: 1.2 });
    map.once("moveend", () => m?.openPopup());
  }
  function renderDecisions() {
    decisionsLayer.clearLayers();
    const shown = toggleDecisions.checked ? eventsShown() : [];
    xrList.innerHTML = shown.slice().reverse().map(eventHtml).join("") || (toggleDecisions.checked ? "<li>No decisions on record by this date for the selected jurisdictions.</li>" : "");
    Object.entries(XR_SITES).forEach(([site, s]) => {
      const evs = shown.filter(e => e.site === site);
      if (!evs.length) return;
      // Icons by kind, so it's visible where cases (and injunctions) concentrate. Same classes as the legal score input.
      const kinds = { inj: 0, case: 0, permit: 0 };
      evs.forEach(e => { kinds[legalKind(e)]++; });
      const html = Object.entries(kinds).filter(([, n]) => n).map(([k, n]) => `<span class="lgi lgi--${k}">${{ inj: "!", case: "§", permit: "P" }[k]}<b>${n}</b></span>`).join("");
      L.marker(s.ll, {
        icon: L.divIcon({ className: "dec-icon lg-cluster", html, iconSize: null, iconAnchor: [-14, -6] }),
        title: `${evs.length} decisions`, zIndexOffset: 850
      }).bindPopup(() => sitePopup(site), SITE_POP)
        .addTo(decisionsLayer);
      decisionsLayer.getLayers().at(-1).site = site;
    });
  }
  // Any decision row (the list under Permits and lawsuits, or a site's card) opens that record.
  const evOf = el => xr.events.find(x => x.id === el?.dataset.ev);
  document.addEventListener("click", e => {
    const mapBtn = e.target.closest("[data-ev-map]");
    if (mapBtn) { infoDialog.close(); window.panelUI?.showMap(); return showEventOnMap(evOf({ dataset: { ev: mapBtn.dataset.evMap } })); }
    const row = e.target.closest("li[data-ev]");
    if (!row || e.target.closest("a")) return;
    const ev = evOf(row);
    if (ev) openEvent(ev);
  });
  document.addEventListener("keydown", e => {
    const row = e.target.closest?.("li[data-ev]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); const ev = evOf(row); if (ev) openEvent(ev); }
  });
  document.getElementById("xr-juris").innerHTML = Object.entries(XR_JURIS)
    .map(([k, v]) => `<li><label><input type="checkbox" data-juris="${k}" checked>${v}</label></li>`).join("");
  document.getElementById("xr-juris").addEventListener("change", e => {
    const k = e.target.dataset.juris;
    e.target.checked ? xr.juris.add(k) : xr.juris.delete(k);
    renderDecisions();
  });
  // ---------- One card per site: a picture, the turbine numbers, and the records folded away ----------
  // Every marker at a site (its pin, its turbine count, its filings) opens this card, built when it opens,
  // so it follows the map's date. Records start folded; `open` can unfold one ("counts", "filings", "about").
  // Sized to fit a phone: the content plus the popup's own padding stays inside the screen and above the sheet.
  const SITE_POP = { maxWidth: Math.min(340, innerWidth - 84), minWidth: Math.min(260, innerWidth - 84), className: "site-popup",
    maxHeight: Math.min(540, innerHeight - (phone.matches ? 340 : 140)),
    autoPanPaddingTopLeft: panelPadding(), autoPanPaddingBottomRight: L.point(16, 16) };
  const SAYS = { alleged: "in a court filing", observed: "seen in aerial photos", regulator_stated: "state count", reported: "reported", permitted: "permitted" };
  const SITE_CARD = {
    colossus1: { name: "Colossus 1", sat: [35.05991, -90.15632, 1.6], about: SITES[0].popup },
    southaven: { name: "xAI gas turbines, Southaven", sat: [34.98203, -90.04071, 1.2], about: XAI_SITES[0].popup },
    colossus2: { name: "Colossus 2", sat: [34.99798, -90.03487, 1.4], about: XAI_SITES[1].popup }
  };
  // The old popups' facts (the dl and the source links) become the "About this site" section.
  Object.values(SITE_CARD).forEach(c => {
    const t = document.createElement("div");
    t.innerHTML = c.about;
    c.sub = t.querySelector(".sub")?.textContent || "";
    c.about = (t.querySelector("dl")?.outerHTML || "") + `<p class="sp-links">${[...t.querySelectorAll(".pop > a")].map(a => a.outerHTML).join(" · ")}</p>`;
  });
  const stat = (n, text) => `<div><b>${esc(String(n))}</b><span>${esc(text)}</span></div>`;
  function siteStats(site) {
    const when = r => fmtDate(String(r.date).slice(0, 7));
    if (site === "southaven") {
      const { inventory, report, permit } = countsAt("southaven"), head = inventory || report;
      const retire = xr.milestones.find(m => /retire/i.test(m.label) && dateKey(m.date) <= xrEnd());
      return { html: [head && stat(head.count, `brought in by ${when(head)} (${head.kind === "inventory" ? "state count" : SAYS[head.status] || "on record"})`),
        permit && stat(permit.count, `permanent, permitted ${when(permit)}`)].filter(Boolean).join(""),
        note: retire ? `Retirements began ${fmtDate(retire.date.slice(0, 7))}.` : "" };
    }
    if (site === "colossus1") {
      const { upto, permit } = countsAt("colossus1");
      // The highest count; on a tie, the best-supported record (photos over a filing), as in insights.js.
      const RANK = { observed: 4, regulator_stated: 3, permitted: 2, reported: 1, alleged: 0 };
      const peak = upto.filter(c => c.kind !== "permit").reduce((b, c) => (!b || c.count > b.count || (c.count === b.count && RANK[c.status] > RANK[b.status]) ? c : b), null);
      return { html: [peak && stat(peak.count, `on site at most, ${when(peak)} (${SAYS[peak.status] || "on record"})`),
        permit && stat(permit.count, `permitted, ${when(permit)}`)].filter(Boolean).join("") };
    }
    const sv = countsAt("southaven"), head = sv.inventory || sv.report;
    return { html: head ? stat(head.count, "turbines in Southaven power it, 1.2 mi south") : "" };
  }
  function sitePopup(site, open = "") {
    const c = SITE_CARD[site], [lat, lng, km] = c.sat;
    const counts = xr.counts.filter(r => r.site === site && dateKey(r.date) <= xrEnd()).slice().reverse();
    const evs = eventsShown().filter(e => e.site === site).slice().reverse();
    const fold = (id, title, n, body) => `<details class="sp-more"${open === id ? " open" : ""}><summary>${title}${n != null ? ` <span>${n}</span>` : ""}</summary>${body}</details>`;
    const stats = siteStats(site);
    return `<div class="pop site-pop">
      <img class="sat" src="${satUrl(lat, lng, km)}" alt="Satellite view of ${esc(c.name)}" loading="lazy">
      <h2>${esc(c.name)}</h2><p class="sub">${esc(c.sub)}</p>
      ${stats.html ? `<div class="sp-stats">${stats.html}</div>` : ""}${stats.note ? `<p class="sp-note">${esc(stats.note)}</p>` : ""}
      ${counts.length ? fold("counts", "Turbine records", counts.length, `<ol class="xr-list">${counts.map(countRow).join("")}</ol>`) : ""}
      ${evs.length ? fold("filings", "Permits and court filings", evs.length, `<p class="sub">Filings are allegations, not findings.</p><ol class="xr-list">${evs.map(eventHtml).join("")}</ol>`) : ""}
      ${fold("about", "About this site and sources", null, c.about + `<p class="sub">Satellite image: ${SAT_ATTR}.</p>`)}
    </div>`;
  }
  markers.colossus.unbindPopup().bindPopup(() => sitePopup("colossus1"), SITE_POP);
  xaiItems.forEach(({ site, marker }) => marker.unbindPopup().bindPopup(() => sitePopup(site.id), SITE_POP));

  function renderXr() {
    xrDate.textContent = xrLabel();
    renderCounts();
    renderReadout();
    renderDecisions();
  }
  toggleCounts.addEventListener("change", renderCounts);
  toggleDecisions.addEventListener("change", () => {
    document.getElementById("xr-juris").hidden = !toggleDecisions.checked;
    renderDecisions();
  });
  document.getElementById("xr-juris").hidden = !toggleDecisions.checked;
  Promise.all([fetch(dataUrl("data/turbines.json")).then(r => r.json()), fetch(dataUrl("data/decisions.json")).then(r => r.json())])
    .then(([t, d]) => {
      xr.counts = t.counts.slice().sort((a, b) => dateKey(a.date).localeCompare(dateKey(b.date)));
      xr.milestones = t.properties.milestones;
      xr.events = d.events.slice().sort((a, b) => dateKey(a.date).localeCompare(dateKey(b.date)));
      bandEvents = xr.events.map(e => ({ i: T.months.indexOf(e.date.slice(0, 7)) })).filter(e => e.i >= 0);
      buildBand();
      renderXr();
      xr.ready = true;
      document.dispatchEvent(new CustomEvent("xr:ready"));
    })
    .catch(err => console.warn("xAI record unavailable:", err));
  // Open on today's date. Everything the timeline drives is declared by now.
  setMonth(T.today);

  // Colossus 3: planned site described in the NAACP complaint (alleged), geocoded from its address.
  const c3Toggle = document.getElementById("toggle-c3");
  let c3Layer = null;
  c3Toggle.addEventListener("change", () => {
    if (!c3Toggle.checked) return c3Layer && map.removeLayer(c3Layer);
    if (c3Layer) return c3Layer.addTo(map);
    fetch(dataUrl("data/sites.json")).then(r => r.json()).then(sites => {
      const s = sites.find(x => x.site_id === "colossus3");
      if (!s?.lat) throw new Error("no coordinates");
      c3Layer = L.marker([s.lat, s.lng], { icon: L.divIcon({ className: "c3-icon", html: "<span></span>", iconSize: [14, 14] }), title: "Colossus 3 (planned)" })
        .bindTooltip("Colossus 3 (planned)", { permanent: true, direction: "right", offset: [10, 0], className: "xai-label" })
        .bindPopup(`<div class="pop pop--colossus"><h2>Colossus 3 (planned)</h2><p class="sub">xAI affiliate · 2400 Stateline Rd W, Southaven, MS</p>
          <dl><dt>Site</dt><dd>Described in the NAACP complaint as about 0.8 mi from the turbine plant</dd>
          <dt>Location</dt><dd>Geocoded from the street address (${esc(s.method || "Census geocoder")}); verify against county records</dd></dl>
          ${prov({ status: "alleged", tier: "official", as_of: "2026-04-14", source_read: "full", source_name: "NAACP complaint", source_url: "https://storage.courtlistener.com/recap/gov.uscourts.msnd.52261/gov.uscourts.msnd.52261.1.0.pdf" })}</div>`,
          { maxWidth: 320, autoPanPaddingTopLeft: panelPadding() })
        .addTo(map);
    }).catch(err => { console.warn("Colossus 3 unavailable:", err); c3Toggle.checked = false; c3Toggle.disabled = true; });
  });

  // ---------- Who has authority: city and county lines around the xAI sites ----------
  const AUTHORITY = {
    "Shelby County": "Shelby County Health Department issues air permits here (Colossus 1); appeals go to the Memphis and Shelby County Air Pollution Control Board.",
    "Memphis": "MLGW is the city utility. MLGW and TDEC told reporters they have no authority over xAI's facility (reported, excerpt-level; confirm). Power above 100 MW needs a TVA board vote.",
    "DeSoto County": "MDEQ and the Mississippi Permit Board issue air permits here (Southaven turbines). Clean Air Act claims are in the U.S. District Court for the Northern District of Mississippi.",
    "Southaven": "Home purchases by MZX Tech were reported in the Colonial Hills area in Oct 2026. Recorded deeds are with the DeSoto County Chancery Clerk."
  };
  const jurisToggle = document.getElementById("toggle-juris");
  let jurisLayer = null;
  jurisToggle.addEventListener("change", () => {
    if (!jurisToggle.checked) return jurisLayer && map.removeLayer(jurisLayer);
    if (jurisLayer) return jurisLayer.addTo(map);
    fetch(dataUrl("data/places.geojson")).then(r => r.json()).then(data => {
      jurisLayer = L.geoJSON(data, {
        style: f => ({ color: palette["--text"], weight: f.properties.kind === "county" ? 2 : 1.2, dashArray: f.properties.kind === "county" ? "6 4" : "2 3", fill: true, fillOpacity: 0, opacity: 0.8 }),
        attribution: "Boundaries: U.S. Census Bureau TIGERweb",
        onEachFeature: (f, layer) => {
          const p = f.properties, key = Object.keys(AUTHORITY).find(k => String(p.name).startsWith(k));
          layer.bindPopup(`<div class="state-pop"><strong>${esc(p.name)}, ${esc(p.state)}</strong><span>${p.kind === "county" ? "County" : "City"}</span>` +
            `<span>${esc(AUTHORITY[key] || "")}</span>${prov({ tier: "official", source_name: "TIGERweb", source_url: "https://tigerweb.geo.census.gov/" })}</div>`,
            { autoPanPaddingTopLeft: panelPadding() });
        }
      }).addTo(map);
    }).catch(err => { console.warn("Boundaries unavailable:", err); jurisToggle.checked = false; });
  });

  // ---------- Block groups near the xAI sites: ACS 2020–2024, with margins of error ----------
  const bgSelect = document.getElementById("bg-var"), bgLegend = document.getElementById("bg-legend"), bgNote = document.getElementById("bg-note");
  let bgData = null, bgLayer = null, bgBreaks = [];
  const BG_VARS = {
    black_pct: { short: v => `${Math.round(v)}%` },
    inc: { short: v => `$${Math.round(v / 1000)}k` },
    pov_pct: { short: v => `${Math.round(v)}%` }
  };
  const pm = v => (v != null ? ` ± ${Math.round(v).toLocaleString("en-US")}` : "");
  function bgPopup(p) {
    const rows = [
      p.county,
      p.pop != null && `Population: ${p.pop.toLocaleString("en-US")}${pm(p.pop_moe)}`,
      p.black != null && `Black residents (non-Hispanic): ${p.black.toLocaleString("en-US")}${pm(p.black_moe)}${p.black_pct != null ? ` (${p.black_pct}%)` : ""}`,
      p.inc != null ? `Median household income: $${p.inc.toLocaleString("en-US")}${pm(p.inc_moe)}` : "Median household income: not published for this block group",
      p.pov_pct != null && `Below poverty: ${p.pov_n.toLocaleString("en-US")}${pm(p.pov_moe)} of ${p.pov_univ.toLocaleString("en-US")} (${p.pov_pct}%)`,
      "ACS 2020–2024 5-year estimates; ± is the 90% margin of error"
    ].filter(Boolean).map(r => `<span>${esc(r)}</span>`).join("");
    return `<div class="state-pop"><strong>Block group ${esc(p.geoid)}</strong>${rows}${prov({ ...DATASET.counties, source_name: "ACS 2020–2024, block groups" })}</div>`;
  }
  function applyBg() {
    const v = bgSelect.value;
    bgNote.hidden = bgLegend.hidden = !v;
    if (!v || !bgData) return bgLayer && map.removeLayer(bgLayer);
    const vals = bgData.features.map(f => f.properties[v]).filter(x => x != null).sort((a, b) => a - b);
    bgBreaks = [0.2, 0.4, 0.6, 0.8].map(q => vals[Math.floor(q * vals.length)]);
    const cls = x => { let i = 0; while (i < bgBreaks.length && x >= bgBreaks[i]) i++; return i; };
    const style = f => {
      const x = f.properties[v];
      return { color: palette["--surface-solid"], weight: 0.5, opacity: 1, fillColor: x == null ? palette["--muted"] : palette[SEQ[cls(x)]], fillOpacity: x == null ? 0.15 : 0.75 };
    };
    if (!bgLayer) {
      bgLayer = L.geoJSON(bgData, { renderer: canvas, attribution: "Block groups: U.S. Census Bureau ACS 2020–2024",
        onEachFeature: (f, layer) => layer.on("click", e => L.popup({ autoPanPaddingTopLeft: panelPadding() }).setLatLng(e.latlng).setContent(bgPopup(f.properties)).openOn(map)) });
    }
    bgLayer.setStyle(style);
    if (!map.hasLayer(bgLayer)) bgLayer.addTo(map);
    restack();
    bgLegend.innerHTML = SEQ.map(k => `<span style="background:${palette[k]}"></span>`).join("") +
      [vals[0], ...bgBreaks].map(x => `<em>${BG_VARS[v].short(x)}+</em>`).join("");
  }
  // The block-group file is built separately (needs Census API access); until it exists the selector stays hidden.
  fetch(dataUrl("data/blockgroups.geojson"), { method: "HEAD" })
    .then(r => { if (!r.ok) throw new Error(r.status); })
    .catch(() => { bgSelect.closest(".field").hidden = true; });
  bgSelect.addEventListener("change", () => {
    if (bgData) return applyBg();
    fetch(dataUrl("data/blockgroups.geojson")).then(r => r.json()).then(d => { bgData = d; applyBg(); })
      .catch(err => { console.warn("Block groups unavailable:", err); bgSelect.value = ""; });
  });

  // ---------- Coal ash: TVA Kingston (2008 spill) and Allen (Memphis) ----------
  const ASH = [
    { match: /^Kingston/, title: "Kingston coal-ash spill", text: "Dec 22, 2008: a dike failed at TVA's Kingston Fossil Plant and released about 5.4 million cubic yards of coal ash over about 300 acres and into the Emory River. EPA oversaw TVA's cleanup under a May 11, 2009 order.",
      p: { status: "documented", tier: "official", as_of: "2008-12-22", source_read: "full", source_name: "EPA Kingston", source_url: "https://www.epa.gov/node/133797" } },
    { match: /^Allen/, title: "Allen coal-ash ponds, Memphis", text: "Routine monitoring in 2017 found arsenic in the shallow aquifer under the closed coal plant. A 2018 USGS and University of Memphis study found that aquifer connected to the Memphis Sand; TVA says the Memphis Sand is not affected, so the extent is disputed. In Oct 2020 TVA proposed trucking about 3.5 million cubic yards of ash to landfills in Memphis and Tunica County, MS.",
      p: { status: "documented", tier: "secondary", as_of: "2021-01-26", source_read: "full", source_name: "Mississippi Free Press", source_url: "https://www.mississippifreepress.org/from-memphis-to-tunica-concerns-about-tvas-coal-ash-contamination-remediation-plans/" } }
  ];
  const ashToggle = document.getElementById("toggle-ash");
  const ashLayer = L.layerGroup();
  ashToggle.addEventListener("change", () => {
    if (!ashToggle.checked) return map.removeLayer(ashLayer);
    ashLayer.clearLayers();
    ASH.forEach(a => {
      const pl = plants.find(x => a.match.test(x.p.n));
      if (!pl) return;
      L.marker(pl.marker.getLatLng(), { icon: L.divIcon({ className: "ash-icon", html: "<span></span>", iconSize: [12, 12], iconAnchor: [-8, -8] }), title: a.title, zIndexOffset: 700 })
        .bindPopup(`<div class="state-pop"><strong>${a.title}</strong><span>${a.text}</span>${prov(a.p)}</div>`, { maxWidth: 320, autoPanPaddingTopLeft: panelPadding() })
        .addTo(ashLayer);
    });
    ashLayer.addTo(map);
  });

  // ---------- USGS Memphis-aquifer monitoring wells ----------
  const wellsToggle = document.getElementById("toggle-wells");
  let wellsLayer = null;
  wellsToggle.addEventListener("change", () => {
    if (!wellsToggle.checked) return wellsLayer && map.removeLayer(wellsLayer);
    if (wellsLayer) return wellsLayer.addTo(map);
    fetch(dataUrl("data/usgs-wells.geojson")).then(r => r.json()).then(data => {
      wellsLayer = L.geoJSON(data, {
        attribution: "Wells: USGS National Water Information System",
        pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: "well-icon", html: "<span></span>", iconSize: [9, 9] }), title: f.properties.name }),
        onEachFeature: (f, layer) => {
          const p = f.properties;
          layer.bindPopup(() => `<div class="state-pop"><strong>${esc(p.name)}</strong>` + [
            `USGS well ${esc(p.site_no)} · ${esc(p.county || "")}`,
            p.aquifer && `Aquifer: ${esc(p.aquifer)}`,
            p.well_depth_ft && `Depth: ${p.well_depth_ft} ft`,
            p.last_level_date && `Last water level: ${esc(fmtDate(p.last_level_date))}`,
            turbineDistances(layer.getLatLng()),
            "Water levels only; no well shows what any one user withdraws"
          ].filter(Boolean).map(r => `<span>${r}</span>`).join("") +
            prov({ tier: "official", source_name: "USGS", source_url: p.url }) + "</div>", { autoPanPaddingTopLeft: panelPadding() });
        }
      }).addTo(map);
    }).catch(err => { console.warn("USGS wells unavailable:", err); wellsToggle.checked = false; });
  });

  // The Sources tab is built by sources-guide.js.
  

  function syncPopupPadding() {
    const p = panelPadding();
    Object.values(markers).forEach(m => { m.getPopup().options.autoPanPaddingTopLeft = p; });
  }
  syncPopupPadding();
  window.addEventListener("resize", syncPopupPadding);
  details.addEventListener("toggle", syncPopupPadding);

  document.getElementById("zoom-xai").addEventListener("click", () => {
    autoFit = false;
    map.closePopup();
    map.flyToBounds(XAI_BOUNDS, { ...fitOpts(), duration: 1.2 });
  });
  document.getElementById("reset").addEventListener("click", () => {
    autoFit = true;
    homeBounds = TVA_BOUNDS;
    map.closePopup();
    map.flyToBounds(TVA_BOUNDS, { ...fitOpts(), duration: 1.2 });
  });
  // Private notes can be hidden; they are never part of an export.
  const notesToggle = document.getElementById("toggle-notes");
  notesToggle.addEventListener("change", () => (notesToggle.checked ? recLayer.addTo(map) : map.removeLayer(recLayer)));
