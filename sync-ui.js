// Einstellungen, Bereich "Abgleich": auf diesem Gerät starten, mit dem Code verbinden, Stand zeigen, beenden.

import { toISODate } from './dates.js';
import { showMessage } from './dialog.js';
import { field, formError, showFormError } from './forms.js';
import { formatCode } from './sync-crypto.js';
import { el, formatDayShort, icon } from './ui.js';

const WIDGET_HINT = 'Titel und Zeiten der nächsten zwei Wochen liegen unverschlüsselt in deiner Datenbank, damit das Widget auf dem iPhone sie zeigen kann.';
const OFF_HINT = 'Im Moment liegt alles nur auf diesem Gerät. Mit dem Abgleich zeigen Mac, iPhone und iPad immer dasselbe, und das Widget kennt deine Aufgaben. Deine Einträge werden verschlüsselt, bevor sie das Gerät verlassen.';
const CODE_HINT = 'Gib diesen Code auf dem anderen Gerät an derselben Stelle ein. Wer ihn hat, kann deinen Planer lesen und ändern.';
const JOINED_TEXT = 'Dieses Gerät zeigt jetzt dasselbe wie das andere. Änderungen gleichen sich von selbst ab.';
const JOINED_LATER_TEXT = 'Der erste Abgleich hat noch nicht geklappt. Er wird von selbst nachgeholt. Den Stand siehst du in den Einstellungen unter „Abgleich“.';
const LEAVE_HINT = 'Deine Einträge bleiben auf diesem Gerät. „Überall beenden“ löscht auch die Kopie in der Datenbank.';

const timeLabel = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const isToday = (ms) => toISODate(new Date(ms)) === toISODate(new Date());

function statusText({ state, message, at }) {
  if (state === 'error' || state === 'offline') return message;
  if (at === 0) return 'Wird abgeglichen …';
  return `Zuletzt abgeglichen: ${isToday(at) ? 'heute' : formatDayShort(toISODate(new Date(at)))}, ${timeLabel(at)} Uhr`;
}

const button = (text, onClick, { name = null, className = 'btn' } = {}) =>
  el('button', { className, attrs: { type: 'button' }, on: { click: onClick } }, [name && icon(name, 'icon icon-sm'), text]);

function offContent({ onCreate, onJoin }) {
  const input = el('input', {
    className: 'sync-input',
    attrs: { type: 'text', name: 'syncCode', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX-…' },
    on: {
      keydown: (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation(); // sonst drückt Enter "Speichern"
        onJoin(input.value);
      },
    },
  });
  return [
    el('p', { className: 'field-hint', text: `${OFF_HINT} Eine Ausnahme: ${WIDGET_HINT}` }),
    el('div', { className: 'data-actions' }, [button('Auf diesem Gerät starten', onCreate, { name: 'sync' })]),
    field('Läuft er schon auf einem anderen Gerät? Dann hier dessen Code:', input),
    el('div', { className: 'data-actions' }, [button('Verbinden', () => onJoin(input.value))]),
  ];
}

function onContent(code, { onCopy, onNow, onLeave }) {
  return [
    el('p', { className: 'field-hint sync-status', attrs: { role: 'status' } }),
    el('p', { className: 'sync-code', text: formatCode(code) }),
    el('p', { className: 'field-hint', text: CODE_HINT }),
    el('div', { className: 'data-actions' }, [
      button('Code kopieren', onCopy), button('Jetzt abgleichen', onNow, { name: 'sync' }), button('Beenden', onLeave),
    ]),
    el('p', { className: 'field-hint', text: WIDGET_HINT }),
  ];
}

const leaveContent = ({ onCancel, onEnd }) => [
  el('p', { className: 'field-hint', text: LEAVE_HINT }),
  el('div', { className: 'data-actions' }, [
    button('Doch nicht', onCancel), button('Nur hier beenden', () => onEnd(false)), button('Überall beenden', () => onEnd(true)),
  ]),
];

async function copyCode(code, target) {
  try {
    await navigator.clipboard.writeText(formatCode(code));
    target.textContent = 'Kopiert';
  } catch {
    target.textContent = 'Bitte von Hand markieren';
  }
}

/**
 * @param {object} sync aus sync.js
 * @returns {{ node: Element, ready: Promise<void>, stop: () => void }} ready: Der Inhalt ist da. stop beim Schließen des Fensters aufrufen
 */
export function syncSection(sync) {
  const content = el('div', { className: 'sync-content' });
  const error = formError();
  const node = el('div', { className: 'field field-wide settings-section' }, [el('span', { className: 'field-label', text: 'Abgleich' }), content, error]);

  /** Führt etwas aus, solange sind die Knöpfe gesperrt; geht es schief, steht der Grund darunter. */
  async function attempt(work) {
    const controls = [...content.querySelectorAll('button, input')];
    error.hidden = true;
    controls.forEach((control) => { control.disabled = true; });
    try {
      await work();
    } catch (reason) {
      showFormError(error, reason.message);
    } finally {
      controls.forEach((control) => { control.disabled = false; });
    }
  }

  let status = null;
  function showStatus() {
    const line = content.querySelector('.sync-status');
    if (line) line.textContent = statusText(status);
  }
  const stop = sync.subscribe((next) => {
    if (next.state === 'busy' && status) return; // meist zu kurz zum Lesen
    status = next;
    showStatus();
  });

  const show = (nodes) => content.replaceChildren(...nodes);
  const askLeave = () => show(leaveContent({
    onCancel: draw,
    onEnd: (isEverywhere) => attempt(async () => { await sync.leave({ isEverywhere }); await draw(); }),
  }));

  async function join(text) {
    const isComplete = await sync.join(text);
    // Schließt das Fenster: Es zeigt noch die alten Einstellungen dieses Geräts.
    showMessage('Verbunden', isComplete ? JOINED_TEXT : JOINED_LATER_TEXT);
  }

  async function draw() {
    const code = await sync.getCode();
    show(code ? onContent(code, {
      onCopy: (event) => copyCode(code, event.currentTarget),
      onNow: () => attempt(() => sync.now().catch(() => undefined)), // der Grund steht im Stand darüber
      onLeave: askLeave,
    }) : offContent({
      onCreate: () => attempt(async () => { await sync.createSpace(); await draw(); }),
      onJoin: (text) => attempt(() => join(text)),
    }));
    showStatus();
  }
  return { node, ready: draw(), stop };
}
