#!/usr/bin/env python3
"""Build data/inputs/no2_satellite.json: annual mean tropospheric NO2 column from TROPOMI (Sentinel-5P) for the
290 tracts in Shelby County, TN and DeSoto County, MS, 2019-2026 (format: tools/INPUTS.md).

Product: NASA GES DISC "HAQAST Sentinel-5P TROPOMI Nitrogen Dioxide (NO2) CONUS Monthly Level 3 0.01 x 0.01
Degree Gridded Data", HAQ_TROPOMI_NO2_CONUS_M_L3 version 2.4 (CMR C2839237275-GES_DISC, DOI 10.5067/MKJG22GUOD34;
Goldberg et al. 2021, Earth's Future, doi:10.1029/2020EF001665). Why this one:
  - It is TROPOMI, and continuous from May 2018 to the latest processed month, so it covers both the years
    before and after Colossus 1 (mid-2024) and the Southaven turbines (about Aug 2025).
  - It is the ESA Level 2 tropospheric column, filtered at qa_value >= 0.75 and oversampled by the producer
    (George Washington University, NASA HAQAST) onto a fixed 0.01 x 0.01 degree (~1 km) grid each month. That is
    the standard published way to get urban-scale detail from ~5.5 x 3.5 km pixels, and it saves re-gridding
    ~3,000 Level 2 orbit files (450 MB each) here.
  - It is served by GES DISC with NASA Earthdata bearer-token access and OPeNDAP, so only the ~70 x 70 cells
    around Memphis are downloaded per month (as text), and the build stays stdlib Python.
  Rejected: the Level 2 orbit files (S5P_L2__NO2____HiR; same data, ~1,000x more download, needs HDF5 libraries);
  the 0.1 degree global L3 (too coarse for tracts); OMI MINDS (13 x 24 km pixels); TEMPO (starts Aug 2023, so no
  before-years); the ESA/VITO L3 sets (not NASA, end 2025).

Method
  1. List the monthly granules with NASA CMR (public); if a month has more than one file, keep the one with the
     latest production date (the date at the end of the file name).
  2. For each month, fetch Tropospheric_NO2 and Number_obs for a box around the two counties from NASA OPeNDAP
     (DAP2 text). Fill value -999 = no valid observation in that cell that month.
  3. Annual value per 0.01-degree cell = equal-weight mean of that year's monthly values (equal weight, so that
     cloudy winter months with fewer overpasses are not under-counted). A cell needs a valid value in at least
     75% of the year's available months, or it is left out for that year.
  4. Tract value = area-weighted mean of the cells under the tract: each tract is covered with sample points
     every 0.002 degrees (finer for tiny tracts) and each point takes the value of the cell it falls in. If fewer
     than half of a tract's sample points have a value, the tract is null for that year.
  5. Units: 10^15 molecules/cm^2. Raw values; no normalization.
  No year is filled, carried forward or interpolated. A year with no granules is absent. The current year is
  built from the months published so far and is labelled partial in `basis`.

Caveats written into `notes`: column amount (whole lower atmosphere above the ground), not a ground-level
concentration; one early-afternoon overpass a day; native pixels are ~5.5 x 3.5 km so neighbouring tracts share
information; ESA changed the Level 2 processor (v2.4-2.6 -> v2.7.1) on 7 Sep 2024 and older years were not
reprocessed (HAQAST README, Jan 2025); partial-year means are seasonally biased (the Jan-Sep / full-year ratio for
2019-2025 is measured here and printed in `notes`).

Usage:  python3 tools/build_no2.py
  Env:  EARTHDATA_TOKEN  NASA Earthdata bearer token (urs.earthdata.nasa.gov -> Profile -> Generate Token);
                         else read from tools/.env, or from the file named by COUNTER_MAP_ENV.
        COUNTER_MAP_CACHE  cache folder (default tools/.cache); subsets go in <cache>/no2/.
  The Earthdata account must have approved the "NASA GESDISC DATA ARCHIVE" application once.
"""
import datetime, http.cookiejar, json, math, os, re, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(os.environ.get("COUNTER_MAP_CACHE", os.path.join(HERE, ".cache")), "no2")
ENV_FILE = os.environ.get("COUNTER_MAP_ENV", os.path.join(HERE, ".env"))
OUT = os.path.join(ROOT, "data", "inputs", "no2_satellite.json")
TRACTS = os.path.join(ROOT, "data", "tracts.geojson")
META = os.path.join(ROOT, "data", "tract-meta.json")
UA = "counter-map-data-build/0.1"

COLLECTION = "C2839237275-GES_DISC"
SHORT_NAME = "HAQ_TROPOMI_NO2_CONUS_M_L3"
DOI = "10.5067/MKJG22GUOD34"
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
YEARS = range(2019, 2027)
FILL = -999.0
SCALE = 1e15                   # output unit: 10^15 molecules/cm^2
STEP = 0.002                   # tract sampling step (degrees)
MIN_MONTH_SHARE = 0.75         # a cell needs values in >= 75% of the year's months
MIN_TRACT_SHARE = 0.5          # a tract needs values under >= 50% of its area
PROCESSOR_CHANGE = datetime.date(2024, 9, 7)
APPROVE_URL = "https://urs.earthdata.nasa.gov/approve_app?client_id=e2WVk8Pw6weeLUKZYOxvTQ"
TODAY = datetime.date.today()

# ---------- access ----------
def secret(name):
    if os.environ.get(name):
        return os.environ[name]
    if os.path.exists(ENV_FILE):
        for line in open(ENV_FILE):
            k, _, v = line.strip().partition("=")
            if k == name and v.strip().strip("'\""):
                return v.strip().strip("'\"")
    sys.exit(f"{name} is not set (environment or {ENV_FILE})")

def _earthdata_host(url):
    h = urllib.parse.urlsplit(url).hostname or ""
    return h == "earthdata.nasa.gov" or h.endswith(".earthdata.nasa.gov")

class _BearerRedirect(urllib.request.HTTPRedirectHandler):
    """Carry the bearer token only to *.earthdata.nasa.gov hosts. Signed S3/CloudFront URLs refuse it."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None:
            new.remove_header("Authorization")
            if _earthdata_host(newurl):
                new.add_unredirected_header("Authorization", "Bearer " + secret("EARTHDATA_TOKEN"))
        return new

_opener = urllib.request.build_opener(_BearerRedirect, urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def get(url, auth=True, timeout=300):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    if auth and _earthdata_host(url):
        req.add_unredirected_header("Authorization", "Bearer " + secret("EARTHDATA_TOKEN"))
    for attempt in range(5):
        try:
            with _opener.open(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            body = e.read()[:2000].decode("utf-8", "replace")
            if e.code == 401:
                sys.exit("Earthdata rejected the token (HTTP 401). EARTHDATA_TOKEN must be a token from "
                         "urs.earthdata.nasa.gov -> Profile -> Generate Token, not a password.")
            if e.code == 403 and ("EULA" in body or "approve_app" in body or "DMR++" in body):
                sys.exit("NASA GES DISC refused access (HTTP 403, application not approved / EULA). Sign in to Earthdata and "
                         f"approve 'NASA GESDISC DATA ARCHIVE' at {APPROVE_URL} , then re-run.")
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(10 * (attempt + 1)); continue
            sys.exit(f"HTTP {e.code} for {url.split('?')[0]}: {body[:300]}")
        except urllib.error.URLError as e:
            if attempt < 4:
                time.sleep(10 * (attempt + 1)); continue
            sys.exit(f"network error for {url.split('?')[0]}: {e}")

def cached(name, make):
    """JSON cache in CACHE/name; written to .part and moved into place only when complete."""
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        obj = make()
        with open(p + ".part", "w") as f:
            json.dump(obj, f)
        os.replace(p + ".part", p)
    return json.load(open(p))

# ---------- granules ----------
def granules():
    """{(year, month): {'title', 'opendap', 'produced'}} -- latest production date per month."""
    out, page = {}, 1
    while True:
        q = urllib.parse.urlencode({"collection_concept_id": COLLECTION, "page_size": 200, "page_num": page, "sort_key": "start_date"})
        entries = json.loads(get(f"{CMR}?{q}", auth=False))["feed"]["entry"]
        for e in entries:
            fn = e["title"].split(":")[-1]
            m = re.search(r"_Monthly_(\d{2})(\d{4})_V[\d.]+_(\d{8})\.nc4$", fn)
            if not m:
                continue
            key = (int(m.group(2)), int(m.group(1)))
            od = [l["href"] for l in e.get("links", []) if l.get("href", "").startswith("https://opendap.earthdata.nasa.gov/")]
            if not od:
                continue
            g = {"file": fn, "opendap": od[0], "produced": m.group(3)}
            if key not in out or g["produced"] > out[key]["produced"]:
                out[key] = g
        if len(entries) < 200:
            return out
        page += 1

# ---------- OPeNDAP (DAP2 text) ----------
def dap_ascii(base, ce):
    """Parse a Hyrax DAP2 .ascii response. 1-D arrays come back as 'Name, v, v, ...'; each row of a 2-D grid as
    'Grid.Name[Grid.Dim=value], v, v, ...', in index order. Returns {name: list (1-D) or list of rows (2-D)}."""
    # Tomcat rejects raw [ ] in a query string, so everything but commas is percent-encoded.
    txt = get(base + ".ascii?" + urllib.parse.quote(ce, safe=",")).decode("utf-8", "replace")
    flat, grid = {}, {}
    for line in txt.splitlines():
        head, sep, rest = line.partition(", ")
        if not sep or not re.fullmatch(r"[-+\d.eE, naifNAIF]+", rest):
            continue
        vals = [float(x) for x in rest.split(",") if x.strip()]
        name = head.split("[")[0].split(".")[-1].strip()
        if "[" in head:
            grid.setdefault(name, []).append(vals)
        else:
            flat.setdefault(name, vals)
    return {**flat, **grid}

def dim_order(base):
    """Dimension names of Tropospheric_NO2 in storage order, from the DAP4 metadata (DMR)."""
    dmr = get(base + ".dmr.xml").decode("utf-8", "replace")
    m = re.search(r'<Float32 name="Tropospheric_NO2">(.*?)</Float32>', dmr, re.S)
    dims = re.findall(r'<Dim name="/?([^"]+)"', m.group(1)) if m else []
    if sorted(dims) != ["Latitude", "Longitude"]:
        sys.exit(f"Tropospheric_NO2 has unexpected dimensions {dims}; the product layout may have changed.")
    return dims

def coords(base):
    d = dap_ascii(base, "Latitude,Longitude")
    if "Latitude" not in d or "Longitude" not in d:
        sys.exit("OPeNDAP response has no Latitude/Longitude arrays; the product layout may have changed.")
    return {"lat": d["Latitude"], "lon": d["Longitude"], "dims": dim_order(base)}

def subset(base, dims, i0, i1, j0, j1):
    """Tropospheric_NO2 and Number_obs for lat index i0..i1 and lon index j0..j1 (inclusive), returned as
    rows of latitude: grid[i - i0][j - j0], whatever the storage order."""
    rng = {"Latitude": f"[{i0}:{i1}]", "Longitude": f"[{j0}:{j1}]"}
    hs = "".join(rng[d] for d in dims)
    d = dap_ascii(base, f"Tropospheric_NO2{hs},Number_obs{hs},Latitude{rng['Latitude']},Longitude{rng['Longitude']}")
    out = {"lat": d.get("Latitude"), "lon": d.get("Longitude")}
    n_lat, n_lon = i1 - i0 + 1, j1 - j0 + 1
    for v in ("Tropospheric_NO2", "Number_obs"):
        rows = d.get(v, [])
        if dims[0] == "Longitude":
            rows = [list(r) for r in zip(*rows)] if rows else []
        if len(rows) != n_lat or any(len(r) != n_lon for r in rows):
            sys.exit(f"unexpected {v} subset shape from OPeNDAP ({len(rows)} rows)")
        out[v] = rows
    if not out["lat"] or len(out["lat"]) != n_lat or len(out["lon"]) != n_lon:
        sys.exit("OPeNDAP subset came back without matching Latitude/Longitude")
    return out

# ---------- tracts ----------
def tract_samples(lat0, dlat, lon0, dlon):
    """{geoid: {(j, i): n_points}} -- sample points on a STEP grid inside each tract (even-odd scanline fill),
    each assigned to the 0.01-degree cell (lon index j, lat index i) whose center is nearest."""
    out = {}
    for f in json.load(open(TRACTS))["features"]:
        g = f["properties"].get("geoid") or f["properties"]["GEOID"]
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = [r for p in polys for r in p]
        xs_all = [x for r in rings for x, _ in r]; ys_all = [y for r in rings for _, y in r]
        for step in (STEP, STEP / 4, STEP / 16):
            cells = {}
            y = math.floor(min(ys_all) / step) * step + step / 2
            while y < max(ys_all):
                xs = sorted(x0 + (y - y0) * (x1 - x0) / (y1 - y0)
                            for r in rings for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]) if (y0 > y) != (y1 > y))
                for a, b in zip(xs[::2], xs[1::2]):
                    x = math.ceil((a - step / 2) / step) * step + step / 2
                    while x < b:
                        key = (round((x - lon0) / dlon), round((y - lat0) / dlat))
                        cells[key] = cells.get(key, 0) + 1
                        x += step
                y += step
            if sum(cells.values()) >= 4:
                break
        if not cells:
            sys.exit(f"tract {g}: no sample points")
        out[g] = cells
    return out

# ---------- build ----------
def main():
    tracts_meta = json.load(open(META))["tracts"]
    geoids = sorted(tracts_meta)
    assert len(geoids) == 290 and all(g[:5] in ("47157", "28033") for g in geoids), "tract-meta.json should list 290 tracts"

    grans = granules()
    months = sorted(k for k in grans if k[0] in YEARS)
    print(f"  {len(grans)} monthly granules listed; {len(months)} in {YEARS.start}-{YEARS.stop - 1} "
          f"({months[0][0]}-{months[0][1]:02d} .. {months[-1][0]}-{months[-1][1]:02d})", file=sys.stderr)

    first = grans[months[0]]
    c = cached("coords.json", lambda: coords(first["opendap"]))
    lat, lon = c["lat"], c["lon"]
    dlat, dlon = lat[1] - lat[0], lon[1] - lon[0]
    samples = tract_samples(lat[0], dlat, lon[0], dlon)
    js = [j for s in samples.values() for j, _ in s]; is_ = [i for s in samples.values() for _, i in s]
    j0, j1, i0, i1 = min(js) - 1, max(js) + 1, min(is_) - 1, max(is_) + 1
    assert 0 <= j0 and j1 < len(lon) and 0 <= i0 and i1 < len(lat), "tracts fall outside the product grid"
    print(f"  grid box lon {lon[j0]:.3f}..{lon[j1]:.3f} ({j1 - j0 + 1} cells), lat {lat[i0]:.3f}..{lat[i1]:.3f} ({i1 - i0 + 1} cells)", file=sys.stderr)

    # monthly grids (cached per granule file and box); each must sit on the same grid as the coordinates used above
    grids = {}
    for k in months:
        gr = grans[k]
        name = f"{gr['file']}.lat{i0}-{i1}_lon{j0}-{j1}.json"
        if not os.path.exists(os.path.join(CACHE, name)):
            print(f"  fetching {k[0]}-{k[1]:02d}", file=sys.stderr)
        grids[k] = cached(name, lambda gr=gr: subset(gr["opendap"], c["dims"], i0, i1, j0, j1))
        if (abs(grids[k]["lat"][0] - lat[i0]) > 1e-4 or abs(grids[k]["lon"][0] - lon[j0]) > 1e-4
                or abs(grids[k]["lat"][-1] - lat[i1]) > 1e-4 or abs(grids[k]["lon"][-1] - lon[j1]) > 1e-4):
            sys.exit(f"{gr['file']}: grid differs from the first granule's")

    def cell(k, j, i, var="Tropospheric_NO2"):
        v = grids[k][var][i - i0][j - j0]
        return None if v is None or math.isnan(v) or v <= FILL + 1 else v

    def tract_mean(values_by_cell, g):
        tot = sum(samples[g].values())
        num = den = 0
        for key, n in samples[g].items():
            v = values_by_cell.get(key)
            if v is not None:
                num += v * n; den += n
        return round(num / den / SCALE, 3) if den and den / tot >= MIN_TRACT_SHARE else None

    all_cells = sorted({key for s in samples.values() for key in s})
    years, basis, nobs = {}, {}, {}
    monthly_tract = {}            # (y, m) -> {geoid: value} for the seasonal-bias check
    for y in YEARS:
        ms = [k for k in months if k[0] == y]
        if not ms:
            continue
        need = math.ceil(MIN_MONTH_SHARE * len(ms))
        annual = {}
        for key in all_cells:
            vals = [v for k in ms if (v := cell(k, *key)) is not None]
            annual[key] = sum(vals) / len(vals) if len(vals) >= need else None
        years[str(y)] = {g: tract_mean(annual, g) for g in geoids}
        for k in ms:
            monthly_tract[k] = {g: tract_mean({key: cell(k, *key) for key in all_cells}, g) for g in geoids}
        obs = sorted(v for k in ms for key in all_cells if (v := cell(k, *key, var="Number_obs")) is not None)
        nobs[y] = obs[len(obs) // 2] if obs else None
        names = [datetime.date(*k, 1).strftime("%b") for k in ms]
        txt = f"Mean of {len(ms)} monthly means ({names[0]}-{names[-1]} {y})"
        if len(ms) < 12:
            txt = (f"PARTIAL YEAR: {names[0]}-{names[-1]} {y} only ({len(ms)} of 12 months published by "
                   f"{TODAY.isoformat()}); not comparable with full years{{bias}}")
        if y == PROCESSOR_CHANGE.year:
            txt += "; ESA Level 2 processor v2.4-2.6 through 6 Sep, v2.7.1 from 7 Sep (not reprocessed)"
        elif y > PROCESSOR_CHANGE.year:
            txt += "; ESA Level 2 processor v2.7.1 or later"
        else:
            txt += "; ESA Level 2 processor v2.4-2.6"
        basis[str(y)] = txt

    # seasonal bias of a Jan-Sep partial year, measured on full years
    ratios = []
    for y in YEARS:
        ms = [k for k in months if k[0] == y]
        if len(ms) != 12:
            continue
        def area_mean(keys):
            vals = [v for k in keys for g in geoids if (v := monthly_tract[k][g]) is not None]
            return sum(vals) / len(vals)
        ratios.append((y, area_mean([k for k in ms if k[1] <= 9]) / area_mean(ms)))
    partial = [y for y in YEARS if str(y) in basis and basis[str(y)].startswith("PARTIAL")]
    lo, hi = (min(r for _, r in ratios), max(r for _, r in ratios)) if ratios else (None, None)
    for y in partial:
        n = sum(1 for k in months if k[0] == y)
        bias = (f" (in {ratios[0][0]}-{ratios[-1][0]} the Jan-Sep mean ran {100 * (1 - hi):.0f}-{100 * (1 - lo):.0f}% "
                f"below the full-year mean)") if ratios and n == 9 else ""
        basis[str(y)] = basis[str(y)].replace("{bias}", bias)

    # coverage check: every tract present in every year (value or null), nothing outside the 290
    for y, vals in years.items():
        assert sorted(vals) == geoids, f"{y}: tract list mismatch"
    cover = {y: sum(v is not None for v in vals.values()) for y, vals in years.items()}

    notes = [
        "Satellite measurement of nitrogen dioxide (NO2) in the whole column of air above each tract, from the ground "
        "up through the lower atmosphere. It is a column amount, not the concentration people breathe at ground level; "
        "it tracks ground-level NO2 and nearby combustion sources (traffic, power plants, turbines) but cannot be "
        "compared with EPA's ground-level NO2 standard.",
        "TROPOMI passes over once a day at about 1:30 pm local time, and only cloud-free, good-quality measurements "
        "(qa_value >= 0.75) are used, so each monthly mean rests on roughly 10-25 overpasses per spot.",
        "The satellite's own footprint is about 5.5 x 3.5 km. NASA's product spreads each footprint over a 1 km grid "
        "(oversampling), which sharpens the picture over a month but means neighbouring tracts are not independent "
        "measurements; small tracts mostly reflect their surroundings.",
        "Annual value = average of the year's monthly means with each month weighted equally; tract value = "
        "area-weighted average of the 1 km cells under the tract. Nothing is filled in or carried over.",
        "ESA changed the TROPOMI processing software (v2.4-2.6 to v2.7.1) on 7 Sep 2024, a few months after "
        "Colossus 1 started, and the earlier years had not been reprocessed as of NASA's January 2025 README. The "
        "README says the change 'marginally' alters the columns and asks for care with trends that cross that date.",
    ]
    if ratios:
        notes.append(f"Partial years are biased: across {ratios[0][0]}-{ratios[-1][0]}, the January-September "
                     f"mean was {lo:.2f}-{hi:.2f} times the full-year mean (two-county average), because NO2 "
                     f"columns are highest in late autumn and winter."
                     + (f" {', '.join(map(str, partial))} is such a partial year." if partial else ""))
    vals = [v for ys in years.values() for v in ys.values() if v is not None]
    notes.append(f"Unit: 10^15 molecules of NO2 per square centimetre of ground. Tract annual values in these two "
                 f"counties run from {min(vals):.1f} to {max(vals):.1f}.")

    out = {
        "id": "no2_satellite",
        "label": "Satellite NO2 (TROPOMI), annual mean tropospheric column",
        "category": "air",
        "unit": "10^15 molecules/cm²",
        "direction": "higher_worse",
        "geography": "tract",
        "years": years,
        "basis": basis,
        "source": {"name": "HAQAST Sentinel-5P TROPOMI NO2 CONUS Monthly Level 3 0.01° gridded data, version 2.4 "
                           "(HAQ_TROPOMI_NO2_CONUS_M_L3); Goldberg et al. 2021, Earth's Future",
                   "publisher": "NASA GES DISC / George Washington University (NASA HAQAST); Level 2 data: Copernicus Sentinel-5P, ESA",
                   "url": f"https://doi.org/{DOI}",
                   "tier": "official",
                   "retrieved": TODAY.isoformat()},
        "notes": notes,
    }
    with open(OUT + ".part", "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".part", OUT)
    print(f"wrote {os.path.relpath(OUT, ROOT)}", file=sys.stderr)
    for y in sorted(years):
        vals = [v for v in years[y].values() if v is not None]
        print(f"  {y}: {cover[y]}/290 tracts with a value; range {min(vals):.2f}-{max(vals):.2f}, "
              f"median obs/cell/month {nobs[int(y)]}; {basis[y]}", file=sys.stderr)
    for y, r in ratios:
        print(f"  Jan-Sep / full-year {y}: {r:.3f}", file=sys.stderr)

if __name__ == "__main__":
    main()
