// Eigene Fenster in der Seite (ein <dialog> als Host). Ersetzt alert/confirm/prompt vollständig.

import { $, el, rememberFocus } from './ui.js';

const DISCARD_NOTE = 'Deine Änderungen sind noch nicht gespeichert.';
const TEXT_INPUT = 'input:not([type=checkbox])';

let active = null; // Steuerung des offenen Fensters; ein ersetztes oder geschlossenes darf nichts mehr ändern
let resolveClosed = null;
let requestClose = null;
let restoreFocus = null;

/**
 * Ist schon ein Fenster offen, wird nur sein Inhalt ersetzt (kein close(): das close-Ereignis
 * käme asynchron und würde sonst das neue Fenster als geschlossen melden).
 */
function resetHost(dialog) {
  const previous = resolveClosed;
  resolveClosed = null;
  previous?.('replaced');
  dialog.returnValue = '';
}

const actionButton = ({ label, primary = false, quiet = false, disabled = false }, onPress) => el('button', {
  className: ['btn', primary && 'btn-primary', quiet && 'btn-quiet'].filter(Boolean).join(' '),
  attrs: { type: 'button', disabled },
  text: label,
  on: { click: onPress },
});

/** Steuerung eines Fensters: schließen, abbrechen (mit Rückfrage bei ungespeicherten Eingaben), Knöpfe austauschen. */
function createControls({ dialog, footer, isDirty }) {
  let busy = false;
  let currentActions = [];

  /** Solange eine Aktion noch speichert, zählt kein weiterer Tipp; sonst gäbe es Einträge doppelt. */
  async function run(onClick) {
    if (busy) return;
    busy = true;
    try {
      await onClick(controls);
    } finally {
      busy = false;
    }
  }

  const close = (value = 'ok') => {
    if (active === controls) dialog.close(value);
  };

  /** Mit `note` nur vorübergehend, als Rückfrage. */
  function setActions(next, note = null) {
    if (active !== controls) return;
    if (!note) currentActions = next;
    const hadFocus = footer.contains(document.activeElement);
    footer.replaceChildren(
      ...(note ? [el('p', { className: 'sheet-note', attrs: { role: 'alert' }, text: note })] : []),
      ...next.map((action) => actionButton(action, () => (action.onClick ? run(action.onClick) : cancel()))),
    );
    if (hadFocus) footer.querySelector('.btn-primary')?.focus();
  }

  function cancel() {
    if (busy) return;
    if (!isDirty()) return close('cancel');
    setActions([
      { label: 'Verwerfen', onClick: () => close('cancel') },
      { label: 'Weiter bearbeiten', primary: true, onClick: () => setActions(currentActions) },
    ], DISCARD_NOTE);
  }

  const controls = { close, cancel, setActions };
  return controls;
}

/**
 * Öffnet ein Fenster. Aktionen ohne onClick brechen ab, genau wie Escape und das X.
 * Enter in einem Eingabefeld oder gleich nach dem Öffnen drückt die Hauptaktion (primary).
 * @param {{ title: string, body: Node|string, isDirty?: () => boolean,
 *   actions?: {label: string, primary?: boolean, quiet?: boolean, disabled?: boolean, onClick?: Function}[] }} options
 * isDirty: Gibt es ungespeicherte Eingaben? Dann fragt das Fenster vor dem Abbrechen nach.
 * @returns {{ close: Function, cancel: Function, setActions: Function, closed: Promise<string> }}
 */
export function openDialog({ title, body, isDirty = () => false, actions = [{ label: 'OK', primary: true }] }) {
  const dialog = $('#dialog');
  const footer = $('#dialog-actions');
  resetHost(dialog);
  const controls = createControls({ dialog, footer, isDirty });
  active = controls;
  requestClose = controls.cancel;

  $('#dialog-title').textContent = title;
  $('#dialog-body').replaceChildren(typeof body === 'string' ? el('p', { text: body }) : body);
  controls.setActions(actions);

  const closed = new Promise((resolve) => { resolveClosed = resolve; });
  if (!dialog.open) {
    restoreFocus = rememberFocus();
    dialog.showModal();
    if (!dialog.querySelector('[autofocus]')) $('#dialog-title').focus(); // sonst läge er auf dem X
  } else if (!dialog.contains(document.activeElement)) {
    footer.querySelector('.btn-primary')?.focus(); // das Element mit dem Fokus ist mit dem alten Inhalt verschwunden
  }
  $('#dialog-body').scrollTop = 0;
  return { ...controls, closed };
}

export function showMessage(title, text) {
  return openDialog({ title, body: text }).closed;
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    requestClose?.();
  }
  if (event.key === 'Enter' && !event.isComposing && event.target.matches(`${TEXT_INPUT}, #dialog-title`)) {
    event.preventDefault();
    $('#dialog-actions').querySelector('.btn-primary')?.click();
  }
}

/** Die Bildschirmtastatur verdeckt sonst die Knöpfe: Das Fenster richtet sich nach dem sichtbaren Bereich (forms.css). */
function followKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const update = () => {
    document.documentElement.style.setProperty('--visible-height', `${Math.round(viewport.height)}px`);
    document.documentElement.style.setProperty('--visible-top', `${Math.round(viewport.offsetTop)}px`);
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
}

/** Einmalig beim Start: X, Escape, Tipp daneben und Enter behandeln, Promise beim Schließen auflösen. */
export function initDialogHost() {
  const dialog = $('#dialog');
  let pressedOutside = false;
  $('#dialog-close').addEventListener('click', () => requestClose?.());
  dialog.addEventListener('keydown', onKeydown);
  dialog.addEventListener('cancel', (event) => {
    if (event.target !== dialog) return; // z. B. abgebrochene Dateiauswahl
    event.preventDefault();
    requestClose?.();
  });
  dialog.addEventListener('pointerdown', (event) => { pressedOutside = event.target === dialog; });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOutside) requestClose?.();
  });
  dialog.querySelector('form').addEventListener('submit', (event) => event.preventDefault());
  dialog.addEventListener('close', () => {
    if (dialog.open) return; // gleich nach dem Schließen ging schon das nächste Fenster auf
    const resolve = resolveClosed;
    active = null;
    resolveClosed = null;
    requestClose = null;
    restoreFocus?.();
    resolve?.(dialog.returnValue || 'cancel');
  });
  followKeyboard();
}
