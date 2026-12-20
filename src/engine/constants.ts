import type {
  BodyPart,
  CoreAttributes,
  LifestyleTier,
  LockerRoomTier,
  Position,
  PositionGroup,
  QualitativeOdds,
  SquadStatus,
  TacticalStyle,
  TrainingFocus,
  TrainingIntensity,
} from './types';

export const ENGINE_VERSION = '1.0.0';

export const POSITION_META: Record<
  Position,
  { name: string; group: PositionGroup; x: number; y: number }
> = {
  ST: { name: '中锋', group: 'ATT', x: 50, y: 14 },
  LW: { name: '左边锋', group: 'ATT', x: 18, y: 22 },
  RW: { name: '右边锋', group: 'ATT', x: 82, y: 22 },
  CAM: { name: '前腰', group: 'MID', x: 50, y: 34 },
  LM: { name: '左前卫', group: 'MID', x: 16, y: 48 },
  RM: { name: '右前卫', group: 'MID', x: 84, y: 48 },
  CM: { name: '中前卫', group: 'MID', x: 50, y: 50 },
  CDM: { name: '后腰', group: 'MID', x: 50, y: 65 },
  LB: { name: '左后卫', group: 'DEF', x: 18, y: 74 },
  RB: { name: '右后卫', group: 'DEF', x: 82, y: 74 },
  CB: { name: '中后卫', group: 'DEF', x: 50, y: 80 },
  GK: { name: '门将', group: 'GK', x: 50, y: 93 },
};

export const ATTR_LABELS_OUTFIELD: Record<keyof CoreAttributes, string> = {
  pace: '速度爆发',
  shooting: '射门终结',
  passing: '组织传球',
  dribbling: '盘带技术',
  defending: '防守选位',
  physical: '身体对抗',
};

export const ATTR_LABELS_GK: Record<keyof CoreAttributes, string> = {
  pace: '扑救鱼跃',
  shooting: '手型控球',
  passing: '大脚出球',
  dribbling: '反应速度',
  defending: '站位预判',
  physical: '高空控制',
};

export function getAttrLabels(position: Position): Record<keyof CoreAttributes, string> {
  return position === 'GK' ? ATTR_LABELS_GK : ATTR_LABELS_OUTFIELD;
}

export const SQUAD_STATUS_META: Record<
  SquadStatus,
  { label: string; expectedStartRatio: number; rank: number; wageWeight: number }
> = {
  key_player: { label: '绝对核心', expectedStartRatio: 0.82, rank: 5, wageWeight: 1.35 },
  first_team: { label: '常规主力', expectedStartRatio: 0.65, rank: 4, wageWeight: 1.0 },
  rotation: { label: '重要轮换', expectedStartRatio: 0.42, rank: 3, wageWeight: 0.72 },
  impact_sub: { label: '替补奇兵', expectedStartRatio: 0.22, rank: 2, wageWeight: 0.52 },
  youth: { label: '青年梯队', expectedStartRatio: 0.08, rank: 1, wageWeight: 0.25 },
};

export const LOCKER_TIER_META: Record<
  LockerRoomTier,
  { label: string; rank: number; minSupport: number }
> = {
  youth_rookie: { label: '梯队新人', rank: 1, minSupport: 0 },
  fringe: { label: '边缘轮换', rank: 2, minSupport: 25 },
  regular: { label: '常规成员', rank: 3, minSupport: 45 },
  core_leader: { label: '核心骨干', rank: 4, minSupport: 68 },
  captain: { label: '更衣室领袖 / 队长', rank: 5, minSupport: 85 },
};

export const TACTICAL_STYLE_LABELS: Record<TacticalStyle, string> = {
  gegenpress: '高位逼抢',
  tiki_taka: '传控渗透',
  counter_attack: '快速防反',
  wing_play: '两翼齐飞',
  catenaccio: '铁血防反',
  balanced: '平衡攻守',
};

export const TRAINING_FOCUS_LABELS: Record<TrainingFocus, string> = {
  pace: '速度爆发专项',
  shooting: '射门终结专项',
  passing: '组织传球专项',
  dribbling: '盘带技术专项',
  defending: '防守位置专项',
  physical: '身体对抗专项',
  tactical: '战术磨合演练',
  recovery: '专项体能恢复',
};

export const TRAINING_INTENSITY_META: Record<
  TrainingIntensity,
  { label: string; loadAdd: number; growthMult: number; fatigueDelta: number }
> = {
  light: { label: '轻度恢复', loadAdd: 16, growthMult: 0.55, fatigueDelta: +10 },
  standard: { label: '标准合练', loadAdd: 34, growthMult: 1.0, fatigueDelta: 0 },
  high: { label: '高强度加练', loadAdd: 54, growthMult: 1.32, fatigueDelta: -7 },
  extreme: { label: '魔鬼加练', loadAdd: 76, growthMult: 1.58, fatigueDelta: -15 },
};

export const BODY_PART_META: Record<BodyPart, { label: string; zone: 'upper' | 'core' | 'thigh' | 'knee' | 'lower' }> = {
  hamstring: { label: '腿筋（股二头肌）', zone: 'thigh' },
  quadriceps: { label: '股四头肌', zone: 'thigh' },
  groin: { label: '腹股沟', zone: 'core' },
  calf: { label: '小腿肌群', zone: 'lower' },
  knee_meniscus: { label: '膝盖半月板', zone: 'knee' },
  knee_acl: { label: '膝盖十字韧带 (ACL)', zone: 'knee' },
  ankle: { label: '脚踝韧带', zone: 'lower' },
  shoulder: { label: '肩部关节', zone: 'upper' },
  back: { label: '腰背部肌肉', zone: 'core' },
  foot: { label: '足部跖骨', zone: 'lower' },
};

export const LIFESTYLE_META: Record<
  LifestyleTier,
  { label: string; spendRatio: number; followerMult: number; sponsorMult: number; rank: number; minWeeklyFloor: number }
> = {
  frugal: { label: '简朴自律', spendRatio: 0.10, followerMult: 0.85, sponsorMult: 0.75, rank: 1, minWeeklyFloor: 400 },
  comfortable: { label: '体面中产', spendRatio: 0.25, followerMult: 1.05, sponsorMult: 1.0, rank: 2, minWeeklyFloor: 1500 },
  luxury: { label: '奢华名流', spendRatio: 0.55, followerMult: 1.45, sponsorMult: 1.45, rank: 3, minWeeklyFloor: 8000 },
  extravagant: { label: '极致挥霍', spendRatio: 0.75, followerMult: 1.9, sponsorMult: 1.8, rank: 4, minWeeklyFloor: 28000 },
};

export function probabilityToQualitativeOdds(prob: number): QualitativeOdds {
  if (prob >= 0.78) return '十拿九稳';
  if (prob >= 0.60) return '颇有把握';
  if (prob >= 0.42) return '五五开';
  if (prob >= 0.25) return '冒险一搏';
  return '孤注一掷';
}

export function clamp(val: number, min: number, max: number): number {
  if (Number.isNaN(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function formatMoney(eur: number): string {
  const abs = Math.abs(eur);
  const sign = eur < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}€${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}€${Math.round(abs / 1_000).toLocaleString()}K`;
  }
  return `${sign}€${Math.round(abs).toLocaleString()}`;
}

export function formatWage(eur: number): string {
  const abs = Math.abs(eur);
  const sign = eur < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}€${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 10_000) {
    return `${sign}€${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}€${Math.round(abs).toLocaleString()}`;
}

export function formatSeasonLabel(season: number): string {
  return `${season}/${String((season + 1) % 100).padStart(2, '0')}`;
}

export function weekToCalendarLabel(season: number, week: number): string {
  // Week 1 = Jul W1 of `season`, Week 26 = Dec W4, Week 27 = Jan W1 of `season+1`, Week 52 = Jun W4
  const monthNames = [
    '7月', '8月', '9月', '10月', '11月', '12月',
    '1月', '2月', '3月', '4月', '5月', '6月',
  ];
  const clamped = clamp(week, 1, 52);
  const monthIndex = Math.min(11, Math.floor(((clamped - 1) * 12) / 52));
  const year = monthIndex < 6 ? season : season + 1;
  const weekInMonth = ((clamped - 1) % 4) + 1;
  return `${year}年${monthNames[monthIndex]} 第${weekInMonth}周`;
}

export function isSummerWindow(week: number): boolean {
  return week >= 1 && week <= 9;
}

export function isWinterWindow(week: number): boolean {
  return week >= 27 && week <= 30;
}

export function isTransferWindowOpen(week: number): boolean {
  return isSummerWindow(week) || isWinterWindow(week);
}

/** Single canonical contract end-season formula shared across engine and UI */
export function calculateContractEndSeason(startSeason: number, years: number): number {
  const clampedYears = Math.max(1, Math.round(years));
  return startSeason + clampedYears - 1;
}

/** Qualitative negotiation attitude label (fog-of-war safe, no raw patience number) */
export function patienceToQualitativeLabel(patience: number): {
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'crimson';
} {
  if (patience >= 72) return { label: '对方态度积极', tone: 'emerald' };
  if (patience >= 45) return { label: '谈判进入拉锯', tone: 'sky' };
  if (patience >= 22) return { label: '对方已显不耐', tone: 'amber' };
  return { label: '最后通牒边缘', tone: 'crimson' };
}

/** Single authoritative current registered club ID (null when Free Agent) */
export function getRegisteredClubId(player: { isFreeAgent?: boolean; clubId: string }): string | null {
  if (player.isFreeAgent || !player.clubId) return null;
  return player.clubId;
}

export function hasActiveClubRegistration(player: { isFreeAgent?: boolean; clubId: string }): boolean {
  return getRegisteredClubId(player) !== null;
}
