// =====================================================================================
//  ZIP SEARCH — "see where you live". Loaded after score.js, before map-tool.js.
//  Shares the inline script's globals (map, xr, XR_SITES, countsAt, tMonth, tYear, setMonth, …).
//
//  The lookup runs only on this page, against data/zips.geojson (Census ZIP Code Tabulation Areas).
//  A resident's ZIP is not sent to a geocoder or any other service (it does go into the page's own share link).
//
//  The card leads with the neighborhoods (census tracts) in the ZIP, not one blended ZIP number:
//  averaging tracts would assume people are spread evenly across them.
// =====================================================================================
const ZIP = (() => {
  const $ = id => document.getElementById(id);
  const form = $("zip-form"), input = $("zip-input"), msg = $("zip-msg"), card = $("zip-card");
  const NEAR_MI = 10;                                  // sites and records "near you"
  const KM_MI = 0.621371;
  const SITES = [
    ["colossus1", "Colossus 1", "data center and turbines, Paul R. Lowry Rd"],
    ["colossus2", "Colossus 2", "data center, Tulane Rd"],
    ["southaven", "xAI turbines, Southaven", "the plant that powers Colossus 2"]
  ];
  // Inputs measured both before and after xAI arrived: these carry the "after" story while the
  // health and air models wait for publication.
  const AFTER_INPUTS = ["no2_satellite", "generation_proximity", "legal_activity", "monitor_gap", "absenteeism"];
  const HINT = msg.textContent;
  let zips = null, loading = null, current = null, outline = null;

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
  const miText = km => (km === 0 ? "inside this ZIP" : `${(km * KM_MI).toFixed(km * KM_MI < 10 ? 1 : 0)} mi away`);

  // Tracts in the ZIP that have residents, leaving out slivers along the edge.
  const tractsIn = f => f.properties.tracts.filter(([g, zs, ts]) => SCORE.resident(g) && (zs >= 0.05 || (ts ?? 0) >= 0.05));
  // The neighborhood where most of the ZIP's residents live: tract population × share of the tract inside the ZIP.
  function mainTract(f) {
    let best = null, bw = -1;
    tractsIn(f).forEach(([g, zs, ts]) => { const w = (SCORE.S.meta.tracts[g]?.pop || 0) * (ts ?? zs); if (w > bw) { bw = w; best = g; } });
    return best;
  }

  const num = (x, d) => (x == null ? "" : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : (+(+x).toFixed(d?.unit?.startsWith("%") ? 1 : 2)).toString());
  // One input in one year across the ZIP's neighborhoods: the range of ranks (one value if only one is measured).
  const cell = (id, y, gs) => {
    const d = SCORE.S.inputs[id], rs = gs.map(g => SCORE.inputScore(id, y, g)).filter(r => r.measured);
    if (!rs.length) return `<td class="zc-na">${d.years[String(y)] ? "not published for this area" : "not published yet"}</td>`;
    if (rs.length === 1) return `<td><b>${Math.round(rs[0].pct)}</b><span>${num(rs[0].raw, d)} ${esc(d.unit)}</span></td>`;
    const ps = rs.map(r => Math.round(r.pct)), lo = Math.min(...ps), hi = Math.max(...ps);
    return `<td><b>${lo === hi ? lo : `${lo}–${hi}`}</b><span>${rs.length} neighborhoods</span></td>`;
  };

  // The card's sections, as HTML. `print` leaves out the buttons (for the PDF).
  function sections(f, { print = false } = {}) {
    const p = f.properties, y = tYear(), month = monthLabel(tMonth());
    const out = [];
    const where = p.counties.length ? p.counties.join(" and ") : "outside Shelby and DeSoto counties";
    out.push(`<p class="zc-sub">${esc(where)}${p.pop2020 ? ` · ${p.pop2020.toLocaleString("en-US")} residents (2020 census)` : ""}</p>`);

    // How far from the xAI sites
    const dist = SITES.map(([id, name, sub]) => ({ id, name, sub, km: siteKm(XR_SITES[id].ll, f) }));
    out.push(`<h3>How far from the xAI sites</h3><ul class="zc-dist">${dist.map(s =>
      `<li${s.km === 0 ? ' class="in"' : ""}><span><b>${esc(s.name)}</b><em>${esc(s.sub)}</em></span><strong>${miText(s.km)}</strong></li>`).join("")}</ul>
      <p class="zc-note">Straight-line distance from the nearest part of this ZIP area.</p>`);

    // Turbines on record at nearby sites, as of the timeline date
    const near = dist.filter(s => s.km * KM_MI <= NEAR_MI).map(s => s.id);
    const counts = ["southaven", "colossus1"].filter(s => near.includes(s)).map(site => {
      const { upto, inventory, report } = countsAt(site);
      const head = site === "southaven" ? inventory || report : upto.at(-1);
      return head && `<li><b>${esc(XR_SITES[site].name)}</b>: ${esc(head.label)} <span class="zc-st">${esc(STATUS_LABEL[head.status] || head.status)} · ${esc(fmtDate(head.date))}</span></li>`;
    }).filter(Boolean);
    const firstRetire = xr.milestones[0]?.date;
    const retireNote = near.includes("southaven") && countsAt("southaven").inventory && firstRetire && xrEnd() >= dateKey(firstRetire)
      ? `<p class="zc-note">Southaven's inventory counts units added. Retirements began ${esc(fmtDate(firstRetire))}; how many are still running is not yet transcribed from the order.</p>` : "";
    if (near.length) {
      out.push(`<h3>Turbines on record nearby, ${month}</h3>` +
        (counts.length ? `<ul class="zc-list">${counts.join("")}</ul>${retireNote}` : `<p class="zc-note">No turbines on record yet at this date.</p>`));
    }

    // Cumulative impact
    const inTr = tractsIn(f);
    if (!inTr.length) {
      out.push(`<h3>Cumulative impact</h3><p class="zc-note">This ZIP is outside Shelby County, TN and DeSoto County, MS, where the map has neighborhood data. Distances above still apply.</p>`);
      return out.join("");
    }
    const main = mainTract(f), mt = SCORE.S.meta.tracts[main];
    const ts = inTr.map(([g]) => SCORE.tractScore(g, y));
    const scoredVals = ts.filter(t => t.score != null).map(t => t.score);
    const t = SCORE.tractScore(main, y);
    const partOut = p.in_area < 0.95 ? `<p class="zc-note">About ${Math.round((1 - p.in_area) * 100)}% of this ZIP is outside Shelby and DeSoto counties; that part has no neighborhood data.</p>` : "";
    let lead;
    if (t.score != null) {
      lead = `<p class="zc-big"><b style="--c:rgb(${SCORE.heatRgb(t.score).join(",")})">${Math.round(t.score)}</b><span>in ${esc(mt.name)}, where most of this ZIP's residents live. 0 = least burdened, 100 = most, among all neighborhoods in the two counties, 2019–2026. Based on ${Math.round(t.coverage * 100)}% of the weighted data.</span></p>` +
        (inTr.length > 1 ? `<p class="zc-note">${scoredVals.length} of ${inTr.length} neighborhoods in this ZIP have a score for ${y}${scoredVals.length > 1 ? `, from ${Math.round(Math.min(...scoredVals))} to ${Math.round(Math.max(...scoredVals))}` : ""}.</p>` : "");
    } else {
      const last = SCORE.lastScoredYear(main, y - 1);
      const lastAll = last ? inTr.map(([g]) => SCORE.tractScore(g, last.year)?.score).filter(x => x != null).map(Math.round) : [];
      const range = lastAll.length > 1 && Math.min(...lastAll) !== Math.max(...lastAll) ? ` (${lastAll.length} neighborhoods in this ZIP: ${Math.min(...lastAll)} to ${Math.max(...lastAll)})` : "";
      lead = `<p class="zc-gap"><b>No score for ${y}.</b> Only ${Math.round(t.coverage * 100)}% of the weighted data exists for ${y}, and a score needs half. Health and modeled air data have not been published past 2023. Nothing is filled in.` +
        (last ? ` Latest score for ${esc(mt.name)}, where most residents live: <b>${Math.round(last.score)}</b> in ${last.year}${range}.` : "") + `</p>` +
        (last && !print ? `<button class="btn zc-btn" type="button" data-zc-year="${last.year}">Show ${last.year} on the map</button>` : "");
    }
    out.push(`<h3>Cumulative impact, ${y}</h3>${lead}${partOut}`);

    // Before and after xAI, for what was measured in both periods
    const before = SCORE.BEFORE_YEAR, after = y > before ? y : +T.months[T.today].slice(0, 4);
    const gs = inTr.map(([g]) => g);
    const rows = AFTER_INPUTS.filter(id => SCORE.S.inputs[id]).map(id =>
      `<tr><th>${esc(SCORE.S.inputs[id].label)}${id === "generation_proximity" ? " *" : id === "no2_satellite" ? " †" : ""}</th>${cell(id, before, gs)}${cell(id, after, gs)}</tr>`).join("");
    out.push(`<h3>Before and after xAI</h3>
      <table class="zc-table"><thead><tr><th>In this ZIP's neighborhoods</th><th>${before}<span>before</span></th><th>${after}<span>after</span></th></tr></thead><tbody>${rows}</tbody></table>
      <p class="zc-note">Rank 0–100, where 100 is the most burdened neighborhood-year in the two counties; a range covers the neighborhoods in this ZIP. These inputs exist both before and after xAI arrived.</p>
      <p class="zc-note">* Not a direct count. Power plants after 2025 use EIA's 2025 data (the latest), and xAI turbines use the latest record at each site, with a permit counted as its permitted units.</p>
      ${SCORE.S.inputs.no2_satellite ? `<p class="zc-note">† Measured from space over the whole column of air, not at ground level, and it cannot tell sources apart: near Southaven, TVA's gas plant sits close to xAI's turbines.${after === 2026 ? " 2026 covers January to September only and runs lower than a full year." : ""}</p>` : ""}`);

    // Legal record about nearby sites
    const evs = xr.events.filter(e => e.site && near.includes(e.site) && dateKey(e.date) <= xrEnd());
    if (near.length) {
      out.push(`<h3>Permits and legal actions nearby</h3><p class="zc-note">${evs.length ? `${evs.length} on record about sites within ${NEAR_MI} mi, through ${month}.` : `None on record about sites within ${NEAR_MI} mi by ${month}.`}</p>` +
        (evs.length && !print ? `<button class="btn zc-btn" type="button" data-zc-group="g-legal">See them under Legal activity</button>` : ""));
    }
    return out.join("");
  }

  function render() {
    if (!current) return;
    if (!SCORE.S.ready) { card.innerHTML = `<header class="zc-head"><h2>ZIP ${esc(current.properties.zip)}</h2></header><p class="zc-note">Loading neighborhood data…</p>`; return; }
    card.innerHTML = `<header class="zc-head"><h2>ZIP ${esc(current.properties.zip)}</h2><button class="zc-close" type="button" aria-label="Clear ZIP ${esc(current.properties.zip)}">×</button></header>` +
      sections(current) +
      `<p class="zc-note">ZIP areas are the Census Bureau's ZIP Code Tabulation Areas (2020), which approximate ZIP codes. A screening tool from public data, not a finding.</p>
      <div class="zc-actions"><button class="btn" type="button" data-zc-fit>Show my ZIP on the map</button></div>`;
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
  async function search(raw, { fly = true } = {}) {
    const z = String(raw ?? "").trim();
    if (!/^\d{5}$/.test(z)) { say("Enter a 5-digit ZIP code, like 38109."); input.setAttribute("aria-invalid", "true"); return false; }
    input.removeAttribute("aria-invalid");
    say("Looking up…");
    try { await loadZips(); } catch (e) { say("ZIP areas could not be loaded. Please try again."); return false; }
    const f = zips.get(z);
    if (!f) {
      say(`ZIP ${z} isn't in this map. It covers Memphis, Southaven and nearby ZIPs. If ${z} is a PO-box ZIP, try the ZIP of your street address.`);
      input.setAttribute("aria-invalid", "true");
      return false;
    }
    current = f;
    input.value = z;
    drawOutline(f);
    if (fly) fit();
    if (SCORE.S.view === "off") SCORE.setView("score");
    render();
    card.hidden = false;
    say(`Showing ZIP ${z}. Details are in the panel${matchMedia("(max-width: 640px)").matches ? " below the map" : ""}.`);
    document.dispatchEvent(new CustomEvent("zip:change", { detail: { zip: z } }));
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

  form.addEventListener("submit", e => { e.preventDefault(); search(input.value); });
  card.addEventListener("click", e => {
    if (e.target.closest(".zc-close")) return clear(), input.focus();
    if (e.target.closest("[data-zc-fit]")) return fit();
    const yb = e.target.closest("[data-zc-year]");
    if (yb) return setMonth(`${yb.dataset.zcYear}-12`);
    const gb = e.target.closest("[data-zc-group]");
    if (gb && typeof openLayerGroup === "function") { $("xr-list-wrap").open = true; openLayerGroup(gb.dataset.zcGroup); }
  });
  ["time:change", "score:change", "score:ready"].forEach(ev => document.addEventListener(ev, render));

  // The search box sits in the sidebar on wide screens and floats over the map on phones.
  const phone = matchMedia("(max-width: 640px)");
  const place = () => (phone.matches ? $("zip-float") : $("zip-slot")).appendChild(form);
  phone.addEventListener("change", place);
  place();

  // The ZIP area and its nearest xAI site, for framing (the PDF page starts here).
  const frame = () => {
    if (!current) return null;
    const near = SITES.map(([id]) => XR_SITES[id].ll).sort((a, c) => siteKm(a, current) - siteKm(c, current))[0];
    return L.geoJSON(current).getBounds().extend(near).pad(0.08);
  };
  return { search, clear, frame, get current() { return current?.properties.zip || null; }, sections: () => (current ? sections(current, { print: true }) : "") };
})();
