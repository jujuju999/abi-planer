// Tagesansicht: Zeitleiste für Einträge mit Uhrzeit (Überschneidungen nebeneinander),
// darunter Aufgaben ohne Uhrzeit, Schnell-Buttons und Belohnungsvorschlag.

import { isUrgent, layoutTimeline, nextFreeSlot, rewardSuggested, sortByTime } from '../calendar.js';
import {
  KIND_ICONS, doneCheckbox, el, emptyState, entryMarks, entryRow, examCountdownTag, formatTimeRange, icon, subjectOf,
} from '../ui.js';

const PX_PER_MINUTE = 1.5;
const LEARN_BLOCK_MINUTES = 45;
const REWARD_MINUTES = 30;

export const DAY_EXAMPLES = Object.freeze([
  'um 16 Uhr 90 min Mathe Analysis lernen',
  '18 Uhr Gym',
  'abends Kino',
]);

const px = (minutes) => `${Math.round(minutes * PX_PER_MINUTE)}px`;
const pad2 = (n) => String(n).padStart(2, '0');

function timelineBlock(block, origin, { settings, today, now, actions }) {
  const { entry } = block;
  const subject = subjectOf(settings, entry.subject);
  const classes = ['block', entry.done && 'is-done', entry.kind === 'belohnung' && 'is-reward', isUrgent(entry, today) && 'is-urgent'];
  return el('div', {
    className: classes.filter(Boolean).join(' '),
    style: {
      '--top': px(block.start - origin), '--height': px(block.end - block.start),
      '--col': String(block.column), '--cols': String(block.columns), '--subject': subject.color,
    },
  }, [
    el('button', { className: 'block-main', attrs: { type: 'button' }, on: { click: () => actions.openEntry(entry) } }, [
      el('span', { className: 'block-icon' }, [icon(KIND_ICONS[entry.kind], 'icon icon-sm')]),
      el('span', { className: 'block-text' }, [
        el('span', { className: 'block-title' }, [entry.title, ...entryMarks(entry, today)]),
        el('span', { className: 'block-meta' }, [`${formatTimeRange(entry)} · ${subject.name}`, examCountdownTag(entry, now)]),
      ]),
    ]),
    doneCheckbox(entry, actions.toggleDone),
  ]);
}

function timeline(blocks, { cursor, today, now, settings, nowMinutes, actions }) {
  const startHour = Math.min(settings.dayStart, ...blocks.map((b) => Math.floor(b.start / 60)));
  const endHour = Math.min(24, Math.max(settings.dayEnd, ...blocks.map((b) => Math.ceil(b.end / 60))));
  const origin = startHour * 60;
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
  const showNow = cursor === today && nowMinutes >= origin && nowMinutes <= endHour * 60;
  return el('div', { className: 'timeline', style: { '--height': px((endHour - startHour) * 60) } }, [
    ...hours.map((hour) => el('div', { className: 'hour', style: { '--top': px(hour * 60 - origin) } }, [
      el('span', { className: 'hour-label', text: `${pad2(hour)}:00` }),
    ])),
    showNow ? el('div', { className: 'now-line', style: { '--top': px(nowMinutes - origin) }, attrs: { 'aria-label': 'Jetzt' } }) : null,
    ...blocks.map((block) => timelineBlock(block, origin, { settings, today, now, actions })),
  ]);
}

function quickActions(dayEntries, { cursor, today, settings, nowMinutes, actions }) {
  const slot = () => nextFreeSlot(dayEntries, {
    dayStart: settings.dayStart, dayEnd: settings.dayEnd, nowMinutes: cursor === today ? nowMinutes : null,
  });
  const addLearnBlock = () => actions.newEntry({ date: cursor, kind: 'lernen', title: 'Lernblock', dur: LEARN_BLOCK_MINUTES, time: slot() });
  const addReward = () => actions.newEntry({ date: cursor, kind: 'belohnung', title: 'Belohnung', dur: REWARD_MINUTES, time: slot() });
  return {
    buttons: el('div', { className: 'quick-actions' }, [
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: addLearnBlock } }, [icon('plus', 'icon icon-sm'), 'Lernblock']),
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: addReward } }, [icon('plus', 'icon icon-sm'), 'Belohnung']),
    ]),
    suggestion: rewardSuggested(dayEntries)
      ? el('div', { className: 'suggestion', attrs: { role: 'status' } }, [
        icon('star', 'icon suggestion-icon'),
        el('p', { text: 'Zwei Lernblöcke stehen an. Plan dir eine Belohnung ein.' }),
        el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: addReward } }, ['Belohnung einplanen']),
      ])
      : null,
  };
}

export function renderDay(context) {
  const { cursor, today, now, entries, settings, actions } = context;
  const dayEntries = entries.filter((e) => e.date === cursor);
  const blocks = layoutTimeline(dayEntries);
  const untimed = sortByTime(dayEntries.filter((e) => !e.time));
  const quick = quickActions(dayEntries, context);
  return el('div', { className: 'day' }, [
    quick.buttons,
    quick.suggestion,
    dayEntries.length === 0
      ? emptyState('Für diesen Tag ist noch nichts geplant.', DAY_EXAMPLES, actions.pickExample)
      : null,
    blocks.length ? timeline(blocks, context) : null,
    untimed.length
      ? el('section', { className: 'untimed' }, [
        el('h3', { text: 'Ohne Uhrzeit' }),
        el('ul', { className: 'entry-list' }, untimed.map((entry) => entryRow(entry, {
          settings, today, now, onOpen: actions.openEntry, onToggle: actions.toggleDone, showTime: false,
        }))),
      ])
      : null,
  ]);
}
