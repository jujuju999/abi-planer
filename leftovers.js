// Fenster "Offen geblieben": Liegengebliebenes der letzten Tage abhaken oder auf heute holen.

import { openDialog } from './dialog.js';
import { doneCheckbox, el, formatDayShort, formatDuration, replaceContent, subjectNote, subjectOf } from './ui.js';

const isOpen = (entry, today) => !entry.done && entry.date < today;

function leftoverRow(entry, { settings, today, onToggle, onMove }) {
  const subject = subjectOf(settings, entry.subject);
  const day = entry.date === today ? ['Heute', entry.time].filter(Boolean).join(' ') : formatDayShort(entry.date);
  const meta = [day, subjectNote(entry, subject), formatDuration(entry.dur)].filter(Boolean).join(' · ');
  return el('li', {
    className: entry.done ? 'entry-row is-done' : 'entry-row', style: { '--subject': subject.color }, dataset: { key: entry.id },
  }, [
    doneCheckbox(entry, onToggle),
    el('div', { className: 'entry-main' }, [
      el('span', { className: 'entry-title', text: entry.title }), el('span', { className: 'entry-meta', text: meta }),
    ]),
    isOpen(entry, today)
      ? el('button', { className: 'btn leftover-move', attrs: { type: 'button', 'aria-label': `${entry.title} auf heute verschieben` }, text: 'Heute', on: { click: () => onMove([entry]) } })
      : null,
  ]);
}

/**
 * Die Liste bleibt stehen, solange das Fenster offen ist; so lässt sich ein versehentliches Häkchen gleich zurücknehmen.
 * @param {{ tasks: object[], findEntry: (id: string) => object|undefined, settings: object, today: string,
 *   onToggle: (entry: object, done: boolean) => Promise<void>, onMove: (entries: object[]) => Promise<void>, onMoveAll: (entries: object[]) => Promise<void> }} options
 */
export function openLeftovers({ tasks, findEntry, settings, today, onToggle, onMove, onMoveAll }) {
  const list = el('ul', { className: 'entry-list leftovers' });
  const then = (work) => async (...args) => {
    await work(...args);
    refresh();
  };
  const row = (entry) => leftoverRow(entry, { settings, today, onToggle: then(onToggle), onMove: then(onMove) });

  const actionsFor = (open) => (open.length === 0 ? [{ label: 'Fertig', primary: true }] : [
    { label: 'Schließen' },
    {
      label: open.length === 1 ? 'Auf heute' : `Alle auf heute (${open.length})`,
      primary: true,
      onClick: async ({ close }) => {
        close('moved');
        await onMoveAll(open);
      },
    },
  ]);

  const dialog = openDialog({
    title: 'Offen geblieben',
    body: el('div', {}, [el('p', { className: 'muted', text: 'Hak ab, was erledigt ist, oder hol es auf heute.' }), list]),
    actions: [],
  });

  function refresh() {
    const current = tasks.map(({ id }) => findEntry(id)).filter(Boolean);
    replaceContent(list, ...current.map(row));
    dialog.setActions(actionsFor(current.filter((entry) => isOpen(entry, today))));
  }
  refresh();
  return dialog.closed;
}
