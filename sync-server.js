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

/** `code`: "offline" ohne Verbindung, sonst der Name des Fehlers aus der Datenbank. */
const syncError = (message, code) => Object.assign(new Error(message), { code });

async function request(name, body) {
  try {
    return await fetch(`${SYNC_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw syncError('Keine Verbindung. Deine Änderungen sind hier gespeichert und werden nachgeholt.', 'offline');
  }
}

/** Ruft eine der Funktionen planner_create, planner_sync oder planner_delete auf. */
export async function callServer(name, body) {
  const response = await request(name, body);
  if (response.ok) return response.status === 204 ? null : response.json();
  const { code, message } = await response.json().catch(() => ({}));
  const known = [message, code].find((key) => Object.hasOwn(MESSAGES, key));
  throw syncError(MESSAGES[known] ?? `Der Abgleich antwortet gerade nicht (${response.status}). Deine Änderungen sind hier gespeichert.`, known);
}
