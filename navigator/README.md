# Navigator — Grigorii Altukhov

Owner: **Grigorii Altukhov**. Formats: [../CONTRACTS.md](../CONTRACTS.md).

| File | What |
|---|---|
| `graph.py` | `Graph`, `ucs()`, `astar()`, `matrix()`; cost = (minutes of the period, km), h = c · straight-line distance |
| `simulate.py` | `simulate()` — drives the plan in time, our own paths, re-planning when a closure becomes known |
| `test_graph.py` | UCS = evaluator, A* = UCS with fewer expansions, admissible h, reference cases, edge_ids mode |
| `stats.py` | `python navigator/stats.py` — A* vs UCS expansions on hard cases, re-plans over all cases |
| `shortest.py` | `python navigator/shortest.py` — fastest vs shortest paths on hard cases (EXTRA) |

Branch `navigator`, pull request into `main`.
