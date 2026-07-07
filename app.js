/* ============================================================
   Fialda Stock Screener — client-side app
   Calls Fialda's internal GetDataByFilter endpoint directly from
   the browser. See README.md for the CORS caveat: this endpoint
   was built for fwt.fialda.com and may reject cross-origin calls
   from a github.io domain. If that happens you'll see the error
   surfaced in the status line and will need a small proxy
   (instructions in README.md).
   ============================================================ */

const API_URL = "https://fwtapi1.fialda.com/api/services/app/Stock/GetDataByFilter";
const STORAGE_KEY = "fialda_screener_tokens_v1";

// ---------- token storage ----------
function loadTokens() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { appid: "", auth: "", sa: "" };
  } catch (e) {
    return { appid: "", auth: "", sa: "" };
  }
}
function saveTokens(tokens) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
}

let tokens = loadTokens();

// Gán token mặc định (có thể thay qua modal)
if (!tokens.appid) tokens.appid = "F7335346-0CB8-49A1-B9CB-A59504CBEF14";
if (!tokens.auth) tokens.auth = "74fd155c-50d0-421f-b6f7-bbbe91bdcdec";
if (!tokens.sa) tokens.sa = "242476528646017305183";

// ---------- state ----------
let rawRows = [];      // full dataset as returned by API, flattened to array of objects
let columns = [];      // column keys, in display order
let sortState = { col: null, dir: 1 };
let columnFilters = {}; // { colKey: {min, max} } for numeric, {text} for string

// ---------- DOM refs ----------
const $ = (id) => document.getElementById(id);
const btnSettings = $("btn-settings");
const modalBackdrop = $("modal-backdrop");
const btnModalCancel = $("btn-modal-cancel");
const btnModalSave = $("btn-modal-save");
const tokAppid = $("tok-appid");
const tokAuth = $("tok-auth");
const tokSa = $("tok-sa");
const btnFetch = $("btn-fetch");
const fetchStatus = $("fetch-status");
const searchBox = $("search-box");
const tableHead = $("table-head");
const tableBody = $("table-body");
const rowCount = $("row-count");
const btnExport = $("btn-export");
const columnFiltersCard = $("column-filters-card");
const columnFiltersDiv = $("column-filters");

// ---------- settings modal ----------
function openSettings() {
  tokAppid.value = tokens.appid || "";
  tokAuth.value = tokens.auth || "";
  tokSa.value = tokens.sa || "";
  modalBackdrop.hidden = false;
}
function closeSettings() { modalBackdrop.hidden = true; }

btnSettings.addEventListener("click", openSettings);
btnModalCancel.addEventListener("click", closeSettings);
modalBackdrop.addEventListener("click", (e) => { if (e.target === modalBackdrop) closeSettings(); });
btnModalSave.addEventListener("click", () => {
  tokens = { appid: tokAppid.value.trim(), auth: tokAuth.value.trim(), sa: tokSa.value.trim() };
  saveTokens(tokens);
  closeSettings();
  fetchStatus.textContent = "Đã lưu token. Nhấn \"Tải dữ liệu\" để lấy dữ liệu.";
});

// ---------- fetch ----------
btnFetch.addEventListener("click", fetchData);

async function fetchData() {
  if (!tokens.auth || !tokens.sa || !tokens.appid) {
    fetchStatus.textContent = "⚠ Thiếu token. Mở \"Thiết lập token\" và nhập đủ appid / authorizations / sa.";
    openSettings();
    return;
  }

  const exchanges = Array.from(document.querySelectorAll('.chip input[type="checkbox"]:checked'))
    .map((el) => el.value);

  const body = {
    faFilter: null,
    taFilter: null,
    booleanFilter: { AvailableForFASearching: true },
    pageNumber: 1,
    pageSize: 10000,
    exchanges: exchanges,
    icbCodes: null,
    sortColumn: "Symbol",
    isDesc: false,
    fAFilterSub: null,
    faKeys: null,
    wlOrPId: null,
    tradingTime: null,
  };

  fetchStatus.textContent = "Đang tải dữ liệu...";
  btnFetch.disabled = true;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json;charset=UTF-8",
        "accept": "application/json, text/plain, */*",
        "appid": tokens.appid,
        "authorizations": tokens.auth,
        "sa": tokens.sa,
        "abp.tenantid": "6",
        ".aspnetcore.culture": "vi-VN",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}. Token có thể đã hết hạn — hãy lấy token mới từ DevTools.`);
    }

    const json = await res.json();
    const items = extractItems(json);

    if (!items || items.length === 0) {
      fetchStatus.textContent = "Tải xong nhưng không tìm thấy dòng dữ liệu nào trong response. Kiểm tra cấu trúc JSON trả về (xem console).";
      console.log("Fialda response:", json);
      return;
    }

    rawRows = items;
    columns = Object.keys(items[0]);
    buildColumnFilters();
    renderTable();
    updatePulse();
    fetchStatus.textContent = `Đã tải ${items.length} mã lúc ${new Date().toLocaleTimeString("vi-VN")}.`;
  } catch (err) {
    console.error(err);
    fetchStatus.textContent =
      "✗ Lỗi khi gọi API: " + err.message +
      ". Nếu đây là lỗi CORS/Failed to fetch, xem mục 'Nếu bị chặn CORS' trong README.md.";
  } finally {
    btnFetch.disabled = false;
  }
}

// Try a few common response shapes to find the array of stock rows.
function extractItems(json) {
  const candidates = [
    json?.result?.items,
    json?.result?.data,
    json?.result?.stocks,
    json?.result,
    json?.items,
    json?.data,
    json,
  ];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length && typeof c[0] === "object") return c;
  }
  return null;
}

// ---------- column filters (dynamic, built from actual data) ----------
function isNumericColumn(col) {
  return rawRows.some((r) => typeof r[col] === "number");
}

function buildColumnFilters() {
  columnFilters = {};
  columnFiltersDiv.innerHTML = "";
  columnFiltersCard.hidden = false;

  const numericCols = columns.filter(isNumericColumn);

  numericCols.forEach((col) => {
    columnFilters[col] = { min: "", max: "" };
    const row = document.createElement("div");
    row.className = "col-filter-row";
    row.innerHTML = `
      <span>${col}</span>
      <div class="col-filter-inputs">
        <input class="input" type="number" placeholder="min" data-col="${col}" data-bound="min">
        <input class="input" type="number" placeholder="max" data-col="${col}" data-bound="max">
      </div>
    `;
    columnFiltersDiv.appendChild(row);
  });

  columnFiltersDiv.querySelectorAll("input").forEach((inp) => {
    inp.addEventListener("input", () => {
      const col = inp.dataset.col;
      const bound = inp.dataset.bound;
      columnFilters[col][bound] = inp.value;
      renderTable();
    });
  });
}

searchBox.addEventListener("input", renderTable);

// ---------- filtering + sorting + rendering ----------
function getFilteredSortedRows() {
  const q = searchBox.value.trim().toLowerCase();

  let rows = rawRows.filter((r) => {
    if (q) {
      const hay = Object.values(r).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    for (const col in columnFilters) {
      const { min, max } = columnFilters[col];
      const v = r[col];
      if (min !== "" && !(v >= parseFloat(min))) return false;
      if (max !== "" && !(v <= parseFloat(max))) return false;
    }
    return true;
  });

  if (sortState.col) {
    const col = sortState.col;
    rows = rows.slice().sort((a, b) => {
      const av = a[col], bv = b[col];
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * sortState.dir;
      return String(av).localeCompare(String(bv)) * sortState.dir;
    });
  }

  return rows;
}

function renderTable() {
  if (!columns.length) return;
  const rows = getFilteredSortedRows();

  tableHead.innerHTML = "";
  const trh = document.createElement("tr");
  columns.forEach((col) => {
    const th = document.createElement("th");
    th.textContent = col;
    if (sortState.col === col) th.className = sortState.dir === 1 ? "sorted" : "sorted-asc";
    th.addEventListener("click", () => {
      if (sortState.col === col) sortState.dir *= -1;
      else { sortState.col = col; sortState.dir = 1; }
      renderTable();
    });
    trh.appendChild(th);
  });
  tableHead.appendChild(trh);

  tableBody.innerHTML = "";
  if (!rows.length) {
    tableBody.innerHTML = `<tr><td class="empty-cell" colspan="${columns.length}">Không có dòng nào khớp bộ lọc.</td></tr>`;
  } else {
    const frag = document.createDocumentFragment();
    rows.forEach((r) => {
      const tr = document.createElement("tr");
      columns.forEach((col) => {
        const td = document.createElement("td");
        td.textContent = r[col] ?? "";
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    });
    tableBody.appendChild(frag);
  }

  rowCount.textContent = `${rows.length} / ${rawRows.length} dòng`;
}

// ---------- market pulse strip ----------
// Uses VN convention: change > 0 => tăng (red), change < 0 => giảm (green).
// Looks for a plausible "change" field among common Fialda-style names.
function guessChangeField() {
  const candidates = ["Change", "PriceChange", "ChangePercent", "PctChange", "Diff", "PriceDiff"];
  return candidates.find((c) => columns.includes(c));
}

function updatePulse() {
  const field = guessChangeField();
  $("pulse-total").querySelector(".pulse-n").textContent = rawRows.length;

  if (!field) {
    $("pulse-up").querySelector(".pulse-n").textContent = "–";
    $("pulse-down").querySelector(".pulse-n").textContent = "–";
    $("pulse-ref").querySelector(".pulse-n").textContent = "–";
    $("pulse-time").textContent = "Không xác định được cột biến động giá — xem console để đối chiếu tên cột";
    return;
  }

  let up = 0, down = 0, ref = 0;
  rawRows.forEach((r) => {
    const v = r[field];
    if (typeof v !== "number") return;
    if (v > 0) up++;
    else if (v < 0) down++;
    else ref++;
  });

  $("pulse-up").querySelector(".pulse-n").textContent = up;
  $("pulse-down").querySelector(".pulse-n").textContent = down;
  $("pulse-ref").querySelector(".pulse-n").textContent = ref;
  $("pulse-time").textContent = "Cập nhật lúc " + new Date().toLocaleTimeString("vi-VN");
}

// ---------- CSV export ----------
btnExport.addEventListener("click", () => {
  if (!rawRows.length) return;
  const rows = getFilteredSortedRows();
  const header = columns.join(",");
  const lines = rows.map((r) =>
    columns.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(",")
  );
  const csv = [header, ...lines].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fialda-screener-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});
