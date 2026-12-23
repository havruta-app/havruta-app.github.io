"""Campus maps drawn by Havruta itself: public/campus-packs/<id>/map.json, from Overture Maps (OpenStreetMap data, ODbL).

Buildings change rarely, so this runs by hand, about once a year:
    pip install pyarrow shapely && python tools/campus-map/build.py [only,these]
Coordinates are metres from the corner of the map (x to the east, y to the south), each shape as x,y,dx,dy,dx,dy…
"""
import json, math, re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import pyarrow as pa, pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs
from shapely import from_wkb
from shapely.geometry import Point, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2] / "public" / "campus-packs"
BUCKET = "overturemaps-us-west-2/release/"
# id: (site, Hebrew, English, where, what)
#   where: a box, or a point with everything up to 900 m around it
#   what: names of the campus area in the map ("*": any college area there; none: the whole box), or for a branch between
#         city buildings its own buildings, each a point inside it with a name (PIN: no clear outline in the map, a small square)
PIN = "pin"
SITES = {
    "technion": [
        ("main", "קריית הטכניון", "Technion City", (35.008, 32.768, 35.032, 32.786), ["הטכניון - מכון טכנולוגי לישראל"]),
        ("medicine", "רפואה, בת גלים", "Medicine, Bat Galim", None, [(34.98372, 32.83427, "הפקולטה לרפואה ע״ש רפפורט", "Rappaport Faculty of Medicine")]),
        ("sarona", "שרונה, תל אביב", "Sarona, Tel Aviv", None, [(34.78776, 32.07222, "הטכניון, קמפוס שרונה", "Technion Sarona")]),
    ],
    "tau": [("main", "רמת אביב", "Ramat Aviv", (34.796, 32.105, 34.813, 32.121), ["אוניברסיטת תל אביב"])],
    "huji": [
        ("givat-ram", "גבעת רם", "Givat Ram", (35.188, 31.767, 35.206, 31.783), ["האוניברסיטה העברית - קמפוס גבעת רם"]),
        ("mount-scopus", "הר הצופים", "Mount Scopus", (35.233, 31.786, 35.252, 31.799), ["האוניברסיטה העברית - קמפוס הר הצופים"]),
        ("ein-kerem", "עין כרם", "Ein Kerem", (35.1455, 31.7625, 35.1525, 31.7675), []),
        ("rehovot", "רחובות", "Rehovot", (34.794, 31.899, 34.808, 31.910), ["הפקולטה לחקלאות של האוניברסיטה העברית"]),
    ],
    "bgu": [
        ("main", "קמפוס מרקוס", "Marcus Campus", (34.794, 31.256, 34.810, 31.268), ["אוניברסיטת בן גוריון בנגב"]),
        ("bergmann", "קמפוס ברגמן", "Bergmann Campus", (34.8004, 31.2523), ["אוניברסיטת בן גוריון קמפוס ברגמן"]),
        ("tuviyahu", "קמפוס טוביהו", "Tuviyahu Campus", (34.8020, 31.2467), ["הקריה ע\"ש דוד טוביהו- שלוחה של בן גוריון"]),
        ("sde-boker", "שדה בוקר", "Sde Boker", (34.7817, 30.8558), ["Jacob Blaustein Institutes for Desert Research (BIDR)", "בית הספר ללימודי מדבר ע\"ש כץ"]),
        ("eilat", "אילת", "Eilat", (34.9508, 29.5673), ["אוניברסיטת בן גוריון קמפוס אילת"]),
    ],
    # City campus: the addresses are from the university's own map for 2025/26. 4 Palmer Gate is missing: the open map does not say which building it is.
    "haifa": [
        ("main", "הר הכרמל", "Mount Carmel", (35.013, 32.754, 35.029, 32.767), ["אוניברסיטת חיפה"]),
        ("port", "קמפוס העיר (הנמל)", "City campus (port)", None, [
            (34.99826, 32.82061, "מתחם עמיר, הנמל 63–67", "Amir complex, 63–67 HaNamal"),
            (35.00153, 32.81843, "בניין דילן, הנמל 16", "Dylan building, 16 HaNamal"),
            (34.99785, 32.82094, "מעבדות החדשנות, הנמל 69", "Innovation labs, 69 HaNamal")]),
        ("design", "בית הספר לעיצוב", "School of Design", None, [(34.9899, 32.82091, "בית הספר לעיצוב, הגנים 21", "School of Design, 21 HaGanim")]),
    ],
    "biu": [("main", "רמת גן", "Ramat Gan", (34.8452, 32.0700), ["אוניברסיטת בר אילן"]), ("safed", "רפואה, צפת", "Medicine, Safed", (35.4979, 32.9619), ["הפקולטה לרפואה בגליל"])],
    "ariel": [("main", "קמפוס אריאל", "Ariel campus", (35.2070, 32.1046), ["אוניברסיטת אריאל"])],
    "openu": [
        ("main", "רעננה", "Ra'anana", (34.8877, 32.1880), ["האוניברסיטה הפתוחה"]),
        ("ramat-aviv", "רמת אביב", "Ramat Aviv", None, [(34.80847, 32.11653, "האוניברסיטה הפתוחה, קלוזנר 16", "Open University, 16 Klausner")]),
        ("rishon", "ראשון לציון", "Rishon LeZion", (34.7739, 31.9819), ["האוניברסיטה הפתוחה - קמפוס ראשון לציון"]),
        ("haifa", "חיפה, הנמל", "Haifa, port", None, [(35.00074, 32.81853, "האוניברסיטה הפתוחה, הנמל 29", "Open University, 29 HaNamal", PIN)]),
        ("nazareth", "נצרת", "Nazareth", None, [(35.30399, 32.70613, "האוניברסיטה הפתוחה, נצרת", "Open University, Nazareth", PIN)]),
    ],
    "runi": [("main", "הרצליה", "Herzliya", (34.8367, 32.1763), ["אוניברסיטת רייכמן"])],
    "weizmann": [("main", "רחובות", "Rehovot", (34.8143, 31.9079), ["מכון ויצמן למדע"])],
    "afeka": [("main", "תל אביב", "Tel Aviv", (34.8180, 32.1142), ["מכללת אפקה"])],
    "colman": [("main", "ראשון לציון", "Rishon LeZion", (34.7720, 31.9702), ["המכללה למנהל"])],
    "ono": [
        ("main", "השדרה האקדמית", "Academic Blvd", (34.8654, 32.0364), ["Ono Academic Collage"]),
        ("tsahal", "צה״ל 104", "104 Tsahal St", None, [(34.86276, 32.04894, "הקריה האקדמית אונו, צה״ל 104", "Ono Academic College, 104 Tsahal")]),
        ("haifa", "חיפה, הנמל", "Haifa, port", None, [(34.99948, 32.82029, "הקריה האקדמית אונו, הנמל 32", "Ono Academic College, 32 HaNamal")]),
    ],
    "hit": [("main", "חולון", "Holon", (34.7738, 32.0147), ["מכון טכנולוגי חולון"])],
    "braude": [("main", "כרמיאל", "Karmiel", (35.2830, 32.9143), ["מכללת אורט בראודה"])],
    "sce": [("main", "באר שבע", "Be'er Sheva", (34.7888, 31.2497), ["המכללה האקדמית להנדסה ע\"ש סמי שמעון"]), ("ashdod", "אשדוד", "Ashdod", (34.6601, 31.8071), ["המכללה האקדמית להנדסה קמפוס אשדוד"])],
    "mta": [("main", "יפו", "Jaffa", (34.7609, 32.0475), ["המכללה האקדמית תל אביב יפו"])],
    "yvc": [("main", "עמק יזרעאל", "Emek Yezreel", (35.2933, 32.6521), ["מכללת עמק יזרעאל"])],
    "jce": [("main", "רמת בית הכרם", "Ramat Beit HaKerem", (35.1939, 31.7685), ["עזריאלי מכללה אקדמית להנדסה ירושלים"])],
    "jct": [("main", "קמפוס לב", "Lev Campus", (35.1908, 31.7658), ["המרכז האקדמי לב"]), ("tal", "קמפוס טל", "Tal Campus", None, [(35.18973, 31.78541, "קמפוס טל", "Tal Campus")])],
    "shenkar": [
        ("main", "אנה פרנק", "Anne Frank St", None, [(34.80300, 32.08999, "שנקר, אנה פרנק 12", "Shenkar, 12 Anne Frank"), (34.80309, 32.09030, "ספריית שנקר", "Shenkar library")]),
        ("art", "בניין עלית", "Elite building", None, [(34.80390, 32.08308, "שנקר, ז׳בוטינסקי 8", "Shenkar, 8 Jabotinsky", PIN)]),
    ],
    "ruppin": [("main", "עמק חפר", "Emek Hefer", (34.9126, 32.3423), ["המרכז האקדמי רופין"]), ("michmoret", "מכמורת", "Michmoret", (34.8688, 32.4012), ["קמפוס רופין במכמורת"])],
    "sapir": [("main", "שער הנגב", "Sha'ar HaNegev", (34.5944, 31.5098), ["המכללה האקדמית ספיר"])],
    "telhai": [("east", "קמפוס מזרחי", "East campus", (35.5825, 33.2307), ["אוניברסיטת קריית שמונה בגליל קמפוס רודברג מזרחי"]), ("west", "קמפוס מערבי", "West campus", (35.5783, 33.2360), ["אוניברסיטת קריית שמונה בגליל קמפוס מערבי"])],
    "peres": [("main", "רחובות", "Rehovot", (34.7899, 31.9009), ["המרכז האקדמי פרס"])],
    "netanya": [("main", "נתניה", "Netanya", None, [(34.87798, 32.30708, "המכללה האקדמית נתניה", "Netanya Academic College"), (34.87985, 32.30750, "הספרייה", "Library")])],
    "kinneret": [("main", "עמק הירדן", "Jordan Valley", (35.5918, 32.7054), ["המכללה האקדמית כנרת בעמק הירדן"])],
    "ashkelon": [("main", "אשקלון", "Ashkelon", (34.5721, 31.6693), ["המכללה האקדמית אשקלון"])],
    "achva": [("main", "אחווה", "Achva", (34.7742, 31.7442), ["מכללת אחווה"])],
    "smkb": [("main", "תל אביב", "Tel Aviv", (34.7912, 32.1010), ["סמינר הקיבוצים"])],
    "wincol": [("levinsky", "לוינסקי, תל אביב", "Levinsky, Tel Aviv", (34.7971, 32.1372), ["המרכז האקדמי לוינסקי־וינגייט"]), ("wingate", "וינגייט", "Wingate", (34.8345, 32.2598), ["מכון וינגייט"])],
    "bezalel": [("main", "קמפוס מנדל", "Mandel Campus", None, [(35.22357, 31.78179, "בצלאל, זמורה 1", "Bezalel, 1 Zmora")])],
    "gordon": [("main", "חיפה", "Haifa", (34.9693, 32.8251), ["האקדמית גורדון"])],
    "oranim": [("main", "אורנים", "Oranim", (35.1088, 32.7121), ["אורנים"])],
    "beitberl": [("main", "בית ברל", "Beit Berl", (34.9264, 32.2014), ["המכללה האקדמית בית ברל"]), ("kalmaniya", "המדרשה, קלמניה", "HaMidrasha, Kalmaniya", (34.9184, 32.2009), ["קלמניה"])],
    "wgalil": [("main", "עכו", "Acre", (35.0865, 32.9369), ["המכללה האקדמית גליל מערבי"])],
    "hadassah": [("main", "ירושלים", "Jerusalem", (35.2211, 31.7831), ["מכללת הדסה"])],
    "kaye": [("main", "באר שבע", "Be'er Sheva", (34.7804, 31.2702), ["מכללת קיי להוראה"])],
    "dyellin": [("main", "ירושלים", "Jerusalem", None, [(35.19051, 31.78201, "המכללה לחינוך דוד ילין", "David Yellin College")])],
    "orot": [("main", "אלקנה", "Elkana", (35.0330, 32.1162), ["מכללת אורות ישראל"]), ("rehovot", "רחובות", "Rehovot", (34.8180, 31.9029), ["מורשת יעקב"])],
    "iac": [("main", "רמת גן", "Ramat Gan", (34.8320, 32.0644), ["המכללה האקדמית רמת גן"])],
    "qsm": [("main", "באקה אל-גרבייה", "Baqa al-Gharbiyye", (35.0340, 32.4215), "*")],
}


def frame_of(where, what):
    """The box to read: the one given, or 900 m around the point (300 m around a branch's own buildings)."""
    if where and len(where) == 4: return where
    xs, ys, r = ([where[0]], [where[1]], 900) if where else ([m[0] for m in what], [m[1] for m in what], 300)
    return min(xs) - r / 94000, min(ys) - r / 111000, max(xs) + r / 94000, max(ys) + r / 111000


# The names of the colleges, as the app shows them (src/campus/packs/colleges.ts).
NAMES = {m[1]: (m[2], m[3]) for m in re.finditer(r'^  (\w+): \["([^"]+)", "([^"]+)"', (ROOT.parents[1] / "src/campus/packs/colleges.ts").read_text("utf-8"), re.M)}
ROADS = {"footway": 0, "path": 0, "steps": 0, "pedestrian": 0, "cycleway": 0, "track": 0, "service": 1, "residential": 2, "living_street": 2,
         "unclassified": 2, "tertiary": 2, "secondary": 3, "primary": 3, "trunk": 3, "motorway": 3}


def table(s3, release, theme, kind, boxes, columns):
    """The country is read once, and the boxes are picked from memory: many boxes in the query itself take minutes."""
    d = ds.dataset(f"{BUCKET}{release}/theme={theme}/type={kind}/", filesystem=s3, format="parquet")
    side = lambda k: pc.field("bbox", k)
    t = d.to_table(columns={**{c: pc.field(c) for c in columns}, **{k: side(k) for k in ("xmin", "xmax", "ymin", "ymax")}},
                   filter=(side("xmin") < 35.7) & (side("xmax") > 34.2) & (side("ymin") < 33.35) & (side("ymax") > 29.45))
    x0, x1, y0, y1 = (t[k].to_numpy() for k in ("xmin", "xmax", "ymin", "ymax"))
    keep = None
    for a0, b0, a1, b1 in boxes:
        m = (x0 < a1) & (x1 > a0) & (y0 < b1) & (y1 > b0)
        keep = m if keep is None else keep | m
    return [{**r, "g": from_wkb(r.pop("geometry"))} for r in t.select(columns).filter(pa.array(keep)).to_pylist()]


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
    boxes = [frame_of(*s[3:]) for i in only for s in SITES[i]]
    base = ["names", "class", "geometry"]
    with ThreadPoolExecutor() as ex:
        land, build, roads = ex.map(lambda a: table(s3, release, a[0], a[1], boxes, base), [("base", "land_use"), ("buildings", "building"), ("transportation", "segment")])
    for i in only:
        sites = []
        for sid, he, en, where, what in SITES[i]:
            frame, marks = box(*frame_of(where, what)), [] if where else what
            areas = [] if marks else what
            if marks:  # each branch building: the outline that holds its point, or the nearest one within 20 m
                own = {}
                for m in marks:
                    at = Point(m[:2])
                    if PIN in m: own[m] = at.buffer(9 / 104000, cap_style=3); continue
                    q = min((r["g"] for r in build if r["g"].intersects(frame)), key=at.distance)
                    if at.distance(q) > 20 / 104000: sys.exit(f"{i}/{sid}: no building at {m[2]}")
                    own[m] = q
                x0, y0, x1, y1 = unary_union(list(own.values())).bounds
                area = box(x0 - 110 / 94000, y0 - 110 / 111000, x1 + 110 / 94000, y1 + 110 / 111000)
            else:
                area = unary_union([r["g"] for r in land if r["g"].intersects(frame) and (areas == "*" or (r["names"] or {}).get("primary") in areas) and r["class"] in ("university", "college")]) if areas else frame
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
            bs, around = [], []  # the campus, and nameless houses around it
            small = area.area * 94000 * 111000 < 60000  # a small campus is hard to find without the houses around it
            for r in build:
                at = r["g"].representative_point()
                inside = near.contains(at) and not marks
                if not inside and not ((small or marks) and view.contains(at) and view.buffer(100 / 111320).contains(r["g"])): continue
                if marks and any(r["g"] is g for g in own.values()): continue
                for p in parts(simple(r["g"], 0.8), "Polygon"):
                    if len(q := line(p.exterior.coords[:-1])) >= 6: bs.append([*names(r), q]) if inside else around.append(q)
            for m, g in own.items() if marks else ():
                for p in parts(simple(g, 0.8), "Polygon"): bs.append([m[2], m[3], line(p.exterior.coords[:-1])])
            if areas and not any(b[0] or b[1] for b in bs) and (mine := [b for b in build if near.contains(b["g"].representative_point())]):
                big = max(parts(simple(max(mine, key=lambda b: b["g"].area)["g"], 0.8), "Polygon"), key=lambda p: p.area)  # no names at all: the main building stands for the campus
                q = line(big.exterior.coords[:-1]); called = NAMES.get(i, (he, en)); bs = [[*called, q] if b[2] == q else b for b in bs]
            bs.sort(key=lambda b: (b[0] or b[1] or "~", b[2][:2]))
            ways = [[ROADS[r["class"]], q] for r in roads if r["class"] in ROADS and r["g"].intersects(view)
                    for p in parts(simple(r["g"].intersection(view), 1.5), "LineString") if len(q := line(p.coords)) >= 4]
            ways.sort(key=lambda x: (x[0], x[1][:2]))
            streets = {}  # on a small map, each street's name once, along its longest straight piece
            for r in roads if small or marks else ():
                n = names(r)
                if not (n[0] or n[1]) or r["class"] not in ROADS or not r["g"].intersects(view): continue
                for p in parts(r["g"].intersection(view), "LineString"):
                    c = [pt(q) for q in simple(p, 3).coords]
                    for a, b in zip(c, c[1:]):
                        if (d := math.dist(a, b)) > max(30, streets.get(n, (0,))[0]): streets[n] = (d, a, b)
            streets = [[*n, round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2), round((math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) + 90) % 180 - 90), round(d)] for n, (d, a, b) in streets.items()]
            sites.append({"id": sid, "name": {"he": he, "en": en}, "w": w, "h": h, "area": [line(p.exterior.coords[:-1]) for p in parts(simple(area, 2), "Polygon")] if areas else [], "buildings": bs, "ways": ways, **({"around": sorted(around)} if around else {}), **({"streets": sorted(streets, key=str)} if streets else {})})
            print(i, sid, f"{w}x{h} m,", len(bs), "buildings,", sum(1 for b in bs if b[0] or b[1]), "named,", len(ways), "ways")
        out = {"v": 1, "id": i, "source": {"name": "OpenStreetMap / Overture Maps", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL"}, "release": release, "sites": sites}
        (ROOT / i).mkdir(parents=True, exist_ok=True)
        (ROOT / i / "map.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")


main()
