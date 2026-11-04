#!/usr/bin/env python3
# 从 OpenStreetMap 数据生成小镇地图字符画（world.js 里的 MAP）。
# 只在想重新对齐真实地图时手动跑：
#   curl -o osm.xml "https://api.openstreetmap.org/api/0.6/map?bbox=110.95,33.21,111.05,33.28"
#   python3 scripts/gen-map.py osm.xml
# 一格 200 米，和 build-terrain.js、build-satellite.py 用同一套坐标（GEO），三者严格对齐。
# 生成后会打印字符画，地标（会馆、集市、界碑）按真实描述手工摆在古街两侧，见 LANDMARKS。
import sys
import math
import xml.etree.ElementTree as ET

# 地图左上角经纬度、每格经纬度跨度（约 200 米）
GEO = {'lon0': 110.982, 'lat0': 33.264, 'dlon': 0.00216, 'dlat': 0.0018, 'w': 24, 'h': 20}


def load(path):
    r = ET.parse(path).getroot()
    nodes = {n.get('id'): (float(n.get('lon')), float(n.get('lat'))) for n in r.iter('node')}
    ways = []
    for w in r.iter('way'):
        tags = {t.get('k'): t.get('v') for t in w.findall('tag')}
        pts = [nodes[n.get('ref')] for n in w.findall('nd') if n.get('ref') in nodes]
        ways.append((w.get('id'), tags, pts))
    byid = {wid: pts for wid, _, pts in ways}
    rels = []
    for rel in r.iter('relation'):
        tags = {t.get('k'): t.get('v') for t in rel.findall('tag')}
        outers = [byid[m.get('ref')] for m in rel.findall('member') if m.get('type') == 'way' and m.get('role') == 'outer' and m.get('ref') in byid]
        rels.append((tags, outers))
    places = []
    for n in r.iter('node'):
        tags = {t.get('k'): t.get('v') for t in n.findall('tag')}
        if tags.get('place') or tags.get('historic'):
            places.append((tags.get('name', ''), float(n.get('lon')), float(n.get('lat')), tags.get('place') or tags.get('historic')))
    return ways, rels, places


def to_xy(lon, lat):
    # 米制平面坐标（相对左上角），x 向东 y 向南
    kx = 111320 * math.cos(math.radians(33.25))
    return ((lon - GEO['lon0']) * kx, (GEO['lat0'] - lat) * 110570)


def seg_dist(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def line_dist(p, pts):
    return min(seg_dist(p, pts[i], pts[i + 1]) for i in range(len(pts) - 1)) if len(pts) > 1 else 1e9


def inside(p, poly):
    x, y = p
    c = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            c = not c
    return c


def main(path):
    ways, rels, places = load(path)
    W, H = GEO['w'], GEO['h']
    cm = 200.0
    centers = [[(GEO['lon0'] + (c + .5) * GEO['dlon'], GEO['lat0'] - (r + .5) * GEO['dlat']) for c in range(W)] for r in range(H)]
    cxy = [[to_xy(*centers[r][c]) for c in range(W)] for r in range(H)]

    water_polys = []
    river_lines = []
    road_lines = []
    bridges = []
    for wid, tags, pts in ways:
        xy = [to_xy(*p) for p in pts]
        if len(xy) < 2:
            continue
        if tags.get('natural') == 'water' and pts[0] == pts[-1]:
            water_polys.append(xy)
        if tags.get('waterway') == 'river':
            river_lines.append(xy)
        if tags.get('bridge') == 'yes':
            bridges.append(xy)
        elif tags.get('highway') in ('primary', 'secondary', 'tertiary'):
            road_lines.append((tags.get('highway'), xy))
    for tags, outers in rels:
        if tags.get('natural') == 'water' or tags.get('water') == 'river':
            for o in outers:
                water_polys.append([to_xy(*p) for p in o])

    # 高程：每格四角平均，减去江面
    dem = load_dem()

    def elev(c, r):
        if not dem:
            return 0
        P, C1 = dem['pad'], dem['cols'] + 1
        d = dem['data']
        return sum(d[(r + P + b) * C1 + (c + P + a)] for a in (0, 1) for b in (0, 1)) / 4 - dem['base']

    grid = [['.'] * W for _ in range(H)]
    # 1. 江河：河道中心线两侧各 0.7 格
    for r in range(H):
        for c in range(W):
            p = cxy[r][c]
            if any(line_dist(p, l) < cm * 0.7 for l in river_lines) or any(inside(p, poly) for poly in water_polys):
                grid[r][c] = '~'
    # 2. 桥：桥的线穿过的水格
    for r in range(H):
        for c in range(W):
            if grid[r][c] == '~' and any(line_dist(cxy[r][c], b) < cm * 0.6 for b in bridges):
                grid[r][c] = 'H'
    # 3. 古街：江东岸那条南北大路，每行取离 16 列最近的路格，拉成连续的一条
    roads = [[any(line_dist(cxy[r][c], l) < cm * 0.45 for _, l in road_lines) for c in range(W)] for r in range(H)]
    street = {}
    for r in range(STREET[0], STREET[1] + 1):
        cand = [c for c in range(14, 19) if roads[r][c] and grid[r][c] == '.']
        street[r] = min(cand, key=lambda c: abs(c - 16.4)) if cand else street.get(r - 1, 16)
    for r in range(STREET[0], STREET[1] + 1):
        grid[r][street[r]] = '='
        if r > STREET[0] and street[r] != street[r - 1]:
            grid[r][street[r - 1]] = '='      # 拐弯处补一格，保证上下连通
    grid[STREET[0]][street[STREET[0]]] = 'G'
    # 4. 其余的路：江西岸是村道，古街以北沿江是滨江路，以南的岔路也算村道
    for r in range(H):
        for c in range(W):
            if not roads[r][c] or grid[r][c] != '.':
                continue
            if r < STREET[0] and c >= 11:
                grid[r][c] = '+'
            elif c < 14 or r > STREET[1]:
                grid[r][c] = '-'
    # 5. 山：比江面高 45 米是坡地（便宜，能买），高 110 米以上是山（不能买，按真实高度画）
    for r in range(H):
        for c in range(W):
            if grid[r][c] != '.':
                continue
            e = elev(c, r)
            if e > 110:
                grid[r][c] = 'M'
            elif e > 45:
                grid[r][c] = '^'
    # 6. 手工摆的地标、码头
    for ch, c0, r0, w, h in LANDMARKS:
        for r in range(r0, r0 + h):
            for c in range(c0, c0 + w):
                grid[r][c] = ch
    for c, r in DOCKS:
        grid[r][c] = 'D'

    rows = [''.join(row) for row in grid]
    print("const MAP = [\n" + ',\n'.join("  '" + x + "'" for x in rows) + "\n];\n")
    print('const PLACES = [')
    for name, lon, lat, kind in places:
        x, y = to_xy(lon, lat)
        c, r = x / cm, y / cm
        if name in SHOW_PLACES and 0 <= c < W and 0 <= r < H:
            print("  { name: '%s', x: %.1f, y: %.1f, kind: '%s' }," % (name, c, r, 'town' if '荆紫关' in name else 'village'))
    print('];')


def load_dem():
    import json
    import os
    f = os.path.join(os.path.dirname(__file__), '..', 'public', 'terrain.js')
    if not os.path.exists(f):
        return None
    t = open(f, encoding='utf-8').read()
    return json.loads(t[t.index('{'):t.rindex('}') + 1])


# 古街从第几行到第几行（北街口到南街尾）
STREET = (3, 15)
# 地标：字符、左上列、左上行、宽、高。按真实描述摆：山陕会馆在古街东侧坐东向西，平浪宫在南街东侧；
# 禹王宫、江西会馆查不到准确位置，放在北街、中街东侧；集市是游戏里加的，放在中街
LANDMARKS = [
    ('Y', 17, 4, 2, 2),
    ('M', 17, 6, 2, 2),
    ('S', 17, 8, 2, 2),
    ('W', 17, 10, 2, 2),
    ('P', 18, 13, 2, 2),
    ('B', 3, 6, 2, 2),
]
# 码头：西岸魏村一个，东岸古街边两个
DOCKS = [(12, 9), (15, 8), (15, 12)]
SHOW_PLACES = ['白浪', '码头村', '魏村', '穆营村', '汉王坪村', '北街村', '中街村', '南街村', '白浪镇', '荆紫关镇']


if __name__ == '__main__':
    main(sys.argv[1])
