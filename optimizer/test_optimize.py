import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import optimizer
import benchmark
from navigator.graph import Graph
from optimizer.construct import construct
from optimizer.optimize import LAM, Problem, cost, feasible, plan, solve

CASES = ROOT / "benchmarks" / "cases"
LEVELS = ["easy", "medium", "hard"]
METHODS = ["construct", "hc", "sa", "ga", "tabu"]
LIMIT = 0.05


class OptimizeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = {}
        for level in LEVELS:
            case = benchmark.read_json(sorted(CASES.glob(level + "_*.json"))[0])
            graph = Graph(case)
            cls.cases[level] = (case, graph, Problem(case, graph))

    def test_all_methods_feasible(self):
        for level, (case, graph, p) in self.cases.items():
            for method in METHODS:
                with self.subTest(level=level, method=method):
                    self.assertTrue(feasible(p, solve(p, method, random.Random(0), LIMIT)))
                    solution = plan(case, graph, method, limit=LIMIT)
                    for route in solution["routes"]:
                        self.assertTrue(route["stops"])
                        for stop in route["stops"]:
                            self.assertLessEqual(set(stop), {"station_id", "pickup", "drop"})
                    result = benchmark.evaluate(case, solution)
                    self.assertTrue(result["complete"])
                    self.assertEqual(result["unmet_target"], 0)

    def test_feasible_rejects_bad_plans(self):
        case, graph, p = self.cases["easy"]
        good = construct(p)
        self.assertTrue(feasible(p, good))
        reversed_route = [route[::-1] for route in good]
        missing_stop = [route[:-1] if v == 0 else route for v, route in enumerate(good)]
        s, q = good[0][0]
        not_integer = [[(s, float(q))] + route[1:] if v == 0 else route for v, route in enumerate(good)]
        too_much = [[(s, q + 10)] + route[1:] if v == 0 else route for v, route in enumerate(good)]
        for bad in [reversed_route, missing_stop, not_integer, too_much, good[:-1]]:
            self.assertFalse(feasible(p, bad))

    def test_not_worse_than_construct(self):
        for level, (case, graph, p) in self.cases.items():
            for method in ["sa", "tabu"]:
                with self.subTest(level=level, method=method):
                    start = cost(p, construct(p))[0]
                    best = cost(p, solve(p, method, random.Random(0), LIMIT))[0]
                    self.assertLessEqual(best, start + 1e-9)

    def test_on_progress_called(self):
        case, graph, p = self.cases["medium"]
        for method in ["sa", "tabu"]:
            with self.subTest(method=method):
                calls = []
                solution = plan(case, graph, method, on_progress=lambda *args: calls.append(args), limit=LIMIT)
                self.assertGreater(len(calls), 1)
                self.assertEqual(calls[0][0], 0)
                self.assertEqual(calls[-1][3], solution["routes"])
                scores = [km + LAM * makespan for it, km, makespan, routes in calls]
                self.assertTrue(all(a > b for a, b in zip(scores, scores[1:])))
                self.assertTrue(all(a < b for a, b in zip([c[0] for c in calls], [c[0] for c in calls[1:]])))

    def test_same_seed_same_result(self):
        case, graph, p = self.cases["medium"]
        for method, iters in [("hc", 2000), ("sa", 2000), ("ga", 10), ("tabu", 200)]:
            with self.subTest(method=method):
                one = plan(case, graph, method, seed=7, limit=30, iters=iters)
                two = plan(case, graph, method, seed=7, limit=30, iters=iters)
                self.assertEqual(one, two)


if __name__ == "__main__":
    unittest.main()
