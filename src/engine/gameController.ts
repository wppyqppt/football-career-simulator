// ============================================================================
// Pure TypeScript Master Game Loop & Action Controller
// Integrates WorldSim, Dual-Track Matches, Training/ACWR, Contracts/Transfers,
// Relationships, Narrative Engine & Retirement Hall of Fame
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

import type {
  AcquisitionRoute,
  AutoStopSettings,
  BodyPart,
  CareerMemoryTag,
  ClubData,
  ContractTerms,
  CoreAttributes,
  CountryData,
  GameState,
  HallOfFameEntry,
  InternationalTournamentState,
  LifestyleTier,
  LoanOptionType,
  ManagerEntity,
  MatchCompetitionType,
  MatchFixture,
  MatchResult,
  NegotiationSession,
  PacingPreset,
  PlayerState,
  SchedulerBudgetState,
  SeasonSummaryReport,
  TrainingFocus,
  TrainingIntensity,
  WeekContext,
  WinterExitPath,
} from './types';
import {
  SQUAD_STATUS_META,
  calculateContractEndSeason,
  clamp,
  formatSeasonLabel,
  getRegisteredClubId,
  hasActiveClubRegistration,
  isTransferWindowOpen,
  isWinterWindow,
} from './constants';
import { SeededRNG } from './prng';
import {
  getCareerPathLockerRoomProfile,
  getCareerPathNegotiationProfile,
  getDistinctSeasonsAtCurrentClub,
} from './careerPaths';
import { COUNTRIES_MAP } from '../data/countries';
import {
  AGENT_CATALOG,
  TRAIT_CATALOG,
  getRoleById,
} from '../data/rolesAndTraits';
import {
  applyMatchAndTrainingGrowth,
  applySeasonalAging,
  awardTraitXp,
  checkPreMatchMedicalDilemma,
  computeOvr,
  evaluatePostMatchMedicalReview,
  grantTraitWithMutex,
  processWeeklyTrainingAndLoad,
  recalculatePlayerOvrAndMarketValue,
  resolvePreMatchInjection,
  type WeeklyTrainingResult,
} from './trainingAndMedical';
import {
  acceptCurrentOffer,
  changeLifestyleTier,
  computeNetWage,
  evaluateCounterOffer,
  evaluateLoanBuyoutDecision,
  generateFreeAgentOffers,
  generateTransferOffers,
  startNegotiation,
  updateSquadPromiseTracker,
  updateWeeklyFinances,
  upgradePrivateStaff,
  validateContractCommit,
  validateNegotiationAction,
  walkAwayNegotiation,
  type PrivateStaffType,
} from './contractAndTransfer';
import {
  applyLiveMatchMedicalDecision,
  buildMatchResultFromLiveState,
  finishLiveMatchImmediately,
  initLiveMatch,
  isTrueSingleLegFinal,
  resolveKeyMomentChoice,
  simulateFastMatch,
  stepLiveMatch,
  type FirstLegScore,
  type MatchTraitBonusMap,
} from './matchEngine';
import {
  adjustManagerTrust,
  applyFactionShift,
  createUniqueAutoManagerId,
  deriveManagerRelationTag,
  normalizeFactionInfluences,
  recordRivalHeadToHead,
  switchAgent,
  syncClubRelationships,
  updateLockerRoomStatus,
  updateMediaPersonaAndImprints,
} from './relationshipsAndLockerRoom';
import {
  appendMatchPressNews,
  appendSeasonEndSpecialNews,
  appendTransferOrContractNews,
  appendWeeklyDigestNews,
  autoResolveEventByPersonality,
  checkAndTriggerWeeklyEvent,
  composeRetirementBiography,
  getEventPriority,
  promoteRetiringMentorsToManagers,
  pushNewsArticles,
  resolveStoryEventChoice,
  type EventResolutionResult,
} from './narrativeEngine';
import {
  buildPlayerRemainingFixturesForClub,
  generatePlayerSeasonFixtures,
  getTrophyEligibility,
  grantPlayerTrophyOnce,
  initializeWorldSeason,
  processSeasonEndWorld,
  settleWorldMatchResult,
  simulateWorldWeek,
} from './worldSim';
import {
  createEmptySeasonStats,
  updateScoutReportAccuracy,
} from './scoutAndCreation';
import {
  advanceInternationalTournamentRound,
  buildInternationalFixtureForPlayer,
  computePlayerNationalBoost,
  createInternationalTournament,
  finishInternationalTournamentFast,
  settleInternationalPlayerMatch,
} from './internationalTournament';
import {
  consumeSuspensionForMatch,
  isSuspendedForCompetition,
  recordMatchDiscipline,
  resetDisciplineForNewSeason,
} from './discipline';
import { recordCareerMemory } from './careerMemories';

// ============================================================================
// Types
// ============================================================================

export type AdvanceStopReason =
  | 'key_match'
  | 'injury'
  | 'high_acwr'
  | 'transfer_offer'
  | 'contract_warning'
  | 'story_event'
  | 'transfer_window_open'
  | 'month_end'
  | 'season_end'
  | 'retired'
  | 'max_weeks'
  | 'pending_action';

export interface AdvanceWeekResult {
  state: GameState;
  stopReason: AdvanceStopReason | null;
  messages: string[];
}

export interface FixtureLiveMeta {
  decision?: 'rest' | 'bench' | 'inject' | 'normal';
  targetBodyPart?: BodyPart;
  baseRiskProb?: number;
  injuryExposureAccumulated?: number;
  pendingTrustDelta?: number;
  pendingMoraleDelta?: number;
  pendingTraitXp?: { traitId: string; amount: number }[];
  /** Internal guard: resolveKeyMomentChoice already applied morale & traitXp during live play */
  applyPendingMoraleAndXp?: boolean;
  /** True when the player missed this match due to an active suspension */
  wasSuspended?: boolean;
  /** Authoritative fixture snapshot when settling an international fixture outside state.fixtures */
  fixtureOverride?: MatchFixture;
  /** Memories captured live in matchEngine */
  triggeredMemories?: { tag: CareerMemoryTag; minute: number; headline: string }[];
}

export interface SettleFixtureResult {
  settled: boolean;
  messages: string[];
  progressedFixtures: MatchFixture[];
  postMatchMedicalNote: string | null;
}

export interface ClubRegistrationChangePayload {
  kind:
    | 'transfer'
    | 'loan'
    | 'loan_buyout'
    | 'loan_return'
    | 'bosman_join'
    | 'free_agent_signing';
  targetClubId: string;
  agreedTerms?: ContractTerms;
  transferFee?: number;
  loanOptionType?: LoanOptionType;
  loanBuyFee?: number;
  bonusNet?: number;
  offerId?: string;
  reason?: 'bosman_activation';
}

export interface CompleteWeekResult {
  trainingRes: WeeklyTrainingResult | null;
  messages: string[];
}

export type LockerRoomInteractionAction = 'talk_manager' | 'mentor_session' | 'team_speech';

export const PACING_PRESET_CONFIG: Record<PacingPreset, AutoStopSettings> = {
  immersive: {
    preset: 'immersive',
    stopOnKeyMatch: true,
    stopOnHighAcwrOrInjury: true,
    stopOnTransferOrContract: true,
    stopOnStoryEvent: true,
    stopOnTransferWindow: true,
    stopOnMonthEnd: true,
  },
  balanced: {
    preset: 'balanced',
    stopOnKeyMatch: true,
    stopOnHighAcwrOrInjury: true,
    stopOnTransferOrContract: true,
    stopOnStoryEvent: true,
    stopOnTransferWindow: false,
    stopOnMonthEnd: false,
  },
  fast: {
    preset: 'fast',
    stopOnKeyMatch: true,
    stopOnHighAcwrOrInjury: true,
    stopOnTransferOrContract: true,
    stopOnStoryEvent: false,
    stopOnTransferWindow: false,
    stopOnMonthEnd: false,
  },
};

// ============================================================================
// Helpers & Trait Bonus Bridge
// ============================================================================

export const TRAIT_BONUS_MAP: MatchTraitBonusMap = Object.fromEntries(
  TRAIT_CATALOG.map((t) => [t.id, t.matchBonus]),
);

export function cloneGameState(state: GameState): GameState {
  if (typeof structuredClone === 'function') {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function getCountrySafe(code: string): CountryData {
  return (
    COUNTRIES_MAP[code] ?? {
      code,
      name: code,
      englishName: code,
      confederation: 'UEFA',
      isEU: false,
      taxRate: 0.42,
      nationalTeamStrength: 72,
      commercialMarket: 60,
      ballonDorWeight: 0.72,
      firstNames: ['卢卡斯', '大卫', '丹尼尔'],
      lastNames: ['席尔瓦', '加西亚', '米勒'],
    }
  );
}

function getRegisteredClub(state: GameState): ClubData | null {
  const regId = getRegisteredClubId(state.player);
  if (!regId) return null;
  return state.world.clubs[regId] ?? null;
}

function getCurrentClub(state: GameState): ClubData {
  const regId = getRegisteredClubId(state.player);
  if (regId && state.world.clubs[regId]) {
    return state.world.clubs[regId];
  }
  const fallbackId = state.player.lastClubId ?? state.player.clubId;
  const club = state.world.clubs[fallbackId];
  if (club) return club;
  return Object.values(state.world.clubs)[0];
}

function isClauseRoute(route?: AcquisitionRoute): boolean {
  return route === 'release_clause' || route === 'relegation_clause' || route === 'ucl_clause';
}

function isInternationalFixture(fixture: MatchFixture): boolean {
  return (
    fixture.matchContext?.scope === 'international' ||
    fixture.competitionType === 'world_cup' ||
    fixture.competitionType === 'continental_cup'
  );
}

function buildSyntheticNationalClub(countryCode: string): ClubData {
  const country = getCountrySafe(countryCode);
  const strength = clamp(Math.round(country.nationalTeamStrength ?? 72), 50, 95);
  return {
    id: country.code,
    name: `${country.name}国家队`,
    shortName: country.name,
    leagueId: 'intl',
    countryCode: country.code,
    reputation: strength,
    attack: strength,
    midfield: strength,
    defense: strength,
    youthFacility: 75,
    budgetTier: 4,
    primaryColor: '#1d4ed8',
    secondaryColor: '#ffffff',
    rivals: [],
    stadiumName: '中立赛场',
  };
}

function buildSyntheticNationalManager(countryCode: string): ManagerEntity {
  const country = getCountrySafe(countryCode);
  return {
    id: `mgr_nt_${country.code}`,
    name: `${country.name}主教练`,
    nationality: country.code,
    age: 52,
    reputation: clamp(Math.round(country.nationalTeamStrength ?? 72), 55, 92),
    tacticalStyle: 'balanced',
    preferredFormation: '4-3-3',
    youthTrust: 65,
    strictness: 55,
    currentClubId: country.code,
    trustInPlayer: 70,
    seasonsWorkedTogether: 1,
    relationshipTag: '信任',
    formerClubIds: [],
    workedWithPlayer: true,
  };
}

function getMatchTeamContext(
  state: GameState,
  fixture: MatchFixture,
  rng: SeededRNG,
): { teamClub: ClubData; oppClub: ClubData; manager: ManagerEntity } {
  if (isInternationalFixture(fixture)) {
    const teamCode = fixture.isHome ? fixture.homeClubId : fixture.awayClubId;
    const oppCode = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
    return {
      teamClub: buildSyntheticNationalClub(teamCode),
      oppClub: buildSyntheticNationalClub(oppCode),
      manager: buildSyntheticNationalManager(teamCode),
    };
  }
  const teamClub = getCurrentClub(state);
  const oppClub = getOpponentClub(state, fixture);
  const manager = getOrCreateClubManager(state, teamClub, rng);
  return { teamClub, oppClub, manager };
}

function mergeSeasonTrophies(
  state: GameState,
  season: number,
  baseNames: readonly string[] = [],
  clubNameFilter?: string,
): string[] {
  const seasonLabelPrefix = `${formatSeasonLabel(season)} `;
  const merged: string[] = [];
  const pushUnique = (rawName: string) => {
    const normalized = rawName.startsWith(seasonLabelPrefix)
      ? rawName.slice(seasonLabelPrefix.length).trim()
      : rawName.trim();
    if (normalized && !merged.includes(normalized)) {
      merged.push(normalized);
    }
  };
  for (const name of baseNames) pushUnique(name);
  for (const trophy of state.trophies) {
    if (trophy.season === season && trophy.competitionType !== 'award') {
      if (
        clubNameFilter &&
        trophy.competitionType !== 'world_cup' &&
        trophy.competitionType !== 'continental_cup' &&
        trophy.clubName !== clubNameFilter
      ) {
        continue;
      }
      pushUnique(trophy.name);
    }
  }
  return merged;
}

export function settleTrophyBonusOnce(
  state: GameState,
  params: {
    trophyId: string;
    clubId: string;
    competitionType: MatchCompetitionType;
    trophyName: string;
  },
): { paid: boolean; gross: number; net: number } {
  // National team trophies NEVER trigger club contractual trophy bonuses
  if (
    params.competitionType === 'world_cup' ||
    params.competitionType === 'continental_cup' ||
    params.competitionType === 'friendly'
  ) {
    return { paid: false, gross: 0, net: 0 };
  }

  const { player } = state;
  if (!player.paidTrophyBonusIds) {
    player.paidTrophyBonusIds = [];
  }
  if (player.paidTrophyBonusIds.includes(params.trophyId)) {
    return { paid: false, gross: 0, net: 0 };
  }

  const matchedContract =
    !player.isFreeAgent &&
    player.contract.clubId === params.clubId &&
    player.contract.trophyBonus > 0
      ? player.contract
      : player.parentContract &&
          player.parentContract.clubId === params.clubId &&
          player.parentContract.trophyBonus > 0
        ? player.parentContract
        : null;

  if (!matchedContract) {
    return { paid: false, gross: 0, net: 0 };
  }

  const gross = Math.max(0, Math.round(matchedContract.trophyBonus));
  if (gross <= 0) {
    return { paid: false, gross: 0, net: 0 };
  }
  const taxRate = clamp(matchedContract.taxRate, 0, 0.75);
  const net = Math.max(0, Math.round(gross * (1 - taxRate)));

  player.finance.balance += net;
  player.finance.careerEarningsNet += net;
  player.paidTrophyBonusIds.push(params.trophyId);

  const clubName = state.world.clubs[params.clubId]?.name ?? '俱乐部';
  pushNewsArticles(state, [
    {
      id: `news_trophy_bonus_${params.trophyId}`,
      season: state.season,
      week: state.week,
      voice: 'official',
      outletName: '俱乐部财务公告',
      headline: `夺冠奖金到账！${clubName} 兑现 ${params.trophyName} 合约奖金`,
      body: `凭 ${params.trophyName} 荣誉条款，${player.name} 获发税前奖金 €${gross.toLocaleString()}，税后实收 €${net.toLocaleString()} 已汇入个人账户。`,
      tags: ['奖金', '夺冠', clubName],
      isImportant: true,
    },
  ]);

  return { paid: true, gross, net };
}

function awardInternationalChampionIfEligible(
  state: GameState,
  tour: InternationalTournamentState,
  messages: string[],
): void {
  const { player, season } = state;
  if (!tour.completed || !tour.calledUp || tour.championCountryCode !== player.nationality) {
    return;
  }
  const country = getCountrySafe(player.nationality);
  const trophyId = `tr_nt_${tour.type}_${season}`;
  const added = grantPlayerTrophyOnce(state, {
    id: trophyId,
    season,
    name: tour.name,
    competitionType: tour.type === 'world_cup' ? 'world_cup' : 'continental_cup',
    clubName: country.name,
    tier: tour.type === 'world_cup' ? 'legendary' : 'major',
  });
  if (added) {
    updateMediaPersonaAndImprints(player, {
      type: 'national_hero',
      season,
      clubId: getRegisteredClubId(player) ?? undefined,
      clubName: country.name,
    });
    state.milestones.push({
      season,
      week: 52,
      title: `率领${country.name}夺得 ${tour.name}`,
      detail: `大赛出场 ${tour.playerMatches} 次，贡献 ${tour.playerGoals} 球 ${tour.playerAssists} 助攻，站上国际足坛之巅！`,
      category: 'international',
    });
    const finalMatch = tour.matches?.find((m) => m.stage === 'final');
    const scoreline =
      finalMatch && finalMatch.homeScore !== undefined && finalMatch.awayScore !== undefined
        ? `${finalMatch.homeScore}-${finalMatch.awayScore}${
            finalMatch.penaltyShootout
              ? ` (点球 ${finalMatch.penaltyShootout.homePen}-${finalMatch.penaltyShootout.awayPen})`
              : ''
          }`
        : '夺冠';
    const oppCode = finalMatch
      ? finalMatch.homeCountryCode === player.nationality
        ? finalMatch.awayCountryCode
        : finalMatch.homeCountryCode
      : '';
    recordCareerMemory(player, {
      id: `mem_intl_glory_${trophyId}`,
      fixtureId: finalMatch?.id ?? trophyId,
      season,
      week: 52,
      competitionId: tour.tournamentId ?? tour.type,
      competitionName: tour.name,
      opponentId: oppCode || 'INTL',
      opponentName: oppCode ? getCountrySafe(oppCode).name : '决赛对手',
      minute: finalMatch?.extraTime ? 120 : 90,
      tag: 'international_glory',
      scoreline,
      headline: `率领${country.name}捧起${tour.name}冠军奖杯`,
      importance: 5,
      consequenceIds: [trophyId],
    });
    pushNewsArticles(state, [
      {
        id: `news_intl_win_${trophyId}`,
        season,
        week: 52,
        voice: 'official',
        outletName: '国际足联快报',
        headline: `载入史册！${player.name} 率 ${country.name} 问鼎 ${tour.name}`,
        body: `在本届 ${tour.name} 中，${player.name} 代表 ${country.name} 出战 ${tour.playerMatches} 场贡献 ${tour.playerGoals} 球 ${tour.playerAssists} 助攻，最终捧起至高荣誉！（国家队赛事不触发俱乐部夺冠奖金）`,
        tags: ['国家队', '冠军', tour.name],
        isImportant: true,
      },
    ]);
    messages.push(`国家队荣耀！你随 ${country.name} 夺得 ${tour.name} 冠军！`);
  }
}

function advancePendingInternationalTournament(
  state: GameState,
  rng: SeededRNG,
  messages: string[],
  allowLiveLaunch: boolean,
): 'live_launched' | 'completed' {
  const { player, season } = state;
  let tour = state.pendingInternationalTournament ?? null;
  if (!tour) {
    if (state.world.internationalTournament?.completed) {
      return 'completed';
    }
    tour = createInternationalTournament({
      year: season + 1,
      season,
      player,
      rng,
    });
    if (!tour) {
      state.pendingInternationalTournament = null;
      player.nationalTeamCallUp = false;
      return 'completed';
    }
    state.pendingInternationalTournament = tour;
    state.world.internationalTournament = tour;
  }

  player.nationalTeamCallUp = tour.calledUp;

  const role = getRoleById(player.roleId);
  let guard = 0;
  while (!tour.completed && guard < 6) {
    guard += 1;
    const canPlayLive =
      allowLiveLaunch &&
      tour.calledUp &&
      !tour.playerEliminated &&
      state.autoStop.stopOnKeyMatch;

    if (!canPlayLive) {
      const prevMatches = tour.playerMatches ?? 0;
      const prevGoals = tour.playerGoals ?? 0;
      const prevAssists = tour.playerAssists ?? 0;
      finishInternationalTournamentFast(tour, player, rng);
      const deltaMatches = Math.max(0, tour.playerMatches - prevMatches);
      const deltaGoals = Math.max(0, tour.playerGoals - prevGoals);
      const deltaAssists = Math.max(0, tour.playerAssists - prevAssists);
      if (tour.calledUp && deltaMatches > 0) {
        player.nationalTeamCaps += deltaMatches;
        player.nationalTeamGoals += deltaGoals;
        player.nationalTeamAssists += deltaAssists;
        player.currentSeasonStats.nationalCaps += deltaMatches;
        player.currentSeasonStats.nationalGoals += deltaGoals;
      }
      break;
    }

    const nextFixture = buildInternationalFixtureForPlayer(tour, season, player.nationality);
    if (!nextFixture) {
      // Eliminated or not in bracket: finish remaining AI rounds cleanly
      finishInternationalTournamentFast(tour, player, rng);
      break;
    }

    // Discipline suspension check BEFORE entering live match or medical dilemma!
    if (isSuspendedForCompetition(player, nextFixture.competitionType)) {
      consumeSuspensionForMatch(player, nextFixture.competitionType);
      const teamClub = buildSyntheticNationalClub(player.nationality);
      const oppCode = nextFixture.isHome ? nextFixture.awayClubId : nextFixture.homeClubId;
      const oppClub = buildSyntheticNationalClub(oppCode);
      const mgr = buildSyntheticNationalManager(player.nationality);
      const fast = simulateFastMatch({
        player,
        club: teamClub,
        opponent: oppClub,
        manager: mgr,
        fixture: nextFixture,
        rng,
        traitBonuses: TRAIT_BONUS_MAP,
        rolePreferredStyles: role?.preferredStyles,
        forcedMinutes: 0,
        forcedStarted: false,
        forcedSelectionStatus: 'suspended',
      });
      const settled = settleFixture(state, nextFixture.id, fast, rng, {
        decision: 'normal',
        wasSuspended: true,
        fixtureOverride: nextFixture,
      });
      messages.push(
        `停赛缺席 ${nextFixture.competitionName} ${nextFixture.roundName} vs ${nextFixture.opponentName}（已抵扣 1 场国家队停赛）。`,
      );
      messages.push(...settled.messages);
      continue;
    }

    // Launch live knockout match!
    const teamClub = buildSyntheticNationalClub(player.nationality);
    const oppCode = nextFixture.isHome ? nextFixture.awayClubId : nextFixture.homeClubId;
    const oppClub = buildSyntheticNationalClub(oppCode);
    const mgr = buildSyntheticNationalManager(player.nationality);
    const live = initLiveMatch({
      player,
      club: teamClub,
      opponent: oppClub,
      manager: mgr,
      fixture: nextFixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
    });
    state.pendingInternationalTournament = tour;
    state.world.internationalTournament = tour;
    state.activeLiveMatch = live;
    messages.push(`国家队大赛打响：${nextFixture.competitionName} ${nextFixture.roundName} vs ${nextFixture.opponentName}！`);
    return 'live_launched';
  }

  // Tournament is complete
  awardInternationalChampionIfEligible(state, tour, messages);
  state.world.internationalTournament = tour;
  state.pendingInternationalTournament = null;
  return 'completed';
}

function resolveFirstLegScoreForFixture(
  state: GameState,
  fixture: MatchFixture,
): FirstLegScore | null {
  if (fixture.firstLegScore) return fixture.firstLegScore;
  const ct = fixture.competitionType;
  if (
    ct !== 'ucl' &&
    ct !== 'uel' &&
    ct !== 'uecl' &&
    ct !== 'libertadores' &&
    ct !== 'afc_cl'
  ) {
    return null;
  }
  const comp = state.world.continental?.[ct];
  const cf = comp?.fixtures?.find((f) => f.id === fixture.id);
  if (!cf || cf.leg !== 2 || !cf.tieId) return null;
  const leg1 = comp?.fixtures?.find((f) => f.tieId === cf.tieId && f.leg === 1 && f.played);
  if (!leg1 || leg1.homeScore === undefined || leg1.awayScore === undefined) return null;
  return {
    homeClubId: leg1.homeClubId,
    awayClubId: leg1.awayClubId,
    homeGoals: leg1.homeScore,
    awayGoals: leg1.awayScore,
  };
}

function getKeyMatchBudgetMax(preset: PacingPreset): number {
  if (preset === 'immersive') return 999;
  if (preset === 'fast') return 1;
  return 2;
}

function isTitleOrRelegationDecider(state: GameState, clubId: string): boolean {
  const club = state.world.clubs[clubId];
  if (!club) return false;
  const league = state.world.leagues[club.leagueId];
  const rows = state.world.standings[club.leagueId];
  if (!league || !rows || rows.length === 0) return false;

  const sorted = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdA = a.gf - a.ga;
    const gdB = b.gf - b.ga;
    if (gdB !== gdA) return gdB - gdA;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.clubId.localeCompare(b.clubId);
  });
  const idx = sorted.findIndex((r) => r.clubId === clubId);
  if (idx < 0) return false;
  const rank = idx + 1;
  const leaderPts = sorted[0].points;
  const myPts = sorted[idx].points;

  // Title race: top 2 or within 4 pts of leader
  if (rank <= 2 || leaderPts - myPts <= 4) return true;
  // Relegation battle: in drop zone or within 1 place / 3 pts above it
  const relSlots = league.rules.relegationSlots ?? 0;
  if (relSlots > 0) {
    const safeBoundaryIdx = Math.max(0, sorted.length - relSlots - 1);
    const dropBoundaryPts = sorted[safeBoundaryIdx].points;
    if (rank >= sorted.length - relSlots || myPts - dropBoundaryPts <= 3) {
      return true;
    }
  }
  return false;
}

function isMandatorySTierKeyMatch(state: GameState, fixture: MatchFixture): boolean {
  const { player } = state;
  // 1. Finals (domestic cup / continental / national)
  if (isTrueSingleLegFinal(fixture)) return true;

  // 2. European / continental semifinals or 2nd-leg knockouts
  const isContinental =
    fixture.competitionType === 'ucl' ||
    fixture.competitionType === 'uel' ||
    fixture.competitionType === 'uecl' ||
    fixture.competitionType === 'libertadores' ||
    fixture.competitionType === 'afc_cl';
  if (
    isContinental &&
    (fixture.roundName.includes('半决赛') || fixture.roundName.includes('次回合'))
  ) {
    return true;
  }

  // 3. Career debut
  if (getTotalCareerAppearances(state) === 0) return true;

  // 4. National team debut
  const isNational =
    fixture.competitionType === 'world_cup' ||
    fixture.competitionType === 'continental_cup' ||
    fixture.competitionType === 'friendly';
  if (isNational && player.nationalTeamCaps === 0) return true;

  // 5. Away match against former club
  const formerIds = player.formerClubIds ?? [];
  if (!fixture.isHome && formerIds.includes(fixture.homeClubId)) return true;

  // 6. W44+ title / relegation decider
  const regClubId = getRegisteredClubId(player);
  if (
    state.week >= 44 &&
    fixture.competitionType === 'league' &&
    regClubId !== null &&
    isTitleOrRelegationDecider(state, regClubId)
  ) {
    return true;
  }

  return false;
}

function enterFreeAgency(state: GameState): void {
  const { player } = state;
  const prevClubId = getRegisteredClubId(player) ?? player.lastClubId ?? player.clubId;
  if (prevClubId) {
    player.lastClubId = prevClubId;
    recordFormerClubId(player, prevClubId);
  }
  player.isFreeAgent = true;
  player.contract = {
    ...player.contract,
    weeklyWageGross: 0,
    weeklyWageNet: 0,
    years: 0,
    signingBonus: 0,
    agentFeePercent: 0,
    taxRate: 0,
    squadStatus: 'youth',
    releaseClauseType: 'none',
    releaseClauseAmount: 0,
    goalBonus: 0,
    appearanceFee: 0,
    trophyBonus: 0,
    annualWageRisePercent: 0,
    imageRightsPercent: 0,
    extensionOption: 'none',
    isLoan: false,
    parentClubId: undefined,
    loanOptionType: undefined,
    loanBuyFee: undefined,
  };
  state.fixtures = [];
  state.activeLiveMatch = null;
  state.activeNegotiation = null;
}

function pruneExpiredOffersAndNegotiation(state: GameState, messages: string[]): void {
  state.pendingOffers = state.pendingOffers.filter((o) => o.expiresWeek >= state.week);
  const neg = state.activeNegotiation;
  if (!neg || neg.type === 'renewal') return;

  const srcOffer = neg.offerId
    ? state.pendingOffers.find((o) => o.id === neg.offerId)
    : undefined;
  const isFreeOrBosmanOrClause =
    neg.type === 'bosman' ||
    Boolean(state.player.isFreeAgent) ||
    srcOffer?.acquisitionRoute === 'free_agent' ||
    isClauseRoute(srcOffer?.acquisitionRoute);
  const windowClosedForStandard =
    !isFreeOrBosmanOrClause && !isTransferWindowOpen(state.week);
  const sourceExpired = !srcOffer || srcOffer.expiresWeek < state.week;

  if (sourceExpired || windowClosedForStandard) {
    const expireReason = sourceExpired
      ? `与 ${neg.clubName} 的谈判因源报价已过期自动关闭。`
      : `转会窗已关闭，与 ${neg.clubName} 的常规转会/租借谈判自动失效。`;
    state.activeNegotiation = null;
    messages.push(expireReason);
    pushNewsArticles(state, [
      {
        id: `news_neg_exp_${state.season}_${state.week}_${neg.clubId}`,
        season: state.season,
        week: state.week,
        voice: 'official',
        outletName: '转会窗口公告',
        headline: `谈判中止：${neg.clubName} 报价${sourceExpired ? '已过期失效' : '因关窗作废'}`,
        body: expireReason,
        tags: ['转会', '谈判', '失效'],
        isImportant: false,
      },
    ]);
  }
}

export interface SmartAdvanceResult {
  state: GameState;
  stopReason: AdvanceStopReason;
  weeksAdvanced: number;
  messages: string[];
}

function getOrCreateClubManager(state: GameState, club: ClubData, rng: SeededRNG): ManagerEntity {
  const found = Object.values(state.world.managers).find((m) => m.currentClubId === club.id);
  if (found) return found;

  const newId = createUniqueAutoManagerId(club.id, state.season, state.world.managers);
  const fallback: ManagerEntity = {
    id: newId,
    name: `${rng.pick(['卡洛斯', '马可', '托马斯', '安德烈'])}·${rng.pick(['罗西', '席尔瓦', '韦伯', '莫雷诺'])}`,
    nationality: club.countryCode,
    age: 46,
    reputation: clamp(club.reputation - 4, 45, 85),
    tacticalStyle: 'balanced',
    preferredFormation: '4-3-3',
    youthTrust: 62,
    strictness: 55,
    currentClubId: club.id,
    trustInPlayer: 52,
    seasonsWorkedTogether: 0,
    relationshipTag: '中立',
    formerClubIds: [],
    workedWithPlayer: true,
  };
  state.world.managers[fallback.id] = fallback;
  club.initialManagerId = fallback.id;
  return fallback;
}

function ensureWeekContext(state: GameState): WeekContext {
  if (
    !state.weekContext ||
    state.weekContext.season !== state.season ||
    state.weekContext.week !== state.week
  ) {
    state.weekContext = {
      season: state.season,
      week: state.week,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    };
  }
  return state.weekContext;
}

function ensureSchedulerBudget(state: GameState): SchedulerBudgetState {
  const preset: PacingPreset = state.autoStop.preset ?? 'balanced';
  const expectedKmMax = getKeyMatchBudgetMax(preset);
  if (!state.schedulerBudget || state.schedulerBudget.season !== state.season) {
    state.schedulerBudget = {
      season: state.season,
      aTierStopsUsed: 0,
      aTierBudgetMax: 7,
      lastATierStopWeek: -99,
      keyMatchesPausedUsed: 0,
      keyMatchesBudgetMax: expectedKmMax,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    };
  } else {
    if (state.schedulerBudget.keyMatchesPausedUsed === undefined) {
      state.schedulerBudget.keyMatchesPausedUsed = 0;
    }
    state.schedulerBudget.keyMatchesBudgetMax = expectedKmMax;
  }
  return state.schedulerBudget;
}

function getLastOrdinaryKeyMatchWeek(state: GameState): number {
  const rec = state.storyArcs['__sched_km__'];
  if (!rec || rec.flags.lastSeason !== state.season) return -99;
  return typeof rec.flags.lastWeek === 'number' ? rec.flags.lastWeek : -99;
}

function recordOrdinaryKeyMatchPause(state: GameState, budget: SchedulerBudgetState): void {
  budget.keyMatchesPausedUsed = (budget.keyMatchesPausedUsed ?? 0) + 1;
  state.storyArcs['__sched_km__'] = {
    arcId: '__sched_km__',
    stage: 1,
    completed: false,
    flags: { lastSeason: state.season, lastWeek: state.week },
    lastTriggeredSeason: state.season,
  };
}

function recordFormerClubId(player: PlayerState, clubId: string): void {
  if (!clubId) return;
  if (!player.formerClubIds) {
    player.formerClubIds = [];
  }
  if (!player.formerClubIds.includes(clubId)) {
    player.formerClubIds.push(clubId);
  }
}

function getCompetitionStatsKey(season: number, clubId: string, fixture: MatchFixture): string {
  return `${season}|${clubId}|${fixture.competitionId ?? fixture.competitionType}`;
}

function estimateWeeksUnemployed(state: GameState): number {
  return Math.max(0, state.week - 1);
}

function getTotalCareerAppearances(state: GameState): number {
  const past = state.seasonHistory.reduce((acc, s) => acc + s.appearances, 0);
  return past + state.player.currentSeasonStats.appearances;
}

function getSeasonsAtCurrentClub(state: GameState): number {
  const regClubId = getRegisteredClubId(state.player);
  if (!regClubId) return 0;
  let count = 1;
  for (let i = state.seasonHistory.length - 1; i >= 0; i--) {
    if (state.seasonHistory[i].clubId === regClubId) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

function getOpponentClub(state: GameState, fixture: MatchFixture): ClubData {
  const oppId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
  return state.world.clubs[oppId] ?? getCurrentClub(state);
}

// ============================================================================
// AUTHORITATIVE TRANSACTION 1: settleFixture
// Single source of truth for both fast-sim and live-match completion.
// Strictly looks up fixture by fixtureId in state.fixtures (JSON-safe & idempotent).
// ============================================================================

export function settleFixture(
  state: GameState,
  fixtureId: string,
  result: MatchResult,
  rng: SeededRNG,
  liveMeta?: FixtureLiveMeta,
): SettleFixtureResult {
  if (state.player.retired) {
    return {
      settled: false,
      messages: [],
      progressedFixtures: [],
      postMatchMedicalNote: null,
    };
  }
  const overrideFixture =
    liveMeta?.fixtureOverride ??
    (state.activeLiveMatch?.fixtureId === fixtureId ? state.activeLiveMatch.fixture : undefined);
  const fixture =
    state.fixtures.find((f) => f.id === fixtureId) ??
    (overrideFixture && isInternationalFixture(overrideFixture) ? overrideFixture : undefined);
  if (!fixture || fixture.played) {
    return {
      settled: false,
      messages: [],
      progressedFixtures: [],
      postMatchMedicalNote: null,
    };
  }

  const isIntl = isInternationalFixture(fixture);
  const { player } = state;
  const ps = result.playerStats;
  const messages: string[] = [];
  const weekCtx = ensureWeekContext(state);

  // ========================================================================
  // STRICTLY ISOLATED INTERNATIONAL BRANCH (#39-#47)
  // NEVER mutates club standings, club wages/bonuses/trophyBonus,
  // club promise tracker, club card buckets, or club cup eligibility!
  // ========================================================================
  if (isIntl) {
    if (weekCtx.completedFixtureIds.includes(fixture.id)) {
      return {
        settled: false,
        messages: [],
        progressedFixtures: [],
        postMatchMedicalNote: null,
      };
    }
    fixture.played = true;
    fixture.result = result;
    weekCtx.completedFixtureIds.push(fixture.id);

    const tour = state.pendingInternationalTournament ?? state.world.internationalTournament;
    if (tour) {
      const prevMatches = tour.playerMatches ?? 0;
      const prevGoals = tour.playerGoals ?? 0;
      const prevAssists = tour.playerAssists ?? 0;
      settleInternationalPlayerMatch(tour, fixture.id, result, rng, player.nationality);
      const boost = tour.calledUp ? computePlayerNationalBoost(player) : 0;
      advanceInternationalTournamentRound(tour, player.nationality, boost, rng);
      const deltaMatches = Math.max(0, tour.playerMatches - prevMatches);
      const deltaGoals = Math.max(0, tour.playerGoals - prevGoals);
      const deltaAssists = Math.max(0, tour.playerAssists - prevAssists);
      if (deltaMatches > 0) {
        player.nationalTeamCaps += deltaMatches;
        player.nationalTeamGoals += deltaGoals;
        player.nationalTeamAssists += deltaAssists;
        player.currentSeasonStats.nationalCaps += deltaMatches;
        player.currentSeasonStats.nationalGoals += deltaGoals;
        if (player.nationalTeamCaps === deltaMatches) {
          state.milestones.push({
            season: state.season,
            week: state.week,
            title: `完成国家队首秀`,
            detail: `代表 ${getCountrySafe(player.nationality).name} 出战 ${fixture.competitionName} ${fixture.roundName} 对阵 ${fixture.opponentName}。`,
            category: 'international',
          });
        }
      }
      state.world.internationalTournament = tour;
      if (state.pendingInternationalTournament) {
        state.pendingInternationalTournament = tour;
      }
    }

    if (ps.minutes > 0) {
      weekCtx.matchLoad += Math.round(ps.fatigueCost * 0.85);
      weekCtx.matchMinutes += ps.minutes;
      weekCtx.injectionExposure +=
        (ps.playedWithInjection ? 1 : 0) + Math.max(0, liveMeta?.injuryExposureAccumulated ?? 0);
      player.medical.condition = clamp(Math.round(player.medical.condition - ps.fatigueCost), 16, 100);
      const repDelta =
        (ps.rating >= 8.0 ? 1.1 : ps.rating >= 7.2 ? 0.45 : ps.rating < 6.0 ? -0.2 : 0.1) +
        (result.manOfTheMatch ? 0.5 : 0);
      player.reputation = clamp(Number((player.reputation + repDelta).toFixed(2)), 10, 99);
      const playerGoalsTeam = fixture.isHome ? result.homeGoals : result.awayGoals;
      const oppGoalsTeam = fixture.isHome ? result.awayGoals : result.homeGoals;
      player.morale = clamp(
        player.morale +
          (playerGoalsTeam > oppGoalsTeam ? 3 : playerGoalsTeam < oppGoalsTeam ? -3 : 0) +
          (result.manOfTheMatch ? 3 : 0),
        15,
        100,
      );

      // International discipline bucket ONLY
      if (!liveMeta?.wasSuspended && (ps.yellowCards > 0 || ps.redCard)) {
        const discRes = recordMatchDiscipline(
          player,
          fixture.competitionType,
          { yellowCards: ps.yellowCards, redCard: ps.redCard },
          `${fixture.competitionName} ${fixture.roundName}`,
        );
        if (discRes.suspendedAdded > 0 && discRes.reason) {
          messages.push(`国家队纪律处罚：${discRes.reason}。`);
          pushNewsArticles(state, [
            {
              id: `news_disc_intl_${fixture.id}`,
              season: state.season,
              week: state.week,
              voice: 'official',
              outletName: '赛事纪律委员会',
              headline: `国家队禁赛通知：${player.name} ${discRes.reason}`,
              body: `在 ${fixture.competitionName} ${fixture.roundName} 对阵 ${fixture.opponentName} 的比赛中，${player.name} ${discRes.reason}。`,
              tags: ['国家队', '停赛', '纪律'],
              isImportant: true,
            },
          ]);
        }
      }
    }

    const applyMoraleAndXp = liveMeta?.applyPendingMoraleAndXp ?? true;
    if (applyMoraleAndXp) {
      if (liveMeta?.pendingMoraleDelta) {
        player.morale = clamp(player.morale + liveMeta.pendingMoraleDelta, 15, 100);
      }
      if (liveMeta?.pendingTraitXp && liveMeta.pendingTraitXp.length > 0) {
        for (const xpItem of liveMeta.pendingTraitXp) {
          const evo = awardTraitXp(player, xpItem.traitId, xpItem.amount);
          if (evo.evolved && evo.notification) messages.push(evo.notification);
        }
      }
    }

    const medicalReview = evaluatePostMatchMedicalReview(
      player,
      {
        decision: liveMeta?.decision ?? (ps.playedWithInjection ? 'inject' : 'normal'),
        targetBodyPart: liveMeta?.targetBodyPart,
        baseRiskProb: liveMeta?.baseRiskProb,
        playedWithInjection: ps.playedWithInjection,
        minutesPlayed: ps.minutes,
        injuryExposureAccumulated: liveMeta?.injuryExposureAccumulated ?? 0,
      },
      rng,
      state.season,
      state.week,
    );
    if (medicalReview.note) messages.push(medicalReview.note);
    if (medicalReview.permanentLossNote) messages.push(medicalReview.permanentLossNote);
    if (medicalReview.aggravatedInjury) {
      state.milestones.push({
        season: state.season,
        week: state.week,
        title: `国家队赛事伤情：${medicalReview.aggravatedInjury.name}`,
        detail: medicalReview.note ?? `预计缺阵 ${medicalReview.aggravatedInjury.totalWeeks} 周。`,
        category: 'injury',
      });
    }

    // Record international landmark memories
    const scoreline = `${result.homeGoals}-${result.awayGoals}${
      result.penaltyShootout
        ? ` (点球 ${result.penaltyShootout.homePen}-${result.penaltyShootout.awayPen})`
        : result.extraTime
          ? ' (加时)'
          : ''
    }`;
    const oppCode = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
    if (liveMeta?.triggeredMemories && liveMeta.triggeredMemories.length > 0) {
      for (const tm of liveMeta.triggeredMemories) {
        recordCareerMemory(player, {
          id: `mem_${fixture.id}_${tm.tag}`,
          fixtureId: fixture.id,
          season: state.season,
          week: state.week,
          competitionId: fixture.competitionId ?? fixture.competitionType,
          competitionName: fixture.competitionName,
          opponentId: oppCode,
          opponentName: fixture.opponentName,
          minute: tm.minute,
          tag: tm.tag,
          scoreline,
          headline: tm.headline,
          importance: 5,
          consequenceIds: [fixture.id],
        });
      }
    }
    const isFinalIntl = isTrueSingleLegFinal(fixture);
    const intlWinnerCode = result.winnerTeamId;
    const playerCountryWon =
      intlWinnerCode === player.nationality ||
      (!intlWinnerCode &&
        (fixture.isHome
          ? result.homeGoals > result.awayGoals
          : result.awayGoals > result.homeGoals));
    if (ps.redCard && ps.minutes > 0) {
      recordCareerMemory(player, {
        id: `mem_${fixture.id}_red_card_heartbreak`,
        fixtureId: fixture.id,
        season: state.season,
        week: state.week,
        competitionId: fixture.competitionId ?? fixture.competitionType,
        competitionName: fixture.competitionName,
        opponentId: oppCode,
        opponentName: fixture.opponentName,
        minute: ps.minutes,
        tag: 'red_card_heartbreak',
        scoreline,
        headline: `${fixture.competitionName}${fixture.roundName}染红离场，遗憾无缘全场`,
        importance: isFinalIntl ? 5 : 4,
        consequenceIds: [fixture.id],
      });
    }
    if (isFinalIntl && playerCountryWon && ps.playedWithInjection && ps.minutes > 0) {
      const intlInjuredPart =
        state.activeLiveMatch?.injectionTargetPart ??
        player.medical.activeInjury?.bodyPart ??
        player.medical.lastRecoveredBodyPart ??
        undefined;
      recordCareerMemory(player, {
        id: `mem_${fixture.id}_injured_trophy`,
        fixtureId: fixture.id,
        season: state.season,
        week: state.week,
        competitionId: fixture.competitionId ?? fixture.competitionType,
        competitionName: fixture.competitionName,
        opponentId: oppCode,
        opponentName: fixture.opponentName,
        minute: result.extraTime ? 120 : 90,
        tag: 'injured_trophy',
        scoreline,
        headline: `带伤打封闭拼下 ${fixture.competitionName} 冠军！`,
        importance: 5,
        consequenceIds: [fixture.id],
        bodyPart: intlInjuredPart,
      });
    }

    if (tour && tour.completed) {
      awardInternationalChampionIfEligible(state, tour, messages);
    }

    messages.push(result.summaryLine);
    return {
      settled: true,
      messages,
      progressedFixtures: [],
      postMatchMedicalNote: medicalReview.note,
    };
  }

  const registeredClub = getRegisteredClub(state);
  if (!registeredClub) {
    return {
      settled: false,
      messages: [],
      progressedFixtures: [],
      postMatchMedicalNote: null,
    };
  }

  const club = registeredClub;
  const manager = getOrCreateClubManager(state, club, rng);
  const role = getRoleById(player.roleId);

  // 1. Mark authoritative fixture played & settle world tables/cups/continental idempotently
  fixture.played = true;
  fixture.result = result;
  const worldSettle = settleWorldMatchResult(
    state,
    fixture,
    result.homeGoals,
    result.awayGoals,
    rng,
    result.winnerTeamId,
  );

  // 2. Ensure week context and record fixture completion & ACWR match load
  if (!weekCtx.completedFixtureIds.includes(fixture.id)) {
    weekCtx.completedFixtureIds.push(fixture.id);
  }
  if (ps.minutes > 0) {
    weekCtx.matchLoad += Math.round(ps.fatigueCost * 0.95);
    weekCtx.matchMinutes += ps.minutes;
    weekCtx.injectionExposure +=
      (ps.playedWithInjection ? 1 : 0) + Math.max(0, liveMeta?.injuryExposureAccumulated ?? 0);
  }

  const playerGoalsTeam = fixture.isHome ? result.homeGoals : result.awayGoals;
  const oppGoalsTeam = fixture.isHome ? result.awayGoals : result.homeGoals;
  const playerWon = playerGoalsTeam > oppGoalsTeam;
  const matchOutcome: 'win' | 'draw' | 'loss' =
    playerGoalsTeam > oppGoalsTeam
      ? 'win'
      : playerGoalsTeam < oppGoalsTeam
        ? 'loss'
        : 'draw';

  // 3. Per-competition stats map (for accurate winter-exit medals & Ballon d'Or!)
  if (ps.minutes > 0) {
    if (!player.competitionStats) {
      player.competitionStats = {};
    }
    const compKey = getCompetitionStatsKey(state.season, club.id, fixture);
    const compId = fixture.competitionId ?? fixture.competitionType;
    const existingComp = player.competitionStats[compKey] ?? {
      season: state.season,
      clubId: club.id,
      clubName: club.name,
      competitionId: compId,
      competitionType: fixture.competitionType,
      appearances: 0,
      starts: 0,
      minutes: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      ratingSum: 0,
    };
    existingComp.appearances += 1;
    if (ps.started) existingComp.starts += 1;
    existingComp.minutes += ps.minutes;
    existingComp.goals += ps.goals;
    existingComp.assists += ps.assists;
    if (oppGoalsTeam === 0 && (player.position === 'GK' || player.position === 'CB')) {
      existingComp.cleanSheets += 1;
    }
    existingComp.ratingSum = Number((existingComp.ratingSum + ps.rating).toFixed(2));
    player.competitionStats[compKey] = existingComp;
  }

  // 4. Update season stats, bonuses, condition, reputation, trust, morale, traits & rivals
  const ss = player.currentSeasonStats;
  if (ps.minutes > 0) {
    const prevApps = ss.appearances;
    ss.appearances += 1;
    if (ps.started) ss.starts += 1;
    ss.minutes += ps.minutes;
    ss.goals += ps.goals;
    ss.assists += ps.assists;
    ss.xg = Number((ss.xg + ps.xg).toFixed(2));
    ss.xa = Number((ss.xa + ps.xa).toFixed(2));
    ss.avgRating = Number(((ss.avgRating * prevApps + ps.rating) / ss.appearances).toFixed(2));
    if (result.manOfTheMatch) ss.manOfTheMatch += 1;
    ss.yellowCards += ps.yellowCards;
    if (ps.redCard) ss.redCards += 1;
    if (oppGoalsTeam === 0 && (player.position === 'GK' || player.position === 'CB')) {
      ss.cleanSheets += 1;
    }

    // Appearance & goal/clean sheet bonuses
    const cleanSheetBonus =
      oppGoalsTeam === 0 && (player.position === 'GK' || player.position === 'CB')
        ? player.contract.goalBonus
        : 0;
    const matchBonusNet = Math.round(
      (player.contract.appearanceFee + ps.goals * player.contract.goalBonus + cleanSheetBonus) *
        (1 - player.contract.taxRate),
    );
    if (matchBonusNet > 0) {
      player.finance.balance += matchBonusNet;
      player.finance.careerEarningsNet += matchBonusNet;
    }

    // Condition & reputation update
    player.medical.condition = clamp(Math.round(player.medical.condition - ps.fatigueCost), 16, 100);
    const repDelta =
      (ps.rating >= 8.0 ? 0.9 : ps.rating >= 7.2 ? 0.35 : ps.rating < 6.0 ? -0.25 : 0.08) +
      (fixture.isKeyMatch && ps.rating >= 7.3 ? 0.6 : 0) +
      (result.manOfTheMatch ? 0.45 : 0);
    player.reputation = clamp(Number((player.reputation + repDelta).toFixed(2)), 10, 99);

    // Manager trust & morale from match performance
    const trustDelta =
      ps.rating >= 8.0 ? 4 : ps.rating >= 7.2 ? 2 : ps.rating < 5.8 ? -3 : 0;
    if (trustDelta !== 0) adjustManagerTrust(manager, trustDelta);
    player.morale = clamp(
      player.morale +
        (playerWon ? 2 : playerGoalsTeam === oppGoalsTeam ? 0 : -2) +
        (result.manOfTheMatch ? 3 : 0),
      15,
      100,
    );

    // Record debut milestone
    if (getTotalCareerAppearances(state) === 1) {
      state.milestones.push({
        season: state.season,
        week: state.week,
        title: `完成职业生涯首秀`,
        detail: `代表 ${club.name} 在${fixture.competitionName}迎战 ${fixture.opponentName}（评分 ${ps.rating.toFixed(1)}）。`,
        category: 'debut',
      });
    }

    // Imprint: clutch winner
    if (fixture.isKeyMatch && playerWon && (ps.goals >= 1 || result.manOfTheMatch)) {
      updateMediaPersonaAndImprints(player, {
        type: 'clutch_winner',
        season: state.season,
        clubId: club.id,
        clubName: club.name,
      });
    }

    // Natural Trait XP gain from playing well
    if (ps.rating >= 7.2 && player.traits.length > 0) {
      const targetTrait = rng.pick(player.traits);
      const evo = awardTraitXp(player, targetTrait.id, ps.rating >= 8.0 ? 12 : 6);
      if (evo.evolved && evo.notification) {
        messages.push(evo.notification);
      }
    }

    // Club discipline tracking (competition-isolated buckets)
    if (!liveMeta?.wasSuspended && (ps.yellowCards > 0 || ps.redCard)) {
      const discRes = recordMatchDiscipline(
        player,
        fixture.competitionType,
        { yellowCards: ps.yellowCards, redCard: ps.redCard },
        `${fixture.competitionName} vs ${fixture.opponentName}`,
      );
      if (discRes.suspendedAdded > 0 && discRes.reason) {
        messages.push(`纪律处罚：${discRes.reason}。`);
        pushNewsArticles(state, [
          {
            id: `news_disc_${fixture.id}`,
            season: state.season,
            week: state.week,
            voice: 'official',
            outletName: '赛事纪律公告',
            headline: `停赛处罚：${player.name} ${discRes.reason}`,
            body: `在 ${fixture.competitionName} ${fixture.roundName} 对阵 ${fixture.opponentName} 的比赛中，${player.name} ${discRes.reason}。`,
            tags: ['停赛', '纪律', fixture.competitionName],
            isImportant: true,
          },
        ]);
      }
    }

    // Rival head-to-head tracking (strictly with actual match minutes & outcome)
    const oppId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
    state.relationships = recordRivalHeadToHead(
      state.relationships,
      {
        opponentClubId: oppId,
        playerGoals: ps.goals,
        opponentTeamGoals: oppGoalsTeam,
        matchOutcome,
        playerMinutes: ps.minutes,
      },
      rng,
    );
  }

  // 5. Apply deferred live-match deltas exactly once
  if (liveMeta?.pendingTrustDelta) {
    adjustManagerTrust(manager, liveMeta.pendingTrustDelta);
  }
  const applyMoraleAndXp = liveMeta?.applyPendingMoraleAndXp ?? true;
  if (applyMoraleAndXp) {
    if (liveMeta?.pendingMoraleDelta) {
      player.morale = clamp(player.morale + liveMeta.pendingMoraleDelta, 15, 100);
    }
    if (liveMeta?.pendingTraitXp && liveMeta.pendingTraitXp.length > 0) {
      for (const xpItem of liveMeta.pendingTraitXp) {
        const evo = awardTraitXp(player, xpItem.traitId, xpItem.amount);
        if (evo.evolved && evo.notification) {
          messages.push(evo.notification);
        }
      }
    }
  }

  // 6. Delayed post-match medical review (injection & live high-exposure settlement)
  const medicalReview = evaluatePostMatchMedicalReview(
    player,
    {
      decision: liveMeta?.decision ?? (ps.playedWithInjection ? 'inject' : 'normal'),
      targetBodyPart: liveMeta?.targetBodyPart,
      baseRiskProb: liveMeta?.baseRiskProb,
      playedWithInjection: ps.playedWithInjection,
      minutesPlayed: ps.minutes,
      injuryExposureAccumulated: liveMeta?.injuryExposureAccumulated ?? 0,
    },
    rng,
    state.season,
    state.week,
  );
  if (medicalReview.note) {
    messages.push(medicalReview.note);
  }
  if (medicalReview.permanentLossNote) {
    messages.push(medicalReview.permanentLossNote);
  }
  if (medicalReview.aggravatedInjury) {
    state.milestones.push({
      season: state.season,
      week: state.week,
      title: `赛后复查确诊伤情：${medicalReview.aggravatedInjury.name}`,
      detail: medicalReview.note ?? `预计缺阵 ${medicalReview.aggravatedInjury.totalWeeks} 周。`,
      category: 'injury',
    });
  }

  // 7. Cup / Continental Final instant victory fact, milestone & news (unified eligibility!)
  const isFinalMatch = isTrueSingleLegFinal(fixture);
  if (
    isFinalMatch &&
    worldSettle.winnerClubId === club.id &&
    (fixture.competitionType === 'domestic_cup' ||
      fixture.competitionType === 'ucl' ||
      fixture.competitionType === 'uel' ||
      fixture.competitionType === 'uecl' ||
      fixture.competitionType === 'libertadores' ||
      fixture.competitionType === 'afc_cl')
  ) {
    const compTitle = fixture.competitionName;
    const compId = fixture.competitionId ?? fixture.competitionType;
    const league = state.world.leagues[club.leagueId];
    const eligibility = getTrophyEligibility(
      player,
      club.id,
      compId,
      fixture.competitionType,
      league,
    );
    const trophyId =
      fixture.competitionType === 'domestic_cup'
        ? `tr_cup_${club.countryCode}_${state.season}`
        : `tr_cont_${fixture.competitionType}_${state.season}`;

    if (eligibility.eligible) {
      const isAdded = grantPlayerTrophyOnce(state, {
        id: trophyId,
        season: state.season,
        name: `${formatSeasonLabel(state.season)} ${compTitle}`,
        competitionType: fixture.competitionType,
        clubName: club.name,
        tier:
          fixture.competitionType === 'ucl'
            ? 'legendary'
            : fixture.competitionType === 'domestic_cup'
              ? 'minor'
              : 'major',
      });
      if (isAdded) {
        settleTrophyBonusOnce(state, {
          trophyId,
          clubId: club.id,
          competitionType: fixture.competitionType,
          trophyName: compTitle,
        });
        state.milestones.push({
          season: state.season,
          week: state.week,
          title: `勇夺 ${compTitle} 冠军！`,
          detail: `随 ${club.name} 在决赛中力克 ${fixture.opponentName}（${result.homeGoals}-${result.awayGoals}）捧杯！`,
          category: 'trophy',
        });
        pushNewsArticles(state, [
          {
            id: `news_cup_win_${trophyId}`,
            season: state.season,
            week: state.week,
            voice: 'official',
            outletName: '决赛现场快报',
            headline: `冠军加冕！${club.name} 问鼎 ${formatSeasonLabel(state.season)} ${compTitle}`,
            body: `${club.name} 在决赛中击败 ${fixture.opponentName}（${result.homeGoals}-${result.awayGoals}），${ps.minutes > 0 ? `${player.name} 出场 ${ps.minutes} 分钟并获评 ${ps.rating.toFixed(1)} 分。` : `${player.name} 本赛季该项赛事出场 ${eligibility.appearances} 次，正式获得个人冠军奖牌！`}`,
            tags: ['冠军', '决赛', compTitle],
            isImportant: true,
          },
        ]);
        messages.push(`冠军时刻！随 ${club.name} 捧起 ${compTitle} 冠军奖杯！`);
      }
    } else {
      // Did NOT meet appearance eligibility -> NO personal trophy! Team celebration news only.
      pushNewsArticles(state, [
        {
          id: `news_cup_witness_${trophyId}`,
          season: state.season,
          week: state.week,
          voice: 'official',
          outletName: '决赛现场快报',
          headline: `随队见证夺冠！${club.name} 问鼎 ${compTitle}（未获个人奖牌资格）`,
          body: `${club.name} 在决赛中力克 ${fixture.opponentName}（${result.homeGoals}-${result.awayGoals}）夺冠。由于 ${player.name} 本赛季该赛事出场 ${eligibility.appearances}/${eligibility.required} 次，未获个人奖牌资格，仅随队见证球队荣耀时刻。`,
          tags: ['冠军', '决赛', '未获资格', compTitle],
          isImportant: true,
        },
      ]);
      messages.push(
        `${club.name} 夺得 ${compTitle} 冠军，但你本季该赛事出场 ${eligibility.appearances}/${eligibility.required} 次，未获个人奖牌资格。`,
      );
    }
  }

  // 7b. Record landmark club career memories (#59)
  const memOppId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
  const memScoreline = `${result.homeGoals}-${result.awayGoals}${
    result.penaltyShootout
      ? ` (点球 ${result.penaltyShootout.homePen}-${result.penaltyShootout.awayPen})`
      : result.extraTime
        ? ' (加时)'
        : ''
  }`;
  if (liveMeta?.triggeredMemories && liveMeta.triggeredMemories.length > 0) {
    for (const tm of liveMeta.triggeredMemories) {
      recordCareerMemory(player, {
        id: `mem_${fixture.id}_${tm.tag}`,
        fixtureId: fixture.id,
        season: state.season,
        week: state.week,
        competitionId: fixture.competitionId ?? fixture.competitionType,
        competitionName: fixture.competitionName,
        opponentId: memOppId,
        opponentName: fixture.opponentName,
        minute: tm.minute,
        tag: tm.tag,
        scoreline: memScoreline,
        headline: tm.headline,
        importance: Math.min(5, Math.max(3, fixture.importance)) as 1 | 2 | 3 | 4 | 5,
        consequenceIds: [fixture.id],
      });
    }
  }
  if (isFinalMatch && playerWon && ps.minutes > 0 && (ps.goals >= 1 || result.manOfTheMatch)) {
    recordCareerMemory(player, {
      id: `mem_${fixture.id}_final_winner`,
      fixtureId: fixture.id,
      season: state.season,
      week: state.week,
      competitionId: fixture.competitionId ?? fixture.competitionType,
      competitionName: fixture.competitionName,
      opponentId: memOppId,
      opponentName: fixture.opponentName,
      minute: result.extraTime ? 120 : 90,
      tag: 'final_winner',
      scoreline: memScoreline,
      headline: `${fixture.competitionName}决赛制胜，助 ${club.name} 捧起冠军奖杯`,
      importance: 5,
      consequenceIds: [fixture.id],
    });
  }
  if (isFinalMatch && playerWon && ps.playedWithInjection && ps.minutes > 0) {
    const injuredPart =
      state.activeLiveMatch?.injectionTargetPart ??
      player.medical.activeInjury?.bodyPart ??
      player.medical.lastRecoveredBodyPart ??
      undefined;
    recordCareerMemory(player, {
      id: `mem_${fixture.id}_injured_trophy`,
      fixtureId: fixture.id,
      season: state.season,
      week: state.week,
      competitionId: fixture.competitionId ?? fixture.competitionType,
      competitionName: fixture.competitionName,
      opponentId: memOppId,
      opponentName: fixture.opponentName,
      minute: result.extraTime ? 120 : 90,
      tag: 'injured_trophy',
      scoreline: memScoreline,
      headline: `带伤打封闭出战决赛，随 ${club.name} 浴血夺冠`,
      importance: 5,
      consequenceIds: [fixture.id],
      bodyPart: injuredPart,
    });
  }
  if (ps.redCard && ps.minutes > 0 && (isFinalMatch || fixture.isKeyMatch)) {
    recordCareerMemory(player, {
      id: `mem_${fixture.id}_red_card_heartbreak`,
      fixtureId: fixture.id,
      season: state.season,
      week: state.week,
      competitionId: fixture.competitionId ?? fixture.competitionType,
      competitionName: fixture.competitionName,
      opponentId: memOppId,
      opponentName: fixture.opponentName,
      minute: ps.minutes,
      tag: 'red_card_heartbreak',
      scoreline: memScoreline,
      headline: `${fixture.competitionName}${fixture.roundName}领到红牌离场，留下苦涩遗憾`,
      importance: isFinalMatch ? 5 : 4,
      consequenceIds: [fixture.id],
    });
  }
  if (
    !fixture.isHome &&
    (player.formerClubIds ?? []).includes(fixture.homeClubId) &&
    fixture.homeClubId !== club.id &&
    ps.minutes > 0
  ) {
    recordCareerMemory(player, {
      id: `mem_${fixture.id}_former_club_away`,
      fixtureId: fixture.id,
      season: state.season,
      week: state.week,
      competitionId: fixture.competitionId ?? fixture.competitionType,
      competitionName: fixture.competitionName,
      opponentId: fixture.homeClubId,
      opponentName: fixture.opponentName,
      minute: ps.minutes,
      tag: 'former_club_away',
      scoreline: memScoreline,
      headline: `重返旧主 ${fixture.opponentName} 主场（${memScoreline}）${ps.goals > 0 ? `并攻破老东家球门` : ''}`,
      importance: ps.goals > 0 ? 4 : 3,
      consequenceIds: [fixture.id],
    });
  }

  // 8. Growth sovereignty driven by playing time!
  const growth = applyMatchAndTrainingGrowth(
    player,
    ps,
    club.youthFacility,
    rng,
    role?.attrWeights,
  );
  ss.endOvr = player.ovr;

  // 9. Squad status promise tracker (excludes injury / medical rest / suspension)
  const eligible =
    !liveMeta?.wasSuspended &&
    !(Boolean(player.medical.activeInjury) && ps.minutes === 0) &&
    liveMeta?.decision !== 'rest';
  if (fixture.competitionType === 'league' || fixture.importance >= 3) {
    const promiseRes = updateSquadPromiseTracker(player, {
      started: ps.started,
      playedMinutes: ps.minutes,
      eligible,
      currentWeek: state.week,
    });
    if (promiseRes.unlockedJustifiedTransfer && promiseRes.message) {
      messages.push(promiseRes.message);
    }
  }

  // 10. Recalculate market value & scout report accuracy
  recalculatePlayerOvrAndMarketValue(player, club.reputation, role?.attrWeights);
  updateScoutReportAccuracy(player, getTotalCareerAppearances(state));

  // 11. Press articles for key matches or standout nights
  if (
    fixture.isKeyMatch ||
    ps.goals >= 2 ||
    result.manOfTheMatch ||
    ps.redCard ||
    ps.playedWithInjection
  ) {
    appendMatchPressNews(state, fixture, result, rng);
  }

  if (growth.ovrAfter > growth.ovrBefore) {
    messages.push(
      `能力跃升！你的综合实力提升至 ${growth.ovrAfter} (+${growth.ovrAfter - growth.ovrBefore})。`,
    );
  }
  messages.push(result.summaryLine);

  return {
    settled: true,
    messages,
    progressedFixtures: worldSettle.progressedFixtures,
    postMatchMedicalNote: medicalReview.note,
  };
}

// ============================================================================
// AUTHORITATIVE TRANSACTION 2: changeClubRegistration
// Unified handler for transfer, loan, loan_buyout, loan_return,
// bosman_join, and free_agent_signing.
// ============================================================================

export function activatePreSignedContract(
  state: GameState,
  rng: SeededRNG,
): { activated: boolean; movedToClubId: string; messages: string[]; rejected?: boolean } {
  if (state.player.retired) {
    return {
      activated: false,
      movedToClubId: state.player.clubId,
      messages: ['球员已退役，无法激活预合同。'],
      rejected: true,
    };
  }
  const preSigned = state.player.preSignedContract;
  if (!preSigned) {
    return {
      activated: false,
      movedToClubId: state.player.clubId,
      messages: ['当前没有待生效的博斯曼预合同。'],
      rejected: true,
    };
  }
  if (state.season < preSigned.startSeason) {
    return {
      activated: false,
      movedToClubId: state.player.clubId,
      messages: [`博斯曼预合同将于 ${formatSeasonLabel(preSigned.startSeason)} 赛季正式生效，当前不可提前激活。`],
      rejected: true,
    };
  }
  if (!state.world.clubs[preSigned.clubId]) {
    return {
      activated: false,
      movedToClubId: state.player.clubId,
      messages: [`预合同目标俱乐部（${preSigned.clubId}）不存在，无法完成注册。`],
      rejected: true,
    };
  }
  // Strictly use locked preSigned contract terms — never accept external overrides!
  const lockedTerms: ContractTerms = { ...preSigned };
  const res = performClubRegistrationChange(
    state,
    {
      kind: 'bosman_join',
      targetClubId: lockedTerms.clubId,
      agreedTerms: lockedTerms,
      reason: 'bosman_activation',
    },
    rng,
    true,
  );
  if (res.rejected) {
    return { activated: false, movedToClubId: res.movedToClubId, messages: res.messages, rejected: true };
  }
  state.player.preSignedContract = null;
  return { activated: true, movedToClubId: res.movedToClubId, messages: res.messages };
}

export function changeClubRegistration(
  state: GameState,
  payload: ClubRegistrationChangePayload,
  rng: SeededRNG,
): { messages: string[]; movedToClubId: string; rejected?: boolean } {
  return performClubRegistrationChange(state, payload, rng, false);
}

function performClubRegistrationChange(
  state: GameState,
  payload: ClubRegistrationChangePayload,
  rng: SeededRNG,
  allowBosmanActivation: boolean,
): { messages: string[]; movedToClubId: string; rejected?: boolean } {
  if (state.player.retired) {
    return {
      messages: ['球员已退役，无法变更俱乐部注册。'],
      movedToClubId: state.player.clubId,
      rejected: true,
    };
  }
  const preSigned = state.player.preSignedContract;
  if (preSigned && !allowBosmanActivation) {
    return {
      messages: ['已签署博斯曼预合同，仅可由系统在生效赛季通过 activatePreSignedContract 以原锁定条款激活。'],
      movedToClubId: state.player.clubId,
      rejected: true,
    };
  }
  const { player, world } = state;
  const targetClub = world.clubs[payload.targetClubId];
  if (!targetClub) {
    return {
      messages: [`目标俱乐部不存在：${payload.targetClubId}，拒绝办理伪加盟注册。`],
      movedToClubId: state.player.clubId,
      rejected: true,
    };
  }
  const regClub = getRegisteredClub(state);
  const oldClub = regClub ?? getCurrentClub(state);
  // Wave 9D-2 (#99): Evaluate emergent career path BEFORE mutating clubId;
  // only permanent club-to-club transfers (transfer / bosman_join) when moving to a different club
  // may apply the non-stacking elite_nomad arrival support floor.
  const preMoveLockerProfile =
    !state.player.retired &&
    !state.player.isFreeAgent &&
    regClub &&
    targetClub.id !== regClub.id &&
    (payload.kind === 'transfer' || payload.kind === 'bosman_join')
      ? getCareerPathLockerRoomProfile(state, 0)
      : null;
  const targetLeague = world.leagues[targetClub.leagueId];
  const targetCountry = getCountrySafe(targetClub.countryCode);
  const role = getRoleById(player.roleId);
  const messages: string[] = [];
  const feeMillion = (payload.transferFee ?? payload.loanBuyFee ?? 0) / 1_000_000;
  const isLoan = payload.kind === 'loan';
  const movedToRival = regClub ? regClub.rivals.includes(targetClub.id) : false;

  // Archive partial season stats when moving mid-season after making appearances
  if (player.currentSeasonStats.appearances >= 1 && player.currentSeasonStats.season === state.season) {
    const alreadyArchived = state.seasonHistory.some(
      (s) =>
        s.season === player.currentSeasonStats.season &&
        s.clubId === player.currentSeasonStats.clubId &&
        s.appearances === player.currentSeasonStats.appearances,
    );
    if (!alreadyArchived) {
      state.seasonHistory.push({ ...player.currentSeasonStats });
    }
  }

  // Always preserve real former club history (deduplicated)
  if (regClub) {
    player.lastClubId = regClub.id;
    recordFormerClubId(player, regClub.id);
  }
  recordFormerClubId(player, targetClub.id);

  const rawTerms: ContractTerms = payload.agreedTerms
    ? { ...payload.agreedTerms }
    : player.parentContract && payload.kind === 'loan_return'
      ? { ...player.parentContract }
      : { ...player.contract };

  const normalizedTerms: ContractTerms = {
    ...rawTerms,
    clubId: targetClub.id,
    taxRate: targetCountry.taxRate,
    weeklyWageNet: computeNetWage(rawTerms.weeklyWageGross, targetCountry.taxRate),
  };

  if (payload.kind === 'loan') {
    // Freeze parent club contract preserving absolute endSeason!
    player.parentContract = {
      ...player.contract,
      clubId: oldClub.id,
      isLoan: false,
      parentClubId: undefined,
    };
    player.clubId = targetClub.id;
    player.isFreeAgent = false;
    player.contract = {
      ...normalizedTerms,
      isLoan: true,
      parentClubId: oldClub.id,
      loanOptionType: payload.loanOptionType ?? 'pure',
      loanBuyFee: payload.loanBuyFee ?? 0,
    };
  } else if (payload.kind === 'loan_buyout') {
    player.parentContract = null;
    player.preSignedContract = null;
    player.clubId = targetClub.id;
    player.isFreeAgent = false;
    player.contract = {
      ...normalizedTerms,
      isLoan: false,
      parentClubId: undefined,
      loanOptionType: undefined,
      loanBuyFee: undefined,
    };
  } else if (payload.kind === 'loan_return') {
    const frozenParent = player.parentContract;
    player.parentContract = null;
    player.clubId = targetClub.id;
    player.isFreeAgent = false;
    const preservedEnd = frozenParent
      ? frozenParent.endSeason
      : Math.max(state.season - 1, player.contract.endSeason);
    const parentGross = frozenParent?.weeklyWageGross ?? rawTerms.weeklyWageGross;
    player.contract = {
      ...(frozenParent ?? normalizedTerms),
      clubId: targetClub.id,
      taxRate: targetCountry.taxRate,
      weeklyWageGross: parentGross,
      weeklyWageNet: computeNetWage(parentGross, targetCountry.taxRate),
      isLoan: false,
      parentClubId: undefined,
      loanOptionType: undefined,
      loanBuyFee: undefined,
      endSeason: preservedEnd,
      years: Math.max(0, preservedEnd - state.season + 1),
    };
  } else {
    // transfer | bosman_join | free_agent_signing
    player.parentContract = null;
    player.preSignedContract = null;
    player.clubId = targetClub.id;
    player.isFreeAgent = false;
    player.contract = {
      ...normalizedTerms,
      isLoan: false,
      parentClubId: undefined,
      loanOptionType: undefined,
      loanBuyFee: undefined,
    };
  }

  if (payload.bonusNet && payload.bonusNet > 0) {
    player.finance.balance += payload.bonusNet;
    player.finance.careerEarningsNet += payload.bonusNet;
  }

  if (targetLeague) {
    player.currentSeasonStats = createEmptySeasonStats(
      state.season,
      player.age,
      targetClub,
      targetLeague,
      isLoan,
    );
    player.currentSeasonStats.endOvr = player.ovr;
  }

  // Reset locker room support/tier/promises on club change (preserve media reputation & imprints!)
  if (payload.kind !== 'loan_buyout') {
    const arrivalSupport =
      preMoveLockerProfile && preMoveLockerProfile.arrivalSupportFloor > 0
        ? Math.max(46, preMoveLockerProfile.arrivalSupportFloor)
        : 46;
    player.lockerRoom = {
      ...player.lockerRoom,
      factions: normalizeFactionInfluences(player.lockerRoom.factions),
      tier:
        normalizedTerms.squadStatus === 'key_player' ||
        normalizedTerms.squadStatus === 'first_team'
          ? 'regular'
          : 'fringe',
      dressingRoomSupport: arrivalSupport,
      promiseTracker: {
        promisedStatus: normalizedTerms.squadStatus,
        actualStartRatio: 0,
        matchesEvaluated: 0,
        eligibleMatches: 0,
        consecutiveWeeksBroken: 0,
        justifiedTransferUnlocked: false,
        transferRequested: false,
      },
    };
  } else {
    player.lockerRoom.promiseTracker.promisedStatus = normalizedTerms.squadStatus;
    player.lockerRoom.promiseTracker.justifiedTransferUnlocked = false;
    player.lockerRoom.promiseTracker.transferRequested = false;
  }

  // Oathbreaker / mercenary imprint checks for permanent moves
  if (
    payload.kind === 'transfer' ||
    payload.kind === 'bosman_join' ||
    payload.kind === 'free_agent_signing'
  ) {
    if (movedToRival && payload.kind !== 'free_agent_signing') {
      const res = updateMediaPersonaAndImprints(player, {
        type: 'join_arch_rival',
        season: state.season,
        clubId: oldClub.id,
        clubName: oldClub.name,
        targetClubId: targetClub.id,
        rivalsOfLoyaltyClub: oldClub.rivals,
      });
      if (res.flippedImprint) {
        messages.push(`舆论地震！你转投死敌 ${targetClub.name}，印记翻转为「背誓者」！`);
      }
    } else if (targetLeague && targetLeague.rules.wagePremiumMultiplier >= 1.6) {
      updateMediaPersonaAndImprints(player, {
        type: 'mercenary_move',
        season: state.season,
        clubId: targetClub.id,
        clubName: targetClub.name,
      });
    }
  }

  // Transfer log & milestones
  if (payload.kind !== 'loan' && payload.kind !== 'loan_return') {
    state.world.transferLog = [
      {
        season: state.season,
        week: state.week,
        playerName: player.name,
        fromClubName: payload.kind === 'free_agent_signing' ? '自由球员' : oldClub.name,
        toClubName: targetClub.name,
        feeMillion: Number(feeMillion.toFixed(1)),
        isPlayer: true,
      },
      ...state.world.transferLog,
    ].slice(0, 60);
  }

  const milestoneTitle =
    payload.kind === 'loan'
      ? `租借加盟 ${targetClub.name}`
      : payload.kind === 'loan_buyout'
        ? `正式买断加盟 ${targetClub.name}`
        : payload.kind === 'loan_return'
          ? `结束租借返回 ${targetClub.name}`
          : payload.kind === 'bosman_join'
            ? `博斯曼自由加盟 ${targetClub.name}`
            : payload.kind === 'free_agent_signing'
              ? `自由身签约 ${targetClub.name}`
              : `转会加盟 ${targetClub.name}`;

  state.milestones.push({
    season: state.season,
    week: state.week,
    title: milestoneTitle,
    detail:
      payload.kind === 'loan'
        ? `从 ${oldClub.name} 租借至 ${targetClub.name} 寻求更多出场机会。`
        : payload.kind === 'loan_return'
          ? `租借期满，重返母队 ${targetClub.name}。`
          : payload.kind === 'free_agent_signing'
            ? `结束自由身状态，免签加盟 ${targetClub.name}。`
            : `以 ${feeMillion > 0 ? `€${feeMillion.toFixed(1)}M` : '自由身'} 从 ${oldClub.name} 加盟 ${targetClub.name}。`,
    category: 'transfer',
  });

  // Seamlessly splice remaining unplayed fixtures for the new club
  // WITHOUT resetting new league progress or dropping current-week unplayed fixtures!
  const remainingNewFixtures = buildPlayerRemainingFixturesForClub(
    state,
    targetClub.id,
    state.week,
    rng.fork('new_club_fx'),
  );
  const playedFixtures = state.fixtures.filter((f) => f.played);
  const seenIds = new Set(playedFixtures.map((f) => f.id));
  const merged = [...playedFixtures];
  for (const fx of remainingNewFixtures) {
    if (!seenIds.has(fx.id)) {
      merged.push(fx);
      seenIds.add(fx.id);
    }
  }
  state.fixtures = merged.sort((a, b) => a.week - b.week || b.importance - a.importance);

  // Sync manager (uses createUniqueAutoManagerId internally!) & relationships
  const newMgr = getOrCreateClubManager(state, targetClub, rng);
  if (!newMgr.workedWithPlayer) {
    newMgr.workedWithPlayer = true;
    newMgr.trustInPlayer = clamp(
      54 + (normalizedTerms.squadStatus === 'key_player' ? 14 : 6),
      40,
      80,
    );
    newMgr.relationshipTag = deriveManagerRelationTag(
      newMgr.trustInPlayer,
      newMgr.seasonsWorkedTogether,
    );
  }
  if (payload.kind !== 'loan_buyout') {
    syncClubRelationships(state, targetCountry, rng.fork('new_club_rels'));
  }

  state.pendingOffers = [];
  recalculatePlayerOvrAndMarketValue(player, targetClub.reputation, role?.attrWeights);

  if (payload.kind !== 'loan_return') {
    appendTransferOrContractNews(
      state,
      {
        kind:
          payload.kind === 'loan'
            ? 'loan'
            : payload.kind === 'bosman_join'
              ? 'bosman'
              : 'transfer',
        fromClubName: payload.kind === 'free_agent_signing' ? '自由身' : oldClub.name,
        toClubName: targetClub.name,
        feeMillion: Number(feeMillion.toFixed(1)),
        weeklyWageGross: normalizedTerms.weeklyWageGross,
        years: Math.max(1, normalizedTerms.years),
        squadStatusLabel: SQUAD_STATUS_META[normalizedTerms.squadStatus].label,
      },
      rng,
    );
  }

  messages.push(`${milestoneTitle}！`);
  return { messages, movedToClubId: targetClub.id };
}

// ============================================================================
// AUTHORITATIVE TRANSACTION 3: completeWeek
// Runs training, ACWR load (consuming weekContext.matchLoad exactly once),
// finances, and global world week simulation.
// ============================================================================

export function completeWeek(state: GameState, rng: SeededRNG): CompleteWeekResult {
  if (state.player.retired) {
    return { trainingRes: null, messages: ['球员已退役，停止周度推进。'] };
  }
  const { player } = state;
  const registeredClub = getRegisteredClub(state);
  const country = registeredClub
    ? getCountrySafe(registeredClub.countryCode)
    : getCountrySafe(player.nationality);
  const role = getRoleById(player.roleId);
  const weekCtx = ensureWeekContext(state);
  const messages: string[] = [];

  let trainingRes: WeeklyTrainingResult | null = null;
  if (!weekCtx.trainingSettled) {
    const facilityLevel = registeredClub ? registeredClub.youthFacility : 55;
    trainingRes = processWeeklyTrainingAndLoad(
      player,
      weekCtx.matchLoad,
      facilityLevel,
      rng,
      role?.attrWeights,
      state.season,
      state.week,
    );
    weekCtx.trainingSettled = true;

    if (trainingRes.warnings.length > 0) {
      messages.push(...trainingRes.warnings);
    }
    if (trainingRes.newInjury) {
      state.milestones.push({
        season: state.season,
        week: state.week,
        title: `遭遇伤病：${trainingRes.newInjury.name}`,
        detail: `预计缺阵 ${trainingRes.newInjury.totalWeeks} 周（本周负荷 ACWR ${trainingRes.acwr.toFixed(2)}）。`,
        category: 'injury',
      });
    }
  }

  // Weekly personal finance & ratchet living expenses (deducted even when free agent!)
  updateWeeklyFinances(player, country.commercialMarket, rng);

  // Global world week simulation (all 21 leagues, domestic cups & continental)
  simulateWorldWeek(state, rng);

  // Prune expired offers & invalidate stale negotiations even when called directly
  pruneExpiredOffersAndNegotiation(state, messages);

  return { trainingRes, messages };
}

// ============================================================================
// Apply Transfer / Renewal / Loan Deal (delegating to changeClubRegistration)
// ============================================================================

function executeSignedContract(
  state: GameState,
  session: NegotiationSession,
  agreedTerms: ContractTerms,
  rng: SeededRNG,
  messages: string[],
): void {
  if (state.player.retired) return;
  const { player, world } = state;
  const regClub = getRegisteredClub(state);
  const oldClub = regClub ?? getCurrentClub(state);
  const targetClub = world.clubs[session.clubId] ?? oldClub;
  const targetCountry = getCountrySafe(targetClub.countryCode);
  const role = getRoleById(player.roleId);

  const normalizedYears = Math.max(1, Math.round(agreedTerms.years));
  const normalizedTerms: ContractTerms = {
    ...agreedTerms,
    clubId: targetClub.id,
    years: normalizedYears,
    endSeason: calculateContractEndSeason(agreedTerms.startSeason, normalizedYears),
    taxRate: targetCountry.taxRate,
    weeklyWageNet: computeNetWage(agreedTerms.weeklyWageGross, targetCountry.taxRate),
  };

  // Signing bonus after agent commission & tax
  const agentCut = clamp(normalizedTerms.agentFeePercent, 0, 20) / 100;
  const bonusNet = Math.round(
    normalizedTerms.signingBonus * (1 - agentCut) * (1 - normalizedTerms.taxRate * 0.5),
  );

  if (session.type === 'bosman') {
    player.preSignedContract = normalizedTerms;
    player.finance.balance += bonusNet;
    player.finance.careerEarningsNet += bonusNet;
    // Atomically clear ALL mutually exclusive Bosman / transfer / loan offers & pendingLoanBuyout!
    state.pendingOffers = state.pendingOffers.filter(
      (o) =>
        o.id !== session.offerId &&
        o.type !== 'bosman' &&
        o.type !== 'transfer' &&
        o.type !== 'loan',
    );
    state.pendingLoanBuyout = null;
    appendTransferOrContractNews(
      state,
      {
        kind: 'bosman',
        fromClubName: oldClub.name,
        toClubName: targetClub.name,
        weeklyWageGross: normalizedTerms.weeklyWageGross,
        years: normalizedTerms.years,
        squadStatusLabel: SQUAD_STATUS_META[normalizedTerms.squadStatus].label,
      },
      rng,
    );
    messages.push(`博斯曼预合同签署成功！下赛季你将自由身加盟 ${targetClub.name}。`);
    return;
  }

  if (session.type === 'renewal') {
    player.contract = normalizedTerms;
    player.isFreeAgent = false;
    player.lockerRoom.promiseTracker = {
      promisedStatus: normalizedTerms.squadStatus,
      actualStartRatio: player.lockerRoom.promiseTracker.actualStartRatio,
      matchesEvaluated: 0,
      eligibleMatches: 0,
      consecutiveWeeksBroken: 0,
      justifiedTransferUnlocked: false,
      transferRequested: false,
    };
    player.finance.balance += bonusNet;
    player.finance.careerEarningsNet += bonusNet;
    const mgr = getOrCreateClubManager(state, oldClub, rng);
    adjustManagerTrust(mgr, 6);
    appendTransferOrContractNews(
      state,
      {
        kind: 'renewal',
        fromClubName: oldClub.name,
        toClubName: oldClub.name,
        weeklyWageGross: normalizedTerms.weeklyWageGross,
        years: normalizedTerms.years,
        squadStatusLabel: SQUAD_STATUS_META[normalizedTerms.squadStatus].label,
      },
      rng,
    );
    recalculatePlayerOvrAndMarketValue(player, oldClub.reputation, role?.attrWeights);
    messages.push(`续约成功！你与 ${oldClub.name} 续约 ${normalizedTerms.years} 年。`);
    return;
  }

  // Permanent transfer, loan, or free agent signing -> unified transaction!
  const matchedOffer = session.offerId
    ? state.pendingOffers.find((o) => o.id === session.offerId)
    : undefined;
  const regKind: ClubRegistrationChangePayload['kind'] =
    session.type === 'loan'
      ? 'loan'
      : player.isFreeAgent || matchedOffer?.acquisitionRoute === 'free_agent'
        ? 'free_agent_signing'
        : 'transfer';

  const res = changeClubRegistration(
    state,
    {
      kind: regKind,
      targetClubId: targetClub.id,
      agreedTerms: normalizedTerms,
      transferFee: session.transferFee,
      loanOptionType: session.loanOptionType,
      loanBuyFee: session.loanBuyFee,
      bonusNet,
      offerId: session.offerId,
    },
    rng,
  );
  messages.push(...res.messages);
}

// ============================================================================
// Season End Resolution & Summary Construction
// ============================================================================

function endSeasonAndBuildSummary(state: GameState, rng: SeededRNG): void {
  const { player, world, season } = state;
  const regClub = getRegisteredClub(state);
  const club = regClub ?? getCurrentClub(state);
  const league = world.leagues[club.leagueId];
  const role = getRoleById(player.roleId);

  const attrsBefore: CoreAttributes = { ...player.attributes };
  const ovrBefore = player.ovr;

  // 0. Increment current club manager tenure BEFORE simulateManagerCarousel runs!
  if (regClub) {
    const curMgr = Object.values(world.managers).find((m) => m.currentClubId === regClub.id);
    if (curMgr) {
      curMgr.seasonsWorkedTogether += 1;
      curMgr.relationshipTag = deriveManagerRelationTag(
        curMgr.trustInPlayer,
        curMgr.seasonsWorkedTogether,
      );
    }
  }

  // 0b. Age persistent NPCs & promote eligible retiring veteran mentors into real ManagerEntity (#78)
  if (!player.retired) {
    for (const rel of state.relationships) {
      if (!rel.retiredToManagerId) {
        rel.age += 1;
      }
    }
    const promotedEchoes = promoteRetiringMentorsToManagers(state);
    for (const echo of promotedEchoes) {
      pushNewsArticles(state, [
        {
          id: `news_mentor_mgr_${echo.id}_${season}`,
          season,
          week: state.week,
          voice: 'official',
          outletName: '欧洲教练协会通告',
          headline: `薪火延续！昔日导师 ${echo.sourceNpcName ?? ''} 正式挂靴转型职业主帅`,
          body: echo.echoSummary,
          tags: ['因果回响', '主帅转型'],
          isImportant: true,
        },
      ]);
    }
  }

  // 1. World end-of-season simulation (leagues, cups, continental, NT, awards, P/R, managers)
  const worldRes = processSeasonEndWorld(state, rng);

  // 1b. Evaluate optional/mandatory loan buyout decision for season rollover
  state.pendingLoanBuyout = player.contract.isLoan
    ? evaluateLoanBuyoutDecision(state, rng.fork('loan_buyout'))
    : null;

  // 2. Finalize season stats & push to career history (merge instant final trophies from state.trophies!)
  const mergedTrophiesWon = mergeSeasonTrophies(state, season, worldRes.trophiesWon);

  // 2b. Settle contractual club trophy bonuses idempotently (national team trophies excluded inside helper)
  for (const trophy of state.trophies) {
    if (
      trophy.season === season &&
      trophy.competitionType !== 'award' &&
      trophy.competitionType !== 'world_cup' &&
      trophy.competitionType !== 'continental_cup'
    ) {
      const matchedClubId =
        regClub && regClub.name === trophy.clubName
          ? regClub.id
          : Object.values(world.clubs).find((c) => c.name === trophy.clubName)?.id ?? '';
      if (matchedClubId) {
        settleTrophyBonusOnce(state, {
          trophyId: trophy.id,
          clubId: matchedClubId,
          competitionType: trophy.competitionType,
          trophyName: trophy.name,
        });
      }
    }
  }

  // Sync club-scoped trophies to any earlier stint in the same season (e.g., winter transfer former club)
  for (const hist of state.seasonHistory) {
    if (hist.season === season && hist.clubName) {
      hist.trophies = mergeSeasonTrophies(state, season, hist.trophies, hist.clubName);
    }
  }
  const currentClubTrophies = mergeSeasonTrophies(
    state,
    season,
    player.currentSeasonStats.trophies,
    player.currentSeasonStats.clubName || undefined,
  );
  player.currentSeasonStats.leaguePosition = worldRes.leagueFinish;
  player.currentSeasonStats.trophies = [...currentClubTrophies, ...worldRes.individualAwards];
  player.currentSeasonStats.endOvr = player.ovr;
  state.seasonHistory.push({ ...player.currentSeasonStats });

  // Finance annual snapshot
  const netEarnedThisSeason = Math.max(
    0,
    player.finance.careerEarningsNet -
      player.finance.history.reduce((s, h) => s + h.netEarned, 0),
  );
  player.finance.history.push({
    season,
    endBalance: player.finance.balance,
    netEarned: Math.round(netEarnedThisSeason),
  });

  // Update locker room tier & iron man imprint (only when registered at a club!)
  if (regClub) {
    const seasonsAtClub = getSeasonsAtCurrentClub(state);
    const distinctSeasonsAtClub = getDistinctSeasonsAtCurrentClub(state);
    const pathLockerProfile = getCareerPathLockerRoomProfile(state, distinctSeasonsAtClub);
    updateLockerRoomStatus(player, regClub, seasonsAtClub, pathLockerProfile.standingScoreDelta);
    const seasonWeeksInjured = player.medical.seasonWeeksInjured ?? player.medical.totalWeeksInjured;
    if (player.currentSeasonStats.appearances >= 34 && seasonWeeksInjured <= 2) {
      updateMediaPersonaAndImprints(player, {
        type: 'iron_man_season',
        season,
        clubId: regClub.id,
        clubName: regClub.name,
      });
    }
    if (seasonsAtClub >= 3 && player.currentSeasonStats.appearances >= 24) {
      updateMediaPersonaAndImprints(player, {
        type: 'academy_breakthrough',
        season,
        clubId: regClub.id,
        clubName: regClub.name,
      });
    }
    const uniqueClubsCount = new Set(state.seasonHistory.map((h) => h.clubId)).size;
    if (uniqueClubsCount >= 4) {
      updateMediaPersonaAndImprints(player, {
        type: 'journeyman_milestone',
        season,
        clubId: regClub.id,
        clubName: regClub.name,
      });
    }
  }

  // 3. Position-differentiated aging (advances player.age by 1)
  const agingRes = applySeasonalAging(player, rng, role?.attrWeights, { advanceAge: true });

  // Build attribute deltas (aging included)
  const attributeDeltas: Partial<CoreAttributes> = {};
  for (const key of ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical'] as const) {
    const d = Number((player.attributes[key] - attrsBefore[key]).toFixed(1));
    if (d !== 0) attributeDeltas[key] = d;
  }

  // Contract warning for next season
  let contractWarning: string | undefined;
  if (state.pendingLoanBuyout) {
    contractWarning = state.pendingLoanBuyout.isMandatory
      ? `强制买断已触发！确认总结后你将正式永久加盟 ${state.pendingLoanBuyout.borrowerClubName}。`
      : `${state.pendingLoanBuyout.borrowerClubName} 决定激活你的买断条款，新赛季确认后将由你亲自抉择！`;
  } else if (player.preSignedContract) {
    const nextClub = world.clubs[player.preSignedContract.clubId];
    contractWarning = `你已与 ${nextClub?.name ?? '新俱乐部'} 签署博斯曼预合同，休赛期后将正式报到。`;
  } else if (player.isFreeAgent) {
    contractWarning = `你目前仍是自由球员，休赛期请尽快接受试训/免签报价重返赛场。`;
  } else if (player.contract.endSeason <= season) {
    contractWarning =
      player.contract.extensionOption !== 'none'
        ? `你与 ${club.name} 的合同进入到期节点，包含 1 年续约选项。`
        : `你与 ${club.name} 的合同已到期！若未续约或转会，新赛季将正式成为自由球员。`;
  } else if (player.contract.endSeason === season + 1) {
    contractWarning = `合同仅剩最后 1 年，下赛季冬窗将开启博斯曼自由身通道。`;
  }

  // Narrative headline & summary body
  const summaryClubName = regClub ? regClub.name : '自由球员';
  const summaryLeagueName = regClub ? league.name : '自由身市场';
  const allHonors = [...mergedTrophiesWon, ...worldRes.individualAwards];
  const headline = !regClub
    ? `${formatSeasonLabel(season)} 赛季收官：${player.name} 保持自由身等待新东家`
    : allHonors.length > 0
      ? `${formatSeasonLabel(season)} 赛季收官：${regClub.name} 第 ${worldRes.leagueFinish} 名，斩获 ${allHonors.join('、')}`
      : `${formatSeasonLabel(season)} 赛季落幕：${player.name} 随 ${regClub.name} 位列联赛第 ${worldRes.leagueFinish} 名`;

  const bodyParts = [
    `本赛季你在各项赛事出场 ${player.currentSeasonStats.appearances} 次（首发 ${player.currentSeasonStats.starts} 次），贡献 ${player.currentSeasonStats.goals} 球 ${player.currentSeasonStats.assists} 助攻，场均评分 ${player.currentSeasonStats.avgRating.toFixed(2)}。`,
    agingRes.summaryLine,
  ];
  if (worldRes.internationalSummary) bodyParts.push(worldRes.internationalSummary);
  if (worldRes.promotedOrRelegated) bodyParts.push(worldRes.promotedOrRelegated);
  if (agingRes.retirementSuggested) {
    bodyParts.push(`岁月提示：你即将迎来 ${player.age} 岁赛季，可在任意时刻体面挂靴进入传奇殿堂。`);
  }

  const summary: SeasonSummaryReport = {
    season,
    clubName: summaryClubName,
    leagueName: summaryLeagueName,
    leagueFinish: regClub ? worldRes.leagueFinish : 0,
    stats: { ...player.currentSeasonStats },
    trophiesWon: mergedTrophiesWon,
    individualAwards: worldRes.individualAwards,
    ovrDelta: player.ovr - ovrBefore,
    attributeDeltas,
    traitEvolutions: [],
    narrativeHeadline: headline,
    narrativeBody: bodyParts.join('\n'),
    contractWarning,
    promotedOrRelegated: worldRes.promotedOrRelegated,
  };

  state.pendingSeasonSummary = summary;
  appendSeasonEndSpecialNews(state, summary, rng);

  // Recalculate value after aging
  recalculatePlayerOvrAndMarketValue(player, club.reputation, role?.attrWeights);
}

// ============================================================================
// Core Weekly Advance
// ============================================================================

function runWeekTickInPlace(state: GameState): AdvanceWeekResult {
  const { player } = state;
  const messages: string[] = [];

  if (player.retired) {
    return { state, stopReason: 'retired', messages: ['球员已退役，生涯定格。'] };
  }
  if (state.pendingSeasonSummary) {
    return { state, stopReason: 'season_end', messages: ['请先查看并确认赛季总结报告。'] };
  }
  if (state.pendingLoanBuyout) {
    return {
      state,
      stopReason: 'pending_action',
      messages: [`请先回应 ${state.pendingLoanBuyout.borrowerClubName} 的租借买断决议。`],
    };
  }
  if (state.activeLiveMatch) {
    return { state, stopReason: 'key_match', messages: ['有正在进行的关键战等待你指挥。'] };
  }
  if (state.pendingEvent) {
    return { state, stopReason: 'story_event', messages: ['有待处理的生涯事件。'] };
  }

  const rng = new SeededRNG(state.prngState);

  // 0. If week 52 international tournament is suspended awaiting progression,
  // NEVER re-run club fixtures, completeWeek wages, training, or aging!
  if (state.week >= 52 && state.pendingInternationalTournament && !state.pendingInternationalTournament.completed) {
    const intlStatus = advancePendingInternationalTournament(state, rng, messages, true);
    state.prngState = rng.getState();
    if (intlStatus === 'live_launched') {
      return { state, stopReason: 'key_match', messages };
    }
    endSeasonAndBuildSummary(state, rng);
    state.prngState = rng.getState();
    return {
      state,
      stopReason: 'season_end',
      messages: [...messages, `${formatSeasonLabel(state.season)} 赛季圆满落幕，请查看赛季总结！`],
    };
  }

  const club = getCurrentClub(state);
  const role = getRoleById(player.roleId);
  const weekCtx = ensureWeekContext(state);
  const budget = ensureSchedulerBudget(state);
  const preset: PacingPreset = state.autoStop.preset ?? 'balanced';

  // 1. Check fixtures scheduled for THIS week (free agents have no club matches)
  const hasClub = hasActiveClubRegistration(player);
  const weekFixtures = !hasClub
    ? []
    : state.fixtures.filter((f) => f.week === state.week && !f.played);
  const sortedFixtures = [...weekFixtures].sort((a, b) => b.importance - a.importance);

  // Check if there is a key match we should hand off to the Live Match UI
  // Apply global key-match pause budget (S-tier mandatory matches are exempt!)
  const keyMatchBudgetMax = budget.keyMatchesBudgetMax ?? getKeyMatchBudgetMax(preset);
  const keyMatchesUsed = budget.keyMatchesPausedUsed ?? 0;
  const lastOrdinaryKmWeek = getLastOrdinaryKeyMatchWeek(state);

  const nextKeyMatch = sortedFixtures.find((f) => {
    if (!f.isKeyMatch || !state.autoStop.stopOnKeyMatch) return false;
    if (isMandatorySTierKeyMatch(state, f)) return true;
    if (preset === 'immersive') return true;
    if (keyMatchesUsed >= keyMatchBudgetMax) return false;
    if (preset === 'balanced' && state.week - lastOrdinaryKmWeek < 4) return false;
    return true;
  });

  if (nextKeyMatch) {
    // Discipline suspension check BEFORE medical dilemma or live match init!
    if (isSuspendedForCompetition(player, nextKeyMatch.competitionType)) {
      consumeSuspensionForMatch(player, nextKeyMatch.competitionType);
      const opp = getOpponentClub(state, nextKeyMatch);
      const mgr = getOrCreateClubManager(state, club, rng);
      const firstLegScore = resolveFirstLegScoreForFixture(state, nextKeyMatch);
      const fast = simulateFastMatch({
        player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: nextKeyMatch,
        rng,
        traitBonuses: TRAIT_BONUS_MAP,
        rolePreferredStyles: role?.preferredStyles,
        forcedMinutes: 0,
        forcedStarted: false,
        forcedSelectionStatus: 'suspended',
        firstLegScore,
      });
      const settled = settleFixture(state, nextKeyMatch.id, fast, rng, {
        decision: 'normal',
        wasSuspended: true,
      });
      messages.push(
        `停赛缺席关键战（${nextKeyMatch.competitionName} vs ${nextKeyMatch.opponentName}），已抵扣 1 场停赛：${fast.homeGoals}-${fast.awayGoals}。`,
      );
      messages.push(...settled.messages);
    } else {
      const dilemma = checkPreMatchMedicalDilemma(player, nextKeyMatch);
      const hasHardInjury = Boolean(player.medical.activeInjury) && !dilemma;

      if (!hasHardInjury) {
        const opp = getOpponentClub(state, nextKeyMatch);
        const mgr = getOrCreateClubManager(state, club, rng);
        const firstLegScore = resolveFirstLegScoreForFixture(state, nextKeyMatch);
        const live = initLiveMatch({
          player,
          club,
          opponent: opp,
          manager: mgr,
          fixture: nextKeyMatch,
          rng,
          traitBonuses: TRAIT_BONUS_MAP,
          rolePreferredStyles: role?.preferredStyles,
          firstLegScore,
        });

        const isUnavailableForLive =
          !live.pendingPreMatchDilemma &&
          (live.selectionStatus === 'not_selected' ||
            live.selectionStatus === 'injured_out' ||
            live.selectionStatus === 'suspended');

        if (isUnavailableForLive) {
          // Do NOT force unselected/injured/suspended players into live bench UI!
          // Auto fast-simulate cleanly with 0 minutes & notify (keep concise report for finals).
          const fast = simulateFastMatch({
            player,
            club,
            opponent: opp,
            manager: mgr,
            fixture: nextKeyMatch,
            rng,
            traitBonuses: TRAIT_BONUS_MAP,
            rolePreferredStyles: role?.preferredStyles,
            forcedMinutes: 0,
            forcedStarted: false,
            forcedSelectionStatus: live.selectionStatus,
            firstLegScore,
          });
          const settled = settleFixture(state, nextKeyMatch.id, fast, rng, {
            decision: live.selectionStatus === 'injured_out' ? 'rest' : 'normal',
            wasSuspended: live.selectionStatus === 'suspended',
          });
          const reasonLabel =
            live.selectionStatus === 'suspended'
              ? '停赛'
              : live.selectionStatus === 'injured_out'
                ? '伤缺'
                : '未入选大名单';
          messages.push(
            `关键战（${nextKeyMatch.competitionName} vs ${nextKeyMatch.opponentName}）因${reasonLabel}已自动快模：${fast.homeGoals}-${fast.awayGoals}。`,
          );
          messages.push(...settled.messages);

          const isFinal = isTrueSingleLegFinal(nextKeyMatch);
          if (isFinal) {
            pushNewsArticles(state, [
              {
                id: `news_final_miss_${nextKeyMatch.id}`,
                season: state.season,
                week: state.week,
                voice: 'official',
                outletName: '决赛战报',
                headline: `${nextKeyMatch.competitionName}决赛战罢：${club.name} ${fast.homeGoals}-${fast.awayGoals} ${nextKeyMatch.opponentName}`,
                body: `本场焦点决赛你因${reasonLabel}未能登场，只能场边见证终场比分定格在 ${fast.homeGoals}-${fast.awayGoals}。`,
                tags: ['决赛', '战报', reasonLabel],
                isImportant: true,
              },
            ]);
          }
        } else {
          // Consume ordinary key-match budget ONLY when actually pausing for live match
          if (!isMandatorySTierKeyMatch(state, nextKeyMatch)) {
            recordOrdinaryKeyMatchPause(state, budget);
          }
          state.activeLiveMatch = live;
          state.prngState = rng.getState();
          return {
            state,
            stopReason: 'key_match',
            messages: [`关键战打响：${nextKeyMatch.competitionName} vs ${nextKeyMatch.opponentName}！`],
          };
        }
      }
    }
  }

  // 2. Fast-simulate all remaining unplayed matches this week via settleFixture
  for (const fixture of sortedFixtures) {
    if (fixture.played) continue;
    const isSusp = isSuspendedForCompetition(player, fixture.competitionType);
    if (isSusp) {
      consumeSuspensionForMatch(player, fixture.competitionType);
    }
    const opp = getOpponentClub(state, fixture);
    const mgr = getOrCreateClubManager(state, club, rng);
    const forceZero = isSusp || Boolean(player.medical.activeInjury);
    const result = simulateFastMatch({
      player,
      club,
      opponent: opp,
      manager: mgr,
      fixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
      forcedMinutes: forceZero ? 0 : undefined,
      forcedStarted: forceZero ? false : undefined,
      forcedSelectionStatus: isSusp
        ? 'suspended'
        : player.medical.activeInjury
          ? 'injured_out'
          : undefined,
      firstLegScore: resolveFirstLegScoreForFixture(state, fixture),
    });
    const settled = settleFixture(state, fixture.id, result, rng, {
      wasSuspended: isSusp,
    });
    if (isSusp) {
      messages.push(
        `停赛缺席 ${fixture.competitionName} vs ${fixture.opponentName}（已抵扣 1 场停赛）。`,
      );
    }
    messages.push(...settled.messages);
  }

  // 3. Authoritative weekly completion: training/ACWR (consumes weekContext.matchLoad once),
  // finances & global world simulation.
  const weekRes = completeWeek(state, rng);
  messages.push(...weekRes.messages);
  const trainingRes = weekRes.trainingRes;

  let stopReason: AdvanceStopReason | null = null;
  if (trainingRes?.newInjury) {
    if (state.autoStop.stopOnHighAcwrOrInjury) {
      stopReason = 'injury';
    }
  } else if (
    !stopReason &&
    state.autoStop.stopOnHighAcwrOrInjury &&
    trainingRes &&
    trainingRes.acwr >= 1.45 &&
    !player.medical.activeInjury
  ) {
    // Only alert on first crossing / escalation or after cooldown of >= 4 weeks
    const escalated = trainingRes.acwr >= 1.65;
    if (escalated || state.week - budget.lastHighAcwrAlertWeek >= 4) {
      budget.lastHighAcwrAlertWeek = state.week;
      stopReason = 'high_acwr';
    }
  }

  // 4. Transfer window / Bosman / Free-Agent offer lifecycle (ID-set diff!)
  const prevOfferIds = new Set(state.pendingOffers.map((o) => o.id));
  pruneExpiredOffersAndNegotiation(state, messages);

  if (player.isFreeAgent) {
    if (state.pendingOffers.length === 0 || state.week % 2 === 1) {
      const faOffers = generateFreeAgentOffers(
        state,
        COUNTRIES_MAP,
        rng.fork('fa_offers'),
        estimateWeeksUnemployed(state),
      );
      const existingClubIds = new Set(state.pendingOffers.map((o) => o.clubId));
      for (const off of faOffers) {
        if (!existingClubIds.has(off.clubId)) {
          state.pendingOffers.push(off);
          existingClubIds.add(off.clubId);
        }
      }
    }
  } else {
    const bosmanOpen =
      player.contract.endSeason <= state.season && state.week >= 27 && !player.preSignedContract;
    const shouldGenOffers =
      (isTransferWindowOpen(state.week) || bosmanOpen) &&
      (state.week === 1 ||
        state.week === 27 ||
        (state.pendingOffers.length === 0 && state.week % 3 === 0) ||
        (player.lockerRoom.promiseTracker.transferRequested && state.pendingOffers.length < 2));

    if (shouldGenOffers) {
      const newOffers = generateTransferOffers(state, COUNTRIES_MAP, rng);
      const existingClubIds = new Set(state.pendingOffers.map((o) => o.clubId));
      for (const off of newOffers) {
        if (!existingClubIds.has(off.clubId)) {
          state.pendingOffers.push(off);
          existingClubIds.add(off.clubId);
        }
      }
    }
  }

  const newOfferEntities = state.pendingOffers.filter((o) => !prevOfferIds.has(o.id));
  const gotNewOffers = newOfferEntities.length > 0;
  if (!stopReason && gotNewOffers && state.autoStop.stopOnTransferOrContract) {
    stopReason = 'transfer_offer';
    const hasClauseOffer = newOfferEntities.some((o) => isClauseRoute(o.acquisitionRoute));
    const hasBosmanOffer = newOfferEntities.some((o) => o.type === 'bosman');
    messages.push(
      player.isFreeAgent
        ? `自由身市场传来 ${newOfferEntities.length} 份免签/试训邀请！`
        : hasClauseOffer
          ? `重磅消息！收到含解约金触发在内的 ${newOfferEntities.length} 份新报价！`
          : hasBosmanOffer
            ? `收到含博斯曼免签在内的 ${newOfferEntities.length} 份新报价！`
            : `收到 ${newOfferEntities.length} 份新转会 / 租借 / 免签报价！`,
    );
  }

  // 5. World-Truth-Preserving Narrative Story Scheduler
  // Events are ALWAYS generated regardless of autoStop.stopOnStoryEvent!
  // Then priority + preset + schedulerBudget decides pause vs auto-resolve.
  // Free agents only allow the explicit causal mentor-summons branch (#77).
  if (!state.pendingEvent) {
    const ev = player.isFreeAgent
      ? checkAndTriggerWeeklyEvent(state, rng, { freeAgentOnlyCausal: true })
      : checkAndTriggerWeeklyEvent(state, rng);
    if (ev) {
      const priority = getEventPriority(ev);
      let shouldPause = false;

      if (priority === 'S') {
        shouldPause = true;
      } else if (stopReason !== null) {
        shouldPause = false;
      } else if (preset === 'immersive') {
        shouldPause = state.autoStop.stopOnStoryEvent || priority === 'A';
      } else if (preset === 'fast') {
        shouldPause = false;
      } else {
        // balanced preset with soft budget: effective cap 5 A-tier/season, >= 4w gap
        const effectiveATierMax = Math.min(budget.aTierBudgetMax, 5);
        const balancedReserveSlot = state.week < 40 && budget.aTierStopsUsed >= effectiveATierMax - 1;
        if (
          priority === 'A' &&
          state.autoStop.stopOnStoryEvent &&
          budget.aTierStopsUsed < effectiveATierMax &&
          !balancedReserveSlot &&
          state.week - budget.lastATierStopWeek >= 4
        ) {
          shouldPause = true;
        }
      }

      if (shouldPause) {
        if (priority === 'A') {
          budget.aTierStopsUsed += 1;
          budget.lastATierStopWeek = state.week;
        }
        stopReason = 'story_event';
        messages.push(`生涯事件：${ev.title}`);
      } else {
        const autoRes = autoResolveEventByPersonality(
          state,
          ev,
          rng.fork(`auto_ev_${ev.id}_${state.week}`),
        );
        messages.push(`自动处理（${priority}级）：${ev.title} — ${autoRes.summary}`);
      }
    }
  }

  // Weekly press digest every 4 weeks
  if (state.week % 4 === 0) {
    appendWeeklyDigestNews(state, rng);
  }

  // 6. Check Season End (completed week 52) — run real International Tournament BEFORE Season Summary!
  if (state.week >= 52) {
    const intlStatus = advancePendingInternationalTournament(state, rng, messages, true);
    if (intlStatus === 'live_launched') {
      state.prngState = rng.getState();
      return {
        state,
        stopReason: 'key_match',
        messages,
      };
    }
    endSeasonAndBuildSummary(state, rng);
    state.prngState = rng.getState();
    return {
      state,
      stopReason: 'season_end',
      messages: [...messages, `${formatSeasonLabel(state.season)} 赛季圆满落幕，请查看赛季总结！`],
    };
  }

  // Advance calendar week & reset weekContext for the incoming week
  state.week += 1;
  state.weekContext = {
    season: state.season,
    week: state.week,
    completedFixtureIds: [],
    matchLoad: 0,
    matchMinutes: 0,
    injectionExposure: 0,
    trainingSettled: false,
  };
  void weekCtx; // consumed via completeWeek

  // Immediately invalidate any negotiation whose offer expired or whose window closed on entering this new week
  pruneExpiredOffersAndNegotiation(state, messages);

  // Check arrival alerts on newly entered week
  if (!stopReason && state.autoStop.stopOnTransferWindow && (state.week === 27 || state.week === 1)) {
    stopReason = 'transfer_window_open';
    messages.push(state.week === 27 ? '冬季转会窗与博斯曼免签期正式开启！' : '夏季转会窗正式开启！');
  } else if (
    !stopReason &&
    !player.isFreeAgent &&
    state.autoStop.stopOnTransferOrContract &&
    state.week === 28 &&
    player.contract.endSeason <= state.season &&
    !player.preSignedContract &&
    budget.lastContractAlertSeason !== state.season
  ) {
    budget.lastContractAlertSeason = state.season;
    stopReason = 'contract_warning';
    messages.push('合同仅剩最后半年！现在可以与俱乐部续约或与海外球队签下博斯曼预合同。');
  } else if (!stopReason && state.autoStop.stopOnMonthEnd && state.week % 4 === 1) {
    stopReason = 'month_end';
    messages.push(`新一个月到来（第 ${state.week} 周）。`);
  }

  state.prngState = rng.getState();
  state.lastUpdatedAt = Date.now();
  return { state, stopReason, messages };
}

export function advanceOneWeek(inputState: GameState): AdvanceWeekResult {
  return runWeekTickInPlace(cloneGameState(inputState));
}

// ============================================================================
// Smart Advance Scheduler (Zero-Junk-Time Core)
// ============================================================================

export function smartAdvance(inputState: GameState, maxWeeks = 16): SmartAdvanceResult {
  const current = cloneGameState(inputState);
  if (current.player.retired) {
    return {
      state: current,
      stopReason: 'retired',
      weeksAdvanced: 0,
      messages: ['球员已退役，生涯定格。'],
    };
  }
  let weeksAdvanced = 0;
  const allMessages: string[] = [];

  for (let i = 0; i < Math.max(1, maxWeeks); i++) {
    const res = runWeekTickInPlace(current);
    if (res.stopReason !== 'key_match' && res.stopReason !== 'pending_action') {
      weeksAdvanced += 1;
    } else if (weeksAdvanced === 0 && res.stopReason === 'key_match') {
      // Stopped immediately for a key match on current week
      return {
        state: current,
        stopReason: 'key_match',
        weeksAdvanced: 0,
        messages: res.messages,
      };
    }
    allMessages.push(...res.messages);

    if (res.stopReason) {
      return {
        state: current,
        stopReason: res.stopReason,
        weeksAdvanced,
        messages: allMessages.slice(-6),
      };
    }
  }

  return {
    state: current,
    stopReason: 'max_weeks',
    weeksAdvanced,
    messages: allMessages.slice(-6),
  };
}

// ============================================================================
// Live Key Match Player Actions
// ============================================================================

export function handlePreMatchMedicalDecision(
  inputState: GameState,
  decision: 'rest' | 'bench' | 'inject',
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，生涯定格。' };
  }
  const live = state.activeLiveMatch;
  if (!live || !live.pendingPreMatchDilemma) {
    return { state, message: '当前无赛前医疗抉择。' };
  }

  const rng = new SeededRNG(state.prngState);
  const resolution = resolvePreMatchInjection(
    state.player,
    decision,
    rng,
    state.season,
    state.week,
  );

  // Store single-source probability & target body part on live state for post-match review
  live.injectionTargetPart = resolution.targetBodyPart;
  live.injectionRiskProb = resolution.riskProbability;

  // Re-plan live match timeline strictly AFTER the medical decision!
  applyLiveMatchMedicalDecision(live, decision, rng);

  if (decision === 'rest') {
    const { teamClub, oppClub, manager } = getMatchTeamContext(state, live.fixture, rng);
    const fast = simulateFastMatch({
      player: state.player,
      club: teamClub,
      opponent: oppClub,
      manager,
      fixture: live.fixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      forcedMinutes: 0,
      forcedStarted: false,
      forcedSelectionStatus: 'injured_out',
    });
    const msgs: string[] = [resolution.narrativeLine];
    const settled = settleFixture(state, live.fixtureId || live.fixture.id, fast, rng, {
      decision: 'rest',
      targetBodyPart: resolution.targetBodyPart,
      baseRiskProb: 0,
      fixtureOverride: live.fixture,
    });
    msgs.push(...settled.messages);
    state.activeLiveMatch = null;
    if (isInternationalFixture(live.fixture) && state.pendingInternationalTournament) {
      const intlStatus = advancePendingInternationalTournament(state, rng, msgs, true);
      if (intlStatus !== 'live_launched') {
        endSeasonAndBuildSummary(state, rng);
        msgs.push(`${formatSeasonLabel(state.season)} 赛季圆满落幕，请查看赛季总结！`);
      }
    }
    state.prngState = rng.getState();
    return { state, message: msgs.join(' ') };
  }

  live.events.push({
    minute: 0,
    type: decision === 'inject' ? 'injury' : 'sub',
    isKey: true,
    team: 'player',
    text: resolution.narrativeLine,
    scoreSnapshot: `${live.homeScore}-${live.awayScore}`,
  });

  state.prngState = rng.getState();
  return { state, message: resolution.narrativeLine };
}

export function advanceLiveMatchTick(inputState: GameState): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired) return state;
  const live = state.activeLiveMatch;
  if (!live) return state;

  const rng = new SeededRNG(state.prngState);
  const { teamClub, oppClub, manager } = getMatchTeamContext(state, live.fixture, rng);
  const role = getRoleById(state.player.roleId);

  stepLiveMatch(live, {
    player: state.player,
    club: teamClub,
    opponent: oppClub,
    manager,
    fixture: live.fixture,
    rng,
    traitBonuses: TRAIT_BONUS_MAP,
    rolePreferredStyles: role?.preferredStyles,
    firstLegScore: resolveFirstLegScoreForFixture(state, live.fixture),
  });

  state.prngState = rng.getState();
  return state;
}

export function chooseLiveMatchDecision(
  inputState: GameState,
  choiceId: string,
): { state: GameState; success: boolean; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, success: false, message: '球员已退役，生涯定格。' };
  }
  const live = state.activeLiveMatch;
  if (!live || !live.pendingMoment) {
    return { state, success: false, message: '当前没有待决策的关键瞬间。' };
  }

  const rng = new SeededRNG(state.prngState);
  const res = resolveKeyMomentChoice(live, choiceId, state.player, rng);
  // Manager trust delta is stored in live.pendingTrustDelta and applied once in settleFixture!
  state.prngState = rng.getState();
  return {
    state,
    success: res.success,
    message: res.event.text,
  };
}

export function skipRestOfLiveMatch(inputState: GameState): {
  state: GameState;
  messages: string[];
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) return { state, messages: ['球员已退役，生涯定格。'] };
  const live = state.activeLiveMatch;
  if (!live) return { state, messages: [] };

  const rng = new SeededRNG(state.prngState);
  const { teamClub, oppClub, manager } = getMatchTeamContext(state, live.fixture, rng);
  const role = getRoleById(state.player.roleId);
  const autoPlayStyle = state.autoStop.autoPlayStyle ?? 'balanced';

  const result = finishLiveMatchImmediately(
    live,
    {
      player: state.player,
      club: teamClub,
      opponent: oppClub,
      manager,
      fixture: live.fixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
      firstLegScore: resolveFirstLegScoreForFixture(state, live.fixture),
    },
    autoPlayStyle,
  );

  // Keep activeLiveMatch in finished state so player can review post-match stats
  // before clicking "finishLiveMatch" (finalizeCompletedLiveMatch) to settle & return.
  live.finished = true;
  state.prngState = rng.getState();
  return {
    state,
    messages: [
      `比赛已快进至终场，请查看技术统计后结束比赛。`,
      result.summaryLine,
    ],
  };
}

export function finalizeCompletedLiveMatch(inputState: GameState): {
  state: GameState;
  messages: string[];
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) return { state, messages: ['球员已退役，生涯定格。'] };
  const live = state.activeLiveMatch;
  if (!live) return { state, messages: [] };

  if (!live.finished) {
    const skipped = skipRestOfLiveMatch(state);
    return finalizeCompletedLiveMatch(skipped.state);
  }

  const rng = new SeededRNG(state.prngState);
  const result = buildMatchResultFromLiveState(live, state.player, rng);
  const fixtureId = live.fixtureId || live.fixture.id;
  const medicalDecision: FixtureLiveMeta['decision'] = live.playedWithInjection
    ? 'inject'
    : live.injectionRiskProb !== undefined && live.injectionRiskProb > 0
      ? 'bench'
      : 'normal';

  const settled = settleFixture(state, fixtureId, result, rng, {
    decision: medicalDecision,
    targetBodyPart: live.injectionTargetPart,
    baseRiskProb: live.injectionRiskProb,
    injuryExposureAccumulated: live.injuryExposureAccumulated ?? 0,
    pendingTrustDelta: live.pendingTrustDelta ?? 0,
    // resolveKeyMomentChoice already applied moraleDelta & awardTraitXp during live play
    applyPendingMoraleAndXp: false,
    fixtureOverride: live.fixture,
    triggeredMemories: live.memoryTagsTriggered,
  });

  if (settled.postMatchMedicalNote) {
    live.postMatchMedicalNote = settled.postMatchMedicalNote;
  }

  state.activeLiveMatch = null;
  const outMessages = [...settled.messages];

  // Progress real international knockout bracket (QF -> SF -> Final -> Season Summary)
  if (isInternationalFixture(live.fixture) && state.pendingInternationalTournament) {
    const intlStatus = advancePendingInternationalTournament(state, rng, outMessages, true);
    if (intlStatus !== 'live_launched') {
      endSeasonAndBuildSummary(state, rng);
      outMessages.push(`${formatSeasonLabel(state.season)} 赛季圆满落幕，请查看赛季总结！`);
    }
  }

  state.prngState = rng.getState();
  return { state, messages: outMessages };
}

// ============================================================================
// Contract, Transfer, Finance & Agent Actions
// ============================================================================

export function openRenewalNegotiation(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法发起续约谈判。' };
  }
  if (state.player.isFreeAgent) {
    return { state, message: '当前为自由球员身份，请从下方免签/试训报价中选择俱乐部签约。' };
  }
  const club = getCurrentClub(state);
  const check = validateNegotiationAction(state, { kind: 'start_renewal', clubId: club.id });
  if (!check.allowed) {
    return { state, message: check.reason ?? '当前无法开启续约谈判。' };
  }
  const league = state.world.leagues[club.leagueId];
  const country = getCountrySafe(club.countryCode);
  const rng = new SeededRNG(state.prngState);

  state.activeNegotiation = startNegotiation({
    type: 'renewal',
    player: state.player,
    club,
    league,
    country,
    season: state.season,
    week: state.week,
    rng,
    careerPathProfile: getCareerPathNegotiationProfile(state, 'renewal', club.id),
  });
  state.prngState = rng.getState();
  return { state, message: `已开启与 ${club.name} 的续约谈判桌。` };
}

export function openOfferNegotiation(
  inputState: GameState,
  offerId: string,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法进入任何谈判。' };
  }
  const offer = state.pendingOffers.find((o) => o.id === offerId);
  if (!offer) {
    return { state, message: '报价已失效或不存在。' };
  }
  const check = validateNegotiationAction(state, { kind: 'start_offer', offer });
  if (!check.allowed) {
    return { state, message: check.reason ?? '当前无法开启此份报价谈判。' };
  }
  const club = state.world.clubs[offer.clubId];
  const league = state.world.leagues[club.leagueId];
  const country = getCountrySafe(club.countryCode);
  const rng = new SeededRNG(state.prngState);

  state.activeNegotiation = startNegotiation({
    type: offer.type,
    player: state.player,
    club,
    league,
    country,
    season: state.season,
    week: state.week,
    rng,
    offer,
    transferFee: offer.transferFee,
    loanOptionType: offer.loanOptionType,
    loanBuyFee: offer.loanBuyFee,
    careerPathProfile: getCareerPathNegotiationProfile(state, offer.type, club.id),
  });
  state.prngState = rng.getState();
  return {
    state,
    message: `已进入与 ${club.name} 的${offer.type === 'loan' ? '租借' : offer.type === 'bosman' ? '免签' : offer.acquisitionRoute === 'free_agent' ? '自由身签约' : '转会'}谈判。`,
  };
}

export function submitNegotiationCounter(
  inputState: GameState,
  demandTerms: ContractTerms,
): { state: GameState; outcome: string; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, outcome: 'none', message: '球员已退役，无法继续谈判。' };
  }
  const session = state.activeNegotiation;
  if (!session) {
    return { state, outcome: 'none', message: '当前无进行中的谈判。' };
  }
  const sourceOffer = session.offerId
    ? state.pendingOffers.find((o) => o.id === session.offerId)
    : undefined;
  const commitCheck = validateContractCommit(state, session, sourceOffer);
  if (!commitCheck.allowed) {
    state.activeNegotiation = null;
    return { state, outcome: 'collapsed', message: commitCheck.reason ?? '当前谈判已失效。' };
  }
  const check = validateNegotiationAction(state, { kind: 'submit_counter', session });
  if (!check.allowed) {
    return { state, outcome: 'none', message: check.reason ?? '当前谈判已失效。' };
  }
  const club = state.world.clubs[session.clubId] ?? getCurrentClub(state);
  const league = state.world.leagues[club.leagueId];
  const country = getCountrySafe(club.countryCode);
  const rng = new SeededRNG(state.prngState);

  const evalRes = evaluateCounterOffer(
    session,
    demandTerms,
    state.player,
    club,
    league,
    country,
    rng,
    getCareerPathNegotiationProfile(state, session.type, club.id),
  );
  state.activeNegotiation = evalRes.session;

  if (evalRes.agentRelationshipDelta) {
    state.player.agent.relationship = clamp(
      state.player.agent.relationship + evalRes.agentRelationshipDelta,
      0,
      100,
    );
  }
  if (evalRes.trustPenalty) {
    const mgr = getOrCreateClubManager(state, club, rng);
    adjustManagerTrust(mgr, evalRes.trustPenalty);
  }

  const messages = [evalRes.message];
  if (evalRes.outcome === 'accepted') {
    const finalCheck = validateContractCommit(state, evalRes.session, sourceOffer);
    if (!finalCheck.allowed) {
      state.activeNegotiation = null;
      state.prngState = rng.getState();
      return {
        state,
        outcome: 'collapsed',
        message: finalCheck.reason ?? '源报价或转会窗已失效，签约中止。',
      };
    }
    executeSignedContract(state, evalRes.session, evalRes.session.clubOffer, rng, messages);
    state.activeNegotiation = null;
  } else if (evalRes.outcome === 'collapsed') {
    state.negotiationCooldowns[club.id] = state.week + (evalRes.cooldownWeeks ?? 8);
    if (session.offerId) {
      state.pendingOffers = state.pendingOffers.filter((o) => o.id !== session.offerId);
    }
  }

  state.prngState = rng.getState();
  return { state, outcome: evalRes.outcome, message: messages.join(' ') };
}

export function acceptNegotiationDeal(inputState: GameState): {
  state: GameState;
  message: string;
  success?: boolean;
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法签署合同。', success: false };
  }
  const session = state.activeNegotiation;
  if (!session) {
    return { state, message: '当前无有效报价可接受。', success: false };
  }
  const sourceOffer = session.offerId
    ? state.pendingOffers.find((o) => o.id === session.offerId)
    : undefined;
  const commitCheck = validateContractCommit(state, session, sourceOffer);
  if (!commitCheck.allowed) {
    state.activeNegotiation = null;
    return {
      state,
      message: commitCheck.reason ?? '当前报价已失效，签约中止并已关闭谈判桌。',
      success: false,
    };
  }
  const check = validateNegotiationAction(state, { kind: 'accept_session', session });
  if (!check.allowed) {
    state.activeNegotiation = null;
    return { state, message: check.reason ?? '当前报价无法签署。', success: false };
  }
  const rng = new SeededRNG(state.prngState);
  const { session: accepted, agreedTerms } = acceptCurrentOffer(session);
  const messages: string[] = [];
  executeSignedContract(state, accepted, agreedTerms, rng, messages);
  state.activeNegotiation = null;
  state.prngState = rng.getState();
  return { state, message: messages.join(' '), success: true };
}

export function walkAwayNegotiationDeal(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，生涯定格。' };
  }
  const session = state.activeNegotiation;
  if (!session) {
    return { state, message: '当前无进行中的谈判。' };
  }
  const { cooldownWeeks, trustPenalty } = walkAwayNegotiation(session);
  state.negotiationCooldowns[session.clubId] = state.week + cooldownWeeks;
  // Remove corresponding pending offer as well to prevent bypassing cooldown
  state.pendingOffers = state.pendingOffers.filter(
    (o) => o.id !== session.offerId && o.clubId !== session.clubId,
  );
  if (trustPenalty !== 0) {
    const club = state.world.clubs[session.clubId];
    if (club) {
      const mgr = Object.values(state.world.managers).find((m) => m.currentClubId === club.id);
      if (mgr) adjustManagerTrust(mgr, trustPenalty);
    }
  }
  state.activeNegotiation = null;
  return { state, message: `你离开谈判桌，与 ${session.clubName} 进入冷静期（${cooldownWeeks} 周）。` };
}

export function rejectOffer(inputState: GameState, offerId: string): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired) return state;

  const rejected = state.pendingOffers.find((o) => o.id === offerId);
  state.pendingOffers = state.pendingOffers.filter((o) => o.id !== offerId);

  // Immediately close active negotiation tied to the rejected offer!
  if (state.activeNegotiation?.offerId === offerId) {
    state.activeNegotiation = null;
  }

  // P1-09: Dramatic consequences for rejecting a release-clause bid!
  const regClub = getRegisteredClub(state);
  if (rejected && isClauseRoute(rejected.acquisitionRoute) && regClub) {
    const buyer = state.world.clubs[rejected.clubId];
    const seasonsHere = getSeasonsAtCurrentClub(state);
    const isBigStepUp = buyer ? buyer.reputation >= regClub.reputation + 6 : false;
    const shouldGrantTotem = isBigStepUp || seasonsHere >= 2;

    if (shouldGrantTotem) {
      updateMediaPersonaAndImprints(state.player, {
        type: 'public_loyalty_pledge',
        season: state.season,
        clubId: regClub.id,
        clubName: regClub.name,
      });
    } else {
      state.player.lockerRoom.fanApproval = clamp(
        state.player.lockerRoom.fanApproval + 7,
        0,
        100,
      );
    }

    const mgr = Object.values(state.world.managers).find((m) => m.currentClubId === regClub.id);
    if (mgr) adjustManagerTrust(mgr, 6);
    state.player.morale = clamp(state.player.morale + 5, 0, 100);
    state.player.lockerRoom.dressingRoomSupport = clamp(
      state.player.lockerRoom.dressingRoomSupport + 4,
      0,
      100,
    );

    const feeM = (rejected.transferFee / 1_000_000).toFixed(1);
    recordCareerMemory(state.player, {
      id: `mem_loyalty_${state.season}_${state.week}_${rejected.clubId}`,
      fixtureId: `offer_${rejected.id}`,
      season: state.season,
      week: state.week,
      competitionId: 'transfer_market',
      competitionName: '转会市场',
      opponentId: rejected.clubId,
      opponentName: rejected.clubName,
      minute: 90,
      tag: 'loyalty_stand',
      scoreline: `拒绝 €${feeM}M 解约金`,
      headline: `拒绝 ${rejected.clubName} €${feeM}M 解约金强挖，坚守 ${regClub.name}`,
      importance: isBigStepUp ? 5 : 4,
      consequenceIds: [rejected.id],
    });
    state.milestones.push({
      season: state.season,
      week: state.week,
      title: `拒绝豪门解约金强挖，坚守 ${regClub.name}`,
      detail: `${rejected.clubName} 激活解约金条款（€${feeM}M），但你断然拒绝并选择留在 ${regClub.name}。`,
      category: 'imprint',
    });
    pushNewsArticles(state, [
      {
        id: `news_reject_clause_${state.season}_${state.week}_${rejected.clubId}`,
        season: state.season,
        week: state.week,
        voice: 'ultras',
        outletName: '看台之声',
        headline: `拒绝豪门强砸解约金！${state.player.name}选择坚守${regClub.name}`,
        body: `面对 ${rejected.clubName} 直接砸下 €${feeM}M 解约金的强势挖角，${state.player.name} 拒绝离队、选择与 ${regClub.name} 并肩作战！球迷与更衣室深受鼓舞。${shouldGrantTotem ? '「忠诚图腾」印记随之点亮强化。' : ''}`,
        tags: ['解约金', '忠诚', '坚守', regClub.name],
        isImportant: true,
      },
    ]);
  }

  return state;
}

export function requestTransfer(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法申请转会。' };
  }
  if (state.player.isFreeAgent) {
    return { state, message: '你已经是自由球员，无需提交离队申请。' };
  }
  const check = validateNegotiationAction(state, { kind: 'request_transfer' });
  if (!check.allowed) {
    return { state, message: check.reason ?? '当前无法提交离队申请。' };
  }
  const { player } = state;
  const club = getCurrentClub(state);
  const rng = new SeededRNG(state.prngState);
  const justified = player.lockerRoom.promiseTracker.justifiedTransferUnlocked;

  player.lockerRoom.promiseTracker.transferRequested = true;
  const mgr = getOrCreateClubManager(state, club, rng);
  adjustManagerTrust(mgr, justified ? -4 : -14);

  if (!justified) {
    const res = updateMediaPersonaAndImprints(player, {
      type: 'strike_or_force_exit',
      season: state.season,
      clubId: club.id,
      clubName: club.name,
    });
    const extra = res.flippedImprint ? ' 你的忠诚图腾已翻转为「背誓者」！' : '';
    const newOffers = generateTransferOffers(state, COUNTRIES_MAP, rng);
    if (newOffers.length > 0) {
      const existing = new Set(state.pendingOffers.map((o) => o.clubId));
      for (const o of newOffers) {
        if (!existing.has(o.clubId)) state.pendingOffers.push(o);
      }
    }
    state.prngState = rng.getState();
    return {
      state,
      message: `你强行提交离队申请，引起更衣室与主帅强烈不满。${extra}`,
    };
  }

  const newOffers = generateTransferOffers(state, COUNTRIES_MAP, rng);
  const existing = new Set(state.pendingOffers.map((o) => o.clubId));
  for (const o of newOffers) {
    if (!existing.has(o.clubId)) state.pendingOffers.push(o);
  }
  state.prngState = rng.getState();
  return {
    state,
    message: `基于俱乐部违背出场承诺，你正当提交离队申请并已进入转会市场！`,
  };
}

export function requestWinterExit(
  inputState: GameState,
  path: WinterExitPath,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法发起冬窗离队操作。' };
  }
  if (state.player.isFreeAgent) {
    return { state, message: '你目前是自由球员，可直接接受免签/试训报价。' };
  }
  if (!isWinterWindow(state.week)) {
    return { state, message: '冬窗离队通道仅在冬季转会期（第 27–30 周）开放。' };
  }

  if (path === 'public_request') {
    return requestTransfer(state);
  }

  const { player } = state;
  const club = getCurrentClub(state);
  const rng = new SeededRNG(state.prngState);
  const mgr = getOrCreateClubManager(state, club, rng);

  if (path === 'private_loan') {
    adjustManagerTrust(mgr, -2);
    player.lockerRoom.promiseTracker.transferRequested = true;
    const offers = generateTransferOffers(state, COUNTRIES_MAP, rng.fork('winter_loan'));
    const existing = new Set(state.pendingOffers.map((o) => o.clubId));
    let added = 0;
    for (const o of offers) {
      if (!existing.has(o.clubId) && (o.type === 'loan' || added < 2)) {
        state.pendingOffers.push(o);
        existing.add(o.clubId);
        added += 1;
      }
    }
    pushNewsArticles(state, [
      {
        id: `news_wloan_${state.season}_${state.week}_${rng.int(100, 999)}`,
        season: state.season,
        week: state.week,
        voice: 'tactical',
        outletName: '俱乐部内部消息',
        headline: `${player.name} 低调沟通冬窗外租寻求锻炼机会`,
        body: `双方在尊重彼此的前提下探讨了下半赛季租借方案，未在更衣室引发震荡。`,
        tags: ['冬窗', '租借'],
        isImportant: false,
      },
    ]);
    state.prngState = rng.getState();
    return {
      state,
      message:
        added > 0
          ? `已私下申请冬窗外租，关系保持平稳，收到 ${added} 份潜在报价！`
          : `已向俱乐部私下表达外租意愿，经纪人正在为你物色下家。`,
    };
  }

  // path === 'agent_probe'
  const leaked = rng.chance(0.32);
  adjustManagerTrust(mgr, leaked ? -8 : -4);
  player.lockerRoom.promiseTracker.transferRequested = true;
  const offers = generateTransferOffers(state, COUNTRIES_MAP, rng.fork('winter_probe'));
  const existing = new Set(state.pendingOffers.map((o) => o.clubId));
  let added = 0;
  for (const o of offers) {
    if (!existing.has(o.clubId)) {
      state.pendingOffers.push(o);
      existing.add(o.clubId);
      added += 1;
    }
  }
  if (leaked) {
    pushNewsArticles(state, [
      {
        id: `news_wprobe_${state.season}_${state.week}_${rng.int(100, 999)}`,
        season: state.season,
        week: state.week,
        voice: 'tabloid',
        outletName: '太阳小报',
        headline: `独家：${player.agent.name} 秘密接触多家俱乐部试探 ${player.name} 转会行情！`,
        body: `虽然团队试图保密，但经纪人团队在冬窗期间的频繁走访还是走漏了风声，引发主帅警惕。`,
        tags: ['冬窗', '传闻', '经纪人'],
        isImportant: true,
      },
    ]);
  }
  state.prngState = rng.getState();
  return {
    state,
    message: leaked
      ? `经纪人试探意外被小报曝光！主帅略有不满，但带来了 ${added} 份市场报价。`
      : `经纪人低调完成一轮市场摸底，未惊动媒体，共带回 ${added} 份报价。`,
  };
}

export function respondToLoanBuyout(
  inputState: GameState,
  accept: boolean,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，生涯定格。' };
  }
  const buyout = state.pendingLoanBuyout;
  if (!buyout) {
    return { state, message: '当前无待处理的租借买断决议。' };
  }
  const rng = new SeededRNG(state.prngState);
  const { player } = state;

  if (accept || buyout.isMandatory) {
    if (!buyout.isMandatory) {
      const buyoutCheck = validateNegotiationAction(state, {
        kind: 'loan_buyout',
        clubId: buyout.borrowerClubId,
      });
      if (!buyoutCheck.allowed) {
        return {
          state,
          message: buyoutCheck.reason ?? '当前状态无法执行租借买断。',
        };
      }
    }
    const res = changeClubRegistration(
      state,
      {
        kind: 'loan_buyout',
        targetClubId: buyout.borrowerClubId,
        agreedTerms: buyout.proposedTerms,
        loanBuyFee: buyout.buyoutFee,
      },
      rng,
    );
    state.pendingLoanBuyout = null;
    state.prngState = rng.getState();
    return {
      state,
      message: buyout.isMandatory
        ? `强制买断条款生效！你正式永久加盟 ${buyout.borrowerClubName}。`
        : `你接受了买断方案！${res.messages.join(' ')}`,
    };
  }

  // Player rejected optional buyout -> return to parent club and inspect parent contract
  state.pendingLoanBuyout = null;
  const retRes = changeClubRegistration(
    state,
    {
      kind: 'loan_return',
      targetClubId: buyout.parentClubId,
    },
    rng,
  );
  const msgs = [`你婉拒了 ${buyout.borrowerClubName} 的买断邀约。`, ...retRes.messages];

  // Check if parent contract expired naturally during the loan!
  if (player.contract.endSeason < state.season) {
    if (player.contract.extensionOption !== 'none') {
      player.contract.endSeason = state.season;
      player.contract.years = 1;
      player.contract.extensionOption = 'none';
      msgs.push(`母队激活了 1 年续约选项，合同自动延续至本赛季末。`);
    } else {
      enterFreeAgency(state);
      state.pendingOffers = generateFreeAgentOffers(state, COUNTRIES_MAP, rng.fork('loan_ret_fa'), 0);
      msgs.push(`母队合同已自然到期，你正式进入自由球员市场！`);
    }
  }
  state.prngState = rng.getState();
  return { state, message: msgs.join(' ') };
}

export function performLockerRoomInteraction(
  inputState: GameState,
  action: LockerRoomInteractionAction,
): { state: GameState; success: boolean; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, success: false, message: '球员已退役，无法进行更衣室互动。' };
  }
  if (!hasActiveClubRegistration(state.player)) {
    return {
      state,
      success: false,
      message: '你当前为自由球员，暂无所属俱乐部更衣室，无法进行队内互动。',
    };
  }

  const weekKeyPrefix = `news_lr_${state.season}_${state.week}_`;
  const alreadyDoneThisWeek = state.news.some((n) => n.id.startsWith(weekKeyPrefix));
  if (alreadyDoneThisWeek) {
    return {
      state,
      success: false,
      message: '本周已完成一次更衣室主动互动，请下周再试。',
    };
  }

  const { player } = state;
  const club = getRegisteredClub(state);
  if (!club) {
    return {
      state,
      success: false,
      message: '当前未找到有效注册俱乐部，无法进行更衣室互动。',
    };
  }
  const rng = new SeededRNG(state.prngState);
  const mgr = getOrCreateClubManager(state, club, rng);
  let message = '';
  let headline = '';

  if (action === 'talk_manager') {
    const goodForm = player.currentSeasonStats.avgRating >= 7.0;
    const profBonus = player.mental.professionalism >= 68 ? 2 : 0;
    const trustDelta = goodForm ? 5 + profBonus : player.mental.professionalism >= 60 ? 3 : -1;
    adjustManagerTrust(mgr, trustDelta);
    player.morale = clamp(player.morale + (trustDelta >= 0 ? 3 : -2), 0, 100);
    headline = `${player.name} 与主帅 ${mgr.name} 进行私下战术沟通`;
    message =
      trustDelta >= 5
        ? `沟通非常愉快！主帅 ${mgr.name} 高度认可你近期的职业态度与比赛贡献。`
        : trustDelta > 0
          ? `双方坦诚交换了意见，主帅承诺会持续关注你在训练中的投入。`
          : `这次沟通略显尴尬，主帅直言你仍需用更稳定的比赛表现证明自己。`;
  } else if (action === 'mentor_session') {
    const mentor = state.relationships.find(
      (r) => r.type === 'mentor' && r.clubId === club.id && !r.retiredToManagerId,
    );
    if (!mentor) {
      return {
        state,
        success: false,
        message: `当前俱乐部（${club.name}）暂无与你建立师徒关系的导师，无法进行导师加练。`,
      };
    }

    const absWeek = state.season * 52 + state.week;
    const cdArc = state.storyArcs['__mentor_cd__'];
    const lastAbsWeek =
      typeof cdArc?.flags?.lastAbsWeek === 'number' ? cdArc.flags.lastAbsWeek : -999;
    if (absWeek - lastAbsWeek < 3) {
      const weeksLeft = 3 - (absWeek - lastAbsWeek);
      return {
        state,
        success: false,
        message: `导师加练处于恢复冷却中，请等待 ${weeksLeft} 周后再向 ${mentor.name} 请教。`,
      };
    }

    // Record 3-week cooldown & small stamina cost
    const prevLearnCount =
      typeof cdArc?.flags?.learnXp === 'number' ? cdArc.flags.learnXp : 0;
    state.storyArcs['__mentor_cd__'] = {
      arcId: '__mentor_cd__',
      stage: 1,
      completed: false,
      flags: { lastAbsWeek: absWeek, learnXp: prevLearnCount },
      lastTriggeredSeason: state.season,
    };
    player.medical.condition = clamp(player.medical.condition - 3, 15, 100);
    player.lockerRoom = applyFactionShift(player.lockerRoom, 'veterans', 4);
    player.lockerRoom.dressingRoomSupport = clamp(
      player.lockerRoom.dressingRoomSupport + 2,
      0,
      100,
    );
    player.morale = clamp(player.morale + 2, 0, 100);
    mentor.affinity = clamp(mentor.affinity + 6, -100, 100);

    let evoText = '';
    const targetTraitId = mentor.teachableTraitId;
    if (targetTraitId) {
      const owned = player.traits.find((t) => t.id === targetTraitId);
      const traitDef = TRAIT_CATALOG.find((t) => t.id === targetTraitId);
      const traitName = traitDef?.name ?? targetTraitId;
      if (owned) {
        const evo = awardTraitXp(player, targetTraitId, 12);
        evoText =
          evo.evolved && evo.notification
            ? ` ${evo.notification}`
            : ` 「${traitName}」经验 +12（当前 ${owned.xp} XP）。`;
      } else if (mentor.affinity >= 65) {
        const granted = grantTraitWithMutex(
          player,
          targetTraitId,
          state.season,
          `导师传授：${mentor.name}`,
        );
        if (granted.granted) {
          evoText = ` 师徒情深！你在 ${mentor.name} 指点下领悟了新特性「${traitName}」！`;
        } else if (granted.blockedByMutex) {
          evoText = ` 导师传授了「${traitName}」要领（与现有互斥特性冲突，转化为老将口碑）。`;
        }
      } else {
        state.storyArcs['__mentor_cd__'].flags.learnXp = prevLearnCount + 1;
        evoText = ` 初步领悟「${traitName}」要领（与导师好感达到 65 后有机会习得）。`;
      }
    } else {
      evoText = ' 导师着重分享了比赛阅读与职业自律心得。';
    }

    headline = `${player.name} 赛后跟随导师 ${mentor.name} 加练`;
    message = `在 ${mentor.name} 的针对性点拨下收获颇丰（体能 -3，冷却 3 周）。${evoText}`;
  } else {
    // team_speech
    const lead = player.mental.leadership;
    const support = player.lockerRoom.dressingRoomSupport;
    const strongSpeech = lead >= 60 || support >= 55;
    if (strongSpeech) {
      player.lockerRoom.dressingRoomSupport = clamp(support + 4, 0, 100);
      player.lockerRoom = applyFactionShift(player.lockerRoom, 'academy', 3);
      player.lockerRoom = applyFactionShift(player.lockerRoom, 'foreign', 3);
      player.lockerRoom = applyFactionShift(player.lockerRoom, 'veterans', 2);
      player.morale = clamp(player.morale + 4, 0, 100);
      headline = `${player.name} 在更衣室发表振奋人心的动员讲话`;
      message = `你的发言点燃了全队斗志，不同派系的队友纷纷起身致意！`;
    } else {
      player.lockerRoom.dressingRoomSupport = clamp(support + 1, 0, 100);
      player.morale = clamp(player.morale + 1, 0, 100);
      headline = `${player.name} 在更衣室主动发言鼓舞队友`;
      message = `你的发声姿态受到一定肯定，但仍需积累更多资历与战绩去真正凝聚全队。`;
    }
  }

  pushNewsArticles(state, [
    {
      id: `${weekKeyPrefix}${action}`,
      season: state.season,
      week: state.week,
      voice: 'official',
      outletName: '更衣室纪实',
      headline,
      body: message,
      tags: ['更衣室', '互动'],
      isImportant: false,
    },
  ]);

  state.prngState = rng.getState();
  return { state, success: true, message };
}

export function changePlayerLifestyle(
  inputState: GameState,
  tier: LifestyleTier,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法调整生活方式。' };
  }
  const res = changeLifestyleTier(state.player, tier);
  return { state, message: res.message };
}

export function hirePrivateStaff(
  inputState: GameState,
  staffType: PrivateStaffType,
): { state: GameState; success: boolean; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, success: false, message: '球员已退役，无法雇佣私人团队。' };
  }
  const res = upgradePrivateStaff(state.player, staffType);
  return { state, success: res.success, message: res.message };
}

export function switchPlayerAgent(
  inputState: GameState,
  agentId: string,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, message: '球员已退役，无法更换经纪人。' };
  }
  const found = AGENT_CATALOG.find((a) => a.id === agentId);
  if (!found) {
    return { state, message: '未找到指定经纪人。' };
  }
  if (state.player.agent.id === found.id) {
    return { state, message: '该经纪人当前已在为你代理。' };
  }
  const res = switchAgent(state.player, found);
  return { state, message: res.message };
}

// ============================================================================
// Training & Auto-Stop Settings
// ============================================================================

export function setTrainingPlan(
  inputState: GameState,
  focus: TrainingFocus,
  intensity: TrainingIntensity,
): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired) return state;
  state.player.trainingFocus = focus;
  state.player.trainingIntensity = intensity;
  return state;
}

export function updateAutoStopSettings(
  inputState: GameState,
  patch: Partial<AutoStopSettings>,
): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired) return state;
  state.autoStop = { ...state.autoStop, ...patch };
  return state;
}

export function applyPacingPreset(
  inputState: GameState,
  preset: PacingPreset,
): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired) return state;
  state.autoStop = {
    ...state.autoStop,
    ...PACING_PRESET_CONFIG[preset],
  };
  if (state.schedulerBudget) {
    state.schedulerBudget.keyMatchesBudgetMax = getKeyMatchBudgetMax(preset);
  }
  return state;
}

// ============================================================================
// Narrative Events & Season Rollover
// ============================================================================

export function resolvePendingStoryEvent(
  inputState: GameState,
  choiceId: string,
): { state: GameState; result: EventResolutionResult | null } {
  const state = cloneGameState(inputState);
  if (state.player.retired) return { state, result: null };
  const rng = new SeededRNG(state.prngState);
  const result = resolveStoryEventChoice(state, choiceId, rng);
  state.prngState = rng.getState();
  return { state, result };
}

export function acknowledgeSeasonSummary(inputState: GameState): GameState {
  const state = cloneGameState(inputState);
  if (state.player.retired || !state.pendingSeasonSummary) return state;

  const rng = new SeededRNG(state.prngState);
  const { player, world } = state;
  state.pendingSeasonSummary = null;

  const oldSeason = state.season;
  const newSeason = oldSeason + 1;
  state.season = newSeason;
  state.week = 1;
  state.pendingInternationalTournament = null;
  resetDisciplineForNewSeason(player);
  state.weekContext = {
    season: newSeason,
    week: 1,
    completedFixtureIds: [],
    matchLoad: 0,
    matchMinutes: 0,
    injectionExposure: 0,
    trainingSettled: false,
  };
  const preset: PacingPreset = state.autoStop.preset ?? 'balanced';
  state.schedulerBudget = {
    season: newSeason,
    aTierStopsUsed: 0,
    aTierBudgetMax: 7,
    lastATierStopWeek: -99,
    keyMatchesPausedUsed: 0,
    keyMatchesBudgetMax: getKeyMatchBudgetMax(preset),
    lastHighAcwrAlertWeek: -99,
    lastContractAlertSeason: -1,
  };

  // Strict contract lifecycle order:
  // 1) Pre-signed Bosman contract
  // 2) Active Loan (mandatory buyout -> auto settle; optional buyout -> keep pendingLoanBuyout; else return to parent & check parent contract!)
  // 3) Current non-loan contract expiry -> extensionOption -> FREE AGENCY!
  if (player.preSignedContract && state.season >= player.preSignedContract.startSeason) {
    activatePreSignedContract(state, rng);
  } else if (player.contract.isLoan && player.contract.parentClubId) {
    const buyout = state.pendingLoanBuyout;
    if (buyout && buyout.isMandatory) {
      changeClubRegistration(
        state,
        {
          kind: 'loan_buyout',
          targetClubId: buyout.borrowerClubId,
          agreedTerms: buyout.proposedTerms,
          loanBuyFee: buyout.buyoutFee,
        },
        rng,
      );
      state.pendingLoanBuyout = null;
    } else if (buyout && !buyout.isMandatory) {
      // Keep state.pendingLoanBuyout active so the player makes the S-tier choice!
    } else {
      // Pure loan or buyout not triggered -> return to parent club and inspect frozen parent contract
      changeClubRegistration(
        state,
        {
          kind: 'loan_return',
          targetClubId: player.contract.parentClubId,
        },
        rng,
      );
    }
  }

  // If NOT waiting on optional loan buyout AND NOT already a free agent, inspect current contract
  if (!state.pendingLoanBuyout && !player.contract.isLoan && !player.isFreeAgent) {
    if (player.contract.endSeason < newSeason) {
      if (player.contract.extensionOption === 'club_1yr' || player.contract.extensionOption === 'player_1yr') {
        player.contract.endSeason = newSeason;
        player.contract.years = 1;
        player.contract.extensionOption = 'none';
        if (player.contract.annualWageRisePercent > 0) {
          const nextGross = Math.round(
            player.contract.weeklyWageGross * (1 + player.contract.annualWageRisePercent / 100),
          );
          player.contract.weeklyWageGross = nextGross;
          player.contract.weeklyWageNet = computeNetWage(nextGross, player.contract.taxRate);
        }
        const curClub = getCurrentClub(state);
        pushNewsArticles(state, [
          {
            id: `news_ext_${newSeason}_${curClub.id}`,
            season: newSeason,
            week: 1,
            voice: 'official',
            outletName: '俱乐部官方公告',
            headline: `续约选项激活！${player.name} 与 ${curClub.name} 合同延续一年`,
            body: `合同中的 +1 年续约选项已正式执行，你将继续效力 ${curClub.name} 至 ${formatSeasonLabel(newSeason)} 赛季末。`,
            tags: ['合同', '续约选项'],
            isImportant: true,
          },
        ]);
      } else {
        // OFFICIAL FREE AGENCY! Zero wage, living expense ratchet continues, free agent offers spawn!
        enterFreeAgency(state);
        pushNewsArticles(state, [
          {
            id: `news_fa_${newSeason}`,
            season: newSeason,
            week: 1,
            voice: 'official',
            outletName: '转会市场快报',
            headline: `合同到期！${player.name} 正式成为自由球员`,
            body: `原合同已于 ${formatSeasonLabel(oldSeason)} 赛季末到期且未续约，你当前处于无薪自由身状态（个人生活开销仍照常扣除），经纪人已开始为你接洽免签与试训邀约。`,
            tags: ['自由身', '合同到期'],
            isImportant: true,
          },
        ]);
      }
    } else {
      // Contract remains active -> apply annual wage rise
      if (player.contract.annualWageRisePercent > 0) {
        const nextGross = Math.round(
          player.contract.weeklyWageGross * (1 + player.contract.annualWageRisePercent / 100),
        );
        player.contract.weeklyWageGross = nextGross;
        player.contract.weeklyWageNet = computeNetWage(nextGross, player.contract.taxRate);
      }
      player.contract.years = Math.max(1, player.contract.endSeason - newSeason + 1);
    }
  }

  // Refresh club, league, season stats, fixtures, world tables
  const regClub = getRegisteredClub(state);
  const club = regClub ?? getCurrentClub(state);
  const league = world.leagues[club.leagueId];
  const role = getRoleById(player.roleId);

  player.currentSeasonStats = createEmptySeasonStats(
    newSeason,
    player.age,
    club,
    league,
    Boolean(player.contract.isLoan),
  );
  if (!regClub) {
    player.currentSeasonStats.clubId = '';
    player.currentSeasonStats.clubName = '自由球员';
    player.currentSeasonStats.leagueId = '';
    player.currentSeasonStats.leagueName = '自由身市场';
  }
  player.currentSeasonStats.endOvr = player.ovr;
  player.medical.condition = 96;
  player.medical.sharpness = 72;
  player.medical.acuteLoad7d = 28;
  player.medical.chronicLoad28d = 30;
  player.medical.acwr = 0.93;
  player.medical.rehabObservationWeeks = 0;
  player.medical.seasonWeeksInjured = 0;

  // Reset promise tracker window softly for new season
  player.lockerRoom.promiseTracker.matchesEvaluated = 0;
  player.lockerRoom.promiseTracker.eligibleMatches = 0;
  player.lockerRoom.promiseTracker.consecutiveWeeksBroken = 0;

  initializeWorldSeason(world, newSeason, rng.fork('new_world'), player.nationality);
  state.fixtures = player.isFreeAgent
    ? []
    : generatePlayerSeasonFixtures(state, rng.fork('new_fixtures'));
  state.pendingOffers = player.isFreeAgent
    ? generateFreeAgentOffers(state, COUNTRIES_MAP, rng.fork('new_fa_offers'), 0)
    : [];
  state.activeNegotiation = null;
  state.negotiationCooldowns = {};
  recalculatePlayerOvrAndMarketValue(player, club.reputation, role?.attrWeights);

  state.prngState = rng.getState();
  state.lastUpdatedAt = Date.now();
  return state;
}

// ============================================================================
// Retirement Biography & Hall of Fame
// ============================================================================

export function buildHallOfFameEntry(state: GameState): HallOfFameEntry {
  const { player, seasonHistory, trophies } = state;
  const allStats =
    player.currentSeasonStats.appearances > 0 &&
    !seasonHistory.some((s) => s.season === player.currentSeasonStats.season && s.clubId === player.currentSeasonStats.clubId)
      ? [...seasonHistory, player.currentSeasonStats]
      : seasonHistory;

  const totalAppearances = allStats.reduce((s, x) => s + x.appearances, 0);
  const totalGoals = allStats.reduce((s, x) => s + x.goals, 0);
  const totalAssists = allStats.reduce((s, x) => s + x.assists, 0);
  const totalCleanSheets = allStats.reduce((s, x) => s + x.cleanSheets, 0);
  const peakOvr = Math.max(player.ovr, ...allStats.map((x) => x.endOvr || player.ovr));
  const ballonDors = trophies.filter((t) => t.name.includes('金球')).length;

  // Count high-rating core seasons (fair across positions)
  let eliteSeasons = 0;
  let strongSeasons = 0;
  for (const s of allStats) {
    if (s.appearances >= 18) {
      if (s.avgRating >= 7.65) eliteSeasons += 1;
      else if (s.avgRating >= 7.2) strongSeasons += 1;
    }
  }

  // Contribution-weighted trophy points (NO bench-passenger shortcuts!)
  const compStatsList = Object.values(player.competitionStats ?? {});
  let trophyScore = 0;
  for (const t of trophies) {
    if (t.competitionType === 'award') continue;
    if (t.competitionType === 'world_cup') {
      const hasCaps = player.nationalTeamCaps >= 10 || allStats.some((s) => s.season === t.season && s.nationalCaps >= 1);
      trophyScore += hasCaps ? 88 : 18;
      continue;
    }
    if (t.competitionType === 'continental_cup') {
      const hasCaps = player.nationalTeamCaps >= 6 || allStats.some((s) => s.season === t.season && s.nationalCaps >= 1);
      trophyScore += hasCaps ? 42 : 10;
      continue;
    }

    const compStat = compStatsList.find(
      (cs) => cs.season === t.season && cs.competitionType === t.competitionType,
    );
    const seasonRecord = allStats.find(
      (s) => s.season === t.season && s.clubName === t.clubName,
    );
    let contribFactor = 0.15; // default passenger weight
    if (compStat) {
      const apps = compStat.appearances;
      const starts = compStat.starts;
      if (t.competitionType === 'ucl') {
        contribFactor = apps >= 6 || starts >= 4 ? 1.0 : apps >= 3 ? 0.5 : 0.12;
      } else if (t.competitionType === 'league') {
        contribFactor = apps >= 20 ? 1.0 : apps >= 10 ? 0.55 : 0.15;
      } else {
        contribFactor = apps >= 3 ? 1.0 : apps >= 2 ? 0.55 : 0.18;
      }
    } else if (seasonRecord) {
      contribFactor =
        seasonRecord.appearances >= 24 ? 1.0 : seasonRecord.appearances >= 12 ? 0.5 : 0.15;
    }

    if (t.competitionType === 'ucl') {
      trophyScore += 58 * contribFactor;
    } else if (t.tier === 'major') {
      trophyScore += 28 * contribFactor;
    } else {
      trophyScore += 12 * contribFactor;
    }
  }

  const perMatchContrib =
    player.position === 'GK'
      ? (totalCleanSheets / Math.max(1, totalAppearances)) * 125 + Math.min(180, totalCleanSheets * 0.45)
      : player.position === 'CB' || player.position === 'LB' || player.position === 'RB'
        ? (totalCleanSheets / Math.max(1, totalAppearances)) * 85 +
          Math.min(0.6, (totalGoals + totalAssists) / Math.max(1, totalAppearances)) * 95 +
          Math.min(160, totalCleanSheets * 0.35)
        : Math.min(1.15, (totalGoals + totalAssists) / Math.max(1, totalAppearances)) * 130 +
          Math.min(260, totalGoals * 0.36 + totalAssists * 0.28);

  const ovrScore =
    peakOvr * 2.0 +
    Math.max(0, peakOvr - 80) * 5.5 +
    Math.max(0, peakOvr - 86) * 14.0;
  const careerLongevityScore = Math.min(650, totalAppearances) * 0.24;
  const seasonConsistencyScore = eliteSeasons * 34 + strongSeasons * 18;
  const nationalScore =
    Math.min(140, player.nationalTeamCaps) * 0.85 +
    Math.min(80, player.nationalTeamGoals * 1.1 + player.nationalTeamAssists * 0.7);
  const awardScore = ballonDors * 135;

  const legacyScore = Math.round(
    ovrScore +
      careerLongevityScore +
      perMatchContrib +
      seasonConsistencyScore +
      nationalScore +
      trophyScore +
      awardScore,
  );

  // Scarcity-calibrated 5-tier classification (no bench-passenger UCL shortcut!)
  // Empirically calibrated against multi-strategy 150-career simulations:
  //   足坛传奇 ~5% (2–8%), 一代宗师 ~13% (8–18%), 顶级名宿 ~25% (18–32%),
  //   联赛名将 ~35% (25–45%), 职业旅人 ~22% (10–30%)
  let legacyTier: HallOfFameEntry['legacyTier'] = '职业旅人';
  if (
    legacyScore >= 1450 ||
    (ballonDors >= 2 && totalAppearances >= 280 && peakOvr >= 87)
  ) {
    legacyTier = '足坛传奇';
  } else if (
    legacyScore >= 1040 ||
    (ballonDors >= 1 && totalAppearances >= 240 && peakOvr >= 85)
  ) {
    legacyTier = '一代宗师';
  } else if (legacyScore >= 720) {
    legacyTier = '顶级名宿';
  } else if (legacyScore >= 460) {
    legacyTier = '联赛名将';
  }

  const clubsPlayed = Array.from(
    new Set(allStats.map((s) => s.clubName).filter(Boolean)),
  );
  if (clubsPlayed.length === 0) {
    clubsPlayed.push(getCurrentClub(state).name);
  }

  const rng = new SeededRNG(`${state.seed}|bio|${state.season}`);
  const bio =
    player.retirementBiography ??
    composeRetirementBiography(state, rng);

  const startSeason = allStats[0]?.season ?? state.world.eraStartYear;

  return {
    id: `hof_${state.saveId}`,
    playerName: player.name,
    nationality: player.nationality,
    position: player.position,
    seed: state.seed,
    startSeason,
    retireSeason: state.season,
    retireAge: player.age,
    peakOvr: Math.round(clamp(peakOvr, 30, 99)),
    totalAppearances,
    totalGoals,
    totalAssists,
    nationalCaps: player.nationalTeamCaps,
    nationalGoals: player.nationalTeamGoals,
    trophiesCount: trophies.length,
    ballonDors,
    clubsPlayed,
    imprints: player.imprints.map((i) => i.name),
    legacyScore,
    legacyTier,
    biography: bio,
    recordedAt: Date.now(),
  };
}

export function retirePlayerCareer(
  inputState: GameState,
  reason = '在掌声与体面中告别绿茵赛场',
): { state: GameState; hallOfFameEntry: HallOfFameEntry } {
  const state = cloneGameState(inputState);
  if (state.player.retired) {
    return { state, hallOfFameEntry: buildHallOfFameEntry(state) };
  }
  const rng = new SeededRNG(state.prngState);

  state.player.retired = true;
  state.player.retirementReason = reason;
  state.activeLiveMatch = null;
  state.activeNegotiation = null;
  state.pendingEvent = null;
  state.pendingSeasonSummary = null;
  state.pendingLoanBuyout = null;
  state.pendingInternationalTournament = null;

  // Ensure current season stats AND any instant non-'award' trophies earned this season are attributed to their rightful club!
  for (const hist of state.seasonHistory) {
    if (hist.season === state.season && hist.clubName) {
      hist.trophies = mergeSeasonTrophies(state, state.season, hist.trophies, hist.clubName);
    }
  }
  const existingSeasonIdx = state.seasonHistory.findIndex(
    (s) =>
      s.season === state.player.currentSeasonStats.season &&
      s.clubId === state.player.currentSeasonStats.clubId,
  );
  if (existingSeasonIdx >= 0) {
    const existing = state.seasonHistory[existingSeasonIdx];
    existing.trophies = mergeSeasonTrophies(
      state,
      state.season,
      existing.trophies,
      existing.clubName || undefined,
    );
  } else if (
    state.player.currentSeasonStats.appearances > 0 ||
    state.trophies.some(
      (t) =>
        t.season === state.season &&
        t.competitionType !== 'award' &&
        (t.competitionType === 'world_cup' ||
          t.competitionType === 'continental_cup' ||
          t.clubName === state.player.currentSeasonStats.clubName),
    )
  ) {
    const mergedTrophies = mergeSeasonTrophies(
      state,
      state.season,
      state.player.currentSeasonStats.trophies,
      state.player.currentSeasonStats.clubName || undefined,
    );
    state.seasonHistory.push({
      ...state.player.currentSeasonStats,
      trophies: mergedTrophies,
      endOvr: state.player.ovr,
    });
  }

  state.player.retirementBiography = composeRetirementBiography(state, rng);
  state.milestones.push({
    season: state.season,
    week: state.week,
    title: '正式宣布退役',
    detail: `${state.player.age} 岁挂靴，原因：${reason}。`,
    category: 'retirement',
  });

  const hallOfFameEntry = buildHallOfFameEntry(state);
  state.prngState = rng.getState();
  state.lastUpdatedAt = Date.now();
  return { state, hallOfFameEntry };
}

export { computeOvr };
