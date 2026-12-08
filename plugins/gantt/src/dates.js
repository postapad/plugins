// Calendar-date helpers. A date value is "YYYY-MM-DD" or an RFC 3339 date-time; the calendar day of a
// value is its first ten characters (no time zone conversion), and shifting keeps any time and offset.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const MS_DAY = 86400000;

export const dayOf = (value) => (typeof value === "string" && DAY_RE.test(value) ? value.slice(0, 10) : null);

export function toDays(day) {
  const m = DAY_RE.exec(day);
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / MS_DAY);
}

export function fromDays(n) {
  const d = new Date(n * MS_DAY);
  const p = (v, w) => String(v).padStart(w, "0");
  return `${p(d.getUTCFullYear(), 4)}-${p(d.getUTCMonth() + 1, 2)}-${p(d.getUTCDate(), 2)}`;
}

export const diffDays = (a, b) => toDays(dayOf(a)) - toDays(dayOf(b));

/** Replaces the calendar day of a value, keeping its time and offset. */
export function withDay(value, day) {
  return day + value.slice(10);
}

export function addDays(value, n) {
  return withDay(value, fromDays(toDays(value) + n));
}

export function addMonths(value, n) {
  const m = DAY_RE.exec(value);
  const total = +m[1] * 12 + (+m[2] - 1) + n;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const p = (v, w) => String(v).padStart(w, "0");
  return withDay(value, `${p(year, 4)}-${p(month + 1, 2)}-${p(Math.min(+m[3], last), 2)}`);
}

/** Moves a value by `n` units of the zoom level: a day, a week or a calendar month. */
export function stepValue(value, n, unit) {
  if (unit === "month") return addMonths(value, n);
  return addDays(value, unit === "week" ? n * 7 : n);
}

/** Local calendar date of a Date as "YYYY-MM-DD". */
export function localDay(date = new Date()) {
  const p = (v) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Day number of the weekday: 0 = Monday ... 6 = Sunday. */
export const weekday = (day) => (((toDays(day) + 3) % 7) + 7) % 7;

export const monthStart = (day) => day.slice(0, 8) + "01";
export const daysInMonth = (day) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate();
