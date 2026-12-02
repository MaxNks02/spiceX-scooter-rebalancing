# spiceX — smart rebalancing and routing of shared scooters

Intro to AI hackathon, Innopolis University, Fall 2026.

Vans (capacity 10, start empty) move scooters between the zones of a city graph so that every zone reaches its target before the next time slot. Traffic changes the travel times, and roads can be closed while the vans drive.

Formats between the parts: [CONTRACTS.md](CONTRACTS.md).

## Team

| Member | Role | Folder |
|---|---|---|
| Grigorii Altukhov | navigator | `navigator/` — city graph, A* / UCS, re-planning when a road closes |
| To Chi Nian Khong | optimizer | `optimizer/` — which van goes where and how many scooters |
| Maman Torebaev | experiments | `experiments/` — pipeline, route sheets, runs, results, presentation |
| Alexandra Pokhvalova | demo | `demo/` — live visualisation (deck.gl) and its server |

## Quick start

Python 3.10+, no packages needed for the solver.

```
python experiments/solve.py benchmarks/cases/easy_daytime_s11.json --method construct --sheet
python -m unittest discover -v
python experiments/run_all.py --methods greedy construct
python experiments/summary.py
```

`benchmarks/` is the shared benchmark v2, made by another team and used by all teams (see `benchmarks/README.md`).
