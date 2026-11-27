"""Turns raw load-test and latency results into tables and paper-ready charts.

    python scripts/make-charts.py [--target emulator|live]

Reads   results/raw/k6-<target>-summary.json
        results/raw/alert-latency-<target>.csv            (optional)
Writes  results/load-test-<target>.csv                    one row per concurrency level
        results/endpoints-<target>.csv                    one row per request type
        results/charts/*-<target>.png and .pdf            IEEE single-column width
"""

import argparse
import csv
import json
import math
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "results" / "raw"
OUT = ROOT / "results"
CHARTS = OUT / "charts"

# Categorical slots 1-3 of a colour-vision-deficiency-validated palette, used in fixed order.
BLUE, ORANGE, AQUA = "#2a78d6", "#eb6834", "#1baf7a"
INK, MUTED, GRID = "#1d2733", "#5f6b7a", "#e3e7ec"
ZHANG = (410, 450)  # Zhang et al. (2025) reported FCM alert latency range, ms

plt.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 8,
        "axes.titlesize": 8.5,
        "axes.labelsize": 8,
        "axes.edgecolor": MUTED,
        "axes.labelcolor": INK,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "axes.axisbelow": True,
        "grid.color": GRID,
        "grid.linewidth": 0.6,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "legend.frameon": False,
        "savefig.dpi": 300,
        "savefig.bbox": "tight",
    }
)
COL_W = 3.5  # inches, IEEE single column


def save(fig, name):
    CHARTS.mkdir(parents=True, exist_ok=True)
    for ext in ("png", "pdf"):
        fig.savefig(CHARTS / f"{name}.{ext}")
    plt.close(fig)
    print(f"  results/charts/{name}.png|pdf")


def metric(m, key):
    v = m.get(key)
    if v is None:
        return None
    return v.get("values", v)


def load_levels(summary):
    m = summary["metrics"]
    cfg = summary.get("testConfig", {})
    step = cfg.get("stepSeconds")
    rows = []
    for level in cfg.get("levels", []):
        dur = metric(m, f"http_req_duration{{level:{level}}}") or {}
        fail = metric(m, f"http_req_failed{{level:{level}}}") or {}
        reqs = metric(m, f"http_reqs{{level:{level}}}") or {}
        count = reqs.get("count", 0)
        # k6 reports a rate over the whole run; per-level throughput uses the level's own window.
        rows.append(
            {
                "virtual_users": level,
                "requests": count,
                "throughput_rps": round(count / step, 2) if step else None,
                "avg_ms": round(dur.get("avg", math.nan), 1),
                "p50_ms": round(dur.get("med", math.nan), 1),
                "p95_ms": round(dur.get("p(95)", math.nan), 1),
                "p99_ms": round(dur.get("p(99)", math.nan), 1),
                "max_ms": round(dur.get("max", math.nan), 1),
                "error_rate_pct": round(100 * fail.get("rate", 0), 3),
            }
        )
    return rows


ENDPOINTS = [
    ("read_alerts", "Read active alerts"),
    ("read_map", "Read verified reports (map)"),
    ("feed_json", "Public alert feed (dispatcher)"),
    ("submit_report", "Submit flood report"),
]


def load_endpoints(summary):
    m = summary["metrics"]
    levels = summary.get("testConfig", {}).get("levels", [])
    rows = []
    for name, label in ENDPOINTS:
        overall = metric(m, f"http_req_duration{{name:{name}}}")
        if not overall:
            continue
        row = {"request": label, "p50_ms_all": round(overall["med"], 1), "p95_ms_all": round(overall["p(95)"], 1)}
        for level in levels:
            d = metric(m, f"http_req_duration{{name:{name},level:{level}}}")
            row[f"p95_ms_{level}vu"] = round(d["p(95)"], 1) if d else None
        rows.append(row)
    return rows


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"  {path.relative_to(ROOT).as_posix()}")


def label_last(ax, x, y, text, color):
    ax.annotate(text, (x, y), xytext=(4, 0), textcoords="offset points", va="center", fontsize=7, color=INK)


def chart_load(rows, target):
    vus = [r["virtual_users"] for r in rows]
    x = list(range(len(vus)))  # evenly spaced concurrency levels
    fig, axes = plt.subplots(3, 1, figsize=(COL_W, 4.6), sharex=True)

    ax = axes[0]
    ax.plot(x, [r["throughput_rps"] for r in rows], color=BLUE, lw=2, marker="o", ms=4)
    ax.set_ylabel("Throughput (req/s)")
    ax.set_title(f"Flood-surge load test ({target})", loc="left", color=INK)
    ax.set_ylim(bottom=0)

    ax = axes[1]
    ax.plot(x, [r["p95_ms"] for r in rows], color=BLUE, lw=2, marker="o", ms=4, label="p95")
    ax.plot(x, [r["p50_ms"] for r in rows], color=ORANGE, lw=2, marker="s", ms=4, label="median")
    ax.set_yscale("log")
    ax.set_ylabel("Response time (ms, log)")
    ax.legend(loc="upper left", fontsize=7)

    ax = axes[2]
    err = [r["error_rate_pct"] for r in rows]
    ax.bar(x, err, color=BLUE, width=0.55)
    ax.set_ylabel("Error rate (%)")
    ax.set_ylim(bottom=0, top=max(1, max(err) * 1.3))
    if max(err) == 0:
        ax.text(0.5, 0.5, "0% failed requests at every level", transform=ax.transAxes, ha="center", va="center", color=MUTED, fontsize=7.5)
    ax.set_xticks(x)
    ax.set_xticklabels([str(v) for v in vus])
    ax.set_xlabel("Concurrent virtual users")
    fig.align_ylabels(axes)
    save(fig, f"load-test-{target}")


def chart_endpoints(rows, target, levels):
    fig, ax = plt.subplots(figsize=(COL_W, 2.4))
    x = list(range(len(levels)))
    colors = [BLUE, ORANGE, AQUA, "#eda100"]
    markers = ["o", "s", "^", "D"]
    for row, color, mk in zip(rows, colors, markers):
        ys = [row.get(f"p95_ms_{lv}vu") for lv in levels]
        ax.plot(x, ys, color=color, lw=2, marker=mk, ms=4, label=row["request"])
    ax.set_yscale("log")
    ax.set_xticks(x)
    ax.set_xticklabels([str(v) for v in levels])
    ax.set_xlabel("Concurrent virtual users")
    ax.set_ylabel("p95 response time (ms, log)")
    ax.set_title(f"p95 by request type ({target})", loc="left", color=INK)
    ax.legend(loc="upper left", fontsize=6.5)
    save(fig, f"endpoints-{target}")


def chart_latency(path, target):
    with open(path, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    def col(k):
        out = []
        for r in rows:
            try:
                v = float(r[k])
            except (TypeError, ValueError):
                continue
            if math.isfinite(v):
                out.append(v)
        return out

    series = [
        ("Firestore write acknowledged", col("write_ack_ms"), BLUE),
        ("Resident app receives alert\n(real-time listener)", col("realtime_ms"), ORANGE),
        ("Push dispatched via FCM\n(dispatcher confirmed)", col("notify_ms"), AQUA),
    ]
    series = [s for s in series if s[1]]
    import random

    rng = random.Random(7)
    fig, ax = plt.subplots(figsize=(COL_W, 2.2))
    for i, (_, vals, color) in enumerate(series, start=1):
        ys = [i + rng.uniform(-0.18, 0.18) for _ in vals]
        ax.scatter(vals, ys, s=9, color=color, alpha=0.75, edgecolors="white", linewidths=0.3, zorder=3)
        med = sorted(vals)[len(vals) // 2]
        ax.plot([med, med], [i - 0.3, i + 0.3], color=INK, lw=1.6, zorder=4)
        ax.annotate(f"median {med:.0f} ms", (med, i + 0.3), xytext=(3, 1), textcoords="offset points", fontsize=6.5, color=INK)
    ax.set_yticks(range(1, len(series) + 1))
    ax.set_yticklabels([s[0] for s in series])
    ax.axvspan(*ZHANG, color=GRID, zorder=0)
    ax.text(sum(ZHANG) / 2, len(series) + 0.45, "Zhang et al.\n410–450 ms", ha="center", va="bottom", fontsize=6.5, color=MUTED)
    ax.set_xlabel("Time after admin publishes (ms)")
    ax.grid(axis="y", visible=False)
    ax.set_xlim(left=0, right=max(max(max(s[1]) for s in series) * 1.1, ZHANG[1] * 1.15))
    ax.set_ylim(0.4, len(series) + 1.1)
    ax.set_title(f"Alert latency, {len(rows)} trials ({target})", loc="left", color=INK)
    save(fig, f"alert-latency-{target}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--target", default="emulator")
    a = p.parse_args()
    t = a.target

    summary_path = RAW / f"k6-{t}-summary.json"
    if summary_path.exists():
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        levels = load_levels(summary)
        write_csv(OUT / f"load-test-{t}.csv", levels)
        chart_load(levels, t)
        endpoints = load_endpoints(summary)
        if endpoints:
            write_csv(OUT / f"endpoints-{t}.csv", endpoints)
            chart_endpoints(endpoints, t, summary.get("testConfig", {}).get("levels", []))
    else:
        print(f"  (no {summary_path.name})")

    lat = RAW / f"alert-latency-{t}.csv"
    if lat.exists():
        chart_latency(lat, t)
    else:
        print(f"  (no {lat.name})")


if __name__ == "__main__":
    main()
