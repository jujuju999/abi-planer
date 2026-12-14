// Reine Funktionen: Datum/Uhrzeit und die Schnelleingabe (deutscher Freitext -> Einträge).
// Kein DOM, kein Speicher: alles hier ist testbar.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const pad2 = (n) => String(n).padStart(2, '0');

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

/** Ganze Kalendertage von `fromIso` bis `toIso` (negativ, wenn `toIso` davor liegt). Sommerzeit-sicher. */
export function daysBetween(fromIso, toIso) {
  const toUtc = (iso) => {
    const d = parseISODate(iso);
    if (!d) throw new Error(`Ungültiges Datum: ${iso}`);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / MS_PER_DAY);
}

export function addDays(iso, days) {
  const date = parseISODate(iso);
  if (!date) throw new Error(`Ungültiges Datum: ${iso}`);
  return toISODate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

/** Montag der Woche, in der `iso` liegt. */
export function startOfWeek(iso) {
  const date = parseISODate(iso);
  if (!date) throw new Error(`Ungültiges Datum: ${iso}`);
  const offsetFromMonday = (date.getDay() + 6) % 7;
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

// =====================================================================
// Schnelleingabe: deutscher Freitext -> Einträge
// =====================================================================
// Ablauf je Satz: wichtig -> Zeitspanne -> Uhrzeit -> Dauer -> Tageszeit -> Datum -> "um 16".
// Jeder gefundene Ausdruck wird aus dem Text entfernt; was übrig bleibt, wird der Titel.
// Wortgrenzen mit Unicode-Lookarounds statt \b, weil \b keine Umlaute kennt.

const WORD_CHAR = '[\\p{L}\\p{N}]';
const START = `(?<!${WORD_CHAR})`;
const END = `(?!${WORD_CHAR})`;
const wordRe = (source, flags = 'iu') => new RegExp(`${START}(?:${source})${END}`, flags);

const NUMBER_WORDS = Object.freeze({
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5,
  sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
});
const NUMBER_WORD = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|');
const toNumber = (text) => NUMBER_WORDS[text.toLowerCase()] ?? Number(text);

const WEEKDAYS = Object.freeze(['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag']);
const WEEKDAY = [...WEEKDAYS, 'sonnabend'].join('|');
const weekdayIndex = (name) => (name.toLowerCase() === 'sonnabend' ? 5 : WEEKDAYS.indexOf(name.toLowerCase()));
const weekdayOf = (iso) => (parseISODate(iso).getDay() + 6) % 7; // Montag = 0

const MONTHS = Object.freeze([
  ['januar', 'jan'], ['februar', 'feb'], ['märz', 'maerz', 'mär'], ['april', 'apr'], ['mai'],
  ['juni', 'jun'], ['juli', 'jul'], ['august', 'aug'], ['september', 'sept', 'sep'],
  ['oktober', 'okt'], ['november', 'nov'], ['dezember', 'dez'],
]);
const MONTH = MONTHS.flat().join('|');
const monthNumber = (name) => MONTHS.findIndex((names) => names.includes(name.toLowerCase())) + 1;

// ---------- Datum ----------

const isoFrom = (year, month, day) => {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isISODate(iso) ? iso : null;
};

const fullYear = (text) => (text.length === 2 ? 2000 + Number(text) : Number(text));

/** Tag + Monat ohne Jahr: dieses Jahr, liegt es schon zurück, das nächste mögliche. */
function nextDayMonth(day, month, today) {
  const year = parseISODate(today).getFullYear();
  const candidates = [0, 1, 2, 3, 4].map((offset) => isoFrom(year + offset, month, day));
  return candidates.find((iso) => iso !== null && iso >= today) ?? null;
}

/** Nur Tag ("am 20."): dieser Monat, liegt er schon zurück, der nächste Monat mit diesem Tag. */
function nextDayOfMonth(day, today) {
  const base = parseISODate(today);
  const candidates = Array.from({ length: 13 }, (_, offset) => {
    const first = new Date(base.getFullYear(), base.getMonth() + offset, 1);
    return isoFrom(first.getFullYear(), first.getMonth() + 1, day);
  });
  return candidates.find((iso) => iso !== null && iso >= today) ?? null;
}

/** Nächster genannter Wochentag, nie heute. */
const nextWeekday = (today, index) => addDays(today, ((index - weekdayOf(today) + 7) % 7) || 7);

const nextWeekMonday = (today) => addDays(startOfWeek(today), 7);

/** Wochenende = Samstag; ist schon Wochenende, dann heute. */
const weekendDate = (today) => (weekdayOf(today) >= 5 ? today : addDays(today, 5 - weekdayOf(today)));

const DATE_PREP = '(?:(?:bis\\s+)?(?:am|an|ab|zum|für|vom)\\s+)?';
const NEXT_WEEK = '(?:in\\s+der\\s+)?nächste[nr]?\\s+woche';

const DATE_RULES = Object.freeze([
  { re: wordRe(`${DATE_PREP}(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})`),
    resolve: (m) => isoFrom(fullYear(m[3]), Number(m[2]), Number(m[1])) },
  { re: wordRe(`${DATE_PREP}(\\d{1,2})\\.(\\d{1,2})\\.?`),
    resolve: (m, today) => nextDayMonth(Number(m[1]), Number(m[2]), today) },
  { re: wordRe(`${DATE_PREP}(\\d{1,2})\\.?\\s*(${MONTH})\\.?(?:\\s+(\\d{4}))?`),
    resolve: (m, today) => (m[3]
      ? isoFrom(Number(m[3]), monthNumber(m[2]), Number(m[1]))
      : nextDayMonth(Number(m[1]), monthNumber(m[2]), today)) },
  { re: wordRe(`in\\s+(\\d{1,3}|${NUMBER_WORD})\\s+(tagen|tag|wochen|woche)`),
    resolve: (m, today) => addDays(today, toNumber(m[1]) * (m[2].toLowerCase().startsWith('w') ? 7 : 1)) },
  // "Mittwoch nächste Woche" vor "nächste Woche [Mittwoch]", sonst bleibt der Wochentag liegen.
  { re: wordRe(`(?:am\\s+)?(${WEEKDAY})\\s+${NEXT_WEEK}`),
    resolve: (m, today) => addDays(nextWeekMonday(today), weekdayIndex(m[1])) },
  { re: wordRe(`${NEXT_WEEK}(?:\\s+(?:am\\s+)?(${WEEKDAY}))?`),
    resolve: (m, today) => addDays(nextWeekMonday(today), m[1] ? weekdayIndex(m[1]) : 0) },
  { re: wordRe(`(?:(?:am|an|diesen|diesem|kommenden|nächsten|nächster)\\s+)?(${WEEKDAY})`),
    resolve: (m, today) => nextWeekday(today, weekdayIndex(m[1])) },
  { re: wordRe('übermorgen'), resolve: (m, today) => addDays(today, 2) },
  { re: wordRe('morgen'), resolve: (m, today) => addDays(today, 1) },
  { re: wordRe('heute'), resolve: (m, today) => today },
  { re: wordRe('(?:(?:am|übers|zum)\\s+)?wochenende'), resolve: (m, today) => weekendDate(today) },
  { re: wordRe('(?:(?:bis\\s+)?(?:am|zum)|ab\\s+dem)\\s+(\\d{1,2})\\.'),
    resolve: (m, today) => nextDayOfMonth(Number(m[1]), today) },
]);

// ---------- Uhrzeit, Tageszeit, Dauer ----------

const toTime = (hours, minutes = 0) => (hours <= 23 && minutes <= 59 ? `${pad2(hours)}:${pad2(minutes)}` : null);
const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const MINUTES_PER_DAY = 24 * 60;

function timeRange(m) {
  const start = toTime(Number(m[1]), Number(m[2] ?? 0));
  const end = toTime(Number(m[3]), Number(m[4] ?? 0));
  if (!start || !end) return null;
  const dur = (toMinutes(end) - toMinutes(start) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return { time: start, dur };
}

const HOUR = '(\\d{1,2})';
const RANGE_RULES = Object.freeze([
  { re: wordRe(`(?:von|zwischen)\\s+${HOUR}(?::(\\d{2}))?(?:\\s*uhr)?\\s*(?:bis|und|-|–)\\s*${HOUR}(?::(\\d{2}))?(?:\\s*uhr)?`),
    resolve: timeRange },
  { re: wordRe(`${HOUR}(?::(\\d{2}))?(?:\\s*uhr)?\\s*(?:bis|-|–)\\s*${HOUR}(?::(\\d{2}))?\\s*uhr`),
    resolve: timeRange },
]);

const TIME_PREP = '(?:(?:um|gegen|ab)\\s+)?';
const clockTime = (m) => toTime(Number(m[1]), Number(m[2] ?? 0));
const TIME_RULES = Object.freeze([
  { re: wordRe(`${TIME_PREP}${HOUR}[:.](\\d{2})\\s*uhr`), resolve: clockTime },
  { re: wordRe(`${TIME_PREP}${HOUR}:(\\d{2})`), resolve: clockTime },
  { re: wordRe(`${TIME_PREP}${HOUR}\\s*uhr`), resolve: clockTime },
]);
// "um 16" ohne "Uhr" erst ganz am Ende, damit es nicht mit Datum oder Dauer kollidiert.
const BARE_TIME_RULES = Object.freeze([
  { re: wordRe(`(?:um|gegen)\\s+${HOUR}(?!\\s*(?:tag|woche|minute|stunde|min|std|h)\\p{L}*)`), resolve: clockTime },
]);

const DAYPART_RULES = Object.freeze([
  { re: wordRe('morgens|frühmorgens|früh|am\\s+morgen'), resolve: () => 8 },
  { re: wordRe('(?:am\\s+)?nachmittags?'), resolve: () => 15 },
  { re: wordRe('(?:am\\s+)?abends?'), resolve: () => 19 },
]);

/** Tageszeit setzt die Uhrzeit, wenn keine genannt ist; "um 8 abends" wird zu 20:00. */
function combineTime(clock, daypartHour) {
  if (!clock) return daypartHour === null ? '' : toTime(daypartHour);
  const hours = Number(clock.slice(0, 2));
  const isAfternoon = daypartHour !== null && daypartHour >= 12 && hours < 12;
  return isAfternoon ? toTime(hours + 12, Number(clock.slice(3))) : clock;
}

const DUR_PREP = '(?:(?:für|ca\\.?|circa|etwa|ungefähr|insgesamt)\\s+)?';
const DURATION_RULES = Object.freeze([
  { re: wordRe(`${DUR_PREP}(?:eine\\s+)?halbe\\s+stunde`), resolve: () => 30 },
  { re: wordRe(`${DUR_PREP}(?:eine\\s+)?viertelstunde`), resolve: () => 15 },
  { re: wordRe(`${DUR_PREP}(?:anderthalb|eineinhalb)\\s+stunden?`), resolve: () => 90 },
  { re: wordRe(`${DUR_PREP}(\\d+(?:[.,]\\d+)?)\\s*(?:stunden|stunde|std\\.?|h)`),
    resolve: (m) => Math.round(Number(m[1].replace(',', '.')) * 60) },
  { re: wordRe(`${DUR_PREP}(\\d+)\\s*(?:minuten|minute|min\\.?)`), resolve: (m) => Number(m[1]) },
  { re: wordRe(`${DUR_PREP}(${NUMBER_WORD})\\s+stunden?`), resolve: (m) => toNumber(m[1]) * 60 },
]);

// ---------- Wichtig, Fach, Art ----------

const PRIO = 'auf\\s+jeden\\s+fall|unbedingt|wichtig\\p{L}*|dringend\\p{L}*';

const SUBJECT_KEYWORDS = Object.freeze({
  deutsch: 'deutsch',
  englisch: 'englisch\\p{L}*|engl',
  erdkunde: 'erdkunde\\p{L}*|geo|geographie|geografie',
  mathe: 'mathe\\p{L}*',
  chemie: 'chemie\\p{L}*',
  informatik: 'informatik\\p{L}*|info',
  geschichte: 'geschicht\\p{L}*',
  sozialkunde: 'sozialkunde\\p{L}*|sozi|sowi|politik',
  biologie: 'biologie\\p{L}*|bio',
});

const KIND_KEYWORDS = Object.freeze([
  ['lernen', 'lern(?:en|e|t|st)?|wiederhol(?:en|e|t|st)?|üb(?:en|e|t|st)|pauken'],
  ['klausur', 'klausur\\p{L}*|kursarbeit\\p{L}*|klassenarbeit\\p{L}*|\\p{L}*prüfung\\p{L}*|abi|abitur'],
  ['belohnung', 'kino|zock\\p{L}*|chill\\p{L}*|belohnung\\p{L}*'],
  ['termin', '\\p{L}*arzt\\p{L}*|\\p{L}*ärztin|schicht\\p{L}*|arbeit|arbeiten|gym|termin\\p{L}*'],
].map(([kind, source]) => Object.freeze({ kind, re: wordRe(source) })));

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Stichwörter je Fach; Fächer aus den Einstellungen werden zusätzlich über ihren Namen erkannt. */
function subjectRules(subjects = []) {
  const byName = subjects.map(({ id, name }) => [id, escapeRegExp(name.replace(/\s*\(LK\)\s*/i, '').trim())]);
  const merged = [...Object.entries(SUBJECT_KEYWORDS), ...byName].filter(([, source]) => source !== '');
  return merged.map(([id, source]) => ({ id, re: wordRe(source) }));
}

function detectSubject(text, rules) {
  const hits = rules
    .map(({ id, re }) => ({ id, index: re.exec(text)?.index ?? -1 }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index);
  return hits[0]?.id ?? 'sonstiges';
}

const detectKind = (text) => KIND_KEYWORDS.find(({ re }) => re.test(text))?.kind ?? 'aufgabe';

// ---------- Titel ----------

const FILLER = wordRe(
  'ich|muss|musst|müssen|noch|bitte|mal|dann|danach|sollte|soll|will|möchte|werde|gerne?|endlich|auch|mir|mich',
  'giu',
);
const EDGE_NOISE = /^[\s,;:.\-–!?]+|[\s,;:.\-–!?]+$/gu;
const EDGE_JOINERS = new RegExp(`^(?:und|außerdem|sowie)${END}\\s*|\\s*${START}und$`, 'iu');

function cleanTitle(text) {
  const words = text.replace(FILLER, ' ').replace(/\s+/gu, ' ').replace(/\s+([,;:.!?])/gu, '$1');
  const trimmed = words.replace(EDGE_NOISE, '').replace(EDGE_JOINERS, '').replace(EDGE_NOISE, '');
  return trimmed.charAt(0).toLocaleUpperCase('de-DE') + trimmed.slice(1);
}

// ---------- Text in Sätze teilen ----------

const ABBREVIATIONS = 'ca|bzw|usw|etc|evtl|nr|std|min|z\\.b|d\\.h';
const SENTENCE_END = new RegExp(
  `(?<![\\p{N}\\s])(?<!${START}(?:${ABBREVIATIONS}))[.!?;]+(?=\\s|$)`, 'giu',
);
const SPLIT_WORDS = wordRe('außerdem|zudem', 'giu');
const AND_BEFORE_DATE = new RegExp(
  `\\s+und\\s+(?=(?:am|morgen|übermorgen|heute|nächste[nrs]?|${WEEKDAY})${END}|in\\s+\\S+\\s+(?:tag|woche)|\\d{1,2}\\.)`,
  'giu',
);

export function splitSentences(text) {
  return [/\n+/u, SENTENCE_END, SPLIT_WORDS, AND_BEFORE_DATE]
    .reduce((parts, separator) => parts.flatMap((part) => part.split(separator)), [String(text ?? '')])
    .map((part) => part.trim())
    .filter((part) => part !== '');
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

// ---------- Satz -> Eintrag ----------

function parseSentence(sentence, { today, lastDate, rules }) {
  const prio = extractPrio(sentence);
  const range = extractFirst(prio.rest, RANGE_RULES);
  const clock = extractFirst(range.rest, TIME_RULES);
  const duration = extractSum(clock.rest, DURATION_RULES);
  const daypart = extractFirst(duration.rest, DAYPART_RULES);
  const date = extractFirst(daypart.rest, DATE_RULES, today);
  const bare = extractFirst(date.rest, BARE_TIME_RULES);
  const title = cleanTitle(bare.rest);
  if (title === '') return { date: date.value, entry: null };

  const entry = {
    date: date.value ?? lastDate,
    title,
    subject: detectSubject(bare.rest, rules),
    kind: detectKind(bare.rest),
    time: combineTime(range.value?.time ?? clock.value ?? bare.value, daypart.value),
    dur: duration.value || range.value?.dur || 0,
    prio: prio.value,
  };
  return { date: date.value, entry };
}

/**
 * Wandelt deutschen Freitext in Eintragsfelder um (ohne id/created/updated, dafür createEntry in db.js).
 * Ohne Datum gilt das zuletzt genannte Datum, sonst heute.
 * @param {string} text
 * @param {Date} [now]
 * @param {{ subjects?: {id: string, name: string}[] }} [options] Fächer aus den Einstellungen
 * @returns {{date: string, title: string, subject: string, kind: string, time: string, dur: number, prio: boolean}[]}
 */
export function parseEntries(text, now = new Date(), options = {}) {
  const today = toISODate(now);
  const rules = subjectRules(options.subjects);
  const initial = { lastDate: today, entries: [] };
  const { entries } = splitSentences(text).reduce((acc, sentence) => {
    const { date, entry } = parseSentence(sentence, { today, lastDate: acc.lastDate, rules });
    return {
      lastDate: date ?? acc.lastDate,
      entries: entry ? [...acc.entries, entry] : acc.entries,
    };
  }, initial);
  return entries;
}

/**
 * Vorschaukarten der Schnelleingabe: Änderungen des Nutzers (pro Kartennummer) über die erkannten
 * Felder legen, entfernte Karten weglassen. Gibt neue Objekte mit `index` zurück.
 */
export function applyCardEdits(parsed, edits = {}, removed = []) {
  return parsed
    .map((fields, index) => ({ ...fields, ...(edits[index] ?? {}), index }))
    .filter((card) => !removed.includes(card.index));
}
