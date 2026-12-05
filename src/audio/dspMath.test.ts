import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCrossfadeSeconds,
  clampEqGain,
  computeSleepFadeGain,
  dbToLinearGain,
  EQ_BANDS,
  EQ_PRESETS,
  equalPowerGains,
  findEqPreset,
} from './dspMath.ts';

test('equalPowerGains preserves constant power across crossfade curve', () => {
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    const { outgoing, incoming } = equalPowerGains(p);
    const power = outgoing * outgoing + incoming * incoming;
    assert.ok(Math.abs(power - 1) < 1e-12, `Expected unit power at p=${p}, got ${power}`);
  }
  assert.deepEqual(equalPowerGains(-0.5), { outgoing: 1, incoming: 0 });
});

test('clampEqGain, dbToLinearGain, and clampCrossfadeSeconds bound inputs safely', () => {
  assert.equal(clampEqGain(-20), -12);
  assert.equal(clampEqGain(18), 12);
  assert.equal(clampEqGain(Number.NaN), -12);
  assert.equal(dbToLinearGain(0), 1);
  assert.ok(Math.abs(dbToLinearGain(-6) - Math.pow(10, -6 / 20)) < 1e-12);
  assert.ok(Math.abs(dbToLinearGain(20) - Math.pow(10, 12 / 20)) < 1e-12);
  assert.equal(clampCrossfadeSeconds(-2), 0);
  assert.equal(clampCrossfadeSeconds(25), 12);
});

test('10-band ISO frequencies and curated presets are valid', () => {
  assert.deepEqual(
    EQ_BANDS.map((b) => b.frequency),
    [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  );
  assert.equal(EQ_BANDS[0].type, 'lowshelf');
  assert.equal(EQ_BANDS[9].type, 'highshelf');
  for (let i = 1; i <= 8; i += 1) {
    assert.equal(EQ_BANDS[i].type, 'peaking');
  }

  assert.equal(EQ_PRESETS.length, 11);
  assert.ok(findEqPreset('harman-target'));
  for (const preset of EQ_PRESETS) {
    assert.equal(preset.gains.length, 10);
    assert.ok(preset.preampDb >= -12 && preset.preampDb <= 12);
    for (const gain of preset.gains) {
      assert.ok(gain >= -12 && gain <= 12);
    }
  }
});

test('computeSleepFadeGain scales smoothly in final window', () => {
  assert.equal(computeSleepFadeGain(30, 10, 0.8), 0.8);
  assert.ok(Math.abs(computeSleepFadeGain(5, 10, 0.8) - 0.4) < 1e-12);
  assert.equal(computeSleepFadeGain(0, 10, 0.8), 0);
});
