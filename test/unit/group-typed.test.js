import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTyped, parseVnNumber } from '../../src/dash/portfolio.js';

// Types `keys` one by one at the caret ('<' = backspace) the way the page does, and returns the text; '|' marks the caret when asked.
function type(keys, { start = '', at = start.length, caret = false } = {}) {
  let text = start;
  let pos = at;
  for (const k of keys) {
    const prev = text;
    if (k === '<') { if (!pos) continue; text = text.slice(0, pos - 1) + text.slice(pos); pos -= 1; }
    else { text = text.slice(0, pos) + k + text.slice(pos); pos += 1; }
    ({ text, caret: pos } = groupTyped(prev, text, pos));
  }
  return caret ? `${text.slice(0, pos)}|${text.slice(pos)}` : text;
}

test('go so: tu chen dau cham hang nghin', () => {
  assert.equal(type('100'), '100');
  assert.equal(type('1000'), '1.000');
  assert.equal(type('48350'), '48.350');
  assert.equal(type('100000000'), '100.000.000');
  assert.equal(type('48350,5'), '48.350,5');
  assert.equal(type('0'), '0');
});

test('go so: xoa thi dau cham tu lui theo', () => {
  assert.equal(type('1000<'), '100');
  assert.equal(type('1000000<'), '100.000');
  assert.equal(type('<', { start: '1.000', at: 2, caret: true }), '1|.000', 'xoa trung dau cham: chi lui con tro');
  assert.equal(type('<<2', { start: '1.000', at: 2 }), '2.000');
});

test('go so: con tro dung yen o giua so', () => {
  assert.equal(type('9', { start: '1.000', at: 1, caret: true }), '19|.000');
  assert.equal(type('99', { start: '10.000', at: 2, caret: true }), '1.099|.000');
  assert.equal(type('5', { start: '1.000.000', at: 3, caret: true }), '10.5|00.000');
});

test('go so: tu go dau cham van duoc, va 48.35 khong bi doan thanh 4.835', () => {
  assert.equal(type('48.350'), '48.350');
  assert.equal(type('1.000.000'), '1.000.000');
  assert.equal(type('48.35'), '48.35');
  assert.equal(parseVnNumber(type('48.35')).error, 'ambiguous');
  assert.equal(type('48.35<<<'), '48');
  assert.equal(type('48.35<<<350'), '48.350');
});

test('go so: dan ca chuoi va chu la giu nguyen', () => {
  for (const text of ['48.35', '1.000', '48,350', '1 000 000', '100,000,000', 'abc', '12k', '-5', '0123', ',5', '']) {
    assert.equal(groupTyped('1.000.000', text, text.length).text, text, text);
  }
  assert.deepEqual(groupTyped('', '1000000', 7), { text: '1.000.000', caret: 9 });
});

test('go so: chuoi da chen cham doc lai dung bang so da go', () => {
  for (let n = 1; n < 1e12; n = n * 7 + 3) assert.equal(parseVnNumber(type(String(n))).value, n);
});
