#!/usr/bin/env python3
# 4.0 往东南扩图到吴村（001 乡道方向）：老地图（100×80）一格不动，只算新加的格子，再把新路接到老路的断头上。
# 注意：150×146 是这张图的上限，不要再用这个脚本往外扩。再扩就做成单独的区域（自己的地图、地块、数据），传送过去才加载。
#
# 数据：
#   高德：村与村、地标之间的驾车 / 步行路线（路网主体，带路名）、村委会和地标的坐标（GCJ-02，换成 WGS-84）
#   OpenStreetMap：丹江水面（way 963832865）、县乡道补漏（ODbL）
#   高程：public/terrain.js（scripts/build-terrain.js 先按新尺寸烤好）
#
# 用法（只在继续扩图时手动跑，数据目录放临时目录里，不进仓库）：
#   1. 地形：改 build-terrain.js 里的 GEO 尺寸，node scripts/build-terrain.js
#   2. 高德路线：IMPORT_KEY=导入密钥 python3 scripts/amap-routes.py <数据目录>
#   3. OSM：curl -o <数据目录>/osm_s.xml "https://api.openstreetmap.org/api/0.6/map?bbox=111.00,33.18,111.075,33.225"
#          （osm_e.xml、osm_w.xml 同样，盖住新加的范围）；丹江水面 curl -o <数据目录>/river1.xml ".../api/0.6/way/963832865/full"
#   4. 老地图：node -e "const w=require('./world.js');require('fs').writeFileSync('<数据目录>/old_world.json',JSON.stringify({MAP:w.MAP,ROADS:w.ROADS,PLACES:w.PLACES}))"
#   5. python3 scripts/extend-map.py <数据目录>            # 打印统计、写 <数据目录>/preview.png，先看图
#      python3 scripts/extend-map.py <数据目录> --write    # 改写 world.js 里的 MAP、ROADS、PLACES
#   6. 改 world.js 顶上的 OW/OH、MAP_VERSION，地标写进 LANDMARKS
import importlib.util
import json
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location('genmap', os.path.join(HERE, 'gen-map.py'))
gm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gm)
gcj2wgs, densify, simplify, seg_dist, inside, dehairpin, length = gm.gcj2wgs, gm.densify, gm.simplify, gm.seg_dist, gm.inside, gm.dehairpin, gm.length

GEO = {'lon0': 110.984, 'lat0': 33.259, 'dlon': 0.00054, 'dlat': 0.00045, 'cellM': 50}
W, H = 150, 146          # 新地图
OW, OH = 100, 80         # 老地图：这片原样保留


def cell_of(lon, lat):
    return (lon - GEO['lon0']) / GEO['dlon'], (GEO['lat0'] - lat) / GEO['dlat']


def old_pt(p):
    return p[0] < OW and p[1] < OH


def old_cell(c, r):
    return c < OW and r < OH


# 地标：每片一个公共建筑（学校、广场、村委会、庙这类；不放商店商场这类真实商家），按高德坐标放在最近的路边空地上
# （字符、id、名字、介绍、样子、高德坐标）。玩法在 world.js LANDMARKS 的 fn 里和老地标互通
LANDMARKS = [
    ('A', 'wudang', '武当山', '龙泉观村南的山头，高德上的风景名胜', 'temple', (111.058525, 33.221125)),
    ('F', 'huigou', '会沟完全小学', '会沟村的小学', 'school', (111.041990, 33.201756)),
    ('L', 'quanzhuang', '全庄村委会', '全庄村、西头村办事的地方', 'gov', (111.047731, 33.204965)),
    ('O', 'fengying', '冯营广场', '吴村街上的广场', 'plaza', (111.056075, 33.194535)),
    ('R', 'school4', '第四中心小学', '山根村的荆紫关镇第四中心小学', 'school', (111.068588, 33.196090)),
]
# 地名：新地图上的村子（高德村委会坐标）；吴村按吴村购物中心那一带
VILLAGES = [
    ('吴村', (111.059308, 33.198865)), ('会沟村', (111.039987, 33.201518)), ('寺沟村', (111.032896, 33.195729)),
    ('西头村', (111.044817, 33.207056)), ('全庄村', (111.047731, 33.204965)), ('麻坎村', (111.063985, 33.205551)),
    ('山根村', (111.065775, 33.195949)), ('龙泉观村', (111.063537, 33.233105)), ('郭沟村', (111.020624, 33.213520)),
    ('张村', (111.042560, 33.227320)), ('史村', (111.034430, 33.222076)),
]
MAIN_NAME = re.compile(r'(省道|县道|乡道|大桥|国道)$')


load_dem = gm.load_dem


class Near:
    """格子哈希：问一个点附近有没有已经放好的路点"""
    def __init__(self):
        self.b = {}

    def add(self, pts, tag=None):
        for p in pts:
            self.b.setdefault((int(p[0]), int(p[1])), []).append((p, tag))

    def nearest(self, p, r, skip=None):
        best, bd = None, r
        for gx in range(int(p[0] - r) - 1, int(p[0] + r) + 2):
            for gy in range(int(p[1] - r) - 1, int(p[1] + r) + 2):
                for q, tag in self.b.get((gx, gy), ()):
                    if skip is not None and tag == skip:
                        continue
                    d = math.hypot(q[0] - p[0], q[1] - p[1])
                    if d < bd:
                        bd, best = d, q
        return best, bd


def load_osm(paths):
    nodes, ways = {}, {}
    for p in paths:
        r = ET.parse(p).getroot()
        for n in r.iter('node'):
            nodes[n.get('id')] = (float(n.get('lon')), float(n.get('lat')))
        for w in r.iter('way'):
            ways[w.get('id')] = ({t.get('k'): t.get('v') for t in w.findall('tag')}, [x.get('ref') for x in w.findall('nd')])
    return nodes, ways


def split_new(pts, W, H):
    """裁到新地图里、去掉落在老地图里的部分，断成几段"""
    out, cur = [], []
    for p in densify(pts, 0.25):
        if -0.3 <= p[0] <= W + 0.3 and -0.3 <= p[1] <= H + 0.3 and not old_pt(p):
            cur.append(p)
        else:
            if len(cur) >= 2:
                out.append(cur)
            cur = []
    if len(cur) >= 2:
        out.append(cur)
    return out


def main(data, write):
    dem = load_dem()
    P0, C1, D, BASE = dem['pad'], dem['cols'] + 1, dem['data'], dem['base']

    def elev(c, r):
        return sum(D[(r + P0 + b) * C1 + (c + P0 + a)] for a in (0, 1) for b in (0, 1)) / 4 - BASE

    old = json.load(open(os.path.join(data, 'old_world.json'), encoding='utf-8'))
    g = [['.'] * W for _ in range(H)]
    for r in range(OH):
        for c in range(OW):
            g[r][c] = old['MAP'][r][c]

    # 1. 丹江：OSM 水面多边形；挨着水、和江面差不多高的河滩也算江（同 gen-map.py）
    nodes, ways = load_osm([os.path.join(data, f) for f in sorted(os.listdir(data)) if f.endswith('.xml')])
    poly = None
    for wid, (tags, refs) in ways.items():
        if wid == '963832865':
            poly = [cell_of(*nodes[x]) for x in refs if x in nodes]
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    for r in range(H):
        for c in range(W):
            if old_cell(c, r):
                continue
            x, y = c + .5, r + .5
            if min(xs) <= x <= max(xs) and min(ys) <= y <= max(ys) and inside(x, y, poly):
                g[r][c] = '~'
    for c, r in [(c, r) for r in range(H) for c in range(W) if g[r][c] == '~' and not old_cell(c, r)]:
        for dx in (1, -1):
            x = c + dx
            if 0 <= x < W and g[r][x] == '.' and not old_cell(x, r) and elev(x, r) < 5:
                g[r][x] = '~'

    def wet(p):
        c, r = int(p[0]), int(p[1])
        return 0 <= r < H and 0 <= c < W and g[r][c] == '~'

    # 村道不上山：比江面高 70 米以上的那段不画（3D 里会成嵌在山里的沟）
    def steep(p):
        c, r = int(p[0]), int(p[1])
        return 0 <= r < H and 0 <= c < W and elev(c, r) > 70

    # 2. 路：高德路线为主，OSM 补漏。优先级：有路名的县乡道 > OSM 县乡道 > 有路名的村街 > 其他村道
    R = json.load(open(os.path.join(data, 'routes.json'), encoding='utf-8'))
    src = []   # (优先级, kind, name, pts)
    for s in R['steps']:
        pts = [cell_of(*gcj2wgs(lo, la)) for lo, la in s['ll']]
        nm = s['name'] if s['name'] and not s['name'].startswith('无名') else ''
        if nm and nm.endswith('大桥'):
            src.append((-1, 'main', nm, pts))      # 桥先放，桥面留住自己的名字
        elif nm and MAIN_NAME.search(nm):
            src.append((0, 'main', nm, pts))
        elif nm:
            src.append((2, 'vmain', nm, pts))
        else:
            src.append((3, 'lane', '', pts))
    for tags, refs in ways.values():
        hw = tags.get('highway')
        pts = [cell_of(*nodes[x]) for x in refs if x in nodes]
        if hw in ('primary', 'secondary', 'tertiary'):
            src.append((1, 'main', '', pts))
        elif hw in ('unclassified', 'residential'):
            src.append((4, 'lane', '', pts))
    pieces = []
    for pr, kind, nm, pts in src:
        for sp in split_new(pts, W, H):
            pieces.append((pr, kind, nm, sp))
    pieces.sort(key=lambda t: (t[0], -length(t[3])))
    kept_near = Near()
    # 老地图上的路（只要贴着老地图边的那几段，新路才接得过去）
    edge_pts = []
    for rd in old['ROADS']:
        for p in densify(rd['pts'], 0.25):
            if (OW - 2.5 <= p[0] <= OW + 0.5 and p[1] < OH + 0.5) or (OH - 2.5 <= p[1] <= OH + 0.5 and p[0] < OW + 0.5):
                edge_pts.append(tuple(p))
    out = []
    for pr, kind, nm, pc in pieces:
        cur = []
        lim = 0.9 if kind == 'main' else 1.1
        for p in pc:
            if kept_near.nearest(p, lim)[0] is not None or (kind != 'main' and (wet(p) or steep(p))):
                if len(cur) >= 2 and length(cur) >= 3:
                    out.append([kind, nm, cur]); kept_near.add(cur, len(out) - 1)
                cur = []
            else:
                cur.append(p)
        if len(cur) >= 2 and length(cur) >= 3:
            out.append([kind, nm, cur]); kept_near.add(cur, len(out) - 1)
    # 路头吸附：离别的路（或老地图边上的路）不到 2 格就接过去；接不上、又短的就不要
    edge_near = Near(); edge_near.add(edge_pts, -1)
    res = []
    for i, (kind, nm, pts) in enumerate(out):
        pts = list(pts)
        loose = 0
        for k in (0, -1):
            e = pts[k]
            q, d = kept_near.nearest(e, 2.0, skip=i)
            q2, d2 = edge_near.nearest(e, 3.0)
            if q2 is not None and (q is None or d2 < d):
                q, d = q2, d2
            onedge = min(e[0], e[1], W - e[0], H - e[1]) < 0.8
            if q is not None and d > 0.05 and not any(wet(x) for x in densify([e, q], 0.2) if kind != 'main'):
                if k == 0: pts.insert(0, q)
                else: pts.append(q)
            elif q is None and not onedge:
                loose += 1
        if loose == 2 and length(pts) < 8:
            continue
        pts = dehairpin(simplify(pts, 0.35), 100)
        res.append({'kind': kind, 'name': nm, 'pts': pts})
    # OSM 来的县乡道没名字：按旁边高德带名字的路起名
    named = [r for r in res if r['name']]
    for r in res:
        if r['kind'] == 'main' and not r['name']:
            best, bd = None, 1.2
            for n in named:
                if n['kind'] != 'main':
                    continue
                dd = sum(min(seg_dist(p[0], p[1], n['pts'][j], n['pts'][j + 1]) for j in range(len(n['pts']) - 1)) for p in r['pts']) / len(r['pts'])
                if dd < bd:
                    bd, best = dd, n['name']
            r['name'] = best or ''

    # 画进格子（只改新格子）：县乡道 + 宽 1 格，压到江上是桥；村道 - ，不过江
    def paint(line, rad, ch):
        for j in range(len(line) - 1):
            a, b = line[j], line[j + 1]
            for r in range(max(0, int(min(a[1], b[1]) - 1)), min(H, int(max(a[1], b[1]) + 2))):
                for c in range(max(0, int(min(a[0], b[0]) - 1)), min(W, int(max(a[0], b[0]) + 2))):
                    if old_cell(c, r) or seg_dist(c + .5, r + .5, a, b) >= rad:
                        continue
                    if ch == '+':
                        if g[r][c] == '~': g[r][c] = 'H'
                        elif g[r][c] in '.-': g[r][c] = '+'
                    elif g[r][c] == '.':
                        g[r][c] = '-'
    for r in res:
        if r['kind'] == 'main':
            paint(r['pts'], 0.5, '+')
    for r in res:
        if r['kind'] != 'main':
            paint(r['pts'], 0.45 if r['name'] else 0.4, '-')

    # 3. 坡地和山：比江面高 40 米是坡地，高 100 米以上是山（同 gen-map.py）
    for r in range(H):
        for c in range(W):
            if not old_cell(c, r) and g[r][c] == '.':
                e = elev(c, r)
                g[r][c] = 'M' if e > 100 else ('^' if e > 40 else '.')

    # 4. 地标：真实位置附近、挨着路的空地；附近没有路就放最近的空地
    lm_out = []
    for ch, lid, name, desc, look, ll in LANDMARKS:
        cx, cy = cell_of(*gcj2wgs(*ll))
        best, bd = None, 1e9
        for want_road in (True, False):
            for r in range(H):
                for c in range(W):
                    if old_cell(c, r) or g[r][c] not in '.^' + ('' if want_road else 'M'):
                        continue
                    if want_road and not any(0 <= r + dy < H and 0 <= c + dx < W and g[r + dy][c + dx] in '+-' for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                        continue
                    d = math.hypot(c + .5 - cx, r + .5 - cy)
                    if d < bd and (not want_road or d < 4):
                        bd, best = d, (c, r)
            if best:
                break
        g[best[1]][best[0]] = ch
        lm_out.append((ch, lid, name, desc, look, best))
        print('// %s -> %s（真实位置 %.1f, %.1f，差 %.1f 格）' % (name, best, cx, cy, bd), file=sys.stderr)

    places = []
    for name, ll in VILLAGES:
        x, y = cell_of(*gcj2wgs(*ll))
        if 0 <= x < W and 0 <= y < H:
            places.append({'name': name, 'x': round(x, 1), 'y': round(y, 1), 'kind': 'village'})

    from collections import Counter
    cnt = Counter(ch for r in range(H) for c in range(W) if not old_cell(c, r) for ch in g[r][c])
    print('// 新格子：%s' % dict(cnt.most_common()), file=sys.stderr)
    print('// 新路 %d 条：县乡道 %d、村街 %d、村道 %d' % (len(res), sum(r['kind'] == 'main' for r in res), sum(r['kind'] == 'vmain' for r in res), sum(r['kind'] == 'lane' for r in res)), file=sys.stderr)
    print('// 路名：%s' % sorted(set(r['name'] for r in res if r['name'])), file=sys.stderr)

    preview(g, res, old['ROADS'], places, lm_out, os.path.join(data, 'preview.png'))
    if write:
        write_world(g, res, places)


def fmt(pts):
    return '[' + ','.join('[%.2f,%.2f]' % (x, y) for x, y in pts) + ']'


def write_world(g, res, places):
    f = os.path.join(HERE, '..', 'world.js')
    s = open(f, encoding='utf-8').read()
    a, b = s.index('const MAP = ['), s.index('];', s.index('const MAP = [')) + 2
    s = s[:a] + 'const MAP = [\n' + ',\n'.join("  '" + ''.join(row) + "'" for row in g) + '\n];' + s[b:]
    mark = '  // 4.0 往东南扩到吴村：scripts/extend-map.py 生成（高德路线 + OSM 县乡道）\n'
    if mark in s:
        raise SystemExit('world.js 里已经有这批路了：先还原 world.js 再跑')
    lines = []
    for r in res:
        nm = ("name: '%s', " % r['name']) if r['name'] else ''
        lines.append("  { kind: '%s', %spts: %s }," % (r['kind'], nm, fmt(r['pts'])))
    a = s.index('const ROADS = [')
    b = s.index('\n];', a)
    s = s[:b] + '\n' + mark + '\n'.join(lines) + s[b:]
    a = s.index('const PLACES = [')
    b = s.index('\n];', a)
    s = s[:b] + '\n' + '\n'.join("  { name: '%s', x: %.1f, y: %.1f, kind: 'village' }," % (p['name'], p['x'], p['y']) for p in places) + s[b:]
    open(f, 'w', encoding='utf-8').write(s)
    print('// 写入 world.js', file=sys.stderr)


def preview(g, res, old_roads, places, lms, path):
    from PIL import Image, ImageDraw
    S = 6
    COL = {'~': (90, 150, 200), 'H': (150, 110, 70), '+': (230, 200, 120), '-': (200, 180, 150), '=': (200, 120, 90),
           'G': (200, 120, 90), 'M': (95, 110, 85), '^': (150, 170, 120), '.': (215, 220, 180), ',': (220, 210, 160), 'D': (150, 110, 70)}
    im = Image.new('RGB', (W * S, H * S), (0, 0, 0))
    dr = ImageDraw.Draw(im)
    for r in range(H):
        for c in range(W):
            dr.rectangle([c * S, r * S, c * S + S - 1, r * S + S - 1], fill=COL.get(g[r][c], (220, 60, 60)))
    dr.rectangle([0, 0, OW * S - 1, OH * S - 1], outline=(255, 255, 255))
    for rd in old_roads:
        dr.line([(x * S, y * S) for x, y in rd['pts']], fill=(120, 60, 30), width=1)
    for rd in res:
        dr.line([(x * S, y * S) for x, y in rd['pts']], fill=(200, 40, 40) if rd['kind'] == 'main' else (40, 40, 200), width=2 if rd['kind'] == 'main' else 1)
    for ch, lid, name, desc, look, (c, r) in lms:
        dr.ellipse([c * S - 6, r * S - 6, c * S + 12, r * S + 12], outline=(255, 0, 255), width=3)
    for p in places:
        dr.ellipse([p['x'] * S - 3, p['y'] * S - 3, p['x'] * S + 3, p['y'] * S + 3], fill=(0, 0, 0))
    im.save(path)
    print('// 预览图 %s' % path, file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], '--write' in sys.argv)
