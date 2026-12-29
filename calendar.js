// Kalenderlogik für die Ansichten: Raster, Zeiträume, Zeitleiste, Statistik.
// Reine Funktionen ohne DOM und Speicher. Eingaben werden nie verändert.

import {
  addDays, addMonths, daysBetween, isTime, parseISODate, startOfWeek, toISODate, toMinutes, toTime,
} from './dates.js';

export const VIEWS = Object.freeze(['path', 'day', 'week', 'month']);

const DAYS_PER_WEEK = 7;
const PATH_DAYS = 7;
const SLOT_MINUTES = 15;
const MIN_BLOCK_MINUTES = 30;
const URGENT_DAYS = 7;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

// ---------- Datum und Zeiträume ----------

/** Kalenderwoche nach ISO 8601 (Woche mit dem ersten Donnerstag ist KW 1). */
export function isoWeek(iso) {
  const thursday = addDays(startOfWeek(iso), 3);
  const firstWeekMonday = startOfWeek(`${thursday.slice(0, 4)}-01-04`);
  return 1 + daysBetween(firstWeekMonday, startOfWeek(iso)) / DAYS_PER_WEEK;
}

export function weekDays(iso) {
  const monday = startOfWeek(iso);
  return Array.from({ length: DAYS_PER_WEEK }, (_, i) => addDays(monday, i));
}

/** Ganze Wochen (Mo–So), die den Monat von `iso` abdecken. */
export function monthGrid(iso) {
  const date = parseISODate(iso);
  const first = toISODate(new Date(date.getFullYear(), date.getMonth(), 1));
  const last = toISODate(new Date(date.getFullYear(), date.getMonth() + 1, 0));
  const start = startOfWeek(first);
  const weekCount = (daysBetween(start, startOfWeek(last)) / DAYS_PER_WEEK) + 1;
  return Array.from({ length: weekCount }, (_, w) => weekDays(addDays(start, w * DAYS_PER_WEEK)));
}

/** Einen Schritt vor (+1) oder zurück (-1) in der jeweiligen Ansicht. Der Weg beginnt immer heute und blättert nicht. */
export function shiftCursor(view, cursor, step) {
  if (view === 'path') return cursor;
  if (view === 'day') return addDays(cursor, step);
  if (view === 'week') return addDays(cursor, step * DAYS_PER_WEEK);
  return addMonths(cursor, step);
}

/** Blättern: Kommt der laufende Zeitraum wieder ins Bild, zählt heute (für "+" und den Wechsel in die Tagesansicht). */
export function stepCursor(view, cursor, step, today) {
  const next = shiftCursor(view, cursor, step);
  if (view === 'day' || view === 'path') return next;
  const isCurrent = view === 'month' ? next.slice(0, 7) === today.slice(0, 7) : startOfWeek(next) === startOfWeek(today);
  return isCurrent ? today : next;
}

/** Sichtbarer Zeitraum einer Ansicht, inklusive Rand. */
export function rangeFor(view, cursor) {
  if (view === 'day') return { from: cursor, to: cursor };
  if (view === 'path') return { from: cursor, to: addDays(cursor, PATH_DAYS - 1) };
  if (view === 'week') return { from: startOfWeek(cursor), to: addDays(startOfWeek(cursor), DAYS_PER_WEEK - 1) };
  const grid = monthGrid(cursor);
  return { from: grid[0][0], to: grid[grid.length - 1][DAYS_PER_WEEK - 1] };
}

/** Bezugsdatum für Beispielsätze: in Tag und Weg der (erste) Tag, sonst Beginn der Ansicht, frühestens heute. */
export function referenceDate(view, cursor, today) {
  if (view === 'day' || view === 'path') return cursor;
  const start = view === 'month' ? `${cursor.slice(0, 7)}-01` : startOfWeek(cursor);
  return start > today ? start : today;
}

// ---------- Einträge ordnen ----------

export function groupByDate(entries) {
  return entries.reduce((groups, entry) => ({
    ...groups,
    [entry.date]: [...(groups[entry.date] ?? []), entry],
  }), {});
}

/** Mit Uhrzeit aufsteigend, danach ohne Uhrzeit; sonst nach Anlagezeit. */
export function sortByTime(entries) {
  const key = (e) => (isTime(e.time) ? e.time : '99:99');
  return [...entries].sort((a, b) => key(a).localeCompare(key(b)) || a.created - b.created);
}

export const hasExam = (entries) => entries.some((e) => e.kind === 'klausur');

/** Prüfung in den nächsten 7 Tagen (heute eingeschlossen). */
export function isUrgentExam(entry, today) {
  if (entry.kind !== 'klausur') return false;
  const days = daysBetween(today, entry.date);
  return days >= 0 && days < URGENT_DAYS;
}

/** Rot markieren: wichtig oder Prüfung in weniger als 7 Tagen. */
export const isUrgent = (entry, today) => entry.prio || isUrgentExam(entry, today);

// ---------- Zeitleiste ----------

/** Teilt nach Start sortierte Blöcke in Gruppen, die sich (auch über Dritte) überschneiden. */
function clusterBlocks(blocks) {
  return blocks.reduce((clusters, block) => {
    const last = clusters[clusters.length - 1];
    if (last && block.start < last.end) {
      return [...clusters.slice(0, -1), { end: Math.max(last.end, block.end), blocks: [...last.blocks, block] }];
    }
    return [...clusters, { end: block.end, blocks: [block] }];
  }, []);
}

/** Vergibt Spalten: jeder Block nimmt die erste Spalte, die bei seinem Start frei ist. */
function assignColumns(blocks) {
  const { placed, columnEnds } = blocks.reduce(({ placed, columnEnds }, block) => {
    const free = columnEnds.findIndex((end) => end <= block.start);
    const column = free === -1 ? columnEnds.length : free;
    const nextEnds = columnEnds.map((end, i) => (i === column ? block.end : end));
    return {
      placed: [...placed, { ...block, column }],
      columnEnds: column === columnEnds.length ? [...columnEnds, block.end] : nextEnds,
    };
  }, { placed: [], columnEnds: [] });
  return placed.map((block) => ({ ...block, columns: columnEnds.length }));
}

/**
 * Positionen für Einträge mit Uhrzeit. Kurze Einträge zählen mindestens 30 Minuten,
 * damit sie sichtbar und antippbar bleiben; nichts ragt über Mitternacht hinaus.
 * Überschneidungen liegen nebeneinander.
 * @returns {{entry: object, start: number, end: number, column: number, columns: number}[]}
 */
export function layoutTimeline(entries, minMinutes = MIN_BLOCK_MINUTES) {
  const blocks = entries
    .filter((entry) => isTime(entry.time))
    .map((entry) => {
      const start = Math.min(toMinutes(entry.time), MINUTES_PER_DAY - minMinutes);
      return { entry, start, end: Math.min(start + Math.max(entry.dur, minMinutes), MINUTES_PER_DAY) };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  return clusterBlocks(blocks).flatMap((cluster) => assignColumns(cluster.blocks));
}

const roundUpToSlot = (minutes) => Math.ceil(minutes / SLOT_MINUTES) * SLOT_MINUTES;

/** Freie Zeiten zwischen den Einträgen mit Uhrzeit (in Minuten ab 0 Uhr), Beginn auf 15 Minuten aufgerundet. */
export function freeGaps(entries, { from, to }) {
  const busy = layoutTimeline(entries).sort((a, b) => a.start - b.start);
  const { gaps, free } = busy.reduce(({ gaps, free }, block) => ({
    gaps: [...gaps, { start: free, end: Math.min(block.start, to) }],
    free: Math.max(free, roundUpToSlot(block.end)),
  }), { gaps: [], free: roundUpToSlot(from) });
  return [...gaps, { start: free, end: to }].filter((gap) => gap.end > gap.start);
}

/**
 * Vorschlag für den nächsten Block: nach dem letzten Eintrag mit Uhrzeit, nicht vor jetzt.
 * Reicht der Tag (bis dayEnd) danach nicht mehr, die erste Lücke, in die `minutes` passen; sonst leer.
 */
export function nextFreeSlot(entries, { dayStart, dayEnd, nowMinutes = null, minutes = SLOT_MINUTES }) {
  const to = dayEnd * MINUTES_PER_HOUR;
  const gaps = freeGaps(entries, { from: Math.max(dayStart * MINUTES_PER_HOUR, nowMinutes ?? 0), to })
    .filter((gap) => gap.end - gap.start >= minutes);
  const last = gaps.at(-1);
  const slot = last?.end === to ? last : gaps[0];
  return slot ? toTime(slot.start) : '';
}

// ---------- Auswertung ----------

/** Lernblöcke je Fach (Anzahl, Minuten, erledigt) und erledigt/gesamt über alle Einträge. */
export function weekStats(entries, subjects) {
  const learning = entries.filter((e) => e.kind === 'lernen');
  const ids = [...new Set(learning.map((e) => e.subject))];
  const perSubject = ids.map((id) => {
    const own = learning.filter((e) => e.subject === id);
    const subject = subjects.find((s) => s.id === id) ?? { id, name: id, color: '#8C8C8C' };
    return {
      ...subject,
      blocks: own.length,
      minutes: own.reduce((sum, e) => sum + e.dur, 0),
      done: own.filter((e) => e.done).length,
    };
  });
  return {
    done: entries.filter((e) => e.done).length,
    total: entries.length,
    subjects: perSubject.sort((a, b) => b.blocks - a.blocks || b.minutes - a.minutes),
  };
}

/** Je 2 Lernblöcke an einem Tag eine Belohnung. */
export function rewardSuggested(dayEntries) {
  const learning = dayEntries.filter((e) => e.kind === 'lernen').length;
  const rewards = dayEntries.filter((e) => e.kind === 'belohnung').length;
  return learning >= 2 && rewards < Math.floor(learning / 2);
}

// ---------- Countdowns ----------

const DEFAULT_EXAM_TIME = '08:00';
const MS_PER_MINUTE = 60 * 1000;

/** Datum + Uhrzeit als lokale Zeit; ohne Uhrzeit gilt 08:00. */
export function dateTimeOf(iso, time = '') {
  const [year, month, day] = iso.split('-').map(Number);
  const [hours, minutes] = (time || DEFAULT_EXAM_TIME).split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes);
}

const sameTimeIn = (now, days) => new Date(
  now.getFullYear(), now.getMonth(), now.getDate() + days, now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds(),
);

/**
 * "12 T · 4 Std · 30 Min"; führende Nullen fallen weg; erreicht oder vorbei: "vorbei".
 * Ein Tag reicht bis zur selben Uhrzeit am nächsten Tag, auch wenn dazwischen die Uhr umgestellt wird.
 */
export function formatCountdown(target, now) {
  if (target <= now) return 'vorbei';
  const calendarDays = daysBetween(toISODate(now), toISODate(target));
  const days = sameTimeIn(now, calendarDays) <= target ? calendarDays : calendarDays - 1;
  const rest = Math.floor((target - sameTimeIn(now, days)) / MS_PER_MINUTE);
  const hours = Math.floor(rest / MINUTES_PER_HOUR);
  const minutes = rest % MINUTES_PER_HOUR;
  if (days > 0) return `${days} T · ${hours} Std · ${minutes} Min`;
  if (hours > 0) return `${hours} Std · ${minutes} Min`;
  return `${minutes} Min`;
}

export const examStart = (entry) => dateTimeOf(entry.date, entry.time);
export const examCountdown = (entry, now) => formatCountdown(examStart(entry), now);

/** Klausuren in kommende (aufsteigend) und vergangene (neueste zuerst) aufteilen. */
export function splitExams(entries, now) {
  const exams = entries
    .filter((e) => e.kind === 'klausur')
    .map((entry) => ({ entry, start: examStart(entry).getTime() }))
    .sort((a, b) => a.start - b.start);
  const nowMs = now.getTime();
  return {
    upcoming: exams.filter((x) => x.start > nowMs).map((x) => x.entry),
    past: exams.filter((x) => x.start <= nowMs).reverse().map((x) => x.entry),
  };
}

/**
 * Stand des Abiturs für den Kopf der App: `unset` (kein Datum), `before` (Countdown zur ersten Prüfung),
 * `today` (heute wird geschrieben), `between` (Countdown zur nächsten Prüfung) oder `done`.
 * Ist die erste Prüfung mit Uhrzeit eingetragen, zählt ihr Beginn, sonst 08:00.
 */
export function abiStatus({ abiDate, exams, now }) {
  if (!abiDate) return { phase: 'unset' };
  const first = exams.filter((exam) => exam.date === abiDate && exam.time).map((exam) => exam.time).sort()[0];
  const start = dateTimeOf(abiDate, first);
  if (now < start) return { phase: 'before', countdown: formatCountdown(start, now) };
  const today = toISODate(now);
  const { upcoming, past } = splitExams(exams, now);
  if (today === abiDate || past.some((exam) => exam.date === today)) return { phase: 'today' };
  if (upcoming.length === 0) return { phase: 'done' };
  return { phase: 'between', countdown: examCountdown(upcoming[0], now), next: upcoming[0], left: upcoming.length };
}

// ---------- Druck ----------

/** "KW 51" bzw. "KW 49–53" für den Zeitraum from–to. */
export function weeksLabel(from, to) {
  const first = isoWeek(from);
  const last = isoWeek(to);
  return first === last ? `KW ${first}` : `KW ${first}–${last}`;
}

/** "noch 4 Tage", "noch 1 Tag", "heute", "vorbei" (Kalendertage ab today). */
export function daysUntilLabel(today, date) {
  const days = daysBetween(today, date);
  if (days < 0) return 'vorbei';
  if (days === 0) return 'heute';
  return days === 1 ? 'noch 1 Tag' : `noch ${days} Tage`;
}

/** Höchstens max Plätze; passt nicht alles, bleibt ein Platz für die Zeile "+n weitere". */
export function limitList(list, max) {
  if (list.length <= max) return { shown: list, hidden: 0 };
  const shown = list.slice(0, Math.max(0, max - 1));
  return { shown, hidden: list.length - shown.length };
}
