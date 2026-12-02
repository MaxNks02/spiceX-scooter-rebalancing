# Contracts between the parts

Change anything here only after agreeing in the team chat, and update this file in the same merge request.

## 1. Input: a benchmark case

`benchmarks/cases/*.json` (format of the shared benchmark, we never change it):

| Field | Meaning |
|---|---|
| `nodes` | `{id, x_km, y_km}` |
| `edges` | directed roads `{id, from, to, distance_km, travel_minutes: {morning, daytime, evening, night}}`; the two directions have different ids |
| `stations` | zones `{id, node_id, kind, available, target}`; sum of targets = sum of available |
| `trucks` | vans `{id, start_node_id, capacity: 10, initial_load: 0}` |
| `events` | closures `{at_minute, edge_ids: [both directions]}` |
| `period` | which column of `travel_minutes` is used for the whole run |
| `deadline_minutes` | all vans must finish before this |

## 2. Output: a solution

```json
{"routes": [
  {"truck_id": "v0", "stops": [
    {"station_id": "s003", "pickup": 6, "edge_ids": ["n005_n003"]},
    {"station_id": "s001", "drop": 6, "edge_ids": ["n003_n002", "n002_n001"]}
  ]}
]}
```

- One entry per van that moves, stops in order. At a stop the van first drops, then picks up.
- `edge_ids` = the path from where the van was to this stop; `[]` if it is already there.
- Without `edge_ids` the evaluator picks the paths itself ("auto" mode). **Our final runs must have `edge_ids` on every stop** (rules of the shared benchmark).
- Load after every stop is between 0 and 10, the van ends empty, every zone ends exactly at its target.

## 3. Python interfaces

```python
# navigator/graph.py  (Grigorii)
Path = namedtuple("Path", "edge_ids minutes km expanded")   # expanded = nodes in the order they were expanded
class Graph:
    def __init__(self, case): ...
    def astar(self, src, dst, closed=frozenset()) -> Path | None
    def ucs(self, src, dst, closed=frozenset()) -> Path | None     # Dijkstra, for comparison
    def matrix(self, node_ids) -> dict   # {(u, v): (minutes, km)} of the fastest path

# optimizer/optimize.py  (To Chi Nian)
def plan(case, graph, method="sa", seed=0, on_progress=None) -> dict
    # solution of section 2 WITHOUT edge_ids; method: construct / hc / sa / tabu / ga
    # on_progress(iteration, km, makespan, routes) is called on every improvement

# navigator/simulate.py  (Grigorii)
def simulate(case, plan, graph) -> (solution, replans)
    # solution WITH edge_ids; a closure is known only from its at_minute
    # replans: [{"truck_id", "at_minute", "node_id", "closed_edge_ids", "old_edge_ids", "new_edge_ids"}]

# experiments/solve.py  (Maman)
def solve_case(case, method="sa", seed=0) -> dict   # the solution
```

Path cost = minutes of `case["period"]`, ties broken by km (same rule as the evaluator).

## 4. Timeline for the demo

The output of the evaluator (`python experiments/solve.py <case> --metrics out.json`; `--sheet` prints it as a route sheet):

| Field | Meaning |
|---|---|
| `distance_km`, `makespan_minutes`, `complete`, `unmet_target`, `reroute_count` | totals |
| `routes[].traversals[]` | `{edge_id, depart_minute, arrive_minute}` — where each van is at any time |
| `routes[].visits[]` | `{station_id, at_minute, pickup, drop, load_after}` |
| `routes[].reroutes[]` | re-planning done by the evaluator in auto mode |
| `final_stock` | scooters per zone at the end |

## 5. Demo server API (Alexandra)

| Request | Answer |
|---|---|
| `GET /cases` | case ids grouped by level |
| `GET /case/{id}` | the case json |
| `POST /solve {case_id, method}` | timeline (section 4); method: greedy / construct / hc / sa / tabu / ga |
| `POST /block {case_id, method, edge_id or edge_ids, at_minute, closures}` | adds closures of both directions at that minute (`closures` = earlier ones), solves again, returns the new timeline; 409 when a road has no detour |
| `POST /optimize {case_id, method}` | snapshots `{iteration, km, makespan, routes}` from To Chi Nian's `on_progress` |
| `GET /astar?case_id=&src=&dst=&closed=` | A* and Dijkstra paths with expanded nodes in order |
| `GET /astar_stats?case_id=` | average expanded nodes of A* and Dijkstra over all zone pairs |
| `GET /summary` | per level and method numbers from `experiments/out/runs.csv` |

## 6. How results are compared (shared rules, `benchmarks/uniform_rules_for_everyone.txt`)

- One evaluator version, the same 1000 cases, the same deadlines.
- First `complete` (no deficit, all stops done, capacity kept, vans empty). Then the metrics.
- Both metrics are shown: `distance_km` and `makespan_minutes`. Our order: km first, makespan second.
- greedy is a baseline: beating it is an improvement, not a proof of optimality.
