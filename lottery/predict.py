#!/usr/bin/env python3
"""威力彩（第一區 1–38 選 6、第二區 1–8 選 1）下一期號碼分析／預測。

做法：用全部歷史開獎資料計算多種「號碼分數」，再以「走步回測」
（只用某期之前的資料去預測該期）比較各策略的命中率，選出近期表現最好的權重組合，
輸出下一期分數最高的號碼與建議組合。

⚠ 重要：威力彩是公平的隨機開獎，每期每個號碼的機率都相同、與過去無關。
任何統計方法在數學上都無法提高中獎機率；本程式的回測會如實顯示各策略
與「隨機亂選」的差異（通常在誤差範圍內）。請當作娛樂與統計練習。

用法：
    python3 predict.py                 # 使用 data/superlotto638.json
    python3 predict.py --sets 5        # 產生 5 組建議號碼
    python3 predict.py --backtest 300  # 回測最近 300 期
"""
import argparse
import itertools
import json
import math
import os
import random
from collections import Counter

N1, PICK1, N2 = 38, 6, 8
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data", "superlotto638.json")
OUT = os.path.join(HERE, "data", "prediction.json")


# ---------- 單一特徵：回傳 {號碼: 分數}，分數越大代表越「看好」 ----------

def f_freq_all(hist, n, key):
    c = Counter(x for d in hist for x in nums(d, key))
    return {i: c[i] / max(len(hist), 1) for i in range(1, n + 1)}


def f_freq_recent(hist, n, key, window=50):
    return f_freq_all(hist[-window:], n, key)


def f_ewma(hist, n, key, half_life=30):
    lam = math.log(2) / half_life
    s = {i: 0.0 for i in range(1, n + 1)}
    for age, d in enumerate(reversed(hist)):
        w = math.exp(-lam * age)
        for x in nums(d, key):
            s[x] += w
    return s


def f_overdue(hist, n, key):
    """目前遺漏期數 / 平均間隔：越大代表越久沒開（「冷號回補」派）。"""
    last, gaps, prev = {}, {i: [] for i in range(1, n + 1)}, {}
    for idx, d in enumerate(hist):
        for x in nums(d, key):
            if x in prev:
                gaps[x].append(idx - prev[x])
            prev[x] = idx
            last[x] = idx
    end = len(hist)
    out = {}
    for i in range(1, n + 1):
        mean_gap = (sum(gaps[i]) / len(gaps[i])) if gaps[i] else n / (PICK1 if key == "zone1" else 1)
        out[i] = (end - last.get(i, -1)) / mean_gap
    return out


def f_pair(hist, n, key, window=200):
    """與最近一期號碼的歷史共現次數（只用於第一區）。"""
    if key != "zone1" or not hist:
        return {i: 0.0 for i in range(1, n + 1)}
    co = Counter()
    for d in hist[-window:]:
        for a, b in itertools.permutations(d["zone1"], 2):
            co[(a, b)] += 1
    lastset = hist[-1]["zone1"]
    return {i: sum(co[(j, i)] for j in lastset) for i in range(1, n + 1)}


FEATURES = {
    "全期頻率": f_freq_all,
    "近50期頻率": f_freq_recent,
    "指數加權熱度": f_ewma,
    "遺漏回補": f_overdue,
    "與上期共現": f_pair,
}


def nums(d, key):
    return d["zone1"] if key == "zone1" else [d["zone2"]]


def zscore(s):
    v = list(s.values())
    mu = sum(v) / len(v)
    sd = math.sqrt(sum((x - mu) ** 2 for x in v) / len(v)) or 1.0
    return {k: (x - mu) / sd for k, x in s.items()}


def combined(hist, n, key, weights):
    total = {i: 0.0 for i in range(1, n + 1)}
    for name, w in weights.items():
        if w:
            for i, z in zscore(FEATURES[name](hist, n, key)).items():
                total[i] += w * z
    return total


def top(score, k):
    return sorted(score, key=lambda i: (-score[i], i))[:k]


# ---------- 回測 ----------

STRATEGIES = {
    "熱號（全期頻率）": {"全期頻率": 1},
    "熱號（近50期）": {"近50期頻率": 1},
    "指數加權熱度": {"指數加權熱度": 1},
    "冷號回補": {"遺漏回補": 1},
    "共現": {"與上期共現": 1},
    "綜合（熱+冷+共現）": {"全期頻率": 1, "指數加權熱度": 1, "遺漏回補": 0.5, "與上期共現": 0.5},
}


def backtest(draws, periods, seed=0):
    """走步回測：對最近 periods 期，每期只用之前資料，取前 6 名號碼，計算平均命中數。"""
    rng = random.Random(seed)
    start = max(100, len(draws) - periods)
    res = {name: {"z1": 0, "z2": 0} for name in STRATEGIES}
    res["隨機亂選"] = {"z1": 0, "z2": 0}
    tested = 0
    for t in range(start, len(draws)):
        hist, actual = draws[:t], draws[t]
        a1 = set(actual["zone1"])
        for name, w in STRATEGIES.items():
            res[name]["z1"] += len(a1 & set(top(combined(hist, N1, "zone1", w), PICK1)))
            res[name]["z2"] += top(combined(hist, N2, "zone2", w), 1)[0] == actual["zone2"]
        res["隨機亂選"]["z1"] += len(a1 & set(rng.sample(range(1, N1 + 1), PICK1)))
        res["隨機亂選"]["z2"] += rng.randint(1, N2) == actual["zone2"]
        tested += 1
    out = {}
    for name, r in res.items():
        out[name] = {"第一區平均命中": r["z1"] / tested, "第二區命中率": r["z2"] / tested}
    return out, tested


# ---------- 建議組合 ----------

def make_sets(score1, score2, k, seed=None):
    """第 1 組取分數最高的 6 碼；其餘依分數加權抽樣，並避免組合過度重複。"""
    rng = random.Random(seed)
    ranked1 = top(score1, N1)
    ranked2 = top(score2, N2)
    sets = [(sorted(ranked1[:PICK1]), ranked2[0])]
    pool = ranked1[:18]
    w = {i: math.exp(score1[i]) for i in pool}
    tries = 0
    while len(sets) < k and tries < 5000:
        tries += 1
        chosen = []
        cand = list(pool)
        while len(chosen) < PICK1:
            tot = sum(w[i] for i in cand)
            r, acc = rng.random() * tot, 0.0
            for i in cand:
                acc += w[i]
                if acc >= r:
                    chosen.append(i)
                    cand.remove(i)
                    break
        chosen.sort()
        if all(len(set(chosen) & set(s[0])) <= 3 for s in sets):
            sets.append((chosen, ranked2[len(sets) % 3]))
    return sets


def main():
    ap = argparse.ArgumentParser(description="威力彩下一期號碼分析")
    ap.add_argument("--data", default=DATA)
    ap.add_argument("--sets", type=int, default=5, help="建議組數")
    ap.add_argument("--backtest", type=int, default=300, help="回測最近幾期（0 = 不回測）")
    ap.add_argument("--seed", type=int, default=None, help="建議組合的亂數種子")
    ap.add_argument("--no-save", action="store_true", help="不寫出 data/prediction.json")
    args = ap.parse_args()

    with open(args.data, encoding="utf-8") as f:
        draws = sorted(json.load(f)["draws"], key=lambda d: (d["date"], d["period"]))
    last = draws[-1]
    print(f"資料：{len(draws)} 期（{draws[0]['date']} ～ {last['date']}）")
    print(f"最新一期：第 {last['period']} 期 {last['date']}  "
          f"第一區 {' '.join(f'{x:02d}' for x in last['zone1'])}  第二區 {last['zone2']:02d}\n")

    # 1) 回測選策略
    chosen_name = "綜合（熱+冷+共現）"
    bt, tested = {}, 0
    if args.backtest and len(draws) > 120:
        bt, tested = backtest(draws, args.backtest)
        exp1, exp2 = PICK1 * PICK1 / N1, 1 / N2
        print(f"走步回測：最近 {tested} 期（每期只用之前的資料）")
        print(f"  理論隨機期望：第一區每期命中 {exp1:.3f} 個，第二區命中率 {exp2:.1%}")
        # 第一區每期命中數的標準差 ≈ 0.85，平均值的標準誤
        se = 0.85 / math.sqrt(tested)
        for name, r in sorted(bt.items(), key=lambda kv: -kv[1]["第一區平均命中"]):
            diff = (r["第一區平均命中"] - exp1) / se
            print(f"  {name:<14} 第一區 {r['第一區平均命中']:.3f}（{diff:+.1f}σ）  第二區 {r['第二區命中率']:.1%}")
        chosen_name = max(STRATEGIES, key=lambda n: bt[n]["第一區平均命中"] + bt[n]["第二區命中率"])
        print(f"  → 採用回測最佳策略：{chosen_name}（|σ|<2 代表與亂選無顯著差異）\n")

    w = STRATEGIES[chosen_name]
    s1 = combined(draws, N1, "zone1", w)
    s2 = combined(draws, N2, "zone2", w)
    rank1, rank2 = top(s1, N1), top(s2, N2)

    # 2) 統計表
    freq = Counter(x for d in draws for x in d["zone1"])
    freq2 = Counter(d["zone2"] for d in draws)
    od1 = f_overdue(draws, N1, "zone1")
    recent = Counter(x for d in draws[-50:] for x in d["zone1"])
    lastseen = {}
    for idx, d in enumerate(draws):
        for x in d["zone1"]:
            lastseen[x] = idx

    print(f"第一區分數排名（策略：{chosen_name}）")
    print("  名次 號碼  分數   全期次數 近50期 遺漏期數")
    for r, i in enumerate(rank1[:12], 1):
        print(f"  {r:>3}  {i:02d}  {s1[i]:+.2f}   {freq[i]:>5}   {recent[i]:>3}   {len(draws) - 1 - lastseen.get(i, -1):>4}")
    print("\n第二區分數排名")
    for r, i in enumerate(rank2, 1):
        print(f"  {r}. {i:02d}  分數 {s2[i]:+.2f}  全期 {freq2[i]} 次")

    sets = make_sets(s1, s2, args.sets, args.seed)
    print(f"\n下一期建議號碼（{len(sets)} 組）")
    for k, (z1, z2) in enumerate(sets, 1):
        print(f"  第{k}組：{' '.join(f'{x:02d}' for x in z1)}  ＋ 第二區 {z2:02d}")
    print("\n⚠ 威力彩為獨立隨機開獎，頭獎機率固定為 1/22,085,448；以上僅供娛樂參考。")

    if not args.no_save:
        out = {
            "basedOn": {"count": len(draws), "lastPeriod": last["period"], "lastDate": last["date"],
                        "lastZone1": last["zone1"], "lastZone2": last["zone2"]},
            "strategy": chosen_name,
            "backtest": {"periods": tested, "expectedZone1": PICK1 * PICK1 / N1, "expectedZone2": 1 / N2,
                         "results": bt},
            "zone1": [{"n": i, "score": round(s1[i], 3), "count": freq[i], "recent50": recent[i],
                       "gap": len(draws) - 1 - lastseen.get(i, -1), "overdue": round(od1[i], 2)} for i in rank1],
            "zone2": [{"n": i, "score": round(s2[i], 3), "count": freq2[i]} for i in rank2],
            "sets": [{"zone1": z1, "zone2": z2} for z1, z2 in sets],
        }
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        print(f"已寫出 {os.path.relpath(OUT)}")


if __name__ == "__main__":
    main()
