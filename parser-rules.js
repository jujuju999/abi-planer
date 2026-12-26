// Regeln der Schnelleingabe: Muster für Datum, Uhrzeit, Dauer, Fach und Art (deutsch). parser.js wendet sie an.
// Jede Regel hat ein Muster `re` und `resolve(match, context)`; null heißt "passt doch nicht", dann kommt die nächste.
// Wortgrenzen mit Lookarounds statt \b, weil \b keine Umlaute kennt.

import { addDays, addMonths, easterSunday, isISODate, parseISODate, startOfWeek, toISODate } from './dates.js';

// Alle lateinischen Buchstaben samt Umlauten als Bereich: Mit \p{L} bräuchte die erste Vorschau doppelt so lange.
const WORD_CHAR = '[0-9A-Za-zÀ-ɏ]';
export const START = `(?<!${WORD_CHAR})`;
export const END = `(?!${WORD_CHAR})`;
export const wordRe = (source, flags = 'iu') => new RegExp(`${START}(?:${source})${END}`, flags);

const rule = (source, resolve) => Object.freeze({ re: wordRe(source), resolve });

// ---------- Zahlwörter, Wochentage, Monate ----------

const NUMBER_WORDS = Object.freeze({
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5,
  sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
});
const HOUR_WORDS = Object.freeze({
  ein: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
});
const alternatives = (words) => [...words].sort((a, b) => b.length - a.length).join('|');
const NUMBER_WORD = alternatives(Object.keys(NUMBER_WORDS));
const HOUR_WORD = alternatives(Object.keys(HOUR_WORDS));
const toNumber = (text) => NUMBER_WORDS[text.toLowerCase()] ?? Number(text);

const WEEKDAYS = Object.freeze(['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag']);
const WEEKDAY = [...WEEKDAYS, 'sonnabend'].join('|');
const weekdayIndex = (name) => (name.toLowerCase() === 'sonnabend' ? 5 : WEEKDAYS.indexOf(name.toLowerCase()));
const weekdayOf = (iso) => (parseISODate(iso).getDay() + 6) % 7; // Montag = 0
const DAY_WORD = `${WEEKDAY}|übermorgen|morgen|heute`;

const MONTHS = Object.freeze([
  ['januar', 'jan'], ['februar', 'feb'], ['märz', 'maerz', 'mär'], ['april', 'apr'], ['mai'],
  ['juni', 'jun'], ['juli', 'jul'], ['august', 'aug'], ['september', 'sept', 'sep'],
  ['oktober', 'okt'], ['november', 'nov'], ['dezember', 'dez'],
]);
const MONTH = MONTHS.flat().join('|');
const monthNumber = (name) => MONTHS.findIndex((names) => names.includes(name.toLowerCase())) + 1;

// ---------- Vorbereitung: Kurzformen und gesprochene Zeiten ausschreiben ----------

const WEEKDAY_SHORT = Object.freeze({
  Mo: 'Montag', Di: 'Dienstag', Mi: 'Mittwoch', Do: 'Donnerstag', Fr: 'Freitag', Sa: 'Samstag', So: 'Sonntag',
});
const DAYPART_WORD = 'morgen|vormittag|mittag|nachmittag|abend|früh';
const CLOCK_AHEAD = `(?:(?:um|ab|von|gegen)\\s+)?\\d{1,2}(?:[:.]\\d|\\s*uhr|\\s*[-–]\\s*\\d|${END})|(?:${DAYPART_WORD})s?${END}`;
// Nach "um 2" oder "15 Uhr 30": Mengen, die keine Uhrzeit meinen ("um 2 Tage verschieben", "15 Uhr 30 Vokabeln").
const UNITS = 'min\\p{L}*|std|stunden?|h|tage?n?|wochen?|monate?n?|jahre?n?|mal|km|kg|cm|m|euro|€|%|prozent|punkte?n?|grad';
const COUNTED = `${UNITS}|vokabeln?|seiten?|aufgaben?|karten|karteikarten|wörter|leute|personen`;

const previousHour = (hour) => (Number(hour) === 1 ? 12 : Number(hour) - 1);
const hourDigits = (word) => String(HOUR_WORDS[word.toLowerCase()]);
const expandShort = (match, name) => match.replace(name, WEEKDAY_SHORT[name]).replace('.', '');
const SHORT_NAME = '(Mo|Di|Mi|Do|Fr|Sa|So)\\.?';
const everyWeekday = (_, list) => list.replace(wordRe(WEEKDAY, 'giu'), 'jeden $&');

const PREPARATIONS = Object.freeze([
  [new RegExp(`${START}${SHORT_NAME}\\s*[-–]\\s*${SHORT_NAME}(?![\\p{L}\\p{N}])`, 'gu'), (_, a, b) => `${WEEKDAY_SHORT[a]} bis ${WEEKDAY_SHORT[b]}`],
  // "Mo", "Do." usw. nur großgeschrieben; "Fr. Müller", "To Do" und "So viel" bleiben stehen.
  [new RegExp(`${START}(Mo|Di|Mi|Do|Fr|Sa|So)\\.(?=\\s*(?:${CLOCK_AHEAD}|und\\s|,|\\d|$))`, 'gu'), expandShort],
  [new RegExp(`${START}(?<!To[ -])(?<!-)(Mo|Di|Mi|Do|Fr|Sa)(?![\\p{L}\\p{N}.\\-–])`, 'gu'), expandShort],
  [new RegExp(`${START}(So)(?=\\s+(?:${CLOCK_AHEAD}))`, 'gu'), expandShort],
  [new RegExp(`(?<=(?:[Aa]m|[Bb]is|[Ff]ür|[Aa]b|[Uu]nd|,)\\s+)(So)${END}`, 'gu'), expandShort],
  [wordRe(`(${WEEKDAY})(${DAYPART_WORD})(s?)`, 'giu'), '$1 $2$3'], // "Freitagabend"
  [wordRe('heilige[nr]?\\s+abend', 'giu'), 'Heiligabend'],
  // Wiederholungen: "montags", "jede Woche Montag", "jeden Montag und Donnerstag" bekommen vor jeden Wochentag ein "jeden".
  [wordRe(`(${WEEKDAY})s(?!-)`, 'giu'), 'jeden $1'],
  [wordRe(`(?:jede\\s+woche(?:\\s+am)?|immer\\s+am)\\s+(${WEEKDAY})`, 'giu'), 'jeden $1'],
  [wordRe('jeden\\s+montag\\s+bis\\s+freitag', 'giu'), 'werktags'],
  [wordRe(`jeden\\s+((?:${WEEKDAY})(?:(?:\\s*,\\s*|\\s+und\\s+)(?:am\\s+)?(?:${WEEKDAY}))+)`, 'giu'), everyWeekday],
  [wordRe('jeden\\s+(morgen|vormittag|mittag|nachmittag|abend)', 'giu'), 'jeden Tag $1s'],
  [wordRe(`(jeden\\s+(?:${WEEKDAY}|tag))\\s+im\\s+(${MONTH})`, 'giu'), '$1 ab $2 bis Ende $2'],
  [new RegExp(`(?<=${START}(?:${WEEKDAY}))\\s*[/+&]\\s*(?=(?:${WEEKDAY})${END})`, 'giu'), ' und '], // "Di/Do"
  // "21.-23.12.", "21. bis 23. Dezember": Der Monat gilt auch für den ersten Tag.
  [new RegExp(`(?<!\\d\\.?\\s?)(\\d{1,2})\\.\\s*(?:bis|-|–)\\s*(\\d{1,2})\\.\\s?(\\d{1,2}\\.|(?:${MONTH})${END})`, 'giu'), '$1.$3 bis $2.$3'],
  // Dauer und Uhrzeit
  [wordRe('(\\d{1,2}):(\\d{2})\\s*(?:stunden?|std\\.?|h)', 'giu'), (_, h, m) => `${Number(h) * 60 + Number(m)} min`], // "1:30 h"
  [wordRe('(\\d{1,2})h(\\d{2})(?:\\s*min)?', 'giu'), (_, h, m) => `${Number(h) * 60 + Number(m)} min`], // "1h30"
  [wordRe(`(um|gegen|halb|viertel\\s+(?:vor|nach))\\s+(${HOUR_WORD})(?!\\s+(?:${UNITS})${END})`, 'giu'), (_, before, word) => `${before} ${hourDigits(word)}`],
  [wordRe(`(${HOUR_WORD})(\\s+uhr)`, 'giu'), (_, word, uhr) => `${hourDigits(word)}${uhr}`],
  [wordRe(`von\\s+(${HOUR_WORD})\\s+bis\\s+(${HOUR_WORD})`, 'giu'), (_, a, b) => `von ${hourDigits(a)} bis ${hourDigits(b)}`],
  [wordRe('viertel\\s+nach\\s+(\\d{1,2})', 'giu'), '$1:15'],
  [wordRe('(?:viertel\\s+vor|dreiviertel)\\s+(\\d{1,2})', 'giu'), (_, hour) => `${previousHour(hour)}:45`],
  [wordRe('halb\\s+(\\d{1,2})', 'giu'), (_, hour) => `${previousHour(hour)}:30`],
  [wordRe(`(\\d{1,2})\\s*uhr\\s+([0-5][05])(?!\\s*(?:(?:${COUNTED})${END}|uhr)|[:.]\\d)`, 'giu'), '$1:$2 Uhr'], // "15 Uhr 30"
]);

/** Kurzformen und gesprochene Zeiten in die Schreibweise bringen, die die Regeln kennen. */
export const prepareSentence = (text) => PREPARATIONS.reduce((result, [re, replacement]) => result.replace(re, replacement), text);

// ---------- Datum ----------

const pad2 = (n) => String(n).padStart(2, '0');
const isoFrom = (year, month, day) => {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isISODate(iso) ? iso : null;
};
const fullYear = (text) => (text.length === 2 ? 2000 + Number(text) : Number(text));
const lastDayOf = (year, month) => new Date(year, month, 0).getDate();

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

/** "Anfang/Mitte/Ende Januar"; nur "im Januar" ist der Erste (im laufenden Monat heute). */
function partOfMonth(part, month, today) {
  const year = parseISODate(today).getFullYear();
  if (part === undefined && Number(today.slice(5, 7)) === month) return today;
  if ((part ?? '').toLowerCase() === 'ende') {
    return [year, year + 1].map((y) => isoFrom(y, month, lastDayOf(y, month))).find((iso) => iso >= today);
  }
  return nextDayMonth((part ?? '').toLowerCase() === 'mitte' ? 15 : 1, month, today);
}

/** Erster genannter Wochentag ab `start`, der Tag selbst eingeschlossen. */
export const weekdayFrom = (start, index) => addDays(start, (index - weekdayOf(start) + 7) % 7);
/** Nächster genannter Wochentag, nie heute. */
const nextWeekday = (today, index) => weekdayFrom(addDays(today, 1), index);
const dayInWeek = (today, weeks, index) => addDays(startOfWeek(today), weeks * 7 + index);

/** Wochenende = Samstag; ist schon Wochenende, dann heute. "Nächstes" ist das der nächsten Woche. */
const weekendDate = (today) => (weekdayOf(today) >= 5 ? today : dayInWeek(today, 0, 5));

function addUnits(iso, count, unit) {
  if (/^m/iu.test(unit)) return addMonths(iso, count);
  return addDays(iso, count * (/^w/iu.test(unit) ? 7 : 1));
}

function nextMonth(day, today) {
  const first = addMonths(`${today.slice(0, 7)}-01`, 1);
  return day ? isoFrom(Number(first.slice(0, 4)), Number(first.slice(5, 7)), Number(day)) : first;
}

// Kleine Wörter direkt vor dem Datum gehören zum Datum ("bis spätestens Freitag", "für morgen").
const PREP_WORD = '(?:spätestens|bis|am|an|ab|zum|für|vom|von|den|dem|der)\\s+';
const PREP = `(?:${PREP_WORD}){0,3}`;
const WEEKDAY_BEFORE = `(?:${WEEKDAY})(?:\\s*,\\s*|\\s+)(?:(?:den|dem|der)\\s+)?`;
// "Kapitel 3.4", "Aufgabe 2.1 und 2.2" sind Nummern, kein Datum.
const NUMBERED = '(?:kapitel|kap|aufgaben?|aufg|nr|nummer|seiten?|abschnitte?|übung(?:en)?|teil|themen?|punkt|note|schnitt|lektion|unit|version|abb(?:ildung)?|tabelle|satz|beispiel|bsp|block|blatt|modul|einheit|gruppe|klasse|paragraph|§|s)\\.?';
const NUMBER_LIST = `${NUMBERED}\\s*(?:[\\d.]+\\s*(?:,|;|und|bis|-|–|/|\\+|&)\\s*)*`;
const DATE_LEAD = `(?:(?:${PREP_WORD}){1,3}(?:${WEEKDAY_BEFORE})?|${WEEKDAY_BEFORE}|(?<!${START}${NUMBER_LIST}))`;
const UNIT_AHEAD = '\\s*(?:km|kg|g|m|cm|mm|l|ml|€|euro|%|prozent|punkte?|mal|x|uhr|std|h)(?![\\p{L}\\p{N}])|\\s*(?:stunden?|min)';
// "bis zum 3. Kapitel", "am 1. Advent" zählen, sie nennen keinen Kalendertag.
const ORDINAL_NOUN = 'kapitel|klasse|akt|aufzug|szene|strophe|vers|aufgabe|teil|abschnitt|absatz|stunde|block|seite|semester|halbjahr|quartal|weltkrieg|mal|platz|runde|advent|weihnachts|feiertag|stock|lektion|übung|versuch|stufe|buch|band|satz|artikel|spiel|prüfung|klausur|woche|tag|monat';

// Feiertage: Muster und dazu "Monat-Tag" oder der Abstand zum Ostersonntag in Tagen.
const HOLIDAYS = Object.freeze([
  ['heiligabend', '12-24'],
  ['weihnachten|(?:1\\.|erste[nr]?)\\s+weihnachts(?:feier)?tag', '12-25'],
  ['(?:2\\.|zweite[nr]?)\\s+weihnachts(?:feier)?tag', '12-26'],
  ['silvester(?:party|feier|abend|essen|lauf|nacht)?', '12-31'],
  ['neujahr(?:stag)?', '01-01'],
  ['weiberfastnacht|altweiber', -52],
  ['rosenmontag', -48],
  ['fastnacht|(?:fastnachts|faschings|veilchen)dienstag', -47],
  ['aschermittwoch', -46],
  ['gründonnerstag', -3],
  ['karfreitag', -2],
  ['karsamstag', -1],
  ['ostern|ostersonntag', 0],
  ['ostermontag', 1],
  ['(?:christi\\s+)?himmelfahrt', 39],
  ['pfingsten|pfingstsonntag', 49],
  ['pfingstmontag', 50],
  ['fronleichnam', 60],
].map(([source, day]) => Object.freeze({ source, re: wordRe(source), day })));
const HOLIDAY = HOLIDAYS.map(({ source }) => source).join('|');
// "für Weihnachten", "nach Ostern", "zwischen Weihnachten und Neujahr" nennen nicht den Tag selbst.
const AROUND = 'für|nach|vor|seit|über|zwischen|zwischen\\s+\\S+\\s+und';
const PLANNING = wordRe('planen?|planung|vorbereiten|organisieren|buchen|(?:ein)?kaufen|besorgen|bestellen|einladen');

/** Nächster Feiertag mit diesem Namen, heute eingeschlossen. */
function holidayDate(name, today) {
  const { day } = HOLIDAYS.find(({ re }) => re.test(name));
  const inYear = (year) => (typeof day === 'string' ? `${year}-${day}` : addDays(easterSunday(year), day));
  const year = Number(today.slice(0, 4));
  return [inYear(year), inYear(year + 1)].find((iso) => iso >= today);
}

const holiday = (m, today) => holidayDate(m[1], today);
/** "Silvester planen", "Geschenk zu Weihnachten kaufen": Das passiert vorher, also kein Datum. */
const holidayUnlessPlanning = (m, today) => (PLANNING.test(m.input) ? null : holiday(m, today));

const COUNT = `(\\d{1,3}|${NUMBER_WORD})`;
const NEXT = '(über)?(?:nächste|kommende)[nmrs]?';
const NEXT_WEEK = `(?:in\\s+der\\s+)?${NEXT}\\s+woche`;
const weeksAhead = (beyond) => (beyond ? 2 : 1);

export const DATE_RULES = Object.freeze([
  rule(`${PREP}(?:${WEEKDAY_BEFORE})?(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:\\s?(\\d{4})|(\\d{2}))`,
    (m) => isoFrom(fullYear(m[3] ?? m[4]), Number(m[2]), Number(m[1]))),
  rule(`${DATE_LEAD}(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?!\\d)`, (m, today) => nextDayMonth(Number(m[1]), Number(m[2]), today)),
  rule(`${DATE_LEAD}(\\d{1,2})\\.(\\d{1,2})(?!\\.?\\d|${UNIT_AHEAD})`, (m, today) => nextDayMonth(Number(m[1]), Number(m[2]), today)),
  rule(`${PREP}(?:${WEEKDAY_BEFORE})?(\\d{1,2})\\.?\\s*(${MONTH})\\.?(?:\\s+(\\d{4}))?`, (m, today) => (m[3]
    ? isoFrom(Number(m[3]), monthNumber(m[2]), Number(m[1]))
    : nextDayMonth(Number(m[1]), monthNumber(m[2]), today))),
  rule(`(?:(?:(?:bis|ab|gegen)\\s+)?(anfang|mitte|ende)|im|ab|bis)\\s+(${MONTH})`, (m, today) => partOfMonth(m[1], monthNumber(m[2]), today)),
  // Wochentag und Wochenangabe zusammen vor den einzelnen Regeln, sonst bleibt eins davon liegen.
  rule(`in\\s+${COUNT}\\s+wochen?\\s+(?:am\\s+)?(${WEEKDAY})`, (m, today) => dayInWeek(today, toNumber(m[1]), weekdayIndex(m[2]))),
  rule(`${PREP}(${WEEKDAY})\\s+in\\s+${COUNT}\\s+(wochen?)`, (m, today) => addUnits(nextWeekday(today, weekdayIndex(m[1])), toNumber(m[2]), m[3])),
  rule(`(?:heute\\s+)?in\\s+${COUNT}\\s+(tagen|tag|wochen|woche|monaten|monat)`, (m, today) => addUnits(today, toNumber(m[1]), m[2])),
  rule(`${PREP}(${WEEKDAY})\\s+${NEXT_WEEK}`, (m, today) => dayInWeek(today, weeksAhead(m[2]), weekdayIndex(m[1]))),
  rule(`${PREP}${NEXT_WEEK}(?:\\s+(?:am\\s+)?(${WEEKDAY}))?`, (m, today) => dayInWeek(today, weeksAhead(m[1]), m[2] ? weekdayIndex(m[2]) : 0)),
  rule(`${PREP}(${WEEKDAY})\\s+diese(?:r|n)?\\s+woche`, (m, today) => dayInWeek(today, 0, weekdayIndex(m[1]))),
  rule(`(?:in\\s+)?diese[rn]?\\s+woche(?:\\s+(?:am\\s+)?(${WEEKDAY}))?`, (m, today) => (m[1] ? dayInWeek(today, 0, weekdayIndex(m[1])) : today)),
  rule(`(?:(?:im|bis)\\s+)?(?:nächste|kommende)[nmr]?\\s+monat(?:\\s+am\\s+(\\d{1,2})\\.)?`, (m, today) => nextMonth(m[1], today)),
  rule(`${PREP}(?:(?:diese[nmrs]?|${NEXT})\\s+)?(${WEEKDAY})`, (m, today) => addDays(nextWeekday(today, weekdayIndex(m[2])), m[1] ? 7 : 0)),
  rule(`${PREP}übermorgen`, (m, today) => addDays(today, 2)),
  rule(`${PREP}morgen`, (m, today) => addDays(today, 1)),
  rule(`${PREP}heute`, (m, today) => today),
  rule('(?:(?:übers|fürs|am|ab|für|bis\\s+zum|zum)\\s+)?(?:(?:(nächste|kommende)|diese)[nmrs]?\\s+)?wochenende', (m, today) => (m[1] ? dayInWeek(today, 1, 5) : weekendDate(today))),
  rule(`(?:(?:spätestens|bis|ab|am|zum|vom|den|dem)\\s+){1,3}(\\d{1,2})\\.(?!\\d|\\s*(?:${ORDINAL_NOUN}))`, (m, today) => nextDayOfMonth(Number(m[1]), today)),
  rule(`(?:(?:spätestens|bis|ab|am|an)\\s+){1,2}(${HOLIDAY})`, holiday),
  rule(`zu\\s+(${HOLIDAY})`, holidayUnlessPlanning),
]);
/** Tage direkt vor oder nach einem "bis": dort auch der Feiertag allein ("Silvester bis Neujahr"). */
export const EDGE_DATE_RULES = Object.freeze([...DATE_RULES, rule(`(?:von\\s+)?(?<!(?:${AROUND})\\s+)(${HOLIDAY})`, holiday)]);
/** Feiertag ohne "an" oder "zu": "Silvester bei Tom" liegt am 31.12., der Name bleibt aber im Titel. */
export const HOLIDAY_NAME_RULES = Object.freeze([rule(`(?<!(?:von|${AROUND})\\s+)(${HOLIDAY})`, holidayUnlessPlanning)]);

// ---------- Wiederholung ----------

const TWO = '(?:zwei|2)';
const SECOND = '(?:zweiten|zweite|2\\.)';

/** Schlüssel wie in REPEAT_STEPS (planning.js), dazu der genannte Wochentag (Montag = 0) oder null. */
const repeat = (source, key) => rule(`(?:immer\\s+)?(?:${source})`, (m) => ({ key, weekday: m[1] ? weekdayIndex(m[1]) : null }));

export const REPEAT_RULES = Object.freeze([
  repeat(`jeden\\s+${SECOND}\\s+tag|alle\\s+${TWO}\\s+tage`, 'day2'),
  repeat('jeden\\s+(?:einzelnen\\s+)?tag|täglich', 'day'),
  repeat('werktags|wochentags|unter\\s+der\\s+woche', 'workday'),
  repeat(`jede\\s+${SECOND}\\s+woche|alle\\s+${TWO}\\s+wochen|alle\\s+(?:vierzehn|14)\\s+tage|jeden\\s+${SECOND}\\s+(${WEEKDAY})`, 'week2'),
  repeat(`jede\\s+woche|wöchentlich|jeden\\s+(${WEEKDAY})|jedes(?=\\s+wochenende${END})`, 'week'),
]);

/** "bis" zwischen zwei Tagen oder vor dem Ende einer Wiederholung. */
export const UNTIL = new RegExp(`\\s*(?:${START}bis${END}|[-–])\\s*`, 'giu');
export const UNTIL_ABI = wordRe('bis\\s+(?:zum|zu\\s+den)\\s+(?:abi(?:tur)?(?:prüfungen)?)');

// ---------- Uhrzeit ----------

const HOURS_PER_HALF_DAY = 12;
const LAST_AFTERNOON_HOUR = 5;
const MAX_HOUR = 23;
const MINUTES_PER_DAY = 24 * 60;

/** Gelesene Uhrzeit mit der Stunde als Text, weil "03:00" etwas anderes meint als "um 3". */
const clock = (hour, minute, maxHour = MAX_HOUR) => (Number(hour) <= maxHour && Number(minute ?? 0) <= 59
  ? { hour, minute: Number(minute ?? 0) }
  : null);

/** "um 3" meint 15 Uhr, "abends um 8" 20 Uhr; "03:00" und "um 5 Uhr morgens" bleiben, wie sie sind. */
function intendedHour({ hour }, daypart) {
  const value = Number(hour);
  const [from, to] = daypart ? daypart.shift : [1, hour.startsWith('0') ? 0 : LAST_AFTERNOON_HOUR];
  return value >= from && value <= to ? value + HOURS_PER_HALF_DAY : value;
}

const startMinutes = (value, daypart) => intendedHour(value, daypart) * 60 + value.minute;

/** Ende einer Zeitspanne: die erste passende Uhrzeit nach dem Beginn ("von 10 bis 2" = 14 Uhr, "von 22 bis 6" am nächsten Morgen). */
function endMinutes(value, start) {
  const base = Number(value.hour) * 60 + value.minute;
  if (base === start) return start;
  const halfDay = Number(value.hour) <= HOURS_PER_HALF_DAY && !value.hour.startsWith('0') ? [base + HOURS_PER_HALF_DAY * 60] : [];
  return [base, ...halfDay, base + MINUTES_PER_DAY].find((end) => end > start);
}

/** Uhrzeit und Dauer aus Zeitspanne, Uhrzeit und Tageszeit; null ohne Zeitangabe. */
export function resolveTime({ range, time, daypart }) {
  if (range) {
    const start = startMinutes(range.start, daypart);
    return { start, dur: endMinutes(range.end, start) - start };
  }
  if (time) return { start: startMinutes(time, daypart), dur: 0 };
  return daypart ? { start: daypart.hour * 60, dur: 0 } : null;
}

const span = (m) => {
  const start = clock(m[1], m[2]);
  const end = clock(m[3], m[4], MAX_HOUR + 1);
  return start && end ? { start, end } : null;
};
const HOUR = '(\\d{1,2})';
// Nach "18.12" darf kein Punkt folgen, sonst ist es ein Datum ("von 18.12. bis 20.12.").
const CLOCK = `${HOUR}(?:[:.](\\d{2})(?!\\.))?`;
const UHR = '(?:\\s*uhr)?';
const TO = '\\s*(?:bis|-|–)\\s*';
const AT = '(?:(?:um|ab|gegen)\\s+)?';

export const RANGE_RULES = Object.freeze([
  rule(`(?:von|zwischen)\\s+${CLOCK}${UHR}\\s*(?:bis|und|-|–)\\s*${CLOCK}${UHR}`, span),
  rule(`${AT}${CLOCK}\\s*uhr${TO}${CLOCK}${UHR}`, span),
  rule(`${AT}${CLOCK}${TO}${CLOCK}\\s*uhr`, span),
  rule(`${AT}${HOUR}:(\\d{2})${TO}${CLOCK}`, span),
  rule(`um\\s+${CLOCK}${TO}${CLOCK}`, span),
  // "Freitag 14-16": nur direkt nach einem Tag, sonst könnten es Seiten sein.
  Object.freeze({ re: new RegExp(`(?<=(?:${START}(?:${DAY_WORD})|\\d\\.)\\s+)${HOUR}()${TO}${HOUR}()(?![\\p{L}\\p{N}.:])`, 'iu'), resolve: span }),
]);

const TIME_PREP = '(?:(?:(?:so\\s+)?(?:um|gegen|ab)|(?:bis|spätestens)(?:\\s+um)?|punkt|genau)\\s+)?';
const oneTime = (m) => clock(m[1], m[2]);

export const TIME_RULES = Object.freeze([
  rule(`${TIME_PREP}${HOUR}[:.](\\d{2})\\s*uhr`, oneTime),
  rule(`${TIME_PREP}${HOUR}:(\\d{2})`, oneTime),
  rule(`${TIME_PREP}${HOUR}\\s*uhr`, oneTime),
  rule(`(?:um|gegen)\\s+${HOUR}\\.(\\d{2})(?!\\.?\\d)\\.?`, oneTime),
]);
// "um 16" ohne "Uhr" erst ganz am Ende, damit es nicht mit Datum oder Dauer kollidiert.
export const BARE_TIME_RULES = Object.freeze([
  rule(`(?:um|gegen)\\s+${HOUR}(?!\\s*(?:${UNITS})${END}|[.:]\\d)`, oneTime),
]);

/** Tageszeit: Standarduhrzeit und die Stunden, die mit ihr nachmittags liegen ("abends um 8" = 20 Uhr). */
const daypart = (source, hour, shift = [1, 0]) => rule(source, () => ({ hour, shift }));
const EARLY_LATE = '(?:(?:frühen|späten)\\s+)?';

export const DAYPART_RULES = Object.freeze([
  daypart(`frühmorgens|morgens|früh|am\\s+${EARLY_LATE}morgen|(?<=(?:heute|${WEEKDAY})\\s+)morgen`, 8),
  daypart(`(?:am\\s+)?${EARLY_LATE}vormittags?`, 10),
  daypart('(?:(?:am|gegen|zum)\\s+)?mittags?', 12, [1, 3]),
  daypart(`(?:(?:am|gegen)\\s+)?${EARLY_LATE}nachmittags?`, 15, [1, 11]),
  daypart(`(?:(?:am|gegen)\\s+)?${EARLY_LATE}abends?`, 19, [4, 11]),
]);

// "in 30 Minuten" am Anfang oder Ende des Satzes: ab jetzt gerechnet, keine Dauer.
const RELATIVE = `in\\s+(?:${COUNT}\\s*(stunden?|std\\.?|h|minuten?|min\\.?)|einer\\s+(halben|dreiviertel|viertel)\\s?stunde)`;
const RELATIVE_PARTS = Object.freeze({ halben: 30, viertel: 15, dreiviertel: 45 });
export const RELATIVE_RULES = Object.freeze([Object.freeze({
  re: new RegExp(`^\\s*${RELATIVE}${END}|${START}${RELATIVE}\\s*$`, 'iu'),
  resolve: (m) => {
    const [count, unit, part] = m[1] || m[3] ? m.slice(1, 4) : m.slice(4, 7);
    if (part) return RELATIVE_PARTS[part.toLowerCase()];
    return toNumber(count) * (/^m/iu.test(unit) ? 1 : 60);
  },
})]);

// ---------- Dauer ----------

const DUR_PREP = '(?:(?:für|ca\\.?|circa|etwa|ungefähr|insgesamt|mindestens|mind\\.?|maximal|rund|jeweils)\\s+)?';
const UP_TO = (number) => `(?:${number}\\s*(?:-|–|bis)\\s*)?`; // "2-3 Stunden": die obere Zahl zählt
const HALF_HOURS = alternatives(Object.keys(NUMBER_WORDS).filter((word) => NUMBER_WORDS[word] > 1));

export const DURATION_RULES = Object.freeze([
  rule(`${DUR_PREP}(?:eine[rn]?\\s+)?halben?\\s+stunde`, () => 30),
  rule(`${DUR_PREP}(?:eine[rn]?\\s+)?drei\\s?viertel\\s?stunden?`, () => 45),
  rule(`${DUR_PREP}(?:eine[rn]?\\s+)?viertel\\s?stunde`, () => 15),
  rule(`${DUR_PREP}(?:anderthalb|eineinhalb)\\s+stunden?`, () => 90),
  rule(`${DUR_PREP}(${HALF_HOURS})einhalb\\s+stunden?`, (m) => toNumber(m[1]) * 60 + 30),
  rule(`${DUR_PREP}${UP_TO('\\d+(?:[.,]\\d+)?')}(\\d+(?:[.,]\\d+)?)\\s*(?:stunden|stunde|std\\.?|h)(?:\\s+und(?=\\s+\\d+\\s*min))?`,
    (m) => Math.round(Number(m[1].replace(',', '.')) * 60)),
  rule(`${DUR_PREP}${UP_TO('\\d+')}(\\d+)\\s*(?:minuten|minute|min\\.?)`, (m) => Number(m[1])),
  rule(`${DUR_PREP}${UP_TO(`(?:${NUMBER_WORD})`)}(${NUMBER_WORD})\\s+stunden?`, (m) => toNumber(m[1]) * 60),
  rule(`${DUR_PREP}(${NUMBER_WORD})\\s+minuten?`, (m) => toNumber(m[1])),
]);

// ---------- Wichtig, Fach, Art ----------

export const PRIO = 'auf\\s+jeden\\s+fall|unbedingt|wichtig\\p{L}*|dringend\\p{L}*';

// Kurzformen auch zusammengeschrieben ("Bioklausur"), aber nicht in fremden Wörtern ("Biotonne", "Infos").
const SCHOOL_WORD = 'klausur|kursarbeit|klassenarbeit|arbeit|prüfung|test|abi|hausaufgabe|lk|kurs|referat|präsentation|vortrag|projekt|buch|heft|mappe|ordner|unterricht|stunde|nachhilfe|lernen|lernzettel|zusammenfassung|karteikarte|vokabel|übung|aufgabe|blatt|protokoll|lektüre|lehrer';
const withSchoolWord = (short) => `(?:${short})(?:(?:${SCHOOL_WORD})\\p{L}*)?`;

const SUBJECT_KEYWORDS = Object.freeze({
  deutsch: withSchoolWord('deutsch'),
  englisch: `englisch\\p{L}*|${withSchoolWord('engl')}`,
  erdkunde: `erdkunde\\p{L}*|geogra(?:ph|f)ie\\p{L}*|${withSchoolWord('geo')}`,
  mathe: 'mathe\\p{L}*',
  chemie: 'chemie\\p{L}*',
  informatik: `informatik\\p{L}*|${withSchoolWord('info')}`,
  geschichte: 'geschicht\\p{L}*',
  sozialkunde: `sozialkunde\\p{L}*|politik|${withSchoolWord('sozi|sowi')}`,
  biologie: `biologie\\p{L}*|${withSchoolWord('bio')}`,
});

const EXAM_WORD = 'klausur|kursarbeit|klassenarbeit|(?<!über)prüfung';
const SUBJECT_PART = 'mathe(?:matik)?|deutsch|englisch|engl|bio(?:logie)?|chemie|geo|erdkunde|info(?:rmatik)?|geschichts?|sozi(?:alkunde)?|sowi';
const ABI = `(?:(?:vor|${SUBJECT_PART})-?)?abi(?:tur)?(?!-\\p{L})`;

const KIND_KEYWORDS = Object.freeze([
  // Vorbereiten auf eine Prüfung ist Lernen, nicht die Prüfung selbst.
  ['lernen', `lern(?:en|e|t|st)?|lern(?:zettel|karten|blatt|gruppe|block|plan|phase)\\p{L}*|(?:\\p{L}*(?<!kennen))lernen|wiederhol(?:en|e|t|st)?|üb(?:en|e|t|st)|pauken`],
  ['lernen', `\\p{L}*(?:${EXAM_WORD})s?-?vorbereit\\p{L}*|(?:\\p{L}*(?:${EXAM_WORD})(?:en)?|${ABI})\\s(?:.*\\s)?vorbereit(?:en|e|et|ung)`],
  ['klausur', `\\p{L}*(?:${EXAM_WORD})(?:en|s?termin)?|${ABI}|(?:${SUBJECT_PART})(?:-|\\s)?arbeit`],
  ['belohnung', 'kino|zock\\p{L}*|chill\\p{L}*|belohnung\\p{L}*'],
  ['termin', '\\p{L}*arzt\\p{L}*|\\p{L}*ärztin|(?:früh|spät|nacht|tag|wochenend)?schicht(?:en)?|arbeit|arbeiten|gym|termin\\p{L}*|friseur|training|fahrstunde|geburtstag'],
].map(([kind, source]) => Object.freeze({ kind, re: wordRe(source) })));

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Stichwörter je Fach; Fächer aus den Einstellungen werden zusätzlich über ihren Namen erkannt. */
export function subjectRules(subjects = []) {
  const byName = subjects.map(({ id, name }) => [id, escapeRegExp(name.replace(/\s*\(LK\)\s*/i, '').trim())]);
  const merged = [...Object.entries(SUBJECT_KEYWORDS), ...byName].filter(([, source]) => source !== '');
  return merged.map(([id, source]) => ({ id, re: wordRe(source) }));
}

/** Das zuerst genannte Fach zählt. */
export function detectSubject(text, rules) {
  const hits = rules
    .map(({ id, re }) => ({ id, index: re.exec(text)?.index ?? -1 }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index);
  return hits[0]?.id ?? 'sonstiges';
}

export const detectKind = (text) => KIND_KEYWORDS.find(({ re }) => re.test(text))?.kind ?? 'aufgabe';

// ---------- Trennstellen zwischen zwei Einträgen in einem Satz ----------

const DAYPART_START = 'morgens|vormittags|mittags|nachmittags|abends';
const NUMERIC_DATE = `\\d{1,2}\\.\\s?(?:\\d{1,2}\\.|(?:${MONTH})${END})`;
const REPEAT_START = `jede[ns]\\s+(?:${SECOND}\\s+)?(?:${WEEKDAY}|tag|wochenende)|jede\\s+(?:${SECOND}\\s+)?woche|täglich|werktags`;
const DATE_START = `(?:am|${DAY_WORD}|(?:über)?nächste[nrs]?|${DAYPART_START}|${REPEAT_START})${END}|in\\s+\\S+\\s+(?:tag|woche|monat)|${NUMERIC_DATE}`;
const TIME_START = `(?:(?:um|ab|gegen|von)\\s+)?\\d{1,2}(?:[:.]\\d{2})?\\s*uhr${END}|(?:um|gegen)\\s+\\d{1,2}${END}|\\d{1,2}:\\d{2}${END}`;
const BETWEEN = `zwischen\\s+\\d{1,2}(?:[:.]\\d{2})?(?:\\s*uhr)?`;

export const PART_SEPARATORS = Object.freeze([
  wordRe('außerdem|zudem', 'giu'),
  new RegExp(`\\s*,?\\s+(?:und\\s+)?(?:danach|anschließend)${END}|(?:\\s*,|\\s+und)\\s+dann${END}`, 'giu'),
  new RegExp(`\\s+und\\s+(?=${DATE_START})`, 'giu'),
  new RegExp(`(?<!${START}${BETWEEN})\\s+und\\s+(?=${TIME_START})`, 'giu'),
  // Nach einem Komma: "Montag, Mittwoch", "Kino, Freitag, 20 Uhr"; "Donnerstag, 21.1." bleibt zusammen.
  new RegExp(`\\s*,\\s*(?=(?:(?:am|jeden)\\s+)?(?:${DAY_WORD})${END}|${TIME_START})`, 'giu'),
  new RegExp(`(?<!${START}(?:${WEEKDAY}))\\s*,\\s*(?=${NUMERIC_DATE})`, 'giu'),
]);
