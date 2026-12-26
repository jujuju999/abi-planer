// Merker nur für dieses Gerät (localStorage): ausgeblendete Hinweise, letzte Sicherung.

const PREFIX = 'abi-planer.';

/** @returns {string|null} null, wenn der Merker fehlt oder es keinen Speicher gibt */
export function readFlag(name) {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch {
    return null;
  }
}

export function writeFlag(name, value) {
  try {
    localStorage.setItem(PREFIX + name, String(value));
  } catch {
    // Ohne Speicher erscheint der Hinweis beim nächsten Start wieder – mehr passiert nicht.
  }
}
