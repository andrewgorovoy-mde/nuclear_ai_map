// =====================================================================================
//  ZIP SEARCH — "What changed near you?" The front door of the map tool.
//  Loaded after score.js and insights.js, before map-tool.js. Shares map-core.js's globals
//  (map, xr, XR_SITES, T, tMonth, setMonth, monthLabel, esc, …).
//
//  The lookup runs only on this page, against data/zips.geojson (Census ZIP Code Tabulation Areas).
//  A resident's ZIP is not sent to a geocoder or any other service (it does go into the page's own share link).
//
//  The answer card always compares before xAI (Dec 2023) with today, whatever the map's date:
//   1. the overall score: the neighborhood's combined burden before xAI (2023, the last year with enough data);
//   2. how close the xAI sites are;
//   3. what changed nearby (insights.js: the same cards, rules and wording as the PDF), with what is
//      in the air and on the ground kept apart from permits and lawsuits, so a filing never reads as harm;
//   4. the ranked numbers behind it, folded away under "Show the numbers".
//  It leads with the neighborhoods (census tracts) in the ZIP, not one blended ZIP number:
//  averaging tracts would assume people are spread evenly across them.
// =====================================================================================
const ZIP = (() => {
  const $ = id => document.getElementById(id);
  const form = $("zip-form"), input = $("zip-input"), msg = $("zip-msg"), card = $("zip-card");
  const NEAR_MI = 5;                                   // closer than this, the card says "near you"
  const KM_MI = 0.621371;
  const SITES = [
    ["colossus1", "Colossus 1 (data center)"],
    ["colossus2", "Colossus 2 (data center)"],
    ["southaven", "xAI gas turbines, Southaven"]
  ];
  // Measured both before and after xAI arrived, so they can be compared. Permits and lawsuits are not here:
  // they are a response to the sites, not something in the air, and have their own card.
  const BOTH = ["no2_satellite", "generation_proximity", "monitor_gap", "absenteeism"];
  const MARK = { generation_proximity: " *", no2_satellite: " †" };
  const HINT = msg.textContent;
  let zips = null, loading = null, current = null, outline = null, numbersOpen = false, insightsLoaded = false;

  const loadZips = () => zips ? Promise.resolve(zips) : (loading ||= fetch(dataUrl("data/zips.geojson"))
    .then(r => { if (!r.ok) throw new Error(`zips: ${r.status}`); return r.json(); })
    .then(d => (zips = new Map(d.features.map(f => [f.properties.zip, f])))));
  input.addEventListener("focus", () => loadZips().catch(() => {}), { once: true });

  // Straight-line distance (km) from a site to the nearest part of the ZIP area; 0 if the site is inside it.
  function siteKm([lat0, lng0], f) {
    const kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    let inside = false, best = Infinity;
    polys.forEach(poly => poly.forEach(ring => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = (ring[i][0] - lng0) * kx, ay = (ring[i][1] - lat0) * ky, bx = (ring[j][0] - lng0) * kx, by = (ring[j][1] - lat0) * ky;
        if ((ay > 0) !== (by > 0) && ax + (0 - ay) * (bx - ax) / (by - ay) > 0) inside = !inside;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }));
    return inside ? 0 : best;
  }
  const miOf = km => km * KM_MI;
  const miText = km => (km === 0 ? "in this ZIP" : `${miOf(km).toFixed(miOf(km) < 10 ? 1 : 0)} mi`);
  const nearestSite = f => SITES.map(([id, name]) => ({ id, name, km: siteKm(XR_SITES[id].ll, f) })).sort((a, b) => a.km - b.km)[0];

  // Tracts in the ZIP that have residents, leaving out slivers along the edge.
  const tractsIn = f => f.properties.tracts.filter(([g, zs, ts]) => SCORE.resident(g) && (zs >= 0.05 || (ts ?? 0) >= 0.05));
  // The neighborhood where most of the ZIP's residents live: tract population × share of the tract inside the ZIP.
  function mainTract(f) {
    let best = null, bw = -1;
    tractsIn(f).forEach(([g, zs, ts]) => { const w = (SCORE.S.meta.tracts[g]?.pop || 0) * (ts ?? zs); if (w > bw) { bw = w; best = g; } });
    return best;
  }

  const num = (x, d) => (x == null ? "" : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : (+(+x).toFixed(d?.unit?.startsWith("%") ? 1 : 2)).toString());
  // One measure in one year across the ZIP's neighborhoods: the range of ranks (one value if only one is measured).
  const cell = (id, y, gs) => {
    const d = SCORE.S.inputs[id], rs = gs.map(g => SCORE.inputScore(id, y, g)).filter(r => r.measured);
    if (!rs.length) return `<td class="zc-na">${d.years[String(y)] ? "not published for this area" : "not published yet"}</td>`;
    if (rs.length === 1) return `<td><b>${Math.round(rs[0].pct)}</b><span>${num(rs[0].raw, d)} ${esc(d.unit)}</span></td>`;
    const ps = rs.map(r => Math.round(r.pct)), lo = Math.min(...ps), hi = Math.max(...ps);
    return `<td><b>${lo === hi ? lo : `${lo}–${hi}`}</b><span>${rs.length} neighborhoods</span></td>`;
  };

  // ---------- what changed: the insight cards for this ZIP, before xAI → today ----------
  const beforeMonth = () => `${SCORE.BEFORE_YEAR}-12`;
  const todayMonth = () => T.months[T.today];
  // Each change as a chart: a chip with the change, bars that start at zero, one short caption.
  // "estimate" stays on cards built on modeled or carried-forward numbers (power plants near homes).
  const pctW = (v, max) => `${max ? Math.max(1.5, v / max * 100).toFixed(1) : 0}%`;
  function rowsHtml(v) {
    const lim = v.limit ? `<s class="vz-lim" style="left:${pctW(v.limit.value, v.max)}"></s>` : "";
    return `<div class="vz-rows">${v.rows.map(r => `<div class="vz-row${r.before ? " is-before" : ""}">
      <span class="vz-l">${esc(String(r.label))}${r.note ? `<em>${esc(r.note)}</em>` : ""}</span>
      <span class="vz-t"><i style="width:${pctW(r.value, v.max)}"></i>${lim}</span><b>${esc(r.show ?? String(r.value))}</b></div>`).join("")}</div>` + limKey(v);
  }
  const limKey = v => (v.limit ? `<p class="vz-limkey"><s></s>${esc(v.limit.label)}</p>` : "");
  function colsHtml(v) {
    const fmt = x => (x == null ? "no data" : (+x).toFixed(x >= 10 ? 0 : 1));
    const label = v.cols.map(c => `${c.label}: ${fmt(c.value)}`).join(", ");
    const lim = v.limit ? `<s class="vz-lim-h" style="bottom:${pctW(v.limit.value, v.max)}"></s>` : "";
    return `<div class="vz-cols" role="img" aria-label="${esc(label)}" style="--n:${v.cols.length}">${v.cols.map(c => `<div class="vz-col${c.before ? " is-before" : ""}${c.partial ? " is-partial" : ""}${c.high ? " is-high" : ""}${c.value == null ? " is-gap" : ""}" title="${esc(`${c.label}: ${fmt(c.value)}`)}">
      <span class="vz-bar">${c.value != null ? `<i style="height:${pctW(c.value, v.max)}"></i>` : ""}${lim}</span><span class="vz-x">${esc(c.label)}</span></div>`).join("")}</div>` + limKey(v);
  }
  // Monthly strips, one per site, on one scale, each in its own box with its own name and years, so a title
  // can't be read as belonging to the chart above it. The dashed line is 1× (the same as the area around the site).
  function seriesHtml(v) {
    const months = v.series[0].cols.map(c => c.month), n = months.length;
    const years = `<div class="vz-years" aria-hidden="true">${months.map((m, i) => (m.endsWith("-01") ? `<span style="left:${(i / n * 100).toFixed(2)}%">${m.slice(0, 4)}</span>` : "")).join("")}</div>`;
    return v.series.map(sr => {
      const label = sr.cols.map(c => `${monthLabel(c.month)}: ${c.value == null ? "no data" : `${c.value.toFixed(1)}×`}`).join(", ");
      return `<figure class="vz-s"><figcaption class="vz-sl"><span>${esc(sr.label)}</span><b>${esc(sr.change)}</b></figcaption>
        <div class="vz-cols vz-thin" role="img" aria-label="${esc(`${sr.label}, by month: ${label}`)}" style="--n:${n}">${sr.cols.map(c =>
          `<div class="vz-col${c.after ? "" : " is-before"}${c.value == null ? " is-gap" : ""}" title="${esc(`${monthLabel(c.month)}: ${c.value == null ? "no data" : `${c.value.toFixed(2)}×`}`)}"><span class="vz-bar">${c.value != null ? `<i style="height:${pctW(c.value, v.max)}"></i>` : ""}</span></div>`).join("")}
          <span class="vz-one" style="bottom:${pctW(1, v.max)}" aria-hidden="true"></span></div>${years}</figure>`;
    }).join("") + (v.key ? `<p class="vz-limkey vz-onekey"><s></s>${esc(v.key)}</p>` : "");
  }
  // ---------- "Learn more": the longer explanation of a card, in a popup ----------
  // Cards stay short (a chart and one sentence); what it is, why it matters, the exact numbers and the caveats
  // open in the shared popup (map-core.js infoDialog). MORE holds the text for the cards on screen, keyed by card id.
  const MORE = {};
  function openMore(id) {
    const m = MORE[id];
    if (!m) return;
    infoDialog(`<h3 id="info-title">${esc(m.title)}</h3>` +
      m.more.map(([lead, text]) => `<p><b>${esc(lead)}.</b> ${esc(text)}</p>`).join("") +
      (m.source ? `<p class="zp-src">From: ${esc(m.source)}</p>` : ""));
  }
  const moreBtn = (id, title, more, source) => {
    MORE[id] = { title, more, source };
    return `<button class="linklike zc-learn" type="button" data-more="${esc(id)}">Learn more</button>`;
  };

  const insightHtml = (c, { topic = true } = {}) => {
    const v = c.viz, est = c.status === "estimated" ? ' <span class="zc-est">estimate</span>' : "";
    const head = (topic || v?.chip) ? `<header>${topic ? `<h4>${esc(c.topic)}${est}</h4>` : "<span></span>"}${v?.chip ? `<span class="zc-chip${v.tone ? ` is-${v.tone}` : ""}">${esc(v.chip)}</span>` : ""}</header>` : "";
    if (!v) return `<article class="zc-ins">${head}<p>${esc(c.text)}</p></article>`;
    const learn = v.more?.length ? moreBtn(c.id, c.topic, v.more, c.source) : "";
    return `<article class="zc-ins">${head}${v.rows?.length ? rowsHtml(v) : ""}${v.cols?.length ? colsHtml(v) : ""}${v.series?.length ? seriesHtml(v) : ""}` +
      (v.say || learn ? `<p class="vz-cap">${esc(v.say || "")} ${learn}</p>` : "") + `</article>`;
  };
  function insights(f) {
    const near = nearestSite(f), z = f.properties.zip;
    const areaName = miOf(near.km) <= NEAR_MI ? `in and around ZIP ${z}` : `between ZIP ${z} and ${near.name}`;
    const { cards } = INSIGHTS.build({ bounds: frame(), before: beforeMonth(), after: todayMonth(), on: new Set(), areaName });
    return { near, exposures: cards.filter(c => c.id !== "legal"), responses: cards.filter(c => c.id === "legal") };
  }

  // The card's sections, as HTML. `print` (the PDF's sources page) leaves out the buttons and the insight
  // cards, which are already on the PDF's first page.
  // The overall score, first: the 2023 combined burden of the neighborhood (census tract) where most of the
  // ZIP's residents live, out of 100, and the share of neighborhoods in the two counties it beats.
  function overall(f, print) {
    const y = SCORE.BEFORE_YEAR, t = SCORE.tractScore(mainTract(f), y);
    const shown = SCORE.S.view === "score";
    const all = Object.keys(SCORE.S.meta.tracts).filter(SCORE.resident).map(g => SCORE.tractScore(g, y)?.score).filter(x => x != null);
    const share = t?.score != null ? Math.round(all.filter(x => x < t.score).length / all.length * 100) : null;
    const chip = share == null ? "" : share >= 75 ? '<span class="zc-chip is-high">Among the hardest hit</span>'
      : share < 25 ? '<span class="zc-chip is-ok">Better off than most</span>' : "";
    const learn = print ? "" : moreBtn("score", "Impact score", [
      ["What it is", `Health, pollution, power plants, noise and income, put together into one rank. ${t?.score != null ? `${Math.round(t.score)} means this area was harder hit than ${Math.round(t.score)}% of neighborhoods` : "A score of 80 means harder hit than 80% of neighborhoods"} in Shelby and DeSoto counties that year.`],
      ["Which area", "The part of this ZIP where the most people live (one census tract). Averaging the whole ZIP would hide the hardest-hit blocks."],
      ["Why " + y, `Newer health numbers aren't published yet, so ${y} is the latest year with enough data for a score. That's also the last full year before xAI arrived.`],
      ["Keep in mind", "Click any neighborhood on the map to see what goes into its score. The weights can be changed under More layers & method."]
    ], "CDC, EPA, NASA, U.S. Energy Information Administration, U.S. DOT, U.S. Census Bureau, state education departments");
    return `<h3>Impact score${chip ? ` ${chip}` : ""}</h3>` +
      (share != null
        ? `<p class="zc-big"><b style="--c:rgb(${SCORE.heatRgb(t.score).join(",")})">${Math.round(t.score)}<small>of 100</small></b><span>Harder hit than <strong>${share}%</strong> of neighborhoods around here in ${y}, before xAI arrived. ${learn}</span></p>`
        : `<p class="zc-note">Not enough ${y} data for a score here.</p>`) +
      (print ? "" : `<button class="linklike zc-link" type="button" data-zc-shade="${shown ? "off" : "score"}">${shown ? "Hide it from the map" : "Show it on the map →"}</button>`);
  }

  function sections(f, { print = false } = {}) {
    const out = [];
    const inTr = tractsIn(f);                       // none outside Shelby and DeSoto: no neighborhood data

    // 1. The overall score
    if (inTr.length) out.push(overall(f, print));

    // 2. How close xAI is (straight line from the nearest edge of the ZIP area)
    const dist = SITES.map(([id, name]) => ({ id, name, km: siteKm(XR_SITES[id].ll, f) }));
    out.push(`<h3>How close xAI is</h3><ul class="zc-dist">${dist.map(s =>
      `<li${s.km === 0 ? ' class="in"' : ""}><b>${esc(s.name)}</b><strong>${miText(s.km)}</strong></li>`).join("")}</ul>`);

    // 3. What changed, before xAI → today
    if (!print) {
      const { near, exposures, responses } = insights(f);
      const far = miOf(near.km) > NEAR_MI;
      out.push(`<h3>${far ? `What changed near ${esc(near.name)}` : "What changed since 2023"}</h3>` +
        (exposures.length ? exposures.map(c => insightHtml(c)).join("") : `<p class="zc-note">Nothing on record to compare.</p>`) +
        `<p class="zc-note">Newer health numbers aren't out yet.</p>` +
        (insightsLoaded ? "" : `<p class="zc-note">Loading…</p>`));
      if (responses.length) {
        out.push(`<h3>Permits and lawsuits</h3>` + responses.map(c => insightHtml(c, { topic: false })).join("") +
          `<button class="linklike zc-link" type="button" data-zc-group="g-legal">See every filing →</button>`);
      }
    }

    // 4. The ranked numbers, folded away
    if (!inTr.length) return out.join("");
    const before = SCORE.BEFORE_YEAR, after = +todayMonth().slice(0, 4), gs = inTr.map(([g]) => g);
    const partial = SCORE.S.inputs.no2_satellite && /^PARTIAL/i.test(SCORE.S.inputs.no2_satellite.basis?.[after] || "");
    const rows = BOTH.filter(id => SCORE.S.inputs[id]).map(id =>
      `<tr><th>${esc(SCORE.S.inputs[id].label)}${MARK[id] || ""}</th>${cell(id, before, gs)}${cell(id, after, gs)}</tr>`).join("");
    const table = `<table class="zc-table"><thead><tr><th>Rank, 0–100</th><th>${before}</th><th>${after}</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="zc-note">100 is the most burdened in Shelby and DeSoto counties. * An estimate: plants and turbines within 5 miles, using EIA's 2025 plants after 2025 and the latest record (or permit) at each xAI site. † Measured from space; it can't tell sources apart.${partial ? ` ${after} is a partial year.` : ""}</p>`;
    out.push(print ? `<h3>Before and after xAI</h3>${table}`
      : `<details class="zc-more" id="zc-numbers"${numbersOpen ? " open" : ""}><summary>Show the numbers</summary>${table}</details>`);
    return out.join("");
  }

  const TODO = `<h3>What you can do</h3><ul class="zc-do">
      <li>Check the air each day at <a href="https://www.airnow.gov/" target="_blank" rel="noopener">AirNow.gov</a>. On orange or red days, take it easy outside.</li>
      <li>On bad air days, keep the windows shut. A HEPA air purifier helps.</li>
      <li>If someone in your home has asthma, keep their inhaler close.</li>
      <li>Smell smoke or hear loud noise? Write down when, and report it: Shelby County Health Department in Tennessee, MDEQ in Mississippi.</li>
    </ul>`;
  function render() {
    if (!current) return;
    const z = esc(current.properties.zip);
    const head = `<header class="zc-head"><h2>ZIP ${z}</h2><button class="zc-close" type="button" aria-label="Clear ZIP ${z}">×</button></header>`;
    if (!SCORE.S.ready || !xr.ready) { card.innerHTML = `${head}<p class="zc-note">Loading neighborhood data…</p>`; return; }
    card.innerHTML = head + sections(current) + TODO +
      `<p class="zc-foot">From public records. <button class="linklike" type="button" data-zc-tab="tab-sources">Sources</button> · <button class="linklike" type="button" data-zc-share>Copy link</button></p>`;
  }

  function drawOutline(f) {
    outline?.remove();
    outline = L.layerGroup([
      L.geoJSON(f, { interactive: false, style: { className: "zip-outline", color: "#141414", weight: 3, dashArray: "7 5", fill: false } }),
      L.marker([f.properties.lat, f.properties.lng], { interactive: false, keyboard: false,
        icon: L.divIcon({ className: "zip-label", html: `<span>ZIP ${esc(f.properties.zip)}</span>`, iconSize: null }) })
    ]).addTo(map);
  }
  const fit = () => {
    if (!outline) return;
    autoFit = false;
    const b = L.geoJSON(current).getBounds();
    // Keep the nearest xAI site in view too, so the distance can be seen.
    const near = SITES.map(([id]) => XR_SITES[id].ll).sort((a, c) => siteKm(a, current) - siteKm(c, current))[0];
    map.flyToBounds(b.extend(near), { ...fitOpts(), duration: 1.1, maxZoom: 13 });
  };

  const say = t => { msg.textContent = t; };
  async function search(raw, { fly = true, focus = false } = {}) {
    const z = String(raw ?? "").trim();
    if (!/^\d{5}$/.test(z)) { say("Enter a 5-digit ZIP code, like 38109."); input.setAttribute("aria-invalid", "true"); return false; }
    input.removeAttribute("aria-invalid");
    say("");
    try { await loadZips(); } catch (e) { say("ZIP areas could not be loaded. Please try again."); return false; }
    const f = zips.get(z);
    if (!f) {
      say(`ZIP ${z} isn't in this map. It covers Memphis, Southaven and nearby ZIPs. If ${z} is a PO-box ZIP, try the ZIP of your street address.`);
      input.setAttribute("aria-invalid", "true");
      return false;
    }
    current = f;
    numbersOpen = false;
    input.value = z;
    drawOutline(f);
    render();
    card.hidden = false;
    say("");
    if (!insightsLoaded) INSIGHTS.load().then(() => { insightsLoaded = true; render(); });
    // First, so the phone sheet is open before the map frames the ZIP in the space left above it.
    document.dispatchEvent(new CustomEvent("zip:change", { detail: { zip: z } }));
    if (fly) fit();
    if (focus) card.focus({ preventScroll: true });
    requestAnimationFrame(() => card.scrollIntoView({ block: "start", behavior: focus ? "smooth" : "auto" }));
    return true;
  }
  function clear() {
    current = null;
    outline?.remove(); outline = null;
    card.hidden = true; card.innerHTML = "";
    input.value = "";
    say(HINT);
    document.dispatchEvent(new CustomEvent("zip:change", { detail: { zip: null } }));
  }

  form.addEventListener("submit", e => { e.preventDefault(); search(input.value, { focus: true }); });
  // Neighborhood buttons: for people who don't know their ZIP or what to look up.
  document.querySelectorAll(".hoods [data-zip]").forEach(b => b.addEventListener("click", () => search(b.dataset.zip, { focus: true })));
  card.addEventListener("toggle", e => { if (e.target.id === "zc-numbers") numbersOpen = e.target.open; }, true);
  card.addEventListener("click", e => {
    if (e.target.closest(".zc-close")) return clear(), input.focus();
    if (e.target.closest("[data-zc-share]")) return $("copy-link").click();
    const lm = e.target.closest("[data-more]");
    if (lm) return openMore(lm.dataset.more);
    const sb = e.target.closest("[data-zc-shade]");
    if (sb) { SCORE.setView(sb.dataset.zcShade); window.panelUI?.showMap(); return; }
    const tb = e.target.closest("[data-zc-tab]");
    if (tb) return window.panelUI?.show(tb.dataset.zcTab);
    const gb = e.target.closest("[data-zc-group]");
    if (gb) {
      // The list holds what the filings layer shows through the map's date: switch it on, at today.
      const dt = $("toggle-decisions");
      if (!dt.checked) { dt.checked = true; dt.dispatchEvent(new Event("change", { bubbles: true })); }
      if (T.i !== T.today) setMonth(T.today);
      $("xr-list-wrap").open = true;
      window.panelUI?.openGroup(gb.dataset.zcGroup);
    }
  });
  // The answer compares before xAI with today whatever the map's date, so only the data and weights re-render it.
  ["score:change", "score:ready", "xr:ready"].forEach(ev => document.addEventListener(ev, render));

  // The ZIP area and its nearest xAI site, for framing (the answer's cards and the PDF page start here).
  function frame() {
    if (!current) return null;
    const near = SITES.map(([id]) => XR_SITES[id].ll).sort((a, c) => siteKm(a, current) - siteKm(c, current))[0];
    return L.geoJSON(current).getBounds().extend(near).pad(0.08);
  }
  return { search, clear, frame, get current() { return current?.properties.zip || null; }, sections: () => (current ? sections(current, { print: true }) : ""),
    // The ZIP's neighborhoods, each with the share of its people who live inside the ZIP (for the PDF's "who lives here").
    tracts: () => (current ? tractsIn(current).map(([g, zs, ts]) => [g, ts ?? zs]) : []) };
})();
