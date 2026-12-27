# 車泊地圖 v1.2.0

全台車泊點 PWA：開啟即定位，列出附近可車泊的地點，依「車床天地特約／一般」分類，再依廁所、水源、淋浴、電源、搭帳、雨棚、免費等條件篩選。iPhone Safari「加入主畫面」即可當 App 使用。

## 功能
- 開啟自動定位，依距離排序（10／30／50／100 km 或不限），範圍內沒有時列出最近 10 處
- 分類：全部／車床天地特約／一般／收藏；類型：車泊與澡點、只看可車泊、只看澡點、住宿露營、特約餐飲、特約店家
- 地區（北中南東離島 → 縣市 → 鄉鎮市區）、關鍵字搜尋、清單與地圖切換
- 距離：清單優先顯示開車距離與時間（OSRM 路線估算），查不到時顯示直線距離；未取得定位時明確標示「非目前位置」並提供開啟定位教學
- 詳細頁：Google／Apple 地圖導航、撥打電話、特約內容、今晚天氣與日落、分享、收藏
- 自建泊點（長按地圖或按「新增泊點」）、備份匯出匯入、車泊守則與緊急電話
- 離線可開啟（Service Worker 快取），離線時顯示提示；地圖圖磚最多快取 600 張
- 新版本背景下載，畫面上方提示「立即更新」才切換
- 首次使用導覽、關於頁（隱私、免責、更新紀錄）、分享 App、泊點分享連結（`?spot=id`）
- 主畫面捷徑（Android）：附近特約棧點（`?cat=partner&kind=park`）、附近澡點（`?kind=bath`）
- 指定中心點（`?at=緯度,經度&n=名稱`）：「週末去哪玩」活動卡的「🚐 車泊」用來查活動場地附近的泊點；按「重新定位」改回目前位置

## 資料
`data/spots.json` 由 `data/build.py` 從車床天地公開的 Google 我的地圖轉出：
- 特約地圖 https://lihi.cc/0gOg6
- 車床總圖 https://lihi.cc/PFepV（取「泊點」「澡點(參考)」「宿店 - 露營區 - 注意點」圖層）

鄉鎮市區以內政部 1:1 萬鄉鎮界線（npm 套件 taiwan-atlas）做點落區判斷，落在海上的漁港、海灘取最近鄉鎮。

**自動更新**：`.github/workflows/update-carcamp.yml` 每週四 03:41（台灣時間）執行 `build.py`，資料有變化才 commit，GitHub Pages 隨即重新發佈；也可在 GitHub 的 Actions 頁面按「Run workflow」手動更新。
安全機制：新資料筆數比原本少超過 20% 會中止（避免地圖暫時異常把資料清空）；內容沒變化時維持原版本日期。泊點 id 由名稱＋座標產生，改名時以 `alias` 對照表自動搬移使用者收藏。

手動更新：`python3 carcamp/data/build.py`（需能連到 www.google.com 與 registry.npmjs.org），再 commit `spots.json`。

## 發佈新版本
改 `app.js` 的 `VERSION`／`RELEASED`／`CHANGELOG`、`sw.js` 的 `VERSION`、`index.html` 的 `app.js?v=` 三處為同一版本號，合併到 main 即可；使用者下次開啟會看到更新提示。
設施由說明文字自動判讀；特約棧點依通規視為提供水廁。資料著作權屬車床天地與原貢獻者，公開散布前請先取得同意。

## 第三方
Leaflet 1.9.4（BSD-2，`vendor/leaflet/`）、地圖圖磚 © OpenStreetMap、天氣 Open-Meteo、開車距離 OSRM（router.project-osrm.org）、鄉鎮界線 taiwan-atlas（MIT，資料來源內政部）。
