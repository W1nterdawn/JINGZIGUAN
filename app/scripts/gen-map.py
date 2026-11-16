#!/usr/bin/env python3
# 从真实数据生成小镇地图字符画（world.js 里的 MAP），一格 100 米。
#
# 数据：
#   OpenStreetMap：丹江水域多边形、白浪河、桥、省道和村道（ODbL）
#   高德 POI：古街上各座古建筑的坐标（GCJ-02，脚本里换算成 WGS-84）
#   真实高程：public/terrain.js（scripts/build-terrain.js 生成）
#
# 用法（只在想重新对齐真实地图时手动跑）：
#   curl -o osm.xml       "https://api.openstreetmap.org/api/0.6/map?bbox=110.95,33.21,111.05,33.28"
#   curl -o river1.xml    "https://api.openstreetmap.org/api/0.6/way/963832865/full"
#   curl -o river2.xml    "https://api.openstreetmap.org/api/0.6/way/963832745/full"
#   python3 scripts/gen-map.py osm.xml river1.xml river2.xml
# 打印出 MAP 和 PLACES，贴进 world.js。GEO 要和 build-terrain.js 一致。
import math
import os
import sys
import json
import xml.etree.ElementTree as ET

# 2.0：一格 50 米（同样的地理范围，格子是原来的 4 倍）
GEO = {'lon0': 110.984, 'lat0': 33.259, 'dlon': 0.00054, 'dlat': 0.00045, 'w': 100, 'h': 80, 'cellM': 50}
# 下面写死的距离、坐标原来按 100 米一格调的，乘 K 换成现在的格子
K = 100 / GEO['cellM']

# ---------- GCJ-02 -> WGS-84（高德坐标换算） ----------
_A, _EE = 6378245.0, 0.00669342162296594323


def _tlat(x, y):
    r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
    r += (160 * math.sin(y / 12 * math.pi) + 320 * math.sin(y * math.pi / 30)) * 2 / 3
    return r


def _tlon(x, y):
    r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(x * math.pi) + 40 * math.sin(x / 3 * math.pi)) * 2 / 3
    r += (150 * math.sin(x / 12 * math.pi) + 300 * math.sin(x / 30 * math.pi)) * 2 / 3
    return r


def gcj2wgs(lon, lat):
    dlat, dlon = _tlat(lon - 105, lat - 35), _tlon(lon - 105, lat - 35)
    rl = lat / 180 * math.pi
    m = 1 - _EE * math.sin(rl) ** 2
    sm = math.sqrt(m)
    dlat = dlat * 180 / ((_A * (1 - _EE)) / (m * sm) * math.pi)
    dlon = dlon * 180 / (_A / sm * math.cos(rl) * math.pi)
    return lon - dlon, lat - dlat


# 古街上由北往南的古建筑（高德坐标），连起来就是明清古街
STREET_POIS = [
    ('古街北头', 111.021403, 33.252770),
    ('北街', 111.020889, 33.250988),
    ('古建筑群', 111.022232, 33.248692),
    ('河南会馆', 111.021464, 33.246390),
    ('观园博物馆', 111.021349, 33.245292),
    ('山陕会馆', 111.021903, 33.244047),
    ('禹王宫', 111.021936, 33.243630),
    ('马饮桥', 111.022164, 33.242942),
    ('万寿宫', 111.022486, 33.242184),
    ('平浪宫', 111.023489, 33.240494),
    ('古关门', 111.023359, 33.237631),
]
# 地标：字符、高德坐标、放在古街哪一侧（E 东 / W 西 / on 就在街上）
LANDMARK_POIS = [
    ('S', '山陕会馆', 111.021903, 33.244047, 'E'),   # 坐东向西
    ('Y', '禹王宫', 111.021936, 33.243630, 'W'),
    ('W', '万寿宫', 111.022486, 33.242184, 'E'),     # 江西会馆
    ('P', '平浪宫', 111.023489, 33.240494, 'E'),
    ('N', '河南会馆', 111.021464, 33.246390, 'W'),
    ('C', '城隍庙', 111.024468, 33.250189, 'E'),
]
GATES = [('古街北头', 111.021403, 33.252770), ('古关门', 111.023359, 33.237631)]
# 一脚踏三省界碑（OSM，已是 WGS-84）
STELE = (110.9884205, 33.2538712)
SHOW_PLACES = ['白浪', '码头村', '魏村', '穆营村', '汉王坪村', '白浪镇']


# 高德数据（amap-data.json）：路名、真实地点（客车站、镇政府、理发店…）
try:
    AMAP = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'amap-data.json'), encoding='utf-8'))
except Exception:
    AMAP = {'roads': [], 'pois': []}


def road_name(pts):
    # 跟高德路径规划里带名字的那几段比：平均离得最近、又在半格以内的就是这条路的名字
    best, bd = None, 0.5 * K
    dense = densify(pts, 0.3)
    names = {}
    for st in AMAP['roads']:
        names.setdefault(st['name'], []).append([cell_of(*q) for q in st['ll']])
    for name, segs in names.items():
        d = sum(min(line_dist(p[0], p[1], sg) for sg in segs) for p in dense) / len(dense)
        if d < bd:
            bd, best = d, name
    return best


def cell_of(lon, lat):
    return (lon - GEO['lon0']) / GEO['dlon'], (GEO['lat0'] - lat) / GEO['dlat']


def load_osm(paths):
    nodes, ways = {}, {}
    for p in paths:
        r = ET.parse(p).getroot()
        for n in r.iter('node'):
            nodes[n.get('id')] = (float(n.get('lon')), float(n.get('lat')), {t.get('k'): t.get('v') for t in n.findall('tag')})
        for w in r.iter('way'):
            ways[w.get('id')] = ({t.get('k'): t.get('v') for t in w.findall('tag')}, [x.get('ref') for x in w.findall('nd')])
    return nodes, ways


def inside(px, py, poly):
    c = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1 + 1e-12) + x1:
            c = not c
    return c


def seg_dist(px, py, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L))
    return math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)


def line_dist(px, py, pts):
    return min(seg_dist(px, py, pts[i], pts[i + 1]) for i in range(len(pts) - 1)) if len(pts) > 1 else 1e9


def fmt(pts):
    return '[' + ','.join('[%.2f,%.2f]' % (x, y) for x, y in pts) + ']'


def simplify(pts, tol):
    # Douglas-Peucker：去掉几乎在一条直线上的点
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dmax, k = 0, 0
    for i in range(1, len(pts) - 1):
        d = seg_dist(pts[i][0], pts[i][1], a, b)
        if d > dmax:
            dmax, k = d, i
    if dmax <= tol:
        return [a, b]
    return simplify(pts[:k + 1], tol)[:-1] + simplify(pts[k:], tol)


def clip_box(pts, W, H, m=0.3):
    # 裁到地图范围内，出界的部分断开（不往地图外的山里画）
    out, cur = [], []
    for p in pts:
        if -m <= p[0] <= W + m and -m <= p[1] <= H + m:
            cur.append(p)
        else:
            if len(cur) >= 2:
                out.append(cur)
            cur = []
    if len(cur) >= 2:
        out.append(cur)
    return out


def length(pts):
    return sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))


def densify(pts, step=0.25):
    out = []
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        n = max(1, int(math.ceil(math.hypot(b[0] - a[0], b[1] - a[1]) / step)))
        for k in range(n):
            out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
    out.append(pts[-1])
    return out


def tidy_roads(lines, street, W, H):
    # 1. 裁到地图里、加密成等距点
    pieces = []
    for l in lines:
        for c in clip_box(l, W, H):
            pieces.append(densify(c))
    # 2. 长的先放；后来的点要是落在已经放好的路上（0.4 格内），就剪掉那一段 -> 不会两条路叠在一起
    pieces.sort(key=length, reverse=True)
    kept = [densify(street)]
    out = []
    for pc in pieces:
        cur = []
        for p in pc:
            near = any(line_dist(p[0], p[1], k) < 0.4 * K for k in kept)
            if near:
                if len(cur) >= 2:
                    out.append(cur)
                cur = []
            else:
                cur.append(p)
        if len(cur) >= 2:
            out.append(cur)
        kept.extend(o for o in out if o not in kept)
    # 3. 太短的碎段不要；端点离别的路不到 0.9 格就吸附过去，路口接上
    def edge(p):
        return min(p[0], p[1], W - p[0], H - p[1])
    # 地图角上贴边的小碎段（一头在边上、又不长）不要；连桥、连古街的短段留着
    out = [o for o in out if length(o) >= 1.5 * K and not (length(o) < 3.5 * K and min(edge(o[0]), edge(o[-1])) < 0.8 * K)]
    allr = [densify(street)] + out

    def snap(p, self_i):
        best, bd = None, 0.9 * K
        for j, r in enumerate(allr):
            if j == self_i + 1:
                continue
            for q in r:
                d = math.hypot(q[0] - p[0], q[1] - p[1])
                if d < bd:
                    bd, best = d, q
        return best
    res = []
    for i, o in enumerate(out):
        o = list(o)
        a = snap(o[0], i)
        b = snap(o[-1], i)
        if a:
            o.insert(0, a)
        if b:
            o.append(b)
        res.append(dehairpin(simplify(o, 0.3 * K)))
    # 4. 悬空的路头（不在图边、也没接上别的路）：两个这样的路头离得不远、中间不过江，就连起来
    return join_dangling(res, street, W, H)


# 平浪宫：330 省道到这里被古街截成南北两段、两头都并到古街上，路口很乱。
# 改成「工」字：省道从平浪宫东边绕过去连成一条，和古街各走各的；两条路之间用一条小巷接上。
GONG_BYPASS = [[x * K, y * K] for x, y in [[31.76, 16.24], [32.9, 17.0], [33.6, 18.4], [33.6, 20.3], [33.12, 23.44]]]
GONG_LANE = {'name': '平浪巷', 'pts': [[x * K, y * K] for x, y in [[31.22, 19.75], [33.6, 19.75]]]}
# 古街南头（古关门）也接到省道上：工字的下面一横
GONG_LANE2 = {'name': '南关巷', 'pts': [[x * K, y * K] for x, y in [[31.15, 21.85], [33.36, 21.85]]]}


def gong_shape(tidy):
    near = lambda p, q: math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3 * K
    PN, PS = (31.17 * K, 18.46 * K), (31.25 * K, 19.16 * K)
    north = [i for i, l in enumerate(tidy) if near(l[0], PN) or near(l[-1], PN)]
    south = [i for i, l in enumerate(tidy) if near(l[0], PS) or near(l[-1], PS)]
    if not north or not south:
        return tidy, []
    n, so = tidy[north[0]], tidy[south[0]]
    if near(n[0], PN):
        n = n[::-1]                       # 北段：从北往南
    if not near(so[0], PS):
        so = so[::-1]                     # 南段：从北往南
    keep_n = [p for p in n if p[1] < GONG_BYPASS[0][1] - 0.05]
    keep_s = [p for p in so if p[1] > GONG_BYPASS[-1][1] + 0.05]
    merged = keep_n + [tuple(p) for p in GONG_BYPASS] + keep_s
    out = [l for i, l in enumerate(tidy) if i not in (north[0], south[0])] + [merged]
    return out, [GONG_LANE, GONG_LANE2]


def village_lanes(src, existing, W, H, g):
    # 和 tidy_roads 一个思路：长的先放，落在已有路上（0.45 格内）的那段剪掉；
    # 压到江面（不是桥）就断开；太短的不要；两头离别的路不到 0.9 格就接过去
    def wet(p):
        x, y = int(p[0]), int(p[1])
        return 0 <= y < H and 0 <= x < W and g[y][x] == '~'
    pieces = []
    for l in src:
        for c in clip_box(l, W, H):
            pieces.append(densify(c))
    pieces.sort(key=length, reverse=True)
    kept = [densify(e) for e in existing]
    out = []
    for pc in pieces:
        cur = []
        for p in pc:
            if wet(p) or any(line_dist(p[0], p[1], k) < 0.5 * K for k in kept):
                if len(cur) >= 2 and length(cur) >= 1.5 * K:
                    out.append(cur); kept.append(cur)
                cur = []
            else:
                cur.append(p)
        if len(cur) >= 2 and length(cur) >= 1.5 * K:
            out.append(cur); kept.append(cur)
    res = []
    for o in out:
        o = list(o)
        for k in (0, -1):
            best, bd = None, 0.9 * K
            for r in kept:
                if r is o:
                    continue
                for q in r:
                    dd = math.hypot(q[0] - o[k][0], q[1] - o[k][1])
                    if 0.05 < dd < bd:
                        bd, best = dd, q
            if best:
                if k == 0: o.insert(0, best)
                else: o.append(best)
        o = dehairpin(simplify(o, 0.35 * K), 100)
        mx = sum(p[0] for p in o) / len(o)
        res.append({'kind': 'lane' if mx >= 26 * K else 'track', 'pts': o})
    res = connect_all(res, existing, W, H, wet)
    return village_cross(res, existing, W, H, g, wet)


def village_cross(res, existing, W, H, g, wet):
    # 每个村：穿过村中心的那条村道升成「村里的主街」，再在村中心垂直拉一条小路，成十字
    def blocked(p):
        x, y = int(p[0]), int(p[1])
        return not (0 <= y < H and 0 <= x < W) or g[y][x] in '~M' or wet(p)
    for v in AMAP.get('villages', []):
        cx, cy = cell_of(*gcj2wgs(v['lon'], v['lat']))
        best, bd = None, 2.5 * K
        for r in res:
            if r['kind'] != 'track':
                continue
            d = line_dist(cx, cy, r['pts'])
            if d < bd:
                bd, best = d, r
        if not best:
            print('// %s：附近没有村道，不加主街' % v['name'], file=sys.stderr)
            continue
        best['kind'] = 'vmain'
        best['name'] = v['name'] + '街'
        # 主街上离村中心最近的点和那里的走向
        dense = densify(best['pts'], 0.2)
        k = min(range(len(dense)), key=lambda i: math.hypot(dense[i][0] - cx, dense[i][1] - cy))
        a, b = dense[max(0, k - 3)], dense[min(len(dense) - 1, k + 3)]
        tx, ty = b[0] - a[0], b[1] - a[1]
        L = math.hypot(tx, ty) or 1
        nx, ny = -ty / L, tx / L
        o = dense[k]
        arm = []
        nets = [densify(e, 0.3) for e in existing] + [densify(r['pts'], 0.3) for r in res if r is not best]
        for sgn in (-1, 1):
            pts = []
            t = 0.4 * K
            # 一直往外走，碰到别的路就接上停下；碰到江、山就停在岸边、山脚
            end = 'open'
            while t <= 9.0 * K:
                p = (o[0] + nx * t * sgn, o[1] + ny * t * sgn)
                if blocked(p):
                    end = 'bank'
                    break
                hit = None
                for e in nets:
                    for q in e:
                        if math.hypot(q[0] - p[0], q[1] - p[1]) < 0.35 * K:
                            hit = q
                            break
                    if hit:
                        break
                if hit:
                    pts.append(hit)
                    end = 'road'
                    break
                pts.append(p)
                t += 0.2 * K
            # 走到头既没接上路、也没到江边山脚：这一头不要（十字变丁字），不留断头路
            arm.append(pts if end != 'open' else [])
        cross = arm[0][::-1] + [tuple(o)] + arm[1]
        if length(cross) >= 1.5 * K:
            res.append({'kind': 'track', 'name': v['name'] + '巷', 'pts': simplify(cross, 0.05)})
        print('// %s：主街 + 十字小路 %.1f 格' % (v['name'], length(cross)), file=sys.stderr)
    return res


def connect_all(res, existing, W, H, wet):
    # 每条村道的两头都要接到别的路上（地图边上的除外）：
    # 接不上就往最近的路拉一段（不过江、不超过 5 格）；拉不上又很短的就不要了
    def edge(p):
        return min(p[0], p[1], W - p[0], H - p[1]) < 0.6 * K
    for _ in range(3):
        others = lambda i: [densify(e) for e in existing] + [densify(r['pts']) for j, r in enumerate(res) if j != i]
        drop = set()
        for i, r in enumerate(res):
            for k in (0, -1):
                e = r['pts'][k]
                if edge(e):
                    continue
                best, bd = None, 1e9
                for line in others(i):
                    for q in line:
                        d = math.hypot(q[0] - e[0], q[1] - e[1])
                        if d < bd:
                            bd, best = d, q
                if bd < 0.15:
                    continue
                link = densify([e, best], 0.2) if best else []
                if best and bd <= 7 * K and not any(wet(p) for p in link):
                    if k == 0: r['pts'].insert(0, best)
                    else: r['pts'].append(best)
                elif length(r['pts']) < 6 * K:
                    drop.add(i)
        res = [r for i, r in enumerate(res) if i not in drop]
    return res


def dehairpin(pts, deg=110):
    # 100 米一格看不清盘山路的急弯：拐角超过 110° 的点去掉，留下顺的走向
    pts = list(pts)
    changed = True
    while changed and len(pts) > 2:
        changed = False
        for i in range(1, len(pts) - 1):
            a, b, c = pts[i - 1], pts[i], pts[i + 1]
            u = (b[0] - a[0], b[1] - a[1]); v = (c[0] - b[0], c[1] - b[1])
            nu, nv = math.hypot(*u), math.hypot(*v)
            if nu < 1e-6 or nv < 1e-6 or (u[0] * v[0] + u[1] * v[1]) / (nu * nv) < math.cos(math.radians(deg)):
                del pts[i]
                changed = True
                break
    return pts


WET = None


def join_dangling(res, street, W, H):
    allr = [densify(street)] + [densify(r) for r in res]

    def loose(p, i):
        if min(p[0], p[1], W - p[0], H - p[1]) < 0.8 * K:
            return False
        return not any(line_dist(p[0], p[1], r) < 0.9 * K for j, r in enumerate(allr) if j != i + 1)
    ends = []
    for i, r in enumerate(res):
        for k in (0, -1):
            if loose(r[k], i):
                ends.append((i, k))
    used = set()
    for a in range(len(ends)):
        for b in range(a + 1, len(ends)):
            (i, ki), (j, kj) = ends[a], ends[b]
            if i == j or i in used or j in used:
                continue
            p, q = res[i][ki], res[j][kj]
            if math.hypot(p[0] - q[0], p[1] - q[1]) > 9 * K:
                continue
            if WET and any(WET(x, y) for x, y in densify([p, q], 0.3)):
                continue
            ri = res[i] if ki == -1 else res[i][::-1]
            rj = res[j] if kj == 0 else res[j][::-1]
            res[i] = ri + rj
            res[j] = None
            used.update((i, j))
    # 连起来以后再顺一遍：单条路里拐角超过 80° 的折点不要（路口在两条路之间，不受影响）
    return [dehairpin(simplify(r, 0.3 * K), 80) for r in res if r]


def load_dem():
    f = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'terrain.js')
    if not os.path.exists(f):
        return None
    t = open(f, encoding='utf-8').read()
    if '})({' not in t:          # 老格式：直接是 JSON
        return json.loads(t[t.index('{'):t.rindex('}') + 1])
    # 4.0 起的紧凑格式（见 build-terrain.js）：每行第一个点绝对值，之后是和左边的差
    meta, b = json.JSONDecoder().raw_decode(t, t.index('})({') + 3)
    s = t[b + 2:t.rindex('");')]
    A = [chr(k) for k in range(35, 127) if k != 92]
    idx = {ch: j for j, ch in enumerate(A)}
    d, i, v = [], 0, 0
    for _ in range((meta['rows'] + 1) * (meta['cols'] + 1)):
        j = idx[s[i]]; i += 1
        if j == 89:
            v = idx[s[i]] * 91 + idx[s[i + 1]]; i += 2
        else:
            v += j - 44
        d.append(v)
    meta['data'] = d
    return meta


def main(paths):
    W, H = GEO['w'], GEO['h']
    nodes, ways = load_osm(paths)

    def pts_of(refs):
        return [cell_of(nodes[r][0], nodes[r][1]) for r in refs if r in nodes]

    dem = load_dem()

    def elev(c, r):
        if not dem:
            return 0
        P, C1, d = dem['pad'], dem['cols'] + 1, dem['data']
        return sum(d[(r + P + b) * C1 + (c + P + a)] for a in (0, 1) for b in (0, 1)) / 4 - dem['base']

    water_polys, river_lines, bridges, main_roads, minor_roads = [], [], [], [], []
    for wid, (tags, refs) in ways.items():
        pts = pts_of(refs)
        if len(pts) < 2:
            continue
        if tags.get('natural') == 'water' and refs[0] == refs[-1]:
            water_polys.append(pts)
        elif tags.get('waterway') == 'river':
            river_lines.append(pts)
        # 只留主路（省道、白寺路）和桥，村道不画；桥本身也是主路的一段
        if tags.get('highway') in ('primary', 'secondary', 'tertiary'):
            if tags.get('bridge') == 'yes':
                bridges.append(pts)
            if tags.get('highway') in ('primary', 'secondary') or tags.get('bridge') == 'yes':
                main_roads.append(pts)

    g = [['.'] * W for _ in range(H)]
    # 1. 江：真实水域多边形；白浪河按河道线两侧各 0.6 格
    for r in range(H):
        for c in range(W):
            x, y = c + .5, r + .5
            if any(inside(x, y, p) for p in water_polys):
                g[r][c] = '~'
            elif any(line_dist(x, y, l) < 0.6 for l in river_lines):
                g[r][c] = '~'
    # 1b. OSM 的水面只画了主河道；挨着水、又和江面差不多高（5 米内）的河滩也算江
    for _ in range(1):
        wet = [(c, r) for r in range(H) for c in range(W) if g[r][c] == '~']
        for c, r in wet:
            for dx, dy in ((1, 0), (-1, 0)):
                x, y = c + dx, r + dy
                if 0 <= x < W and g[y][x] == '.' and elev(x, y) < 5 and not any(line_dist(x + .5, y + .5, l) < 0.6 for l in river_lines):
                    g[y][x] = '~'
    # 2. 桥：桥线经过的水格
    for r in range(H):
        for c in range(W):
            if g[r][c] == '~' and any(line_dist(c + .5, r + .5, b) < 0.75 for b in bridges):
                g[r][c] = 'H'
    # 3. 古街：高德古建筑坐标连成的线
    street = [cell_of(*gcj2wgs(lo, la)) for _, lo, la in STREET_POIS]
    on_street = set()
    for r in range(H):
        for c in range(W):
            if g[r][c] == '.' and line_dist(c + .5, r + .5, street) < 0.55:
                g[r][c] = '='
                on_street.add((c, r))
    # 4. 主路（泰安街 / 白寺路）：按整理过的路（去重、合并、裁边）标路格
    global WET
    WET = lambda x, y: 0 <= int(y) < H and 0 <= int(x) < W and g[int(y)][int(x)] == '~'
    tidy = tidy_roads(main_roads, street, W, H)
    tidy, lanes = gong_shape(tidy)
    # 4b. 村道、街巷：OSM 的乡道/居民区道路 + 高德村与村之间的步行路线，去掉和已有路重合的部分
    src = [pts_of(refs) for tags, refs in ways.values() if tags.get('highway') in ('unclassified', 'residential', 'track')]
    src += [[cell_of(*p) for p in l['ll']] for l in AMAP.get('lanes', [])]
    lanes += village_lanes(src, [street] + tidy + [l['pts'] for l in lanes], W, H, g)
    for r in range(H):
        for c in range(W):
            if g[r][c] != '.':
                continue
            if any(line_dist(c + .5, r + .5, l) < 0.5 for l in tidy):
                g[r][c] = '+'
            elif any(line_dist(c + .5, r + .5, l['pts']) < (0.45 if l.get('name') else 0.38) for l in lanes):
                g[r][c] = '-'
    # 5. 山：比江面高 40 米是坡地，高 100 米以上是山
    for r in range(H):
        for c in range(W):
            if g[r][c] == '.':
                e = elev(c, r)
                g[r][c] = 'M' if e > 100 else ('^' if e > 40 else '.')
    # 6. 地标：放在离真实坐标最近、在古街指定一侧的空格子上
    def place(ch, lon, lat, side):
        cx, cy = cell_of(*gcj2wgs(lon, lat))
        best, bd = None, 1e9
        for r in range(H):
            for c in range(W):
                if g[r][c] not in '.^':
                    continue
                # 必须挨着古街
                if not any((c + dx, r + dy) in on_street for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    continue
                if side == 'E' and (c - 1, r) not in on_street and (c - 1, r - 1) not in on_street and (c - 1, r + 1) not in on_street:
                    continue
                if side == 'W' and (c + 1, r) not in on_street and (c + 1, r - 1) not in on_street and (c + 1, r + 1) not in on_street:
                    continue
                d = math.hypot(c + .5 - cx, r + .5 - cy)
                if d < bd:
                    bd, best = d, (c, r)
        if best:
            g[best[1]][best[0]] = ch
        return best
    for ch, name, lo, la, side in LANDMARK_POIS:
        print('// %s -> %s' % (name, place(ch, lo, la, side)), file=sys.stderr)
    for name, lo, la in GATES:
        cx, cy = cell_of(*gcj2wgs(lo, la))
        c, r = min(on_street, key=lambda p: math.hypot(p[0] + .5 - cx, p[1] + .5 - cy))
        g[r][c] = 'G'
    sc, sr = cell_of(*STELE)
    free = [(c, r) for r in range(H) for c in range(W) if g[r][c] in '.^']
    bc, br = min(free, key=lambda p: math.hypot(p[0] + .5 - sc, p[1] + .5 - sr))
    g[br][bc] = 'B'
    # 集市：古街中段东边、离街一格的 2x2 空地（游戏里加的）
    best = None
    for r in range(H - 1):
        for c in range(W - 1):
            cells = [(c, r), (c + 1, r), (c, r + 1), (c + 1, r + 1)]
            # 集市靠在省道（泰安街）东边
            if all(g[y][x] in '.^' for x, y in cells) and any(g[y][x - 1] == '+' for x, y in cells):
                d = abs(r - 13 * K) + abs(c - 33 * K) * 0.3
                if best is None or d < best[0]:
                    best = (d, c, r)
    if best:
        _, c, r = best
        for y in (r, r + 1):
            for x in (c, c + 1):
                g[y][x] = 'J'
    # 6b. 高德里的真实地点（理发店、客车站、镇政府、卫生院、小学）：放在离真实位置最近、挨着路的空地上
    for poi in AMAP['pois']:
        cx, cy = cell_of(*gcj2wgs(poi['lon'], poi['lat']))
        if poi.get('at'):        # 指定了位置就用指定的（WGS-84）
            cx, cy = cell_of(*poi['at'])
        best, bd = None, 1e9
        for r in range(H):
            for c in range(W):
                if g[r][c] not in '.^':
                    continue
                if not any(0 <= r + dy < H and 0 <= c + dx < W and g[r + dy][c + dx] in '=+G' for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    continue
                d = math.hypot(c + .5 - cx, r + .5 - cy)
                if d < bd:
                    bd, best = d, (c, r)
        if best:
            g[best[1]][best[0]] = poi['ch']
        print('// %s -> %s（真实位置 %.1f, %.1f）' % (poi['name'], best, cx, cy), file=sys.stderr)
    # 7. 码头：古街西边紧挨江的空地，北、中、南各一个
    # 7b. 码头巷：每个码头一条小巷，横穿到古街（上、中、下码头）
    for i, want in enumerate((9 * K, 15 * K, 21 * K)):
        for r in sorted(range(H), key=lambda r: abs(r - want)):
            hit = [c for c in range(W - 1) if g[r][c] in '.^' and g[r][c - 1] == '~' and any(g[r][k] == '=' for k in range(c + 1, min(W, c + int(4 * K))))]
            if hit:
                c = hit[0]
                g[r][c] = 'D'
                a = (c + 1.0, r + .5)
                best = min(densify(street, 0.2), key=lambda q: math.hypot(q[0] - a[0], q[1] - a[1]))
                lane = [a, best]
                for x, y in densify(lane, 0.2):
                    if 0 <= int(y) < H and 0 <= int(x) < W and g[int(y)][int(x)] in '.^':
                        g[int(y)][int(x)] = '-'
                lanes.append({'name': ('上', '中', '下')[i] + '码头巷', 'kind': 'lane', 'pts': lane})
                break

    print("const MAP = [\n" + ',\n'.join("  '" + ''.join(row) + "'" for row in g) + "\n];\n")
    print('// 道路中心线（格子坐标）：古街按高德古建筑连线，主路和桥来自 OSM（去重、合并、路口吸附、裁到地图内）')
    print('const ROADS = [')
    print("  { kind: 'old', name: '古街', pts: %s }," % fmt(street))
    for l in tidy:
        nm = road_name(l) or ('330省道' if line_dist(GONG_BYPASS[2][0], GONG_BYPASS[2][1], l) < 0.5 else None)
        print("  { kind: 'main', %spts: %s }," % (("name: '%s', " % nm) if nm else '', fmt(l)))
    for l in lanes:
        if l.get('name'):
            print("  { kind: '%s', name: '%s', pts: %s }," % (l.get('kind', 'lane'), l['name'], fmt(l['pts'])))
        else:
            print("  { kind: '%s', pts: %s }," % (l.get('kind', 'lane'), fmt(l['pts'])))
    print('];\n')
    print('const PLACES = [')
    for nid, (lo, la, tags) in nodes.items():
        n = tags.get('name')
        if n in SHOW_PLACES and tags.get('place'):
            c, r = cell_of(lo, la)
            if 0 <= c < W and 0 <= r < H:
                print("  { name: '%s', x: %.1f, y: %.1f, kind: 'village' }," % (n, c, r))
    print('];')


if __name__ == '__main__':
    main(sys.argv[1:])
