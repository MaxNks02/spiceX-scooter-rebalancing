import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from navigator.graph import Graph
from navigator.simulate import simulate
from optimizer.optimize import plan
from experiments.route_sheet import route_sheet

METHODS = ["greedy", "construct", "hc", "sa", "tabu", "ga"]


def solve_case(case, method="sa", seed=0):
    if method == "greedy":
        return benchmark.greedy(case)
    graph = Graph(case)
    stops = plan(case, graph, method=method, seed=seed)
    solution, replans = simulate(case, stops, graph)
    return solution


def has_paths(solution):
    stops = [stop for route in solution["routes"] for stop in route["stops"]]
    return len(stops) > 0 and all("edge_ids" in stop for stop in stops)


def main():
    parser = argparse.ArgumentParser(description="Solve one case")
    parser.add_argument("case")
    parser.add_argument("--method", default="sa", choices=METHODS)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--out", help="save the solution here")
    parser.add_argument("--metrics", help="save the evaluator output here (timeline for the demo)")
    parser.add_argument("--sheet", action="store_true", help="print the allocation plan and route sheets")
    args = parser.parse_args()

    case = benchmark.read_json(Path(args.case))
    solution = solve_case(case, args.method, args.seed)
    result = benchmark.evaluate(case, solution)

    if args.out:
        benchmark.write_json(Path(args.out), solution)
    if args.metrics:
        benchmark.write_json(Path(args.metrics), result)

    mode = "edge_ids" if has_paths(solution) else "auto (evaluator chose the paths)"
    print(f"{case['id']}  method={args.method}  mode={mode}")
    if args.sheet:
        print()
        print(route_sheet(case, result))
    else:
        print(f"complete={result['complete']}  unmet={result['unmet_target']}  "
              f"km={result['distance_km']:.2f}  makespan={result['makespan_minutes']:.2f} min  "
              f"reroutes={result['reroute_count']}")


if __name__ == "__main__":
    main()
