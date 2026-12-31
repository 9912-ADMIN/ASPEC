(function () {
  var s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js";
  s.async = true;
  document.head.appendChild(s);
})();

var ADMIN_PASSWORD = "9912";
var SB_PROJECT_ID = "yukcessradyuljnsvqys";
var SB_BASE_URL = "https://" + SB_PROJECT_ID + ".supabase.co/rest/v1/process_schedules";
var SB_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." + "eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl1a2Nlc3NyYWR5dWxqbnN2cXlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgzOTY4ODcsImV4cCI6MjExMzk3Mjg4N30." + "O4txx6Gi_sxFRBhlJTlAYUdbZUZXin3Vb-1wDQvpGd8";

var STORAGE_KEY = "process_schedule_sb_cache_v3";
var REV_KEY = "process_schedule_rev_num";
var CATEGORIES = ["전체", "OSC", "PCW", "복합동", "SK울산", "KC배관제작"];
var selectedCategory = "전체";
var currentYear = 2026;
var currentMonth = 11;
var calGroupMode = true;
var calExpanded = false;
var isEditing = false;
var onlyDelayMode = false;
var searchTimer = null;

var scheduleData = [];
try {
  var cached = localStorage.getItem(STORAGE_KEY);
  if (cached) scheduleData = JSON.parse(cached);
} catch (e) { scheduleData = []; }

function setDbStatus(txt, cls) {
  var el = document.getElementById("db-badge");
  if (el) { el.textContent = txt; el.className = "badge " + cls; }
}

function sbHeaders(prefer) {
  var h = {
    "apikey": SB_ANON_KEY,
    "Authorization": "Bearer " + SB_ANON_KEY,
    "Content-Type": "application/json"
  };
  if (prefer) h["Prefer"] = prefer;
  return h;
}

function fetchFromSupabase(manual) {
  if (isEditing && !manual) return;
  fetch(SB_BASE_URL + "?select=*&order=id.asc", { headers: sbHeaders() })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (rows) {
      if (Array.isArray(rows)) {
        if (rows.length > 0 || scheduleData.length === 0) {
          scheduleData = rows;
          saveLocalCache();
          renderAll();
        }
        setDbStatus("Supabase 실시간 연동중 (" + scheduleData.length + "건)", "b-admin");
      }
    })
    .catch(function () {
      setDbStatus("로컬 캐시 모드 (DB 테이블 확인 필요)", "b-err");
    });
}

function upsertToSupabase(items) {
  if (!items || !items.length) return Promise.resolve();
  var chunks = [];
  for (var i = 0; i < items.length; i += 100) {
    chunks.push(items.slice(i, i + 100).map(function (r) {
      return {
        id: String(r.id), category: r.category, sub: r.sub, item: r.item,
        s1: r.s1 || "", s2: r.s2 || "", s3: r.s3 || "", s4: r.s4 || "",
        s5: r.s5 || "", s6: r.s6 || "", s7: r.s7 || "",
        status: r.status || "예정", qty: r.qty || "-", team: r.team || "-"
      };
    }));
  }
  return chunks.reduce(function (p, batch) {
    return p.then(function () {
      return fetch(SB_BASE_URL, {
        method: "POST",
        headers: sbHeaders("resolution=merge-duplicates"),
        body: JSON.stringify(batch)
      }).then(function (res) { if (!res.ok) throw new Error("DB 저장 실패"); });
    });
  }, Promise.resolve()).then(function () {
    setDbStatus("Supabase 동기화 완료 (" + scheduleData.length + "건)", "b-admin");
  }).catch(function () {
    setDbStatus("로컬 저장됨 (DB 동기화 실패)", "b-err");
  });
}

function deleteFromSupabase(id) {
  return fetch(SB_BASE_URL + "?id=eq." + encodeURIComponent(String(id)), {
    method: "DELETE", headers: sbHeaders()
  }).catch(function () {});
}

function clearAllSupabase() {
  return fetch(SB_BASE_URL + "?id=neq.none_empty", {
    method: "DELETE", headers: sbHeaders()
  }).catch(function () {});
}

function saveLocalCache() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(scheduleData)); } catch (e) {}
}

function getNextRev() { return Number(localStorage.getItem(REV_KEY) || 11); }

function setDailyCookie(name, value) {
  var now = new Date();
  var midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  document.cookie = name + "=" + value + "; expires=" + midnight.toUTCString() + "; path=/";
}
function getCookie(name) {
  var m = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  return m ? m[2] : null;
}
function isAdmin() { return getCookie("admin_auth_9912") === "true"; }
function handleAdminAuth() {
  if (isAdmin()) { alert("오늘 자정까지 이미 관리자 권한이 유지되고 있습니다."); return; }
  var pw = prompt("관리자 비밀번호를 입력하세요:");
  if (pw === ADMIN_PASSWORD) {
    setDailyCookie("admin_auth_9912", "true");
    updateAuthUI();
    alert("인증되었습니다. 오늘 하루 동안 비밀번호 재입력 없이 추가/수정/삭제가 가능합니다.");
  } else if (pw !== null) { alert("비밀번호가 일치하지 않습니다."); }
}
function checkAdminPermission() {
  if (isAdmin()) return true;
  var pw = prompt("수정 권한이 필요합니다. 관리자 비밀번호를 입력하세요:");
  if (pw === ADMIN_PASSWORD) { setDailyCookie("admin_auth_9912", "true"); updateAuthUI(); return true; }
  alert("비밀번호가 올바르지 않아 작업할 수 없습니다.");
  return false;
}
function updateAuthUI() {
  if (isAdmin()) {
    var b = document.getElementById("auth-badge");
    var btn = document.getElementById("btn-auth");
    if (b) { b.textContent = "관리자 모드 (당일 유지)"; b.className = "badge b-admin"; }
    if (btn) btn.textContent = "인증 완료";
  }
}

function addDays(dateStr, days) {
  var p = String(dateStr).split("-");
  if (p.length !== 3) return dateStr;
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(d.getTime())) return dateStr;
  d.setDate(d.getDate() + days);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function calcBack(s7) {
  return { s1: addDays(s7, -6), s2: addDays(s7, -5), s3: addDays(s7, -4), s4: addDays(s7, -3), s5: addDays(s7, -2), s6: addDays(s7, -1), s7: s7 };
}
function normDate(v) {
  if (!v) return "";
  var s = String(v).trim().replace(/\./g, "-").replace(/\//g, "-");
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? (m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0")) : s;
}
function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function getTodayStr() {
  var t = new Date();
  return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
}
function isCompletedStatus(st) {
  var s = String(st || "");
  return (s.indexOf("출하완료") !== -1 || s.indexOf("반입완료") !== -1 || s.indexOf("입고완료") !== -1 || s.indexOf("부재없음") !== -1);
}
function getDelayState(row) {
  if (!row || isCompletedStatus(row.status)) return "";
  var s7 = String(row.s7 || "").trim();
  if (!s7 || s7 === "-" || s7.length !== 10) return "";
  var today = getTodayStr();
  var tomorrow = addDays(today, 1);
  if (s7 < today) return "delay";
  if (s7 === today || s7 === tomorrow) return "warn";
  return "";
}
function stClass(st) {
  var s = String(st || "");
  if (isCompletedStatus(s)) return "st-done";
  if (s.indexOf("진행") !== -1 || s.indexOf("완료") !== -1 || s.indexOf("중") !== -1) return "st-ing";
  return "st-plan";
}

function updateDelayBadgeCount() {
  var dCnt = 0, wCnt = 0;
  for (var i = 0; i < scheduleData.length; i++) {
    var ds = getDelayState(scheduleData[i]);
    if (ds === "delay") dCnt++;
    else if (ds === "warn") wCnt++;
  }
  var btn = document.getElementById("btn-delay-filter");
  if (btn) btn.textContent = "지연 " + dCnt + " / 임박 " + wCnt + (onlyDelayMode ? " (필터ON)" : "");
}

function updateRevBtn() {
  var rev = getNextRev();
  var bCsv = document.getElementById("btn-export-csv");
  var bXlsx = document.getElementById("btn-export-xlsx");
  if (bCsv) bCsv.textContent = "CSV 다운로드 (Rev" + rev + ")";
  if (bXlsx) bXlsx.textContent = "XLSX 다운로드 (Rev" + rev + ")";
  updateDelayBadgeCount();
}

function toggleDelayFilter() {
  onlyDelayMode = !onlyDelayMode;
  var btn = document.getElementById("btn-delay-filter");
  if (btn) btn.className = "btn btn-red-out" + (onlyDelayMode ? " on" : "");
  renderTable();
}

function renderCategoryTree() {
  var cats = CATEGORIES.slice();
  for (var i = 0; i < scheduleData.length; i++) {
    if (scheduleData[i].category && cats.indexOf(scheduleData[i].category) === -1) cats.push(scheduleData[i].category);
  }
  var html = "";
  for (var j = 0; j < cats.length; j++) {
    var c = cats[j], cnt = 0;
    for (var k = 0; k < scheduleData.length; k++) if (c === "전체" || scheduleData[k].category === c) cnt++;
    html += '<div data-cat="' + esc(c) + '" class="cat-box' + (selectedCategory === c ? ' active' : '') + '"><span>' + esc(c) + '</span><span class="cat-cnt">' + cnt + '건</span></div>';
  }
  document.getElementById("category-tree").innerHTML = html;
}

function selectCategory(c) {
  selectedCategory = c;
  document.getElementById("current-cat-label").textContent = "(" + c + ")";
  renderAll();
}

function renderTable() {
  var kw = (document.getElementById("search-input").value || "").toLowerCase().trim();
  var html = "", cnt = 0;
  for (var i = 0; i < scheduleData.length; i++) {
    var r = scheduleData[i];
    var dState = getDelayState(r);
    if (selectedCategory !== "전체" && r.category !== selectedCategory) continue;
    if (onlyDelayMode && !dState) continue;
    if (kw && (r.sub + " " + r.item + " " + r.status + " " + (r.team || "")).toLowerCase().indexOf(kw) === -1) continue;
    cnt++;
    var rid = esc(r.id);
    var trCls = dState === "delay" ? ' class="row-delay"' : (dState === "warn" ? ' class="row-warn"' : "");
    var stCls = dState === "delay" ? "st-delay" : (dState === "warn" ? "st-warn" : stClass(r.status));
    var alertTag = dState === "delay" ? '<span class="tag-alert tag-delay">[지연]</span>' : (dState === "warn" ? '<span class="tag-alert tag-warn">[임박]</span>' : "");

    html += '<tr' + trCls + ' data-id="' + rid + '">' +
      '<td><strong>' + esc(r.category) + '</strong></td>' +
      '<td class="tl edit" data-field="sub" data-type="text">' + esc(r.sub) + '</td>' +
      '<td class="tl edit" data-field="item" data-type="text">' + alertTag + esc(r.item) + '</td>' +
      '<td class="edit" data-field="s1" data-type="date">' + esc(r.s1) + '</td>' +
      '<td class="edit" data-field="s2" data-type="date">' + esc(r.s2) + '</td>' +
      '<td class="edit" data-field="s3" data-type="date">' + esc(r.s3) + '</td>' +
      '<td class="edit" data-field="s4" data-type="date">' + esc(r.s4) + '</td>' +
      '<td class="edit" data-field="s5" data-type="date">' + esc(r.s5) + '</td>' +
      '<td class="edit" data-field="s6" data-type="date">' + esc(r.s6) + '</td>' +
      '<td class="edit" style="font-weight:700;" data-field="s7" data-type="date">' + esc(r.s7) + '</td>' +
      '<td class="edit ' + stCls + '" data-field="status" data-type="text">' + esc(r.status) + '</td>' +
      '<td class="edit" data-field="qty" data-type="text">' + esc(r.qty || "-") + '</td>' +
      '<td class="edit" data-field="team" data-type="text">' + esc(r.team || "-") + '</td>' +
      '<td class="no-print"><button type="button" class="btn-del" data-del="' + rid + '">삭제</button></td></tr>';
  }
  document.getElementById("schedule-tbody").innerHTML = cnt ? html : '<tr><td colspan="14" style="padding:24px;color:#94a3b8;">조건에 해당하는 공정 데이터가 없습니다.</td></tr>';
  updateDelayBadgeCount();
}

function editCell(td, id, field, type) {
  if (td.querySelector("input") || !checkAdminPermission()) return;
  var row = null;
  for (var i = 0; i < scheduleData.length; i++) if (String(scheduleData[i].id) === String(id)) { row = scheduleData[i]; break; }
  if (!row) return;
  isEditing = true;
  var oldVal = row[field] || "";
  var inp = document.createElement("input");
  inp.type = type; inp.value = oldVal;
  td.innerHTML = ""; td.appendChild(inp); inp.focus();
  var done = false;
  function commit() {
    if (done) return; done = true; isEditing = false;
    var nv = inp.value.trim() || oldVal;
    row[field] = nv;
    if (field === "s7" && nv !== oldVal && confirm("출하일이 변경되었습니다. 이전 6단계(제작~조립검사)를 1일 간격으로 자동 역산할까요?")) {
      var b = calcBack(nv);
      row.s1 = b.s1; row.s2 = b.s2; row.s3 = b.s3; row.s4 = b.s4; row.s5 = b.s5; row.s6 = b.s6;
    }
    saveLocalCache(); renderAll(); upsertToSupabase([row]);
  }
  inp.addEventListener("blur", commit);
  inp.addEventListener("keydown", function (e) {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") { done = true; isEditing = false; renderTable(); }
  });
}

function toggleGroupMode() {
  calGroupMode = !calGroupMode;
  var btn = document.getElementById("btn-group-mode");
  btn.textContent = "묶음표기: " + (calGroupMode ? "ON" : "OFF");
  btn.className = "btn btn-out" + (calGroupMode ? " on" : "");
  renderCalendar();
}
function toggleExpandCal() {
  calExpanded = !calExpanded;
  var btn = document.getElementById("btn-expand-cal");
  btn.textContent = "칸 확대: " + (calExpanded ? "ON" : "OFF");
  btn.className = "btn btn-out" + (calExpanded ? " on" : "");
  renderCalendar();
}
function changeMonth(delta) {
  currentMonth += delta;
  if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  renderCalendar();
}

function renderCalendar() {
  document.getElementById("calendar-month-label").textContent = currentYear + "년 " + (currentMonth + 1) + "월";
  var firstDay = new Date(currentYear, currentMonth, 1).getDay();
  var lastDate = new Date(currentYear, currentMonth + 1, 0).getDate();
  var mm = String(currentMonth + 1).padStart(2, "0");
  var html = "";
  for (var e = 0; e < firstDay; e++) html += '<div class="cal-cell empty"></div>';

  for (var d = 1; d <= lastDate; d++) {
    var dateStr = currentYear + "-" + mm + "-" + String(d).padStart(2, "0");
    var raw = [];
    for (var i = 0; i < scheduleData.length; i++) {
      var it = scheduleData[i];
      if (selectedCategory !== "전체" && it.category !== selectedCategory) continue;
      var ds = getDelayState(it);
      var shipCls = ds === "delay" ? "ev-delay" : (ds === "warn" ? "ev-warn" : "ev-g");
      if (it.s1 === dateStr) raw.push({ st: "제작", cls: "ev-b", name: it.item });
      if (it.s3 === dateStr) raw.push({ st: "도장", cls: "ev-a", name: it.item });
      if (it.s5 === dateStr) raw.push({ st: "조립", cls: "ev-p", name: it.item });
      if (it.s7 === dateStr) raw.push({ st: "출하", cls: shipCls, name: it.item });
    }
    var displayList = [];
    if (!calGroupMode) {
      for (var r = 0; r < raw.length; r++) displayList.push({ cls: raw[r].cls, txt: "[" + raw[r].st + "] " + raw[r].name });
    } else {
      var grpMap = {}, grpOrder = [];
      for (var g = 0; g < raw.length; g++) {
        var ev = raw[g];
        var base = ev.name.replace(/\s*#\d+$/, "");
        var key = ev.st + "|" + ev.cls + "|" + base;
        if (!grpMap[key]) { grpMap[key] = { st: ev.st, cls: ev.cls, base: base, units: [], full: ev.name }; grpOrder.push(key); }
        var um = ev.name.match(/#(\d+)$/);
        if (um) grpMap[key].units.push(um[1]);
      }
      for (var o = 0; o < grpOrder.length; o++) {
        var obj = grpMap[grpOrder[o]];
        var label = obj.units.length > 1 ? (obj.base + "(#" + obj.units.join(",") + ")") : obj.full;
        displayList.push({ cls: obj.cls, txt: "[" + obj.st + "] " + label });
      }
    }
    var evHtml = "";
    for (var x = 0; x < displayList.length; x++) {
      evHtml += '<div class="ev ' + displayList[x].cls + '" title="' + esc(displayList[x].txt) + '">' + esc(displayList[x].txt) + '</div>';
    }
    html += '<div class="cal-cell' + (calExpanded ? ' expanded' : '') + '">' +
      '<div class="cal-top"><span class="cal-num">' + d + '</span>' +
      (raw.length ? '<span class="cal-badge">' + raw.length + '건</span>' : '') + '</div>' +
      '<div class="cal-evs">' + evHtml + '</div></div>';
  }
  document.getElementById("calendar-grid").innerHTML = html;
}

function openAddModal() {
  if (!checkAdminPermission()) return;
  document.getElementById("new-ship-date").value = getTodayStr();
  document.getElementById("add-modal").classList.add("open");
}
function closeAddModal() { document.getElementById("add-modal").classList.remove("open"); }
function addNewRow() {
  var cat = document.getElementById("new-cat").value;
  var sub = document.getElementById("new-sub").value.trim();
  var item = document.getElementById("new-item").value.trim();
  var s7 = document.getElementById("new-ship-date").value;
  if (!sub || !item || !s7) { alert("필수 항목을 모두 입력하세요."); return; }
  var b = calcBack(s7);
  var newRow = {
    id: "R" + Date.now(), category: cat, sub: sub, item: item,
    s1: b.s1, s2: b.s2, s3: b.s3, s4: b.s4, s5: b.s5, s6: b.s6, s7: s7,
    status: "예정", qty: document.getElementById("new-qty").value.trim() || "-",
    team: document.getElementById("new-team").value.trim() || "-"
  };
  scheduleData.push(newRow);
  closeAddModal(); saveLocalCache(); renderAll(); upsertToSupabase([newRow]);
}
function deleteRow(id) {
  if (!checkAdminPermission() || !confirm("해당 공정 항목을 삭제하시겠습니까?")) return;
  scheduleData = scheduleData.filter(function (r) { return String(r.id) !== String(id); });
  saveLocalCache(); renderAll(); deleteFromSupabase(id);
}

function openImportModal() {
  if (!checkAdminPermission()) return;
  document.getElementById("csv-file-input").value = "";
  document.getElementById("paste-area").value = "";
  document.getElementById("import-modal").classList.add("open");
}
function closeImportModal() { document.getElementById("import-modal").classList.remove("open"); }

function parseDelimitedText(text) {
  var sep = text.indexOf("\t") !== -1 ? "\t" : ",";
  var rows = [], cur = [], val = "", inQ = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (inQ) {
      if (ch === '"' && text.charAt(i + 1) === '"') { val += '"'; i++; }
      else if (ch === '"') inQ = false;
      else val += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === sep) { cur.push(val); val = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
        cur.push(val); rows.push(cur); cur = []; val = "";
      } else val += ch;
    }
  }
  if (val !== "" || cur.length > 0) { cur.push(val); rows.push(cur); }
  return rows;
}

function applyImportedText(rawText, mode) {
  var aoa = parseDelimitedText(rawText.replace(/^\uFEFF/, ""));
  var hdrIdx = -1;
  for (var h = 0; h < Math.min(aoa.length, 10); h++) {
    var line = aoa[h].join("|");
    if (line.indexOf("대분류") !== -1 && line.indexOf("세부항목") !== -1) { hdrIdx = h; break; }
  }
  if (hdrIdx === -1) { alert("헤더(대분류, 중분류, 세부항목)를 찾을 수 없습니다."); return; }
  var hdr = aoa[hdrIdx].map(function (v) { return String(v).trim(); });
  var parsed = [], ts = Date.now();
  for (var i = hdrIdx + 1; i < aoa.length; i++) {
    var arr = aoa[i], obj = {};
    for (var c = 0; c < hdr.length; c++) obj[hdr[c]] = arr[c] || "";
    var cat = String(obj["대분류"] || "").trim();
    var sub = String(obj["중분류"] || "").trim();
    var item = String(obj["세부항목"] || "").trim();
    if (!cat || !item) continue;
    var s7 = normDate(obj["7.출하"] || obj["출하"]);
    var s1 = normDate(obj["1.제작"] || obj["제작"]), s2 = normDate(obj["2.제작검사"] || obj["제작검사"]);
    var s3 = normDate(obj["3.도장"] || obj["도장"]), s4 = normDate(obj["4.도장검사"] || obj["도장검사"]);
    var s5 = normDate(obj["5.조립"] || obj["조립"]), s6 = normDate(obj["6.조립검사"] || obj["조립검사"]);
    if (s7 && s7 !== "-" && (!s1 || !s2 || !s3 || !s4 || !s5 || !s6)) {
      var bk = calcBack(s7);
      s1 = s1 || bk.s1; s2 = s2 || bk.s2; s3 = s3 || bk.s3; s4 = s4 || bk.s4; s5 = s5 || bk.s5; s6 = s6 || bk.s6;
    }
    parsed.push({
      id: "S" + String(ts + i), category: cat, sub: sub || "-", item: item,
      s1: s1, s2: s2, s3: s3, s4: s4, s5: s5, s6: s6, s7: s7,
      status: String(obj["진행상태"] || "예정").trim(),
      qty: String(obj["물량"] || "-").trim(),
      team: String(obj["담당/조립팀"] || "-").trim()
    });
  }
  if (!parsed.length) { alert("가져올 유효 데이터가 없습니다."); return; }
  if (mode === "replace") {
    scheduleData = parsed; closeImportModal(); saveLocalCache(); renderAll();
    clearAllSupabase().then(function () { return upsertToSupabase(scheduleData); });
    alert("총 " + parsed.length + "건으로 전체 교체 및 DB 동기화를 시작합니다.");
  } else {
    var upd = 0, add = 0, toSync = [];
    for (var p = 0; p < parsed.length; p++) {
      var inc = parsed[p], idx = -1;
      for (var k = 0; k < scheduleData.length; k++) {
        if (scheduleData[k].category === inc.category && scheduleData[k].sub === inc.sub && scheduleData[k].item === inc.item) { idx = k; break; }
      }
      if (idx !== -1) { inc.id = scheduleData[idx].id; scheduleData[idx] = inc; upd++; toSync.push(inc); }
      else { scheduleData.push(inc); add++; toSync.push(inc); }
    }
    closeImportModal(); saveLocalCache(); renderAll(); upsertToSupabase(toSync);
    alert("동기화 완료! (업데이트: " + upd + "건, 신규 추가: " + add + "건)");
  }
}

function processDataImport() {
  var mode = "upsert";
  var radios = document.getElementsByName("import-mode");
  for (var r = 0; r < radios.length; r++) if (radios[r].checked) mode = radios[r].value;
  var pasted = document.getElementById("paste-area").value.trim();
  var fi = document.getElementById("csv-file-input");
  if (pasted) applyImportedText(pasted, mode);
  else if (fi.files && fi.files.length > 0) {
    var reader = new FileReader();
    reader.onload = function (e) { applyImportedText(e.target.result, mode); };
    reader.readAsText(fi.files[0], "utf-8");
  } else alert("CSV 파일을 선택하거나 엑셀 데이터를 붙여넣어 주세요.");
}

function exportToCSV() {
  var rev = getNextRev();
  var headers = ["대분류","중분류","세부항목","1.제작","2.제작검사","3.도장","4.도장검사","5.조립","6.조립검사","7.출하","진행상태","경고상태","물량","담당/조립팀"];
  var lines = [headers.join(",")];
  for (var i = 0; i < scheduleData.length; i++) {
    var r = scheduleData[i], ds = getDelayState(r);
    var warnTxt = ds === "delay" ? "지연" : (ds === "warn" ? "임박" : "정상");
    var cols = [r.category, r.sub, r.item, r.s1, r.s2, r.s3, r.s4, r.s5, r.s6, r.s7, r.status, warnTxt, r.qty || "-", r.team || "-"].map(function (v) {
      return '"' + String(v || "").replace(/"/g, '""') + '"';
    });
    lines.push(cols.join(","));
  }
  var dStr = getTodayStr().replace(/-/g, "").slice(2);
  var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url; a.download = "통합공정_일정표_" + dStr + "_Rev" + rev + ".csv";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  localStorage.setItem(REV_KEY, String(rev + 1));
  updateRevBtn();
}

function exportToXLSX() {
  if (typeof XLSX === "undefined") {
    alert("XLSX 라이브러리를 불러오는 중입니다. 2~3초 후 다시 클릭하거나 CSV 다운로드를 이용해 주세요.");
    return;
  }
  var rev = getNextRev(), todayStr = getTodayStr();
  var dDot = todayStr.replace(/-/g, "."), dShort = todayStr.replace(/-/g, "").slice(2);
  var wb = XLSX.utils.book_new();
  var bdr = { top:{style:"thin",color:{rgb:"CBD5E1"}}, bottom:{style:"thin",color:{rgb:"CBD5E1"}}, left:{style:"thin",color:{rgb:"CBD5E1"}}, right:{style:"thin",color:{rgb:"CBD5E1"}} };
  var stTitle = { font:{name:"맑은 고딕",sz:13,bold:true,color:{rgb:"FFFFFF"}}, fill:{fgColor:{rgb:"1E293B"}}, alignment:{horizontal:"left",vertical:"center"} };
  var stSub = { font:{name:"맑은 고딕",sz:10,bold:true,color:{rgb:"1E3A8A"}}, fill:{fgColor:{rgb:"EFF6FF"}}, alignment:{horizontal:"center",vertical:"center"}, border:bdr };
  var stHead = { font:{name:"맑은 고딕",sz:10,bold:true,color:{rgb:"0F172A"}}, fill:{fgColor:{rgb:"E2E8F0"}}, alignment:{horizontal:"center",vertical:"center",wrapText:true}, border:bdr };
  function shortMD(s) { return (!s || s === "-" || s.length < 10) ? "-" : s.slice(5).replace("-", "/"); }

  // 시트 1: 주단위 계층표 (전체 항목 무손실 포함)
  var cats5 = ["OSC", "PCW", "복합동", "SK울산", "KC배관제작"];
  var weeks = [
    { label: "기완료 구간\n(~ 12/13 이전)", min: "0000-00-00", max: "2026-12-13" },
    { label: "12월 3주차\n(12/14 ~ 12/20)", min: "2026-12-14", max: "2026-12-20" },
    { label: "12월 4주차\n(12/21 ~ 12/27)", min: "2026-12-21", max: "2026-12-27" },
    { label: "12월 5주차\n(12/28 ~ 01/03)", min: "2026-12-28", max: "2027-01-03" },
    { label: "1월 이후 구간\n(01/04 ~)", min: "2027-01-04", max: "9999-12-31" }
  ];
  var s1Rows = [
    ["통합공정 일정표 (" + dDot + " Rev" + rev + ") - 제작일자 기준 주단위 카테고리 계층 다이어그램", "", "", "", "", ""],
    ["전체 통합 공정 관리 허브 (2.통합공정_일정표 및 3.월간_주간_캘린더_일정표 연동)", "", "", "", "", ""],
    ["제작 주차 구분", "OSC", "PCW", "복합동", "SK울산", "KC배관제작"]
  ];
  var s1Merges = [{ s:{r:0,c:0}, e:{r:0,c:5} }, { s:{r:1,c:0}, e:{r:1,c:5} }];
  for (var w = 0; w < weeks.length; w++) {
    var wk = weeks[w], colBuckets = [[], [], [], [], []];
    for (var cIdx = 0; cIdx < 5; cIdx++) {
      var grpMap = {}, grpOrder = [];
      for (var i = 0; i < scheduleData.length; i++) {
        var r = scheduleData[i];
        if (r.category !== cats5[cIdx]) continue;
        var d1 = r.s1 || "";
        var inWk = ((!d1 || d1 === "-") && w === 2) || (d1 >= wk.min && d1 <= wk.max);
        if (!inWk) continue;
        var base = r.item.replace(/\s*#\d+$/, "");
        if (!grpMap[base]) { grpMap[base] = { base:base, units:[], statuses:[], s1:r.s1, s3:r.s3, s5:r.s5, s7:r.s7, ds:getDelayState(r) }; grpOrder.push(base); }
        var um = r.item.match(/#(\d+)$/);
        if (um) grpMap[base].units.push(um[1]);
        if (grpMap[base].statuses.indexOf(r.status) === -1) grpMap[base].statuses.push(r.status);
      }
      for (var g = 0; g < grpOrder.length; g++) {
        var it = grpMap[grpOrder[g]];
        var pfx = it.ds === "delay" ? "[지연] " : (it.ds === "warn" ? "[임박] " : "");
        var tp = it.units.length > 1 ? (it.base + "(#1~" + it.units.length + ")") : it.base;
        var dl = (!it.s1 || it.s1 === "-") ? "부재/일정 미정" : ("제:" + shortMD(it.s1) + " | 도:" + shortMD(it.s3) + " | 조:" + shortMD(it.s5) + " | 출:" + shortMD(it.s7));
        colBuckets[cIdx].push(pfx + tp + " (" + it.statuses.join("/") + ")\n" + dl);
      }
    }
    var maxLen = 1;
    for (var m = 0; m < 5; m++) if (colBuckets[m].length > maxLen) maxLen = colBuckets[m].length;
    var startR = s1Rows.length;
    for (var l = 0; l < maxLen; l++) s1Rows.push([l === 0 ? wk.label : "", colBuckets[0][l]||"", colBuckets[1][l]||"", colBuckets[2][l]||"", colBuckets[3][l]||"", colBuckets[4][l]||""]);
    if (maxLen > 1) s1Merges.push({ s:{r:startR,c:0}, e:{r:startR+maxLen-1,c:0} });
  }
  var ws1 = XLSX.utils.aoa_to_sheet(s1Rows);
  ws1["!merges"] = s1Merges;
  ws1["!cols"] = [{wch:20},{wch:36},{wch:34},{wch:36},{wch:28},{wch:30}];
  for (var r1 = 0; r1 < s1Rows.length; r1++) {
    for (var c1 = 0; c1 < 6; c1++) {
      var ref1 = XLSX.utils.encode_cell({r:r1,c:c1});
      if (!ws1[ref1]) ws1[ref1] = {t:"s",v:""};
      ws1[ref1].s = r1===0 ? stTitle : r1===1 ? stSub : r1===2 ? stHead : {
        font:{name:"맑은 고딕",sz:9.5,bold:c1===0}, fill:{fgColor:{rgb:c1===0?"F8FAFC":"FFFFFF"}},
        alignment:{horizontal:c1===0?"center":"left",vertical:"center",wrapText:true}, border:bdr
      };
    }
  }
  ws1["!pageSetup"] = { paperSize:8, orientation:"landscape", fitToWidth:1, fitToHeight:1 };
  XLSX.utils.book_append_sheet(wb, ws1, "1.주단위_카테고리_계층표");

  // 시트 2: 마스터 공정표 (14열 + 지연 적색/임박 주황/완료 녹색)
  var s2 = [
    ["통합공정 일정표 (" + dDot + " Rev" + rev + ") - 마스터 공정표 (웹 Import/Export 표준)", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ["대분류","중분류","세부항목","1.제작","2.제작검사","3.도장","4.도장검사","5.조립","6.조립검사","7.출하","진행상태","경고상태","물량","담당/조립팀"]
  ];
  for (var j = 0; j < scheduleData.length; j++) {
    var r2 = scheduleData[j], ds2 = getDelayState(r2);
    var wLabel = ds2 === "delay" ? "지연" : (ds2 === "warn" ? "임박" : "정상");
    s2.push([r2.category, r2.sub, r2.item, r2.s1, r2.s2, r2.s3, r2.s4, r2.s5, r2.s6, r2.s7, r2.status, wLabel, r2.qty||"-", r2.team||"-"]);
  }
  var ws2 = XLSX.utils.aoa_to_sheet(s2);
  ws2["!merges"] = [{ s:{r:0,c:0}, e:{r:0,c:13} }];
  ws2["!cols"] = [{wch:11},{wch:24},{wch:22},{wch:12},{wch:12},{wch:12},{wch:12},{wch:12},{wch:12},{wch:12},{wch:22},{wch:10},{wch:10},{wch:18}];
  for (var rr = 0; rr < s2.length; rr++) {
    var rowWarn = rr > 1 ? s2[rr][11] : "", rowSt = rr > 1 ? String(s2[rr][10]) : "";
    for (var cc = 0; cc < 14; cc++) {
      var ref2 = XLSX.utils.encode_cell({r:rr,c:cc});
      if (!ws2[ref2]) ws2[ref2] = {t:"s",v:""};
      if (rr === 0) ws2[ref2].s = stTitle;
      else if (rr === 1) ws2[ref2].s = stHead;
      else {
        var bg = "FFFFFF";
        if (rowWarn === "지연") bg = (cc===10||cc===11) ? "FEE2E2" : "FEF2F2";
        else if (rowWarn === "임박") bg = (cc===10||cc===11) ? "FFEDD5" : "FFF7ED";
        else if (cc === 10 && isCompletedStatus(rowSt)) bg = "DCFCE7";
        ws2[ref2].s = {
          font:{name:"맑은 고딕",sz:9.5,bold:(cc===0||cc===9||cc===11),color:{rgb:(rowWarn==="지연"&&cc>=10)?"B91C1C":"1E293B"}},
          fill:{fgColor:{rgb:bg}}, alignment:{horizontal:(cc===1||cc===2)?"left":"center",vertical:"center"}, border:bdr
        };
      }
    }
  }
  ws2["!pageSetup"] = { paperSize:8, orientation:"landscape", fitToWidth:1, fitToHeight:0 };
  XLSX.utils.book_append_sheet(wb, ws2, "2.통합공정_일정표");

  // 시트 3: 월간/주간 캘린더 일정표 (복원 완료)
  function getDaySummary(dt) {
    var raw = [];
    for (var i = 0; i < scheduleData.length; i++) {
      var it = scheduleData[i];
      if (it.s1 === dt) raw.push({cat:it.category,st:"제작",name:it.item});
      if (it.s3 === dt) raw.push({cat:it.category,st:"도장",name:it.item});
      if (it.s5 === dt) raw.push({cat:it.category,st:"조립",name:it.item});
      if (it.s7 === dt) raw.push({cat:it.category,st:"출하",name:it.item});
    }
    var grp = {}, ord = [];
    for (var g = 0; g < raw.length; g++) {
      var base = raw[g].name.replace(/\s*#\d+$/, "");
      var k = raw[g].cat + "|" + raw[g].st + "|" + base;
      if (!grp[k]) { grp[k] = {cat:raw[g].cat,st:raw[g].st,base:base,cnt:0,full:raw[g].name}; ord.push(k); }
      grp[k].cnt++;
    }
    return ord.map(function (k) {
      var ob = grp[k];
      return "[" + ob.cat + "/" + ob.st + "] " + (ob.cnt > 1 ? ob.base + "(#1~" + ob.cnt + ")" : ob.full);
    }).join("\n");
  }
  var s3Rows = [
    ["통합공정 월간 · 주간 캘린더 일정표 (" + dDot + " Rev" + rev + ")", "", "", "", "", "", "", ""],
    ["월간 전체 공정 캘린더 (2026.12.13 일 ~ 2027.01.16 토)", "", "", "", "", "", "", ""],
    ["주차", "일 (SUN)", "월 (MON)", "화 (TUE)", "수 (WED)", "목 (THU)", "금 (FRI)", "토 (SAT)"]
  ];
  var s3Merges = [{ s:{r:0,c:0}, e:{r:0,c:7} }, { s:{r:1,c:0}, e:{r:1,c:7} }];
  var mWeeks = [
    { name:"12월 3주", dates:["2026-12-13","2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-19"] },
    { name:"12월 4주", dates:["2026-12-20","2026-12-21","2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26"] },
    { name:"12월 5주", dates:["2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01","2027-01-02"] },
    { name:"1월 1주", dates:["2027-01-03","2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-09"] },
    { name:"1월 2주", dates:["2027-01-10","2027-01-11","2027-01-12","2027-01-13","2027-01-14","2027-01-15","2027-01-16"] }
  ];
  for (var mw = 0; mw < mWeeks.length; mw++) {
    var mStart = s3Rows.length;
    s3Rows.push([mWeeks[mw].name].concat(mWeeks[mw].dates));
    s3Rows.push([""].concat(mWeeks[mw].dates.map(getDaySummary)));
    s3Merges.push({ s:{r:mStart,c:0}, e:{r:mStart+1,c:0} });
  }
  var ws3 = XLSX.utils.aoa_to_sheet(s3Rows);
  ws3["!merges"] = s3Merges;
  ws3["!cols"] = [{wch:14},{wch:24},{wch:24},{wch:24},{wch:24},{wch:24},{wch:24},{wch:24}];
  for (var r3 = 0; r3 < s3Rows.length; r3++) {
    for (var c3 = 0; c3 < 8; c3++) {
      var ref3 = XLSX.utils.encode_cell({r:r3,c:c3});
      if (!ws3[ref3]) ws3[ref3] = {t:"s",v:""};
      var isDt = String(s3Rows[r3][1] || "").indexOf("202") === 0;
      ws3[ref3].s = r3===0 ? stTitle : r3===1 ? stSub : r3===2 ? stHead : {
        font:{name:"맑은 고딕",sz:isDt?9.5:8.5,bold:(c3===0||isDt)},
        fill:{fgColor:{rgb:(c3===0||isDt)?"F1F5F9":"FFFFFF"}},
        alignment:{horizontal:(c3===0||isDt)?"center":"left",vertical:"top",wrapText:true}, border:bdr
      };
    }
  }
  ws3["!pageSetup"] = { paperSize:8, orientation:"landscape", fitToWidth:1, fitToHeight:1 };
  XLSX.utils.book_append_sheet(wb, ws3, "3.월간_주간_캘린더_일정표");

  XLSX.writeFile(wb, "통합공정_일정표_" + dShort + "_Rev" + rev + ".xlsx");
  localStorage.setItem(REV_KEY, String(rev + 1));
  updateRevBtn();
}

function renderAll() {
  renderCategoryTree();
  renderTable();
  renderCalendar();
  updateRevBtn();
}

function bindEvents() {
  document.getElementById("btn-delay-filter").addEventListener("click", toggleDelayFilter);
  document.getElementById("btn-auth").addEventListener("click", handleAdminAuth);
  document.getElementById("btn-refresh").addEventListener("click", function () { fetchFromSupabase(true); });
  document.getElementById("btn-open-add").addEventListener("click", openAddModal);
  document.getElementById("btn-open-import").addEventListener("click", openImportModal);
  document.getElementById("btn-export-csv").addEventListener("click", exportToCSV);
  document.getElementById("btn-export-xlsx").addEventListener("click", exportToXLSX);
  document.getElementById("btn-print").addEventListener("click", function () { window.print(); });
  document.getElementById("btn-group-mode").addEventListener("click", toggleGroupMode);
  document.getElementById("btn-expand-cal").addEventListener("click", toggleExpandCal);
  document.getElementById("btn-prev-month").addEventListener("click", function () { changeMonth(-1); });
  document.getElementById("btn-next-month").addEventListener("click", function () { changeMonth(1); });
  document.getElementById("btn-close-add").addEventListener("click", closeAddModal);
  document.getElementById("btn-save-add").addEventListener("click", addNewRow);
  document.getElementById("btn-close-import").addEventListener("click", closeImportModal);
  document.getElementById("btn-run-import").addEventListener("click", processDataImport);

  document.getElementById("search-input").addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderTable, 120);
  });

  document.getElementById("category-tree").addEventListener("click", function (e) {
    var box = e.target.closest(".cat-box");
    if (box && box.dataset.cat) selectCategory(box.dataset.cat);
  });

  document.getElementById("schedule-tbody").addEventListener("click", function (e) {
    var delBtn = e.target.closest("[data-del]");
    if (delBtn) { deleteRow(delBtn.dataset.del); return; }
    var td = e.target.closest("td.edit");
    if (td && td.parentElement && td.parentElement.dataset.id) {
      editCell(td, td.parentElement.dataset.id, td.dataset.field, td.dataset.type);
    }
  });
}

bindEvents();
updateAuthUI();
renderAll();
fetchFromSupabase(false);
setInterval(function () { fetchFromSupabase(false); }, 10000);
