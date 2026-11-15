# 生成商会战争的战场地图（豫西南 + 十堰 + 商南，13 个县市区，约 50 块大区域）
# 边界：DataV 公开行政区边界（scripts/warmap-src/<adcode>.json）
# 城池位置：县城用 DataV 给的县城中心；乡镇用 OpenStreetMap 的镇区位置（下面写死）
# 做法：每个县里按「离哪座城近就归哪座城」切块（Voronoi，裁到县界里，不跨县），
#       再按边界挨不挨着算相邻；简化后输出 public/warmap.json（单位：公里，x 向东、y 向南）
# 用法：python3 scripts/gen-warmap.py
import json, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'warmap-src')
# 每个县：(adcode, 省, [(id, 名字, 经度, 纬度, 分量)])；经纬度为 None 的用县城中心
COUNTIES = [
  (411326, '河南', [
    ('jzg', '荆紫关', 111.0194, 33.2456, 2), ('xh', '西簧', 111.1651, 33.2415, 1), ('sw', '寺湾', 111.1332, 33.1704, 1),
    ('mt', '毛堂', 111.3653, 33.2215, 1), ('dsq', '大石桥', 111.2597, 33.0588, 1), ('th', '滔河', 111.2088, 33.0566, 1),
    ('lc', '老城', 111.3832, 33.0111, 1), ('shw', '盛湾', 111.4007, 32.9198, 1), ('cf', '仓房', 111.4733, 32.7769, 1),
    ('md', '马蹬', 111.5746, 32.9278, 1), ('xhua', '香花', 111.7038, 32.7634, 1), ('hp', '厚坡', 111.7607, 32.7774, 1),
    ('jc', '九重', 111.7900, 32.7007, 1), ('jh', '金河', 111.4642, 33.1313, 1), ('sj', '上集', 111.5369, 33.1084, 1),
    ('xc', '淅川', 111.4811, 33.1405, 3)]),
  (411323, '河南', [('xx', '西峡', None, None, 2), ('dh', '丁河', 111.3291, 33.3526, 1), ('xp', '西坪', 111.0885, 33.4491, 1), ('sl', '双龙', 111.5390, 33.4553, 1)]),
  (411325, '河南', [('nx', '内乡', None, None, 2), ('xg', '夏馆', 111.7838, 33.3663, 1), ('msk', '马山口', 112.0027, 33.2082, 1)]),
  (411381, '河南', [('dz', '邓州', None, None, 2), ('gl', '构林', 112.1158, 32.5027, 1), ('jl', '九龙', 111.8860, 32.7493, 1), ('rd', '穰东', 112.2870, 32.8552, 1)]),
  (611023, '陕西', [('sn', '商南', None, None, 2), ('xhe', '湘河', 110.9113, 33.3037, 1)]),
  (420381, '湖北', [('djk', '丹江口', None, None, 2), ('llp', '六里坪', 110.9809, 32.5339, 1), ('jx', '均县', 111.0685, 32.6546, 1), ('lh', '浪河', 111.2597, 32.4180, 1)]),
  (420304, '湖北', [('yy', '郧阳', None, None, 2), ('bx', '鲍峡', 110.3319, 32.7116, 1), ('qq', '青曲', 110.6276, 32.8747, 1)]),
  (420322, '湖北', [('yx', '郧西', None, None, 2), ('shj', '上津', 110.0387, 33.1552, 1), ('gf', '关防', 109.7625, 33.1064, 1), ('jy', '景阳', 109.7977, 32.9450, 1)]),
  (420302, '湖北', [('mj', '茅箭', None, None, 2)]),
  (420303, '湖北', [('zw', '张湾', None, None, 3)]),
  (420323, '湖北', [('zs', '竹山', None, None, 2), ('bf', '宝丰', 109.9990, 32.3045, 1), ('gd', '官渡', 110.0873, 32.0016, 1)]),
  (420324, '湖北', [('zx', '竹溪', None, None, 2), ('xb', '向坝', 109.9248, 31.7063, 1)]),
  (420325, '湖北', [('fx', '房县', None, None, 2), ('jd', '军店', 110.6186, 32.0580, 1), ('mgs', '门古寺', 110.4499, 32.0084, 1), ('jd2', '九道', 110.1510, 31.6595, 1)]),
]
LON0, LAT0 = 110.9, 32.6
KX = math.cos(math.radians(LAT0)) * 111.32
def proj(lon, lat): return (round((lon - LON0) * KX, 4), round((LAT0 - lat) * 110.57, 4))
def dp(pts, eps):
  if len(pts) < 3: return pts
  a, b = pts[0], pts[-1]; dx, dy = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dy) or 1e-9
  i, dm = 0, 0
  for k in range(1, len(pts)-1):
    d = abs(dy*pts[k][0] - dx*pts[k][1] + b[0]*a[1] - b[1]*a[0]) / L
    if d > dm: i, dm = k, d
  if dm > eps: return dp(pts[:i+1], eps)[:-1] + dp(pts[i:], eps)
  return [a, b]
def simp(ring, eps):
  h = len(ring) // 2   # 闭合的圈分两半简化
  return dp(ring[:h+1], eps)[:-1] + dp(ring[h:] + [ring[0]], eps)[:-1]
def clip(poly, a, b, c):   # 留下 a*x+b*y <= c 的部分
  out = []
  for k in range(len(poly)):
    p, q = poly[k], poly[(k+1) % len(poly)]
    fp, fq = a*p[0]+b*p[1]-c, a*q[0]+b*q[1]-c
    if fp <= 0: out.append(p)
    if (fp < 0) != (fq < 0) and fp != fq:
      t = fp / (fp - fq); out.append((p[0]+t*(q[0]-p[0]), p[1]+t*(q[1]-p[1])))
  return out
def area(p): return abs(sum(p[i][0]*p[(i+1)%len(p)][1]-p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p))))/2
def centroid(p):
  A = cx = cy = 0
  for i in range(len(p)):
    x0, y0 = p[i]; x1, y1 = p[(i+1) % len(p)]; c = x0*y1 - x1*y0; A += c; cx += (x0+x1)*c; cy += (y0+y1)*c
  return (cx/(3*A), cy/(3*A))
def segd(p, a, b):
  dx, dy = b[0]-a[0], b[1]-a[1]; L = dx*dx + dy*dy
  t = 0 if L == 0 else max(0, min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / L))
  return math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy)
def samples(ring, step):
  out = []
  for k in range(len(ring)):
    a, b = ring[k], ring[(k+1) % len(ring)]; L = math.dist(a, b); n = max(1, int(L / step))
    for i in range(n): out.append((a[0]+(b[0]-a[0])*i/n, a[1]+(b[1]-a[1])*i/n))
  return out

regions, counties = [], []
for code, prov, towns in COUNTIES:
  src = json.load(open(os.path.join(SRC, '%d.json' % code)))
  ring = max((poly[0] for poly in src['geometry']['coordinates']), key=len)
  cring = [proj(*p) for p in ring]
  counties.append({ 'code': code, 'name': src['name'], 'prov': prov, 'ring': cring })
  sites = []
  for tid, nm, lon, lat, w in towns:
    if lon is None: lon, lat = src['center']
    sites.append((tid, nm, proj(lon, lat), w))
  for tid, nm, s, w in sites:
    poly = cring[:]
    for oid, _, o, _ in sites:
      if oid == tid: continue
      a, b = o[0]-s[0], o[1]-s[1]; c = (o[0]**2+o[1]**2 - s[0]**2 - s[1]**2) / 2
      poly = clip(poly, a, b, c)
    regions.append({ 'id': tid, 'name': nm, 'county': src['name'], 'prov': prov, 'w': w, 'at': s, 'raw': poly })
# 相邻：A 的边上每隔 0.5 公里取一个点，有 4 个以上离 B 的边不到 0.3 公里 → 挨着（约 2 公里以上的共同边界）
adj = { r['id']: set() for r in regions }
def bbox(p): xs = [q[0] for q in p]; ys = [q[1] for q in p]; return (min(xs), min(ys), max(xs), max(ys))
for r in regions: r['bb'] = bbox(r['raw']); r['smp'] = samples(r['raw'], 0.5)
for i, A in enumerate(regions):
  for B in regions[i+1:]:
    a, b = A['bb'], B['bb']
    if a[0] > b[2] + 1 or b[0] > a[2] + 1 or a[1] > b[3] + 1 or b[1] > a[3] + 1: continue
    segs = [(B['raw'][k], B['raw'][(k+1) % len(B['raw'])]) for k in range(len(B['raw']))]
    n = 0
    for p in A['smp']:
      if p[0] < b[0]-0.3 or p[0] > b[2]+0.3 or p[1] < b[1]-0.3 or p[1] > b[3]+0.3: continue
      if any(segd(p, s0, s1) < 0.3 for s0, s1 in segs):
        n += 1
        if n >= 4: break
    if n >= 4: adj[A['id']].add(B['id']); adj[B['id']].add(A['id'])
allx = [p[0] for c in counties for p in c['ring']]; ally = [p[1] for c in counties for p in c['ring']]
minx, miny = min(allx), min(ally)
sh = lambda p: [round(p[0]-minx, 1), round(p[1]-miny, 1)]
out = { 'unit': 'km', 'w': round(max(allx)-minx, 1), 'h': round(max(ally)-miny, 1), 'lon0': LON0, 'lat0': LAT0, 'ox': round(minx, 4), 'oy': round(miny, 4), 'kx': round(KX, 6), 'ky': 110.57,
  'counties': [{ 'name': c['name'], 'prov': c['prov'], 'ring': [sh(p) for p in simp(c['ring'], 0.5)] } for c in counties],
  'towns': [] }
for r in regions:
  out['towns'].append({ 'id': r['id'], 'name': r['name'], 'county': r['county'], 'prov': r['prov'], 'w': r['w'], 'at': sh(r['at']), 'c': sh(centroid(r['raw'])),
    'poly': [sh(p) for p in simp(r['raw'], 0.4)], 'km2': round(area(r['raw'])), 'adj': sorted(adj[r['id']]) })
path = os.path.join(HERE, '..', 'public', 'warmap.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
names = { r['id']: r['name'] for r in regions }
for t in out['towns']: print(t['county'], t['name'], t['km2'], 'km²', '分量', t['w'], '→', '、'.join(names[a] for a in t['adj']))
print('共', len(out['towns']), '块，地图', out['w'], '×', out['h'], '公里，文件', os.path.getsize(path), '字节')
