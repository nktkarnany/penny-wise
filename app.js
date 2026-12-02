"use strict";

// ---------- Constants ----------

const TYPES = ["FOOD", "GROCERY", "TRANSPORT", "TRAVEL", "BILLS", "HEALTH", "SHOPPING", "FUN", "PERSONAL", "GIVING"];
const SYMBOLS = { INR: "₹", USD: "$", EUR: "€", AED: "AED ", THB: "฿" };
const FOREIGN = ["USD", "EUR", "AED", "THB"];
const AED_PER_USD = 3.6725; // fixed peg; Frankfurter does not list AED
const STORAGE_KEY = "pennywise:v1";
const SEED_RATES = { USD: 92.99, EUR: 100.95, AED: 25.32, THB: 2.73 }; // rupees per 1 unit, used until the first update

// ---------- Small helpers ----------

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateFromISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysSince(iso) {
  return Math.floor((dateFromISO(todayISO()) - dateFromISO(iso)) / 86400000);
}

function dayLabel(iso) {
  const d = dateFromISO(iso);
  const month = d.toLocaleDateString("en-GB", { month: "short" });
  const weekday = d.toLocaleDateString("en-GB", { weekday: "short" });
  return `${d.getDate()} ${month} · ${weekday}`;
}

function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function rupees(n) {
  const whole = Number.isInteger(n);
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

function original(amount, currency) {
  if (currency === "INR") return rupees(amount);
  return SYMBOLS[currency] + amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function parseAmount(text) {
  const n = parseFloat(String(text).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function sumInr(list) {
  return Math.round(list.reduce((s, e) => s + e.inr, 0) * 100) / 100;
}

// ---------- Data ----------

function freshData() {
  return { expenses: [], rates: { ...SEED_RATES }, ratesDate: "2026-12-02", ratesSource: "seed", lastBackup: null, theme: "auto" };
}

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.expenses)) return { ...freshData(), ...saved };
  } catch (e) { /* fall through */ }
  return freshData();
}

let data = loadData();

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    toast("Could not save. Storage may be full or blocked.");
  }
}

// Categories are not stored separately: they are worked out from past expenses.
// The latest expense for a category decides its remembered type and usual amount.
function categoryIndex() {
  const sorted = [...data.expenses].sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
  const index = new Map();
  for (const e of sorted) {
    const key = e.category.toLowerCase();
    const prev = index.get(key);
    index.set(key, {
      category: e.category,
      type: e.type,
      amount: e.amount,
      currency: e.currency,
      count: (prev ? prev.count : 0) + 1
    });
  }
  return index;
}

// ---------- Theme ----------

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

// "auto" follows the phone; "light" and "dark" are chosen in Settings
function applyTheme() {
  const dark = data.theme === "dark" || (data.theme === "auto" && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').setAttribute("content", dark ? "#121513" : "#F7F5F0");
}

darkQuery.addEventListener("change", applyTheme);

$("theme").onclick = (ev) => {
  const btn = ev.target.closest("button");
  if (!btn) return;
  data.theme = btn.dataset.theme;
  saveData();
  applyTheme();
  renderSettings();
};

// ---------- UI state ----------

const state = {
  month: todayISO().slice(0, 7),
  filter: null,
  selecting: false,
  selected: new Set()
};

let toastTimer;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

// ---------- Home screen ----------

function monthExpenses() {
  return data.expenses.filter((e) => e.date.startsWith(state.month));
}

function visibleExpenses() {
  const all = monthExpenses();
  return state.filter ? all.filter((e) => e.type === state.filter) : all;
}

function render() {
  const all = monthExpenses();
  if (state.filter && !all.some((e) => e.type === state.filter)) state.filter = null;
  const visible = visibleExpenses();

  $("month-label").textContent = monthLabel(state.month);
  $("total").textContent = rupees(sumInr(visible));
  $("total-label").textContent = state.filter ? `${state.filter.charAt(0) + state.filter.slice(1).toLowerCase()} this month` : "Spent this month (in ₹)";
  $("count").textContent = `${visible.length} ${visible.length === 1 ? "expense" : "expenses"}`;

  renderChips(all);
  renderList(visible);
  renderBars(visible);
}

function renderChips(all) {
  const chips = $("chips");
  chips.hidden = state.selecting || all.length === 0;
  const types = TYPES.filter((t) => all.some((e) => e.type === t));
  types.sort((a, b) => sumInr(all.filter((e) => e.type === b)) - sumInr(all.filter((e) => e.type === a)));
  const items = [{ type: null, label: "All", total: sumInr(all) }].concat(
    types.map((t) => ({ type: t, label: t.charAt(0) + t.slice(1).toLowerCase(), total: sumInr(all.filter((e) => e.type === t)) }))
  );
  chips.innerHTML = items
    .map((c) => `<button class="chip${state.filter === c.type ? " on" : ""}" data-type="${c.type || ""}">${esc(c.label)} ${rupees(c.total)}</button>`)
    .join("");
}

function renderList(visible) {
  const byDay = new Map();
  [...visible]
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)
    .forEach((e) => {
      if (!byDay.has(e.date)) byDay.set(e.date, []);
      byDay.get(e.date).push(e);
    });

  $("list").innerHTML = [...byDay.entries()]
    .map(([date, list]) => `
      <section class="day">
        <div class="day-head"><span>${dayLabel(date)}</span><span>${rupees(sumInr(list))}</span></div>
        <div class="rows">${list.map(rowHtml).join("")}</div>
      </section>`)
    .join("");

  $("empty").hidden = monthExpenses().length > 0;
}

function rowHtml(e) {
  const picked = state.selected.has(e.id);
  const box = state.selecting ? `<span class="box">${picked ? "✓" : ""}</span>` : "";
  const orig = e.currency !== "INR" ? `<span>${esc(original(e.amount, e.currency))}</span>` : "";
  return `
    <button class="row${picked ? " sel" : ""}" data-id="${e.id}">
      ${box}
      <div class="main"><span class="cat">${esc(e.category)}</span><span class="pill t-${e.type}">${e.type}</span></div>
      <div class="amt"><strong>${rupees(e.inr)}</strong>${orig}</div>
    </button>`;
}

function renderBars(visible) {
  $("select-bar").hidden = !state.selecting;
  $("bar-browse").hidden = state.selecting;
  $("bar-select").hidden = !state.selecting;
  if (!state.selecting) return;

  const picked = visible.filter((e) => state.selected.has(e.id)).length;
  const allPicked = visible.length > 0 && picked === visible.length;
  $("selected-text").textContent = picked ? `${picked} selected` : "Tap rows to select";
  $("select-all").textContent = allPicked ? "Clear" : "Select all";
  const copy = $("copy");
  copy.disabled = picked === 0;
  copy.textContent = picked ? `Copy ${picked} ${picked === 1 ? "row" : "rows"}` : "Pick rows to copy";
}

// Events on the home screen

$("prev").onclick = () => { state.month = shiftMonth(state.month, -1); leaveSelect(); render(); };
$("next").onclick = () => { state.month = shiftMonth(state.month, 1); leaveSelect(); render(); };

$("chips").onclick = (ev) => {
  const btn = ev.target.closest(".chip");
  if (!btn) return;
  const type = btn.dataset.type || null;
  state.filter = state.filter === type ? null : type;
  render();
};

$("list").onclick = (ev) => {
  const row = ev.target.closest(".row");
  if (!row) return;
  const id = row.dataset.id;
  if (state.selecting) {
    if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    render();
  } else {
    openSheet(data.expenses.find((e) => e.id === id));
  }
};

function leaveSelect() {
  state.selecting = false;
  state.selected.clear();
}

$("start-select").onclick = () => { state.selecting = true; state.selected.clear(); render(); };
$("cancel-select").onclick = () => { leaveSelect(); render(); };

$("select-all").onclick = () => {
  const visible = visibleExpenses();
  const allPicked = visible.every((e) => state.selected.has(e.id));
  state.selected.clear();
  if (!allPicked) visible.forEach((e) => state.selected.add(e.id));
  render();
};

$("copy").onclick = async () => {
  const rows = visibleExpenses()
    .filter((e) => state.selected.has(e.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
  if (!rows.length) return;
  const text = rows.map((e) => sheetRow(e).join("\t")).join("\n");
  const ok = await copyText(text);
  leaveSelect();
  render();
  toast(ok ? `Copied ${rows.length} ${rows.length === 1 ? "row" : "rows"}. Paste into Sheets.` : "Copy was blocked. Try again.");
};

// Columns match the monthly Google Sheet: DATE, AMOUNT, EXPENSE CATEGORY, TYPE OF EXPENSE, INFO.
// Amount is always rupees; the original amount goes into INFO for other currencies.
function sheetRow(e) {
  const info = [];
  if (e.currency !== "INR") info.push(original(e.amount, e.currency));
  if (e.note) info.push(e.note);
  return [e.date, e.inr.toFixed(2), e.category, e.type, info.join(" · ")];
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { /* ignore */ }
    area.remove();
    return ok;
  }
}

// ---------- Add / edit sheet ----------

const sheet = $("sheet");
let form = null; // { editingId, currency, rate, type, typeManual, showPicker }

$("new").onclick = () => openSheet(null);
$("sheet-cancel").onclick = () => sheet.close();

const currencyLabel = (c) => (c === "AED" ? "AED" : `${SYMBOLS[c]} ${c}`);

$("currency").innerHTML = ["INR", ...FOREIGN].map((c) => `<option value="${c}">${currencyLabel(c)}</option>`).join("");
$("type-chips").innerHTML = TYPES.map((t) => `<button type="button" data-type="${t}">${t}</button>`).join("");

function openSheet(expense) {
  if (expense) {
    form = { editingId: expense.id, currency: expense.currency, rate: expense.rate, type: expense.type, typeManual: true, showPicker: false, created: expense.created };
    $("sheet-title").textContent = "Edit expense";
    $("amount").value = String(expense.amount);
    $("category").value = expense.category;
    $("date").value = expense.date;
    $("note").value = expense.note || "";
  } else {
    form = { editingId: null, currency: "INR", rate: 1, type: null, typeManual: false, showPicker: false };
    $("sheet-title").textContent = "New expense";
    $("amount").value = "";
    $("category").value = "";
    $("date").value = todayISO();
    $("note").value = "";
  }
  $("note").hidden = $("note").value === "";
  $("currency").value = form.currency;
  $("delete").hidden = !expense;
  $("save-another").hidden = !!expense;
  hideSuggestions();
  updateSheet();
  sheet.showModal();
  if (!expense) setTimeout(() => $("amount").focus(), 50);
}

function updateSheet() {
  const known = categoryIndex().get($("category").value.trim().toLowerCase());
  const cur = form.currency;

  // Rate and converted amount
  const foreign = cur !== "INR";
  $("rate-hint").hidden = !foreign;
  if (foreign) {
    const inr = Math.round(parseAmount($("amount").value) * form.rate * 100) / 100;
    $("converted").textContent = "≈ " + rupees(inr);
    $("edit-rate").textContent = `1 ${cur} = ₹${form.rate.toFixed(2)} · edit rate`;
  }

  // "Usually ₹648 for Uber"
  $("amount-hint").textContent = known ? `Usually ${original(known.amount, known.currency)} for ${known.category}` : "";

  // Type: collapsed pill for known categories, full picker otherwise
  const collapsed = !!known && !form.showPicker && !!form.type;
  $("type-collapsed").hidden = !collapsed;
  $("type-picker").hidden = collapsed;
  if (collapsed) {
    $("type-pill").textContent = form.type;
    $("type-pill").className = `pill t-${form.type}`;
  } else {
    $("type-note").textContent = known ? "" : "New category: pick once, remembered next time";
    document.querySelectorAll("#type-chips button").forEach((b) => b.classList.toggle("on", b.dataset.type === form.type));
  }

  // Date and note
  const iso = $("date").value || todayISO();
  const d = dateFromISO(iso);
  const short = `${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "short" })}`;
  $("date-text").textContent = (iso === todayISO() ? `Today, ${short}` : `${short} ${d.getFullYear()}`) + " ▾";
  const hasNote = $("note").value !== "" || !$("note").hidden;
  $("note").hidden = !hasNote;
  $("add-note").hidden = hasNote;

  // Save button
  const save = $("save");
  save.disabled = !form.type;
  save.textContent = !form.type ? "Pick a type to save" : form.editingId ? "Save changes" : "Save expense";
  $("save-another").disabled = !form.type;
}

// Category suggestions: at most 3, most used first
function showSuggestions() {
  const query = $("category").value.trim().toLowerCase();
  const matches = [...categoryIndex().values()]
    .filter((c) => query && c.category.toLowerCase().includes(query) && c.category.toLowerCase() !== query)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const box = $("suggestions");
  box.hidden = matches.length === 0;
  box.innerHTML = matches.map((c) => `<button type="button" data-cat="${esc(c.category)}">${esc(c.category)}</button>`).join("");
}

function hideSuggestions() {
  $("suggestions").hidden = true;
}

$("category").oninput = () => {
  const known = categoryIndex().get($("category").value.trim().toLowerCase());
  if (!form.typeManual) {
    form.type = known ? known.type : null;
    form.showPicker = false;
  }
  showSuggestions();
  updateSheet();
};

$("suggestions").onclick = (ev) => {
  const btn = ev.target.closest("button");
  if (!btn) return;
  $("category").value = btn.dataset.cat;
  hideSuggestions();
  $("category").oninput();
};

$("type-chips").onclick = (ev) => {
  const btn = ev.target.closest("button");
  if (!btn) return;
  form.type = btn.dataset.type;
  form.typeManual = true;
  form.showPicker = !categoryIndex().has($("category").value.trim().toLowerCase());
  updateSheet();
};

$("type-change").onclick = () => { form.showPicker = true; updateSheet(); };

$("currency").onchange = () => {
  form.currency = $("currency").value;
  form.rate = form.currency === "INR" ? 1 : data.rates[form.currency];
  updateSheet();
};

$("edit-rate").onclick = () => {
  const answer = prompt(`1 ${form.currency} = how many rupees?`, form.rate.toFixed(2));
  const n = parseAmount(answer || "");
  if (n > 0) { form.rate = n; updateSheet(); }
};

$("amount").oninput = updateSheet;
$("date").onchange = updateSheet;
$("add-note").onclick = () => { $("note").hidden = false; updateSheet(); $("note").focus(); };

function saveForm(addAnother) {
  const amount = parseAmount($("amount").value);
  const typed = $("category").value.trim();
  if (!(amount > 0)) { toast("Enter an amount"); $("amount").focus(); return; }
  if (!typed) { toast("Enter a category"); $("category").focus(); return; }
  if (!form.type) return;

  // Reuse the existing spelling so "milk" and "Milk" stay one category
  const known = categoryIndex().get(typed.toLowerCase());
  const expense = {
    id: form.editingId || String(Date.now()) + Math.random().toString(36).slice(2, 6),
    date: $("date").value || todayISO(),
    amount,
    currency: form.currency,
    rate: form.rate,
    inr: Math.round(amount * form.rate * 100) / 100,
    category: known ? known.category : typed,
    type: form.type,
    note: $("note").value.trim(),
    created: form.created || Date.now()
  };

  if (form.editingId) data.expenses = data.expenses.map((e) => (e.id === expense.id ? expense : e));
  else data.expenses.push(expense);
  saveData();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  state.month = expense.date.slice(0, 7);
  render();

  if (addAnother) {
    const keep = { date: $("date").value, currency: form.currency, rate: form.rate };
    openSheetFresh(keep);
    toast("Saved. Add the next one.");
  } else {
    sheet.close();
    toast("Saved");
  }
}

function openSheetFresh(keep) {
  form = { editingId: null, currency: keep.currency, rate: keep.rate, type: null, typeManual: false, showPicker: false };
  $("amount").value = "";
  $("category").value = "";
  $("note").value = "";
  $("note").hidden = true;
  $("date").value = keep.date;
  hideSuggestions();
  updateSheet();
  $("amount").focus();
}

$("form").onsubmit = (ev) => { ev.preventDefault(); saveForm(false); };
$("save-another").onclick = () => saveForm(true);

$("delete").onclick = () => {
  if (!confirm("Delete this expense?")) return;
  data.expenses = data.expenses.filter((e) => e.id !== form.editingId);
  saveData();
  sheet.close();
  render();
  toast("Deleted");
};

// ---------- Settings: rates, export, backup ----------

const settings = $("settings");

$("open-settings").onclick = () => { renderSettings(); settings.showModal(); };
$("settings-close").onclick = () => settings.close();

function renderSettings() {
  document.querySelectorAll("#theme button").forEach((b) => b.classList.toggle("on", b.dataset.theme === data.theme));

  $("rates").innerHTML = FOREIGN.map((c) => `
    <label class="rate"><span>${currencyLabel(c)}</span><span class="muted">1 =</span>
    <input data-cur="${c}" inputmode="decimal" value="₹${data.rates[c].toFixed(2)}" aria-label="${c} rate in rupees"></label>`).join("");

  const source = data.ratesSource === "api" ? `Fetched from Frankfurter (ECB rates) on ${data.ratesDate}. AED is worked out from its fixed USD peg.`
    : data.ratesSource === "manual" ? "Edited by hand." : "Starting rates. Tap Update rates when you are online.";
  $("rates-note").textContent = source;

  const last = data.lastBackup;
  $("backup-note").textContent = "Data lives on this phone only. " +
    (last ? `Last backup: ${daysSince(last) === 0 ? "today" : daysSince(last) + " days ago"}.` : "No backup yet.");
}

$("rates").onchange = (ev) => {
  const input = ev.target.closest("input");
  if (!input) return;
  const n = parseAmount(input.value);
  if (n > 0) {
    data.rates[input.dataset.cur] = n;
    data.ratesSource = "manual";
    saveData();
  }
  renderSettings();
};

async function fetchRates() {
  const res = await fetch("https://api.frankfurter.dev/v1/latest?base=INR&symbols=USD,EUR,THB");
  if (!res.ok) throw new Error("Rates request failed");
  const json = await res.json();
  const usd = 1 / json.rates.USD;
  data.rates = {
    USD: round4(usd),
    EUR: round4(1 / json.rates.EUR),
    THB: round4(1 / json.rates.THB),
    AED: round4(usd / AED_PER_USD)
  };
  data.ratesDate = json.date;
  data.ratesSource = "api";
  saveData();
}

const round4 = (n) => Math.round(n * 10000) / 10000;

$("update-rates").onclick = async () => {
  const btn = $("update-rates");
  btn.disabled = true;
  btn.textContent = "Updating…";
  try {
    await fetchRates();
    toast("Rates updated");
  } catch (e) {
    toast("Could not update. Check your connection.");
  }
  btn.disabled = false;
  btn.textContent = "Update rates";
  renderSettings();
};

// Refresh rates quietly when online and they are more than a day old (never overwrite hand-edited ones)
async function refreshRatesQuietly() {
  if (!navigator.onLine || data.ratesSource === "manual") return;
  if (data.ratesDate && daysSince(data.ratesDate) < 1) return;
  try { await fetchRates(); } catch (e) { /* offline or blocked: keep saved rates */ }
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

$("csv").onclick = () => {
  const rows = monthExpenses().sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
  const lines = [["DATE", "AMOUNT", "EXPENSE CATEGORY", "TYPE OF EXPENSE", "INFO"], ...rows.map(sheetRow)];
  download(`penny-wise-${state.month}.csv`, lines.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
};

$("backup").onclick = () => {
  download(`penny-wise-backup-${todayISO()}.json`, JSON.stringify(data, null, 2), "application/json");
  data.lastBackup = todayISO();
  saveData();
  renderSettings();
};

$("restore").onclick = () => $("restore-file").click();

$("restore-file").onchange = async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    if (!backup || !Array.isArray(backup.expenses)) throw new Error("Not a Penny Wise backup");
    if (!confirm(`Replace everything on this phone with this backup (${backup.expenses.length} expenses)?`)) return;
    data = { ...freshData(), ...backup };
    saveData();
    render();
    renderSettings();
    toast("Backup restored");
  } catch (e) {
    toast("That file is not a valid backup.");
  }
};

// ---------- Start ----------

applyTheme();
render();
refreshRatesQuietly();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* app still works online */ });
}
