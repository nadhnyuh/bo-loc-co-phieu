import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftOf, MAX_SHIFT } from '../../src/ui/viewport-shift.js';

test('viewport-shift: chi bu khi khung nhin ket sau khi dong ban phim', () => {
  assert.equal(shiftOf({ offsetTop: 45.3, scale: 1 }, false), 45);
  assert.equal(shiftOf({ offsetTop: 0, scale: 1 }, false), 0);
  assert.equal(shiftOf({ offsetTop: 45, scale: 1 }, true), 0, 'dang go: ban phim con mo');
  assert.equal(shiftOf({ offsetTop: 45, scale: 1.6 }, false), 0, 'dang phong to');
  assert.equal(shiftOf({ offsetTop: MAX_SHIFT + 1, scale: 1 }, false), 0);
  assert.equal(shiftOf(undefined, false), 0);
  assert.equal(shiftOf({ offsetTop: NaN, scale: 1 }, false), 0);
});
