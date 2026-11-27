#!/usr/bin/env python3
"""Build data/zips.geojson: ZIP code areas around Memphis and Southaven, for the map's ZIP search.

ZIP codes are mail routes, not areas, so the map uses the Census Bureau's ZIP Code Tabulation Areas
(ZCTAs, 2020), which approximate them. PO-box-only ZIPs have no ZCTA and are not in the file.

For each ZCTA the file records:
  - its outline (simplified to about 50 m) and internal point,
  - the 2020 census tracts in Shelby County, TN and DeSoto County, MS that overlap it, with the share
    of the ZCTA's land in each tract and the share of each tract's land in the ZCTA,
  - the tract that holds the ZCTA's internal point ("center tract"), if it is one of ours,
  - the share of the ZCTA's land inside the two counties (ZCTAs outside them get distances only).

The search runs in the browser against this file: a resident's ZIP is never sent anywhere.

Sources (public, no key):
  - U.S. Census Bureau TIGERweb, 2020 Census ZIP Code Tabulation Areas (layer 7).
  - Census 2020 ZCTA-to-tract relationship file (tab20_zcta520_tract20_natl.txt), land area parts.

Usage:  python3 tools/build_zips.py          (downloads are cached in tools/.cache/)
"""
import csv, datetime, io, json, os, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(HERE, ".cache")
OUT = os.path.join(ROOT, "data", "zips.geojson")
COUNTIES = {"47157": "Shelby County, TN", "28033": "DeSoto County, MS"}
# Envelope: the two counties plus the ZIPs around them (West Memphis, Millington, Olive Branch, Tunica, …).
BBOX = (-90.75, 34.55, -89.35, 35.65)
UA = {"User-Agent": "counter-map-data-build/0.1"}
ZCTA_LAYER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/7/query"
REL_URL = "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_tract20_natl.txt"


def fetch(url, name):
    """Download once into the cache. Written to a .part file first, so an interrupted
    download never leaves a truncated file that later runs would trust."""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print("  downloading", name, file=sys.stderr)
        part = path + ".part"
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600) as r, open(part, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        os.replace(part, path)
    return path


def zctas():
    q = urllib.parse.urlencode({
        "geometry": ",".join(map(str, BBOX)), "geometryType": "esriGeometryEnvelope", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "where": "1=1",
        "outFields": "ZCTA5,AREALAND,INTPTLAT,INTPTLON,POP100", "outSR": 4326,
        "maxAllowableOffset": 0.0005, "geometryPrecision": 5, "f": "geojson"})
    fc = json.load(open(fetch(f"{ZCTA_LAYER}?{q}", "zcta_2020_memphis.geojson")))
    if fc.get("exceededTransferLimit"):
        sys.exit("TIGERweb returned a partial result (exceededTransferLimit); narrow the envelope or page the query.")
    if not fc.get("features"):
        sys.exit("TIGERweb returned no ZCTAs; the cached file may be an error page. Delete it and retry.")
    return fc


def relationships(zips):
    """ZCTA -> [(tract, land part, ZCTA land, tract land)] for our two counties, streamed from the national file."""
    path = os.path.join(CACHE, "zcta20_tract20_memphis.txt")
    if not os.path.exists(path):
        print("  downloading + filtering", os.path.basename(REL_URL), file=sys.stderr)
        part = path + ".part"
        with urllib.request.urlopen(urllib.request.Request(REL_URL, headers=UA), timeout=900) as r, open(part, "w") as f:
            for i, line in enumerate(io.TextIOWrapper(r, encoding="utf-8-sig")):
                cols = line.split("|")
                if i == 0 or (len(cols) > 9 and cols[9][:5] in COUNTIES):
                    f.write(line)
        os.replace(part, path)
    rel = {}
    for row in csv.DictReader(open(path, encoding="utf-8-sig"), delimiter="|"):
        z, g = row["GEOID_ZCTA5_20"], row["GEOID_TRACT_20"]
        if not z or z not in zips:
            continue
        rel.setdefault(z, []).append((g, int(row["AREALAND_PART"] or 0), int(row["AREALAND_ZCTA5_20"] or 0), int(row["AREALAND_TRACT_20"] or 0)))
    return rel


def rings(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    return geom["coordinates"]


def inside(pt, geom):
    """Even-odd point-in-polygon over every ring (holes included)."""
    x, y = pt
    hit = False
    for poly in rings(geom):
        for ring in poly:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                    hit = not hit
    return hit


def main():
    fc = zctas()
    tracts = json.load(open(os.path.join(CACHE, "tracts_2020.geojson")))   # written by build_tracts.py
    shapes = {f["properties"]["GEOID"]: f["geometry"] for f in tracts["features"]}
    if len(shapes) != 290:
        sys.exit(f"expected 290 tracts in the tract cache, found {len(shapes)}; re-run build_tracts.py")
    zips = {f["properties"]["ZCTA5"] for f in fc["features"]}
    rel = relationships(zips)

    out = []
    for f in sorted(fc["features"], key=lambda f: f["properties"]["ZCTA5"]):
        p = f["properties"]
        z, lat, lng = p["ZCTA5"], float(p["INTPTLAT"]), float(p["INTPTLON"])
        parts = [r for r in rel.get(z, []) if r[1] > 0]
        # Land area from the relationship file itself, so the parts add up to its total (TIGERweb's differs slightly).
        zland = parts[0][2] if parts else p["AREALAND"]
        tr = sorted(([g, round(part / zland, 4), round(part / tland, 4) if tland else None] for g, part, _, tland in parts),
                    key=lambda t: -t[1])
        center = next((g for g, *_ in tr if g in shapes and inside((lng, lat), shapes[g])), None)
        out.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "zip": z, "lat": round(lat, 5), "lng": round(lng, 5), "pop2020": p.get("POP100"),
            "in_area": min(1.0, round(sum(t[1] for t in tr), 3)),   # share of the ZCTA's land in Shelby + DeSoto
            "center_tract": center,
            "tracts": tr,                                        # [geoid, share of ZIP land, share of tract land]
            "counties": sorted({COUNTIES[g[:5]] for g, *_ in tr}),
        }})

    meta = {
        "built": datetime.date.today().isoformat(),
        "source": "U.S. Census Bureau: 2020 ZIP Code Tabulation Areas (TIGERweb) and the 2020 ZCTA-to-tract relationship file",
        "note": "ZCTAs approximate ZIP codes; PO-box-only ZIPs have none. Outlines simplified to about 50 m.",
        "bbox": BBOX,
    }
    json.dump({"type": "FeatureCollection", "properties": meta, "features": out}, open(OUT, "w"), separators=(",", ":"))
    n_in = sum(1 for f in out if f["properties"]["in_area"] > 0)
    print(f"wrote {OUT}: {len(out)} ZIP areas ({n_in} overlap Shelby/DeSoto), {os.path.getsize(OUT) // 1024} KB")


if __name__ == "__main__":
    main()
