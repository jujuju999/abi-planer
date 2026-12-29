// Weg: Zustand, Größe, Symbol und Lage der Stationen. Reine Funktionen ohne DOM und Speicher.

import { groupByDate, sortByTime } from './calendar.js';
import { isTime, toMinutes } from './dates.js';
import { FALLBACK_SUBJECT_ID } from './db.js';

/** Höhe je Station in px; dazu Platz für das Tagesbanner, den Pokal und die Lücke zum nächsten Tag. */
const STEP = Object.freeze({ small: 78, normal: 106, large: 128 });
const BANNER_SPACE = 92;
const TROPHY_STEP = 104;
const DAY_GAP = 28;
/** Die Mitte der Station schwingt um die Mitte der Straße: x = 50 + 27 * cos(0.6 * n), in Prozent der Breite. */
const SWAY = 27;
const SWAY_STEP = 0.6;
const MIN_MINUTES = 15;
/** Auf dieser Höhe im Bild (Anteil von oben) steht die aktuelle Station, aber immer so weit (px) unter dem Banner. */
const STATION_LINE = 0.42;
const BANNER_CLEARANCE = 64;

const BREAK = /pause|essen|frühstück|snack|aufstehen|duschen/iu;
const ICONS = Object.freeze([
  [/listening|hörverstehen/iu, 'headphones'],
  [/reading|leseverstehen|(?<!\p{L})lesen(?!\p{L})/iu, 'book'],
  [/summary|comment|analyse|absätze|einleitung|gliederung|schreiben|urteil/iu, 'pen'],
  [/(?<!\p{L})gym(?!\p{L})|training|sport/iu, 'dumbbell'],
  [BREAK, 'cup'],
]);
const FIXED_ICON_KINDS = Object.freeze(['klausur', 'belohnung']);

const startOf = (entry) => toMinutes(entry.time);
/** Ohne Dauer gilt eine Station eine Viertelstunde lang als laufend. */
const endOf = (entry) => startOf(entry) + Math.max(entry.dur, MIN_MINUTES);
const byDateAndTime = (entries) => sortByTime(entries).sort((a, b) => a.date.localeCompare(b.date));

/** Was gerade läuft, sonst die nächste offene Station; Einträge ohne Uhrzeit kommen am Tagesende dran. */
export function currentStation(entries, { today, nowMinutes }) {
  return byDateAndTime(entries.filter((entry) => !entry.done && entry.date >= today))
    .find((entry) => entry.date > today || !isTime(entry.time) || endOf(entry) > nowMinutes) ?? null;
}

/** done, now (aktuelle Station), missed (Zeit vorbei, nicht abgehakt) oder open */
export function stationState(entry, { today, nowMinutes, current }) {
  if (entry.done) return 'done';
  if (entry.id === current?.id) return 'now';
  const isOver = entry.date < today || (entry.date === today && isTime(entry.time) && endOf(entry) <= nowMinutes);
  return isOver ? 'missed' : 'open';
}

/** Minuten bis zum Ende der laufenden Station (0 ohne Dauer); null, wenn sie noch nicht begonnen hat. */
export function minutesLeft(entry, { today, nowMinutes }) {
  if (entry.date !== today || !isTime(entry.time) || startOf(entry) > nowMinutes) return null;
  return Math.max(0, startOf(entry) + entry.dur - nowMinutes);
}

/** Höhe der aktuellen Station im Bild in px. @param {number} covered so weit reichen Kopf und Tagesbanner von oben */
export const stationLine = (height, covered) => Math.max(height * STATION_LINE, covered + BANNER_CLEARANCE);

const isBreak = (entry) => entry.kind === 'termin' && BREAK.test(entry.title);

export function stationSize(entry) {
  if (entry.kind === 'klausur') return 'large';
  return isBreak(entry) ? 'small' : 'normal';
}

/** Symbol nach dem Titel; null heißt: das Symbol der Art (KIND_ICONS). Prüfungen und Belohnungen behalten ihres immer. */
export function stationIcon(entry) {
  if (FIXED_ICON_KINDS.includes(entry.kind)) return null;
  return ICONS.find(([rule]) => rule.test(entry.title))?.[1] ?? null;
}

const xAt = (index) => 50 + SWAY * Math.cos(index * SWAY_STEP);

/**
 * Tage mit ihren Stationen: `x` in Prozent der Breite, `y` in px ab Tagesbeginn. Die Kurve läuft über alle Tage und Pokale weiter.
 * @returns {{ date: string, stations: { entry: object, x: number, y: number }[], trophy: { x: number, y: number },
 *   height: number, total: number, done: number }[]}
 */
export function layoutPath(entries) {
  const byDate = groupByDate(entries);
  return Object.keys(byDate).sort().reduce(({ days, index }, date) => {
    const list = sortByTime(byDate[date]);
    const { stations, bottom } = list.reduce((acc, entry, i) => {
      const step = STEP[stationSize(entry)];
      return { stations: [...acc.stations, { entry, x: xAt(index + i), y: acc.bottom + step / 2 }], bottom: acc.bottom + step };
    }, { stations: [], bottom: BANNER_SPACE });
    const day = {
      date,
      stations,
      trophy: { x: xAt(index + list.length), y: bottom + TROPHY_STEP / 2 },
      height: bottom + TROPHY_STEP + DAY_GAP,
      total: list.length,
      done: list.filter((entry) => entry.done).length,
    };
    return { days: [...days, day], index: index + list.length + 1 };
  }, { days: [], index: 0 }).days;
}

/** Fächer eines Tages, das mit der meisten Lernzeit zuerst. */
function subjectsByMinutes(entries) {
  const minutes = entries.filter((entry) => entry.kind === 'lernen')
    .reduce((sum, { subject, dur }) => ({ ...sum, [subject]: (sum[subject] ?? 0) + Math.max(dur, 1) }), {});
  return Object.entries(minutes).sort((a, b) => b[1] - a[1]).map(([subject]) => subject);
}

/** Fach für die Farbe jedes Tagesbanners: die Prüfung, sonst das meiste Lernen; wie am Vortag, dann das zweithäufigste. */
export function bannerSubjects(days) {
  return days.reduce((picked, { stations }) => {
    const entries = stations.map((station) => station.entry);
    const exam = entries.find((entry) => entry.kind === 'klausur')?.subject;
    const ranked = subjectsByMinutes(entries);
    return [...picked, exam ?? ranked.find((subject) => subject !== picked.at(-1)) ?? ranked[0] ?? FALLBACK_SUBJECT_ID];
  }, []);
}

const round = (value) => Math.round(value * 100) / 100;

/** Weiche Kurve durch alle Punkte ({ x, y }) als SVG-Pfad (Catmull-Rom als Bézier). */
export function curvePath(points) {
  if (points.length < 2) return '';
  const at = (i) => points[Math.min(Math.max(i, 0), points.length - 1)];
  const curves = points.slice(0, -1).map((point, i) => {
    const [before, next, after] = [at(i - 1), at(i + 1), at(i + 2)];
    const values = [
      point.x + (next.x - before.x) / 6, point.y + (next.y - before.y) / 6,
      next.x - (after.x - point.x) / 6, next.y - (after.y - point.y) / 6, next.x, next.y,
    ];
    return `C${values.map(round).join(' ')}`;
  });
  return `M${round(points[0].x)} ${round(points[0].y)}${curves.join('')}`;
}
