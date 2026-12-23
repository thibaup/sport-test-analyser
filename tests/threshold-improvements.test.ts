import { describe, expect, it } from 'vitest';
import { exampleTestSteps } from '../src/data/exampleTest';
import { toValidPoints } from '../src/lib/curveFitting';
import {
  calculateBaselinePlusOne,
  calculateReferenceLt1,
  calculateReferenceLt2,
} from '../src/lib/referenceThresholds';
import type { TestStep } from '../src/types/lactate';

const demoPoints = toValidPoints(exampleTestSteps);

function staged(lactates: number[], speeds = lactates.map((_, index) => 10 + index)): TestStep[] {
  return lactates.map((lactate, index) => ({
    id: `threshold-${index}`,
    step: index + 1,
    speedKmh: speeds[index],
    lactate,
  }));
}

describe('reference threshold improvements', () => {
  it('distinguishes selected-LT1 modified D-Max from classic pre-rise modified D-Max', () => {
    const lt1 = calculateReferenceLt1(demoPoints, 'baseline_plus_04');
    expect(lt1?.intensity).toBe(14.76);
    expect(calculateReferenceLt2(demoPoints, 'dmax')?.intensity).toBe(14.28);
    const selectedLt1Dmax = calculateReferenceLt2(demoPoints, 'dmax_modified', lt1);
    const classicDmax = calculateReferenceLt2(demoPoints, 'dmax_first_rise');

    expect(classicDmax?.intensity).toBe(15.56);
    expect(selectedLt1Dmax?.intensity).toBe(15.73);
    expect(selectedLt1Dmax?.intensity).not.toBe(classicDmax?.intensity);
  });

  it('uses the exact polynomial maximum and preserves two-decimal public speeds', () => {
    const points = toValidPoints(staged([1.8, 1.9, 2, 2.4, 2.8, 3.8, 6]));
    const lt1 = calculateReferenceLt1(points, 'baseline_plus_04');
    const lt2 = calculateReferenceLt2(points, 'dmax_modified', lt1);

    expect(lt1?.intensity).toBe(13.16);
    expect(lt2?.intensity).toBe(14.72);
    expect(Number(lt2?.intensity?.toFixed(2))).toBe(lt2?.intensity);
  });

  it('calculates the post-nadir baseline plus 1.0 crossing', () => {
    const crossing = calculateBaselinePlusOne(demoPoints);
    expect(crossing?.lactate).toBe(2.88);
    expect(crossing?.intensity).toBeGreaterThan(12.9);
  });

  it('requires a rise strictly greater than 0.4 for the classic anchor', () => {
    const points = toValidPoints(staged([1, 1, 1.4, 1.6, 2.2, 3.2]));
    expect(calculateReferenceLt2(points, 'dmax_first_rise')).toBeDefined();
    expect(calculateReferenceLt2(toValidPoints(staged([1, 1, 1.4, 1.5])), 'dmax_first_rise')).toBeUndefined();
  });

  it('uses inclusive 0.4 rise comparisons with the shared floating-point tolerance', () => {
    const points = toValidPoints(staged([1, 1, 1.4 - 5e-11, 1.6, 2.2, 3.2]));
    const lt1 = calculateReferenceLt1(points, 'baseline_plus_04');
    expect(lt1).toBeDefined();
  });
});
