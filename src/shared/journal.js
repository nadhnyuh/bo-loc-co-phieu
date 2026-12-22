// journal.bin, the signal journal: one JSON line { v, salt, iter } + '\n' + the encrypted journal. Written by scanner/journal.mjs
// (which documents the content), read by the scanner and by the page. The salt travels with the file: after a passphrase change
// the manifest, which holds the package's salt, is replaced, and the old journal must still open with the old passphrase.
import { decryptJson } from './crypto.js';

export const JOURNAL_FILE = 'journal.bin';
export const emptyJournal = () => ({ v: 1, sets: {}, days: [] });

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const valid = (j) => isObj(j) && j.v === 1 && isObj(j.sets) && Array.isArray(j.days);
const MAX_ITER = 5_000_000; // a damaged header must not ask for an absurd number of rounds

export const journalHead = (salt, iter) => `${JSON.stringify({ v: 1, salt, iter })}\n`;

// -> { salt, iter, body }; throws when the header is not one of ours.
export function splitJournal(bytes) {
  const nl = bytes.indexOf(10);
  if (nl < 0 || nl > 200) throw new Error('bad_journal');
  const { salt, iter } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl)));
  if (typeof salt !== 'string' || !Number.isInteger(iter) || iter < 1 || iter > MAX_ITER) throw new Error('bad_journal');
  return { salt, iter, body: bytes.slice(nl + 1) };
}

// Throws { code: 'bad_key' } for a wrong key (or damaged bytes), 'bad_journal' for content that is not a journal.
export async function decryptJournal(key, body) {
  const journal = await decryptJson(key, body);
  if (!valid(journal)) throw new Error('bad_journal');
  return journal;
}
