# 週末去哪玩

每週五 18:00 更新的台灣各縣市活動清單（含離島），依城市分類並附推薦理由。可在 iPhone Safari「加入主畫面」當作 App 使用。

## 結構
- `index.html`：App 頁面
- `data/index.json`：期數清單（新的在前或任意順序，頁面會依 `weekOf` 排序）
- `data/issues/YYYY-MM-DD.json`：每一期的活動資料
- `manifest.webmanifest`、`sw.js`、`icons/`：PWA 設定與離線快取
- `carcamp/`：車泊地圖（獨立 PWA）
- `parking/`：找車位（附近停車場、即時剩餘車位、記住停車位置；獨立 PWA，說明見 `parking/README.md`）
- `almanac/`：農民曆（每日宜忌與吉凶評分、沖煞、彭祖百忌、胎神、吉神方位、十二時辰吉凶、月曆、擇日；字體五段可調；完全離線推算；獨立 PWA，說明見 `almanac/README.md`）

## 每期資料格式
```json
{"weekOf":"2026-12-04","range":"12/4（五）– 12/13（日）","generatedAt":"2026-12-01",
 "pick":{"title":"","city":"","when":"","reason":""},
 "cities":[{"name":"台北","tagline":"","events":[
   {"date":"12/5–6","weekday":"六日","title":"","time":"","venue":"","category":"","price":"","recommended":true,"reason":"","url":"https://...",
    "food":[{"name":"","kind":"小吃","note":"","url":"https://..."}]}]}],
 "noData":["基隆"]}
```
