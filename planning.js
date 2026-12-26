// Planungshilfen (reine Funktionen): Wiederholungen ausrollen, Offengebliebenes, Lernplan bis zur Prüfung, Suche.

import { freeGaps, nextFreeSlot, sortByTime } from './calendar.js';
import { addDays, daysBetween, isISODate, isWorkday, startOfWeek, toMinutes, toTime } from './dates.js';
import { FALLBACK_SUBJECT_ID, createEntry } from './db.js';

const MINUTES_PER_HOUR = 60;

// ---------- Wiederholungen ----------

/** Schlüssel einer Wiederholung -> Abstand in Tagen. "" heißt einmalig. */
export const REPEAT_STEPS = Object.freeze({ day: 1, workday: 1, day2: 2, week: 7, week2: 14 });
export const MAX_REPEATS = 120;
const DEFAULT_SERIES_DAYS = 12 * 7;

/** Alle Tage einer Wiederholung vom ersten Tag bis einschließlich `until`. */
export function repeatDates({ date, repeat, until }) {
  const step = REPEAT_STEPS[repeat];
  if (!step) return [date];
  const dates = [];
  for (let day = date; day <= until && dates.length < MAX_REPEATS; day = addDays(day, step)) {
    if (repeat !== 'workday' || isWorkday(day)) dates.push(day);
  }
  return dates;
}

/** Ohne genanntes Ende läuft eine Wiederholung bis zum Tag vor dem Abi; liegt es davor oder ist es offen, zwölf Wochen. */
export const defaultUntil = (date, abiDate) => (abiDate > date ? addDays(abiDate, -1) : addDays(date, DEFAULT_SERIES_DAYS));

/** Tage eines Satzes Felder; ohne Wiederholung nur sein Datum, leer, wenn das Ende vor dem ersten Tag liegt. */
export const seriesDates = ({ date, repeat, until }, abiDate) => repeatDates({ date, repeat, until: until || defaultUntil(date, abiDate) });

/** Aus Feldern mit `repeat`/`until` wird je Tag ein Satz Felder. Fehlt das Datum, prüft das erst `createEntry`. */
export function expandRepeat(fields, abiDate) {
  const { repeat, until, ...rest } = fields;
  if (!repeat || !isISODate(fields.date)) return [rest];
  const dates = seriesDates(fields, abiDate);
  if (dates.length === 0) throw new Error('Das Ende der Wiederholung liegt vor dem ersten Tag.');
  return dates.map((date) => ({ ...rest, date }));
}

/** Fertige Einträge aus Feldern. Alle aus einem Schritt bekommen denselben Zeitpunkt, daran erkennt sie `followingInSeries`. */
export const createEntries = (fields, { abiDate, now }) => expandRepeat(fields, abiDate).map((single) => createEntry(single, now));

/** Spätere Einträge, die im selben Schritt mit demselben Titel angelegt wurden (Wiederholung, Lernplan). */
export function followingInSeries(entries, entry) {
  return entries.filter((other) => other.created === entry.created && other.title === entry.title && other.date > entry.date);
}

/**
 * Änderungen an einem Eintrag auch auf die folgenden übertragen: Das Datum wandert um gleich viele Tage mit, "erledigt" gilt nur für den einen.
 * @returns {{ entry: object, changes: object }[]}
 */
export function seriesEdits(entry, changes, following) {
  const { date, done, ...shared } = changes;
  const shift = date ? daysBetween(entry.date, date) : 0;
  const later = following.map((other) => ({ entry: other, changes: shift ? { ...shared, date: addDays(other.date, shift) } : shared }));
  return [{ entry, changes }, ...later.filter((edit) => Object.keys(edit.changes).length > 0)];
}

// ---------- Offen geblieben ----------

const OPEN_DAYS = 14;
const TASK_KINDS = Object.freeze(['lernen', 'aufgabe']);

/** Offene Lernblöcke und Aufgaben der letzten zwei Wochen, neueste zuerst. */
export function openTasks(entries, today) {
  const oldest = addDays(today, -OPEN_DAYS);
  const open = entries.filter((e) => TASK_KINDS.includes(e.kind) && !e.done && e.date < today && e.date >= oldest);
  return sortByTime(open).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Änderungen, um Einträge auf heute zu verschieben: Mit Uhrzeit bekommt jeder die nächste freie Zeit,
 * passt keine mehr, steht er ohne Uhrzeit da.
 * @returns {{ entry: object, changes: { date: string, time: string } }[]}
 */
export function moveToToday(tasks, dayEntries, { today, nowMinutes, dayStart, dayEnd }) {
  return tasks.reduce(({ moves, day }, entry) => {
    const time = entry.time && nextFreeSlot(day, { dayStart, dayEnd, nowMinutes, minutes: entry.dur || undefined });
    const changes = { date: today, time };
    return { moves: [...moves, { entry, changes }], day: [...day, { ...entry, ...changes }] };
  }, { moves: [], day: dayEntries }).moves;
}

// ---------- Lernplan bis zur Prüfung ----------

const weekdayIndex = (iso) => daysBetween(startOfWeek(iso), iso);

/** `count` gleichmäßig verteilte Elemente, der erste und der letzte Tag sind dabei; ein einzelnes ist das letzte. */
function spread(list, count) {
  if (count >= list.length) return list;
  if (count === 1) return list.slice(-1);
  return Array.from({ length: count }, (_, i) => list[Math.round((i * (list.length - 1)) / (count - 1))]);
}

/**
 * Lernblöcke in freie Zeiten vor der Prüfung legen: erst je Tag einen, gleichmäßig verteilt, dann in weiteren Runden mehr.
 * @param {{ exam: object, entries: object[], today: string, nowMinutes: number, blocks: number, minutes: number,
 *   weekdays: number[], from: string, dayEnd: number }} options weekdays: Montag = 0; from: früheste Uhrzeit
 * @returns {{ date: string, time: string }[]} der Reihe nach; weniger als `blocks`, wenn nicht genug Zeit frei ist
 */
export function studyPlan({ exam, entries, today, nowMinutes, blocks, minutes, weekdays, from, dayEnd }) {
  const days = Array.from({ length: Math.max(0, daysBetween(today, exam.date)) }, (_, i) => addDays(today, i))
    .filter((iso) => weekdays.includes(weekdayIndex(iso)));
  const slotOn = (date, planned) => {
    const earliest = Math.max(toMinutes(from), date === today ? nowMinutes : 0);
    const busy = [...entries, ...planned].filter((e) => e.date === date);
    const gap = freeGaps(busy, { from: earliest, to: dayEnd * MINUTES_PER_HOUR }).find(({ start, end }) => end - start >= minutes);
    return gap ? { date, time: toTime(gap.start), dur: minutes } : null;
  };
  const addRound = (planned) => {
    const slots = planned.length < blocks ? days.map((date) => slotOn(date, planned)).filter(Boolean) : [];
    return slots.length === 0 ? planned : addRound([...planned, ...spread(slots, blocks - planned.length)]);
  };
  return addRound([])
    .map(({ date, time }) => ({ date, time }))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/** Themen auf Blöcke verteilen: bei zu wenigen Blöcken mehrere je Block, sonst wiederholen und zum Schluss alles. */
export function studyTitles(count, subject, topics) {
  if (topics.length === 0) return Array.from({ length: count }, () => `${subject} lernen`);
  if (count < topics.length) {
    const share = (i) => Math.round((i * topics.length) / count);
    return Array.from({ length: count }, (_, i) => `${subject} ${topics.slice(share(i), share(i + 1)).join(', ')}`);
  }
  return Array.from({ length: count }, (_, i) => {
    if (i < topics.length) return `${subject} ${topics[i]}`;
    return i === count - 1 ? `${subject} alles wiederholen` : `${subject} ${topics[i % topics.length]} wiederholen`;
  });
}

/** Lernblöcke für eine Prüfung: dasselbe Fach, seit der letzten Prüfung in diesem Fach. Ohne Fach lässt sich nichts zuordnen. */
export function studyProgress(exam, entries) {
  if (exam.subject === FALLBACK_SUBJECT_ID) return { done: 0, total: 0 };
  const sameSubject = entries.filter((e) => e.subject === exam.subject);
  const since = sameSubject.filter((e) => e.kind === 'klausur' && e.date < exam.date).map((e) => e.date).sort().at(-1) ?? '';
  const blocks = sameSubject.filter((e) => e.kind === 'lernen' && e.date >= since && e.date <= exam.date);
  return { done: blocks.filter((e) => e.done).length, total: blocks.length };
}

// ---------- Suche ----------

/** Kleinbuchstaben ohne Umlautpunkte und Akzente, damit "ubung" auch "Übung" findet. */
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Alle Wörter müssen vorkommen (Titel, Notiz, Fach, Art). Erst Kommendes ab heute, dann Vergangenes rückwärts. */
export function searchEntries(entries, query, { subjects, today }) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const names = new Map(subjects.map(({ id, name }) => [id, name]));
  const matches = (entry) => {
    const text = fold([entry.title, entry.note, names.get(entry.subject) ?? '', entry.kind].join(' '));
    return words.every((word) => text.includes(word));
  };
  const found = sortByTime(entries.filter(matches)).sort((a, b) => a.date.localeCompare(b.date));
  return [...found.filter((e) => e.date >= today), ...found.filter((e) => e.date < today).reverse()];
}
