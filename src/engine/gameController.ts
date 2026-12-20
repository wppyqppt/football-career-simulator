// ============================================================================
// Pure TypeScript Master Game Loop & Action Controller
// Integrates WorldSim, Dual-Track Matches, Training/ACWR, Contracts/Transfers,
// Relationships, Narrative Engine & Retirement Hall of Fame
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

import type {
  AutoStopSettings,
  ClubData,
  ContractTerms,
  CoreAttributes,
  CountryData,
  GameState,
  HallOfFameEntry,
  LifestyleTier,
  ManagerEntity,
  MatchFixture,
  MatchResult,
  NegotiationSession,
  SeasonSummaryReport,
  TrainingFocus,
  TrainingIntensity,
} from './types';
import {
  SQUAD_STATUS_META,
  clamp,
  formatSeasonLabel,
  isTransferWindowOpen,
} from './constants';
import { SeededRNG } from './prng';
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
  processWeeklyTrainingAndLoad,
  recalculatePlayerOvrAndMarketValue,
  resolvePreMatchInjection,
} from './trainingAndMedical';
import {
  acceptCurrentOffer,
  changeLifestyleTier,
  computeNetWage,
  evaluateCounterOffer,
  generateTransferOffers,
  startNegotiation,
  updateSquadPromiseTracker,
  updateWeeklyFinances,
  upgradePrivateStaff,
  walkAwayNegotiation,
  type PrivateStaffType,
} from './contractAndTransfer';
import {
  finishLiveMatchImmediately,
  initLiveMatch,
  resolveKeyMomentChoice,
  simulateFastMatch,
  stepLiveMatch,
  type MatchTraitBonusMap,
} from './matchEngine';
import {
  adjustManagerTrust,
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
  checkAndTriggerWeeklyEvent,
  composeRetirementBiography,
  pushNewsArticles,
  resolveStoryEventChoice,
  type EventResolutionResult,
} from './narrativeEngine';
import {
  applyMatchToStandings,
  generatePlayerSeasonFixtures,
  initializeWorldSeason,
  processSeasonEndWorld,
  simulateWorldWeek,
  sortStandings,
} from './worldSim';
import {
  createEmptySeasonStats,
  updateScoutReportAccuracy,
} from './scoutAndCreation';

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

export interface SmartAdvanceResult {
  state: GameState;
  stopReason: AdvanceStopReason;
  weeksAdvanced: number;
  messages: string[];
}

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

function getCurrentClub(state: GameState): ClubData {
  const club = state.world.clubs[state.player.clubId];
  if (club) return club;
  return Object.values(state.world.clubs)[0];
}

function getOrCreateClubManager(state: GameState, club: ClubData, rng: SeededRNG): ManagerEntity {
  const found = Object.values(state.world.managers).find((m) => m.currentClubId === club.id);
  if (found) return found;

  const fallback: ManagerEntity = {
    id: `mgr_auto_${club.id}`,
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

function getTotalCareerAppearances(state: GameState): number {
  const past = state.seasonHistory.reduce((acc, s) => acc + s.appearances, 0);
  return past + state.player.currentSeasonStats.appearances;
}

function getSeasonsAtCurrentClub(state: GameState): number {
  let count = 1;
  for (let i = state.seasonHistory.length - 1; i >= 0; i--) {
    if (state.seasonHistory[i].clubId === state.player.clubId) {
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
// Apply Completed Match Result into Career State
// ============================================================================

function recordCompletedMatchResult(
  state: GameState,
  fixture: MatchFixture,
  result: MatchResult,
  rng: SeededRNG,
  messages: string[],
): void {
  const { player, world } = state;
  const club = getCurrentClub(state);
  const manager = getOrCreateClubManager(state, club, rng);
  const role = getRoleById(player.roleId);
  const ps = result.playerStats;

  fixture.played = true;
  fixture.result = result;

  // Update league standings table for league matches
  if (fixture.competitionType === 'league') {
    const rows = world.standings[club.leagueId];
    if (rows) {
      applyMatchToStandings(rows, fixture.homeClubId, fixture.awayClubId, result.homeGoals, result.awayGoals);
      world.standings[club.leagueId] = sortStandings(rows, world.clubs);
    }
  }

  const playerGoalsTeam = fixture.isHome ? result.homeGoals : result.awayGoals;
  const oppGoalsTeam = fixture.isHome ? result.awayGoals : result.homeGoals;
  const playerWon = playerGoalsTeam > oppGoalsTeam;

  // Update season stats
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

    // Manager trust & morale
    const trustDelta =
      ps.rating >= 8.0 ? 4 : ps.rating >= 7.2 ? 2 : ps.rating < 5.8 ? -3 : 0;
    if (trustDelta !== 0) adjustManagerTrust(manager, trustDelta);
    player.morale = clamp(
      player.morale + (playerWon ? 2 : playerGoalsTeam === oppGoalsTeam ? 0 : -2) + (result.manOfTheMatch ? 3 : 0),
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

    // Rival head-to-head tracking
    const oppId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
    state.relationships = recordRivalHeadToHead(state.relationships, oppId, playerWon, ps.goals, rng);
  }

  // Growth sovereignty driven by playing time!
  const growth = applyMatchAndTrainingGrowth(
    player,
    ps,
    club.youthFacility,
    rng,
    role?.attrWeights,
  );
  ss.endOvr = player.ovr;

  // Squad status promise tracker
  if (fixture.competitionType === 'league' || fixture.importance >= 3) {
    const promiseRes = updateSquadPromiseTracker(player, ps.started);
    if (promiseRes.unlockedJustifiedTransfer && promiseRes.message) {
      messages.push(promiseRes.message);
    }
  }

  // Recalculate market value & scout report accuracy
  recalculatePlayerOvrAndMarketValue(player, club.reputation, role?.attrWeights);
  updateScoutReportAccuracy(player, getTotalCareerAppearances(state));

  // Press articles for key matches or standout nights
  if (fixture.isKeyMatch || ps.goals >= 2 || result.manOfTheMatch || ps.redCard || ps.playedWithInjection) {
    appendMatchPressNews(state, fixture, result, rng);
  }

  if (growth.ovrAfter > growth.ovrBefore) {
    messages.push(`能力跃升！你的综合实力提升至 ${growth.ovrAfter} (+${growth.ovrAfter - growth.ovrBefore})。`);
  }
  messages.push(result.summaryLine);
}

// ============================================================================
// Apply Transfer / Renewal / Loan Deal
// ============================================================================

function executeSignedContract(
  state: GameState,
  session: NegotiationSession,
  agreedTerms: ContractTerms,
  rng: SeededRNG,
  messages: string[],
): void {
  const { player, world } = state;
  const oldClub = getCurrentClub(state);
  const targetClub = world.clubs[session.clubId] ?? oldClub;
  const targetLeague = world.leagues[targetClub.leagueId];
  const targetCountry = getCountrySafe(targetClub.countryCode);
  const role = getRoleById(player.roleId);

  const normalizedTerms: ContractTerms = {
    ...agreedTerms,
    clubId: targetClub.id,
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
    state.pendingOffers = state.pendingOffers.filter((o) => o.id !== session.offerId);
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
    player.lockerRoom.promiseTracker = {
      promisedStatus: normalizedTerms.squadStatus,
      actualStartRatio: player.lockerRoom.promiseTracker.actualStartRatio,
      matchesEvaluated: 0,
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

  // Permanent Transfer or Loan move
  const isLoan = session.type === 'loan';
  const movedToRival = oldClub.rivals.includes(targetClub.id);
  const feeMillion = (session.transferFee ?? 0) / 1_000_000;

  // Save partial season stats line under old club if player already played significant matches
  if (player.currentSeasonStats.appearances >= 1) {
    state.seasonHistory.push({ ...player.currentSeasonStats });
  }

  // Move club
  player.clubId = targetClub.id;
  player.contract = {
    ...normalizedTerms,
    isLoan,
    parentClubId: isLoan ? oldClub.id : undefined,
    loanOptionType: isLoan ? session.loanOptionType ?? 'pure' : undefined,
    loanBuyFee: isLoan ? session.loanBuyFee ?? 0 : undefined,
  };
  player.preSignedContract = null;
  player.finance.balance += bonusNet;
  player.finance.careerEarningsNet += bonusNet;
  player.currentSeasonStats = createEmptySeasonStats(
    state.season,
    player.age,
    targetClub,
    targetLeague,
    isLoan,
  );
  player.lockerRoom = {
    ...player.lockerRoom,
    factions: normalizeFactionInfluences(player.lockerRoom.factions),
    tier: normalizedTerms.squadStatus === 'key_player' || normalizedTerms.squadStatus === 'first_team' ? 'regular' : 'fringe',
    dressingRoomSupport: 46,
    promiseTracker: {
      promisedStatus: normalizedTerms.squadStatus,
      actualStartRatio: 0,
      matchesEvaluated: 0,
      consecutiveWeeksBroken: 0,
      justifiedTransferUnlocked: false,
      transferRequested: false,
    },
  };

  // Oathbreaker check if joining arch-rival after public loyalty pledge
  if (!isLoan && movedToRival) {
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
  } else if (!isLoan && targetLeague.rules.wagePremiumMultiplier >= 1.6) {
    updateMediaPersonaAndImprints(player, {
      type: 'mercenary_move',
      season: state.season,
      clubId: targetClub.id,
      clubName: targetClub.name,
    });
  }

  // Record in world transfer log & milestones
  if (!isLoan) {
    state.world.transferLog = [
      {
        season: state.season,
        week: state.week,
        playerName: player.name,
        fromClubName: oldClub.name,
        toClubName: targetClub.name,
        feeMillion: Number(feeMillion.toFixed(1)),
        isPlayer: true,
      },
      ...state.world.transferLog,
    ].slice(0, 60);
  }

  state.milestones.push({
    season: state.season,
    week: state.week,
    title: isLoan ? `租借加盟 ${targetClub.name}` : `转会加盟 ${targetClub.name}`,
    detail: isLoan
      ? `从 ${oldClub.name} 租借至 ${targetClub.name} 寻求更多出场机会。`
      : `以 ${feeMillion > 0 ? `€${feeMillion.toFixed(1)}M` : '自由身'} 从 ${oldClub.name} 转会至 ${targetClub.name}。`,
    category: 'transfer',
  });

  // Regenerate remaining season fixtures for new club (only unplayed weeks > current week)
  const allNewFixtures = generatePlayerSeasonFixtures(state, rng.fork('new_club_fx'));
  state.fixtures = [
    ...state.fixtures.filter((f) => f.played),
    ...allNewFixtures.filter((f) => f.week > state.week),
  ].sort((a, b) => a.week - b.week);

  // Sync relationships at new club (keep old mentors/rivals!)
  const newMgr = getOrCreateClubManager(state, targetClub, rng);
  if (!newMgr.workedWithPlayer) {
    newMgr.workedWithPlayer = true;
    newMgr.trustInPlayer = clamp(54 + (normalizedTerms.squadStatus === 'key_player' ? 14 : 6), 40, 80);
    newMgr.relationshipTag = deriveManagerRelationTag(newMgr.trustInPlayer, newMgr.seasonsWorkedTogether);
  }
  syncClubRelationships(state, targetCountry, rng.fork('new_club_rels'));

  // Remove accepted offer & clear pending offers for cleanliness
  state.pendingOffers = [];
  recalculatePlayerOvrAndMarketValue(player, targetClub.reputation, role?.attrWeights);

  appendTransferOrContractNews(
    state,
    {
      kind: isLoan ? 'loan' : 'transfer',
      fromClubName: oldClub.name,
      toClubName: targetClub.name,
      feeMillion: Number(feeMillion.toFixed(1)),
      weeklyWageGross: normalizedTerms.weeklyWageGross,
      years: normalizedTerms.years,
      squadStatusLabel: SQUAD_STATUS_META[normalizedTerms.squadStatus].label,
    },
    rng,
  );

  messages.push(
    isLoan
      ? `租借手续完成！你已披上 ${targetClub.name} 战袍。`
      : `转会官宣！你正式加盟 ${targetClub.name}！`,
  );
}

// ============================================================================
// Season End Resolution & Summary Construction
// ============================================================================

function endSeasonAndBuildSummary(state: GameState, rng: SeededRNG): void {
  const { player, world, season } = state;
  const club = getCurrentClub(state);
  const league = world.leagues[club.leagueId];
  const role = getRoleById(player.roleId);

  const attrsBefore: CoreAttributes = { ...player.attributes };
  const ovrBefore = player.ovr;

  // 1. World end-of-season simulation (leagues, cups, continental, NT, awards, P/R, managers)
  const worldRes = processSeasonEndWorld(state, rng);

  // 2. Finalize season stats & push to career history
  player.currentSeasonStats.leaguePosition = worldRes.leagueFinish;
  player.currentSeasonStats.trophies = [...worldRes.trophiesWon, ...worldRes.individualAwards];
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

  // Update locker room tier & iron man imprint
  const seasonsAtClub = getSeasonsAtCurrentClub(state);
  updateLockerRoomStatus(player, club, seasonsAtClub);
  if (player.currentSeasonStats.appearances >= 34 && player.medical.totalWeeksInjured <= 2) {
    updateMediaPersonaAndImprints(player, {
      type: 'iron_man_season',
      season,
      clubId: club.id,
      clubName: club.name,
    });
  }
  if (seasonsAtClub >= 3 && player.currentSeasonStats.appearances >= 24) {
    updateMediaPersonaAndImprints(player, {
      type: 'academy_breakthrough',
      season,
      clubId: club.id,
      clubName: club.name,
    });
  }
  const uniqueClubsCount = new Set(state.seasonHistory.map((h) => h.clubId)).size;
  if (uniqueClubsCount >= 4) {
    updateMediaPersonaAndImprints(player, {
      type: 'journeyman_milestone',
      season,
      clubId: club.id,
      clubName: club.name,
    });
  }

  // Manager tenure tracking
  const curMgr = Object.values(world.managers).find((m) => m.currentClubId === club.id);
  if (curMgr) {
    curMgr.seasonsWorkedTogether += 1;
    curMgr.relationshipTag = deriveManagerRelationTag(curMgr.trustInPlayer, curMgr.seasonsWorkedTogether);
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
  if (player.preSignedContract) {
    const nextClub = world.clubs[player.preSignedContract.clubId];
    contractWarning = `你已与 ${nextClub?.name ?? '新俱乐部'} 签署博斯曼预合同，休赛期后将正式报到。`;
  } else if (player.contract.endSeason <= season) {
    contractWarning = `你与 ${club.name} 的合同已到期！请尽快续约或转投新东家。`;
  } else if (player.contract.endSeason === season + 1) {
    contractWarning = `合同仅剩最后 1 年，下赛季冬窗将开启博斯曼自由身通道。`;
  }

  // Narrative headline & summary body
  const allHonors = [...worldRes.trophiesWon, ...worldRes.individualAwards];
  const headline =
    allHonors.length > 0
      ? `${formatSeasonLabel(season)} 赛季收官：${club.name} 第 ${worldRes.leagueFinish} 名，斩获 ${allHonors.join('、')}`
      : `${formatSeasonLabel(season)} 赛季落幕：${player.name} 随 ${club.name} 位列联赛第 ${worldRes.leagueFinish} 名`;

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
    clubName: club.name,
    leagueName: league.name,
    leagueFinish: worldRes.leagueFinish,
    stats: { ...player.currentSeasonStats },
    trophiesWon: worldRes.trophiesWon,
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
  if (state.activeLiveMatch) {
    return { state, stopReason: 'key_match', messages: ['有正在进行的关键战等待你指挥。'] };
  }
  if (state.pendingEvent) {
    return { state, stopReason: 'story_event', messages: ['有待处理的生涯事件。'] };
  }

  const rng = new SeededRNG(state.prngState);
  const club = getCurrentClub(state);
  const country = getCountrySafe(club.countryCode);
  const role = getRoleById(player.roleId);

  // 1. Check fixtures scheduled for THIS week BEFORE running training so match load feeds ACWR
  const weekFixtures = state.fixtures.filter((f) => f.week === state.week && !f.played);
  const sortedFixtures = [...weekFixtures].sort((a, b) => b.importance - a.importance);

  // Check if there is a key match we should hand off to the Live Match UI
  const nextKeyMatch = sortedFixtures.find(
    (f) => f.isKeyMatch && state.autoStop.stopOnKeyMatch,
  );

  if (nextKeyMatch) {
    const dilemma = checkPreMatchMedicalDilemma(player, nextKeyMatch);
    const hasHardInjury = Boolean(player.medical.activeInjury) && !dilemma;

    if (!hasHardInjury) {
      const opp = getOpponentClub(state, nextKeyMatch);
      const mgr = getOrCreateClubManager(state, club, rng);
      const live = initLiveMatch({
        player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: nextKeyMatch,
        rng,
        traitBonuses: TRAIT_BONUS_MAP,
        rolePreferredStyles: role?.preferredStyles,
      });
      state.activeLiveMatch = live;
      state.prngState = rng.getState();
      return {
        state,
        stopReason: 'key_match',
        messages: [`关键战打响：${nextKeyMatch.competitionName} vs ${nextKeyMatch.opponentName}！`],
      };
    }
  }

  // 2. Fast-simulate all remaining matches this week (including key match if player auto-simmed or is hard-injured)
  let weeklyMatchLoad = 0;
  for (const fixture of sortedFixtures) {
    const opp = getOpponentClub(state, fixture);
    const mgr = getOrCreateClubManager(state, club, rng);
    const result = simulateFastMatch({
      player,
      club,
      opponent: opp,
      manager: mgr,
      fixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
      forcedMinutes: player.medical.activeInjury ? 0 : undefined,
      forcedStarted: player.medical.activeInjury ? false : undefined,
    });
    weeklyMatchLoad += result.playerStats.minutes > 0 ? Math.round(result.playerStats.fatigueCost * 0.95) : 0;
    recordCompletedMatchResult(state, fixture, result, rng, messages);
  }

  // 3. Weekly Training, Load & ACWR / Injury Check
  const trainingRes = processWeeklyTrainingAndLoad(
    player,
    weeklyMatchLoad,
    club.youthFacility,
    rng,
    role?.attrWeights,
    state.season,
    state.week,
  );
  if (trainingRes.warnings.length > 0) {
    messages.push(...trainingRes.warnings);
  }
  let stopReason: AdvanceStopReason | null = null;
  if (trainingRes.newInjury) {
    state.milestones.push({
      season: state.season,
      week: state.week,
      title: `遭遇伤病：${trainingRes.newInjury.name}`,
      detail: `预计缺阵 ${trainingRes.newInjury.totalWeeks} 周（本周负荷 ACWR ${trainingRes.acwr.toFixed(2)}）。`,
      category: 'injury',
    });
    if (state.autoStop.stopOnHighAcwrOrInjury) {
      stopReason = 'injury';
    }
  } else if (
    !stopReason &&
    state.autoStop.stopOnHighAcwrOrInjury &&
    trainingRes.acwr >= 1.45 &&
    !player.medical.activeInjury
  ) {
    stopReason = 'high_acwr';
  }

  // 4. Weekly personal finance & lifestyle ratchet
  updateWeeklyFinances(player, country.commercialMarket, rng);

  // 5. Simulate Global World Week (all 21 leagues + continental cups)
  simulateWorldWeek(state, rng);

  // 6. Transfer window & Bosman offer lifecycle
  const prevOfferCount = state.pendingOffers.length;
  state.pendingOffers = state.pendingOffers.filter((o) => o.expiresWeek >= state.week);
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
  const gotNewOffers = state.pendingOffers.length > prevOfferCount;
  if (!stopReason && gotNewOffers && state.autoStop.stopOnTransferOrContract) {
    stopReason = 'transfer_offer';
    messages.push(`收到 ${state.pendingOffers.length} 份新转会 / 租借 / 免签报价！`);
  }

  // 7. Narrative story event check (only enqueue blocking events when player opted in)
  if (!state.pendingEvent && !stopReason && state.autoStop.stopOnStoryEvent) {
    const ev = checkAndTriggerWeeklyEvent(state, rng);
    if (ev) {
      stopReason = 'story_event';
      messages.push(`生涯事件：${ev.title}`);
    }
  }

  // Weekly press digest every 4 weeks
  if (state.week % 4 === 0) {
    appendWeeklyDigestNews(state, rng);
  }

  // 8. Check Season End (completed week 52)
  if (state.week >= 52) {
    endSeasonAndBuildSummary(state, rng);
    state.prngState = rng.getState();
    return {
      state,
      stopReason: 'season_end',
      messages: [...messages, `${formatSeasonLabel(state.season)} 赛季圆满落幕，请查看赛季总结！`],
    };
  }

  // Advance calendar week
  state.week += 1;

  // Check arrival alerts on newly entered week
  if (!stopReason && state.autoStop.stopOnTransferWindow && (state.week === 27 || state.week === 1)) {
    stopReason = 'transfer_window_open';
    messages.push(state.week === 27 ? '冬季转会窗与博斯曼免签期正式开启！' : '夏季转会窗正式开启！');
  } else if (
    !stopReason &&
    state.autoStop.stopOnTransferOrContract &&
    state.week === 28 &&
    player.contract.endSeason <= state.season &&
    !player.preSignedContract
  ) {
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

  live.pendingPreMatchDilemma = null;

  if (decision === 'rest') {
    const club = getCurrentClub(state);
    const opp = getOpponentClub(state, live.fixture);
    const mgr = getOrCreateClubManager(state, club, rng);
    const fast = simulateFastMatch({
      player: state.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: live.fixture,
      rng,
      traitBonuses: TRAIT_BONUS_MAP,
      forcedMinutes: 0,
      forcedStarted: false,
    });
    const msgs: string[] = [resolution.narrativeLine];
    recordCompletedMatchResult(state, live.fixture, fast, rng, msgs);
    state.activeLiveMatch = null;
    state.prngState = rng.getState();
    return { state, message: msgs.join(' ') };
  }

  live.startedAsSub = !resolution.canStart;
  live.playedWithInjection = decision === 'inject';
  live.playerStats.playedWithInjection = decision === 'inject';
  live.playerStats.started = resolution.canStart;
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
  const live = state.activeLiveMatch;
  if (!live) return state;

  const rng = new SeededRNG(state.prngState);
  const club = getCurrentClub(state);
  const opp = getOpponentClub(state, live.fixture);
  const mgr = getOrCreateClubManager(state, club, rng);
  const role = getRoleById(state.player.roleId);

  stepLiveMatch(live, {
    player: state.player,
    club,
    opponent: opp,
    manager: mgr,
    fixture: live.fixture,
    rng,
    traitBonuses: TRAIT_BONUS_MAP,
    rolePreferredStyles: role?.preferredStyles,
  });

  state.prngState = rng.getState();
  return state;
}

export function chooseLiveMatchDecision(
  inputState: GameState,
  choiceId: string,
): { state: GameState; success: boolean; message: string } {
  const state = cloneGameState(inputState);
  const live = state.activeLiveMatch;
  if (!live || !live.pendingMoment) {
    return { state, success: false, message: '当前没有待决策的关键瞬间。' };
  }

  const rng = new SeededRNG(state.prngState);
  const res = resolveKeyMomentChoice(live, choiceId, state.player, rng);
  const club = getCurrentClub(state);
  const mgr = getOrCreateClubManager(state, club, rng);
  if (res.trustDelta !== 0) {
    adjustManagerTrust(mgr, res.trustDelta);
  }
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
  const live = state.activeLiveMatch;
  if (!live) return { state, messages: [] };

  const rng = new SeededRNG(state.prngState);
  const club = getCurrentClub(state);
  const opp = getOpponentClub(state, live.fixture);
  const mgr = getOrCreateClubManager(state, club, rng);
  const role = getRoleById(state.player.roleId);

  const result = finishLiveMatchImmediately(live, {
    player: state.player,
    club,
    opponent: opp,
    manager: mgr,
    fixture: live.fixture,
    rng,
    traitBonuses: TRAIT_BONUS_MAP,
    rolePreferredStyles: role?.preferredStyles,
  });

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
  const live = state.activeLiveMatch;
  if (!live) return { state, messages: [] };

  if (!live.finished) {
    const skipped = skipRestOfLiveMatch(state);
    return finalizeCompletedLiveMatch(skipped.state);
  }

  const rng = new SeededRNG(state.prngState);
  const playerGoals = live.fixture.isHome ? live.homeScore : live.awayScore;
  const oppGoals = live.fixture.isHome ? live.awayScore : live.homeScore;
  const motm =
    !live.playerStats.redCard &&
    live.playerStats.rating >= 7.6 &&
    playerGoals >= oppGoals &&
    rng.chance(0.65);

  const result: MatchResult = {
    homeGoals: live.homeScore,
    awayGoals: live.awayScore,
    playerStats: { ...live.playerStats },
    manOfTheMatch: motm,
    summaryLine: `vs ${live.fixture.opponentName}（${live.homeScore}-${live.awayScore}）：出场 ${live.playerStats.minutes} 分钟，${live.playerStats.goals}球${live.playerStats.assists}助，评分 ${live.playerStats.rating.toFixed(1)}${motm ? '，全场最佳！' : '。'}`,
  };

  const messages: string[] = [];
  recordCompletedMatchResult(state, live.fixture, result, rng, messages);
  state.activeLiveMatch = null;
  state.prngState = rng.getState();
  return { state, messages };
}

// ============================================================================
// Contract, Transfer, Finance & Agent Actions
// ============================================================================

export function openRenewalNegotiation(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
  const club = getCurrentClub(state);
  if ((state.negotiationCooldowns[club.id] ?? 0) > state.week) {
    return {
      state,
      message: `俱乐部暂时拒绝重启续约谈判（冷静期至第 ${state.negotiationCooldowns[club.id]} 周）。`,
    };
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
  });
  state.prngState = rng.getState();
  return { state, message: `已开启与 ${club.name} 的续约谈判桌。` };
}

export function openOfferNegotiation(
  inputState: GameState,
  offerId: string,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  const offer = state.pendingOffers.find((o) => o.id === offerId);
  if (!offer) {
    return { state, message: '报价已失效或不存在。' };
  }
  const club = state.world.clubs[offer.clubId];
  if (!club) {
    return { state, message: '目标俱乐部数据不存在。' };
  }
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
  });
  state.prngState = rng.getState();
  return { state, message: `已进入与 ${club.name} 的${offer.type === 'loan' ? '租借' : offer.type === 'bosman' ? '免签' : '转会'}谈判。` };
}

export function submitNegotiationCounter(
  inputState: GameState,
  demandTerms: ContractTerms,
): { state: GameState; outcome: string; message: string } {
  const state = cloneGameState(inputState);
  const session = state.activeNegotiation;
  if (!session) {
    return { state, outcome: 'none', message: '当前无进行中的谈判。' };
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
} {
  const state = cloneGameState(inputState);
  const session = state.activeNegotiation;
  if (!session || session.status !== 'active') {
    return { state, message: '当前无有效报价可接受。' };
  }
  const rng = new SeededRNG(state.prngState);
  const { session: accepted, agreedTerms } = acceptCurrentOffer(session);
  const messages: string[] = [];
  executeSignedContract(state, accepted, agreedTerms, rng, messages);
  state.activeNegotiation = null;
  state.prngState = rng.getState();
  return { state, message: messages.join(' ') };
}

export function walkAwayNegotiationDeal(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
  const session = state.activeNegotiation;
  if (!session) {
    return { state, message: '当前无进行中的谈判。' };
  }
  const { cooldownWeeks, trustPenalty } = walkAwayNegotiation(session);
  state.negotiationCooldowns[session.clubId] = state.week + cooldownWeeks;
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
  state.pendingOffers = state.pendingOffers.filter((o) => o.id !== offerId);
  return state;
}

export function requestTransfer(inputState: GameState): {
  state: GameState;
  message: string;
} {
  const state = cloneGameState(inputState);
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
    // Generate immediate market interest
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

export function changePlayerLifestyle(
  inputState: GameState,
  tier: LifestyleTier,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
  const res = changeLifestyleTier(state.player, tier);
  return { state, message: res.message };
}

export function hirePrivateStaff(
  inputState: GameState,
  staffType: PrivateStaffType,
): { state: GameState; success: boolean; message: string } {
  const state = cloneGameState(inputState);
  const res = upgradePrivateStaff(state.player, staffType);
  return { state, success: res.success, message: res.message };
}

export function switchPlayerAgent(
  inputState: GameState,
  agentId: string,
): { state: GameState; message: string } {
  const state = cloneGameState(inputState);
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
  state.player.trainingFocus = focus;
  state.player.trainingIntensity = intensity;
  return state;
}

export function updateAutoStopSettings(
  inputState: GameState,
  patch: Partial<AutoStopSettings>,
): GameState {
  const state = cloneGameState(inputState);
  state.autoStop = { ...state.autoStop, ...patch };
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
  const rng = new SeededRNG(state.prngState);
  const result = resolveStoryEventChoice(state, choiceId, rng);
  state.prngState = rng.getState();
  return { state, result };
}

export function acknowledgeSeasonSummary(inputState: GameState): GameState {
  const state = cloneGameState(inputState);
  if (!state.pendingSeasonSummary) return state;

  const rng = new SeededRNG(state.prngState);
  const { player, world } = state;
  state.pendingSeasonSummary = null;

  if (player.retired) return state;

  const oldSeason = state.season;
  const newSeason = oldSeason + 1;
  state.season = newSeason;
  state.week = 1;

  // Execute Bosman pre-signed transfer OR return from loan OR apply annual wage rise
  if (player.preSignedContract) {
    const pre = player.preSignedContract;
    const oldClub = getCurrentClub(state);
    const nextClub = world.clubs[pre.clubId] ?? oldClub;
    player.clubId = nextClub.id;
    player.contract = { ...pre };
    player.preSignedContract = null;
    pushNewsArticles(state, [
      {
        id: `news_bosman_join_${newSeason}`,
        season: newSeason,
        week: 1,
        voice: 'official',
        outletName: '俱乐部官方公告',
        headline: `自由身报到！${player.name} 正式加盟 ${nextClub.name}`,
        body: `此前通过博斯曼条款签下预合同的 ${player.name} 已正式完成注册，开启新赛季征程。`,
        tags: ['免签', '新赛季'],
        isImportant: true,
      },
    ]);
    syncClubRelationships(state, getCountrySafe(nextClub.countryCode), rng.fork('bosman_rels'));
  } else if (player.contract.isLoan && player.contract.parentClubId) {
    const loanClub = getCurrentClub(state);
    const parentClub = world.clubs[player.contract.parentClubId] ?? loanClub;
    if (
      player.contract.loanOptionType === 'mandatory_buy' ||
      (player.contract.loanOptionType === 'buy_option' && player.currentSeasonStats.avgRating >= 7.0)
    ) {
      // Activated buy option!
      player.contract = {
        ...player.contract,
        isLoan: false,
        parentClubId: undefined,
        loanOptionType: undefined,
        loanBuyFee: undefined,
        years: 3,
        startSeason: newSeason,
        endSeason: newSeason + 2,
      };
    } else {
      // Return to parent club
      const parentLeague = world.leagues[parentClub.leagueId];
      const parentCountry = getCountrySafe(parentClub.countryCode);
      player.clubId = parentClub.id;
      player.contract = {
        ...player.contract,
        clubId: parentClub.id,
        taxRate: parentCountry.taxRate,
        weeklyWageNet: computeNetWage(player.contract.weeklyWageGross, parentCountry.taxRate),
        isLoan: false,
        parentClubId: undefined,
        loanOptionType: undefined,
        loanBuyFee: undefined,
        years: Math.max(1, player.contract.endSeason - oldSeason),
        startSeason: newSeason,
        endSeason: Math.max(newSeason, player.contract.endSeason),
      };
      syncClubRelationships(state, parentCountry, rng.fork('loan_ret_rels'));
      if (parentLeague) {
        // refreshed below
      }
    }
  } else if (player.contract.endSeason < newSeason) {
    // Expired contract fallback: keep playing on a rolling 1-year emergency deal until player transfers/renews
    player.contract.endSeason = newSeason;
    player.contract.years = 1;
  } else {
    // Apply annual wage rise
    if (player.contract.annualWageRisePercent > 0) {
      const nextGross = Math.round(
        player.contract.weeklyWageGross * (1 + player.contract.annualWageRisePercent / 100),
      );
      player.contract.weeklyWageGross = nextGross;
      player.contract.weeklyWageNet = computeNetWage(nextGross, player.contract.taxRate);
    }
    player.contract.years = Math.max(1, player.contract.endSeason - newSeason + 1);
  }

  // Refresh club, league, season stats, fixtures, world tables
  const club = getCurrentClub(state);
  const league = world.leagues[club.leagueId];
  const role = getRoleById(player.roleId);

  player.currentSeasonStats = createEmptySeasonStats(newSeason, player.age, club, league, Boolean(player.contract.isLoan));
  player.currentSeasonStats.endOvr = player.ovr;
  player.medical.condition = 96;
  player.medical.sharpness = 72;
  player.medical.acuteLoad7d = 28;
  player.medical.chronicLoad28d = 30;
  player.medical.acwr = 0.93;
  player.medical.rehabObservationWeeks = 0;

  // Reset promise tracker window softly for new season
  player.lockerRoom.promiseTracker.matchesEvaluated = 0;
  player.lockerRoom.promiseTracker.consecutiveWeeksBroken = 0;

  initializeWorldSeason(world, newSeason, rng.fork('new_world'), player.nationality);
  state.fixtures = generatePlayerSeasonFixtures(state, rng.fork('new_fixtures'));
  state.pendingOffers = [];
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
  const peakOvr = Math.max(player.ovr, ...allStats.map((x) => x.endOvr || player.ovr));
  const ballonDors = trophies.filter((t) => t.name.includes('金球')).length;
  const uclTitles = trophies.filter((t) => t.competitionType === 'ucl').length;
  const worldCups = trophies.filter((t) => t.competitionType === 'world_cup').length;

  const clubsPlayed = Array.from(
    new Set(allStats.map((s) => s.clubName).filter(Boolean)),
  );
  if (clubsPlayed.length === 0) {
    clubsPlayed.push(getCurrentClub(state).name);
  }

  const legacyScore = Math.round(
    peakOvr * 2.2 +
      Math.min(600, totalAppearances) * 0.35 +
      totalGoals * 0.6 +
      totalAssists * 0.45 +
      player.nationalTeamCaps * 1.4 +
      trophies.length * 16 +
      uclTitles * 45 +
      worldCups * 75 +
      ballonDors * 110,
  );

  let legacyTier: HallOfFameEntry['legacyTier'] = '职业旅人';
  if (legacyScore >= 820 || ballonDors >= 2 || (worldCups >= 1 && uclTitles >= 1)) {
    legacyTier = '足坛传奇';
  } else if (legacyScore >= 580 || ballonDors >= 1 || uclTitles >= 1) {
    legacyTier = '一代宗师';
  } else if (legacyScore >= 410 || trophies.length >= 4) {
    legacyTier = '顶级名宿';
  } else if (legacyScore >= 280 || totalAppearances >= 180) {
    legacyTier = '联赛名将';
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
  const rng = new SeededRNG(state.prngState);

  state.player.retired = true;
  state.player.retirementReason = reason;
  state.activeLiveMatch = null;
  state.activeNegotiation = null;
  state.pendingEvent = null;
  state.pendingSeasonSummary = null;

  // Ensure current season stats included if meaningful
  if (
    state.player.currentSeasonStats.appearances > 0 &&
    !state.seasonHistory.some(
      (s) =>
        s.season === state.player.currentSeasonStats.season &&
        s.clubId === state.player.currentSeasonStats.clubId,
    )
  ) {
    state.seasonHistory.push({ ...state.player.currentSeasonStats });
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
