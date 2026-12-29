// Weg: die Einträge ab heute als Stationen an einer geschwungenen Straße, je Tag ein Abschnitt mit Banner und Pokal.

import { isUrgent, splitExams } from '../calendar.js';
import { daysBetween } from '../dates.js';
import { FALLBACK_SUBJECT_ID } from '../db.js';
import { bannerSubjects, currentStation, curvePath, layoutPath, minutesLeft, stationIcon, stationSize, stationState } from '../path.js';
import { studyProgress } from '../planning.js';
import { KIND_ICONS, el, emptyState, formatDayLong, formatDuration, icon, shortSubjectName, subjectNote, subjectOf } from '../ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const EXAMPLES = Object.freeze(['Morgen um 8 Uhr Listening üben']);
const PULSE_MS = 2400; // wie in path.css

let justToggled = null; // id des eben abgehakten Eintrags: Nur er hüpft, und nur beim nächsten Zeichnen

/** Der eben abgehakte Eintrag, genau einmal. */
function takeJustDone(entries) {
  const entry = entries.find(({ id, done }) => id === justToggled && done);
  if (entry) justToggled = null;
  return entry?.id ?? null;
}

function toggle(entry, { actions }) {
  justToggled = entry.done ? null : entry.id;
  actions.toggleDone(entry, !entry.done);
}

const classes = (...names) => names.filter(Boolean).join(' ');
/** "Sonstiges" hat keine Farbe, die leuchten könnte. */
const toneOf = (subjectId) => (subjectId === FALLBACK_SUBJECT_ID ? 'is-neutral' : '');
const place = ({ x, y }) => ({ '--x': `${x}%`, '--y': `${y}px` });

// ---------- Straße, Banner, Pokal ----------

function svgNode(tag, attrs, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
  node.append(...children);
  return node;
}

/** Ausschnitt der Straße für einen Tag. Die Kurve geht durch alle Punkte des Wegs, damit sie ohne Lücke weiterläuft. */
function road(points, height) {
  const d = curvePath(points);
  return svgNode('svg', { class: 'road', viewBox: `0 0 100 ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    ['road-edge', 'road-fill'].map((name) => svgNode('path', { class: name, d })));
}

/** Zwei Zeilen im Banner: "Heute", "Mittwoch, 30. Dezember" bzw. ab übermorgen "Freitag", "1. Januar". */
function dayLabels(date, today) {
  const days = daysBetween(today, date);
  if (days <= 1) return [days === 0 ? 'Heute' : 'Morgen', formatDayLong(date)];
  return formatDayLong(date).split(', ');
}

function dayBanner({ date, done, total }, subjectId, { today, settings, isFresh }) {
  const [name, note] = dayLabels(date, today);
  return el('header', { className: classes('day-banner', toneOf(subjectId)), style: { '--subject': subjectOf(settings, subjectId).color } }, [
    el('h2', { className: 'day-banner-text' }, [el('strong', { text: name }), el('small', { text: note })]),
    el('span', {
      className: classes('day-ring', isFresh && 'is-fresh'),
      attrs: { role: 'img', 'aria-label': `${done} von ${total} erledigt` },
      style: { '--filled': String(done / total), '--filled-before': String((done - 1) / total) },
      text: `${done}/${total}`,
    }),
  ]);
}

const trophy = ({ trophy: point, done, total }, isFresh) => el('div', {
  className: classes('trophy', done === total && 'is-won', done === total && isFresh && 'is-fresh'),
  style: place(point),
}, [icon('trophy')]);

// ---------- Station ----------

function nowLabel(entry, context) {
  const left = minutesLeft(entry, context);
  if (left === null) return 'Als Nächstes';
  return left > 0 ? `Jetzt, noch ${formatDuration(left)}` : 'Jetzt';
}

function stationText(entry, state, context) {
  const subject = subjectOf(context.settings, entry.subject);
  const meta = [subjectNote(entry, subject) && shortSubjectName(subject), formatDuration(entry.dur)].filter(Boolean).join(' · ');
  return el('button', { className: 'station-text', attrs: { type: 'button' }, on: { click: () => context.actions.openEntry(entry) } }, [
    state === 'now' ? el('span', { className: 'now-label', text: nowLabel(entry, context) }) : null,
    el('span', { className: 'station-time' }, [
      entry.time || 'ohne Uhrzeit',
      isUrgent(entry, context.today) ? el('span', { className: 'mark mark-urgent', attrs: { title: 'Wichtig' } }, [icon('flag', 'icon icon-sm')]) : null,
    ]),
    el('span', { className: 'station-title', text: entry.title }),
    meta ? el('span', { className: 'station-meta', text: meta }) : null,
  ]);
}

function station({ entry, x, y }, context) {
  const state = stationState(entry, context);
  const side = x < 50 ? 'has-text-right' : 'has-text-left';
  const tone = entry.kind === 'belohnung' ? 'is-reward' : toneOf(entry.subject);
  return el('li', {
    className: classes('station', `is-${state}`, `is-${stationSize(entry)}`, side, tone, entry.id === context.justDone && 'is-fresh'),
    style: { ...place({ x, y }), '--subject': subjectOf(context.settings, entry.subject).color },
    dataset: { key: entry.id },
  }, [
    el('button', {
      className: 'coin',
      attrs: { type: 'button', 'aria-pressed': entry.done, 'aria-label': `${entry.title} erledigt` },
      on: { click: () => toggle(entry, context) },
    }, [icon(entry.done ? 'check' : stationIcon(entry) ?? KIND_ICONS[entry.kind])]),
    stationText(entry, state, context),
  ]);
}

// ---------- Ende des Wegs ----------

function daysLabel(days) {
  if (days === 0) return 'heute';
  return days === 1 ? 'morgen' : `in ${days} Tagen`;
}

/** Ring mit dem Lernfortschritt zur nächsten Prüfung; ohne eingetragene Prüfung nichts. */
function examRing({ exams, allEntries, today, now, settings }) {
  const [exam] = splitExams(exams, now).upcoming;
  if (!exam) return null;
  const { done, total } = studyProgress(exam, allEntries);
  const share = total > 0 ? done / total : 0;
  const text = total > 0 ? `${done} von ${total} Lernblöcken` : 'noch keine Lernblöcke';
  return el('section', { className: classes('path-end', toneOf(exam.subject)), style: { '--subject': subjectOf(settings, exam.subject).color, '--filled': String(share) } }, [
    el('div', { className: 'ring' }, [el('strong', { text: `${Math.round(share * 100)} %` }), el('small', { text })]),
    el('p', { className: 'path-end-title', text: `${exam.title} ${daysLabel(daysBetween(today, exam.date))}` }),
  ]);
}

// ---------- Ansicht ----------

function pathDay(day, i, { points, offsets, subjects, ...context }) {
  const isFresh = day.stations.some(({ entry }) => entry.id === context.justDone);
  return el('section', { className: 'path-day', style: { '--height': `${day.height}px` }, dataset: { date: day.date } }, [
    road(points.map(({ x, y }) => ({ x, y: y - offsets[i] })), day.height),
    dayBanner(day, subjects[i], { ...context, isFresh }),
    el('ol', { className: 'stations' }, day.stations.map((point) => station(point, context))),
    trophy(day, isFresh),
  ]);
}

/** @param {object} context wie für die anderen Ansichten; `entries` reicht von heute bis in sechs Tagen */
export function renderPath(context) {
  const { entries, actions } = context;
  if (entries.length === 0) {
    return el('div', { className: 'path' }, [emptyState('Dein Weg ist noch leer.', EXAMPLES, actions.pickExample), examRing(context)]);
  }
  const days = layoutPath(entries);
  const offsets = days.map((_, i) => days.slice(0, i).reduce((sum, { height }) => sum + height, 0));
  const parts = {
    ...context,
    current: currentStation(entries, context),
    justDone: takeJustDone(entries),
    subjects: bannerSubjects(days),
    offsets,
    points: days.flatMap((day, i) => [...day.stations, day.trophy].map(({ x, y }) => ({ x, y: y + offsets[i] }))),
  };
  // Das Pulsieren läuft beim minütlichen Neuzeichnen an derselben Stelle weiter.
  return el('div', { className: 'path', style: { '--phase': `${-Math.round(performance.now() % PULSE_MS)}ms` } }, [
    ...days.map((day, i) => pathDay(day, i, parts)),
    examRing(context),
  ]);
}
