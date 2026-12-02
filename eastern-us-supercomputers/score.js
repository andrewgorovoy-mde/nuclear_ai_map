// =====================================================================================
//  TRACT LAYERS + CUMULATIVE IMPACT — Shelby County, TN and DeSoto County, MS, 2019–2026.
//  Loaded after map-core.js (shares map, esc, prov, panelPadding, …) and before map-tool.js.
//  Method: docs/injustice-score-method.md. Inputs: data/inputs/*.json (format: tools/INPUTS.md).
//
//  Rules the code must keep (decided Nov 27, 2026):
//   - Nothing is assumed. A missing input is left out of the score. It is never filled in, carried
//     forward or given a stand-in value.
//   - Every score says how much of the data behind it exists ("coverage"). Below MIN_COVERAGE a tract
//     gets no score at all and is drawn hatched, so gaps are impossible to miss.
//   - Each input is ranked against all tract-years together (share strictly less burdened), so a single measure's
//     ranks compare across years. The combined impact score is then ranked within its own year (Dec 2, 2026):
//     the share of scored neighborhoods with a lower combined value that year.
//   - Tracts with almost no residents are never ranked or scored.
//   - The smooth surface is for display only. It is built from scored tracts alone, so it never paints a
//     value into a tract without one; popups always give the exact tract numbers.
//   - On the map, the combined score ("Impact score") follows the timeline up to the latest year with enough data
//     for a score (LAST_SCORED, 2023 today). Past it, the map keeps that latest score and says so ("2023, latest"):
//     no later year has enough published data, so following the timeline into 2024–2026 would only ever show an
//     empty, hatched map. Nothing is carried forward into a later year's score. (Dec 2, 2026; it was pinned to
//     2023 at every date from Dec 1.)
// =====================================================================================
const SCORE = (() => {
  const $ = id => document.getElementById(id);
  const YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
  const BEFORE_YEAR = 2023;              // last full year before Colossus 1 (mid-2024)
  let LAST_SCORED = BEFORE_YEAR;         // latest year with enough data for a score; set when the data load
  // Key order is the order of the weights in share links (w=); DISPLAY sets the order on screen.
  const CATS = {
    health: "Health", income: "Income and poverty", noise: "Noise", air: "Air pollution",
    infrastructure: "Power plants and turbines"
  };
  // Legal activity is not scored (decided Dec 1, 2026): permits and lawsuits are a response to the sites, not
  // a burden on residents, and before xAI it was zero everywhere, which only pulled every score down.
  const DISPLAY = ["health", "air", "noise", "infrastructure", "income"];
  // Health first: everyone has a right to a healthy environment, and pollution and noise challenge it directly.
  const DEFAULT_WEIGHTS = { health: 3, air: 2, noise: 2, infrastructure: 1, income: 1 };
  // Within a category: absenteeism is a weak, confounded stand-in, so it counts a quarter as much.
  const INPUT_WEIGHT = { absenteeism: 0.25 };
  // A tract-year gets a score only if at least this share of the weighted inputs was measured.
  const MIN_COVERAGE = 0.5;
  const S = {
    // year: the year drawn (for the combined score, the timeline's year up to LAST_SCORED); tYear: the timeline's year.
    year: BEFORE_YEAR, tYear: typeof tYear === "function" ? tYear() : 2024, view: "off",
    weights: { ...DEFAULT_WEIGHTS }, eff: {},
    inputs: {}, order: [], meta: {}, shapes: null, layer: null, ready: false, ranks: {}
  };

  // Plain names on screen. The data files' full, technical names are kept as full_label for the Method tab.
  const PLAIN = {
    absenteeism: "Students often absent", asthma: "Adult asthma", asthma_er: "Asthma ER visits", black_pct: "Black residents",
    cancer: "Adult cancer", copd: "Adult COPD", generation_proximity: "Power plants near homes", income: "Household income",
    legal_activity: "Permits and lawsuits nearby", monitor_gap: "Distance to an air monitor", no2_satellite: "Nitrogen dioxide (NO2), by satellite",
    noise: "Traffic noise", o3_model: "Ozone (modeled)", pm25_model: "Fine particles, PM2.5 (modeled)", poverty: "Poverty"
  };

  // ---------- data ----------
  const v = name => `${name}?v=${DATA_VERSION}`;
  const load = u => fetch(v(u)).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });

  async function init() {
    const [index, meta, shapes] = await Promise.all([load("data/inputs/index.json"), load("data/tract-meta.json"), load("data/tract-shapes.geojson")]);
    S.meta = meta;
    S.shapes = shapes;
    const files = await Promise.all(index.inputs.map(i => load(i.file).catch(e => (console.warn("Input unavailable:", e), null))));
    files.filter(Boolean).forEach(d => {
      d.full_label = d.label;
      if (PLAIN[d.id]) d.label = PLAIN[d.id];
      S.inputs[d.id] = d; S.order.push(d.id);
    });
    S.order.forEach(rankInput);
    computeEff();
    // The latest year in which most neighborhoods have enough data for a score.
    LAST_SCORED = [...YEARS].reverse().find(y => yearSummary(y).scored >= residents().length / 2) ?? BEFORE_YEAR;
    S.year = shownYear(S.view);
    buildGrid();
    S.ready = true;
    buildControls();
    draw();
    document.dispatchEvent(new CustomEvent("score:ready"));
  }

  const resident = g => S.meta.tracts[g] && !S.meta.tracts[g].no_residents;
  const residents = () => Object.keys(S.meta.tracts).filter(resident);
  const scored = d => d.category in CATS;
  const scoredIds = () => S.order.filter(id => scored(S.inputs[id]));
  const val = (d, y, g) => (d.years[y] ? d.years[y][g] : undefined);   // undefined = no data that year, null = not this tract
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

  // Percentile = share of all resident tract-years (within the input's rank group) that are strictly less burdened.
  function rankInput(id) {
    const d = S.inputs[id];
    if (!scored(d)) return;
    const groups = d.rank_groups || [Object.keys(d.years)];
    S.ranks[id] = {};
    groups.forEach(years => {
      const vals = [];
      years.forEach(y => d.years[y] && Object.entries(d.years[y]).forEach(([g, x]) => { if (x != null && resident(g)) vals.push(x); }));
      if (!vals.length) return;
      vals.sort((a, b) => a - b);
      const lower = x => { let lo = 0, hi = vals.length; while (lo < hi) { const m = (lo + hi) >> 1; vals[m] < x ? lo = m + 1 : hi = m; } return lo; };
      const higher = x => { let lo = 0, hi = vals.length; while (lo < hi) { const m = (lo + hi) >> 1; vals[m] <= x ? lo = m + 1 : hi = m; } return vals.length - lo; };
      years.forEach(y => { S.ranks[id][y] = { pct: x => 100 * (d.direction === "lower_worse" ? higher(x) : lower(x)) / vals.length, n: vals.length }; });
    });
  }

  // Each input's weight in the whole score: its category's weight, shared among the category's inputs.
  // So a weak stand-in that happens to be the only health input present never carries all of Health.
  function computeEff() {
    S.eff = {};
    yearRanks = {};
    Object.keys(CATS).forEach(c => {
      const ids = scoredIds().filter(id => S.inputs[id].category === c);
      const tot = ids.reduce((a, id) => a + (INPUT_WEIGHT[id] ?? 1), 0);
      ids.forEach(id => { S.eff[id] = tot ? S.weights[c] * (INPUT_WEIGHT[id] ?? 1) / tot : 0; });
    });
  }

  // One input for one tract-year: its percentile if measured; otherwise why it is missing.
  function inputScore(id, y, g) {
    const x = val(S.inputs[id], String(y), g);
    if (x == null || !S.ranks[id]?.[y]) return { measured: false, raw: x, why: x === null ? "tract" : "year" };
    return { measured: true, pct: S.ranks[id][y].pct(x), raw: x };
  }

  // The combined value of one tract-year: the weighted mean of the inputs that were measured,
  // plus coverage = the share of the total weight that was measured. No score below MIN_COVERAGE.
  function rawScore(g, y) {
    if (!resident(g)) return null;
    let num = 0, den = 0, all = 0;
    const cats = {};
    DISPLAY.forEach(c => {
      const ids = scoredIds().filter(id => S.inputs[id].category === c);
      if (!ids.length) return;
      let cn = 0, cd = 0, measured = 0;
      const parts = ids.map(id => {
        const r = inputScore(id, y, g), w = S.eff[id] || 0;
        all += w;
        if (r.measured) { num += w * r.pct; den += w; cn += w * r.pct; cd += w; measured++; }
        return { id, w, ...r };
      });
      cats[c] = { score: cd ? cn / cd : null, measured, total: ids.length, parts };
    });
    const coverage = all ? den / all : 0;
    return { score: den && coverage >= MIN_COVERAGE ? num / den : null, coverage, cats };
  }

  // The impact score is ranked within its year (Dec 2, 2026): the share of the two counties' scored neighborhoods
  // with a lower combined value that year, 0–100. Which inputs exist changes from year to year, which moved every
  // neighborhood up or down together (the two-county average swung 2–9 points a year); ranked within the year,
  // the map shows where a neighborhood stands that year. `combined` keeps the weighted mean it is ranked on.
  // Cached per year; computeEff() clears it when the weights change.
  let yearRanks = {};
  function ranksFor(y) {
    if (yearRanks[y]) return yearRanks[y];
    const raw = {}, vals = [];
    residents().forEach(g => { const t = rawScore(g, y); raw[g] = t; if (t.score != null) vals.push(t.score); });
    vals.sort((a, b) => a - b);
    return (yearRanks[y] = { raw, vals });
  }
  function tractScore(g, y = S.year) {
    if (!resident(g)) return null;
    const { raw, vals } = ranksFor(y), t = raw[g];
    if (t.score == null) return { ...t, combined: null };
    let lo = 0, hi = vals.length;
    while (lo < hi) { const m = (lo + hi) >> 1; vals[m] < t.score ? lo = m + 1 : hi = m; }
    return { ...t, combined: t.score, score: 100 * lo / vals.length };
  }

  // Latest year, up to `upto`, in which this tract has a score.
  function lastScoredYear(g, upto = S.year) {
    for (let y = Math.min(upto, YEARS.at(-1)); y >= YEARS[0]; y--) {
      const t = tractScore(g, y);
      if (t?.score != null) return { year: y, ...t };
    }
    return null;
  }

  // What a year looks like across both counties: how many tracts are scored, typical coverage, what has no data.
  function yearSummary(y = S.year) {
    const res = residents(), ts = res.map(g => tractScore(g, y));
    const sc = ts.filter(t => t.score != null).map(t => t.score);
    const covs = ts.map(t => t.coverage).sort((a, b) => a - b);
    const missing = scoredIds().filter(id => !S.inputs[id].years[String(y)] && (S.eff[id] || 0) > 0);
    return { n: res.length, scored: sc.length, mean: sc.length ? mean(sc) : null, coverage: covs[Math.floor((covs.length - 1) / 2)] || 0, missing };
  }

  // ---------- drawing ----------
  map.createPane("tractsurface");
  map.getPane("tractsurface").style.zIndex = 375;      // the smooth surface, under the tract hatching
  map.getPane("tractsurface").style.pointerEvents = "none";
  map.createPane("tracts");
  map.getPane("tracts").style.zIndex = 380;            // above the basemap and satellite patches, below lines and markers
  const svg = L.svg({ pane: "tracts", padding: 0.5 });
  const SEQ5 = ["#f1ede4", "#d8c9b0", "#b89a76", "#8a5c3c", "#4f2a1b"];      // single-input classes, light → dark
  // Cumulative impact: one continuous heat ramp, 0 → 100.
  const HEAT = [[0, [255, 246, 204]], [25, [253, 210, 118]], [50, [243, 139, 60]], [75, [205, 59, 41]], [100, [108, 16, 52]]];
  const HEAT_ALPHA = 0.82;
  const heatRgb = x => {
    for (let k = 1; k < HEAT.length; k++) if (x <= HEAT[k][0]) {
      const [x0, c0] = HEAT[k - 1], [x1, c1] = HEAT[k], f = (x - x0) / (x1 - x0);
      return c0.map((c, i) => Math.round(c + (c1[i] - c) * f));
    }
    return HEAT.at(-1)[1];
  };
  const heatCss = `linear-gradient(90deg, ${HEAT.map(([x, c]) => `rgba(${c.join(",")},${HEAT_ALPHA}) ${x}%`).join(", ")})`;
  const HATCH = "url(#tract-hatch)", EMPTY = "url(#tract-empty)";

  function ensureHatch() {
    const root = svg._container;
    if (!root || root.querySelector("#tract-hatch")) return;
    root.insertAdjacentHTML("afterbegin", `<defs><pattern id="tract-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#ffffff" fill-opacity="0.6"/><line x1="0" y1="0" x2="0" y2="7" stroke="#5f5f5f" stroke-width="1.6" stroke-opacity="0.75"/></pattern>
      <pattern id="tract-empty" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#e8e8e8" fill-opacity="0.5"/><circle cx="4" cy="4" r="0.9" fill="#9a9a9a"/></pattern></defs>`);
  }

  // ----- smooth surface: a Web Mercator grid over the two counties, so the image lines up with the map -----
  const CELL = 250;          // grid cell, Web Mercator metres (about 205 m on the ground here)
  const SIGMA = 600;         // smoothing radius (Gaussian sigma), Web Mercator metres (about 490 m)
  const G = { w: 0, h: 0, idx: null, tracts: [], bounds: null, overlay: null, canvas: document.createElement("canvas") };
  const SM = L.Projection.SphericalMercator;

  // Which tract each grid cell's centre falls in: a scanline fill of every tract polygon.
  function buildGrid() {
    const feats = S.shapes.features;
    const proj = feats.map(f => {
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      return polys.flat().map(ring => ring.map(([lng, lat]) => { const p = SM.project(L.latLng(lat, lng)); return [p.x, p.y]; }));
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    proj.flat(2).forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const pad = SIGMA * 3;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    G.w = Math.ceil((x1 - x0) / CELL); G.h = Math.ceil((y1 - y0) / CELL);
    const top = y0 + G.h * CELL;
    G.idx = new Int16Array(G.w * G.h).fill(-1);
    G.tracts = feats.map(f => f.properties.geoid);
    proj.forEach((rings, ti) => {
      let ry0 = Infinity, ry1 = -Infinity;
      rings.forEach(r => r.forEach(([, y]) => { ry0 = Math.min(ry0, y); ry1 = Math.max(ry1, y); }));
      const r0 = Math.max(0, Math.floor((top - ry1) / CELL)), r1 = Math.min(G.h - 1, Math.ceil((top - ry0) / CELL));
      for (let row = r0; row <= r1; row++) {
        const yc = top - (row + 0.5) * CELL, xs = [];
        rings.forEach(r => {
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [xa, ya] = r[i], [xb, yb] = r[j];
            if ((ya > yc) !== (yb > yc)) xs.push(xa + (yc - ya) / (yb - ya) * (xb - xa));
          }
        });
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xs[k] - x0) / CELL - 0.5)), c1 = Math.min(G.w - 1, Math.floor((xs[k + 1] - x0) / CELL - 0.5));
          for (let c = c0; c <= c1; c++) G.idx[row * G.w + c] = ti;
        }
      }
    });
    G.bounds = L.latLngBounds(SM.unproject(L.point(x0, y0)), SM.unproject(L.point(x0 + G.w * CELL, top)));
    G.canvas.width = G.w; G.canvas.height = G.h;
  }

  // Separable Gaussian blur, in place.
  function blur(a, w, h, sigma) {
    const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
    const tmp = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) { const xx = x + i; if (xx >= 0 && xx < w) s += a[y * w + xx] * k[i + r]; }
      tmp[y * w + x] = s;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) { const yy = y + i; if (yy >= 0 && yy < h) s += tmp[yy * w + x] * k[i + r]; }
      a[y * w + x] = s;
    }
  }

  // Normalised smoothing: blur (value × mask) and the mask apart, then divide. Only cells inside a scored
  // tract are painted, so the surface never reaches into a tract with no score.
  function renderSurface() {
    const scores = G.tracts.map(g => tractScore(g)?.score ?? NaN);
    const n = G.w * G.h, V = new Float32Array(n), M = new Float32Array(n), own = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const t = G.idx[k];
      if (t >= 0 && !Number.isNaN(scores[t])) { V[k] = scores[t]; M[k] = 1; own[k] = 1; }
    }
    const sig = SIGMA / CELL;
    blur(V, G.w, G.h, sig); blur(M, G.w, G.h, sig);
    const ctx = G.canvas.getContext("2d"), img = ctx.createImageData(G.w, G.h), d = img.data;
    for (let k = 0; k < n; k++) {
      if (!own[k] || M[k] < 1e-6) continue;
      const c = heatRgb(Math.max(0, Math.min(100, V[k] / M[k])));
      d[k * 4] = c[0]; d[k * 4 + 1] = c[1]; d[k * 4 + 2] = c[2]; d[k * 4 + 3] = Math.round(HEAT_ALPHA * 255);
    }
    ctx.putImageData(img, 0, 0);
    const url = G.canvas.toDataURL("image/png");
    if (!G.overlay) G.overlay = L.imageOverlay(url, G.bounds, { pane: "tractsurface", interactive: false, className: "tract-surface" });
    else G.overlay.setUrl(url);
    if (!map.hasLayer(G.overlay)) G.overlay.addTo(map);
  }

  // Single-input classes: quintiles of all tract-years.
  let breaks = [];
  // One key per measure, the same in every year (Dec 2, 2026). Where there is an official limit the ranges are set
  // around it, so a small change can't look like a big one: modeled PM2.5 sat between 8 and 9.3 everywhere, and
  // quintile colors turned a half-point dip in 2021 into what looked like a big drop. Other measures use round
  // numbers near the quintiles of all years together (mostly-zero measures: of the non-zero values).
  const FIXED_BREAKS = {
    pm25_model: [6, 8, 9, 12],            // µg/m³; EPA's yearly limit is 9.0 (Feb 2024)
    o3_model: [30, 35, 40, 45],           // ppb
    no2_satellite: [2, 2.5, 3, 3.5],      // 10^15 molecules/cm²; no health limit for a satellite column
    noise: [50, 55, 60, 65],              // dB(A); EPA's 1974 guidance level is 55 outdoors
    generation_proximity: [1, 50, 100, 250],
    legal_activity: [0.1, 1, 3, 6]
  };
  const LIMIT_NOTE = { pm25_model: "EPA's yearly limit is 9. Above 9 is over it." };
  // Evenly spread colors when rounding left fewer than five classes.
  const palFor = n => ({ 1: [2], 2: [0, 4], 3: [0, 2, 4], 4: [0, 1, 3, 4] }[n] || [0, 1, 2, 3, 4]).map(i => SEQ5[i]);
  const niceNum = x => { if (!x) return 0; const p = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 1); return Math.round(x / p) * p; };
  function computeBreaks() {
    if (S.view === "score" || !S.inputs[S.view]) { breaks = []; return; }   // "off" has no classes
    if (FIXED_BREAKS[S.view]) { breaks = FIXED_BREAKS[S.view]; return; }
    const d = S.inputs[S.view], all = [];
    Object.values(d.years).forEach(o => Object.entries(o).forEach(([g, x]) => { if (x != null && resident(g)) all.push(x); }));
    all.sort((a, b) => a - b);
    breaks = [...new Set([0.2, 0.4, 0.6, 0.8].map(q => niceNum(all[Math.floor(q * (all.length - 1))])))];
  }
  const classOf = x => { let i = 0; while (i < breaks.length && x >= breaks[i]) i++; return i; };

  // Per tract: "empty" (no residents), "gap" (no score / no data this year) or a value.
  let tcache = {};
  function tractValue(g) {
    // "off" (the default) still builds the layer once, with nothing to show; draw() keeps it off the map.
    if (!resident(g) || (S.view !== "score" && !S.inputs[S.view])) return { kind: "empty" };
    if (S.view === "score") {
      const t = tcache[g] ?? (tcache[g] = tractScore(g));
      return t.score == null ? { kind: "gap", t } : { kind: "value", x: t.score, t };
    }
    const x = val(S.inputs[S.view], String(S.year), g);
    return x == null ? { kind: "gap" } : { kind: "value", x };
  }

  function styleFor(g, hover) {
    const t = tractValue(g);
    const edge = { color: hover ? "#141414" : "#ffffff", weight: hover ? 2.5 : 0.6, opacity: 1 };
    if (t.kind === "empty") return { ...edge, fillColor: EMPTY, fillOpacity: 1 };
    if (t.kind === "gap") return { ...edge, color: hover ? "#141414" : "#5f5f5f", weight: hover ? 2.5 : 0.6, opacity: hover ? 1 : 0.55, fillColor: HATCH, fillOpacity: 1 };
    // The smooth surface paints scored tracts; the polygon itself stays clear, with an outline only on hover.
    if (S.view === "score") return { ...edge, opacity: hover ? 1 : 0, fillColor: "#000", fillOpacity: 0 };
    const pal = palFor(breaks.length + 1);
    let k = classOf(t.x);
    if (S.inputs[S.view].direction === "lower_worse") k = pal.length - 1 - k;
    return { ...edge, fillColor: pal[k], fillOpacity: 0.78 };
  }

  function draw() {
    if (!S.ready) return;
    tcache = {};
    computeBreaks();
    if (!S.layer) {
      S.layer = L.geoJSON(S.shapes, {
        renderer: svg, pane: "tracts",
        style: f => styleFor(f.properties.geoid, false),
        onEachFeature: (f, layer) => {
          const g = f.properties.geoid;
          layer.on("mouseover", () => layer.setStyle(styleFor(g, true)));
          layer.on("mouseout", () => layer.setStyle(styleFor(g, false)));
          layer.on("click", e => L.popup({ maxWidth: 400, minWidth: 300, maxHeight: 440, autoPanPaddingTopLeft: panelPadding() })
            .setLatLng(e.latlng).setContent(popup(g)).openOn(map));
        }
      });
    }
    if (S.view === "off") {
      map.removeLayer(S.layer);
      if (G.overlay) map.removeLayer(G.overlay);
      renderLegend(); return;
    }
    if (!map.hasLayer(S.layer)) S.layer.addTo(map);
    ensureHatch();
    if (S.view === "score") renderSurface();
    else if (G.overlay) map.removeLayer(G.overlay);
    S.layer.eachLayer(l => l.setStyle(styleFor(l.feature.properties.geoid, false)));
    renderLegend();
  }

  // ---------- popup: everything that went into this tract's number ----------
  const fmt = (x, d) => (x == null ? "" : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : (+x.toFixed(d?.unit?.startsWith("%") ? 1 : 2)).toString());
  const pct = c => `${Math.round(c * 100)}%`;
  const missingText = (p, y) => (p.why === "tract" ? "Not published for this neighborhood" : `No data for ${y}`);
  function inputRows(t, y) {
    return DISPLAY.filter(c => t.cats[c]).map(c => {
      const cat = t.cats[c];
      return `<tr class="tr-cat"><th>${CATS[c]}</th><td>${cat.score == null ? "—" : Math.round(cat.score)}</td><td>${cat.measured}/${cat.total} measured · weight ${S.weights[c]}</td></tr>` +
        cat.parts.map(p => {
          const d = S.inputs[p.id];
          const what = p.measured ? `${fmt(p.raw, d)} ${esc(d.unit)}` : `<em class="tr-gap">${missingText(p, y)}: left out</em>`;
          return `<tr${p.measured ? "" : ' class="tr-missing"'}><td>${esc(d.label)}</td><td>${p.measured ? Math.round(p.pct) : "—"}</td><td>${what}${p.measured && d.basis?.[y] ? `<span>${esc(d.basis[y])}</span>` : ""}</td></tr>`;
        }).join("");
    }).join("");
  }
  function popup(g) {
    const m = S.meta.tracts[g], y = S.year;
    const head = `<div class="tr-pop"><h3>${esc(m.name)}, ${esc(m.county)}</h3><p class="tr-sub">Tract ${esc(g)} · ${m.pop != null ? `${Math.round(m.pop).toLocaleString("en-US")} residents (ACS 2020–24)` : ""}</p>`;
    if (m.no_residents) return head + `<p>No residents (fewer than ${S.meta.min_pop}). Not ranked or scored.</p></div>`;
    const t = tractScore(g);
    let lead;
    if (t.score != null) {
      lead = `<p class="tr-score"><b>${Math.round(t.score)}</b> impact score, ${y}${latest() ? " (latest)" : ""}<span>Harder hit than ${Math.round(t.score)}% of neighborhoods in Shelby and DeSoto counties that year. Based on ${pct(t.coverage)} of the data.</span></p>`;
    } else {
      lead = `<p class="tr-score tr-noscore"><b>No score</b> for ${y}<span>Not enough data (${pct(t.coverage)}; a score needs ${pct(MIN_COVERAGE)}). Nothing is filled in.</span></p>`;
    }
    const ctx = S.inputs.black_pct ? val(S.inputs.black_pct, String(y), g) : undefined;
    return head + lead +
      `<table class="tr-table"><thead><tr><th>Input</th><th>Rank</th><th>Value</th></tr></thead><tbody>${inputRows(t, y)}</tbody></table>
      ${ctx != null ? `<p class="tr-ctx">Context, not scored: Black residents ${ctx}% (ACS ${y - 4}–${y})</p>` : ""}</div>`;
  }

  // ---------- panel controls ----------
  // Years as compact text: "2019–2023", "2019, 2022–2026".
  function yearsText(keys) {
    const ys = [...new Set(keys.map(Number))].filter(Number.isFinite).sort((a, b) => a - b), runs = [];
    ys.forEach(y => { const r = runs.at(-1); r && y === r[1] + 1 ? (r[1] = y) : runs.push([y, y]); });
    return runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ");
  }
  // Shade options in each Layers group come from the data index, so a new input appears on its own.
  const PREFERRED = ["asthma", "cancer", "copd", "asthma_er", "absenteeism", "pm25_model", "o3_model", "monitor_gap"];
  // Inputs whose own map layer already shows the same data are not offered twice: traffic noise is the
  // DOT noise map ("Traffic noise (not turbines)"), averaged per neighborhood for the score.
  const MAP_TWIN = new Set(["noise"]);
  const byCat = c => S.order.filter(id => S.inputs[id].category === c && !MAP_TWIN.has(id))
    .sort((a, b) => (PREFERRED.indexOf(a) + 1 || 99) - (PREFERRED.indexOf(b) + 1 || 99));
  function buildControls() {
    // Every layer is a toggle (Dec 2, 2026). The neighborhood measures share one color scale, so they show one at a
    // time: switching one on switches the one before it off; switching it off leaves the neighborhoods uncolored.
    document.querySelectorAll(".shades[data-cat]").forEach(box => {
      box.innerHTML = byCat(box.dataset.cat).map(id =>
        `<label class="layer-toggle"><input type="checkbox" class="shade-toggle" data-view="${esc(id)}"><span class="lt-text">${esc(S.inputs[id].label)}</span></label>`).join("");
    });
    document.addEventListener("change", e => {
      const t = e.target.closest?.(".shade-toggle");
      if (t) setView(t.checked ? t.dataset.view : "off");
    });

    $("score-weights").innerHTML = DISPLAY.map(c => `
      <label class="wt"><span>${CATS[c]}</span><input type="range" min="0" max="3" step="0.5" value="${S.weights[c]}" data-cat="${c}"><output>${S.weights[c]}</output></label>`).join("") +
      `<button class="btn wt-reset" type="button" id="wt-reset">Back to the default weights</button>`;
    $("score-weights").addEventListener("input", e => {
      const el = e.target;
      if (!el.dataset.cat) return;
      S.weights[el.dataset.cat] = +el.value;
      el.nextElementSibling.textContent = el.value;
      weightsChanged();
    });
    $("wt-reset").addEventListener("click", () => { S.weights = { ...DEFAULT_WEIGHTS }; weightsChanged(); });
    syncControls();
    renderMethod();
  }
  function weightsChanged() {
    computeEff();
    // Moving a weight only makes sense on the cumulative map: switch to it, so the slider never looks broken.
    if (S.view !== "score") useView("score");
    syncControls();
    draw();
    renderMethod();
    document.dispatchEvent(new CustomEvent("score:change"));
  }
  function syncControls() {
    document.querySelectorAll(".shade-toggle").forEach(t => { t.checked = t.dataset.view === S.view; });
    $("tract-year-out").textContent = `${S.year}${latest() ? ", latest" : ""}`;

    document.querySelectorAll("#score-weights [data-cat]").forEach(el => { el.value = S.weights[el.dataset.cat]; el.nextElementSibling.textContent = el.value; });
  }

  // ---------- Method tab: coverage by year, and what goes into each part ----------
  function renderMethod() {
    const cov = $("method-coverage"), ins = $("method-inputs");
    if (!cov || !ins || !S.ready) return;
    cov.innerHTML = YEARS.map(y => {
      const s = yearSummary(y), ok = s.scored >= s.n * 0.5, w = Math.round(s.coverage * 100);
      return `<div class="m-year${ok ? "" : " gap"}"><span class="m-y">${y}</span>
        <span class="m-bar"><i style="width:${w}%"></i><b style="left:${Math.round(MIN_COVERAGE * 100)}%"></b></span>
        <span class="m-t">${w}% of data · ${ok ? `${s.scored} scored` : "no scores"}</span></div>`;
    }).join("") + `<p class="m-legend"><b></b>Half the weighted data: the minimum for a score</p>`;
    const total = Object.values(S.eff).reduce((a, b) => a + b, 0) || 1;
    ins.innerHTML = DISPLAY.map(c => {
      const ids = scoredIds().filter(id => S.inputs[id].category === c);
      const share = ids.reduce((a, id) => a + (S.eff[id] || 0), 0) / total;
      return `<div class="m-cat"><p class="m-cat-h"><b>${CATS[c]}</b><span>weight ${S.weights[c]} · ${Math.round(share * 100)}% of the score</span></p><ul>` +
        ids.map(id => `<li><span>${esc(S.inputs[id].full_label)}${INPUT_WEIGHT[id] ? " (counts ¼)" : ""}</span><em>${esc(yearsText(Object.keys(S.inputs[id].years)))}</em></li>`).join("") + `</ul></div>`;
    }).join("");
  }

  function renderLegend() {
    const el = $("tract-legend");
    if (S.view === "off" || !S.ready) { el.innerHTML = ""; $("tract-note").textContent = ""; return; }
    const y = S.year;
    if (S.view === "score") {
      const s = yearSummary(y);
      el.innerHTML = `<div class="ci-legend"><div class="ci-ramp" style="background:${heatCss}"></div><div class="ci-axis"><span>0 · least hit</span><span>100 · hardest hit</span></div></div>
        <div class="tl-sw"><span><i class="i-hatch"></i>No score: not enough data</span><span><i class="i-empty"></i>No residents</span></div>`;
      $("tract-note").textContent = latest() ? `${y} is the latest score: newer health numbers aren't out yet.` : "Click a neighborhood to see what goes into its score.";
      return;
    }
    const d = S.inputs[S.view], flip = d.direction === "lower_worse";
    // Ranges, the same in every year: "Under 6", "6–8", …, "12 and up".
    const f = x => fmt(x, d);
    const labs = [null, ...breaks].map((b, i) => (i === 0 ? `Under ${f(breaks[0])}` : i === breaks.length ? `${f(b)} and up` : `${f(b)}–${f(breaks[i])}`));
    const pal = palFor(labs.length);
    const sw = labs.map((l, i) => `<span><i style="background:${flip ? pal[labs.length - 1 - i] : pal[i]}"></i>${l}</span>`).join("");
    el.innerHTML = `<p class="shade-now">Shading: <b>${esc(d.label)}</b></p><div class="tl-sw">${sw}</div><div class="tl-sw"><span><i class="i-hatch"></i>No data for ${y}</span><span><i class="i-empty"></i>No residents</span></div>`;
    const has = d.years[String(y)];
    $("tract-note").textContent = (has ? "" : `No data for ${y}. `) + `${d.unit}. Same key every year.${LIMIT_NOTE[S.view] ? ` ${LIMIT_NOTE[S.view]}` : ""}${flip ? " Lower is worse." : ""}`;
  }


  // The year drawn for a view: everything follows the timeline; the combined score stops at the latest year it has.
  const scoreYear = y => Math.min(y, LAST_SCORED);
  const shownYear = vw => (vw === "score" ? scoreYear(S.tYear) : S.tYear);
  // True when the timeline is past the latest score, so the map is showing that latest score.
  const latest = () => S.view === "score" && S.tYear > S.year;
  function useView(vw) { S.view = vw; S.year = shownYear(vw); }
  function setYear(y) {
    S.tYear = Math.min(YEARS.at(-1), Math.max(YEARS[0], y));
    refreshPoints();
    const ny = shownYear(S.view);
    if (ny === S.year && S.layer) return;
    S.year = ny;
    syncControls(); draw();
    document.dispatchEvent(new CustomEvent("score:change"));
  }
  function setView(vw) { useView(vw); syncControls(); draw(); document.dispatchEvent(new CustomEvent("score:change")); }
  function setWeights(w) { Object.keys(CATS).forEach(c => { if (Number.isFinite(w[c])) S.weights[c] = Math.min(3, Math.max(0, w[c])); }); computeEff(); }

  // ---------- point layers that follow the year ----------
  const pts = { monitors: null, schools: null, substations: null, purpleair: null };
  const pointMeta = {};
  const pending = {};
  const POLL = { pm25: "PM2.5", no2: "NO2", so2: "SO2", o3: "Ozone", hcho: "Formaldehyde" };
  function monitorHtml(p) {
    const y = String(S.tYear);
    const rows = Object.entries(POLL).map(([k, lab]) => {
      const r = p[k]?.[y] || p.pollutants?.[k]?.[y];
      if (!r) return "";
      return `<span>${lab}: ${r.mean != null ? `${(+r.mean).toFixed(2)} ${esc(r.unit || "")}` : "no value"} · ${esc(r.completeness || "")}${r.valid_days != null ? ` (${r.valid_days}/${r.required_days ?? "?"} days)` : ""}</span>`;
    }).filter(Boolean).join("");
    return `<div class="state-pop"><strong>${esc(p.name || p.site_id)}</strong><span>EPA site ${esc(p.site_id || "")} · ${y}</span>${rows || "<span>No readings this year.</span>"}` +
      `${prov({ tier: "official", source_name: "EPA AirData", source_url: "https://aqs.epa.gov/aqsweb/airdata/download_files.html" })}</div>`;
  }
  function monitorClass(p) {
    const y = String(S.tYear), recs = Object.keys(POLL).map(k => p[k]?.[y] || p.pollutants?.[k]?.[y]).filter(Boolean);
    if (!recs.length) return "none";
    return recs.some(r => r.completeness === "complete") ? "ok" : "part";
  }
  function pointLayer(kind) {
    if (pts[kind]) return Promise.resolve(pts[kind]);
    if (pending[kind]) return pending[kind];            // one load at a time, however fast the switch is flipped
    const file = { monitors: "data/air-monitors.geojson", schools: "data/schools.geojson", substations: "data/substations.geojson", purpleair: "data/purpleair.geojson" }[kind];
    return (pending[kind] = load(file).then(data => {
      pointMeta[kind] = data.metadata || data.properties || {};
      if (kind === "purpleair") {
        pts[kind] = L.geoJSON(data, {
          attribution: "Community sensors: PurpleAir (not regulatory monitors)",
          pointToLayer: (f, ll) => L.marker(ll, { icon: paIcon(f.properties), title: `PurpleAir sensor ${f.properties.sensor_index}`, alt: `PurpleAir sensor ${f.properties.sensor_index}`, zIndexOffset: 250 }),
          onEachFeature: (f, l) => l.bindPopup(() => paHtml(f.properties), { maxWidth: 340, autoPanPaddingTopLeft: panelPadding() })
        });
      } else if (kind === "substations") {
        pts[kind] = L.geoJSON(data, {
          attribution: "Substations © OpenStreetMap contributors (ODbL)",
          pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: "sub-icon", html: "<span></span>", iconSize: [10, 10] }), title: f.properties.name || "Substation" }),
          onEachFeature: (f, l) => l.bindPopup(`<div class="state-pop"><strong>${esc(f.properties.name || "Substation")}</strong>` +
            [f.properties.operator && `Operator: ${esc(f.properties.operator)}`, f.properties.voltage && `Voltage: ${esc(f.properties.voltage)} V`, f.properties.start_date && `In service: ${esc(f.properties.start_date)}`,
             "Present-day location from OpenStreetMap; not scored"].filter(Boolean).map(r => `<span>${r}</span>`).join("") +
            `${prov({ tier: "community", source_name: `OpenStreetMap ${f.properties.osm}`, source_url: `https://www.openstreetmap.org/${f.properties.osm}` })}</div>`)
        });
      } else if (kind === "monitors") {
        pts[kind] = L.geoJSON(data, {
          attribution: "Monitors: U.S. EPA AirData",
          pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: "mon-icon", html: `<i class="mon mon--${monitorClass(f.properties)}"></i>`, iconSize: [14, 14] }), zIndexOffset: 300 }),
          onEachFeature: (f, l) => l.bindPopup(() => monitorHtml(f.properties))
        });
      } else {
        pts[kind] = L.geoJSON(data, {
          attribution: "Schools: TN Dept. of Education; MS Dept. of Education; NCES",
          pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: "sch-icon", html: "<span></span>", iconSize: [9, 9] }) }),
          onEachFeature: (f, l) => l.bindPopup(() => {
            const p = f.properties, rates = p.chronic_absent_pct || {};
            const rows = Object.entries(rates).map(([y, r]) => `<span>${y}: ${r == null ? "suppressed or not reported" : `${r}% chronically absent`}${p.county_mean?.[y] != null ? ` (county ${p.county_mean[y]}%)` : ""}</span>`).join("");
            return `<div class="state-pop"><strong>${esc(p.name)}</strong><span>${esc(p.district || "")}, ${esc(p.state || "")}</span>${rows}` +
              `<span>A weak stand-in for respiratory health: absence has many causes.</span></div>`;
          })
        });
      }
      return pts[kind];
    }).finally(() => { delete pending[kind]; }));
  }
  function refreshPoints() {
    if (pts.monitors && map.hasLayer(pts.monitors)) pts.monitors.eachLayer(l => l.setIcon(L.divIcon({ className: "mon-icon", html: `<i class="mon mon--${monitorClass(l.feature.properties)}"></i>`, iconSize: [14, 14] })));
    if (pts.purpleair && map.hasLayer(pts.purpleair)) pts.purpleair.eachLayer(l => {
      l.setIcon(paIcon(l.feature.properties));
      if (l.isPopupOpen()) l.getPopup().setContent(paHtml(l.feature.properties));
    });
  }
  document.addEventListener("time:change", refreshPoints);

  // ---------- PurpleAir community sensors: monthly PM2.5 for the timeline's month. Not regulatory, not scored ----------
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const paMonth = () => (typeof tMonth === "function" ? tMonth() : `${S.tYear}-12`);
  // A monthly mean exists only when at least 75% of the month's days have readings (see the data's notes).
  function paIcon(p) {
    const m = p.monthly?.[paMonth()];
    const [cls, text] = m?.pm25 != null ? ["val", (+m.pm25).toFixed(1)] : m ? ["part", "–"] : ["none", ""];
    return L.divIcon({ className: "pa-icon", html: `<span class="pa pa--${cls}">${text}</span>`, iconSize: null });
  }
  function paHtml(p) {
    const key = paMonth(), yr = key.slice(0, 4), m = p.monthly?.[key];
    const f1 = x => (+x).toFixed(1);
    const now = !m ? "no readings this month"
      : m.pm25 != null ? `<b>${f1(m.pm25)} µg/m³</b> monthly mean, EPA-corrected (${m.days_corrected} of ${m.of} days)${m.pm25_uncorrected != null ? `; uncorrected ${f1(m.pm25_uncorrected)}` : ""}`
      : m.pm25_uncorrected != null ? `${f1(m.pm25_uncorrected)} µg/m³ uncorrected only: no humidity reading, so no EPA correction (${m.days} of ${m.of} days)`
      : `only ${m.days} of ${m.of} days had readings: no monthly mean`;
    const year = MONTHS.map((mon, i) => {
      const k = `${yr}-${String(i + 1).padStart(2, "0")}`, v = p.monthly?.[k];
      return `<span class="${k === key ? "cur" : ""}"><b>${mon}</b>${v?.pm25 != null ? f1(v.pm25) : "–"}</span>`;
    }).join("");
    const site = { colossus_1: "Colossus 1", southaven: "the Southaven turbines" };
    const dist = Object.entries(p.km || {}).map(([k, km]) => `${km} km from ${site[k] || k}`).join(" · ");
    return `<div class="state-pop pa-pop"><strong>PurpleAir sensor ${esc(p.sensor_index)}</strong>
      <span>${esc(monthLabel(key))}: ${now}</span>
      <div class="pa-year" aria-label="Monthly means, ${yr}">${year}</div>
      <span>${esc(dist)}</span>
      <span>Model ${esc(p.model || "")}${p.correction_fit_on_this_model === false ? ". The EPA correction was not fit on this model, so its corrected values are less certain" : ""}.</span>
      <span>Community sensor, not a regulatory monitor. Values cannot be compared directly with EPA standards, and they are not part of the score.</span>
      ${prov({ tier: "community", status: "observed", as_of: p.last_valid_day, source_name: "PurpleAir", source_url: p.url })}</div>`;
  }
  [["toggle-monitors", "monitors"], ["toggle-schools", "schools"], ["toggle-substations", "substations"], ["toggle-purpleair", "purpleair"]].forEach(([id, kind]) => {
    const box = $(id);
    if (!box) return;
    box.addEventListener("change", async () => {
      if (kind === "monitors") $("monitors-legend").hidden = !box.checked;
      if (kind === "purpleair") $("purpleair-legend").hidden = !box.checked;
      try {
        const lay = await pointLayer(kind);
        box.checked ? (lay.addTo(map), refreshPoints()) : map.removeLayer(lay);
      } catch (e) { console.warn(`${kind} unavailable:`, e); box.checked = false; box.disabled = true; }
    });
  });

  init().catch(err => { console.warn("Tract layers unavailable:", err); $("tract-note").textContent = "Neighborhood data could not be loaded."; });

  return {
    S, CATS, DISPLAY, YEARS, BEFORE_YEAR, MIN_COVERAGE, DEFAULT_WEIGHTS, INPUT_WEIGHT,
    tractScore, lastScoredYear, yearSummary, inputScore, val, resident, heatCss, heatRgb, yearsText,
    setYear, setView, setWeights, draw, syncControls, monitorClass, pointMeta, scoreYear
  };
})();
