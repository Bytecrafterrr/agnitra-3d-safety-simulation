import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulationEngine } from '../src/simulation.js';

test('main anomaly scenario derives agreed milestones from one deterministic model', () => {
  const engine = createSimulationEngine();
  const { summary, events } = engine.events('anomaly');

  assert.equal(summary.faultAt, 120);
  assert.equal(summary.warningAt, 120);
  assert.equal(summary.faultToWarningMinutes, 0);
  assert.equal(summary.alertAt, 127);
  assert.equal(summary.warningToAlertMinutes, 7);
  assert.equal(summary.alertTemperature, 40.8);
  assert.equal(summary.thresholdAt, 155);
  assert.equal(summary.thresholdTemperature, 65.8);
  assert.equal(summary.earlyWarningMinutes, 28);
  assert.equal(summary.faultToThresholdMinutes, 35);
  assert.equal(summary.peakCurrent, 8.5);
  assert.deepEqual(events.map((event) => event.minute), [0, 120, 127, 155, 360]);
  assert.match(events[1].label, /switchboard fault introduced.*warning starts/i);
  assert.equal(engine.at(119, 'anomaly').alertState, 'normal');
  assert.equal(engine.at(120, 'anomaly').alertState, 'warning');
  assert.equal(engine.at(127, 'anomaly').alertState, 'alert');
  assert.equal(engine.at(126, 'anomaly').alertState, 'warning');
});

test('all scenarios are deterministic, finite, and non-alerting without a persistent anomaly', () => {
  const engine = createSimulationEngine();
  for (const scenario of ['healthy', 'load', 'ambient', 'anomaly']) {
    const first = engine.series(scenario);
    const second = engine.series(scenario);
    assert.strictEqual(first, second);
    for (const sample of first) {
      for (const value of Object.values(sample)) {
        if (typeof value === 'number') assert.ok(Number.isFinite(value));
      }
    }
    if (scenario !== 'anomaly') {
      assert.equal(first.some((sample) => sample.alert), false, `${scenario} must not create a persistent alert`);
    }
    if (scenario === 'healthy') {
      assert.equal(first.every((sample) => sample.alertState === 'normal'), true, 'healthy operation must remain normal');
    }
  }
});

test('anomaly samples never enter its frozen healthy reference window', () => {
  const engine = createSimulationEngine();
  const atIntroduction = engine.at(120, 'anomaly');
  const atAlert = engine.at(127, 'anomaly');

  assert.equal(atIntroduction.baselineSamples, 30);
  assert.equal(atAlert.baselineSamples, 30);
  assert.equal(atAlert.baselineMean, atIntroduction.baselineMean);
  assert.equal(atAlert.baselineDeviation, atIntroduction.baselineDeviation);
});

test('timeline bounds and invalid values are safe, unknown scenarios fail explicitly', () => {
  const engine = createSimulationEngine();
  assert.equal(engine.at(-10, 'healthy').minute, 0);
  assert.equal(engine.at(500, 'healthy').minute, 360);
  assert.equal(engine.at(Number.NaN, 'healthy').minute, 0);
  assert.throws(() => engine.at(0, 'missing'), RangeError);
});
