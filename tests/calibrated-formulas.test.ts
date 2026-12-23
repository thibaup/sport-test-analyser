import { describe, expect, it } from 'vitest';
import { defaultThresholdControls, exampleMaxLactateTest, exampleRaceTimes, exampleTestSteps } from '../src/data/exampleTest';
import { analyzeTest } from '../src/lib/analysisEngine';
import { toValidPoints } from '../src/lib/curveFitting';
import { raceMethodLabel } from '../src/lib/i18n';
import { estimateRaceOnlyPerformances, estimateRiegelTimeForDistance, predictCurveTime } from '../src/lib/raceCalculations';
import { calculateBaselineLactate, calculateReferenceLt1, toReferenceDataPoints } from '../src/lib/referenceThresholds';
import { generateTargetPaces } from '../src/lib/targetPaces';
import type { PerformanceInputs, RaceTime, TestStep, ThresholdPair } from '../src/types/lactate';

const race = (distanceMeters: number, timeSeconds: number, id = `${distanceMeters}-${timeSeconds}`): RaceTime =>
  ({ id, distanceMeters, timeSeconds });
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
};

describe('distance-specific Riegel curve', () => {
  it.each([
    [100, 200, 1.041], [200, 400, 1.113], [400, 800, 1.14], [800, 1500, 1.145], [1500, 5000, 1.101],
    [5000, 10000, 1.058], [10000, 21097.5, 1.069], [21097.5, 42195, 1.172],
  ])('uses its own exponent from %d to %d m', (from, to, exponent) => {
    expect(predictCurveTime({ distanceMeters: from, timeSeconds: 100 }, to)).toBeCloseTo(100 * (to / from) ** exponent, 8);
  });

  it('gives the same result directly, in steps and back again', () => {
    const start = { distanceMeters: 5000, timeSeconds: 1080 };
    const viaMile = predictCurveTime({ distanceMeters: 1609.344, timeSeconds: predictCurveTime(start, 1609.344) }, 300);
    expect(viaMile).toBeCloseTo(predictCurveTime(start, 300), 8);
    expect(predictCurveTime({ distanceMeters: 300, timeSeconds: viaMile }, 5000)).toBeCloseTo(1080, 8);
  });

  it('predicts 400 m near 1:03 from an 18:00 5 km instead of 1:14', () => {
    expect(predictCurveTime({ distanceMeters: 5000, timeSeconds: 1080 }, 400)).toBeCloseTo(63.4, 0);
  });

  it('keeps the 100 m speed below 100 m, where there is no data', () => {
    expect(predictCurveTime({ distanceMeters: 100, timeSeconds: 14 }, 60)).toBeCloseTo(8.4, 10);
  });

  it('predicts the 100 m of real endurance runners from their 3 km far better than exponent 1.06', () => {
    // 3 km and 100 m times of 16 well-trained endurance runners, not used for the fit.
    // Supplementary file 1 of doi 10.3389/fphys.2026.1912310 (CC BY 4.0), 3 km rounded to 0.1 s.
    const runners = [[542.9, 12.7], [584.8, 13.48], [531.6, 13.02], [627.2, 13.69], [689.8, 14.03], [594, 12.22],
      [635, 13.42], [597.9, 12.77], [601.2, 13.64], [565.9, 13.21], [636.8, 12.07], [560.3, 12.95],
      [554.1, 13.08], [567.3, 12.66], [587.5, 13.52], [611.5, 13.11]];
    const medianError = (predict: (threeKm: number) => number) =>
      median(runners.map(([threeKm, hundred]) => Math.abs(predict(threeKm) / hundred - 1)));
    expect(medianError((time) => predictCurveTime({ distanceMeters: 3000, timeSeconds: time }, 100))).toBeLessThan(0.06);
    expect(medianError((time) => time * (100 / 3000) ** 1.06)).toBeGreaterThan(0.18);
  });
});

describe('several races', () => {
  it('weights each race by 1 / |ln(target / race)|^2.5', () => {
    const races = [race(800, 138), race(5000, 1200)];
    const weights = races.map((item) => Math.abs(Math.log(1500 / item.distanceMeters!)) ** -2.5);
    const logs = races.map((item) => Math.log(predictCurveTime(
      { distanceMeters: item.distanceMeters!, timeSeconds: item.timeSeconds! }, 1500)));
    const expected = Math.exp((weights[0] * logs[0] + weights[1] * logs[1]) / (weights[0] + weights[1]));
    expect(estimateRiegelTimeForDistance(races, 1500)).toBeCloseTo(expected, 8);
  });

  it('no longer lets a 200 m result distort the 3 km prediction', () => {
    const alone = estimateRiegelTimeForDistance([race(5000, 1080)], 3000)!;
    const withSprint = estimateRiegelTimeForDistance([race(5000, 1080), race(200, 27.5)], 3000)!;
    // The median of two 1.06 projections gave 9:17 against 10:28 for the 5 km alone.
    expect(Math.abs(withSprint / alone - 1)).toBeLessThan(0.005);
  });

  it('is independent of input order and does not count repeated distances double', () => {
    const races = [race(800, 138), race(5000, 1200), race(10000, 2520)];
    const expected = estimateRiegelTimeForDistance(races, 3000)!;
    expect(estimateRiegelTimeForDistance([...races].reverse(), 3000)).toBeCloseTo(expected, 10);
    expect(estimateRiegelTimeForDistance([...races, race(5000, 1260), race(5000, 1300)], 3000)).toBeCloseTo(expected, 10);
  });

  it('moves smoothly to the recorded time as the target nears a race distance', () => {
    const races = [race(16090, 4200), race(5000, 1190)];
    expect(estimateRiegelTimeForDistance(races, 16090)).toBe(4200);
    expect(estimateRiegelTimeForDistance(races, 16093.44)).toBeCloseTo(4200 * (16093.44 / 16090) ** 1.069, 3);
  });

  it('keeps exponent 1.10817 for the marathon', () => {
    const marathon = (races: RaceTime[]) =>
      estimateRaceOnlyPerformances(races).find((estimate) => estimate.distanceMeters === 42195)!;
    expect(marathon([race(5000, 1080), race(200, 27.5)]).estimatedTimeSeconds).toBeCloseTo(1080 * 8.439 ** 1.10817, 8);
    expect(marathon([race(21097.5, 5100)]).estimatedTimeSeconds).toBeCloseTo(5100 * 2 ** 1.10817, 8);
  });

  it('describes the method in both languages', () => {
    const estimate = (races: RaceTime[]) =>
      estimateRaceOnlyPerformances(races).find((item) => item.distanceMeters === 3000)!;
    const single = estimate([race(5000, 1080), race(5000, 1100)]);
    const several = estimate([race(5000, 1080), race(800, 138)]);
    expect([single.inputCount, single.confidenceLabel]).toEqual([1, 'low']);
    expect([several.inputCount, several.confidenceLabel]).toEqual([2, 'moderate']);
    expect(raceMethodLabel(single, 'nl')).toBe('Riegel per afstand');
    expect(raceMethodLabel(several, 'nl')).toBe('Riegel per afstand · dichtstbij telt zwaarst');
    expect(raceMethodLabel(several, 'en')).toBe('Riegel by distance · nearest counts most');
  });
});

describe('sprint and race-specific targets', () => {
  const targets = (races: RaceTime[] = [], inputs: PerformanceInputs = {}) =>
    analyzeTest(exampleTestSteps, defaultThresholdControls, 'advanced', races, exampleMaxLactateTest, 7, undefined, inputs).targets;
  const rows = (result: ReturnType<typeof targets>, id: string) => result.find((target) => target.id === id)!.times;
  const row = (result: ReturnType<typeof targets>, id: string, distance: number) =>
    rows(result, id).find((time) => time.distanceMeters === distance)!;

  it('sets race-specific repetitions at 82-88% of all-out speed: 1:12-1:17 for 400 m at 18:00', () => {
    const result = targets(exampleRaceTimes);
    for (const time of rows(result, 'race-resistance')) {
      const allOut = predictCurveTime({ distanceMeters: 5000, timeSeconds: 1080 }, time.distanceMeters);
      expect(time.timeFromSeconds).toBeCloseTo(allOut / 0.88, 8);
      expect(time.timeToSeconds).toBeCloseTo(allOut / 0.82, 8);
    }
    expect(Math.round(row(result, 'race-resistance', 400).timeFromSeconds)).toBe(72);
    expect(Math.round(row(result, 'race-resistance', 400).timeToSeconds)).toBe(77);
  });

  it('gives similar sprint targets with and without the matching race', () => {
    for (const distance of [60, 100, 200]) {
      const ratio = row(targets(), 'sprint', distance).timeFromSeconds /
        row(targets(exampleRaceTimes), 'sprint', distance).timeFromSeconds;
      expect(Math.abs(ratio - 1)).toBeLessThan(0.03);
    }
  });

  it.each([
    ['no races', [], {}],
    ['a 5 km race', exampleRaceTimes, {}],
    ['a measured aerobic speed', [], { aerobicSpeedKmh: 19 }],
    ['a measured top speed', [], { aerobicSpeedKmh: 19, sprintSpeedKmh: 24 }],
  ] as [string, RaceTime[], PerformanceInputs][])('keeps 200 m sprints faster than race-specific repetitions with %s', (_, races, inputs) => {
    const result = targets(races, inputs);
    expect(row(result, 'sprint', 200).speedFromKmh).toBeGreaterThan(row(result, 'race-resistance', 200).speedToKmh);
  });

  it('uses 1.33 x a measured vVO2max as all-out 100 m speed', () => {
    const time = row(targets([], { aerobicSpeedKmh: 20 }), 'sprint', 100);
    expect(time.speedFromKmh).toBeCloseTo(20 * 1.33 * 0.9, 2);
    expect(time.speedToKmh).toBeCloseTo(20 * 1.33 * 0.95, 2);
  });

  it('does not raise sprint targets when only LT1 is lower', () => {
    const points = toValidPoints(exampleTestSteps);
    const pair = (lt1: number) => ({ aerobic: { speedKmh: lt1 }, anaerobic: { speedKmh: 15.73 } }) as ThresholdPair;
    const sprint = (lt1: number) => generateTargetPaces(pair(lt1), points, 'advanced', [], 12)
      .find((target) => target.id === 'sprint')!.times;
    expect(sprint(11.5)).toEqual(sprint(14.8));
  });

  it('scales estimated targets to a lower measured top speed instead of dropping them', () => {
    const sprint = targets([], { aerobicSpeedKmh: 19, sprintSpeedKmh: 24 }).find((target) => target.id === 'sprint')!;
    expect(sprint.excludedDistances).toBeUndefined();
    expect(sprint.times.find((time) => time.distanceMeters === 100)!.speedToKmh).toBeCloseTo(24 * 0.95, 2);
    expect(Math.max(...sprint.times.map((time) => time.speedToKmh))).toBeLessThanOrEqual(24);
  });

  it('warns about a low lactate endpoint only when the targets depend on the test', () => {
    const points = toValidPoints(exampleTestSteps);
    const pair = { aerobic: { speedKmh: 14.76 }, anaerobic: { speedKmh: 15.73 } } as ThresholdPair;
    const warning = (races: RaceTime[]) => generateTargetPaces(pair, points, 'advanced', races, 5)
      .find((target) => target.id === 'sprint')!.warning;
    expect(warning([])).toBeDefined();
    expect(warning(exampleRaceTimes)).toBeUndefined();
  });
});

describe('LT1 baseline fallback', () => {
  const steps = (lactates: number[]): TestStep[] => lactates.map((lactate, index) =>
    ({ id: `s${index}`, step: index + 1, speedKmh: 10 + index, lactate }));
  const points = (lactates: number[]) => toValidPoints(steps(lactates));
  const baseline = (lactates: number[]) => calculateBaselineLactate(toReferenceDataPoints(points(lactates)));

  it('leaves tests with a normal baseline block unchanged', () => {
    expect(baseline([1, 1.1, 1.2, 1.7, 3, 6])).toBeCloseTo(1.1, 10);
    expect(baseline([1, 1.3, 1.6, 1.9, 2.2, 3.5, 6])).toBeCloseTo(1.6, 10);
    expect(calculateReferenceLt1(toValidPoints(exampleTestSteps), 'baseline_plus_04')?.intensity).toBe(14.76);
  });

  it('finds LT1 when lactate creeps up without a single 0.4 step', () => {
    expect(baseline([1, 1, 1.1, 1.3, 1.6, 1.95, 2.3])).toBeCloseTo(1.1, 10);
    expect(calculateReferenceLt1(points([1, 1, 1.1, 1.3, 1.6, 1.95, 2.3]), 'baseline_plus_04')).toBeDefined();
  });

  it('ignores a single high second stage', () => {
    const clean = [1, 1, 1, 1.1, 1.4, 2.2, 4, 7];
    const outlier = [1, 1.45, 1, 1.1, 1.4, 2.2, 4, 7];
    expect(baseline(outlier)).toBeCloseTo((1 + 1.45 + 1 + 1.1) / 4, 10);
    const lt1 = (values: number[]) => calculateReferenceLt1(points(values), 'baseline_plus_04')!.intensity!;
    expect(Math.abs(lt1(outlier) - lt1(clean))).toBeLessThan(0.5);
  });

  it('still reports no baseline when lactate rises from the second stage on, or never rises', () => {
    expect(baseline([1, 1.5, 1.6, 2, 3, 5])).toBeNull();
    expect(baseline([1.4, 1.5, 1.4, 1.6, 1.5, 1.7])).toBeNull();
  });
});
