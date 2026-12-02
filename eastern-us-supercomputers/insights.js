// =====================================================================================
//  INSIGHTS — the "What changed" cards: on the ZIP answer card (zip-search.js) and the one-page PDF.
//  Loaded after score.js, before zip-search.js and map-tool.js. Shares map-core.js's globals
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
//
//  Each card also carries `viz` for the screen (zip-search.js draws it; the PDF uses `text`):
//    { chip, tone, rows | cols | series, max, limit?, key?, say, more }
//    rows: horizontal bars; cols: one column per year or month; series: one monthly strip per site.
//  Every bar starts at zero. The chip says whether it's a little or a lot, by the same thresholds as the text.
//  On screen a card is a title, the chip, the chart and `say`: one plain sentence, the way you'd tell a neighbour.
//  Everything else (what it is, why it matters, the exact numbers, the caveats) is in `more`, a list of
//  [lead, sentence] pairs shown in a popup when the reader taps "Learn more" (Dec 2, 2026: the cards had too much text).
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
  const yearsOf = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  // Official benchmarks used to say whether a number is high (fixed values, so the wording follows the data).
  //   EPA's yearly limit for fine particles (PM2.5): 9.0 µg/m³ (national standard, Feb 2024).
  //   EPA's yearly limit for nitrogen dioxide at ground level: 53 ppb. Satellite columns can't be compared with it.
  const EPA_PM25_YEAR = 9.0, EPA_NO2_YEAR = 53;
  const PM25_IS = "Fine particles (PM2.5): soot and dust small enough to get deep into your lungs and blood.";
  const times = v => `${v.toFixed(1)} times`;
  // The card's flag: what a resident should notice. tone "high" = unusual or above a limit; "ok" = within it.
  const flag = (text, tone = "") => ({ chip: text, tone });
  // A change as a chip: "+26%", "−3 pts", or "About the same" inside the tolerance.
  const pctChip = (b, a, tol) => (dir(b, a, tol) === "same" ? "About the same" : `${a > b ? "+" : "−"}${Math.abs(Math.round((a - b) / b * 100))}%`);

  // ---------- data the map loads only when a layer is switched on ----------
  let schools = null, monitors = null, sensors = null, no2sites = null, loading = null;
  const getJson = u => fetch(dataUrl(u)).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
  function load() {
    return (loading ||= Promise.all([
      getJson("data/schools.geojson").then(d => { schools = d; }).catch(e => console.warn("Schools unavailable:", e)),
      getJson("data/air-monitors.geojson").then(d => { monitors = d; }).catch(e => console.warn("Monitors unavailable:", e)),
      getJson("data/purpleair.geojson").then(d => { sensors = d; }).catch(e => console.warn("PurpleAir unavailable:", e)),
      getJson("data/no2-sites.json").then(d => { no2sites = d; }).catch(e => console.warn("Site NO2 unavailable:", e))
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
  const NOTE = { alleged: "court filing", observed: "aerial photos", regulator_stated: "state count", reported: "news", permitted: "permit" };
  function turbines(ctx) {
    const sites = ["southaven", "colossus1"].filter(s => ctx.a.inView.includes(s) || (s === "southaven" && ctx.a.inView.includes("colossus2")));
    if (!sites.length) return null;
    const upto = (s, m) => xr.counts.filter(c => c.site === s && dateKey(c.date) <= endOf(m));
    if (sites.every(s => !upto(s, ctx.after).length)) return null;
    const before = sites.reduce((n, s) => n + upto(s, ctx.before).length, 0);
    const lines = [], after = [], rows = [], permits = [];
    let retiring = null;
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
        rows.push({ label: "Southaven", value: head.count, note: `${head.kind === "inventory" ? "state count" : NOTE[head.status] || "on record"}, ${fmtDate(head.date.slice(0, 7))}` });
        if (permit) permits.push(`${permit.count} are permitted to stay at Southaven`);
        if (retire) { permits.push(`the temporary ones began coming out in ${fmtDate(retire.date.slice(0, 7))}`); retiring = fmtDate(retire.date.slice(0, 7)); }
      } else {
        const peak = rec.filter(c => c.kind !== "permit").reduce((b, c) => (!b || c.count > b.count || (c.count === b.count && RANK[c.status] > RANK[b.status]) ? c : b), null);
        if (!peak) return;
        lines.push(`Colossus 1: up to ${peak.count} in ${fmtDate(peak.date.slice(0, 7))} (${SAYS[peak.status] || "on record"})${permit ? `; its permit allows ${permit.count}` : ""}.`);
        after.push({ v: peak.count, l: "Colossus 1, peak" });
        rows.push({ label: "Colossus 1", value: peak.count, note: `${NOTE[peak.status] || "on record"}, ${fmtDate(peak.date.slice(0, 7))}` });
        if (permit && !(peak.count >= 2 * permit.count)) permits.push(`${permit.count} are permitted at Colossus 1`);
      }
    });
    if (!after.length) return null;
    // Flag a count at least twice what a permit allows (Colossus 1: 35 seen, 15 permitted).
    const c1 = sites.includes("colossus1") ? upto("colossus1", ctx.after) : [];
    const c1permit = c1.filter(c => c.kind === "permit").at(-1), c1peak = c1.filter(c => c.kind !== "permit").reduce((b, c) => (!b || c.count > b.count ? c : b), null);
    const over = c1permit && c1peak && c1peak.count >= 2 * c1permit.count ? { count: c1peak.count, permit: c1permit.count } : null;
    return {
      id: "turbines", topic: "Gas turbines", layers: ["xai", "counts", "plants"],
      before: [{ v: before ? "on record" : 0, l: monthLabel(ctx.before) }], after,
      text: `${before ? "" : `None on record in ${monthLabel(ctx.before)}. `}${lines.join(" ")}`,
      source: "MDEQ Agreed Order; NAACP v. X.AI complaint; SELC photos; permits",
      viz: { ...(over ? flag(`${over.count} seen, ${over.permit} allowed`, "high") : flag(before ? "Here before 2023" : "New since 2023", "high")),
        rows, max: Math.max(...rows.map(r => r.value)),
        say: over ? `Colossus 1 had up to ${over.count}, more than twice the ${over.permit} it was later allowed.`
          : before ? "Some were already here before 2023."
          : `There were none here before xAI.${retiring ? ` The temporary ones started coming out in ${retiring}.` : ""}`,
        more: [
          ["What they are", "Gas turbines burn natural gas to make electricity. xAI uses them to power its data centers."],
          ["Why it matters", "Burning gas puts nitrogen dioxide and other pollution into the air, which can irritate your lungs."],
          ["The numbers", `${lines.join(" ")}${permits.length ? ` ${permits.join("; ").replace(/^./, c => c.toUpperCase())}.` : ""}`]
        ] }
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
    const where = `the ${gs.length} neighborhoods ${ctx.areaName || "on this map"}`;
    let text;
    if (ratio == null) text = `In ${yb} there was almost no fossil-fuel power near ${where}. By ${ya} there was.`;
    else if (ratio >= 1.1) text = `Fossil-fuel power near homes in ${where} was ${ratio.toFixed(1)} times its ${yb} level by ${ya}. It went up in ${rose} of them.`;
    else if (ratio <= 0.9) text = `Fossil-fuel power near homes in ${where} fell to ${Math.round(ratio * 100)}% of its ${yb} level by ${ya}.`;
    else text = `Fossil-fuel power near homes in ${where} stayed about the same from ${yb} to ${ya}.`;
    return {
      id: "fossil", topic: "Power plants near homes", layers: ["plants", "xai", "tract:generation_proximity"],
      before: [{ v: ratio == null ? "≈0" : "1×", l: yb }], after: [{ v: ratio == null ? "new" : `${ratio.toFixed(1)}×`, l: ya }],
      text: `${text} Counts plants and turbines within 5 miles; closer ones count more.`,
      source: "EIA Form 860 and the map's turbine record", status: "estimated",
      viz: {
        ...(ratio == null ? flag("New", "high") : flag(ratio >= 2 ? (ratio >= 3 ? "More than tripled" : "More than doubled") : pctChip(1, ratio, 0.1), ratio >= 1.25 ? "high" : "")),
        ...(ratio == null ? {} : { max: Math.max(1, ratio), rows: [{ label: yb, value: 1, show: "1×", before: true }, { label: ya, value: ratio, show: `${ratio.toFixed(1)}×` }] }),
        say: ratio == null ? `There was almost none near homes here in ${yb}. Now there is.`
          : ratio >= 1.1 ? `There's ${times(ratio)} as much gas, coal and oil power near homes here as in ${yb}.`
          : ratio <= 0.9 ? `There's less gas, coal and oil power near homes here than in ${yb}.` : `About the same as in ${yb}.`,
        more: [
          ["What it is", "How much electricity is made from gas, coal and oil within 5 miles of where people live. Closer plants count more."],
          ["Why it matters", "Burning fuel pollutes the air, and the air is worst closest to where it's burned."],
          ["The numbers", `${text}`],
          ["Keep in mind", "It's an estimate. After 2025 it uses the latest federal list of power plants and the latest count or permit at each xAI site."]
        ]
      }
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
    let county = "", countyNow = null;
    if (cb.length && ca.length) {
      const mb = mean(cb), ma = mean(ca), gap = delta - (ma - mb);
      countyNow = ma;
      const cname = counties.length === 1 ? counties[0].replace(/, (TN|MS)$/, "") : "their counties";
      county = ` ${cname} average: ${pct(mb)} to ${pct(ma)}` +
        // Compared with the county's own change (for absence, lower is better), so it holds whether rates rose or fell.
        (gap > 2 ? ", so these schools did worse than the county." : gap < -2 ? ", so these schools did better than the county." : ".");
    }
    return {
      id: "schools", topic: "Students missing school", layers: ["schools", "tract:absenteeism"],
      before: [{ v: pct(b), l: labels[yb] }], after: [{ v: pct(a), l: labels[ya] }],
      text: `At the ${near.length} ${STATE_NAME[st]} schools closest to ${SITE[site].the} (${miRange(near.map(s => s.k))} away), chronic absence ${said[d1]}: ` +
        `${pct(b)} of students on average in ${labels[yb]}, ${pct(a)} in ${labels[ya]}${relative}.${county} Absence has many causes.`,
      source: st === "TN" ? "Tennessee Dept. of Education" : "Mississippi Dept. of Education Report Card",
      viz: {
        ...(countyNow == null ? flag(d1 === "same" ? "About the same" : `${delta > 0 ? "+" : "−"}${Math.abs(Math.round(delta))} pts`)
          : a - countyNow > 2 ? flag("More than the county", "high") : countyNow - a > 2 ? flag("Fewer than the county", "ok") : flag("Same as the county")),
        max: 100,
        rows: [{ label: labels[yb], value: b, show: pct(b), before: true }, { label: labels[ya], value: a, show: pct(a) }],
        say: `About 1 in ${Math.max(2, Math.round(100 / a))} kids at the closest schools missed about 18 days of school or more in ${labels[ya]}.`,
        more: [
          ["What it is", "A student is chronically absent if they miss 10% or more of the school year, about 18 days."],
          ["Why it matters", "Asthma is one of the main health reasons kids miss school. But kids miss school for many reasons, so this can't show what xAI did."],
          ["The numbers", `At the ${near.length} ${STATE_NAME[st]} schools closest to ${SITE[site].the} (${miRange(near.map(s => s.k))} away): ${pct(b)} of students in ${labels[yb]}, ${pct(a)} in ${labels[ya]}.${county}`]
        ]
      }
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
      id: "air", topic: "Official air monitor", layers: ["air", "monitors"],
      before: [{ v: b == null ? "—" : b.toFixed(1), l: pb.length ? `PM2.5, ${yearSpan(pb.map(([y]) => y))}` : "PM2.5" }],
      after: [{ v: a == null ? "no data" : a.toFixed(1), l: pa.length ? `PM2.5, ${yearSpan(pa.map(([y]) => y))}` : `since ${yb}` }],
      text: `${gap}The closest EPA monitor measuring fine particles is ${mi(pm.k)} ${gap ? "away" : `from ${SITE[site].the}`} (${name}).${reading}`,
      source: "U.S. EPA AirData, complete years only",
      viz: {
        ...(gap ? flag("None nearby", "high") : (a ?? b) > EPA_PM25_YEAR ? flag("Above EPA's limit", "high") : flag("Under EPA's limit", "ok")),
        // One bar per year, not a before average against an after average: 2023 was a wildfire-smoke year, and
        // folding it into "before" drew a drop that the readings don't show (the text rule above already refuses it).
        cols: yearsOf(2019, ya).map(y => { const r = pm.p.pollutants.pm25?.[y];
          const v = r?.completeness === "complete" && r.mean != null ? +r.mean : null;
          return { label: `’${String(y).slice(2)}`, value: v, before: y <= yb, high: v > EPA_PM25_YEAR }; }),
        max: Math.max(...[...pb, ...pa].map(([, r]) => +r.mean), EPA_PM25_YEAR * 1.15), limit: { value: EPA_PM25_YEAR, label: "EPA's yearly limit" },
        say: gap ? `The closest one is ${mi(pm.k)} away, too far to tell you much about the air here.`
          : `It's ${mi(pm.k)} away and reads ${(a ?? b) > EPA_PM25_YEAR ? "above" : (a ?? b) > EPA_PM25_YEAR * 0.9 ? "just under" : "under"} EPA's limit.`,
        more: [
          ["What it is", `Official monitors are how the government measures air quality. This one measures fine particles (PM2.5): soot and dust small enough to get deep into your lungs and blood.`],
          ["The numbers", `${name}, ${mi(pm.k)} from ${SITE[site].the}.${reading} EPA's yearly limit is ${EPA_PM25_YEAR} µg/m³.`],
          ["Keep in mind", [gap ? `No official monitor is within 3 miles of ${SITE[site].the}, so official records can't show what the air is like right next to it.` : "",
            pb.some(([y]) => y === SMOKE_YEAR) ? `${SMOKE_YEAR} was a smoky year: wildfire smoke from Canada raised readings across the region.` : "",
            "Gray bars are before xAI arrived; a missing bar is a year without a full year of readings."].filter(Boolean).join(" ")]
        ]
      }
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
    // Everything that isn't a court action counts with the permits, so the two bars add up to the total.
    const court = a.filter(e => COURT.test(e.type)).length, permits = a.length - court;
    const latest = a.filter(e => COURT.test(e.type) || PERMIT.test(e.type)).at(-1);
    const clause = latest && latest.title.split(/[.:;]/)[0].trim();
    const kinds = [court && `${court} lawsuits, appeals or rulings`, permits && `${permits} permits, hearings, votes and other decisions`].filter(Boolean).join(" and ");
    return {
      id: "legal", topic: "Permits and lawsuits", layers: ["decisions"],
      before: [{ v: b.length, l: monthLabel(ctx.before) }], after: [{ v: a.length, l: monthLabel(ctx.after) }],
      text: `${b.length ? `${b.length} on record by ${monthLabel(ctx.before)}` : `None on record by ${monthLabel(ctx.before)}`}; ${a.length} by ${monthLabel(ctx.after)}${kinds ? `: ${kinds}` : ""}.` +
        (clause ? ` Latest (${fmtDate(latest.date)}, ${latest.actor.replace(/\s*\(.*\)$/, "")}): ${clause}.` : "") + " Filings are allegations, not findings.",
      source: "Court dockets; MDEQ; Shelby County Health Dept.; TVA Board",
      viz: {
        chip: `${a.length - b.length} since ${yearOf(ctx.before)}`, max: Math.max(court, permits, 1),
        rows: [{ label: "Lawsuits, appeals, rulings", value: court }, { label: "Permits, hearings, other", value: permits }],
        say: clause ? `Most recent, ${fmtDate(latest.date)}: ${latest.actor.replace(/\s*\(.*\)$/, "")} ${clause.charAt(0).toLowerCase()}${clause.slice(1)}.` : "",
        more: [
          ["What it is", "Permits, public hearings, votes, lawsuits and court rulings about the xAI sites near you."],
          ["The numbers", `${b.length ? `${b.length} on record by ${monthLabel(ctx.before)}` : `None on record by ${monthLabel(ctx.before)}`}; ${a.length} by ${monthLabel(ctx.after)}${kinds ? `: ${kinds}` : ""}.`],
          ["Keep in mind", "A lawsuit's claims aren't proven until a court decides."]
        ]
      }
    };
  }

  // ---------- 6. nitrogen dioxide right at the turbine sites, by month (data/no2-sites.json) ----------
  // Satellite NO2 within 3 km of each site as a multiple of the area 10–25 km around it. The ratio takes out what
  // moves the whole area together (season, weather, processing changes); years are compared over the same months,
  // so a part year is compared fairly. Built by tools/build_no2_sites.py from the same grids as the tract input.
  const SITE_START = { southaven: "2025-08", colossus1: "2024-07" };
  function no2Sites(ctx) {
    if (!no2sites || !ctx.a.inView.length) return null;
    const M = no2sites.months, keys = Object.keys(M).sort().filter(k => k <= ctx.after);
    const shown = keys.filter(k => k >= `${yearOf(ctx.before)}-01`);
    if (shown.length < 12) return null;
    const lastY = shown.at(-1).slice(0, 4), upto = +shown.at(-1).slice(5), prevY = String(+lastY - 1);
    const span = upto === 12 ? "" : `${MON[0]}–${MON[upto - 1]} `;
    const same = (site, y) => { const rs = keys.filter(k => k.startsWith(y) && +k.slice(5) <= upto).map(k => M[k][site]?.ratio).filter(x => x != null); return rs.length >= upto * 0.75 ? mean(rs) : null; };
    const SITES2 = [["southaven", "Southaven turbines"], ["colossus1", "Colossus 1"]];
    const r = Object.fromEntries(SITES2.map(([k]) => [k, { prev: same(k, prevY), now: same(k, lastY) }]));
    if (SITES2.some(([k]) => r[k].prev == null || r[k].now == null)) return null;
    const x = v => `${v.toFixed(1)}×`, w = k => said[dir(r[k].prev, r[k].now, r[k].prev * 0.05)];
    // Record: from this month on, every month beat every month before the site started (back to 2019), for 3+ months.
    const record = {}, peak = {};
    SITES2.forEach(([k]) => {
      const pre = Object.keys(M).filter(m => m < SITE_START[k]).map(m => M[m][k]?.ratio).filter(v => v != null);
      const top = Math.max(...pre), post = keys.filter(m => m >= SITE_START[k]);
      const firstOfRun = post.findIndex((m, i) => post.slice(i).every(n => (M[n][k]?.ratio ?? 0) > top));
      if (firstOfRun >= 0 && post.length - firstOfRun >= 3) record[k] = post[firstOfRun];
      peak[k] = Math.max(...post.map(m => M[m][k]?.ratio ?? 0));
    });
    const sv = r.southaven, c1 = r.colossus1;
    return {
      id: "no2sites", topic: "Nitrogen dioxide (NO2)", layers: ["tract:no2_satellite"],
      // The PDF's big numbers: the latest month and the same month a year before, as in the card's sentence.
      before: [{ v: x(M[`${prevY}-${shown.at(-1).slice(5)}`]?.southaven?.ratio ?? sv.prev), l: `Southaven, ${monthLabel(`${prevY}-${shown.at(-1).slice(5)}`)}` }],
      after: [{ v: x(M[shown.at(-1)]?.southaven?.ratio ?? sv.now), l: `Southaven, ${monthLabel(shown.at(-1))}` }],
      text: `Measured from space, NO2 right around the Southaven turbines was ${x(sv.prev)} the level in the area around them in ${span}${prevY} ` +
        `and ${x(sv.now)} in ${span}${lastY}: it ${w("southaven")}. At Colossus 1 it ${w("colossus1")} (${x(c1.prev)}, then ${x(c1.now)}). ` +
        "Satellites can't tell sources apart: TVA's gas plants sit next to both sites.",
      source: "NASA/ESA TROPOMI monthly NO2 (HAQAST L3); ratio of the 3 km around each site to the area 10–25 km away",
      viz: {
        // Unusual = months after the turbines arrived above every month before them, back to 2019.
        ...(record.southaven || record.colossus1 ? flag("Highest on record", "high")
          : dir(sv.prev, sv.now, sv.prev * 0.05) === "up" ? flag("Going up", "high") : flag("About the same")),
        // Each strip's own number is its latest month, the same bar the eye lands on.
        series: SITES2.map(([k, label]) => ({
          label, change: `${MON[+shown.at(-1).slice(5) - 1]}: ${x(M[shown.at(-1)][k]?.ratio ?? r[k].now)}`,
          cols: shown.map(m => ({ month: m, value: M[m][k]?.ratio ?? null, after: m >= SITE_START[k] }))
        })),
        max: Math.max(...shown.flatMap(m => SITES2.map(([k]) => M[m][k]?.ratio || 0))),
        say: (() => {
          const now = M[shown.at(-1)].southaven?.ratio;
          if (record.southaven && now) return `Satellites now see ${times(now)} as much by the Southaven turbines as in the area around them, more than any month before they arrived.`;
          if (record.colossus1) return "Satellites see more by Colossus 1 than in any month before the turbines arrived.";
          return dir(sv.prev, sv.now, sv.prev * 0.05) === "up" ? `Satellites see ${times(sv.now)} as much by the Southaven turbines as in the area around them, up from ${times(sv.prev)} a year ago.`
            : "Satellites see about the same by the turbines as in the area around them.";
        })(),
        more: [
          ["What it is", "Nitrogen dioxide is a gas that comes from burning fuel: turbines, power plants, cars and trucks."],
          ["Why it matters", "It can irritate your lungs and make asthma worse. Kids, older adults and people with asthma feel it most."],
          ["How to read the chart", "Each bar is one month. The dashed line is normal for the area. A bar twice as tall as the line means twice as much NO2 as the area around the site. Orange bars are after the turbines arrived."],
          ["The numbers", `Near the Southaven turbines: ${x(sv.prev)} the area around them in ${span}${prevY}, ${x(sv.now)} in ${span}${lastY}. Near Colossus 1: ${x(c1.prev)}, then ${x(c1.now)}. Satellite records go back to 2019.`],
          ["Keep in mind", "It's measured by satellite, for all the air above the ground, not at street level. It can't tell whose pollution is whose: TVA's gas plants are next to both sites. No official monitor near either site measures NO2; the ones elsewhere in Memphis read well under EPA's limit."]
        ],
        key: "Normal for the area"
      }
    };
  }

  // ---------- 7. community air sensors (PurpleAir) near the site ----------
  // They began reporting after xAI arrived, so they show what the air reads now; there is no before to compare.
  const PA_SITE = { colossus1: "colossus_1", southaven: "southaven" };
  function community(ctx) {
    if (!sensors) return null;
    const key = PA_SITE[ctx.a.plant];
    if (!key) return null;
    const by = r => sensors.features.filter(f => (f.properties.km?.[key] ?? 99) <= r);
    const near = by(5).length ? by(5) : by(10);
    const months = [];
    for (let i = T.months.indexOf(ctx.after), n = 0; i >= 0 && n < 12; i--, n++) months.unshift(T.months[i]);
    const vals = months.map(m => { const v = near.map(f => f.properties.monthly?.[m]?.pm25).filter(x => x != null); return v.length ? mean(v) : null; });
    const got = vals.filter(x => x != null);
    if (got.length < 3) return null;
    const kms = near.filter(f => months.some(m => f.properties.monthly?.[m]?.pm25 != null)).map(f => f.properties.km[key]);
    const where = `${kms.length === 1 ? "1 community sensor" : `${kms.length} community sensors`} ${kms.length === 1 ? `${kms[0]} km` : `${Math.min(...kms)}–${Math.max(...kms)} km`} from ${SITE[ctx.a.plant].name}`;
    const first = months[vals.findIndex(x => x != null)], lastM = months[vals.findLastIndex(x => x != null)];
    const above = got.filter(v => v > EPA_PM25_YEAR).length;
    return {
      id: "community", topic: "Neighborhood air sensors", layers: ["purpleair"],
      before: [{ v: "—", l: "no readings" }], after: [{ v: `${Math.min(...got).toFixed(1)}–${Math.max(...got).toFixed(1)}`, l: "PM2.5, monthly" }],
      text: `${where}: monthly fine particles (PM2.5, EPA-corrected) ran ${Math.min(...got).toFixed(1)}–${Math.max(...got).toFixed(1)} µg/m³ from ${monthLabel(first)} to ${monthLabel(ctx.after)}. They began reporting after xAI arrived, so there is nothing to compare with. Community sensors, not regulatory monitors.`,
      source: "PurpleAir, EPA US-wide correction", status: "observed",
      viz: {
        ...(above ? flag(above >= got.length / 2 ? "Often above EPA's level" : "Sometimes above EPA's level", "high") : flag("Under EPA's level", "ok")),
        cols: months.map((m, i) => ({ label: MONTH1[+m.slice(5) - 1], value: vals[i], high: vals[i] > EPA_PM25_YEAR })),
        max: Math.max(...got, EPA_PM25_YEAR * 1.15), limit: { value: EPA_PM25_YEAR, label: "EPA's yearly limit" },
        say: above ? `In ${above} of the ${got.length} months with readings, soot and dust averaged above EPA's yearly limit (a rough guide).`
          : `Soot and dust averaged under EPA's yearly limit in every month with readings (a rough guide).`,
        more: [
          ["What it is", `${PM25_IS} These readings come from ${where}, put up by people who live nearby.`],
          ["Why it matters", "Breathing a lot of it over time is linked to heart and lung disease and asthma attacks."],
          ["The numbers", `Monthly averages ran ${Math.min(...got).toFixed(1)} to ${Math.max(...got).toFixed(1)} µg/m³ from ${monthLabel(first)} to ${monthLabel(lastM)}. EPA's yearly limit is ${EPA_PM25_YEAR}.`],
          ["Keep in mind", "These are low-cost sensors, not official monitors, and EPA's limit is for a whole year, not a month, so treat this as a rough guide. They went up after xAI arrived, so there's no before to compare with."]
        ]
      }
    };
  }
  const MONTH1 = "JFMAMJJASOND".split("");

  const BUILDERS = [turbines, no2Sites, fossil, community, air, absenteeism, legal];

  // Every card that can be computed for this frame and these dates, in page order,
  // with `suggested` set for the cards that match the layers on the map.
  // `areaName` (optional) names the area in the text, e.g. "in and around ZIP 38109"; the PDF says "on this map".
  function build({ bounds, before, after, on, areaName }) {
    const ctx = { bounds, before, after, areaName, a: area(bounds) };
    const cards = BUILDERS.map(f => { try { return f(ctx); } catch (e) { console.warn("Insight failed:", f.name, e); return null; } }).filter(Boolean);
    cards.forEach(c => { c.suggested = c.layers.some(l => on.has(l)); });
    // The turbines are what "before and after" means here, so that card is always suggested.
    cards.forEach(c => { if (c.id === "turbines") c.suggested = true; });
    return { cards, area: ctx.a };
  }

  return { load, build, MAX_CARDS, SITE, km, mi, EPA_PM25_YEAR };
})();
