#!/usr/bin/env python3
"""Build data/purpleair.geojson: PurpleAir community PM2.5 sensors near Colossus 1 and the xAI turbines in
Southaven, with dated monthly and annual means for 2024-2026. A point layer for the map, NOT a score input.

Source: PurpleAir API v1 (https://api.purpleair.com), read key in PURPLEAIR_API_KEY.
  1. /v1/sensors: public outdoor sensors in a box around both sites, any age (max_age=0, so sensors that have
     since gone offline are kept). Only sensors within RADIUS_KM of either site are written.
  2. /v1/sensors/{id}/history: daily (UTC) averages of pm2.5_cf_1_a, pm2.5_cf_1_b and humidity, one request
     per sensor and calendar year. Points are counted before every request and the run stops before it would
     exceed POINTS_BUDGET (a daily request costs about 1 point per row per field; this build uses ~10k).

Correction: the EPA US-wide correction (Barkjohn, Gantt & Clements 2021, Atmos. Meas. Tech. 14:4617,
https://doi.org/10.5194/amt-14-4617-2021), applied to each 24-hour average exactly as in the paper:
  - A/B screen (paper Eq. 1 and Sect. 3.2.3): a day is dropped when the A and B channels' cf_1 averages differ
    by more than 5 ug/m3 AND by more than 61 % (percent difference = |A - B| x 2 / (A + B)).
  - Correction (paper Eq. 10): PM2.5 = 0.524 x PA_cf1 - 0.0862 x RH + 5.75, where PA_cf1 is the mean of the A and
    B cf_1 values and RH is the sensor's own relative humidity in percent. A day without RH (or with RH outside
    0-100) keeps only its uncorrected value; days_corrected counts the days that have both.
  The paper fit this on PA-II sensors (Plantower PMS5003), mostly below ~50 ug/m3. PA-II-SD is a PA-II with an
  SD card. PA-II-FLEX uses a different Plantower sensor and the paper does not cover it; those sensors carry
  correction_fit_on_this_model = false. EPA's Fire and Smoke Map uses a later, extended version for smoke-level
  concentrations; it is not applied here. The uncorrected cf_1 means are written alongside.

Completeness (stated, not EPA-certified):
  - month: a mean is given only if at least 75 % of the month's days have a valid daily value; otherwise only
    the count of valid days is given. The current month is always incomplete.
  - year: a mean is given only for finished years in which every quarter has at least 75 % valid days; the
    annual mean is the mean of the four quarterly means (the EPA design-value convention). The current year
    is labelled partial and gets no annual mean.
  - The API's daily averages do not say how many 2-minute readings they contain, so the paper's 90 %
    within-day completeness rule cannot be checked. Days are UTC (the paper used local standard time).

Privacy: sensor names are never requested or written (they are often an address or a person's name). Private
sensors are excluded. Locations are rounded to 0.001 degrees (about 100 m); distances use the exact location.

Usage:  python3 tools/build_purpleair.py
  Env:  PURPLEAIR_API_KEY (else read from tools/.env, or from the file named by COUNTER_MAP_ENV)
        COUNTER_MAP_CACHE  cache folder (default tools/.cache); responses go in <cache>/purpleair/.
        Finished years are cached for good; the current year's request is re-made once per day.
"""
import calendar, datetime, json, math, os, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(os.environ.get("COUNTER_MAP_CACHE", os.path.join(HERE, ".cache")), "purpleair")
ENV_FILE = os.environ.get("COUNTER_MAP_ENV", os.path.join(HERE, ".env"))
OUT = os.path.join(ROOT, "data", "purpleair.geojson")
API = "https://api.purpleair.com/v1/"
UA = "counter-map-data-build/0.1"

SITES = {"colossus_1": ("Colossus 1, Memphis", 35.05991, -90.15632),
         "southaven": ("xAI turbines, Southaven", 34.98203, -90.04071)}
RADIUS_KM = 10.0
YEARS = (2024, 2025, 2026)
POINTS_BUDGET = 100_000
HIST_FIELDS = ["humidity", "pm2.5_cf_1_a", "pm2.5_cf_1_b"]
LIST_FIELDS = ["latitude", "longitude", "date_created", "last_seen", "model", "location_type", "private"]
CORRECTION_FIT_MODELS = {"PA-II", "PA-II-SD"}      # Plantower PMS5003 dual-channel units, as in Barkjohn 2021

TODAY = datetime.datetime.now(datetime.timezone.utc).date()
spent_estimate = 0

def secret(name):
    if os.environ.get(name):
        return os.environ[name]
    if os.path.exists(ENV_FILE):
        for line in open(ENV_FILE):
            k, _, v = line.strip().partition("=")
            if k == name and v.strip().strip("'\""):
                return v.strip().strip("'\"")
    sys.exit(f"{name} is not set (environment or {ENV_FILE})")

def api(path, params=None, est_points=0, cache=None):
    """GET a PurpleAir endpoint; cached responses are reused and cost nothing."""
    global spent_estimate
    if cache:
        p = os.path.join(CACHE, cache)
        if os.path.exists(p):
            return json.load(open(p))
    if spent_estimate + est_points > POINTS_BUDGET:
        sys.exit(f"stopping: next request (~{est_points} points) would pass the {POINTS_BUDGET}-point budget")
    url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"X-API-Key": secret("PURPLEAIR_API_KEY"), "User-Agent": UA})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and attempt < 4:
                time.sleep(5 * (attempt + 1)); continue
            sys.exit(f"PurpleAir {path}: HTTP {e.code} {e.read()[:300]!r}")
    spent_estimate += est_points
    d = json.loads(body)
    d.pop("api_key", None)
    if cache:
        os.makedirs(CACHE, exist_ok=True)
        p = os.path.join(CACHE, cache)
        with open(p + ".part", "w") as f:
            json.dump(d, f)
        os.replace(p + ".part", p)
    return d

def km(lat1, lng1, lat2, lng2):
    p = math.radians
    h = math.sin(p(lat2 - lat1) / 2) ** 2 + math.cos(p(lat1)) * math.cos(p(lat2)) * math.sin(p(lng2 - lng1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(h))

def utc_ts(d):
    return calendar.timegm(d.timetuple())

def sensors():
    pad_lat = RADIUS_KM / 111.0 + 0.01
    lats = [s[1] for s in SITES.values()]; lngs = [s[2] for s in SITES.values()]
    pad_lng = RADIUS_KM / (111.32 * math.cos(math.radians(max(lats)))) + 0.01
    box = {"nwlat": round(max(lats) + pad_lat, 3), "nwlng": round(min(lngs) - pad_lng, 3),
           "selat": round(min(lats) - pad_lat, 3), "selng": round(max(lngs) + pad_lng, 3)}
    d = api("sensors", {"fields": ",".join(LIST_FIELDS), "location_type": 0, "max_age": 0, **box},
            est_points=50, cache=f"sensors_{TODAY.isoformat()}.json")
    out = []
    for row in d["data"]:
        s = dict(zip(d["fields"], row))
        if s.get("location_type") != 0 or s.get("private") != 0 or s.get("latitude") is None:
            continue
        dist = {k: km(s["latitude"], s["longitude"], la, ln) for k, (_, la, ln) in SITES.items()}
        if min(dist.values()) > RADIUS_KM:
            continue
        if datetime.datetime.fromtimestamp(s["last_seen"], datetime.timezone.utc).date() < datetime.date(YEARS[0], 1, 1):
            continue
        s["dist"] = dist
        out.append(s)
    return sorted(out, key=lambda s: min(s["dist"].values())), len(d["data"])

def history(s, year):
    """Daily rows for one sensor and calendar year: [(date, rh, a, b)], or [] if it did not report that year."""
    first = datetime.datetime.fromtimestamp(s["date_created"], datetime.timezone.utc).date()
    last = datetime.datetime.fromtimestamp(s["last_seen"], datetime.timezone.utc).date()
    start = max(datetime.date(year, 1, 1), first)
    end = min(datetime.date(year + 1, 1, 1), last + datetime.timedelta(days=1), TODAY)   # exclusive
    if start >= end:
        return []
    name = (f"history_{s['sensor_index']}_{year}.json" if year < TODAY.year     # finished year: cached for good
            else f"history_{s['sensor_index']}_{year}_to{TODAY.isoformat()}.json")
    est = ((end - start).days + 1) * (len(HIST_FIELDS) + 1) + 10
    d = api(f"sensors/{s['sensor_index']}/history",
            {"start_timestamp": utc_ts(start), "end_timestamp": utc_ts(end), "average": 1440, "fields": ",".join(HIST_FIELDS)},
            est_points=est, cache=name)
    idx = {f: i for i, f in enumerate(d["fields"])}
    rows = []
    for r in d["data"]:
        day = datetime.datetime.fromtimestamp(r[idx["time_stamp"]], datetime.timezone.utc).date()
        if day.year == year:
            rows.append((day, r[idx["humidity"]], r[idx["pm2.5_cf_1_a"]], r[idx["pm2.5_cf_1_b"]]))
    return sorted(set(rows))

def screen(rows):
    """Apply the A/B screen and EPA correction. Returns {date: (corrected or None, uncorrected)} and drop counts.
    A day that passes the A/B screen but has no usable humidity keeps its uncorrected value only."""
    good, drop = {}, {"ab_disagree": 0, "missing_pm": 0, "no_humidity_uncorrected_only": 0}
    for day, rh, a, b in rows:
        if a is None or b is None or a < 0 or b < 0:
            drop["missing_pm"] += 1; continue
        diff = abs(a - b)
        if diff > 5 and (a + b) > 0 and diff * 2 / (a + b) > 0.61:
            drop["ab_disagree"] += 1; continue
        cf1 = (a + b) / 2
        if rh is None or not 0 <= rh <= 100:
            drop["no_humidity_uncorrected_only"] += 1
            good[day] = (None, cf1)
        else:
            good[day] = (0.524 * cf1 - 0.0862 * rh + 5.75, cf1)
    return good, drop

def mean(xs):
    return sum(xs) / len(xs)

def means(vals, need):
    """{'pm25', 'pm25_uncorrected'} for one period, each only if it has at least `need` days."""
    out = {}
    corr = [c for c, _ in vals if c is not None]
    if len(corr) >= need:
        out["pm25"] = mean(corr)
    if len(vals) >= need:
        out["pm25_uncorrected"] = mean([u for _, u in vals])
    return out

def summarize(good):
    monthly, annual = {}, {}
    for y in YEARS:
        for m in range(1, 13):
            if datetime.date(y, m, 1) > TODAY:
                break
            vals = [v for d, v in good.items() if d.year == y and d.month == m]
            if not vals:
                continue
            n_month = calendar.monthrange(y, m)[1]
            rec = {"days": len(vals), "days_corrected": sum(1 for c, _ in vals if c is not None), "of": n_month}
            if (y, m) == (TODAY.year, TODAY.month):
                rec["in_progress"] = True
            else:
                rec.update({k: round(v, 1) for k, v in means(vals, 0.75 * n_month).items()})
            monthly[f"{y}-{m:02d}"] = rec
        yvals = [v for d, v in good.items() if d.year == y]
        if not yvals:
            continue
        rec = {"days": len(yvals), "days_corrected": sum(1 for c, _ in yvals if c is not None)}
        if y >= TODAY.year:
            rec["partial_year"] = f"Jan 1 - {TODAY.isoformat()} only; no annual mean"
        else:
            qm = []
            for q in range(4):
                qs, qe = datetime.date(y, 3 * q + 1, 1), (datetime.date(y, 3 * q + 4, 1) if q < 3 else datetime.date(y + 1, 1, 1))
                qm.append(means([v for d, v in good.items() if qs <= d < qe], 0.75 * (qe - qs).days))
            rec["quarters_complete"] = sum(1 for m in qm if "pm25_uncorrected" in m)
            for k in ("pm25", "pm25_uncorrected"):
                if all(k in m for m in qm):
                    rec[k] = round(mean([m[k] for m in qm]), 1)
        annual[str(y)] = rec
    return monthly, annual

def main():
    org0 = api("organization")
    found, n_box = sensors()
    print(f"  {n_box} public outdoor sensors in the search box; {len(found)} within {RADIUS_KM:g} km of a site", file=sys.stderr)
    feats = []
    for s in found:
        rows = [r for y in YEARS for r in history(s, y)]
        good, drop = screen(rows)
        monthly, annual = summarize(good)
        days = sorted(good)
        model = s.get("model") or "unknown"
        feats.append({"type": "Feature",
                      "geometry": {"type": "Point", "coordinates": [round(s["longitude"], 3), round(s["latitude"], 3)]},
                      "properties": {
                          "sensor_index": s["sensor_index"],
                          "url": f"https://map.purpleair.com/?select={s['sensor_index']}",
                          "model": model,
                          "correction_fit_on_this_model": model in CORRECTION_FIT_MODELS,
                          "registered": datetime.datetime.fromtimestamp(s["date_created"], datetime.timezone.utc).date().isoformat(),
                          "last_seen": datetime.datetime.fromtimestamp(s["last_seen"], datetime.timezone.utc).date().isoformat(),
                          "km": {k: round(v, 1) for k, v in s["dist"].items()},
                          "near": [k for k, v in s["dist"].items() if v <= RADIUS_KM],
                          "first_valid_day": days[0].isoformat() if days else None,
                          "last_valid_day": days[-1].isoformat() if days else None,
                          "valid_days": len(good),
                          "days_dropped": drop,
                          "monthly": monthly,
                          "annual": annual}})
        print(f"  {s['sensor_index']:>7} {model:<10} C1 {s['dist']['colossus_1']:5.1f} km  SH {s['dist']['southaven']:5.1f} km  "
              f"valid days {len(good):4d}  complete months corrected {sum(1 for m in monthly.values() if 'pm25' in m):2d} "
              f"uncorrected {sum(1 for m in monthly.values() if 'pm25_uncorrected' in m):2d}  dropped {drop}", file=sys.stderr)
    org1 = api("organization")
    out = {"type": "FeatureCollection",
           "metadata": {
               "source": "PurpleAir API v1, sensor list and daily history",
               "url": "https://api.purpleair.com",
               "tier": "community",
               "retrieved": TODAY.isoformat(),
               "scored": False,
               "radius_km": RADIUS_KM,
               "sites": {k: {"label": lab, "lat": la, "lng": ln} for k, (lab, la, ln) in SITES.items()},
               "unit": "µg/m³",
               "correction": "EPA US-wide correction, Barkjohn et al. 2021 (Atmos. Meas. Tech. 14:4617, Eq. 10): "
                             "PM2.5 = 0.524 × cf_1 (mean of channels A and B) − 0.0862 × RH + 5.75, applied to each daily average.",
               "notes": [
                   "Community sensors, not regulatory monitors. Values cannot be compared directly with EPA standards or with EPA monitors, and they are not part of the score.",
                   "pm25 is corrected with EPA's US-wide PurpleAir correction (Barkjohn et al. 2021). pm25_uncorrected is the sensor's own reading (CF=1, mean of its two channels) on the same days; uncorrected PurpleAir readings run about 40% high in most of the US.",
                   "The correction was developed on PA-II sensors (Plantower PMS5003). PA-II-FLEX sensors use a newer Plantower part that the correction was not fit on (correction_fit_on_this_model = false); their corrected values are less certain.",
                   "A day is dropped when the sensor's two channels disagree by more than 5 µg/m³ and more than 61%. The correction needs the sensor's humidity reading; days without it keep only the uncorrected value (days_corrected counts the days with both). Days are UTC calendar days.",
                   "A monthly mean is shown only when at least 75% of the month's days have a valid reading (counted separately for corrected and uncorrected); otherwise only the number of valid days is given. An annual mean is shown only for finished years in which every quarter is at least 75% complete (mean of the four quarterly means). Nothing is filled in or carried over.",
                   f"{TODAY.year} is a partial year (data through {TODAY.isoformat()}). Some SD-card sensors (PA-II-SD) upload in batches, so recent months can fill in later.",
                   "Only public sensors are included. Sensor names are left out because they often contain addresses or people's names, and locations are rounded to about 100 m.",
               ]},
           "features": feats}
    with open(OUT + ".part", "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".part", OUT)
    spent = org0.get("remaining_points", 0) - org1.get("remaining_points", 0)
    print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(feats)} sensors; points spent this run {spent} "
          f"(estimate {spent_estimate}, budget {POINTS_BUDGET}); remaining {org1.get('remaining_points')}", file=sys.stderr)
    for k, (lab, _, _) in SITES.items():
        print(f"  {lab}: " + ", ".join(f"{sum(1 for f in feats if f['properties']['km'][k] <= r)} within {r} km" for r in (5, 10)), file=sys.stderr)

if __name__ == "__main__":
    main()
