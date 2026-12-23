import type { RaceEstimate, RaceTime } from '../types/lactate';
import { clamp, formatDuration, isFiniteNumber, speedToPaceSecondsPerKm } from './conversions';

/**
 * Riegel exponent per distance range. One exponent (1.06) only holds for roughly 5-21 km:
 * it made 100-400 m predictions from a 5 km race 19-26% too slow.
 * Medians of season bests of endurance runners in the Power of 10 data (figshare 3408202,
 * Blythe & Kiraly 2016), fitted on half of the athletes and checked on the other half.
 */
const distanceCurve = [
  { toMeters: 200, exponent: 1.041 },
  { toMeters: 400, exponent: 1.113 },
  { toMeters: 800, exponent: 1.14 },
  { toMeters: 1500, exponent: 1.145 },
  { toMeters: 5000, exponent: 1.101 },
  { toMeters: 10000, exponent: 1.058 },
  { toMeters: 21097.5, exponent: 1.069 },
  { toMeters: Infinity, exponent: 1.172 },
] as const;
const curveStartMeters = 100;
/** With several races, a race counts by its closeness to the target: 1 / |ln(target / race)|^2.5. */
const closenessPower = 2.5;

const raceDistances = [
  ['800 m', 800],
  ['1500 m', 1500],
  ['3 km', 3000],
  ['5 km', 5000],
  ['10 km', 10000],
  ['Half marathon', 21097.5],
  ['Marathon', 42195],
] as const;

export interface UsableRaceTime {
  distanceMeters: number;
  timeSeconds: number;
}

const marathonDistanceMeters = 42195;
// Least-squares fit on log time in the Vickers & Vertosick (2016) survey data: longest race to marathon,
// difficulty-adjusted times, model-building groups 1 and 2 (n = 619).
const raceOnlyMarathonExponent = 1.10817;
const vickersMarathonExponent = 1.07;

type MarathonAnchor = UsableRaceTime & { qualifyingDistanceMeters: number };

export function usableRaceTimes(raceTimes: RaceTime[]): UsableRaceTime[] {
  return raceTimes
    .filter(
      (race): race is RaceTime & { distanceMeters: number; timeSeconds: number } =>
        isFiniteNumber(race.distanceMeters) &&
        isFiniteNumber(race.timeSeconds) &&
        race.distanceMeters > 0 &&
        race.timeSeconds > 0,
    )
    .map((race) => ({ distanceMeters: race.distanceMeters, timeSeconds: race.timeSeconds }));
}

export function estimateRiegelPerformances(raceTimes: RaceTime[]): RaceEstimate[] {
  const inputs = usableRaceTimes(raceTimes);
  if (inputs.length === 0) return [];
  const distinct = fastestPerDistance(inputs);

  return raceDistances.map(([distanceLabel, distanceMeters]) => {
    // A result at this exact distance is evidence, not a projection.
    // Fastest valid performance wins deterministically when results repeat.
    const matching = inputs.filter((input) => input.distanceMeters === distanceMeters);
    const observed = matching.length > 0 ? Math.min(...matching.map((input) => input.timeSeconds)) : undefined;
    const estimatedTimeSeconds = observed ?? predictFromRaces(distinct, distanceMeters);
    const speedKmh = (distanceMeters / 1000 / estimatedTimeSeconds) * 3600;
    return {
      distanceLabel,
      distanceMeters,
      estimatedTimeSeconds,
      estimatedPaceSecondsPerKm: speedToPaceSecondsPerKm(speedKmh) ?? 0,
      observed: observed !== undefined,
      method:
        observed !== undefined
          ? `Observed best ${formatRaceAnchor({ distanceMeters, timeSeconds: observed })} (${matching.length} same-distance; ${inputs.length} total valid race times)`
          : distinct.length === 1
            ? `Distance-specific Riegel from ${formatRaceAnchor(distinct[0])}`
            : `Distance-specific Riegel from ${distinct.length} races, nearest race weighted most`,
      source: 'raceTime',
      inputCount: distinct.length,
      confidenceLabel: distinct.length >= 2 ? 'moderate' : 'low',
    };
  });
}

/** Adds race-only marathon and nearer 5 km estimates to the general Riegel output. */
export function estimateRaceOnlyPerformances(raceTimes: RaceTime[], weeklyKm?: number): RaceEstimate[] {
  const inputs = usableRaceTimes(raceTimes);
  if (inputs.length === 0) return [];

  const estimates = estimateRiegelPerformances(raceTimes);
  const qualifying = fastestQualifyingRaceTimes(inputs);
  const marathon = estimates.find((estimate) => estimate.distanceMeters === marathonDistanceMeters);
  const observedMarathon = inputs.some((input) => input.distanceMeters === marathonDistanceMeters);

  if (marathon && !observedMarathon && qualifying.length > 0) {
    const projection = estimateRaceOnlyMarathon(qualifying, weeklyKm);
    if (projection) {
      Object.assign(marathon, {
        estimatedTimeSeconds: projection.timeSeconds,
        estimatedPaceSecondsPerKm: paceForProjection(marathonDistanceMeters, projection.timeSeconds),
        method: projection.method,
        source: 'raceTime' as const,
        inputCount: projection.model === 'marathon_two' ? 2 : 1,
        confidenceLabel: projection.model === 'marathon_two' ? 'moderate' : 'low',
        predictionModel: projection.model,
      });
    }
  }

  const fiveKm = estimates.find((estimate) => estimate.distanceMeters === 5000);
  const hasObservedFiveKm = inputs.some((input) => input.distanceMeters === 5000);
  if (fiveKm && !hasObservedFiveKm && canProjectNearerFiveKm(inputs)) {
    const intermediate = fastestQualifyingRaceTimes(inputs).filter(
      (input) => input.qualifyingDistanceMeters !== marathonDistanceMeters,
    )[0];
    if (intermediate) {
      const timeSeconds = predictCurveTime(intermediate, 5000);
      if (isPositiveFinite(timeSeconds)) {
        Object.assign(fiveKm, {
          estimatedTimeSeconds: timeSeconds,
          estimatedPaceSecondsPerKm: paceForProjection(5000, timeSeconds),
          method: `Distance-specific Riegel from the nearer race, ${formatRaceAnchor(intermediate)}`,
          source: 'raceTime' as const,
          inputCount: 1,
          confidenceLabel: 'low' as const,
          predictionModel: 'nearer_5k' as const,
        });
      }
    }
  }

  return estimates;
}

function fastestQualifyingRaceTimes(inputs: UsableRaceTime[]): MarathonAnchor[] {
  const distances = [5000, 8046.72, 10000, 16093.44, 21097.5, marathonDistanceMeters];
  const fastest = new Map<number, MarathonAnchor>();
  for (const input of inputs) {
    const distance = qualifyingDistance(input.distanceMeters);
    if (distance === undefined) continue;
    const previous = fastest.get(distance);
    if (!previous || input.timeSeconds < previous.timeSeconds) {
      fastest.set(distance, { ...input, qualifyingDistanceMeters: distance });
    }
  }
  return distances.flatMap((distance) => {
    const result = fastest.get(distance);
    return result ? [result] : [];
  });
}

function qualifyingDistance(distance: number): number | undefined {
  if (distance === 5000) return 5000;
  if ([8046.72, 8047, 8045].includes(distance)) return 8046.72;
  if (distance === 10000) return 10000;
  if ([16093.44, 16093, 16090].includes(distance)) return 16093.44;
  if (distance === 21097.5) return 21097.5;
  if (distance === marathonDistanceMeters) return marathonDistanceMeters;
  return undefined;
}

function estimateRaceOnlyMarathon(
  qualifying: MarathonAnchor[],
  weeklyKm?: number,
): { timeSeconds: number; method: string; model: 'marathon_calibrated' | 'marathon_one' | 'marathon_two' } | undefined {
  const ordered = [...qualifying].sort((a, b) => a.distanceMeters - b.distanceMeters);
  const longest = ordered[ordered.length - 1]!;
  const weeklyMiles = isPositiveFinite(weeklyKm) ? weeklyKm / 1.609344 : undefined;
  const hasWeeklyDistance = weeklyMiles !== undefined;
  if (!hasWeeklyDistance || !isPositiveFinite(weeklyMiles)) {
    const timeSeconds = longest.timeSeconds * (marathonDistanceMeters / longest.distanceMeters) ** raceOnlyMarathonExponent;
    return isPositiveFinite(timeSeconds)
      ? { timeSeconds, method: `Calibrated marathon projection from ${formatRaceAnchor(longest)} (exponent 1.10817)`, model: 'marathon_calibrated' }
      : undefined;
  }

  const oneRace = (): number | undefined => {
    const velocity = marathonDistanceMeters / (longest.timeSeconds * (marathonDistanceMeters / longest.distanceMeters) ** vickersMarathonExponent);
    const denominator = 0.16018617 + 0.83076202 * velocity + 0.06423826 * weeklyMiles / 10;
    const result = marathonDistanceMeters / denominator;
    return isPositiveFinite(result) ? result : undefined;
  };

  if (qualifying.length >= 2) {
    const pair = ordered.slice(-2);
    const shorter = pair[0];
    const longer = pair[1];
    if (shorter && longer) {
      const k = Math.log(longer.timeSeconds / shorter.timeSeconds) /
        Math.log(longer.distanceMeters / shorter.distanceMeters);
      const exponent = 1.4510756 - 0.23797948 * k - 0.01410023 * weeklyMiles / 10;
      const projected = longer.timeSeconds * (marathonDistanceMeters / longer.distanceMeters) ** exponent;
      if (longer.timeSeconds > shorter.timeSeconds && isPositiveFinite(k) && isPositiveFinite(exponent) && isPositiveFinite(projected)) {
        return {
          timeSeconds: projected,
          method: `Vickers-Vertosick two-race marathon projection from ${formatRaceAnchor(shorter)} and ${formatRaceAnchor(longer)} (${weeklyKm} km/week)`,
          model: 'marathon_two',
        };
      }
    }
  }

  const projected = oneRace();
  return projected
    ? {
        timeSeconds: projected,
        method: `Vickers-Vertosick one-race marathon projection from ${formatRaceAnchor(longest)} (${weeklyKm} km/week)`,
        model: 'marathon_one',
      }
    : undefined;
}

function canProjectNearerFiveKm(inputs: UsableRaceTime[]): boolean {
  if (inputs.some((input) => input.distanceMeters === 5000)) return false;
  if (inputs.length !== 2) return false;
  const qualifying = fastestQualifyingRaceTimes(inputs);
  return qualifying.filter((input) => input.qualifyingDistanceMeters === marathonDistanceMeters).length === 1 &&
    qualifying.filter((input) => input.qualifyingDistanceMeters !== marathonDistanceMeters).length === 1;
}

function paceForProjection(distanceMeters: number, timeSeconds: number): number {
  return speedToPaceSecondsPerKm((distanceMeters / 1000 / timeSeconds) * 3600) ?? 0;
}

function isPositiveFinite(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function bestObservedRaceTime(raceTimes: RaceTime[], distanceMeters: number): number | undefined {
  const matches = usableRaceTimes(raceTimes).filter((input) => input.distanceMeters === distanceMeters);
  return matches.length > 0 ? Math.min(...matches.map((input) => input.timeSeconds)) : undefined;
}

export function estimateRiegelTimeForDistance(raceTimes: RaceTime[], distanceMeters: number): number | undefined {
  const observed = bestObservedRaceTime(raceTimes, distanceMeters);
  if (observed !== undefined) return observed;
  const inputs = usableRaceTimes(raceTimes);
  if (inputs.length === 0) return undefined;
  return predictFromRaces(fastestPerDistance(inputs), distanceMeters);
}

export function calculateRiegelBlendWeight(
  targetDistanceMeters: number,
  inputs: UsableRaceTime[],
): number {
  if (inputs.length === 0 || targetDistanceMeters <= 0) return 0;

  const distanceRelevance =
    inputs.reduce((sum, input) => {
      const ratio = targetDistanceMeters / input.distanceMeters;
      const closeness = Math.exp(-Math.abs(Math.log(ratio)) / 1.25);
      const longerTargetPenalty = ratio > 1 ? 0.75 : 1;
      return sum + closeness * longerTargetPenalty;
    }, 0) / inputs.length;
  const medianDistance = median(inputs.map((input) => input.distanceMeters));
  const longDistanceEvidence = clamp(
    Math.log(Math.max(medianDistance, 800) / 800) / Math.log(21097.5 / 800),
    0,
    1,
  );
  const inputCountEvidence = clamp((inputs.length - 1) / 2, 0, 1);
  const shortDistanceEvidence = clamp(
    Math.log(10000 / targetDistanceMeters) / Math.log(10000 / 800),
    0,
    1,
  );

  return clamp(
    0.15 +
      0.6 * distanceRelevance +
      0.15 * longDistanceEvidence +
      0.1 * inputCountEvidence +
      0.18 * shortDistanceEvidence,
    0.15,
    0.9,
  );
}

/** Projects one all-out result to another distance with the distance-specific Riegel exponents. */
export function predictCurveTime(input: UsableRaceTime, targetDistanceMeters: number): number {
  if (input.distanceMeters === targetDistanceMeters) return input.timeSeconds;
  return input.timeSeconds * Math.exp(curveLogTime(targetDistanceMeters) - curveLogTime(input.distanceMeters));
}

/** Log of the relative time on the curve; 0 at 100 m. */
function curveLogTime(distanceMeters: number): number {
  // No data below 100 m: assume the average 100 m speed, because the start costs relatively more there.
  if (distanceMeters <= curveStartMeters) return Math.log(distanceMeters / curveStartMeters);
  let logTime = 0;
  let from = curveStartMeters;
  for (const { toMeters, exponent } of distanceCurve) {
    const to = Math.min(distanceMeters, toMeters);
    logTime += exponent * Math.log(to / from);
    if (distanceMeters <= toMeters) break;
    from = toMeters;
  }
  return logTime;
}

/** Weighted geometric mean of the projections. Expects one result per distance. */
function predictFromRaces(races: UsableRaceTime[], targetDistanceMeters: number): number {
  const exact = races.find((race) => race.distanceMeters === targetDistanceMeters);
  if (exact) return exact.timeSeconds;
  let weightSum = 0;
  let logTimeSum = 0;
  for (const race of races) {
    const weight = Math.abs(Math.log(targetDistanceMeters / race.distanceMeters)) ** -closenessPower;
    weightSum += weight;
    logTimeSum += weight * Math.log(predictCurveTime(race, targetDistanceMeters));
  }
  return Math.exp(logTimeSum / weightSum);
}

/** Repeated results at one distance must not count double. */
function fastestPerDistance(inputs: UsableRaceTime[]): UsableRaceTime[] {
  const fastest = new Map<number, UsableRaceTime>();
  for (const input of inputs) {
    const previous = fastest.get(input.distanceMeters);
    if (!previous || input.timeSeconds < previous.timeSeconds) fastest.set(input.distanceMeters, input);
  }
  return [...fastest.values()].sort((a, b) => a.distanceMeters - b.distanceMeters);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function formatRaceAnchor(input: UsableRaceTime): string {
  return `${formatDistance(input.distanceMeters)} in ${formatDuration(input.timeSeconds)}`;
}

function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) return `${distanceMeters} m`;
  if (distanceMeters === 21097.5) return 'half marathon';
  if (distanceMeters === 42195) return 'marathon';
  return `${distanceMeters / 1000} km`;
}
