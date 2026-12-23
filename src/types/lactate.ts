export type ThresholdMethodId =
  | 'selected'
  | 'fixed'
  | 'dmax'
  | 'dmax_modified'
  | 'dmax_first_rise'
  | 'modifiedDmax'
  | 'baselinePlus'
  | 'manual_lt1'
  | 'baseline'
  | 'baseline_plus_04'
  | 'baseline_plus'
  | 'fixed_2'
  | 'manual_lt2'
  | 'tangent51'
  | 'stegmann'
  | 'fixed_4'
  | 'logPolynomial'
  | 'manual';

export type ThresholdType = 'aerobic' | 'anaerobic';
export type Lt1MethodId = 'manual_lt1' | 'baseline' | 'baseline_plus_04' | 'baseline_plus' | 'fixed_2';
export type Lt2MethodId = 'manual_lt2' | 'dmax' | 'dmax_modified' | 'dmax_first_rise' | 'tangent51' | 'stegmann' | 'fixed_4';
export type ManualThresholdTarget = 'aerobic' | 'anaerobic';
export type ConfidenceLabel = 'high' | 'moderate' | 'low' | 'insufficient';
export type ZoneProfile = 'beginner' | 'intermediate' | 'advanced';
export type ZoneCount = 5 | 7;
export type PaceUnit = 'minPerKm' | 'minPerMile';
export type DistanceUnit = 'km' | 'mi';

export interface PerformanceInputs {
  weeklyKm?: number;
  aerobicSpeedKmh?: number;
  rampPeakKmh?: number;
  sprintSpeedKmh?: number;
  reservePercent?: number;
}

export interface SpeedProfile {
  aerobicSpeedKmh?: number;
  aerobicSource?: 'measured' | 'ramp';
  sprintSpeedKmh?: number;
  reserveKmh?: number;
  reservePercent?: number;
  intervalSpeedKmh?: number;
  intervalDistanceMeters?: number;
  conflict?: boolean;
}

export interface AthleteInfo extends PerformanceInputs {
  athleteName: string;
  testDate: string;
  coachName: string;
  maxHeartRate?: number;
  protocol: string;
  coachRemarks: string;
}

export interface TestStep {
  id: string;
  step: number;
  distanceKm?: number;
  speedKmh?: number;
  paceSecondsPerKm?: number;
  durationSeconds?: number;
  lactate?: number;
  heartRate?: number;
  rpe?: number;
  note?: string;
  invalid?: boolean;
  suspectedOutlier?: boolean;
}

export interface MaxLactateTest {
  distanceMeters?: number;
  timeSeconds?: number;
  lactate?: number;
  heartRate?: number;
}

export interface RaceTime {
  id: string;
  distanceMeters?: number;
  timeSeconds?: number;
  note?: string;
}

export interface ThresholdControls {
  aerobicMethod: Lt1MethodId;
  anaerobicMethod: Lt2MethodId;
  manualAerobicSpeedKmh?: number;
  manualAnaerobicSpeedKmh?: number;
  manualTarget: ManualThresholdTarget;
}

export interface ValidTestPoint {
  id: string;
  step: number;
  distanceKm?: number;
  speedKmh: number;
  paceSecondsPerKm: number;
  durationSeconds?: number;
  lactate: number;
  heartRate?: number;
  rpe?: number;
}

export interface WarningItem {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  metric: 'data' | 'lactate' | 'heartRate' | 'speed' | 'threshold' | 'zones';
  message: string;
  stepId?: string;
}

export interface DataQualityResult {
  score: number;
  validStepCount: number;
  totalStepCount: number;
  suspectedOutlierIds: string[];
  warnings: WarningItem[];
}

export interface CurvePoint {
  speedKmh: number;
  lactate?: number;
  smoothedLactate?: number;
  heartRate?: number;
  invalid?: boolean;
  step?: number;
}

export interface ThresholdEstimate {
  id: string;
  methodId: ThresholdMethodId;
  methodName: string;
  type: ThresholdType;
  speedKmh?: number;
  paceSecondsPerKm?: number;
  lactate?: number;
  heartRate?: number;
  confidence: number;
  confidenceLabel: ConfidenceLabel;
  explanation: string;
  formula: string;
  insufficientReason?: string;
}

export interface ThresholdPair {
  methodId: ThresholdMethodId;
  methodName: string;
  aerobic?: ThresholdEstimate;
  anaerobic?: ThresholdEstimate;
  confidence: number;
  confidenceLabel: ConfidenceLabel;
  explanation: string;
  warnings: string[];
}

export interface SummaryMetric {
  label: string;
  value: string;
  detail?: string;
  tone?: 'neutral' | 'good' | 'warning';
}

export interface TrainingZone {
  id: string;
  shortName?: string;
  boundaryLabel?: string;
  name: string;
  purpose: string;
  speedFromKmh: number;
  speedToKmh?: number;
  paceFromSecondsPerKm?: number;
  paceToSecondsPerKm: number;
  heartRateFrom?: number;
  heartRateTo?: number;
  heartRateReliable: boolean;
  heartRateSupport?: 'interpolated' | 'estimated' | 'partial' | 'unavailable';
  intensity: string;
  formula: string;
  color: string;
  warning?: string;
}

export type TargetRecoveryType = 'easyJog' | 'jog' | 'walkJog' | 'walk' | 'full';

export interface TargetDistanceTime {
  distanceMeters: number;
  timeFromSeconds: number;
  timeToSeconds: number;
  speedFromKmh: number;
  speedToKmh: number;
  paceFromSecondsPerKm: number;
  paceToSecondsPerKm: number;
  repetitionsFrom: number;
  repetitionsTo: number;
  recoverySeconds: number;
  recoveryType: TargetRecoveryType;
  totalVolumeMetersFrom: number;
  totalVolumeMetersTo: number;
  explanation: string;
  formula: string;
  bounded?: boolean;
  displayDecimals?: number;
  timeFromOverridden?: boolean;
  timeToOverridden?: boolean;
  repetitionsFromOverridden?: boolean;
  repetitionsToOverridden?: boolean;
  recoverySecondsOverridden?: boolean;
}

export interface TargetPaceCategory {
  id: string;
  name: string;
  purpose: string;
  speedFromKmh: number;
  speedToKmh: number;
  paceFromSecondsPerKm: number;
  paceToSecondsPerKm: number;
  recovery: string;
  repetitions: string;
  totalVolume: string;
  formula: string;
  times: TargetDistanceTime[];
  excludedDistances?: number[];
  warning?: string;
}

export interface RaceEstimate {
  distanceLabel: string;
  distanceMeters: number;
  estimatedTimeSeconds: number;
  estimatedPaceSecondsPerKm: number;
  method: string;
  source: 'raceTime' | 'lactate' | 'blended';
  inputCount?: number;
  confidenceLabel: ConfidenceLabel;
  timeOverridden?: boolean;
  observed?: boolean;
  predictionModel?: 'marathon_calibrated' | 'marathon_one' | 'marathon_two' | 'nearer_5k';
}

export interface TargetTimeOverride {
  timeFromSeconds?: number;
  timeToSeconds?: number;
  repetitionsFrom?: number;
  repetitionsTo?: number;
  recoverySeconds?: number;
}

export interface AnalysisTimeOverrides {
  targetTimes: Record<string, TargetTimeOverride>;
  raceEstimates: Record<string, number>;
}

export interface MaxLactateResult {
  value?: number;
  stagePeakLactate?: number;
  allOutLactate?: number;
  source: 'allOut' | 'test' | 'none';
  distanceMeters?: number;
  timeSeconds?: number;
  speedKmh?: number;
  heartRate?: number;
  heartRateSource?: 'override' | 'observed';
  heartRateWarning?: string;
}

export interface AdviceItem {
  id: string;
  title: string;
  body: string;
  tone: 'positive' | 'caution' | 'focus' | 'neutral';
}

export interface AppAnalysis {
  validPoints: ValidTestPoint[];
  curve: CurvePoint[];
  quality: DataQualityResult;
  thresholdPairs: ThresholdPair[];
  selectedThresholds: ThresholdPair;
  maxLactate: MaxLactateResult;
  speedProfile: SpeedProfile;
  eightMinuteMarker?: { intensity: number; lactate: number; heartRate?: number };
  zones: TrainingZone[];
  targets: TargetPaceCategory[];
  raceEstimates: RaceEstimate[];
  advice: AdviceItem[];
}
