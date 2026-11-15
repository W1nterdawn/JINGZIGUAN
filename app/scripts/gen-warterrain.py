# 战场沙盘的地形：公开的 Terrarium 高程瓦片（AWS Open Data「elevation-tiles-prod」，源自 SRTM 等）
# → 按 warmap.json 的投影，每 1 公里取一个高程，写 public/warterrain.bin：
#    头 8 字节：列数、行数（uint32 小端）；然后 列×行 个 uint16 高程（米）；然后 列×行 个 uint8 水面（1 = 丹江口水库）
# 水库：从库心往外漫，只漫高程 ≤ 168 米、并且在库区那几块区域里的格子（不然南阳盆地、老河口平原比库面还低，会被淹）
# 用法：python3 scripts/gen-warterrain.py（要能访问 s3.amazonaws.com；下载的瓦片缓存在 scripts/.tiles/，不进仓库）
import json, math, os, io, struct, urllib.request
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, '..', 'public', 'warmap.json')))
Z = 10
CACHE = os.path.join(HERE, '.tiles'); os.makedirs(CACHE, exist_ok=True)
def tile(x, y):
  f = os.path.join(CACHE, '%d_%d_%d.png' % (Z, x, y))
  if not os.path.exists(f):
    data = urllib.request.urlopen('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (Z, x, y), timeout=60).read()
    open(f, 'wb').write(data)
  return Image.open(f).convert('RGB')
tiles = {}
def elev(lon, lat):
  n = 2 ** Z
  fx = (lon + 180) / 360 * n
  fy = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
  tx, ty = int(fx), int(fy); px, py = (fx - tx) * 256, (fy - ty) * 256
  k = (tx, ty)
  if k not in tiles: tiles[k] = tile(tx, ty).load()
  im = tiles[k]
  # 双线性
  x0, y0 = min(254, int(px)), min(254, int(py)); ax, ay = px - x0, py - y0
  def v(x, y): r, g, b = im[x, y]; return r * 256 + g + b / 256 - 32768
  return (v(x0, y0) * (1-ax) + v(x0+1, y0) * ax) * (1-ay) + (v(x0, y0+1) * (1-ax) + v(x0+1, y0+1) * ax) * ay
COLS, ROWS = int(math.ceil(M['w'])) + 1, int(math.ceil(M['h'])) + 1
def lonlat(x, y):   # 地图公里 → 经纬度
  return (x + M['ox']) / M['kx'] + M['lon0'], M['lat0'] - (y + M['oy']) / M['ky']
H = []
for j in range(ROWS):
  for i in range(COLS):
    lon, lat = lonlat(i, j); H.append(max(0, int(round(elev(lon, lat)))))
  if j % 50 == 0: print('row', j, '/', ROWS)
# 水库：库区那些块里，从库心漫水
LAKE = { 'lc', 'shw', 'cf', 'md', 'xhua', 'jc', 'hp', 'dsq', 'th', 'sw', 'jh', 'sj', 'xc', 'djk', 'jx', 'llp', 'lh', 'yy', 'qq' }
def inside(px, py, poly):
  c = False
  for k in range(len(poly)):
    (x1, y1), (x2, y2) = poly[k], poly[k-1]
    if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1: c = not c
  return c
allowed = bytearray(COLS * ROWS)
polys = [t['poly'] for t in M['towns'] if t['id'] in LAKE]
for j in range(ROWS):
  for i in range(COLS):
    if any(inside(i, j, p) for p in polys): allowed[j * COLS + i] = 1
LEVEL = 168
water = bytearray(COLS * ROWS)
# 库心：淅川仓房、丹江口均县一带（多个起点，保证两边库区都连上）
seeds = []
for lon, lat in [(111.50, 32.78), (111.20, 32.70), (111.62, 32.82), (111.35, 32.95)]:
  x = (lon - M['lon0']) * M['kx'] - M['ox']; y = (M['lat0'] - lat) * M['ky'] - M['oy']; seeds.append((int(round(x)), int(round(y))))
# 每个起点在 15 公里内找最低的一格（库面）当真正的起点
stack = []
for sx, sy in seeds:
  best = None
  for j in range(max(0, sy-15), min(ROWS, sy+16)):
    for i in range(max(0, sx-15), min(COLS, sx+16)):
      k = j * COLS + i
      if allowed[k] and (best is None or H[k] < H[best[1]*COLS+best[0]]): best = (i, j)
  if best and H[best[1]*COLS+best[0]] <= LEVEL: stack.append(best)
print('seeds', seeds, 'ok', stack)
while stack:
  i, j = stack.pop(); k = j * COLS + i
  if water[k] or not allowed[k] or H[k] > LEVEL: continue
  water[k] = 1
  for di, dj in ((1,0),(-1,0),(0,1),(0,-1)):
    a, b = i + di, j + dj
    if 0 <= a < COLS and 0 <= b < ROWS: stack.append((a, b))
out = os.path.join(HERE, '..', 'public', 'warterrain.bin')
with open(out, 'wb') as f:
  f.write(struct.pack('<II', COLS, ROWS)); f.write(struct.pack('<%dH' % len(H), *H)); f.write(bytes(water))
print('高程', min(H), '~', max(H), '米；水面', sum(water), '平方公里；', COLS, 'x', ROWS, '；文件', os.path.getsize(out), '字节')
