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

# 名片夾（`cards/`）

名片資料查詢 App，同樣可在 iPhone Safari「加入主畫面」安裝。網址：本站網址後加 `/cards/`。

- **拍名片自動辨識**：用 Tesseract.js（繁中＋英文）在手機上辨識，自動填入姓名、職稱、公司、手機、電話、傳真、Email、網站、LINE、地址
- **快速查詢**：同時搜尋所有欄位，可只輸入電話後幾碼；標籤篩選；依最近新增／姓名（筆劃）／公司排序
- **一鍵聯絡**：撥打、簡訊、Email、地址開地圖、存入 iPhone 聯絡人（.vcf）
- **資料只存在手機**（IndexedDB），可匯出／匯入 JSON 備份（含照片）
- 第一次辨識需連網下載模型（約 10 MB），之後可離線使用
