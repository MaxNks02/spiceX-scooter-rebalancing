# Demo — Alexandra Pokhvalova

Owner: **Alexandra Pokhvalova**. Formats: [../CONTRACTS.md](../CONTRACTS.md).

| Path | What |
|---|---|
| `server.py` | FastAPI server (to create) — calls `experiments.solve.solve_case` |
| `web/` | the page: `index.html`, JS, CSS (to create) |
| `web/vendor/` | deck.gl, GSAP, ECharts saved offline |
| `web/data/` | generated timelines, not in git |

Branch `demo`, pull request into `main`.

A timeline to animate (greedy works before our solver is ready):

```
python experiments/solve.py benchmarks/cases/hard_night_s11.json --method greedy --metrics demo/web/data/hard_night_s11.json
```

Run the server from the repository root: `uvicorn demo.server:app --port 8000`.
