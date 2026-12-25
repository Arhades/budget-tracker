// State + persistence. Everything lives in one localStorage record.

const KEY = "daily-budget:v1";

export const COLORS = [
  "#6b7c93", // slate
  "#7f9a74", // sage
  "#c07a5a", // clay
  "#c9a24a", // ochre
  "#8e6c9a", // plum
  "#4f8f8b", // teal
  "#c47a8a", // rose
  "#6f9fc4", // sky
  "#9a9a5a", // olive
  "#8c8579", // stone
];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Starter budgets are placeholders; edit them in Categories & budgets.
const defaults = () => ({
  version: 1,
  currency: "$",
  lastCategory: null,
  categories: [
    { id: uid(), name: "Food", color: COLORS[2], budget: 40000 },
    { id: uid(), name: "Transport", color: COLORS[0], budget: 15000 },
    { id: uid(), name: "Groceries", color: COLORS[1], budget: 30000 },
    { id: uid(), name: "Bills", color: COLORS[5], budget: 80000 },
    { id: uid(), name: "Personal", color: COLORS[4], budget: 20000 },
    { id: uid(), name: "Other", color: COLORS[9], budget: 10000 },
  ],
  expenses: [],
});

function isValid(s) {
  return s && Array.isArray(s.categories) && Array.isArray(s.expenses) && typeof s.currency === "string";
}

function sanitize(s) {
  return {
    version: 1,
    currency: String(s.currency || "$").slice(0, 4),
    lastCategory: s.lastCategory ?? null,
    categories: s.categories
      .filter((c) => c && c.id)
      .map((c) => ({
        id: String(c.id),
        name: String(c.name ?? "Untitled").slice(0, 30),
        color: typeof c.color === "string" ? c.color : COLORS[9],
        budget: Math.max(0, Math.round(Number(c.budget) || 0)),
      })),
    expenses: s.expenses
      .filter((e) => e && e.id && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && Number.isFinite(Number(e.amount)))
      .map((e) => ({
        id: String(e.id),
        amount: Math.round(Number(e.amount)),
        categoryId: String(e.categoryId ?? ""),
        note: String(e.note ?? "").slice(0, 60),
        date: e.date,
        createdAt: Number(e.createdAt) || Date.now(),
      })),
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValid(parsed)) return sanitize(parsed);
    }
  } catch {
    /* corrupted storage — fall through to defaults */
  }
  return defaults();
}

export const state = load();

let onError = () => {};
export const onSaveError = (fn) => (onError = fn);

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    onError(err);
  }
}

/* ---------- categories ---------- */
export const getCategory = (id) => state.categories.find((c) => c.id === id);

export function addCategory() {
  const used = new Set(state.categories.map((c) => c.color));
  const color = COLORS.find((c) => !used.has(c)) ?? COLORS[state.categories.length % COLORS.length];
  const cat = { id: uid(), name: "", color, budget: 0 };
  state.categories.push(cat);
  save();
  return cat;
}

export function updateCategory(id, patch) {
  const cat = getCategory(id);
  if (!cat) return;
  Object.assign(cat, patch);
  save();
}

/** Removes a category and returns a function that restores it (for undo). */
export function deleteCategory(id) {
  const index = state.categories.findIndex((c) => c.id === id);
  if (index < 0) return () => {};
  const [cat] = state.categories.splice(index, 1);
  if (state.lastCategory === id) state.lastCategory = null;
  save();
  return () => {
    state.categories.splice(index, 0, cat);
    save();
  };
}

/* ---------- expenses ---------- */
export function addExpense({ amount, categoryId, note, date }) {
  const exp = { id: uid(), amount, categoryId, note: note.trim(), date, createdAt: Date.now() };
  state.expenses.push(exp);
  state.lastCategory = categoryId;
  save();
  return exp;
}

export function updateExpense(id, patch) {
  const exp = state.expenses.find((e) => e.id === id);
  if (!exp) return;
  Object.assign(exp, patch);
  save();
}

export function deleteExpense(id) {
  const index = state.expenses.findIndex((e) => e.id === id);
  if (index < 0) return () => {};
  const [exp] = state.expenses.splice(index, 1);
  save();
  return () => {
    state.expenses.splice(index, 0, exp);
    save();
  };
}

export const expensesOn = (date) =>
  state.expenses.filter((e) => e.date === date).sort((a, b) => b.createdAt - a.createdAt);

/** Map of categoryId → cents spent in a "YYYY-MM" month. */
export function spentByCategory(mKey) {
  const map = new Map();
  for (const e of state.expenses) {
    if (e.date.startsWith(mKey)) map.set(e.categoryId, (map.get(e.categoryId) ?? 0) + e.amount);
  }
  return map;
}

export const totalBudget = () => state.categories.reduce((sum, c) => sum + c.budget, 0);

/* ---------- settings + backup ---------- */
export function setCurrency(sym) {
  state.currency = sym;
  save();
}

/** Replace all data with an imported backup. Throws if the file isn't a valid backup. */
export function importData(obj) {
  if (!isValid(obj)) throw new Error("That file isn't a Daily Budget backup.");
  const clean = sanitize(obj);
  Object.keys(state).forEach((k) => delete state[k]);
  Object.assign(state, clean);
  save();
}
