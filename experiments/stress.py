import argparse
import random
import statistics
import sys
import time
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from navigator.graph import Graph
from navigator.simulate import simulate
from optimizer.fleet import sample
from optimizer.optimize import plan
from experiments.budget import cores, write
from experiments.charts import COLORS, plt, save

OUT = ROOT / "experiments" / "out"
FIELDS = ["case_id", "k", "draw", "complete", "distance_km", "makespan_minutes", "replans", "error"]
SHARE = 0.6


def roads(case):
    pairs = defaultdict(list)
    for e in case["edges"]:
        pairs[tuple(sorted((e["from"], e["to"])))].append(e["id"])
    return [sorted(ids) for key, ids in sorted(pairs.items())]


def reach(case, closed, start, back=False):
    near = defaultdict(list)
    for e in case["edges"]:
        if e["id"] not in closed:
            a, b = (e["to"], e["from"]) if back else (e["from"], e["to"])
            near[a].append(b)
    seen = {start}
    todo = [start]
    while todo:
        for v in near[todo.pop()]:
            if v not in seen:
                seen.add(v)
                todo.append(v)
    return seen


def connected(case, closed):
    nodes = {n["id"] for n in case["nodes"]}
    start = min(nodes)
    return reach(case, closed, start) == nodes and reach(case, closed, start, True) == nodes


def closures(case, span, count, rng):
    closed = {e for event in case["events"] for e in event["edge_ids"]}
    options = roads(case)
    rng.shuffle(options)
    events = []
    for ids in options:
        if len(events) == count:
            break
        if closed.isdisjoint(ids) and connected(case, closed | set(ids)):
            closed.update(ids)
            events.append({"at_minute": round(rng.uniform(0.01, SHARE * span), 2), "edge_ids": ids})
    return events


def attempt(case, stops, graph):
    try:
        solution, replans = simulate(case, stops, graph)
        result = benchmark.evaluate(case, solution)
    except ValueError as error:
        return {"complete": False, "error": str(error)}
    return {"complete": result["complete"], "distance_km": result["distance_km"],
            "makespan_minutes": result["makespan_minutes"], "replans": len(replans)}


def run_case(job):
    path, seed, extra, draws = job
    case = benchmark.read_json(Path(path))
    graph = Graph(case)
    stops = plan(case, graph, method="sa", seed=seed)
    base = attempt(case, stops, graph)
    rows = [dict(base, case_id=case["id"], k=0, draw=0)]
    if not base["complete"]:
        return rows
    for draw in range(draws):
        rng = random.Random(f"{case['id']}/{seed}/{draw}")
        events = closures(case, base["makespan_minutes"], extra, rng)
        for k in range(1, len(events) + 1):
            harder = dict(case, events=case["events"] + events[:k])
            rows.append(dict(attempt(harder, stops, graph), case_id=case["id"], k=k, draw=draw))
    return rows


def table(rows):
    base = {r["case_id"]: r for r in rows if r["k"] == 0 and r["complete"]}
    lines = ["| extra closures | runs | complete | median km | median +km | mean +km | "
             "median +makespan, min | mean +makespan, min | median re-plans | mean re-plans |",
             "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    points = []
    for k in sorted({r["k"] for r in rows}):
        group = [r for r in rows if r["k"] == k]
        good = [r for r in group if r["complete"] and r["case_id"] in base]
        km = [r["distance_km"] - base[r["case_id"]]["distance_km"] for r in good]
        span = [r["makespan_minutes"] - base[r["case_id"]]["makespan_minutes"] for r in good]
        plans = [r["replans"] for r in good]
        if not good:
            lines.append(f"| {k} | {len(group)} | 0 | - | - | - | - | - | - | - |")
            continue
        points.append((k, len(good) / len(group), statistics.median(km), statistics.mean(km),
                       statistics.median(span), statistics.mean(span), statistics.mean(plans)))
        lines.append(f"| {k} | {len(group)} | {len(good) / len(group):.0%} | "
                     f"{statistics.median(r['distance_km'] for r in good):.2f} | "
                     f"{statistics.median(km):+.2f} | {statistics.mean(km):+.2f} | "
                     f"{statistics.median(span):+.2f} | {statistics.mean(span):+.2f} | "
                     f"{statistics.median(plans):g} | {statistics.mean(plans):.2f} |")
    return lines, points


def chart(points, out):
    ks = [p[0] for p in points]
    fig, (left, middle, right) = plt.subplots(1, 3, figsize=(16, 5.5))
    left.bar(ks, [p[3] for p in points], color="#0072B2", label="mean")
    left.plot(ks, [p[2] for p in points], "o", color="black", markersize=8, label="median")
    left.set_ylabel("extra km vs no extra closure")
    middle.bar(ks, [p[5] for p in points], color="#D55E00", label="mean")
    middle.plot(ks, [p[4] for p in points], "o", color="black", markersize=8, label="median")
    middle.set_ylabel("extra makespan, min")
    right.plot(ks, [p[6] for p in points], marker="o", color=COLORS["sa"], linewidth=2.5, markersize=9)
    right.set_ylabel("re-plans per run, mean")
    right.set_ylim(bottom=0)
    for ax in (left, middle, right):
        ax.set_xticks(ks)
        ax.set_xlabel("extra closed roads")
    left.legend(frameon=False)
    save(fig, out, "8_closure_stress.png")


def main():
    parser = argparse.ArgumentParser(description="Stress: extra road closures on top of the case's own")
    parser.add_argument("--level", default="hard")
    parser.add_argument("--sample", type=int, default=30)
    parser.add_argument("--extra", type=int, default=6, help="up to this many extra closed roads")
    parser.add_argument("--draws", type=int, default=2, help="random closure sets per case")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--jobs", type=int, default=cores(), help="processes (default: half the logical CPUs)")
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args()

    paths = sample(args.level, args.sample)
    jobs = [(str(p), args.seed, args.extra, args.draws) for p in paths]
    print(f"{len(paths)} {args.level} cases x k = 0..{args.extra} x {args.draws} draws, pool of {args.jobs} processes")
    start = time.perf_counter()
    with Pool(args.jobs) as pool:
        rows = [r for found in pool.imap_unordered(run_case, jobs) for r in found]
    rows.sort(key=lambda r: (r["case_id"], r["k"], r["draw"]))
    print(f"done in {time.perf_counter() - start:.1f} s")

    out = Path(args.out)
    write(out / "stress.csv", rows, FIELDS)
    lines, points = table(rows)
    text = "\n".join([
        "# What if more roads close?",
        "",
        f"{len(paths)} {args.level} cases, sa plan (seed {args.seed}) made once per case: closures are unknown when "
        "planning, simulate re-plans a van's path when a closure on it becomes known. "
        f"Each extra closure = a random road (both directions), map stays connected, closed at a random minute "
        f"in the first {SHARE:.0%} of the plan's makespan; added on top of the case's own closures. "
        f"{args.draws} random draws per case, k closures = the first k of a draw. Increases are vs k = 0 on the same case.",
        "",
        *lines,
    ])
    (out / "stress.md").write_text(text + "\n", encoding="utf-8")
    print(text)
    print(f"\nsaved to {out / 'stress.csv'} and {out / 'stress.md'}")
    charts = out / "charts"
    charts.mkdir(parents=True, exist_ok=True)
    chart(points, charts)


if __name__ == "__main__":
    main()
