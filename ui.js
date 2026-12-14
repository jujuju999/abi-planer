// Gemeinsame DOM-Bausteine. Texte immer als Textknoten (nie innerHTML), damit Notizen kein HTML einschleusen.

import { examCountdown, isUrgent } from './calendar.js';
import { parseISODate } from './parser.js';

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

/**
 * Inhalt ersetzen und die waagrechte Scrollposition von Elementen mit gleichem data-keep-scroll behalten
 * (z. B. Wochenspalten auf dem iPhone), damit das minütliche Neuzeichnen nicht zurückspringt.
 */
export function replaceKeepingScroll(container, ...nodes) {
  const positions = [...container.querySelectorAll('[data-keep-scroll]')].map((n) => [n.dataset.keepScroll, n.scrollLeft]);
  container.replaceChildren(...nodes);
  positions.forEach(([key, left]) => {
    const node = [...container.querySelectorAll('[data-keep-scroll]')].find((n) => n.dataset.keepScroll === key);
    if (node) node.scrollLeft = left;
  });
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

const FALLBACK_SUBJECT = Object.freeze({ id: 'sonstiges', name: 'Sonstiges', color: '#8C8C8C' });

export const subjectOf = (settings, id) =>
  settings.subjects.find((s) => s.id === id) ?? { ...FALLBACK_SUBJECT, id, name: id };

const dateFormat = (options) => new Intl.DateTimeFormat('de-DE', options);
const WEEKDAY_SHORT = dateFormat({ weekday: 'short' });
const DAY_MONTH = dateFormat({ day: 'numeric', month: 'numeric' });
const DAY_LONG = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const MONTH_YEAR = dateFormat({ month: 'long', year: 'numeric' });

export const formatWeekdayShort = (iso) => WEEKDAY_SHORT.format(parseISODate(iso)).replace('.', '');
export const formatDayMonth = (iso) => DAY_MONTH.format(parseISODate(iso));
export const formatDayLong = (iso) => DAY_LONG.format(parseISODate(iso));
export const formatMonthYear = (iso) => MONTH_YEAR.format(parseISODate(iso));

const weekdayAndDay = (iso) => `${formatWeekdayShort(iso)} ${formatDayMonth(iso)}`;

/** Meldung nach dem Speichern: "2 Einträge – Do 17.12." (bei mehreren Tagen "und" bzw. "bis"). */
export function savedSummary(entries) {
  const count = entries.length === 1 ? '1 Eintrag' : `${entries.length} Einträge`;
  const dates = [...new Set(entries.map((e) => e.date))].sort();
  if (dates.length === 0) return count;
  const first = weekdayAndDay(dates[0]);
  if (dates.length === 1) return `${count} – ${first}`;
  const joiner = dates.length === 2 ? 'und' : 'bis';
  return `${count} – ${first} ${joiner} ${weekdayAndDay(dates.at(-1))}`;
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

/** "45 min", "2 h", "1 h 30 min" */
export function formatDuration(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const pad2 = (n) => String(n).padStart(2, '0');

/** "16:00–18:00" oder nur "16:00" ohne Dauer; leer ohne Uhrzeit. */
export function formatTimeRange(entry) {
  if (!entry.time) return '';
  if (!entry.dur) return entry.time;
  const total = Number(entry.time.slice(0, 2)) * 60 + Number(entry.time.slice(3)) + entry.dur;
  return `${entry.time}–${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
}

// ---------- Bausteine ----------

/** Runde Abhak-Checkbox mit 44-px-Tapfläche. */
export function doneCheckbox(entry, onToggle) {
  return el('label', { className: 'check', attrs: { title: entry.done ? 'Als offen markieren' : 'Abhaken' } }, [
    el('input', {
      attrs: { type: 'checkbox', checked: entry.done, 'aria-label': `${entry.title} erledigt` },
      on: { change: () => onToggle(entry) },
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
  return el('li', { className: classes.join(' '), style: { '--subject': subject.color } }, [
    doneCheckbox(entry, onToggle),
    el('button', { className: 'entry-main', attrs: { type: 'button' }, on: { click: () => onOpen(entry) } }, [
      el('span', { className: 'entry-title' }, [entry.title, ...entryMarks(entry, today)]),
      el('span', { className: 'entry-meta' }, [
        showTime && entry.time ? el('span', { className: 'entry-time', text: formatTimeRange(entry) }) : null,
        el('span', { text: subject.name }),
        !entry.time && entry.dur ? el('span', { text: formatDuration(entry.dur) }) : null,
        examCountdownTag(entry, now),
      ]),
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
