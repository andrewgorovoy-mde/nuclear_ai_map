// =====================================================================================
//  MAP TOOL — view state in the URL, and a one-page before/after PDF built from the layers that are on.
//  Loaded after map-core.js and shares its globals (map, xr, T, setMonth, …).
//  The PDF is the browser's own "Save as PDF" of a print sheet laid out at true page size,
//  so the map on screen is exactly the map on paper.
// =====================================================================================
(() => {
  const $ = id => document.getElementById(id);
  const chk = id => $(`toggle-${id}`)?.checked;
  // "timeline" is the full 2019–2026 timeline (under More); the rest are map layers.
  const TOGGLES = ["tva", "xai", "plants", "lines", "substations", "counts", "decisions", "juris", "c3", "air", "monitors", "purpleair", "noise", "schools", "ash", "wells", "sat", "satmap", "timeline"];
  // ---------- URL state ----------
  // #v=zoom/lat/lng&on=tva,xai&t=2026-11&zip=38109&county=inc&air=pm&xt=solar&xj=federal&dv=2026-11-27
  // Older links (printed exhibits carry them as QR codes) used y= (grid year), m= (record month) and ty= (tract year).
  const enc = v => encodeURIComponent(v).replace(/%2C/g, ",").replace(/%2F/g, "/");
  function stateParams() {
    const c = map.getCenter();
    const p = {
      v: `${+map.getZoom().toFixed(2)}/${c.lat.toFixed(4)}/${c.lng.toFixed(4)}`,
      on: TOGGLES.filter(chk).join(","),
      t: tMonth(),
      zip: ZIP.current || "",
      county: $("county-var").value,
      bg: $("bg-var").value,
      air: chk("air") ? $("air-var").value : "",
      xt: [...document.querySelectorAll("#plant-types input:not(:checked)")].map(b => b.dataset.type).join(","),
      xj: [...document.querySelectorAll("#xr-juris input:not(:checked)")].map(b => b.dataset.juris).join(","),
      // Tract layer shown and category weights (in SCORE.CATS key order).
      tv: SCORE.S.view,
      w: Object.keys(SCORE.CATS).map(c => SCORE.S.weights[c]).join(","),
      dv: DATA_VERSION
    };
    return Object.entries(p).filter(([k, v]) => k === "on" || (v !== "" && v != null)).map(([k, v]) => `${k}=${enc(v)}`).join("&");
  }
  const viewUrl = () => `${location.origin}${location.pathname}#${stateParams()}`;
  let restoring = true, hashTimer = null;
  function writeHash(now) {
    if (restoring) return;
    clearTimeout(hashTimer);
    const go = () => history.replaceState(null, "", `#${stateParams()}`);
    now ? go() : (hashTimer = setTimeout(go, 250));
  }
  map.on("moveend", () => writeHash());
  document.querySelector(".panel").addEventListener("change", () => writeHash());
  $("toggle-satmap").addEventListener("change", () => writeHash());   // the satellite button sits on the map, not in the panel
  ["score:change", "time:change", "zip:change"].forEach(ev => document.addEventListener(ev, () => writeHash()));

  const until = (cond, ms = 15000) => new Promise(res => {
    const t0 = Date.now();
    (function poll() { cond() || Date.now() - t0 > ms ? res(cond()) : setTimeout(poll, 100); })();
  });
  const fire = (el, type = "change") => el.dispatchEvent(new Event(type, { bubbles: true }));

  async function restore() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!location.hash.slice(1)) return q;
    const v = (q.get("v") || "").split("/").map(Number);
    if (v.length === 3 && v.every(Number.isFinite)) {
      autoFit = false;
      map.setView([v[1], v[2]], v[0], { animate: false });
    }
    if (q.has("air")) { $("air-var").value = q.get("air"); fire($("air-var")); }
    if (q.has("on")) {
      const on = new Set(q.get("on").split(",").filter(Boolean));
      // Coal ash sits on plant locations: wait for the plants before switching anything on.
      await until(() => plants.length > 0);
      TOGGLES.forEach(id => {
        const box = $(`toggle-${id}`);
        if (box && !box.disabled && box.checked !== on.has(id)) { box.checked = on.has(id); fire(box); }
      });
    }
    ["county", "bg"].forEach(k => {
      const sel = $(`${k}-var`);
      if (q.get(k) && [...sel.options].some(o => o.value === q.get(k))) { sel.value = q.get(k); fire(sel); }
    });
    if (q.get("xt")) {
      await until(() => document.querySelector("#plant-types input"));
      q.get("xt").split(",").forEach(t => { const b = document.querySelector(`#plant-types input[data-type="${t}"]`); if (b?.checked) { b.checked = false; fire(b); } });
    }
    if (q.get("xj")) q.get("xj").split(",").forEach(k => { const b = document.querySelector(`#xr-juris input[data-juris="${k}"]`); if (b?.checked) { b.checked = false; fire(b); } });
    await until(() => SCORE.S.ready);
    // Old links scored missing data with gap=; that value is ignored now (missing data is left out).
    // Printed exhibits carry these links, so say plainly that the numbers may differ from the printout.
    // Links made before Dec 1, 2026 carry a sixth weight, for legal activity, which is no longer scored.
    const why = [q.has("gap") && `It scored missing data as ${esc(q.get("gap"))} out of 100; missing data is now left out.`,
      (q.get("w") || "").split(",").length > Object.keys(SCORE.CATS).length && "It counted legal activity in the score; it no longer does."].filter(Boolean);
    if (why.length) {
      const box = $("old-link");
      box.innerHTML = `<b>This link was made with an earlier method.</b><span>${why.join(" ")} Scores may differ from a printout made with it.</span><button class="gn-close" type="button" aria-label="Close this notice">×</button>`;
      box.hidden = false;
      box.querySelector(".gn-close").addEventListener("click", () => { box.hidden = true; });
    }
    if (q.get("w")) {
      const w = {};
      q.get("w").split(",").map(Number).forEach((x, i) => { const c = Object.keys(SCORE.CATS)[i]; if (c) w[c] = x; });
      SCORE.setWeights(w);
    }
    if (q.get("tv") && (q.get("tv") in SCORE.S.inputs || ["score", "off"].includes(q.get("tv")))) SCORE.setView(q.get("tv"));
    else { SCORE.syncControls(); SCORE.draw(); }
    // The date: t= now; older links carried the record month (m=) or the tract year (ty=).
    const t = q.get("t") || q.get("m") || (q.get("ty") ? `${q.get("ty")}-12` : "");
    if (T.months.includes(t)) setMonth(t);
    if (q.get("zip")) await ZIP.search(q.get("zip"), { fly: !q.get("v") });
    return q;
  }

  // ---------- Copy link ----------
  function toast(text) {
    const t = document.createElement("div");
    t.className = "copied";
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }
  $("copy-link").addEventListener("click", async () => {
    writeHash(true);
    try { await navigator.clipboard.writeText(viewUrl()); toast("Link copied: it reopens these layers and this view"); }
    catch (e) { prompt("Copy this link:", viewUrl()); }
  });

  // ---------- Layer registry: what each layer looks like on paper, and where it comes from ----------
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  // Readable publisher names for record sources that carry only a link.
  const PUBLISHER = {
    "storage.courtlistener.com": "Court filing, N.D. Miss. (via CourtListener)", "courtlistener.com": "Court docket (CourtListener)",
    "selc.org": "Southern Environmental Law Center", "opcgis.deq.state.ms.us": "Mississippi Dept. of Environmental Quality",
    "mississippifreepress.org": "Mississippi Free Press", "mississippitoday.org": "Mississippi Today", "thestar.com.my": "The Star (wire report)",
    "wkms.org": "WKMS", "yahoo.com": "Yahoo News (syndicated)", "earthjustice.org": "Earthjustice", "mitchellwilliamslaw.com": "Mitchell Williams law firm",
    "memphisflyer.com": "Memphis Flyer", "justice.gov": "U.S. Department of Justice", "desotocountynews.com": "DeSoto County News", "technology.org": "Technology.org"
  };
  const publisher = u => PUBLISHER[host(u)] || host(u);
  // Provenance for paper: same labels as the map, with the link written out.
  const printProv = r => {
    const tiers = String(r.tier || "").split("+").map(t => TIER_LABEL[t.trim()]).filter(Boolean).join(" + ");
    const bits = [r.status && `<b class="sh-st st--${r.status}">${esc(STATUS_LABEL[r.status] || r.status)}</b>`, tiers && esc(tiers),
      (r.as_of || r.date) && `as of ${esc(fmtDate(r.as_of || r.date))}`, r.source_read === "excerpt" && "checked from an excerpt only",
      r.verified_on ? `verified ${esc(fmtDate(r.verified_on))}` : "not yet re-verified"].filter(Boolean).join(" · ");
    return `<div class="sh-prov">${bits}${r.source_url ? `<a href="${esc(r.source_url)}">${esc(r.source_url)}</a>` : ""}</div>`;
  };
  const cite = (layer, source, url, tier, as_of, status, note) => ({ layer, source, url, tier, as_of, status, note });
  const li = (key, text) => (key ? `<li>${key}<span>${text}</span></li>` : `<li class="lg-note"><span>${text}</span></li>`);
  const triangle = '<svg class="shape" viewBox="0 0 20 20" width="12" height="12" aria-hidden="true"><path d="M10 1.5 L19 18 H1 Z" style="fill:var(--g-gas);stroke:var(--colossus);stroke-width:2.5px"/></svg>';
  const recordsThrough = () => xrLabel();
  const NAACP = "https://storage.courtlistener.com/recap/gov.uscourts.msnd.52261/gov.uscourts.msnd.52261.1.0.pdf";
  const recordCites = (layer, rows) => {
    const seen = new Map();
    rows.forEach(r => {
      if (!r.source_url) return;
      const k = r.source_url, prev = seen.get(k);
      const d = r.as_of || r.date;
      if (!prev) seen.set(k, { ...r, n: 1, last: d });
      else { prev.n++; if (dateKey(d) > dateKey(prev.last)) prev.last = d; }
    });
    return [...seen.values()].map(r => cite(layer, r.source_name || publisher(r.source_url), r.source_url, r.tier, fmtDate(r.last),
      "", `${r.n} record${r.n > 1 ? "s" : ""} on the map${r.source_read === "excerpt" ? "; checked from an excerpt only" : ""}`));
  };

  // ---------- tract layer: score or a single input ----------
  const scoreInputs = () => SCORE.S.order.filter(id => SCORE.S.inputs[id].category in SCORE.CATS);
  const tractLabel = () => (SCORE.S.view === "score" ? `Impact score, ${SCORE.S.year}${SCORE.S.tYear > SCORE.S.year ? " (latest)" : ""}` : `${SCORE.S.inputs[SCORE.S.view].label}, ${SCORE.S.year}`);
  const inputCite = (d, layer) => cite(layer, d.source.name, d.source.url?.startsWith("http") ? d.source.url : "", d.source.tier, d.basis?.[SCORE.S.year] || Object.keys(d.years).join(", "), "", d.notes?.[0]);
  const TRACT_LAYER = {
    id: "tract", label: tractLabel, on: () => SCORE.S.ready && SCORE.S.view !== "off", when: () => "Shelby + DeSoto tracts",
    // The weights and method are on the sources page and at the link; the key is the color scale only.
    legend: () => `<li class="sh-seq"><div class="tract-legend">${$("tract-legend").innerHTML}</div></li>`,
    cites: () => (SCORE.S.view === "score" ? scoreInputs().map(id => inputCite(SCORE.S.inputs[id], `Score: ${SCORE.CATS[SCORE.S.inputs[id].category]}`))
      : [inputCite(SCORE.S.inputs[SCORE.S.view], "Tract layer")]).concat([cite("Tract boundaries", "U.S. Census Bureau TIGERweb, 2020 census tracts", "https://tigerweb.geo.census.gov/", "official")]),
    extra: () => {
      if (SCORE.S.view !== "score") return "";
      const y = String(SCORE.S.year);
      const rows = SCORE.DISPLAY.map(c => {
        const lab = SCORE.CATS[c], ids = scoreInputs().filter(id => SCORE.S.inputs[id].category === c);
        return `<tr class="sh-cat"><td colspan="4"><b>${lab}</b> · weight ${SCORE.S.weights[c]}</td></tr>` + ids.map(id => {
          const d = SCORE.S.inputs[id], has = !!d.years[y];
          return `<tr><td>${esc(d.label)}${SCORE.INPUT_WEIGHT[id] ? ` (counts ×${SCORE.INPUT_WEIGHT[id]} within ${lab})` : ""}</td><td>${has ? `Measured: ${esc(d.basis?.[y] || y)}` : `<b>No data for ${y}: left out</b>`}</td>` +
            `<td>${Object.keys(d.years).join(", ")}</td><td>${esc(d.source.name)}</td></tr>`;
        }).join("");
      }).join("");
      const s = SCORE.yearSummary(+y);
      return `<h3>Cumulative impact: what went into ${y}</h3>
        <p class="sh-small">Each input is ranked against every resident neighborhood (census tract) in every year 2019–2026 (share of tract-years less burdened, 0–100). The score is the weighted average of the inputs that were measured; each category's weight is shared among its inputs. Missing data is never filled in, carried forward or given a stand-in value: it is left out, and a neighborhood gets a score only if at least ${Math.round(SCORE.MIN_COVERAGE * 100)}% of the weighted data exists for that year. ${s.scored} of ${s.n} neighborhoods have a score for ${y}${s.scored ? ` (average ${Math.round(s.mean)})` : ""}; the rest are hatched on the map. Neighborhoods with fewer than ${SCORE.S.meta.min_pop} residents are not scored. The map's shading is smoothed for display (Gaussian, about 0.5 km); exact tract values are in the map's details. A screening index from public data, not a finding of harm or liability. Full method: docs/injustice-score-method.md.</p>
        <table class="sh-cite"><thead><tr><th>Input</th><th>${y}</th><th>Years with data</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table>`;
    }
  };

  const ZIP_LAYER = {
    id: "zip", label: () => `ZIP ${ZIP.current}`, on: () => !!ZIP.current, when: () => recordsThrough(),
    legend: () => li('<span class="key key-zip"></span>', "Your ZIP"),
    cites: () => [cite("ZIP area", "U.S. Census Bureau, 2020 ZIP Code Tabulation Areas and ZCTA-to-tract relationship file", "https://www.census.gov/geographies/reference-files/time-series/geo/relationship-files.2020.html", "official", "2020", "", "ZCTAs approximate ZIP codes")],
    extra: () => `<h3>Your area: ZIP ${esc(ZIP.current)}, ${esc(recordsThrough())}</h3><div class="sh-zip">${ZIP.sections()}</div>`
  };
  const LAYERS = [
    ZIP_LAYER,
    TRACT_LAYER,
    { id: "substations", label: "Substations (today)", on: () => chk("substations"),
      legend: () => li('<span class="sub-icon"><span></span></span>', "Substation, present-day location; not scored"),
      cites: () => [cite("Substations", "OpenStreetMap contributors (ODbL), power=substation", "https://www.openstreetmap.org/copyright", "community", "", "", "Volunteer-mapped; most have no build date")] },
    { id: "monitors", label: "Regulatory air monitors", on: () => chk("monitors"), when: () => `${SCORE.S.year}`,
      legend: () => li('<i class="mon mon--ok"></i>', "Complete year of data") + li('<i class="mon mon--part"></i>', "Incomplete year") + li('<i class="mon mon--none"></i>', "Not measuring that year"),
      cites: () => [cite("Air monitors", "U.S. EPA AirData annual summaries", "https://aqs.epa.gov/aqsweb/airdata/download_files.html", "official", `${SCORE.S.year}`)] },
    { id: "purpleair", label: "Community air sensors (PurpleAir)", on: () => chk("purpleair"), when: () => recordsThrough(),
      legend: () => li('<i class="pa pa--val">8.2</i>', "Monthly mean PM2.5, µg/m³, EPA-corrected") + li('<i class="pa pa--part">–</i>', "Too few days that month") +
        li('<i class="pa pa--none"></i>', "No readings that month") + li("", "Community sensors, not regulatory monitors; not comparable with EPA standards; not scored"),
      cites: () => [cite("Community air sensors", "PurpleAir API v1: public outdoor sensors within 10 km of the sites; EPA US-wide correction (Barkjohn et al. 2021)", "https://map.purpleair.com/", "community",
        SCORE.pointMeta.purpleair?.retrieved ? `retrieved ${fmtDate(SCORE.pointMeta.purpleair.retrieved)}` : "", "observed", "Not regulatory monitors; not scored")] },
    { id: "schools", label: "Schools: chronic absenteeism", on: () => chk("schools"),
      legend: () => li('<span class="sch-icon"><span></span></span>', "School; click on the map for yearly rates"),
      cites: () => [cite("Schools", "TN Dept. of Education; Mississippi Report Card; NCES school locations", "https://www.tn.gov/education/districts/federal-programs-and-oversight/data/data-downloads.html", "official", "", "", "Weak stand-in for respiratory health")] },
    { id: "tva", label: "TVA power service area", on: () => chk("tva"),
      legend: () => li('<span class="key key-tva"></span>', "Service-area boundary; area outside is faded"),
      cites: () => [cite("TVA service area", "TVA, TVA_Power_Service_Area", "https://www.tva.com/", "official", "Dec 8, 2016")] },
    { id: "xai", label: "xAI sites", on: () => chk("xai"),
      // On the PDF each site is a ring, so the photo inside it shows (explore.css).
      legend: () => (exporting() ? li('<span class="key key-ring"></span>', "xAI site (data center or gas turbines)")
        : li('<span class="key key-dc"></span>', "Data center") + li(triangle, "Gas turbines")) +
        li('<span class="key key-xlink"></span>', "Powers the data center"),
      cites: () => [
        cite("xAI sites", "NAACP v. X.AI Corp., complaint (N.D. Miss. 3:26-cv-00074)", NAACP, "official", "Apr 14, 2026", "filed_allegation", "Allegations, not findings"),
        cite("xAI sites", "MDEQ Agreed Order (turbine inventory)", "https://opcgis.deq.state.ms.us/ensearchonline/get_doc.aspx?dt=order&id=1862315", "official", "Jul 30, 2026", "regulator_stated"),
        cite("xAI sites", "Mississippi Free Press: Permit Board grants 41 turbines", "https://www.mississippifreepress.org/mississippi-permit-board-grants-xais-request-for-41-southaven-gas-turbines-to-power-memphis-data-center/", "secondary", "Mar 10, 2026", "permitted"),
        cite("xAI sites", "Scientific American; Mississippi Today (via Our Tupelo)", "https://www.scientificamerican.com/article/spacexais-colossus-data-center-is-fueling-a-massive-backlash/", "secondary", "2026", "reported")
      ] },
    { id: "plants", label: "Power plants", on: () => chk("plants"), when: () => `${gridYear()}${gridYear() < tYear() ? " (latest EIA data)" : ""}`,
      legend: () => [...document.querySelectorAll("#plant-types input:checked")].map(b => {
          const t = b.dataset.type;
          return li(shapeSvg(t, 12), PLANT_TYPES[t].label);
        }).join("") + li("", "Bigger symbol, bigger plant"),
      cites: () => [cite("Power plants", "U.S. EIA Form 860 generator data, 2025", "https://www.eia.gov/electricity/data/eia860/", "official", "2025", "", "Retirements recorded only since 1995"),
        cite("Power plants", "U.S. EPA Clean Air Markets (emissions in plant details)", "https://campd.epa.gov/", "official", "2025")] },
    { id: "lines", label: "Transmission lines", on: () => chk("lines"), when: () => "today",
      legend: () => [["v500", "500 kV"], ["v230", "220–287 kV"], ["v161", "100–161 kV"], ["vlow", "69 kV and below"], ["vna", "Voltage not listed"]]
          .map(([k, t]) => li(`<span class="key key-v key-${k}"></span>`, t)).join("") + li("", "Present-day network, shown the same at every date"),
      cites: () => [cite("Transmission lines", "HIFLD Electric Power Transmission Lines", "https://hifld-geoplatform.hub.arcgis.com/", "official", "", "", "Clipped to the TVA area; present-day network")] },
    { id: "counts", label: "Turbine counts", on: () => chk("counts"), when: () => recordsThrough(),
      legend: () => li('<span class="count-icon"><span>35</span></span>', "Number of turbines") +
        li('<span class="count-icon"><span class="alleged">35*</span></span>', "* from a lawsuit, not proven"),
      cites: () => recordCites("Turbine counts", xr.counts.filter(c => dateKey(c.date) <= xrEnd())),
      extra: () => {
        const rows = ["southaven", "colossus1"].flatMap(site => countsAt(site).upto.map(c => ({ ...c, siteName: XR_SITES[site].name })));
        if (!rows.length) return "";
        return `<h3>Turbine counts on record through ${recordsThrough()}</h3><ol class="sh-list">${rows.map(c =>
          `<li><time>${esc(fmtDate(c.date))} · ${esc(c.siteName)}</time>${esc(c.label)}${printProv({ ...c, as_of: c.date })}</li>`).join("")}</ol>`;
      } },
    { id: "decisions", label: "Permits and lawsuits", on: () => chk("decisions"), when: () => recordsThrough(),
      legend: () => li('<span class="lgi lgi--inj">!</span>', "Request to stop it (injunction)") + li('<span class="lgi lgi--case">§</span>', "Lawsuit or ruling") +
        li('<span class="lgi lgi--permit">P</span>', "Permit, hearing or vote"),
      cites: () => recordCites("Decisions", eventsShown()),
      extra: () => {
        const ev = eventsShown();
        if (!ev.length) return "";
        return `<h3>Decisions on record through ${recordsThrough()} (${ev.length})</h3><p class="sh-small">Filings are allegations, not findings.</p><ol class="sh-list">${ev.map(e =>
          `<li><time>${esc(fmtDate(e.date))} · ${esc(XR_JURIS[e.jurisdiction])} · ${esc(e.type)}</time><b>${esc(e.actor)}</b>: ${esc(e.title)}${printProv(e)}</li>`).join("")}</ol>`;
      } },
    { id: "juris", label: "Who has authority", on: () => chk("juris"),
      legend: () => li('<span class="key key-county"></span>', "County line") + li('<span class="key key-city"></span>', "City line"),
      cites: () => [cite("Who has authority", "U.S. Census Bureau TIGERweb boundaries", "https://tigerweb.geo.census.gov/", "official")] },
    { id: "c3", label: "Colossus 3 (planned)", on: () => chk("c3"),
      legend: () => li('<span class="c3-icon"><span></span></span>', "Planned site, 2400 Stateline Rd W, Southaven; location geocoded from the address"),
      cites: () => [cite("Colossus 3", "NAACP v. X.AI Corp., complaint", NAACP, "official", "Apr 14, 2026", "alleged", "Location geocoded (Census geocoder); verify against county records")] },
    { id: "county", label: () => `Counties: ${$("county-var").selectedOptions[0].text}`, on: () => !!$("county-var").value,
      legend: () => `<li class="sh-seq"><div class="seq-legend">${$("county-legend").innerHTML}</div></li>` + li("", "Quintiles across TVA-area counties"),
      cites: () => [cite("Counties", "U.S. Census Bureau ACS 2020–2024 5-year (via Census Reporter); 2025 Gazetteer land area", "https://www.census.gov/programs-surveys/acs/news/data-releases/2024/release.html", "official", "2024", "estimated", "Survey estimates with margins of error")] },
    { id: "bg", label: () => `Block groups: ${$("bg-var").selectedOptions[0].text}`, on: () => !!$("bg-var").value,
      legend: () => `<li class="sh-seq"><div class="seq-legend">${$("bg-legend").innerHTML}</div></li>` + li("", "Quintiles; 2020–2024 figures may not describe who lives there now"),
      cites: () => [cite("Block groups", "U.S. Census Bureau ACS 2020–2024 5-year, block groups", "https://www.census.gov/programs-surveys/acs/", "official", "2024", "estimated", "90% margins of error in the map details")] },
    { id: "air", label: () => `Air-quality monitors: ${$("air-var").value === "pm" ? "PM2.5 annual mean (µg/m³)" : "ozone 4th-highest 8-hour (ppb)"}`, on: () => chk("air"),
      legend: () => li('<span class="key key-aq"></span>', "Meets standard") + li('<span class="key key-aq near"></span>', "Within 10% of standard") + li('<span class="key key-aq over"></span>', "▲ Above standard (PM2.5 9.0 µg/m³; ozone 70 ppb)"),
      cites: () => [cite("Air monitors", "U.S. EPA AirData annual summaries, 2025", "https://www.epa.gov/outdoor-air-quality-data", "official", "2025", "", "One year only; official compliance uses 3-year averages")] },
    { id: "noise", label: "Transportation noise (road, rail, air)", on: () => chk("noise"),
      legend: () => `<li class="sh-noise"><div class="sub-legend">${$("noise-legend").innerHTML}</div></li>`,
      cites: () => [cite("Transportation noise", "U.S. DOT BTS National Transportation Noise Map, 2022", "https://www.bts.gov/geospatial/national-transportation-noise-map", "official", "2022", "estimated", "Modeled; excludes turbines and industrial noise; for trends, not individual locations")] },
    { id: "ash", label: "Coal ash sites", on: () => chk("ash"),
      legend: () => li('<span class="ash-icon"><span></span></span>', "Kingston (2008 spill) and Allen (Memphis) coal-ash sites"),
      cites: () => [cite("Coal ash", "U.S. EPA: TVA Kingston Fossil Plant coal ash release", "https://www.epa.gov/node/133797", "official", "Dec 22, 2008", "documented"),
        cite("Coal ash", "Mississippi Free Press: Allen coal-ash remediation", "https://www.mississippifreepress.org/from-memphis-to-tunica-concerns-about-tvas-coal-ash-contamination-remediation-plans/", "secondary", "Jan 26, 2021", "documented", "Extent of aquifer contamination is disputed")] },
    { id: "wells", label: "Memphis aquifer wells", on: () => chk("wells"),
      legend: () => li('<span class="well-icon"><span></span></span>', "USGS monitoring well (water levels only)"),
      cites: () => [cite("Aquifer wells", "USGS National Water Information System", "https://waterdata.usgs.gov/nwis", "official", "", "", "No well shows what any one user withdraws")] },
    { id: "sat", label: "Satellite patches", on: () => chk("sat"), when: () => `${gridYear()}`,
      legend: () => li('<span class="key key-sat"></span>', "Satellite imagery around power plants and xAI sites"),
      cites: () => [cite("Satellite patches", "Esri World Imagery (Esri, Vantor, Earthstar Geographics)", "https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9", "secondary")] }
  ];
  const BASE_CITES = () => [
    cite("Basemap", "Esri World Light Gray Canvas (Esri, HERE, Garmin, © OpenStreetMap contributors)", "https://www.arcgis.com/home/item.html?id=291da5eab3a0412593b66d384379f89f", "secondary"),
    cite("State outlines", "U.S. Census Bureau cartographic boundaries via us-atlas 3.0.1", "https://github.com/topojson/us-atlas", "official")
  ];
  const labelOf = L_ => (typeof L_.label === "function" ? L_.label() : L_.label);
  const active = () => LAYERS.filter(l => l.on());

  // ---------- Export mode: one page, the same frame before and after xAI arrived ----------
  // The After map is the live map. The Before map is a still copy of it at the earlier date: the map is set
  // to that date, allowed to finish drawing, copied (canvas pixels included) and set back. Both maps share
  // one frame, one set of layers and one legend, so the only difference between them is the date.
  const exportEl = $("export"), sheet = $("sheet"), slot = $("sh-map"), beforeSlot = $("ba-before"), mapEl = $("map");
  const printBtn = $("ex-print"), statusEl = $("ex-status"), busyEl = $("ba-busy");
  const pageStyle = document.createElement("style");
  document.head.appendChild(pageStyle);
  const scale = L.control.scale({ position: "bottomleft", maxWidth: 110 });
  // On paper both maps are satellite photos, each from its own date (Dec 2, 2026: the before and after is easiest to
  // see on the ground). Esri World Imagery Wayback, the release on or before each map's month (map-core.js).
  const PRINT_CITE = cite("Basemap", "Esri World Imagery Wayback (Esri, Vantor, Earthstar Geographics), the release on or before each map's month; place labels: Esri World Boundaries and Places", "https://livingatlas.arcgis.com/wayback/", "secondary");
  const printBasemap = on => exportImagery(on);      // off: back to the grey map or the satellite view
  // Small line icons for the cards (24-unit grid, drawn with the text colour).
  const ICON = {
    turbines: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
    fossil: '<path d="M3 21V11l5 3v-3l5 3v-3l5 3V4h3v17z"/><path d="M2 21h20"/>',
    schools: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
    air: '<path d="M3 8h10a3 3 0 1 0-3-3"/><path d="M3 16h13a3 3 0 1 1-3 3"/><path d="M3 12h17"/>',
    legal: '<path d="M12 3v18"/><path d="M7 21h10"/><path d="M4 7h16"/><path d="M6 7l-3 7a3 3 0 0 0 6 0z"/><path d="M18 7l-3 7a3 3 0 0 0 6 0z"/>'
  };
  const XAI_START = MARKS[0].month;                   // Colossus 1, mid-2024
  // Inputs that exist both before and after xAI arrived (zip-search.js keeps the same list).
  const BOTH_PERIODS = ["no2_satellite", "generation_proximity", "legal_activity", "monitor_gap", "absenteeism"];
  let prev = null, generatedAt = null, R = null, askedQ = null;
  const exporting = () => document.body.classList.contains("exporting");
  let moving = false;                                // the map is mid-move (a fly-to animation, for instance)
  map.on("movestart", () => { moving = true; }).on("moveend", () => { moving = false; });

  const PAPER = { letter: [11, 8.5], a4: [11.69, 8.27] };
  let pageSize = "letter landscape";
  function applyPaper() {
    const [w, h] = PAPER[$("ex-paper").value];
    const land = $("ex-orient").value === "landscape";
    sheet.style.setProperty("--pw", `${land ? w : h}in`);
    sheet.style.setProperty("--ph", `${land ? h : w}in`);
    sheet.dataset.orient = land ? "landscape" : "portrait";
    pageSize = `${$("ex-paper").value === "a4" ? "A4" : "letter"} ${land ? "landscape" : "portrait"}`;
    writePageRule();
  }
  // Every printed page carries the title, time and page number, so loose pages can be put back together.
  const cssStr = t => `"${String(t).replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ")}"`;
  function writePageRule() {
    const title = ($("ex-title").value.trim() || "Before and after").slice(0, 90);
    const stamp = generatedAt ? fmtStamp(generatedAt) : "";
    const box = `font: 7pt "Roboto", "Inter", system-ui, sans-serif; color: #80868b;`;
    pageStyle.textContent = `@page { size: ${pageSize}; margin: 0.45in;
      @bottom-left { content: ${cssStr(`The Counter Map · ${title} · Generated ${stamp}`)}; ${box} vertical-align: middle; }
      @bottom-right { content: "Page " counter(page) " of " counter(pages); ${box} vertical-align: middle; } }`;
  }
  const fmtStamp = d => d.toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

  function tilesBusy() {
    let busy = false;
    map.eachLayer(l => { if (l instanceof L.GridLayer && typeof l.isLoading === "function" && l.isLoading()) busy = true; });
    return busy;
  }

  // ---------- the two dates ----------
  const todayMonth = () => T.months[T.today];
  function setupDates() {
    const want = askedQ || new URLSearchParams();
    const bSel = $("ex-before"), aSel = $("ex-after");
    const bys = SCORE.YEARS.filter(y => y <= SCORE.BEFORE_YEAR);
    bSel.innerHTML = bys.slice().reverse().map(y => `<option value="${y}-12">Dec ${y}${y === SCORE.BEFORE_YEAR ? " (last full year before xAI)" : ""}</option>`).join("");
    const afters = ["2024-12", "2025-12"].filter(m => m < todayMonth());
    if (prev.month >= XAI_START && prev.month < todayMonth() && !afters.includes(prev.month)) afters.push(prev.month);
    afters.sort().push(todayMonth());
    aSel.innerHTML = afters.map(m => `<option value="${m}">${monthLabel(m)}${m === todayMonth() ? " (today)" : m === prev.month ? " (map date)" : ""}</option>`).join("");
    const before = T.months.includes(want.get("before")) && want.get("before") < XAI_START ? want.get("before") : `${SCORE.BEFORE_YEAR}-12`;
    const after = afters.includes(want.get("after")) ? want.get("after") : prev.month >= XAI_START ? prev.month : todayMonth();
    if (![...bSel.options].some(o => o.value === before)) bSel.insertAdjacentHTML("beforeend", `<option value="${before}">${monthLabel(before)}</option>`);
    bSel.value = before; aSel.value = after;
    R = { before, after, pick: new Map(), cards: [], area: null, titleEdited: !!want.get("title"), pickerHtml: "" };
  }

  // ---------- neighborhood colors on both maps ----------
  // The impact score follows each map's date up to its latest year (score.js), so it always has data.
  const tractYearHasData = (view, y) => (view === "score" ? true : !!SCORE.S.inputs[view]?.years[String(y)]);
  const shadeLabel = v => (v === "score" ? "Impact score" : SCORE.S.inputs[v]?.label || v);
  function setupShade() {
    const sel = $("ex-shade"), note = $("ex-shade-note");
    $("ex-shade-wrap").hidden = !SCORE.S.ready;
    note.hidden = true;
    if (!SCORE.S.ready) return;
    const opts = ["score", ...BOTH_PERIODS.filter(id => SCORE.S.inputs[id])];
    if (prev.view !== "off" && !opts.includes(prev.view)) opts.push(prev.view);
    sel.innerHTML = opts.map(v => `<option value="${v}">${esc(shadeLabel(v))}${tractYearHasData(v, +R.after.slice(0, 4)) ? "" : ` (no ${R.after.slice(0, 4)} data)`}</option>`).join("") + `<option value="off">Off</option>`;
    let v = prev.view;
    note.hidden = true;
    // A shading with no data for the After year would hatch that whole map, so it starts off, and says why.
    if (v !== "off" && !tractYearHasData(v, +R.after.slice(0, 4))) {
      note.innerHTML = `<b>${esc(shadeLabel(v))}</b> has no data for ${R.after.slice(0, 4)}, so neighborhoods are left uncolored on both maps. You can pick a measure that has data in both years.`;
      note.hidden = false;
      v = "off";
    }
    sel.value = v;
    if (SCORE.S.view !== v) SCORE.setView(v);
  }

  // ---------- the Before map: a still copy of the live map at the earlier date ----------
  let capToken = 0, capTimer = null;
  // A drawn frame, or 100 ms if the tab is in the background (browsers pause animation frames there).
  const frame = () => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 100); });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function settle() {
    await frame(); await frame();
    await wait(450);                                   // the satellite layer redraws 250 ms after a date change
    const t0 = Date.now();
    while (Date.now() - t0 < 10000) {
      if (!tilesBusy() && [...mapEl.querySelectorAll("img")].every(i => i.complete)) break;
      await wait(150);
    }
    await frame();
  }
  function stillCopy() {
    const c = mapEl.cloneNode(true);
    c.removeAttribute("id");
    c.classList.add("ba-still");
    c.querySelectorAll(".leaflet-control-zoom").forEach(n => n.remove());
    // Tiles fade in; the satellite photos change with the date, so the Before photos can be caught mid-fade
    // (opacity 0) when the copy is taken. The copy shows every loaded tile in full.
    c.querySelectorAll(".leaflet-tile").forEach(t => { t.style.opacity = ""; });
    const src = mapEl.querySelectorAll("canvas"), dst = c.querySelectorAll("canvas");
    src.forEach((s, i) => {
      const d = dst[i];
      if (!d || !s.width || !s.height) return;
      d.width = s.width; d.height = s.height;
      try { d.getContext("2d").drawImage(s, 0, 0); } catch (e) { /* an unreadable canvas stays blank */ }
    });
    // Ids (the tract hatching patterns) are renamed, so the copy never borrows the live map's.
    c.querySelectorAll("[id]").forEach(n => {
      const id = n.id;
      n.id = `${id}--before`;
      c.querySelectorAll(`[fill="url(#${id})"]`).forEach(p => p.setAttribute("fill", `url(#${id}--before)`));
    });
    c.inert = true;
    c.setAttribute("aria-hidden", "true");
    return c;
  }
  async function capture() {
    const token = ++capToken;
    busyEl.hidden = false;
    printBtn.disabled = true;
    statusEl.textContent = "Drawing the Before map…";
    setMonth(R.before);
    await settle();
    if (token !== capToken || !exporting()) return;
    beforeSlot.replaceChildren(stillCopy());
    setMonth(R.after);
    await settle();
    if (token !== capToken || !exporting()) return;
    busyEl.hidden = true;
    renderSheet();
    printBtn.disabled = false;
    statusEl.textContent = tilesBusy() ? "Some tiles are slow to load; check the preview before saving." : "Ready.";
  }
  const recapture = (ms = 450) => { clearTimeout(capTimer); capTimer = setTimeout(capture, ms); };

  // ---------- who lives here: one line under the title ----------
  // Residents of the ZIP (each census tract's people times the share of the tract inside the ZIP), or of the
  // neighborhoods whose centre is on the After map. Shares are weighted by people; income is the middle of the
  // neighborhoods' median household incomes, weighted by people (so "about"). Census ACS 2020–2024.
  function peopleLine() {
    if (!SCORE.S.ready) return "";
    const tracts = ZIP.current ? ZIP.tracts() : Object.entries(SCORE.S.meta.tracts)
      .filter(([g, t]) => SCORE.resident(g) && map.getBounds().contains([t.lat, t.lng])).map(([g]) => [g, 1]);
    const rows = tracts.map(([g, w]) => ({ g, n: (SCORE.S.meta.tracts[g]?.pop || 0) * w })).filter(r => r.n > 0);
    const total = rows.reduce((a, r) => a + r.n, 0);
    if (total < 100) return "";
    const latest = id => { const d = SCORE.S.inputs[id]; return d && d.years[Object.keys(d.years).sort().at(-1)]; };
    const share = id => {
      const v = latest(id);
      if (!v) return null;
      const rs = rows.filter(r => v[r.g] != null), n = rs.reduce((a, r) => a + r.n, 0);
      return n ? rs.reduce((a, r) => a + r.n * v[r.g], 0) / n : null;
    };
    const black = share("black_pct"), poor = share("poverty");
    const inc = latest("income"), incRows = inc ? rows.filter(r => inc[r.g] != null).sort((a, b) => inc[a.g] - inc[b.g]) : [];
    const half = incRows.reduce((a, r) => a + r.n, 0) / 2;
    let acc = 0, mid = null;
    for (const r of incRows) { acc += r.n; if (acc >= half) { mid = inc[r.g]; break; } }
    const round = n => (n >= 10000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100).toLocaleString("en-US");
    const where = ZIP.current ? `in ZIP ${esc(ZIP.current)}` : "in the neighborhoods on this map";
    return [
      `<b>About ${round(total)} people live ${where}</b>`,
      black != null && `${Math.round(black)}% Black`,
      poor != null && (poor >= 15 ? `about 1 in ${Math.max(2, Math.round(100 / poor))} below the poverty line` : `${Math.round(poor)}% below the poverty line`),
      mid != null && `typical household income about $${round(mid)}`
    ].filter(Boolean).join(" · ");
  }

  // ---------- the page ----------
  const chosen = () => R.cards.filter(c => (R.pick.has(c.id) ? R.pick.get(c.id) : c.suggested)).slice(0, INSIGHTS.MAX_CARDS);
  function placeName(a) {
    if (ZIP.current) return `ZIP ${ZIP.current}`;
    const places = [...new Set(a.inView.map(s => INSIGHTS.SITE[s].place))];
    return places.length ? places.join(" and ").replace(/ and (?=[^,]* and )/, ", ") : "the Memphis area";
  }
  const stat = s => `<span><b>${esc(s.v)}</b><i>${esc(s.l)}</i></span>`;
  const cardHtml = c => `<article class="ba-card">
      <p class="ba-topic">${ICON[c.id] ? `<span class="ba-ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[c.id]}</svg></span>` : ""}${esc(c.topic)}${c.viz?.chip ? `<span class="ba-flag${c.viz.tone ? ` is-${c.viz.tone}` : ""}">${esc(c.viz.chip)}</span>` : ""}</p>
      <div class="ba-nums"><div class="ba-b">${c.before.map(stat).join("")}</div><span class="ba-arrow" aria-hidden="true">→</span><div class="ba-a">${c.after.map(stat).join("")}</div></div>
      <p class="ba-text">${esc(c.viz?.say || c.text)}${c.status === "estimated" ? " (estimate)" : ""}</p>
    </article>`;
  function captions(on) {
    const by = +R.before.slice(0, 4), ay = +R.after.slice(0, 4), v = SCORE.S.view;
    const reached = MARKS.filter(k => R.after >= k.month);
    // Lower-case only the first letter, so names like "NO2 (TROPOMI)" keep their capitals; flag partial years.
    const low = t => t.charAt(0).toLowerCase() + t.slice(1);
    const partial = y => (/^PARTIAL/i.test(SCORE.S.inputs[v]?.basis?.[y] || "") ? " (partial year)" : "");
    const shade = y => (v === "off" || !SCORE.S.ready ? "" : v === "score"
      ? ` Neighborhoods: impact score, ${SCORE.scoreYear(y)}${SCORE.scoreYear(y) < y ? " (latest)" : ""}.` : tractYearHasData(v, y)
      ? ` Neighborhoods: ${low(shadeLabel(v))}, ${y}${partial(y)}.` : ` Neighborhoods hatched: no ${low(shadeLabel(v))} data for ${y}.`);
    // Layers with no dates are drawn the same on both maps; say so, so nobody reads them as there in the Before year.
    const UNDATED = { lines: "power lines", substations: "substations", c3: "the planned Colossus 3 site", ash: "coal ash sites", wells: "aquifer wells" };
    const undated = on.filter(l => UNDATED[l.id]).map(l => UNDATED[l.id]);
    const today = undated.length ? ` Shown as they are today on both maps: ${undated.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : "";
    $("ba-before-label").textContent = monthLabel(R.before);
    $("ba-after-label").textContent = monthLabel(R.after);
    // Under the maps: the photo's date (it can be a little older than the map's date), and only what would
    // otherwise be misread (a hatched year, layers drawn as they are today). Dec 2, 2026: the page was too wordy.
    const hatched = y => (v !== "off" && v !== "score" && SCORE.S.ready && !tractYearHasData(v, y) ? ` ${shade(y).trim()}` : "");
    const photo = m => `Satellite photo: ${monYear(imageryFor(m)[0])}.`;
    $("ba-before-cap").textContent = `${photo(R.before)}${hatched(by)}${today}`;
    $("ba-after-cap").textContent = `${photo(R.after)}${hatched(ay)}`;
  }
  // The checklist is rebuilt only when the cards themselves change, so a checkbox keeps focus when it is toggled.
  function renderPicker() {
    const pick = chosen(), full = pick.length >= INSIGHTS.MAX_CARDS;
    const html = R.cards.length ? R.cards.map(c => `<label class="xc"><input type="checkbox" data-card="${c.id}">` +
        `<span><b>${esc(c.topic)}</b><span>${esc(c.viz?.say || c.text)}</span></span></label>`).join("")
      : `<p class="sub-note">No xAI site is in the frame. Pan or zoom out to include one.</p>`;
    if (html !== R.pickerHtml) { $("ex-cards").innerHTML = html; R.pickerHtml = html; }
    $("ex-cards").querySelectorAll("[data-card]").forEach(box => {
      const on = pick.some(c => c.id === box.dataset.card);
      box.checked = on;
      box.disabled = !on && full;
    });
    $("ex-cards-count").textContent = R.cards.length ? `· ${pick.length} of ${Math.min(R.cards.length, INSIGHTS.MAX_CARDS)} on the page` : "";
  }
  function renderSheet() {
    if (!R) return;
    const on = active();
    const tags = new Set([...TOGGLES.filter(chk), ...(SCORE.S.view !== "off" ? [`tract:${SCORE.S.view}`] : [])]);
    const res = INSIGHTS.build({ bounds: map.getBounds(), before: R.before, after: R.after, on: tags });
    R.cards = res.cards; R.area = res.area;
    const pick = chosen();

    if (!R.titleEdited) $("ex-title").value = `What changed after xAI came to ${placeName(res.area)}`;
    $("sh-title").textContent = $("ex-title").value.trim() || "Before and after";
    const by = $("ex-by").value.trim();
    $("sh-meta").textContent = [`${monthLabel(R.before)} → ${monthLabel(R.after)}`, by && `Prepared by ${by}`].filter(Boolean).join(" · ");
    $("sh-people").innerHTML = peopleLine();
    captions(on);

    R.legend = on.length ? on.map(l => ({ id: l.id, html: `<div class="lg"><h4>${esc(labelOf(l))}</h4><ul>${l.legend()}</ul></div>` }))
      : [{ id: "none", html: `<p class="sh-small">No data layers are switched on: the maps show the basemap only.</p>` }];
    // The cards' box keeps its place (and the maps their size) unless every card was switched off.
    sheet.querySelector(".ba-insights").hidden = R.cards.length > 0 && !pick.length;
    $("ba-cards").dataset.n = Math.max(1, pick.length);
    $("ba-cards").innerHTML = pick.map(cardHtml).join("") ||
      `<p class="ba-empty">${R.loaded ? "No xAI site is in the frame, so there is nothing to compare here. Zoom out or pan to include one." : "Working out what changed…"}</p>`;
    const notes = $("ex-notes").value.trim();
    $("sh-notes").hidden = !notes;
    $("sh-notes").innerHTML = notes ? `<p>${esc(notes)}</p>` : "";

    const url = viewUrl();
    $("sh-url").href = url;
    const qr = $("sh-qr");
    qr.innerHTML = "";
    if (window.QRCode) new QRCode(qr, { text: url, width: 84, height: 84, correctLevel: QRCode.CorrectLevel.L });
    const extra = $("ex-sources").checked;
    $("sh-srcline").textContent = ["From public records. Lawsuit claims aren't proven until a court decides.",
      SCORE.S.view === "score" ? "The impact score is a screening tool, not a finding of harm." : "",
      extra ? "Sources on page 2." : "", generatedAt ? `Made ${generatedAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}.` : "",
      "Photos © Esri, Vantor, Earthstar Geographics. People: U.S. Census, 2020–24."].filter(Boolean).join(" ");

    // Optional pages: every source, for legal filings.
    $("frame-2").hidden = !extra;
    if (extra) {
      const cites = [...pick.map(c => cite(`What changed: ${c.topic}`, c.source, "", "", "", c.status || "", "")), ...on.flatMap(l => l.cites()),
        PRINT_CITE, ...BASE_CITES().filter(c => c.layer !== "Basemap")];
      $("sh-cites").innerHTML = cites.map(c => `<tr><td>${esc(c.layer)}</td><td><b>${esc(c.source)}</b>${c.note ? `<span>${esc(c.note)}</span>` : ""}${c.url ? `<a href="${esc(c.url)}">${esc(c.url)}</a>` : ""}</td>` +
        `<td>${esc(String(c.tier || "").split("+").map(t => TIER_LABEL[t] || t).join(" + "))}${c.status ? "<br>" : ""}${c.status ? `<span class="sh-st st--${c.status}">${esc(STATUS_LABEL[c.status] || c.status)}</span>` : ""}</td><td>${esc(c.as_of || "")}</td></tr>`).join("");
      $("sh-legend2").innerHTML = R.legend.map(g => g.html).join("");
      $("sh-extra").innerHTML = on.map(l => l.extra?.() || "").join("");
      $("sh-attr").textContent = `Map data: ${map.attributionControl._container.textContent.replace(/^.*?Leaflet\s*\|\s*/, "")}`;
    }
    writePageRule();
    renderPicker();
    fitPage();
  }
  // The page never grows: tighter type first, then the legend is cut with a pointer to the full one.
  function fitPage() {
    const w0 = slot.clientWidth, h0 = slot.clientHeight;
    sheet.classList.remove("dense", "lg-cut");
    let cut = layoutLegend();
    const cramped = () => cut || slot.clientHeight < 2.3 * 96 ||
      [...sheet.querySelectorAll(".ba-text, .ba-card")].some(t => t.scrollHeight > t.clientHeight + 1);
    if (cramped()) { sheet.classList.add("dense"); cut = layoutLegend(); }
    if (slot.clientWidth !== w0 || slot.clientHeight !== h0) { resized(); recapture(); }
  }
  // The legend is laid out here, not with CSS columns: printing lays out multi-column boxes differently from
  // the screen (half-empty panels, groups silently dropped). Each group is measured, then the shortest column
  // height that fits every group in reading order is used. Groups that cannot fit are left off, and the page
  // says so. Returns true when something was left off.
  // When not everything fits, groups are left off least important first: the xAI sites and their record stay.
  const LEGEND_KEEP = ["zip", "xai", "counts", "decisions", "tract", "schools", "monitors", "air", "purpleair", "c3",
    "plants", "substations", "lines", "juris", "tva", "county", "bg", "noise", "ash", "wells", "sat"];
  const keepRank = id => { const k = LEGEND_KEEP.indexOf(id); return k < 0 ? LEGEND_KEEP.length : k; };
  function layoutLegend() {
    // NOTE: px kept for the note. SLACK: print wraps text a little differently from the screen it is measured on.
    const lg = $("sh-legend"), n = sheet.dataset.orient === "portrait" ? 3 : 5, NOTE = 12, SLACK = 4;
    lg.style.setProperty("--n", n);
    lg.style.height = "";
    sheet.classList.remove("lg-cut");
    lg.innerHTML = `<div class="lg-col">${R.legend.map(g => g.html).join("")}</div>`;
    const hs = [...lg.firstChild.children].map(el => el.offsetHeight + parseFloat(getComputedStyle(el).marginBottom || 0));
    const cs = getComputedStyle(lg), pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const full = parseFloat(cs.maxHeight) - pad - SLACK;
    // Columns of at most H for the given groups: in reading order if possible, otherwise packed by size
    // (tallest into the shortest column, reading order kept inside each column). null if they cannot fit.
    // A group taller than H takes a column of its own and is trimmed at the bottom, so it never forces other drops.
    const arrange = (idx, H) => {
      const ht = i => Math.min(hs[i], H);
      const cols = [[]];
      let h = 0;
      idx.forEach(i => { if (h + ht(i) > H + 0.5 && cols.at(-1).length) { cols.push([]); h = 0; } cols.at(-1).push(i); h += ht(i); });
      if (cols.length <= n) return cols;
      const bins = Array.from({ length: n }, () => ({ h: 0, items: [] }));
      for (const i of idx.slice().sort((a, b) => hs[b] - hs[a])) {
        const b = bins.reduce((x, y) => (y.h < x.h ? y : x));
        if (b.h + ht(i) > H + 0.5) return null;
        b.items.push(i); b.h += ht(i);
      }
      return bins.filter(b => b.items.length).map(b => b.items.sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]);
    };
    let keep = R.legend.map((_, i) => i), room = full, cut = false;
    while (!arrange(keep, room) && keep.length > 1) {
      cut = true; room = full - NOTE;
      const least = keep.reduce((a, b) => (keepRank(R.legend[b].id) >= keepRank(R.legend[a].id) ? b : a));
      keep = keep.filter(i => i !== least);
    }
    // A group taller than the whole panel is trimmed at the bottom; say so too.
    if (keep.some(i => hs[i] > room + 0.5) && !cut) { cut = true; room = full - NOTE; }
    // The shortest column height that still fits, so the columns come out even.
    let lo = Math.min(room, Math.max(...keep.map(i => hs[i]))), hi = room;
    if (arrange(keep, lo)) hi = lo;
    while (hi - lo > 1) { const mid = (lo + hi) / 2; arrange(keep, mid) ? (hi = mid) : (lo = mid); }
    const cols = arrange(keep, hi) || [keep];
    if (cut) sheet.classList.add("lg-cut");
    lg.innerHTML = cols.map(c => `<div class="lg-col">${c.map(i => R.legend[i].html).join("")}</div>`).join("");
    // An exact height, not just the cap: printing can drop a max-height on this box and let it spill.
    const tallest = Math.max(...[...lg.children].map(c => c.offsetHeight));
    lg.style.height = `${Math.ceil(Math.min(tallest, room) + pad + SLACK + (cut ? NOTE : 0))}px`;
    return cut;
  }
  // The frame keeps its centre and zoom when the map's box changes size.
  function resized() {
    const c = map.getCenter(), z = map.getZoom();
    map.invalidateSize({ pan: false });
    map.setView(c, z, { animate: false });
  }

  function relayout() {
    applyPaper();
    map.invalidateSize({ pan: false });
    map.fitBounds(prev.bounds, { padding: [0, 0], animate: false });
    renderSheet();
    recapture(100);
  }

  function openExport() {
    if (exporting()) return;
    const flying = moving;                         // a fly-to still running (e.g. a ZIP search from a link)
    map.stop();
    stopPlaying();
    map.closePopup();
    generatedAt = new Date();
    prev = { autoFit, bounds: map.getBounds(), notes: map.hasLayer(recLayer), month: tMonth(), view: SCORE.S.view };
    autoFit = false;
    map.removeLayer(recLayer);                     // private notes never go into an export
    document.body.classList.add("exporting");
    exportEl.hidden = false;
    slot.appendChild(mapEl);
    scale.addTo(map);
    printBasemap(true);
    setupDates();
    setupShade();
    $("ex-sources").checked = askedQ?.get("sources") === "1";
    askedQ = null;
    // The home view (two counties, or the whole TVA area) shows little of the xAI sites, so unless the
    // visitor framed the map themselves, the page starts on the sites (or on their ZIP and its nearest site).
    if (prev.autoFit || map.getZoom() < 9 || flying) prev.bounds = ZIP.current ? ZIP.frame() : L.latLngBounds(Object.values(XR_SITES).map(s => s.ll)).pad(0.9);
    applyPaper();
    map.invalidateSize({ pan: false });
    map.fitBounds(prev.bounds, { padding: [0, 0], animate: false });
    if (tMonth() !== R.after) setMonth(R.after);
    renderSheet();
    INSIGHTS.load().then(() => { R.loaded = true; if (exporting()) renderSheet(); });
    document.fonts?.ready.then(() => exporting() && renderSheet());   // the legend is measured in the page's fonts
    map.on("moveend zoomend", onExportMove);
    recapture(50);
    $("ex-title").focus();
  }
  function closeExport() {
    if (!exporting()) return;
    capToken++;
    clearTimeout(capTimer);
    map.off("moveend zoomend", onExportMove);
    const b = map.getBounds();
    document.body.classList.remove("exporting");
    exportEl.hidden = true;
    exportEl.before(mapEl);
    beforeSlot.replaceChildren();
    busyEl.hidden = true;
    scale.remove();
    printBasemap(false);
    if (SCORE.S.ready && SCORE.S.view !== prev.view) SCORE.setView(prev.view);
    if (tMonth() !== prev.month) setMonth(prev.month);
    map.invalidateSize({ pan: false });
    map.fitBounds(b, { animate: false });
    if (prev.notes && chk("notes")) recLayer.addTo(map);
    autoFit = false;
    writeHash(true);
  }
  function onExportMove() { prev.bounds = map.getBounds(); renderSheet(); recapture(); }

  $("export-open").addEventListener("click", openExport);
  $("ex-close").addEventListener("click", closeExport);
  addEventListener("keydown", e => { if (e.key === "Escape" && exporting()) closeExport(); });
  $("ex-title").addEventListener("input", () => { R.titleEdited = true; renderSheet(); });
  ["ex-notes", "ex-by"].forEach(id => $(id).addEventListener("input", renderSheet));
  $("ex-sources").addEventListener("change", renderSheet);
  ["ex-paper", "ex-orient"].forEach(id => $(id).addEventListener("change", relayout));
  $("ex-before").addEventListener("change", e => { R.before = e.target.value; renderSheet(); recapture(50); });
  $("ex-after").addEventListener("change", e => { R.after = e.target.value; setupShadeKeep(); renderSheet(); recapture(50); });
  $("ex-shade").addEventListener("change", e => { $("ex-shade-note").hidden = true; SCORE.setView(e.target.value); renderSheet(); recapture(50); });
  // A new After date can change which shadings have data; keep the choice, refresh the labels.
  function setupShadeKeep() {
    const v = $("ex-shade").value;
    [...$("ex-shade").options].forEach(o => {
      if (o.value === "off") return;
      o.textContent = `${shadeLabel(o.value)}${tractYearHasData(o.value, +R.after.slice(0, 4)) ? "" : ` (no ${R.after.slice(0, 4)} data)`}`;
    });
    $("ex-shade").value = v;
  }
  $("ex-cards").addEventListener("change", e => {
    const box = e.target.closest("[data-card]");
    if (!box) return;
    R.pick.set(box.dataset.card, box.checked);
    renderSheet();
  });
  printBtn.addEventListener("click", () => { generatedAt = new Date(); renderSheet(); window.print(); });

  // ---------- Map key: what is on the map and what its colors mean ----------
  // The same entries as the PDF legend (each layer's legend()), for the layers switched on right now.
  // It folds to a single button; the choice is remembered in this browser. Hidden on the PDF screen.
  const KEY_OPEN = "map-tool-key-open";
  const keyStore = {
    get: () => { try { return localStorage.getItem(KEY_OPEN); } catch (e) { return null; } },
    set: v => { try { localStorage.setItem(KEY_OPEN, v); } catch (e) { /* storage blocked: not remembered */ } }
  };
  const MapKey = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      const el = L.DomUtil.create("section", "map-key");
      el.setAttribute("aria-label", "Map key");
      el.innerHTML = `<button class="mk-head" type="button" aria-expanded="true" aria-controls="mk-body"><span>Map key</span><i aria-hidden="true"></i></button>
        <div class="mk-body" id="mk-body"></div>`;
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      return el;
    }
  });
  const mapKey = new MapKey().addTo(map);
  const keyEl = mapKey.getContainer(), keyBody = keyEl.querySelector(".mk-body"), keyBtn = keyEl.querySelector(".mk-head");
  function setKeyOpen(open, save = false) {
    keyEl.classList.toggle("is-open", open);
    keyBtn.setAttribute("aria-expanded", String(open));
    keyBody.hidden = !open;
    if (save) keyStore.set(open ? "1" : "0");
  }
  // Starts folded to one button, so it doesn't cover the map; it opens if the visitor opened it before.
  // On phones it is hidden (explore.css): the legends are in More → Layers.
  setKeyOpen(keyStore.get() === "1");
  keyBtn.addEventListener("click", () => setKeyOpen(!keyEl.classList.contains("is-open"), true));

  function renderKey() {
    const on = active();
    keyBtn.querySelector("span").textContent = on.length ? `Map key · ${on.length} on` : "Map key";
    keyBody.innerHTML = (on.length ? on.map(l => {
      // Neighborhood colors: the color ramp and swatches only (its long note stays in the panel).
      const items = l.id === "tract" ? `<li class="mk-wide"><div class="tract-legend">${$("tract-legend").innerHTML}</div></li>` : l.legend();
      const name = labelOf(l);
      return `<div class="mk-layer"><div class="mk-row"><h4>${esc(name)}${l.when ? ` <small>${esc(l.when())}</small>` : ""}</h4>` +
        `<button class="mk-off" type="button" data-off="${esc(l.id)}" aria-label="Turn off ${esc(name)}">Turn off</button></div><ul>${items}</ul></div>`;
    }).join("") : `<p class="mk-empty">Nothing is switched on.</p>`) +
      `<button class="mk-more" type="button" data-layers>Turn layers on or off →</button>`;
  }
  // Turning a layer off from the key does exactly what its own control in the panel does, so the share link,
  // the "n on" badges and the PDF all follow.
  function turnOff(id) {
    const fire = el => el.dispatchEvent(new Event("change", { bubbles: true }));
    if (TOGGLES.includes(id)) { const box = $(`toggle-${id}`); if (box?.checked) { box.checked = false; fire(box); } }
    else if (id === "tract") SCORE.setView("off");
    else if (id === "county" || id === "bg") { const sel = $(`${id}-var`); if (sel.value) { sel.value = ""; fire(sel); } }
    else if (id === "zip") ZIP.clear();
    renderKey();
    keyBtn.focus();                                  // the button that was pressed is gone; keep focus in the key
  }
  keyBody.addEventListener("click", e => {
    const off = e.target.closest("[data-off]");
    if (off) return turnOff(off.dataset.off);
    if (e.target.closest("[data-layers]")) {
      if (window.panelUI?.show) window.panelUI.show("tab-layers");
      else $("tab-layers")?.click();
    }
  });
  let keyTimer = 0;
  const refreshKey = () => { clearTimeout(keyTimer); keyTimer = setTimeout(renderKey, 60); };
  document.querySelector(".panel").addEventListener("change", refreshKey);
  ["score:change", "score:ready", "time:change", "zip:change"].forEach(ev => document.addEventListener(ev, refreshKey));
  renderKey();

  // ---------- Start: restore the linked view, then keep the URL current ----------
  restore().then(q => {
    restoring = false;
    if (location.hash.slice(1)) writeHash(true);
    // #…&export=1 opens the PDF page; before=, after= (YYYY-MM) and sources=1 set its options.
    if (q.get("export") === "1") {
      if (q.get("paper")) $("ex-paper").value = q.get("paper");
      if (q.get("orient")) $("ex-orient").value = q.get("orient");
      if (q.get("title")) $("ex-title").value = q.get("title");
      if (q.get("notes")) $("ex-notes").value = q.get("notes");
      askedQ = q;
      openExport();
    }
  });
})();
