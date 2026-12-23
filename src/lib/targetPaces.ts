import type {
  RaceEstimate,
  RaceTime,
  SpeedProfile,
  TargetDistanceTime,
  TargetPaceCategory,
  TargetRecoveryType,
  ThresholdPair,
  ValidTestPoint,
  ZoneProfile,
} from '../types/lactate';
import { clamp, round, speedToPaceSecondsPerKm, timeForDistanceSeconds } from './conversions';
import {
  bestObservedRaceTime,
  calculateRiegelBlendWeight,
  estimateRaceOnlyPerformances,
  estimateRiegelTimeForDistance,
  predictCurveTime,
  usableRaceTimes,
  type UsableRaceTime,
} from './raceCalculations';
import { estimateVvo2Speed } from './trainingZones';

type AnchorId = 'aerobic' | 'anaerobic' | 'vvo2';

type CategoryBase = {
  id: string;
  name: string;
  purpose: string;
  distancesMeters: number[];
  volumeFromMeters: number;
  volumeToMeters: number;
  minReps: number;
  maxReps: number;
  maxRepSpread: number;
  recoveryType: TargetRecoveryType;
  recoveryBaseSeconds: number;
  recoveryPerMeter: number;
  recoveryTimeRatio?: number;
};

/** Speed relative to a threshold or vVO2, corrected for the length of the repetition. */
type AnchoredCategory = CategoryBase & {
  anchor: AnchorId;
  intensityFrom: number;
  intensityTo: number;
  referenceDistanceMeters: number;
  fatigueExponent: number;
  correctionMin: number;
  correctionMax: number;
};

/** Speed as a fraction of the runner's all-out speed over the same distance. */
type AllOutCategory = CategoryBase & { allOutFrom: number; allOutTo: number };

type TargetCategoryConfig = AnchoredCategory | AllOutCategory;
type SpeedRange = { fromKmh: number; toKmh: number; formula: string };

/**
 * All-out 100 m speed relative to vVO2max, used only without race results.
 * Measured: median of 22 endurance runners (1.18-1.51; doi 10.3389/fphys.2026.1912310).
 * Estimated from the lactate test: that estimate runs about 13% below a treadmill value, so its ratio is higher.
 * Those runners gave 1.49-1.59; the race distance curve gives 1.39-1.47. 1.45 keeps the targets on the careful side.
 */
const hundredMeterRatio = { measured: 1.33, estimated: 1.45 };

const targetCategories: TargetCategoryConfig[] = [
  {
    id: 'easy-intervals',
    name: 'Easy aerobic intervals',
    purpose: 'Low-pressure repeats for rhythm, mechanics, and aerobic control below the first threshold.',
    anchor: 'aerobic',
    intensityFrom: 0.94,
    intensityTo: 1.0,
    referenceDistanceMeters: 1000,
    fatigueExponent: 0.025,
    correctionMin: 0.96,
    correctionMax: 1.08,
    distancesMeters: [200, 300, 400, 600, 800, 1000, 1200, 1600],
    volumeFromMeters: 3200,
    volumeToMeters: 6400,
    minReps: 4,
    maxReps: 16,
    maxRepSpread: 3,
    recoveryType: 'easyJog',
    recoveryBaseSeconds: 20,
    recoveryPerMeter: 0.06,
  },
  {
    id: 'extensive',
    name: 'Extensive intervals',
    purpose: 'Controlled aerobic interval volume between aerobic threshold and LT2 without forcing lactate too high.',
    anchor: 'anaerobic',
    intensityFrom: 0.9,
    intensityTo: 0.97,
    referenceDistanceMeters: 1000,
    fatigueExponent: 0.03,
    correctionMin: 0.95,
    correctionMax: 1.1,
    distancesMeters: [200, 300, 400, 600, 800, 1000, 1200, 1600],
    volumeFromMeters: 3600,
    volumeToMeters: 7600,
    minReps: 4,
    maxReps: 18,
    maxRepSpread: 3,
    recoveryType: 'jog',
    recoveryBaseSeconds: 30,
    recoveryPerMeter: 0.095,
  },
  {
    id: 'threshold',
    name: 'Threshold intervals',
    purpose: 'Cruise-style work around LT2 with controlled lactate, short recoveries, and sustainable total volume.',
    anchor: 'anaerobic',
    intensityFrom: 0.985,
    intensityTo: 1.025,
    referenceDistanceMeters: 1000,
    fatigueExponent: 0.025,
    correctionMin: 0.96,
    correctionMax: 1.08,
    distancesMeters: [400, 600, 800, 1000, 1200, 1600, 2000],
    volumeFromMeters: 3000,
    volumeToMeters: 6400,
    minReps: 2,
    maxReps: 10,
    maxRepSpread: 2,
    recoveryType: 'easyJog',
    recoveryBaseSeconds: 25,
    recoveryPerMeter: 0.065,
  },
  {
    id: 'vo2max',
    name: 'VO2max intervals',
    purpose: 'Distance-specific repeats near estimated vVO2 with fatigue correction to avoid making long reps too aggressive.',
    anchor: 'vvo2',
    intensityFrom: 0.96,
    intensityTo: 1.03,
    referenceDistanceMeters: 800,
    fatigueExponent: 0.06,
    correctionMin: 0.94,
    correctionMax: 1.12,
    distancesMeters: [300, 400, 500, 600, 800, 1000, 1200],
    volumeFromMeters: 2400,
    volumeToMeters: 5000,
    minReps: 3,
    maxReps: 10,
    maxRepSpread: 2,
    recoveryType: 'jog',
    recoveryBaseSeconds: 25,
    recoveryPerMeter: 0.08,
    recoveryTimeRatio: 0.45,
  },
  {
    id: 'race-resistance',
    name: 'Race-specific resistance',
    purpose: 'Fast controlled reps above threshold for speed endurance, lactate tolerance, and finishing strength.',
    // A coaching choice, not a fitted value: matches the earlier 1:12-1:17 for 400 m at a 5 km best of 18:00.
    allOutFrom: 0.82,
    allOutTo: 0.88,
    distancesMeters: [200, 300, 400, 500, 600],
    volumeFromMeters: 1400,
    volumeToMeters: 3000,
    minReps: 2,
    maxReps: 8,
    maxRepSpread: 2,
    recoveryType: 'walkJog',
    recoveryBaseSeconds: 120,
    recoveryPerMeter: 0.48,
  },
  {
    id: 'sprint',
    name: 'Sprint / neuromuscular speed',
    purpose: 'Very fast, low-volume running for mechanics, stiffness, and recruitment. Full recovery matters more than volume.',
    allOutFrom: 0.9,
    allOutTo: 0.95,
    distancesMeters: [60, 80, 100, 120, 150, 200],
    volumeFromMeters: 360,
    volumeToMeters: 900,
    minReps: 3,
    maxReps: 8,
    maxRepSpread: 2,
    recoveryType: 'full',
    recoveryBaseSeconds: 120,
    recoveryPerMeter: 1.2,
  },
];

const profileSettings: Record<ZoneProfile, { intensityShift: number; volumeMultiplier: number }> = {
  beginner: { intensityShift: -0.012, volumeMultiplier: 0.82 },
  intermediate: { intensityShift: 0, volumeMultiplier: 1 },
  advanced: { intensityShift: 0.01, volumeMultiplier: 1.12 },
};

export function generateTargetPaces(
  thresholds: ThresholdPair,
  points: ValidTestPoint[],
  profile: ZoneProfile,
  raceTimes: RaceTime[] = [],
  lactateMaxOverride?: number,
  profileSpeeds: SpeedProfile = {},
): TargetPaceCategory[] {
  const aerobic = thresholds.aerobic?.speedKmh;
  const anaerobic = thresholds.anaerobic?.speedKmh;
  if (!aerobic || !anaerobic || anaerobic <= aerobic || points.length < 4) return [];

  const maxTested = Math.max(...points.map((point) => point.speedKmh));
  const maxLactate = lactateMaxOverride ?? Math.max(...points.map((point) => point.lactate));
  const vvo2 = profileSpeeds.aerobicSpeedKmh ?? estimateVvo2Speed(anaerobic, maxTested, maxLactate);
  const measuredTopSpeed = profileSpeeds.conflict ? undefined : profileSpeeds.sprintSpeedKmh;
  const fallbackHundred = estimateAllOutHundred(vvo2, profileSpeeds.aerobicSpeedKmh !== undefined, measuredTopSpeed);
  const profileSetting = profileSettings[profile];
  const hasRaceEvidence = usableRaceTimes(raceTimes).length > 0;

  const anchors: Record<AnchorId, number> = { aerobic, anaerobic, vvo2 };

  return targetCategories.map((category) => {
    const allOut = isAllOutCategory(category);
    const speedFloor = category.id === 'extensive' ? aerobic : 0;
    const speedCeiling = category.id === 'easy-intervals' ? aerobic
      : category.id === 'extensive' ? anaerobic
      : allOut ? measuredTopSpeed ?? Infinity : Infinity;
    const excludedDistances: number[] = [];
    const times: TargetDistanceTime[] = [];
    for (const distance of category.distancesMeters) {
      const range = allOut
        ? allOutSpeedRange(category, distance, raceTimes, fallbackHundred)
        : anchoredSpeedRange(category, distance, anchors[category.anchor], profileSetting.intensityShift);
      const time = calculateDistanceRecommendation(
        distance,
        range,
        category,
        profileSetting.volumeMultiplier,
        speedFloor,
        speedCeiling,
      );
      if (time) times.push(time);
      else excludedDistances.push(distance);
    }
    const minSpeed = times.length ? Math.min(...times.map(time => speedFromTime(time.distanceMeters, time.timeToSeconds))) : 0;
    const maxSpeed = times.length ? Math.max(...times.map(time => speedFromTime(time.distanceMeters, time.timeFromSeconds))) : 0;
    const warning =
      (allOut ? !hasRaceEvidence : category.anchor === 'vvo2') && maxLactate < 6
        ? 'Fast targets need caution because the test may not have reached a high lactate endpoint.'
        : undefined;

    return {
      id: category.id,
      name: category.name,
      purpose: category.purpose,
      speedFromKmh: round(minSpeed, 2),
      speedToKmh: round(maxSpeed, 2),
      paceFromSecondsPerKm: speedToPaceSecondsPerKm(maxSpeed) ?? 0,
      paceToSecondsPerKm: speedToPaceSecondsPerKm(minSpeed) ?? 0,
      recovery: 'Distance-specific',
      repetitions: 'Distance-specific',
      totalVolume: 'Distance-specific',
      formula: allOut ? allOutFormula(category, hasRaceEvidence) : anchoredFormula(category, profileSetting.intensityShift),
      times,
      excludedDistances: excludedDistances.length ? excludedDistances : undefined,
      warning,
    };
  });
}

function isAllOutCategory(category: TargetCategoryConfig): category is AllOutCategory {
  return 'allOutFrom' in category;
}

function shiftedIntensity(category: AnchoredCategory, shift: number): { from: number; to: number } {
  const from = Math.max(0.1, category.intensityFrom + shift);
  return { from, to: Math.max(from + 0.02, category.intensityTo + shift) };
}

function anchoredFormula(category: AnchoredCategory, shift: number): string {
  const { from, to } = shiftedIntensity(category, shift);
  return `Anchor ${category.anchor} x ${from.toFixed(3)}-${to.toFixed(3)} x (distance/${category.referenceDistanceMeters}m)^-${category.fatigueExponent.toFixed(3)}`;
}

function allOutFormula(category: AllOutCategory, hasRaceEvidence: boolean): string {
  const source = hasRaceEvidence
    ? 'best same-distance result, else distance-specific Riegel with the nearest race weighted most'
    : 'estimated from vVO2 because no race time was entered';
  return `All-out speed at the distance x ${category.allOutFrom.toFixed(2)}-${category.allOutTo.toFixed(2)}. All-out speed: ${source}`;
}

function anchoredSpeedRange(category: AnchoredCategory, distanceMeters: number, anchorKmh: number, shift: number): SpeedRange {
  const { from, to } = shiftedIntensity(category, shift);
  const correction = clamp(
    (distanceMeters / category.referenceDistanceMeters) ** -category.fatigueExponent,
    category.correctionMin,
    category.correctionMax,
  );
  const fromKmh = Math.max(1, anchorKmh * from * correction);
  return {
    fromKmh,
    toKmh: Math.max(fromKmh + 0.1, anchorKmh * to * correction),
    formula: `Speed = ${category.anchor} × intensity × ${correction.toFixed(4)}`,
  };
}

function allOutSpeedRange(
  category: AllOutCategory,
  distanceMeters: number,
  raceTimes: RaceTime[],
  fallbackHundred: UsableRaceTime,
): SpeedRange {
  const observed = bestObservedRaceTime(raceTimes, distanceMeters);
  const projected = observed ?? estimateRiegelTimeForDistance(raceTimes, distanceMeters);
  const allOutKmh = speedFromTime(distanceMeters, projected ?? predictCurveTime(fallbackHundred, distanceMeters));
  const source = observed !== undefined ? 'Observed best' : projected !== undefined ? 'Distance-specific Riegel' : 'All-out speed from vVO2';
  return {
    fromKmh: allOutKmh * category.allOutFrom,
    toKmh: allOutKmh * category.allOutTo,
    formula: `${source} × ${Math.round(category.allOutFrom * 100)}–${Math.round(category.allOutTo * 100)}% speed`,
  };
}

/** Stand-in for a race result: an estimated all-out 100 m, never faster than a measured top speed. */
function estimateAllOutHundred(vvo2Kmh: number, vvo2Measured: boolean, topSpeedKmh = Infinity): UsableRaceTime {
  const speed = Math.min(vvo2Kmh * (vvo2Measured ? hundredMeterRatio.measured : hundredMeterRatio.estimated), topSpeedKmh);
  return { distanceMeters: 100, timeSeconds: timeForDistanceSeconds(100, speed) };
}

function calculateDistanceRecommendation(
  distanceMeters: number,
  range: SpeedRange,
  category: TargetCategoryConfig,
  volumeMultiplier: number,
  speedFloor = 0,
  speedCeiling = Infinity,
): TargetDistanceTime | undefined {
  let { formula } = range;
  // Apply bounds last. A disjoint range cannot produce a valid recommendation.
  const speedFrom = Math.max(speedFloor, range.fromKmh);
  const speedTo = Math.min(speedCeiling, range.toKmh);
  if (!(speedTo >= speedFrom && speedFrom > 0) || !Number.isFinite(speedTo)) return undefined;
  if (speedFloor > 0) formula += `, min ${speedFloor} km/h`;
  if (Number.isFinite(speedCeiling)) formula += `, max ${speedCeiling} km/h`;
  const fastTime = timeForDistanceSeconds(distanceMeters, speedTo);
  const controlledTime = timeForDistanceSeconds(distanceMeters, speedFrom);
  const avgTime = (fastTime + controlledTime) / 2;
  const reps = calculateRepetitions(distanceMeters, category, volumeMultiplier);
  const recoverySeconds = roundToNearestFive(
    category.recoveryBaseSeconds + distanceMeters * category.recoveryPerMeter + avgTime * (category.recoveryTimeRatio ?? 0),
  );

  return {
    distanceMeters,
    bounded: speedFloor > 0 || Number.isFinite(speedCeiling),
    displayDecimals: category.id === 'sprint' ? 2 : undefined,
    timeFromSeconds: fastTime,
    timeToSeconds: controlledTime,
    speedFromKmh: round(speedFrom, 2),
    speedToKmh: round(speedTo, 2),
    paceFromSecondsPerKm: speedToPaceSecondsPerKm(speedTo) ?? 0,
    paceToSecondsPerKm: speedToPaceSecondsPerKm(speedFrom) ?? 0,
    repetitionsFrom: reps.from,
    repetitionsTo: reps.to,
    recoverySeconds,
    recoveryType: category.recoveryType,
    totalVolumeMetersFrom: reps.from * distanceMeters,
    totalVolumeMetersTo: reps.to * distanceMeters,
    explanation: distanceUseExplanation(category.id, distanceMeters),
    formula,
  };
}

function speedFromTime(distanceMeters: number, timeSeconds: number): number {
  return (distanceMeters / 1000 / timeSeconds) * 3600;
}

function calculateRepetitions(
  distanceMeters: number,
  category: TargetCategoryConfig,
  volumeMultiplier: number,
): { from: number; to: number } {
  const minVolume = category.volumeFromMeters * volumeMultiplier;
  const maxVolume = category.volumeToMeters * volumeMultiplier;
  const from = clamp(Math.ceil(minVolume / distanceMeters), category.minReps, category.maxReps);
  const rawTo = clamp(Math.floor(maxVolume / distanceMeters), from, category.maxReps);
  const to = Math.min(rawTo, from + category.maxRepSpread);
  return { from, to };
}

function distanceUseExplanation(categoryId: string, distanceMeters: number): string {
  if (categoryId === 'sprint') {
    if (distanceMeters <= 80) return 'Pure acceleration and posture without meaningful lactate load.';
    if (distanceMeters <= 120) return 'Fast mechanics, stiffness, and top-speed exposure with full recovery.';
    return 'Speed endurance while keeping the session low-volume and high-quality.';
  }
  if (categoryId === 'race-resistance') {
    if (distanceMeters <= 300) return 'Useful for sharpening, closing speed, and pace changes.';
    if (distanceMeters <= 500) return 'Strong speed-endurance stimulus for middle-distance and 5K ability.';
    return 'Demanding resistance rep; best when the athlete already tolerates fast work.';
  }
  if (categoryId === 'vo2max') {
    if (distanceMeters <= 400) return 'Raises oxygen uptake with less local muscular fatigue.';
    if (distanceMeters <= 800) return 'Core VO2max distance: enough duration without excessive slowing.';
    return 'Long VO2max rep; fatigue correction keeps it realistic and repeatable.';
  }
  if (categoryId === 'threshold') {
    if (distanceMeters <= 600) return 'Short cruise rep for rhythm, control, and low recovery cost.';
    if (distanceMeters <= 1200) return 'Classic threshold interval for accumulating controlled work.';
    return 'Long threshold rep for stamina; pace should stay sustainable.';
  }
  if (categoryId === 'extensive') {
    if (distanceMeters <= 400) return 'Technique-friendly aerobic repetition with modest lactate pressure.';
    if (distanceMeters <= 1000) return 'Main aerobic interval distance for building repeatable rhythm.';
    return 'Long aerobic interval for endurance without drifting into race effort.';
  }
  if (distanceMeters <= 400) return 'Low-risk rhythm work, drills, and economy at controlled speed.';
  if (distanceMeters <= 1000) return 'Aerobic control and relaxed mechanics over repeatable reps.';
  return 'Long controlled aerobic repetition for pacing discipline.';
}

function roundToNearestFive(value: number): number {
  return Math.max(15, Math.round(value / 5) * 5);
}

export function estimateRacePerformances(
  thresholds: ThresholdPair,
  points: ValidTestPoint[],
  raceTimes: RaceTime[] = [],
  lactateMaxOverride?: number,
  weeklyKm?: number,
  aerobicSpeedKmh?: number,
): RaceEstimate[] {
  const raceEstimates = estimateRaceOnlyPerformances(raceTimes, weeklyKm);
  const lactateEstimates = estimateLactateRacePerformances(
    thresholds,
    points,
    lactateMaxOverride,
    aerobicSpeedKmh,
  );
  if (raceEstimates.length === 0) return lactateEstimates;
  if (lactateEstimates.length === 0) return raceEstimates;

  const inputs = usableRaceTimes(raceTimes);
  const maxProvidedDistance = Math.max(
    ...inputs.map((input) => input.distanceMeters),
  );
  const lactateByDistance = new Map(
    lactateEstimates.map((estimate) => [estimate.distanceMeters, estimate]),
  );

  return raceEstimates.map((riegelEstimate) => {
    const lactateEstimate = lactateByDistance.get(riegelEstimate.distanceMeters);
    if (
      riegelEstimate.predictionModel ||
      !lactateEstimate ||
      riegelEstimate.distanceMeters <= maxProvidedDistance
    ) {
      return riegelEstimate;
    }

    const riegelWeight = calculateRiegelBlendWeight(
      riegelEstimate.distanceMeters,
      inputs,
    );
    const lactateWeight = 1 - riegelWeight;
    const estimatedTimeSeconds =
      riegelEstimate.estimatedTimeSeconds * riegelWeight +
      lactateEstimate.estimatedTimeSeconds * lactateWeight;
    const speedKmh =
      (riegelEstimate.distanceMeters / 1000 / estimatedTimeSeconds) * 3600;

    return {
      ...lactateEstimate,
      estimatedTimeSeconds,
      estimatedPaceSecondsPerKm: speedToPaceSecondsPerKm(speedKmh) ?? 0,
      method: `Distance-weighted blend: Riegel ${Math.round(riegelWeight * 100)}% + lactate model ${Math.round(lactateWeight * 100)}%`,
      source: 'blended' as const,
      inputCount: riegelEstimate.inputCount,
      confidenceLabel:
        riegelEstimate.confidenceLabel === 'moderate' &&
        lactateEstimate.confidenceLabel === 'moderate'
          ? 'moderate'
          : 'low',
    };
  });
}

function estimateLactateRacePerformances(
  thresholds: ThresholdPair,
  points: ValidTestPoint[],
  lactateMaxOverride?: number,
  aerobicSpeedKmh?: number,
): RaceEstimate[] {
  const aerobic = thresholds.aerobic?.speedKmh;
  const anaerobic = thresholds.anaerobic?.speedKmh;
  if (!aerobic || !anaerobic || anaerobic <= aerobic || points.length < 5) return [];
  const maxTested = Math.max(...points.map((point) => point.speedKmh));
  const maxLactate = lactateMaxOverride ?? Math.max(...points.map((point) => point.lactate));
  const vvo2 = aerobicSpeedKmh ?? estimateVvo2Speed(anaerobic, maxTested, maxLactate);
  const vdot = oxygenCost((vvo2 * 1000) / 60);
  const enduranceScore = clamp((aerobic / anaerobic - 0.78) / 0.14, 0, 1);

  const races = [
    ['1500 m', 1500],
    ['3 km', 3000],
    ['5 km', 5000],
    ['10 km', 10000],
    ['Half marathon', 21097.5],
    ['Marathon', 42195],
  ] as const;

  const estimates: RaceEstimate[] = [];
  races.forEach(([label, distance]) => {
    const danielsSpeed = solveDanielsRaceSpeed(vdot, distance);
    if (!danielsSpeed) return;
    const cap = lactateAnchoredRaceCap(distance, aerobic, anaerobic, vvo2, enduranceScore);
    const speed = Math.min(danielsSpeed, cap);
    const time = timeForDistanceSeconds(distance, speed);
    const durationMinutes = time / 60;
    // The threshold cap can invalidate a previously valid Daniels solution.
    if (durationMinutes < 3.5 - 1e-9 || durationMinutes > 260 + 1e-9) return;
    estimates.push({
      distanceLabel: label,
      distanceMeters: distance,
      estimatedTimeSeconds: time,
      estimatedPaceSecondsPerKm: speedToPaceSecondsPerKm(speed) ?? 0,
      method: 'Daniels-Gilbert VO2 model capped by lactate-threshold speed and endurance drop-off',
      source: 'lactate',
      confidenceLabel: maxLactate >= 6 ? 'moderate' : 'low',
    });
  });
  return estimates;
}

function lactateAnchoredRaceCap(
  distanceMeters: number,
  aerobic: number,
  anaerobic: number,
  vvo2: number,
  enduranceScore: number,
): number {
  if (distanceMeters <= 1500) return Math.min(vvo2 * 0.98, anaerobic * (1.14 + enduranceScore * 0.03));
  if (distanceMeters <= 3000) return Math.min(vvo2 * 0.94, anaerobic * (1.08 + enduranceScore * 0.025));
  if (distanceMeters <= 5000) return anaerobic * (1.02 + enduranceScore * 0.035);
  if (distanceMeters <= 10000) return anaerobic * (0.97 + enduranceScore * 0.025);
  if (distanceMeters <= 21100) return anaerobic * (0.89 + enduranceScore * 0.045);
  return Math.min(anaerobic * (0.8 + enduranceScore * 0.07), aerobic * (0.94 + enduranceScore * 0.08));
}

function oxygenCost(velocityMetersPerMinute: number): number {
  return -4.6 + 0.182258 * velocityMetersPerMinute + 0.000104 * velocityMetersPerMinute ** 2;
}

function vo2Fraction(durationMinutes: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * durationMinutes) + 0.2989558 * Math.exp(-0.1932605 * durationMinutes);
}

export function solveDanielsRaceSpeed(vdot: number, distanceMeters: number): number | undefined {
  if (!Number.isFinite(vdot) || vdot <= 0 || !Number.isFinite(distanceMeters) || distanceMeters <= 0) return undefined;
  const minimum = Math.max(5, (distanceMeters * 0.06) / 260);
  const maximum = Math.min(28, (distanceMeters * 0.06) / 3.5);
  if (minimum > maximum) return undefined;
  const residual = (speed: number): number => {
    const minutes = timeForDistanceSeconds(distanceMeters, speed) / 60;
    return oxygenCost((speed * 1000) / 60) / vo2Fraction(minutes) - vdot;
  };
  let low = minimum;
  let high = maximum;
  const atLow = residual(low);
  const atHigh = residual(high);
  if (!Number.isFinite(atLow) || !Number.isFinite(atHigh) || atLow > 0 || atHigh < 0) return undefined;
  if (atLow === 0) return low;
  if (atHigh === 0) return high;
  for (let iteration = 0; iteration < 70; iteration += 1) {
    const mid = (low + high) / 2;
    if (residual(mid) > 0) high = mid;
    else low = mid;
  }
  return clamp(round((low + high) / 2, 3), minimum, maximum);
}
