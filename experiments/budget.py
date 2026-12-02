import argparse
import csv
import os
import statistics
import sys
import time
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from navigator.graph import Graph
from navigator.simulate import simulate
from optimizer.fleet import sample
from optimizer.optimize import plan, time_limit
from experiments.charts import COLORS, plt, save

OUT = ROOT / "experiments" / "out"
METHODS = ["hc", "sa", "tabu"]
SCALES = [0.1, 0.25, 0.5, 1.0, 2.0, 4.0]
FIELDS = ["case_id", "method", "scale", "seconds", "complete", "distance_km", "makespan_minutes",
          "solve_ms", "error"]


def cores():
    return max(1, (os.cpu_count() or 2) // 2)


def solve(case, method="sa", seed=0, scale=1.0):
    graph = Graph(case)
    stops = plan(case, graph, method=method, seed=seed, limit=time_limit(case) * scale)
    solution, replans = simulate(case, stops, graph)
    return solution


def run_one(job):
    path, method, scale, seed = job
    case = benchmark.read_json(Path(path))
    row = {"case_id": case["id"], "method": method, "scale": scale, "seconds": time_limit(case) * scale}
    start = time.perf_counter()
    try:
        result = benchmark.evaluate(case, solve(case, method, seed, scale))
        row.update({"complete": result["complete"], "distance_km": result["distance_km"],
                    "makespan_minutes": result["makespan_minutes"]})
    except ValueError as error:
        row.update({"complete": False, "error": str(error)})
    row["solve_ms"] = round((time.perf_counter() - start) * 1000, 1)
    return row


def read(path):
    if not path.exists():
        return []
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write(path, rows, fields):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def merge(path, rows, fields, key):
    new = {key(r) for r in rows}
    write(path, [r for r in read(path) if key(r) not in new] + rows, fields)
    return read(path)


def key(row):
    return row["case_id"], row["method"], float(row["scale"])


def table(rows):
    done = [r for r in rows if r["complete"] == "True"]
    base = {(r["case_id"], r["method"]): float(r["distance_km"]) for r in done if float(r["scale"]) == 1.0}
    lines = ["| method | x default | seconds | runs | complete | median km | median makespan, min | vs 1x, km per case |",
             "|---|---:|---:|---:|---:|---:|---:|---:|"]
    points = {}
    for m in METHODS:
        for s in sorted({float(r["scale"]) for r in rows if r["method"] == m}):
            group = [r for r in rows if r["method"] == m and float(r["scale"]) == s]
            good = [r for r in group if r["complete"] == "True"]
            seconds = statistics.median(float(r["seconds"]) for r in group)
            km = [float(r["distance_km"]) for r in good]
            span = [float(r["makespan_minutes"]) for r in good]
            diff = [float(r["distance_km"]) - base[(r["case_id"], m)] for r in good if (r["case_id"], m) in base]
            if km:
                points.setdefault(m, []).append((seconds, statistics.median(km)))
            lines.append(f"| {m} | {s:g} | {seconds:g} | {len(group)} | {len(good)} | "
                         f"{statistics.median(km) if km else 0:.2f} | {statistics.median(span) if span else 0:.2f} | "
                         f"{statistics.mean(diff) if diff else 0:+.2f} |")
    return lines, points


def chart(points, default, out):
    fig, ax = plt.subplots(figsize=(10, 6))
    for m, values in points.items():
        ax.plot([v[0] for v in values], [v[1] for v in values], marker="o", color=COLORS[m],
                linewidth=2.5, markersize=8, label=m)
    seconds = sorted({v[0] for values in points.values() for v in values})
    ax.set_xscale("log")
    ax.minorticks_off()
    ax.set_xticks(seconds, [f"{s:g}" for s in seconds])
    ax.axvline(default, color="#999999", linestyle=":", linewidth=1.5)
    ax.set_xlabel("time limit per case, s (dotted = default)")
    ax.set_ylabel("median km")
    ax.legend(frameon=False)
    save(fig, out, "7_time_budget.png")


def main():
    parser = argparse.ArgumentParser(description="Time budget: hc / sa / tabu with less and more search time")
    parser.add_argument("--level", default="hard")
    parser.add_argument("--sample", type=int, default=30)
    parser.add_argument("--methods", nargs="+", default=METHODS, choices=METHODS)
    parser.add_argument("--scales", nargs="+", type=float, default=SCALES, help="multiples of the default time limit")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--jobs", type=int, default=cores(), help="processes (default: half the logical CPUs)")
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args()

    paths = sample(args.level, args.sample)
    jobs = [(str(p), m, s, args.seed) for s in sorted(args.scales, reverse=True) for p in paths for m in args.methods]
    print(f"{len(paths)} {args.level} cases x {len(args.methods)} methods x {len(args.scales)} budgets = "
          f"{len(jobs)} runs, pool of {args.jobs} processes ({os.cpu_count()} logical CPUs)")
    start = time.perf_counter()
    with Pool(args.jobs) as pool:
        rows = list(pool.imap_unordered(run_one, jobs))
    print(f"done in {time.perf_counter() - start:.1f} s")

    out = Path(args.out)
    rows = merge(out / "budget.csv", rows, FIELDS, key)
    lines, points = table(rows)
    text = "\n".join([
        "# How long should we think?",
        "",
        f"{len({r['case_id'] for r in rows})} {args.level} cases, seed {args.seed}, plan -> simulate -> evaluate. "
        f"Time limit = default x multiplier, pool of {args.jobs} processes. "
        "Last column: mean km change vs the default budget on the same case.",
        "",
        *lines,
    ])
    (out / "budget.md").write_text(text + "\n", encoding="utf-8")
    print(text)
    print(f"\nsaved to {out / 'budget.csv'} and {out / 'budget.md'}")
    charts = out / "charts"
    charts.mkdir(parents=True, exist_ok=True)
    chart(points, time_limit(benchmark.read_json(paths[0])), charts)


if __name__ == "__main__":
    main()
