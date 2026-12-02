import copy
import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import navigator
import benchmark
from navigator.graph import Graph
from navigator.simulate import simulate

CASES = ROOT / "benchmarks" / "cases"
REFERENCE = ROOT / "benchmarks" / "reference"
LEVELS = ["easy", "medium", "hard"]


def load_sample(per_level, seed):
    rng = random.Random(seed)
    cases = []
    for level in LEVELS:
        paths = sorted(CASES.glob(level + "_*.json"))
        cases += [benchmark.read_json(p) for p in rng.sample(paths, per_level)]
    return cases


def random_pairs(cases, count, seed):
    rng = random.Random(seed)
    graphs = [(case, Graph(case), benchmark.RoadGraph(case)) for case in cases]
    pairs = []
    for i in range(count):
        case, graph, road = graphs[i % len(graphs)]
        ids = [n["id"] for n in case["nodes"]]
        closed = frozenset()
        if i % 2:
            closed = frozenset(e for ev in case["events"] for e in ev["edge_ids"])
        pairs.append((graph, road, rng.choice(ids), rng.choice(ids), closed))
    return pairs


def has_paths(solution):
    return all("edge_ids" in stop for route in solution["routes"] for stop in route["stops"])


def early(route, minute):
    return [x for x in route["traversals"] if x["depart_minute"] < minute - 1e-9]


class GraphTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pairs = random_pairs(load_sample(10, 0), 1000, 1)

    def test_ucs_equals_evaluator(self):
        for graph, road, src, dst, closed in self.pairs:
            mine = graph.ucs(src, dst, closed)
            theirs = road.path(src, dst, closed)
            self.assertEqual(mine is None, theirs is None)
            if mine is not None:
                self.assertAlmostEqual(mine.minutes, theirs[1], places=9)
                self.assertEqual(tuple(mine.edge_ids), theirs[0])

    def test_astar_equals_ucs(self):
        for graph, road, src, dst, closed in self.pairs:
            a = graph.astar(src, dst, closed)
            u = graph.ucs(src, dst, closed)
            self.assertAlmostEqual(a.minutes, u.minutes, places=9)
            self.assertAlmostEqual(a.km, u.km, places=9)
            self.assertLessEqual(len(a.expanded), len(u.expanded))
            self.assertEqual(a.expanded[0], src)
            self.assertEqual(a.expanded[-1], dst)

    def test_heuristic_admissible(self):
        for graph, road, src, dst, closed in self.pairs:
            self.assertLessEqual(graph.h(src, dst), graph.ucs(src, dst).minutes + 1e-9)

    def test_same_node(self):
        graph = self.pairs[0][0]
        self.assertEqual(graph.astar("n000", "n000"), ([], 0, 0, ["n000"]))
        self.assertEqual(graph.ucs("n000", "n000"), ([], 0, 0, ["n000"]))

    def test_no_coordinates_means_ucs(self):
        case = benchmark.read_json(CASES / "edge_closure_detour.json")
        graph = Graph(case)
        self.assertEqual(graph.h("A", "D"), 0)
        self.assertEqual(graph.astar("A", "D"), graph.ucs("A", "D"))

    def test_matrix(self):
        case = benchmark.read_json(sorted(CASES.glob("hard_*.json"))[0])
        graph = Graph(case)
        ids = [s["node_id"] for s in case["stations"]][:6]
        table = graph.matrix(ids)
        self.assertEqual(len(table), 36)
        for (u, v), (minutes, km) in table.items():
            p = graph.ucs(u, v)
            self.assertAlmostEqual(minutes, p.minutes, places=9)
            self.assertAlmostEqual(km, p.km, places=9)
        self.assertEqual(graph.matrix(ids), table)
        self.assertEqual(len(graph.cache), 36)


class SimulateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = load_sample(3, 2)
        cls.plans = [benchmark.greedy(case) for case in cls.cases]

    def test_reference_cases(self):
        for ref in sorted(REFERENCE.glob("*.json")):
            with self.subTest(ref.stem):
                data = benchmark.read_json(ref)
                case = benchmark.read_json(CASES / ref.name)
                solution, replans = simulate(case, data["solution"], Graph(case))
                self.assertTrue(has_paths(solution))
                result = benchmark.evaluate(case, solution)
                for key, value in data["expected"].items():
                    if key != "reroute_count":
                        self.assertAlmostEqual(result[key], value, places=6)
                self.assertEqual(result["reroute_count"], 0)
                if not any("edge_ids" in s for r in data["solution"]["routes"] for s in r["stops"]):
                    self.assertEqual(len(replans), data["expected"]["reroute_count"])

    def test_levels_complete_with_edge_ids(self):
        for case, plan in zip(self.cases, self.plans):
            with self.subTest(case["id"]):
                solution, replans = simulate(case, plan, Graph(case))
                self.assertTrue(has_paths(solution))
                result = benchmark.evaluate(case, solution)
                self.assertTrue(result["complete"])
                self.assertEqual(result["unmet_target"], 0)

    def test_no_peeking(self):
        for case, plan in zip(self.cases, self.plans):
            with self.subTest(case["id"]):
                quiet = dict(case, events=[])
                a = benchmark.evaluate(case, simulate(case, plan, Graph(case))[0])
                b = benchmark.evaluate(quiet, simulate(quiet, plan, Graph(quiet))[0])
                first = min(ev["at_minute"] for ev in case["events"])
                for ra, rb in zip(a["routes"], b["routes"]):
                    self.assertEqual(early(ra, first), early(rb, first))

    def test_plan_not_changed_and_old_paths_ignored(self):
        case, plan = self.cases[0], copy.deepcopy(self.plans[0])
        for route in plan["routes"]:
            for stop in route["stops"]:
                stop["edge_ids"] = ["bogus"]
        before = copy.deepcopy(plan)
        solution, replans = simulate(case, plan, Graph(case))
        self.assertEqual(plan, before)
        self.assertTrue(benchmark.evaluate(case, solution)["complete"])

    def test_replan_fields(self):
        case = benchmark.read_json(CASES / "edge_closure_detour.json")
        data = benchmark.read_json(REFERENCE / "edge_closure_detour.json")
        solution, replans = simulate(case, data["solution"], Graph(case))
        self.assertEqual(replans, [{"truck_id": "v0", "at_minute": 2, "node_id": "X",
                                    "closed_edge_ids": ["X_D"], "old_edge_ids": ["X_D"],
                                    "new_edge_ids": ["X_C", "C_D"]}])


if __name__ == "__main__":
    unittest.main()
