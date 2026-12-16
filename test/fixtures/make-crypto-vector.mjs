// Tao test/fixtures/crypto-vector.json bang node:crypto thuan (khong dung src/shared/crypto.js)
// de kiem cheo Node <-> WebCrypto. Chay: node test/fixtures/make-crypto-vector.mjs
import { pbkdf2Sync, createCipheriv } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const pass = 'mat-khau-gia-de-test';
const iter = 1000;
const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
const iv = Buffer.from('a0a1a2a3a4a5a6a7a8a9aaab', 'hex');
const obj = { ten: 'Cổ phiếu thử', ma: ['AAA', 'BBB'], n: 42 };

const key = pbkdf2Sync(pass.normalize('NFC').trim(), salt, iter, 32, 'sha256');
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'))), cipher.final(), cipher.getAuthTag()]);
const bytes = Buffer.concat([Buffer.from([1]), iv, ct]);

const out = { pass, iter, salt: salt.toString('base64'), expected: obj, data: bytes.toString('base64') };
writeFileSync(new URL('./crypto-vector.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
