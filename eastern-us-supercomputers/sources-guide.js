// =====================================================================================
//  SOURCES TAB — every source on the map: what it is, what kind of source, which years, and why it is here.
//  Loaded after score.js. Neighborhood (tract) sources take their link, kind and years from the input files
//  themselves (data/inputs/*.json), so a new input shows up here on its own. Only the one-line "why"
//  and the non-tract layers are written by hand below. Caveats reuse wording already on the map.
// =====================================================================================
(() => {
  const $ = id => document.getElementById(id);
  const root = $("source-guide");
  if (!root) return;

  // Same groups and order as the Layers tab.
  const GROUPS = [
    ["health", "Health"], ["air", "Air pollution"], ["noise", "Noise"], ["infrastructure", "Power plants and turbines"],
    ["income", "Income, poverty and race"], ["legal", "Legal activity"], ["land", "Land and water"], ["basics", "ZIPs and base map"]
  ];
  const KIND = { official: "Official", secondary: "Secondary", community: "Community", self_reported: "Self-reported", derived: "Derived" };
  const NAACP = "https://storage.courtlistener.com/recap/gov.uscourts.msnd.52261/gov.uscourts.msnd.52261.1.0.pdf";

  // `inputs`: tract inputs this source feeds (years, link and kind are read from those files).
  // `also`: other map layers that use the same source.
  const SPEC = [
    { key: "places", group: "health", inputs: ["asthma", "cancer", "copd"], name: "CDC PLACES", why: "Estimates of adult asthma, cancer and COPD for every neighborhood." },
    { key: "asthma_er", group: "health", inputs: ["asthma_er"], name: "CDC Environmental Public Health Tracking Network", why: "Emergency visits for asthma, by neighborhood." },
    { key: "absenteeism", group: "health", inputs: ["absenteeism"], also: ["Schools"], name: "Tennessee and Mississippi school data", why: "Published every year, including after xAI arrived.", caveat: "A weak stand-in for respiratory health: absence has many causes." },
    { key: "pm25_model", group: "air", inputs: ["pm25_model", "o3_model"], name: "EPA air pollution models (downscaler)", why: "Modeled fine particles and ozone for every neighborhood." },
    { key: "no2_satellite", group: "air", inputs: ["no2_satellite"], name: "Satellite NO₂ (TROPOMI, NASA)", why: "Nitrogen dioxide over every neighborhood, every year since 2019: the only air record that covers both before and after xAI arrived.", caveat: "Measured over the whole column of air, not at ground level, and it cannot tell sources apart. 2026 covers January to September only." },
    { key: "monitor_gap", group: "air", inputs: ["monitor_gap"], also: ["Regulatory monitors near Memphis", "Air-quality readings, TVA area (2025)"], name: "EPA AirData", why: "Official monitor readings, and how far each neighborhood is from a working monitor.", caveat: "No NO₂, SO₂, formaldehyde or PM2.5 monitor near either site; the nearest is about 14.5 km from Colossus 1." },
    { key: "purpleair", group: "air", name: "PurpleAir community sensors", url: "https://map.purpleair.com/", kinds: ["community"], years: "2024–2026", also: ["Community air sensors (PurpleAir)"], why: "Independent PM2.5 readings near Colossus 1 and the Southaven turbines, month by month.", caveat: "Community sensors, not regulatory monitors. Values cannot be compared directly with EPA standards, and they are not part of the score." },
    { key: "noise", group: "noise", inputs: ["noise"], also: ["Noise map (2022)"], name: "U.S. DOT National Transportation Noise Map", why: "Background noise from roads, rail and planes.", caveat: "Cannot show turbine or industrial noise." },
    { key: "generation_proximity", group: "infrastructure", inputs: ["generation_proximity"], kinds: ["official", "derived"], name: "Plants and turbines nearby (computed for this map)", why: "How much fossil-fuel capacity, including xAI's turbines, sits near each neighborhood.", caveat: "After 2025 it uses EIA's 2025 plant data, and turbines use the latest record at each site, with a permit counted as its permitted units." },
    { key: "mdeq", group: "infrastructure", name: "MDEQ Agreed Order with MZX Tech (xAI)", url: "https://opcgis.deq.state.ms.us/ensearchonline/get_doc.aspx?dt=order&id=1862315", kinds: ["official"], years: "Aug 2025 – Jul 2026", why: "Mississippi's dated inventory of xAI's turbines at Southaven, and the retirement schedule.", caveat: "Counts units added; how many still run after retirements began is not yet transcribed." },
    { key: "naacp", group: "infrastructure", name: "NAACP v. X.AI Corp., complaint (N.D. Miss.)", url: NAACP, kinds: ["official"], years: "Apr 2026", also: ["Colossus 3"], why: "Turbine counts at Colossus 1, and the planned Colossus 3 site.", caveat: "Allegations, not findings." },
    { key: "turbines", group: "infrastructure", name: "Turbine counts record (this map)", url: "data/turbines.json", kinds: ["official", "secondary"], years: "Aug 2024 – Jul 2026", also: ["Turbine counts"], why: "Every turbine count on the map, each tagged with its kind of claim and linked to its own source." },
    { key: "eia", group: "infrastructure", name: "U.S. EIA Form 860", url: "https://www.eia.gov/electricity/data/eia860/", kinds: ["official"], years: "through 2025", also: ["Power plants"], why: "Every power plant in the TVA area, and when each unit came online or retired.", caveat: "Retirements recorded only since 1995." },
    { key: "campd", group: "infrastructure", name: "EPA Clean Air Markets", url: "https://campd.epa.gov/", kinds: ["official"], years: "2025", why: "Each plant's 2025 emissions, in its details." },
    { key: "hifld", group: "infrastructure", name: "HIFLD transmission lines", url: "https://hifld-geoplatform.hub.arcgis.com/", kinds: ["official"], years: "today", also: ["Powerlines"], why: "High-voltage powerlines across the TVA area.", caveat: "Present-day network; most build years are estimates, so the timeline does not use them." },
    { key: "osm", group: "infrastructure", name: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright", kinds: ["community"], years: "today", also: ["Substations"], why: "Where substations are.", caveat: "Volunteer-mapped; most have no build date." },
    { key: "tva", group: "infrastructure", name: "TVA power service area", url: "https://www.tva.com/", kinds: ["official"], years: "Dec 2016", why: "Where TVA supplies power. The TVA board must approve any single load over 100 MW." },
    { key: "income", group: "income", inputs: ["income", "poverty", "black_pct"], also: ["Counties across the TVA area"], name: "U.S. Census Bureau, American Community Survey", why: "Income, poverty and race for every neighborhood.", caveat: "Survey estimates with margins of error. Race is shown for context, never scored." },
    { key: "legal_activity", group: "legal", inputs: ["legal_activity"], also: ["Permits and legal decisions"], name: "Decisions record (this map)", why: "Every vote, permit, filing and ruling about the sites, each linked to its own source.", caveat: "Filings are allegations, not findings. Entries checked only from an excerpt say so." },
    { key: "tiger", group: "legal", name: "U.S. Census Bureau TIGERweb", url: "https://tigerweb.geo.census.gov/", kinds: ["official"], years: "2020", also: ["Who has authority"], why: "City and county lines, and the census tracts behind every neighborhood value." },
    { key: "kingston", group: "land", name: "EPA: TVA Kingston coal ash release", url: "https://www.epa.gov/node/133797", kinds: ["official"], years: "2008", why: "The 2008 coal-ash spill at TVA's Kingston plant." },
    { key: "allen", group: "land", name: "Mississippi Free Press: Allen coal ash", url: "https://www.mississippifreepress.org/from-memphis-to-tunica-concerns-about-tvas-coal-ash-contamination-remediation-plans/", kinds: ["secondary"], years: "2021", why: "Arsenic found under TVA's closed Allen plant in Memphis.", caveat: "The extent of aquifer contamination is disputed." },
    { key: "usgs", group: "land", name: "USGS National Water Information System", url: "https://waterdata.usgs.gov/nwis", kinds: ["official"], years: "varies by well", why: "Water levels in the Memphis aquifer.", caveat: "No well shows what any one user withdraws." },
    { key: "imagery", group: "land", name: "Esri World Imagery", url: "https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9", kinds: ["secondary"], years: "current", also: ["Satellite patches"], why: "Satellite views of power plants and the xAI sites." },
    { key: "zcta", group: "basics", name: "U.S. Census Bureau ZIP Code Tabulation Areas", url: "https://www.census.gov/programs-surveys/geography/guidance/geo-areas/zctas.html", kinds: ["official"], years: "2020", why: "The ZIP search.", caveat: "These approximate ZIP codes; PO-box ZIPs have none." },
    { key: "basemap", group: "basics", name: "Esri Light Gray Canvas and U.S. state outlines", url: "https://www.arcgis.com/home/item.html?id=291da5eab3a0412593b66d384379f89f", kinds: ["secondary"], why: "The base map." }
  ];

  const kindsOf = tier => String(tier || "").toLowerCase().split("+").map(t => t.trim().replace(/[\s-]+/g, "_")).filter(t => KIND[t]);
  const firstSentence = t => (String(t || "").match(/^.*?[.!?](?=\s|$)/) || [String(t || "")])[0].trim();

  function entries() {
    const inputs = typeof SCORE !== "undefined" && SCORE.S.ready ? SCORE.S.inputs : {};
    const used = new Set();
    const out = SPEC.map(sp => {
      const ds = (sp.inputs || []).map(id => inputs[id]).filter(Boolean);
      ds.forEach(d => used.add(d.id));
      const years = sp.years || (ds.length ? SCORE.yearsText(ds.flatMap(d => Object.keys(d.years))) : "");
      const url = sp.url || ds.find(d => /^https?:/.test(d.source?.url || ""))?.source.url || ds[0]?.source?.url || "";
      return {
        ...sp, years, url,
        kinds: sp.kinds || [...new Set(ds.flatMap(d => kindsOf(d.source?.tier)))],
        uses: [...ds.map(d => d.label), ...(sp.also || [])],
        caveat: sp.caveat || firstSentence(ds[0]?.notes?.[0])
      };
    });
    // Inputs no entry above names (a new data source): listed from their own files.
    Object.values(inputs).filter(d => !used.has(d.id)).forEach(d => out.push({
      key: d.id, group: d.category === "context" ? "income" : d.category, name: d.source?.name || d.label,
      url: d.source?.url || "", kinds: kindsOf(d.source?.tier), years: SCORE.yearsText(Object.keys(d.years)),
      why: d.label, uses: [d.label], caveat: firstSentence(d.notes?.[0])
    }));
    return out;
  }

  function render() {
    const all = entries();
    root.innerHTML = GROUPS.map(([g, title]) => {
      const items = all.filter(e => e.group === g);
      if (!items.length) return "";
      return `<section class="sg-group"><h3>${esc(title)}</h3><ul class="sg-list">${items.map(e => `
        <li class="sg-item" id="src-${esc(e.key)}">
          <div class="sg-head">${e.url ? `<a class="sg-name" href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)} <span aria-hidden="true">↗</span></a>` : `<span class="sg-name">${esc(e.name)}</span>`}
            ${e.years ? `<span class="sg-years">${esc(e.years)}</span>` : ""}</div>
          <div class="sg-kinds">${e.kinds.map(k => `<span class="kind kind--${k}">${KIND[k]}</span>`).join("")}</div>
          <p class="sg-why">${esc(e.why)}</p>
          ${e.uses?.length ? `<p class="sg-uses">On the map: ${e.uses.map(esc).join(" · ")}</p>` : ""}
          ${e.caveat ? `<p class="sg-caveat">${esc(e.caveat)}</p>` : ""}
        </li>`).join("")}</ul></section>`;
    }).join("");
  }
  render();
  document.addEventListener("score:ready", render);

  // A source chip in Layers opens its entry here.
  document.addEventListener("click", e => {
    const chip = e.target.closest("[data-src]");
    if (!chip) return;
    const tab = $("tab-sources");
    if (tab.getAttribute("aria-selected") !== "true") tab.click();
    const item = $(`src-${chip.dataset.src}`);
    if (!item) return;
    requestAnimationFrame(() => {
      item.scrollIntoView({ block: "center", behavior: "smooth" });
      item.classList.remove("flash"); void item.offsetWidth; item.classList.add("flash");
    });
  });
})();
