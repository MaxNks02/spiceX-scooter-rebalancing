import argparse
import csv
import statistics
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEVELS = ["easy", "medium", "hard"]


def main():
    parser = argparse.ArgumentParser(description="Summary table")
    parser.add_argument("csv", nargs="?", default=str(ROOT / "experiments" / "out" / "runs.csv"))
    parser.add_argument("--by-period", action="store_true")
    args = parser.parse_args()

    with open(args.csv, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    methods = []
    for r in rows:
        if r["method"] not in methods:
            methods.append(r["method"])

    greedy_km = {}
    for r in rows:
        if r["method"] == "greedy" and r["status"] == "ok" and r["complete"] == "True":
            greedy_km[r["case_id"]] = float(r["distance_km"])

    groups = defaultdict(list)
    for r in rows:
        key = (r["difficulty"], r["period"]) if args.by_period else (r["difficulty"],)
        groups[key + (r["method"],)].append(r)

    lines = ["| group | method | runs | complete | mode | median km | median makespan, min | vs greedy, km | mean runtime, ms |",
             "|---|---|---:|---:|---|---:|---:|---:|---:|"]
    keys = sorted(groups, key=lambda k: (LEVELS.index(k[0]) if k[0] in LEVELS else 9, k[1:-1], methods.index(k[-1])))
    for key in keys:
        group = groups[key]
        good = [r for r in group if r["status"] == "ok" and r["complete"] == "True"]
        modes = sorted({r["mode"] for r in group if r["mode"]})
        km = [float(r["distance_km"]) for r in good]
        mk = [float(r["makespan_minutes"]) for r in good]
        gains = [(greedy_km[r["case_id"]] - float(r["distance_km"])) / greedy_km[r["case_id"]] * 100
                 for r in good if greedy_km.get(r["case_id"])]
        runtime = [float(r["runtime_ms"]) for r in group if r["runtime_ms"]]
        lines.append("| {} | {} | {} | {} | {} | {} | {} | {} | {} |".format(
            " ".join(key[:-1]), key[-1], len(group), len(good), "/".join(modes),
            f"{statistics.median(km):.1f}" if km else "-",
            f"{statistics.median(mk):.1f}" if mk else "-",
            f"{statistics.mean(gains):+.1f} %" if gains else "-",
            f"{statistics.mean(runtime):.1f}" if runtime else "-"))

    text = "\n".join(lines)
    print(text)
    out = Path(args.csv).with_name(Path(args.csv).stem + ("_by_period" if args.by_period else "") + "_summary.md")
    out.write_text(text + "\n", encoding="utf-8")
    print(f"\nsaved to {out}")


if __name__ == "__main__":
    main()
