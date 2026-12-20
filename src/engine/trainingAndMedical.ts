// Pure TypeScript Training, ACWR Load, Medical & Growth Engine
// Zero React/DOM dependencies — deterministic via SeededRNG

import type {
  ActiveInjury,
  BodyPart,
  BodyPartHistory,
  CoreAttributes,
  MatchFixture,
  PlayerMatchStats,
  PlayerState,
  Position,
  PreMatchMedicalDilemma,
  TraitStage,
} from './types';
import {
  BODY_PART_META,
  TRAINING_INTENSITY_META,
  clamp,
  probabilityToQualitativeOdds,
} from './constants';
import { SeededRNG } from './prng';

// ============================================================================
// Constants & Internal Metadata (decoupled from src/data/*)
// ============================================================================

export const ALL_BODY_PARTS: readonly BodyPart[] = [
  'hamstring',
  'quadriceps',
  'groin',
  'calf',
  'knee_meniscus',
  'knee_acl',
  'ankle',
  'shoulder',
  'back',
  'foot',
];

const DEFAULT_POSITION_WEIGHTS: Record<Position, CoreAttributes> = {
  ST: { pace: 1.15, shooting: 1.65, passing: 0.55, dribbling: 1.1, defending: 0.25, physical: 1.3 },
  LW: { pace: 1.5, shooting: 1.15, passing: 0.9, dribbling: 1.55, defending: 0.25, physical: 0.65 },
  RW: { pace: 1.5, shooting: 1.15, passing: 0.9, dribbling: 1.55, defending: 0.25, physical: 0.65 },
  CAM: { pace: 0.95, shooting: 1.15, passing: 1.55, dribbling: 1.55, defending: 0.3, physical: 0.5 },
  LM: { pace: 1.35, shooting: 0.85, passing: 1.2, dribbling: 1.35, defending: 0.55, physical: 0.7 },
  RM: { pace: 1.35, shooting: 0.85, passing: 1.2, dribbling: 1.35, defending: 0.55, physical: 0.7 },
  CM: { pace: 0.7, shooting: 0.7, passing: 1.55, dribbling: 1.25, defending: 0.95, physical: 0.85 },
  CDM: { pace: 0.65, shooting: 0.4, passing: 1.25, dribbling: 0.85, defending: 1.55, physical: 1.3 },
  LB: { pace: 1.3, shooting: 0.35, passing: 1.0, dribbling: 0.95, defending: 1.4, physical: 1.0 },
  RB: { pace: 1.3, shooting: 0.35, passing: 1.0, dribbling: 0.95, defending: 1.4, physical: 1.0 },
  CB: { pace: 0.75, shooting: 0.25, passing: 0.65, dribbling: 0.45, defending: 2.15, physical: 1.75 },
  GK: { pace: 1.35, shooting: 1.2, passing: 0.65, dribbling: 1.45, defending: 0.85, physical: 0.5 },
};

const BUILTIN_INJURY_MOD_BY_TRAIT: Record<string, number> = {
  fragile_hamstring: 0.28,
  fragile_knee: 0.3,
  fragile_ankle: 0.24,
  injury_prone: 0.22,
  glass_body: 0.32,
  iron_lungs: -0.1,
  iron_man: -0.14,
  reckless_tackler: 0.12,
};

const NEGATIVE_TRAIT_BY_BODY_PART: Record<BodyPart, { id: string; label: string }> = {
  hamstring: { id: 'fragile_hamstring', label: '脆弱腿筋' },
  quadriceps: { id: 'injury_prone', label: '玻璃体质' },
  groin: { id: 'injury_prone', label: '玻璃体质' },
  calf: { id: 'injury_prone', label: '玻璃体质' },
  knee_meniscus: { id: 'fragile_knee', label: '脆弱膝盖' },
  knee_acl: { id: 'fragile_knee', label: '脆弱膝盖' },
  ankle: { id: 'fragile_ankle', label: '习惯性崴脚' },
  shoulder: { id: 'injury_prone', label: '玻璃体质' },
  back: { id: 'injury_prone', label: '玻璃体质' },
  foot: { id: 'fragile_ankle', label: '习惯性崴脚' },
};

const POSITION_MARKET_MULT: Record<Position, number> = {
  ST: 1.22,
  LW: 1.18,
  RW: 1.18,
  CAM: 1.15,
  CM: 1.05,
  LM: 1.02,
  RM: 1.02,
  CDM: 1.0,
  LB: 0.94,
  RB: 0.94,
  CB: 0.92,
  GK: 0.78,
};

const ATTR_KEYS: readonly (keyof CoreAttributes)[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
];

const INJURY_TEMPLATES: Record<
  BodyPart,
  {
    minor: string[];
    moderate: string[];
    serious: string[];
    catastrophic: string[];
  }
> = {
  hamstring: {
    minor: ['腿筋轻度拉伤', '股二头肌紧绷'],
    moderate: ['腿筋二级撕裂', '腿筋肌肉拉伤'],
    serious: ['腿筋重度撕裂'],
    catastrophic: ['腿筋肌腱完全断裂'],
  },
  quadriceps: {
    minor: ['大腿前侧挫伤', '股四头肌轻度拉伤'],
    moderate: ['股四头肌撕裂'],
    serious: ['股四头肌严重撕裂'],
    catastrophic: ['股四头肌肌腱断裂'],
  },
  groin: {
    minor: ['腹股沟轻微不适'],
    moderate: ['腹股沟拉伤', '内收肌撕裂'],
    serious: ['耻骨联合炎'],
    catastrophic: ['运动型疝气'],
  },
  calf: {
    minor: ['小腿抽筋拉伤', '比目鱼肌酸痛'],
    moderate: ['小腿肌肉撕裂'],
    serious: ['跟腱炎重度发作'],
    catastrophic: ['跟腱断裂'],
  },
  knee_meniscus: {
    minor: ['膝关节轻度积液'],
    moderate: ['膝盖轻度扭伤'],
    serious: ['膝盖半月板撕裂'],
    catastrophic: ['半月板复合型重度撕裂'],
  },
  knee_acl: {
    minor: ['膝盖韧带轻度拉伤'],
    moderate: ['内侧副韧带一级拉伤'],
    serious: ['内侧副韧带重度撕裂'],
    catastrophic: ['前交叉韧带撕裂 (ACL)'],
  },
  ankle: {
    minor: ['脚踝轻微扭伤'],
    moderate: ['脚踝韧带撕裂'],
    serious: ['脚踝高位韧带重伤'],
    catastrophic: ['踝关节骨折伴韧带断裂'],
  },
  shoulder: {
    minor: ['肩部撞击挫伤'],
    moderate: ['肩关节脱位'],
    serious: ['肩袖撕裂'],
    catastrophic: ['肩关节重度骨折脱位'],
  },
  back: {
    minor: ['腰肌轻度劳损'],
    moderate: ['腰椎间盘轻微突出'],
    serious: ['腰部应力性反应'],
    catastrophic: ['腰椎应力性骨折'],
  },
  foot: {
    minor: ['足背软组织挫伤'],
    moderate: ['足底筋膜炎'],
    serious: ['第五跖骨骨折'],
    catastrophic: ['跖骨粉碎性骨折'],
  },
};

// ============================================================================
// Return Types
// ============================================================================

export type AcwrZone = 'under' | 'sweet' | 'caution' | 'danger';

export interface WeeklyTrainingResult {
  loadAdded: number;
  acwr: number;
  acwrZone: AcwrZone;
  newInjury: ActiveInjury | null;
  recoveredFromInjury: ActiveInjury | null;
  rehabEnded: boolean;
  negativeTraitAdded: string | null;
  permanentLossNote: string | null;
  attributeDeltaSummary: Partial<CoreAttributes>;
  sharpnessDelta: number;
  conditionDelta: number;
  warnings: string[];
  logLine: string;
}

export interface InjectionResolution {
  decision: 'rest' | 'bench' | 'inject';
  canStart: boolean;
  maxMinutes: number;
  moraleDelta: number;
  aggravatedInjury: ActiveInjury | null;
  chronicRiskAdded: number;
  narrativeLine: string;
}

export interface MatchGrowthResult {
  totalDelta: number;
  attributeDeltas: Partial<CoreAttributes>;
  ovrBefore: number;
  ovrAfter: number;
}

export interface SeasonalAgingResult {
  ageBefore: number;
  ageAfter: number;
  attributeDeltas: Partial<CoreAttributes>;
  ovrBefore: number;
  ovrAfter: number;
  retirementSuggested: boolean;
  summaryLine: string;
}

export interface TraitEvolutionResult {
  traitId: string;
  found: boolean;
  oldStage: TraitStage;
  newStage: TraitStage;
  xp: number;
  evolved: boolean;
  multiplier: number;
  notification: string | null;
}

// ============================================================================
// Helpers
// ============================================================================

export function getDefaultRoleWeights(position: Position): CoreAttributes {
  return { ...DEFAULT_POSITION_WEIGHTS[position] };
}

export function getTraitStageMultiplier(stage: TraitStage): number {
  if (stage === 3) return 2.2;
  if (stage === 2) return 1.5;
  return 1.0;
}

export function getTraitStageLabel(stage: TraitStage): string {
  if (stage === 3) return '化境';
  if (stage === 2) return '招牌';
  return '熟练';
}

export function classifyAcwrZone(acwr: number): AcwrZone {
  if (acwr < 0.8) return 'under';
  if (acwr <= 1.3) return 'sweet';
  if (acwr <= 1.55) return 'caution';
  return 'danger';
}

/**
 * Nonlinear ACWR injury risk per week (before player/staff multipliers).
 * - Safe sweet spot 0.8~1.30: ~0.008 base risk
 * - Elevated 1.30~1.55: linear ramp 0.012 -> 0.052
 * - Danger >1.55: nonlinear spike
 */
export function computeBaseAcwrInjuryRisk(acwr: number): number {
  if (acwr < 0.8) return 0.009;
  if (acwr <= 1.3) return 0.008;
  if (acwr <= 1.55) {
    return 0.012 + (acwr - 1.3) * 0.16;
  }
  const excess = acwr - 1.55;
  return clamp(0.055 + Math.pow(excess, 1.85) * 0.48, 0.055, 0.65);
}

// ============================================================================
// 1. Initialization
// ============================================================================

export function createInitialMedicalProfile() {
  const bodyPartHistory = {} as Record<BodyPart, BodyPartHistory>;
  for (const part of ALL_BODY_PARTS) {
    bodyPartHistory[part] = {
      count: 0,
      totalWeeksMissed: 0,
      chronicRisk: 0,
      permanentPenalty: {},
    };
  }
  return {
    condition: 95,
    sharpness: 74,
    acuteLoad7d: 32,
    chronicLoad28d: 32,
    acwr: 1.0,
    weeklyLoadHistory: [30, 32, 31, 32],
    activeInjury: null,
    rehabObservationWeeks: 0,
    bodyPartHistory,
    totalInjuries: 0,
    totalWeeksInjured: 0,
    injectionsTaken: 0,
  };
}

// ============================================================================
// 2. OVR & Market Value
// ============================================================================

export function computeOvr(
  attributes: CoreAttributes,
  position: Position,
  roleWeights?: CoreAttributes,
): number {
  const w = roleWeights ?? DEFAULT_POSITION_WEIGHTS[position];
  let weightedSum = 0;
  let totalWeight = 0;
  for (const key of ATTR_KEYS) {
    const val = Number.isFinite(attributes[key]) ? attributes[key] : 50;
    const wt = Number.isFinite(w[key]) && w[key] > 0 ? w[key] : 0;
    weightedSum += val * wt;
    totalWeight += wt;
  }
  if (totalWeight <= 0) return 50;
  return Math.round(clamp(weightedSum / totalWeight, 30, 99));
}

export function recalculatePlayerOvrAndMarketValue(
  player: PlayerState,
  clubReputation: number,
  roleWeights?: CoreAttributes,
): void {
  const ovr = computeOvr(player.attributes, player.position, roleWeights);
  player.ovr = ovr;
  player.hidden.ca = clamp(Math.round(ovr), 30, 99);

  // Exponential base valuation by OVR (roughly €150K at 60, €2M at 70, €18M at 80, €95M at 90, €180M at 95)
  const norm = Math.max(0, ovr - 45) / 50;
  let baseValue = 120_000 * Math.pow(1 + norm * 3.8, 4.65);

  // Age multiplier (prime value 21-26, youth wonderkid bonus, steep drop after 31)
  let ageMult = 1.0;
  if (player.age <= 18) ageMult = 1.18 + Math.max(0, ovr - 68) * 0.03;
  else if (player.age <= 21) ageMult = 1.32;
  else if (player.age <= 25) ageMult = 1.25;
  else if (player.age <= 27) ageMult = 1.08;
  else if (player.age <= 29) ageMult = 0.85;
  else if (player.age <= 31) ageMult = 0.58;
  else if (player.age <= 33) ageMult = 0.34;
  else if (player.age <= 35) ageMult = 0.18;
  else ageMult = 0.09;

  // Club & player reputation factor
  const repMult = 0.65 + (clamp(clubReputation, 20, 100) / 100) * 0.45 + (clamp(player.reputation, 0, 100) / 100) * 0.3;

  // Position premium
  const posMult = POSITION_MARKET_MULT[player.position] ?? 1.0;

  // Contract length factor (short contract lowers transfer leverage)
  const yearsLeft = Math.max(0.5, player.contract?.years ?? 2);
  const contractMult = yearsLeft >= 3 ? 1.12 : yearsLeft >= 2 ? 1.0 : yearsLeft >= 1 ? 0.82 : 0.58;

  const raw = baseValue * ageMult * repMult * posMult * contractMult;
  let rounded: number;
  if (raw >= 50_000_000) rounded = Math.round(raw / 500_000) * 500_000;
  else if (raw >= 5_000_000) rounded = Math.round(raw / 100_000) * 100_000;
  else if (raw >= 500_000) rounded = Math.round(raw / 25_000) * 25_000;
  else rounded = Math.round(raw / 5_000) * 5_000;

  player.marketValue = Math.max(50_000, rounded);
}

// ============================================================================
// 3. Injury Generation & Body Part History Recording
// ============================================================================

function pickInjuryBodyPart(player: PlayerState, rng: SeededRNG): BodyPart {
  const baseWeights: Record<BodyPart, number> =
    player.position === 'GK'
      ? {
          hamstring: 8,
          quadriceps: 7,
          groin: 9,
          calf: 7,
          knee_meniscus: 8,
          knee_acl: 5,
          ankle: 11,
          shoulder: 18,
          back: 14,
          foot: 13,
        }
      : {
          hamstring: 23,
          quadriceps: 12,
          groin: 11,
          calf: 12,
          knee_meniscus: 7,
          knee_acl: 4,
          ankle: 15,
          shoulder: 3,
          back: 6,
          foot: 7,
        };

  const items = ALL_BODY_PARTS.map((part) => {
    const hist = player.medical.bodyPartHistory[part];
    const chronicMult = 1 + (hist?.chronicRisk ?? 0) * 2.8;
    return { item: part, weight: baseWeights[part] * chronicMult };
  });

  return rng.weightedPick(items);
}

function createInjuryAndRecordHistory(
  player: PlayerState,
  bodyPart: BodyPart,
  acwr: number,
  rng: SeededRNG,
  currentSeason: number,
  currentWeek: number,
  forcedMinSeverity?: 'minor' | 'moderate' | 'serious' | 'catastrophic',
): { injury: ActiveInjury; negativeTraitAdded: string | null; permanentLossNote: string | null } {
  const hist = player.medical.bodyPartHistory[bodyPart];
  const highStress = acwr > 1.55 ? 1.5 : acwr > 1.35 ? 1.2 : 1.0;
  const chronicFactor = 1 + hist.chronicRisk * 1.4;

  let severity: 'minor' | 'moderate' | 'serious' | 'catastrophic';
  if (forcedMinSeverity) {
    severity = forcedMinSeverity;
  } else {
    const isKnee = bodyPart === 'knee_acl' || bodyPart === 'knee_meniscus';
    const sevWeights: { item: 'minor' | 'moderate' | 'serious' | 'catastrophic'; weight: number }[] = [
      { item: 'minor', weight: 62 },
      { item: 'moderate', weight: 26 * highStress * chronicFactor },
      { item: 'serious', weight: (isKnee ? 12 : 6.5) * chronicFactor },
      { item: 'catastrophic', weight: (bodyPart === 'knee_acl' ? 8 : 1.6) * highStress * chronicFactor },
    ];
    severity = rng.weightedPick(sevWeights);
  }

  // Realistic duration in weeks
  let weeks: number;
  if (severity === 'minor') {
    weeks = rng.int(1, 2);
  } else if (severity === 'moderate') {
    if (bodyPart === 'ankle') weeks = rng.int(6, 10);
    else if (bodyPart === 'hamstring') weeks = rng.int(4, 8);
    else weeks = rng.int(3, 7);
  } else if (severity === 'serious') {
    weeks = bodyPart === 'knee_meniscus' ? rng.int(12, 20) : rng.int(8, 16);
  } else {
    weeks = bodyPart === 'knee_acl' ? rng.int(28, 40) : rng.int(20, 32);
  }

  const namePool = INJURY_TEMPLATES[bodyPart][severity];
  const name = rng.pick(namePool);
  const canPlayWithInjection = severity === 'minor';
  const injectionRiskMultiplier =
    severity === 'minor' ? 2.2 : severity === 'moderate' ? 3.2 : 4.5;

  const injury: ActiveInjury = {
    id: `inj_${currentSeason}_${currentWeek}_${bodyPart}_${rng.int(100, 999)}`,
    bodyPart,
    name,
    severity,
    weeksRemaining: weeks,
    totalWeeks: weeks,
    canPlayWithInjection,
    injectionRiskMultiplier,
    sustainedWeek: currentWeek,
    sustainedSeason: currentSeason,
  };

  // Record permanent body part history
  hist.count += 1;
  hist.totalWeeksMissed += weeks;
  if (hist.count === 1) {
    hist.chronicRisk = clamp(Number((hist.chronicRisk + 0.08).toFixed(2)), 0, 1);
  } else {
    // Repeat injury on same body part drastically elevates chronic risk
    const jump = 0.22 + (hist.count - 2) * 0.12 + (severity === 'serious' || severity === 'catastrophic' ? 0.1 : 0);
    hist.chronicRisk = clamp(Number((hist.chronicRisk + jump).toFixed(2)), 0, 1);
  }

  // Trigger negative trait when injured >= 3 times on same body part
  let negativeTraitAdded: string | null = null;
  if (hist.count >= 3) {
    const mapped = NEGATIVE_TRAIT_BY_BODY_PART[bodyPart];
    if (!player.traits.some((t) => t.id === mapped.id)) {
      player.traits.push({
        id: mapped.id,
        stage: 1,
        xp: 0,
        acquiredSeason: currentSeason,
        source: `${BODY_PART_META[bodyPart].label}反复受伤`,
      });
      negativeTraitAdded = mapped.id;
    }
  }

  // Permanent physical loss on ACL or catastrophic/serious knee injury
  let permanentLossNote: string | null = null;
  if (
    (bodyPart === 'knee_acl' && (severity === 'catastrophic' || severity === 'serious')) ||
    (bodyPart === 'knee_meniscus' && severity === 'catastrophic')
  ) {
    const paceLoss = rng.int(2, 5);
    const physLoss = rng.int(2, 5);
    player.attributes.pace = clamp(player.attributes.pace - paceLoss, 20, 99);
    player.attributes.physical = clamp(player.attributes.physical - physLoss, 20, 99);
    hist.permanentPenalty.pace = (hist.permanentPenalty.pace ?? 0) - paceLoss;
    hist.permanentPenalty.physical = (hist.permanentPenalty.physical ?? 0) - physLoss;
    permanentLossNote = `${name}造成永久性身体机能折损（速度 -${paceLoss}，身体 -${physLoss}）`;
  } else if (bodyPart === 'knee_meniscus' && severity === 'serious') {
    const paceLoss = rng.int(1, 2);
    const physLoss = rng.int(0, 2);
    player.attributes.pace = clamp(player.attributes.pace - paceLoss, 20, 99);
    player.attributes.physical = clamp(player.attributes.physical - physLoss, 20, 99);
    if (paceLoss > 0) hist.permanentPenalty.pace = (hist.permanentPenalty.pace ?? 0) - paceLoss;
    if (physLoss > 0) hist.permanentPenalty.physical = (hist.permanentPenalty.physical ?? 0) - physLoss;
    permanentLossNote = `${name}留下长期影响（速度 -${paceLoss}${physLoss > 0 ? `，身体 -${physLoss}` : ''}）`;
  }

  player.medical.activeInjury = injury;
  player.medical.totalInjuries += 1;
  player.medical.totalWeeksInjured += weeks;
  player.medical.rehabObservationWeeks = 0;

  return { injury, negativeTraitAdded, permanentLossNote };
}

// ============================================================================
// 4. Weekly Training, Load & ACWR Processing
// ============================================================================

export function processWeeklyTrainingAndLoad(
  player: PlayerState,
  weeklyMatchLoad: number,
  clubYouthFacility: number,
  rng: SeededRNG,
  roleWeights?: CoreAttributes,
  currentSeason = 2025,
  currentWeek = 1,
): WeeklyTrainingResult {
  const med = player.medical;
  const physioLevel = player.finance.privateStaff.physioLevel;
  const fitnessLevel = player.finance.privateStaff.fitnessCoachLevel;
  const warnings: string[] = [];
  const attributeDeltaSummary: Partial<CoreAttributes> = {};

  const condBefore = med.condition;
  const sharpBefore = med.sharpness;

  // Case A: Player currently injured — rehab progression
  if (med.activeInjury) {
    const active = med.activeInjury;
    const rehabLoad = Math.round(10 + physioLevel * 1.5);
    med.acuteLoad7d = rehabLoad;
    med.chronicLoad28d = clamp(
      Number((med.chronicLoad28d * 0.75 + rehabLoad * 0.25).toFixed(1)),
      18,
      120,
    );
    med.acwr = Number((med.acuteLoad7d / Math.max(18, med.chronicLoad28d)).toFixed(2));
    med.weeklyLoadHistory = [...med.weeklyLoadHistory.slice(-7), rehabLoad];

    // Physio accelerates rehab
    let healStep = 1;
    const accelProb = [0, 0.08, 0.18, 0.3][physioLevel] ?? 0;
    if (active.weeksRemaining >= 2 && active.severity !== 'catastrophic' && rng.chance(accelProb)) {
      healStep = 2;
      warnings.push('私人理疗师加速了你的康复进度（本周额外缩短1周）。');
    }
    active.weeksRemaining = Math.max(0, active.weeksRemaining - healStep);

    // Near return, moderate injuries can briefly become injection-eligible
    if (active.weeksRemaining === 1 && active.severity === 'moderate') {
      active.canPlayWithInjection = true;
    }

    med.condition = clamp(med.condition + 6 + physioLevel * 2 + fitnessLevel, 30, 96);
    med.sharpness = clamp(med.sharpness - 3.5, 25, 100);

    let recoveredFromInjury: ActiveInjury | null = null;
    if (active.weeksRemaining <= 0) {
      recoveredFromInjury = { ...active };
      med.activeInjury = null;
      med.rehabObservationWeeks = active.severity === 'minor' ? 1 : 2;
      // 75%-85% return window
      med.condition = clamp(Math.round(rng.range(76, 85)), 75, 86);
      med.sharpness = clamp(med.sharpness, 40, 72);
      warnings.push(
        `你已从「${active.name}」中伤愈归队，进入为期 ${med.rehabObservationWeeks} 周的复出观察期。`,
      );
    }

    const logLine = recoveredFromInjury
      ? `伤愈复出：${recoveredFromInjury.name}康复，进入 ${med.rehabObservationWeeks} 周观察期。`
      : `伤病康复中：${active.name}，预计还需 ${active.weeksRemaining} 周。`;

    return {
      loadAdded: rehabLoad,
      acwr: med.acwr,
      acwrZone: classifyAcwrZone(med.acwr),
      newInjury: null,
      recoveredFromInjury,
      rehabEnded: false,
      negativeTraitAdded: null,
      permanentLossNote: null,
      attributeDeltaSummary,
      sharpnessDelta: Number((med.sharpness - sharpBefore).toFixed(1)),
      conditionDelta: Number((med.condition - condBefore).toFixed(1)),
      warnings,
      logLine,
    };
  }

  // Case B: Healthy player — load accumulation & ACWR injury check
  const intensityMeta = TRAINING_INTENSITY_META[player.trainingIntensity];
  const focusLoadMult = player.trainingFocus === 'recovery' ? 0.42 : player.trainingFocus === 'tactical' ? 0.85 : 1.0;
  const trainingLoad = Math.round(intensityMeta.loadAdd * focusLoadMult);
  const safeMatchLoad = Math.max(0, Number.isFinite(weeklyMatchLoad) ? weeklyMatchLoad : 0);
  const totalLoad = clamp(trainingLoad + safeMatchLoad, 0, 165);

  const prevChronic = Math.max(18, Number.isFinite(med.chronicLoad28d) ? med.chronicLoad28d : 32);
  med.acuteLoad7d = totalLoad;
  med.chronicLoad28d = clamp(
    Number((prevChronic * 0.75 + totalLoad * 0.25).toFixed(1)),
    18,
    125,
  );
  med.acwr = Number((med.acuteLoad7d / Math.max(18, med.chronicLoad28d)).toFixed(2));
  med.weeklyLoadHistory = [...med.weeklyLoadHistory.slice(-7), totalLoad];

  const acwrZone = classifyAcwrZone(med.acwr);

  // Condition & Sharpness updates
  const recoveryFocusBonus = player.trainingFocus === 'recovery' ? 11 : 0;
  const matchFatigue = safeMatchLoad * 0.28;
  const staffRecovery = fitnessLevel * 2.5 + physioLevel * 1.5;
  const ageRecoveryPenalty = player.age >= 29 ? (player.age - 28) * 0.8 : 0;
  const condDeltaRaw =
    5 + intensityMeta.fatigueDelta + recoveryFocusBonus + staffRecovery - matchFatigue - ageRecoveryPenalty;
  med.condition = clamp(Math.round(med.condition + condDeltaRaw), 18, 100);

  const sharpGain =
    (player.trainingFocus === 'recovery' ? -1.5 : intensityMeta.growthMult * 2.4) +
    (safeMatchLoad > 0 ? Math.min(7, safeMatchLoad * 0.14) : -2.5);
  med.sharpness = clamp(Number((med.sharpness + sharpGain).toFixed(1)), 25, 100);

  if (acwrZone === 'danger') {
    warnings.push(`负荷红线警报！ACWR 达 ${med.acwr.toFixed(2)}，肌肉伤病风险急剧攀升，建议降强度或安排恢复。`);
  } else if (acwrZone === 'caution') {
    warnings.push(`负荷偏高：ACWR 为 ${med.acwr.toFixed(2)}，请警惕连续高强度训练。`);
  }
  if (med.condition < 55) {
    warnings.push('体能濒临透支，疲劳状态下对抗极易拉伤。');
  }

  // Evaluate injury probability
  const baseRisk = computeBaseAcwrInjuryRisk(med.acwr);
  const pronenessMult = 0.55 + (clamp(player.hidden.injuryProneness, 1, 20) / 20) * 1.15;
  const fatigueMult = med.condition < 65 ? 1 + ((65 - med.condition) / 65) * 1.2 : 1.0;
  const rehabMult = med.rehabObservationWeeks > 0 ? 1.75 : 1.0;
  const ageMult = player.age >= 29 ? 1 + (player.age - 28) * 0.045 : 1.0;
  const physioMult = [1.0, 0.84, 0.7, 0.56][physioLevel] ?? 1.0;
  const facilityMult = clamp(1 - (clubYouthFacility - 50) / 500, 0.88, 1.08);

  let maxChronic = 0;
  for (const part of ALL_BODY_PARTS) {
    if (med.bodyPartHistory[part].chronicRisk > maxChronic) {
      maxChronic = med.bodyPartHistory[part].chronicRisk;
    }
  }
  const chronicMult = 1 + maxChronic * 0.35;

  let traitRiskMod = 0;
  for (const t of player.traits) {
    const mod = BUILTIN_INJURY_MOD_BY_TRAIT[t.id];
    if (mod) {
      traitRiskMod += mod * getTraitStageMultiplier(t.stage);
    }
  }
  const traitMult = clamp(1 + traitRiskMod, 0.65, 1.85);

  const finalRisk = clamp(
    baseRisk * pronenessMult * fatigueMult * rehabMult * ageMult * physioMult * facilityMult * chronicMult * traitMult,
    0.002,
    0.72,
  );

  let newInjury: ActiveInjury | null = null;
  let negativeTraitAdded: string | null = null;
  let permanentLossNote: string | null = null;

  if (rng.chance(finalRisk)) {
    const bodyPart = pickInjuryBodyPart(player, rng);
    const created = createInjuryAndRecordHistory(
      player,
      bodyPart,
      med.acwr,
      rng,
      currentSeason,
      currentWeek,
    );
    newInjury = created.injury;
    negativeTraitAdded = created.negativeTraitAdded;
    permanentLossNote = created.permanentLossNote;
    warnings.push(`不幸受伤：${newInjury.name}，预计缺阵 ${newInjury.totalWeeks} 周。`);
    if (negativeTraitAdded) {
      warnings.push(`同部位反复受伤，形成了慢性负面特性！`);
    }
    if (permanentLossNote) {
      warnings.push(permanentLossNote);
    }
    recalculatePlayerOvrAndMarketValue(player, clubYouthFacility, roleWeights);
  }

  // Advance rehab observation countdown if still healthy
  let rehabEnded = false;
  if (!newInjury && med.rehabObservationWeeks > 0) {
    med.rehabObservationWeeks -= 1;
    if (med.rehabObservationWeeks <= 0) {
      rehabEnded = true;
      warnings.push('复出观察期顺利结束，医疗组已开具完全参赛许可。');
    }
  }

  // Small training-only micro-development (playing time still drives primary growth)
  if (
    !newInjury &&
    player.trainingFocus !== 'recovery' &&
    player.trainingFocus !== 'tactical' &&
    player.ovr < player.hidden.pa
  ) {
    const focusKey = player.trainingFocus as keyof CoreAttributes;
    const youngBonus = player.age < 22 ? 1.0 : 0.12; // >=22 barely develops from drills alone
    const headroom = Math.max(0, player.hidden.pa - player.ovr);
    const facilityFactor = 0.7 + (clamp(clubYouthFacility, 20, 100) / 100) * 0.55;
    const rawTick = 0.035 * intensityMeta.growthMult * facilityFactor * youngBonus * clamp(headroom / 15, 0.1, 1.2);
    if (rawTick > 0.005 && player.attributes[focusKey] < Math.min(99, player.hidden.pa + 5)) {
      const nextVal = clamp(player.attributes[focusKey] + rawTick, 20, 99);
      attributeDeltaSummary[focusKey] = Number((nextVal - player.attributes[focusKey]).toFixed(3));
      player.attributes[focusKey] = nextVal;
      player.ovr = computeOvr(player.attributes, player.position, roleWeights);
    }
  }

  const logLine = newInjury
    ? `本周负荷 ${totalLoad} (ACWR ${med.acwr.toFixed(2)})，不幸遭遇${newInjury.name}（${newInjury.totalWeeks}周）。`
    : `本周训练负荷 ${totalLoad} (ACWR ${med.acwr.toFixed(2)})，体能 ${med.condition}，比赛状态 ${Math.round(med.sharpness)}。`;

  return {
    loadAdded: totalLoad,
    acwr: med.acwr,
    acwrZone,
    newInjury,
    recoveredFromInjury: null,
    rehabEnded,
    negativeTraitAdded,
    permanentLossNote,
    attributeDeltaSummary,
    sharpnessDelta: Number((med.sharpness - sharpBefore).toFixed(1)),
    conditionDelta: Number((med.condition - condBefore).toFixed(1)),
    warnings,
    logLine,
  };
}

// ============================================================================
// 5. Pre-Match Medical Dilemma ("打封闭" Risk/Reward)
// ============================================================================

export function checkPreMatchMedicalDilemma(
  player: PlayerState,
  fixture: MatchFixture,
): PreMatchMedicalDilemma | null {
  const isCriticalMatch = fixture.isKeyMatch || fixture.isDerby || fixture.importance >= 4;
  if (!isCriticalMatch) return null;

  const active = player.medical.activeInjury;
  const inRehab = player.medical.rehabObservationWeeks > 0;

  if (active && active.canPlayWithInjection) {
    const injectProb = clamp(
      0.52 - (player.hidden.injuryProneness / 20) * 0.2 - active.injectionRiskMultiplier * 0.05,
      0.22,
      0.58,
    );
    return {
      fixtureId: fixture.id,
      matchLabel: `${fixture.competitionName} · vs ${fixture.opponentName}`,
      injuryName: active.name,
      bodyPart: active.bodyPart,
      isRehabWindow: false,
      doctorAdvice: `队医警告：你的「${active.name}」尚未痊愈。强行打封闭出战可能导致伤势加重并留下长期隐患。`,
      options: [
        {
          id: 'rest',
          label: '听从队医休战',
          description: '彻底保护身体，在看台上为队友助威，加速康复。',
          oddsLabel: probabilityToQualitativeOdds(0.92),
          riskText: '无复发风险 · 错过关键战役，可能小幅影响出场印象',
        },
        {
          id: 'bench',
          label: '替补待命',
          description: '进入大名单，仅在球队危急时最后 20~30 分钟登场。',
          oddsLabel: probabilityToQualitativeOdds(0.68),
          riskText: '中等风险 · 上场负荷有限，仍有轻微加重可能',
        },
        {
          id: 'inject',
          label: '打封闭针强行首发',
          description: '注射止痛封闭针燃血出战，短时掩盖痛觉拼满全场。',
          oddsLabel: probabilityToQualitativeOdds(injectProb),
          riskText: '高风险高回报 · 士气大振，但赛后极易二次加重并提高慢性隐患',
        },
      ],
    };
  }

  if (!active && inRehab) {
    return {
      fixtureId: fixture.id,
      matchLabel: `${fixture.competitionName} · vs ${fixture.opponentName}`,
      injuryName: '复出观察期（身体机能约 75%~85%）',
      bodyPart: 'hamstring',
      isRehabWindow: true,
      doctorAdvice: '队医建议：刚伤愈仍处于复出观察期，肌肉尚未完全恢复抗冲击能力，建议限制出场时间。',
      options: [
        {
          id: 'rest',
          label: '谨慎休战一周',
          description: '按计划完成恢复训练，确保后续赛程万无一失。',
          oddsLabel: probabilityToQualitativeOdds(0.94),
          riskText: '安全稳妥 · 观察期顺利推进',
        },
        {
          id: 'bench',
          label: '替补控制时间',
          description: '作为奇兵下半场登场找节奏，控制冲刺强度。',
          oddsLabel: probabilityToQualitativeOdds(0.76),
          riskText: '较低风险 · 找回比赛状态',
        },
        {
          id: 'inject',
          label: '主动请缨首发',
          description: '打一针止痛/强化肌贴硬顶首发，回应球队与球迷期待。',
          oddsLabel: probabilityToQualitativeOdds(0.5),
          riskText: '较高风险 · 存在旧伤复发与慢性风险上升隐患',
        },
      ],
    };
  }

  return null;
}

export function resolvePreMatchInjection(
  player: PlayerState,
  decision: 'rest' | 'bench' | 'inject',
  rng: SeededRNG,
  currentSeason = 2025,
  currentWeek = 1,
): InjectionResolution {
  const med = player.medical;
  const active = med.activeInjury;
  const targetPart: BodyPart = active?.bodyPart ?? 'hamstring';

  if (decision === 'rest') {
    player.morale = clamp(player.morale - 2, 0, 100);
    med.condition = clamp(med.condition + 6, 0, 100);
    return {
      decision,
      canStart: false,
      maxMinutes: 0,
      moraleDelta: -2,
      aggravatedInjury: null,
      chronicRiskAdded: 0,
      narrativeLine: '你选择听从队医建议，本场安心休战保护身体。',
    };
  }

  if (decision === 'bench') {
    const relapseProb = active
      ? clamp(0.16 + (player.hidden.injuryProneness / 20) * 0.14, 0.12, 0.35)
      : clamp(0.08 + (player.hidden.injuryProneness / 20) * 0.08, 0.06, 0.2);

    let aggravatedInjury: ActiveInjury | null = null;
    let chronicRiskAdded = 0;
    if (rng.chance(relapseProb)) {
      const created = createInjuryAndRecordHistory(
        player,
        targetPart,
        Math.max(1.4, med.acwr),
        rng,
        currentSeason,
        currentWeek,
        'minor',
      );
      aggravatedInjury = created.injury;
      chronicRiskAdded = 0.08;
    }

    return {
      decision,
      canStart: false,
      maxMinutes: 30,
      moraleDelta: 2,
      aggravatedInjury,
      chronicRiskAdded,
      narrativeLine: aggravatedInjury
        ? `替补登场仍不幸牵动旧伤，赛后确诊「${aggravatedInjury.name}」。`
        : '你以替补身份谨慎出战，未加重伤势。',
    };
  }

  // decision === 'inject'
  med.injectionsTaken += 1;
  player.morale = clamp(player.morale + 6, 0, 100);
  const injMult = active ? active.injectionRiskMultiplier : 1.7;
  const aggravationProb = clamp(
    0.34 + (player.hidden.injuryProneness / 20) * 0.22 + (injMult - 1.5) * 0.12,
    0.38,
    0.78,
  );

  let aggravatedInjury: ActiveInjury | null = null;
  let chronicRiskAdded = 0;

  if (rng.chance(aggravationProb)) {
    const severeStep = active && rng.chance(0.55) ? 'moderate' : 'minor';
    const created = createInjuryAndRecordHistory(
      player,
      targetPart,
      Math.max(1.65, med.acwr),
      rng,
      currentSeason,
      currentWeek,
      severeStep,
    );
    aggravatedInjury = created.injury;
    // Extra chronic scar penalty from playing through pain with injection
    const bonusChronic = rng.range(0.14, 0.24);
    const hist = med.bodyPartHistory[targetPart];
    hist.chronicRisk = clamp(Number((hist.chronicRisk + bonusChronic).toFixed(2)), 0, 1);
    chronicRiskAdded = Number(bonusChronic.toFixed(2));
  } else {
    // Even if it holds up during the match, injection leaves a subtle chronic warning
    const minorScar = 0.06;
    const hist = med.bodyPartHistory[targetPart];
    hist.chronicRisk = clamp(Number((hist.chronicRisk + minorScar).toFixed(2)), 0, 1);
    chronicRiskAdded = minorScar;
  }

  return {
    decision,
    canStart: true,
    maxMinutes: 90,
    moraleDelta: 6,
    aggravatedInjury,
    chronicRiskAdded,
    narrativeLine: aggravatedInjury
      ? `你咬牙打封闭首发拼满全场，但赛后药效退去，伤情恶化为「${aggravatedInjury.name}」，该部位慢性隐患显著上升。`
      : '你打下封闭强行首发，用燃血表现扛住了全场，但身体也悄悄记下了这次透支。',
  };
}

// ============================================================================
// 6. Match-Driven Growth (Playing Time Sovereignty)
// ============================================================================

function getGrowthCurveMultiplier(age: number, curve: PlayerState['hidden']['growthCurve']): number {
  if (curve === 'early') {
    if (age <= 20) return 1.38;
    if (age <= 22) return 0.96;
    if (age <= 25) return 0.48;
    return 0.18;
  }
  if (curve === 'late') {
    if (age <= 19) return 0.68;
    if (age <= 21) return 1.05;
    if (age <= 26) return 1.32;
    if (age <= 28) return 0.68;
    return 0.22;
  }
  // balanced
  if (age <= 19) return 1.12;
  if (age <= 23) return 1.06;
  if (age <= 26) return 0.62;
  if (age <= 28) return 0.28;
  return 0.12;
}

export function applyMatchAndTrainingGrowth(
  player: PlayerState,
  matchStats: PlayerMatchStats | null,
  clubYouthFacility: number,
  rng: SeededRNG,
  roleWeights?: CoreAttributes,
): MatchGrowthResult {
  const ovrBefore = computeOvr(player.attributes, player.position, roleWeights);
  const attributeDeltas: Partial<CoreAttributes> = {};
  const minutes = matchStats?.minutes ?? 0;
  const rating = matchStats?.rating ?? 6.0;

  // Hard rule: playing time holds growth sovereignty.
  // At age >= 22 with 0 minutes, growth approaches 0 or slightly declines.
  if (minutes <= 0) {
    if (player.age >= 22) {
      // Slight rust / regression when rotting on bench
      let totalDelta = 0;
      const decayProb = player.age >= 27 ? 0.35 : 0.18;
      if (rng.chance(decayProb)) {
        const key = rng.pick(ATTR_KEYS);
        const drop = -rng.range(0.05, 0.14);
        const nextVal = clamp(player.attributes[key] + drop, 25, 99);
        const actual = Number((nextVal - player.attributes[key]).toFixed(3));
        if (actual !== 0) {
          player.attributes[key] = nextVal;
          attributeDeltas[key] = actual;
          totalDelta += actual;
        }
      }
      const ovrAfter = computeOvr(player.attributes, player.position, roleWeights);
      player.ovr = ovrAfter;
      return { totalDelta: Number(totalDelta.toFixed(3)), attributeDeltas, ovrBefore, ovrAfter };
    }

    // Teenagers (<=21) still get tiny academy training trickle without match minutes
    const headroom = Math.max(0, player.hidden.pa - ovrBefore);
    if (headroom <= 0) {
      return { totalDelta: 0, attributeDeltas, ovrBefore, ovrAfter: ovrBefore };
    }
    const trickle = 0.04 * (0.7 + clamp(clubYouthFacility, 20, 100) / 140) * clamp(headroom / 18, 0.1, 1.1);
    const key =
      player.trainingFocus !== 'recovery' && player.trainingFocus !== 'tactical'
        ? (player.trainingFocus as keyof CoreAttributes)
        : rng.pick(ATTR_KEYS);
    const nextVal = clamp(player.attributes[key] + trickle, 25, Math.min(99, player.hidden.pa + 5));
    const actual = Number((nextVal - player.attributes[key]).toFixed(3));
    player.attributes[key] = nextVal;
    attributeDeltas[key] = actual;
    const ovrAfter = computeOvr(player.attributes, player.position, roleWeights);
    player.ovr = ovrAfter;
    return { totalDelta: actual, attributeDeltas, ovrBefore, ovrAfter };
  }

  // Player played real minutes!
  const headroom = Math.max(0, player.hidden.pa - ovrBefore);
  const paFactor = headroom <= 0 ? 0 : clamp(Math.pow(headroom / 16, 0.85), 0.05, 1.35);
  if (paFactor <= 0) {
    return { totalDelta: 0, attributeDeltas, ovrBefore, ovrAfter: ovrBefore };
  }

  const minutesFactor = clamp(minutes / 75, 0.28, 1.18);
  const ratingFactor = clamp(0.85 + (rating - 6.2) * 0.32, 0.35, 1.65);
  const curveFactor = getGrowthCurveMultiplier(player.age, player.hidden.growthCurve);
  const facilityFactor = 0.78 + (clamp(clubYouthFacility, 20, 100) / 100) * 0.48;
  const intensityFactor = TRAINING_INTENSITY_META[player.trainingIntensity].growthMult;
  const profFactor = 0.88 + (clamp(player.mental.professionalism, 20, 99) / 99) * 0.28;

  const growthBudget =
    0.26 * minutesFactor * ratingFactor * curveFactor * paFactor * facilityFactor * intensityFactor * profFactor;

  const weights = roleWeights ?? DEFAULT_POSITION_WEIGHTS[player.position];
  const focusBonusKey =
    player.trainingFocus !== 'recovery' && player.trainingFocus !== 'tactical'
      ? (player.trainingFocus as keyof CoreAttributes)
      : null;

  const attrWeights = ATTR_KEYS.map((k) => {
    let w = weights[k] ?? 1.0;
    if (focusBonusKey === k) w *= 1.85;
    if (player.trainingFocus === 'tactical' && (k === 'passing' || k === 'defending')) w *= 1.35;
    return { key: k, w };
  });
  const sumW = attrWeights.reduce((acc, x) => acc + x.w, 0);

  let totalDelta = 0;
  const attrCap = Math.min(99, player.hidden.pa + 6);
  for (const { key, w } of attrWeights) {
    const share = w / Math.max(0.01, sumW);
    const noise = rng.range(0.75, 1.25);
    const delta = growthBudget * share * 6 * noise * 0.22;
    const prev = player.attributes[key];
    const next = clamp(prev + delta, 20, attrCap);
    const actual = Number((next - prev).toFixed(3));
    if (actual > 0) {
      player.attributes[key] = next;
      attributeDeltas[key] = actual;
      totalDelta += actual;
    }
  }

  const ovrAfter = computeOvr(player.attributes, player.position, roleWeights);
  player.ovr = ovrAfter;
  player.hidden.ca = clamp(Math.round(ovrAfter), 30, 99);

  return {
    totalDelta: Number(totalDelta.toFixed(3)),
    attributeDeltas,
    ovrBefore,
    ovrAfter,
  };
}

// ============================================================================
// 7. Position-Differentiated Seasonal Aging
// ============================================================================

export function applySeasonalAging(
  player: PlayerState,
  rng: SeededRNG,
  roleWeights?: CoreAttributes,
  options?: { advanceAge?: boolean },
): SeasonalAgingResult {
  const ageBefore = player.age;
  const ovrBefore = computeOvr(player.attributes, player.position, roleWeights);
  const pos = player.position;
  const fitnessLevel = player.finance.privateStaff.fitnessCoachLevel;
  const coachDecayMult = [1.0, 0.8, 0.62, 0.45][fitnessLevel] ?? 1.0;

  // Determine per-attribute annual expected delta by position & age
  const isWinger = pos === 'LW' || pos === 'RW' || pos === 'LM' || pos === 'RM';
  const isStriker = pos === 'ST';
  const isFullback = pos === 'LB' || pos === 'RB';
  const isMid = pos === 'CAM' || pos === 'CM';
  const isAnchor = pos === 'CB' || pos === 'CDM';
  const isGk = pos === 'GK';

  const expectedDecay: Record<keyof CoreAttributes, number> = {
    pace: 0,
    shooting: 0,
    passing: 0,
    dribbling: 0,
    defending: 0,
    physical: 0,
  };

  if (isWinger || isStriker || isFullback) {
    // Wingers/forwards/fullbacks start losing pace sharply at 29-30
    if (ageBefore >= 29) {
      const yrs = ageBefore - 28;
      expectedDecay.pace = -(1.4 + yrs * 0.68);
      expectedDecay.physical = -(0.6 + yrs * 0.45);
    }
    if (ageBefore >= 31) {
      const yrs = ageBefore - 30;
      expectedDecay.dribbling = -(0.55 + yrs * 0.38);
      expectedDecay.shooting = isStriker ? -(0.3 + yrs * 0.3) : -(0.5 + yrs * 0.35);
      expectedDecay.passing = -(0.2 + yrs * 0.2);
      expectedDecay.defending = isFullback ? -(0.45 + yrs * 0.32) : -(0.2 + yrs * 0.15);
    }
  } else if (isMid) {
    // CAM/CM hold technicals strongly through 32-34
    if (ageBefore >= 30) {
      const yrs = ageBefore - 29;
      expectedDecay.pace = -(0.85 + yrs * 0.42);
      expectedDecay.physical = -(0.45 + yrs * 0.35);
    }
    if (ageBefore >= 33) {
      const yrs = ageBefore - 32;
      expectedDecay.dribbling = -(0.55 + yrs * 0.35);
      expectedDecay.passing = -(0.35 + yrs * 0.32);
      expectedDecay.shooting = -(0.45 + yrs * 0.3);
      expectedDecay.defending = -(0.4 + yrs * 0.3);
    }
  } else if (isAnchor) {
    // CB/CDM peak through 32-34
    if (ageBefore >= 31) {
      const yrs = ageBefore - 30;
      expectedDecay.pace = -(0.75 + yrs * 0.38);
    }
    if (ageBefore >= 33) {
      const yrs = ageBefore - 32;
      expectedDecay.physical = -(0.5 + yrs * 0.35);
      expectedDecay.defending = -(0.35 + yrs * 0.32);
      expectedDecay.passing = -(0.25 + yrs * 0.22);
      expectedDecay.dribbling = -(0.35 + yrs * 0.25);
    }
  } else if (isGk) {
    // GK remains elite through 35+ and playable into 40+
    if (ageBefore >= 35) {
      const yrs = ageBefore - 34;
      expectedDecay.pace = -(0.45 + yrs * 0.28); // diving
      expectedDecay.dribbling = -(0.4 + yrs * 0.28); // reflexes
      expectedDecay.physical = -(0.3 + yrs * 0.22);
    }
    if (ageBefore >= 37) {
      const yrs = ageBefore - 36;
      expectedDecay.shooting = -(0.35 + yrs * 0.25); // handling
      expectedDecay.defending = -(0.25 + yrs * 0.2); // positioning
      expectedDecay.passing = -(0.2 + yrs * 0.15);
    }
  }

  const attributeDeltas: Partial<CoreAttributes> = {};
  for (const key of ATTR_KEYS) {
    const base = expectedDecay[key];
    if (base < 0) {
      const noise = rng.range(0.78, 1.24);
      const delta = Number((base * coachDecayMult * noise).toFixed(2));
      const nextVal = clamp(player.attributes[key] + delta, 20, 99);
      const actual = Number((nextVal - player.attributes[key]).toFixed(2));
      player.attributes[key] = nextVal;
      attributeDeltas[key] = actual;
    } else if (ageBefore >= 26 && ageBefore <= 32 && (key === 'passing' || key === 'defending') && rng.chance(0.28)) {
      // Veteran tactical maturity slight boost
      const bump = Number(rng.range(0.2, 0.6).toFixed(2));
      const nextVal = clamp(player.attributes[key] + bump, 20, 99);
      if (nextVal > player.attributes[key]) {
        attributeDeltas[key] = Number((nextVal - player.attributes[key]).toFixed(2));
        player.attributes[key] = nextVal;
      }
    }
  }

  // Veteran mental growth
  if (ageBefore >= 25 && ageBefore <= 34) {
    player.mental.composure = clamp(player.mental.composure + (rng.chance(0.55) ? 1 : 0), 20, 99);
    player.mental.leadership = clamp(player.mental.leadership + (rng.chance(0.5) ? 1 : 0), 20, 99);
  }

  if (options?.advanceAge !== false) {
    player.age += 1;
  }

  const ovrAfter = computeOvr(player.attributes, player.position, roleWeights);
  player.ovr = ovrAfter;
  player.hidden.ca = clamp(Math.round(ovrAfter), 30, 99);

  const retirementSuggested = isGk
    ? player.age >= 41 || (player.age >= 38 && ovrAfter < 66)
    : player.age >= 37 || (player.age >= 34 && ovrAfter < 62);

  const ovrDiff = ovrAfter - ovrBefore;
  let summaryLine: string;
  if (ovrDiff >= 0 && ageBefore >= 29) {
    summaryLine = `${ageBefore} 岁的你依托出色保养保持了巅峰水准（综合能力 ${ovrBefore} → ${ovrAfter}）。`;
  } else if (ovrDiff >= -1) {
    summaryLine = `年龄增长带来轻微身体波动（综合能力 ${ovrBefore} → ${ovrAfter}）。`;
  } else {
    summaryLine = `岁月不饶人，身体机能开始下滑（综合能力 ${ovrBefore} → ${ovrAfter}）${fitnessLevel > 0 ? '，私人教练已尽力延缓衰老。' : '。'}`;
  }

  return {
    ageBefore,
    ageAfter: player.age,
    attributeDeltas,
    ovrBefore,
    ovrAfter,
    retirementSuggested,
    summaryLine,
  };
}

// ============================================================================
// 8. Trait Three-Stage Evolution
// ============================================================================

export function awardTraitXp(
  player: PlayerState,
  traitId: string,
  xpAmount: number,
): TraitEvolutionResult {
  const trait = player.traits.find((t) => t.id === traitId);
  if (!trait) {
    return {
      traitId,
      found: false,
      oldStage: 1,
      newStage: 1,
      xp: 0,
      evolved: false,
      multiplier: 1.0,
      notification: null,
    };
  }

  const oldStage = trait.stage;
  const gain = Math.max(0, Number.isFinite(xpAmount) ? xpAmount : 0);
  trait.xp = clamp(Math.round(trait.xp + gain), 0, 250);

  let newStage: TraitStage = oldStage;
  if (trait.xp >= 250) newStage = 3;
  else if (trait.xp >= 100) newStage = 2;

  // Never regress stage
  if (newStage < oldStage) newStage = oldStage;
  trait.stage = newStage;

  const evolved = newStage > oldStage;
  const mult = getTraitStageMultiplier(newStage);
  const notification = evolved
    ? `特性进化！[${traitId}] 从「${getTraitStageLabel(oldStage)}」晋升为「${getTraitStageLabel(newStage)}」(${mult.toFixed(1)}x)！`
    : null;

  return {
    traitId,
    found: true,
    oldStage,
    newStage,
    xp: trait.xp,
    evolved,
    multiplier: mult,
    notification,
  };
}
