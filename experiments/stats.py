import argparse
import csv
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import experiments
from experiments.charts import COLORS, LEVELS, plt, save

OUT = ROOT / "experiments" / "out"
PERIODS = ["morning", "daytime", "evening", "night"]
METHODS = ["construct", "hc", "sa", "tabu"]
PAIRS = [("sa", "tabu"), ("sa", "hc"), ("tabu", "hc")]
TIE = 1e-6


def read_runs(path):
    km = {}
    cases = {}
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if row["status"] == "ok" and row["complete"] == "True":
                km[(row["case_id"], row["method"])] = float(row["distance_km"])
                cases[row["case_id"]] = (row["difficulty"], row["period"])
    return km, cases


def bootstrap(values, seed=0, count=10000):
    x = np.asarray(values, dtype=float)
    picks = np.random.default_rng(seed).integers(0, len(x), (count, len(x)))
    low, high = np.percentile(x[picks].mean(axis=1), [2.5, 97.5])
    return float(x.mean()), float(low), float(high)


def sign_test(wins, losses):
    n = wins + losses
    if n == 0:
        return 1.0
    tail = sum(math.comb(n, i) for i in range(min(wins, losses) + 1))
    return min(1.0, 2 * tail / 2 ** n)


def show_p(p):
    return "< 0.001" if p < 0.001 else f"{p:.3f}"


def gains(km, ids, method, percent=False):
    out = []
    for case in ids:
        if (case, "greedy") in km and (case, method) in km:
            greedy = km[(case, "greedy")]
            gain = greedy - km[(case, method)]
            out.append(gain / greedy * 100 if percent else gain)
    return out


def compare(km, ids, a, b):
    diffs = [km[(c, a)] - km[(c, b)] for c in ids if (c, a) in km and (c, b) in km]
    better = sum(1 for d in diffs if d < -TIE)
    worse = sum(1 for d in diffs if d > TIE)
    return len(diffs), better, len(diffs) - better - worse, worse


def gain_table(km, groups, seed, count):
    lines = ["| group | method | cases | mean gain, km | 95 % CI, km | mean gain, % | 95 % CI, % |",
             "|---|---|---:|---:|---|---:|---|"]
    found = {}
    for label, ids in groups:
        for m in METHODS:
            values = gains(km, ids, m)
            if not values:
                continue
            mean, low, high = bootstrap(values, seed, count)
            share, share_low, share_high = bootstrap(gains(km, ids, m, True), seed, count)
            found[(label, m)] = (mean, low, high)
            lines.append(f"| {label} | {m} | {len(values)} | {mean:+.2f} | [{low:+.2f}, {high:+.2f}] | "
                         f"{share:+.1f} | [{share_low:+.1f}, {share_high:+.1f}] |")
    return lines, found


def pair_table(km, groups):
    lines = ["| group | pair | cases | first better | tie | first worse | sign test p |",
             "|---|---|---:|---:|---:|---:|---:|"]
    for label, ids in groups:
        for a, b in PAIRS:
            n, better, tie, worse = compare(km, ids, a, b)
            if n:
                lines.append(f"| {label} | {a} vs {b} | {n} | {better} ({better / n:.0%}) | {tie} ({tie / n:.0%}) | "
                             f"{worse} ({worse / n:.0%}) | {show_p(sign_test(better, worse))} |")
    return lines


def gain_chart(found, out):
    methods = [m for m in METHODS if any(k[1] == m for k in found)]
    fig, ax = plt.subplots(figsize=(10, 6))
    width = 0.8 / len(methods)
    for i, m in enumerate(methods):
        values = [found.get((level, m), (0, 0, 0)) for level in LEVELS]
        bars = ax.bar([x + i * width for x in range(len(LEVELS))], [v[0] for v in values], width,
                      yerr=[[v[0] - v[1] for v in values], [v[2] - v[0] for v in values]],
                      capsize=4, label=m, color=COLORS[m])
        ax.bar_label(bars, fmt="%.1f", fontsize=12, padding=6)
    ax.set_xticks([x + width * (len(methods) - 1) / 2 for x in range(len(LEVELS))], LEVELS)
    ax.set_ylabel("fewer km than greedy, mean per case")
    ax.set_title("95 % bootstrap CI", fontsize=13)
    ax.axhline(0, color="black", linewidth=0.8)
    ax.legend(frameon=False)
    save(fig, out, "6_gain_ci.png")


def main():
    parser = argparse.ArgumentParser(description="Is SA really better, or luck? (from runs.csv)")
    parser.add_argument("--runs", default=str(OUT / "runs.csv"))
    parser.add_argument("--out", default=str(OUT / "stats.md"))
    parser.add_argument("--charts", default=str(OUT / "charts"))
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--resamples", type=int, default=10000)
    args = parser.parse_args()

    km, cases = read_runs(args.runs)
    levels = [(level, [c for c, v in cases.items() if v[0] == level]) for level in LEVELS]
    groups = levels + [("all", list(cases))]
    periods = [(f"{level} {period}", [c for c, v in cases.items() if v == (level, period)])
               for level in LEVELS for period in PERIODS]

    gain_lines, found = gain_table(km, groups, args.seed, args.resamples)
    period_lines, unused = gain_table(km, periods, args.seed, args.resamples)
    text = "\n".join([
        "# Is SA really better, or luck?",
        "",
        f"Source: `{Path(args.runs).name}`, {len(cases)} cases, complete runs only. "
        "Gain = greedy km - method km on the same case (positive = fewer km than greedy).",
        f"95 % CI = bootstrap of the mean, {args.resamples} resamples, seed {args.seed}. "
        "Sign test = two-sided exact binomial on wins vs losses, ties dropped.",
        "",
        "## Gain vs greedy",
        "",
        *gain_lines,
        "",
        "## Paired comparison, km (better = fewer km on the same case)",
        "",
        *pair_table(km, groups),
        "",
        "## Gain vs greedy by period",
        "",
        *period_lines,
    ])
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text + "\n", encoding="utf-8")
    print(text)
    print(f"\nsaved to {out}")
    charts = Path(args.charts)
    charts.mkdir(parents=True, exist_ok=True)
    gain_chart(found, charts)


if __name__ == "__main__":
    main()
