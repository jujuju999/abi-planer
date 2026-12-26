// Gemeinsame DOM-Bausteine. Texte immer als Textknoten (nie innerHTML), damit Notizen kein HTML einschleusen.

import { examCountdown, isUrgent } from './calendar.js';
import { isISODate, parseISODate, toMinutes, toTime } from './dates.js';
import { FALLBACK_SUBJECT_ID } from './db.js';
import { seriesDates } from './planning.js';

export const $ = (selector) => document.querySelector(selector);

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Element bauen. props: className, text, attrs, on (Events), style (CSS-Variablen), dataset.
 * children: Knoten oder Strings (werden als Text eingefügt); null/false werden ignoriert.
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  const { className, text, attrs = {}, on = {}, style = {}, dataset = {} } = props;
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    if (key.startsWith('aria-')) return node.setAttribute(key, String(value)); // aria-pressed="false" ist gültig
    if (value === false) return;
    node.setAttribute(key, value === true ? '' : String(value));
  });
  Object.entries(on).forEach(([event, handler]) => node.addEventListener(event, handler));
  Object.entries(style).forEach(([key, value]) => node.style.setProperty(key, value));
  Object.assign(node.dataset, dataset);
  node.append(...[children].flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// ---------- Neu zeichnen, ohne Fokus und Scrollposition zu verlieren ----------

const FOCUSABLE = 'button, input, select, textarea, a[href]';

/**
 * Wo der Fokus liegt: das wievielte Bedienelement welches Eintrags oder Tages (data-key).
 * Trägt das Bedienelement selbst den data-key, ist index -1.
 */
function focusAddress(container) {
  const active = document.activeElement;
  if (!container.contains(active) || active === container) return null;
  const scope = active.closest('[data-key]');
  return { key: scope?.dataset.key ?? null, index: [...(scope ?? container).querySelectorAll(FOCUSABLE)].indexOf(active) };
}

/** Setzt den Fokus an dieselbe Stelle; gibt es sie nicht mehr (Eintrag gelöscht), auf den ganzen Bereich. */
function focusAt(container, { key, index }) {
  const scope = key === null ? container : [...container.querySelectorAll('[data-key]')].find((node) => node.dataset.key === key);
  const target = index < 0 ? scope : scope?.querySelectorAll(FOCUSABLE)[index];
  (target ?? container).focus({ preventScroll: true });
}

/** Merkt sich die Stelle mit dem Fokus in einem Bereich mit data-live, auch wenn er bis zum Aufruf neu gezeichnet wird. */
export function rememberFocus() {
  const container = document.activeElement?.closest('[data-live]') ?? null;
  const address = container && focusAddress(container);
  return () => {
    if (address && !document.activeElement?.matches(FOCUSABLE)) focusAt(container, address);
  };
}

/**
 * Inhalt eines Bereichs ersetzen. Der Fokus bleibt an derselben Stelle, ebenso die waagrechte Scrollposition von
 * Elementen mit gleichem data-keep-scroll, damit beim minütlichen Neuzeichnen nichts springt.
 */
export function replaceContent(container, ...nodes) {
  const address = focusAddress(container);
  const positions = [...container.querySelectorAll('[data-keep-scroll]')].map((n) => [n.dataset.keepScroll, n.scrollLeft]);
  container.replaceChildren(...nodes);
  positions.forEach(([key, left]) => {
    const node = [...container.querySelectorAll('[data-keep-scroll]')].find((n) => n.dataset.keepScroll === key);
    if (node) node.scrollLeft = left;
  });
  if (address) focusAt(container, address);
}

export function icon(name, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// ---------- Texte ----------

export const KIND_LABELS = Object.freeze({
  lernen: 'Lernen', klausur: 'Klausur', termin: 'Termin', aufgabe: 'Aufgabe', belohnung: 'Belohnung',
});

export const KIND_ICONS = Object.freeze({
  lernen: 'book', klausur: 'exam', termin: 'clock', aufgabe: 'task', belohnung: 'star',
});

const UNKNOWN_SUBJECT_COLOR = '#8C8C8C';

export const subjectOf = (settings, id) =>
  settings.subjects.find((s) => s.id === id) ?? { id, name: id, color: UNKNOWN_SUBJECT_COLOR };

/** "Deutsch (LK)" -> "Deutsch" */
export const shortSubjectName = ({ name }) => name.replace(/\s*\(.*\)$/u, '');

/** Fach für die Zeile unter dem Titel; leer, wenn es nichts Neues sagt ("Sonstiges" oder steht schon im Titel). */
export function subjectNote(entry, subject) {
  const isKnown = subject.id === FALLBACK_SUBJECT_ID || entry.title.toLowerCase().includes(shortSubjectName(subject).toLowerCase());
  return isKnown ? '' : subject.name;
}

const dateFormat = (options) => new Intl.DateTimeFormat('de-DE', options);
const WEEKDAY_SHORT = dateFormat({ weekday: 'short' });
const DAY_MONTH = dateFormat({ day: 'numeric', month: 'numeric' });
const DAY_LONG = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const DAY_AND_MONTH_NAME = dateFormat({ day: 'numeric', month: 'long' });
const MONTH_YEAR = dateFormat({ month: 'long', year: 'numeric' });

export const formatWeekdayShort = (iso) => WEEKDAY_SHORT.format(parseISODate(iso)).replace('.', '');
export const formatDayMonth = (iso) => DAY_MONTH.format(parseISODate(iso));
export const formatDayLong = (iso) => DAY_LONG.format(parseISODate(iso));
export const formatMonthYear = (iso) => MONTH_YEAR.format(parseISODate(iso));

/** "Do 17.12." */
export const formatDayShort = (iso) => `${formatWeekdayShort(iso)} ${formatDayMonth(iso)}`;

/** "Do 17. Dezember" */
export const formatDayMedium = (iso) => `${formatWeekdayShort(iso)} ${DAY_AND_MONTH_NAME.format(parseISODate(iso))}`;

export const countLabel = (count) => (count === 1 ? '1 Eintrag' : `${count} Einträge`);

/** Meldung nach dem Speichern: "2 Einträge – Do 17.12." (bei mehreren Tagen "und" bzw. "bis"). */
export function savedSummary(entries) {
  const count = countLabel(entries.length);
  const dates = [...new Set(entries.map((e) => e.date))].sort();
  if (dates.length === 0) return count;
  const first = formatDayShort(dates[0]);
  if (dates.length === 1) return `${count} – ${first}`;
  const joiner = dates.length === 2 ? 'und' : 'bis';
  return `${count} – ${first} ${joiner} ${formatDayShort(dates.at(-1))}`;
}

/** Zeile unter "Wiederholen": wie viele Einträge es werden. Leer ohne Wiederholung oder Datum. */
export function repeatSummary({ date, repeat, until }, abiDate) {
  if (!repeat || !isISODate(date)) return '';
  const dates = seriesDates({ date, repeat, until }, abiDate);
  if (dates.length === 0) return 'Das Ende liegt vor dem ersten Tag.';
  return dates.length === 1 ? 'Bis dahin nur dieser eine.' : `${dates.length} Einträge, der letzte am ${formatDayShort(dates.at(-1))}`;
}

/** "14.–20. Dezember 2026" bzw. "28. Dezember – 3. Januar 2027" */
export function formatWeekRange(from, to) {
  const a = parseISODate(from);
  const b = parseISODate(to);
  const monthYear = MONTH_YEAR.format(b);
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}.–${b.getDate()}. ${monthYear}`;
  const startMonth = dateFormat({ month: 'long' }).format(a);
  return `${a.getDate()}. ${startMonth} – ${b.getDate()}. ${monthYear}`;
}

/** "21.–27.12." bzw. "28.12.–3.1." */
export function formatWeekShort(from, to) {
  const a = parseISODate(from);
  const start = a.getMonth() === parseISODate(to).getMonth() ? `${a.getDate()}.` : formatDayMonth(from);
  return `${start}–${formatDayMonth(to)}`;
}

/** "45 min", "2 h", "1 h 30 min" */
export function formatDuration(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const MINUTES_PER_DAY = 24 * 60;

/** "16:00–18:00" oder nur "16:00" ohne Dauer; leer ohne Uhrzeit. */
export function formatTimeRange({ time, dur }) {
  if (!time || !dur) return time;
  return `${time}–${toTime((toMinutes(time) + dur) % MINUTES_PER_DAY)}`;
}

// ---------- Bausteine ----------

/** Zwei Fassungen eines Textes: ausführlich und kurz fürs iPhone (Umschaltung in phone.css). */
export const longShort = (long, short) => [
  el('span', { className: 'label-long', text: long }), el('span', { className: 'label-short', text: short }),
];

/** Runde Abhak-Checkbox mit 44-px-Tapfläche. @param {(entry: object, done: boolean) => void} onToggle */
export function doneCheckbox(entry, onToggle) {
  return el('label', { className: 'check', attrs: { title: entry.done ? 'Als offen markieren' : 'Abhaken' } }, [
    el('input', {
      attrs: { type: 'checkbox', checked: entry.done, 'aria-label': `${entry.title} erledigt` },
      on: { change: (event) => onToggle(entry, event.target.checked) },
    }),
    el('span', { className: 'check-mark' }, [icon('check')]),
  ]);
}

/** Markierungen hinter dem Titel: rot für wichtig/Prüfung bald, Stern für Belohnung. */
export function entryMarks(entry, today) {
  return [
    isUrgent(entry, today) ? el('span', { className: 'mark mark-urgent', attrs: { title: entry.prio ? 'Wichtig' : 'Prüfung in weniger als 7 Tagen' } }, [icon('flag', 'icon icon-sm')]) : null,
    entry.kind === 'belohnung' ? el('span', { className: 'mark mark-reward', attrs: { title: 'Belohnung' } }, [icon('star', 'icon icon-sm')]) : null,
  ];
}

/** Live-Countdown für Klausuren ("3 T · 14 Std · 35 Min"), sonst nichts. */
export const examCountdownTag = (entry, now) => (entry.kind === 'klausur' && now
  ? el('span', { className: 'countdown-tag', attrs: { title: 'Zeit bis zur Prüfung' }, text: examCountdown(entry, now) })
  : null);

/** Eintragszeile für Listen (Woche, Tag ohne Uhrzeit). */
export function entryRow(entry, { settings, today, now, onOpen, onToggle, showTime = true }) {
  const subject = subjectOf(settings, entry.subject);
  const classes = ['entry-row', entry.done && 'is-done', entry.kind === 'belohnung' && 'is-reward'].filter(Boolean);
  const meta = [
    showTime && entry.time ? el('span', { className: 'entry-time', text: formatTimeRange(entry) }) : null,
    subjectNote(entry, subject),
    !entry.time && entry.dur ? formatDuration(entry.dur) : null,
    examCountdownTag(entry, now),
  ].filter(Boolean);
  return el('li', { className: classes.join(' '), style: { '--subject': subject.color }, dataset: { key: entry.id } }, [
    doneCheckbox(entry, onToggle),
    el('button', { className: 'entry-main', attrs: { type: 'button' }, on: { click: () => onOpen(entry) } }, [
      el('span', { className: 'entry-title' }, [entry.title, ...entryMarks(entry, today)]),
      meta.length ? el('span', { className: 'entry-meta' }, meta.map((part) => (typeof part === 'string' ? el('span', { text: part }) : part))) : null,
    ]),
  ]);
}

/** Leerer Zustand mit antippbaren Beispielsätzen. */
export function emptyState(message, sentences, onPick) {
  return el('section', { className: 'empty-state' }, [
    el('p', { className: 'empty-title', text: message }),
    el('p', { className: 'empty-hint', text: 'Tipp einen Satz an, um ihn als Eintrag anzulegen:' }),
    el('ul', { className: 'examples' }, sentences.map((sentence) => el('li', {}, [
      el('button', { className: 'example', attrs: { type: 'button' }, on: { click: () => onPick(sentence) } }, [
        icon('plus', 'icon icon-sm'), `„${sentence}“`,
      ]),
    ]))),
  ]);
}
