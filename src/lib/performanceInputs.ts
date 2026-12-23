import type { PerformanceInputs, SpeedProfile, ValidTestPoint } from '../types/lactate';
import { isFiniteNumber, round } from './conversions';
import { calculateBaselinePlusOne } from './referenceThresholds';

function positive(value?: number) {
  return isFiniteNumber(value) && value > 0 ? value : undefined;
}

export function calculateSpeedProfile(inputs: PerformanceInputs): SpeedProfile {
  const measured = positive(inputs.aerobicSpeedKmh);
  const ramp = positive(inputs.rampPeakKmh);
  // Only for the separate, continuous +1 km/h per minute test to exhaustion.
  const mas = measured ?? (ramp === undefined ? undefined : round(0.8348 * ramp + 2.308, 2));
  const mss = positive(inputs.sprintSpeedKmh);
  const profile: SpeedProfile = {
    aerobicSource: measured ? 'measured' : ramp ? 'ramp' : undefined,
    aerobicSpeedKmh: mas,
    sprintSpeedKmh: mss,
  };
  if (!mas || !mss) return profile;
  if (mss <= mas) return { ...profile, conflict: true };
  const reserve = mss - mas;
  const percent = inputs.reservePercent ?? 25;
  profile.reserveKmh = round(reserve, 2);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return profile;
  const speed = mas + reserve * percent / 100;
  return { ...profile, reservePercent: percent, intervalSpeedKmh: round(speed, 2),
    intervalDistanceMeters: round(speed / 3.6 * 15, 1) };
}

export function eightMinuteMarker(points: ValidTestPoint[]) {
  // Stage durations can be recorded or calculated from distance and speed.
  if (!points.length || !points.every(p => p.durationSeconds != null && Math.round(p.durationSeconds) === 480)) {
    return undefined;
  }
  return calculateBaselinePlusOne(points);
}
