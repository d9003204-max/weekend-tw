/* 農民曆推算引擎
 * - 節氣、朔日：以天文演算法（Meeus《天文算法》）即時計算，台灣時間（UTC+8）
 * - 農曆：冬至所在為十一月，無中氣之月置閏（現行農曆規則）
 * - 干支：年柱以立春換年，月柱以節換月，日柱連續六十甲子，時柱五鼠遁（子初換日）
 * - 建除十二神、黃道黑道十二值神、二十八宿、沖煞、彭祖百忌、胎神、吉神方位
 * - 宜忌：依《協紀辨方書》建除十二神為本，再以主要吉神、凶煞增減，並套用彭祖百忌
 * 支援 1901–2099 年。
 */
(function (root) {
  "use strict";

  const GAN = "甲乙丙丁戊己庚辛壬癸".split("");
  const ZHI = "子丑寅卯辰巳午未申酉戌亥".split("");
  const SX = "鼠牛虎兔龍蛇馬羊猴雞狗豬".split("");
  const WX = "木火土金水".split("");
  const GAN_WX = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
  const ZHI_WX = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
  const WEEK = "日一二三四五六".split("");
  const NAYIN = ["海中金", "爐中火", "大林木", "路旁土", "劍鋒金", "山頭火", "澗下水", "城頭土", "白蠟金", "楊柳木",
    "泉中水", "屋上土", "霹靂火", "松柏木", "長流水", "沙中金", "山下火", "平地木", "壁上土", "金箔金",
    "覆燈火", "天河水", "大驛土", "釵釧金", "桑柘木", "大溪水", "沙中土", "天上火", "石榴木", "大海水"];
  const TERMS = ["小寒", "大寒", "立春", "雨水", "驚蟄", "春分", "清明", "穀雨", "立夏", "小滿", "芒種", "夏至",
    "小暑", "大暑", "立秋", "處暑", "白露", "秋分", "寒露", "霜降", "立冬", "小雪", "大雪", "冬至"];
  const LMONTH = ["", "正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  const LDAY = ["", "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
    "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
    "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];

  const mod = (a, n) => ((a % n) + n) % n;
  const rad = d => d * Math.PI / 180;
  const sin = d => Math.sin(rad(d));
  const pad = n => String(n).padStart(2, "0");

  /* ---------------- 日期與天文 ---------------- */
  // 公曆日期 → 儒略日數（整數，當日中午）
  function jdn(y, m, d) {
    const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  }
  function fromJdn(n) {
    const a = n + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(146097 * b / 4);
    const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
    return { y: 100 * b + d - 4800 + Math.floor(m / 10), m: m + 3 - 12 * Math.floor(m / 10), d: e - Math.floor((153 * m + 2) / 5) + 1 };
  }
  // ΔT（秒），Espenak & Meeus 多項式
  function deltaT(y) {
    let t;
    if (y < 1920) { t = y - 1900; return -2.79 + 1.494119 * t - 0.0598939 * t * t + 0.0061966 * t ** 3 - 0.000197 * t ** 4; }
    if (y < 1941) { t = y - 1920; return 21.20 + 0.84493 * t - 0.0761 * t * t + 0.0020936 * t ** 3; }
    if (y < 1961) { t = y - 1950; return 29.07 + 0.407 * t - t * t / 233 + t ** 3 / 2547; }
    if (y < 1986) { t = y - 1975; return 45.45 + 1.067 * t - t * t / 260 - t ** 3 / 718; }
    if (y < 2005) { t = y - 2000; return 63.86 + 0.3345 * t - 0.060374 * t * t + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5; }
    if (y < 2050) { t = y - 2000; return 62.92 + 0.32217 * t + 0.005589 * t * t; }
    return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y);
  }
  const jdeToUT = jde => jde - deltaT(2000 + (jde - 2451545) / 365.25) / 86400;
  // 力學時 → 台灣民用日（儒略日數）與時分
  // 1929 年以前中國曆法採北京地方平時（東經 116°25′，UTC+7:45:40）
  function local(jde) {
    const ut = jdeToUT(jde);
    const tz = ut < 2425612.5 ? (116 + 25 / 60) / 360 : 8 / 24; // 2425612.5 = 1929-01-01
    const x = ut + 0.5 + tz, dn = Math.floor(x);
    let min = Math.round((x - dn) * 1440), day = dn;
    if (min >= 1440) { min -= 1440; day++; }
    return { dn: day, hm: pad(Math.floor(min / 60)) + ":" + pad(min % 60) };
  }
  // 太陽視黃經（度）：VSOP87 地球黃經簡表（Meeus 附錄三）＋章動＋光行差
  const VSOP_L = [
    [[175347046, 0, 0], [3341656, 4.6692568, 6283.07585], [34894, 4.6261, 12566.1517], [3497, 2.7441, 5753.3849], [3418, 2.8289, 3.5231], [3136, 3.6277, 77713.7715], [2676, 4.4181, 7860.4194], [2343, 6.1352, 3930.2097], [1324, 0.7425, 11506.7698], [1273, 2.0371, 529.691], [1199, 1.1096, 1577.3435], [990, 5.233, 5884.927], [902, 2.045, 26.298], [857, 3.508, 398.149], [780, 1.179, 5223.694], [753, 2.533, 5507.553], [505, 4.583, 18849.228], [492, 4.205, 775.523], [357, 2.92, 0.067], [317, 5.849, 11790.629], [284, 1.899, 796.298], [271, 0.315, 10977.079], [243, 0.345, 5486.778], [206, 4.806, 2544.314], [205, 1.869, 5573.143], [202, 2.458, 6069.777], [156, 0.833, 213.299], [132, 3.411, 2942.463], [126, 1.083, 20.775], [115, 0.645, 0.98], [103, 0.636, 4694.003], [102, 0.976, 15720.839], [102, 4.267, 7.114], [99, 6.21, 2146.17], [98, 0.68, 155.42], [86, 5.98, 161000.69], [85, 1.3, 6275.96], [85, 3.67, 71430.7], [80, 1.81, 17260.15], [79, 3.04, 12036.46], [75, 1.76, 5088.63], [74, 3.5, 3154.69], [74, 4.68, 801.82], [70, 0.83, 9437.76], [62, 3.98, 8827.39], [61, 1.82, 7084.9], [57, 2.78, 6286.6], [56, 4.39, 14143.5], [56, 3.47, 6279.55], [52, 0.19, 12139.55], [52, 1.33, 1748.02], [51, 0.28, 5856.48], [49, 0.49, 1194.45], [41, 5.37, 8429.24], [41, 2.4, 19651.05], [39, 6.17, 10447.39], [37, 6.04, 10213.29], [37, 2.57, 1059.38], [36, 1.71, 2352.87], [36, 1.78, 6812.77], [33, 0.59, 17789.85], [30, 0.44, 83996.85], [30, 2.74, 1349.87], [25, 3.16, 4690.48]],
    [[628331966747, 0, 0], [206059, 2.678235, 6283.07585], [4303, 2.6351, 12566.1517], [425, 1.59, 3.523], [119, 5.796, 26.298], [109, 2.966, 1577.344], [93, 2.59, 18849.23], [72, 1.14, 529.69], [68, 1.87, 398.15], [67, 4.41, 5507.55], [59, 2.89, 5223.69], [56, 2.17, 155.42], [45, 0.4, 796.3], [36, 0.47, 775.52], [29, 2.65, 7.11], [21, 5.34, 0.98], [19, 1.85, 5486.78], [19, 4.97, 213.3], [17, 2.99, 6275.96], [16, 0.03, 2544.31], [16, 1.43, 2146.17], [15, 1.21, 10977.08], [12, 2.83, 1748.02], [12, 3.26, 5088.63], [12, 5.27, 1194.45], [12, 2.08, 4694], [11, 0.77, 553.57], [10, 1.3, 6286.6], [10, 4.24, 1349.87], [9, 2.7, 242.73], [9, 5.64, 951.72], [8, 5.3, 2352.87], [6, 2.65, 9437.76], [6, 4.67, 4690.48]],
    [[52919, 0, 0], [8720, 1.0721, 6283.0758], [309, 0.867, 12566.152], [27, 0.05, 3.52], [16, 5.19, 26.3], [16, 3.68, 155.42], [10, 0.76, 18849.23], [9, 2.06, 77713.77], [7, 0.83, 775.52], [5, 4.66, 1577.34], [4, 1.03, 7.11], [4, 3.44, 5573.14], [3, 5.14, 796.3], [3, 6.05, 5507.55], [3, 1.19, 242.73], [3, 6.12, 529.69], [3, 0.31, 398.15], [3, 2.28, 553.57], [2, 4.38, 5223.69], [2, 3.75, 0.98]],
    [[289, 5.844, 6283.076], [35, 0, 0], [17, 5.49, 12566.15], [3, 5.2, 155.42], [1, 4.72, 3.52], [1, 5.3, 18849.23], [1, 5.97, 242.73]],
    [[114, 3.142, 0], [8, 4.13, 6283.08], [1, 3.84, 12566.15]],
    [[1, 3.14, 0]]
  ];
  function sunLon(jde) {
    const tau = (jde - 2451545) / 365250, T = tau * 10;
    let L = 0;
    VSOP_L.forEach((series, n) => {
      let sum = 0;
      for (const [a, b, c] of series) sum += a * Math.cos(b + c * tau);
      L += sum * tau ** n;
    });
    L = L / 1e8 * 180 / Math.PI + 180;              // 地心太陽黃經
    L -= 0.09033 / 3600;                               // FK5 修正
    const om = 125.04452 - 1934.136261 * T, Ls = 280.4665 + 36000.7698 * T, Lm = 218.3165 + 481267.8813 * T;
    const dpsi = (-17.2 * sin(om) - 1.32 * sin(2 * Ls) - 0.23 * sin(2 * Lm) + 0.21 * sin(2 * om)) / 3600; // 章動
    return mod(L + dpsi - 20.4898 / 3600, 360);       // 光行差
  }
  // 某年第 i 個節氣（0=小寒 … 23=冬至）的力學時
  function termJde(y, i) {
    const target = mod(285 + 15 * i, 360);
    let jd = jdn(y, 1, 6) - 0.5 + i * 15.2184;
    for (let k = 0; k < 8; k++) {
      let diff = target - sunLon(jd);
      diff = mod(diff + 180, 360) - 180;
      jd += diff * 365.2422 / 360;
      if (Math.abs(diff) < 1e-7) break;
    }
    return jd;
  }
  // 第 k 個朔（k=0 為 2000-01-06）的力學時
  function newMoonJde(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M = 2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3;
    const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4;
    const F = 160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4;
    const Om = 124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3;
    jde += -0.4072 * sin(Mp) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * Mp) + 0.01039 * sin(2 * F)
      + 0.00739 * E * sin(Mp - M) - 0.00514 * E * sin(Mp + M) + 0.00208 * E * E * sin(2 * M)
      - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
      - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
      - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om) - 0.00007 * sin(Mp + 2 * M)
      + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
      + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
      - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
    const A = [[299.77, 0.107408, 0.000325], [251.88, 0.016321, 0.000165], [251.83, 26.651886, 0.000164],
      [349.42, 36.412478, 0.000126], [84.66, 18.206239, 0.00011], [141.74, 53.303771, 0.000062],
      [207.14, 2.453732, 0.00006], [154.84, 7.30686, 0.000056], [34.52, 27.261239, 0.000047],
      [207.19, 0.121824, 0.000042], [291.34, 1.844379, 0.00004], [161.72, 24.198154, 0.000037],
      [239.56, 25.513099, 0.000035], [331.55, 3.592518, 0.000023]];
    A.forEach(([a, b, c], i) => { jde += c * sin(a + b * k - (i === 0 ? 0.009173 * T2 : 0)); });
    return jde;
  }

  /* ---------------- 節氣、農曆（快取） ---------------- */
  const termCache = {};
  function termsOf(y) {
    if (!termCache[y]) termCache[y] = TERMS.map((name, i) => { const l = local(termJde(y, i)); return { name, i, dn: l.dn, hm: l.hm }; });
    return termCache[y];
  }
  const nmCache = {};
  const nmDn = k => (nmCache[k] !== undefined ? nmCache[k] : (nmCache[k] = local(newMoonJde(k)).dn));

  // 歲：上一年冬至所在月（十一月）起，到本年冬至所在月之前
  const suiCache = {};
  function sui(y) {
    if (suiCache[y]) return suiCache[y];
    const ws1 = termsOf(y - 1)[23].dn, ws2 = termsOf(y)[23].dn;
    let k = Math.floor((ws1 - 2451550.6) / 29.530588861);
    while (nmDn(k) > ws1) k--;
    while (nmDn(k + 1) <= ws1) k++;
    const nm = []; for (let i = 0; i < 16; i++) nm.push(nmDn(k + i));
    let n = 0; while (nm[n + 1] <= ws2) n++;
    const zq = [];
    [y - 1, y].forEach(yy => termsOf(yy).forEach(t => { if (t.i % 2 === 1) zq.push(t.dn); }));
    const hasZq = (a, b) => zq.some(d => d >= a && d < b);
    const months = []; let num = 11, leapDone = false;
    for (let i = 0; i < n; i++) {
      let leap = false;
      if (n === 13 && !leapDone && i > 0 && !hasZq(nm[i], nm[i + 1])) { leap = true; leapDone = true; }
      if (i > 0 && !leap) num = num % 12 + 1;
      months.push({ start: nm[i], days: nm[i + 1] - nm[i], num, leap });
    }
    const first = months.findIndex(mm => mm.num === 1 && !mm.leap);
    months.forEach((mm, i) => { mm.year = i < first ? y - 1 : y; });
    return (suiCache[y] = { months, end: nm[n] });
  }
  function lunarOf(dn) {
    let y = fromJdn(dn).y, s = sui(y);
    if (dn < s.months[0].start) s = sui(--y);
    else if (dn >= s.end) s = sui(++y);
    let i = s.months.length - 1; while (s.months[i].start > dn) i--;
    const mm = s.months[i];
    return { year: mm.year, month: mm.num, leap: mm.leap, day: dn - mm.start + 1, days: mm.days, monthStart: mm.start };
  }
  // 由農曆找公曆（找不到回傳 null）
  function solarOfLunar(year, month, day, leap) {
    for (const yy of [year, year + 1]) {
      const mm = sui(yy).months.find(x => x.year === year && x.num === month && !!x.leap === !!leap);
      if (mm) return day <= mm.days ? mm.start + day - 1 : null;
    }
    return null;
  }

  /* ---------------- 干支 ---------------- */
  const gzIndex = (s, b) => mod(6 * s - 5 * b, 60);
  const gzName = i => GAN[i % 10] + ZHI[i % 12];
  const dayGz = dn => mod(dn - 11, 60);
  // 當日所屬節令（以節的日期換月）
  function jieOf(dn) {
    const y = fromJdn(dn).y;
    const list = [];
    [y - 1, y].forEach(yy => termsOf(yy).forEach(t => { if (t.i % 2 === 0) list.push(t); }));
    let cur = list[0];
    list.forEach(t => { if (t.dn <= dn) cur = t; });
    return cur; // 小寒(0)→丑月，立春(2)→寅月 …
  }
  function pillars(dn) {
    const g = fromJdn(dn);
    const lichun = termsOf(g.y)[2].dn;
    const Y = dn >= lichun ? g.y : g.y - 1;
    const yi = mod(Y - 4, 60);
    const jie = jieOf(dn);
    const mb = mod(jie.i / 2 + 1, 12);
    const firstStem = mod((yi % 10) % 5 * 2 + 2, 10);
    const ms = mod(firstStem + mod(mb - 2, 12), 10);
    return { year: yi, month: gzIndex(ms, mb), day: dayGz(dn), jie, pillarYear: Y };
  }

  /* ---------------- 神煞資料 ---------------- */
  const JIANCHU = ["建", "除", "滿", "平", "定", "執", "破", "危", "成", "收", "開", "閉"];
  const JIANCHU_DESC = {
    建: "一月之首，氣勢剛健。宜出行、上任、拜訪；不宜動土、開倉、嫁娶。",
    除: "除舊佈新之日。宜祭祀、沐浴、掃舍、求醫、解除；不宜嫁娶、遠行。",
    滿: "豐收圓滿之日。宜祭祀、祈福、開市、納財；不宜栽種、動土、上任。",
    平: "平常之日，吉凶參半。宜修補牆垣、鋪路整地；大事宜另擇。",
    定: "安定之日。宜嫁娶、訂婚、入宅、簽約；不宜訴訟、遠行、求醫。",
    執: "執守之日。宜祭祀、修造、捕捉；不宜開市、搬遷、出行、開倉。",
    破: "日值月破，與月建相沖，大事不宜。只宜求醫治病、拆屋破垣。",
    危: "危殆之日，凡事謹慎。宜祭祀、安床；忌登高、行船、遠行。",
    成: "萬事成就之日。嫁娶、開市、入宅、上任皆吉；唯忌訴訟。",
    收: "收成之日。宜納財、收帳、入學、捕捉；不宜出行、安葬、放債。",
    開: "開通之日。宜開市、嫁娶、入學、上任、動土；忌安葬、破土。",
    閉: "閉藏之日。宜塞穴、修牆、收藏；忌開市、出行、求醫、動土。"
  };
  const TIANSHEN = ["青龍", "明堂", "天刑", "朱雀", "金匱", "天德", "白虎", "玉堂", "天牢", "玄武", "司命", "勾陳"];
  const TIANSHEN_GOOD = [1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 0];
  const TIANSHEN_DESC = {
    青龍: "天乙星，黃道吉神。所作必成，所求皆得。",
    明堂: "貴人星，黃道吉神。利見貴人，作事必成。",
    天刑: "天刑星，黑道凶神。利於出師，其餘不宜，尤忌詞訟。",
    朱雀: "天訟星，黑道凶神。利公事，常人用之多口舌是非。",
    金匱: "福德星，黃道吉神。宜嫁娶、求財、開市。",
    天德: "寶光星，黃道吉神。作事有成，利於出行。",
    白虎: "天殺星，黑道凶神。宜祭祀、畋獵，其餘皆忌。",
    玉堂: "少微星，黃道吉神。宜求財、入宅、開市、上任。",
    天牢: "鎮神星，黑道凶神。凡事多阻滯，不宜興作。",
    玄武: "天獄星，黑道凶神。防盜防騙，忌詞訟、博戲。",
    司命: "鳳輦星，黃道吉神。白天（寅至申時）用事大吉，夜間不吉。",
    勾陳: "地獄星，黑道凶神。忌動土、安葬、移徙。"
  };
  const tianshenAt = (startBranch, b) => mod(b - mod((startBranch % 6) * 2 + 8, 12), 12);

  const XIU = [
    ["角", "木", "蛟", 1, "宜嫁娶、修造、出行、開市；忌安葬。"],
    ["亢", "金", "龍", 0, "宜播種、買賣；忌嫁娶、安葬、修造。"],
    ["氐", "土", "貉", 0, "宜栽種、置產；忌嫁娶、出行、安葬。"],
    ["房", "日", "兔", 1, "宜嫁娶、祭祀、修造、開市、安葬。"],
    ["心", "月", "狐", 0, "宜祭祀、捕捉；忌嫁娶、修造、安葬、出行。"],
    ["尾", "火", "虎", 1, "宜嫁娶、修造、開市、安葬。"],
    ["箕", "水", "豹", 1, "宜修造、動土、開市、安葬。"],
    ["斗", "木", "獬", 1, "宜修造、開市、入學、安葬。"],
    ["牛", "金", "牛", 0, "宜祭祀、牧養；忌嫁娶、修造、開市。"],
    ["女", "土", "蝠", 0, "宜學藝；忌嫁娶、安葬、詞訟。"],
    ["虛", "日", "鼠", 0, "宜祭祀、沐浴；忌嫁娶、修造、開市、安葬。"],
    ["危", "月", "燕", 0, "宜祭祀；忌登高、行船、安葬、修造。"],
    ["室", "火", "豬", 1, "宜嫁娶、修造、入宅、開市、安葬。"],
    ["壁", "水", "貐", 1, "宜嫁娶、修造、入宅、開市、安葬。"],
    ["奎", "木", "狼", 0, "宜修造、出行；忌開市、安葬。"],
    ["婁", "金", "狗", 1, "宜嫁娶、修造、入宅、開市。"],
    ["胃", "土", "雉", 1, "宜嫁娶、修造、開市、安葬。"],
    ["昴", "日", "雞", 0, "宜祭祀；忌嫁娶、修造、安葬。"],
    ["畢", "月", "烏", 1, "宜嫁娶、修造、入宅、開市、安葬。"],
    ["觜", "火", "猴", 0, "宜祭祀；忌嫁娶、修造、安葬。"],
    ["參", "水", "猿", 1, "宜修造、出行、開市；忌嫁娶、安葬。"],
    ["井", "木", "犴", 1, "宜修造、開市、入學；忌安葬。"],
    ["鬼", "金", "羊", 0, "宜安葬、祭祀；忌嫁娶、修造。"],
    ["柳", "土", "獐", 0, "宜祭祀；忌嫁娶、修造、開市、安葬。"],
    ["星", "日", "馬", 0, "宜修造、栽種；忌嫁娶、安葬。"],
    ["張", "月", "鹿", 1, "宜嫁娶、修造、入宅、開市、安葬。"],
    ["翼", "火", "蛇", 0, "宜栽種；忌嫁娶、修造、安葬。"],
    ["軫", "水", "蚓", 1, "宜嫁娶、修造、出行、開市、安葬。"]
  ];
  const xiuOf = dn => mod(dn + 11, 28);

  const PENGZU_GAN = ["甲不開倉財物耗散", "乙不栽植千株不長", "丙不修灶必見災殃", "丁不剃頭頭必生瘡", "戊不受田田主不祥",
    "己不破券二比並亡", "庚不經絡織機虛張", "辛不合醬主人不嘗", "壬不汲水更難提防", "癸不詞訟理弱敵強"];
  const PENGZU_ZHI = ["子不問卜自惹禍殃", "丑不冠帶主不還鄉", "寅不祭祀神鬼不嘗", "卯不穿井水泉不香", "辰不哭泣必主重喪",
    "巳不遠行財物伏藏", "午不苫蓋屋主更張", "未不服藥毒氣入腸", "申不安床鬼祟入房", "酉不會客醉坐顛狂",
    "戌不吃犬作怪上床", "亥不嫁娶不利新郎"];
  const PENGZU_GAN_ACT = ["開倉", "栽種", "作灶", "理髮", "置產", null, "經絡", "醞釀", "開井", "詞訟"];
  const PENGZU_ZHI_ACT = ["問卜", "冠笄", "祭祀", "開井", null, "出行", "蓋屋", "求醫", "安床", "會親友", null, "嫁娶"];

  const TAI = ["占門碓 外東南", "碓磨廁 外東南", "廚灶爐 外正南", "倉庫門 外正南", "房床栖 外正南", "占門床 外正南", "占碓磨 外正南", "廚灶廁 外西南", "倉庫爐 外西南", "房床門 外西南", "占門栖 外西南", "碓磨床 外西南", "廚灶碓 外西南", "倉庫廁 外正西", "房床爐 外正西", "占大門 外正西", "碓磨栖 外正西", "廚灶床 外正西", "倉庫碓 外西北", "房床廁 外西北", "占門爐 外西北", "碓磨門 外西北", "廚灶栖 外西北", "倉庫床 外西北", "房床碓 外正北", "占門廁 外正北", "碓磨爐 外正北", "廚灶門 外正北", "倉庫栖 外正北", "占房床 房內北", "占門碓 房內北", "碓磨廁 房內北", "廚灶爐 房內北", "倉庫門 房內北", "房床栖 房內中", "占門床 房內中", "占碓磨 房內南", "廚灶廁 房內南", "倉庫爐 房內南", "房床門 房內西", "占門栖 房內東", "碓磨床 房內東", "廚灶碓 房內東", "倉庫廁 房內東", "房床爐 房內中", "占大門 外東北", "碓磨栖 外東北", "廚灶床 外東北", "倉庫碓 外東北", "房床廁 外東北", "占門爐 外東北", "碓磨門 外正東", "廚灶栖 外正東", "倉庫床 外正東", "房床碓 外正東", "占門廁 外正東", "碓磨爐 外東南", "廚灶門 外東南", "倉庫栖 外東南", "占房床 外東南"];

  // 吉神方位（依日干／時干）
  const POS = {
    喜神: ["東北", "西北", "西南", "正南", "東南", "東北", "西北", "西南", "正南", "東南"],
    財神: ["東北", "東北", "西南", "西南", "正北", "正北", "正東", "正東", "正南", "正南"],
    福神: ["正北", "西南", "西北", "東南", "東北", "正北", "西南", "西北", "東南", "東北"],
    陽貴: ["西南", "西南", "正西", "西北", "東北", "正北", "正南", "東北", "正東", "東南"],
    陰貴: ["東北", "正北", "西北", "正西", "西南", "西南", "東北", "正南", "東南", "正東"]
  };
  const SHA_DIR = b => ["南", "東", "北", "西"][b % 4]; // 申子辰煞南、巳酉丑煞東、寅午戌煞北、亥卯未煞西

  /* ---------------- 宜忌詞彙與解釋 ---------------- */
  const ACTS = {
    祭祀: "祭拜祖先、神明，祭典法會。", 祈福: "向神明祈求福佑、許願、還願。", 求嗣: "祈求子嗣、求子。",
    開光: "神像、佛像、神主牌點眼開光。", 解除: "清掃宅舍、除災解厄、收驚、制煞。", 沐浴: "齋戒沐浴、淨身。",
    嫁娶: "結婚、迎娶、宴客。", 納采: "訂婚、文定、送聘、提親。", 冠笄: "成年禮（男子加冠、女子上頭）。",
    會親友: "拜訪親友、聚會、宴請。", 出行: "出遠門、旅行、出差。", 上任: "就職、新職報到、到任。",
    入學: "拜師、入學、開始學習技藝。", 裁衣: "裁製新衣、嫁衣、壽衣。", 移徙: "搬家、遷移。",
    入宅: "遷入新居、入厝。", 安床: "安置新床、移動床位。", 修造: "修繕、裝潢、興建陽宅。",
    動土: "陽宅建築破土、開工動工。", 上樑: "安裝屋頂主樑。", 蓋屋: "蓋屋頂、搭棚架。", 安門: "安裝大門、換門。",
    作灶: "安灶、修灶、更換爐具。", 開井: "鑿井、挖池塘。", 開渠: "開通水道、排水溝。",
    開市: "開業、開張、新年開工。", 立券: "簽訂合約、買賣契約。", 交易: "買賣、成交、談生意。",
    納財: "收帳、收租、進貨、購入財物。", 開倉: "出貨、放款、開倉出財。", 置產: "購置田地、房產。",
    栽種: "種植、插秧、移植花木。", 牧養: "購置或飼養家畜、寵物。", 經絡: "紡織、牽線、安裝機具線路。",
    醞釀: "釀酒、製醬、醃漬。", 求醫: "就醫、治病、手術、服藥。", 針灸: "針灸、刺血等療法。",
    理髮: "剃頭、剪髮（含嬰兒剃胎毛）。", 掃舍: "大掃除、清潔房屋。", 修飾垣牆: "修補牆壁、粉刷。",
    平治道塗: "鋪路、整地。", 破屋壞垣: "拆除房屋、牆垣。", 塞穴: "堵塞洞穴、修補漏洞、防治鼠蟻。",
    捕捉: "撲滅害蟲、捕捉蟲鼠。", 畋獵: "打獵、捕魚。", 安葬: "埋葬、下葬、晉塔。",
    破土: "陰宅（墓地）動土開挖。", 啟攢: "撿骨、遷葬。", 除服: "脫下喪服、除靈、合爐。",
    詞訟: "打官司、訴訟、談判。", 乘船: "搭船、行船。", 登高: "登山、高處作業。", 問卜: "占卜、問事。",
    放債: "借錢給人、放款。"
  };
  const ACT_ORDER = Object.keys(ACTS);
  const ALLBAD = ["嫁娶", "納采", "開市", "立券", "交易", "入宅", "移徙", "出行", "上任", "修造", "動土", "上樑", "安葬", "破土", "置產", "安床"];

  const BASE = {
    建: [["出行", "上任", "會親友", "祈福", "求嗣", "入學", "冠笄"], ["動土", "開倉", "嫁娶", "開井", "安葬", "破土", "乘船"]],
    除: [["祭祀", "祈福", "解除", "沐浴", "掃舍", "求醫", "除服", "塞穴", "捕捉", "安葬", "啟攢"], ["嫁娶", "出行", "上任", "開市"]],
    滿: [["祭祀", "祈福", "開市", "交易", "納財", "裁衣", "會親友", "牧養"], ["栽種", "上任", "動土", "安葬", "破土", "求醫"]],
    平: [["修飾垣牆", "平治道塗", "祭祀"], ["祈福", "求嗣", "栽種", "開渠", "嫁娶", "開市"]],
    定: [["祭祀", "祈福", "嫁娶", "納采", "冠笄", "會親友", "立券", "交易", "牧養", "入宅", "裁衣", "安床", "置產"], ["詞訟", "出行", "求醫", "針灸"]],
    執: [["祭祀", "祈福", "捕捉", "畋獵", "修造", "納采", "求嗣", "立券", "安葬", "破土"], ["開市", "出行", "移徙", "入宅", "開倉", "納財"]],
    破: [["求醫", "破屋壞垣"], ALLBAD],
    危: [["祭祀", "祈福", "安床", "裁衣", "納采"], ["出行", "乘船", "登高", "嫁娶"]],
    成: [["祭祀", "祈福", "嫁娶", "納采", "開市", "交易", "立券", "入學", "上任", "入宅", "移徙", "出行", "修造", "動土", "上樑", "求嗣", "裁衣", "安床", "栽種", "置產", "開光"], ["詞訟"]],
    收: [["祭祀", "納財", "捕捉", "牧養", "入學", "立券", "交易", "栽種", "置產"], ["出行", "安葬", "破土", "針灸", "放債"]],
    開: [["祭祀", "祈福", "嫁娶", "納采", "開市", "交易", "立券", "入學", "上任", "出行", "修造", "動土", "移徙", "入宅", "求嗣", "開光", "栽種", "安門"], ["安葬", "破土", "啟攢"]],
    閉: [["塞穴", "修飾垣牆", "安葬", "破土"], ["開市", "出行", "上任", "求醫", "針灸", "動土", "開渠", "嫁娶"]]
  };

  const GROUP = { 0: "申子辰", 1: "巳酉丑", 2: "寅午戌", 3: "亥卯未" };
  const byGroup = (m, map) => map[GROUP[m % 4]];
  const hasCh = (s, ch) => s.indexOf(ch) >= 0;

  // 吉神：[名稱, 判斷函式, 加入宜, 分數, 說明]
  function goodGods(ctx) {
    const { m, ds, db, season, o, lunar } = ctx;
    const G = GAN[ds], Z = ZHI[db], gz = G + Z;
    const list = [];
    const add = (name, ok, yi, pts, desc, de) => { if (ok) list.push({ name, yi, pts, desc, de: !!de }); };
    const TD = "巳庚丁申壬辛亥甲癸寅丙乙"[m], TDH = "申乙壬巳丁丙寅己戊亥辛庚"[m];
    add("天德", TD === G || TD === Z, ["祭祀", "祈福", "上任", "修造", "動土", "求嗣"], 8, "天之福德，百事可用，能化解凶煞。", 1);
    add("月德", byGroup(m, { 寅午戌: "丙", 申子辰: "壬", 亥卯未: "甲", 巳酉丑: "庚" }) === G, ["祭祀", "祈福", "上任", "修造", "動土", "求嗣"], 8, "月之福德，宜興作百事，能化解凶煞。", 1);
    add("天德合", TDH === G || TDH === Z, ["祭祀", "祈福", "修造", "入學"], 4, "與天德相合，福力次之。", 1);
    add("月德合", byGroup(m, { 寅午戌: "辛", 申子辰: "丁", 亥卯未: "己", 巳酉丑: "乙" }) === G, ["祭祀", "祈福", "修造", "入學"], 4, "與月德相合，百事可用。", 1);
    add("天赦", ["戊寅", "甲午", "戊申", "甲子"][season] === gz, ["祭祀", "祈福", "解除", "求醫"], 8, "上天赦罪之日，宜祈福、消災、解厄。");
    add("天恩", ["甲子", "乙丑", "丙寅", "丁卯", "戊辰", "己卯", "庚辰", "辛巳", "壬午", "癸未", "己酉", "庚戌", "辛亥", "壬子", "癸丑"].includes(gz), ["祭祀", "祈福"], 3, "上天施恩之日，宜施恩惠、祈福。");
    add("月恩", "甲辛丙丁庚己戊辛壬癸庚乙"[m] === G, ["祭祀", "祈福", "上任", "入學", "修造"], 3, "月中受恩之日，宜興造、求恩。");
    add("四相", ["丙丁", "戊己", "壬癸", "甲乙"][season].includes(G), ["修造", "栽種"], 2, "四時王相之日，宜修造、栽種。");
    add("時德", "午辰子寅"[season] === Z, ["會親友", "祈福"], 2, "四時之德，宜慶賀、宴會。");
    add("天喜", ZHI[mod(m + 8, 12)] === Z, ["嫁娶", "納采", "會親友"], 3, "喜慶之神，宜婚嫁、喜事。");
    add("生氣", ZHI[mod(m + 10, 12)] === Z, ["修造", "動土", "栽種"], 2, "生氣之日，宜修造、種植。");
    add("驛馬", byGroup(m, { 申子辰: "寅", 寅午戌: "申", 巳酉丑: "亥", 亥卯未: "巳" }) === Z, ["出行", "移徙", "上任"], 2, "主遷動，宜出行、搬遷、赴任。");
    add("天馬", ZHI[mod(m * 2 + 2, 12)] === Z, ["出行", "移徙"], 1, "宜出行、遷移。");
    add("三合", GROUP[m % 4].includes(Z) && db !== m, ["嫁娶", "納采", "交易", "立券", "會親友", "開市"], 3, "日支與月建三合，宜和合之事。");
    add("六合", mod(m + db, 12) === 1, ["嫁娶", "納采", "交易", "立券", "會親友"], 3, "日支與月建六合，宜婚姻、交易。");
    add("母倉", ["亥子", "寅卯", "辰戌丑未", "申酉"][season].includes(Z), ["牧養", "栽種", "納財"], 2, "養育之日，宜納畜、種植。");
    return list;
  }
  // 凶煞：[名稱, 判斷, 忌, 分數, 強度(2=德不能制), 說明]
  function badGods(ctx) {
    const { m, ds, db, season, o, lunar, yb, dn } = ctx;
    const G = GAN[ds], Z = ZHI[db], gz = G + Z;
    const list = [];
    const add = (name, ok, ji, pts, strong, desc) => { if (ok) list.push({ name, ji, pts, strong: !!strong, desc }); };
    add("月破", db === mod(m + 6, 12), [], 0, 1, "日支沖月建，大事不宜。");
    add("歲破", db === mod(yb + 6, 12), ["嫁娶", "入宅", "移徙", "出行", "修造", "動土", "安葬", "上樑"], 15, 1, "日支沖太歲，忌興造、遷移、嫁娶。");
    add("月煞", byGroup(m, { 寅午戌: "丑", 申子辰: "未", 亥卯未: "戌", 巳酉丑: "辰" }) === Z, ["修造", "動土", "上樑", "嫁娶", "移徙", "入宅"], 4, 0, "月中殺神，忌興造、嫁娶、遷移。");
    add("劫煞", byGroup(m, { 寅午戌: "亥", 申子辰: "巳", 亥卯未: "申", 巳酉丑: "寅" }) === Z, ["出行", "嫁娶", "移徙", "修造"], 4, 0, "主劫奪，忌出行、嫁娶、營造。");
    add("災煞", byGroup(m, { 寅午戌: "子", 申子辰: "午", 亥卯未: "酉", 巳酉丑: "卯" }) === Z, ["出行", "修造", "動土", "求醫"], 4, 0, "主災病，忌出行、修造、求醫。");
    add("月刑", "卯戌巳子辰申午丑寅酉未亥"[m] === Z, ["嫁娶", "出行", "上任", "詞訟"], 3, 0, "月建所刑，忌嫁娶、赴任。");
    add("月厭", ZHI[mod(12 - m, 12)] === Z, ["嫁娶", "出行", "移徙", "會親友"], 3, 0, "陰建之辰，忌嫁娶、遠行。");
    add("厭對", ZHI[mod(18 - m, 12)] === Z, ["嫁娶", "納采"], 2, 0, "月厭所對，忌嫁娶。");
    add("四廢", [["庚申", "辛酉"], ["壬子", "癸亥"], ["甲寅", "乙卯"], ["丙午", "丁巳"]][season].includes(gz), ["嫁娶", "開市", "出行", "修造", "動土", "上任", "立券", "入宅", "移徙", "安床"], 15, 1, "四時休廢、氣衰無力之日，百事不宜。");
    add("往亡", "戌丑寅巳申亥卯午酉子辰未"[m] === Z, ["出行", "嫁娶", "移徙", "上任", "入宅", "求醫"], 6, 1, "往而不返之日，忌出行、遷移、赴任。");
    add("歸忌", "寅子丑"[m % 3] === Z, ["移徙", "入宅", "嫁娶", "出行"], 4, 1, "忌遠行歸家、搬遷、娶婦。");
    add("受死", "戌辰亥巳子午丑未寅申卯酉"[o] === Z, ["嫁娶", "開市", "出行", "移徙", "入宅", "上任", "修造", "動土", "安床", "立券", "求醫"], 12, 1, "百事忌用，唯宜捕捉、畋獵。");
    add("天火", "子卯午酉"[o % 4] === Z, ["上樑", "蓋屋", "修造", "作灶"], 3, 0, "忌蓋屋、上樑、作灶。");
    add("重喪", "甲乙己丙丁己庚辛己壬癸己"[o] === G, ["安葬", "破土", "啟攢"], 2, 1, "忌喪葬之事，恐重複有喪。");
    add("血忌", "丑未寅申卯酉辰戌巳亥午子"[o] === Z, ["針灸"], 1, 1, "忌針刺、見血。");
    const nextTerm = termAt(dn + 1);
    add("四離", nextTerm && [5, 11, 17, 23].includes(nextTerm.i), ALLBAD, 25, 1, "春分、夏至、秋分、冬至前一日，氣將離散，諸事不宜。");
    add("四絕", nextTerm && [2, 8, 14, 20].includes(nextTerm.i), ALLBAD, 25, 1, "立春、立夏、立秋、立冬前一日，氣將斷絕，諸事不宜。");
    const yg = { 1: [13], 2: [11], 3: [9], 4: [7], 5: [5], 6: [3], 7: [1, 29], 8: [27], 9: [25], 10: [23], 11: [21], 12: [19] };
    add("楊公忌", (yg[lunar.month] || []).includes(lunar.day), ["開市", "嫁娶", "動土", "出行", "上任", "入宅", "修造", "安葬"], 10, 1, "楊救貧所傳十三忌日，百事避之。");
    add("月忌", [5, 14, 23].includes(lunar.day), ["出行", "嫁娶", "開市", "乘船"], 6, 1, "初五、十四、廿三，俗稱「月忌」，忌出行、婚嫁。");
    add("三娘煞", [3, 7, 13, 18, 22, 27].includes(lunar.day), ["嫁娶", "納采"], 2, 1, "俗傳月老不在之日，忌婚嫁。");
    return list;
  }

  /* ---------------- 節日（台灣） ---------------- */
  const SOLAR_FEST = { "1-1": "元旦", "2-14": "西洋情人節", "2-28": "和平紀念日", "3-8": "婦女節", "3-12": "植樹節", "3-29": "青年節",
    "4-4": "兒童節", "5-1": "勞動節", "8-8": "父親節", "9-28": "教師節", "10-10": "國慶日", "10-25": "臺灣光復節",
    "11-12": "國父誕辰", "12-25": "行憲紀念日・聖誕節" };
  const LUNAR_FEST = { "1-1": "春節", "1-4": "接神", "1-9": "天公生", "1-15": "元宵節", "2-2": "土地公生・頭牙", "2-19": "觀音誕辰",
    "3-3": "玄天上帝誕辰", "3-23": "媽祖誕辰", "4-8": "浴佛節", "5-5": "端午節", "6-24": "關聖帝君誕辰", "7-1": "開鬼門",
    "7-7": "七夕・七娘媽生", "7-15": "中元節", "8-15": "中秋節", "9-9": "重陽節", "10-15": "下元節", "12-8": "臘八",
    "12-16": "尾牙", "12-24": "送神" };
  function festivals(g, lunar, term, dn) {
    const out = [];
    if (SOLAR_FEST[g.m + "-" + g.d]) out.push(SOLAR_FEST[g.m + "-" + g.d]);
    if (g.m === 5 && g.d >= 8 && g.d <= 14 && mod(dn + 1, 7) === 0) out.push("母親節");
    if (!lunar.leap) {
      const k = lunar.month + "-" + lunar.day;
      if (LUNAR_FEST[k]) out.push(LUNAR_FEST[k]);
      if (lunar.month === 7 && lunar.day === lunar.days) out.push("關鬼門");
      if (lunar.month === 12 && lunar.day === lunar.days) out.push("除夕");
    }
    if (term && term.name === "清明") out.push("民族掃墓節");
    return out;
  }
  function termAt(dn) {
    const y = fromJdn(dn).y;
    return termsOf(y).find(t => t.dn === dn) || null;
  }
  function nextTerm(dn) {
    const y = fromJdn(dn).y;
    return termsOf(y).concat(termsOf(y + 1)).find(t => t.dn > dn);
  }
  function prevTerm(dn) {
    const y = fromJdn(dn).y;
    const all = termsOf(y - 1).concat(termsOf(y));
    let p = null; all.forEach(t => { if (t.dn <= dn) p = t; });
    return p;
  }
  const dateOf = dn => { const g = fromJdn(dn); return { ...g, w: mod(dn + 1, 7) }; };

  /* ---------------- 沖煞歲數 ---------------- */
  function chongAges(chongGz, lunarYear) {
    const ages = [];
    for (let age = 1; age <= 120; age++) if (mod(lunarYear - age + 1 - 4, 60) === chongGz) ages.push(age);
    return ages;
  }

  /* ---------------- 每日資料 ---------------- */
  const dayCache = new Map();
  function day(y, m, d) {
    const dn = jdn(y, m, d);
    if (dayCache.has(dn)) return dayCache.get(dn);
    const g = dateOf(dn), p = pillars(dn), lunar = lunarOf(dn);
    const ds = p.day % 10, db = p.day % 12, mb = p.month % 12, yb = p.year % 12;
    const o = mod(mb - 2, 12), season = Math.floor(o / 3);
    const jc = JIANCHU[mod(db - mb, 12)];
    const tsI = tianshenAt(mb, db), ts = TIANSHEN[tsI], huang = !!TIANSHEN_GOOD[tsI];
    const xiu = XIU[xiuOf(dn)];
    const ctx = { m: mb, ds, db, season, o, lunar, yb, dn };
    const goods = goodGods(ctx), bads = badGods(ctx);
    const hasDe = goods.some(x => x.de);

    // 宜忌推演
    const yi = new Map(), ji = new Map();
    const put = (map, a, why) => { if (!ACTS[a]) return; if (!map.has(a)) map.set(a, []); if (!map.get(a).includes(why)) map.get(a).push(why); };
    const [by, bj] = BASE[jc];
    by.forEach(a => put(yi, a, jc + "日"));
    bj.forEach(a => put(ji, a, jc + "日"));
    goods.forEach(gd => gd.yi.forEach(a => { if (jc === "破") return; put(yi, a, gd.name); ji.delete(a); }));
    const suppressed = [];
    bads.forEach(bd => {
      if (!bd.strong && hasDe) { suppressed.push(bd.name); return; }
      bd.ji.forEach(a => { put(ji, a, bd.name); yi.delete(a); });
    });
    const allBad = jc === "破" || bads.some(b => ["四離", "四絕"].includes(b.name));
    if (bads.some(b => b.name === "受死")) { yi.clear(); put(yi, "捕捉", "受死"); put(yi, "畋獵", "受死"); }
    if (allBad) { [...yi.keys()].forEach(a => { if (!["求醫", "破屋壞垣", "祭祀", "沐浴", "掃舍", "解除"].includes(a)) yi.delete(a); }); }
    const pg = PENGZU_GAN_ACT[ds], pz = PENGZU_ZHI_ACT[db];
    [pg, pz].forEach((a, i) => { if (a) { yi.delete(a); put(ji, a, "彭祖百忌"); } });
    const sortActs = map => [...map.keys()].sort((a, b) => ACT_ORDER.indexOf(a) - ACT_ORDER.indexOf(b)).map(a => ({ name: a, why: map.get(a), desc: ACTS[a] }));

    // 評分
    const basis = [];
    const add = (label, pts, note) => basis.push({ label, pts, note });
    add(ts + (huang ? "（黃道）" : "（黑道）"), huang ? 12 : -12, TIANSHEN_DESC[ts]);
    const jcPts = { 成: 10, 開: 10, 除: 6, 定: 6, 執: 6, 危: 4, 建: 0, 滿: 2, 平: 0, 收: 2, 閉: -6, 破: -25 }[jc];
    add(jc + "日", jcPts, JIANCHU_DESC[jc]);
    add(xiu[0] + "宿（" + (xiu[3] ? "吉" : "凶") + "）", xiu[3] ? 5 : -5, xiu[4]);
    goods.forEach(gd => add(gd.name, gd.pts, gd.desc));
    bads.forEach(bd => { if (bd.name === "月破") return; const sup = suppressed.includes(bd.name); add(bd.name + (sup ? "（德神可制）" : ""), sup ? 0 : -bd.pts, bd.desc); });
    let score = 50 + basis.reduce((s, b) => s + b.pts, 0);
    score = Math.max(5, Math.min(98, Math.round(score)));
    const level = score >= 75 ? "大吉" : score >= 60 ? "吉" : score >= 45 ? "平" : score >= 30 ? "小凶" : "凶";

    const chongB = mod(db + 6, 12), chongS = mod(ds + 6, 10), chongGz = gzIndex(chongS, chongB);
    const term = termAt(dn), termNow = prevTerm(dn), termNext = nextTerm(dn);
    const fest = festivals(g, lunar, term, dn);
    const lunarYearGz = mod(lunar.year - 4, 60);

    const res = {
      dn, y: g.y, m: g.m, d: g.d, week: g.w, weekName: "星期" + WEEK[g.w], roc: g.y - 1911,
      lunar: {
        year: lunar.year, month: lunar.month, day: lunar.day, leap: lunar.leap, days: lunar.days,
        yearGz: gzName(lunarYearGz), animal: SX[lunarYearGz % 12],
        monthName: (lunar.leap ? "閏" : "") + LMONTH[lunar.month] + "月", dayName: LDAY[lunar.day],
        size: lunar.days === 30 ? "大" : "小"
      },
      gz: { year: gzName(p.year), month: gzName(p.month), day: gzName(p.day), yearAnimal: SX[p.year % 12] },
      wuxing: { day: WX[GAN_WX[ds]] + WX[ZHI_WX[db]], nayin: NAYIN[Math.floor(p.day / 2)], yearNayin: NAYIN[Math.floor(p.year / 2)], monthNayin: NAYIN[Math.floor(p.month / 2)] },
      jianchu: { name: jc, desc: JIANCHU_DESC[jc] },
      tianshen: { name: ts, huang, desc: TIANSHEN_DESC[ts] },
      xiu: { name: xiu[0], full: xiu[0] + xiu[1] + xiu[2], luck: xiu[3] ? "吉" : "凶", desc: xiu[4] },
      chong: { animal: SX[chongB], gz: gzName(chongGz), sha: SHA_DIR(db), ages: chongAges(chongGz, lunar.year), branch: chongB },
      pengzu: [PENGZU_GAN[ds], PENGZU_ZHI[db]],
      tai: TAI[p.day],
      pos: Object.fromEntries(Object.keys(POS).map(k => [k, POS[k][ds]])),
      yi: sortActs(yi), ji: sortActs(ji), allBad,
      goods: goods.map(x => ({ name: x.name, desc: x.desc })),
      bads: bads.map(x => ({ name: x.name, desc: x.desc, suppressed: suppressed.includes(x.name) })),
      score, level, basis,
      term: term ? { name: term.name, hm: term.hm } : null,
      termNow: termNow ? { name: termNow.name, days: dn - termNow.dn + 1 } : null,
      termNext: termNext ? { name: termNext.name, ...dateOf(termNext.dn), hm: termNext.hm, inDays: termNext.dn - dn } : null,
      festivals: fest,
      branch: { day: db, month: mb, year: yb }, stem: { day: ds }
    };
    if (dayCache.size > 800) dayCache.clear();
    dayCache.set(dn, res);
    return res;
  }

  /* ---------------- 時辰 ---------------- */
  const HOUR_ACTS = {
    青龍: [["祭祀", "祈福", "嫁娶", "出行", "開市", "求財"], []],
    明堂: [["見貴", "求財", "嫁娶", "修造", "上任"], []],
    金匱: [["嫁娶", "求財", "開市", "納財", "祈福"], []],
    天德: [["祈福", "出行", "修造", "嫁娶"], []],
    玉堂: [["入宅", "開市", "上任", "求財", "出行"], []],
    司命: [["祭祀", "祈福", "求財"], ["夜間用事"]],
    天刑: [[], ["詞訟", "出行", "動土"]],
    朱雀: [[], ["詞訟", "立券", "嫁娶", "口舌"]],
    白虎: [["祭祀"], ["嫁娶", "出行", "安葬", "動土"]],
    天牢: [[], ["出行", "詞訟", "嫁娶"]],
    玄武: [[], ["出行", "詞訟", "交易"]],
    勾陳: [[], ["動土", "移徙", "安葬", "嫁娶"]]
  };
  const GUIREN = [[1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [2, 6], [5, 3], [5, 3]]; // 甲戊庚牛羊、乙己鼠猴、丙丁豬雞、辛馬虎、壬癸兔蛇
  const LU = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0];
  const keHarm = (hs, ds) => (GAN_WX[hs] + 2) % 5 === GAN_WX[ds] && hs % 2 === ds % 2; // 時干剋日干且陰陽相同（五不遇時）

  function hours(y, m, d, zodiac) {
    const base = day(y, m, d);
    const next = day(...(() => { const g = fromJdn(base.dn + 1); return [g.y, g.m, g.d]; })());
    const rows = [];
    for (let k = 0; k < 13; k++) {
      const b = k === 12 ? 0 : k;
      const ref = k === 12 ? next : base;
      const ds = ref.stem.day, db = ref.branch.day;
      const hs = mod((ds % 5) * 2 + b, 10), gz = gzIndex(hs, b);
      const tsI = tianshenAt(db, b), ts = TIANSHEN[tsI], huang = !!TIANSHEN_GOOD[tsI];
      const tags = [];
      let pts = huang ? 1 : -1;
      if (GUIREN[ds].includes(b)) { tags.push({ t: "貴人", good: 1, desc: "天乙貴人臨時，逢凶化吉、利見貴人。" }); pts += 1; }
      if (LU[ds] === b) { tags.push({ t: "日祿", good: 1, desc: "日干祿位，利求財、謀事。" }); pts += 1; }
      if (b === mod(db + 6, 12)) { tags.push({ t: "日破", good: 0, desc: "時支沖日支，大事不宜。" }); pts -= 2; }
      if (keHarm(hs, ds)) { tags.push({ t: "五不遇", good: 0, desc: "時干剋日干，謀事難成，忌出行、求事。" }); pts -= 2; }
      if (ts === "司命" && (b >= 9 || b <= 1)) { pts -= 1; }
      const chongB = mod(b + 6, 12);
      if (zodiac != null && zodiac === chongB) { tags.push({ t: "沖你", good: 0, desc: "此時辰沖你的生肖，重要事宜避開。" }); }
      const level = pts >= 2 ? "大吉" : pts === 1 ? "吉" : pts === 0 ? "平" : pts === -1 ? "凶" : "大凶";
      const start = k === 0 ? "00:00" : k === 12 ? "23:00" : pad(2 * k - 1) + ":00";
      const end = k === 0 ? "00:59" : k === 12 ? "23:59" : pad(2 * k) + ":59";
      const [hy, hj] = HOUR_ACTS[ts];
      rows.push({
        key: k, branch: b, zhi: ZHI[b], name: (k === 0 ? "早子" : k === 12 ? "晚子" : ZHI[b]) + "時",
        start, end, startH: k === 0 ? 0 : k === 12 ? 23 : 2 * k - 1, endH: k === 0 ? 1 : k === 12 ? 24 : 2 * k + 1,
        gz: gzName(gz), tianshen: ts, huang, tsDesc: TIANSHEN_DESC[ts], level, pts, tags,
        chong: { animal: SX[chongB], gz: gzName(gzIndex(mod(hs + 6, 10), chongB)), sha: SHA_DIR(b), branch: chongB },
        yi: hy, ji: hj, pos: { 喜神: POS.喜神[hs], 財神: POS.財神[hs], 福神: POS.福神[hs] },
        nextDay: k === 12
      });
    }
    return rows;
  }

  /* ---------------- 月曆、擇日 ---------------- */
  function month(y, m) {
    const first = jdn(y, m, 1), days = jdn(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - first;
    const out = [];
    for (let i = 0; i < days; i++) out.push(day(y, m, i + 1));
    return out;
  }
  function pick(opts) {
    const { act, fromDn, days, zodiac, huangOnly, weekendOnly, minScore } = opts;
    const out = [];
    for (let i = 0; i < days; i++) {
      const g = fromJdn(fromDn + i), dd = day(g.y, g.m, g.d);
      if (dd.allBad) continue;
      if (!dd.yi.some(x => x.name === act) || dd.ji.some(x => x.name === act)) continue;
      if (zodiac != null && dd.chong.branch === zodiac) continue;
      if (huangOnly && !dd.tianshen.huang) continue;
      if (minScore && dd.score < minScore) continue;
      if (weekendOnly && dd.week !== 0 && dd.week !== 6) continue;
      const hrs = hours(g.y, g.m, g.d, zodiac).filter(h => h.pts >= 1 && !h.tags.some(t => !t.good) && h.key >= 3 && h.key <= 10);
      out.push({ day: dd, hours: hrs });
    }
    return out;
  }

  const relation = (a, b) => { // 生肖關係
    if (mod(a + 6, 12) === b) return "沖";
    if (mod(a + b, 12) === 1) return "六合";
    if (a !== b && a % 4 === b % 4) return "三合";
    return null;
  };

  const API = {
    day, hours, month, pick, relation, jdn, fromJdn, lunarOf, solarOfLunar, termsOf, gzName,
    GAN, ZHI, SX, ACTS, JIANCHU_DESC, TIANSHEN_DESC, LDAY, LMONTH, version: "1.0.0"
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Almanac = API;
})(typeof self !== "undefined" ? self : this);
