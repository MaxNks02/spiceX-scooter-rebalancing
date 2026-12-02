import argparse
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
from optimizer.optimize import plan
from experiments.budget import merge
from experiments.charts import LEVELS

OUT = ROOT / "experiments" / "out"
FIELDS = ["case_id", "difficulty", "period", "complete_ids", "complete_auto", "km_ids", "km_auto",
          "makespan_ids", "makespan_auto", "replans", "reroutes_auto", "same_roads", "error"]
TOL = 0.01


def strip(solution):
    return {"routes": [{"truck_id": r["truck_id"],
                        "stops": [{k: v for k, v in s.items() if k != "edge_ids"} for s in r["stops"]]}
                       for r in solution["routes"]]}


def driven(result):
    return {r["truck_id"]: r["edge_ids"] for r in result["routes"]}


def run_one(job):
    path, seed = job
    case = benchmark.read_json(Path(path))
    row = {"case_id": case["id"], "difficulty": case["difficulty"], "period": case["period"]}
    try:
        graph = Graph(case)
        solution, replans = simulate(case, plan(case, graph, method="sa", seed=seed), graph)
        ours = benchmark.evaluate(case, solution)
        auto = benchmark.evaluate(case, strip(solution))
    except ValueError as error:
        row["error"] = str(error)
        return row
    row.update({"complete_ids": ours["complete"], "complete_auto": auto["complete"],
                "km_ids": ours["distance_km"], "km_auto": auto["distance_km"],
                "makespan_ids": ours["makespan_minutes"], "makespan_auto": auto["makespan_minutes"],
                "replans": len(replans), "reroutes_auto": auto["reroute_count"],
                "same_roads": driven(ours) == driven(auto)})
    return row


def numbers(row):
    return (float(row["km_auto"]) - float(row["km_ids"]),
            float(row["makespan_auto"]) - float(row["makespan_ids"]))


def table(rows):
    lines = ["| level | cases | both complete | equal km (0.01) | equal makespan (0.01) | same roads | "
             "with re-plans | mean dkm | max abs dkm | mean dmakespan, min | max abs dmakespan, min |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for level in LEVELS + ["all"]:
        group = [r for r in rows if level in ("all", r["difficulty"])]
        good = [r for r in group if r["complete_ids"] == "True" and r["complete_auto"] == "True"]
        if not good:
            continue
        diffs = [numbers(r) for r in good]
        n = len(good)
        lines.append(f"| {level} | {len(group)} | {n} | "
                     f"{sum(1 for d in diffs if abs(d[0]) <= TOL) / n:.1%} | "
                     f"{sum(1 for d in diffs if abs(d[1]) <= TOL) / n:.1%} | "
                     f"{sum(1 for r in good if r['same_roads'] == 'True') / n:.1%} | "
                     f"{sum(1 for r in good if int(r['replans'])) / n:.1%} | "
                     f"{statistics.mean(d[0] for d in diffs):+.3f} | {max(abs(d[0]) for d in diffs):.3f} | "
                     f"{statistics.mean(d[1] for d in diffs):+.3f} | {max(abs(d[1]) for d in diffs):.3f} |")
    return lines


def differ(rows, count):
    found = [r for r in rows if r["complete_ids"] == "True" and r["complete_auto"] == "True"
             and (abs(numbers(r)[0]) > TOL or abs(numbers(r)[1]) > TOL)]
    found.sort(key=lambda r: -abs(numbers(r)[0]) - abs(numbers(r)[1]))
    lines = ["| case | km ours | km evaluator | makespan ours | makespan evaluator | our re-plans | evaluator reroutes |",
             "|---|---:|---:|---:|---:|---:|---:|"]
    for r in found[:count]:
        lines.append(f"| {r['case_id']} | {float(r['km_ids']):.2f} | {float(r['km_auto']):.2f} | "
                     f"{float(r['makespan_ids']):.2f} | {float(r['makespan_auto']):.2f} | "
                     f"{r['replans']} | {r['reroutes_auto']} |")
    return len(found), lines


def main():
    parser = argparse.ArgumentParser(description="Our paths (edge_ids) vs the evaluator's router on the same sa stop plan")
    parser.add_argument("--only", nargs="+", default=LEVELS, choices=LEVELS)
    parser.add_argument("--sample", type=int, default=0, help="cases per level (0 = all)")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--jobs", type=int, default=None, help="processes (default: all cores)")
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args()

    if args.sample:
        paths = [p for level in args.only for p in sample(level, args.sample)]
    else:
        paths = [p for level in args.only for p in sorted((ROOT / "benchmarks" / "cases").glob(level + "_*.json"))]
    jobs = [(str(p), args.seed) for p in paths]
    print(f"{len(jobs)} cases, pool of {args.jobs or os.cpu_count()} processes")
    start = time.perf_counter()
    with Pool(args.jobs) as pool:
        rows = list(pool.imap_unordered(run_one, jobs, chunksize=4))
    print(f"done in {time.perf_counter() - start:.1f} s")

    out = Path(args.out)
    rows = merge(out / "modes.csv", rows, FIELDS, lambda r: r["case_id"])
    rows.sort(key=lambda r: r["case_id"])
    errors = [r for r in rows if r["error"]]
    count, lines = differ(rows, 10)
    text = "\n".join([
        "# Does our A* match the evaluator's router?",
        "",
        f"The same sa stop plan (seed {args.seed}) evaluated twice: (a) with our `edge_ids` from simulate, "
        "(b) with `edge_ids` removed so the evaluator routes itself. d = (b) - (a).",
        "",
        *table(rows),
        "",
        f"Cases that differ by more than {TOL} km or min: {count}. Errors: {len(errors)}.",
        "",
        *(lines if count else []),
    ])
    (out / "modes.md").write_text(text + "\n", encoding="utf-8")
    print(text)
    for r in errors[:5]:
        print("  ERROR", r["case_id"], r["error"])
    print(f"\nsaved to {out / 'modes.csv'} and {out / 'modes.md'}")


if __name__ == "__main__":
    main()
