// Date + money helpers. Dates are stored as local "YYYY-MM-DD" keys,
// amounts as integer cents to avoid floating point drift.

const pad = (n) => String(n).padStart(2, "0");

export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const todayKey = () => dateKey(new Date());

export function parseKey(key) {
  const [y, m, d = 1] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export function addMonths(mKey, n) {
  const d = parseKey(mKey);
  d.setMonth(d.getMonth() + n, 1);
  return monthKey(d);
}

export function daysInMonth(mKey) {
  const d = parseKey(mKey);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

const fmtMD = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fmtWeekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const fmtMonth = new Intl.DateTimeFormat(undefined, { month: "long" });
const fmtMonthYear = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });

/** { rel: "Today" | "Yesterday" | "Monday" | "Dec 2024"…, md: "Dec 25" } */
export function dayLabel(key) {
  const today = todayKey();
  const d = parseKey(key);
  const md = fmtMD.format(d);
  if (key === today) return { rel: "Today", md };
  if (key === addDays(today, -1)) return { rel: "Yesterday", md };
  const diff = Math.round((parseKey(today) - d) / 86400000);
  if (diff > 0 && diff < 7) return { rel: fmtWeekday.format(d), md };
  if (d.getFullYear() !== new Date().getFullYear()) return { rel: fmtWeekday.format(d), md: `${md}, ${d.getFullYear()}` };
  return { rel: fmtWeekday.format(d), md };
}

export function monthLabel(mKey, withYear) {
  const d = parseKey(mKey);
  const showYear = withYear ?? d.getFullYear() !== new Date().getFullYear();
  return (showYear ? fmtMonthYear : fmtMonth).format(d);
}

/** Parse user input like "12", "12.5", "12,50", "$1,234.50" into cents. Returns NaN if invalid. */
export function parseAmount(raw) {
  let s = String(raw).trim().replace(/[^\d.,-]/g, "");
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) {
    // comma is the decimal separator if followed by 1–2 digits, otherwise a thousands separator
    s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else {
    s = s.replace(/,/g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

const nf2 = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

/** Format cents with the user's currency symbol. `whole` drops decimals when they're .00 */
export function money(cents, sym, { whole = false } = {}) {
  const neg = cents < 0;
  const abs = Math.abs(cents) / 100;
  const body = whole && Number.isInteger(abs) ? nf0.format(abs) : nf2.format(abs);
  const gap = /^[A-Za-z]/.test(sym) && sym.length > 1 && !/\$$/.test(sym) ? " " : "";
  return `${neg ? "−" : ""}${sym}${gap}${body}`;
}

/** Cents → plain editable string, e.g. 1250 → "12.50" */
export const centsToInput = (cents) => (cents / 100).toFixed(2).replace(/\.00$/, "");
