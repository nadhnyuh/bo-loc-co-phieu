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

test('gia OHLC null/undefined duoc giu thanh null, khong thanh 0', () => {
  const s = {
    date: ['2026-01-02', '2026-01-05', '2026-01-06'],
    open: [null, 10.4, undefined],
    high: [12.6, null, 15],
    low: [null, null, 13.2],
    close: [11.5, undefined, 14.8],
    volume: [100, null, 200],
  };
  const p = packSeries(s);
  assert.deepEqual(p.o, [null, 10, null]);
  assert.deepEqual(p.h, [13, null, 15]);
  assert.deepEqual(p.l, [null, null, 13]);
  assert.deepEqual(p.c, [12, null, 15]);
  assert.deepEqual(p.v, [100, null, 200]);
  assert.deepEqual(unpackSeries(p), {
    date: s.date,
    open: [null, 10, null],
    high: [13, null, 15],
    low: [null, null, 13],
    close: [12, null, 15],
    volume: [100, null, 200],
  });
});

test('packStocks/unpackStocks cho d.bin (kem market) va wm.bin', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT, w: FPT, m: FPT }];
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT })));
  assert.deepEqual(Object.keys(dj.stocks[0]).sort(), ['avgrs', 'd', 'ex', 'mc', 't']);
  const du = unpackStocks(dj);
  assert.deepEqual(du.stocks[0], { t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT });
  assert.deepEqual(du.market.vnindex, FPT);
  const wj = JSON.parse(JSON.stringify(packStocks(stocks, ['w', 'm'])));
  assert.deepEqual(Object.keys(wj.stocks[0]).sort(), ['m', 't', 'w']);
  assert.deepEqual(unpackStocks(wj).stocks[0], { t: 'FPT', w: FPT, m: FPT });
  assert.equal(wj.market, undefined);
});


test('goi cu con truong bp van doc duoc: bp bi bo qua', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT }];
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'])));
  dj.stocks[0].bp = 0.4935;
  const du = unpackStocks(dj);
  assert.equal(Object.hasOwn(du.stocks[0], 'bp'), false);
  assert.deepEqual(du.stocks[0], { t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT });
});

test('packStocks/unpackStocks giu nguyen market.peHist va tuong thich goi cu thieu peHist', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT }];
  const peHist = [{ s: '2026-12-24', v: 13.4, n: 320 }, { s: '2026-12-25', v: 13.6, n: 322 }];
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT, peHist })));
  assert.deepEqual(dj.market.peHist, peHist);
  const du = unpackStocks(dj);
  assert.deepEqual(du.market.peHist, peHist);
  const old = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT })));
  assert.equal(Object.hasOwn(unpackStocks(old).market, 'peHist'), false);
});

test('packStocks/unpackStocks giu nguyen market.vnindexW va vnindexM, tuong thich goi cu', () => {
  const stocks = [{ t: 'FPT', ex: 'HOSE', avgrs: 80, mc: 7e13, d: FPT }];
  const wSeries = {
    date: ['2025-12-05', '2025-12-12'],
    open: [1200, 1210], high: [1230, 1240], low: [1190, 1205], close: [1215, 1235], volume: [1000, 1100],
  };
  const mSeries = {
    date: ['2025-11-28', '2025-12-31'],
    open: [1180, 1215], high: [1240, 1260], low: [1170, 1200], close: [1215, 1250], volume: [5000, 5500],
  };
  const dj = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT, vnindexW: wSeries, vnindexM: mSeries })));
  assert.ok(dj.market.vnindexW && dj.market.vnindexM);
  const du = unpackStocks(dj);
  assert.deepEqual(du.market.vnindexW, wSeries);
  assert.deepEqual(du.market.vnindexM, mSeries);
  const old = JSON.parse(JSON.stringify(packStocks(stocks, ['d'], { vnindex: FPT })));
  const oldU = unpackStocks(old);
  assert.equal(Object.hasOwn(oldU.market, 'vnindexW'), false);
  assert.equal(Object.hasOwn(oldU.market, 'vnindexM'), false);
});


