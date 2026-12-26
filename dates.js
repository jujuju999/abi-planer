// Datums- und Uhrzeit-Helfer (reine Funktionen). Datum immer "YYYY-MM-DD", Uhrzeit "HH:MM", beides lokal.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const pad2 = (n) => String(n).padStart(2, '0');

function requireDate(iso) {
  const date = parseISODate(iso);
  if (!date) throw new Error(`Ungültiges Datum: ${iso}`);
  return date;
}

/** Date -> "YYYY-MM-DD" in lokaler Zeit. */
export function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** "YYYY-MM-DD" -> Date (lokal, 00:00) oder null, wenn ungültig (auch 2027-02-30). */
export function parseISODate(text) {
  const match = ISO_DATE.exec(text ?? '');
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  const isReal = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return isReal ? date : null;
}

export function isISODate(text) {
  return parseISODate(text) !== null;
}

/** "HH:MM" im 24-Stunden-Format. */
export function isTime(text) {
  return TIME.test(text ?? '');
}

/** "16:30" -> 990 */
export const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** 990 -> "16:30" */
export const toTime = (minutes) => `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;

/** Ganze Kalendertage von `fromIso` bis `toIso` (negativ, wenn `toIso` davor liegt). Sommerzeit-sicher. */
export function daysBetween(fromIso, toIso) {
  const toUtc = (iso) => {
    const d = requireDate(iso);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / MS_PER_DAY);
}

export function addDays(iso, days) {
  const date = requireDate(iso);
  return toISODate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

/** Gleicher Tag `months` Monate später; gibt es ihn dort nicht (31.), der letzte des Monats. */
export function addMonths(iso, months) {
  const date = requireDate(iso);
  const lastOfTarget = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);
  const day = Math.min(date.getDate(), lastOfTarget.getDate());
  return toISODate(new Date(lastOfTarget.getFullYear(), lastOfTarget.getMonth(), day));
}

/** Montag bis Freitag. */
export function isWorkday(iso) {
  const day = requireDate(iso).getDay();
  return day >= 1 && day <= 5;
}

/** Montag der Woche, in der `iso` liegt. */
export function startOfWeek(iso) {
  const offsetFromMonday = (requireDate(iso).getDay() + 6) % 7;
  return addDays(iso, -offsetFromMonday);
}

/** "Montag, 14. Dezember 2026" */
export function formatDateLong(iso) {
  const date = parseISODate(iso);
  if (!date) return '';
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(date);
}

/** Ostersonntag: der erste Sonntag nach dem ersten Vollmond im Frühling (Formel gilt für 1900 bis 2099). */
export function easterSunday(year) {
  const cycle = year % 19; // alle 19 Jahre fallen die Vollmonde wieder auf dieselben Tage
  const moon = (19 * cycle + 24) % 30;
  const fullMoon = new Date(year, 2, 21 + moon - Math.floor((moon + Math.floor(cycle / 11)) / 29));
  return addDays(toISODate(fullMoon), 7 - fullMoon.getDay());
}
