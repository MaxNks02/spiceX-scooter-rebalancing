import copy
from heapq import heappop, heappush


def simulate(case, plan, graph):
    events = sorted(case["events"], key=lambda ev: ev["at_minute"])
    nodes = {s["id"]: s["node_id"] for s in case["stations"]}
    starts = {t["id"]: t["start_node_id"] for t in case["trucks"]}
    solution = copy.deepcopy(plan)
    vans = {}
    heap = []
    for route in solution["routes"]:
        tid = route["truck_id"]
        stops = route["stops"]
        vans[tid] = {"id": tid, "node": starts[tid], "stops": stops,
                     "legs": [[] for _ in stops], "i": 0, "planned": None}
        heappush(heap, (0.0, tid))
    closed = set()
    k = 0
    replans = []
    while heap:
        t, tid = heappop(heap)
        while k < len(events) and events[k]["at_minute"] <= t + 1e-9:
            closed.update(events[k]["edge_ids"])
            k += 1
        arrival = drive(vans[tid], t, closed, graph, nodes, replans)
        if arrival is not None:
            heappush(heap, (arrival, tid))
    for route in solution["routes"]:
        legs = vans[route["truck_id"]]["legs"]
        for stop, leg in zip(route["stops"], legs):
            stop["edge_ids"] = leg
    return solution, replans


def drive(van, t, closed, graph, nodes, replans):
    while van["i"] < len(van["stops"]):
        target = nodes[van["stops"][van["i"]]["station_id"]]
        if van["node"] == target:
            van["i"] += 1
            van["planned"] = None
            continue
        if van["planned"] is None or any(e in closed for e in van["planned"]):
            replan(van, t, target, closed, graph, replans)
        eid = van["planned"].pop(0)
        van["legs"][van["i"]].append(eid)
        edge = graph.edges[eid]
        van["node"] = edge["to"]
        return t + graph.minutes(edge)
    return None


def replan(van, t, target, closed, graph, replans):
    path = graph.astar(van["node"], target, frozenset(closed))
    if path is None:
        raise ValueError(f"{van['id']}: no open path from {van['node']} to {target} at minute {t:g}")
    old = van["planned"]
    if old is not None:
        replans.append({"truck_id": van["id"], "at_minute": t, "node_id": van["node"],
                        "closed_edge_ids": sorted(closed.intersection(old)),
                        "old_edge_ids": list(old), "new_edge_ids": list(path.edge_ids)})
    van["planned"] = list(path.edge_ids)
