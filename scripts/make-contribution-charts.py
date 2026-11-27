"""Charts for the verification and fan-out studies (IEEE single column, 300 dpi).

    python scripts/make-contribution-charts.py

Reads results/verification/*.csv and results/fanout/*.csv, writes results/charts/.
"""

import csv
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "results"
CHARTS = RES / "charts"
BLUE, ORANGE, AQUA, YELLOW = "#2a78d6", "#eb6834", "#1baf7a", "#eda100"
INK, MUTED, GRID = "#1d2733", "#5f6b7a", "#e3e7ec"
COL_W = 3.5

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


def read(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def save(fig, name):
    CHARTS.mkdir(parents=True, exist_ok=True)
    for ext in ("png", "pdf"):
        fig.savefig(CHARTS / f"{name}.{ext}")
    plt.close(fig)
    print(f"  results/charts/{name}.png|pdf")


def verification():
    rows = read(RES / "verification" / "test-results.csv")
    names = list(dict.fromkeys(r["config"] for r in rows))[::-1]
    get = lambda mix, n, k: float(next(r[k] for r in rows if r["mix"] == mix and r["config"] == n))
    fig, ax = plt.subplots(figsize=(COL_W, 2.8))
    h = 0.38
    for j, (mix, color, label) in enumerate([("normal", BLUE, "normal mix (~12% false)"), ("hard", ORANGE, "hard mix (~38% false)")]):
        ys = [i + (h / 2 if j == 0 else -h / 2) for i in range(len(names))]
        vals = [100 * get(mix, n, "workload_saved") for n in names]
        ax.barh(ys, vals, height=h, color=color, label=label)
        for y, v, n in zip(ys, vals, names):
            p = get(mix, n, "auto_precision")
            txt = f"{v:.0f}%" if n.startswith("Admin") else f"{v:.0f}%  p={p:.3f}"
            ax.text(v + 1, y, txt, va="center", fontsize=5.8, color=INK)
    ax.set_yticks(range(len(names)))
    ax.set_yticklabels(names)
    ax.set_xlim(0, 135)
    ax.set_xticks([0, 25, 50, 75, 100])
    ax.set_xlabel("Admin workload saved (%)   p = auto-verify precision")
    ax.grid(axis="y", visible=False)
    ax.legend(loc="upper center", bbox_to_anchor=(0.4, -0.2), ncol=2, fontsize=6)
    ax.set_title("Automatic verification, 2x10 test scenarios (synthetic)", loc="left", color=INK)
    save(fig, "verification-workload")

    sweep = read(RES / "verification" / "tau-sweep.csv")
    x = [float(r["tauHigh"]) for r in sweep]
    fig, ax = plt.subplots(figsize=(COL_W, 2.2))
    for key, label, color, mk in [
        ("autoPrecision", "auto-verify precision", BLUE, "o"),
        ("autoRecall", "true reports auto-verified", ORANGE, "s"),
        ("workloadSaved", "admin workload saved", AQUA, "^"),
    ]:
        ax.plot(x, [float(r[key]) for r in sweep], color=color, lw=2, marker=mk, ms=3.5, label=label)
    ax.set_xlabel("τ_high (auto-verify threshold)")
    ax.set_ylabel("Share")
    ax.set_ylim(0, 1.05)
    ax.legend(loc="lower left", fontsize=6.5)
    ax.set_title("Threshold trade-off (20 synthetic test scenarios)", loc="left", color=INK)
    save(fig, "verification-tau-sweep")


def fanout():
    rows = read(RES / "fanout" / "targeting-per-event.csv")
    order = [("district", "District topic"), ("radius25", "25 km radius"), ("cell", "Geohash-6 cell topics"), ("device", "Per-device tokens")]
    fig, ax = plt.subplots(figsize=(COL_W, 1.9))
    for i, (key, label) in enumerate(order):
        r = [x for x in rows if x["strategy"] == key]
        rec = sum(float(x["recipients"]) for x in r) / len(r)
        prec = sum(float(x["precision"]) for x in r) / len(r)
        ax.barh(i, rec, color=BLUE if key in ("cell", "device") else "#9aa5b1", height=0.6)
        ax.text(rec * 1.15, i, f"{rec:,.0f} notified, {100 * prec:.1f}% in flood area", va="center", fontsize=6.5, color=INK)
    ax.set_xscale("log")
    ax.set_xlim(100, 3e6)
    ax.set_yticks(range(len(order)))
    ax.set_yticklabels([o[1] for o in order])
    ax.invert_yaxis()
    ax.set_xlabel("Devices notified per alert (log), 200k subscribers")
    ax.grid(axis="y", visible=False)
    ax.set_title("Alert targeting, 80 synthetic flood events", loc="left", color=INK)
    save(fig, "fanout-targeting")

    lat = [x for x in read(RES / "fanout" / "dispatch-latency.csv") if x["fcmDelayMs"] == "100"]
    fig, ax = plt.subplots(figsize=(COL_W, 2.1))
    for key, label, color, mk in [("district", "district topic", "#9aa5b1", "o"), ("cell", "cell topics", BLUE, "s"), ("device", "per device", ORANGE, "^")]:
        r = [x for x in lat if x["strategy"] == key]
        ax.plot([int(x["recipients"]) for x in r], [float(x["p50Ms"]) for x in r], color=color, lw=2, marker=mk, ms=4, label=label)
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xlabel("Devices in the alert area (log)")
    ax.set_ylabel("Dispatch time, median (ms, log)")
    ax.legend(loc="upper left", fontsize=6.5)
    ax.set_title("Dispatch time (mock FCM, 100 ms per call)", loc="left", color=INK)
    save(fig, "fanout-latency")

    cost = read(RES / "fanout" / "cost-per-alert.csv")
    fig, ax = plt.subplots(figsize=(COL_W, 1.6))
    labels = {"district": "District topic", "cell": "Cell topics", "device": "Per device"}
    vals = [float(c["usdPer1000AlertsMean"]) for c in cost]
    ax.barh(range(len(cost)), vals, color=[BLUE if c["strategy"] == "cell" else "#9aa5b1" for c in cost], height=0.6)
    for i, v in enumerate(vals):
        ax.text(v * 1.03, i, f"${v:.4f}", va="center", fontsize=6.5, color=INK)
    ax.set_yticks(range(len(cost)))
    ax.set_yticklabels([labels[c["strategy"]] for c in cost])
    ax.invert_yaxis()
    ax.set_xlim(0, max(vals) * 1.35)
    ax.set_xlabel("Cloud cost per 1,000 alerts (USD, list price)")
    ax.grid(axis="y", visible=False)
    ax.set_title("Cost of fan-out", loc="left", color=INK)
    save(fig, "fanout-cost")


def sybil():
    rows = read(RES / "security" / "sybil-attack.csv")
    profiles = [
        ("fresh", "New accounts"),
        ("fresh+exif", "New accounts,\nforged photo EXIF"),
        ("aged+exif", "Accounts aged 4-10 days,\nforged photo EXIF"),
    ]
    defences = [("none", "no defence", "#9aa5b1", "o"), ("trust", "account trust", ORANGE, "s"), ("trust+gate", "trust + evidence gate (in use)", BLUE, "^")]
    fig, axes = plt.subplots(1, 3, figsize=(COL_W * 2, 2.1), sharey=True)
    for ax, (pk, title) in zip(axes, profiles):
        for dk, label, color, mk in defences:
            r = [x for x in rows if x["profile"] == pk and x["defence"] == dk]
            ax.plot([int(x["accounts"]) for x in r], [100 * float(x["attackSuccessRate"]) for x in r], color=color, lw=2, marker=mk, ms=4, label=label)
        ax.set_xscale("log")
        ax.set_xticks([3, 5, 10, 20, 50])
        ax.set_xticklabels(["3", "5", "10", "20", "50"])
        ax.minorticks_off()
        ax.set_title(title, loc="left", color=INK, fontsize=7.5)
        ax.set_xlabel("Fake accounts in the attack")
        ax.set_ylim(-5, 105)
    axes[0].set_ylabel("Attacks with a fake\nreport auto-published (%)")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", bbox_to_anchor=(0.5, -0.12), ncol=3, fontsize=7, frameon=False)
    save(fig, "sybil-attack")


if __name__ == "__main__":
    if (RES / "security" / "sybil-attack.csv").exists():
        sybil()
    if (RES / "fanout" / "targeting-per-event.csv").exists():
        fanout()
    if (RES / "verification" / "test-results.csv").exists():
        verification()
