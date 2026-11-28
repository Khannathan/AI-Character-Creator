import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetLayout } from '../server/sheet.js';

test('sheet layout stays within 2048px and fits every image', () => {
  for (const n of [2, 3, 4, 5, 9, 16, 30]) {
    const l = sheetLayout(n);
    assert.ok(l.cols * l.rows >= n, `n=${n}`);
    assert.ok(l.width <= 2048 && l.height <= 2048, `n=${n}`);
  }
});
