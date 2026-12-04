#!/usr/bin/env python3
"""從台灣彩券官方 API 下載威力彩（Super Lotto 6/38）全部歷史開獎資料。

用法：
    python3 fetch_data.py          # 增量更新（只抓資料檔最後一期之後的月份）
    python3 fetch_data.py --full   # 從 2008-01 起全部重抓

輸出：data/superlotto638.json、data/superlotto638.csv
"""
import argparse
import csv
import json
import os
import sys
import time
import urllib.request
from datetime import date

API = ("https://api.taiwanlottery.com/TLCAPIWeB/Lottery/SuperLotto638Result"
       "?period&month={month}&pageNum=1&pageSize=50")
FIRST_MONTH = (2008, 1)  # 威力彩 2008-01-22 首期
HERE = os.path.dirname(os.path.abspath(__file__))
JSON_PATH = os.path.join(HERE, "data", "superlotto638.json")
CSV_PATH = os.path.join(HERE, "data", "superlotto638.csv")


def months(start, end):
    y, m = start
    while (y, m) <= end:
        yield y, m
        m += 1
        if m > 12:
            y, m = y + 1, 1


def get_json(url, retries=4):
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001
            if i == retries - 1:
                raise
            print(f"  重試 {url}: {e}", file=sys.stderr)
            time.sleep(2 ** i)


def parse(item):
    """官方欄位：drawNumberSize = 第一區 6 碼（小到大）+ 第二區 1 碼；drawNumberAppear = 開出順序。"""
    size = item["drawNumberSize"]
    return {
        "period": int(item["period"]),
        "date": item["lotteryDate"][:10],
        "zone1": sorted(int(x) for x in size[:6]),
        "zone2": int(size[6]),
        "order": [int(x) for x in item.get("drawNumberAppear", [])[:6]],
    }


def fetch_month(y, m):
    data = get_json(API.format(month=f"{y:04d}-{m:02d}"))
    content = data.get("content") or {}
    return [parse(it) for it in content.get("superLotto638Res") or []]


def load():
    if os.path.exists(JSON_PATH):
        with open(JSON_PATH, encoding="utf-8") as f:
            return json.load(f)["draws"]
    return []


def save(draws):
    draws = sorted({d["period"]: d for d in draws}.values(), key=lambda d: (d["date"], d["period"]))
    os.makedirs(os.path.dirname(JSON_PATH), exist_ok=True)
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump({"game": "威力彩 Super Lotto 6/38", "source": "api.taiwanlottery.com",
                   "updated": date.today().isoformat(), "count": len(draws), "draws": draws},
                  f, ensure_ascii=False, separators=(",", ":"))
    with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["period", "date", "n1", "n2", "n3", "n4", "n5", "n6", "zone2"])
        for d in draws:
            w.writerow([d["period"], d["date"], *d["zone1"], d["zone2"]])
    return draws


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true", help="從頭全部重抓")
    args = ap.parse_args()

    draws = [] if args.full else load()
    if draws:
        last = max(d["date"] for d in draws)
        start = (int(last[:4]), int(last[5:7]))  # 重抓最後一個月，補齊當月新期數
    else:
        start = FIRST_MONTH
    today = date.today()
    for y, m in months(start, (today.year, today.month)):
        got = fetch_month(y, m)
        print(f"{y:04d}-{m:02d}: {len(got)} 期")
        draws.extend(got)
        time.sleep(0.3)
    draws = save(draws)
    print(f"共 {len(draws)} 期，最新：第 {draws[-1]['period']} 期 {draws[-1]['date']} "
          f"{draws[-1]['zone1']} + {draws[-1]['zone2']}")


if __name__ == "__main__":
    main()
