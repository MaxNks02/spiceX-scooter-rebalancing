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

## Results

We ran all 991 cases (331 easy, 330 medium, 330 hard) with 5 methods, 4955 runs in total, and every solution was complete. Our methods send their own paths (`edge_ids`), greedy is the baseline from `benchmark.py`.

Median km per case:

| level | greedy | construct | hc | sa | tabu | sa vs greedy |
|---|---:|---:|---:|---:|---:|---:|
| easy | 17.9 | 15.1 | 10.2 | 8.4 | 10.7 | 51 % fewer km |
| medium | 70.7 | 38.1 | 29.6 | 24.7 | 28.9 | 65 % fewer km |
| hard | 214.1 | 91.6 | 73.6 | 63.2 | 69.0 | 70 % fewer km |

"sa vs greedy" is the mean change per case, the same number `experiments/summary.py` prints. Tabu was better than hill climbing on medium and hard, but not on easy, and SA was the best everywhere.

To get the numbers and charts again:

```
python experiments/run_all.py --methods greedy construct hc sa tabu
python experiments/summary.py
python experiments/charts.py
```
