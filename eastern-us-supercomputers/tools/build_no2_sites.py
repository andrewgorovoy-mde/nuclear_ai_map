#!/usr/bin/env python3
"""Build data/no2-sites.json: monthly satellite NO2 right around each xAI turbine site, compared with the
area around it. Reads only the monthly grids that tools/build_no2.py cached (tools/.cache/no2/); no download.

Why: the tract input (data/inputs/no2_satellite.json) is annual and averages whole neighborhoods, so it blurs a
change at one site and cannot compare the same months of a partial year. This file answers one question:
month by month, is there more NO2 right at the site than in the area around it, and did that change?

Method (same product and grid as build_no2.py: HAQAST TROPOMI NO2 CONUS monthly L3, 0.01 degree, qa >= 0.75)
  near  = mean of the grid cells within NEAR_KM of the site.
  ring  = mean of the cells RING_KM[0]-RING_KM[1] from the nearer of the two sites (the same ring for both).
  ratio = near / ring. It takes out what moves the whole area together (season, weather, a processing change),
          so months and years can be compared. Same-months comparisons (e.g. Jan-Sep each year) are left to the
          reader of the file; nothing is filled in. A month missing from the cache is absent.
  The satellite's own footprint is about 5.5 x 3.5 km; the 1 km grid is oversampled, so "near" describes the few
  kilometres around a site, not the site alone, and cannot tell sources apart (TVA's gas plants sit next to both).

Usage:  python3 tools/build_no2.py   (fills the cache)   then   python3 tools/build_no2_sites.py
"""
import glob, json, math, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(os.environ.get("COUNTER_MAP_CACHE", os.path.join(HERE, ".cache")), "no2")
OUT = os.path.join(ROOT, "data", "no2-sites.json")
NEAR_KM = 3.0
RING_KM = (10.0, 25.0)
FILL = -998.0
SITES = {   # the turbine locations used on the map (map-core.js XR_SITES)
    "southaven": {"label": "xAI turbines, Southaven", "lat": 34.98203, "lng": -90.04071},
    "colossus1": {"label": "Colossus 1 turbines, Memphis", "lat": 35.05991, "lng": -90.15632},
}


def km(a, b, c, d):
    r = math.pi / 180
    h = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def month_files():
    """One file per month: the latest production date wins (as in build_no2.py)."""
    best = {}
    for f in glob.glob(os.path.join(CACHE, "HAQ_TROPOMI_NO2_CONUS_*_L3_Monthly_*.json")):
        m = re.search(r"Monthly_(\d{2})(\d{4})_V[\d.]+_(\d{8})", os.path.basename(f))
        if not m:
            continue
        key, prod = f"{m.group(2)}-{m.group(1)}", m.group(3)
        if key not in best or prod > best[key][0]:
            best[key] = (prod, f)
    return dict(sorted(best.items()))


def main():
    files = month_files()
    if not files:
        raise SystemExit(f"No cached monthly grids in {CACHE}. Run tools/build_no2.py first.")
    months = {}
    for key, (prod, path) in files.items():
        g = json.load(open(path))
        near = {s: [] for s in SITES}
        obs = {s: [] for s in SITES}
        ring = []
        for i, la in enumerate(g["lat"]):
            for j, lo in enumerate(g["lon"]):
                v = g["Tropospheric_NO2"][i][j]
                if v is None or v <= FILL:
                    continue
                v /= 1e15
                d = {s: km(la, lo, p["lat"], p["lng"]) for s, p in SITES.items()}
                for s, dd in d.items():
                    if dd <= NEAR_KM:
                        near[s].append(v)
                        obs[s].append(g["Number_obs"][i][j])
                if RING_KM[0] <= min(d.values()) <= RING_KM[1]:
                    ring.append(v)
        if not ring:
            continue
        r = sum(ring) / len(ring)
        row = {"ring": round(r, 3), "produced": prod}
        for s in SITES:
            if near[s]:
                n = sum(near[s]) / len(near[s])
                row[s] = {"near": round(n, 3), "ratio": round(n / r, 3), "passes": round(sum(obs[s]) / len(obs[s]), 1)}
        months[key] = row
    out = {
        "id": "no2_sites",
        "label": "Satellite NO2 at the xAI turbine sites, by month",
        "unit": "10^15 molecules/cm²; ratio = near the site / the area around it",
        "near_km": NEAR_KM, "ring_km": list(RING_KM),
        "sites": SITES,
        "months": months,
        "source": {"name": "HAQAST Sentinel-5P TROPOMI NO2 CONUS Monthly Level 3 0.01° gridded data, version 2.4 (HAQ_TROPOMI_NO2_CONUS_M_L3)",
                   "publisher": "NASA GES DISC / George Washington University (NASA HAQAST); Level 2 data: Copernicus Sentinel-5P, ESA",
                   "url": "https://doi.org/10.5067/MKJG22GUOD34", "tier": "official+derived"},
        "notes": [
            f"near = mean NO2 column in the 1 km grid cells within {NEAR_KM:g} km of the site; ring = mean in the cells "
            f"{RING_KM[0]:g}-{RING_KM[1]:g} km from the nearer of the two sites; ratio = near / ring.",
            "The ratio takes out what moves the whole area together (season, weather, processing changes), so months and "
            "years compare. Compare the same months across years; nothing is filled in.",
            "Measured from space over the whole column of air, once a day at about 1:30 pm, on cloud-free days "
            "(passes = average good overpasses per cell that month). It is not the air at ground level.",
            "The satellite footprint is about 5.5 x 3.5 km, so 'near' describes the few kilometres around a site and "
            "cannot tell sources apart: TVA's Allen plant sits next to Colossus 1 and TVA's Southaven plant next to the "
            "Southaven turbines.",
        ],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"Wrote {OUT}: {len(months)} months, {min(months)} to {max(months)}")


if __name__ == "__main__":
    main()
