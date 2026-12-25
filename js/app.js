import * as store from "./store.js";
import { state, COLORS } from "./store.js";
import {
  todayKey, monthKey, addDays, addMonths, parseKey, daysInMonth,
  dayLabel, monthLabel, parseAmount, money, centsToInput,
} from "./format.js";

/* ==========================================================================
   Tiny DOM helpers
   ========================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);

/** h("div.cls", { attr }, ...children) — builds elements without innerHTML. */
function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "style") for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const ICONS = {
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>',
  arrow: '<path d="m9 18 6-6-6-6"/>',
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name];
  return svg;
}

const dot = (color) => h("span.dot", { style: { "--c": color } });
const fmt = (cents, opts) => money(cents, state.currency, opts);
const UNCATEGORIZED = { id: "", name: "Uncategorized", color: "#a8a49c", budget: 0 };
const catOf = (id) => store.getCategory(id) ?? UNCATEGORIZED;

/** Restart a CSS animation class on an element. */
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/* ==========================================================================
   View state (not persisted — the app always opens on Today)
   ========================================================================== */
const ui = {
  view: "today",
  day: todayKey(),
  month: monthKey(new Date()),
  category: null,
  editingId: null,
  justAdded: null,
};

function pickInitialCategory() {
  const valid = (id) => id && store.getCategory(id);
  ui.category = valid(ui.category) ? ui.category
    : valid(state.lastCategory) ? state.lastCategory
    : state.categories[0]?.id ?? null;
}

/* ==========================================================================
   Toast with optional Undo
   ========================================================================== */
const toastEl = $("#toast");
let toastTimer;
function toast(message, action) {
  $("#toast-msg").textContent = message;
  const btn = $("#toast-action");
  btn.hidden = !action;
  if (action) {
    btn.textContent = action.label;
    btn.onclick = () => { action.run(); hideToast(); };
  }
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 5000 : 2600);
}
function hideToast() { toastEl.classList.remove("show"); }

store.onSaveError(() => toast("Couldn't save — browser storage is full or blocked."));

/* ==========================================================================
   View switching
   ========================================================================== */
const seg = $("#view-switch");
function setView(view) {
  if (ui.view === view) return;
  ui.view = view;
  seg.dataset.active = view;
  for (const btn of seg.querySelectorAll("button")) btn.setAttribute("aria-selected", btn.dataset.view === view);
  $("#view-today").hidden = view !== "today";
  $("#view-budget").hidden = view !== "budget";
  if (view === "budget") {
    renderBudget();
    replay($("#month-body"), "swap");
  } else {
    renderToday();
  }
}
seg.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-view]");
  if (btn) setView(btn.dataset.view);
});

/* ==========================================================================
   TODAY view
   ========================================================================== */
const amountInput = $("#entry-amount");
const noteInput = $("#entry-note");
const list = $("#expense-list");

function setJump(btn, visible) {
  btn.classList.toggle("is-hidden", !visible);
  btn.tabIndex = visible ? 0 : -1;
  btn.setAttribute("aria-hidden", !visible);
}

function renderDayHeader(dir = 0) {
  const { rel, md } = dayLabel(ui.day);
  $("#day-rel").textContent = rel;
  $("#day-md").textContent = md;
  const isToday = ui.day === todayKey();
  $("#next-day").disabled = isToday;
  setJump($("#jump-today"), !isToday);
  document.title = isToday ? "Daily Budget" : `${rel}, ${md} · Daily Budget`;
  if (dir) {
    const title = $("#day-title");
    title.style.setProperty("--dir", dir);
    replay(title, "swap");
  }
}

function renderPills() {
  const wrap = $("#entry-cats");
  wrap.replaceChildren(
    ...state.categories.map((c) =>
      h("button.pill", {
        type: "button",
        role: "radio",
        "aria-checked": String(c.id === ui.category),
        tabIndex: c.id === ui.category ? 0 : -1,
        "data-id": c.id,
      }, dot(c.color), c.name || "Untitled")
    )
  );
}

function selectCategory(id, focus) {
  ui.category = id;
  for (const p of $("#entry-cats").children) {
    const on = p.dataset.id === id;
    p.setAttribute("aria-checked", on);
    p.tabIndex = on ? 0 : -1;
    if (on && focus) p.focus();
  }
}

$("#entry-cats").addEventListener("click", (e) => {
  const pill = e.target.closest(".pill");
  if (!pill) return;
  selectCategory(pill.dataset.id);
  amountInput.focus({ preventScroll: true });
});

// Arrow keys move between category pills (radio-group behaviour)
$("#entry-cats").addEventListener("keydown", (e) => {
  const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!(e.key in keys)) return;
  e.preventDefault();
  const ids = state.categories.map((c) => c.id);
  const i = (ids.indexOf(ui.category) + keys[e.key] + ids.length) % ids.length;
  selectCategory(ids[i], true);
});

function expenseRow(exp) {
  const cat = catOf(exp.categoryId);
  const title = exp.note || cat.name;
  const row = h("li.exp", { "data-id": exp.id },
    dot(cat.color),
    h("button.exp-main", { type: "button", "data-act": "edit", "aria-label": `Edit ${title}, ${fmt(exp.amount)}` },
      h("span.exp-note", {}, title),
      exp.note ? h("span.exp-cat", {}, cat.name) : null,
    ),
    h("span.exp-amt.num", {}, fmt(exp.amount)),
    h("span.exp-actions", {},
      h("button.icon-btn", { type: "button", "data-act": "edit", "aria-label": `Edit ${title}`, title: "Edit" }, icon("edit")),
      h("button.icon-btn.del", { type: "button", "data-act": "delete", "aria-label": `Delete ${title}`, title: "Delete" }, icon("trash")),
    ),
  );
  if (exp.id === ui.justAdded) row.classList.add("enter");
  return row;
}

function editRow(exp) {
  const amount = h("input.field.num", { value: centsToInput(exp.amount), inputMode: "decimal", "aria-label": "Amount", enterKeyHint: "done" });
  const select = h("select.field", { "aria-label": "Category" },
    ...state.categories.map((c) => h("option", { value: c.id, selected: c.id === exp.categoryId }, c.name || "Untitled")),
    store.getCategory(exp.categoryId) ? null : h("option", { value: exp.categoryId, selected: true }, "Uncategorized"),
  );
  const note = h("input.field.edit-note", { value: exp.note, placeholder: "Note (optional)", maxLength: 60, "aria-label": "Note", enterKeyHint: "done" });

  const commit = () => {
    const cents = parseAmount(amount.value);
    if (!(cents > 0)) { replay(amount, "shake"); amount.focus(); return; }
    store.updateExpense(exp.id, { amount: cents, categoryId: select.value, note: note.value.trim() });
    ui.editingId = null;
    renderToday();
    toast("Expense updated");
  };
  const cancel = () => { ui.editingId = null; renderToday(); };

  const row = h("li.exp.editing", {
    "data-id": exp.id,
    onkeydown: (e) => {
      if (e.key === "Enter" && e.target.tagName !== "BUTTON") { e.preventDefault(); commit(); }
      if (e.key === "Escape") { e.preventDefault(); cancel(); }
    },
  },
    h("div.edit-grid", {}, amount, select, note),
    h("div.edit-actions", {},
      h("button.btn-secondary", { type: "button", onclick: () => removeExpense(exp.id) }, "Delete"),
      h("span", { style: { flex: "1" } }),
      h("button.btn-secondary", { type: "button", onclick: cancel }, "Cancel"),
      h("button.btn-primary", { type: "button", onclick: commit }, "Save"),
    ),
  );
  requestAnimationFrame(() => { amount.focus(); amount.select(); });
  return row;
}

function renderToday(dir = 0) {
  renderDayHeader(dir);
  const items = store.expensesOn(ui.day);
  const total = items.reduce((s, e) => s + e.amount, 0);

  list.replaceChildren(...items.map((e) => (e.id === ui.editingId ? editRow(e) : expenseRow(e))));
  list.hidden = items.length === 0;
  const empty = $("#day-empty");
  empty.hidden = items.length > 0;
  empty.textContent = ui.day === todayKey() ? "No expenses logged today." : "Nothing logged on this day.";

  $("#day-count").textContent = items.length ? `${items.length} ${items.length === 1 ? "expense" : "expenses"}` : "Expenses";
  $("#day-total").textContent = fmt(total);
  ui.justAdded = null;

  renderMonthHint();
}

/** One-line monthly pulse under the day list; tapping it opens Budget for that month. */
function renderMonthHint() {
  const hint = $("#month-hint");
  const mKey = ui.day.slice(0, 7);
  const budget = store.totalBudget();
  const spent = [...store.spentByCategory(mKey).values()].reduce((a, b) => a + b, 0);
  if (!budget && !spent) { hint.hidden = true; return; }
  hint.hidden = false;
  const left = budget - spent;
  const ratio = budget ? spent / budget : 0;
  const tone = left < 0 ? "over" : ratio >= 0.85 ? "warn" : "";
  hint.replaceChildren(
    h("span", {}, `${monthLabel(mKey)} · `, h("strong.num", {}, fmt(spent, { whole: true })), budget ? ` of ${fmt(budget, { whole: true })}` : " spent"),
    h("span", { className: `num ${tone}`.trim() },
      budget ? (left < 0 ? `${fmt(-left, { whole: true })} over` : `${fmt(left, { whole: true })} left`) : "",
    ),
  );
  hint.dataset.month = mKey;
}
$("#month-hint").addEventListener("click", (e) => {
  ui.month = e.currentTarget.dataset.month;
  setView("budget");
});

function removeExpense(id) {
  const row = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
  const undo = store.deleteExpense(id);
  ui.editingId = null;
  const finish = () => renderToday();
  if (row && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    row.classList.add("leave");
    row.addEventListener("animationend", finish, { once: true });
  } else finish();
  toast("Expense deleted", { label: "Undo", run: () => { undo(); ui.justAdded = id; renderToday(); } });
}

list.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.closest("li").dataset.id;
  if (btn.dataset.act === "edit") { ui.editingId = id; renderToday(); }
  if (btn.dataset.act === "delete") removeExpense(id);
});

// Add expense
$("#entry-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const cents = parseAmount(amountInput.value);
  if (!(cents > 0) || cents > 1e11) {
    replay($("#amount-field"), "shake");
    amountInput.focus();
    return;
  }
  if (!ui.category) { toast("Add a category first"); openSheet(catSheet); return; }
  const exp = store.addExpense({ amount: cents, categoryId: ui.category, note: noteInput.value, date: ui.day });
  ui.justAdded = exp.id;
  ui.editingId = null;
  amountInput.value = "";
  noteInput.value = "";
  renderToday();
  amountInput.focus({ preventScroll: true });
});
$("#amount-field").addEventListener("animationend", (e) => e.currentTarget.classList.remove("shake"));

// Keep the amount field numeric-ish as you type
amountInput.addEventListener("input", () => {
  const cleaned = amountInput.value.replace(/[^\d.,]/g, "");
  if (cleaned !== amountInput.value) amountInput.value = cleaned;
});

// Day navigation
function goDay(n) {
  const next = addDays(ui.day, n);
  if (next > todayKey()) return;
  ui.day = next;
  ui.editingId = null;
  renderToday(Math.sign(n));
}
function goToday() {
  if (ui.day === todayKey()) return;
  const dir = ui.day < todayKey() ? 1 : -1;
  ui.day = todayKey();
  ui.editingId = null;
  renderToday(dir);
  amountInput.focus({ preventScroll: true });
}
$("#prev-day").addEventListener("click", () => goDay(-1));
$("#next-day").addEventListener("click", () => goDay(1));
$("#jump-today").addEventListener("click", goToday);

// Horizontal swipe on the date header to change days (mobile)
(() => {
  let x0 = null;
  const zone = $("#view-today .datebar");
  zone.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  zone.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) goDay(dx > 0 ? -1 : 1);
  });
})();

/* ==========================================================================
   BUDGET view
   ========================================================================== */
const tone = (spent, budget) => {
  if (!budget) return "";
  if (spent > budget) return "is-over";
  if (spent / budget >= 0.85) return "is-warn";
  return "";
};

function setBar(bar, spent, budget) {
  bar.className = `bar ${tone(spent, budget)}`.trim();
  const pct = budget ? Math.min(100, (spent / budget) * 100) : 0;
  const fill = bar.firstElementChild;
  // start at 0 so the width animates in on first render
  if (!fill.style.width) requestAnimationFrame(() => (fill.style.width = `${pct}%`));
  else fill.style.width = `${pct}%`;
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(Math.round(budget ? (spent / budget) * 100 : 0)));
}

function renderBudget(dir = 0) {
  const current = monthKey(new Date());
  $("#month-title").textContent = monthLabel(ui.month);
  $("#next-month").disabled = ui.month >= current;
  setJump($("#jump-month"), ui.month !== current);
  if (dir) {
    const title = $("#month-title");
    title.style.setProperty("--dir", dir);
    replay(title, "swap");
    replay($("#month-body"), "swap");
  }

  const spentMap = store.spentByCategory(ui.month);
  const totalSpent = [...spentMap.values()].reduce((a, b) => a + b, 0);
  const budget = store.totalBudget();
  const left = budget - totalSpent;

  // Overview
  $("#ov-spent").textContent = fmt(totalSpent);
  const right = $("#ov-left").parentElement;
  right.classList.toggle("is-over", left < 0);
  $("#ov-left-label").textContent = left < 0 ? "Over budget" : `Left of ${fmt(budget, { whole: true })}`;
  $("#ov-left").textContent = fmt(Math.abs(left));
  setBar($("#ov-bar"), totalSpent, budget);

  let foot = "";
  if (!budget) foot = "Set monthly budgets to track what's left.";
  else if (ui.month === current) {
    const daysLeft = daysInMonth(ui.month) - parseKey(todayKey()).getDate() + 1;
    foot = left > 0
      ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left · about ${fmt(Math.floor(left / daysLeft))} a day`
      : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left in ${monthLabel(ui.month)}`;
  } else {
    foot = left >= 0 ? `Finished ${fmt(left)} under budget.` : `Finished ${fmt(-left)} over budget.`;
  }
  $("#ov-foot").textContent = foot;

  // Category rows (plus an "Uncategorized" row for spending from deleted categories)
  const rows = [...state.categories];
  const orphan = [...spentMap.entries()].filter(([id]) => !store.getCategory(id)).reduce((s, [, v]) => s + v, 0);
  if (orphan) rows.push({ ...UNCATEGORIZED, _spent: orphan });

  $("#budget-list").replaceChildren(
    ...rows.map((c) => {
      const spent = c._spent ?? spentMap.get(c.id) ?? 0;
      const bar = h("div.bar", {}, h("span"));
      setBar(bar, spent, c.budget);
      const remain = c.budget - spent;
      let sub;
      if (!c.budget) sub = h("span", {}, "No budget set");
      else if (remain < 0) sub = h("span.over.num", {}, `${fmt(-remain)} over`);
      else sub = h("span", { className: `num ${tone(spent, c.budget) ? "warn" : ""}`.trim() }, `${fmt(remain)} left`);

      return h("li", { className: `budget-row${c.budget ? "" : " no-budget"}` },
        h("div.br-top", {},
          dot(c.color),
          h("span.br-name", {}, c.name || "Untitled"),
          h("span.br-fig.num", {}, h("strong", {}, fmt(spent, { whole: true })), c.budget ? ` / ${fmt(c.budget, { whole: true })}` : ""),
        ),
        bar,
        h("div.br-sub", {}, sub, c.budget ? h("span.num", {}, `${Math.round((spent / c.budget) * 100)}%`) : null),
      );
    })
  );
}

function goMonth(n) {
  const next = addMonths(ui.month, n);
  if (next > monthKey(new Date())) return;
  ui.month = next;
  renderBudget(Math.sign(n));
}
$("#prev-month").addEventListener("click", () => goMonth(-1));
$("#next-month").addEventListener("click", () => goMonth(1));
$("#jump-month").addEventListener("click", () => {
  const cur = monthKey(new Date());
  if (ui.month === cur) return;
  ui.month = cur;
  renderBudget(1);
});

/* ==========================================================================
   Sheets (native <dialog>, animated close, tap backdrop to dismiss)
   ========================================================================== */
const catSheet = $("#cat-sheet");
const settingsSheet = $("#settings-sheet");

function openSheet(dlg) {
  if (dlg === catSheet) renderCatList();
  if (dlg === settingsSheet) renderSettings();
  dlg.showModal();
}

function closeSheet(dlg) {
  if (!dlg.open || dlg.classList.contains("closing")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { dlg.close(); return; }
  dlg.classList.add("closing");
  dlg.querySelector(".sheet-panel").addEventListener("animationend", () => {
    dlg.classList.remove("closing");
    dlg.close();
  }, { once: true });
}

for (const dlg of [catSheet, settingsSheet]) {
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) closeSheet(dlg);
  });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(dlg); });
  dlg.addEventListener("close", refresh);
}

$("#open-settings").addEventListener("click", () => openSheet(settingsSheet));
$("#edit-cats").addEventListener("click", () => openSheet(catSheet));
$("#settings-cats").addEventListener("click", () => {
  settingsSheet.close();
  openSheet(catSheet);
});

/* ---------- Categories & budgets editor ---------- */
const catList = $("#cat-list");

function catRow(cat, isNew) {
  const name = h("input.field", { value: cat.name, placeholder: "Category name", maxLength: 30, "aria-label": "Category name" });
  name.addEventListener("input", () => store.updateCategory(cat.id, { name: name.value.trim() }));
  name.addEventListener("blur", () => {
    if (!name.value.trim()) { name.value = "Untitled"; store.updateCategory(cat.id, { name: "Untitled" }); }
  });

  const budget = h("input.field.num", {
    value: cat.budget ? centsToInput(cat.budget) : "",
    placeholder: "0",
    inputMode: "decimal",
    "aria-label": `Monthly budget for ${cat.name || "category"}`,
  });
  budget.addEventListener("input", () => {
    const cents = parseAmount(budget.value);
    store.updateCategory(cat.id, { budget: cents > 0 ? cents : 0 });
    renderCatTotal();
  });

  const swatchDot = dot(cat.color);
  const swatchBtn = h("button.swatch-btn", { type: "button", "aria-label": "Change color", "aria-expanded": "false" }, swatchDot);

  const row = h("li.cat-row", { "data-id": cat.id },
    swatchBtn,
    name,
    h("label.budget-input-wrap", {}, h("span", { "aria-hidden": "true" }, state.currency), budget),
    h("button.icon-btn.del", {
      type: "button",
      "aria-label": `Delete ${cat.name || "category"}`,
      title: "Delete",
      onclick: () => {
        const label = cat.name || "category";
        const undo = store.deleteCategory(cat.id);
        row.remove();
        renderCatTotal();
        toast(`Deleted ${label}`, { label: "Undo", run: () => { undo(); renderCatList(); refresh(); } });
      },
    }, icon("trash")),
  );

  swatchBtn.addEventListener("click", () => {
    const open = row.querySelector(".swatches");
    catList.querySelectorAll(".swatches").forEach((s) => s.remove());
    catList.querySelectorAll(".swatch-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (open) return;
    swatchBtn.setAttribute("aria-expanded", "true");
    row.append(h("div.swatches", { role: "group", "aria-label": "Colors" },
      ...COLORS.map((c) => h("button", {
        type: "button",
        "aria-label": `Color ${c}`,
        "aria-pressed": String(c === cat.color),
        style: { "--c": c },
        onclick: (e) => {
          store.updateCategory(cat.id, { color: c });
          swatchDot.style.setProperty("--c", c);
          e.currentTarget.parentElement.remove();
          swatchBtn.setAttribute("aria-expanded", "false");
          swatchBtn.focus();
        },
      }, dot(c)))
    ));
  });

  if (isNew) {
    row.classList.add("enter");
    requestAnimationFrame(() => name.focus());
  }
  return row;
}

function renderCatTotal() {
  $("#cat-total").textContent = fmt(store.totalBudget(), { whole: true });
}

function renderCatList() {
  catList.replaceChildren(...state.categories.map((c) => catRow(c)));
  renderCatTotal();
}

$("#add-cat").addEventListener("click", () => {
  const cat = store.addCategory();
  catList.append(catRow(cat, true));
  renderCatTotal();
});

/* ---------- Settings ---------- */
const currencyInput = $("#currency-input");

function renderSettings() {
  currencyInput.value = state.currency;
  syncCurrencyChips();
}
function syncCurrencyChips() {
  for (const chip of $("#currency-presets").children) chip.setAttribute("aria-pressed", chip.dataset.sym === state.currency);
}
function applyCurrency(sym) {
  store.setCurrency(sym || "$");
  syncCurrencyChips();
  document.querySelectorAll("[data-currency]").forEach((el) => (el.textContent = state.currency));
  refresh();
}
currencyInput.addEventListener("input", () => {
  const sym = currencyInput.value.trim();
  if (sym) applyCurrency(sym);
});
currencyInput.addEventListener("blur", () => { if (!currencyInput.value.trim()) currencyInput.value = state.currency; });
$("#currency-presets").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-sym]");
  if (!chip) return;
  currencyInput.value = chip.dataset.sym;
  applyCurrency(chip.dataset.sym);
});

/* ---------- Export / import ---------- */
function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => todayKey();

$("#export-json").addEventListener("click", () => {
  download(`daily-budget-${stamp()}.json`, JSON.stringify(state, null, 2), "application/json");
  toast("Backup downloaded");
});

$("#export-csv").addEventListener("click", () => {
  const esc = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const rows = [...state.expenses]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map((e) => [e.date, catOf(e.categoryId).name, e.note, (e.amount / 100).toFixed(2)].map(String).map(esc).join(","));
  const csv = ["Date,Category,Note,Amount", ...rows].join("\n");
  download(`daily-budget-${stamp()}.csv`, "\ufeff" + csv, "text/csv;charset=utf-8");
  toast(rows.length ? `Exported ${rows.length} expenses` : "Exported (no expenses yet)");
});

$("#import-json").addEventListener("click", () => $("#import-file").click());
$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const count = Array.isArray(data?.expenses) ? data.expenses.length : 0;
    if (!confirm(`Replace all current data with this backup (${count} expenses)?`)) return;
    store.importData(data);
    pickInitialCategory();
    applyCurrency(state.currency);
    closeSheet(settingsSheet);
    toast("Backup restored");
  } catch (err) {
    toast(err instanceof SyntaxError ? "That file isn't valid JSON." : err.message);
  }
});

/* ==========================================================================
   Global behaviour
   ========================================================================== */
function refresh() {
  pickInitialCategory();
  renderPills();
  document.querySelectorAll("[data-currency]").forEach((el) => (el.textContent = state.currency));
  if (ui.view === "today") renderToday();
  else renderBudget();
}

// Keyboard: ← → change day/month, T jumps to today (when not typing)
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest("input, select, textarea, dialog[open], [role=radiogroup]")) return;
  if (document.querySelector("dialog[open]")) return;
  const isToday = ui.view === "today";
  if (e.key === "ArrowLeft") isToday ? goDay(-1) : goMonth(-1);
  else if (e.key === "ArrowRight") isToday ? goDay(1) : goMonth(1);
  else if (e.key.toLowerCase() === "t") isToday ? goToday() : $("#jump-month").click();
  else return;
  e.preventDefault();
});

// If the app is left open past midnight, roll "Today" forward.
let lastToday = todayKey();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  const now = todayKey();
  if (now === lastToday) return;
  if (ui.day === lastToday) ui.day = now;
  if (ui.month === lastToday.slice(0, 7)) ui.month = now.slice(0, 7);
  lastToday = now;
  refresh();
});

// Data changed in another tab
window.addEventListener("storage", (e) => {
  if (e.key === "daily-budget:v1") location.reload();
});

/* ---------- boot ---------- */
refresh();
if (matchMedia("(hover: hover) and (pointer: fine)").matches) amountInput.focus();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
