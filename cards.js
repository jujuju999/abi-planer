// Vorschaukarten der Schnelleingabe (reine Funktionen): erkannte Einträge, Änderungen des Nutzers, entfernte Karten.
// Ein Entwurf ist { text, parsed, edits, removed }; edits und removed zählen nach der Nummer der Karte.

export const EMPTY_DRAFT = Object.freeze({ text: '', parsed: [], edits: {}, removed: [] });

const MIN_SHARED = 0.6;

/** Anteil des kürzeren Textes, der am Anfang und Ende gleich geblieben ist (1 = nur etwas eingefügt oder gelöscht). */
function sharedShare(a, b) {
  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;
  let start = 0;
  while (start < length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return (start + end) / length;
}

/** Zu jeder neuen Karte die Nummer der alten, aus deren Textteil sie entstanden ist; -1, wenn sie neu ist. */
function matchCards(before, after) {
  return after.reduce((matches, card, index) => {
    const best = before
      .map(({ source }, old) => ({ old, share: sharedShare(source, card.source), distance: Math.abs(old - index) }))
      .filter(({ old, share }) => share >= MIN_SHARED && !matches.includes(old))
      .sort((a, b) => b.share - a.share || a.distance - b.distance)[0];
    return [...matches, best?.old ?? -1];
  }, []);
}

/** Entwurf für geänderten Text: Änderungen und Entferntes wandern mit ihrem Textteil mit. */
export function nextDraft(draft, text, parsed) {
  if (text.trim() === '') return EMPTY_DRAFT;
  const matches = matchCards(draft.parsed, parsed);
  const edits = Object.fromEntries(matches.map((old, index) => [index, draft.edits[old]]).filter(([, edit]) => edit));
  const removed = matches.map((old, index) => (draft.removed.includes(old) ? index : -1)).filter((index) => index >= 0);
  return Object.freeze({ text, parsed, edits, removed });
}

/** Nur geänderte Felder merken, damit die übrigen weiter dem Text folgen. */
export const editCard = (draft, index, changes) => Object.freeze({
  ...draft, edits: { ...draft.edits, [index]: { ...draft.edits[index], ...changes } },
});

export const removeCard = (draft, index) => Object.freeze({ ...draft, removed: [...draft.removed, index] });

/** Karten mit den Änderungen des Nutzers, ohne die entfernten; `index` ist die Nummer der Karte. */
export const currentCards = (draft) => draft.parsed
  .map((fields, index) => ({ ...fields, ...draft.edits[index], index }))
  .filter(({ index }) => !draft.removed.includes(index));
