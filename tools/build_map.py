"""Build assets/europe-1914.svg from historical-basemaps world_1914.geojson.

Usage: python3 -I tools/build_map.py <world_1914.geojson> assets/europe-1914.svg

world_1914.geojson comes from github.com/aourednik/historical-basemaps
(geojson/world_1914.geojson).
"""
import json, math, sys

SRC, OUT = sys.argv[1], sys.argv[2]

# Lambert azimuthal equal-area centred on Europe (spherical form of EPSG:3035)
LON0, LAT0 = math.radians(15), math.radians(52)
def laea(lon, lat):
    l, p = math.radians(lon) - LON0, math.radians(lat)
    k = math.sqrt(2 / (1 + math.sin(LAT0) * math.sin(p) + math.cos(LAT0) * math.cos(p) * math.cos(l)))
    x = k * math.cos(p) * math.sin(l)
    y = k * (math.cos(LAT0) * math.sin(p) - math.sin(LAT0) * math.cos(p) * math.cos(l))
    return x, -y

# Frame: Ireland to the Volga, northern Norway to Crete
W = 1200
corners = [laea(-11, 36), laea(-11, 61), laea(50, 47), laea(15, 71.5), laea(26, 34.2), laea(45, 66)]
X0 = min(laea(-10.6, 36.5)[0], laea(-11, 52)[0]); X1 = laea(48, 52)[0]
Y0 = laea(15, 71.6)[1]; Y1 = laea(25, 34.2)[1]
S = W / (X1 - X0)
H = round((Y1 - Y0) * S)
def px(lon, lat):
    x, y = laea(lon, lat)
    return (x - X0) * S, (y - Y0) * S

NAME_IDS = {
    'Luxembourg': 'luxembourg', 'Switzerland': 'switzerland', 'Belgium': 'belgium',
    'Spain': 'spain', 'Montenegro': 'montenegro', 'Albania': 'albania', 'Portugal': 'portugal',
    'Netherlands': 'netherlands', 'Norway': 'norway', 'Grand Duchy of Finland': 'finland',
    'Serbia': 'serbia', 'Kingdom of Italy': 'italy', 'Romania': 'romania',
    'Austro-Hungarian Empire': 'austria-hungary', 'France': 'france',
    'Ottoman Empire': 'ottoman-empire', 'Sweden': 'sweden', 'Denmark': 'denmark',
    'Greece': 'greece', 'Bulgaria': 'bulgaria', 'German Empire': 'germany',
    'Russian Empire': 'russia', 'Georgia': 'russia',  # Georgia was Russian in 1914
}
CLASS = {
    'germany': 'alliance', 'austria-hungary': 'alliance', 'italy': 'alliance-uncommitted',
    'france': 'entente', 'russia': 'entente', 'united-kingdom': 'entente', 'ireland': 'entente',
    'finland': 'entente', 'serbia': 'entente-aligned', 'montenegro': 'entente-aligned',
}
# Paint order: big states first, small ones last (matches the old map)
ORDER = ['ireland', 'united-kingdom', 'portugal', 'spain', 'norway', 'sweden', 'russia', 'germany',
         'austria-hungary', 'france', 'italy', 'finland', 'denmark', 'netherlands', 'belgium',
         'luxembourg', 'switzerland', 'romania', 'ottoman-empire', 'bulgaria', 'greece', 'serbia',
         'montenegro', 'albania']

def centroid(ring):
    xs = [c[0] for c in ring]; ys = [c[1] for c in ring]
    return sum(xs) / len(xs), sum(ys) / len(ys)

def unnamed_owner(lon, lat):
    """Owner of an unnamed island polygon in 1914."""
    if lon < 0 and 49 < lat < 61.5: return 'united-kingdom'
    if -8 < lon < -6 and 61.5 < lat < 63: return 'denmark'       # Faroes
    if 27 < lon < 28.5 and 35.8 < lat < 37: return None          # Dodecanese (Italian-occupied)
    if 19 < lon < 27 and 34.5 < lat < 40: return 'greece'        # Ionian and Aegean islands, Crete
    return None

data = json.load(open(SRC))
shapes = {k: [] for k in ORDER}
shore = []
for f in data['features']:
    g = f['geometry']
    if not g: continue
    polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    name = f['properties'].get('NAME')
    for poly in polys:
        lon, lat = centroid(poly[0])
        if name == 'United Kingdom of Great Britain and Ireland':
            owner = 'ireland' if lon < -5.9 and lat < 55.5 else 'united-kingdom'
        elif name in NAME_IDS:
            owner = NAME_IDS[name]
        elif name is None:
            owner = unnamed_owner(lon, lat)
        else:
            owner = None
        (shapes[owner] if owner else shore).append(poly)

# ---- clip (Sutherland-Hodgman against a padded frame) and simplify ----
PAD = 30
def clip(ring):
    def edge(pts, inside, cut):
        out = []
        for i, cur in enumerate(pts):
            prev = pts[i - 1]
            if inside(cur):
                if not inside(prev): out.append(cut(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cut(prev, cur))
        return out
    def ix(a, b, x): t = (x - a[0]) / (b[0] - a[0]); return (x, a[1] + t * (b[1] - a[1]))
    def iy(a, b, y): t = (y - a[1]) / (b[1] - a[1]); return (a[0] + t * (b[0] - a[0]), y)
    lo, hx, hy = -PAD, W + PAD, H + PAD
    for inside, cut in [
        (lambda p: p[0] >= lo, lambda a, b: ix(a, b, lo)),
        (lambda p: p[0] <= hx, lambda a, b: ix(a, b, hx)),
        (lambda p: p[1] >= lo, lambda a, b: iy(a, b, lo)),
        (lambda p: p[1] <= hy, lambda a, b: iy(a, b, hy)),
    ]:
        ring = edge(ring, inside, cut)
        if not ring: return []
    return ring

def dp(pts, tol):
    if len(pts) < 3: return pts
    stack, keep = [(0, len(pts) - 1)], {0, len(pts) - 1}
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        n = math.hypot(dx, dy) or 1e-9
        best, bi = 0, None
        for i in range(a + 1, b):
            d = abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / n
            if d > best: best, bi = d, i
        if bi is not None and best > tol:
            keep.add(bi); stack += [(a, bi), (bi, b)]
    return [pts[i] for i in sorted(keep)]

def area(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2

def path(polys, tol=0.5, min_area=6):
    parts = []
    for poly in polys:
        for ri, ring in enumerate(poly):
            pts = clip([px(*c[:2]) for c in ring])
            if len(pts) < 3 or area(pts) < (min_area if ri == 0 else 2): continue
            pts = dp(pts[:-1] if pts[0] == pts[-1] else pts, tol)
            if len(pts) < 3: continue
            parts.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + 'Z')
    return ''.join(parts)

def label_point(polys):
    """Area-weighted centroid of the largest visible piece."""
    best = None
    for poly in polys:
        pts = clip([px(*c[:2]) for c in poly[0]])
        if len(pts) < 3: continue
        a = area(pts)
        if not best or a > best[0]: best = (a, pts)
    pts = best[1]
    A = cx = cy = 0
    for i in range(len(pts)):
        x0, y0 = pts[i - 1]; x1, y1 = pts[i]
        c = x0 * y1 - x1 * y0
        A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    return cx / (3 * A), cy / (3 * A)

# Labels: (text lines, size, optional lon/lat override)
LABELS = {
    'germany': (['GERMAN EMPIRE'], 'lg', (11.5, 51.6)),
    'austria-hungary': (['AUSTRIA-', 'HUNGARY'], 'md', (18.5, 47.6)),
    'russia': (['RUSSIAN EMPIRE'], 'lg', (37, 55.5)),
    'france': (['FRANCE'], 'md', (2.5, 46.8)),
    'italy': (['ITALY'], 'md', (13.2, 42.6)),
    'united-kingdom': (['UNITED', 'KINGDOM'], 'md', (-1.8, 52.8)),
    'ireland': (['IRELAND'], 'sm', None),
    'spain': (['SPAIN'], 'md', (-3.7, 40.0)),
    'portugal': (['PORT.'], 'sm', (-8.0, 39.7)),
    'sweden': (['SWEDEN'], 'sm', (15.2, 62.5)),
    'finland': (['FINLAND'], 'sm', (26.5, 63.0)),
    'norway': (['NORWAY'], 'sm', (9.5, 61.6)),
    'denmark': (['DEN.'], 'xs', (9.2, 56.1)),
    'netherlands': (['NETH.'], 'xs', (5.6, 52.3)),
    'belgium': (['BELG.'], 'xs', (4.6, 50.6)),
    'luxembourg': (['LUX.'], 'xs', (6.1, 49.65)),
    'switzerland': (['SWISS'], 'xs', (8.2, 46.8)),
    'romania': (['ROMANIA'], 'sm', (25.0, 45.6)),
    'serbia': (['SERBIA'], 'xs', (21.0, 43.6)),
    'montenegro': (['MONT.'], 'xs', (19.2, 42.75)),
    'albania': (['ALB.'], 'xs', (20.1, 41.0)),
    'bulgaria': (['BULGARIA'], 'sm', (25.3, 42.7)),
    'greece': (['GREECE'], 'sm', (22.0, 39.5)),
    'ottoman-empire': (['OTTOMAN EMPIRE'], 'sm', (32.0, 39.3)),
}
LINE = {'lg': 24, 'md': 16, 'sm': 12, 'xs': 9}

out = [f'''<?xml version="1.0" encoding="UTF-8"?>
<!--
  europe-1914.svg

  Political map of Europe in June 1914, on the eve of the July Crisis.

  Generated from the 1914 borders in historical-basemaps
  (github.com/aourednik/historical-basemaps, GPL-3.0), drawn with a
  Lambert azimuthal equal-area projection centred on 15°E 52°N.
  Ireland is drawn as its own shape so it can be hovered, but it is part
  of the United Kingdom. Land outside the playable states (North Africa,
  the Dodecanese, Malta) is drawn as plain shore.

  Every playable state is one <path class="land ..."> with its id; later
  paths are painted over earlier ones, so small states come last.

  Status classes:
    .alliance              - Triple Alliance great power (Germany, Austria-Hungary)
    .alliance-uncommitted  - Triple Alliance member keeping its options open (Italy)
    .entente               - Triple Entente power and its territory (France, Russia, UK)
    .entente-aligned       - Small state backed by Russia (Serbia, Montenegro)
    .neutral               - Neutral or unaligned state
-->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Poppins, 'Segoe UI', sans-serif">
  <defs>
    <pattern id="uncommittedHatch" width="10" height="10" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="#c8553d" />
      <line x1="0" y1="0" x2="0" y2="10" stroke="#efb7a4" stroke-width="4" />
    </pattern>
    <pattern id="seaGrid" width="40" height="40" patternUnits="userSpaceOnUse">
      <rect width="40" height="40" fill="#34506f" />
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#3d5b7c" stroke-width="1" />
    </pattern>
  </defs>

  <style>
    .land {{ stroke: #22344a; stroke-width: 1; stroke-linejoin: round; }}
    .shore {{ fill: #4a6585; stroke: #22344a; stroke-width: 0.8; }}
    .alliance             {{ fill: #c8553d; }}
    .alliance-uncommitted {{ fill: url(#uncommittedHatch); }}
    .entente              {{ fill: #86aacb; }}
    .entente-aligned      {{ fill: #6fb39b; }}
    .neutral              {{ fill: #f0e4c6; }}

    .label {{
      fill: #2a2418;
      text-anchor: middle;
      letter-spacing: 1.5px;
      paint-order: stroke;
      stroke: #f3ecdc;
      stroke-width: 3px;
      font-weight: bold;
    }}
    .label-lg {{ font-size: 22px; }}
    .label-md {{ font-size: 14px; }}
    .label-sm {{ font-size: 10px; }}
    .label-xs {{ font-size: 7px; stroke-width: 2px; letter-spacing: 0.5px; }}
  </style>

  <rect x="0" y="0" width="{W}" height="{H}" fill="url(#seaGrid)" />
''']
out.append(f'  <path class="shore" d="{path(shore, 0.8, 20)}" />\n')
for cid in ORDER:
    d = path(shapes[cid])
    out.append(f'  <path id="{cid}" class="land {CLASS.get(cid, "neutral")}" d="{d}" />\n')

out.append('\n')
for cid in ORDER:
    lines, size, at = LABELS[cid]
    x, y = px(*at) if at else label_point(shapes[cid])
    y -= (len(lines) - 1) * LINE[size] / 2
    first, rest = lines[0], ''.join(f'<tspan x="{x:.0f}" dy="{LINE[size]}">{t}</tspan>' for t in lines[1:])
    out.append(f'  <text class="label label-{size}" x="{x:.0f}" y="{y + LINE[size] / 3:.0f}">{first}{rest}</text>\n')
out.append('</svg>\n')

open(OUT, 'w').write(''.join(out))
print('size', W, H, 'bytes', sum(map(len, out)))
for cid in ORDER:
    if not shapes[cid]: print('MISSING', cid)
