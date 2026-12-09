const DURATION_MINUTES = 360;
const FAULT_START_MINUTES = 120;
const ALERT_TARGET_MINUTE = 127;
const TEMPERATURE_TARGET_MINUTE = 155;
const TEMPERATURE_THRESHOLD = 65;
const ALPHA = 0.24;
const THERMAL_GAIN = 0.055;
const BASELINE_WINDOW = 30;
const MIN_BASELINE_SAMPLES = 10;
const MIN_BASELINE_DEVIATION = 0.12;
const ALERT_Z_SCORE = 3;
const ALERT_PERSISTENCE_MINUTES = 7;

export const scenarios = {
  healthy: {
    name: 'Healthy operation',
    intro: 'Stable virtual baseline with small deterministic variation; no real measurements are used.',
    start: null,
    color: '#4fa7e8',
  },
  load: {
    name: 'Temporary load variation',
    intro: 'A brief synthetic current rise tests whether a transient load alone causes a persistent residual alert.',
    start: 120,
    color: '#f1b54d',
  },
  ambient: {
    name: 'Ambient temperature variation',
    intro: 'Room temperature rises deterministically while the expected-temperature model compensates for that context.',
    start: 60,
    color: '#45c6d4',
  },
  anomaly: {
    name: 'Switchboard joint fault · main scenario',
    intro: 'Normal operation runs to T+02:00. A synthetic switchboard joint fault then starts an immediate warning; if residual Z > 3 persists for 7 virtual minutes, the alert appears at T+02:07. This is software-only.',
    start: FAULT_START_MINUTES,
    color: '#e46d6d',
  },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smooth = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function inputsAt(minute, scenario) {
  const progress = minute / DURATION_MINUTES;
  const wave = Math.sin(minute / 17);
  const slow = Math.sin(progress * Math.PI * 2);
  let current = 2.8 + 0.34 * slow + 0.12 * wave;
  let ambient = 29.1 + 0.45 * Math.sin(progress * Math.PI * 2.5);
  let humidity = 48 + 2.4 * Math.sin(progress * Math.PI * 2);
  let voltage = 229.2 + 1.1 * Math.sin(progress * Math.PI * 4);

  if (scenario === 'load') {
    const pulse = Math.exp(-Math.pow((minute - 150) / 8, 2));
    current = 2.8 + 6.2 * pulse;
    ambient = 29.1 + 0.25 * slow;
    humidity = 48 + 1.7 * wave;
    voltage = 229.2 - 1.4 * pulse;
  } else if (scenario === 'ambient') {
    const rise = smooth((minute - 45) / 210);
    current = 2.8 + 0.25 * slow;
    ambient = 29.1 + 8 * rise;
    humidity = 49 + 5 * rise + 1.2 * wave;
    voltage = 229.2 + 0.7 * wave;
  } else if (scenario === 'anomaly') {
    current = minute < FAULT_START_MINUTES
      ? 2.8 + 0.18 * slow
      : 2.8 + 5.7 * clamp((minute - FAULT_START_MINUTES) / 35, 0, 1);
    ambient = 29.4 + 0.15 * slow;
    humidity = 49 + 1.4 * wave;
    voltage = 229.1 + 0.5 * wave;
  }

  current = clamp(finite(current), 0, 16);
  ambient = clamp(finite(ambient), 15, 50);
  humidity = clamp(finite(humidity), 0, 100);
  voltage = clamp(finite(voltage), 200, 250);
  return {
    current,
    ambient,
    humidity,
    voltage,
    expected: ambient + THERMAL_GAIN * current * current,
  };
}

function sensorVariation(minute) {
  return 0.025 * Math.sin(minute * 0.73) + 0.014 * Math.cos(minute * 0.31);
}

function buildBaseline(scenario) {
  let thermalState = inputsAt(0, scenario).expected;
  return Array.from({ length: DURATION_MINUTES + 1 }, (_, minute) => {
    const input = inputsAt(minute, scenario);
    if (minute > 0) {
      thermalState += ALPHA * (input.expected - thermalState);
    }
    const temperature = thermalState + sensorVariation(minute);
    return {
      ...input,
      temperature,
      residual: temperature - input.expected,
    };
  });
}

function responseAt(minute, drive) {
  let response = 0;
  for (let t = FAULT_START_MINUTES; t <= minute; t += 1) {
    const elapsed = Math.min(t - FAULT_START_MINUTES, 35);
    response += ALPHA * (drive(elapsed) - response);
  }
  return response;
}

function calibrateThermalDrive(baseline) {
  const targets = [
    { minute: ALERT_TARGET_MINUTE, temperature: 40.8 },
    { minute: TEMPERATURE_TARGET_MINUTE, temperature: 65.8 },
  ];
  const constantResponses = targets.map(({ minute }) => responseAt(minute, () => 1));
  const rampResponses = targets.map(({ minute }) => responseAt(minute, (elapsed) => elapsed));
  const required = targets.map(({ minute, temperature }) => {
    const healthy = baseline[minute];
    return temperature - healthy.temperature;
  });
  const determinant =
    constantResponses[0] * rampResponses[1] -
    constantResponses[1] * rampResponses[0];
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) {
    throw new Error('Unable to calibrate the deterministic thermal scenario.');
  }
  const initialHeat =
    (required[0] * rampResponses[1] - required[1] * rampResponses[0]) /
    determinant;
  const heatRamp =
    (constantResponses[0] * required[1] - constantResponses[1] * required[0]) /
    determinant;
  if (!Number.isFinite(initialHeat) || !Number.isFinite(heatRamp)) {
    throw new Error('The calibrated thermal scenario contains invalid coefficients.');
  }
  return { initialHeat, heatRamp };
}

function baselineWindow(series, minute, scenario) {
  const end = scenario === 'anomaly' && minute >= FAULT_START_MINUTES
    ? FAULT_START_MINUTES
    : minute;
  const start = Math.max(0, end - BASELINE_WINDOW);
  return series.slice(start, end).map((sample) => sample.residual);
}

function summarizeBaseline(values) {
  if (values.length < MIN_BASELINE_SAMPLES) {
    return { count: values.length, mean: 0, deviation: MIN_BASELINE_DEVIATION };
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return {
    count: values.length,
    mean: finite(mean),
    deviation: Math.max(finite(Math.sqrt(variance)), MIN_BASELINE_DEVIATION),
  };
}

function buildSeries(scenario) {
  if (!Object.hasOwn(scenarios, scenario)) {
    throw new RangeError(`Unknown simulation scenario: ${scenario}`);
  }
  const baseline = buildBaseline(scenario);
  const drive = scenario === 'anomaly' ? calibrateThermalDrive(baseline) : null;
  let thermalState = inputsAt(0, scenario).expected;
  let aboveSince = null;
  const series = [];

  for (let minute = 0; minute <= DURATION_MINUTES; minute += 1) {
    const input = inputsAt(minute, scenario);
    if (minute > 0) {
      const elapsed = Math.min(Math.max(minute - FAULT_START_MINUTES, 0), 35);
      const addedHeat = drive && minute >= FAULT_START_MINUTES
        ? drive.initialHeat + drive.heatRamp * elapsed
        : 0;
      thermalState += ALPHA * (input.expected + addedHeat - thermalState);
    }

    const temperature = finite(thermalState + sensorVariation(minute), input.expected);
    const residual = finite(temperature - input.expected);
    const stats = summarizeBaseline(baselineWindow(baseline, minute, scenario));
    const zScore = stats.count < MIN_BASELINE_SAMPLES
      ? 0
      : clamp(Math.max(0, residual - stats.mean) / stats.deviation, 0, 8);

    if (zScore > ALERT_Z_SCORE) {
      if (aboveSince === null) aboveSince = minute;
    } else {
      aboveSince = null;
    }
    const persistenceMinutes = aboveSince === null ? 0 : minute - aboveSince;
    const alertState = zScore > ALERT_Z_SCORE
      ? persistenceMinutes >= ALERT_PERSISTENCE_MINUTES ? 'alert' : 'warning'
      : zScore > 1 ? 'watch' : 'normal';

    const loadFeature = clamp(input.current / 16, 0, 1);
    const surfaceFeature = clamp(Math.max(0, residual) / 35, 0, 1);
    const humidityFeature = clamp((input.humidity - 45) / 55, 0, 1);
    const deviationFeature = clamp(zScore / 5, 0, 1);
    const illustrativeScore = clamp(
      100 * (0.1 * loadFeature + 0.65 * surfaceFeature + 0.1 * humidityFeature + 0.15 * deviationFeature),
      0,
      100,
    );

    series.push({
      minute,
      ...input,
      temperature,
      residual,
      baselineMean: stats.mean,
      baselineDeviation: stats.deviation,
      baselineSamples: stats.count,
      zScore,
      persistenceMinutes,
      alertState,
      alert: alertState === 'alert',
      illustrativeScore,
      risk: illustrativeScore,
    });
  }
  return series;
}

function findFirst(series, predicate) {
  const sample = series.find(predicate);
  return sample ? sample.minute : null;
}

function getSummary(series, scenario) {
  const warningAt = findFirst(series, (sample) => sample.alertState === 'warning');
  const alertAt = findFirst(series, (sample) => sample.alert);
  const thresholdAt = findFirst(series, (sample) => sample.temperature >= TEMPERATURE_THRESHOLD);
  const alertSample = alertAt === null ? null : series[alertAt];
  const thresholdSample = thresholdAt === null ? null : series[thresholdAt];
  return {
    scenario,
    faultAt: scenarios[scenario].start,
    warningAt,
    faultToWarningMinutes: scenarios[scenario].start !== null && warningAt !== null
      ? warningAt - scenarios[scenario].start
      : null,
    alertAt,
    warningToAlertMinutes: warningAt !== null && alertAt !== null
      ? alertAt - warningAt
      : null,
    alertTemperature: alertSample ? alertSample.temperature : null,
    thresholdAt,
    thresholdTemperature: thresholdSample ? thresholdSample.temperature : null,
    earlyWarningMinutes: alertAt !== null && thresholdAt !== null
      ? thresholdAt - alertAt
      : null,
    faultToThresholdMinutes: scenarios[scenario].start !== null && thresholdAt !== null
      ? thresholdAt - scenarios[scenario].start
      : null,
    peakCurrent: Math.max(...series.map((sample) => sample.current)),
  };
}

function interpolateSample(series, minute) {
  const lowerIndex = Math.floor(minute);
  const fraction = minute - lowerIndex;
  const lower = series[lowerIndex];
  const upper = series[Math.min(lowerIndex + 1, DURATION_MINUTES)];
  if (fraction === 0 || lower === upper) return { ...lower, minute };
  const result = { minute };
  for (const key of Object.keys(lower)) {
    if (key === 'minute' || key === 'alertState' || key === 'alert') continue;
    result[key] = typeof lower[key] === 'number'
      ? lower[key] + (upper[key] - lower[key]) * fraction
      : lower[key];
  }
  result.alertState = lower.alertState;
  result.alert = lower.alert;
  result.persistenceMinutes = lower.persistenceMinutes + fraction;
  return result;
}

export function createSimulationEngine() {
  const cache = new Map();
  const eventCache = new Map();
  const seriesFor = (scenario = 'anomaly') => {
    if (!cache.has(scenario)) cache.set(scenario, buildSeries(scenario));
    return cache.get(scenario);
  };
  const eventsFor = (scenario = 'anomaly') => {
    if (eventCache.has(scenario)) return eventCache.get(scenario);
    const series = seriesFor(scenario);
    const summary = getSummary(series, scenario);
    const events = [{ minute: 0, label: 'Simulation window begins', shortLabel: 'START', tone: 'good' }];
    if (summary.faultAt !== null) {
      events.push({
        minute: summary.faultAt,
        label: scenario === 'anomaly' ? 'Virtual switchboard fault introduced · warning starts' : `${scenarios[scenario].name} begins`,
        shortLabel: scenario === 'anomaly' ? 'FAULT + WARN' : scenario === 'ambient' ? 'AMBIENT' : 'LOAD',
        tone: 'watch',
      });
    }
    if (summary.warningAt !== null && summary.warningAt !== summary.faultAt) {
      events.push({
        minute: summary.warningAt,
        label: 'Warning begins · residual Z-score exceeds 3',
        shortLabel: 'WARNING',
        tone: 'watch',
      });
    }
    if (summary.alertAt !== null) {
      events.push({
        minute: summary.alertAt,
        label: `Persistent alert after ${ALERT_PERSISTENCE_MINUTES} virtual minutes`,
        shortLabel: 'ALERT',
        tone: 'danger',
      });
    }
    if (summary.thresholdAt !== null) {
      events.push({
        minute: summary.thresholdAt,
        label: `${TEMPERATURE_THRESHOLD}°C project comparison threshold reached`,
        shortLabel: '65°C',
        tone: 'threshold',
      });
    }
    events.push({ minute: DURATION_MINUTES, label: 'Simulation window ends', shortLabel: 'END', tone: 'end' });
    const result = { events: events.sort((a, b) => a.minute - b.minute), summary };
    eventCache.set(scenario, result);
    return result;
  };

  return {
    durationMinutes: DURATION_MINUTES,
    thresholdTemperature: TEMPERATURE_THRESHOLD,
    alertZScore: ALERT_Z_SCORE,
    alertPersistenceMinutes: ALERT_PERSISTENCE_MINUTES,
    scenarios,
    at(minute, scenario = 'anomaly') {
      const safeMinute = clamp(finite(minute), 0, DURATION_MINUTES);
      return interpolateSample(seriesFor(scenario), safeMinute);
    },
    series: seriesFor,
    events: eventsFor,
  };
}
