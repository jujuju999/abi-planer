// Abgleich: Anfragen an die eigene Datenbank bei Supabase (Befehle in supabase/schema.sql).
// Adresse und Schlüssel dürfen öffentlich sein: Ohne den Code eines Abgleichs kommt damit niemand an Daten.

export const SYNC_URL = 'https://nyipgbahcunppnuilfcc.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_sqxlm3fCGrpy_6QYLC1G1A_4rVRvKns';
const TIMEOUT_MS = 15 * 1000;

const MESSAGES = Object.freeze({
  planner_unknown_space: 'Zu diesem Code gibt es keinen Abgleich.',
  planner_full: 'In der Datenbank ist kein Platz mehr für den Abgleich.',
  PGRST202: 'Die Datenbank ist noch nicht eingerichtet.',
});

/** Fehler mit verständlicher Meldung. `code`: "offline" ohne Verbindung, sonst der Name des Fehlers aus der Datenbank. */
const syncError = (message, code) => Object.assign(new Error(message), { name: 'SyncError', code });

/** Bricht die Verbindung mitten in der Antwort ab, zählt das auch als offline. */
async function request(name, body) {
  try {
    const response = await fetch(`${SYNC_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { isOk: response.ok, status: response.status, text: await response.text() };
  } catch {
    throw syncError('Keine Verbindung. Deine Änderungen sind hier gespeichert und werden nachgeholt.', 'offline');
  }
}

/** @returns {any} undefined, wenn etwas anderes als die Datenbank antwortet, z. B. die Anmeldeseite eines WLANs */
function parseJson(text) {
  try {
    return text === '' ? null : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Ruft eine der Funktionen planner_create, planner_sync, planner_widget_put oder planner_delete auf. */
export async function callServer(name, body) {
  const { isOk, status, text } = await request(name, body);
  const answer = parseJson(text);
  if (isOk && answer !== undefined) return answer;
  const known = [answer?.message, answer?.code].find((key) => Object.hasOwn(MESSAGES, key));
  throw syncError(MESSAGES[known] ?? `Der Abgleich antwortet gerade nicht (${status}). Deine Änderungen sind hier gespeichert.`, known);
}
