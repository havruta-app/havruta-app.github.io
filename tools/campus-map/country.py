"""The map of the opening screen: src/landing/places.json. The outline of the land and where every institution's campuses are.

Outline: Natural Earth 1:10m, public domain, from the npm package world-atlas (`npm pack world-atlas@2`, countries-10m.json).
Places: the SITES list of build.py, so a campus added there appears here too. Runs by hand after such a change:
    pip install shapely && python tools/campus-map/country.py path/to/countries-10m.json
Numbers are kilometres from the middle of the country (x to the east, y to the south). There are no borders and no names of places in it.
"""
import json, math, sys
from pathlib import Path
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "src" / "landing" / "places.json"
LON, LAT = 35.05, 31.45
KX, KY = math.cos(math.radians(LAT)) * 111.32, 110.9
km = lambda lon, lat: ((lon - LON) * KX, (LAT - lat) * KY)
flat = lambda ring: [round(c, 1) for p in list(ring.coords)[:-1] for c in p]
# The two lakes, by eye: only so that the shape is recognised at a glance.
KINNERET = [(35.585, 32.895), (35.625, 32.885), (35.645, 32.84), (35.64, 32.78), (35.60, 32.715), (35.575, 32.705), (35.55, 32.76), (35.535, 32.80), (35.52, 32.845), (35.545, 32.875)]
DEAD_SEA = [(35.47, 31.765), (35.55, 31.76), (35.56, 31.5), (35.52, 31.4), (35.46, 31.33), (35.39, 31.34), (35.37, 31.45), (35.41, 31.58), (35.45, 31.70)]


def land(topo):
    (sx, sy), (ox, oy) = topo["transform"]["scale"], topo["transform"]["translate"]
    def arc(i):
        x = y = 0; out = []
        for dx, dy in topo["arcs"][~i if i < 0 else i]: x += dx; y += dy; out.append((x * sx + ox, y * sy + oy))
        return out[::-1] if i < 0 else out
    def ring(ids):
        out = []
        for i in ids: p = arc(i); out += p[1:] if out else p
        return out
    parts = [Polygon(ring(poly[0])).buffer(0.004) for g in topo["objects"]["countries"]["geometries"] if g.get("id") in ("376", "275")
             for poly in (g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]])]
    whole = unary_union(parts).buffer(-0.004)
    whole = max(getattr(whole, "geoms", [whole]), key=lambda p: p.area)
    return Polygon([km(*p) for p in whole.exterior.coords]).simplify(0.7)


def sites():
    text = (HERE / "build.py").read_text(encoding="utf8"); start = text.index("SITES = {"); scope = {"PIN": "pin"}
    exec(text[start:text.index("\n}\n", start) + 2], scope)
    return scope["SITES"]


def middle(where, what):
    if where is None: return sum(m[0] for m in what) / len(what), sum(m[1] for m in what) / len(what)
    return where if len(where) == 2 else ((where[0] + where[2]) / 2, (where[1] + where[3]) / 2)


shape = land(json.load(open(sys.argv[1])))
places = {}
for name, campuses in sites().items():
    places[name] = []
    for _, he, en, where, what in campuses:
        x, y = km(*middle(where, what))
        if shape.distance(Point(x, y)) > 0.5: sys.exit(f"{name}, {en}: not inside the outline")
        places[name].append([round(x, 1), round(y, 1), he, en])
water = [flat(Polygon([km(*p) for p in KINNERET]).exterior), flat(Polygon([km(*p) for p in DEAD_SEA]).intersection(shape).exterior)]
lines = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in places.items())
OUT.write_text(f'{{\n  "outline": {json.dumps(flat(shape.exterior))},\n  "water": {json.dumps(water)},\n  "places": {{\n{lines}\n  }}\n}}\n', encoding="utf8")
print(len(places), "institutions,", sum(map(len, places.values())), "campuses,", len(shape.exterior.coords), "points")
