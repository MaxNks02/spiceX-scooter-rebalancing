# Experiments & presentation — Maman Torebaev

Owner: **Maman Torebaev**. Formats: [../CONTRACTS.md](../CONTRACTS.md).

| File | What |
|---|---|
| `solve.py` | one case: plan → paths → evaluator; `--sheet` prints the allocation plan and route sheets |
| `route_sheet.py` | the route sheet text (expected results 1–4 of the brief) |
| `run_all.py` | all cases × methods → `out/runs.csv` |
| `summary.py` | results table for the slides |
| `test_pipeline.py` | reference answers + one case per level |
| `stats.py` | is SA really better, or luck? bootstrap CI of the gain vs greedy, sign tests sa / tabu / hc (from `out/runs.csv`) → `out/stats.md`, chart 6 |
| `budget.py` | time limit × 0.1–4 for hc / sa / tabu on 30 hard cases → `out/budget.md`, chart 7 |
| `stress.py` | 0–6 extra random road closures on 30 hard cases, sa plan + re-plans → `out/stress.md`, chart 8 |
| `modes.py` | the same sa plan with our `edge_ids` vs the evaluator's own router → `out/modes.md` |
| `test_extra.py` | bootstrap, sign test, closure generator, time budget helper |
| `out/` | generated, not in git |