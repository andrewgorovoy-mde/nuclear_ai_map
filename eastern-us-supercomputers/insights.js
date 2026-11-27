// =====================================================================================
//  INSIGHTS — the "What changed" cards on the one-page before/after PDF.
//  Loaded after zip-search.js, before map-tool.js. Shares the inline script's globals
//  (xr, XR_SITES, dateKey, fmtDate, monthLabel, dataUrl) and SCORE.
//
//  Every card is computed from the map's own data for the area on the page. Nothing is generated.
//  Wording rules (Nov 27, 2026, for the community one-pager):
//   - Direction words come from the numbers, by fixed thresholds: "went up", "went down", "about the same".
//     No stronger words. If the data show no rise, the card says so.
//   - Each count says what kind of claim it is (court filing, state regulator, permit, aerial photos).
//   - "Near" is never left vague: distances are given in miles.
//   - School rates stay within one state and are set against the school's own county,
//     because Tennessee and Mississippi count chronic absence differently.
// =====================================================================================
const INSIGHTS = (() => {
  const KM_MI = 0.621371;
  const MAX_CARDS = 4;
  const SITE = {
    colossus1: { name: "Colossus 1", the: "the Colossus 1 turbines", place: "Memphis (Boxtown)", state: "TN" },
    colossus2: { name: "Colossus 2", the: "the Colossus 2 data center", place: "Whitehaven", state: "TN" },
    southaven: { name: "Southaven", the: "the Southaven turbines", place: "Southaven", state: "MS" }
  };
  const STATE_NAME = { TN: "Tennessee", MS: "Mississippi" };

  // ---------- small helpers ----------
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const km = ([a, b], [c, d]) => {
    const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  };
  const mi = k => { const m = k * KM_MI; return `${m < 10 ? m.toFixed(1) : Math.round(m)} mi`; };
  const miRange = ks => { const a = mi(Math.min(...ks)), b = mi(Math.max(...ks)); return a === b ? a : `${a.replace(" mi", "")}–${b}`; };
  const pct = x => `${Math.round(x)}%`;
  const yearOf = m => +m.slice(0, 4);
  const endOf = m => `${m}-31`;
  // Direction from the numbers only. `tol` is the change treated as "about the same".
  const dir = (b, a, tol) => (a - b > tol ? "up" : b - a > tol ? "down" : "same");
  const said = { up: "went up", down: "went down", same: "stayed about the same" };
  const yearSpan = ys => (ys.length === 1 ? `${ys[0]}` : `${ys[0]}–${ys.at(-1)}`);

  // ---------- data the map loads only when a layer is switched on ----------
  let schools = null, monitors = null, loading = null;
  const getJson = u => fetch(dataUrl(u)).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
  function load() {
    return (loading ||= Promise.all([
      getJson("data/schools.geojson").then(d => { schools = d; }).catch(e => console.warn("Schools unavailable:", e)),
      getJson("data/air-monitors.geojson").then(d => { monitors = d; }).catch(e => console.warn("Monitors unavailable:", e))
    ]));
  }

  // ---------- the area on the page ----------
  // xAI sites inside the frame, and the one the cards are about (closest to the middle; the closest overall if none is in view).
  function area(bounds) {
    const inView = Object.keys(SITE).filter(s => bounds.pad(0.02).contains(XR_SITES[s].ll));
    const c = bounds.getCenter(), mid = [c.lat, c.lng];
    const pool = inView.length ? inView : Object.keys(SITE);
    const focus = pool.slice().sort((a, b) => km(mid, XR_SITES[a].ll) - km(mid, XR_SITES[b].ll))[0];
    // Turbines are at Colossus 1 and Southaven; Colossus 2 is powered from Southaven, so a frame on Colossus 2 is about Southaven's turbines.
    const plant = focus === "colossus2" ? "southaven" : focus;
    return { inView, focus, plant, outOfView: !inView.length, mid };
  }
  // Census tracts (neighborhoods) with residents whose centre is in the frame.
  const tractsIn = bounds => Object.entries(SCORE.S.meta.tracts || {})
    .filter(([g, t]) => SCORE.resident(g) && bounds.contains([t.lat, t.lng])).map(([g]) => g);

  // ---------- 1. gas turbines on record ----------
  const RANK = { observed: 4, regulator_stated: 3, permitted: 2, reported: 1, alleged: 0 };
  const SAYS = { alleged: "according to a court filing", observed: "seen in aerial photos", regulator_stated: "by the state regulator's count", reported: "reported in the news", permitted: "permitted" };
  function turbines(ctx) {
    const sites = ["southaven", "colossus1"].filter(s => ctx.a.inView.includes(s) || (s === "southaven" && ctx.a.inView.includes("colossus2")));
    if (!sites.length) return null;
    const upto = (s, m) => xr.counts.filter(c => c.site === s && dateKey(c.date) <= endOf(m));
    if (sites.every(s => !upto(s, ctx.after).length)) return null;
    const before = sites.reduce((n, s) => n + upto(s, ctx.before).length, 0);
    const lines = [], after = [];
    sites.forEach(s => {
      const rec = upto(s, ctx.after);
      if (!rec.length) return;
      const permit = rec.filter(c => c.kind === "permit").at(-1);
      if (s === "southaven") {
        const head = rec.filter(c => c.kind === "inventory").at(-1) || rec.filter(c => c.kind === "report").at(-1);
        if (!head) return;
        const retire = xr.milestones.find(m => /retire/i.test(m.label) && dateKey(m.date) <= endOf(ctx.after));
        lines.push(`Southaven: ${head.count} ${head.kind === "inventory" ? "mobile turbines brought in" : "turbines"} by ${fmtDate(head.date)} (${head.kind === "inventory" ? "state regulator's count" : SAYS[head.status] || "on record"}` +
          `${permit ? `; a permit allows ${permit.count} permanent ones` : ""}${retire ? `; retirements began ${fmtDate(retire.date.slice(0, 7))}` : ""}).`);
        after.push({ v: head.count, l: "Southaven" });
      } else {
        const peak = rec.filter(c => c.kind !== "permit").reduce((b, c) => (!b || c.count > b.count || (c.count === b.count && RANK[c.status] > RANK[b.status]) ? c : b), null);
        if (!peak) return;
        lines.push(`Colossus 1: up to ${peak.count} in ${fmtDate(peak.date.slice(0, 7))} (${SAYS[peak.status] || "on record"})${permit ? `; its permit allows ${permit.count}` : ""}.`);
        after.push({ v: peak.count, l: "Colossus 1, peak" });
      }
    });
    if (!after.length) return null;
    return {
      id: "turbines", topic: "Gas turbines", layers: ["xai", "counts", "plants"],
      before: [{ v: before ? "on record" : 0, l: monthLabel(ctx.before) }], after,
      text: `${before ? "" : `None on record in ${monthLabel(ctx.before)}. `}${lines.join(" ")}`,
      source: "MDEQ Agreed Order; NAACP v. X.AI complaint; SELC photos; permits"
    };
  }

  // ---------- 2. fossil-fuel power near homes (the map's distance-weighted input) ----------
  function fossil(ctx) {
    const d = SCORE.S.inputs.generation_proximity;
    if (!d) return null;
    const yb = String(yearOf(ctx.before));
    const ya = Object.keys(d.years).filter(y => +y > +yb && +y <= yearOf(ctx.after)).sort().at(-1);
    if (!ya || !d.years[yb]) return null;
    const gs = tractsIn(ctx.bounds).filter(g => d.years[yb][g] != null && d.years[ya][g] != null);
    if (gs.length < 3) return null;
    const b = mean(gs.map(g => d.years[yb][g])), a = mean(gs.map(g => d.years[ya][g]));
    if (a < 1 && b < 1) return null;                        // no fossil-fuel power near these neighborhoods either year
    const rose = gs.filter(g => d.years[ya][g] - d.years[yb][g] > 1).length;
    const ratio = b >= 1 ? a / b : null;
    const where = `the ${gs.length} neighborhoods on this map`;
    let text;
    if (ratio == null) text = `In ${yb} there was almost no fossil-fuel power near ${where}. By ${ya} there was.`;
    else if (ratio >= 1.1) text = `Fossil-fuel power near homes in ${where} was ${ratio.toFixed(1)} times its ${yb} level by ${ya}. It went up in ${rose} of them.`;
    else if (ratio <= 0.9) text = `Fossil-fuel power near homes in ${where} fell to ${Math.round(ratio * 100)}% of its ${yb} level by ${ya}.`;
    else text = `Fossil-fuel power near homes in ${where} stayed about the same from ${yb} to ${ya}.`;
    return {
      id: "fossil", topic: "Power plants near homes", layers: ["plants", "xai", "tract:generation_proximity"],
      before: [{ v: ratio == null ? "≈0" : "1×", l: yb }], after: [{ v: ratio == null ? "new" : `${ratio.toFixed(1)}×`, l: ya }],
      text: `${text} Counts plants and turbines within 5 miles; closer ones count more.`,
      source: "EIA Form 860 and the map's turbine record", status: "estimated"
    };
  }

  // ---------- 3. chronic absenteeism at the closest schools ----------
  function absenteeism(ctx) {
    if (!schools) return null;
    const site = ctx.a.focus, st = SITE[site].state;
    const labels = schools.properties.school_years?.[st] || {};
    const ys = Object.keys(labels).map(Number).sort((x, y) => x - y);
    const yb = ys.filter(y => y <= yearOf(ctx.before)).at(-1), ya = ys.filter(y => y > yearOf(ctx.before) && y <= yearOf(ctx.after)).at(-1);
    if (!yb || !ya) return null;
    const near = schools.features
      .filter(f => f.properties.state === st && f.properties.chronic_absent_pct?.[yb] != null && f.properties.chronic_absent_pct?.[ya] != null)
      .map(f => ({ p: f.properties, k: km(XR_SITES[site].ll, [f.geometry.coordinates[1], f.geometry.coordinates[0]]) }))
      .sort((x, y) => x.k - y.k).slice(0, 5);
    if (near.length < 3) return null;
    const cm = schools.properties.county_mean_pct || {};
    const b = mean(near.map(s => s.p.chronic_absent_pct[yb])), a = mean(near.map(s => s.p.chronic_absent_pct[ya]));
    const counties = [...new Set(near.map(s => s.p.county))];
    const cb = counties.map(c => cm[c]?.[yb]?.mean).filter(x => x != null), ca = counties.map(c => cm[c]?.[ya]?.mean).filter(x => x != null);
    const delta = a - b, d1 = dir(b, a, 2);
    const relative = Math.abs(delta) >= 2 && b > 0 ? ` (${Math.abs(Math.round(delta))} points, ${Math.abs(Math.round(delta / b * 100))}% ${delta > 0 ? "higher" : "lower"})` : "";
    let county = "";
    if (cb.length && ca.length) {
      const mb = mean(cb), ma = mean(ca), gap = delta - (ma - mb);
      const cname = counties.length === 1 ? counties[0].replace(/, (TN|MS)$/, "") : "their counties";
      county = ` ${cname} average: ${pct(mb)} to ${pct(ma)}` +
        // Compared with the county's own change (for absence, lower is better), so it holds whether rates rose or fell.
        (gap > 2 ? ", so these schools did worse than the county." : gap < -2 ? ", so these schools did better than the county." : ".");
    }
    return {
      id: "schools", topic: "School absenteeism", layers: ["schools", "tract:absenteeism"],
      before: [{ v: pct(b), l: labels[yb] }], after: [{ v: pct(a), l: labels[ya] }],
      text: `At the ${near.length} ${STATE_NAME[st]} schools closest to ${SITE[site].the} (${miRange(near.map(s => s.k))} away), chronic absence ${said[d1]}: ` +
        `${pct(b)} of students on average in ${labels[yb]}, ${pct(a)} in ${labels[ya]}${relative}.${county} Absence has many causes.`,
      source: st === "TN" ? "Tennessee Dept. of Education" : "Mississippi Dept. of Education Report Card"
    };
  }

  // ---------- 4. official air monitoring ----------
  const SMOKE_YEAR = "2023";                     // Canadian wildfire smoke raised PM2.5 region-wide
  function air(ctx) {
    if (!monitors) return null;
    const site = ctx.a.plant, ll = XR_SITES[site].ll, yb = yearOf(ctx.before), ya = yearOf(ctx.after);
    const all = monitors.features.map(f => ({ p: f.properties, k: km(ll, [f.properties.lat, f.properties.lng]) })).sort((x, y) => x.k - y.k);
    if (!all.length) return null;
    const complete = (rec, y0, y1) => Object.entries(rec || {})
      .filter(([y, r]) => +y >= y0 && +y <= y1 && r?.completeness === "complete" && r.mean != null).sort(([x], [y]) => x - y);
    const pm = all.find(m => complete(m.p.pollutants.pm25, 2019, ya).length);
    if (!pm) return null;
    const pb = complete(pm.p.pollutants.pm25, 2019, yb), pa = complete(pm.p.pollutants.pm25, yb + 1, ya);
    const name = pm.p.name.replace(/\s+(Station|site|Monitor)$/i, "").replace(/^Near Road Site at /, "near-road site at ");
    const gap = all[0].k > 3 / KM_MI ? `No EPA air monitor is within 3 miles of ${SITE[site].the}. ` : "";
    let reading;
    if (!pb.length) reading = "";
    else if (!pa.length) reading = ` It has no complete year of fine-particle (PM2.5) readings since ${yb}, so no after comparison is possible.`;
    else {
      // 2023 was a wildfire-smoke year across the region, so a direction word is used only if it holds
      // with and without 2023 in the baseline, and only past 5% (ordinary year-to-year swing).
      const b = mean(pb.map(([, r]) => +r.mean)), a = mean(pa.map(([, r]) => +r.mean));
      const pb2 = pb.filter(([y]) => y !== SMOKE_YEAR), b2 = pb2.length && pb2.length < pb.length ? mean(pb2.map(([, r]) => +r.mean)) : null;
      const d1 = dir(b, a, b * 0.05), d2 = b2 == null ? d1 : dir(b2, a, b2 * 0.05);
      const word = d1 === d2 ? said[d1] : said.same;
      const smoke = b2 != null && Math.abs(b - b2) >= 0.2 ? ` (${b2.toFixed(1)} leaving out smoky ${SMOKE_YEAR})` : "";
      reading = ` Fine particles (PM2.5) there ${word}: ${b.toFixed(1)} µg/m³ on average in ${yearSpan(pb.map(([y]) => y))}${smoke}, ${a.toFixed(1)} in ${yearSpan(pa.map(([y]) => y))}.`;
    }
    const b = pb.length ? mean(pb.map(([, r]) => +r.mean)) : null, a = pa.length ? mean(pa.map(([, r]) => +r.mean)) : null;
    return {
      id: "air", topic: "Air monitoring", layers: ["air", "monitors"],
      before: [{ v: b == null ? "—" : b.toFixed(1), l: pb.length ? `PM2.5, ${yearSpan(pb.map(([y]) => y))}` : "PM2.5" }],
      after: [{ v: a == null ? "no data" : a.toFixed(1), l: pa.length ? `PM2.5, ${yearSpan(pa.map(([y]) => y))}` : `since ${yb}` }],
      text: `${gap}The closest EPA monitor measuring fine particles is ${mi(pm.k)} ${gap ? "away" : `from ${SITE[site].the}`} (${name}).${reading}`,
      source: "U.S. EPA AirData, complete years only"
    };
  }

  // ---------- 5. permits, hearings and legal actions ----------
  const COURT = /court|appeal|notice/i, PERMIT = /permit|order|vote|hearing|rule/i;
  function legal(ctx) {
    const sites = ctx.a.inView.flatMap(s => (s === "colossus2" ? ["colossus2", "southaven"] : [s]));
    if (!sites.length) return null;
    const about = e => xr.juris.has(e.jurisdiction) && (!e.site || sites.includes(e.site));
    const by = m => xr.events.filter(e => about(e) && dateKey(e.date) <= endOf(m));
    const b = by(ctx.before), a = by(ctx.after);
    if (!a.length) return null;
    const court = a.filter(e => COURT.test(e.type)).length, permits = a.filter(e => !COURT.test(e.type) && PERMIT.test(e.type)).length;
    const latest = a.filter(e => COURT.test(e.type) || PERMIT.test(e.type)).at(-1);
    const clause = latest && latest.title.split(/[.:;]/)[0].trim();
    const kinds = [court && `${court} lawsuits, appeals or rulings`, permits && `${permits} permits, votes or hearings`].filter(Boolean).join(" and ");
    return {
      id: "legal", topic: "Permits and legal actions", layers: ["decisions"],
      before: [{ v: b.length, l: monthLabel(ctx.before) }], after: [{ v: a.length, l: monthLabel(ctx.after) }],
      text: `${b.length ? `${b.length} on record by ${monthLabel(ctx.before)}` : `None on record by ${monthLabel(ctx.before)}`}; ${a.length} by ${monthLabel(ctx.after)}${kinds ? `: ${kinds}` : ""}.` +
        (clause ? ` Latest (${fmtDate(latest.date)}, ${latest.actor.replace(/\s*\(.*\)$/, "")}): ${clause}.` : "") + " Filings are allegations, not findings.",
      source: "Court dockets; MDEQ; Shelby County Health Dept.; TVA Board"
    };
  }

  const BUILDERS = [turbines, fossil, absenteeism, air, legal];

  // Every card that can be computed for this frame and these dates, in page order,
  // with `suggested` set for the cards that match the layers on the map.
  function build({ bounds, before, after, on }) {
    const ctx = { bounds, before, after, a: area(bounds) };
    const cards = BUILDERS.map(f => { try { return f(ctx); } catch (e) { console.warn("Insight failed:", f.name, e); return null; } }).filter(Boolean);
    cards.forEach(c => { c.suggested = c.layers.some(l => on.has(l)); });
    // The turbines are what "before and after" means here, so that card is always suggested.
    cards.forEach(c => { if (c.id === "turbines") c.suggested = true; });
    return { cards, area: ctx.a };
  }

  return { load, build, MAX_CARDS, SITE, km, mi };
})();
