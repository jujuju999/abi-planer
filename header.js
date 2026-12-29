// Kopf mit Abi-Countdown, Werkzeugleiste (Weg/Tag/Woche/Monat, vor/zurück, Heute) und Tab-Leiste auf dem iPhone.

import { VIEWS, abiStatus, isoWeek, rangeFor } from './calendar.js';
import { formatDateLong } from './dates.js';
import {
  $, el, formatDayLong, formatDayMedium, formatDayShort, formatMonthYear, formatWeekRange, formatWeekShort, icon, longShort, replaceContent,
} from './ui.js';

const VIEW_LABELS = Object.freeze({ path: 'Weg', day: 'Tag', week: 'Woche', month: 'Monat' });
const STEP_LABELS = Object.freeze({
  month: ['Vorheriger Monat', 'Nächster Monat'],
  week: ['Vorherige Woche', 'Nächste Woche'],
  day: ['Vorheriger Tag', 'Nächster Tag'],
  path: ['', ''], // im Weg sind die Pfeile ausgeblendet (path.css)
});

/** Text im Kopf (mit Zusatz, der auf dem iPhone kürzer ist): Countdown zum Abi, danach von Prüfung zu Prüfung. Ohne Abi-Datum null. */
function countdownText({ settings, exams, now }) {
  const { abiDate } = settings;
  const { phase, countdown, next, left } = abiStatus({ abiDate, exams, now });
  if (phase === 'before') return [countdown, `bis zum Abi (${formatDayLong(abiDate)})`, `bis zum Abi (${formatDayShort(abiDate)})`];
  if (phase === 'today') return ['Viel Erfolg', 'Heute wird geschrieben.'];
  if (phase === 'between') return [countdown, `bis ${next.title} · noch ${left === 1 ? '1 Prüfung' : `${left} Prüfungen`}`];
  if (phase === 'done') return ['Abi geschafft', 'Keine weiteren Prüfungen eingetragen.'];
  return null;
}

export const renderDate = ({ today }) => { $('#today-label').textContent = formatDateLong(today); };

/** @param {{ settings: object, exams: object[], now: Date }} context */
export function renderCountdown(context, { onSetAbiDate }) {
  const text = countdownText(context);
  replaceContent($('#countdown'), ...(text
    ? [el('span', { className: 'countdown-value', text: text[0] }), el('small', {}, longShort(text[1], text[2] ?? text[1]))]
    : [el('button', { className: 'btn', attrs: { type: 'button' }, text: 'Abi-Datum eintragen', on: { click: onSetAbiDate } })]));
}

function periodLabel(view, cursor) {
  if (view === 'path') return `Weg ab ${formatDateLong(cursor)}`;
  if (view === 'day') return formatDateLong(cursor);
  if (view === 'month') return formatMonthYear(cursor);
  const { from, to } = rangeFor('week', cursor);
  return formatWeekRange(from, to);
}

/** Auf dem iPhone kürzer: der Tag mit kurzem Wochentag und ohne Jahr, die Woche mit Kalenderwoche statt Überschrift in der Ansicht. */
function shortPeriodLabel(view, cursor) {
  if (view === 'day' || view === 'path') return formatDayMedium(cursor);
  if (view === 'month') return formatMonthYear(cursor);
  const { from, to } = rangeFor('week', cursor);
  return `KW ${isoWeek(cursor)} · ${formatWeekShort(from, to)}`;
}

const stepButton = (label, iconName, onClick) => el('button', {
  className: 'icon-btn', attrs: { type: 'button', 'aria-label': label, title: label }, on: { click: onClick },
}, [icon(iconName)]);

const viewButton = (view, current, { className, content, onView }) => el('button', {
  className, attrs: { type: 'button', 'aria-pressed': view === current }, on: { click: () => onView(view) },
}, content);

/** @param {{ view: string, cursor: string, today: string }} state */
export function renderToolbar({ view, cursor, today }, { onView, onStep, onToday }) {
  const [previous, next] = STEP_LABELS[view];
  replaceContent(
    $('#toolbar'),
    el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Ansicht' } },
      VIEWS.map((name) => viewButton(name, view, { content: [VIEW_LABELS[name]], onView }))),
    el('div', { className: 'pager' }, [
      stepButton(previous, 'chevron-left', () => onStep(-1)),
      el('h2', { className: 'pager-label' }, longShort(periodLabel(view, cursor), shortPeriodLabel(view, cursor))),
      stepButton(next, 'chevron-right', () => onStep(1)),
    ]),
    el('button', { className: 'btn btn-today', attrs: { type: 'button', 'aria-pressed': cursor === today }, text: 'Heute', on: { click: onToday } }),
  );
}

/** iPhone: Tab-Leiste unten (ab 600 px ausgeblendet, dort gibt es die Umschalter oben). */
export function renderTabbar({ view }, { onView }) {
  replaceContent($('#tabbar'), ...VIEWS.map((name) => viewButton(name, view, {
    className: 'tab', content: [icon(`view-${name}`), el('span', { text: VIEW_LABELS[name] })], onView,
  })));
}

/** Neuen Zeitraum für Vorlesegeräte ansagen (nur wenn er sich geändert hat). */
export function announcePeriod({ view, cursor }) {
  const label = periodLabel(view, cursor);
  if ($('#announcer').textContent !== label) $('#announcer').textContent = label;
}
