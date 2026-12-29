// Abgleich: aus dem Code Bereich und Schlüssel ableiten, Einträge ver- und entschlüsseln (WebCrypto, ohne DOM und Speicher).

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // ohne I, L, O und U: nichts zu verwechseln
const CODE_LENGTH = 26; // je Zeichen 5 Bit Zufall
const IV_BYTES = 12;

const toBytes = (text) => new TextEncoder().encode(text);
const SALT = toBytes('abi-planer-sync-v1');

const toBase64Url = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));

/** Neuer Zufallscode aus 26 Zeichen. */
export const createCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (byte) => ALPHABET[byte % ALPHABET.length]).join('');

/** "7KQ2-M3XA-…" zum Anzeigen */
export const formatCode = (code) => code.match(/.{1,4}/g).join('-');

/** Eingabe säubern: Leerzeichen, Striche und Kleinschreibung sind egal, O zählt als 0, I und L als 1. Ungültig: null. */
export function parseCode(text) {
  const code = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === CODE_LENGTH && [...code].every((char) => ALPHABET.includes(char)) ? code : null;
}

/** @returns {Promise<{ space: string, key: CryptoKey }>} `space` kennt die Datenbank, `key` verlässt das Gerät nie */
export async function deriveKeys(code) {
  const master = await crypto.subtle.importKey('raw', toBytes(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: SALT, info: toBytes(info) });
  const space = toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(params('space'), master, 256)));
  const key = await crypto.subtle.deriveKey(params('key'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { space, key };
}

/** Bindet den Inhalt an seinen Eintrag und Stand: Vertauschtes lässt sich nicht entschlüsseln. */
const cipherParams = (iv, { id, updated }) => ({ name: 'AES-GCM', iv, additionalData: toBytes(`${id}:${updated}`) });

export async function encryptItem(key, { id, updated, data }) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = await crypto.subtle.encrypt(cipherParams(iv, { id, updated }), key, toBytes(JSON.stringify(data)));
  return toBase64Url(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
}

export async function decryptItem(key, { id, updated, payload }) {
  const bytes = fromBase64Url(payload);
  const plain = await crypto.subtle.decrypt(cipherParams(bytes.slice(0, IV_BYTES), { id, updated }), key, bytes.slice(IV_BYTES));
  return JSON.parse(new TextDecoder().decode(plain));
}
