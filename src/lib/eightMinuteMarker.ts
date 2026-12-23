import type { ValidTestPoint } from '../types/lactate';
import { calculateBaselinePlusOne } from './referenceThresholds';

export function eightMinuteMarker(points: ValidTestPoint[]) {
  // Stage durations can be recorded or calculated from distance and speed.
  if (!points.length || !points.every(p => p.durationSeconds != null && Math.round(p.durationSeconds) === 480)) {
    return undefined;
  }
  return calculateBaselinePlusOne(points);
}
