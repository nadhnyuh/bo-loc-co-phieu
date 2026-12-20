import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { packSeries, unpackSeries, packStocks, unpackStocks } from '../../src/shared/pack.js';

const fx = (n) => toSeries(JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')));
const FPT = fx('candles-FPT-D.json');

test('packSeries: cot gon, ngay la so ngay tu 1970, gia nguyen', () => {
  const p = packSeries(FPT);
  assert.deepEqual(Object.keys(p), ['date', 'o', 'h', 'l', 'c', 'v']);
  assert.equal(p.date[0], Date.UTC(2025, 11, 11) / 86400000);
  assert.ok(p.c.every(Number.isInteger));
});

test('pack/unpack giu nguyen Series FPT-D', () => {
  assert.deepEqual(unpackSeries(packSeries(FPT)), FPT);
});

test('volume null duoc giu, khong thanh 0', () => {
  const s = { date: ['2026-01-02', '2026-01-05'], open: [1, 2], high: [1, 2], low: [1, 2], close: [1, 2], volume: [null, 5] };
  assert.deepEqual(unpackSeries(packSeries(s)), s);
});

test('packStocks/unpackStocks cho d.bin (kem market) va wm.bin', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT, w: FPT, m: FPT }];
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT })));
  assert.deepEqual(Object.keys(dj.stocks[0]).sort(), ['avgrs', 'bp', 'd', 'ex', 'mc', 't']);
  const du = unpackStocks(dj);
  assert.deepEqual(du.stocks[0], { t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, bp: null, d: FPT });
  assert.deepEqual(du.market.vnindex, FPT);
  const wj = JSON.parse(JSON.stringify(packStocks(stocks, ['w', 'm'])));
  assert.deepEqual(Object.keys(wj.stocks[0]).sort(), ['m', 't', 'w']);
  assert.deepEqual(unpackStocks(wj).stocks[0], { t: 'FPT', w: FPT, m: FPT });
  assert.equal(wj.market, undefined);
});

test('bp di cung avgrs/mc trong d.bin, khong lam tron; goi cu khong co bp -> null; wm khong co bp', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, bp: 0.4935, d: FPT, w: FPT, m: FPT }, { t: 'VCB', ex: 'HOSE', avgrs: 70, mc: 1, bp: null, d: FPT }];
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'])));
  const du = unpackStocks(dj);
  assert.equal(du.stocks[0].bp, 0.4935);
  assert.equal(du.stocks[1].bp, null);
  const old = JSON.parse(JSON.stringify(dj));
  for (const s of old.stocks) delete s.bp;
  assert.ok(unpackStocks(old).stocks.every((s) => s.bp === null));
  const wj = JSON.parse(JSON.stringify(packStocks(stocks, ['w', 'm'])));
  assert.equal(Object.hasOwn(unpackStocks(wj).stocks[0], 'bp'), false);
});
