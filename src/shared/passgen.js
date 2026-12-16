// Tao mat khau du lieu dang xxxx-xxxx-xxxx-xxxx (~80,7 bit). Dung chung Node 20 + trinh duyet.
// Bang chu chi co chu thuong, bo l, 0, 1 (va O, I vi la chu thuong) de khong nham khi doc/chep.
export const ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';
const N = ALPHABET.length; // 33
const LIMIT = 256 - (256 % N); // 231: byte >= 231 bi bo de lay mau deu
const GROUPS = 4;
const PER_GROUP = 4;

// `rand` lap day Uint8Array tai cho va tra ve no (giong crypto.getRandomValues). Phai bind san:
// goi crypto.getRandomValues roi se bi "Illegal invocation" tren trinh duyet.
const defaultRand = (a) => globalThis.crypto.getRandomValues(a);

export function genPassphrase(rand = defaultRand) {
  const need = GROUPS * PER_GROUP;
  const chars = [];
  while (chars.length < need) {
    const buf = rand(new Uint8Array(32));
    for (let i = 0; i < buf.length && chars.length < need; i++) {
      if (buf[i] < LIMIT) chars.push(ALPHABET[buf[i] % N]);
    }
  }
  const out = [];
  for (let g = 0; g < GROUPS; g++) out.push(chars.slice(g * PER_GROUP, (g + 1) * PER_GROUP).join(''));
  return out.join('-');
}
