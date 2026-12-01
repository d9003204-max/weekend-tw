# 週末去哪玩

每週五 18:00 更新的台灣各縣市活動清單（含離島），依城市分類並附推薦理由。可在 iPhone Safari「加入主畫面」當作 App 使用。

## 結構
- `index.html`：App 頁面
- `data/index.json`：期數清單（新的在前或任意順序，頁面會依 `weekOf` 排序）
- `data/issues/YYYY-MM-DD.json`：每一期的活動資料
- `manifest.webmanifest`、`sw.js`、`icons/`：PWA 設定與離線快取

## 每期資料格式
```json
{"weekOf":"2026-12-04","range":"12/4（五）– 12/13（日）","generatedAt":"2026-12-01",
 "pick":{"title":"","city":"","when":"","reason":""},
 "cities":[{"name":"台北","tagline":"","events":[
   {"date":"12/5–6","weekday":"六日","title":"","time":"","venue":"","category":"","price":"","recommended":true,"reason":"","url":"https://...",
    "food":[{"name":"","kind":"小吃","note":"","url":"https://..."}]}]}],
 "noData":["基隆"]}
```

---

# 六爻解卦（`iching/`）

獨立的 PWA，網址為 `.../iching/`，可另外「加入主畫面」。

- 輸入卦象：逐爻（銅錢）、上下卦＋動爻、梅花數字起卦，或線上搖卦
- 自動排盤：京房納甲、八宮世應、六親、六神、伏神、日月干支（依節氣定月建）、旬空
- 規則推斷：依類別取用神，評估旺衰（月建、日辰、空破墓絕、回頭生克、進退神）、原忌神動靜、世應、六沖六合，換算成「成事機率 %」（可展開看每項因素的加減分），並估算應期
- 周易經文：依朱熹變爻占法選出主要卦辭、爻辭
- AI 解卦：「複製給 Claude」貼到 Claude App，或在設定填自己的 API 金鑰後在 App 內直接解卦；AI 也會給出自己的成事機率，與程式估計並列
- 歷程：同一事件名稱的多次卜卦與後續發展會串成時間軸，並可標記應驗結果；資料存在本機，可匯出／匯入 JSON

檔案：`index.html`（介面）、`engine.js`（排盤引擎）、`data.js`（周易經文）、`sw.js`、`manifest.webmanifest`、`icons/`。
