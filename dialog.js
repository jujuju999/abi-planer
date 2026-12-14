// Eigene Fenster in der Seite (ein <dialog> als Host). Ersetzt alert/confirm/prompt vollständig.

import { $, el } from './ui.js';

let closeResolver = null;

/**
 * Ist schon ein Fenster offen, wird nur sein Inhalt ersetzt (kein close(): das close-Ereignis
 * käme asynchron und würde sonst das neue Fenster als geschlossen melden).
 */
function resetHost(dialog) {
  const previous = closeResolver;
  closeResolver = null;
  previous?.('replaced');
  dialog.returnValue = '';
}

function renderActions(actions, close) {
  return actions.map(({ label, primary = false, quiet = false, onClick }) => el('button', {
    className: ['btn', primary && 'btn-primary', quiet && 'btn-quiet'].filter(Boolean).join(' '),
    attrs: { type: 'button' },
    text: label,
    on: { click: () => (onClick ? onClick({ close }) : close('cancel')) },
  }));
}

/**
 * Öffnet ein Fenster.
 * @param {{ title: string, body: Node|string, actions?: {label: string, primary?: boolean, onClick?: Function}[] }} options
 * @returns {{ close: Function, setActions: Function, setNote: Function, closed: Promise<string> }}
 */
export function openDialog({ title, body, actions = [{ label: 'OK', primary: true }] }) {
  const dialog = $('#dialog');
  resetHost(dialog);
  const close = (value = 'ok') => dialog.close(value);
  const footer = $('#dialog-actions');
  const setActions = (next, note = null) => footer.replaceChildren(
    ...(note ? [el('p', { className: 'sheet-note', text: note })] : []),
    ...renderActions(next, close),
  );

  $('#dialog-title').textContent = title;
  $('#dialog-body').replaceChildren(typeof body === 'string' ? el('p', { text: body }) : body);
  setActions(actions);

  const closed = new Promise((resolve) => { closeResolver = resolve; });
  if (!dialog.open) dialog.showModal();
  $('#dialog-body').scrollTop = 0;
  return { close, setActions, closed };
}

export function showMessage(title, text) {
  return openDialog({ title, body: text }).closed;
}

/** Einmalig beim Start: Schließen-Knopf, Enter-Absenden abfangen, Promise beim Schließen auflösen. */
export function initDialogHost() {
  const dialog = $('#dialog');
  $('#dialog-close').addEventListener('click', () => dialog.close('cancel'));
  dialog.querySelector('form').addEventListener('submit', (event) => event.preventDefault());
  dialog.addEventListener('close', () => {
    const resolve = closeResolver;
    closeResolver = null;
    resolve?.(dialog.returnValue || 'cancel');
  });
}
