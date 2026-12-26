// Fenster "Lernen planen": verteilt Lernblöcke auf freie Zeiten bis zur Prüfung und zeigt sie vor dem Eintragen.

import { daysBetween, isTime } from './dates.js';
import { FALLBACK_SUBJECT_ID } from './db.js';
import { openDialog } from './dialog.js';
import { field, formError, showFormError } from './forms.js';
import { studyPlan, studyTitles } from './planning.js';
import { el, formatDayShort, formatTimeRange, shortSubjectName, subjectOf } from './ui.js';

const WEEKDAYS = Object.freeze(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
const SUGGESTED_BLOCKS = 6;
const MAX_BLOCKS = 40;
const DEFAULT_MINUTES = 60;
const MIN_MINUTES = 5;
const DEFAULT_START = '15:00';

const numberInput = (name, value, limits) => el('input', { attrs: { type: 'number', name, value, inputmode: 'numeric', ...limits } });

const weekdayPicker = () => el('fieldset', { className: 'field field-wide weekday-picker' }, [
  el('legend', { className: 'field-label', text: 'An diesen Tagen' }),
  el('div', { className: 'weekday-row' }, WEEKDAYS.map((name, index) => el('label', { className: 'weekday' }, [
    el('input', { attrs: { type: 'checkbox', name: 'weekday', value: index, checked: true } }), el('span', { text: name }),
  ]))),
]);

function buildForm(suggested) {
  const topics = el('textarea', { attrs: { name: 'topics', rows: 2, placeholder: 'z. B. Redox, Säuren, Puffer' } });
  return el('div', { className: 'editor' }, [
    field('Themen, mit Komma getrennt (darf leer bleiben)', topics, { wide: true }),
    field('Lernblöcke', numberInput('blocks', suggested, { min: 1, max: MAX_BLOCKS })),
    field('Minuten je Block', numberInput('minutes', DEFAULT_MINUTES, { min: MIN_MINUTES, step: 5 })),
    field('Frühestens ab', el('input', { attrs: { type: 'time', name: 'from', value: DEFAULT_START, step: 300 } })),
    weekdayPicker(),
    el('p', { className: 'plan-note field-wide', attrs: { 'aria-live': 'polite' } }),
    el('ol', { className: 'plan-list field-wide' }),
    formError(),
  ]);
}

function readOptions(form) {
  const value = (name) => form.querySelector(`[name="${name}"]`).value;
  const number = (name, min, max) => Math.min(Math.max(Number.parseInt(value(name), 10) || 0, min), max);
  return {
    topics: value('topics').split(/[\n,;]/).map((topic) => topic.trim()).filter(Boolean),
    blocks: number('blocks', 0, MAX_BLOCKS),
    minutes: number('minutes', MIN_MINUTES, 24 * 60),
    from: isTime(value('from')) ? value('from') : DEFAULT_START,
    weekdays: [...form.querySelectorAll('[name="weekday"]:checked')].map((input) => Number(input.value)),
  };
}

function planNote(found, wanted) {
  if (found === 0) return 'So passt nichts in deine freien Zeiten. Nimm mehr Tage, kürzere Blöcke oder eine frühere Uhrzeit.';
  return found < wanted ? `Nur ${found} von ${wanted} Blöcken passen in deine freien Zeiten.` : 'So verteilt, um deine Termine herum:';
}

const planRow = (block) => el('li', { className: 'plan-row' }, [
  el('span', { className: 'plan-day', text: formatDayShort(block.date) }),
  el('span', { className: 'plan-time', text: formatTimeRange(block) }),
  el('span', { text: block.title }),
]);

/**
 * @param {{ exam: object, entries: object[], settings: object, today: string, nowMinutes: number,
 *   onSave: (blocks: object[]) => Promise<void> }} options onSave bekommt die Felder der neuen Lernblöcke.
 */
export function openStudyPlan({ exam, entries, settings, today, nowMinutes, onSave }) {
  const subject = exam.subject === FALLBACK_SUBJECT_ID ? exam.title : shortSubjectName(subjectOf(settings, exam.subject));
  const form = buildForm(Math.max(1, Math.min(SUGGESTED_BLOCKS, daysBetween(today, exam.date))));

  function currentBlocks() {
    const options = readOptions(form);
    const slots = studyPlan({ exam, entries, today, nowMinutes, dayEnd: settings.dayEnd, ...options });
    const titles = studyTitles(slots.length, subject, options.topics);
    return slots.map((slot, i) => ({ ...slot, title: titles[i], dur: options.minutes, subject: exam.subject, kind: 'lernen' }));
  }

  const save = async ({ close }) => {
    try {
      await onSave(currentBlocks());
      close('saved');
    } catch (error) {
      showFormError(form.querySelector('.form-error'), `Nicht gespeichert: ${error.message}`);
    }
  };

  const actionsFor = (count) => [
    { label: 'Abbrechen' },
    { label: count > 1 ? `Eintragen (${count})` : 'Eintragen', primary: true, disabled: count === 0, onClick: save },
  ];

  const dialog = openDialog({
    title: `Lernen für ${exam.title}`,
    body: form,
    isDirty: () => readOptions(form).topics.length > 0,
    actions: actionsFor(1),
  });

  function refresh() {
    const blocks = currentBlocks();
    form.querySelector('.plan-list').replaceChildren(...blocks.map(planRow));
    form.querySelector('.plan-note').textContent = planNote(blocks.length, readOptions(form).blocks);
    dialog.setActions(actionsFor(blocks.length));
  }
  form.addEventListener('input', refresh);
  refresh();
  return dialog.closed;
}
