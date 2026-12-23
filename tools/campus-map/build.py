"""Campus maps drawn by Havruta itself: public/campus-packs/<id>/map.json, from Overture Maps (OpenStreetMap data, ODbL).

Buildings change rarely, so this runs by hand, about once a year:
    pip install pyarrow shapely && python tools/campus-map/build.py [only,these]
Coordinates are metres from the corner of the map (x to the east, y to the south), each shape as x,y,dx,dy,dx,dy…
"""
import json, math, re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs
from shapely import from_wkb
from shapely.geometry import box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2] / "public" / "campus-packs"
BUCKET = "overturemaps-us-west-2/release/"
# id: (site, Hebrew, English, box around it, names of its area in the map; none: the box itself)
SITES = {
    "technion": [("main", "קריית הטכניון", "Technion City", (35.008, 32.768, 35.032, 32.786), ["הטכניון - מכון טכנולוגי לישראל"])],
    "tau": [("main", "רמת אביב", "Ramat Aviv", (34.796, 32.105, 34.813, 32.121), ["אוניברסיטת תל אביב"])],
    "huji": [
        ("givat-ram", "גבעת רם", "Givat Ram", (35.188, 31.767, 35.206, 31.783), ["האוניברסיטה העברית - קמפוס גבעת רם"]),
        ("mount-scopus", "הר הצופים", "Mount Scopus", (35.233, 31.786, 35.252, 31.799), ["האוניברסיטה העברית - קמפוס הר הצופים"]),
        ("ein-kerem", "עין כרם", "Ein Kerem", (35.1455, 31.7625, 35.1525, 31.7675), []),
        ("rehovot", "רחובות", "Rehovot", (34.794, 31.899, 34.808, 31.910), ["הפקולטה לחקלאות של האוניברסיטה העברית"]),
    ],
    "bgu": [("main", "קמפוס מרקוס", "Marcus Campus", (34.794, 31.256, 34.810, 31.268), ["אוניברסיטת בן גוריון בנגב"])],
    "haifa": [("main", "הר הכרמל", "Mount Carmel", (35.013, 32.754, 35.029, 32.767), ["אוניברסיטת חיפה"])],
}
ROADS = {"footway": 0, "path": 0, "steps": 0, "pedestrian": 0, "cycleway": 0, "track": 0, "service": 1, "residential": 2, "living_street": 2,
         "unclassified": 2, "tertiary": 2, "secondary": 3, "primary": 3, "trunk": 3, "motorway": 3}


def table(s3, release, theme, kind, boxes, columns):
    d = ds.dataset(f"{BUCKET}{release}/theme={theme}/type={kind}/", filesystem=s3, format="parquet")
    f = None
    for x0, y0, x1, y1 in boxes:
        g = (pc.field("bbox", "xmin") < x1) & (pc.field("bbox", "xmax") > x0) & (pc.field("bbox", "ymin") < y1) & (pc.field("bbox", "ymax") > y0)
        f = g if f is None else f | g
    return [{**r, "g": from_wkb(r.pop("geometry"))} for r in d.to_table(columns=columns, filter=f).to_pylist()]


def names(r):
    n = r["names"] or {}
    c = dict(n.get("common") or [])
    first, text = n.get("primary"), lambda x: re.sub(r"\s+", " ", x).strip()[:80] if x else 0
    he = c.get("he") or (first if first and re.search("[\u05d0-\u05ea]", first) else None)
    en = c.get("en") or (first if first and not re.search("[\u0590-\u06ff]", first) else None)
    return text(he), text(en)


def main():
    only = sys.argv[1].split(",") if len(sys.argv) > 1 else list(SITES)
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    release = max(i.base_name for i in s3.get_file_info(fs.FileSelector(BUCKET)))
    boxes = [s[3] for i in only for s in SITES[i]]
    base = ["names", "class", "geometry"]
    with ThreadPoolExecutor() as ex:
        land, build, roads = ex.map(lambda a: table(s3, release, a[0], a[1], boxes, base), [("base", "land_use"), ("buildings", "building"), ("transportation", "segment")])
    for i in only:
        sites = []
        for sid, he, en, bb, areas in SITES[i]:
            frame = box(*bb)
            area = unary_union([r["g"] for r in land if r["g"].intersects(frame) and (r["names"] or {}).get("primary") in areas and r["class"] == "university"]) if areas else frame
            if area.is_empty:
                sys.exit(f"{i}/{sid}: the campus area was not found; look for its new name")
            # degrees to metres around this place
            x0, y0, x1, y1 = area.bounds
            kx, ky, pad = 111320 * math.cos(math.radians((y0 + y1) / 2)), 110950, 40
            pt = lambda p: (round((p[0] - x0) * kx) + pad, round((y1 - p[1]) * ky) + pad)

            def line(coords, step=1.0):
                out, last = [], None
                for p in map(pt, coords):
                    if last is None: out += p
                    elif p != last: out += (p[0] - last[0], p[1] - last[1])
                    else: continue
                    last = p
                return out

            simple = lambda g, m: g.simplify(m / 111320, preserve_topology=True)
            parts = lambda g, kind: [p for p in getattr(g, "geoms", [g]) if p.geom_type == kind]
            near = area.buffer(15 / 111320)
            w, h = pt((x1, y0)); w += pad; h += pad
            view = box(x0 - pad / kx, y0 - pad / ky, x1 + pad / kx, y1 + pad / ky)
            bs = []
            for r in build:
                if not near.contains(r["g"].representative_point()): continue
                for p in parts(simple(r["g"], 0.8), "Polygon"):
                    if len(q := line(p.exterior.coords[:-1])) >= 6: bs.append([*names(r), q])
            bs.sort(key=lambda b: (b[0] or b[1] or "~", b[2][:2]))
            ways = [[ROADS[r["class"]], q] for r in roads if r["class"] in ROADS and r["g"].intersects(view)
                    for p in parts(simple(r["g"].intersection(view), 1.5), "LineString") if len(q := line(p.coords)) >= 4]
            ways.sort(key=lambda x: (x[0], x[1][:2]))
            sites.append({"id": sid, "name": {"he": he, "en": en}, "w": w, "h": h, "area": [line(p.exterior.coords[:-1]) for p in parts(simple(area, 2), "Polygon")] if areas else [], "buildings": bs, "ways": ways})
            print(i, sid, f"{w}x{h} m,", len(bs), "buildings,", sum(1 for b in bs if b[0] or b[1]), "named,", len(ways), "ways")
        out = {"v": 1, "id": i, "source": {"name": "OpenStreetMap / Overture Maps", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL"}, "release": release, "sites": sites}
        (ROOT / i).mkdir(parents=True, exist_ok=True)
        (ROOT / i / "map.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")


main()
