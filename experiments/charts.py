import argparse
import csv
import statistics
import sys
from multiprocessing import Pool
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
import benchmark
from navigator.graph import Graph
from navigator.stats import expansions
from optimizer.fleet import sample, with_vans
from optimizer.optimize import plan
from experiments.solve import solve_case

LEVELS = ["easy", "medium", "hard"]
METHODS = ["greedy", "construct", "hc", "sa", "tabu"]
COLORS = {"greedy": "#999999", "construct": "#E69F00", "hc": "#56B4E9", "sa": "#009E73", "tabu": "#CC79A7"}

plt.rcParams.update({"font.size": 15, "axes.spines.top": False, "axes.spines.right": False,
                     "figure.facecolor": "white", "axes.facecolor": "white"})


def read_runs(path):
    km = {}
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            if row["status"] == "ok" and row["complete"] == "True":
                km[(row["case_id"], row["method"])] = (row["difficulty"], float(row["distance_km"]))
    return km


def save(fig, out, name):
    fig.tight_layout()
    fig.savefig(out / name, dpi=150)
    plt.close(fig)
    print(out / name)


def km_by_method(km, out):
    methods = [m for m in METHODS if any(k[1] == m for k in km)]
    fig, ax = plt.subplots(figsize=(10, 6))
    width = 0.8 / len(methods)
    for i, m in enumerate(methods):
        values = [statistics.median([v[1] for k, v in km.items() if k[1] == m and v[0] == level] or [0]) for level in LEVELS]
        bars = ax.bar([x + i * width for x in range(len(LEVELS))], values, width, label=m, color=COLORS[m])
        ax.bar_label(bars, fmt="%.0f", fontsize=12)
    ax.set_xticks([x + width * (len(methods) - 1) / 2 for x in range(len(LEVELS))], LEVELS)
    ax.set_ylabel("median km")
    ax.legend(frameon=False)
    save(fig, out, "1_km_by_method.png")


def gain_vs_greedy(km, out):
    methods = [m for m in METHODS[1:] if any(k[1] == m for k in km)]
    fig, ax = plt.subplots(figsize=(10, 6))
    width = 0.8 / len(methods)
    for i, m in enumerate(methods):
        values = []
        for level in LEVELS:
            gains = [(g[1] - km[(case, m)][1]) / g[1] * 100 for (case, method), g in km.items()
                     if method == "greedy" and g[0] == level and (case, m) in km and g[1] > 0]
            values.append(statistics.median(gains) if gains else 0)
        bars = ax.bar([x + i * width for x in range(len(LEVELS))], values, width, label=m, color=COLORS[m])
        ax.bar_label(bars, fmt="%.0f%%", fontsize=12)
    ax.set_xticks([x + width * (len(methods) - 1) / 2 for x in range(len(LEVELS))], LEVELS)
    ax.set_ylabel("fewer km than greedy, median per case")
    ax.axhline(0, color="black", linewidth=0.8)
    ax.legend(frameon=False)
    save(fig, out, "2_gain_vs_greedy.png")


def convergence(case_id, out):
    case = benchmark.read_json(ROOT / "benchmarks" / "cases" / f"{case_id}.json")
    points = []
    plan(case, Graph(case), method="sa", seed=0, on_progress=lambda it, km, span, routes: points.append((it, km)))
    if not points:
        print("no on_progress points, skipped convergence")
        return
    greedy = benchmark.evaluate(case, solve_case(case, "greedy"))["distance_km"]
    fig, ax = plt.subplots(figsize=(10, 6))
    ax.step([p[0] for p in points], [p[1] for p in points], where="post", color=COLORS["sa"], linewidth=2.5, label="sa, best plan")
    ax.axhline(greedy, color=COLORS["greedy"], linestyle="--", linewidth=2, label="greedy")
    ax.set_xlabel("iteration")
    ax.set_ylabel("km")
    ax.legend(frameon=False)
    save(fig, out, "3_sa_convergence.png")


def fleet(count, out):
    cases = [benchmark.read_json(p) for p in sample("hard", count)]
    vans, km, span = [], [], []
    for n in range(2, 6):
        results = [benchmark.evaluate(with_vans(c, n), solve_case(with_vans(c, n), "sa")) for c in cases]
        done = [r for r in results if r["complete"]]
        if done:
            vans.append(n)
            km.append(statistics.median(r["distance_km"] for r in done))
            span.append(statistics.median(r["makespan_minutes"] for r in done))
    fig, (left, right) = plt.subplots(1, 2, figsize=(12, 5.5))
    left.bar(vans, km, color="#0072B2")
    left.set_xlabel("vans")
    left.set_ylabel("median km")
    right.plot(vans, span, marker="o", color="#D55E00", linewidth=2.5, markersize=9)
    right.set_xlabel("vans")
    right.set_ylabel("median makespan, min")
    for ax in (left, right):
        ax.set_xticks(vans)
    save(fig, out, "4_fleet_size.png")


def astar_vs_ucs(out):
    hard = sorted((ROOT / "benchmarks" / "cases").glob("hard_*.json"))
    with Pool() as pool:
        counts = pool.map(expansions, hard)
    pairs = sum(c[2] for c in counts)
    values = [sum(c[0] for c in counts) / pairs, sum(c[1] for c in counts) / pairs]
    fig, ax = plt.subplots(figsize=(7, 6))
    bars = ax.bar(["A*", "Dijkstra (UCS)"], values, color=["#0072B2", COLORS["greedy"]])
    ax.bar_label(bars, fmt="%.1f", fontsize=14)
    ax.set_ylabel("expanded nodes per search, hard maps")
    save(fig, out, "5_astar_vs_ucs.png")


def main():
    parser = argparse.ArgumentParser(description="Charts for the slides")
    parser.add_argument("--runs", default=str(ROOT / "experiments" / "out" / "runs.csv"))
    parser.add_argument("--out", default=str(ROOT / "experiments" / "out" / "charts"))
    parser.add_argument("--case", default="hard_night_s11")
    parser.add_argument("--sample", type=int, default=8, help="hard cases for the fleet chart")
    parser.add_argument("--only", nargs="*", type=int, default=[1, 2, 3, 4, 5])
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    if 1 in args.only or 2 in args.only:
        km = read_runs(args.runs)
        if 1 in args.only:
            km_by_method(km, out)
        if 2 in args.only:
            gain_vs_greedy(km, out)
    if 3 in args.only:
        convergence(args.case, out)
    if 4 in args.only:
        fleet(args.sample, out)
    if 5 in args.only:
        astar_vs_ucs(out)


if __name__ == "__main__":
    main()
