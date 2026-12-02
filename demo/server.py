import copy
import csv
import statistics
import sys
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from experiments.solve import METHODS, solve_case
from navigator.graph import Graph
from optimizer.optimize import plan

CASES = ROOT / "benchmarks" / "cases"
RUNS = ROOT / "experiments" / "out" / "runs.csv"
WEB = Path(__file__).resolve().parent / "web"
LEVELS = ["easy", "medium", "hard"]
PERIODS = ["morning", "daytime", "evening", "night"]
MAX_SNAPSHOTS = 60
SOLVERS = ["greedy", "construct", "hc", "sa", "tabu", "ga"]

app = FastAPI(title="spiceX demo")


class SolveRequest(BaseModel):
    case_id: str
    method: str = "greedy"


class Closure(BaseModel):
    edge_id: str
    at_minute: float


class BlockRequest(BaseModel):
    case_id: str
    method: str = "greedy"
    edge_id: str = ""
    edge_ids: list[str] = []
    at_minute: float
    closures: list[Closure] = []


class OptimizeRequest(BaseModel):
    case_id: str
    method: str = "sa"


def order(name):
    parts = name.split("_")
    if len(parts) == 3 and parts[1] in PERIODS and parts[2][1:].isdigit():
        return (PERIODS.index(parts[1]), int(parts[2][1:]), name)
    return (0, 0, name)


@lru_cache(maxsize=1)
def case_ids():
    return tuple(sorted((p.stem for p in CASES.glob("*.json")), key=order))


def load_case(case_id):
    if case_id not in case_ids():
        raise HTTPException(404, "unknown case " + case_id)
    return benchmark.read_json(CASES / (case_id + ".json"))


def check_method(method):
    if method not in METHODS and method not in SOLVERS:
        raise HTTPException(422, "unknown method " + method)


def run(case, method):
    check_method(method)
    try:
        return benchmark.evaluate(case, solve_case(case, method))
    except Exception as error:
        raise HTTPException(422, f"{type(error).__name__}: {error}")


def reverse_of(case, edge):
    for other in case["edges"]:
        if other["from"] == edge["to"] and other["to"] == edge["from"]:
            return other["id"]
    return None


def add_closure(case, edge_id, at_minute):
    edges = {e["id"]: e for e in case["edges"]}
    if edge_id not in edges:
        raise HTTPException(422, "unknown edge " + edge_id)
    ids = [edge_id]
    back = reverse_of(case, edges[edge_id])
    if back:
        ids.append(back)
    minute = min(max(at_minute, 0.01), case["deadline_minutes"] - 0.01)
    case["events"].append({"at_minute": round(minute, 3), "edge_ids": ids})


def thin(items, most=MAX_SNAPSHOTS):
    if len(items) <= most:
        return items
    step = (len(items) - 1) / (most - 1)
    return [items[round(i * step)] for i in range(most)]


def paths_of(case, routes):
    try:
        result = benchmark.evaluate(case, {"routes": routes})
    except Exception:
        return None
    return {r["truck_id"]: r["edge_ids"] for r in result["routes"]}


def found(path):
    if path is None:
        return {"expanded": [], "edge_ids": [], "minutes": None, "km": None}
    return {"expanded": list(path.expanded), "edge_ids": list(path.edge_ids),
            "minutes": path.minutes, "km": path.km}


@app.get("/cases")
def cases():
    groups = {level: [] for level in LEVELS + ["reference"]}
    for name in case_ids():
        level = name.split("_")[0]
        groups[level if level in LEVELS else "reference"].append(name)
    return groups


@app.get("/case/{case_id}")
def get_case(case_id: str):
    return load_case(case_id)


@app.post("/solve")
def solve(req: SolveRequest):
    return run(load_case(req.case_id), req.method)


@app.post("/block")
def block(req: BlockRequest):
    case = copy.deepcopy(load_case(req.case_id))
    check_method(req.method)
    fresh = ([req.edge_id] if req.edge_id else []) + list(req.edge_ids)
    if not fresh:
        raise HTTPException(422, "no edge to close")
    for old in req.closures:
        add_closure(case, old.edge_id, old.at_minute)
    for edge_id in fresh:
        add_closure(case, edge_id, req.at_minute)
    try:
        result = benchmark.evaluate(case, solve_case(case, req.method))
    except Exception:
        result = None
    if result is None or any(r["unserved_stops"] for r in result["routes"]):
        return JSONResponse(status_code=409, content={"error": "no detour for this road"})
    return result


@app.post("/optimize")
def optimize(req: OptimizeRequest):
    case = load_case(req.case_id)
    check_method(req.method)
    snapshots = []

    def on_progress(iteration, km, makespan, routes):
        if isinstance(routes, dict) and "routes" in routes:
            routes = routes["routes"]
        snapshots.append({"iteration": iteration, "km": km, "makespan": makespan,
                          "routes": copy.deepcopy(routes)})

    try:
        solution = plan(case, Graph(case), method=req.method, seed=0, on_progress=on_progress)
        if not snapshots:
            result = benchmark.evaluate(case, solution)
            snapshots.append({"iteration": 0, "km": result["distance_km"],
                              "makespan": result["makespan_minutes"], "routes": solution["routes"]})
    except Exception as error:
        raise HTTPException(422, f"{type(error).__name__}: {error}")
    picked = thin(snapshots)
    for snap in picked:
        snap["paths"] = paths_of(case, snap["routes"])
    return picked


@app.get("/astar")
def astar(case_id: str, src: str, dst: str, closed: str = ""):
    case = load_case(case_id)
    nodes = {n["id"] for n in case["nodes"]}
    zones = {s["id"]: s["node_id"] for s in case["stations"]}
    src = src if src in nodes else zones.get(src, src)
    dst = dst if dst in nodes else zones.get(dst, dst)
    if src not in nodes or dst not in nodes:
        raise HTTPException(422, "unknown node")
    shut = frozenset(x for x in closed.split(",") if x)
    graph = Graph(case)
    a = found(graph.astar(src, dst, closed=shut))
    u = found(graph.ucs(src, dst, closed=shut))
    return {"src": src, "dst": dst, "astar": a["expanded"], "ucs": u["expanded"],
            "edge_ids": a["edge_ids"], "minutes": a["minutes"], "km": a["km"],
            "ucs_minutes": u["minutes"], "ucs_km": u["km"]}


def is_true(value):
    return str(value).strip().lower() in ("true", "1", "yes")


def is_good(row):
    return row.get("status") == "ok" and is_true(row.get("complete"))


def method_stats(rows, greedy_km):
    good = [r for r in rows if is_good(r)]
    kms = [float(r["distance_km"]) for r in good]
    gains = [(greedy_km[r["case_id"]] - float(r["distance_km"])) / greedy_km[r["case_id"]] * 100
             for r in good if greedy_km.get(r["case_id"])]
    return {"runs": len(rows), "complete": len(good),
            "median_km": round(statistics.median(kms), 2) if kms else None,
            "saved_pct": round(statistics.mean(gains), 1) if gains else None}


@app.get("/summary")
def summary():
    if not RUNS.exists():
        return {"available": False, "runs": 0, "complete": 0, "levels": []}
    with RUNS.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    greedy_km = {r["case_id"]: float(r["distance_km"]) for r in rows if r.get("method") == "greedy" and is_good(r)}
    levels = []
    for level in LEVELS:
        mine = [r for r in rows if r.get("difficulty") == level]
        if not mine:
            continue
        names = list(dict.fromkeys(r.get("method", "") for r in mine))
        methods = {name: method_stats([r for r in mine if r.get("method") == name], greedy_km) for name in names}
        levels.append({"level": level, "runs": len(mine), "complete": sum(is_good(r) for r in mine), "methods": methods})
    return {"available": True, "runs": len(rows), "complete": sum(is_good(r) for r in rows), "levels": levels}


@lru_cache(maxsize=32)
def search_stats(case_id):
    case = load_case(case_id)
    graph = Graph(case)
    nodes = list(dict.fromkeys(s["node_id"] for s in case["stations"]))
    pairs = 0
    a_total = 0
    u_total = 0
    for src in nodes:
        for dst in nodes:
            if src == dst:
                continue
            a = graph.astar(src, dst)
            u = graph.ucs(src, dst)
            if a is None or u is None:
                continue
            pairs += 1
            a_total += len(a.expanded)
            u_total += len(u.expanded)
    if not pairs:
        return {"case_id": case_id, "pairs": 0, "astar_avg": None, "ucs_avg": None, "ratio": None}
    return {"case_id": case_id, "pairs": pairs, "astar_avg": round(a_total / pairs, 2),
            "ucs_avg": round(u_total / pairs, 2), "ratio": round(u_total / a_total, 2) if a_total else None}


@app.get("/astar_stats")
def astar_stats(case_id: str):
    return search_stats(case_id)


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
