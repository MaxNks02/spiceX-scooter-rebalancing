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


class Shortest(Graph):
    def cost(self, edge):
        return edge["distance_km"], self.minutes(edge)

    def astar(self, src, dst, closed=frozenset()):
        p = self.ucs(src, dst, closed)
        if p is None:
            return None
        return p._replace(minutes=p.km, km=p.minutes)


def run(path):
    case = benchmark.read_json(path)
    stops = plan(case, Graph(case), method="construct")
    row = []
    for kind in (Graph, Shortest):
        solution, found = simulate(case, stops, kind(case))
        try:
            r = benchmark.evaluate(case, solution)
            row.append((r["complete"], r["distance_km"], r["makespan_minutes"]))
        except ValueError:
            row.append(None)
    return row


def main():
    hard = sorted(CASES.glob("hard_*.json"))
    with Pool() as pool:
        rows = pool.map(run, hard)
    both = [r for r in rows if r[0] and r[1]]
    print(f"Fastest vs shortest paths: {len(hard)} hard cases, same construct plan")
    print(f"totals over the {len(both)} cases accepted with both")
    print(f"{'paths':<10}{'accepted':>10}{'complete':>10}{'total km':>12}{'avg km':>10}"
          f"{'total makespan':>16}{'avg makespan':>14}")
    for i, name in enumerate(["fastest", "shortest"]):
        accepted = sum(1 for r in rows if r[i])
        complete = sum(1 for r in rows if r[i] and r[i][0])
        km = sum(r[i][1] for r in both)
        span = sum(r[i][2] for r in both)
        print(f"{name:<10}{accepted:>10}{complete:>10}{km:>12.1f}{km / len(both):>10.2f}"
              f"{span:>16.1f}{span / len(both):>14.2f}")


if __name__ == "__main__":
    main()
