import random

from optimizer import construct, ga, search, tabu

LAM = 0.05
LIMITS = {"easy": 0.2, "medium": 1.0, "hard": 2.0}
INF = float("inf")


class Problem:
    def __init__(self, case, graph):
        stations = case["stations"]
        trucks = case["trucks"]
        self.sids = [s["id"] for s in stations]
        self.tids = [t["id"] for t in trucks]
        self.need = [s["available"] - s["target"] for s in stations]
        self.cap = [t["capacity"] for t in trucks]
        self.deadline = case["deadline_minutes"]
        self.start = [len(stations) + v for v in range(len(trucks))]
        points = [s["node_id"] for s in stations] + [t["start_node_id"] for t in trucks]
        table = graph.matrix(sorted(set(points)))
        self.mins = [[table.get((a, b), (INF, INF))[0] for b in points] for a in points]
        self.km = [[table.get((a, b), (INF, INF))[1] for b in points] for a in points]


def time_limit(case):
    if case.get("difficulty") in LIMITS:
        return LIMITS[case["difficulty"]]
    n = len(case["stations"])
    if n <= 10:
        return LIMITS["easy"]
    if n <= 30:
        return LIMITS["medium"]
    return LIMITS["hard"]


def feasible(p, plan):
    if len(plan) != len(p.tids):
        return False
    done = [0] * len(p.need)
    for v, route in enumerate(plan):
        load = 0
        minutes = 0
        at = p.start[v]
        for s, q in route:
            if type(q) is not int or q == 0 or (q > 0) != (p.need[s] > 0):
                return False
            load += q
            if load < 0 or load > p.cap[v]:
                return False
            done[s] += q
            minutes += p.mins[at][s]
            at = s
        if load != 0 or minutes > p.deadline:
            return False
    return done == p.need


def route_cost(p, v, route):
    km = 0.0
    minutes = 0.0
    at = p.start[v]
    for s, q in route:
        km += p.km[at][s]
        minutes += p.mins[at][s]
        at = s
    return km, minutes


def total(kms, mins):
    return sum(kms) + LAM * max(mins)


def cost(p, plan):
    pairs = [route_cost(p, v, route) for v, route in enumerate(plan)]
    kms = [km for km, minutes in pairs]
    mins = [minutes for km, minutes in pairs]
    return total(kms, mins), sum(kms), max(mins)


def tidy(route):
    out = []
    for s, q in route:
        if out and out[-1][0] == s:
            out[-1] = (s, out[-1][1] + q)
        else:
            out.append((s, q))
    return out


def to_routes(p, plan):
    routes = []
    for v, route in enumerate(plan):
        stops = []
        for s, q in tidy(route):
            if q > 0:
                stops.append({"station_id": p.sids[s], "pickup": q})
            else:
                stops.append({"station_id": p.sids[s], "drop": -q})
        if stops:
            routes.append({"truck_id": p.tids[v], "stops": stops})
    return routes


def report(p, on_progress, iteration, plan):
    if on_progress:
        j, km, makespan = cost(p, plan)
        on_progress(iteration, km, makespan, to_routes(p, plan))


def solve(p, method, rng, limit, iters=None, on_progress=None):
    start = construct.construct(p)
    report(p, on_progress, 0, start)
    if method == "construct":
        best = start
    elif method in ("hc", "sa"):
        best = search.search(p, start, method, rng, limit, iters, on_progress)
    elif method == "ga":
        best = ga.ga(p, start, rng, limit, iters, on_progress)
    elif method == "tabu":
        best = tabu.tabu(p, start, rng, limit, iters, on_progress)
    else:
        raise ValueError(f"unknown method {method}")
    if not feasible(p, best):
        return start
    return best


def plan(case, graph, method="sa", seed=0, on_progress=None, limit=None, iters=None):
    p = Problem(case, graph)
    if limit is None:
        limit = time_limit(case)
    best = solve(p, method, random.Random(seed), limit, iters, on_progress)
    return {"routes": to_routes(p, best)}
