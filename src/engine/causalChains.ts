// ============================================================================
// Pure TypeScript Cross-Season Causal Chains & Echo Ledger Engine
// Zero React/DOM dependencies — candidate detection never mutates GameState
// and never consumes the caller's main SeededRNG stream.
// ============================================================================

import { COUNTRIES_MAP } from '../data/countries';
import type { EventResolutionResult, StoryEventTemplate } from '../data/storyEvents';
import { summarizeCareerMemories } from './careerMemories';
import {
  BODY_PART_META,
  calculateContractEndSeason,
  clamp,
  formatMoney,
  formatSeasonLabel,
  getRegisteredClubId,
  isSummerWindow,
  isTransferWindowOpen,
  isWinterWindow,
  probabilityToQualitativeOdds,
  SQUAD_STATUS_META,
} from './constants';
import {
  calculateReleaseClauseDefault,
  computeNetWage,
  estimateFairWeeklyWage,
  estimatePlayerMarketValue,
  inferExpectedSquadStatus,
} from './contractAndTransfer';
import {
  createUniqueAutoManagerId,
  deriveManagerRelationTag,
} from './relationshipsAndLockerRoom';
import type {
  ActiveStoryEvent,
  BodyPart,
  CareerMatchMemory,
  CausalChainId,
  CausalEchoRecord,
  ClubData,
  ContractTerms,
  CountryData,
  GameState,
  LeagueData,
  ManagerEntity,
  MatchFixture,
  NpcRelationship,
  TacticalStyle,
  TransferOffer,
} from './types';

type CausalMeta = NonNullable<ActiveStoryEvent['causalMeta']>;

const FORMER_CLUB_FX_ARC_ID = '__former_club_fx__';

// ============================================================================
// Constants & Ledger Helpers
// ============================================================================

export const MAX_CAUSAL_EVENTS_PER_SEASON = 2;

const BODY_PART_KEYS: readonly BodyPart[] = [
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

function ensureEchoList(state: GameState): CausalEchoRecord[] {
  if (!Array.isArray(state.causalEchoes)) {
    state.causalEchoes = [];
  }
  return state.causalEchoes;
}

export function hasCausalEcho(state: GameState, echoId: string): boolean {
  const list = state.causalEchoes;
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.some((e) => e.id === echoId);
}

/**
 * Records a causal echo idempotently by `echo.id`.
 * Strictly no-op after retirement (#83).
 */
export function recordCausalEchoOnce(state: GameState, echo: CausalEchoRecord): boolean {
  if (state.player.retired) return false;
  const list = ensureEchoList(state);
  if (list.some((e) => e.id === echo.id)) {
    return false;
  }
  list.push({ ...echo });
  return true;
}

/**
 * Marks an away former-club fixture as consumed by ANY former-club return event
 * (`arc_ot_3_return_boos`, `dyn_ps_return_former_club`, or `causal_former_club_reception`)
 * so the global mutex (#80) is strictly bidirectional.
 * Strictly no-op after retirement (#83).
 */
export function markFormerClubFixtureConsumed(state: GameState, fixtureId: string): void {
  if (state.player.retired || !fixtureId) return;
  if (!state.storyArcs || typeof state.storyArcs !== 'object') {
    state.storyArcs = {};
  }
  const existing = state.storyArcs[FORMER_CLUB_FX_ARC_ID];
  state.storyArcs[FORMER_CLUB_FX_ARC_ID] = {
    arcId: FORMER_CLUB_FX_ARC_ID,
    stage: 1,
    completed: true,
    flags: {
      ...(existing?.flags ?? {}),
      [fixtureId]: true,
    },
    lastTriggeredSeason: state.season,
  };
}

/**
 * Global mutex check (#80): prevents `arc_ot_3_return_boos`, `dyn_ps_return_former_club`,
 * and `causal_former_club_reception` from firing more than once for the same away fixture.
 */
export function hasFormerClubReceptionTriggered(state: GameState, fixtureId: string): boolean {
  if (!fixtureId) return false;
  if (state.storyArcs?.[FORMER_CLUB_FX_ARC_ID]?.flags?.[fixtureId] === true) {
    return true;
  }
  const list = state.causalEchoes;
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.some(
    (e) =>
      e &&
      e.chainId === 'causal_former_club_reception' &&
      e.sourceFixtureId === fixtureId,
  );
}

/**
 * Counts actual causal story-event echoes triggered in the current season
 * (excludes passive end-of-season mentor->manager promotions).
 */
export function countCausalStoryEventsThisSeason(state: GameState): number {
  const list = state.causalEchoes;
  if (!Array.isArray(list) || list.length === 0) return 0;
  return list.filter(
    (e) =>
      e &&
      e.triggeredSeason === state.season &&
      !e.id.startsWith('causal_mentor_becomes_manager:promote:'),
  ).length;
}

const VALID_CAUSAL_CHAIN_ID_SET = new Set<string>([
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
]);

function isOptionalStringField(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isOptionalFiniteNumberField(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * Shared structural validator for `ActiveStoryEvent.causalMeta` (#75/#76/R3-03).
 */
export function isValidCausalMeta(
  raw: unknown,
  expectedChainId?: CausalChainId,
): raw is CausalMeta {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const m = raw as Record<string, unknown>;
  if (typeof m.echoId !== 'string' || m.echoId.trim().length === 0) return false;
  if (typeof m.chainId !== 'string' || !VALID_CAUSAL_CHAIN_ID_SET.has(m.chainId)) return false;
  if (expectedChainId && m.chainId !== expectedChainId) return false;
  if (
    !isOptionalStringField(m.sourceNpcId) ||
    !isOptionalStringField(m.sourceClubId) ||
    !isOptionalStringField(m.sourceFixtureId) ||
    !isOptionalStringField(m.sourceMemoryId)
  ) {
    return false;
  }
  if (m.bodyPart !== undefined && !isValidBodyPart(m.bodyPart)) return false;
  if (!isOptionalFiniteNumberField(m.builtWeek) || !isOptionalFiniteNumberField(m.builtSeason)) {
    return false;
  }
  return true;
}

/**
 * Shared pre-commit guard for all 10 causal templates (#75, #76, #83, R2-06, R3-03).
 * Runs BEFORE any stat/morale/media/offer mutation and fails closed when
 * frozen causalMeta identity is missing or malformed on a pending causal event.
 */
function getCausalResolveGuard(
  state: GameState,
  chainId: CausalChainId,
): { blocked: true; meta?: CausalMeta } | { blocked: false; meta: CausalMeta } {
  if (state.player.retired) {
    return { blocked: true };
  }
  const meta = state.pendingEvent?.id === chainId ? state.pendingEvent.causalMeta : undefined;
  if (!isValidCausalMeta(meta, chainId)) {
    return { blocked: true };
  }
  if (hasCausalEcho(state, meta.echoId)) {
    return { blocked: true, meta };
  }
  if (countCausalStoryEventsThisSeason(state) >= MAX_CAUSAL_EVENTS_PER_SEASON) {
    return { blocked: true, meta };
  }
  return { blocked: false, meta };
}

// ============================================================================
// Pure Candidate Finders (Read-Only, Zero Mutation, Zero Main RNG)
// ============================================================================

function getCountryForClub(club: ClubData, fallbackTaxRate: number): CountryData {
  return (
    COUNTRIES_MAP[club.countryCode] ?? {
      code: club.countryCode,
      name: club.countryCode,
      englishName: club.countryCode,
      confederation: 'UEFA',
      isEU: false,
      taxRate: clamp(fallbackTaxRate, 0, 0.52),
      nationalTeamStrength: 68,
      commercialMarket: 55,
      ballonDorWeight: 0.7,
      firstNames: [],
      lastNames: [],
    }
  );
}

function getClubNameById(state: GameState, clubId: string | null | undefined): string {
  if (typeof clubId !== 'string' || !clubId) return '旧东家';
  const club = state.world.clubs[clubId];
  if (club?.name) return club.name;
  const hist = state.seasonHistory.find((h) => h.clubId === clubId);
  if (hist?.clubName) return hist.clubName;
  return '旧东家';
}

function findCurrentManager(state: GameState): ManagerEntity | null {
  const regClubId = getRegisteredClubId(state.player);
  if (!regClubId) return null;
  return (
    Object.values(state.world.managers).find((m) => m.currentClubId === regClubId) ?? null
  );
}

function getPlayerStartRatio(state: GameState): number {
  const apps = state.player.currentSeasonStats.appearances;
  if (apps <= 0) return state.player.lockerRoom.promiseTracker.actualStartRatio;
  return state.player.currentSeasonStats.starts / Math.max(1, apps);
}

function findUpcomingFixtureAgainstClub(
  state: GameState,
  targetClubId: string,
  maxWeeksAhead: number,
  awayOnly: boolean,
): MatchFixture | null {
  if (!targetClubId) return null;
  const matches = state.fixtures
    .filter((f) => {
      if (f.played) return false;
      if (f.week < state.week || f.week > state.week + maxWeeksAhead) return false;
      if (awayOnly) {
        return !f.isHome && f.homeClubId === targetClubId;
      }
      const oppId = f.isHome ? f.awayClubId : f.homeClubId;
      return oppId === targetClubId;
    })
    .sort((a, b) => a.week - b.week);
  return matches[0] ?? null;
}

function findUpcomingKeyOrDerbyFixture(
  state: GameState,
  maxWeeksAhead = 3,
): MatchFixture | null {
  const matches = state.fixtures
    .filter(
      (f) =>
        !f.played &&
        f.week >= state.week &&
        f.week <= state.week + maxWeeksAhead &&
        (f.isKeyMatch || f.isDerby || f.importance >= 4),
    )
    .sort((a, b) => a.week - b.week);
  return matches[0] ?? null;
}

function isPlayerInSlumpOrVeteran(state: GameState): boolean {
  const regClubId = getRegisteredClubId(state.player);
  if (regClubId === null) return true; // free agent
  if (state.player.age >= 29) return true;
  const apps = state.player.currentSeasonStats.appearances;
  const startRatio = getPlayerStartRatio(state);
  if (apps >= 4 && startRatio < 0.45) return true;
  if (state.player.lockerRoom.promiseTracker.consecutiveWeeksBroken >= 2) return true;
  const status = state.player.contract.squadStatus;
  if ((status === 'impact_sub' || status === 'youth') && apps >= 2 && startRatio < 0.4) {
    return true;
  }
  return false;
}

function getContinentalQual(
  club: ClubData,
  league: LeagueData,
  country: CountryData,
): TransferOffer['continentalQualification'] {
  if (country.confederation === 'CONMEBOL') {
    return club.reputation >= 66 && league.tier === 1 ? 'LIBERTADORES' : 'NONE';
  }
  if (country.confederation === 'AFC') {
    return club.reputation >= 60 && league.tier === 1 ? 'AFC' : 'NONE';
  }
  if (league.tier !== 1) return 'NONE';
  if (league.rules.uclSlots > 0 && club.reputation >= 78) return 'UCL';
  if (league.rules.uelSlots > 0 && club.reputation >= 70) return 'UEL';
  if (league.rules.ueclSlots > 0 && club.reputation >= 64) return 'UECL';
  return 'NONE';
}

function roundOfferWage(amount: number): number {
  if (amount <= 300) return 300;
  if (amount < 2_000) return Math.round(amount / 50) * 50;
  if (amount < 20_000) return Math.round(amount / 100) * 100;
  if (amount < 100_000) return Math.round(amount / 500) * 500;
  return Math.round(amount / 1_000) * 1_000;
}

function roundOfferFee(amount: number): number {
  if (amount <= 0) return 0;
  if (amount < 1_000_000) return Math.round(amount / 50_000) * 50_000;
  if (amount < 10_000_000) return Math.round(amount / 250_000) * 250_000;
  if (amount < 100_000_000) return Math.round(amount / 1_000_000) * 1_000_000;
  return Math.round(amount / 5_000_000) * 5_000_000;
}

function findMentorSummonsCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  mentor: ManagerEntity;
  club: ClubData;
  league: LeagueData;
  country: CountryData;
  isFreeAgent: boolean;
  offerId: string;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  // Hard gate #77: pre-signed Bosman contract strictly blocks mentor summons offers!
  if (state.player.preSignedContract !== null) return null;

  const regClubId = getRegisteredClubId(state.player);
  const isFreeAgent = regClubId === null;

  // Non-free-agent transfer summons only opens inside transfer windows.
  // At discovery (!pinned), leave >= 1 week buffer before window close (W<=8 summer / W<=29 winter)
  // because advanceOneWeek increments state.week to W+1 before the player resolves the event.
  if (!isFreeAgent) {
    if (pinned) {
      if (!isTransferWindowOpen(state.week)) return null;
    } else {
      const hasOpenNextWeek =
        (isSummerWindow(state.week) && state.week <= 8) ||
        (isWinterWindow(state.week) && state.week <= 29);
      if (!hasOpenNextWeek) return null;
    }
  }

  if (!isPlayerInSlumpOrVeteran(state)) {
    return null;
  }

  const mentors = Object.values(state.world.managers)
    .filter(
      (m) =>
        m.workedWithPlayer &&
        m.relationshipTag === '恩师' &&
        Boolean(m.currentClubId) &&
        m.currentClubId !== regClubId &&
        Boolean(state.world.clubs[m.currentClubId!]) &&
        (!pinned?.sourceNpcId || m.id === pinned.sourceNpcId) &&
        (!pinned?.sourceClubId || m.currentClubId === pinned.sourceClubId),
    )
    .sort((a, b) => b.trustInPlayer - a.trustInPlayer || b.seasonsWorkedTogether - a.seasonsWorkedTogether);

  for (const mentor of mentors) {
    const club = state.world.clubs[mentor.currentClubId!];
    if (!club) continue;
    // Respect negotiation cooldowns (#77 / W9C-05)
    if ((state.negotiationCooldowns?.[club.id] ?? 0) > state.week) continue;
    const league = state.world.leagues[club.leagueId];
    if (!league) continue;
    const echoId = `causal_mentor_summons:${mentor.id}:${club.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    const offerId = `off_causal_mentor_${mentor.id}_${club.id}_s${state.season}`;
    if (state.pendingOffers.some((o) => o.id === offerId || o.clubId === club.id)) continue;

    return {
      mentor,
      club,
      league,
      country: getCountryForClub(club, state.player.contract.taxRate),
      isFreeAgent,
      offerId,
      echoId,
    };
  }
  return null;
}

function buildMentorSummonsOffer(
  state: GameState,
  candidate: NonNullable<ReturnType<typeof findMentorSummonsCandidate>>,
): TransferOffer {
  const { mentor, club, league, country, isFreeAgent, offerId } = candidate;
  const player = state.player;
  const fairWage = estimateFairWeeklyWage(player, club, league, country);
  const marketVal = Math.max(player.marketValue || 0, estimatePlayerMarketValue(player, league));
  const expectedStatus = inferExpectedSquadStatus(player, club);
  const taxRate = clamp(country.taxRate, 0, 0.75);
  const years = player.age <= 24 ? 3 : player.age <= 29 ? 3 : 2;
  const offerType: TransferOffer['type'] = isFreeAgent ? 'bosman' : 'transfer';
  const acquisitionRoute: TransferOffer['acquisitionRoute'] = isFreeAgent
    ? 'free_agent'
    : 'negotiated';
  const transferFee = isFreeAgent ? 0 : roundOfferFee(marketVal * 1.02);
  const weeklyWageGross = roundOfferWage(fairWage * (isFreeAgent ? 1.02 : 1.05));
  const startSeason = state.season;
  const clause = calculateReleaseClauseDefault(player, club, league);

  const initialTerms: ContractTerms = {
    clubId: club.id,
    years,
    weeklyWageGross,
    taxRate,
    weeklyWageNet: computeNetWage(weeklyWageGross, taxRate),
    signingBonus: roundOfferFee(weeklyWageGross * (isFreeAgent ? 10 : 6)),
    agentFeePercent: clamp(Math.round(player.agent.commissionPercent), 2, 20),
    squadStatus: expectedStatus,
    releaseClauseType: clause.type,
    releaseClauseAmount: clause.amount,
    goalBonus: roundOfferWage(weeklyWageGross * (player.position === 'GK' || player.position === 'CB' ? 0.08 : 0.11)),
    appearanceFee: roundOfferWage(weeklyWageGross * 0.07),
    trophyBonus: roundOfferFee(weeklyWageGross * (club.budgetTier >= 4 ? 14 : 8)),
    annualWageRisePercent: club.budgetTier >= 4 ? 5 : 3,
    imageRightsPercent: clamp(player.reputation >= 80 ? 60 : player.reputation >= 60 ? 45 : 30, 0, 100),
    extensionOption: 'none',
    startSeason,
    endSeason: calculateContractEndSeason(startSeason, years),
  };

  const expiresWeek = isFreeAgent
    ? Math.max(state.week + 2, Math.min(52, state.week + 4))
    : Math.max(
        state.week + 1,
        Math.min(
          52,
          isSummerWindow(state.week)
            ? 9
            : isWinterWindow(state.week)
              ? 30
              : state.week + 4,
        ),
      );

  return {
    id: offerId,
    type: offerType,
    acquisitionRoute,
    clubId: club.id,
    clubName: club.name,
    leagueName: league.name,
    countryCode: club.countryCode,
    transferFee,
    initialTerms,
    competitors: [],
    tacticalFitScore: clamp(Math.round(74 + mentor.trustInPlayer * 0.2), 60, 96),
    expectedPlayingTimeLabel:
      SQUAD_STATUS_META[expectedStatus].rank >= 4
        ? '恩师承诺核心席位（70%+）'
        : '恩师重点轮换激活（45%~65%）',
    continentalQualification: getContinentalQual(club, league, country),
    clubFinancialHealth: club.budgetTier >= 4 ? '富裕' : club.budgetTier === 3 ? '稳健' : '紧绷',
    expiresWeek,
    summonedByMentorId: mentor.id,
    summonedByMentorName: mentor.name,
    reasonText: isFreeAgent
      ? `昔日恩师 ${mentor.name} 在你低谷之际亲自来电，邀你自由身投奔 ${club.name} 重启生涯。`
      : `昔日恩师 ${mentor.name} 希望将你带往 ${club.name}，在熟悉的战术体系下重拾信心。`,
  };
}

function findDisplacedTeammateCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  npc: NpcRelationship;
  fixture: MatchFixture;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  const regClubId = getRegisteredClubId(state.player);
  if (!regClubId) return null;

  const sorted = [...state.relationships]
    .filter((npc) => !pinned?.sourceNpcId || npc.id === pinned.sourceNpcId)
    .sort((a, b) => {
      const priA = a.type === 'rival_internal' ? 2 : 1;
      const priB = b.type === 'rival_internal' ? 2 : 1;
      return priB - priA || b.intensity - a.intensity;
    });

  for (const npc of sorted) {
    if (typeof npc.formerClubId !== 'string' || !npc.formerClubId || npc.clubId === regClubId) {
      continue;
    }
    const fixture = pinned?.sourceFixtureId
      ? state.fixtures.find(
          (f) =>
            f.id === pinned.sourceFixtureId &&
            !f.played &&
            (f.isHome ? f.awayClubId : f.homeClubId) === npc.clubId,
        ) ?? null
      : findUpcomingFixtureAgainstClub(state, npc.clubId, 3, false);
    if (!fixture) continue;
    const echoId = `causal_displaced_teammate_reunion:${npc.id}:${fixture.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    return { npc, fixture, echoId };
  }
  return null;
}

function isValidBodyPart(part: unknown): part is BodyPart {
  return typeof part === 'string' && (BODY_PART_KEYS as readonly string[]).includes(part);
}

function resolveRealInjuredBodyPart(
  _state: GameState,
  memory: CareerMatchMemory,
): BodyPart | null {
  // #81 (W9C-08): Strictly require match-level bodyPart recorded on the injured_trophy memory.
  // Never attribute an unrelated later/earlier injury from player.medical.bodyPartHistory.
  return isValidBodyPart(memory.bodyPart) ? memory.bodyPart : null;
}

function findInjuredTrophyEchoCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  memory: CareerMatchMemory;
  bodyPart: BodyPart;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  if (getRegisteredClubId(state.player) === null) return null;
  const memories = state.player.careerMemories;
  if (!Array.isArray(memories) || memories.length === 0) return null;

  const eligible = memories
    .filter(
      (m) =>
        m.tag === 'injured_trophy' &&
        m.season < state.season &&
        (!pinned?.sourceMemoryId || m.id === pinned.sourceMemoryId),
    )
    .sort((a, b) => b.importance - a.importance || b.season - a.season);

  for (const memory of eligible) {
    const bodyPart = resolveRealInjuredBodyPart(state, memory);
    // #81: Never fabricate or hardcode a body part when no real match-level evidence exists
    if (!bodyPart) continue;
    const echoId = `causal_injured_trophy_echo:${memory.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    return { memory, bodyPart, echoId };
  }
  return null;
}

function findMentorManagerReunionCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  mentor: NpcRelationship;
  manager: ManagerEntity;
  club: ClubData;
  sourceSeason: number;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  const echoes = state.causalEchoes ?? [];

  for (const npc of state.relationships) {
    if (typeof npc.retiredToManagerId !== 'string' || !npc.retiredToManagerId) continue;
    if (pinned?.sourceNpcId && npc.id !== pinned.sourceNpcId) continue;
    const mgr = state.world.managers[npc.retiredToManagerId];
    if (!mgr || !mgr.currentClubId) continue;
    if (pinned?.sourceClubId && mgr.currentClubId !== pinned.sourceClubId) continue;
    const club = state.world.clubs[mgr.currentClubId];
    if (!club) continue;

    const promoteEcho = echoes.find(
      (e) =>
        e &&
        e.chainId === 'causal_mentor_becomes_manager' &&
        e.id.startsWith('causal_mentor_becomes_manager:promote:') &&
        (e.sourceNpcId === npc.id || e.consequenceManagerId === mgr.id),
    );
    const sourceSeason = promoteEcho?.sourceSeason ?? npc.firstMetSeason ?? state.season;
    if (state.season <= sourceSeason) continue;

    const echoId = `causal_mentor_becomes_manager:reunion:${npc.id}:${club.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    return { mentor: npc, manager: mgr, club, sourceSeason, echoId };
  }
  return null;
}

function findPenaltyRedemptionCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  memory: CareerMatchMemory;
  fixture: MatchFixture;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  if (getRegisteredClubId(state.player) === null) return null;
  const summary = summarizeCareerMemories(state.player.careerMemories);
  if (!summary.hasUnredeemedPenaltyMiss) return null;

  const misses = (state.player.careerMemories ?? [])
    .filter(
      (m) =>
        m.tag === 'penalty_miss' &&
        m.season < state.season &&
        (!pinned?.sourceMemoryId || m.id === pinned.sourceMemoryId),
    )
    .sort((a, b) => b.season - a.season || b.week - a.week);
  const latestMiss = misses[0];
  // #82: must be strictly from a previous season
  if (!latestMiss) return null;

  const fixture = pinned?.sourceFixtureId
    ? state.fixtures.find((f) => f.id === pinned.sourceFixtureId && !f.played) ?? null
    : findUpcomingKeyOrDerbyFixture(state, 3);
  if (!fixture) return null;

  const echoId = `causal_penalty_redemption_arc:${latestMiss.id}`;
  if (pinned?.echoId && echoId !== pinned.echoId) return null;
  if (hasCausalEcho(state, echoId)) return null;
  return { memory: latestMiss, fixture, echoId };
}

function findFormerClubReceptionCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  formerClubId: string;
  formerClubName: string;
  stadiumName: string;
  fixture: MatchFixture;
  branch: 'boos' | 'ovation';
  echoId: string;
} | null {
  if (state.player.retired) return null;
  const regClubId = getRegisteredClubId(state.player);
  if (regClubId === null) return null;

  const formerIds = new Set<string>();
  for (const id of state.player.formerClubIds ?? []) {
    if (id && id !== regClubId) formerIds.add(id);
  }
  for (const row of state.seasonHistory ?? []) {
    if (row.clubId && row.clubId !== regClubId) formerIds.add(row.clubId);
  }
  if (formerIds.size === 0) return null;

  for (const formerClubId of formerIds) {
    if (pinned?.sourceClubId && formerClubId !== pinned.sourceClubId) continue;
    // #24: strictly requires real unplayed away fixture at former club stadium
    const fixture = pinned?.sourceFixtureId
      ? state.fixtures.find(
          (f) =>
            f.id === pinned.sourceFixtureId &&
            !f.played &&
            !f.isHome &&
            f.homeClubId === formerClubId,
        ) ?? null
      : findUpcomingFixtureAgainstClub(state, formerClubId, 2, true);
    if (!fixture) continue;
    // #80: global mutex with storyEvents.ts (`arc_ot_3_return_boos` & `dyn_ps_return_former_club`)
    if (hasFormerClubReceptionTriggered(state, fixture.id)) continue;

    const echoId = `causal_former_club_reception:${fixture.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;

    const formerClubName = getClubNameById(state, formerClubId);
    const stadiumName =
      state.world.clubs[formerClubId]?.stadiumName ?? `${formerClubName}主场`;

    const isOathbreaker = state.player.imprints.some(
      (i) => i.id === 'oathbreaker' && (!i.clubId || i.clubId === formerClubId),
    );
    const branch: 'boos' | 'ovation' = isOathbreaker ? 'boos' : 'ovation';

    return {
      formerClubId,
      formerClubName,
      stadiumName,
      fixture,
      branch,
      echoId,
    };
  }
  return null;
}

function findAcademyLetterCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  firstClubId: string;
  firstClubName: string;
  firstSeason: number;
  yearsSince: number;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  const history = [...(state.seasonHistory ?? [])].sort((a, b) => a.season - b.season);
  const firstSeason =
    history.length > 0 ? history[0].season : state.player.birthSeason + 16;
  const yearsSince = state.season - firstSeason;
  // #79: at least 4 seasons after entering the first club
  if (yearsSince < 4) return null;

  const hasAchievement =
    state.trophies.length >= 1 || state.player.nationalTeamCaps >= 1;
  if (!hasAchievement) return null;

  const firstClubId =
    history[0]?.clubId ??
    state.player.formerClubIds?.[0] ??
    getRegisteredClubId(state.player) ??
    state.player.clubId;
  if (!firstClubId) return null;
  if (pinned?.sourceClubId && firstClubId !== pinned.sourceClubId) return null;

  const echoId = `causal_academy_letter:${firstClubId}`;
  if (pinned?.echoId && echoId !== pinned.echoId) return null;
  if (hasCausalEcho(state, echoId)) return null;

  return {
    firstClubId,
    firstClubName: history[0]?.clubName || getClubNameById(state, firstClubId),
    firstSeason,
    yearsSince,
    echoId,
  };
}

function findNationalHeroReturnCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  memory: CareerMatchMemory;
  clubName: string;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  const regClubId = getRegisteredClubId(state.player);
  // #82: must be actively registered at a club (not free agent)
  if (regClubId === null) return null;

  // #82: must not be currently inside an active international tournament
  if (state.pendingInternationalTournament) return null;
  const liveComp = state.activeLiveMatch?.fixture.competitionType;
  if (liveComp === 'world_cup' || liveComp === 'continental_cup') return null;
  const intl = state.world.internationalTournament;
  const currentSeasonTournamentInProgress = Boolean(
    intl &&
      (intl.year === state.season || intl.year === state.season + 1) &&
      intl.completed !== true &&
      intl.currentStage !== 'completed',
  );

  const glories = (state.player.careerMemories ?? [])
    .filter(
      (m) =>
        m.tag === 'international_glory' &&
        (!pinned?.sourceMemoryId || m.id === pinned.sourceMemoryId) &&
        !(m.season === state.season && currentSeasonTournamentInProgress),
    )
    .sort((a, b) => b.importance - a.importance || b.season - a.season);
  for (const memory of glories) {
    const echoId = `causal_national_hero_return:${memory.id}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    return {
      memory,
      clubName: getClubNameById(state, regClubId),
      echoId,
    };
  }
  return null;
}

function findRedCardMaturityCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  memory: CareerMatchMemory;
  fixture: MatchFixture;
  echoId: string;
} | null {
  if (state.player.retired) return null;
  if (getRegisteredClubId(state.player) === null) return null;
  const reds = (state.player.careerMemories ?? [])
    .filter(
      (m) =>
        m.tag === 'red_card_heartbreak' &&
        m.season < state.season &&
        (!pinned?.sourceMemoryId || m.id === pinned.sourceMemoryId),
    )
    .sort((a, b) => b.season - a.season || b.week - a.week);
  const latestRed = reds[0];
  if (!latestRed) return null;

  const fixture = pinned?.sourceFixtureId
    ? state.fixtures.find((f) => f.id === pinned.sourceFixtureId && !f.played) ?? null
    : findUpcomingKeyOrDerbyFixture(state, 3);
  if (!fixture) return null;

  const echoId = `causal_red_card_maturity:${latestRed.id}`;
  if (pinned?.echoId && echoId !== pinned.echoId) return null;
  return hasCausalEcho(state, echoId) ? null : { memory: latestRed, fixture, echoId };
}

function findDecadeRivalRespectCandidate(
  state: GameState,
  pinned?: CausalMeta,
): {
  npc: NpcRelationship;
  span: number;
  firstMetSeason: number;
  tier: 'decade' | 'multi';
  echoId: string;
} | null {
  if (state.player.retired) return null;
  if (getRegisteredClubId(state.player) === null) return null;

  const rivals = state.relationships
    .filter(
      (r) =>
        r.type === 'rival_league' &&
        r.headToHeadMatches >= 4 &&
        (!pinned?.sourceNpcId || r.id === pinned.sourceNpcId),
    )
    .sort((a, b) => b.headToHeadMatches - a.headToHeadMatches);

  for (const npc of rivals) {
    const firstMetSeason =
      typeof npc.firstMetSeason === 'number' && Number.isFinite(npc.firstMetSeason)
        ? npc.firstMetSeason
        : state.season;
    const span = state.season - firstMetSeason;
    // #79: truthful minimum 3-season acquaintance span
    if (span < 3) continue;

    const tier: 'decade' | 'multi' = span >= 10 ? 'decade' : 'multi';
    const echoId = `causal_decade_rival_respect:${npc.id}:${tier}`;
    if (pinned?.echoId && echoId !== pinned.echoId) continue;
    if (hasCausalEcho(state, echoId)) continue;
    if (tier === 'multi' && hasCausalEcho(state, `causal_decade_rival_respect:${npc.id}:decade`)) {
      continue;
    }

    return { npc, span, firstMetSeason, tier, echoId };
  }
  return null;
}

// ============================================================================
// Safe Attribute Mutation Helpers
// ============================================================================

function adjustMental(
  state: GameState,
  key: keyof GameState['player']['mental'],
  delta: number,
  log: string[],
  label: string,
): void {
  if (delta === 0) return;
  state.player.mental[key] = clamp(state.player.mental[key] + delta, 1, 99);
  log.push(`${label} ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustMorale(state: GameState, delta: number, log: string[]): void {
  if (delta === 0) return;
  state.player.morale = clamp(state.player.morale + delta, 0, 100);
  log.push(`士气 ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustSharpness(state: GameState, delta: number, log: string[]): void {
  if (delta === 0) return;
  state.player.medical.sharpness = clamp(state.player.medical.sharpness + delta, 0, 100);
  log.push(`竞技状态 ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustConditionSafe(state: GameState, delta: number, log: string[]): void {
  if (delta <= 0) return;
  state.player.medical.condition = clamp(state.player.medical.condition + delta, 0, 100);
  log.push(`体能恢复 +${delta}`);
}

function adjustFans(state: GameState, delta: number, log: string[]): void {
  if (delta === 0) return;
  state.player.lockerRoom.fanApproval = clamp(state.player.lockerRoom.fanApproval + delta, 0, 100);
  log.push(`球迷好感 ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustMedia(state: GameState, delta: number, log: string[]): void {
  if (delta === 0) return;
  state.player.lockerRoom.mediaReputation = clamp(
    state.player.lockerRoom.mediaReputation + delta,
    0,
    100,
  );
  log.push(`媒体口碑 ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustSupport(state: GameState, delta: number, log: string[]): void {
  if (delta === 0) return;
  state.player.lockerRoom.dressingRoomSupport = clamp(
    state.player.lockerRoom.dressingRoomSupport + delta,
    0,
    100,
  );
  log.push(`更衣室支持 ${delta > 0 ? `+${delta}` : delta}`);
}

function adjustManagerTrust(state: GameState, delta: number, log: string[]): void {
  const mgr = findCurrentManager(state);
  if (!mgr || delta === 0) return;
  mgr.trustInPlayer = clamp(mgr.trustInPlayer + delta, 0, 100);
  mgr.relationshipTag = deriveManagerRelationTag(mgr.trustInPlayer, mgr.seasonsWorkedTogether);
  log.push(`主帅信任 ${delta > 0 ? `+${delta}` : delta}`);
}

function deterministicStyleFromMentor(mentor: NpcRelationship): TacticalStyle {
  const styles: TacticalStyle[] = [
    'balanced',
    'gegenpress',
    'tiki_taka',
    'counter_attack',
    'wing_play',
    'catenaccio',
  ];
  let hash = 0;
  for (let i = 0; i < mentor.id.length; i++) {
    hash = (hash * 31 + mentor.id.charCodeAt(i)) >>> 0;
  }
  return styles[hash % styles.length];
}

function formationForStyle(style: TacticalStyle): string {
  switch (style) {
    case 'gegenpress':
      return '4-2-3-1';
    case 'tiki_taka':
      return '4-3-3';
    case 'counter_attack':
      return '4-4-2';
    case 'wing_play':
      return '4-3-3';
    case 'catenaccio':
      return '5-3-2';
    default:
      return '4-2-3-1';
  }
}

// ============================================================================
// End-of-Season Mentor -> Real Manager Promotion (#10, #78, #83)
// ============================================================================

/**
 * Promotes eligible retiring veteran mentors (age >= 36, affinity >= 35,
 * no existing `retiredToManagerId`) into real free-agent `ManagerEntity`
 * entries inside `state.world.managers`.
 * - Strictly 100% no-op if `state.player.retired` (#83).
 * - Uses `createUniqueAutoManagerId` to prevent overwriting historical managers (#10).
 * - Initial `currentClubId: null` so no club ever has two active managers (#78).
 * - 1:1 mapping per source NPC ID with idempotent echo recording.
 */
export function promoteRetiringMentorsToManagers(state: GameState): CausalEchoRecord[] {
  if (state.player.retired) return [];
  const created: CausalEchoRecord[] = [];
  const regClubId = getRegisteredClubId(state.player);

  for (const npc of state.relationships) {
    if (npc.type !== 'mentor') continue;
    if (npc.age < 36 || npc.affinity < 35) continue;
    if (npc.retiredToManagerId) continue;

    const echoId = `causal_mentor_becomes_manager:promote:${npc.id}`;
    if (hasCausalEcho(state, echoId)) continue;

    const seedClubId = npc.clubId || regClubId || state.player.clubId || 'free';
    const newManagerId = createUniqueAutoManagerId(
      seedClubId,
      state.season,
      state.world.managers,
    );
    const style = deterministicStyleFromMentor(npc);
    const trust = clamp(Math.round(62 + npc.affinity * 0.32), 45, 96);

    const newManager: ManagerEntity = {
      id: newManagerId,
      name: npc.name,
      nationality: npc.nationality,
      age: npc.age,
      reputation: clamp(Math.round(npc.ovr * 0.85), 45, 86),
      tacticalStyle: style,
      preferredFormation: formationForStyle(style),
      youthTrust: clamp(Math.round(58 + npc.affinity * 0.3), 45, 92),
      strictness: 58,
      currentClubId: null,
      trustInPlayer: trust,
      seasonsWorkedTogether: 0,
      relationshipTag: deriveManagerRelationTag(trust, 0),
      formerClubIds: npc.clubId ? [npc.clubId] : [],
      workedWithPlayer: true,
    };

    state.world.managers[newManagerId] = newManager;
    npc.retiredToManagerId = newManagerId;

    const echo: CausalEchoRecord = {
      id: echoId,
      chainId: 'causal_mentor_becomes_manager',
      title: `昔日导师 ${npc.name} 考取教练证转型主帅`,
      originSummary: `老将导师 ${npc.name}（${npc.age} 岁）在球员时代与你结下深厚师徒情谊。`,
      echoSummary: `${npc.name} 正式退役并进入教练自由市场，未来可能接手职业球队与你在场边重逢。`,
      sourceSeason: state.season,
      triggeredSeason: state.season,
      triggeredWeek: state.week,
      sourceNpcId: npc.id,
      sourceNpcName: npc.name,
      sourceClubId: npc.clubId || undefined,
      consequenceManagerId: newManagerId,
    };

    if (recordCausalEchoOnce(state, echo)) {
      created.push(echo);
    }
  }

  return created;
}

// ============================================================================
// 10 Cross-Season Causal Event Templates (All priority 'A', zero 'S' #76)
// ============================================================================

export const CAUSAL_EVENT_TEMPLATES: StoryEventTemplate[] = [
  // 1. causal_mentor_summons
  {
    id: 'causal_mentor_summons',
    priority: 'A',
    category: 'manager',
    weight: 88,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findMentorSummonsCandidate(s) !== null,
    build: (s) => {
      const cand = findMentorSummonsCandidate(s)!;
      const feeText = cand.isFreeAgent ? '免签自由身邀请' : '正式转会谈判报价';
      return {
        id: 'causal_mentor_summons',
        priority: 'A',
        category: 'manager',
        title: `恩师来电：${cand.mentor.name} 邀你驰援 ${cand.club.name}`,
        speakerName: cand.mentor.name,
        speakerRole: `${cand.club.name} 主教练`,
        body: `深夜手机响起，是曾与你并肩作战的恩师 ${cand.mentor.name}。“我知道你最近处境不算顺心，”他在电话那头声音沉稳，“${cand.club.name} 需要像你这样懂我体系的人。如果愿意，我可以让俱乐部立刻递上一份${feeText}。”`,
        choices: [
          {
            id: 'accept_summons',
            label: '接受恩师联络，接收正式报价',
            description: `不直接强制转会，将一份合法的 ${cand.club.name} 报价加入待处理报价箱。`,
            effectHint: `待处理报价 +1（${cand.isFreeAgent ? '自由身免签' : '转会报价'}）｜士气 +6`,
          },
          {
            id: 'politely_decline',
            label: '感谢知遇之恩，婉拒邀约继续当前道路',
            description: '铭记这份师徒情谊，把精力留在眼前的训练与机会上。',
            effectHint: '士气 +3｜忠诚与心态保持稳健',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_mentor_summons',
          sourceNpcId: cand.mentor.id,
          sourceClubId: cand.club.id,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_mentor_summons');
      if (guard.blocked) {
        return { summary: '该恩师邀约已归档，不再重复处理。', succeeded: false, statChanges: [] };
      }
      const cand = findMentorSummonsCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return {
          summary: '通话过后，双方各自尊重彼此当下的合同与转会窗口安排。',
          succeeded: false,
          statChanges: log,
        };
      }

      if (choiceId === 'accept_summons') {
        // Double-check hard gates #77 & #83 before appending offer
        const windowLegal = cand.isFreeAgent || isTransferWindowOpen(s.week);
        const cooldownClear = (s.negotiationCooldowns?.[cand.club.id] ?? 0) <= s.week;
        if (s.player.retired || s.player.preSignedContract !== null || !windowLegal || !cooldownClear) {
          return {
            summary: '受限于当前转会窗口、冷静期或预签合同规则，这笔邀约未能落地为正式报价。',
            succeeded: false,
            statChanges: log,
          };
        }
        const alreadyHasOffer = s.pendingOffers.some((o) => o.id === cand.offerId || o.clubId === cand.club.id);
        if (alreadyHasOffer) {
          return {
            summary: `你与 ${cand.club.name} 的正式报价已在处理中。`,
            succeeded: false,
            statChanges: log,
          };
        }
        const offer = buildMentorSummonsOffer(s, cand);
        s.pendingOffers.push(offer);
        log.push(`收到报价：${cand.club.name}（${cand.isFreeAgent ? '免签' : `转会费 ${formatMoney(offer.transferFee)}`}）`);
        adjustMorale(s, 6, log);
        recordCausalEchoOnce(s, {
          id: cand.echoId,
          chainId: 'causal_mentor_summons',
          title: `恩师 ${cand.mentor.name} 召唤至 ${cand.club.name}`,
          originSummary: `曾受 ${cand.mentor.name} 赏识共事（信任度 ${cand.mentor.trustInPlayer}）。`,
          echoSummary: `在你处于低谷或老将阶段时，恩师主动递出 ${cand.club.name} 的合法报价。`,
          choiceLabel: '接受联络并接收报价',
          sourceSeason: Math.max(2000, s.season - Math.max(1, cand.mentor.seasonsWorkedTogether)),
          triggeredSeason: s.season,
          triggeredWeek: s.week,
          sourceClubId: cand.club.id,
          consequenceManagerId: cand.mentor.id,
          consequenceOfferId: cand.offerId,
        });
        return {
          summary: `你点头答应让经纪人对接 ${cand.club.name} 的正式报价。你可以前往合同与报价页审慎决定，或开启多轮谈判。`,
          succeeded: true,
          statChanges: log,
          news: {
            voice: 'tabloid',
            headline: `师徒再聚首？恩师 ${cand.mentor.name} 亲自致电邀请 ${s.player.name}`,
            body: `据可靠消息，${cand.club.name} 主帅 ${cand.mentor.name} 已与昔日爱将 ${s.player.name} 取得联系，一份正式${cand.isFreeAgent ? '免签' : '转会'}报价已经送抵经纪人桌面。`,
            tags: ['因果链', '恩师', '转会'],
            isImportant: true,
          },
        };
      }

      adjustMorale(s, 3, log);
      if (!cand.isFreeAgent) {
        adjustMental(s, 'loyalty', 2, log, '忠诚');
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_mentor_summons',
        title: `婉拒恩师 ${cand.mentor.name} 的 ${cand.club.name} 邀约`,
        originSummary: `曾受 ${cand.mentor.name} 赏识共事。`,
        echoSummary: `你礼貌婉拒了恩师的邀约，决定先用当下的表现说话。`,
        choiceLabel: '婉拒邀约',
        sourceSeason: Math.max(2000, s.season - Math.max(1, cand.mentor.seasonsWorkedTogether)),
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceClubId: cand.club.id,
        consequenceManagerId: cand.mentor.id,
      });
      return {
        summary: `你真诚感谢了 ${cand.mentor.name} 的信任，约定未来有机会再携手并肩。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 2. causal_displaced_teammate_reunion
  {
    id: 'causal_displaced_teammate_reunion',
    priority: 'A',
    category: 'rival',
    weight: 76,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findDisplacedTeammateCandidate(s) !== null,
    build: (s) => {
      const cand = findDisplacedTeammateCandidate(s)!;
      const oldClubName = getClubNameById(s, cand.npc.formerClubId);
      const newClubName = cand.npc.clubName || getClubNameById(s, cand.npc.clubId);
      return {
        id: 'causal_displaced_teammate_reunion',
        priority: 'A',
        category: 'rival',
        title: `故人异队重逢：第 ${cand.fixture.week} 周直面 ${cand.npc.name}`,
        speakerName: cand.npc.name,
        speakerRole: `${newClubName} 球员`,
        body: `赛程表把你推向了熟悉的背影——昔日在 ${oldClubName} 与你同室操戈的 ${cand.npc.name}，如今已身披 ${newClubName} 战袍。第 ${cand.fixture.week} 周的 ${cand.fixture.competitionName}，你们将在球场两端各为其主。`,
        choices: [
          {
            id: 'respect_duel',
            label: '赛前发去问候，约定堂堂正正一战',
            description: '把昔日竞争化作互相尊重的顶级对决。',
            effectHint: '镇静与竞技状态小幅提升｜关系改善',
          },
          {
            id: 'quiet_focus',
            label: '保持沉默专注备战，用场上表现作答',
            description: '不叙旧情，把全部锐气留在开哨那一刻。',
            effectHint: '决心 +2｜士气 +4',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_displaced_teammate_reunion',
          sourceNpcId: cand.npc.id,
          sourceClubId: cand.npc.clubId,
          sourceFixtureId: cand.fixture.id,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_displaced_teammate_reunion');
      if (guard.blocked) {
        return { summary: '你平静迎接着即将到来的联赛对决。', succeeded: false, statChanges: [] };
      }
      const cand = findDisplacedTeammateCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你平静迎接着即将到来的联赛对决。', succeeded: false, statChanges: log };
      }
      const oldClubName = getClubNameById(s, cand.npc.formerClubId);
      if (choiceId === 'respect_duel') {
        adjustMental(s, 'composure', 1, log, '镇静');
        adjustSharpness(s, 4, log);
        cand.npc.affinity = clamp(cand.npc.affinity + 8, -100, 100);
        log.push(`与 ${cand.npc.name} 关系 +8`);
      } else {
        adjustMental(s, 'determination', 2, log, '决心');
        adjustMorale(s, 4, log);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_displaced_teammate_reunion',
        title: `昔日竞争者 ${cand.npc.name} 异队重逢`,
        originSummary: `曾在 ${oldClubName} 与 ${cand.npc.name} 并肩竞争。`,
        echoSummary: `第 ${cand.fixture.week} 周在 ${cand.fixture.competitionName} 各为其主再度交锋。`,
        choiceLabel: choiceId === 'respect_duel' ? '赛前问候堂堂正正一战' : '沉默专注备战',
        sourceSeason: cand.npc.firstMetSeason ?? Math.max(2000, s.season - 1),
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceNpcId: cand.npc.id,
        sourceNpcName: cand.npc.name,
        sourceClubId: cand.npc.clubId,
        sourceFixtureId: cand.fixture.id,
      });
      return {
        summary: `你为第 ${cand.fixture.week} 周对阵 ${cand.npc.name} 的重逢之战做好了心理准备。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 3. causal_injured_trophy_echo (#81: strictly no secondary injury, ACWR hit, perm loss, or dup trophy)
  {
    id: 'causal_injured_trophy_echo',
    priority: 'A',
    category: 'medical',
    weight: 72,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findInjuredTrophyEchoCandidate(s) !== null,
    build: (s) => {
      const cand = findInjuredTrophyEchoCandidate(s)!;
      const partLabel = BODY_PART_META[cand.bodyPart].label;
      return {
        id: 'causal_injured_trophy_echo',
        priority: 'A',
        category: 'medical',
        title: `旧患回声：${partLabel}记得那座奖杯的重量`,
        speakerName: '队医主管',
        speakerRole: '运动医学组',
        body: `赛程逐渐密集，队医在复盘档案时指着 ${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 力战 ${cand.memory.opponentName}（${cand.memory.scoreline}）的旧记录轻声提醒：“那晚你顶着${partLabel}不适硬扛下来捧杯。今天身体一切正常，但我们该提前做好赛后拉伸和节奏提醒，别让荣耀的印记变成日后隐患。”`,
        choices: [
          {
            id: 'heed_recovery',
            label: '采纳体能恢复建议，加强赛后冷敷与理疗',
            description: '用科学恢复保护职业寿命，不给旧患可乘之机。',
            effectHint: '职业素养 +2｜体能温和恢复 +4（无伤病副作用）',
          },
          {
            id: 'embrace_grit',
            label: '将那夜的铁血意志化作当下心态提醒',
            description: '既敬畏身体边界，也不忘自己曾经跨过的难关。',
            effectHint: '决心 +2｜士气 +4（无负荷或伤病副作用）',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_injured_trophy_echo',
          sourceMemoryId: cand.memory.id,
          bodyPart: cand.bodyPart,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_injured_trophy_echo');
      if (guard.blocked) {
        return { summary: '你收下了队医的日常恢复提醒。', succeeded: false, statChanges: [] };
      }
      const cand = findInjuredTrophyEchoCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你收下了队医的日常恢复提醒。', succeeded: false, statChanges: log };
      }
      const partLabel = BODY_PART_META[cand.bodyPart].label;
      // #81: Zero secondary injury, zero ACWR load mutation, zero permanent attr loss, zero duplicate trophy
      if (choiceId === 'heed_recovery') {
        adjustMental(s, 'professionalism', 2, log, '职业素养');
        adjustConditionSafe(s, 4, log);
      } else {
        adjustMental(s, 'determination', 2, log, '决心');
        adjustMorale(s, 4, log);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_injured_trophy_echo',
        title: `带伤捧杯旧患回声（${partLabel}）`,
        originSummary: `${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）带伤捧杯。`,
        echoSummary: `队医依据真实伤病记录针对「${partLabel}」给出保护与恢复提醒。`,
        choiceLabel: choiceId === 'heed_recovery' ? '采纳体能恢复建议' : '铭记铁血心态提醒',
        sourceSeason: cand.memory.season,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceMemoryId: cand.memory.id,
        bodyPart: cand.bodyPart,
      });
      return {
        summary: `你把${partLabel}的保养提醒记在心上——那座奖杯依旧闪亮，而更科学的恢复会陪你走得更远。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 4. causal_mentor_becomes_manager (reunion event after end-of-season promotion)
  {
    id: 'causal_mentor_becomes_manager',
    priority: 'A',
    category: 'manager',
    weight: 82,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findMentorManagerReunionCandidate(s) !== null,
    build: (s) => {
      const cand = findMentorManagerReunionCandidate(s)!;
      const isSameClub = cand.club.id === getRegisteredClubId(s.player);
      return {
        id: 'causal_mentor_becomes_manager',
        priority: 'A',
        category: 'manager',
        title: isSameClub
          ? `师徒再逢：老队友 ${cand.mentor.name} 出任球队主帅！`
          : `教练席故人：${cand.mentor.name} 执掌 ${cand.club.name}`,
        speakerName: cand.mentor.name,
        speakerRole: `${cand.club.name} 主教练`,
        body: isSameClub
          ? `昔日在更衣室指点你走位与跑动的老将导师 ${cand.mentor.name}，如今西装革履站在了战术板前。“以前我教你怎么做个好球员，”他笑着拍拍你的肩膀，“现在轮到我们一起带领 ${cand.club.name} 去赢下更大的舞台了。”`
          : `新闻头条跳出一张熟悉的面孔——当年带过你的老将导师 ${cand.mentor.name} 正式执掌 ${cand.club.name}。他发来一条简短讯息：“下次碰面可不会手下留情，让我看看你这些年长进了多少。”`,
        choices: [
          {
            id: 'warm_salute',
            label: isSameClub ? '全力拥护恩师战术，做更衣室定海神针' : '送上诚挚祝福，期待绿茵重逢',
            description: '延续这段跨越球员与教练时代的师徒情谊。',
            effectHint: isSameClub ? '主帅信任 +6｜士气 +6｜领导力 +1' : '士气 +5｜媒体口碑 +4',
          },
          {
            id: 'prove_growth',
            label: '约定用下一场顶级表现向他交卷',
            description: '把温情藏进心里，用竞技水准致敬引路人。',
            effectHint: '竞技状态 +5｜决心 +2',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_mentor_becomes_manager',
          sourceNpcId: cand.mentor.id,
          sourceClubId: cand.club.id,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_mentor_becomes_manager');
      if (guard.blocked) {
        return { summary: '你微笑着记下了老队友在教练席的新起点。', succeeded: false, statChanges: [] };
      }
      const cand = findMentorManagerReunionCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你微笑着记下了老队友在教练席的新起点。', succeeded: false, statChanges: log };
      }
      const isSameClub = cand.club.id === getRegisteredClubId(s.player);
      if (choiceId === 'warm_salute') {
        if (isSameClub) {
          adjustManagerTrust(s, 6, log);
          adjustMorale(s, 6, log);
          adjustMental(s, 'leadership', 1, log, '领导力');
        } else {
          adjustMorale(s, 5, log);
          adjustMedia(s, 4, log);
        }
      } else {
        adjustSharpness(s, 5, log);
        adjustMental(s, 'determination', 2, log, '决心');
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_mentor_becomes_manager',
        title: `与转型主帅的昔日导师 ${cand.mentor.name} 重逢`,
        originSummary: `${formatSeasonLabel(cand.sourceSeason)} 赛季 ${cand.mentor.name} 退役转型进入教练席。`,
        echoSummary: `他如今执掌 ${cand.club.name}，昔日师徒在职业足坛以全新身份重逢。`,
        choiceLabel: choiceId === 'warm_salute' ? '送上祝福与支持' : '约定以表现交卷',
        sourceSeason: cand.sourceSeason,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceNpcId: cand.mentor.id,
        sourceNpcName: cand.mentor.name,
        sourceClubId: cand.club.id,
        consequenceManagerId: cand.manager.id,
      });
      return {
        summary: `你向 ${cand.mentor.name} 送出了属于弟子最真诚的致意，绿茵世界因这段传承变得格外鲜活。`,
        succeeded: true,
        statChanges: log,
        news: {
          voice: 'official',
          headline: `佳话再续！${s.player.name} 与昔日导师、现 ${cand.club.name} 主帅 ${cand.mentor.name} 隔空互动`,
          body: `从并肩作战的老将与新星，到如今各守岗位的球星与主帅，${cand.mentor.name} 与 ${s.player.name} 的这段师徒羁绊成为足坛温情佳话。`,
          tags: ['因果链', '传承', '主帅'],
        },
      };
    },
  },

  // 5. causal_penalty_redemption_arc
  {
    id: 'causal_penalty_redemption_arc',
    priority: 'A',
    category: 'personal',
    weight: 78,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findPenaltyRedemptionCandidate(s) !== null,
    build: (s) => {
      const cand = findPenaltyRedemptionCandidate(s)!;
      return {
        id: 'causal_penalty_redemption_arc',
        priority: 'A',
        category: 'personal',
        title: `十二码心魔：第 ${cand.fixture.week} 周关键战前夜`,
        speakerName: s.player.name,
        speakerRole: '训练场黄昏',
        body: `加练点球时，皮球擦着立柱飞出的瞬间，记忆突然闪回到 ${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）的那次罚失。第 ${cand.fixture.week} 周的 ${cand.fixture.competitionName} 即将打响，如果再次站在十二码前，你准备好了吗？`,
        choices: [
          {
            id: 'extra_penalties',
            label: '留下来反复加练常规助跑与冷静呼吸',
            description: '用肌肉记忆驱散迟疑，把心跳压回最稳的节奏。',
            oddsLabel: probabilityToQualitativeOdds(0.72),
            effectHint: '镇静 +2｜竞技状态 +5',
          },
          {
            id: 'face_scar',
            label: '坦然接受失手往事，专注当下每一次处理球',
            description: '真正的强心脏，是敢于带着伤痕继续向前。',
            effectHint: '决心 +2｜士气 +4',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_penalty_redemption_arc',
          sourceMemoryId: cand.memory.id,
          sourceFixtureId: cand.fixture.id,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_penalty_redemption_arc');
      if (guard.blocked) {
        return { summary: '你收起球鞋，平静迎接接下来的关键战。', succeeded: false, statChanges: [] };
      }
      const cand = findPenaltyRedemptionCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你收起球鞋，平静迎接接下来的关键战。', succeeded: false, statChanges: log };
      }
      if (choiceId === 'extra_penalties') {
        adjustMental(s, 'composure', 2, log, '镇静');
        adjustSharpness(s, 5, log);
      } else {
        adjustMental(s, 'determination', 2, log, '决心');
        adjustMorale(s, 4, log);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_penalty_redemption_arc',
        title: '失点心魔与关键战救赎呼应',
        originSummary: `${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）罚失点球。`,
        echoSummary: `在第 ${cand.fixture.week} 周关键战前重新面对十二码心结，完成心态打磨。`,
        choiceLabel: choiceId === 'extra_penalties' ? '加练助跑与呼吸' : '坦然接受往事',
        sourceSeason: cand.memory.season,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceMemoryId: cand.memory.id,
        sourceFixtureId: cand.fixture.id,
      });
      return {
        summary: '夕阳拉长了影子，你深吸一口气把球稳稳推进死角——下一次站上点球点，你不会再退缩。',
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 6. causal_former_club_reception (#24/#80: strict branch split & global mutex)
  {
    id: 'causal_former_club_reception',
    priority: 'A',
    category: 'rival',
    weight: 90,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findFormerClubReceptionCandidate(s) !== null,
    build: (s) => {
      const cand = findFormerClubReceptionCandidate(s)!;
      const causalMeta: CausalMeta = {
        echoId: cand.echoId,
        chainId: 'causal_former_club_reception',
        sourceClubId: cand.formerClubId,
        sourceFixtureId: cand.fixture.id,
        builtWeek: s.week,
        builtSeason: s.season,
      };
      if (cand.branch === 'boos') {
        return {
          id: 'causal_former_club_reception',
          priority: 'A',
          category: 'rival',
          title: `重返 ${cand.formerClubName}：死忠看台漫天嘘声`,
          speakerName: '看台声浪',
          speakerRole: `${cand.stadiumName} 客队通道`,
          body: `第 ${cand.fixture.week} 周客战 ${cand.formerClubName}，踏入 ${cand.stadiumName} 的一瞬间，昔日曾为你高唱的名字如今只剩刺耳的嘘声与抗议横幅。背负着当年离队的旧怨，你需要在这座最熟悉的球场保持冷静。`,
          choices: [
            {
              id: 'ice_composure',
              label: '屏蔽漫天嘘声，用冷峻表现回应质疑',
              description: '把每一声嘘声都当作脚下的燃料。',
              effectHint: '镇静 +2｜竞技状态 +6｜士气 +2',
            },
            {
              id: 'no_celebration_vow',
              label: '赛前表态尊重旧主历史，不刻意挑衅看台',
              description: '用职业体面降温场外火药味。',
              effectHint: '媒体口碑 +6｜声望稳健提升',
            },
          ],
          causalMeta,
        };
      }

      return {
        id: 'causal_former_club_reception',
        priority: 'A',
        category: 'personal',
        title: `荣归故地：${cand.stadiumName} 全场起立致敬`,
        speakerName: '球场广播',
        speakerRole: `${cand.stadiumName} 客战前夕`,
        body: `第 ${cand.fixture.week} 周重返 ${cand.formerClubName}，当大屏幕打出你昔日身披这件球衣奋战的画面，${cand.stadiumName} 响起了经久不息的掌声与敬意。这里的人们没有忘记你留下的汗水与荣光。`,
        choices: [
          {
            id: 'applaud_stands',
            label: '绕场向四周看台鼓掌致意',
            description: '坦荡回馈这份跨越转会的尊重与情谊。',
            effectHint: '球迷好感 +6｜媒体口碑 +6｜士气 +5',
          },
          {
            id: 'focused_respect',
            label: '轻按胸口致谢后迅速投入热身',
            description: '把感动珍藏在心底，对对手献上全力以赴的尊重。',
            effectHint: '竞技状态 +6｜职业素养 +2',
          },
        ],
        causalMeta,
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_former_club_reception');
      if (guard.blocked) {
        return { summary: '你平静踏上了熟悉又陌生的客场草皮。', succeeded: false, statChanges: [] };
      }
      const cand = findFormerClubReceptionCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你平静踏上了熟悉又陌生的客场草皮。', succeeded: false, statChanges: log };
      }

      markFormerClubFixtureConsumed(s, cand.fixture.id);

      if (cand.branch === 'boos') {
        if (choiceId === 'ice_composure') {
          adjustMental(s, 'composure', 2, log, '镇静');
          adjustSharpness(s, 6, log);
          adjustMorale(s, 2, log);
        } else {
          adjustMedia(s, 6, log);
          s.player.reputation = clamp(s.player.reputation + 2, 0, 100);
          log.push('声望 +2');
        }
      } else {
        if (choiceId === 'applaud_stands') {
          adjustFans(s, 6, log);
          adjustMedia(s, 6, log);
          adjustMorale(s, 5, log);
        } else {
          adjustSharpness(s, 6, log);
          adjustMental(s, 'professionalism', 2, log, '职业素养');
        }
      }

      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_former_club_reception',
        title:
          cand.branch === 'boos'
            ? `重返 ${cand.formerClubName} 遭遇漫天嘘声`
            : `重返 ${cand.formerClubName} 收获全场起立致敬`,
        originSummary:
          cand.branch === 'boos'
            ? `因昔日背誓离队旧怨客战重返 ${cand.formerClubName}。`
            : `曾效力 ${cand.formerClubName} 并体面告别，以客队球员身份重返故地。`,
        echoSummary:
          cand.branch === 'boos'
            ? `在 ${cand.stadiumName} 第 ${cand.fixture.week} 周客战面对死忠看台的漫天嘘声。`
            : `在 ${cand.stadiumName} 第 ${cand.fixture.week} 周客战收获老球迷全场掌声致敬。`,
        choiceLabel:
          cand.branch === 'boos'
            ? choiceId === 'ice_composure'
              ? '屏蔽嘘声冷峻迎战'
              : '赛前表达尊重降温'
            : choiceId === 'applaud_stands'
              ? '向四周看台鼓掌致意'
              : '致谢后专注热身',
        sourceSeason: s.seasonHistory.find((h) => h.clubId === cand.formerClubId)?.season ?? s.season,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceClubId: cand.formerClubId,
        sourceFixtureId: cand.fixture.id,
      });

      return {
        summary:
          cand.branch === 'boos'
            ? `你在 ${cand.stadiumName} 的喧嚣嘘声中站稳了脚跟，接下来九十分钟将给出最有力的回答。`
            : `${cand.stadiumName} 的掌声久久回荡，这份体面重逢注定会写进你的职业履历。`,
        succeeded: true,
        statChanges: log,
        news: {
          voice: cand.branch === 'boos' ? 'ultras' : 'official',
          headline:
            cand.branch === 'boos'
              ? `火药味拉满！${s.player.name} 重返 ${cand.formerClubName} 迎战震天嘘声`
              : `温情重逢！${cand.stadiumName} 全场起立致敬旧将 ${s.player.name}`,
          body:
            cand.branch === 'boos'
              ? `阔别之后首次以对手身份踏入 ${cand.stadiumName}，${s.player.name} 的每一次触球都注定伴随极端复杂的看台情绪。`
              : `虽然身披不同战袍，但 ${cand.formerClubName} 球迷仍用掌声致敬了曾经并肩走过的岁月。`,
          tags: ['因果链', '重返旧主', cand.branch === 'boos' ? '嘘声' : '致敬'],
          isImportant: true,
        },
      };
    },
  },

  // 7. causal_academy_letter (#79)
  {
    id: 'causal_academy_letter',
    priority: 'A',
    category: 'personal',
    weight: 66,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findAcademyLetterCandidate(s) !== null,
    build: (s) => {
      const cand = findAcademyLetterCandidate(s)!;
      return {
        id: 'causal_academy_letter',
        priority: 'A',
        category: 'personal',
        title: `跨年书信：来自 ${cand.firstClubName} 青训营的问候`,
        speakerName: '青训老伯乐',
        speakerRole: `${cand.firstClubName} 梯队`,
        body: `信封上印着你早已熟悉的徽章。自 ${formatSeasonLabel(cand.firstSeason)} 赛季起步以来，一晃已是 ${cand.yearsSince} 个赛季过去。看到你如今已经站上更高的荣誉舞台，当年签下你的青训主管亲笔写下祝福：“梯队墙上还挂着你少年时的合影，孩子们每天路过都会抬头看一眼。”`,
        choices: [
          {
            id: 'reply_and_inspire',
            label: '亲笔回信并寄去签名球衣鼓励小球员',
            description: '把最初点燃你的火光，再传递给下一代。',
            effectHint: '忠诚 +2｜媒体口碑 +6｜士气 +6',
          },
          {
            id: 'keep_letter',
            label: '把信折好放进更衣柜，提醒自己不忘初心',
            description: '在繁华与喧嚣里守住最干净的起步记忆。',
            effectHint: '决心 +2｜士气 +8',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_academy_letter',
          sourceClubId: cand.firstClubId,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_academy_letter');
      if (guard.blocked) {
        return { summary: '你珍重收好了那封泛着墨香的旧日来信。', succeeded: false, statChanges: [] };
      }
      const cand = findAcademyLetterCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你珍重收好了那封泛着墨香的旧日来信。', succeeded: false, statChanges: log };
      }
      if (choiceId === 'reply_and_inspire') {
        adjustMental(s, 'loyalty', 2, log, '忠诚');
        adjustMedia(s, 6, log);
        adjustMorale(s, 6, log);
      } else {
        adjustMental(s, 'determination', 2, log, '决心');
        adjustMorale(s, 8, log);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_academy_letter',
        title: `${cand.firstClubName} 青训伯乐跨年书信`,
        originSummary: `自 ${formatSeasonLabel(cand.firstSeason)} 赛季在 ${cand.firstClubName} 开启职业征程，至今已过 ${cand.yearsSince} 个赛季。`,
        echoSummary: `凭借已取得的荣誉或国家队经历，收到青训伯乐的跨年鼓励书信。`,
        choiceLabel: choiceId === 'reply_and_inspire' ? '回信并寄去签名球衣' : '珍藏信件不忘初心',
        sourceSeason: cand.firstSeason,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceClubId: cand.firstClubId,
      });
      return {
        summary: `你仔细叠好这封来自 ${cand.firstClubName} 的来信——无论飞得多远，你都记得第一次系紧鞋带的地方。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 8. causal_national_hero_return (#82)
  {
    id: 'causal_national_hero_return',
    priority: 'A',
    category: 'national_team',
    weight: 74,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findNationalHeroReturnCandidate(s) !== null,
    build: (s) => {
      const cand = findNationalHeroReturnCandidate(s)!;
      return {
        id: 'causal_national_hero_return',
        priority: 'A',
        category: 'national_team',
        title: `载誉归队：国家英雄回到 ${cand.clubName}`,
        speakerName: '更衣室队友',
        speakerRole: `${cand.clubName} 训练基地`,
        body: `经历 ${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）的辉煌之夜后，你回到 ${cand.clubName} 基地时迎来了队友们的掌声，但也同样感受到更高的放大镜与期待。`,
        choices: [
          {
            id: 'share_glory',
            label: '保持谦逊融入合练，把国家队自信带给团队',
            description: '以更衣室领袖姿态把荣耀红利转化为球队凝聚力。',
            effectHint: '更衣室支持 +6｜领导力 +2｜士气 +5',
          },
          {
            id: 'reset_to_zero',
            label: '收起光环从零出发，专注俱乐部新赛程',
            description: '卸下外部喧嚣，避免荣耀后的短暂松懈。',
            effectHint: '职业素养 +2｜竞技状态 +5',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_national_hero_return',
          sourceMemoryId: cand.memory.id,
          sourceClubId: getRegisteredClubId(s.player) ?? undefined,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_national_hero_return');
      if (guard.blocked) {
        return { summary: '你迅速重新投入到俱乐部日常合练中。', succeeded: false, statChanges: [] };
      }
      const cand = findNationalHeroReturnCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你迅速重新投入到俱乐部日常合练中。', succeeded: false, statChanges: log };
      }
      if (choiceId === 'share_glory') {
        adjustSupport(s, 6, log);
        adjustMental(s, 'leadership', 2, log, '领导力');
        adjustMorale(s, 5, log);
      } else {
        adjustMental(s, 'professionalism', 2, log, '职业素养');
        adjustSharpness(s, 5, log);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_national_hero_return',
        title: `国家英雄载誉归队 ${cand.clubName}`,
        originSummary: `${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 写下国家队荣耀记忆。`,
        echoSummary: `大赛落幕回归俱乐部后，平衡团队期待与个人专注。`,
        choiceLabel: choiceId === 'share_glory' ? '谦逊带动团队凝聚' : '收起光环从零出发',
        sourceSeason: cand.memory.season,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceMemoryId: cand.memory.id,
        sourceClubId: getRegisteredClubId(s.player) ?? undefined,
      });
      return {
        summary: `你顺利完成了从国家队舞台到俱乐部日常的无缝切换，带着这份底气继续向前。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 9. causal_red_card_maturity (#82)
  {
    id: 'causal_red_card_maturity',
    priority: 'A',
    category: 'personal',
    weight: 70,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findRedCardMaturityCandidate(s) !== null,
    build: (s) => {
      const cand = findRedCardMaturityCandidate(s)!;
      return {
        id: 'causal_red_card_maturity',
        priority: 'A',
        category: 'personal',
        title: `情绪淬炼：第 ${cand.fixture.week} 周硬仗前的警钟`,
        speakerName: '助教团队',
        speakerRole: '赛前录像分析室',
        body: `赛前录像片尾停在了一个令人刺痛的画面——${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）那次让你追悔莫及的染红离场。第 ${cand.fixture.week} 周又是一场火星撞地球的关键战，这一次，你准备如何掌控自己的火焰？`,
        choices: [
          {
            id: 'channel_fire',
            label: '承诺严守纪律底线，把狠劲留在合理对抗里',
            description: '让成熟替代冲动，成为关键时刻更可靠的支点。',
            effectHint: '情绪控制 +3｜主帅信任 +4',
          },
          {
            id: 'calm_anchor',
            label: '与裁判及队友提前沟通，以冷静气场稳住局面',
            description: '越是喧闹的焦点战，越需要冰一般的头脑。',
            effectHint: '镇静 +2｜职业素养 +1',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_red_card_maturity',
          sourceMemoryId: cand.memory.id,
          sourceFixtureId: cand.fixture.id,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_red_card_maturity');
      if (guard.blocked) {
        return { summary: '你关掉录像，提醒自己绝不重蹈覆辙。', succeeded: false, statChanges: [] };
      }
      const cand = findRedCardMaturityCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你关掉录像，提醒自己绝不重蹈覆辙。', succeeded: false, statChanges: log };
      }
      if (choiceId === 'channel_fire') {
        adjustMental(s, 'temperament', 3, log, '情绪控制');
        adjustManagerTrust(s, 4, log);
      } else {
        adjustMental(s, 'composure', 2, log, '镇静');
        adjustMental(s, 'professionalism', 1, log, '职业素养');
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_red_card_maturity',
        title: '染红饮恨蜕变成熟',
        originSummary: `${formatSeasonLabel(cand.memory.season)} 赛季 ${cand.memory.competitionName} 对阵 ${cand.memory.opponentName}（${cand.memory.scoreline}）染红离场。`,
        echoSummary: `在后续第 ${cand.fixture.week} 周关键战前完成心态淬炼，告别冲动。`,
        choiceLabel: choiceId === 'channel_fire' ? '严守纪律底线' : '冷静气场控局',
        sourceSeason: cand.memory.season,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceMemoryId: cand.memory.id,
        sourceFixtureId: cand.fixture.id,
      });
      return {
        summary: `你平静地点了点头。真正让你变强的从来不是从未犯错，而是把痛过的教训刻成今天的沉稳。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },

  // 10. causal_decade_rival_respect (#79: truthful span phrasing)
  {
    id: 'causal_decade_rival_respect',
    priority: 'A',
    category: 'rival',
    weight: 68,
    cooldownSeasons: 0,
    oneTime: false,
    condition: (s) => findDecadeRivalRespectCandidate(s) !== null,
    build: (s) => {
      const cand = findDecadeRivalRespectCandidate(s)!;
      const spanHeadline = cand.tier === 'decade' ? '十年之约' : '数载宿敌';
      const spanText =
        cand.tier === 'decade'
          ? `跨越整整 ${cand.span} 个赛季的漫长追逐`
          : `走过 ${cand.span} 个赛季的针锋相对`;
      return {
        id: 'causal_decade_rival_respect',
        priority: 'A',
        category: 'rival',
        title: `${spanHeadline}：与宿敌 ${cand.npc.name} 惺惺相惜`,
        speakerName: cand.npc.name,
        speakerRole: `${cand.npc.clubName} 核心`,
        body: `从 ${formatSeasonLabel(cand.firstMetSeason)} 赛季初次照面算起，你与 ${cand.npc.name} 已经${spanText}，正式交锋多达 ${cand.npc.headToHeadMatches} 场（你胜 ${cand.npc.playerWins} 场，对方胜 ${cand.npc.npcWins} 场）。赛后通道里，这位老对手第一次主动伸出了手：“如果没有你一直逼着我往前跑，我也到不了今天的位置。”`,
        choices: [
          {
            id: 'shake_and_honor',
            label: '微笑握手交换球衣，致敬彼此的伟大竞争',
            description: '最好的宿敌，是让你成为更强自己的镜子。',
            effectHint: '声望 +3｜媒体口碑 +5｜士气 +6',
          },
          {
            id: 'promise_next_battle',
            label: '击掌一笑，约定下一场依然全力以赴',
            description: '敬意归敬意，只要站上绿茵就永远争胜。',
            effectHint: '决心 +2｜镇静 +1｜竞技状态 +4',
          },
        ],
        causalMeta: {
          echoId: cand.echoId,
          chainId: 'causal_decade_rival_respect',
          sourceNpcId: cand.npc.id,
          sourceClubId: cand.npc.clubId,
          builtWeek: s.week,
          builtSeason: s.season,
        },
      };
    },
    resolve: (s, choiceId) => {
      const guard = getCausalResolveGuard(s, 'causal_decade_rival_respect');
      if (guard.blocked) {
        return { summary: '你与老对手相视一笑，各自转身走进夜色。', succeeded: false, statChanges: [] };
      }
      const cand = findDecadeRivalRespectCandidate(s, guard.meta);
      const log: string[] = [];
      if (!cand || hasCausalEcho(s, cand.echoId)) {
        return { summary: '你与老对手相视一笑，各自转身走进夜色。', succeeded: false, statChanges: log };
      }
      const spanHeadline = cand.tier === 'decade' ? '十年之约' : '数载宿敌';
      if (choiceId === 'shake_and_honor') {
        s.player.reputation = clamp(s.player.reputation + 3, 0, 100);
        log.push('声望 +3');
        adjustMedia(s, 5, log);
        adjustMorale(s, 6, log);
        cand.npc.affinity = clamp(cand.npc.affinity + 12, -100, 100);
        log.push(`与 ${cand.npc.name} 关系 +12`);
      } else {
        adjustMental(s, 'determination', 2, log, '决心');
        adjustMental(s, 'composure', 1, log, '镇静');
        adjustSharpness(s, 4, log);
        cand.npc.affinity = clamp(cand.npc.affinity + 6, -100, 100);
        log.push(`与 ${cand.npc.name} 关系 +6`);
      }
      recordCausalEchoOnce(s, {
        id: cand.echoId,
        chainId: 'causal_decade_rival_respect',
        title: `${spanHeadline}：与 ${cand.npc.name} 惺惺相惜`,
        originSummary: `自 ${formatSeasonLabel(cand.firstMetSeason)} 赛季起与 ${cand.npc.name} 交锋 ${cand.npc.headToHeadMatches} 场（跨度 ${cand.span} 个赛季）。`,
        echoSummary: `多年针锋相对终化作顶级强者的彼此敬意。`,
        choiceLabel: choiceId === 'shake_and_honor' ? '交换球衣致敬竞争' : '击掌相约再战巅峰',
        sourceSeason: cand.firstMetSeason,
        triggeredSeason: s.season,
        triggeredWeek: s.week,
        sourceNpcId: cand.npc.id,
        sourceNpcName: cand.npc.name,
        sourceClubId: cand.npc.clubId,
      });
      return {
        summary: `通道灯光拉长了两道同样骄傲的影子——这场跨越 ${cand.span} 个赛季的对话，已成为足坛最动人的风景。`,
        succeeded: true,
        statChanges: log,
      };
    },
  },
];

// Keep runtime type linkage checked cleanly
export const CAUSAL_CHAIN_IDS: readonly CausalChainId[] = [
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
];

export type CausalEventResolution = EventResolutionResult;
