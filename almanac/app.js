/* 農民曆 App */
(function () {
  "use strict";
  const A = window.Almanac;
  const VERSION = "1.1.0";
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem("alm_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("alm_" + k, JSON.stringify(v)); } catch (e) { } }
  };
  const FS = [["1", "小"], ["2", "標準"], ["3", "大"], ["4", "特大"], ["5", "超大"]];
  const PICK_ACTS = Object.keys(A.PICK_ALIAS);
  const KEY_ACTS = ["嫁娶", "納采", "訂盟", "開市", "立券交易", "交易", "入宅", "移徙", "動土", "修造", "上樑", "出行", "赴任", "安床", "安葬", "破土", "求醫", "治病", "祭祀", "祈福", "入學", "納財"];
  const DIRS = { 正北: 0, 東北: 45, 正東: 90, 東南: 135, 正南: 180, 西南: 225, 正西: 270, 西北: 315 };
  const POS_COLORS = { 喜神: "#d2483d", 財神: "#c98a1a", 福神: "#3a8f63", 陽貴: "#3f6fb5", 陰貴: "#8a5cb8" };
  const POS_DESC = { 喜神: "主喜慶，嫁娶、出行、開業宜面向或往此方。", 財神: "主財運，求財、談生意、開市宜往此方。", 福神: "主福氣，祈福、求平安宜往此方。", 陽貴: "白天的貴人方位，求助、拜訪宜往此方。", 陰貴: "夜間的貴人方位。" };

  const now = new Date();
  const todayDn = () => { const d = new Date(); return A.jdn(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const state = {
    dn: todayDn(),
    tab: store.get("tab", "day"),
    zodiac: store.get("zodiac", null),
    fs: store.get("fs", "2"),
    theme: store.get("theme", "auto"),
    pick: Object.assign({ act: "嫁娶", months: 3, excl: true, huang: false, weekend: false, good: true }, store.get("pick", {})),
    cal: null,
    openHour: null
  };
  // 網址參數：?d=2026-12-07&tab=hours
  if (!A.PICK_ALIAS[state.pick.act]) state.pick.act = "嫁娶";
  const qs = new URLSearchParams(location.search);
  if (qs.get("d")) { const m = qs.get("d").match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) state.dn = A.jdn(+m[1], +m[2], +m[3]); }
  if (["day", "hours", "cal", "pick"].includes(qs.get("tab"))) state.tab = qs.get("tab");
  const clampDn = dn => Math.max(A.jdn(1901, 2, 20), Math.min(A.jdn(2099, 12, 31), dn));
  const dOf = dn => { const g = A.fromJdn(dn); return A.day(g.y, g.m, g.d); };
  const WEEK = "日一二三四五六";

  /* ---------------- 頁首 ---------------- */
  function renderHeader() {
    const d = dOf(state.dn);
    $("#dateBtn").innerHTML = `<b>${d.m}月${d.d}日</b><small>週${WEEK[d.week]} · ${d.lunar.monthName}${d.lunar.dayName}</small>`;
    $("#dateBtn").title = `${d.y}年${d.m}月${d.d}日`;
    $("#todayBtn").disabled = state.dn === todayDn();
  }
  function go(dn) { state.dn = clampDn(dn); state.openHour = null; render(); }
  $("#prevBtn").onclick = () => go(state.dn - 1);
  $("#nextBtn").onclick = () => go(state.dn + 1);
  $("#todayBtn").onclick = () => go(todayDn());
  $("#dateBtn").onclick = openDateSheet;

  /* ---------------- 字體 ---------------- */
  function applyFs() {
    document.documentElement.dataset.fs = state.fs;
    $("#fsLabel").textContent = FS.find(f => f[0] === state.fs)[1];
    $("#fsSeg").innerHTML = FS.map(([v, l]) => `<button data-fs="${v}" class="${v === state.fs ? "on" : ""}" style="font-size:${0.7 + v * 0.12}rem">${l}</button>`).join("");
  }
  $("#fsBtn").onclick = e => { e.stopPropagation(); $("#fsPop").hidden = !$("#fsPop").hidden; applyFs(); };
  $("#fsSeg").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.fs = b.dataset.fs; store.set("fs", state.fs); applyFs(); };
  document.addEventListener("click", e => { if (!$("#fsPop").hidden && !e.target.closest("#fsPop") && !e.target.closest("#fsBtn")) $("#fsPop").hidden = true; });

  function applyTheme() {
    if (state.theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = state.theme;
    const dark = state.theme === "dark" || (state.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]').content = dark ? "#16120e" : "#f6f1e7";
  }

  /* ---------------- 分頁 ---------------- */
  document.querySelectorAll("nav.tabs button").forEach(b => b.onclick = () => { setTab(b.dataset.tab); window.scrollTo({ top: 0 }); });
  function setTab(t) { state.tab = t; store.set("tab", t); render(); }

  /* ---------------- 共用 ---------------- */
  const zName = z => z == null ? "" : A.SX[z];
  const lvSeal = lv => `<div class="seal lv-${lv} ${lv.length > 1 ? "l2" : ""}">${lv}</div>`;
  function summary(d) {
    const yi = KEY_ACTS.filter(a => d.yi.some(x => x.name === a)).slice(0, 5);
    const ji = KEY_ACTS.filter(a => d.ji.some(x => x.name === a)).slice(0, 4);
    let s = `${d.tianshen.huang ? "黃道吉日" : "黑道日"}，${d.jianchu.name}日。`;
    const folk = d.bads.filter(b => b.folk && ["歲破", "受死", "楊公忌", "月忌", "四離", "四絕"].includes(b.name)).map(b => b.name);
    if (d.allBad) return s + "通書載本日諸事不宜，宜靜守、整理家務。" + (folk.length ? `另逢${folk.join("、")}。` : "");
    if (d.jiAll) s += `僅宜${d.yi.slice(0, 4).map(x => x.name).join("、")}，其餘諸事不宜。`;
    else {
      if (yi.length) s += `宜${yi.join("、")}`;
      if (ji.length) s += `${yi.length ? "；" : ""}忌${ji.join("、")}`;
      if (yi.length || ji.length) s += "。";
      if (d.yuShi) s += "餘事勿取。";
    }
    if (folk.length) s += `逢民間忌日（${folk.join("、")}），大事宜慎。`;
    return s;
  }
  function personal(d) {
    if (state.zodiac == null) return `<div class="alert warn"><span>🔔</span><span>到「設定」選擇你的生肖，即可提示當天、時辰是否沖犯你。</span></div>`;
    const me = zName(state.zodiac);
    if (d.chong.branch === state.zodiac) return `<div class="alert bad"><span>⚠️</span><span>今日沖${me}，你屬${me}，重要事務（簽約、婚嫁、搬遷、動土）宜避開或延後，出入注意安全。</span></div>`;
    const rel = A.relation(d.branch.day, state.zodiac);
    if (rel === "六合" || rel === "三合") return `<div class="alert good"><span>✨</span><span>今日與你（屬${me}）${rel}，貴人相助、諸事較順。</span></div>`;
    return `<div class="alert warn" style="font-weight:600"><span>🙂</span><span>今日不沖你（屬${me}），可依宜忌安排。</span></div>`;
  }
  function chips(d, kind) {
    const list = kind === "yi" ? d.yi : d.ji;
    const note = t => `<span class="chip note" data-note="${t}">${t}</span>`;
    let h = list.map(x => `<button class="chip" data-act="${esc(x.name)}" data-kind="${kind}">${esc(x.name)}</button>`).join("");
    if (kind === "yi" && d.allBad) h = note("諸事不宜");
    if (kind === "yi" && d.yuShi) h += note("餘事勿取");
    if (kind === "ji" && d.jiAll) h = note("諸事不宜") + h;
    return h || `<span class="chip none">${kind === "yi" ? "無" : "無特別禁忌"}</span>`;
  }
  function compass(pos) {
    const R = 80, cx = 100, cy = 100;
    let s = `<svg class="compass" viewBox="0 0 200 200" role="img" aria-label="吉神方位圖">`;
    s += `<circle cx="${cx}" cy="${cy}" r="${R + 12}" fill="var(--surface-2)" stroke="var(--line)"/><circle cx="${cx}" cy="${cy}" r="${R - 26}" fill="none" stroke="var(--line)" stroke-dasharray="3 4"/>`;
    Object.entries(DIRS).forEach(([n, a]) => {
      const r = rad(a), x = cx + Math.sin(r) * (R - 4), y = cy - Math.cos(r) * (R - 4);
      s += `<line x1="${cx}" y1="${cy}" x2="${cx + Math.sin(r) * (R - 22)}" y2="${cy - Math.cos(r) * (R - 22)}" stroke="var(--line)"/>`;
      s += `<text x="${x}" y="${y + 6}" text-anchor="middle" font-size="${n[0] === "正" ? 17 : 14}" font-weight="700" fill="${n === "正北" ? "var(--red)" : "var(--muted)"}">${n[0] === "正" ? n[1] : n}</text>`;
    });
    const used = {};
    Object.entries(pos).forEach(([k, dir]) => {
      const a = DIRS[dir]; if (a == null) return;
      const i = used[dir] = (used[dir] || 0) + 1;
      const r = rad(a + (i - 1) * 14 - 0), rr = R - 30 - (i - 1) * 2;
      const x = cx + Math.sin(r) * rr, y = cy - Math.cos(r) * rr;
      s += `<circle cx="${x}" cy="${y}" r="8" fill="${POS_COLORS[k]}" stroke="var(--surface)" stroke-width="2"/>`;
    });
    s += `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="16" font-weight="800" fill="var(--ink)">中</text></svg>`;
    return s;
  }
  const rad = d => d * Math.PI / 180;
  function hourStrip(rows, isToday) {
    const h = new Date().getHours();
    const cells = rows.filter(r => r.key !== 12).map(r => {
      const isNow = isToday && h >= r.startH && h < r.endH || (isToday && r.key === 0 && h === 23);
      return `<button class="hcell bg-${r.level} ${isNow ? "now" : ""}" data-hour="${r.key}" title="${r.name} ${r.start}–${r.end} ${r.level}">${r.zhi}<small>${r.level}</small></button>`;
    }).join("");
    return `<div class="hstrip">${cells}</div>`;
  }
  const legend = () => `<div class="legend">${["大吉", "吉", "平", "小凶", "凶"].map(l => `<span><i class="bg-${l}"></i>${l}</span>`).join("")}</div>`;

  /* ---------------- 黃曆 ---------------- */
  function renderDay() {
    const d = dOf(state.dn);
    const isToday = state.dn === todayDn();
    const rows = A.hours(d.y, d.m, d.d, state.zodiac);
    const holiday = d.week === 0 || d.week === 6 || d.festivals.some(f => /春節|除夕|元旦|和平|兒童|清明|端午|中秋|國慶|光復|行憲|勞動/.test(f));
    const badges = [];
    d.festivals.forEach(f => badges.push(`<span class="badge fest">${esc(f)}</span>`));
    if (d.term) badges.push(`<span class="badge">今日${d.term.name} ${d.term.hm}</span>`);
    else if (d.termNow) badges.push(`<span class="badge">${d.termNow.name}第${d.termNow.days}天</span>`);
    if (d.termNext) badges.push(`<span class="badge" style="background:var(--surface-2);color:var(--muted)">${d.termNext.inDays}天後${d.termNext.name}（${d.termNext.m}/${d.termNext.d}）</span>`);
    const pct = d.score;
    const ages = d.chong.ages.filter(a => a <= 100).map(a => a + "歲").join("、");
    const html = `
    <div class="card page">
      <div class="page-top"><span>${d.y}年${d.m}月 · 民國${d.roc}年</span><span class="sx">${d.lunar.yearGz}年【${d.lunar.animal}】</span></div>
      <div class="page-body">
        <div><div class="bigday ${holiday ? "holiday" : ""}">${d.d}</div>
          <div class="weekline">${d.weekName}${isToday ? ' <span class="muted">· 今天</span>' : ""}</div></div>
        <div class="lunar-v"><span class="lb">農曆</span>${[...(d.lunar.monthName + d.lunar.dayName)].map(c => `<span class="ch">${c}</span>`).join("")}<span class="sz">${d.lunar.size}月</span></div>
      </div>
      <div class="gzrow"><span class="gz">${d.gz.year}<small>年</small></span><span class="gz">${d.gz.month}<small>月</small></span><span class="gz">${d.gz.day}<small>日</small></span></div>
      ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
    </div>

    <div class="card">
      <div class="verdict">
        ${lvSeal(d.level)}
        <div class="vinfo">
          <div class="score"><span class="lv-${d.level}">${d.score}分</span><div class="meter"><i class="bg-${d.level}" style="width:${pct}%"></i></div></div>
          <div class="vtags">
            <span class="tag ${d.tianshen.huang ? "good" : "bad"}">${d.tianshen.name}${d.tianshen.huang ? "黃道" : "黑道"}</span>
            <span class="tag">${d.jianchu.name}日</span>
            <span class="tag ${d.xiu.luck === "吉" ? "good" : "bad"}">${d.xiu.name}宿${d.xiu.luck}</span>
          </div>
          <p class="summary">${summary(d)}</p>
        </div>
      </div>
      ${personal(d)}
    </div>

    <div class="grid2">
      <div class="card"><div class="yj yi"><div class="yj-mark">宜</div><div class="chips">${chips(d, "yi")}</div></div></div>
      <div class="card"><div class="yj ji"><div class="yj-mark">忌</div><div class="chips">${chips(d, "ji")}</div></div></div>
    </div>
    <p class="hint" style="margin:.4rem .2rem .9rem">宜忌依《協紀辨方書》（${d.gz.month}月・${d.gz.day}日）。點一下項目可看白話解釋。</p>

    <div class="card">
      <h2>沖煞</h2>
      <div class="chong">
        <div class="ani">${d.chong.animal}</div>
        <div><div class="big">沖<b>${d.chong.animal}</b>（${d.chong.gz}）煞<b>${d.chong.sha}</b></div>
        <div class="muted">${ages ? `今年 ${ages} 屬${d.chong.animal}者，` : ""}今日宜低調行事；${d.chong.sha}方不宜動土、搬動重物。</div></div>
      </div>
    </div>

    <div class="card">
      <h2>今日時辰 <button class="more" data-goto="hours">看詳細 ›</button></h2>
      ${hourStrip(rows, isToday)}
      ${legend()}
    </div>

    <div class="card">
      <h2>吉神方位</h2>
      <div class="compass-wrap">
        ${compass(d.pos)}
        <div class="poslist">${Object.entries(d.pos).map(([k, v]) => `<button class="posrow" data-pos="${k}"><i class="dot" style="background:${POS_COLORS[k]}"></i><b>${k}</b><span>${v}</span></button>`).join("")}
        <span class="muted small">上方為北。出門、開業、求財可往吉神方位。</span></div>
      </div>
    </div>

    <div class="card">
      <h2>當日神煞資訊</h2>
      <dl class="kv">
        <dt>值神</dt><dd>${d.tianshen.name}（${d.tianshen.huang ? "黃道" : "黑道"}）<span class="desc">${d.tianshen.desc}</span></dd>
        <dt>十二建星</dt><dd>${d.jianchu.name}日<span class="desc">${d.jianchu.desc}</span></dd>
        <dt>二十八宿</dt><dd>${d.xiu.full}（${d.xiu.luck}）<span class="desc">${d.xiu.desc}</span></dd>
        <dt>五行</dt><dd>${d.wuxing.nayin}<span class="desc">年 ${d.wuxing.yearNayin} · 月 ${d.wuxing.monthNayin} · 日 ${d.wuxing.nayin}</span></dd>
        <dt>彭祖百忌</dt><dd>${d.pengzu[0]}<br>${d.pengzu[1]}</dd>
        <dt>胎神占方</dt><dd>${d.tai}<span class="desc">家有孕婦，當日胎神所在之處不宜搬動、敲打、修補。</span></dd>
        <dt>節氣</dt><dd>${d.term ? `今日${d.term.name}（${d.term.hm} 交節）` : d.termNow ? `${d.termNow.name}第${d.termNow.days}天` : ""}${d.termNext ? `<span class="desc">下一節氣：${d.termNext.name} ${d.termNext.y}/${d.termNext.m}/${d.termNext.d} ${d.termNext.hm}</span>` : ""}</dd>
      </dl>
    </div>

    <div class="grid2">
      <div class="card"><h2>吉神宜趨</h2><div class="chips">${d.goods.length ? d.goods.map(g => `<button class="tag good" data-god="${esc(g.name)}">${esc(g.name)}</button>`).join("") : '<span class="muted">今日無主要吉神</span>'}</div></div>
      <div class="card"><h2>凶煞宜忌</h2><div class="chips">${d.bads.length ? d.bads.map(g => `<button class="tag bad" data-god="${esc(g.name)}" ${g.suppressed ? 'style="opacity:.6"' : ""}>${esc(g.name)}${g.folk ? "<small>・民間</small>" : ""}${g.suppressed ? "（已制）" : ""}</button>`).join("") : '<span class="muted">今日無主要凶煞</span>'}</div></div>
    </div>

    <div class="card" style="margin-top:.9rem">
      <h2>判斷依據</h2>
      <table class="basis"><tbody>
        <tr><td>基本分</td><td class="z">50</td></tr>
        ${d.basis.map(b => `<tr><td>${esc(b.label)}<span class="note">${esc(b.note)}</span></td><td class="${b.pts > 0 ? "p" : b.pts < 0 ? "n" : "z"}">${b.pts > 0 ? "+" : ""}${b.pts}</td></tr>`).join("")}
        <tr><td><b>總分（5–98）</b></td><td class="lv-${d.level}">${d.score}・${d.level}</td></tr>
      </tbody></table>
      <p class="hint">依值神黃黑道、十二建星、二十八宿與吉神凶煞綜合評分：75 以上大吉、60 以上吉、45 以上平、30 以上小凶，以下為凶。</p>
    </div>`;
    $("#tab-day").innerHTML = html;
  }

  /* ---------------- 時辰 ---------------- */
  function renderHours() {
    const d = dOf(state.dn);
    const isToday = state.dn === todayDn();
    const rows = A.hours(d.y, d.m, d.d, state.zodiac);
    const h = new Date().getHours();
    const nowRow = isToday ? rows.find(r => h >= r.startH && h < r.endH) : null;
    if (state.openHour == null && nowRow) state.openHour = nowRow.key;
    const tagHtml = r => r.tags.map(t => `<span class="tag ${t.good ? "good" : "bad"}">${t.t}</span>`).join("");
    const top = nowRow ? `
      <div class="card"><div class="nowcard">
        ${lvSeal(nowRow.level)}
        <div style="flex:1"><div class="muted small">現在時辰</div><div><span class="hz">${nowRow.zhi}</span><b style="font-size:1.3rem">時</b> <span class="muted">${nowRow.start}–${nowRow.end}</span></div>
        <div class="vtags"><span class="tag ${nowRow.huang ? "good" : "bad"}">${nowRow.tianshen}${nowRow.huang ? "黃道" : "黑道"}</span>${tagHtml(nowRow)}</div></div>
      </div></div>` : `<div class="card"><b>${d.y}年${d.m}月${d.d}日（${d.gz.day}日）十二時辰</b><div class="muted small">點選時辰可展開宜忌、沖煞與方位。</div></div>`;
    const best = rows.filter(r => r.pts >= 2 && !r.tags.some(t => !t.good)).map(r => r.name.replace("時", ""));
    const list = rows.map(r => {
      const open = state.openHour === r.key;
      const isNow = nowRow && nowRow.key === r.key;
      return `<div class="hrow ${isNow ? "now" : ""}" id="h${r.key}">
        <button class="hhead" data-toggle="${r.key}" aria-expanded="${open}">
          <div class="hname"><b>${r.zhi}</b><span>${r.start}–${r.end}</span></div>
          <div class="hmid"><div class="t1">${r.name}${isNow ? '<span class="nowpill">現在</span>' : ""} · ${r.gz}</div>
            <div class="t2"><span class="tag ${r.huang ? "good" : "bad"}">${r.tianshen}${r.huang ? "黃道" : "黑道"}</span>${tagHtml(r)}<span class="tag">沖${r.chong.animal}</span></div></div>
          <div class="lvbadge bg-${r.level}">${r.level}</div>
        </button>
        ${open ? `<div class="hbody"><dl class="kv">
          <dt>時宜</dt><dd style="color:var(--yi)">${r.yi.length ? r.yi.join("、") : "—"}</dd>
          <dt>時忌</dt><dd style="color:var(--ji)">${r.ji.length ? r.ji.join("、") : "—"}</dd>
          <dt>值神</dt><dd>${r.tianshen}（${r.huang ? "黃道" : "黑道"}）<span class="desc">${r.tsDesc}</span></dd>
          ${r.tags.map(t => `<dt>${t.t}</dt><dd><span class="desc" style="margin:0">${t.desc}</span></dd>`).join("")}
          <dt>沖煞</dt><dd>沖${r.chong.animal}（${r.chong.gz}）煞${r.chong.sha}</dd>
          <dt>方位</dt><dd>喜神${r.pos.喜神} · 財神${r.pos.財神} · 福神${r.pos.福神}</dd>
          ${r.nextDay ? `<dt>註</dt><dd><span class="desc" style="margin:0">晚子時（23:00 後）依「子初換日」屬次日，干支以次日推算。</span></dd>` : ""}
        </dl></div>` : ""}
      </div>`;
    }).join("");
    $("#tab-hours").innerHTML = top + `
      <div class="card"><h2>吉時速覽</h2>${hourStrip(rows, isToday)}${legend()}
        <p class="hint">${best.length ? `最佳時辰：<b style="color:var(--yi)">${best.join("、")}時</b>（黃道且逢貴人或祿）。` : "今日無特別突出的吉時，以黃道時辰為佳。"}${state.zodiac != null ? `已標示沖你（屬${zName(state.zodiac)}）的時辰。` : ""}</p></div>
      <div class="hlist">${list}</div>`;
  }

  /* ---------------- 月曆 ---------------- */
  function renderCal() {
    const sel = A.fromJdn(state.dn);
    if (!state.cal) state.cal = { y: sel.y, m: sel.m };
    const { y, m } = state.cal;
    const days = A.month(y, m);
    const startW = days[0].week;
    const tdn = todayDn();
    let cells = "日一二三四五六".split("").map((w, i) => `<div class="wd ${i === 0 || i === 6 ? "we" : ""}">${w}</div>`).join("");
    for (let i = 0; i < startW; i++) cells += `<div class="cd empty"></div>`;
    days.forEach(d => {
      let label, cls = "";
      if (d.festivals.length) { label = d.festivals[0].split("・")[0]; cls = "f"; }
      else if (d.term) { label = d.term.name; cls = "t"; }
      else label = d.lunar.day === 1 ? d.lunar.monthName : d.lunar.dayName;
      const chong = state.zodiac != null && d.chong.branch === state.zodiac;
      cells += `<button class="cd ${d.week === 0 || d.week === 6 ? "we" : ""} ${d.dn === state.dn ? "sel" : ""} ${d.dn === tdn ? "today" : ""}" data-dn="${d.dn}" aria-label="${d.m}月${d.d}日 ${d.lunar.monthName}${d.lunar.dayName} ${d.level}">
        <span class="n">${d.d}</span><span class="l ${cls}">${esc(label)}</span><i class="lv bg-${d.level}"></i>${chong ? '<span class="cx">沖</span>' : ""}</button>`;
    });
    const notes = days.filter(d => d.festivals.length || d.term).map(d => `<div class="posrow"><b style="min-width:4.2em">${d.m}/${d.d}（${WEEK[d.week]}）</b><span>${[...(d.term ? [d.term.name + " " + d.term.hm] : []), ...d.festivals].join("、")}</span></div>`).join("");
    const good = days.filter(d => d.level === "大吉").map(d => `${d.d}日`).join("、");
    const lunarRange = `${days[0].lunar.yearGz}年 ${days[0].lunar.monthName}${days[0].lunar.dayName} – ${days[days.length - 1].lunar.monthName}${days[days.length - 1].lunar.dayName}`;
    $("#tab-cal").innerHTML = `
      <div class="card">
        <div class="calhead">
          <button class="icon-btn" data-cal="-1" aria-label="上個月"><svg class="i" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>
          <h2>${y}年${m}月</h2>
          <button class="icon-btn" data-cal="1" aria-label="下個月"><svg class="i" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button>
        </div>
        <div class="muted small" style="text-align:center;margin:-.3rem 0 .6rem">${lunarRange}</div>
        <div class="cal">${cells}</div>
        ${legend()}
        <p class="hint">色條表示當日吉凶；${state.zodiac != null ? "「沖」標示沖你生肖的日子；" : ""}點日期可查看當日黃曆。</p>
      </div>
      ${good ? `<div class="card"><h2>本月大吉日</h2><div>${good}</div></div>` : ""}
      ${notes ? `<div class="card"><h2>節氣與節日</h2><div class="poslist">${notes}</div></div>` : ""}`;
  }

  /* ---------------- 擇日 ---------------- */
  function renderPick() {
    const p = state.pick;
    const res = A.pick({ act: p.act, fromDn: todayDn(), days: Math.round(p.months * 30.44), zodiac: p.excl ? state.zodiac : null, huangOnly: p.huang, weekendOnly: p.weekend, minScore: p.good ? 45 : 0 });
    res.sort((a, b) => a.day.dn - b.day.dn);
    const top = res.slice().sort((a, b) => b.day.score - a.day.score).slice(0, 3).map(r => r.day.dn);
    const list = res.map(r => {
      const d = r.day;
      return `<button class="result" data-dn="${d.dn}">
        <div class="rdate"><span>${d.y !== A.fromJdn(todayDn()).y ? d.y + "/" : ""}${d.m}月</span><b>${d.d}</b><span>週${WEEK[d.week]}</span></div>
        <div class="rinfo"><div class="t1">${d.lunar.monthName}${d.lunar.dayName} · ${d.gz.day}日 ${top.includes(d.dn) ? '<span class="tag good">推薦</span>' : ""}</div>
          <div class="t2">${d.tianshen.name}${d.tianshen.huang ? "黃道" : "黑道"} · ${d.jianchu.name}日 · ${d.xiu.name}宿 · 沖${d.chong.animal}煞${d.chong.sha}</div>
          <div class="t3">${r.hours.length ? r.hours.map(h => `<span class="tag good">${h.zhi}時 ${h.start}</span>`).join("") : '<span class="small muted">吉時以黃道時辰為準</span>'}</div></div>
        <div class="lvbadge bg-${d.level}">${d.score}</div>
      </button>`;
    }).join("");
    $("#tab-pick").innerHTML = `
      <div class="card">
        <h2>想辦什麼事？</h2>
        <div class="acts">${PICK_ACTS.map(a => `<button class="act ${a === p.act ? "on" : ""}" data-pact="${a}">${a}</button>`).join("")}</div>
        <p class="hint">${esc(p.act)}：${esc(A.ACTS[p.act] || "")}</p>
        <div class="opts">
          <div class="seg" id="pMonths">${[[1, "1個月"], [3, "3個月"], [6, "半年"], [12, "1年"]].map(([v, l]) => `<button data-pm="${v}" class="${v === p.months ? "on" : ""}">${l}</button>`).join("")}</div>
          <label class="opt"><input type="checkbox" data-popt="excl" ${p.excl ? "checked" : ""}>${state.zodiac != null ? `排除沖我（屬${zName(state.zodiac)}）的日子` : `排除沖我生肖的日子 <span class="muted small">（請先到設定選生肖）</span>`}</label>
          <label class="opt"><input type="checkbox" data-popt="good" ${p.good ? "checked" : ""}>只列「平」以上的日子</label>
          <label class="opt"><input type="checkbox" data-popt="huang" ${p.huang ? "checked" : ""}>只要黃道吉日</label>
          <label class="opt"><input type="checkbox" data-popt="weekend" ${p.weekend ? "checked" : ""}>只要週六、週日</label>
        </div>
      </div>
      <div class="card">
        <h2>適合「${esc(p.act)}」的日子 <span class="more" style="color:var(--muted)">${res.length} 天</span></h2>
        ${res.length ? list : `<div class="empty-msg">這段期間沒有符合條件的日子，<br>可以放寬條件或拉長期間。</div>`}
        <p class="hint">右側為當日評分；吉時為黃道、非日破、非五不遇的白天時辰${state.zodiac != null && p.excl ? "，並已排除沖你的時辰" : ""}。</p>
      </div>`;
  }

  /* ---------------- 面板 ---------------- */
  function openSheet(html) {
    const sh = $("#sheet"), sc = $("#scrim");
    sh.innerHTML = `<div class="grab"></div>` + html;
    sh.hidden = false; sc.hidden = false;
    requestAnimationFrame(() => { sh.classList.add("show"); sc.classList.add("show"); });
  }
  function closeSheet() {
    const sh = $("#sheet"), sc = $("#scrim");
    sh.classList.remove("show"); sc.classList.remove("show");
    setTimeout(() => { sh.hidden = true; sc.hidden = true; }, 250);
  }
  $("#scrim").onclick = closeSheet;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  const closeBtn = `<button class="icon-btn x" data-close aria-label="關閉"><svg class="i" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg></button>`;

  function actSheet(name, kind) {
    const d = dOf(state.dn);
    const item = (kind === "yi" ? d.yi : d.ji).find(x => x.name === name);
    if (!item) return;
    const whyDesc = `<li>《協紀辨方書》月日宜忌表：<b>${d.gz.month}月・${d.gz.day}日</b>${kind === "yi" ? "宜" : "忌"}${esc(name)}</li>
      <li><b>${d.jianchu.name}日</b>：${d.jianchu.desc}</li>
      <li><b>${d.tianshen.name}${d.tianshen.huang ? "黃道" : "黑道"}</b>：${d.tianshen.desc}</li>`;
    openSheet(`<h3><span class="yj-mark" style="width:2.2rem;height:2.2rem;font-size:1.15rem;display:inline-grid;place-items:center;border-radius:50%;color:#fff;background:var(--${kind})">${kind === "yi" ? "宜" : "忌"}</span>${esc(name)}${closeBtn}</h3>
      <p style="font-size:1.1rem">${esc(item.desc)}</p>
      <div class="sec"><b>依據</b><ul style="margin:0;padding-left:1.2rem">${whyDesc}</ul></div>
      <div class="sec muted small">今日${kind === "yi" ? "適合" : "不宜"}${esc(name)}。重要事項另可參考「時辰」分頁挑選黃道吉時。</div>`);
  }
  function godSheet(name) {
    const d = dOf(state.dn);
    const g = d.goods.find(x => x.name === name) || d.bads.find(x => x.name === name);
    if (!g) return;
    const isGood = d.goods.includes(g);
    openSheet(`<h3><span class="tag ${isGood ? "good" : "bad"}" style="font-size:1rem">${isGood ? "吉神" : "凶煞"}</span>${esc(name)}${closeBtn}</h3><p style="font-size:1.08rem">${esc(g.desc)}</p>
      <p class="muted small">${g.folk ? "此為台灣民間通書常見忌日，不在《協紀辨方書》月日表內，宜忌未因此更動，僅供參考並計入評分。" : "出自《協紀辨方書》每日神煞。"}</p>
      ${g.suppressed ? `<p class="muted">今日有天德、月德等德神照臨，此煞被制化，影響減輕。</p>` : ""}`);
  }
  function posSheet(k) {
    const d = dOf(state.dn);
    openSheet(`<h3><i class="dot" style="background:${POS_COLORS[k]};width:1.1rem;height:1.1rem"></i>${k}：${d.pos[k]}${closeBtn}</h3><p style="font-size:1.08rem">${POS_DESC[k]}</p><p class="muted small">方位依日干推算（${d.gz.day}日）。各時辰另有方位，請見「時辰」分頁。</p>`);
  }

  function openDateSheet() {
    const g = A.fromJdn(state.dn), d = dOf(state.dn);
    const iso = `${g.y}-${String(g.m).padStart(2, "0")}-${String(g.d).padStart(2, "0")}`;
    const ly = d.lunar.year;
    const yearOpts = Array.from({ length: 21 }, (_, i) => ly - 10 + i).map(y => `<option value="${y}" ${y === ly ? "selected" : ""}>${y}（${A.gzName((y - 4 + 600) % 60)}）</option>`).join("");
    openSheet(`<h3>選擇日期${closeBtn}</h3>
      <div class="sec"><b>國曆</b><div class="row"><input type="date" class="field" id="solarIn" value="${iso}" min="1901-02-20" max="2099-12-31" style="flex:1"><button class="btn" id="solarGo">前往</button></div></div>
      <div class="sec"><b>農曆查國曆</b><div class="row">
        <select class="field" id="lY">${yearOpts}</select>
        <select class="field" id="lM"></select>
        <select class="field" id="lD">${A.LDAY.slice(1).map((n, i) => `<option value="${i + 1}" ${i + 1 === d.lunar.day ? "selected" : ""}>${n}</option>`).join("")}</select>
        <button class="btn" id="lunarGo">前往</button></div><div class="muted small" id="lunarMsg"></div></div>
      <div class="sec"><b>快速跳轉</b><div class="row">
        ${[["今天", 0], ["明天", 1], ["後天", 2], ["下週", 7], ["下個月", 30]].map(([l, o]) => `<button class="btn ghost" data-jump="${o}">${l}</button>`).join("")}</div></div>`);
    const fillMonths = () => {
      const y = +$("#lY").value;
      const opts = [];
      for (let m = 1; m <= 12; m++) {
        opts.push(`<option value="${m}|0">${A.LMONTH[m]}月</option>`);
        if (A.solarOfLunar(y, m, 1, true)) opts.push(`<option value="${m}|1">閏${A.LMONTH[m]}月</option>`);
      }
      $("#lM").innerHTML = opts.join("");
      const cur = `${d.lunar.month}|${d.lunar.leap ? 1 : 0}`;
      if (y === ly && [...$("#lM").options].some(o => o.value === cur)) $("#lM").value = cur;
    };
    fillMonths();
    $("#lY").onchange = fillMonths;
    $("#solarGo").onclick = () => { const v = $("#solarIn").value.split("-").map(Number); if (v.length === 3 && v[0]) { closeSheet(); go(A.jdn(v[0], v[1], v[2])); } };
    $("#solarIn").onchange = () => $("#solarGo").click();
    $("#lunarGo").onclick = () => {
      const [m, leap] = $("#lM").value.split("|").map(Number);
      const dn = A.solarOfLunar(+$("#lY").value, m, +$("#lD").value, !!leap);
      if (dn == null) { $("#lunarMsg").textContent = "該月沒有這一天（小月只有 29 天）。"; return; }
      closeSheet(); go(dn);
    };
  }

  function openSettings() {
    const zs = A.SX.map((s, i) => `<button data-z="${i}" class="${state.zodiac === i ? "on" : ""}"><b>${s}</b>${A.ZHI[i]}</button>`).join("");
    openSheet(`<h3>設定${closeBtn}</h3>
      <div class="sec"><b>字體大小</b><div class="seg" id="setFs">${FS.map(([v, l]) => `<button data-fs="${v}" class="${v === state.fs ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="fs-sample">宜 嫁娶 開市 入宅<br><span class="muted small">農曆十月廿九 · 沖雞(辛酉)煞西</span></div></div>
      <div class="sec"><b>外觀</b><div class="seg" id="setTheme">${[["auto", "跟隨系統"], ["light", "淺色"], ["dark", "深色"]].map(([v, l]) => `<button data-theme="${v}" class="${v === state.theme ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="sec"><b>我的生肖</b><p class="muted small" style="margin-top:0">設定後會提示當日、時辰是否沖犯你，擇日時也可自動排除。</p>
        <div class="zgrid" id="setZ">${zs}<button data-z="-1" class="${state.zodiac == null ? "on" : ""}"><b>—</b>不設定</button></div>
        <div class="row" style="margin-top:.6rem"><span class="small muted">不確定生肖？輸入國曆生日：</span><input type="date" class="field" id="birthIn" min="1901-02-20" max="2099-12-31"></div>
        <div class="small" id="birthMsg" style="margin-top:.3rem"></div></div>
      <div class="sec"><b>推算說明</b>
        <p class="small muted">・節氣、朔日以天文演算法計算（台灣時間），農曆依「冬至在十一月、無中氣置閏」規則排定。<br>
        ・年柱以立春換年、月柱以節氣換月、時辰採子初換日（23:00 起屬次日）。<br>
        ・宜忌、時辰宜忌與吉神凶煞依《協紀辨方書》月日表（多數萬年曆、黃曆 App 採用的通用版本）；楊公忌、月忌、三娘煞、受死、歲破、四離四絕為台灣民間通書另載，另行標示。<br>
        ・吉凶分數綜合值神黃黑道、十二建星、二十八宿與吉神凶煞，為本 App 的參考評分。<br>
        ・各家通書流派不一，宜忌細節可能略有差異；婚嫁、動土、安葬等大事，建議再請教專業擇日老師配合八字擇吉。</p>
        <p class="small muted">版本 ${VERSION}</p></div>`);
    $("#setFs").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.fs = b.dataset.fs; store.set("fs", state.fs); applyFs(); $("#setFs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); };
    $("#setTheme").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.theme = b.dataset.theme; store.set("theme", state.theme); applyTheme(); $("#setTheme").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); };
    $("#setZ").onclick = e => { const b = e.target.closest("button"); if (!b) return; const z = +b.dataset.z; setZodiac(z < 0 ? null : z); $("#setZ").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); };
    $("#birthIn").onchange = () => {
      const v = $("#birthIn").value.split("-").map(Number); if (v.length !== 3 || !v[0]) return;
      const bd = A.day(v[0], v[1], v[2]);
      const z = A.ZHI.indexOf(bd.lunar.yearGz[1]);
      setZodiac(z);
      $("#setZ").querySelectorAll("button").forEach(x => x.classList.toggle("on", +x.dataset.z === z));
      $("#birthMsg").innerHTML = `農曆 ${bd.lunar.year}年${bd.lunar.monthName}${bd.lunar.dayName}，<b style="color:var(--red)">${bd.lunar.yearGz}年・屬${A.SX[z]}</b>（台灣民間以農曆春節換生肖）。`;
    };
  }
  function setZodiac(z) { state.zodiac = z; store.set("zodiac", z); render(); }
  $("#setBtn").onclick = openSettings;

  /* ---------------- 事件代理 ---------------- */
  document.addEventListener("click", e => {
    const t = e.target;
    let b;
    if (t.closest("[data-close]")) return closeSheet();
    if ((b = t.closest("[data-jump]"))) { closeSheet(); return go(todayDn() + +b.dataset.jump); }
    if ((b = t.closest("[data-act]"))) return actSheet(b.dataset.act, b.dataset.kind);
    if ((b = t.closest("[data-god]"))) return godSheet(b.dataset.god);
    if ((b = t.closest("[data-pos]"))) return posSheet(b.dataset.pos);
    if ((b = t.closest("[data-goto]"))) { setTab(b.dataset.goto); return window.scrollTo({ top: 0 }); }
    if ((b = t.closest("[data-hour]"))) {
      state.openHour = +b.dataset.hour; setTab("hours");
      return setTimeout(() => { const el = document.getElementById("h" + b.dataset.hour); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }, 30);
    }
    if ((b = t.closest("[data-toggle]"))) { const k = +b.dataset.toggle; state.openHour = state.openHour === k ? -1 : k; return renderHours(); }
    if ((b = t.closest("[data-cal]"))) {
      let { y, m } = state.cal; m += +b.dataset.cal;
      if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
      if (y < 1901 || y > 2099) return;
      state.cal = { y, m }; return renderCal();
    }
    if ((b = t.closest(".cd[data-dn]"))) { state.dn = +b.dataset.dn; state.openHour = null; setTab("day"); return window.scrollTo({ top: 0 }); }
    if ((b = t.closest(".result[data-dn]"))) { state.dn = +b.dataset.dn; state.cal = null; state.openHour = null; setTab("day"); return window.scrollTo({ top: 0 }); }
    if ((b = t.closest("[data-pact]"))) { state.pick.act = b.dataset.pact; savePick(); return renderPick(); }
    if ((b = t.closest("[data-pm]"))) { state.pick.months = +b.dataset.pm; savePick(); return renderPick(); }
  });
  document.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset && t.dataset.popt) { state.pick[t.dataset.popt] = t.checked; savePick(); renderPick(); }
  });
  const savePick = () => store.set("pick", state.pick);

  // 左右滑動切換日期（黃曆、時辰）
  let sx = null, sy = null;
  $("main").addEventListener("touchstart", e => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
  $("main").addEventListener("touchend", e => {
    if (sx == null || !(state.tab === "day" || state.tab === "hours")) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) go(state.dn + (dx < 0 ? 1 : -1));
  }, { passive: true });

  /* ---------------- 主繪製 ---------------- */
  function render() {
    renderHeader();
    ["day", "hours", "cal", "pick"].forEach(t => { $("#tab-" + t).hidden = t !== state.tab; });
    document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === state.tab));
    const showDate = state.tab === "day" || state.tab === "hours";
    $(".datebar").style.display = showDate ? "" : "none";
    if (state.tab === "day") renderDay();
    else if (state.tab === "hours") renderHours();
    else if (state.tab === "cal") { const g = A.fromJdn(state.dn); if (!state.cal) state.cal = { y: g.y, m: g.m }; renderCal(); }
    else renderPick();
  }

  // 跨日或回到 App 時自動更新「今天」
  let lastToday = todayDn();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const t = todayDn();
    if (t !== lastToday) { if (state.dn === lastToday) state.dn = t; lastToday = t; }
    render();
  });
  setInterval(() => { if (document.visibilityState === "visible" && state.tab === "hours" && state.dn === todayDn()) renderHours(); }, 60000);

  applyFs(); applyTheme(); render();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

  /* ---------------- PWA ---------------- */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then(reg => {
      const show = w => {
        if (document.querySelector(".update-bar")) return;
        const bar = document.createElement("div");
        bar.className = "update-bar"; bar.innerHTML = `<span>新版本已就緒</span><button>立即更新</button>`;
        bar.querySelector("button").onclick = () => w.postMessage("SKIP_WAITING");
        document.body.appendChild(bar);
      };
      if (reg.waiting && navigator.serviceWorker.controller) show(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) show(w); });
      });
    }).catch(() => { });
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
})();
