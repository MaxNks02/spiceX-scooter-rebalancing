import argparse
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from experiments.solve import solve_case

LEVELS = ["easy", "medium", "hard"]
VANS = [2, 3, 4, 5]


def sample(level, count):
    paths = sorted((ROOT / "benchmarks" / "cases").glob(level + "_*.json"))
    step = max(1, len(paths) // count)
    return paths[::step][:count]


def with_vans(case, n):
    small = dict(case)
    small["trucks"] = case["trucks"][:n]
    return small


def row(level, n, cases, method):
    km = []
    span = []
    for case in cases:
        small = with_vans(case, n)
        result = benchmark.evaluate(small, solve_case(small, method))
        if result["complete"]:
            km.append(result["distance_km"])
            span.append(result["makespan_minutes"])
    if not km:
        return f"| {level} | {n} | {len(cases)} | 0 | - | - |"
    return (f"| {level} | {n} | {len(cases)} | {len(km)} | "
            f"{statistics.median(km):.1f} | {statistics.median(span):.1f} |")


def main():
    parser = argparse.ArgumentParser(description="Fleet size: the same cases with the first 2-5 vans")
    parser.add_argument("--sample", type=int, default=8, help="cases per level")
    parser.add_argument("--method", default="sa")
    args = parser.parse_args()
    print(f"method {args.method}, {args.sample} cases per level")
    print("| level | vans | cases | complete | median km | median makespan, min |")
    print("|---|---:|---:|---:|---:|---:|")
    for level in LEVELS:
        cases = [benchmark.read_json(path) for path in sample(level, args.sample)]
        most = min(len(case["trucks"]) for case in cases)
        for n in VANS:
            if n <= most:
                print(row(level, n, cases, args.method), flush=True)


if __name__ == "__main__":
    main()
