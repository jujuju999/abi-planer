// Schnelleingabe oben: Freitext (getippt oder gesprochen) → Live-Vorschau als bearbeitbare Karten → speichern.

import { KINDS, createEntry } from './db.js';
import { applyCardEdits, parseEntries } from './parser.js';
import { field, formError, select, showFormError, subjectSelect, toggle } from './forms.js';
import { KIND_LABELS, el, icon, subjectOf } from './ui.js';

const PARSE_DELAY_MS = 120;
const PLACEHOLDER = 'Sag oder tipp, was ansteht …';
const KEYBOARD_MIC_HINT = 'Tippe auf das Mikrofon der Tastatur und sprich einfach.';
const LISTENING_HINT = 'Ich höre zu … sprich einfach.';
const SPEECH_ERRORS = Object.freeze({
  'not-allowed': 'Das Mikrofon ist nicht freigegeben. Erlaube es in den Browser-Einstellungen oder tippe einfach.',
  'service-not-allowed': 'Die Spracherkennung ist hier nicht erlaubt. Tippe einfach.',
  'no-speech': 'Nichts gehört. Tippe noch mal aufs Mikrofon.',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network: 'Die Spracherkennung ist gerade nicht erreichbar. Tippe einfach.',
});

const EMPTY_DRAFT = Object.freeze({ text: '', parsed: [], edits: {}, removed: [] });
const SpeechRecognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;

/** Nur die Felder, die ein Eintrag aus der Schnelleingabe bekommt. */
const toEntryFields = ({ date, title, subject, kind, time, dur, prio }) => ({ date, title: title.trim(), subject, kind, time, dur, prio });

function readCard(card) {
  const value = (name) => card.querySelector(`[name="${name}"]`).value;
  return {
    title: value('title'), date: value('date'), time: value('time'),
    subject: value('subject'), kind: value('kind'), prio: card.querySelector('[name="prio"]').checked,
  };
}

function cardView(card, settings, { onEdit, onRemove }) {
  const node = el('li', {
    className: card.kind === 'belohnung' ? 'quick-card is-reward' : 'quick-card',
    style: { '--subject': subjectOf(settings, card.subject).color },
    attrs: { 'aria-label': `Vorschau: ${card.title}` },
  }, [
    field('Titel', el('input', { attrs: { type: 'text', name: 'title', value: card.title, autocomplete: 'off', enterkeyhint: 'done' } }), { wide: true }),
    field('Datum', el('input', { attrs: { type: 'date', name: 'date', value: card.date } })),
    field('Uhrzeit', el('input', { attrs: { type: 'time', name: 'time', value: card.time, step: 300 } })),
    field('Fach', subjectSelect(settings, card.subject)),
    field('Art', select('kind', KINDS.map((kind) => [kind, KIND_LABELS[kind]]), card.kind)),
    el('div', { className: 'quick-card-foot' }, [
      toggle('Wichtig', 'prio', card.prio),
      el('button', {
        className: 'btn btn-quiet', attrs: { type: 'button', 'aria-label': `„${card.title}“ entfernen` },
        on: { click: () => onRemove(card.index) },
      }, [icon('close', 'icon icon-sm'), 'Entfernen']),
    ]),
  ]);
  const edited = () => {
    const values = readCard(node);
    node.style.setProperty('--subject', subjectOf(settings, values.subject).color);
    node.classList.toggle('is-reward', values.kind === 'belohnung');
    onEdit(card.index, values);
  };
  node.addEventListener('input', edited);
  node.addEventListener('change', edited);
  return node;
}

/** Feld wächst mit dem Text (bis die CSS-Höchsthöhe greift). */
function autoGrow(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

/**
 * @param {{ root: HTMLElement, getSettings: () => object|null, saveEntries: (entries: object[]) => Promise<void> }} options
 */
export function initQuickEntry({ root, getSettings, saveEntries }) {
  let draft = EMPTY_DRAFT;
  let parseTimer = 0;
  let recognition = null;

  const textarea = el('textarea', {
    className: 'quick-input',
    attrs: { rows: 1, placeholder: PLACEHOLDER, 'aria-label': 'Was steht an?', enterkeyhint: 'done', autocomplete: 'off', autocapitalize: 'sentences', spellcheck: 'true' },
  });
  const micButton = SpeechRecognition
    ? el('button', { className: 'icon-btn quick-mic', attrs: { type: 'button', 'aria-label': 'Sprechen', title: 'Sprechen', 'aria-pressed': false } }, [icon('mic')])
    : null;
  const hint = el('p', { className: 'quick-hint', attrs: { 'aria-live': 'polite' }, text: SpeechRecognition ? '' : KEYBOARD_MIC_HINT });
  const cardsList = el('ul', { className: 'quick-cards' });
  const errorBox = formError();
  const submit = el('button', { className: 'btn btn-primary', attrs: { type: 'button' }, text: 'Eintragen' });
  const footer = el('div', { className: 'quick-footer', attrs: { hidden: true } }, [errorBox, submit]);

  const currentCards = () => applyCardEdits(draft.parsed, draft.edits, draft.removed);
  const defaultHint = () => (SpeechRecognition ? '' : KEYBOARD_MIC_HINT);

  function renderCards() {
    const settings = getSettings();
    const cards = settings ? currentCards() : [];
    cardsList.replaceChildren(...cards.map((card) => cardView(card, settings, { onEdit: editCard, onRemove: removeCard })));
    submit.textContent = cards.length > 1 ? `Eintragen (${cards.length})` : 'Eintragen';
    footer.hidden = cards.length === 0;
    errorBox.hidden = true;
  }

  function setText(text) {
    const settings = getSettings();
    const parsed = settings && text.trim() ? parseEntries(text, new Date(), { subjects: settings.subjects }) : [];
    draft = Object.freeze(text.trim() ? { ...draft, text, parsed } : EMPTY_DRAFT);
    renderCards();
  }

  function editCard(index, values) {
    draft = Object.freeze({ ...draft, edits: { ...draft.edits, [index]: values } });
  }

  function removeCard(index) {
    draft = Object.freeze({ ...draft, removed: [...draft.removed, index] });
    renderCards();
    textarea.focus();
  }

  function reset() {
    textarea.value = '';
    autoGrow(textarea);
    draft = EMPTY_DRAFT;
    renderCards();
  }

  async function save() {
    clearTimeout(parseTimer);
    if (textarea.value !== draft.text) setText(textarea.value);
    const cards = currentCards();
    if (cards.length === 0) return;
    let entries;
    try {
      entries = cards.map((card, i) => {
        try { return createEntry(toEntryFields(card)); } catch (error) { throw new Error(`Karte ${i + 1}: ${error.message}`); }
      });
    } catch (error) {
      return showFormError(errorBox, error.message);
    }
    try {
      submit.disabled = true;
      await saveEntries(entries);
      reset();
      textarea.blur();
    } catch (error) {
      showFormError(errorBox, `Nicht gespeichert: ${error.message}`);
    } finally {
      submit.disabled = false;
    }
  }

  function setListening(listening) {
    micButton?.setAttribute('aria-pressed', String(listening));
    micButton?.setAttribute('aria-label', listening ? 'Zuhören beenden' : 'Sprechen');
    if (listening) hint.textContent = LISTENING_HINT;
  }

  function startListening() {
    if (recognition) return recognition.stop();
    const base = textarea.value.trim();
    recognition = new SpeechRecognition();
    recognition.lang = 'de-DE';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const spoken = [...event.results].map((result) => result[0].transcript).join('').trim();
      textarea.value = [base, spoken].filter(Boolean).join(' ');
      autoGrow(textarea);
      setText(textarea.value);
    };
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') hint.textContent = SPEECH_ERRORS[event.error] ?? `Die Spracherkennung hat nicht geklappt (${event.error}).`;
    };
    recognition.onend = () => {
      recognition = null;
      setListening(false);
      if (hint.textContent === LISTENING_HINT) hint.textContent = defaultHint();
    };
    try {
      recognition.start();
      setListening(true);
    } catch (error) {
      recognition = null;
      hint.textContent = `Die Spracherkennung ließ sich nicht starten (${error.message}).`;
    }
  }

  textarea.addEventListener('input', () => {
    autoGrow(textarea);
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => setText(textarea.value), PARSE_DELAY_MS);
  });
  root.addEventListener('keydown', (event) => {
    const isField = event.target === textarea || event.target.tagName === 'INPUT';
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && isField) {
      event.preventDefault();
      save();
    }
    if (event.key === 'Escape' && event.target === textarea && textarea.value) reset();
  });
  submit.addEventListener('click', save);
  micButton?.addEventListener('click', startListening);

  root.replaceChildren(
    el('div', { className: 'quick-field' }, [textarea, micButton]),
    hint,
    cardsList,
    footer,
  );

  return {
    /** Nach geänderten Einstellungen (z. B. Fächer) die Karten neu aufbauen. */
    refresh: () => setText(textarea.value),
    focus: () => textarea.focus(),
  };
}
