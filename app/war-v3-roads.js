'use strict';

// 路点以地图格为单位，距离使用路段长度。相隔很近的断头路只在陆地接合。
module.exports = function createRoads(map) {
  const nodes = new Map();
  const key = (x, y) => y * map.w + x;
  const bridgeKeys = new Set((map.bridgeCells || []).map(([x, y]) => key(x, y)));
  const terrain = (x, y) => bridgeKeys.has(key(x, y)) ? 'H' : (map.map?.[y]?.[x] || '');
  const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const directions = [-1, 0, 1];
  const exists = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h;
  const link = (a, b) => {
    if (a === b) return;
    const d = length(a, b);
    a.edges.set(b.id, d);
    b.edges.set(a.id, d);
  };
  const node = (x, y) => {
    if (!exists(x, y) || /[~M]/.test(terrain(x, y))) return null;
    const id = key(x, y);
    if (!nodes.has(id)) nodes.set(id, { x, y, id, edges: new Map() });
    return nodes.get(id);
  };
  const samples = (a, b, step) => {
    const n = Math.max(1, Math.ceil(length(a, b) / step));
    return Array.from({ length: n + 1 }, (_, i) => [
      Math.floor(a.x + (b.x - a.x) * i / n),
      Math.floor(a.y + (b.y - a.y) * i / n)
    ]);
  };
  for (const road of map.roads || []) {
    let last = null;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i];
      for (const [x, y] of samples({ x: ax, y: ay }, { x: bx, y: by }, 0.3)) {
        const next = node(x, y);
        if (next && last && onLand(last, next)) link(last, next);
        last = next;
      }
    }
  }
  // 桥格来自原地图，接入两岸道路；普通水格始终不生成路点。
  for (let y = 0; y < (map.h || 0); y++) for (let x = 0; x < map.w; x++) {
    if (terrain(x, y) === 'H') node(x, y);
  }
  function onLand(a, b) {
    return samples({ x: a.x + 0.5, y: a.y + 0.5 }, { x: b.x + 0.5, y: b.y + 0.5 }, 0.15).every(([x, y]) =>
      !/[~M]/.test(terrain(x, y)));
  }
  for (const a of nodes.values()) {
    for (const dx of directions) for (const dy of directions) {
      if (!exists(a.x + dx, a.y + dy)) continue;
      const b = nodes.get(key(a.x + dx, a.y + dy));
      if (b && b.id > a.id && onLand(a, b)) link(a, b);
    }
    if (a.edges.size !== 1) continue;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      if (!exists(a.x + dx, a.y + dy) || Math.hypot(dx, dy) > 2.1) continue;
      const b = nodes.get(key(a.x + dx, a.y + dy));
      if (b && onLand(a, b)) link(a, b);
    }
  }
  const access = new Map();
  function roadAccess(site) {
    const id = key(site.x, site.y);
    if (!access.has(id)) {
      const closest = [...nodes.values()]
        .filter((n) => Math.abs(n.x - site.x) <= 10 && Math.abs(n.y - site.y) <= 10 && onLand(site, n))
        .sort((a, b) => length(a, site) - length(b, site) || a.id - b.id);
      access.set(id, closest.filter((n) => length(n, site) <= length(closest[0], site) + 1.4).slice(0, 3));
    }
    return access.get(id);
  }
  const edgeKey = (a, b) => Math.min(a, b) + ':' + Math.max(a, b);
  function shortest(from, to, penalties) {
    const starts = roadAccess(from), ends = roadAccess(to);
    const prices = new Map(), parents = new Map(), heap = [];
    function push(id, cost) {
      let i = heap.length;
      heap.push({ id, cost });
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p].cost <= cost) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    }
    function pop() {
      const first = heap[0], last = heap.pop();
      if (!heap.length) return first;
      heap[0] = last;
      for (let i = 0; ;) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
        if (heap[i].cost <= heap[child].cost) break;
        [heap[i], heap[child]] = [heap[child], heap[i]];
        i = child;
      }
      return first;
    }
    for (const n of starts) {
      const cost = length(from, n);
      prices.set(n.id, cost);
      push(n.id, cost);
    }
    let finish, best = Infinity;
    const goals = new Map(ends.map((n) => [n.id, length(n, to)]));
    while (heap.length) {
      const { id, cost } = pop();
      if (cost >= best) break;
      if (cost !== prices.get(id)) continue;
      if (goals.has(id) && cost + goals.get(id) < best) {
        best = cost + goals.get(id);
        finish = id;
      }
      for (const [next, distance] of nodes.get(id).edges) {
        const nextCost = cost + distance * (penalties.has(edgeKey(id, next)) ? 4 : 1);
        if (nextCost >= (prices.get(next) ?? Infinity)) continue;
        prices.set(next, nextCost);
        parents.set(next, id);
        push(next, nextCost);
      }
    }
    if (finish == null) return null;
    const path = [];
    for (let id = finish; id != null; id = parents.get(id)) path.push(nodes.get(id));
    return path.reverse();
  }
  const saved = new Map();
  function options(from, to) {
    const cacheKey = key(from.x, from.y) + ':' + key(to.x, to.y);
    if (saved.has(cacheKey)) return saved.get(cacheKey);
    if (!nodes.size && Array.isArray(map.roads)) return [];
    const result = [], used = new Set();
    for (let i = 0; i < 3; i++) {
      const road = nodes.size ? shortest(from, to, used) : [];
      if (!road) break;
      const points = [from, ...road, to];
      const distance = points.slice(1).reduce((sum, n, j) => sum + length(points[j], n), 0);
      const edges = road.slice(1).map((n, j) => edgeKey(road[j].id, n.id));
      if (i > 0 && (edges.filter((edge) => !used.has(edge)).length < Math.max(4, edges.length * 0.2) ||
          distance > result[0].distance * 1.8)) break;
      edges.forEach((edge) => used.add(edge));
      const path = points.filter((p, j) => j === 0 || length(p, points[j - 1]) > 0).map((p) => [p.x, p.y]);
      result.push({ id: String(i), distance, path });
    }
    if (saved.size >= 512) saved.clear();
    saved.set(cacheKey, result);
    return result;
  }
  return { options };
};
