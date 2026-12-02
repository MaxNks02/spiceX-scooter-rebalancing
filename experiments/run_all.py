import argparse
import csv
import sys
import time
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from experiments.solve import METHODS, has_paths, solve_case

FIELDS = ["case_id", "difficulty", "period", "method", "seed", "status", "mode", "complete",
          "unmet_target", "distance_km", "makespan_minutes", "vehicle_minutes",
          "reroute_count", "runtime_ms", "error"]
METRICS = ["complete", "unmet_target", "distance_km", "makespan_minutes",
           "vehicle_minutes", "reroute_count"]


def run_one(job):
    path, method, seed = job
    case = benchmark.read_json(Path(path))
    row = {"case_id": case["id"], "difficulty": case["difficulty"], "period": case["period"],
           "method": method, "seed": seed}
    start = time.perf_counter()
    try:
        solution = solve_case(case, method, seed)
        row["runtime_ms"] = round((time.perf_counter() - start) * 1000, 2)
        result = benchmark.evaluate(case, solution)
        for key in METRICS:
            row[key] = result[key]
        row["mode"] = "edge_ids" if has_paths(solution) else "auto"
        row["status"] = "ok"
    except Exception as error:
        row["runtime_ms"] = round((time.perf_counter() - start) * 1000, 2)
        row["status"] = "error"
        row["error"] = f"{type(error).__name__}: {error}"
    return row


def main():
    parser = argparse.ArgumentParser(description="Run all cases")
    parser.add_argument("--cases", default=str(ROOT / "benchmarks" / "cases"))
    parser.add_argument("--methods", nargs="+", default=["greedy", "sa"], choices=METHODS)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--only", help="easy / medium / hard")
    parser.add_argument("--limit", type=int, help="first N cases only")
    parser.add_argument("--with-edge", action="store_true", help="also the 9 small edge_* cases")
    parser.add_argument("--jobs", type=int, default=None, help="processes (default: all cores)")
    parser.add_argument("--out", default=str(ROOT / "experiments" / "out" / "runs.csv"))
    args = parser.parse_args()

    paths = sorted(Path(args.cases).glob("*.json"))
    if not args.with_edge:
        paths = [p for p in paths if not p.name.startswith("edge_")]
    if args.only:
        paths = [p for p in paths if p.name.startswith(args.only + "_")]
    if args.limit:
        paths = paths[:args.limit]
    jobs = [(str(p), m, args.seed) for p in paths for m in args.methods]
    print(f"{len(paths)} cases x {len(args.methods)} methods = {len(jobs)} runs")

    start = time.perf_counter()
    with Pool(args.jobs) as pool:
        rows = list(pool.imap_unordered(run_one, jobs, chunksize=8))
    rows.sort(key=lambda r: (r["case_id"], args.methods.index(r["method"])))

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)

    errors = sum(1 for r in rows if r["status"] != "ok")
    incomplete = sum(1 for r in rows if r["status"] == "ok" and not r["complete"])
    print(f"done in {time.perf_counter() - start:.1f} s, errors: {errors}, "
          f"not complete: {incomplete} -> {out}")
    for r in rows:
        if r["status"] != "ok":
            print("  ERROR", r["case_id"], r["method"], r["error"])
            break
    return 1 if errors or incomplete else 0


if __name__ == "__main__":
    sys.exit(main())
