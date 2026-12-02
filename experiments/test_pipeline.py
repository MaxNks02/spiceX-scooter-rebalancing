import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from experiments.solve import solve_case

CASES = ROOT / "benchmarks" / "cases"
REFERENCE = ROOT / "benchmarks" / "reference"


class PipelineTest(unittest.TestCase):
    def test_reference_answers(self):
        for ref in sorted(REFERENCE.glob("*.json")):
            with self.subTest(ref.stem):
                data = benchmark.read_json(ref)
                case = benchmark.read_json(CASES / ref.name)
                result = benchmark.evaluate(case, data["solution"])
                for key, value in data["expected"].items():
                    self.assertAlmostEqual(result[key], value, places=6)

    def test_one_case_of_each_level(self):
        for level in ["easy", "medium", "hard"]:
            path = sorted(CASES.glob(level + "_*.json"))[0]
            case = benchmark.read_json(path)
            for method in ["greedy", "construct"]:
                with self.subTest(case=path.stem, method=method):
                    result = benchmark.evaluate(case, solve_case(case, method))
                    self.assertTrue(result["complete"])
                    self.assertEqual(result["unmet_target"], 0)


if __name__ == "__main__":
    unittest.main()
