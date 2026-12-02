import sys
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import navigator
import benchmark
from navigator.graph import Graph
from navigator.simulate import simulate
from optimizer.optimize import plan

CASES = ROOT / "benchmarks" / "cases"


def expansions(path):
    case = benchmark.read_json(path)
    graph = Graph(case)
    ids = sorted({s["node_id"] for s in case["stations"]})
    a = u = pairs = 0
    for src in ids:
        for dst in ids:
            if src != dst:
                a += len(graph.astar(src, dst).expanded)
                u += len(graph.ucs(src, dst).expanded)
                pairs += 1
    return a, u, pairs


def replans(path):
    case = benchmark.read_json(path)
    graph = Graph(case)
    stops = plan(case, graph, method="construct")
    solution, found = simulate(case, stops, graph)
    try:
        ok = benchmark.evaluate(case, solution)["complete"]
    except ValueError:
        ok = False
    return len(found), ok


def main():
    hard = sorted(CASES.glob("hard_*.json"))
    every = sorted(CASES.glob("*.json"))
    with Pool() as pool:
        counts = pool.map(expansions, hard)
        runs = pool.map(replans, every)
    a = sum(c[0] for c in counts)
    u = sum(c[1] for c in counts)
    pairs = sum(c[2] for c in counts)
    print(f"A* vs UCS: {len(hard)} hard cases, all {pairs} station-node pairs")
    print(f"{'search':<8}{'avg expanded':>14}")
    print(f"{'A*':<8}{a / pairs:>14.2f}")
    print(f"{'UCS':<8}{u / pairs:>14.2f}")
    print(f"{'ratio':<8}{a / u:>14.3f}")
    print()
    print(f"Re-plans, method construct: {len(every)} cases")
    print(f"{'total re-plans':<24}{sum(r[0] for r in runs):>8}")
    print(f"{'cases with re-plans':<24}{sum(1 for r in runs if r[0]):>8}")
    print(f"{'complete':<24}{sum(1 for r in runs if r[1]):>8}")


if __name__ == "__main__":
    main()
