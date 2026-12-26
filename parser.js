// Schnelleingabe: deutscher Freitext -> Einträge. Reine Funktionen, kein DOM, kein Speicher.
// Die Muster stehen in parser-rules.js, die Datums-Helfer in dates.js.
//
// Ablauf: Text -> Sätze -> Teile ("… und am Freitag …") -> je Teil Ausdrücke herausschneiden:
// wichtig, "in 30 Minuten", Zeitspanne, Uhrzeit, Dauer, Tageszeit, Wiederholung und Datum, "um 16". Der Rest wird der Titel.

import { addDays, addMonths, daysBetween, isWorkday, toISODate, toTime } from './dates.js';
import {
  BARE_TIME_RULES, DATE_RULES, DAYPART_RULES, DURATION_RULES, EDGE_DATE_RULES, END, HOLIDAY_NAME_RULES, PART_SEPARATORS, PRIO,
  RANGE_RULES, RELATIVE_RULES, REPEAT_RULES, START, TIME_RULES, UNTIL, UNTIL_ABI, detectKind, detectSubject, prepareSentence,
  resolveTime, subjectRules, weekdayFrom, wordRe,
} from './parser-rules.js';

const MINUTES_PER_DAY = 24 * 60;
const RELATIVE_STEP_MINUTES = 5;
const HALF_YEAR_DAYS = 183;

// ---------- Text in Sätze teilen ----------

// Nach diesen Wörtern beendet ein Punkt keinen Satz. "Fr.", "So." usw. und "max." nur in dieser Schreibweise.
const ABBREVIATIONS = new Set([
  'ca', 'bzw', 'usw', 'etc', 'evtl', 'nr', 'std', 'min', 'z.b', 'd.h', 'u.a', 'o.ä', 'u.ä', 'v.chr', 'n.chr', 'kap', 'aufg', 'abb', 'bd', 'bsp',
  'dr', 'prof', 'hr', 'str', 'vgl', 'ggf', 'inkl', 'tel', 'dt', 'engl', 'jh',
]);
const EXACT_ABBREVIATIONS = new Set(['max', 'mind', 'Fr', 'St', 'Mo', 'Di', 'Mi', 'Do', 'Sa', 'So']);
const SPACED_ABBREVIATION = /(?<!\p{L})([zduovn])\.\s(b|h|a|ä|chr)\./giu;
const MAX_DAY = 31;

/** Beendet der Punkt nach `before` den Satz? Nicht nach "18.", "Dr." oder "S. 45", wohl aber nach "15:30" und "2026". */
function endsSentence(before, after) {
  const word = /[\p{L}\p{N}.:]+$/u.exec(before)?.[0] ?? '';
  if (/\d:\d{2}$/u.test(word)) return true;
  const number = /\d+$/u.exec(word)?.[0];
  if (number) return Number(number) > MAX_DAY;
  if (/^s$/iu.test(word)) return !/^\s*\d/u.test(after);
  return !ABBREVIATIONS.has(word.toLowerCase()) && !EXACT_ABBREVIATIONS.has(word);
}

function splitBlock(block) {
  const marks = [...block.matchAll(/[.!?;]+(?=\s|$)/gu)]
    .filter((m) => m[0] !== '.' || endsSentence(block.slice(0, m.index), block.slice(m.index + 1)));
  const starts = [0, ...marks.map((m) => m.index + m[0].length)];
  const ends = [...marks.map((m) => m.index), block.length];
  return starts.map((start, i) => block.slice(start, ends[i]));
}

const clean = (parts) => parts.map((part) => part.trim()).filter((part) => part !== '');

export function splitSentences(text) {
  const normalized = String(text ?? '').normalize('NFC').replace(SPACED_ABBREVIATION, '$1.$2.');
  return clean(normalized.split(/\n+/u).flatMap(splitBlock));
}

/** Teile eines Satzes, die je ein eigener Eintrag sein können: "Morgen Mathe üben | am Freitag Kino". */
const splitParts = (sentence) => clean(PART_SEPARATORS.reduce(
  (parts, separator) => parts.flatMap((part) => part.trim().split(separator)), [prepareSentence(sentence)],
));

// ---------- Titel ----------

const VERB = '(?:habe|hab|haben|schreibe|schreiben|gehe|geh|gehen)';
const SPOKEN = wordRe(`(?:(?:ich|wir)\\s+${VERB}|${VERB}\\s+(?:ich|wir))(?:\\s+(?:eine[nmrs]?|ein))?`, 'giu');
const FILLER = wordRe(
  'ich|muss|musst|müssen|noch|bitte|(?<!\\d\\s?)mal|dann|danach|sollte|soll|will|möchte|werde|gerne?|endlich|auch|mir|mich',
  'giu',
);
const EDGE_NOISE = /^[\s,;:.\-–!?]+|[\s,;:.\-–!?]+$/gu;
// Nur kleingeschrieben: "Bis Montag das Referat" -> "Referat", aber "Die Räuber lesen" bleibt.
const LEADING_ARTICLE = /^(?:der|die|das|den|dem|ein|eine[nmr]?)\s+(?=\S)/u;
const EDGE_JOINERS = new RegExp(`^(?:und|außerdem|sowie)${END}\\s*|\\s*${START}und$`, 'iu');

function cleanTitle(text) {
  const words = text.replace(/\s+/gu, ' ').replace(SPOKEN, ' ').replace(FILLER, ' ').replace(/\s+/gu, ' ').replace(/\s+([,;:.!?])/gu, '$1');
  const trimmed = words.replace(EDGE_NOISE, '').replace(EDGE_JOINERS, '').replace(EDGE_NOISE, '').replace(LEADING_ARTICLE, '');
  return trimmed.charAt(0).toLocaleUpperCase('de-DE') + trimmed.slice(1);
}

// ---------- Ausdrücke herausschneiden ----------

const cut = (text, match) => `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;

/** Erste Regel, die passt und einen gültigen Wert liefert. */
function extractFirst(text, rules, context) {
  for (const { re, resolve } of rules) {
    const match = re.exec(text);
    const value = match ? resolve(match, context) : null;
    if (value !== null && value !== undefined) return { value, rest: cut(text, match) };
  }
  return { value: null, rest: text };
}

/** Alle Treffer aller Regeln, Werte werden addiert (z. B. "1 Stunde 30 min"). */
function extractSum(text, rules) {
  return rules.reduce((acc, { re, resolve }) => {
    let { value, rest } = acc;
    for (let match = re.exec(rest); match; match = re.exec(rest)) {
      value += resolve(match);
      rest = cut(rest, match);
    }
    return { value, rest };
  }, { value: 0, rest: text });
}

function extractPrio(text) {
  const prio = wordRe(PRIO).test(text);
  return { value: prio, rest: prio ? text.replace(wordRe(PRIO, 'giu'), ' ') : text };
}

// ---------- Tage: ein Datum, ein Zeitraum oder eine Wiederholung ----------

const without = (text, from, to) => `${text.slice(0, from)} ${text.slice(to)}`;

/** Datum, das den Text beginnt (edge "start") oder beendet ("end"), mit seiner Stelle im Text; sonst null. */
function dateAtEdge(text, today, edge) {
  for (const { re, resolve } of EDGE_DATE_RULES) {
    const match = re.exec(text);
    const from = match?.index;
    const to = match && from + match[0].length;
    if (!match || (edge === 'start' ? from !== 0 : to !== text.length)) continue;
    const value = resolve(match, today);
    if (value) return { value, from, to };
  }
  return null;
}

/** Hat ein Zeitraum schon begonnen ("vom 10.12. bis 8.1." am 14.12.), liegt sein Anfang zurück und nicht erst im nächsten Jahr. */
const hasBegun = (first, last, today) => daysBetween(today, first) > HALF_YEAR_DAYS && last < first;

/** "Montag bis Freitag", "vom 21.12. bis 23.12.": Beide Tage stehen direkt am "bis". */
function extractSpan(text, today) {
  for (const { 0: until, index } of text.matchAll(UNTIL)) {
    const tail = index + until.length;
    const first = dateAtEdge(text.slice(0, index), today, 'end');
    const last = first && dateAtEdge(text.slice(tail), today, 'start');
    if (!last) continue;
    const date = hasBegun(first.value, last.value, today) ? addMonths(first.value, -12) : first.value;
    const end = dateAtEdge(text.slice(tail), date, 'start').value;
    if (end > date) return { date, until: end, rest: without(text, first.from, tail + last.to) };
  }
  return null;
}

/** Ende einer Wiederholung ("bis zum 20.1."), gerechnet ab ihrem ersten Tag; "bis zum Abi" ist der Standard und bleibt leer. */
function extractRepeatEnd(text, today) {
  const abi = UNTIL_ABI.exec(text);
  if (abi) return { endAfter: () => '', rest: cut(text, abi) };
  for (const { 0: until, index } of text.matchAll(UNTIL)) {
    const tail = index + until.length;
    const last = dateAtEdge(text.slice(tail), today, 'start');
    if (last) return { endAfter: (date) => dateAtEdge(text.slice(tail), date, 'start').value, rest: without(text, index, tail + last.to) };
  }
  return { endAfter: () => '', rest: text };
}

const nextWorkday = (iso) => (isWorkday(iso) ? iso : nextWorkday(addDays(iso, 1)));

/** Erster Tag einer Wiederholung; `start` ist der genannte Beginn ("ab Januar") oder null. */
function firstDay({ key, weekday }, start, today) {
  if (weekday !== null) return weekdayFrom(start ?? addDays(today, 1), weekday);
  return key === 'workday' ? nextWorkday(start ?? today) : start;
}

/** @returns {{ date: string|null, repeat: string, until: string, rest: string }} ohne genannten Tag ist date null */
function extractDays(text, today) {
  const { value: repeat, rest } = extractFirst(text, REPEAT_RULES);
  const span = extractSpan(rest, today);
  if (span) return repeat ? { ...span, repeat: repeat.key, date: firstDay(repeat, span.date, today) } : { ...span, repeat: 'day' };
  const end = repeat && extractRepeatEnd(rest, today);
  const day = extractFirst(end?.rest ?? rest, DATE_RULES, today);
  if (!repeat) return { date: day.value ?? extractFirst(day.rest, HOLIDAY_NAME_RULES, today).value, repeat: '', until: '', rest: day.rest };
  const date = firstDay(repeat, day.value, today);
  return { date, repeat: repeat.key, until: end.endAfter(date ?? today), rest: day.rest };
}

// ---------- Teil eines Satzes -> Angaben ----------

/** "in 30 Minuten": Tag und Uhrzeit ab jetzt, auf 5 Minuten aufgerundet. */
function fromNow(offset, now) {
  const minutes = now.getHours() * 60 + now.getMinutes() + offset;
  const rounded = Math.ceil(minutes / RELATIVE_STEP_MINUTES) * RELATIVE_STEP_MINUTES;
  return { date: addDays(toISODate(now), Math.floor(rounded / MINUTES_PER_DAY)), time: toTime(rounded % MINUTES_PER_DAY) };
}

/** Angaben eines Teils; `date` ist null und `title` leer, wenn sie fehlen. */
function parsePart(part, { now, today, rules }) {
  const prio = extractPrio(part);
  const relative = extractFirst(prio.rest, RELATIVE_RULES);
  const range = extractFirst(relative.rest, RANGE_RULES);
  const clock = extractFirst(range.rest, TIME_RULES);
  const duration = extractSum(clock.rest, DURATION_RULES);
  const daypart = extractFirst(duration.rest, DAYPART_RULES);
  const days = extractDays(daypart.rest, today);
  const bare = extractFirst(days.rest, BARE_TIME_RULES);
  const time = resolveTime({ range: range.value, time: clock.value ?? bare.value, daypart: daypart.value });
  const soon = relative.value === null ? null : fromNow(relative.value, now);
  return {
    source: part,
    date: soon?.date ?? days.date,
    repeat: days.repeat,
    until: days.until,
    title: cleanTitle(bare.rest),
    subject: detectSubject(bare.rest, rules),
    kind: detectKind(bare.rest),
    time: soon?.time ?? (time ? toTime(time.start) : ''),
    dur: duration.value || time?.dur || 0,
    prio: prio.value,
  };
}

// ---------- Teile trennen und ohne Titel dem Nachbarn zuordnen ----------

/** Zwei Tage oder zwei Uhrzeiten: das können nicht dieselben Angaben eines Eintrags sein. */
const clashes = (part, extra) => Boolean((part.date && extra.date) || (part.time && extra.time));

const JOINT = /(?:\s*,|\s+und)\s+(?=\p{L})/giu;

/** "Chemie am Dienstag, Bio am Donnerstag": Komma und "und" trennen nur, wenn beide Seiten einen Titel und einen eigenen Tag oder eine eigene Uhrzeit haben. */
function parseParts(text, context) {
  for (const { 0: joint, index } of text.matchAll(JOINT)) {
    const left = parsePart(text.slice(0, index), context);
    const rest = text.slice(index + joint.length);
    const right = parsePart(rest, context);
    if (left.title !== '' && right.title !== '' && clashes(left, right)) return [left, ...parseParts(rest, context)];
  }
  return [parsePart(text, context)];
}

/** Angaben aus `extra` nur dort übernehmen, wo `part` noch keine hat. */
const fill = (part, extra) => ({
  ...part,
  date: part.date ?? extra.date,
  time: part.time || extra.time,
  dur: part.dur || extra.dur,
  prio: part.prio || extra.prio,
  ...(part.date && extra.date ? {} : { repeat: part.repeat || extra.repeat, until: part.until || extra.until }),
});

/** Dieselbe Sache noch einmal mit den Angaben aus `extra` ("Mathe am Dienstag | Donnerstag um 16 Uhr"); gleiche Wiederholungen enden gemeinsam. */
const repeatWith = (part, extra) => ({
  ...fill(extra, part),
  title: part.title,
  subject: part.subject,
  kind: part.kind,
  until: extra.until || (extra.repeat === part.repeat ? part.until : ''),
  source: `${part.source} | ${extra.source}`,
});

/** Hängt Teile ohne Titel an: fehlende Angaben ergänzen, bei zweitem Tag oder zweiter Uhrzeit einen weiteren Eintrag bilden. */
function joinParts(parts) {
  const { done, waiting } = parts.reduce(({ done, waiting }, part, i) => {
    const previous = done.at(-1);
    if (part.title === '') {
      const hasNext = parts.slice(i + 1).some((next) => next.title !== '');
      if (previous && !clashes(previous, part)) return { done: [...done.slice(0, -1), fill(previous, part)], waiting };
      if (previous && !hasNext) return { done: [...done.slice(0, -1), fill(previous, part), repeatWith(previous, part)], waiting };
      return { done, waiting: [...waiting, part] };
    }
    const fillers = waiting.filter((extra) => !clashes(part, extra));
    const repeats = waiting.filter((extra) => clashes(part, extra));
    const filled = fillers.reduce(fill, part);
    return { done: [...done, ...repeats.map((extra) => repeatWith(filled, extra)), filled], waiting: [] };
  }, { done: [], waiting: [] });
  return { entries: done, waiting };
}

/** "Mathe lernen. Morgen um 16 Uhr.": Ein letzter Satz nur aus Zeitangaben ergänzt den Eintrag davor. */
function attachLastSentence(sentences) {
  const [before, last] = sentences.slice(-2);
  const entry = before?.entries.at(-1);
  if (!last || !entry || last.entries.length > 0 || last.waiting.some((extra) => clashes(entry, extra))) return sentences;
  const filled = last.waiting.reduce(fill, entry);
  return [...sentences.slice(0, -2), { ...before, entries: [...before.entries.slice(0, -1), filled] }];
}

// ---------- Text -> Einträge ----------

/**
 * Wandelt deutschen Freitext in Eintragsfelder um (ohne id/created/updated, dafür createEntry in db.js).
 * Ohne Datum gilt das zuletzt genannte Datum, sonst heute.
 * `source` ist der Textteil, aus dem der Eintrag stammt (für die Karten der Schnelleingabe).
 * `repeat` (Schlüssel aus REPEAT_STEPS in planning.js, "" = einmalig) und `until` ("" = Standardende) beschreiben Wiederholungen.
 * @param {string} text
 * @param {Date} [now]
 * @param {{ subjects?: {id: string, name: string}[] }} [options] Fächer aus den Einstellungen
 * @returns {{date: string, title: string, subject: string, kind: string, time: string, dur: number, prio: boolean,
 *   repeat: string, until: string, source: string}[]}
 */
export function parseEntries(text, now = new Date(), options = {}) {
  const today = toISODate(now);
  const context = { now, today, rules: subjectRules(options.subjects) };
  const sentences = splitSentences(text).map((sentence) => joinParts(splitParts(sentence).flatMap((part) => parseParts(part, context))));
  const { entries } = attachLastSentence(sentences).reduce((acc, { entries: found, waiting }) => {
    const lastDate = waiting.findLast((part) => part.date)?.date ?? acc.lastDate;
    return found.reduce((inner, entry) => {
      const date = entry.date ?? inner.lastDate;
      return { lastDate: date, entries: [...inner.entries, { ...entry, date }] };
    }, { ...acc, lastDate });
  }, { lastDate: today, entries: [] });
  return entries;
}
