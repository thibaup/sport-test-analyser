import { describe, expect, it } from 'vitest';
import { defaultThresholdControls, exampleMaxLactateTest, exampleRaceTimes, exampleTestSteps } from '../src/data/exampleTest';
import { analyzeTest } from '../src/lib/analysisEngine';
import { targetWindowText } from '../src/lib/conversions';
import { applyTimeOverrides, createEmptyTimeOverrides, updateTargetOverride } from '../src/lib/timeOverrides';
import { toValidPoints } from '../src/lib/curveFitting';
import { calculateSpeedProfile, eightMinuteMarker } from '../src/lib/performanceInputs';
import type { ZoneProfile } from '../src/types/lactate';

const demo = (profile: ZoneProfile = 'advanced') =>
  analyzeTest(exampleTestSteps, defaultThresholdControls, profile, exampleRaceTimes, exampleMaxLactateTest);

describe('speed and protocol inputs', () => {
  it('uses direct aerobic speed before ramp peak and uses the selected fraction of reserve', () => {
    const measurements = { aerobicSpeedKmh: 18, sprintSpeedKmh: 30, rampPeakKmh: 22 };
    expect(calculateSpeedProfile(measurements)).toMatchObject({
      aerobicSource: 'measured', reserveKmh: 12, intervalSpeedKmh: 21, intervalDistanceMeters: 87.5,
    });
    expect(calculateSpeedProfile({ ...measurements, reservePercent: 50 }).intervalSpeedKmh).toBe(24);
    expect(calculateSpeedProfile({ rampPeakKmh: 20 })).toMatchObject({ aerobicSource: 'ramp', aerobicSpeedKmh: 19 });
  });

  it('withholds invalid speed prescriptions', () => {
    const invalid = calculateSpeedProfile({ aerobicSpeedKmh: 18, sprintSpeedKmh: 17 });
    expect(invalid.conflict).toBe(true);
    expect(invalid.intervalSpeedKmh).toBeUndefined();
    expect(calculateSpeedProfile({ aerobicSpeedKmh: 18, sprintSpeedKmh: 30, reservePercent: 110 }).intervalSpeedKmh)
      .toBeUndefined();
  });

  it('keeps the eight-minute result separate and requires every stage to match', () => {
    const points = toValidPoints(exampleTestSteps).map(p => ({ ...p, durationSeconds: 480 }));
    expect(eightMinuteMarker(points)?.intensity).toBeCloseTo(15.25, 2);
    points[2].durationSeconds = 300;
    expect(eightMinuteMarker(points)).toBeUndefined();
    expect(demo().eightMinuteMarker).toBeUndefined();
  });
});

describe('combined analysis', () => {
  it.each(['beginner', 'intermediate', 'advanced'] as const)('respects both thresholds after %s scaling', profile => {
    const { targets } = demo(profile);
    for (const id of ['easy-intervals', 'extensive']) {
      const group = targets.find(item => item.id === id)!;
      expect(group.times.length + (group.excludedDistances?.length ?? 0)).toBeGreaterThan(0);
      for (const time of group.times) {
        expect(time.bounded).toBe(true);
        const fast = 3.6 * time.distanceMeters / time.timeFromSeconds;
        const slow = 3.6 * time.distanceMeters / time.timeToSeconds;
        expect(fast).toBeLessThanOrEqual((id === 'extensive' ? 15.73 : 14.76) + 1e-8);
        if (id === 'extensive') expect(slow).toBeGreaterThanOrEqual(14.76 - 1e-8);
      }
    }
  });

  it('rounds visible 200 m intervals inwards and divides projected sprint times by speed fractions', () => {
    const { targets } = demo();
    const row = (id: string) => targets.find(item => item.id === id)!.times.find(t => t.distanceMeters === 200)!;
    expect(targetWindowText(row('easy-intervals'))).toEqual(['0:49', '0:49']);
    expect(targetWindowText(row('extensive'))).toEqual(['0:46', '0:47']);
    expect(targetWindowText(row('sprint'))).toEqual(['0:30.85', '0:32.56']);
    const projection = 1080 * (1500 / 5000) ** 1.101 * (800 / 1500) ** 1.145 * (400 / 800) ** 1.14 * (200 / 400) ** 1.113;
    expect(row('sprint').timeFromSeconds).toBeCloseTo(projection / 0.95, 8);
    expect(row('sprint').timeToSeconds).toBeCloseTo(projection / 0.90, 8);
  });

  it('keeps a subsecond sprint edit and clears it when the displayed value is restored', () => {
    const analysis = demo();
    const row = analysis.targets.find(g => g.id === 'sprint')!.times.find(t => t.distanceMeters === 200)!;
    const edits = updateTargetOverride(createEmptyTimeOverrides(), 'sprint', 200, 'timeFromSeconds', 30.95, row);
    const updated = applyTimeOverrides(analysis, edits);
    const changed = updated.targets.find(g => g.id === 'sprint')!.times.find(t => t.distanceMeters === 200)!;
    expect(targetWindowText(changed)).toEqual(['0:30.95', '0:32.56']);
    expect(updateTargetOverride(edits, 'sprint', 200, 'timeFromSeconds', 30.85, row).targetTimes).toEqual({});
  });

  it('uses the specific race models with lactate data and preserves the exact half marathon', () => {
    const half = { id: 'half', distanceMeters: 21097.5, timeSeconds: 5100 };
    const predictions = (races = exampleRaceTimes, weeklyKm?: number) =>
      analyzeTest(exampleTestSteps, defaultThresholdControls, 'advanced', races, exampleMaxLactateTest, 7,
        undefined, { weeklyKm }).raceEstimates;
    const marathon = (results: ReturnType<typeof predictions>) => results.find(r => r.distanceMeters === 42195)!;
    expect(marathon(predictions()).predictionModel).toBe('marathon_calibrated');
    expect(marathon(predictions(exampleRaceTimes, 60)).predictionModel).toBe('marathon_one');
    const withHalf = predictions([...exampleRaceTimes, half], 60);
    expect(marathon(withHalf).predictionModel).toBe('marathon_two');
    expect(withHalf.find(r => r.distanceMeters === 21097.5)).toMatchObject({ observed: true, estimatedTimeSeconds: 5100 });
  });
});
