import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCrossfadeSeconds,
  clampEqGain,
  computeSleepFadeGain,
  equalPowerGains,
} from './dspMath.ts';

test('equalPowerGains preserves constant power across crossfade curve', () => {
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    const { outgoing, incoming } = equalPowerGains(p);
    const power = outgoing * outgoing + incoming * incoming;
    assert.ok(Math.abs(power - 1) < 1e-12, `Expected unit power at p=${p}, got ${power}`);
  }
  assert.deepEqual(equalPowerGains(-0.5), { outgoing: 1, incoming: 0 });
});

test('clampEqGain and clampCrossfadeSeconds bound inputs safely', () => {
  assert.equal(clampEqGain(-20), -12);
  assert.equal(clampEqGain(18), 12);
  assert.equal(clampEqGain(Number.NaN), -12);
  assert.equal(clampCrossfadeSeconds(-2), 0);
  assert.equal(clampCrossfadeSeconds(25), 12);
});

test('computeSleepFadeGain scales smoothly in final window', () => {
  assert.equal(computeSleepFadeGain(30, 10, 0.8), 0.8);
  assert.ok(Math.abs(computeSleepFadeGain(5, 10, 0.8) - 0.4) < 1e-12);
  assert.equal(computeSleepFadeGain(0, 10, 0.8), 0);
});
