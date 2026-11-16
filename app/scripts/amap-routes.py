#!/usr/bin/env python3
# 扩图用的高德数据：在下面这些村委会、地标之间两两（每点最近 5 个）查驾车、步行路线，存每一步的折线和路名。
# 走正式站的 /__amap 转发入口（cf/worker.js）：高德 key 不在代码里，由维护会话的网络代理加在请求头上；入口要导入密钥。
#
# 用法：IMPORT_KEY=导入密钥 python3 scripts/amap-routes.py <数据目录>      # 写 <数据目录>/routes.json
# 之后：python3 scripts/extend-map.py <数据目录> [--write]
import hashlib, json, math, os, sys, time, urllib.parse, urllib.request

SITE = os.environ.get('SITE', 'https://jingziguan.vip')
KEY = os.environ.get('IMPORT_KEY', '')
OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
CACHE = os.path.join(OUT, 'amap-cache')
os.makedirs(CACHE, exist_ok=True)


def q(path, **params):
    u = SITE + '/__amap' + path + '?' + urllib.parse.urlencode(params)
    f = os.path.join(CACHE, hashlib.md5(u.encode()).hexdigest() + '.json')
    if os.path.exists(f):
        return json.load(open(f))
    d = {}
    for i in range(4):
        try:
            r = urllib.request.urlopen(urllib.request.Request(u, headers={'X-Import-Key': KEY, 'User-Agent': 'jingziguan-map/1.0'}), timeout=30)
            d = json.loads(r.read())
            break
        except Exception as e:
            print('重试', e, file=sys.stderr)
            time.sleep(2 * (i + 1))
    if d.get('status') == '1':
        json.dump(d, open(f, 'w'), ensure_ascii=False)
    time.sleep(0.35)
    return d


# 高德坐标（GCJ-02）
P = {
 '330南口': (111.037123, 33.231383), '荆关大桥北': (111.030229, 33.219281), '荆关大桥南': (111.033190, 33.212399),
 '店子村': (111.025897, 33.227027), '史家村': (111.028267, 33.223200), '史村': (111.034430, 33.222076),
 '药王庙村': (111.033599, 33.232880), '张村': (111.042560, 33.227320), '会沟村': (111.039987, 33.201518),
 '寺沟村': (111.032896, 33.195729), '西头村': (111.044817, 33.207056), '全庄村': (111.047731, 33.204965),
 '冯营村': (111.059925, 33.199181), '麻坎村': (111.063985, 33.205551), '山根村': (111.065775, 33.195949),
 '张巷村': (111.071211, 33.198805), '龙泉观村': (111.063537, 33.233105), '郭沟村': (111.020624, 33.213520),
 '叶庄路口': (111.024164, 33.214102), '会沟三岔口': (111.026071, 33.206946), '武当山': (111.058525, 33.221125),
 '尚佳来': (111.047403, 33.205495), '冯营广场': (111.056075, 33.194535), '第四中心小学': (111.068588, 33.196090),
 '会沟完小': (111.041990, 33.201756), '吴村购物中心': (111.059308, 33.198865), '张村小学': (111.043554, 33.227066),
 '燕东路': (111.053946, 33.194937), '学堂路': (111.041488, 33.201851), '蛮子营路': (111.035438, 33.195306),
 '孙家湾村': (111.073621, 33.226077), '见义勇为站': (111.058022, 33.223601), '东沟路口': (111.045296, 33.186190),
}
def d(a, b): return math.hypot((a[0]-b[0])*93, (a[1]-b[1])*111)
names = list(P); pairs = set()
for a in names:
    near = sorted((n for n in names if n != a), key=lambda n: d(P[a], P[n]))[:5]
    for b in near: pairs.add(tuple(sorted((a, b))))
out = []
for a, b in sorted(pairs):
    o, t = '%.6f,%.6f' % P[a], '%.6f,%.6f' % P[b]
    for mode in ('driving', 'walking'):
        kw = dict(origin=o, destination=t)
        if mode == 'driving': kw.update(extensions='base', strategy=2)
        r = q('/v3/direction/' + mode, **kw)
        try: path = r['route']['paths'][0]
        except Exception: print('fail', a, b, mode, r.get('info'), file=sys.stderr); continue
        for s in path['steps']:
            ll = [tuple(map(float, x.split(','))) for x in s['polyline'].split(';') if x]
            out.append({'mode': mode, 'from': a + '-' + b, 'name': s.get('road') or '', 'll': ll})
json.dump({'points': P, 'steps': out}, open(os.path.join(OUT, 'routes.json'), 'w'), ensure_ascii=False)
print(len(pairs), '对地点', len(out), '段路')
