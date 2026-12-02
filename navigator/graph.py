import math
from collections import defaultdict, namedtuple
from heapq import heappop, heappush

Path = namedtuple("Path", "edge_ids minutes km expanded")


class Graph:
    def __init__(self, case):
        self.period = case["period"]
        self.edges = {e["id"]: e for e in case["edges"]}
        self.out = defaultdict(list)
        for e in case["edges"]:
            self.out[e["from"]].append(e)
        self.xy = {}
        for n in case["nodes"]:
            if n.get("x_km") is not None and n.get("y_km") is not None:
                self.xy[n["id"]] = (n["x_km"], n["y_km"])
        if len(self.xy) < len(case["nodes"]):
            self.xy = {}
        self.c = self.min_rate()
        self.cache = {}

    def minutes(self, edge):
        return edge["travel_minutes"][self.period]

    def cost(self, edge):
        return self.minutes(edge), edge["distance_km"]

    def dist(self, a, b):
        (x1, y1), (x2, y2) = self.xy[a], self.xy[b]
        return math.hypot(x1 - x2, y1 - y2)

    def min_rate(self):
        if not self.xy:
            return 0.0
        rates = []
        for e in self.edges.values():
            d = self.dist(e["from"], e["to"])
            if d > 0:
                rates.append(self.minutes(e) / d)
        return min(rates, default=0.0)

    def h(self, n, goal):
        if not self.xy:
            return 0.0
        return self.c * self.dist(n, goal)

    def ucs(self, src, dst, closed=frozenset()):
        return self.search(src, dst, closed, lambda n: 0.0)

    def astar(self, src, dst, closed=frozenset()):
        return self.search(src, dst, closed, lambda n: self.h(n, dst))

    def search(self, src, dst, closed, h):
        if src == dst:
            return Path([], 0, 0, [src])
        best = {src: (0.0, 0.0)}
        parent = {}
        expanded = []
        queue = [(h(src), 0.0, src, 0.0)]
        while queue:
            f, km, u, g = heappop(queue)
            if (g, km) != best[u]:
                continue
            expanded.append(u)
            if u == dst:
                return Path(self.rebuild(parent, src, dst), g, km, expanded)
            for e in self.out[u]:
                if e["id"] in closed:
                    continue
                v = e["to"]
                a, b = self.cost(e)
                new = (g + a, km + b)
                if new < best.get(v, (math.inf, math.inf)):
                    best[v] = new
                    parent[v] = e
                    heappush(queue, (new[0] + h(v), new[1], v, new[0]))
        return None

    def rebuild(self, parent, src, node):
        route = []
        while node != src:
            e = parent[node]
            route.append(e["id"])
            node = e["from"]
        return route[::-1]

    def matrix(self, node_ids):
        table = {}
        for u in node_ids:
            for v in node_ids:
                if (u, v) not in self.cache:
                    p = self.astar(u, v)
                    self.cache[(u, v)] = None if p is None else (p.minutes, p.km)
                if self.cache[(u, v)] is not None:
                    table[(u, v)] = self.cache[(u, v)]
        return table
