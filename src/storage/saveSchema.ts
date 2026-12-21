// ============================================================================
// Authoritative Persisted-Field Schema, Validation, Sanitization & Migration
// Single Source of Truth for Save Import Validation & Load Normalization
// Strictly acyclic: imports ONLY ../engine/safeLookup & type-only ../engine/types
// Enforces Invariants #72, #79, #84, #89, #90
// ============================================================================

import {
  BODY_PART_LIST,
  BODY_PART_SET,
  CAREER_MEMORY_TAG_SET,
  CAUSAL_CHAIN_ID_SET,
  CLUB_COMPETITION_TYPE_SET,
  INJURY_SEVERITY_SET,
  INTL_COMPETITION_TYPE_SET,
  MATCH_COMPETITION_TYPE_SET,
  MATCH_SELECTION_STATUS_SET,
  OPP_TACTICAL_PROFILE_SET,
  QUALITATIVE_ODDS_SET,
  TACTICAL_CLUE_TONE_SET,
  TACTICAL_INSTRUCTION_SET,
  TACTICAL_STYLE_SET,
  hasOwn,
  isDangerousProtoKey,
  isEnumValue,
  isFiniteNumber,
  isNonEmptyString,
  isOptionalFiniteNumber,
  isOptionalString,
  isPlainObject,
  isSafeEntityKey,
  isValidCausalMeta,
  safeGet,
} from '../engine/safeLookup';
import { COUNTRIES_MAP } from '../data/countries';
import type {
  ActiveInjury,
  BodyPart,
  BodyPartHistory,
  CareerMemoryTag,
  CausalEchoRecord,
  ClubData,
  Confederation,
  CoreAttributes,
  GameState,
  InternationalKnockoutMatch,
  InternationalTournamentState,
  InternationalTournamentType,
  KeyMomentChoice,
  KeyMomentPrompt,
  LeagueData,
  LeagueRules,
  LiveMatchEvent,
  ManagerEntity,
  MatchFixture,
  MatchResult,
  MatchTacticalMemory,
  MatchTacticalPatternEntry,
  OpponentTacticalProfile,
  PlayerMatchStats,
  PreMatchMedicalDilemma,
  SeasonStats,
  TacticalContextClue,
  TacticalInstructionChoice,
  TacticalPatternId,
} from '../engine/types';

// ============================================================================
// 1. Persisted-Field Registry (Canonical Governance Metadata)
// ============================================================================

export type PersistedFieldKind =
  | 'array'
  | 'object'
  | 'string'
  | 'number'
  | 'enum';

export type PersistedFieldImportPolicy =
  | 'reject_invalid'
  | 'reject_non_array_or_bad_element'
  | 'reject_non_object_or_bad_meta';

export type PersistedFieldLoadPolicy =
  | 'filter_invalid_elements'
  | 'delete_if_invalid'
  | 'reset_to_null'
  | 'reset_to_balanced'
  | 'infer_or_fallback_season'
  | 'repair_complete_profile'
  | 'reset_to_empty_string'
  | 'strip_invalid_dict_entries';

export interface PersistedFieldDescriptor {
  readonly path: string;
  readonly kind: PersistedFieldKind;
  readonly nullable: boolean;
  readonly optional: boolean;
  readonly importPolicy: PersistedFieldImportPolicy;
  readonly loadPolicy: PersistedFieldLoadPolicy;
}

export const PERSISTED_FIELD_REGISTRY: readonly PersistedFieldDescriptor[] = [
  {
    path: 'causalEchoes',
    kind: 'array',
    nullable: false,
    optional: true,
    importPolicy: 'reject_non_array_or_bad_element',
    loadPolicy: 'filter_invalid_elements',
  },
  {
    path: 'fixtures[].result.tacticalDebrief',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'fixtures[].opponentTacticalProfile',
    kind: 'enum',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'activeLiveMatch.tacticalDebrief',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'activeLiveMatch.finalResult.tacticalDebrief',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'activeLiveMatch.pendingMoment.contextClues',
    kind: 'array',
    nullable: false,
    optional: true,
    importPolicy: 'reject_non_array_or_bad_element',
    loadPolicy: 'filter_invalid_elements',
  },
  {
    path: 'activeLiveMatch.activeInstruction',
    kind: 'enum',
    nullable: true,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'reset_to_null',
  },
  {
    path: 'activeLiveMatch.opponentTacticalProfile',
    kind: 'enum',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'reset_to_balanced',
  },
  {
    path: 'activeLiveMatch.fixture.opponentTacticalProfile',
    kind: 'enum',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'world.internationalTournament.matches[].tacticalDebrief',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'pendingInternationalTournament.matches[].tacticalDebrief',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'pendingEvent.causalMeta',
    kind: 'object',
    nullable: false,
    optional: true,
    importPolicy: 'reject_non_object_or_bad_meta',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'relationships[].retiredToManagerId',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'relationships[].formerClubId',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'relationships[].firstMetSeason',
    kind: 'number',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'infer_or_fallback_season',
  },
  {
    path: 'player.careerMemories[].bodyPart',
    kind: 'enum',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'delete_if_invalid',
  },
  {
    path: 'seasonHistory',
    kind: 'array',
    nullable: false,
    optional: true,
    importPolicy: 'reject_non_array_or_bad_element',
    loadPolicy: 'filter_invalid_elements',
  },
  {
    path: 'fixtures',
    kind: 'array',
    nullable: false,
    optional: false,
    importPolicy: 'reject_non_array_or_bad_element',
    loadPolicy: 'filter_invalid_elements',
  },
  {
    path: 'player.medical',
    kind: 'object',
    nullable: false,
    optional: false,
    importPolicy: 'reject_invalid',
    loadPolicy: 'repair_complete_profile',
  },
  {
    path: 'player.clubId',
    kind: 'string',
    nullable: false,
    optional: true,
    importPolicy: 'reject_invalid',
    loadPolicy: 'reset_to_empty_string',
  },
  {
    path: 'world.clubs',
    kind: 'object',
    nullable: false,
    optional: false,
    importPolicy: 'reject_invalid',
    loadPolicy: 'strip_invalid_dict_entries',
  },
] as const;

export const REQUIRED_SAVE_KEYS = [
  'saveId',
  'seed',
  'season',
  'week',
  'prngState',
  'player',
  'world',
  'fixtures',
] as const;

// ============================================================================
// 2. Clone Helper (shared by saveSchema.ts & saveDb.ts; no constants.ts edit)
// ============================================================================

export function deepClone<T>(val: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(val);
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

// ============================================================================
// 3. Structural Element & Field Validators (backed by safeLookup.ts)
// ============================================================================

export function isValidCausalEchoRecord(raw: unknown): raw is CausalEchoRecord {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.id) &&
    isEnumValue(raw.chainId, CAUSAL_CHAIN_ID_SET) &&
    isNonEmptyString(raw.title) &&
    typeof raw.originSummary === 'string' &&
    typeof raw.echoSummary === 'string' &&
    isFiniteNumber(raw.sourceSeason) &&
    isFiniteNumber(raw.triggeredSeason) &&
    isFiniteNumber(raw.triggeredWeek) &&
    isOptionalString(raw.choiceLabel) &&
    isOptionalString(raw.sourceNpcId) &&
    isOptionalString(raw.sourceNpcName) &&
    isOptionalString(raw.sourceClubId) &&
    isOptionalString(raw.sourceFixtureId) &&
    isOptionalString(raw.sourceMemoryId) &&
    isOptionalString(raw.consequenceManagerId) &&
    isOptionalString(raw.consequenceOfferId) &&
    (raw.bodyPart === undefined || isEnumValue(raw.bodyPart, BODY_PART_SET))
  );
}

export function isValidTacticalClue(raw: unknown): raw is TacticalContextClue {
  if (!isPlainObject(raw)) return false;
  return (
    typeof raw.id === 'string' &&
    typeof raw.tag === 'string' &&
    typeof raw.text === 'string' &&
    isEnumValue(raw.tone, TACTICAL_CLUE_TONE_SET)
  );
}

export function isValidOptionalInstruction(
  raw: unknown,
): raw is TacticalInstructionChoice | null | undefined {
  return (
    raw === undefined ||
    raw === null ||
    isEnumValue(raw, TACTICAL_INSTRUCTION_SET)
  );
}

export function isValidOptionalOppProfile(
  raw: unknown,
): raw is OpponentTacticalProfile | undefined {
  return raw === undefined || isEnumValue(raw, OPP_TACTICAL_PROFILE_SET);
}

export function isValidContextClues(raw: unknown): raw is TacticalContextClue[] | undefined {
  return raw === undefined || (Array.isArray(raw) && raw.every((c) => isValidTacticalClue(c)));
}

export function isValidOptionalDebrief(raw: unknown): raw is string | undefined {
  return isOptionalString(raw);
}

export function isValidSeasonStatsRecord(raw: unknown): raw is SeasonStats {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.season) &&
    isFiniteNumber(raw.age) &&
    typeof raw.clubId === 'string' &&
    !isDangerousProtoKey(raw.clubId) &&
    typeof raw.clubName === 'string' &&
    typeof raw.leagueId === 'string' &&
    !isDangerousProtoKey(raw.leagueId) &&
    typeof raw.leagueName === 'string' &&
    (raw.isLoan === undefined || typeof raw.isLoan === 'boolean') &&
    isFiniteNumber(raw.appearances) &&
    isFiniteNumber(raw.starts) &&
    isFiniteNumber(raw.minutes) &&
    isFiniteNumber(raw.goals) &&
    isFiniteNumber(raw.assists) &&
    isFiniteNumber(raw.xg) &&
    isFiniteNumber(raw.xa) &&
    isFiniteNumber(raw.avgRating) &&
    isFiniteNumber(raw.manOfTheMatch) &&
    isFiniteNumber(raw.yellowCards) &&
    isFiniteNumber(raw.redCards) &&
    isFiniteNumber(raw.cleanSheets) &&
    Array.isArray(raw.trophies) &&
    raw.trophies.every((t) => typeof t === 'string') &&
    isFiniteNumber(raw.leaguePosition) &&
    isFiniteNumber(raw.endOvr) &&
    isFiniteNumber(raw.nationalCaps) &&
    isFiniteNumber(raw.nationalGoals)
  );
}

export function isValidPlayerMatchStats(raw: unknown): raw is PlayerMatchStats {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.minutes) &&
    typeof raw.started === 'boolean' &&
    isFiniteNumber(raw.rating) &&
    isFiniteNumber(raw.goals) &&
    isFiniteNumber(raw.assists) &&
    isFiniteNumber(raw.xg) &&
    isFiniteNumber(raw.xa) &&
    isFiniteNumber(raw.keyPasses) &&
    isFiniteNumber(raw.dribbles) &&
    isFiniteNumber(raw.tackles) &&
    isFiniteNumber(raw.saves) &&
    isFiniteNumber(raw.yellowCards) &&
    typeof raw.redCard === 'boolean' &&
    isFiniteNumber(raw.fatigueCost) &&
    typeof raw.playedWithInjection === 'boolean'
  );
}

export function isValidMatchResult(raw: unknown): raw is MatchResult {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.homeGoals) &&
    isFiniteNumber(raw.awayGoals) &&
    isOptionalBoolean(raw.extraTime) &&
    (raw.penaltyShootout === undefined || isValidPenaltyShootout(raw.penaltyShootout)) &&
    isOptionalString(raw.winnerTeamId) &&
    isValidPlayerMatchStats(raw.playerStats) &&
    typeof raw.manOfTheMatch === 'boolean' &&
    typeof raw.summaryLine === 'string' &&
    isValidOptionalDebrief(raw.tacticalDebrief)
  );
}

function sanitizeMatchResultOptionalFields(res: Record<string, unknown>): void {
  if (!isValidOptionalDebrief(res.tacticalDebrief)) {
    delete res.tacticalDebrief;
  }
  if (!isOptionalBoolean(res.extraTime)) {
    delete res.extraTime;
  }
  if (res.penaltyShootout !== undefined && !isValidPenaltyShootout(res.penaltyShootout)) {
    delete res.penaltyShootout;
  }
  if (!isOptionalString(res.winnerTeamId)) {
    delete res.winnerTeamId;
  }
}

const LIVE_MATCH_EVENT_TYPE_SET: ReadonlySet<LiveMatchEvent['type']> = new Set([
  'kickoff',
  'goal',
  'chance',
  'card',
  'save',
  'injury',
  'sub',
  'decision',
  'whistle',
  'commentary',
]);

const LIVE_MATCH_EVENT_TEAM_SET: ReadonlySet<LiveMatchEvent['team']> = new Set([
  'player',
  'opponent',
  'neutral',
]);

const PRE_MATCH_DILEMMA_OPTION_ID_SET: ReadonlySet<
  PreMatchMedicalDilemma['options'][number]['id']
> = new Set(['rest', 'bench', 'inject']);

const INTL_MATCH_STAGE_SET: ReadonlySet<InternationalKnockoutMatch['stage']> = new Set([
  'qf',
  'sf',
  'final',
]);

const INTL_TOURNAMENT_TYPE_SET: ReadonlySet<InternationalTournamentType> = new Set([
  'world_cup',
  'euro',
  'copa_america',
  'afcon',
  'asian_cup',
  'gold_cup',
]);

const INTL_CONFEDERATION_SET: ReadonlySet<Confederation | 'FIFA'> = new Set([
  'UEFA',
  'CONMEBOL',
  'AFC',
  'CAF',
  'CONCACAF',
  'FIFA',
]);

const INTL_TOURNAMENT_STAGE_SET: ReadonlySet<
  NonNullable<InternationalTournamentState['currentStage']>
> = new Set(['qf', 'sf', 'final', 'completed']);

export function isValidInternationalKnockoutMatch(
  raw: unknown,
): raw is InternationalKnockoutMatch {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.id) &&
    isSafeEntityKey(raw.tournamentId) &&
    isEnumValue(raw.stage, INTL_MATCH_STAGE_SET) &&
    typeof raw.roundName === 'string' &&
    isSafeEntityKey(raw.homeCountryCode) &&
    isSafeEntityKey(raw.awayCountryCode) &&
    typeof raw.played === 'boolean' &&
    isOptionalFiniteNumber(raw.homeScore) &&
    isOptionalFiniteNumber(raw.awayScore) &&
    isOptionalBoolean(raw.extraTime) &&
    (raw.penaltyShootout === undefined || isValidPenaltyShootout(raw.penaltyShootout)) &&
    (raw.winnerCountryCode === undefined || isSafeEntityKey(raw.winnerCountryCode)) &&
    isValidOptionalDebrief(raw.tacticalDebrief)
  );
}

const STAGE_REQUIRED_MATCH_COUNT: Record<'qf' | 'sf' | 'final', number> = {
  qf: 4,
  sf: 2,
  final: 1,
};

const TOURNAMENT_TYPE_CONFEDERATION: Record<
  Exclude<InternationalTournamentType, 'world_cup'>,
  Confederation
> = {
  euro: 'UEFA',
  copa_america: 'CONMEBOL',
  afcon: 'CAF',
  asian_cup: 'AFC',
  gold_cup: 'CONCACAF',
};

function isEligibleCountryForTournament(
  code: unknown,
  type: InternationalTournamentType,
): code is string {
  if (!isSafeEntityKey(code)) return false;
  const country = safeGet(COUNTRIES_MAP, code);
  if (!country) return false;
  if (type === 'world_cup') return true;
  return country.confederation === TOURNAMENT_TYPE_CONFEDERATION[type];
}

function getExpectedBracketSizeForTournament(type: InternationalTournamentType): 8 | 4 | 2 {
  if (type === 'world_cup' || type === 'euro') return 8;
  if (type === 'gold_cup') return 2;
  return 4;
}

function getStageSequenceForBracketSize(size: 8 | 4 | 2): readonly ('qf' | 'sf' | 'final')[] {
  if (size === 8) return ['qf', 'sf', 'final'];
  if (size === 4) return ['sf', 'final'];
  return ['final'];
}

function extractUniqueOpeningParticipants(
  openingMatches: readonly InternationalKnockoutMatch[],
  expectedBracketSize: 8 | 4 | 2,
  type: InternationalTournamentType,
): string[] | null {
  if (openingMatches.length * 2 !== expectedBracketSize) return null;
  const participants: string[] = [];
  const seen = new Set<string>();
  for (const m of openingMatches) {
    // R15-P1-02 & R16-P1-01: Reject self-matches, repeated participants, and ineligible countries/confederations
    if (
      !isEligibleCountryForTournament(m.homeCountryCode, type) ||
      !isEligibleCountryForTournament(m.awayCountryCode, type)
    ) {
      return null;
    }
    if (m.homeCountryCode === m.awayCountryCode) return null;
    if (seen.has(m.homeCountryCode) || seen.has(m.awayCountryCode)) return null;
    seen.add(m.homeCountryCode);
    seen.add(m.awayCountryCode);
    participants.push(m.homeCountryCode, m.awayCountryCode);
  }
  return participants;
}

export function deriveAuthoritativeKnockoutWinner(
  m: InternationalKnockoutMatch,
): string | null {
  if (!m.played) return null;
  // R14-P1-02: Require complete, non-negative score evidence (never trust winnerCountryCode without scores)
  if (
    !isFiniteNumber(m.homeScore) ||
    !isFiniteNumber(m.awayScore) ||
    m.homeScore < 0 ||
    m.awayScore < 0
  ) {
    return null;
  }
  if (m.homeScore > m.awayScore) return m.homeCountryCode;
  if (m.awayScore > m.homeScore) return m.awayCountryCode;
  if (
    m.penaltyShootout &&
    m.penaltyShootout.homePen >= 0 &&
    m.penaltyShootout.awayPen >= 0 &&
    m.penaltyShootout.homePen !== m.penaltyShootout.awayPen
  ) {
    return m.penaltyShootout.homePen > m.penaltyShootout.awayPen
      ? m.homeCountryCode
      : m.awayCountryCode;
  }
  return null;
}

function isValidPlayedKnockoutResult(m: InternationalKnockoutMatch): boolean {
  if (!m.played) {
    // R17-P2-01: Unplayed matches must not carry fabricated winner/score/shootout evidence
    return (
      m.winnerCountryCode === undefined &&
      m.homeScore === undefined &&
      m.awayScore === undefined &&
      m.penaltyShootout === undefined &&
      m.extraTime !== true
    );
  }
  const derived = deriveAuthoritativeKnockoutWinner(m);
  return derived !== null && m.winnerCountryCode === derived;
}

function clearUnplayedKnockoutResult(m: InternationalKnockoutMatch): void {
  delete m.winnerCountryCode;
  delete m.homeScore;
  delete m.awayScore;
  delete m.penaltyShootout;
  delete m.extraTime;
}

function hasCanonicalStageMatchIds(
  stage: 'qf' | 'sf' | 'final',
  roundMatches: readonly InternationalKnockoutMatch[],
): boolean {
  for (let i = 0; i < roundMatches.length; i += 1) {
    const expectedId = `${roundMatches[i].tournamentId}_${stage}_${i}`;
    if (roundMatches[i].id !== expectedId) return false;
  }
  return true;
}

/**
 * R19-P1-01 & R19-P1-02: Collect every materialized AND reserved unmaterialized knockout
 * match ID (`qf_0..3`, `sf_0..1`, `final_0`) belonging to a tournament snapshot so club
 * fixtures[] and international tournament matches[] are strictly namespace-disjoint.
 */
function collectReservedInternationalMatchIds(tour: unknown): Set<string> {
  const reserved = new Set<string>();
  if (!isPlainObject(tour)) return reserved;
  const tournamentIds = new Set<string>();
  if (isSafeEntityKey(tour.tournamentId)) {
    tournamentIds.add(tour.tournamentId);
  }
  if (isEnumValue(tour.type, INTL_TOURNAMENT_TYPE_SET) && isFiniteNumber(tour.year)) {
    tournamentIds.add(`intl_${tour.type}_${tour.year}`);
  }
  if (Array.isArray(tour.matches)) {
    for (const m of tour.matches) {
      if (isPlainObject(m) && isSafeEntityKey(m.tournamentId)) {
        tournamentIds.add(m.tournamentId);
      }
    }
  }
  const bracketSize = isEnumValue(tour.type, INTL_TOURNAMENT_TYPE_SET)
    ? getExpectedBracketSizeForTournament(tour.type)
    : 8;
  const stageSeq = getStageSequenceForBracketSize(bracketSize);
  for (const tid of tournamentIds) {
    for (const st of stageSeq) {
      const count = STAGE_REQUIRED_MATCH_COUNT[st];
      for (let i = 0; i < count; i += 1) {
        reserved.add(`${tid}_${st}_${i}`);
      }
    }
  }
  return reserved;
}

function collectSettlementLockSets(
  fixtures: unknown,
  pendingTour: unknown,
  worldTour: unknown,
): {
  playedIntlIds: Set<string>;
  unplayedOrFutureIntlIds: Set<string>;
  unplayedClubIds: Set<string>;
  hasLegacyCompletedIntlSummary: boolean;
} {
  const playedIntlIds = new Set<string>();
  const unplayedOrFutureIntlIds = new Set<string>();
  const unplayedClubIds = new Set<string>();
  let hasLegacyCompletedIntlSummary = false;

  if (Array.isArray(fixtures)) {
    for (const fx of fixtures) {
      if (isPlainObject(fx) && isSafeEntityKey(fx.id) && fx.played !== true) {
        unplayedClubIds.add(fx.id);
      }
    }
  }

  // R21-P1-01: Match controller authority (gameController.ts:1073):
  // `pendingInternationalTournament ?? world.internationalTournament` is the sole authoritative
  // settlement bracket. An ahead-of-schedule world snapshot can NEVER legitimize a future/unplayed
  // lock in the authoritative pending bracket!
  const authTour = isPlainObject(pendingTour)
    ? pendingTour
    : isPlainObject(worldTour)
      ? worldTour
      : null;

  if (authTour) {
    if (Array.isArray(authTour.matches)) {
      for (const m of authTour.matches) {
        if (isPlainObject(m) && isSafeEntityKey(m.id) && m.played === true) {
          playedIntlIds.add(m.id);
        }
      }
    } else if (authTour.completed === true) {
      hasLegacyCompletedIntlSummary = true;
    }

    if (!(authTour.completed === true && !Array.isArray(authTour.matches))) {
      for (const reservedId of collectReservedInternationalMatchIds(authTour)) {
        if (!playedIntlIds.has(reservedId)) {
          unplayedOrFutureIntlIds.add(reservedId);
        }
      }
      if (Array.isArray(authTour.matches)) {
        for (const m of authTour.matches) {
          if (
            isPlainObject(m) &&
            isSafeEntityKey(m.id) &&
            m.played !== true &&
            !playedIntlIds.has(m.id)
          ) {
            unplayedOrFutureIntlIds.add(m.id);
          }
        }
      }
    }
  }

  return {
    playedIntlIds,
    unplayedOrFutureIntlIds,
    unplayedClubIds,
    hasLegacyCompletedIntlSummary,
  };
}

function isStaleCompletedFixtureId(
  id: string,
  sets: ReturnType<typeof collectSettlementLockSets>,
  activeLiveIds: ReadonlySet<string>,
): boolean {
  if (sets.unplayedClubIds.has(id)) return true;
  if (sets.unplayedOrFutureIntlIds.has(id)) return true;
  if (activeLiveIds.has(id)) return true;
  if (
    id.startsWith('intl_') &&
    !sets.playedIntlIds.has(id) &&
    !sets.hasLegacyCompletedIntlSummary
  ) {
    return true;
  }
  return false;
}

function isValidSeasonYear(value: unknown): value is number {
  return (
    isFiniteNumber(value) &&
    Number.isSafeInteger(value) &&
    value >= 1950 &&
    value < Number.MAX_SAFE_INTEGER - 1000
  );
}

function isValidCalendarWeek(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 1 && value <= 52;
}

function isValidWeekContextRecord(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  return (
    isValidSeasonYear(raw.season) &&
    isValidCalendarWeek(raw.week) &&
    Array.isArray(raw.completedFixtureIds) &&
    isFiniteNumber(raw.matchLoad) &&
    raw.matchLoad >= 0 &&
    isFiniteNumber(raw.matchMinutes) &&
    raw.matchMinutes >= 0 &&
    isFiniteNumber(raw.injectionExposure) &&
    raw.injectionExposure >= 0 &&
    typeof raw.trainingSettled === 'boolean'
  );
}

function isValidSchedulerStopWeek(value: unknown, maxWeek?: number): value is number {
  if (value === -99) return true;
  if (!isValidCalendarWeek(value)) return false;
  if (maxWeek !== undefined && isValidCalendarWeek(maxWeek) && value > maxWeek) {
    return false;
  }
  return true;
}

function isValidSchedulerContractSeason(value: unknown, currentSeason?: number): value is number {
  if (value === -1) return true;
  if (!isValidSeasonYear(value)) return false;
  if (currentSeason !== undefined && isValidSeasonYear(currentSeason) && value > currentSeason) {
    return false;
  }
  return true;
}

function isValidSchedulerBudgetRecord(
  raw: unknown,
  currentSeason?: number,
  currentWeek?: number,
): boolean {
  if (!isPlainObject(raw)) return false;
  if (!isValidSeasonYear(raw.season)) return false;
  if (currentSeason !== undefined && isValidSeasonYear(currentSeason) && raw.season > currentSeason) {
    return false;
  }
  const sameSeasonMaxWeek =
    currentSeason !== undefined && raw.season === currentSeason ? currentWeek : undefined;
  return (
    isFiniteNumber(raw.aTierStopsUsed) &&
    Number.isInteger(raw.aTierStopsUsed) &&
    raw.aTierStopsUsed >= 0 &&
    isFiniteNumber(raw.aTierBudgetMax) &&
    Number.isInteger(raw.aTierBudgetMax) &&
    raw.aTierBudgetMax >= 1 &&
    isValidSchedulerStopWeek(raw.lastATierStopWeek, sameSeasonMaxWeek) &&
    isValidSchedulerStopWeek(raw.lastHighAcwrAlertWeek, sameSeasonMaxWeek) &&
    isValidSchedulerContractSeason(raw.lastContractAlertSeason, currentSeason) &&
    (raw.keyMatchesPausedUsed === undefined ||
      (isFiniteNumber(raw.keyMatchesPausedUsed) &&
        Number.isInteger(raw.keyMatchesPausedUsed) &&
        raw.keyMatchesPausedUsed >= 0)) &&
    (raw.keyMatchesBudgetMax === undefined ||
      (isFiniteNumber(raw.keyMatchesBudgetMax) &&
        Number.isInteger(raw.keyMatchesBudgetMax) &&
        raw.keyMatchesBudgetMax >= 0))
  );
}

function sanitizeWeekContextOnLoad(state: GameState): void {
  if (state.weekContext === undefined) return;
  if (!isPlainObject(state.weekContext)) {
    delete state.weekContext;
    return;
  }
  const wc = state.weekContext as unknown as Record<string, unknown>;
  // R24-P1-01 + R25-P1-01: Unless weekContext provably matches the authoritative integer root
  // (state.season, state.week), reset weekly accounting cleanly so missing/invalid/fractional/mismatched
  // nested calendars NEVER carry stale matchLoad, ACWR spikes, or trainingSettled flags forward!
  const wcSeasonValid = isValidSeasonYear(wc.season);
  const wcWeekValid = isValidCalendarWeek(wc.week);
  const calendarMismatch =
    !wcSeasonValid ||
    !wcWeekValid ||
    wc.season !== state.season ||
    wc.week !== state.week;
  if (calendarMismatch) {
    state.weekContext = {
      season: state.season,
      week: state.week,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    };
    return;
  }
  // R21-P1-03 + R22-P2-01: Sanitize EVERY weekly accounting field so missing/non-finite/object values
  // can never produce NaN, TypeError, or drift.
  if (!isFiniteNumber(wc.matchLoad) || wc.matchLoad < 0) wc.matchLoad = 0;
  if (!isFiniteNumber(wc.matchMinutes) || wc.matchMinutes < 0) wc.matchMinutes = 0;
  if (!isFiniteNumber(wc.injectionExposure) || wc.injectionExposure < 0) wc.injectionExposure = 0;
  if (typeof wc.trainingSettled !== 'boolean') wc.trainingSettled = false;

  if (!Array.isArray(wc.completedFixtureIds)) {
    wc.completedFixtureIds = [];
    return;
  }
  const sets = collectSettlementLockSets(
    state.fixtures,
    state.pendingInternationalTournament,
    state.world?.internationalTournament,
  );
  const activeLiveIds = new Set<string>();
  if (isPlainObject(state.activeLiveMatch)) {
    if (isSafeEntityKey(state.activeLiveMatch.fixtureId)) {
      activeLiveIds.add(state.activeLiveMatch.fixtureId);
    }
    if (
      isPlainObject(state.activeLiveMatch.fixture) &&
      isSafeEntityKey(state.activeLiveMatch.fixture.id)
    ) {
      activeLiveIds.add(state.activeLiveMatch.fixture.id);
    }
  }
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const entry of wc.completedFixtureIds) {
    if (!isSafeEntityKey(entry)) continue;
    if (seen.has(entry)) continue;
    if (isStaleCompletedFixtureId(entry, sets, activeLiveIds)) continue;
    seen.add(entry);
    cleaned.push(entry);
  }
  wc.completedFixtureIds = cleaned;
}

function sanitizeSchedulerBudgetOnLoad(state: GameState): void {
  if (state.schedulerBudget === undefined) return;
  if (!isPlainObject(state.schedulerBudget)) {
    delete state.schedulerBudget;
    return;
  }
  const sb = state.schedulerBudget as unknown as Record<string, unknown>;
  // R26-P1-01: When schedulerBudget.season is invalid or mismatched against state.season,
  // perform the COMPLETE season reset matching ensureSchedulerBudget() (including aTierBudgetMax=7
  // and lastContractAlertSeason=-1) so stale prior-season markers never suppress W28 contract
  // warnings or Balanced A-tier story pauses!
  if (!isValidSeasonYear(sb.season) || sb.season !== state.season) {
    state.schedulerBudget = {
      season: state.season,
      aTierStopsUsed: 0,
      aTierBudgetMax: 7,
      lastATierStopWeek: -99,
      keyMatchesPausedUsed: 0,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    };
    return;
  }
  if (!isFiniteNumber(sb.aTierStopsUsed) || !Number.isInteger(sb.aTierStopsUsed) || sb.aTierStopsUsed < 0) {
    sb.aTierStopsUsed = 0;
  }
  if (!isFiniteNumber(sb.aTierBudgetMax) || !Number.isInteger(sb.aTierBudgetMax) || sb.aTierBudgetMax < 1) {
    sb.aTierBudgetMax = 7;
  }
  if (!isValidSchedulerStopWeek(sb.lastATierStopWeek, state.week)) {
    sb.lastATierStopWeek = -99;
  }
  if (!isValidSchedulerStopWeek(sb.lastHighAcwrAlertWeek, state.week)) {
    sb.lastHighAcwrAlertWeek = -99;
  }
  if (!isValidSchedulerContractSeason(sb.lastContractAlertSeason, state.season)) {
    sb.lastContractAlertSeason = -1;
  }
  if (
    sb.keyMatchesPausedUsed !== undefined &&
    (!isFiniteNumber(sb.keyMatchesPausedUsed) ||
      !Number.isInteger(sb.keyMatchesPausedUsed) ||
      sb.keyMatchesPausedUsed < 0)
  ) {
    sb.keyMatchesPausedUsed = 0;
  }
  if (
    sb.keyMatchesBudgetMax !== undefined &&
    (!isFiniteNumber(sb.keyMatchesBudgetMax) ||
      !Number.isInteger(sb.keyMatchesBudgetMax) ||
      sb.keyMatchesBudgetMax < 0)
  ) {
    delete sb.keyMatchesBudgetMax;
  }
}

/**
 * R21-P1-02: Deterministically repair duplicate club fixture IDs on load and discard any
 * ambiguous live checkpoint targeting a duplicated fixture ID so settlement can never be
 * redirected to the wrong match.
 */
function repairDuplicateClubFixtureIds(state: GameState): void {
  if (!Array.isArray(state.fixtures) || state.fixtures.length <= 1) return;
  const reserved = new Set<string>([
    ...collectReservedInternationalMatchIds(state.pendingInternationalTournament),
    ...collectReservedInternationalMatchIds(state.world?.internationalTournament),
  ]);
  const seen = new Set<string>();
  const usedIds = new Set<string>(state.fixtures.map((f) => f.id));

  for (let i = 0; i < state.fixtures.length; i += 1) {
    const fx = state.fixtures[i];
    if (!seen.has(fx.id)) {
      seen.add(fx.id);
      continue;
    }
    const oldId = fx.id;
    // Duplicate club fixture ID makes any live checkpoint referencing it ambiguous -> discard cleanly
    if (
      isPlainObject(state.activeLiveMatch) &&
      (state.activeLiveMatch.fixtureId === oldId ||
        (isPlainObject(state.activeLiveMatch.fixture) &&
          state.activeLiveMatch.fixture.id === oldId))
    ) {
      state.activeLiveMatch = null;
    }
    const baseClean = oldId.replace(/^intl_/, '');
    let suffix = 0;
    let newId = `fx_dedup_${baseClean}_${i}`;
    while (usedIds.has(newId) || reserved.has(newId) || newId.startsWith('intl_')) {
      suffix += 1;
      newId = `fx_dedup_${baseClean}_${i}_${suffix}`;
    }
    fx.id = newId;
    usedIds.add(newId);
    seen.add(newId);
    if (
      fx.played === true &&
      isPlainObject(state.weekContext) &&
      Array.isArray(state.weekContext.completedFixtureIds) &&
      state.weekContext.completedFixtureIds.includes(oldId) &&
      !state.weekContext.completedFixtureIds.includes(newId)
    ) {
      state.weekContext.completedFixtureIds.push(newId);
    }
  }
}

function repairClubVsInternationalFixtureIdCollisions(state: GameState): void {
  if (!Array.isArray(state.fixtures) || state.fixtures.length === 0) return;
  const reserved = new Set<string>([
    ...collectReservedInternationalMatchIds(state.pendingInternationalTournament),
    ...collectReservedInternationalMatchIds(state.world?.internationalTournament),
  ]);
  const { playedIntlIds } = collectSettlementLockSets(
    state.fixtures,
    state.pendingInternationalTournament,
    state.world?.internationalTournament,
  );
  const usedClubIds = new Set<string>(state.fixtures.map((f) => f.id));

  for (let i = 0; i < state.fixtures.length; i += 1) {
    const fx = state.fixtures[i];
    if (!reserved.has(fx.id) && !fx.id.startsWith('intl_')) continue;
    const oldId = fx.id;
    // Discard any ambiguous live checkpoint targeting the colliding ID (including legacy empty fixtureId)
    if (
      isPlainObject(state.activeLiveMatch) &&
      (state.activeLiveMatch.fixtureId === oldId ||
        (isPlainObject(state.activeLiveMatch.fixture) &&
          state.activeLiveMatch.fixture.id === oldId))
    ) {
      state.activeLiveMatch = null;
    }
    let suffix = 0;
    let newId = `fx_repaired_${oldId.replace(/^intl_/, '')}_${i}`;
    while (usedClubIds.has(newId) || reserved.has(newId)) {
      suffix += 1;
      newId = `fx_repaired_${oldId.replace(/^intl_/, '')}_${i}_${suffix}`;
    }
    fx.id = newId;
    usedClubIds.add(newId);
    // R20-P1-01: Keep weekContext.completedFixtureIds synchronized without leaving stale international locks
    if (
      isPlainObject(state.weekContext) &&
      Array.isArray(state.weekContext.completedFixtureIds) &&
      state.weekContext.completedFixtureIds.includes(oldId)
    ) {
      const nextIds = playedIntlIds.has(oldId)
        ? [...state.weekContext.completedFixtureIds]
        : state.weekContext.completedFixtureIds.filter((id) => id !== oldId);
      if (fx.played === true && !nextIds.includes(newId)) {
        nextIds.push(newId);
      }
      state.weekContext.completedFixtureIds = nextIds;
    }
    // Keep non-international club references consistent if they pointed to this club fixture
    if (Array.isArray(state.player?.careerMemories)) {
      for (const mem of state.player.careerMemories) {
        if (
          isPlainObject(mem) &&
          mem.fixtureId === oldId &&
          mem.tag !== 'international_glory'
        ) {
          mem.fixtureId = newId;
        }
      }
    }
    if (Array.isArray(state.causalEchoes)) {
      for (const echo of state.causalEchoes) {
        if (isPlainObject(echo) && echo.sourceFixtureId === oldId) {
          echo.sourceFixtureId = newId;
        }
      }
    }
    if (
      isPlainObject(state.pendingEvent) &&
      isPlainObject(state.pendingEvent.causalMeta) &&
      state.pendingEvent.causalMeta.sourceFixtureId === oldId
    ) {
      state.pendingEvent.causalMeta.sourceFixtureId = newId;
    }
  }
}

function matchesExpectedNextRoundPairings(
  prevMatches: readonly InternationalKnockoutMatch[],
  nextMatches: readonly InternationalKnockoutMatch[],
): boolean {
  if (prevMatches.some((m) => !m.played || !isSafeEntityKey(m.winnerCountryCode))) {
    return false;
  }
  const winners = prevMatches.map((m) => m.winnerCountryCode!);
  if (nextMatches.length * 2 !== winners.length) return false;
  for (let i = 0; i < nextMatches.length; i += 1) {
    if (
      nextMatches[i].homeCountryCode !== winners[i * 2] ||
      nextMatches[i].awayCountryCode !== winners[i * 2 + 1]
    ) {
      return false;
    }
  }
  return true;
}

export function isValidInternationalTournamentState(
  raw: unknown,
): raw is InternationalTournamentState {
  if (!isPlainObject(raw)) return false;
  if (raw.tournamentId !== undefined && !isSafeEntityKey(raw.tournamentId)) return false;
  if (!isNonEmptyString(raw.name)) return false;
  if (!isEnumValue(raw.type, INTL_TOURNAMENT_TYPE_SET)) return false;
  const tourType: InternationalTournamentType = raw.type;
  if (raw.confederation !== undefined && !isEnumValue(raw.confederation, INTL_CONFEDERATION_SET)) {
    return false;
  }
  if (!isFiniteNumber(raw.year)) return false;
  if (typeof raw.calledUp !== 'boolean') return false;
  if (typeof raw.stageReached !== 'string') return false;
  if (
    raw.championCountryCode !== null &&
    !isEligibleCountryForTournament(raw.championCountryCode, raw.type)
  ) {
    return false;
  }
  if (
    !isFiniteNumber(raw.playerMatches) ||
    !isFiniteNumber(raw.playerGoals) ||
    !isFiniteNumber(raw.playerAssists)
  ) {
    return false;
  }
  const expectedBracketSize = getExpectedBracketSizeForTournament(raw.type);
  if (raw.teams !== undefined) {
    if (
      !Array.isArray(raw.teams) ||
      raw.teams.length !== expectedBracketSize ||
      raw.teams.some((t) => !isEligibleCountryForTournament(t, tourType)) ||
      new Set(raw.teams as string[]).size !== expectedBracketSize
    ) {
      return false;
    }
    // R16-P1-02: Champion must belong to the supplied tournament roster whenever a roster exists
    if (raw.championCountryCode !== null && !(raw.teams as string[]).includes(raw.championCountryCode)) {
      return false;
    }
  }
  if (raw.currentStage !== undefined && !isEnumValue(raw.currentStage, INTL_TOURNAMENT_STAGE_SET)) {
    return false;
  }
  const isDeclaredCompleted = raw.completed === true || raw.currentStage === 'completed';
  // R12-P2-02: An unfinished tournament cannot carry a stale championCountryCode
  if (!isDeclaredCompleted && raw.championCountryCode !== null) {
    return false;
  }
  // R12-P2-01: activeFixtureId requires a matches array containing that unplayed match
  if (isNonEmptyString(raw.activeFixtureId) && !Array.isArray(raw.matches)) {
    return false;
  }
  // R16-P1-02: Modern bracket records (carrying teams/currentStage/tournamentId/activeFixtureId)
  // cannot bypass bracket validation by deleting `matches` while declaring completed or a champion.
  // Genuine legacy v1 summary records omit all modern bracket fields.
  const hasModernBracketFields =
    raw.teams !== undefined ||
    raw.currentStage !== undefined ||
    raw.tournamentId !== undefined ||
    raw.activeFixtureId !== undefined;
  if (raw.matches === undefined && hasModernBracketFields) {
    if (isDeclaredCompleted || raw.championCountryCode !== null) {
      return false;
    }
  }
  if (raw.matches !== undefined) {
    if (!Array.isArray(raw.matches)) return false;
    // R9-P1-03: Enforce single sibling namespace independently of parent tournamentId presence
    let expectedNamespace: string | null = isSafeEntityKey(raw.tournamentId)
      ? raw.tournamentId
      : null;
    const explicitMaxOrder =
      raw.currentStage === 'qf' || raw.currentStage === 'sf' || raw.currentStage === 'final'
        ? INTL_STAGE_ROUND_INDEX[raw.currentStage]
        : null;
    let minUnplayedOrder = Number.POSITIVE_INFINITY;
    let maxPresentOrder = 0;
    const seenMatchIds = new Set<string>();
    for (const m of raw.matches) {
      if (!isValidInternationalKnockoutMatch(m)) return false;
      // R17-P1-01: Reject duplicate match IDs across same-stage or cross-stage fixtures
      if (seenMatchIds.has(m.id)) return false;
      seenMatchIds.add(m.id);
      if (expectedNamespace === null) {
        expectedNamespace = m.tournamentId;
      } else if (m.tournamentId !== expectedNamespace) {
        return false;
      }
      const order = INTL_STAGE_ROUND_INDEX[m.stage];
      if (order > maxPresentOrder) maxPresentOrder = order;
      if (!m.played && order < minUnplayedOrder) minUnplayedOrder = order;
      // R9-P1-01: Reject contradictory later-stage matches when parent is at an earlier stage
      if (explicitMaxOrder !== null && order > explicitMaxOrder) {
        return false;
      }
    }
    const validatedMatches = raw.matches as InternationalKnockoutMatch[];
    // R10-P1-02 & R11-P1-01: Intrinsic knockout bracket laws:
    // 1. No later-stage match may exist while any earlier-stage match remains unplayed.
    // 2. Declared currentStage / completed cannot be ahead of an existing unplayed round.
    if (Number.isFinite(minUnplayedOrder)) {
      if (maxPresentOrder > minUnplayedOrder) return false;
      if (isDeclaredCompleted) return false;
      if (explicitMaxOrder !== null && explicitMaxOrder > minUnplayedOrder) return false;
    }

    // R14-P1-02: Modern bracket save with explicit empty matches: [] cannot declare completed or champion
    if (validatedMatches.length === 0) {
      if (isDeclaredCompleted || raw.championCountryCode !== null) return false;
    } else {
      // R14-P1-01..03 & R15-P1-01..02: Tournament-specific 8/4/2-team contiguous bracket cardinality,
      // unique roster-to-opening-round bijection, score-backed winners, advancement continuity & champion === final winner
      const stageSeq = getStageSequenceForBracketSize(expectedBracketSize);
      const allowedStageSet = new Set<'qf' | 'sf' | 'final'>(stageSeq);

      for (const m of validatedMatches) {
        if (!allowedStageSet.has(m.stage)) return false;
        if (
          !isEligibleCountryForTournament(m.homeCountryCode, raw.type) ||
          !isEligibleCountryForTournament(m.awayCountryCode, raw.type)
        ) {
          return false;
        }
        if (!isValidPlayedKnockoutResult(m)) return false;
      }

      const byStage: Record<'qf' | 'sf' | 'final', InternationalKnockoutMatch[]> = {
        qf: validatedMatches.filter((m) => m.stage === 'qf'),
        sf: validatedMatches.filter((m) => m.stage === 'sf'),
        final: validatedMatches.filter((m) => m.stage === 'final'),
      };

      // Verify opening-round uniqueness (no self-matches / duplicates / ineligible nations) & reconciliation with supplied roster
      const openingParticipants = extractUniqueOpeningParticipants(
        byStage[stageSeq[0]],
        expectedBracketSize,
        raw.type,
      );
      if (!openingParticipants) return false;
      if (Array.isArray(raw.teams)) {
        const openingSet = new Set(openingParticipants);
        if ((raw.teams as string[]).some((t) => !openingSet.has(t))) return false;
      }

      // Verify contiguous prefix of stageSeq with exact round cardinality & advancement continuity
      let seenEmptyRound = false;
      let highestPresentStage: 'qf' | 'sf' | 'final' | null = null;
      for (let i = 0; i < stageSeq.length; i += 1) {
        const st = stageSeq[i];
        const roundMatches = byStage[st];
        if (roundMatches.length === 0) {
          if (i === 0) return false; // initial round must be present when matches is non-empty
          seenEmptyRound = true;
          continue;
        }
        if (seenEmptyRound) return false; // non-contiguous gap (e.g. 4 QF + 0 SF + 1 Final)
        if (roundMatches.length !== STAGE_REQUIRED_MATCH_COUNT[st]) return false;
        // R18-P1-01: Enforce deterministic canonical match IDs (`${tournamentId}_${stage}_${slotIndex}`)
        // preventing forward QF->SF, QF->Final, and SF->Final collisions!
        if (!hasCanonicalStageMatchIds(st, roundMatches)) return false;
        if (i > 0) {
          const prevMatches = byStage[stageSeq[i - 1]];
          if (!matchesExpectedNextRoundPairings(prevMatches, roundMatches)) return false;
        }
        highestPresentStage = st;
      }

      if (
        raw.currentStage === 'qf' ||
        raw.currentStage === 'sf' ||
        raw.currentStage === 'final'
      ) {
        if (!allowedStageSet.has(raw.currentStage)) return false;
        if (byStage[raw.currentStage].length !== STAGE_REQUIRED_MATCH_COUNT[raw.currentStage]) {
          return false;
        }
      }
      if (isDeclaredCompleted) {
        if (highestPresentStage !== 'final') return false;
        const playedFinal = byStage.final[0];
        if (!playedFinal || !playedFinal.played || !isSafeEntityKey(raw.championCountryCode)) {
          return false;
        }
        if (raw.championCountryCode !== playedFinal.winnerCountryCode) return false;
      }
    }
    // Verify activeFixtureId references an existing unplayed match in the bracket when present
    if (isNonEmptyString(raw.activeFixtureId)) {
      const activeMatch = validatedMatches.find((m) => m.id === raw.activeFixtureId);
      if (!activeMatch || activeMatch.played) return false;
      if (explicitMaxOrder !== null && INTL_STAGE_ROUND_INDEX[activeMatch.stage] !== explicitMaxOrder) {
        return false;
      }
    }
  }
  if (
    raw.activeFixtureId !== undefined &&
    raw.activeFixtureId !== null &&
    !isNonEmptyString(raw.activeFixtureId)
  ) {
    return false;
  }
  if (!isOptionalBoolean(raw.playerEliminated) || !isOptionalBoolean(raw.completed)) {
    return false;
  }
  return true;
}

function sanitizeInternationalTournamentOnLoad(
  tour: Record<string, unknown>,
  fallbackSeason: number,
): void {
  if (tour.matches !== undefined) {
    if (!Array.isArray(tour.matches)) {
      tour.matches = [];
    } else {
      for (const m of tour.matches) {
        if (isPlainObject(m)) {
          sanitizeIntlMatchOptionalFields(m as unknown as Record<string, unknown>);
        }
      }
      tour.matches = tour.matches.filter((m) => isValidInternationalKnockoutMatch(m));
    }
  }
  const safeType: InternationalTournamentType = isEnumValue(tour.type, INTL_TOURNAMENT_TYPE_SET)
    ? tour.type
    : 'world_cup';
  tour.type = safeType;
  const safeYear = isFiniteNumber(tour.year) ? tour.year : fallbackSeason;
  tour.year = safeYear;
  if (!isNonEmptyString(tour.name)) tour.name = '国际大赛';
  if (tour.confederation !== undefined && !isEnumValue(tour.confederation, INTL_CONFEDERATION_SET)) {
    delete tour.confederation;
  }
  tour.calledUp = tour.calledUp === true;
  if (typeof tour.stageReached !== 'string') tour.stageReached = '淘汰赛';
  if (
    tour.championCountryCode !== null &&
    !isEligibleCountryForTournament(tour.championCountryCode, safeType)
  ) {
    tour.championCountryCode = null;
  }
  if (!isFiniteNumber(tour.playerMatches)) tour.playerMatches = 0;
  if (!isFiniteNumber(tour.playerGoals)) tour.playerGoals = 0;
  if (!isFiniteNumber(tour.playerAssists)) tour.playerAssists = 0;
  if (tour.teams !== undefined) {
    tour.teams = Array.isArray(tour.teams)
      ? tour.teams.filter((t): t is string => isEligibleCountryForTournament(t, safeType))
      : [];
  }
  if (
    tour.activeFixtureId !== undefined &&
    tour.activeFixtureId !== null &&
    !isNonEmptyString(tour.activeFixtureId)
  ) {
    tour.activeFixtureId = null;
  }
  if (!isOptionalBoolean(tour.playerEliminated)) delete tour.playerEliminated;
  if (!isOptionalBoolean(tour.completed)) delete tour.completed;
  if (tour.currentStage !== undefined && !isEnumValue(tour.currentStage, INTL_TOURNAMENT_STAGE_SET)) {
    delete tour.currentStage;
  }
  // R8-P1-01 + R9-P1-03: Enforce single unambiguous namespace so normalized output satisfies import validator
  const validMatches = Array.isArray(tour.matches)
    ? (tour.matches as InternationalKnockoutMatch[])
    : [];
  if (isSafeEntityKey(tour.tournamentId)) {
    const parentNs = tour.tournamentId;
    if (Array.isArray(tour.matches)) {
      tour.matches = validMatches.filter((m) => m.tournamentId === parentNs);
    }
  } else {
    const distinctIds = Array.from(new Set(validMatches.map((m) => m.tournamentId)));
    if (distinctIds.length === 1) {
      tour.tournamentId = distinctIds[0];
    } else if (distinctIds.length > 1) {
      // Ambiguous mixed sibling namespaces without valid parent ID -> clear inconsistent bracket cleanly
      tour.tournamentId = `${safeType}_${safeYear}`;
      tour.matches = [];
      tour.activeFixtureId = null;
    } else if (tour.tournamentId !== undefined) {
      tour.tournamentId = `${safeType}_${safeYear}`;
    }
  }
}

const INTL_ROUND_ORDER_TO_STAGE: Record<number, 'qf' | 'sf' | 'final'> = {
  1: 'qf',
  2: 'sf',
  3: 'final',
};

/**
 * R10-P1-01, R10-P1-02, R11-P1-01, R11-P1-02, R12-P1-02 & R12-P2:
 * Independently enforce stage-bracket consistency on a tournament record
 * (whether or not activeLiveMatch exists, and whether or not currentStage is present)
 * so every normalized tournament satisfies isValidInternationalTournamentState on
 * export -> reimport and is strictly idempotent under N(N(s)) === N(s).
 */
function enforceTournamentStageBracketConsistency(tour: InternationalTournamentState): void {
  const bracketSize = getExpectedBracketSizeForTournament(tour.type);
  const stageSeq = getStageSequenceForBracketSize(bracketSize);
  const allowedStageSet = new Set<'qf' | 'sf' | 'final'>(stageSeq);

  // R12-P2-01, R15-P1-01 & R16-P1-02: When matches are absent, distinguish genuine legacy summaries
  // from modern bracket records missing `matches`
  if (!Array.isArray(tour.matches)) {
    if (isNonEmptyString(tour.activeFixtureId)) {
      tour.activeFixtureId = null;
    }
    const hasModernFields =
      tour.teams !== undefined ||
      tour.currentStage !== undefined ||
      tour.tournamentId !== undefined ||
      tour.activeFixtureId !== undefined;
    if (
      tour.teams !== undefined &&
      (!Array.isArray(tour.teams) ||
        tour.teams.length !== bracketSize ||
        tour.teams.some((t) => !isEligibleCountryForTournament(t, tour.type)) ||
        new Set(tour.teams).size !== bracketSize)
    ) {
      delete tour.teams;
    }
    if (hasModernFields) {
      tour.completed = false;
      tour.championCountryCode = null;
      if (tour.currentStage === 'completed' || (tour.currentStage && !allowedStageSet.has(tour.currentStage))) {
        tour.currentStage = stageSeq[0];
      }
    } else if (
      (tour.completed !== true && tour.currentStage !== 'completed') ||
      (tour.championCountryCode !== null &&
        !isEligibleCountryForTournament(tour.championCountryCode, tour.type))
    ) {
      tour.championCountryCode = null;
    }
    return;
  }

  // R17-P1-01: Duplicate match IDs across a tournament invalidate settlement identity -> clear bracket cleanly
  if (new Set(tour.matches.map((m) => m.id)).size !== tour.matches.length) {
    tour.matches = [];
    tour.activeFixtureId = null;
    tour.completed = false;
    tour.championCountryCode = null;
    delete tour.teams;
    if (
      tour.currentStage === 'completed' ||
      (tour.currentStage && !allowedStageSet.has(tour.currentStage))
    ) {
      tour.currentStage = stageSeq[0];
    }
    return;
  }

  // R13-P1-02, R14-P1-02, R17-P2-01 & R18-P2-01: Clean unplayed matches and repair played winners strictly from complete score/shootout evidence
  for (const m of tour.matches) {
    if (!m.played) {
      clearUnplayedKnockoutResult(m);
      continue;
    }
    const derived = deriveAuthoritativeKnockoutWinner(m);
    if (derived) {
      m.winnerCountryCode = derived;
    } else {
      // Missing/partial scores or drawn score without decisive shootout -> revert to unplayed cleanly (incl. extraTime!)
      m.played = false;
      clearUnplayedKnockoutResult(m);
    }
  }

  // Strip matches belonging to stages invalid for this tournament's bracket size
  tour.matches = tour.matches.filter((m) => allowedStageSet.has(m.stage));

  const explicitOrder =
    tour.currentStage === 'qf' || tour.currentStage === 'sf' || tour.currentStage === 'final'
      ? INTL_STAGE_ROUND_INDEX[tour.currentStage]
      : null;
  let minUnplayedOrder = Number.POSITIVE_INFINITY;
  for (const m of tour.matches) {
    if (!m.played) {
      const order = INTL_STAGE_ROUND_INDEX[m.stage];
      if (order < minUnplayedOrder) minUnplayedOrder = order;
    }
  }
  const bound =
    explicitOrder !== null && Number.isFinite(minUnplayedOrder)
      ? Math.min(explicitOrder, minUnplayedOrder)
      : explicitOrder !== null
        ? explicitOrder
        : Number.isFinite(minUnplayedOrder)
          ? minUnplayedOrder
          : null;
  if (bound !== null) {
    tour.matches = tour.matches.filter((m) => INTL_STAGE_ROUND_INDEX[m.stage] <= bound);
  }

  // R14-P1-01, R14-P1-03 & R15-P1-01..02: Walk stageSeq forward enforcing opening-round uniqueness,
  // roster reconciliation, contiguous exact round cardinality, and winner advancement continuity.
  if (tour.matches.length > 0) {
    const byStage: Record<'qf' | 'sf' | 'final', InternationalKnockoutMatch[]> = {
      qf: tour.matches.filter((m) => m.stage === 'qf'),
      sf: tour.matches.filter((m) => m.stage === 'sf'),
      final: tour.matches.filter((m) => m.stage === 'final'),
    };
    const openingParticipants = extractUniqueOpeningParticipants(
      byStage[stageSeq[0]],
      bracketSize,
      tour.type,
    );
    const openingSet = openingParticipants ? new Set(openingParticipants) : null;

    // Check roster conflict: if a supplied roster contains foreign or ineligible teams not in the opening round, bracket is untrustworthy
    const rawTeams = Array.isArray(tour.teams) ? tour.teams : null;
    const hasRosterForeignConflict =
      openingSet !== null &&
      rawTeams !== null &&
      rawTeams.some((t) => !openingSet.has(t));

    if (!openingParticipants || hasRosterForeignConflict) {
      tour.matches = [];
      // R16-P1-01: Always drop untrustworthy/conflicting roster when clearing a corrupted bracket!
      delete tour.teams;
    } else {
      // Recover truncated/missing/duplicated roster unambiguously from trustworthy unique opening participants
      if (
        rawTeams === null ||
        rawTeams.length !== bracketSize ||
        new Set(rawTeams).size !== bracketSize
      ) {
        tour.teams = [...openingParticipants];
      }

      const validSurviving: InternationalKnockoutMatch[] = [];
      for (let i = 0; i < stageSeq.length; i += 1) {
        const st = stageSeq[i];
        const roundMatches = byStage[st];
        if (
          roundMatches.length !== STAGE_REQUIRED_MATCH_COUNT[st] ||
          !hasCanonicalStageMatchIds(st, roundMatches)
        ) {
          break;
        }
        if (i > 0) {
          const prevMatches = byStage[stageSeq[i - 1]];
          if (!matchesExpectedNextRoundPairings(prevMatches, roundMatches)) {
            break;
          }
        }
        validSurviving.push(...roundMatches);
      }
      tour.matches = validSurviving;
    }
  }

  // R14-P1-02 & R15-P1-01: Modern save with empty matches: [] cannot remain completed, keep a champion, or retain malformed teams
  if (tour.matches.length === 0) {
    tour.completed = false;
    tour.championCountryCode = null;
    tour.activeFixtureId = null;
    if (
      tour.teams !== undefined &&
      (!Array.isArray(tour.teams) ||
        tour.teams.length !== bracketSize ||
        new Set(tour.teams).size !== bracketSize)
    ) {
      delete tour.teams;
    }
    if (
      tour.currentStage === 'completed' ||
      (tour.currentStage && !allowedStageSet.has(tour.currentStage))
    ) {
      tour.currentStage = stageSeq[0];
    }
    return;
  }

  // Recompute surviving bracket bounds
  let survivingMinUnplayed = Number.POSITIVE_INFINITY;
  let survivingMaxPresent = 0;
  for (const m of tour.matches) {
    const order = INTL_STAGE_ROUND_INDEX[m.stage];
    if (order > survivingMaxPresent) survivingMaxPresent = order;
    if (!m.played && order < survivingMinUnplayed) survivingMinUnplayed = order;
  }

  // R11-P1-01, R12-P1-02, R13-P1-02 & R14-P1-01..03: Reconcile declared currentStage / completed / championCountryCode
  if (Number.isFinite(survivingMinUnplayed)) {
    const earliestStage = INTL_ROUND_ORDER_TO_STAGE[survivingMinUnplayed];
    tour.completed = false;
    tour.championCountryCode = null;
    if (
      tour.currentStage === 'completed' ||
      (tour.currentStage !== undefined && !allowedStageSet.has(tour.currentStage)) ||
      (explicitOrder !== null && explicitOrder > survivingMinUnplayed)
    ) {
      tour.currentStage = earliestStage;
    }
  } else {
    // All surviving matches are played
    const highestStage = INTL_ROUND_ORDER_TO_STAGE[survivingMaxPresent];
    if (
      (tour.currentStage === 'qf' || tour.currentStage === 'sf' || tour.currentStage === 'final') &&
      (!allowedStageSet.has(tour.currentStage) || !tour.matches.some((m) => m.stage === tour.currentStage))
    ) {
      tour.currentStage = highestStage;
      tour.completed = false;
      tour.championCountryCode = null;
    } else if (tour.completed === true || tour.currentStage === 'completed') {
      const playedFinal = tour.matches.find((m) => m.stage === 'final' && m.played);
      if (!playedFinal || !isSafeEntityKey(playedFinal.winnerCountryCode)) {
        tour.completed = false;
        tour.championCountryCode = null;
        tour.currentStage = highestStage;
      } else {
        tour.championCountryCode = playedFinal.winnerCountryCode;
      }
    } else {
      tour.championCountryCode = null;
    }
  }

  // R11-P1-02: Clear stale activeFixtureId if its match was pruned, played, or mismatches currentStage
  if (isNonEmptyString(tour.activeFixtureId)) {
    const activeMatch = tour.matches.find((m) => m.id === tour.activeFixtureId);
    const curStageOrder =
      tour.currentStage === 'qf' || tour.currentStage === 'sf' || tour.currentStage === 'final'
        ? INTL_STAGE_ROUND_INDEX[tour.currentStage]
        : null;
    if (
      !activeMatch ||
      activeMatch.played ||
      (curStageOrder !== null && INTL_STAGE_ROUND_INDEX[activeMatch.stage] !== curStageOrder)
    ) {
      tour.activeFixtureId = null;
    }
  }
}

function sanitizeIntlMatchOptionalFields(m: Record<string, unknown>): void {
  if (!isValidOptionalDebrief(m.tacticalDebrief)) {
    delete m.tacticalDebrief;
  }
  if (!isOptionalBoolean(m.extraTime)) {
    delete m.extraTime;
  }
  if (m.penaltyShootout !== undefined && !isValidPenaltyShootout(m.penaltyShootout)) {
    delete m.penaltyShootout;
  }
  if (m.winnerCountryCode !== undefined && !isSafeEntityKey(m.winnerCountryCode)) {
    delete m.winnerCountryCode;
  }
}

export function isValidLiveMatchEvent(raw: unknown): raw is LiveMatchEvent {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.minute) &&
    isEnumValue(raw.type, LIVE_MATCH_EVENT_TYPE_SET) &&
    typeof raw.isKey === 'boolean' &&
    isEnumValue(raw.team, LIVE_MATCH_EVENT_TEAM_SET) &&
    typeof raw.text === 'string' &&
    typeof raw.scoreSnapshot === 'string'
  );
}

function isOptionalBoolean(raw: unknown): raw is boolean | undefined {
  return raw === undefined || typeof raw === 'boolean';
}

function isOptionalNullableFiniteNumber(raw: unknown): raw is number | null | undefined {
  return raw === undefined || raw === null || isFiniteNumber(raw);
}

export function isValidPenaltyShootout(
  raw: unknown,
): raw is { homePen: number; awayPen: number } {
  return isPlainObject(raw) && isFiniteNumber(raw.homePen) && isFiniteNumber(raw.awayPen);
}

export function isValidMemoryTriggerEntry(
  raw: unknown,
): raw is { tag: CareerMemoryTag; minute: number; headline: string } {
  return (
    isPlainObject(raw) &&
    isEnumValue(raw.tag, CAREER_MEMORY_TAG_SET) &&
    isFiniteNumber(raw.minute) &&
    typeof raw.headline === 'string'
  );
}

export function isValidPendingTraitXpEntry(
  raw: unknown,
): raw is { traitId: string; amount: number } {
  return isPlainObject(raw) && isNonEmptyString(raw.traitId) && isFiniteNumber(raw.amount);
}

export const TACTICAL_PATTERN_SET: ReadonlySet<TacticalPatternId> = new Set<TacticalPatternId>([
  'direct_finish',
  'playmake_link',
  'dribble_feint',
  'aggressive_duel',
  'composed_read',
]);

const MAX_TACTICAL_MEMORY_ENTRIES = 8;
const MAX_MIND_GAME_COUNTER = 8;
const MAX_MIND_GAME_NOTE_LENGTH = 240;

const MIND_GAME_TAG_TONE_MAP: Readonly<Record<string, 'emerald' | 'amber' | 'crimson' | 'sky'>> =
  Object.freeze({
    对手重点布防: 'crimson',
    对手已有防备: 'amber',
    尾声防线松动: 'sky',
    体能窗口微开: 'sky',
    假动作破局: 'emerald',
    诱骗反制: 'emerald',
    变招反制: 'emerald',
    节奏变化: 'emerald',
  });

const FORBIDDEN_MIND_GAME_LEAK_RE = /[%％]|internalSuccessProb|hidden\.pa|\b0\.\d+/i;

function isStrictPlainObject(raw: unknown): raw is Record<string, unknown> {
  if (!isPlainObject(raw)) return false;
  const proto = Object.getPrototypeOf(raw);
  return proto === Object.prototype || proto === null;
}

function isValidPairedMindGameBadge(tag: unknown, tone: unknown): boolean {
  if (tag === undefined && tone === undefined) return true;
  if (typeof tag !== 'string' || typeof tone !== 'string') return false;
  const expectedTone = safeGet(MIND_GAME_TAG_TONE_MAP, tag);
  return expectedTone !== undefined && tone === expectedTone;
}

function isValidMatchTacticalPatternEntry(raw: unknown): raw is MatchTacticalPatternEntry {
  if (!isStrictPlainObject(raw)) return false;
  if (
    !hasOwn(raw, 'minute') ||
    !hasOwn(raw, 'pattern') ||
    !hasOwn(raw, 'choiceId') ||
    !hasOwn(raw, 'succeeded')
  ) {
    return false;
  }
  return (
    isFiniteNumber(raw.minute) &&
    Number.isInteger(raw.minute) &&
    raw.minute >= 0 &&
    raw.minute <= 130 &&
    isEnumValue(raw.pattern, TACTICAL_PATTERN_SET) &&
    isNonEmptyString(raw.choiceId) &&
    typeof raw.succeeded === 'boolean' &&
    (!hasOwn(raw, 'wasCounterFeint') || isOptionalBoolean(raw.wasCounterFeint))
  );
}

export function isValidMatchTacticalMemory(raw: unknown): raw is MatchTacticalMemory {
  if (!isStrictPlainObject(raw)) return false;
  if (
    !hasOwn(raw, 'recentPatterns') ||
    !hasOwn(raw, 'anticipatedPattern') ||
    !hasOwn(raw, 'adaptationLevel') ||
    !hasOwn(raw, 'feintsSucceeded') ||
    !hasOwn(raw, 'timesReadByOpponent')
  ) {
    return false;
  }
  if (!Array.isArray(raw.recentPatterns) || raw.recentPatterns.length > MAX_TACTICAL_MEMORY_ENTRIES) {
    return false;
  }
  for (let i = 0; i < raw.recentPatterns.length; i += 1) {
    if (!isValidMatchTacticalPatternEntry(raw.recentPatterns[i])) {
      return false;
    }
  }
  if (raw.anticipatedPattern !== null && !isEnumValue(raw.anticipatedPattern, TACTICAL_PATTERN_SET)) {
    return false;
  }
  if (raw.adaptationLevel !== 0 && raw.adaptationLevel !== 1 && raw.adaptationLevel !== 2) {
    return false;
  }
  const consistentAdaptation =
    raw.adaptationLevel === 0
      ? raw.anticipatedPattern === null
      : raw.anticipatedPattern !== null;
  if (!consistentAdaptation) return false;
  if (
    !isFiniteNumber(raw.feintsSucceeded) ||
    !Number.isInteger(raw.feintsSucceeded) ||
    raw.feintsSucceeded < 0 ||
    raw.feintsSucceeded > MAX_MIND_GAME_COUNTER
  ) {
    return false;
  }
  if (
    !isFiniteNumber(raw.timesReadByOpponent) ||
    !Number.isInteger(raw.timesReadByOpponent) ||
    raw.timesReadByOpponent < 0 ||
    raw.timesReadByOpponent > MAX_MIND_GAME_COUNTER
  ) {
    return false;
  }
  if (hasOwn(raw, 'lastMindGameNote')) {
    if (
      !isOptionalString(raw.lastMindGameNote) ||
      (raw.lastMindGameNote !== undefined &&
        (raw.lastMindGameNote.length > MAX_MIND_GAME_NOTE_LENGTH ||
          FORBIDDEN_MIND_GAME_LEAK_RE.test(raw.lastMindGameNote)))
    ) {
      return false;
    }
  }
  return true;
}

export function isValidKeyMomentChoice(raw: unknown): raw is KeyMomentChoice {
  if (!isStrictPlainObject(raw)) return false;
  if (
    !hasOwn(raw, 'id') ||
    !hasOwn(raw, 'label') ||
    !hasOwn(raw, 'description') ||
    !hasOwn(raw, 'oddsLabel') ||
    !hasOwn(raw, 'internalSuccessProb') ||
    !hasOwn(raw, 'styleTag') ||
    !hasOwn(raw, 'statHint') ||
    !isNonEmptyString(raw.id) ||
    typeof raw.label !== 'string' ||
    typeof raw.description !== 'string' ||
    !isEnumValue(raw.oddsLabel, QUALITATIVE_ODDS_SET) ||
    !isFiniteNumber(raw.internalSuccessProb) ||
    raw.internalSuccessProb < 0 ||
    raw.internalSuccessProb > 1 ||
    typeof raw.styleTag !== 'string' ||
    typeof raw.statHint !== 'string' ||
    !isOptionalString(raw.riskWarning) ||
    !isOptionalString(raw.signatureTraitId) ||
    !isOptionalString(raw.signatureTraitName) ||
    (raw.signatureTraitStage !== undefined &&
      raw.signatureTraitStage !== 2 &&
      raw.signatureTraitStage !== 3) ||
    !isValidPairedMindGameBadge(raw.mindGameTag, raw.mindGameTone) ||
    !isOptionalBoolean(raw.isCounterFeint) ||
    (raw.isCounterFeint === true && !raw.id.startsWith('feint_'))
  ) {
    return false;
  }
  if (!isPlainObject(raw.onSuccess) || !isPlainObject(raw.onFailure)) {
    return false;
  }
  const s = raw.onSuccess;
  const f = raw.onFailure;
  const validSuccess =
    isOptionalBoolean(s.goal) &&
    isOptionalBoolean(s.assist) &&
    isOptionalBoolean(s.keyPass) &&
    isOptionalBoolean(s.tackle) &&
    isOptionalBoolean(s.save) &&
    isFiniteNumber(s.ratingDelta) &&
    isFiniteNumber(s.trustDelta) &&
    isFiniteNumber(s.moraleDelta) &&
    typeof s.commentary === 'string' &&
    isOptionalString(s.traitXpId);
  const validFailure =
    isOptionalBoolean(f.concede) &&
    isOptionalBoolean(f.yellowCard) &&
    isOptionalBoolean(f.injuryRisk) &&
    isFiniteNumber(f.ratingDelta) &&
    isFiniteNumber(f.trustDelta) &&
    isFiniteNumber(f.moraleDelta) &&
    typeof f.commentary === 'string';
  return validSuccess && validFailure;
}

export function isValidKeyMomentPrompt(raw: unknown): raw is KeyMomentPrompt {
  if (!isStrictPlainObject(raw)) return false;
  if (
    !hasOwn(raw, 'id') ||
    !hasOwn(raw, 'minute') ||
    !hasOwn(raw, 'title') ||
    !hasOwn(raw, 'situation') ||
    !hasOwn(raw, 'choices') ||
    !isNonEmptyString(raw.id) ||
    !isFiniteNumber(raw.minute) ||
    typeof raw.title !== 'string' ||
    typeof raw.situation !== 'string' ||
    !isValidContextClues(raw.contextClues) ||
    !Array.isArray(raw.choices) ||
    raw.choices.length === 0
  ) {
    return false;
  }
  const seenIds = new Set<string>();
  for (const c of raw.choices) {
    if (!isValidKeyMomentChoice(c)) return false;
    if (seenIds.has(c.id)) return false;
    seenIds.add(c.id);
  }
  return true;
}

export function isValidPreMatchMedicalDilemma(raw: unknown): raw is PreMatchMedicalDilemma {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.fixtureId) &&
    typeof raw.matchLabel === 'string' &&
    typeof raw.injuryName === 'string' &&
    isEnumValue(raw.bodyPart, BODY_PART_SET) &&
    typeof raw.isRehabWindow === 'boolean' &&
    typeof raw.doctorAdvice === 'string' &&
    Array.isArray(raw.options) &&
    raw.options.length > 0 &&
    raw.options.every(
      (opt) =>
        isPlainObject(opt) &&
        isEnumValue(opt.id, PRE_MATCH_DILEMMA_OPTION_ID_SET) &&
        typeof opt.label === 'string' &&
        typeof opt.description === 'string' &&
        isEnumValue(opt.oddsLabel, QUALITATIVE_ODDS_SET) &&
        typeof opt.riskText === 'string',
    )
  );
}

export function isValidActiveInjury(raw: unknown): raw is ActiveInjury {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.id) &&
    isEnumValue(raw.bodyPart, BODY_PART_SET) &&
    isNonEmptyString(raw.name) &&
    isEnumValue(raw.severity, INJURY_SEVERITY_SET) &&
    isFiniteNumber(raw.weeksRemaining) &&
    raw.weeksRemaining >= 0 &&
    isFiniteNumber(raw.totalWeeks) &&
    raw.totalWeeks >= 0 &&
    typeof raw.canPlayWithInjection === 'boolean' &&
    isFiniteNumber(raw.injectionRiskMultiplier) &&
    isFiniteNumber(raw.sustainedWeek) &&
    isFiniteNumber(raw.sustainedSeason)
  );
}

export function isValidLeagueRules(raw: unknown): raw is LeagueRules {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.teamCount) &&
    isFiniteNumber(raw.promotionSlots) &&
    isFiniteNumber(raw.playoffSlots) &&
    isFiniteNumber(raw.relegationSlots) &&
    isFiniteNumber(raw.uclSlots) &&
    isFiniteNumber(raw.uelSlots) &&
    isFiniteNumber(raw.ueclSlots) &&
    (raw.releaseClauseMandate === 'mandatory' ||
      raw.releaseClauseMandate === 'common' ||
      raw.releaseClauseMandate === 'rare') &&
    isFiniteNumber(raw.wagePremiumMultiplier) &&
    isFiniteNumber(raw.ballonDorLeagueWeight) &&
    isFiniteNumber(raw.medalMinAppearances) &&
    typeof raw.hasWinterBreak === 'boolean'
  );
}

export function isValidLeagueData(raw: unknown): raw is LeagueData {
  if (!isPlainObject(raw)) return false;
  return (
    isSafeEntityKey(raw.id) &&
    typeof raw.name === 'string' &&
    typeof raw.shortName === 'string' &&
    typeof raw.countryCode === 'string' &&
    (raw.tier === 1 || raw.tier === 2) &&
    isFiniteNumber(raw.reputation) &&
    typeof raw.cupName === 'string' &&
    isValidLeagueRules(raw.rules)
  );
}

export function isValidClubData(raw: unknown): raw is ClubData {
  if (!isPlainObject(raw)) return false;
  return (
    isSafeEntityKey(raw.id) &&
    typeof raw.name === 'string' &&
    typeof raw.shortName === 'string' &&
    isSafeEntityKey(raw.leagueId) &&
    typeof raw.countryCode === 'string' &&
    isFiniteNumber(raw.reputation) &&
    isFiniteNumber(raw.attack) &&
    isFiniteNumber(raw.midfield) &&
    isFiniteNumber(raw.defense) &&
    isFiniteNumber(raw.youthFacility) &&
    isFiniteNumber(raw.budgetTier) &&
    typeof raw.primaryColor === 'string' &&
    typeof raw.secondaryColor === 'string' &&
    typeof raw.stadiumName === 'string' &&
    Array.isArray(raw.rivals) &&
    raw.rivals.every((r) => typeof r === 'string')
  );
}

export function isValidManagerEntity(raw: unknown): raw is ManagerEntity {
  if (!isPlainObject(raw)) return false;
  return (
    isSafeEntityKey(raw.id) &&
    typeof raw.name === 'string' &&
    typeof raw.nationality === 'string' &&
    isFiniteNumber(raw.age) &&
    isFiniteNumber(raw.reputation) &&
    isEnumValue(raw.tacticalStyle, TACTICAL_STYLE_SET) &&
    typeof raw.preferredFormation === 'string' &&
    isFiniteNumber(raw.youthTrust) &&
    isFiniteNumber(raw.strictness) &&
    (raw.currentClubId === null || isSafeEntityKey(raw.currentClubId)) &&
    isFiniteNumber(raw.trustInPlayer) &&
    isFiniteNumber(raw.seasonsWorkedTogether) &&
    typeof raw.relationshipTag === 'string' &&
    Array.isArray(raw.formerClubIds) &&
    raw.formerClubIds.every((id) => typeof id === 'string') &&
    typeof raw.workedWithPlayer === 'boolean'
  );
}

const DEFAULT_LEAGUE_RULES: LeagueRules = {
  teamCount: 20,
  promotionSlots: 0,
  playoffSlots: 0,
  relegationSlots: 3,
  uclSlots: 4,
  uelSlots: 2,
  ueclSlots: 1,
  releaseClauseMandate: 'common',
  wagePremiumMultiplier: 1.0,
  ballonDorLeagueWeight: 0.75,
  medalMinAppearances: 5,
  hasWinterBreak: false,
};

function repairLeagueRulesOnLoad(raw: unknown): LeagueRules {
  const r = isPlainObject(raw) ? raw : {};
  return {
    teamCount: isFiniteNumber(r.teamCount) ? r.teamCount : DEFAULT_LEAGUE_RULES.teamCount,
    promotionSlots: isFiniteNumber(r.promotionSlots)
      ? r.promotionSlots
      : DEFAULT_LEAGUE_RULES.promotionSlots,
    playoffSlots: isFiniteNumber(r.playoffSlots)
      ? r.playoffSlots
      : DEFAULT_LEAGUE_RULES.playoffSlots,
    relegationSlots: isFiniteNumber(r.relegationSlots)
      ? r.relegationSlots
      : DEFAULT_LEAGUE_RULES.relegationSlots,
    uclSlots: isFiniteNumber(r.uclSlots) ? r.uclSlots : DEFAULT_LEAGUE_RULES.uclSlots,
    uelSlots: isFiniteNumber(r.uelSlots) ? r.uelSlots : DEFAULT_LEAGUE_RULES.uelSlots,
    ueclSlots: isFiniteNumber(r.ueclSlots) ? r.ueclSlots : DEFAULT_LEAGUE_RULES.ueclSlots,
    releaseClauseMandate:
      r.releaseClauseMandate === 'mandatory' ||
      r.releaseClauseMandate === 'common' ||
      r.releaseClauseMandate === 'rare'
        ? r.releaseClauseMandate
        : DEFAULT_LEAGUE_RULES.releaseClauseMandate,
    wagePremiumMultiplier: isFiniteNumber(r.wagePremiumMultiplier)
      ? r.wagePremiumMultiplier
      : DEFAULT_LEAGUE_RULES.wagePremiumMultiplier,
    ballonDorLeagueWeight: isFiniteNumber(r.ballonDorLeagueWeight)
      ? r.ballonDorLeagueWeight
      : DEFAULT_LEAGUE_RULES.ballonDorLeagueWeight,
    medalMinAppearances: isFiniteNumber(r.medalMinAppearances)
      ? r.medalMinAppearances
      : DEFAULT_LEAGUE_RULES.medalMinAppearances,
    hasWinterBreak:
      typeof r.hasWinterBreak === 'boolean' ? r.hasWinterBreak : DEFAULT_LEAGUE_RULES.hasWinterBreak,
  };
}

function isValidFirstLegScore(raw: unknown): boolean {
  return (
    isPlainObject(raw) &&
    typeof raw.homeClubId === 'string' &&
    typeof raw.awayClubId === 'string' &&
    isFiniteNumber(raw.homeGoals) &&
    isFiniteNumber(raw.awayGoals)
  );
}

function isValidMatchContext(raw: unknown): boolean {
  return (
    isPlainObject(raw) &&
    (raw.scope === 'club' || raw.scope === 'international') &&
    isOptionalString(raw.clubId) &&
    isOptionalString(raw.countryCode) &&
    isOptionalString(raw.tournamentId)
  );
}

function sanitizeFixtureOptionalFieldsOnLoad(fx: Record<string, unknown>): void {
  if (!isOptionalString(fx.keyMatchReason)) {
    delete fx.keyMatchReason;
  }
  if (!isOptionalString(fx.competitionId)) {
    delete fx.competitionId;
  }
  if (!isOptionalFiniteNumber(fx.roundIndex)) {
    delete fx.roundIndex;
  }
  if (fx.tieLeg !== undefined && fx.tieLeg !== 1 && fx.tieLeg !== 2) {
    delete fx.tieLeg;
  }
  if (fx.firstLegScore !== undefined && !isValidFirstLegScore(fx.firstLegScore)) {
    delete fx.firstLegScore;
  }
  if (fx.matchContext !== undefined && !isValidMatchContext(fx.matchContext)) {
    delete fx.matchContext;
  }
}

export function isValidFixtureRecord(raw: unknown): raw is MatchFixture {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.id) &&
    isValidSeasonYear(raw.season) &&
    isValidCalendarWeek(raw.week) &&
    isEnumValue(raw.competitionType, MATCH_COMPETITION_TYPE_SET) &&
    isNonEmptyString(raw.competitionName) &&
    typeof raw.roundName === 'string' &&
    typeof raw.homeClubId === 'string' &&
    typeof raw.awayClubId === 'string' &&
    typeof raw.opponentName === 'string' &&
    typeof raw.isHome === 'boolean' &&
    typeof raw.played === 'boolean' &&
    typeof raw.isKeyMatch === 'boolean' &&
    typeof raw.isDerby === 'boolean' &&
    isFiniteNumber(raw.importance) &&
    isOptionalString(raw.keyMatchReason) &&
    isOptionalString(raw.competitionId) &&
    isOptionalFiniteNumber(raw.roundIndex) &&
    (raw.tieLeg === undefined || raw.tieLeg === 1 || raw.tieLeg === 2) &&
    (raw.firstLegScore === undefined || isValidFirstLegScore(raw.firstLegScore)) &&
    (raw.matchContext === undefined || isValidMatchContext(raw.matchContext))
  );
}

/**
 * R20-P1-02: Strict club-only fixture guard for `state.fixtures[]` and club live checkpoints.
 * Prevents forged `world_cup` / `continental_cup` competitionType or `matchContext.scope === 'international'`
 * from bypassing club settlement inside `fixtures[]`.
 */
export function isValidClubFixtureRecord(raw: unknown): raw is MatchFixture {
  if (!isValidFixtureRecord(raw)) return false;
  if (!isEnumValue(raw.competitionType, CLUB_COMPETITION_TYPE_SET)) return false;
  if (raw.matchContext?.scope === 'international') return false;
  return true;
}

/**
 * R22-P1-01: Verify an embedded club live-match fixture matches the authoritative club fixture's
 * core match identity (teams, home/away, calendar, competition, unplayed state) so a restored live
 * checkpoint can NEVER silently settle the wrong opponent.
 */
function matchesClubFixtureIdentity(
  embedded: MatchFixture,
  authoritative: MatchFixture,
): boolean {
  return (
    embedded.id === authoritative.id &&
    embedded.played === false &&
    authoritative.played === false &&
    embedded.season === authoritative.season &&
    embedded.week === authoritative.week &&
    embedded.homeClubId === authoritative.homeClubId &&
    embedded.awayClubId === authoritative.awayClubId &&
    embedded.isHome === authoritative.isHome &&
    embedded.competitionType === authoritative.competitionType &&
    (embedded.competitionId ?? '') === (authoritative.competitionId ?? '')
  );
}

function createEmptyBodyPartEntry(): BodyPartHistory {
  return {
    count: 0,
    totalWeeksMissed: 0,
    chronicRisk: 0,
    permanentPenalty: {},
  };
}

function createCompleteBodyPartHistory(): Record<BodyPart, BodyPartHistory> {
  const history = {} as Record<BodyPart, BodyPartHistory>;
  for (const part of BODY_PART_LIST) {
    history[part] = createEmptyBodyPartEntry();
  }
  return history;
}

function isValidBodyPartHistoryEntry(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  return (
    isFiniteNumber(raw.count) &&
    isFiniteNumber(raw.totalWeeksMissed) &&
    isFiniteNumber(raw.chronicRisk) &&
    (raw.permanentPenalty === undefined || isPlainObject(raw.permanentPenalty))
  );
}

export function isValidMedicalProfileForImport(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  if (
    !isFiniteNumber(raw.condition) ||
    !isFiniteNumber(raw.sharpness) ||
    !isFiniteNumber(raw.acuteLoad7d) ||
    !isFiniteNumber(raw.chronicLoad28d) ||
    !isFiniteNumber(raw.acwr) ||
    !isFiniteNumber(raw.rehabObservationWeeks) ||
    !isFiniteNumber(raw.totalInjuries) ||
    !isFiniteNumber(raw.totalWeeksInjured)
  ) {
    return false;
  }
  if (!Array.isArray(raw.weeklyLoadHistory) || raw.weeklyLoadHistory.some((v) => !isFiniteNumber(v))) {
    return false;
  }
  if (raw.activeInjury !== null && raw.activeInjury !== undefined && !isValidActiveInjury(raw.activeInjury)) {
    return false;
  }
  if (!isPlainObject(raw.bodyPartHistory)) return false;
  for (const part of BODY_PART_LIST) {
    if (!hasOwn(raw.bodyPartHistory, part) || !isValidBodyPartHistoryEntry(raw.bodyPartHistory[part])) {
      return false;
    }
  }
  return true;
}

function repairMedicalProfileOnLoad(raw: unknown): GameState['player']['medical'] {
  const m = isPlainObject(raw) ? raw : {};
  const repairedBodyParts = createCompleteBodyPartHistory();
  if (isPlainObject(m.bodyPartHistory)) {
    for (const part of BODY_PART_LIST) {
      if (hasOwn(m.bodyPartHistory, part) && isPlainObject(m.bodyPartHistory[part])) {
        const src = m.bodyPartHistory[part] as Record<string, unknown>;
        repairedBodyParts[part] = {
          count: isFiniteNumber(src.count) ? src.count : 0,
          totalWeeksMissed: isFiniteNumber(src.totalWeeksMissed) ? src.totalWeeksMissed : 0,
          chronicRisk: isFiniteNumber(src.chronicRisk) ? src.chronicRisk : 0,
          permanentPenalty: isPlainObject(src.permanentPenalty)
            ? (src.permanentPenalty as Partial<CoreAttributes>)
            : {},
        };
      }
    }
  }
  const weeklyLoadHistory = Array.isArray(m.weeklyLoadHistory)
    ? m.weeklyLoadHistory.filter((v): v is number => isFiniteNumber(v))
    : [30, 32, 31, 32];

  return {
    condition: isFiniteNumber(m.condition) ? m.condition : 95,
    sharpness: isFiniteNumber(m.sharpness) ? m.sharpness : 74,
    acuteLoad7d: isFiniteNumber(m.acuteLoad7d) ? m.acuteLoad7d : 32,
    chronicLoad28d: isFiniteNumber(m.chronicLoad28d) ? m.chronicLoad28d : 32,
    acwr: isFiniteNumber(m.acwr) ? m.acwr : 1.0,
    weeklyLoadHistory,
    activeInjury: isValidActiveInjury(m.activeInjury) ? m.activeInjury : null,
    rehabObservationWeeks: isFiniteNumber(m.rehabObservationWeeks) ? m.rehabObservationWeeks : 0,
    lastRecoveredBodyPart:
      m.lastRecoveredBodyPart !== undefined && isEnumValue(m.lastRecoveredBodyPart, BODY_PART_SET)
        ? m.lastRecoveredBodyPart
        : null,
    cumulativeFatigueWeeks: isFiniteNumber(m.cumulativeFatigueWeeks) ? m.cumulativeFatigueWeeks : 0,
    permanentLoss: isPlainObject(m.permanentLoss)
      ? (m.permanentLoss as Partial<CoreAttributes>)
      : {},
    bodyPartHistory: repairedBodyParts,
    totalInjuries: isFiniteNumber(m.totalInjuries) ? m.totalInjuries : 0,
    totalWeeksInjured: isFiniteNumber(m.totalWeeksInjured) ? m.totalWeeksInjured : 0,
    seasonWeeksInjured: isFiniteNumber(m.seasonWeeksInjured) ? m.seasonWeeksInjured : 0,
    injectionsTaken: isFiniteNumber(m.injectionsTaken) ? m.injectionsTaken : 0,
  };
}

function validateEntityDictionaryForImport(
  dict: unknown,
  label: string,
  entryValidator: (raw: unknown) => boolean,
): void {
  if (!isPlainObject(dict)) {
    throw new Error(`存档导入失败：世界数据 ${label} 缺失或损坏。`);
  }
  for (const key of Object.getOwnPropertyNames(dict)) {
    if (isDangerousProtoKey(key)) {
      throw new Error(`存档导入失败：世界数据 ${label} 包含非法原型键 "${key}"。`);
    }
    const entry = dict[key];
    if (!entryValidator(entry)) {
      throw new Error(`存档导入失败：世界数据 ${label}["${key}"] 条目结构不完整或已损坏。`);
    }
  }
}

function sanitizeEntityDictionaryOnLoad<T extends { id: string }>(
  dict: unknown,
  entryRepairer?: (entry: Record<string, unknown>) => T | null,
): Record<string, T> {
  if (!isPlainObject(dict)) return {};
  const cleaned: Record<string, T> = {};
  for (const key of Object.getOwnPropertyNames(dict)) {
    if (isDangerousProtoKey(key)) continue;
    const entry = dict[key];
    if (!isPlainObject(entry) || !isSafeEntityKey(entry.id)) continue;
    if (entryRepairer) {
      const repaired = entryRepairer(entry);
      if (repaired) cleaned[key] = repaired;
    } else {
      cleaned[key] = entry as unknown as T;
    }
  }
  return cleaned;
}

function repairLeagueOnLoad(entry: Record<string, unknown>): LeagueData | null {
  if (!isSafeEntityKey(entry.id)) return null;
  return {
    ...(entry as unknown as LeagueData),
    id: entry.id,
    name: typeof entry.name === 'string' ? entry.name : entry.id,
    shortName: typeof entry.shortName === 'string' ? entry.shortName : entry.id,
    countryCode: typeof entry.countryCode === 'string' ? entry.countryCode : 'ENG',
    tier: entry.tier === 2 ? 2 : 1,
    reputation: isFiniteNumber(entry.reputation) ? entry.reputation : 65,
    cupName: typeof entry.cupName === 'string' ? entry.cupName : '国内杯赛',
    rules: repairLeagueRulesOnLoad(entry.rules),
  };
}

function repairClubOnLoad(entry: Record<string, unknown>): ClubData | null {
  if (!isSafeEntityKey(entry.id)) return null;
  const safeName = typeof entry.name === 'string' ? entry.name : entry.id;
  return {
    ...(entry as unknown as ClubData),
    id: entry.id,
    name: safeName,
    shortName: typeof entry.shortName === 'string' ? entry.shortName : entry.id,
    leagueId: isSafeEntityKey(entry.leagueId) ? entry.leagueId : '',
    countryCode: typeof entry.countryCode === 'string' ? entry.countryCode : 'ENG',
    reputation: isFiniteNumber(entry.reputation) ? entry.reputation : 65,
    attack: isFiniteNumber(entry.attack) ? entry.attack : 68,
    midfield: isFiniteNumber(entry.midfield) ? entry.midfield : 68,
    defense: isFiniteNumber(entry.defense) ? entry.defense : 68,
    youthFacility: isFiniteNumber(entry.youthFacility) ? entry.youthFacility : 60,
    budgetTier:
      entry.budgetTier === 1 ||
      entry.budgetTier === 2 ||
      entry.budgetTier === 3 ||
      entry.budgetTier === 4 ||
      entry.budgetTier === 5
        ? entry.budgetTier
        : 3,
    primaryColor: typeof entry.primaryColor === 'string' ? entry.primaryColor : '#1e293b',
    secondaryColor: typeof entry.secondaryColor === 'string' ? entry.secondaryColor : '#ffffff',
    stadiumName: typeof entry.stadiumName === 'string' ? entry.stadiumName : `${safeName}主场`,
    rivals: Array.isArray(entry.rivals)
      ? entry.rivals.filter((r): r is string => isSafeEntityKey(r))
      : [],
  };
}

function repairManagerOnLoad(entry: Record<string, unknown>): ManagerEntity | null {
  if (!isSafeEntityKey(entry.id)) return null;
  return {
    ...(entry as unknown as ManagerEntity),
    id: entry.id,
    name: typeof entry.name === 'string' ? entry.name : '主教练',
    nationality: typeof entry.nationality === 'string' ? entry.nationality : 'ENG',
    age: isFiniteNumber(entry.age) ? entry.age : 45,
    reputation: isFiniteNumber(entry.reputation) ? entry.reputation : 65,
    tacticalStyle: isEnumValue(entry.tacticalStyle, TACTICAL_STYLE_SET)
      ? entry.tacticalStyle
      : 'balanced',
    preferredFormation:
      typeof entry.preferredFormation === 'string' ? entry.preferredFormation : '4-2-3-1',
    youthTrust: isFiniteNumber(entry.youthTrust) ? entry.youthTrust : 60,
    strictness: isFiniteNumber(entry.strictness) ? entry.strictness : 60,
    currentClubId: isSafeEntityKey(entry.currentClubId) ? entry.currentClubId : null,
    trustInPlayer: isFiniteNumber(entry.trustInPlayer) ? entry.trustInPlayer : 60,
    seasonsWorkedTogether: isFiniteNumber(entry.seasonsWorkedTogether)
      ? entry.seasonsWorkedTogether
      : 0,
    relationshipTag:
      entry.relationshipTag === '恩师' ||
      entry.relationshipTag === '信任' ||
      entry.relationshipTag === '中立' ||
      entry.relationshipTag === '怀疑' ||
      entry.relationshipTag === '交恶'
        ? entry.relationshipTag
        : '中立',
    formerClubIds: Array.isArray(entry.formerClubIds)
      ? entry.formerClubIds.filter((id): id is string => isSafeEntityKey(id))
      : [],
    workedWithPlayer: entry.workedWithPlayer === true,
  };
}

// ============================================================================
// 4. Strict Import Validation (rejects malformed/proto-poisoned payloads)
// ============================================================================

export function validateSavePayloadForImport(candidate: Record<string, unknown>): void {
  if (!isPlainObject(candidate)) {
    throw new Error('存档导入失败：数据内容为空或格式不正确。');
  }

  // Own-property check only — never walk Object.prototype (`key in candidate`)
  for (const key of REQUIRED_SAVE_KEYS) {
    if (!hasOwn(candidate, key) || candidate[key] === null || candidate[key] === undefined) {
      throw new Error(`存档导入失败：缺少关键字段 "${key}"。`);
    }
  }

  if (!isFiniteNumber(candidate.prngState)) {
    throw new Error('存档导入失败：随机种子状态 prngState 无效。');
  }
  if (!isValidSeasonYear(candidate.season) || !isValidCalendarWeek(candidate.week)) {
    throw new Error('存档导入失败：赛季或周次字段无效（必须为有效整数年份与 1-52 周次）。');
  }
  if (!Array.isArray(candidate.fixtures)) {
    throw new Error('存档导入失败：赛程 fixtures 字段必须为数组。');
  }
  if (candidate.seasonHistory !== undefined) {
    if (
      !Array.isArray(candidate.seasonHistory) ||
      candidate.seasonHistory.some((el) => !isValidSeasonStatsRecord(el))
    ) {
      throw new Error('存档导入失败：历史赛季记录 seasonHistory 包含损坏记录。');
    }
  }
  if (candidate.causalEchoes !== undefined) {
    if (
      !Array.isArray(candidate.causalEchoes) ||
      candidate.causalEchoes.some((el) => !isValidCausalEchoRecord(el))
    ) {
      throw new Error('存档导入失败：跨赛季因果账本 causalEchoes 包含损坏记录。');
    }
  }

  // Governed persisted fields on fixtures[] (P1-02 + R2-P1-01 + R20-P1-02 + R21-P1-02: club-only & unique fixtureId)
  const seenClubFixtureIds = new Set<string>();
  for (const fx of candidate.fixtures) {
    if (!isValidClubFixtureRecord(fx)) {
      throw new Error('存档导入失败：赛程 fixtures 包含损坏、非法赛事分类或混入国际赛程的条目。');
    }
    if (seenClubFixtureIds.has(fx.id)) {
      throw new Error('存档导入失败：俱乐部赛程 fixtures 存在重复的 fixtureId。');
    }
    seenClubFixtureIds.add(fx.id);
    if (!isValidOptionalOppProfile(fx.opponentTacticalProfile)) {
      throw new Error('存档导入失败：赛程对手战术画像 opponentTacticalProfile 字段格式损坏。');
    }
    if (fx.result !== undefined && !isValidMatchResult(fx.result)) {
      throw new Error('存档导入失败：赛程赛果 result（含 playerStats/rating/tacticalDebrief）字段损坏。');
    }
  }

  // Governed persisted fields on activeLiveMatch (R2-P1-04: require valid embedded fixture & stats)
  const live = candidate.activeLiveMatch;
  if (live !== undefined && live !== null) {
    if (!isPlainObject(live)) {
      throw new Error('存档导入失败：比赛实时断点 activeLiveMatch 格式损坏。');
    }
    if (!isValidFixtureRecord(live.fixture)) {
      throw new Error('存档导入失败：实时比赛断点 activeLiveMatch.fixture 缺失或损坏。');
    }
    if (
      !isValidPlayerMatchStats(live.playerStats) ||
      !Array.isArray(live.events) ||
      !isFiniteNumber(live.minute) ||
      !isFiniteNumber(live.homeScore) ||
      !isFiniteNumber(live.awayScore) ||
      typeof live.finished !== 'boolean' ||
      !Array.isArray(live.momentsRemaining) ||
      live.momentsRemaining.some((m) => !isFiniteNumber(m)) ||
      !Array.isArray(live.decisionOutcomes) ||
      live.decisionOutcomes.some((d) => typeof d !== 'string')
    ) {
      throw new Error('存档导入失败：实时比赛断点 activeLiveMatch.playerStats 或赛况状态缺失/损坏。');
    }
    if (live.events.some((ev) => !isValidLiveMatchEvent(ev))) {
      throw new Error('存档导入失败：实时比赛事件流 activeLiveMatch.events 包含损坏记录。');
    }
    if (!isValidOptionalDebrief(live.tacticalDebrief)) {
      throw new Error('存档导入失败：实时比赛战术复盘 tacticalDebrief 字段格式损坏。');
    }
    if (live.finalResult !== undefined && !isValidMatchResult(live.finalResult)) {
      throw new Error('存档导入失败：实时赛果 finalResult 字段格式损坏。');
    }
    if (live.pendingMoment !== undefined && live.pendingMoment !== null) {
      if (
        isPlainObject(live.pendingMoment) &&
        !isValidContextClues(live.pendingMoment.contextClues)
      ) {
        throw new Error('存档导入失败：实时比赛战术线索 contextClues 字段格式损坏。');
      }
      if (!isValidKeyMomentPrompt(live.pendingMoment)) {
        throw new Error('存档导入失败：实时比赛关键抉择 activeLiveMatch.pendingMoment 结构缺失或损坏。');
      }
    }
    if (
      live.pendingPreMatchDilemma !== undefined &&
      live.pendingPreMatchDilemma !== null &&
      !isValidPreMatchMedicalDilemma(live.pendingPreMatchDilemma)
    ) {
      throw new Error('存档导入失败：赛前医疗抉择 activeLiveMatch.pendingPreMatchDilemma 结构缺失或损坏。');
    }
    if (
      typeof live.playedWithInjection !== 'boolean' ||
      typeof live.startedAsSub !== 'boolean' ||
      !isOptionalBoolean(live.extraTimePlayed) ||
      !isOptionalNullableFiniteNumber(live.dismissedAtMinute) ||
      !isOptionalNullableFiniteNumber(live.enteredAt) ||
      !isOptionalNullableFiniteNumber(live.exitedAt) ||
      !isOptionalFiniteNumber(live.injectionRiskProb) ||
      !isOptionalFiniteNumber(live.plannedMinutesLimit) ||
      !isOptionalFiniteNumber(live.injuryExposureAccumulated) ||
      !isOptionalFiniteNumber(live.pendingTrustDelta) ||
      !isOptionalFiniteNumber(live.pendingMoraleDelta) ||
      !isOptionalString(live.postMatchMedicalNote) ||
      (live.winnerTeamId !== undefined &&
        live.winnerTeamId !== null &&
        typeof live.winnerTeamId !== 'string') ||
      (live.injectionTargetPart !== undefined &&
        !isEnumValue(live.injectionTargetPart, BODY_PART_SET)) ||
      (live.selectionStatus !== undefined &&
        !isEnumValue(live.selectionStatus, MATCH_SELECTION_STATUS_SET))
    ) {
      throw new Error('存档导入失败：实时比赛附加状态字段（红牌/登场时间/医疗备注）格式损坏。');
    }
    if (
      live.penaltyShootout !== undefined &&
      live.penaltyShootout !== null &&
      !isValidPenaltyShootout(live.penaltyShootout)
    ) {
      throw new Error('存档导入失败：实时比赛点球大战 penaltyShootout 格式损坏。');
    }
    if (
      live.memoryTagsTriggered !== undefined &&
      (!Array.isArray(live.memoryTagsTriggered) ||
        live.memoryTagsTriggered.some((entry) => !isValidMemoryTriggerEntry(entry)))
    ) {
      throw new Error('存档导入失败：实时比赛记忆触发记录 memoryTagsTriggered 格式损坏。');
    }
    if (
      live.pendingTraitXp !== undefined &&
      (!Array.isArray(live.pendingTraitXp) ||
        live.pendingTraitXp.some((entry) => !isValidPendingTraitXpEntry(entry)))
    ) {
      throw new Error('存档导入失败：实时比赛特性经验 pendingTraitXp 格式损坏。');
    }
    if (!isValidOptionalInstruction(live.activeInstruction)) {
      throw new Error('存档导入失败：实时比赛战术指令 activeInstruction 字段格式损坏。');
    }
    if (!isValidOptionalOppProfile(live.opponentTacticalProfile)) {
      throw new Error('存档导入失败：实时比赛对手战术画像 opponentTacticalProfile 字段格式损坏。');
    }
    if (!isValidOptionalOppProfile(live.fixture.opponentTacticalProfile)) {
      throw new Error('存档导入失败：实时比赛赛程对手战术画像 opponentTacticalProfile 字段格式损坏。');
    }
    if (
      live.tacticalMemory !== undefined &&
      !isValidMatchTacticalMemory(live.tacticalMemory)
    ) {
      throw new Error('存档导入失败：实时比赛战术记忆 tacticalMemory 字段格式损坏。');
    }
    // R6-P1-03 + R7-P1-01 + R7-P2: Strict fixtureId check & international live snapshot reconciliation
    if (
      live.fixtureId !== undefined &&
      live.fixtureId !== '' &&
      !isNonEmptyString(live.fixtureId)
    ) {
      throw new Error('存档导入失败：实时比赛断点 activeLiveMatch.fixtureId 格式损坏。');
    }
    const liveFixtureId =
      isNonEmptyString(live.fixtureId) ? live.fixtureId : live.fixture.id;
    if (live.fixture.id !== liveFixtureId) {
      throw new Error('存档导入失败：实时比赛断点 fixtureId 与内嵌赛程不一致。');
    }
    const pendingIntl = isPlainObject(candidate.pendingInternationalTournament)
      ? candidate.pendingInternationalTournament
      : null;
    const intlMatch =
      pendingIntl && Array.isArray(pendingIntl.matches)
        ? pendingIntl.matches.find((m) => isPlainObject(m) && m.id === liveFixtureId)
        : undefined;
    const playerNat =
      isPlainObject(candidate.player) && typeof candidate.player.nationality === 'string'
        ? candidate.player.nationality
        : '';
    if (intlMatch !== undefined) {
      if (!isValidInternationalKnockoutMatch(intlMatch)) {
        throw new Error('存档导入失败：国际大赛淘汰赛赛程条目结构损坏。');
      }
      // R8-P2-02: Reject live checkpoint pointing to an already-played international match
      if (intlMatch.played === true) {
        throw new Error('存档导入失败：实时比赛断点指向已完赛的国际大赛赛程。');
      }
      const involvesPlayer =
        playerNat.length > 0 &&
        (intlMatch.homeCountryCode === playerNat || intlMatch.awayCountryCode === playerNat);
      const activeIdMismatch =
        isNonEmptyString(pendingIntl?.activeFixtureId) &&
        pendingIntl.activeFixtureId !== liveFixtureId;
      const stageMismatch =
        pendingIntl?.currentStage !== undefined &&
        pendingIntl.currentStage !== intlMatch.stage;
      const effectiveStageOrder = INTL_STAGE_ROUND_INDEX[intlMatch.stage];
      const hasLaterStageMatches =
        Array.isArray(pendingIntl?.matches) &&
        pendingIntl.matches.some(
          (m) =>
            isValidInternationalKnockoutMatch(m) &&
            INTL_STAGE_ROUND_INDEX[m.stage] > effectiveStageOrder,
        );
      const tournamentIdMismatch =
        pendingIntl?.tournamentId !== undefined &&
        pendingIntl.tournamentId !== intlMatch.tournamentId;
      if (
        !involvesPlayer ||
        activeIdMismatch ||
        stageMismatch ||
        hasLaterStageMatches ||
        tournamentIdMismatch ||
        pendingIntl?.calledUp !== true ||
        pendingIntl?.completed === true ||
        pendingIntl?.playerEliminated === true ||
        live.fixture.played === true ||
        live.fixture.homeClubId !== intlMatch.homeCountryCode ||
        live.fixture.awayClubId !== intlMatch.awayCountryCode ||
        !isEnumValue(live.fixture.competitionType, INTL_COMPETITION_TYPE_SET) ||
        live.fixture.matchContext?.scope !== 'international'
      ) {
        throw new Error('存档导入失败：国际大赛实时比赛断点与权威淘汰赛赛程状态不一致。');
      }
    } else {
      const clubMatch = (candidate.fixtures as MatchFixture[]).find(
        (f) => f.id === liveFixtureId,
      );
      if (
        clubMatch !== undefined &&
        (!isValidClubFixtureRecord(live.fixture) ||
          !matchesClubFixtureIdentity(live.fixture, clubMatch))
      ) {
        throw new Error('存档导入失败：俱乐部实时比赛断点与权威俱乐部赛程（对阵/轮次/赛事）不一致。');
      }
    }
  }

  const worldRaw = candidate.world;
  if (!isPlainObject(worldRaw)) {
    throw new Error('存档导入失败：世界数据 world 缺失或损坏。');
  }

  // R19 self-audit: Club fixtures[] may NEVER occupy the reserved `intl_` international namespace
  // even when no tournament snapshot is currently active (keeps import & load normalization 100% aligned).
  for (const fx of candidate.fixtures as MatchFixture[]) {
    if (fx.id.startsWith('intl_')) {
      throw new Error('存档导入失败：俱乐部赛程不得使用国际大赛预留命名空间 intl_ 作为 fixtureId。');
    }
  }

  // Governed persisted fields on international tournaments (R7-P1-02 + R8-P1-01 + R8-P1-02 + R8-P2-01)
  for (const tour of [worldRaw.internationalTournament, candidate.pendingInternationalTournament]) {
    if (tour === undefined || tour === null) continue;
    if (!isPlainObject(tour)) {
      throw new Error('存档导入失败：国际大赛状态对象格式损坏。');
    }
    if (tour.matches !== undefined) {
      if (!Array.isArray(tour.matches)) {
        throw new Error('存档导入失败：国际大赛赛程 matches 必须为数组。');
      }
      for (const m of tour.matches) {
        if (isPlainObject(m) && !isValidOptionalDebrief(m.tacticalDebrief)) {
          throw new Error('存档导入失败：国际大赛赛后战术复盘 tacticalDebrief 字段格式损坏。');
        }
        if (!isValidInternationalKnockoutMatch(m)) {
          throw new Error('存档导入失败：国际大赛赛程 matches 包含损坏或非法条目。');
        }
      }
    }
    if (!isValidInternationalTournamentState(tour)) {
      throw new Error('存档导入失败：国际大赛父级状态字段（tournamentId/currentStage/activeFixtureId）格式损坏。');
    }
    // R18-P1-02 & R19-P1-01: Reject club fixture IDs colliding with ANY materialized OR reserved future
    // international knockout ID (`qf_0..3`, `sf_0..1`, `final_0`)!
    const reservedIntlIds = collectReservedInternationalMatchIds(tour);
    for (const fx of candidate.fixtures as MatchFixture[]) {
      if (reservedIntlIds.has(fx.id)) {
        throw new Error('存档导入失败：俱乐部赛程与国际大赛赛程（含预留淘汰赛轮次）存在 fixtureId 命名空间冲突。');
      }
    }
  }

  // R20-P1-01 + R21-P1-01 + R21-P1-03: Strictly validate complete WeekContext accounting & settlement locks
  if (candidate.weekContext !== undefined) {
    if (!isValidWeekContextRecord(candidate.weekContext)) {
      throw new Error('存档导入失败：本周结算账本 weekContext 字段缺失或数值格式损坏。');
    }
    const wc = candidate.weekContext as unknown as Record<string, unknown>;
    const lockSets = collectSettlementLockSets(
      candidate.fixtures,
      candidate.pendingInternationalTournament,
      worldRaw.internationalTournament,
    );
    const activeLiveIds = new Set<string>();
    if (isPlainObject(candidate.activeLiveMatch)) {
      if (isSafeEntityKey(candidate.activeLiveMatch.fixtureId)) {
        activeLiveIds.add(candidate.activeLiveMatch.fixtureId);
      }
      if (
        isPlainObject(candidate.activeLiveMatch.fixture) &&
        isSafeEntityKey(candidate.activeLiveMatch.fixture.id)
      ) {
        activeLiveIds.add(candidate.activeLiveMatch.fixture.id);
      }
    }
    for (const cid of wc.completedFixtureIds as unknown[]) {
      if (!isSafeEntityKey(cid) || isStaleCompletedFixtureId(cid, lockSets, activeLiveIds)) {
        throw new Error('存档导入失败：本周结算账本 weekContext.completedFixtureIds 包含非法或未完赛/预留淘汰赛赛程锁。');
      }
    }
  }

  // Proactive R21-P1-03 + R23-P2-01 + R27-P1-01 companion guard: validate schedulerBudget counters & same-season bounds
  if (
    candidate.schedulerBudget !== undefined &&
    !isValidSchedulerBudgetRecord(
      candidate.schedulerBudget,
      candidate.season as number,
      candidate.week as number,
    )
  ) {
    throw new Error('存档导入失败：赛季节奏预算 schedulerBudget 数值格式或未来周次标记损坏。');
  }

  // Governed persisted fields on pendingEvent.causalMeta
  if (isPlainObject(candidate.pendingEvent)) {
    const pe = candidate.pendingEvent;
    if (pe.causalMeta !== undefined && !isValidCausalMeta(pe.causalMeta)) {
      throw new Error('存档导入失败：待处理因果事件元数据 causalMeta 字段格式损坏。');
    }
  }

  // Governed persisted fields on relationships[]
  if (candidate.relationships !== undefined) {
    if (!Array.isArray(candidate.relationships)) {
      throw new Error('存档导入失败：人脉档案 relationships 必须为数组。');
    }
    for (const rel of candidate.relationships) {
      if (!isPlainObject(rel)) {
        throw new Error('存档导入失败：人脉档案 relationships 包含损坏记录。');
      }
      if (!isOptionalString(rel.retiredToManagerId)) {
        throw new Error('存档导入失败：人脉档案 retiredToManagerId 字段格式损坏。');
      }
      if (!isOptionalString(rel.formerClubId)) {
        throw new Error('存档导入失败：人脉档案 formerClubId 字段格式损坏。');
      }
      if (!isOptionalFiniteNumber(rel.firstMetSeason)) {
        throw new Error('存档导入失败：人脉档案 firstMetSeason 字段格式损坏。');
      }
    }
  }

  // Player structural checks & careerMemories[].bodyPart
  const playerRaw = candidate.player;
  if (!isPlainObject(playerRaw)) {
    throw new Error('存档导入失败：球员档案字段不完整。');
  }
  if (typeof playerRaw.name !== 'string' || !isFiniteNumber(playerRaw.ovr)) {
    throw new Error('存档导入失败：球员档案字段不完整。');
  }
  if (!isValidMedicalProfileForImport(playerRaw.medical)) {
    throw new Error('存档导入失败：球员医疗档案 medical 缺失或损坏。');
  }
  if (!isPlainObject(playerRaw.contract)) {
    throw new Error('存档导入失败：球员合同 contract 缺失或损坏。');
  }
  if (playerRaw.careerMemories !== undefined) {
    if (!Array.isArray(playerRaw.careerMemories)) {
      throw new Error('存档导入失败：生涯记忆 careerMemories 必须为数组。');
    }
    for (const mem of playerRaw.careerMemories) {
      if (!isPlainObject(mem)) {
        throw new Error('存档导入失败：生涯记忆 careerMemories 包含损坏记录。');
      }
      if (mem.bodyPart !== undefined && !isEnumValue(mem.bodyPart, BODY_PART_SET)) {
        throw new Error('存档导入失败：生涯记忆 bodyPart 字段格式损坏。');
      }
    }
  }

  // Free-agent & clubId / lastClubId validation (P1-04: never bypass safe ID checks when isFreeAgent is truthy)
  if (playerRaw.isFreeAgent !== undefined && typeof playerRaw.isFreeAgent !== 'boolean') {
    throw new Error('存档导入失败：球员自由身状态 isFreeAgent 字段无效。');
  }
  const isFreeAgentFlag = playerRaw.isFreeAgent === true;
  if (isFreeAgentFlag) {
    if (
      playerRaw.clubId !== undefined &&
      playerRaw.clubId !== '' &&
      !isSafeEntityKey(playerRaw.clubId)
    ) {
      throw new Error('存档导入失败：自由球员残留 clubId 字段非法。');
    }
  } else if (!isSafeEntityKey(playerRaw.clubId)) {
    throw new Error('存档导入失败：球员所属俱乐部 clubId 无效。');
  }
  if (
    playerRaw.lastClubId !== undefined &&
    playerRaw.lastClubId !== null &&
    playerRaw.lastClubId !== '' &&
    !isSafeEntityKey(playerRaw.lastClubId)
  ) {
    throw new Error('存档导入失败：球员前效俱乐部 lastClubId 字段非法。');
  }

  // World entity dictionary validation (P1-05 + R2-P1-03: entity-specific structural validators + own proto keys)
  validateEntityDictionaryForImport(worldRaw.clubs, 'world.clubs', isValidClubData);
  if (worldRaw.leagues !== undefined) {
    validateEntityDictionaryForImport(worldRaw.leagues, 'world.leagues', isValidLeagueData);
  }
  if (worldRaw.managers !== undefined) {
    validateEntityDictionaryForImport(worldRaw.managers, 'world.managers', isValidManagerEntity);
  }
  if (!isFreeAgentFlag && !hasOwn(worldRaw.clubs, playerRaw.clubId as string)) {
    throw new Error(`存档导入失败：引用断裂，未在世界数据中找到俱乐部 "${playerRaw.clubId}"。`);
  }
}

// ============================================================================
// 5. Lossless Load Sanitization & Normalization (Idempotent: N(N(s)) == N(s))
// ============================================================================

export function sanitizePersistedFieldsOnLoad(state: GameState): void {
  if (Array.isArray(state.fixtures)) {
    for (const fx of state.fixtures) {
      if (!isPlainObject(fx)) continue;
      const fxObj = fx as unknown as Record<string, unknown>;
      if (!isValidOptionalOppProfile(fxObj.opponentTacticalProfile)) {
        delete fxObj.opponentTacticalProfile;
      }
      if (fxObj.result !== undefined) {
        if (isPlainObject(fxObj.result)) {
          sanitizeMatchResultOptionalFields(fxObj.result);
        }
        // R2-P1-01 + R6-P1-02: Remove unusable/malformed MatchResult while keeping valid debrief/played intact
        if (!isValidMatchResult(fxObj.result)) {
          delete fxObj.result;
        }
      }
    }
  }

  if (isPlainObject(state.activeLiveMatch)) {
    const live = state.activeLiveMatch;
    if (isPlainObject(live.fixture)) {
      sanitizeFixtureOptionalFieldsOnLoad(live.fixture as unknown as Record<string, unknown>);
    }
    if (!isValidOptionalDebrief(live.tacticalDebrief)) {
      delete live.tacticalDebrief;
    }
    if (live.finalResult !== undefined) {
      if (isPlainObject(live.finalResult)) {
        sanitizeMatchResultOptionalFields(live.finalResult as unknown as Record<string, unknown>);
      }
      if (!isValidMatchResult(live.finalResult)) {
        delete live.finalResult;
      }
    }
    if (isPlainObject(live.pendingMoment)) {
      const rawClues = live.pendingMoment.contextClues;
      if (rawClues !== undefined) {
        if (!Array.isArray(rawClues)) {
          delete live.pendingMoment.contextClues;
        } else {
          live.pendingMoment.contextClues = rawClues.filter((c) => isValidTacticalClue(c));
        }
      }
      // Wave 11 (P1-02): Strip malformed optional decorative mind-game fields on load
      // so a corrupted badge never discards the entire live match checkpoint.
      if (Array.isArray(live.pendingMoment.choices)) {
        for (const ch of live.pendingMoment.choices) {
          if (!isPlainObject(ch)) continue;
          const chObj = ch as unknown as Record<string, unknown>;
          if (!isValidPairedMindGameBadge(chObj.mindGameTag, chObj.mindGameTone)) {
            delete chObj.mindGameTag;
            delete chObj.mindGameTone;
          }
          if (
            !isOptionalBoolean(chObj.isCounterFeint) ||
            (chObj.isCounterFeint === true &&
              (typeof chObj.id !== 'string' || !chObj.id.startsWith('feint_')))
          ) {
            delete chObj.isCounterFeint;
          }
        }
      }
    }
    if (!isValidOptionalInstruction(live.activeInstruction)) {
      live.activeInstruction = null;
    }
    if (!isValidOptionalOppProfile(live.opponentTacticalProfile)) {
      live.opponentTacticalProfile = 'balanced';
    }
    if (
      isPlainObject(live.fixture) &&
      !isValidOptionalOppProfile(live.fixture.opponentTacticalProfile)
    ) {
      delete live.fixture.opponentTacticalProfile;
    }
    // R5-P1-02 & R5-P1-03: Sanitize rendered display & settlement fields on persisted live checkpoints
    const liveObj = live as unknown as Record<string, unknown>;
    live.playedWithInjection = live.playedWithInjection === true;
    live.startedAsSub = live.startedAsSub === true;
    if (!isOptionalBoolean(liveObj.extraTimePlayed)) {
      delete liveObj.extraTimePlayed;
    }
    if (!isOptionalNullableFiniteNumber(liveObj.dismissedAtMinute)) {
      live.dismissedAtMinute = null;
    }
    if (!isOptionalNullableFiniteNumber(liveObj.enteredAt)) {
      live.enteredAt = null;
    }
    if (!isOptionalNullableFiniteNumber(liveObj.exitedAt)) {
      live.exitedAt = null;
    }
    if (!isOptionalFiniteNumber(liveObj.injectionRiskProb)) delete liveObj.injectionRiskProb;
    if (!isOptionalFiniteNumber(liveObj.plannedMinutesLimit)) delete liveObj.plannedMinutesLimit;
    if (!isOptionalFiniteNumber(liveObj.injuryExposureAccumulated)) {
      delete liveObj.injuryExposureAccumulated;
    }
    if (!isOptionalFiniteNumber(liveObj.pendingTrustDelta)) delete liveObj.pendingTrustDelta;
    if (!isOptionalFiniteNumber(liveObj.pendingMoraleDelta)) delete liveObj.pendingMoraleDelta;
    if (!isOptionalString(liveObj.postMatchMedicalNote)) {
      delete liveObj.postMatchMedicalNote;
    }
    if (
      liveObj.winnerTeamId !== undefined &&
      liveObj.winnerTeamId !== null &&
      typeof liveObj.winnerTeamId !== 'string'
    ) {
      live.winnerTeamId = null;
    }
    if (
      liveObj.injectionTargetPart !== undefined &&
      !isEnumValue(liveObj.injectionTargetPart, BODY_PART_SET)
    ) {
      delete liveObj.injectionTargetPart;
    }
    if (
      liveObj.selectionStatus !== undefined &&
      !isEnumValue(liveObj.selectionStatus, MATCH_SELECTION_STATUS_SET)
    ) {
      delete liveObj.selectionStatus;
    }
    if (
      liveObj.penaltyShootout !== undefined &&
      liveObj.penaltyShootout !== null &&
      !isValidPenaltyShootout(liveObj.penaltyShootout)
    ) {
      live.penaltyShootout = null;
    }
    if (liveObj.memoryTagsTriggered !== undefined) {
      if (!Array.isArray(liveObj.memoryTagsTriggered)) {
        delete liveObj.memoryTagsTriggered;
      } else {
        live.memoryTagsTriggered = liveObj.memoryTagsTriggered.filter((entry) =>
          isValidMemoryTriggerEntry(entry),
        );
      }
    }
    if (liveObj.pendingTraitXp !== undefined) {
      if (!Array.isArray(liveObj.pendingTraitXp)) {
        delete liveObj.pendingTraitXp;
      } else {
        live.pendingTraitXp = liveObj.pendingTraitXp.filter((entry) =>
          isValidPendingTraitXpEntry(entry),
        );
      }
    }
    if (
      liveObj.tacticalMemory !== undefined &&
      !isValidMatchTacticalMemory(liveObj.tacticalMemory)
    ) {
      delete liveObj.tacticalMemory;
    }
  }

  for (const tour of [state.world?.internationalTournament, state.pendingInternationalTournament]) {
    if (!isPlainObject(tour)) continue;
    sanitizeInternationalTournamentOnLoad(
      tour as unknown as Record<string, unknown>,
      isFiniteNumber(state.season) ? state.season : 2025,
    );
  }

  if (
    isPlainObject(state.pendingEvent) &&
    state.pendingEvent.causalMeta !== undefined &&
    !isValidCausalMeta(state.pendingEvent.causalMeta)
  ) {
    delete state.pendingEvent.causalMeta;
  }

  if (Array.isArray(state.relationships)) {
    for (const rel of state.relationships) {
      if (!isPlainObject(rel)) continue;
      const relObj = rel as unknown as Record<string, unknown>;
      if (
        relObj.retiredToManagerId !== undefined &&
        typeof relObj.retiredToManagerId !== 'string'
      ) {
        delete relObj.retiredToManagerId;
      }
      if (relObj.formerClubId !== undefined && typeof relObj.formerClubId !== 'string') {
        delete relObj.formerClubId;
      }
    }
  }

  if (Array.isArray(state.player?.careerMemories)) {
    for (const mem of state.player.careerMemories) {
      if (!isPlainObject(mem)) continue;
      const memObj = mem as unknown as Record<string, unknown>;
      if (memObj.bodyPart !== undefined && !isEnumValue(memObj.bodyPart, BODY_PART_SET)) {
        delete memObj.bodyPart;
      }
    }
  }
}

function inferSeasonFromNpcId(id: string): number | null {
  const m = id.match(/_(?:s)?(20\d{2}|19\d{2})(?:_|$)/);
  if (!m) return null;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeLoadedGameState(state: GameState): GameState {
  state.schemaVersion = Math.max(2, state.schemaVersion ?? 1);
  // R23-P1-01 + R24-P1-01: Establish authoritative valid integer root calendar BEFORE repairing
  // dependent fields. Prefer floored in-range finite fractional root values over mismatched nested
  // weekContext so a conflicting nested week (e.g. root 6.5, weekContext 7) NEVER skips unplayed fixtures!
  if (!isValidSeasonYear(state.season)) {
    const fromRootFloor =
      isFiniteNumber(state.season) &&
      state.season >= 1950 &&
      state.season < Number.MAX_SAFE_INTEGER - 1000
        ? Math.floor(state.season)
        : null;
    const fromWc =
      isPlainObject(state.weekContext) && isValidSeasonYear(state.weekContext.season)
        ? state.weekContext.season
        : null;
    const fromFx = Array.isArray(state.fixtures)
      ? state.fixtures.find((f) => isPlainObject(f) && isValidSeasonYear(f.season))?.season ?? null
      : null;
    state.season = fromRootFloor ?? fromWc ?? fromFx ?? 2025;
  }
  if (!isValidCalendarWeek(state.week)) {
    const fromRootFloor =
      isFiniteNumber(state.week) && state.week >= 1 && state.week < 53
        ? Math.floor(state.week)
        : null;
    const fromWc =
      isPlainObject(state.weekContext) && isValidCalendarWeek(state.weekContext.week)
        ? state.weekContext.week
        : null;
    const fromClamped = isFiniteNumber(state.week)
      ? Math.min(52, Math.max(1, Math.floor(state.week)))
      : null;
    state.week = fromRootFloor ?? fromWc ?? fromClamped ?? 1;
  }
  if (!Array.isArray(state.fixtures)) {
    state.fixtures = [];
  } else {
    // R22-P1-01: Detect ambiguous duplicate fixture IDs BEFORE filtering malformed entries so
    // dropping a corrupted original fixture cannot redirect an active live checkpoint to another opponent!
    const rawFixtureIdCounts = new Map<string, number>();
    for (const fx of state.fixtures) {
      if (isPlainObject(fx) && isNonEmptyString(fx.id)) {
        rawFixtureIdCounts.set(fx.id, (rawFixtureIdCounts.get(fx.id) ?? 0) + 1);
      }
    }
    if (isPlainObject(state.activeLiveMatch)) {
      const liveIds = [
        isNonEmptyString(state.activeLiveMatch.fixtureId) ? state.activeLiveMatch.fixtureId : '',
        isPlainObject(state.activeLiveMatch.fixture) &&
        isNonEmptyString(state.activeLiveMatch.fixture.id)
          ? state.activeLiveMatch.fixture.id
          : '',
      ];
      if (liveIds.some((id) => id && (rawFixtureIdCounts.get(id) ?? 0) > 1)) {
        state.activeLiveMatch = null;
      }
    }
    for (const fx of state.fixtures) {
      if (isPlainObject(fx)) {
        sanitizeFixtureOptionalFieldsOnLoad(fx as unknown as Record<string, unknown>);
      }
    }
    state.fixtures = state.fixtures.filter((fx) => isValidClubFixtureRecord(fx));
  }
  if (!Array.isArray(state.seasonHistory)) {
    state.seasonHistory = [];
  } else {
    state.seasonHistory = state.seasonHistory.filter((el) => isValidSeasonStatsRecord(el));
  }
  if (!Array.isArray(state.trophies)) state.trophies = [];
  if (!Array.isArray(state.milestones)) state.milestones = [];
  if (!Array.isArray(state.news)) state.news = [];
  if (!Array.isArray(state.relationships)) {
    state.relationships = [];
  } else {
    state.relationships = state.relationships.filter((el) => isPlainObject(el));
  }
  if (!Array.isArray(state.pendingOffers)) state.pendingOffers = [];
  if (!Array.isArray(state.triggeredEventIds)) state.triggeredEventIds = [];

  // R16-P1-03: Normalize malformed non-object tournament containers ('bad' / [] / true) to null
  // BEFORE field sanitization and live-reference reconciliation!
  if (
    state.pendingInternationalTournament !== null &&
    state.pendingInternationalTournament !== undefined &&
    !isPlainObject(state.pendingInternationalTournament)
  ) {
    state.pendingInternationalTournament = null;
  }
  if (
    isPlainObject(state.world) &&
    state.world.internationalTournament !== null &&
    state.world.internationalTournament !== undefined &&
    !isPlainObject(state.world.internationalTournament)
  ) {
    state.world.internationalTournament = null;
  }

  // Element-level validation & sanitization for causalEchoes & Wave 9C persisted UI fields (#84 / #90)
  if (!Array.isArray(state.causalEchoes)) {
    state.causalEchoes = [];
  } else {
    state.causalEchoes = state.causalEchoes.filter((el) => isValidCausalEchoRecord(el));
  }
  sanitizePersistedFieldsOnLoad(state);

  // Restore stable firstMetSeason / formerClubId anchors on legacy saves (#79 / #84)
  // Safe even when seasonHistory is empty or contained null/malformed entries (no Math.min(...[]) === Infinity)
  const finiteHistorySeasons = state.seasonHistory
    .map((s) => s.season)
    .filter((n): n is number => isFiniteNumber(n));
  const earliestKnownSeason =
    finiteHistorySeasons.length > 0 ? Math.min(...finiteHistorySeasons) : state.season;

  for (const rel of state.relationships) {
    if (!isPlainObject(rel)) continue;
    if (!isFiniteNumber(rel.firstMetSeason)) {
      const fromId = typeof rel.id === 'string' ? inferSeasonFromNpcId(rel.id) : null;
      rel.firstMetSeason = fromId ?? earliestKnownSeason;
    }
    if (
      rel.type === 'rival_internal' &&
      (!isSafeEntityKey(rel.formerClubId))
    ) {
      const safeRelClub = isSafeEntityKey(rel.clubId) ? rel.clubId : '';
      const safePlayerClub =
        isPlainObject(state.player) && isSafeEntityKey(state.player.clubId)
          ? state.player.clubId
          : '';
      rel.formerClubId = safeRelClub || safePlayerClub || undefined;
    }
  }

  if (!isPlainObject(state.storyArcs)) state.storyArcs = {};
  if (!isPlainObject(state.negotiationCooldowns)) state.negotiationCooldowns = {};
  if (!isFiniteNumber(state.tutorialStep)) state.tutorialStep = 0;

  if (isPlainObject(state.player)) {
    if (!Array.isArray(state.player.formerClubIds)) {
      // R2-P2-01: Always apply isSafeEntityKey during legacy reconstruction too!
      const historyIds = state.seasonHistory
        .map((s) => s.clubId)
        .filter((id): id is string => isSafeEntityKey(id));
      const safeCurrentClub =
        isSafeEntityKey(state.player.clubId) ? state.player.clubId : '';
      const seedIds = safeCurrentClub ? [...historyIds, safeCurrentClub] : historyIds;
      state.player.formerClubIds = Array.from(new Set(seedIds));
    } else {
      state.player.formerClubIds = state.player.formerClubIds.filter(
        (id): id is string => isSafeEntityKey(id),
      );
    }
    state.player.isFreeAgent = state.player.isFreeAgent === true;
    if (typeof state.player.clubId !== 'string' || isDangerousProtoKey(state.player.clubId)) {
      state.player.clubId = '';
    }
    if (
      state.player.lastClubId !== undefined &&
      state.player.lastClubId !== null &&
      (typeof state.player.lastClubId !== 'string' || isDangerousProtoKey(state.player.lastClubId))
    ) {
      delete state.player.lastClubId;
    }
    if (state.player.parentContract === undefined) state.player.parentContract = null;
    if (!isPlainObject(state.player.competitionStats)) {
      state.player.competitionStats = {};
    }
    if (!isPlainObject(state.player.discipline)) {
      state.player.discipline = {
        yellowsByBucket: { league: 0, domestic_cup: 0, continental: 0, international: 0 },
        suspensionsByBucket: { league: 0, domestic_cup: 0, continental: 0, international: 0 },
        totalYellowCards: 0,
        totalRedCards: 0,
      };
    }
    if (!Array.isArray(state.player.paidTrophyBonusIds)) state.player.paidTrophyBonusIds = [];
    if (!Array.isArray(state.player.careerMemories)) {
      state.player.careerMemories = [];
    } else {
      state.player.careerMemories = state.player.careerMemories.filter((el) => isPlainObject(el));
    }

    // Complete usable medical profile recovery (P1-03: all 10 bodyPartHistory keys & weeklyLoadHistory)
    state.player.medical = repairMedicalProfileOnLoad(state.player.medical);
  }

  if (!isPlainObject(state.autoStop)) {
    state.autoStop = {
      preset: 'balanced',
      stopOnKeyMatch: true,
      stopOnHighAcwrOrInjury: true,
      stopOnTransferOrContract: true,
      stopOnStoryEvent: true,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
      autoPlayStyle: 'balanced',
    };
  }
  if (!state.autoStop.preset) state.autoStop.preset = 'balanced';
  if (!state.autoStop.autoPlayStyle) state.autoStop.autoPlayStyle = 'balanced';
  if (state.pendingLoanBuyout === undefined) state.pendingLoanBuyout = null;
  if (state.pendingInternationalTournament === undefined) {
    state.pendingInternationalTournament = null;
  }
  if (isPlainObject(state.world)) {
    // Strip own forbidden proto keys & repair/filter entries so UI/worldSim consumers never crash (P1-05 + R2-P1-03)
    state.world.clubs = sanitizeEntityDictionaryOnLoad(state.world.clubs, repairClubOnLoad);
    state.world.leagues = sanitizeEntityDictionaryOnLoad(state.world.leagues, repairLeagueOnLoad);
    state.world.managers = sanitizeEntityDictionaryOnLoad(state.world.managers, repairManagerOnLoad);
    if (state.world.internationalTournament === undefined) {
      state.world.internationalTournament = null;
    }
    if (!Array.isArray(state.world.awardsHistory)) state.world.awardsHistory = [];
    if (!Array.isArray(state.world.transferLog)) state.world.transferLog = [];
    if (!Array.isArray(state.world.iconicStars)) state.world.iconicStars = [];
  }

  // R19-P1-01 & R19-P1-02: Eliminate any club-vs-international fixtureId collision (including reserved
  // future knockout slots) before live-checkpoint reconciliation so normalized saves round-trip cleanly!
  repairClubVsInternationalFixtureIdCollisions(state);

  // R21-P1-02: Deduplicate any colliding club fixture IDs & clear ambiguous live checkpoints!
  repairDuplicateClubFixtureIds(state);

  // P2-03 (#84): Repair live-match checkpoint references uniformly on BOTH storage load and import!
  repairLiveMatchReference(state);

  // R10-P1-01, R10-P1-02 & R11-P1-01: Enforce stage-bracket consistency independently on BOTH
  // tournament snapshots AFTER initial live-checkpoint conflict detection.
  if (isPlainObject(state.world?.internationalTournament)) {
    enforceTournamentStageBracketConsistency(state.world.internationalTournament);
  }
  if (isPlainObject(state.pendingInternationalTournament)) {
    enforceTournamentStageBracketConsistency(state.pendingInternationalTournament);
  }

  // R11-P1-02 + R12-P1-01: Pure post-prune guard — if an international checkpoint lost its
  // authoritative match during bracket pruning, clear activeLiveMatch without mutating either tournament.
  if (
    state.activeLiveMatch &&
    state.activeLiveMatch.fixture?.matchContext?.scope === 'international'
  ) {
    const liveId = state.activeLiveMatch.fixtureId;
    const tour = state.pendingInternationalTournament;
    const surviving = Array.isArray(tour?.matches)
      ? tour.matches.find((m) => m.id === liveId && !m.played)
      : undefined;
    if (!tour || !surviving || (tour.currentStage && tour.currentStage !== surviving.stage)) {
      state.activeLiveMatch = null;
    }
  }

  // R20-P1-01 + R21-P1-01 + R21-P1-03: Sanitize WeekContext accounting & stale settlement locks
  // AFTER bracket pruning & live-checkpoint reconciliation while keeping legitimate played locks intact.
  sanitizeWeekContextOnLoad(state);
  sanitizeSchedulerBudgetOnLoad(state);

  return state;
}

const INTL_STAGE_ROUND_INDEX: Record<'qf' | 'sf' | 'final', number> = {
  qf: 1,
  sf: 2,
  final: 3,
};

/**
 * Repair legacy activeLiveMatch.fixtureId reference after import/normalization.
 * Preserves both club and international unplayed checkpoints (#84); reconstructs missing
 * embedded international fixture from the authoritative pending tournament or clears
 * unrecoverable checkpoints cleanly (R2-P1-04).
 */
export function repairLiveMatchReference(state: GameState): void {
  if (!state.activeLiveMatch) return;
  if (!isPlainObject(state.activeLiveMatch)) {
    state.activeLiveMatch = null;
    return;
  }
  const live = state.activeLiveMatch;
  // R3-P1-01 + R4-P1-01 + R4-P1-02: Clear unrecoverable live checkpoints with missing/malformed
  // playerStats, events[], pendingMoment, pendingPreMatchDilemma, or core clock/score state
  if (
    !isValidPlayerMatchStats(live.playerStats) ||
    !Array.isArray(live.events) ||
    !live.events.every((ev) => isValidLiveMatchEvent(ev)) ||
    !isFiniteNumber(live.minute) ||
    !isFiniteNumber(live.homeScore) ||
    !isFiniteNumber(live.awayScore) ||
    (live.pendingMoment !== null &&
      live.pendingMoment !== undefined &&
      !isValidKeyMomentPrompt(live.pendingMoment)) ||
    (live.pendingPreMatchDilemma !== null &&
      live.pendingPreMatchDilemma !== undefined &&
      !isValidPreMatchMedicalDilemma(live.pendingPreMatchDilemma))
  ) {
    state.activeLiveMatch = null;
    return;
  }
  live.finished = live.finished === true;
  live.momentsRemaining = Array.isArray(live.momentsRemaining)
    ? live.momentsRemaining.filter((m): m is number => isFiniteNumber(m))
    : [];
  live.decisionOutcomes = Array.isArray(live.decisionOutcomes)
    ? live.decisionOutcomes.filter((d): d is string => typeof d === 'string')
    : [];
  if (
    live.fixtureId !== undefined &&
    live.fixtureId !== '' &&
    !isNonEmptyString(live.fixtureId)
  ) {
    state.activeLiveMatch = null;
    return;
  }
  if (!live.fixtureId && isPlainObject(live.fixture) && isNonEmptyString(live.fixture.id)) {
    live.fixtureId = live.fixture.id;
  }
  const referenced = Array.isArray(state.fixtures)
    ? state.fixtures.find((f) => isPlainObject(f) && f.id === live.fixtureId)
    : undefined;
  const intlTour = state.pendingInternationalTournament;
  const intlReferenced = Array.isArray(intlTour?.matches)
    ? intlTour.matches.find((m) => isPlainObject(m) && m.id === live.fixtureId)
    : undefined;

  // R18-P1-02: Never let a club fixture hijack an international live checkpoint or ambiguous cross-collection ID
  if (referenced && intlReferenced) {
    state.activeLiveMatch = null;
    return;
  }
  if (referenced) {
    if (
      referenced.played ||
      !isValidClubFixtureRecord(referenced) ||
      !isValidClubFixtureRecord(live.fixture) ||
      !matchesClubFixtureIdentity(live.fixture, referenced)
    ) {
      state.activeLiveMatch = null;
    } else {
      live.fixture = deepClone(referenced);
    }
  } else if (intlReferenced && intlTour) {
    if (
      intlReferenced.played ||
      !isValidInternationalKnockoutMatch(intlReferenced) ||
      intlTour.calledUp !== true ||
      intlTour.completed === true ||
      intlTour.playerEliminated === true
    ) {
      state.activeLiveMatch = null;
    } else {
      const nat = isPlainObject(state.player) && typeof state.player.nationality === 'string'
        ? state.player.nationality
        : '';
      const isHome = intlReferenced.homeCountryCode === nat;
      const isAway = intlReferenced.awayCountryCode === nat;
      const activeIdMismatch =
        isNonEmptyString(intlTour.activeFixtureId) &&
        intlTour.activeFixtureId !== intlReferenced.id;
      // R8-P1-01: Always derive tournamentId from validated match namespace & ensure parent consistency
      const tournamentId = intlReferenced.tournamentId;
      const tournamentIdConflict =
        isSafeEntityKey(intlTour.tournamentId) && intlTour.tournamentId !== tournamentId;

      // R8-P1-02 + R9-P1-01: Any later-stage match existing while an earlier match is live is an unrecoverable bracket conflict
      const refStageOrder = INTL_STAGE_ROUND_INDEX[intlReferenced.stage];
      const hasLaterStageMatches = Array.isArray(intlTour.matches)
        ? intlTour.matches.some(
            (m) =>
              isValidInternationalKnockoutMatch(m) &&
              INTL_STAGE_ROUND_INDEX[m.stage] > refStageOrder,
          )
        : false;

      // R7-P1-01 + R7-P1-03 + R8-P1-01 + R8-P1-02 + R9-P1-01: Discard unrecoverable/mismatched checkpoints
      if (!(isHome || isAway) || activeIdMismatch || tournamentIdConflict || hasLaterStageMatches) {
        state.activeLiveMatch = null;
        if (hasLaterStageMatches && Array.isArray(intlTour.matches)) {
          // Ensure post-normalization state remains self-consistent on export -> re-import
          const curOrder =
            intlTour.currentStage === 'qf' ||
            intlTour.currentStage === 'sf' ||
            intlTour.currentStage === 'final'
              ? INTL_STAGE_ROUND_INDEX[intlTour.currentStage]
              : null;
          if (curOrder !== null) {
            intlTour.matches = intlTour.matches.filter(
              (m) =>
                isValidInternationalKnockoutMatch(m) &&
                INTL_STAGE_ROUND_INDEX[m.stage] <= curOrder,
            );
          }
        }
      } else {
        // Unambiguous parent stage & ID repair on pendingInternationalTournament ONLY
        // (R12-P1-01: NEVER cross-mutate independent world.internationalTournament snapshot!)
        intlTour.tournamentId = tournamentId;
        intlTour.currentStage = intlReferenced.stage;

        if (!isValidFixtureRecord(live.fixture)) {
          // R2-P1-04: Reconstruct embedded international fixture from validated authoritative pending tournament
          if (isNonEmptyString(intlTour.name)) {
            const oppCode = isHome ? intlReferenced.awayCountryCode : intlReferenced.homeCountryCode;
            live.fixture = {
              id: intlReferenced.id,
              season: state.season,
              week: 52,
              competitionId: tournamentId,
              competitionType: intlTour.type === 'world_cup' ? 'world_cup' : 'continental_cup',
              competitionName: intlTour.name,
              roundName: intlReferenced.roundName || '淘汰赛',
              roundIndex: INTL_STAGE_ROUND_INDEX[intlReferenced.stage] ?? 1,
              matchContext: {
                scope: 'international',
                countryCode: nat,
                tournamentId,
              },
              homeClubId: intlReferenced.homeCountryCode,
              awayClubId: intlReferenced.awayCountryCode,
              opponentName: oppCode,
              isHome,
              isDerby: false,
              isKeyMatch: true,
              keyMatchReason: `${intlTour.name} · ${intlReferenced.roundName || '淘汰赛'}`,
              importance: 5,
              played: false,
            };
          } else {
            state.activeLiveMatch = null;
          }
        } else {
          // R6-P1-03 + R7-P1-03 + R8-P1-01: Reconcile embedded international snapshot against validated authoritative match
          live.fixture.id = intlReferenced.id;
          live.fixture.played = false;
          live.fixture.homeClubId = intlReferenced.homeCountryCode;
          live.fixture.awayClubId = intlReferenced.awayCountryCode;
          live.fixture.isHome = isHome;
          live.fixture.competitionId = tournamentId;
          live.fixture.competitionType =
            intlTour.type === 'world_cup' ? 'world_cup' : 'continental_cup';
          live.fixture.matchContext = {
            scope: 'international',
            countryCode: nat,
            tournamentId,
          };
        }

        // Final invariant guard: every retained reconstructed/reconciled live fixture MUST be structurally valid
        if (state.activeLiveMatch && !isValidFixtureRecord(state.activeLiveMatch.fixture)) {
          state.activeLiveMatch = null;
        }
      }
    }
  } else {
    // If the referenced fixture vanished or is invalid, clear stale live match cleanly
    state.activeLiveMatch = null;
  }
}
