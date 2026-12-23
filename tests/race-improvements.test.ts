import { describe, expect, it } from 'vitest';
import { estimateRaceOnlyPerformances, estimateRiegelPerformances } from '../src/lib/raceCalculations';
import type { RaceTime } from '../src/types/lactate';

const marathon = (races: RaceTime[], weeklyKm?: number) =>
  estimateRaceOnlyPerformances(races, weeklyKm).find((estimate) => estimate.distanceMeters === 42195)!;
const fiveKm = (races: RaceTime[]) =>
  estimateRaceOnlyPerformances(races).find((estimate) => estimate.distanceMeters === 5000)!;

describe('race-only performance estimates', () => {
  it('uses the longest qualifying race and exponent 1.10817 without weekly distance', () => {
    const result = marathon([
      { id: 'five', distanceMeters: 5000, timeSeconds: 1200 },
      { id: 'half', distanceMeters: 21097.5, timeSeconds: 5700 },
      { id: 'irrelevant', distanceMeters: 15000, timeSeconds: 3500 },
    ]);
    expect(result.estimatedTimeSeconds).toBeCloseTo(5700 * (42195 / 21097.5) ** 1.10817, 10);
    expect(result.predictionModel).toBe('marathon_calibrated');
    expect(result.inputCount).toBe(1);
  });

  it('uses the Vickers-Vertosick one-race formula with weekly mileage', () => {
    const weeklyKm = 64;
    const distance = 10000;
    const seconds = 2400;
    const miles = weeklyKm / 1.609344;
    const velocity = 42195 / (seconds * (42195 / distance) ** 1.07);
    const expected = 42195 / (0.16018617 + 0.83076202 * velocity + 0.06423826 * miles / 10);
    const result = marathon([{ id: 'ten', distanceMeters: distance, timeSeconds: seconds }], weeklyKm);
    expect(result.estimatedTimeSeconds).toBeCloseTo(expected, 10);
    expect(result.predictionModel).toBe('marathon_one');
  });

  it('uses the two longest distinct qualifying distances in the two-race formula', () => {
    const races = [
      { id: 'five', distanceMeters: 5000, timeSeconds: 1200 },
      { id: 'ten', distanceMeters: 10000, timeSeconds: 2500 },
      { id: 'ten-slower', distanceMeters: 10000, timeSeconds: 2520 },
    ];
    const weeklyKm = 48;
    const miles = weeklyKm / 1.609344;
    const k = Math.log(2500 / 1200) / Math.log(10000 / 5000);
    const exponent = 1.4510756 - 0.23797948 * k - 0.01410023 * miles / 10;
    const expected = 2500 * (42195 / 10000) ** exponent;
    const result = marathon(races, weeklyKm);
    expect(result.estimatedTimeSeconds).toBeCloseTo(expected, 10);
    expect(result.predictionModel).toBe('marathon_two');
    expect(result.inputCount).toBe(2);
  });

  it('falls back to the one-race model when a two-race pair is inconsistent', () => {
    const races = [
      { id: 'five', distanceMeters: 5000, timeSeconds: 1800 },
      { id: 'ten', distanceMeters: 10000, timeSeconds: 1500 },
    ];
    const result = marathon(races, 40);
    expect(result.predictionModel).toBe('marathon_one');
    expect(Number.isFinite(result.estimatedTimeSeconds)).toBe(true);
  });

  it('uses the nearer intermediate race for a missing 5 km only with one marathon and one intermediate', () => {
    const races = [
      { id: 'marathon', distanceMeters: 42195, timeSeconds: 3 * 3600 },
      { id: 'ten-mile', distanceMeters: 16090, timeSeconds: 4200 },
    ];
    const result = fiveKm(races);
    expect(result.estimatedTimeSeconds).toBeCloseTo(4200 * (10000 / 16090) ** 1.069 * (5000 / 10000) ** 1.058, 8);
    expect(result.predictionModel).toBe('nearer_5k');
    expect(result.inputCount).toBe(1);
  });

  it('keeps observed marathon and 5 km times unchanged and leaves general Riegel unchanged', () => {
    const races = [
      { id: 'five', distanceMeters: 5000, timeSeconds: 1234 },
      { id: 'marathon', distanceMeters: 42195, timeSeconds: 15000 },
      { id: 'half', distanceMeters: 21097.5, timeSeconds: 7000 },
    ];
    const general = estimateRiegelPerformances(races);
    const raceOnly = estimateRaceOnlyPerformances(races);
    expect(raceOnly.find((estimate) => estimate.distanceMeters === 5000)?.estimatedTimeSeconds).toBe(1234);
    expect(raceOnly.find((estimate) => estimate.distanceMeters === 42195)?.estimatedTimeSeconds).toBe(15000);
    expect(raceOnly.filter((estimate) => estimate.distanceMeters !== 5000 && estimate.distanceMeters !== 42195)).toEqual(
      general.filter((estimate) => estimate.distanceMeters !== 5000 && estimate.distanceMeters !== 42195),
    );
  });

  it('does not use the nearer 5 km adjustment when extra races are present', () => {
    const races = [
      { id: 'marathon', distanceMeters: 42195, timeSeconds: 3 * 3600 },
      { id: 'ten-mile', distanceMeters: 16090, timeSeconds: 4200 },
      { id: 'extra', distanceMeters: 15000, timeSeconds: 3900 },
    ];
    expect(fiveKm(races).predictionModel).toBeUndefined();
  });
});
