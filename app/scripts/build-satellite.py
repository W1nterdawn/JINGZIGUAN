#!/usr/bin/env python3
# 生成 3D 背景的卫星贴图 public/satellite.jpg（只在改地图范围时手动跑一次）：
#   python3 scripts/build-satellite.py
# 需要 Pillow（pip install pillow），这是开发时的工具，线上服务不需要。
#
# 影像：Sentinel-2 cloudless 2016 by EOX IT Services GmbH
#   （Contains modified Copernicus Sentinel data 2016），CC BY 4.0，https://s2maps.eu
# 范围和 build-terrain.js 完全一样：地图四周各 PAD 格，一格 200 米，坐标见 world.js 的 GEO。
import io
import json
import math
import os
import sys
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
Z = 14
PX = 12                       # 每格多少像素（100 米 / 12 ≈ 8 米一像素，接近影像原始的 10 米精度）
URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'


def terrain():
    t = open(os.path.join(ROOT, 'public', 'terrain.js'), encoding='utf-8').read()
    return json.loads(t[t.index('{'):t.rindex('}') + 1])


def merc(lon, lat, z):
    n = 2 ** z * 256
    x = (lon + 180) / 360 * n
    r = math.radians(lat)
    y = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n
    return x, y


def main():
    t = terrain()
    g, pad, cols, rows = t['geo'], t['pad'], t['cols'], t['rows']
    lon_a = g['lon0'] - pad * g['dlon']
    lat_a = g['lat0'] + pad * g['dlat']
    lon_b = lon_a + cols * g['dlon']
    lat_b = lat_a - rows * g['dlat']
    x0, y0 = merc(lon_a, lat_a, Z)
    x1, y1 = merc(lon_b, lat_b, Z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    mosaic = Image.new('RGB', ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1)
    n = 0
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            req = urllib.request.Request(URL.format(z=Z, x=tx, y=ty), headers={'User-Agent': 'jingziguan-town/1.0'})
            img = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert('RGB')
            mosaic.paste(img, ((tx - tx0) * 256, (ty - ty0) * 256))
            n += 1
            sys.stdout.write('\r下载瓦片 %d/%d' % (n, total))
            sys.stdout.flush()
    print()
    # 墨卡托 -> 等经纬网格：逐像素取样
    W, H = cols * PX, rows * PX
    out = Image.new('RGB', (W, H))
    src = mosaic.load()
    dst = out.load()
    for j in range(H):
        lat = lat_a - (j + .5) / PX * g['dlat']
        for i in range(W):
            lon = lon_a + (i + .5) / PX * g['dlon']
            mx, my = merc(lon, lat, Z)
            sx = min(mosaic.width - 1, max(0, int(mx - tx0 * 256)))
            sy = min(mosaic.height - 1, max(0, int(my - ty0 * 256)))
            dst[i, j] = src[sx, sy]
    # 影像偏暗偏灰，提一点亮度和饱和，和小镇的暖色调统一
    from PIL import ImageEnhance
    out = ImageEnhance.Brightness(out).enhance(1.12)
    out = ImageEnhance.Color(out).enhance(1.15)
    f = os.path.join(ROOT, 'public', 'satellite.jpg')
    out.save(f, quality=78, optimize=True, progressive=True)
    print('写入 %s：%dx%d，%d KB' % (f, W, H, os.path.getsize(f) // 1024))


if __name__ == '__main__':
    main()
