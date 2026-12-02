import random
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from navigator.graph import Graph
from optimizer.optimize import plan, time_limit
from experiments import budget
from experiments.stats import bootstrap, sign_test
from experiments.stress import closures, connected

CASES = ROOT / "benchmarks" / "cases"


def square(events=()):
    nodes = ["A", "B", "C", "D", "E"]
    pairs = [("A", "B"), ("B", "C"), ("C", "D"), ("D", "A"), ("D", "E")]
    edges = [{"id": f"{a}_{b}", "from": a, "to": b} for x, y in pairs for a, b in ((x, y), (y, x))]
    return {"nodes": [{"id": n} for n in nodes], "edges": edges, "events": list(events)}


class ExtraTest(unittest.TestCase):
    def test_bootstrap_is_fixed_by_seed(self):
        values = [1.0, 2.5, -0.5, 4.0, 3.0, 0.0, 2.0]
        first = bootstrap(values, seed=7, count=2000)
        self.assertEqual(first, bootstrap(values, seed=7, count=2000))
        mean, low, high = first
        self.assertAlmostEqual(mean, sum(values) / len(values))
        self.assertLess(low, mean)
        self.assertLess(mean, high)

    def test_sign_test(self):
        self.assertAlmostEqual(sign_test(9, 1), 22 / 1024)
        self.assertAlmostEqual(sign_test(1, 9), 22 / 1024)
        self.assertAlmostEqual(sign_test(10, 0), 2 / 1024)
        self.assertEqual(sign_test(5, 5), 1.0)
        self.assertEqual(sign_test(0, 0), 1.0)

    def test_closures_never_cut_the_map(self):
        for seed in range(5):
            events = closures(square(), 10.0, 5, random.Random(seed))
            self.assertEqual(len(events), 1)
            self.assertNotIn("D_E", events[0]["edge_ids"])
        self.assertEqual(closures(square([{"at_minute": 1, "edge_ids": ["A_B", "B_A"]}]), 10.0, 5, random.Random(0)), [])

    def test_closures_on_a_hard_case(self):
        case = benchmark.read_json(CASES / "hard_night_s11.json")
        known = {e for event in case["events"] for e in event["edge_ids"]}
        graph = Graph(case)
        for seed in range(3):
            events = closures(case, 60.0, 6, random.Random(seed))
            ids = [e for event in events for e in event["edge_ids"]]
            self.assertEqual(len(events), 6)
            self.assertEqual(len(ids), len(set(ids)))
            self.assertTrue(known.isdisjoint(ids))
            self.assertTrue(connected(case, known | set(ids)))
            self.assertTrue(all(0 < event["at_minute"] <= 36.0 for event in events))
            closed = frozenset(known | set(ids))
            for truck in case["trucks"]:
                for station in case["stations"]:
                    self.assertIsNotNone(graph.astar(truck["start_node_id"], station["node_id"], closed))
            benchmark.validate_case(dict(case, events=case["events"] + events))

    def test_budget_scales_the_time_limit(self):
        case = benchmark.read_json(sorted(CASES.glob("easy_*.json"))[0])
        with mock.patch.object(budget, "plan", wraps=plan) as spy:
            budget.solve(case, "hc", 0, 0.25)
        self.assertAlmostEqual(spy.call_args.kwargs["limit"], 0.25 * time_limit(case))
        start = time.perf_counter()
        solution = budget.solve(case, "hc", 0, 2.0)
        self.assertGreaterEqual(time.perf_counter() - start, 2.0 * time_limit(case))
        self.assertTrue(benchmark.evaluate(case, solution)["complete"])


if __name__ == "__main__":
    unittest.main()
