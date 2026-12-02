# Optimizer — To Chi Nian Khong

Owner: **To Chi Nian Khong**. Formats: [../CONTRACTS.md](../CONTRACTS.md).

| File | What |
|---|---|
| `optimize.py` | `plan()` (methods `construct`, `hc`, `sa`, `ga`, `tabu`), representation, `feasible()`, cost J |
| `construct.py` | construction: multi-zone trips, the van with the smallest time goes next |
| `moves.py` | neighbours: relocate, swap, 2-opt, move a trip, split, merge |
| `search.py` | hill climbing and simulated annealing, `on_progress` on every new best |
| `ga.py` | genetic algorithm: crossover per van + repair, mutation = the same moves |
| `tabu.py` | tabu search: best of a candidate list of random neighbours, even if worse; tabu list of route arcs |
| `test_optimize.py` | feasibility of every method on one case per level, J(sa), J(tabu) ≤ J(construct), `on_progress`, same seed → same result |
| `fleet.py` | `python optimizer/fleet.py`: the same cases with the first 2–5 vans → median km and makespan |

Cost: J = total km + λ · makespan with λ = 0.05 km per minute. A typical makespan of 15–60 min adds only 0.7–3 km, so km decides first and makespan breaks ties between plans with almost the same km (it spreads trips over the vans).

Tabu search: every iteration draws a candidate list of 20 feasible random neighbours and moves to the best one that is not tabu; the arcs (stop → next stop) a move adds are tabu to remove for a random tenure of 5–10 iterations; aspiration: a tabu move is allowed when it gives a new best; after 300 iterations without a new best it restarts from the best plan with an empty tabu list.

Time limits: easy 0.2 s, medium 1 s, hard 2 s (`plan(..., limit=seconds)` overrides it, `iters=N` stops after N iterations so tests repeat exactly).

Branch `optimizer`, pull request into `main`.
