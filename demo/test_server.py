import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest import mock

READY = all(importlib.util.find_spec(name) for name in ("fastapi", "httpx"))
CASE = "hard_night_s11"


@unittest.skipUnless(READY, "fastapi and httpx are not installed")
class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        from demo.server import app
        cls.client = TestClient(app)
        cls.greedy = cls.client.post("/solve", json={"case_id": CASE, "method": "greedy"}).json()

    def test_cases_and_case(self):
        groups = self.client.get("/cases").json()
        self.assertIn(CASE, groups["hard"])
        self.assertEqual(len(groups["reference"]), 9)
        self.assertEqual(self.client.get("/case/" + CASE).json()["id"], CASE)
        self.assertEqual(self.client.get("/case/nope").status_code, 404)

    def test_solve(self):
        for method in ["greedy", "construct"]:
            res = self.client.post("/solve", json={"case_id": CASE, "method": method})
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.json()["complete"])
        self.assertEqual(self.client.post("/solve", json={"case_id": CASE, "method": "x"}).status_code, 422)

    def test_block_reroutes(self):
        route = self.greedy["routes"][0]
        step = next(x for x in route["traversals"] if x["depart_minute"] > 20)
        at = step["depart_minute"] - 0.2
        body = {"case_id": CASE, "method": "greedy", "edge_id": step["edge_id"], "at_minute": at}
        new = self.client.post("/block", json=body).json()
        a, b = step["edge_id"].split("_")
        closed = {step["edge_id"], b + "_" + a}
        after = [x for x in new["routes"][0]["traversals"] if x["depart_minute"] >= at]
        self.assertTrue(new["complete"])
        self.assertFalse(closed & {x["edge_id"] for x in after})
        before = [x for x in route["traversals"] if x["depart_minute"] < at]
        self.assertEqual(new["routes"][0]["traversals"][:len(before)], before)

    def test_block_without_detour(self):
        body = {"case_id": CASE, "method": "greedy", "edge_id": "n000_n001", "at_minute": 5}
        with mock.patch("demo.server.solve_case", side_effect=ValueError("no path")):
            res = self.client.post("/block", json=body)
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json(), {"error": "no detour for this road"})

    def test_block_many_roads(self):
        route = self.greedy["routes"][0]
        steps = [x for x in route["traversals"] if x["depart_minute"] > 20][:3]
        at = steps[0]["depart_minute"] - 0.2
        ids = list(dict.fromkeys(x["edge_id"] for x in steps))
        body = {"case_id": CASE, "method": "greedy", "edge_ids": ids, "at_minute": at}
        res = self.client.post("/block", json=body)
        if res.status_code == 409:
            return
        self.assertEqual(res.status_code, 200)
        closed = set()
        for edge_id in ids:
            a, b = edge_id.split("_")
            closed |= {edge_id, b + "_" + a}
        after = [x for r in res.json()["routes"] for x in r["traversals"] if x["depart_minute"] >= at]
        self.assertFalse(closed & {x["edge_id"] for x in after})
        empty = {"case_id": CASE, "method": "greedy", "at_minute": 5}
        self.assertEqual(self.client.post("/block", json=empty).status_code, 422)

    def test_astar_avoids_closed(self):
        params = {"case_id": CASE, "src": "n000", "dst": "n063"}
        first = self.client.get("/astar", params=params).json()
        shut = first["edge_ids"][0]
        a, b = shut.split("_")
        again = self.client.get("/astar", params=dict(params, closed=shut + "," + b + "_" + a)).json()
        self.assertTrue(again["edge_ids"])
        self.assertNotIn(shut, again["edge_ids"])

    def test_summary(self):
        lines = [
            "case_id,difficulty,period,method,seed,status,mode,complete,unmet_target,distance_km,makespan_minutes",
            "a,hard,night,greedy,0,ok,auto,True,0,200,90",
            "a,hard,night,sa,0,ok,edge_ids,True,0,60,40",
            "b,hard,night,greedy,0,ok,auto,True,0,220,95",
            "b,hard,night,sa,0,ok,edge_ids,False,2,80,45",
        ]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "runs.csv"
            path.write_text("".join(line + "\n" for line in lines), encoding="utf-8")
            with mock.patch("demo.server.RUNS", path):
                data = self.client.get("/summary").json()
            with mock.patch("demo.server.RUNS", Path(folder) / "missing.csv"):
                missing = self.client.get("/summary").json()
        self.assertTrue(data["available"])
        self.assertEqual(data["runs"], 4)
        self.assertEqual(data["complete"], 3)
        hard = data["levels"][0]
        self.assertEqual(hard["level"], "hard")
        self.assertEqual(hard["methods"]["greedy"]["median_km"], 210)
        self.assertEqual(hard["methods"]["sa"], {"runs": 2, "complete": 1, "median_km": 60, "saved_pct": 70.0})
        self.assertFalse(missing["available"])

    def test_astar_stats(self):
        stats = self.client.get("/astar_stats", params={"case_id": CASE}).json()
        zones = {s["node_id"] for s in self.client.get("/case/" + CASE).json()["stations"]}
        self.assertEqual(stats["pairs"], len(zones) * (len(zones) - 1))
        self.assertLessEqual(stats["astar_avg"], stats["ucs_avg"])
        if stats["astar_avg"]:
            self.assertGreaterEqual(stats["ratio"], 1)
        self.assertEqual(self.client.get("/astar_stats", params={"case_id": "nope"}).status_code, 404)

    def test_tabu_passes_through(self):
        solution = {"routes": []}
        with mock.patch("demo.server.solve_case", return_value=solution) as solver:
            with mock.patch("demo.server.benchmark.evaluate", return_value={"complete": True}):
                res = self.client.post("/solve", json={"case_id": CASE, "method": "tabu"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(solver.call_args[0][1], "tabu")

    def test_optimize_and_astar(self):
        snaps = self.client.post("/optimize", json={"case_id": CASE}).json()
        self.assertGreaterEqual(len(snaps), 1)
        self.assertIn("km", snaps[-1])
        self.assertTrue(snaps[-1]["paths"])
        found = self.client.get("/astar", params={"case_id": CASE, "src": "n000", "dst": "n063"}).json()
        self.assertIn("astar", found)
        self.assertIn("ucs", found)
        self.assertTrue(found["edge_ids"])

    def test_static(self):
        page = self.client.get("/")
        self.assertEqual(page.status_code, 200)
        self.assertIn("deck.min.js", page.text)
        for name in ["map.js", "ui.js", "player.js", "block.js", "race.js", "extras.js"]:
            self.assertIn('src="' + name + '"', page.text)
        for name in ["map.js", "ui.js", "player.js", "block.js", "race.js", "extras.js", "style.css"]:
            self.assertEqual(self.client.get("/" + name).status_code, 200)

    def test_fonts_are_local(self):
        css = self.client.get("/style.css").text
        self.assertNotIn("http", css)
        for weight in ["400", "600", "700"]:
            path = "vendor/fonts/inter-latin-" + weight + "-normal.woff2"
            self.assertIn(path, css)
            res = self.client.get("/" + path)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.content[:4], b"wOF2")


if __name__ == "__main__":
    unittest.main()
