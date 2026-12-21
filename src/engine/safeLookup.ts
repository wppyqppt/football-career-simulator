// ============================================================================
// Pure Leaf Module: Prototype-Safe Lookup Primitives & Canonical Enum Sets
// Zero runtime imports — strictly acyclic DAG for both src/engine/* & src/storage/*
// Enforces Invariant #89 (Zero Prototype-Chain Leakage & Single Allowlist Truth)
// ============================================================================

import type {
  ActiveStoryEvent,
  BodyPart,
  CareerMemoryTag,
  CausalChainId,
  InjurySeverity,
  MatchCompetitionType,
  MatchSelectionStatus,
  OpponentTacticalProfile,
  QualitativeOdds,
  TacticalClueTone,
  TacticalInstructionChoice,
  TacticalStyle,
} from './types';

// ============================================================================
// 1. Prototype-Safe Property & Dictionary Primitives
// ============================================================================

const DANGEROUS_PROTO_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

/**
 * Returns true for keys that can collide with Object.prototype or trigger prototype pollution
 * when used as dynamic dictionary / entity identifiers.
 * NOTE: Only for dictionary/entity keys — never apply as a blanket filter on user display text.
 */
export function isDangerousProtoKey(key: string): boolean {
  return DANGEROUS_PROTO_KEYS.has(key);
}

/** True iff `value` is a non-null, non-array plain object. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Prototype-safe own-property check (never walks Object.prototype). */
export function hasOwn(obj: unknown, key: string): boolean {
  if (!obj || typeof obj !== 'object') return false;
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Safe own-property dictionary lookup.
 * Returns `undefined` if `record` is not an object, `key` is not a string,
 * `key` is a dangerous prototype key, or `key` is not an own property of `record`.
 */
export function safeGet<T>(
  record: Readonly<Record<string, T>> | null | undefined,
  key: unknown,
): T | undefined {
  if (!record || typeof record !== 'object' || typeof key !== 'string' || isDangerousProtoKey(key)) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Safe entity-ID validator for dynamic dictionary lookups (e.g. clubId, managerId, npcId). */
export function isSafeEntityKey(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !isDangerousProtoKey(value);
}

// ============================================================================
// 2. Runtime Primitive Type Guards
// ============================================================================

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isOptionalFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || isFiniteNumber(value);
}

export function isEnumValue<T extends string>(
  value: unknown,
  validSet: ReadonlySet<T>,
): value is T {
  return typeof value === 'string' && validSet.has(value as T);
}

// ============================================================================
// 3. Canonical Persisted Enum Sets (Single Source of Truth across engine & storage)
// ============================================================================

export const CAUSAL_CHAIN_ID_LIST: readonly CausalChainId[] = [
  'causal_mentor_summons',
  'causal_displaced_teammate_reunion',
  'causal_injured_trophy_echo',
  'causal_mentor_becomes_manager',
  'causal_penalty_redemption_arc',
  'causal_former_club_reception',
  'causal_academy_letter',
  'causal_national_hero_return',
  'causal_red_card_maturity',
  'causal_decade_rival_respect',
] as const;

export const CAUSAL_CHAIN_ID_SET: ReadonlySet<CausalChainId> = new Set(CAUSAL_CHAIN_ID_LIST);

export const BODY_PART_LIST: readonly BodyPart[] = [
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
] as const;

export const BODY_PART_SET: ReadonlySet<BodyPart> = new Set(BODY_PART_LIST);

export const TACTICAL_CLUE_TONE_LIST: readonly TacticalClueTone[] = [
  'emerald',
  'amber',
  'crimson',
  'sky',
] as const;

export const TACTICAL_CLUE_TONE_SET: ReadonlySet<TacticalClueTone> = new Set(
  TACTICAL_CLUE_TONE_LIST,
);

export const TACTICAL_INSTRUCTION_LIST: readonly TacticalInstructionChoice[] = [
  'obey_defend',
  'hold_counter',
  'high_press',
] as const;

export const TACTICAL_INSTRUCTION_SET: ReadonlySet<TacticalInstructionChoice> = new Set(
  TACTICAL_INSTRUCTION_LIST,
);

export const OPP_TACTICAL_PROFILE_LIST: readonly OpponentTacticalProfile[] = [
  'gegenpress',
  'catenaccio',
  'high_line',
  'wing_play',
  'balanced',
] as const;

export const OPP_TACTICAL_PROFILE_SET: ReadonlySet<OpponentTacticalProfile> = new Set(
  OPP_TACTICAL_PROFILE_LIST,
);

export const TACTICAL_STYLE_LIST: readonly TacticalStyle[] = [
  'tiki_taka',
  'gegenpress',
  'counter_attack',
  'catenaccio',
  'wing_play',
  'balanced',
] as const;

export const TACTICAL_STYLE_SET: ReadonlySet<TacticalStyle> = new Set(TACTICAL_STYLE_LIST);

export const INJURY_SEVERITY_LIST: readonly InjurySeverity[] = [
  'minor',
  'moderate',
  'serious',
  'catastrophic',
] as const;

export const INJURY_SEVERITY_SET: ReadonlySet<InjurySeverity> = new Set(INJURY_SEVERITY_LIST);

export const QUALITATIVE_ODDS_LIST: readonly QualitativeOdds[] = [
  '十拿九稳',
  '颇有把握',
  '五五开',
  '冒险一搏',
  '孤注一掷',
] as const;

export const QUALITATIVE_ODDS_SET: ReadonlySet<QualitativeOdds> = new Set(QUALITATIVE_ODDS_LIST);

export const CAREER_MEMORY_TAG_LIST: readonly CareerMemoryTag[] = [
  'final_winner',
  'penalty_miss',
  'penalty_redemption',
  'former_club_away',
  'injured_trophy',
  'red_card_heartbreak',
  'loyalty_stand',
  'international_glory',
] as const;

export const CAREER_MEMORY_TAG_SET: ReadonlySet<CareerMemoryTag> = new Set(CAREER_MEMORY_TAG_LIST);

export const MATCH_SELECTION_STATUS_LIST: readonly MatchSelectionStatus[] = [
  'starter',
  'bench',
  'not_selected',
  'injured_out',
  'suspended',
] as const;

export const MATCH_SELECTION_STATUS_SET: ReadonlySet<MatchSelectionStatus> = new Set(
  MATCH_SELECTION_STATUS_LIST,
);

export const CLUB_COMPETITION_TYPE_LIST: readonly MatchCompetitionType[] = [
  'league',
  'domestic_cup',
  'ucl',
  'uel',
  'uecl',
  'libertadores',
  'afc_cl',
  'friendly',
] as const;

export const CLUB_COMPETITION_TYPE_SET: ReadonlySet<MatchCompetitionType> = new Set(
  CLUB_COMPETITION_TYPE_LIST,
);

export const INTL_COMPETITION_TYPE_LIST: readonly MatchCompetitionType[] = [
  'world_cup',
  'continental_cup',
] as const;

export const INTL_COMPETITION_TYPE_SET: ReadonlySet<MatchCompetitionType> = new Set(
  INTL_COMPETITION_TYPE_LIST,
);

export const MATCH_COMPETITION_TYPE_SET: ReadonlySet<MatchCompetitionType> = new Set([
  ...CLUB_COMPETITION_TYPE_LIST,
  ...INTL_COMPETITION_TYPE_LIST,
]);

// ============================================================================
// 4. Shared Structural Validator for ActiveStoryEvent.causalMeta (#75/#76/#89)
// ============================================================================

export type CausalEventMeta = NonNullable<ActiveStoryEvent['causalMeta']>;

export function isValidCausalMeta(
  raw: unknown,
  expectedChainId?: CausalChainId,
): raw is CausalEventMeta {
  if (!isPlainObject(raw)) return false;
  if (!isNonEmptyString(raw.echoId)) return false;
  if (!isEnumValue(raw.chainId, CAUSAL_CHAIN_ID_SET)) return false;
  if (expectedChainId && raw.chainId !== expectedChainId) return false;
  if (
    !isOptionalString(raw.sourceNpcId) ||
    !isOptionalString(raw.sourceClubId) ||
    !isOptionalString(raw.sourceFixtureId) ||
    !isOptionalString(raw.sourceMemoryId)
  ) {
    return false;
  }
  if (raw.bodyPart !== undefined && !isEnumValue(raw.bodyPart, BODY_PART_SET)) {
    return false;
  }
  if (!isOptionalFiniteNumber(raw.builtWeek) || !isOptionalFiniteNumber(raw.builtSeason)) {
    return false;
  }
  return true;
}
