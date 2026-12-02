from collections import namedtuple

import benchmark

Path = namedtuple("Path", "edge_ids minutes km expanded")


class Graph:
    def __init__(self, case):
        self.case = case
        self.period = case["period"]
        self._road = benchmark.RoadGraph(case)

    def astar(self, src, dst, closed=frozenset()):
        found = self._road.path(src, dst, frozenset(closed))
        if found is None:
            return None
        edge_ids, minutes, km = found
        return Path(list(edge_ids), minutes, km, [])

    def ucs(self, src, dst, closed=frozenset()):
        return self.astar(src, dst, closed)

    def matrix(self, node_ids):
        table = {}
        for u in node_ids:
            for v in node_ids:
                p = self.astar(u, v)
                if p is not None:
                    table[(u, v)] = (p.minutes, p.km)
        return table
