import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIndianOrUrduLang,
  parseGoogleTranslatePayload,
  splitLrcLines,
} from './lyricsTransform.ts';

test('isIndianOrUrduLang separates Indian/Urdu languages from foreign languages', () => {
  assert.equal(isIndianOrUrduLang('hi'), true);
  assert.equal(isIndianOrUrduLang('ur'), true);
  assert.equal(isIndianOrUrduLang('pa'), true);
  assert.equal(isIndianOrUrduLang('es'), false);
  assert.equal(isIndianOrUrduLang('ko'), false);
  assert.equal(isIndianOrUrduLang('ja'), false);
});

test('parseGoogleTranslatePayload extracts romanized Hinglish and English lines', () => {
  const urduPayload = [
    [
      ['Your shame\n', 'تیرا شرمانا\n', null, null, 3],
      ['Keep memories', 'رکھ لوں چھپا', null, null, 3],
      [null, null, null, 'tira sharmana\nrakh lon chhapa'],
    ],
    null,
    'ur',
  ];

  const parsed = parseGoogleTranslatePayload(urduPayload);
  assert.equal(parsed?.detectedLang, 'ur');
  assert.deepEqual(parsed?.romanizedLines, ['tira sharmana', 'rakh lon chhapa']);
  assert.deepEqual(parsed?.translatedLines, ['Your shame', 'Keep memories']);
});

test('splitLrcLines preserves multi-timestamps while isolating lyric bodies', () => {
  const split = splitLrcLines('[00:19.37] تیرا شرمانا\n[00:23.83] رکھ لوں');
  assert.deepEqual(split, [
    { prefix: '[00:19.37]', text: 'تیرا شرمانا' },
    { prefix: '[00:23.83]', text: 'رکھ لوں' },
  ]);
});
