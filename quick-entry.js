// Schnelleingabe oben: Freitext (getippt oder gesprochen) → Live-Vorschau als bearbeitbare Karten → speichern.

import { EMPTY_DRAFT, currentCards, editCard, nextDraft, removeCard } from './cards.js';
import { isISODate } from './dates.js';
import { KINDS } from './db.js';
import { field, formError, repeatFields, select, showFormError, subjectSelect, toggle } from './forms.js';
import { parseEntries } from './parser.js';
import { createEntries, seriesDates } from './planning.js';
import { KEYBOARD_MIC_HINT, canListen, createDictation } from './speech.js';
import { KIND_LABELS, el, icon, replaceContent, subjectOf } from './ui.js';

const PARSE_DELAY_MS = 120;
const PLACEHOLDER = 'Sag oder tipp, was ansteht …';
const DEFAULT_HINT = canListen ? '' : KEYBOARD_MIC_HINT;

/** Wert eines Feldes auf der Karte im Format des Datenmodells. */
function readField(input) {
  if (input.type === 'checkbox') return input.checked;
  if (input.type === 'number') return Number.parseInt(input.value, 10) || 0;
  return input.value;
}

function cardView(card, settings, { onEdit, onRemove }) {
  const repeat = repeatFields(card, settings.abiDate);
  const node = el('li', {
    className: card.kind === 'belohnung' ? 'quick-card is-reward' : 'quick-card',
    style: { '--subject': subjectOf(settings, card.subject).color },
    attrs: { 'aria-label': `Vorschau: ${card.title}` },
  }, [
    field('Titel', el('input', { attrs: { type: 'text', name: 'title', value: card.title, autocomplete: 'off', enterkeyhint: 'done' } }), { wide: true }),
    field('Datum', el('input', { attrs: { type: 'date', name: 'date', value: card.date } })),
    field('Uhrzeit', el('input', { attrs: { type: 'time', name: 'time', value: card.time, step: 300 } })),
    field('Dauer in Minuten', el('input', { attrs: { type: 'number', name: 'dur', value: card.dur, min: 0, step: 5, inputmode: 'numeric' } })),
    field('Fach', subjectSelect(settings, card.subject)),
    field('Art', select('kind', KINDS.map((kind) => [kind, KIND_LABELS[kind]]), card.kind)),
    ...repeat.nodes,
    el('div', { className: 'quick-card-foot' }, [
      toggle('Wichtig', 'prio', card.prio),
      el('button', {
        className: 'btn btn-quiet', attrs: { type: 'button', 'aria-label': `„${card.title}“ entfernen` },
        on: { click: () => onRemove(card.index) },
      }, [icon('close', 'icon icon-sm'), 'Entfernen']),
    ]),
  ]);
  const refreshRepeat = () => repeat.refresh(node.querySelector('[name="date"]').value);
  node.addEventListener('input', ({ target }) => {
    if (target.name === 'subject') node.style.setProperty('--subject', subjectOf(settings, target.value).color);
    if (target.name === 'kind') node.classList.toggle('is-reward', target.value === 'belohnung');
    refreshRepeat();
    onEdit(card.index, { [target.name]: readField(target) });
  });
  refreshRepeat();
  return node;
}

/** Karten in Einträge umwandeln (Wiederholungen in einzelne); bei mehreren Karten nennt die Fehlermeldung die Karte. */
function toEntries(cards, abiDate) {
  const now = Date.now();
  return cards.flatMap((card, i) => {
    try {
      return createEntries({ ...card, title: card.title.trim() }, { abiDate, now });
    } catch (error) {
      throw new Error(cards.length > 1 ? `Karte ${i + 1}: ${error.message}` : error.message);
    }
  });
}

/** Wie viele Einträge aus den Karten werden. */
const countEntries = (cards, abiDate) => cards.reduce((sum, card) => sum + (isISODate(card.date) ? seriesDates(card, abiDate).length : 1), 0);

/** Feld wächst mit dem Text (bis die CSS-Höchsthöhe greift). */
function autoGrow(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

function buildParts() {
  const textarea = el('textarea', {
    className: 'quick-input',
    attrs: { rows: 1, placeholder: PLACEHOLDER, 'aria-label': 'Was steht an?', enterkeyhint: 'done', autocomplete: 'off', autocapitalize: 'sentences', spellcheck: 'true' },
  });
  const micButton = canListen
    ? el('button', { className: 'icon-btn quick-mic', attrs: { type: 'button', 'aria-label': 'Sprechen', title: 'Sprechen', 'aria-pressed': false } }, [icon('mic')])
    : null;
  const hint = el('p', { className: 'quick-hint', attrs: { 'aria-live': 'polite' }, text: DEFAULT_HINT });
  const list = el('ul', { className: 'quick-cards' });
  const errorBox = formError();
  const submit = el('button', { className: 'btn btn-primary', attrs: { type: 'button' }, text: 'Eintragen' });
  const footer = el('div', { className: 'quick-footer', attrs: { hidden: true } }, [errorBox, submit]);
  return { textarea, micButton, hint, list, errorBox, submit, footer };
}

/**
 * Vorschau unter dem Eingabefeld: hält den Entwurf, zeichnet die Karten und macht Einträge daraus.
 * @param {{ list: HTMLElement, footer: HTMLElement, submit: HTMLElement, errorBox: HTMLElement }} parts
 * @param {{ getSettings: () => object|null, onRemoved: () => void }} options
 */
function createPreview({ list, footer, submit, errorBox }, { getSettings, onRemoved }) {
  let draft = EMPTY_DRAFT;

  function refreshSubmit() {
    const count = countEntries(currentCards(draft), getSettings()?.abiDate);
    submit.textContent = count > 1 ? `Eintragen (${count})` : 'Eintragen';
    errorBox.hidden = true;
  }

  function onEdit(index, changes) {
    draft = editCard(draft, index, changes);
    refreshSubmit();
  }

  function onRemove(index) {
    draft = removeCard(draft, index);
    renderCards();
    onRemoved();
  }

  function renderCards() {
    const settings = getSettings();
    const cards = settings ? currentCards(draft) : [];
    replaceContent(list, ...cards.map((card) => cardView(card, settings, { onEdit, onRemove })));
    footer.hidden = cards.length === 0;
    refreshSubmit();
  }

  return {
    isEmpty: () => currentCards(draft).length === 0,
    isCurrent: (text) => draft.text === text,
    toEntries: () => toEntries(currentCards(draft), getSettings().abiDate),
    /** Text neu auswerten; Änderungen an den Karten bleiben bei ihrem Textteil. */
    show(text) {
      const settings = getSettings();
      draft = nextDraft(draft, text, settings ? parseEntries(text, new Date(), { subjects: settings.subjects }) : []);
      renderCards();
    },
  };
}

/** Eingabefeld: wächst mit dem Text und meldet ihn nach einer kurzen Tipp-Pause. */
function connectField(textarea, onText) {
  let timer = 0;

  function parse() {
    clearTimeout(timer);
    onText(textarea.value);
  }

  textarea.addEventListener('input', () => {
    autoGrow(textarea);
    clearTimeout(timer);
    timer = setTimeout(parse, PARSE_DELAY_MS);
  });
  return {
    parse,
    setText(text) {
      textarea.value = text;
      autoGrow(textarea);
      parse();
    },
  };
}

/** Mikrofon: hängt Gesprochenes an den vorhandenen Text und zeigt am Knopf, ob es zuhört. */
function connectMicrophone({ micButton, textarea, hint }, setText) {
  let before = '';
  const dictation = createDictation({
    onText: (spoken) => setText([before, spoken].filter(Boolean).join(' ')),
    onListening: (listening) => {
      micButton.setAttribute('aria-pressed', String(listening));
      micButton.setAttribute('aria-label', listening ? 'Zuhören beenden' : 'Sprechen');
      if (listening) before = textarea.value.trim();
    },
    onHint: (text) => { hint.textContent = text || DEFAULT_HINT; },
  });
  micButton?.addEventListener('click', dictation.toggle);
  return dictation;
}

/** Enter in einem Textfeld speichert (Umschalt+Enter: neue Zeile), Escape leert das große Feld; ist es leer, verlässt es das Feld. */
function bindKeys(root, textarea, { onSave, onClear }) {
  root.addEventListener('keydown', (event) => {
    const isField = event.target === textarea || event.target.matches('input:not([type=checkbox])');
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && isField) {
      event.preventDefault();
      onSave();
    }
    if (event.key !== 'Escape' || event.target !== textarea) return;
    if (textarea.value === '') textarea.blur();
    onClear();
  });
}

/**
 * @param {{ root: HTMLElement, getSettings: () => object|null, saveEntries: (entries: object[], onSaved: () => void) => Promise<void> }} options
 */
export function initQuickEntry({ root, getSettings, saveEntries }) {
  const parts = buildParts();
  const { textarea, micButton, hint, list, errorBox, submit, footer } = parts;
  const preview = createPreview(parts, { getSettings, onRemoved: () => textarea.focus() });
  const field = connectField(textarea, preview.show);
  const dictation = connectMicrophone(parts, field.setText);

  function clear() {
    dictation.cancel();
    field.setText('');
  }

  async function save() {
    if (submit.disabled) return;
    if (!preview.isCurrent(textarea.value)) field.parse(); // gerade erst getippt; sonst gilt, was die Karten zeigen
    if (preview.isEmpty()) return;
    submit.disabled = true;
    let isSaved = false;
    try {
      await saveEntries(preview.toEntries(), () => { // erst leeren, dann zeigen: Ohne die Vorschau rückt alles darunter nach oben
        isSaved = true;
        clear();
        textarea.blur();
      });
    } catch (error) {
      if (isSaved) throw error; // der Eintrag ist da; was beim Zeigen schiefging, meldet die App
      showFormError(errorBox, `Nicht gespeichert: ${error.message}`);
    } finally {
      submit.disabled = false;
    }
  }

  bindKeys(root, textarea, { onSave: save, onClear: clear });
  submit.addEventListener('click', save);
  root.replaceChildren(el('div', { className: 'quick-field' }, [textarea, micButton]), hint, list, footer);
  return {
    refresh: field.parse, // nach geänderten Fächern die Karten neu aufbauen
    focus: () => textarea.focus(),
  };
}
