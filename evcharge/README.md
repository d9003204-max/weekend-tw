# 找充電 v1.3.0

電動車充電站 PWA：開啟即定位，列出附近充電站並**依距離由近到遠排序**，顯示即時可用的充電槍數。iPhone Safari「加入主畫面」即可當 App 使用。純前端，不需要後端或帳號。

## 功能
- **好上手**：第一次開啟有兩步驟引導（選字體大小、選我的車接頭）；按鈕與點擊區都在 48 px 以上，底部五個分頁：附近／地圖／沿途／我的車／更多
- **字體五段可調**（小、標準、大、特大、超大）：右上角 **Aa** 隨時調整並即時預覽，大字體時卡片自動改為上下排列；另有**高對比**模式、深色模式
- **附近充電站**：依距離排序（也可依空槍多、功率高），前三名標示名次；範圍 1～20 km，範圍內少於 3 站自動擴大
- **即時空槍數**（台灣）：串接交通部 TDX「綠色運輸－充電樁」各縣市＋國道服務區資料，綠色＝有空槍、橘色＝全部使用中、紅色＝故障；每 60 秒自動更新
- **民間業者一併列出並標註公司**：每站顯示 🏢 營運公司（Tesla、EVOASIS 源點、U-POWER、YES!來電、iCharging、EVALUE 拓連、各車廠等），公有站標示公營／公辦民營；「營運商」選單可只看民營、公有或某一家
- **篩選**：🚗 適合我的車（依設定的接頭）、有空槍、快充 DC、慢充 AC、營業中、免費、公有、★ 收藏
- **接頭標示**：CCS1、CCS2、Tesla TPC、CHAdeMO、J1772、Type 2，標示快充／慢充、功率與槍數，適合我的車的接頭加外框
- **詳細頁**：每種接頭的即時狀態（每支槍一個色點）、充電費、停車費、營業時間、樓層、使用限制、付款方式、電話、照片；Google／Apple／Waze 導航、街景、收藏、分享
- **地圖**：圖釘直接顯示空槍數或最大功率；長按任一點或「搜尋這個區域」找那附近的充電站
- **目的地搜尋**：輸入地點（邊打邊提示、最近搜尋），找目的地附近的充電站
- **沿途充電站**：輸入出發地與目的地，列出路線兩側 1／2／5 km 內的充電站，依沿途距離排序，可只看快充／適合我的車，並依車子續航提示最長間隔
- **我的車**：常見車款一鍵帶入電池容量，設定接頭、慢充／快充上限、電耗
- **充電試算**：目前電量→目標電量、充電樁功率、費率（元/度、元/分、元/時）→ 預估時間、費用、充入度數、可多跑幾公里（快充高電量降速已估入）；詳細頁可一鍵帶入該站功率
- **充電紀錄**：記下每次充電的度數與花費，自動算本月次數、度數、花費、平均每度與每公里成本；可匯出 CSV
- 離線可開啟（顯示上次結果）；有新版本時提示「立即更新」
- 主畫面捷徑（Android）：地圖（`?tab=map`）、沿途（`?tab=route`）、我的車（`?tab=car`）；分享地點 `?at=緯度,經度&n=名稱`

## 資料來源
| 用途 | 服務 | 備註 |
|---|---|---|
| 充電站、充電槍、即時狀態（台灣） | 交通部 TDX `/api/basic/v1/EV/{Station,Connector,ConnectorLiveStatus}/City/{縣市}`、`…/Freeway/ServiceArea` | 在「更多」填入 TDX「基礎會員」（免費，每支金鑰每分鐘 5 次，App 與整理程式會自動控制頻率）的 Client Id／Secret；同網站的「找車位」已設定金鑰時自動沿用；未填時嘗試未登入查詢（次數有限） |
| 充電站位置與接頭（全球） | OpenStreetMap（Overpass API，4 個鏡像自動切換） | 免金鑰，補足 TDX 沒有的站 |
| 民間充電站（選用） | Open Charge Map API | 在「更多」填入免費 API Key 才會查詢；收錄較多民間充電網路，CC BY 4.0 |
| 地址反查、地點搜尋 | Nominatim、Photon | |
| 沿途路線 | OSRM（router.project-osrm.org） | |
| 地圖 | Leaflet 1.9.4（BSD-2，`vendor/leaflet/`）、© OpenStreetMap 圖磚 | |

**營運公司辨識**：TDX 的 `OperatorID` 是統一編號，`build.py` 向經濟部商工登記公示資料查詢公司名稱存成 `data/operators.json`（新統編才查）。顯示時先比對 TDX 充電槍附的營運商 App／網站連結、OSM 的 `brand`／`network`／`operator`、Open Charge Map 的 `OperatorInfo`、站名，對照 `app.js` 的 `BRANDS` 清單；比對不到時顯示原始營運商文字，或依 TDX `OperationType` 標示「公營／公辦民營／民營業者（未註明公司）」。新增業者只要在 `BRANDS` 加一行。

**內建資料**：`data/build.py` 會產生 `data/osm.json`（全台 OSM 充電站）與 `data/tdx/{縣市}.json`（TDX 站點與充電槍清單，需環境變數 `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET`）。App 在台灣時優先讀這些檔案（不必等 Overpass、TDX 清單也不需使用者金鑰），檔案不存在或過期才即時查詢；即時空槍數一律即時查詢。

同一站在 OSM 與 TDX 都有時（70 m 內）合併成一筆，以 TDX 為主，補上 OSM 的品牌、營業時間、接頭功率。TDX 站點與充電槍清單快取 1 天、即時狀態 55 秒。即時狀態依 `ConnectorID` 對應到充電槍清單裡的站點。

## 授權與聲明
- `data/osm.json` 為 OpenStreetMap 衍生資料庫，依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 授權釋出，© OpenStreetMap contributors
- `data/tdx/*.json` 來自交通部 TDX，依政府資料開放授權條款第 1 版
- Open Charge Map 資料大多為 CC BY 4.0；Leaflet 為 BSD-2（`vendor/leaflet/LICENSE`）
- 地圖圖磚、Nominatim、Photon、OSRM 使用公用免費伺服器，僅適合小量使用；使用人數變多時需改用付費或自架服務
- 本 App 與各充電營運商、車廠及資料提供單位無關；營運公司名稱僅用於標示營運者，商標權屬各公司所有

## 隱私
沒有帳號與追蹤。查詢時會把大概位置送到上述服務；我的車、收藏、充電紀錄、TDX 金鑰只存在使用者手機的 localStorage（`ev_` 開頭）。

## 發佈新版本
改 `app.js` 的 `VERSION`／`RELEASED`／`CHANGELOG`、`sw.js` 的 `VERSION`、`index.html` 的 `app.js?v=` 三處為同一版本號，合併到 main 即可。
