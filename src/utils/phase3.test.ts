import test from 'node:test';
import assert from 'node:assert/strict';
import { fisherYatesShuffle } from './shuffle.ts';
import { findActiveLrcIndex, parseLrc } from './lrc.ts';
import { pickAccentRgbFromPixels } from './theme.ts';

test('fisherYatesShuffle preserves elements and anchors current item first', () => {
  const input = ['a', 'b', 'c', 'd', 'e'];
  const shuffled = fisherYatesShuffle(input, (item) => item === 'c');

  assert.equal(shuffled[0], 'c');
  assert.equal(shuffled.length, input.length);
  assert.deepEqual([...shuffled].sort(), [...input].sort());
});

test('parseLrc handles multi-timestamps, metadata, and offset', () => {
  const raw = [
    '[ti:Sample Track]',
    '[offset:500]',
    '[00:01.00][00:10.50]Chorus line',
    '[00:05.250]Verse line',
  ].join('\n');

  const lines = parseLrc(raw);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], { timeSeconds: 0.5, text: 'Chorus line' });
  assert.deepEqual(lines[1], { timeSeconds: 4.75, text: 'Verse line' });
  assert.deepEqual(lines[2], { timeSeconds: 10, text: 'Chorus line' });

  assert.equal(findActiveLrcIndex(lines, 0.1), -1);
  assert.equal(findActiveLrcIndex(lines, 0.5), 0);
  assert.equal(findActiveLrcIndex(lines, 6.0), 1);
  assert.equal(findActiveLrcIndex(lines, 20.0), 2);
});

test('pickAccentRgbFromPixels prefers vibrant pixels and lifts dark colors', () => {
  // 2 pixels: one dark saturated blue, one transparent
  const pixels = new Uint8ClampedArray([
    20, 40, 120, 255,
    255, 0, 0, 0,
  ]);
  const rgb = pickAccentRgbFromPixels(pixels);
  assert.ok(rgb !== null);
  const [r, g, b] = rgb.split(' ').map(Number);
  assert.ok(b > r && b > g);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  assert.ok(luma >= 100, `Expected lifted luma >= 100, got ${luma}`);
});
