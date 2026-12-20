import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  TRAIT_CATALOG,
  TRAITS_MAP,
  canonicalizeTraitId,
  getRoleById,
  getRolesByPosition,
} from '../data/rolesAndTraits';
import { STORY_EVENT_TEMPLATES } from '../data/storyEvents';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  generateQuickThreeCandidates,
  rollScoutProfile,
} from './scoutAndCreation';
import {
  acknowledgeSeasonSummary,
  advanceLiveMatchTick,
  advanceOneWeek,
  applyPacingPreset,
  changeClubRegistration,
  changePlayerLifestyle,
  chooseLiveMatchDecision,
  cloneGameState,
  completeWeek,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  hirePrivateStaff,
  openOfferNegotiation,
  openRenewalNegotiation,
  performLockerRoomInteraction,
  rejectOffer,
  requestTransfer,
  requestWinterExit,
  resolvePendingStoryEvent,
  respondToLoanBuyout,
  retirePlayerCareer,
  settleFixture,
  skipRestOfLiveMatch,
  smartAdvance,
  submitNegotiationCounter,
  switchPlayerAgent,
  TRAIT_BONUS_MAP,
  walkAwayNegotiationDeal,
  acceptNegotiationDeal,
  activatePreSignedContract,
  buildHallOfFameEntry,
  settleTrophyBonusOnce,
} from './gameController';
import {
  allowsExtraTimeAtFullTime,
  buildMatchResultFromLiveState,
  initLiveMatch,
  isFirstLegFixture,
  isKnockoutFixture,
  isSecondLegFixture,
  isTrueSingleLegFinal,
  planDecisionMinutesForWindow,
  simulateFastMatch,
  stepLiveMatch,
} from './matchEngine';
import {
  computeNetWage,
  evaluateLoanBuyoutDecision,
  updateWeeklyFinances,
  validateContractCommit,
  validateNegotiationAction,
} from './contractAndTransfer';
import {
  evaluatePostMatchMedicalReview,
} from './trainingAndMedical';
import {
  buildInternationalFixtureForPlayer,
  createInternationalTournament,
  finishInternationalTournamentFast,
  isPlayerCalledUpForNationalTeam,
  settleInternationalPlayerMatch,
} from './internationalTournament';
import {
  createInitialDisciplineState,
  isSuspendedForCompetition,
} from './discipline';
import {
  createUniqueAutoManagerId,
  simulateManagerCarousel,
} from './relationshipsAndLockerRoom';
import { SeededRNG } from './prng';
import {
  getCircleMethodRoundPairings,
  getContinentalCompetitionForClub,
  getDomesticCupStateForClub,
  getTrophyEligibility,
  grantPlayerTrophyOnce,
  initializeWorldSeason,
  processSeasonEndWorld,
  simulateWorldWeek,
  sortStandings,
} from './worldSim';
import type {
  GameState,
  InternationalTournamentState,
  ManagerEntity,
  MatchFixture,
  MatchResult,
  TransferOffer,
} from './types';

function getManagerForClub(state: GameState, clubId: string, trust = 75): ManagerEntity {
  const existing = Object.values(state.world.managers).find((m) => m.currentClubId === clubId);
  if (existing) return { ...existing, trustInPlayer: trust };
  return {
    id: `mgr_test_${clubId}`,
    name: '测试主帅',
    currentClubId: clubId,
    formerClubIds: [],
    tacticalStyle: 'tiki_taka',
    reputation: 78,
    trustInPlayer: trust,
    seasonsWorkedTogether: 1,
    relationshipTag: trust >= 65 ? '信任' : trust < 20 ? '交恶' : '中立',
    youthTrust: 75,
    strictness: 65,
    workedWithPlayer: true,
    age: 48,
    nationality: 'ENG',
    preferredFormation: '4-3-3',
  };
}

function makeFreshState(
  seed = 'CODEX-INV-BASE',
  options?: {
    mode?: 'modern' | 'historical' | 'tutorial';
    startYear?: number;
    position?: GameState['player']['position'];
    preferredLeagueId?: string;
  },
): GameState {
  const mode = options?.mode ?? 'modern';
  const startYear = options?.startYear ?? 2025;
  const draft = createInitialCreationDraft(mode, startYear, seed);
  if (options?.position) {
    draft.position = options.position;
    draft.roleId = getRolesByPosition(options.position)[0].id;
  }
  const rolled = rollScoutProfile(draft, 'all', { consumeReroll: false });
  const offers = rolled.generatedProfile!.academyOffers;
  const chosen =
    (options?.preferredLeagueId
      ? offers.find((o) => {
          const tmp = createGameStateFromDraft(rolled, o.clubId);
          return tmp.world.clubs[o.clubId]?.leagueId === options.preferredLeagueId;
        })
      : undefined) ?? offers[0];
  return createGameStateFromDraft(rolled, chosen.clubId);
}

function makeDummyResult(
  homeGoals: number,
  awayGoals: number,
  minutes: number,
  started: boolean,
  fatigueCost = 14,
  rating = 7.4,
): MatchResult {
  return {
    homeGoals,
    awayGoals,
    manOfTheMatch: rating >= 8.2,
    summaryLine: '不变量校验赛果',
    playerStats: {
      minutes,
      started,
      rating,
      goals: minutes > 0 ? 1 : 0,
      assists: 0,
      xg: 0.4,
      xa: 0.2,
      keyPasses: 1,
      dribbles: 1,
      tackles: 1,
      saves: 0,
      yellowCards: 0,
      redCard: false,
      fatigueCost: minutes > 0 ? fatigueCost : 0,
      playedWithInjection: false,
    },
  };
}

function runOneSeasonFast(state: GameState): GameState {
  let cur = cloneGameState(state);
  cur.autoStop = {
    ...cur.autoStop,
    stopOnKeyMatch: false,
    stopOnHighAcwrOrInjury: false,
    stopOnTransferOrContract: false,
    stopOnStoryEvent: false,
    stopOnTransferWindow: false,
    stopOnMonthEnd: false,
  };
  let guard = 0;
  while (!cur.pendingSeasonSummary && guard < 80) {
    guard += 1;
    if (cur.activeLiveMatch) {
      if (cur.activeLiveMatch.pendingPreMatchDilemma) {
        cur = handlePreMatchMedicalDecision(cur, 'rest').state;
      } else {
        cur = skipRestOfLiveMatch(cur).state;
        if (cur.activeLiveMatch) cur = finalizeCompletedLiveMatch(cur).state;
      }
      continue;
    }
    if (cur.pendingEvent) {
      cur = resolvePendingStoryEvent(cur, cur.pendingEvent.choices[0].id).state;
      continue;
    }
    if (cur.player.isFreeAgent && cur.pendingOffers.length > 0 && !cur.activeNegotiation) {
      cur = openOfferNegotiation(cur, cur.pendingOffers[0].id).state;
      if (cur.activeNegotiation) {
        cur = acceptNegotiationDeal(cur).state;
        continue;
      }
    }
    cur = smartAdvance(cur, 60).state;
  }
  return cur;
}

describe('Codex Section 12 — 14 Mandatory Regression Invariants', () => {
  // 1. competitionIntegrity
  it('1. competitionIntegrity: all 21 leagues play exact 2*(N-1) double round-robin with GF === GA', () => {
    const state = makeFreshState('INV-01-COMP', { startYear: 2025 });
    const leagueIds = Object.keys(state.world.leagues);
    expect(leagueIds.length).toBe(21);

    const rng = new SeededRNG(state.prngState);
    for (let w = 1; w <= 52; w++) {
      state.week = w;
      simulateWorldWeek(state, rng);
    }
    processSeasonEndWorld(state, rng);

    for (const leagueId of leagueIds) {
      const league = state.world.leagues[leagueId];
      const table = state.world.standings[leagueId];
      expect(table, `standings missing for ${leagueId}`).toBeDefined();
      const n = table.length;
      expect(n).toBeGreaterThanOrEqual(2);

      const expectedPlayed = 2 * (n - 1);
      // Verify known marquee counts
      if (leagueId === 'eng_1') expect(expectedPlayed).toBe(38);
      if (leagueId === 'eng_2') expect(expectedPlayed).toBe(46);

      let totalGf = 0;
      let totalGa = 0;
      let totalWon = 0;
      let totalLost = 0;
      let totalDrawn = 0;

      for (const row of table) {
        expect(row.played, `${leagueId}:${row.clubId} played`).toBe(expectedPlayed);
        expect(row.won + row.drawn + row.lost).toBe(expectedPlayed);
        expect(row.points).toBe(row.won * 3 + row.drawn);
        totalGf += row.gf;
        totalGa += row.ga;
        totalWon += row.won;
        totalLost += row.lost;
        totalDrawn += row.drawn;
      }

      expect(totalGf, `${leagueId} GF === GA`).toBe(totalGa);
      expect(totalWon, `${leagueId} won === lost`).toBe(totalLost);
      expect(totalDrawn % 2, `${leagueId} drawn even`).toBe(0);

      // Verify strict home/away double round-robin schedule
      const sch = state.world.leagueSchedules?.[leagueId];
      expect(sch).toBeDefined();
      expect(sch!.totalRounds).toBe(expectedPlayed);
      expect(league.id).toBe(leagueId);
    }
  });

  // 2. cupProgression
  it('2. cupProgression: eliminated player gets zero future cup ties; winning final awards champion & trophy', () => {
    // Case A: Elimination stops progression
    const sLose = makeFreshState('INV-02-CUP-LOSE', { startYear: 2025 });
    const clubLose = sLose.world.clubs[sLose.player.clubId];
    const cupLose = getDomesticCupStateForClub(sLose.world, clubLose.id);
    expect(cupLose).not.toBeNull();

    const firstCupFx = sLose.fixtures.find((f) => f.competitionType === 'domestic_cup' && !f.played);
    expect(firstCupFx).toBeDefined();

    const loseRes = firstCupFx!.isHome
      ? makeDummyResult(0, 2, 90, true)
      : makeDummyResult(2, 0, 90, true);
    const settledLose = settleFixture(sLose, firstCupFx!.id, loseRes, new SeededRNG('cup_lose'));
    expect(settledLose.settled).toBe(true);

    // Advance remainder of season; player must NEVER receive another domestic cup fixture
    sLose.week = firstCupFx!.week;
    for (let w = firstCupFx!.week; w <= 52; w++) {
      sLose.week = w;
      simulateWorldWeek(sLose, new SeededRNG(`cup_lose_w${w}`));
    }
    const remainingCupFx = sLose.fixtures.filter(
      (f) => f.competitionType === 'domestic_cup' && f.id !== firstCupFx!.id && !f.played,
    );
    expect(remainingCupFx.length).toBe(0);
    expect(cupLose!.championClubId).not.toBe(clubLose.id);

    // Case B: Winning every tie through the final crowns champion and awards real trophy
    const sWin = makeFreshState('INV-02-CUP-WIN', { startYear: 2025 });
    const clubWin = sWin.world.clubs[sWin.player.clubId];
    const cupWin = getDomesticCupStateForClub(sWin.world, clubWin.id);
    expect(cupWin).not.toBeNull();

    let cupMatchesWon = 0;
    for (let w = 1; w <= 52; w++) {
      sWin.week = w;
      const dueCup = sWin.fixtures.filter(
        (f) => f.competitionType === 'domestic_cup' && !f.played && f.week <= w,
      );
      for (const fx of dueCup) {
        const winRes = fx.isHome
          ? makeDummyResult(3, 0, 90, true, 12, 8.1)
          : makeDummyResult(0, 3, 90, true, 12, 8.1);
        settleFixture(sWin, fx.id, winRes, new SeededRNG(`cup_win_${cupMatchesWon}`));
        cupMatchesWon += 1;
      }
      simulateWorldWeek(sWin, new SeededRNG(`cup_win_world_${w}`));
      if (cupWin!.championClubId === clubWin.id) break;
    }

    expect(cupMatchesWon).toBeGreaterThanOrEqual(2);
    expect(cupWin!.championClubId).toBe(clubWin.id);
    expect(sWin.trophies.some((t) => t.competitionType === 'domestic_cup' && t.clubName === clubWin.name)).toBe(true);
  });

  // 3. continentalFormat
  it('3. continentalFormat: 2023 UCL is 32-team 8x6 groups; 2024/25 UCL is 36-team 8-match Swiss & writes player results', () => {
    // 2023/24 UCL: group_32 (8 groups × 4 teams × 6 matches each)
    const s2023 = makeFreshState('INV-03-UCL-2023', { startYear: 2023 });
    const ucl23 = s2023.world.continental.ucl;
    expect(ucl23.format).toBe('group_32');
    expect(ucl23.groups).toBeDefined();
    expect(ucl23.groups!.length).toBe(8);
    expect(ucl23.groups!.reduce((sum, g) => sum + g.table.length, 0)).toBe(32);

    // Finish all group matches (including any player club group tie if drafted into UCL)
    const rng23 = new SeededRNG('UCL23-SIM');
    for (let w = 1; w <= 52; w++) {
      s2023.week = w;
      for (const fx of s2023.fixtures) {
        if (fx.competitionType === 'ucl' && !fx.played && fx.week <= w) {
          settleFixture(s2023, fx.id, makeDummyResult(2, 1, 90, true), rng23);
        }
      }
      simulateWorldWeek(s2023, rng23);
    }
    for (const grp of ucl23.groups!) {
      expect(grp.table.length).toBe(4);
      for (const row of grp.table) {
        expect(row.played, `group ${grp.groupId} club ${row.clubId} played`).toBe(6);
      }
    }

    // 2024/25 UCL: swiss_36 (36 teams, 8 league-phase matches each + playoff + knockouts)
    const s2024 = makeFreshState('INV-03-UCL-2024', { startYear: 2024 });
    const ucl24 = s2024.world.continental.ucl;
    expect(ucl24.format).toBe('swiss_36');
    expect(ucl24.leaguePhaseTable.length).toBe(36);
    const leaguePhaseFixtures = (ucl24.fixtures ?? []).filter((f) => f.stage === 'league_phase');
    expect(leaguePhaseFixtures.length).toBe((36 * 8) / 2); // 144 matches -> 8 per club

    // Verify player UCL result writes directly into authoritative UCL standings!
    const playerClubId = ucl24.leaguePhaseTable[0].clubId;
    const sampleCf = leaguePhaseFixtures.find(
      (f) => f.homeClubId === playerClubId || f.awayClubId === playerClubId,
    )!;
    expect(sampleCf).toBeDefined();
    const isHome = sampleCf.homeClubId === playerClubId;
    const oppId = isHome ? sampleCf.awayClubId : sampleCf.homeClubId;
    const oppClub = s2024.world.clubs[oppId];
    const pClub = s2024.world.clubs[playerClubId];
    s2024.player.clubId = playerClubId;
    s2024.player.contract.clubId = playerClubId;

    const uclFx: MatchFixture = {
      id: sampleCf.id,
      season: s2024.season,
      week: sampleCf.week,
      competitionType: 'ucl',
      competitionId: 'ucl',
      competitionName: ucl24.name,
      roundName: sampleCf.roundName,
      roundIndex: sampleCf.matchday,
      homeClubId: sampleCf.homeClubId,
      awayClubId: sampleCf.awayClubId,
      opponentName: oppClub?.name ?? oppId,
      isHome,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    };
    s2024.fixtures.push(uclFx);
    const res = isHome
      ? makeDummyResult(4, 1, 90, true, 14, 8.6)
      : makeDummyResult(1, 4, 90, true, 14, 8.6);
    settleFixture(s2024, uclFx.id, res, new SeededRNG('UCL24-PLAYER'));

    const pRow = ucl24.leaguePhaseTable.find((r) => r.clubId === playerClubId)!;
    expect(pRow.played).toBeGreaterThanOrEqual(1);
    expect(pRow.gf).toBeGreaterThanOrEqual(4);
    expect(pRow.ga).toBeGreaterThanOrEqual(1);
    expect(pRow.points).toBeGreaterThanOrEqual(3);
    expect(getContinentalCompetitionForClub(s2024.world, pClub.id)?.id).toBe('ucl');

    // Finish the rest of 2024/25 UCL (including any remaining player UCL fixture) and confirm 8 league-phase matches
    const rng24 = new SeededRNG('UCL24-REST');
    for (let w = 1; w <= 52; w++) {
      s2024.week = w;
      for (const fx of s2024.fixtures) {
        if (fx.competitionType === 'ucl' && !fx.played && fx.week <= w) {
          settleFixture(s2024, fx.id, makeDummyResult(2, 1, 90, true), rng24);
        }
      }
      simulateWorldWeek(s2024, rng24);
    }
    for (const row of ucl24.leaguePhaseTable) {
      expect(row.played, `swiss club ${row.clubId} played`).toBe(8);
    }
    expect(ucl24.championClubId).toBeTruthy();
  });

  // 4. liveMatchPersistence
  it('4. liveMatchPersistence: JSON round-trip mid-live-match preserves fixtureId and never replays', () => {
    let state = makeFreshState('INV-04-LIVE-JSON', { startYear: 2025 });
    state.autoStop = {
      ...state.autoStop,
      stopOnKeyMatch: true,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    };

    let guard = 0;
    while (!state.activeLiveMatch && guard < 40) {
      guard += 1;
      const adv = advanceOneWeek(state);
      state = adv.state;
      if (state.pendingEvent) {
        state = resolvePendingStoryEvent(state, state.pendingEvent.choices[0].id).state;
      }
    }
    expect(state.activeLiveMatch).not.toBeNull();
    const targetFixtureId = state.activeLiveMatch!.fixtureId!;
    expect(targetFixtureId).toBeTruthy();

    if (state.activeLiveMatch!.pendingPreMatchDilemma) {
      state = handlePreMatchMedicalDecision(state, 'inject').state;
    }
    state = advanceLiveMatchTick(state);

    // Perform full JSON save/load round-trip mid-match!
    const restored: GameState = JSON.parse(JSON.stringify(state));
    expect(restored.activeLiveMatch?.fixtureId).toBe(targetFixtureId);

    // Finish & settle on restored state
    restored.activeLiveMatch = skipRestOfLiveMatch(restored).state.activeLiveMatch;
    const finalized = finalizeCompletedLiveMatch(restored);
    const settledState = finalized.state;

    expect(settledState.activeLiveMatch).toBeNull();
    const authFixture = settledState.fixtures.find((f) => f.id === targetFixtureId)!;
    expect(authFixture).toBeDefined();
    expect(authFixture.played).toBe(true);
    expect(authFixture.result).toBeDefined();

    // Advancing again must NEVER replay or re-open the same fixture
    const appsAfter = settledState.player.currentSeasonStats.appearances;
    const nextAdv = advanceOneWeek(settledState);
    expect(nextAdv.state.activeLiveMatch?.fixtureId ?? null).not.toBe(targetFixtureId);
    expect(nextAdv.state.fixtures.find((f) => f.id === targetFixtureId)!.played).toBe(true);
    expect(nextAdv.state.player.currentSeasonStats.appearances).toBeGreaterThanOrEqual(appsAfter);
  });

  // 5. participation
  it('5. participation: zero key moments before sub enteredAt; not_selected / unused_sub get 0 mins & 0 load', () => {
    const state = makeFreshState('INV-05-PART');
    const club = state.world.clubs[state.player.clubId];
    const opp = Object.values(state.world.clubs).find((c) => c.id !== club.id)!;
    const role = getRoleById(state.player.roleId);
    const fx: MatchFixture = {
      id: 'fix_part_test',
      season: state.season,
      week: 10,
      competitionType: 'league',
      competitionName: '测试联赛',
      roundName: '第 10 轮',
      homeClubId: club.id,
      awayClubId: opp.id,
      opponentName: opp.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 4,
      played: false,
    };

    // Bench player: ALL decision minutes must be >= enteredAt (no 27' breakaway!)
    const enteredAt = 62;
    const planned = planDecisionMinutesForWindow(enteredAt, 90, fx, new SeededRNG('PART-BENCH'));
    expect(planned.length).toBeGreaterThanOrEqual(1);
    for (const m of planned) {
      expect(m).toBeGreaterThanOrEqual(enteredAt);
      expect(m).toBeLessThanOrEqual(90);
    }

    // Injured player without injection eligibility: strictly 0 minutes, 0 moments, 0 fatigueCost
    const injState = cloneGameState(state);
    injState.player.medical.activeInjury = {
      id: 'inj_part_hard',
      bodyPart: 'knee_acl',
      name: '十字韧带重伤',
      severity: 'serious',
      weeksRemaining: 20,
      totalWeeks: 24,
      canPlayWithInjection: false,
      injectionRiskMultiplier: 3,
      sustainedWeek: 1,
      sustainedSeason: injState.season,
    };
    const notSelLive = initLiveMatch({
      fixture: fx,
      player: injState.player,
      club,
      opponent: opp,
      manager: getManagerForClub(injState, club.id, 10),
      rng: new SeededRNG('PART-NOTSEL'),
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
    });
    expect(['injured_out', 'not_selected']).toContain(notSelLive.selectionStatus);
    expect(notSelLive.enteredAt).toBeNull();
    expect(notSelLive.momentsRemaining).toEqual([]);
    const nsRes = buildMatchResultFromLiveState(notSelLive, injState.player, new SeededRNG('PART-NS-RES'));
    expect(nsRes.playerStats.minutes).toBe(0);
    expect(nsRes.playerStats.started).toBe(false);
    expect(nsRes.playerStats.fatigueCost).toBe(0);

    // unused_sub / not_selected via low trust & low OVR
    const benchState = cloneGameState(state);
    benchState.player.ovr = 45;
    benchState.player.contract.squadStatus = 'youth';
    const lowLive = initLiveMatch({
      fixture: fx,
      player: benchState.player,
      club: { ...club, reputation: 98 },
      opponent: opp,
      manager: getManagerForClub(benchState, club.id, 5),
      rng: new SeededRNG('PART-UNUSED'),
      traitBonuses: TRAIT_BONUS_MAP,
      rolePreferredStyles: role?.preferredStyles,
    });
    if (lowLive.enteredAt === null) {
      expect(lowLive.momentsRemaining).toEqual([]);
      const usRes = buildMatchResultFromLiveState(lowLive, benchState.player, new SeededRNG('PART-US-RES'));
      expect(usRes.playerStats.minutes).toBe(0);
      expect(usRes.playerStats.fatigueCost).toBe(0);
    } else {
      // If selected as late sub, EVERY moment must be >= enteredAt!
      const entered = lowLive.enteredAt!;
      for (const mm of lowLive.momentsRemaining) {
        expect(mm).toBeGreaterThanOrEqual(entered);
      }
    }
  });

  // 6. weeklyLoad
  it('6. weeklyLoad: live & fast match feed identical weekContext.matchLoad formula; 0 mins adds 0 load', () => {
    // Fast match with >0 mins
    const sFast = makeFreshState('INV-06-LOAD-FAST');
    const fxFast = sFast.fixtures.find((f) => !f.played)!;
    const club = sFast.world.clubs[sFast.player.clubId];
    const opp = sFast.world.clubs[fxFast.isHome ? fxFast.awayClubId : fxFast.homeClubId];
    const fastRes = simulateFastMatch({
      fixture: fxFast,
      player: sFast.player,
      club,
      opponent: opp,
      manager: getManagerForClub(sFast, club.id, 75),
      rng: new SeededRNG('LOAD-FAST'),
      forcedStarted: true,
      forcedMinutes: 90,
      traitBonuses: TRAIT_BONUS_MAP,
    });
    settleFixture(sFast, fxFast.id, fastRes, new SeededRNG('LOAD-SETTLE-FAST'));
    expect(sFast.weekContext!.matchLoad).toBe(Math.round(fastRes.playerStats.fatigueCost * 0.95));
    expect(sFast.weekContext!.matchLoad).toBeGreaterThan(0);

    // Live match settled through same settleFixture pipeline
    const sLive = makeFreshState('INV-06-LOAD-LIVE');
    const fxLive = sLive.fixtures.find((f) => !f.played)!;
    const clubL = sLive.world.clubs[sLive.player.clubId];
    const oppL = sLive.world.clubs[fxLive.isHome ? fxLive.awayClubId : fxLive.homeClubId];
    const mgrL = getManagerForClub(sLive, clubL.id, 85);
    let live = initLiveMatch({
      fixture: fxLive,
      player: sLive.player,
      club: clubL,
      opponent: oppL,
      manager: mgrL,
      rng: new SeededRNG('LOAD-LIVE'),
      traitBonuses: TRAIT_BONUS_MAP,
    });
    while (!live.finished) {
      live = stepLiveMatch(live, {
        fixture: fxLive,
        player: sLive.player,
        club: clubL,
        opponent: oppL,
        manager: mgrL,
        rng: new SeededRNG('LOAD-LIVE-STEP'),
        traitBonuses: TRAIT_BONUS_MAP,
      });
      if (live.pendingMoment) {
        live.pendingMoment = null; // simplify stepping
      }
    }
    const liveRes = buildMatchResultFromLiveState(live, sLive.player, new SeededRNG('LOAD-LIVE-RES'));
    settleFixture(sLive, fxLive.id, liveRes, new SeededRNG('LOAD-SETTLE-LIVE'));
    expect(sLive.weekContext!.matchLoad).toBe(Math.round(liveRes.playerStats.fatigueCost * 0.95));

    // 0-minute match strictly adds 0 load
    const sZero = makeFreshState('INV-06-LOAD-ZERO');
    const fxZero = sZero.fixtures.find((f) => !f.played)!;
    settleFixture(sZero, fxZero.id, makeDummyResult(1, 0, 0, false, 15), new SeededRNG('LOAD-ZERO'));
    expect(sZero.weekContext!.matchLoad).toBe(0);
    expect(sZero.weekContext!.matchMinutes).toBe(0);
  });

  // 7. loanLifecycle
  it('7. loanLifecycle: pure loan freezes & restores parentContract with natural endSeason; buyout executes cleanly', () => {
    // Part A: Pure loan preserves & restores parentContract
    const state = makeFreshState('INV-07-LOAN');
    const parentClubId = state.player.clubId;
    const origEndSeason = state.season + 2;
    const origWage = 48_000;
    state.player.contract.endSeason = origEndSeason;
    state.player.contract.weeklyWageGross = origWage;
    state.player.contract.weeklyWageNet = computeNetWage(origWage, state.player.contract.taxRate);
    const parentContractSnapshot = { ...state.player.contract };

    const borrower = Object.values(state.world.clubs).find((c) => c.id !== parentClubId)!;
    const loanTerms = {
      ...state.player.contract,
      clubId: borrower.id,
      years: 1,
      startSeason: state.season,
      endSeason: state.season,
      weeklyWageGross: 20_000,
      isLoan: true,
      parentClubId,
    };
    changeClubRegistration(
      state,
      {
        kind: 'loan',
        targetClubId: borrower.id,
        agreedTerms: loanTerms,
        loanOptionType: 'pure',
      },
      new SeededRNG('LOAN-OUT'),
    );
    expect(state.player.clubId).toBe(borrower.id);
    expect(state.player.contract.isLoan).toBe(true);
    expect(state.player.parentContract).not.toBeNull();
    expect(state.player.parentContract!.clubId).toBe(parentClubId);
    expect(state.player.parentContract!.endSeason).toBe(origEndSeason);
    expect(state.player.parentContract!.weeklyWageGross).toBe(parentContractSnapshot.weeklyWageGross);

    // Return at end of season -> parentContract restored with natural remaining years!
    state.season += 1;
    changeClubRegistration(
      state,
      { kind: 'loan_return', targetClubId: parentClubId },
      new SeededRNG('LOAN-RET'),
    );
    expect(state.player.clubId).toBe(parentClubId);
    expect(state.player.contract.isLoan).toBe(false);
    expect(state.player.parentContract).toBeNull();
    expect(state.player.contract.endSeason).toBe(origEndSeason);
    expect(state.player.contract.weeklyWageGross).toBe(origWage);

    // Part B: Optional buyout flow via pendingLoanBuyout + respondToLoanBuyout(true)
    const sBuy = makeFreshState('INV-07-BUYOUT');
    const pClubId = sBuy.player.clubId;
    const bor = Object.values(sBuy.world.clubs).find((c) => c.id !== pClubId)!;
    sBuy.player.currentSeasonStats.appearances = 28;
    sBuy.player.currentSeasonStats.avgRating = 7.7;
    changeClubRegistration(
      sBuy,
      {
        kind: 'loan',
        targetClubId: bor.id,
        agreedTerms: {
          ...sBuy.player.contract,
          clubId: bor.id,
          isLoan: true,
          parentClubId: pClubId,
          loanOptionType: 'buy_option',
          loanBuyFee: 18_000_000,
          endSeason: sBuy.season,
        },
        loanOptionType: 'buy_option',
        loanBuyFee: 18_000_000,
      },
      new SeededRNG('LOAN-OPT-OUT'),
    );
    const evaluated = evaluateLoanBuyoutDecision(sBuy, new SeededRNG('LOAN-OPT-EVAL'));
    if (evaluated) {
      sBuy.pendingLoanBuyout = { ...evaluated, isMandatory: false };
      const accepted = respondToLoanBuyout(sBuy, true);
      expect(accepted.state.pendingLoanBuyout).toBeNull();
      expect(accepted.state.player.clubId).toBe(bor.id);
      expect(accepted.state.player.contract.isLoan).toBe(false);
      expect(accepted.state.player.parentContract).toBeNull();
    } else {
      // Force optional buyout payload to verify respondToLoanBuyout transaction directly
      sBuy.pendingLoanBuyout = {
        id: 'buyout_test',
        season: sBuy.season,
        borrowerClubId: bor.id,
        borrowerClubName: bor.name,
        parentClubId: pClubId,
        parentClubName: sBuy.world.clubs[pClubId].name,
        buyoutFee: 18_000_000,
        isMandatory: false,
        proposedTerms: {
          ...sBuy.player.contract,
          clubId: bor.id,
          isLoan: false,
          parentClubId: undefined,
          years: 4,
          endSeason: sBuy.season + 3,
        },
        reasonText: '测试买断',
      };
      const accepted = respondToLoanBuyout(sBuy, true);
      expect(accepted.state.pendingLoanBuyout).toBeNull();
      expect(accepted.state.player.clubId).toBe(bor.id);
      expect(accepted.state.player.contract.isLoan).toBe(false);
    }
  });

  // 8. bosmanLifecycle
  it('8. bosmanLifecycle: max 1 preSignedContract, second Bosman rejected, bonus paid once, cooldown enforced', () => {
    const state = makeFreshState('INV-08-BOSMAN');
    state.week = 28;
    state.player.contract.endSeason = state.season; // expiring this season -> Bosman open

    const others = Object.values(state.world.clubs).filter((c) => c.id !== state.player.clubId);
    const clubA = others[0];
    const clubB = others[1];
    const mkBosmanOffer = (club: typeof clubA, id: string, bonus: number): TransferOffer => ({
      id,
      type: 'bosman',
      clubId: club.id,
      clubName: club.name,
      leagueName: state.world.leagues[club.leagueId]?.name ?? '联赛',
      countryCode: club.countryCode,
      transferFee: 0,
      initialTerms: {
        ...state.player.contract,
        clubId: club.id,
        years: 3,
        weeklyWageGross: 60_000,
        weeklyWageNet: computeNetWage(60_000, 0.4),
        signingBonus: bonus,
        agentFeePercent: 0,
        taxRate: 0,
        startSeason: state.season + 1,
        endSeason: state.season + 3,
      },
      competitors: [],
      tacticalFitScore: 78,
      expectedPlayingTimeLabel: '主力首发',
      continentalQualification: 'UCL',
      clubFinancialHealth: '富裕',
      expiresWeek: 40,
      reasonText: '博斯曼邀约',
    });

    const offerA = mkBosmanOffer(clubA, 'off_bos_a', 500_000);
    const offerB = mkBosmanOffer(clubB, 'off_bos_b', 600_000);
    state.pendingOffers = [offerA, offerB];

    // Check cooldown enforcement: walk away from clubA blocks reopening immediately
    let sCool = openOfferNegotiation(state, offerA.id).state;
    expect(sCool.activeNegotiation).not.toBeNull();
    sCool = walkAwayNegotiationDeal(sCool).state;
    expect(sCool.activeNegotiation).toBeNull();
    expect(sCool.negotiationCooldowns[clubA.id]).toBeGreaterThan(state.week);
    expect(sCool.pendingOffers.some((o) => o.id === offerA.id)).toBe(false);
    // Re-injecting the offer manually must STILL fail validateNegotiationAction due to cooldown!
    sCool.pendingOffers.push(offerA);
    const reopenCheck = validateNegotiationAction(sCool, { kind: 'start_offer', offer: offerA });
    expect(reopenCheck.allowed).toBe(false);

    // Sign first Bosman (clubB) -> bonus paid exactly once & conflicting Bosman offers cleared
    const balanceBefore = state.player.finance.balance;
    let sSign = openOfferNegotiation(state, offerB.id).state;
    expect(sSign.activeNegotiation).not.toBeNull();
    const agreedBonus = sSign.activeNegotiation!.clubOffer.signingBonus;
    sSign = acceptNegotiationDeal(sSign).state;
    expect(sSign.player.preSignedContract?.clubId).toBe(clubB.id);
    const balanceAfterFirst = sSign.player.finance.balance;
    expect(balanceAfterFirst - balanceBefore).toBeGreaterThan(0);
    expect(sSign.pendingOffers.filter((o) => o.type === 'bosman').length).toBe(0);

    // Trying to open or accept a SECOND Bosman MUST be strictly rejected!
    const secondCheck = validateNegotiationAction(sSign, { kind: 'start_offer', offer: offerA });
    expect(secondCheck.allowed).toBe(false);
    sSign.pendingOffers.push(offerA);
    const secondAttempt = openOfferNegotiation(sSign, offerA.id);
    expect(secondAttempt.state.activeNegotiation).toBeNull();
    expect(secondAttempt.state.player.finance.balance).toBe(balanceAfterFirst);
    expect(secondAttempt.state.player.preSignedContract?.clubId).toBe(clubB.id);
    expect(agreedBonus).toBeGreaterThan(0);
  });

  // 9. medalEligibility
  it('9. medalEligibility: cup/UCL apps cannot satisfy league medal threshold; winter-exit old-club league apps count', () => {
    const state = makeFreshState('INV-09-MEDAL', { preferredLeagueId: 'eng_1' });
    const oldClubId = state.player.clubId;
    const oldClub = state.world.clubs[oldClubId];
    const leagueId = oldClub.leagueId;
    const newClub = Object.values(state.world.clubs).find((c) => c.leagueId !== leagueId)!;
    const minApps = state.world.leagues[leagueId].rules.medalMinAppearances ?? 5;

    // Make oldClub the undisputed league champion
    const table = state.world.standings[leagueId];
    const champRow = table.find((r) => r.clubId === oldClubId)!;
    champRow.points = 120;
    champRow.played = 38;
    state.world.standings[leagueId] = sortStandings(table, state.world.clubs);

    // Case A: 20 cup + UCL apps at oldClub, ONLY 1 league app -> MUST NOT earn league title medal!
    const sNoMedal = cloneGameState(state);
    sNoMedal.player.clubId = newClub.id;
    sNoMedal.player.competitionStats = {
      [`${sNoMedal.season}|${oldClubId}|domestic_cup`]: {
        season: sNoMedal.season,
        clubId: oldClubId,
        clubName: oldClub.name,
        competitionId: 'domestic_cup',
        competitionType: 'domestic_cup',
        appearances: 10,
        starts: 10,
        minutes: 900,
        goals: 5,
        assists: 2,
        cleanSheets: 0,
        ratingSum: 75,
      },
      [`${sNoMedal.season}|${oldClubId}|ucl`]: {
        season: sNoMedal.season,
        clubId: oldClubId,
        clubName: oldClub.name,
        competitionId: 'ucl',
        competitionType: 'ucl',
        appearances: 10,
        starts: 10,
        minutes: 900,
        goals: 4,
        assists: 3,
        cleanSheets: 0,
        ratingSum: 76,
      },
      [`${sNoMedal.season}|${oldClubId}|${leagueId}`]: {
        season: sNoMedal.season,
        clubId: oldClubId,
        clubName: oldClub.name,
        competitionId: leagueId,
        competitionType: 'league',
        appearances: 1,
        starts: 1,
        minutes: 90,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        ratingSum: 6.5,
      },
    };
    const resNo = processSeasonEndWorld(sNoMedal, new SeededRNG('MEDAL-NO'));
    expect(
      resNo.trophiesWon.some((t) => t.includes(sNoMedal.world.leagues[leagueId].shortName)),
    ).toBe(false);

    // Case B: Player left in winter AFTER hitting minApps league appearances at oldClub -> MUST earn medal!
    const sYesMedal = cloneGameState(state);
    sYesMedal.player.clubId = newClub.id;
    sYesMedal.player.competitionStats = {
      [`${sYesMedal.season}|${oldClubId}|${leagueId}`]: {
        season: sYesMedal.season,
        clubId: oldClubId,
        clubName: oldClub.name,
        competitionId: leagueId,
        competitionType: 'league',
        appearances: minApps,
        starts: minApps,
        minutes: minApps * 90,
        goals: 3,
        assists: 1,
        cleanSheets: 0,
        ratingSum: minApps * 7.2,
      },
    };
    const resYes = processSeasonEndWorld(sYesMedal, new SeededRNG('MEDAL-YES'));
    expect(
      resYes.trophiesWon.some((t) => t.includes(sYesMedal.world.leagues[leagueId].shortName)),
    ).toBe(true);
  });

  // 10. managerHistory
  it('10. managerHistory: auto manager IDs never overwrite historical managers; tenure increments before carousel', () => {
    const state = makeFreshState('INV-10-MGR');
    const club = state.world.clubs[state.player.clubId];
    const baseAutoId = `mgr_auto_${club.id}_s${state.season}`;
    const legacyMgr: ManagerEntity = {
      id: baseAutoId,
      name: '传奇老帅',
      currentClubId: club.id,
      formerClubIds: [],
      tacticalStyle: 'tiki_taka',
      reputation: 88,
      trustInPlayer: 85,
      seasonsWorkedTogether: 2,
      relationshipTag: '恩师',
      youthTrust: 75,
    strictness: 65,
    workedWithPlayer: true,
      age: 58,
      nationality: 'ESP',
      preferredFormation: '4-3-3',
    };
    state.world.managers[baseAutoId] = legacyMgr;

    const newUniqueId = createUniqueAutoManagerId(club.id, state.season, state.world.managers);
    expect(newUniqueId).not.toBe(baseAutoId);
    expect(state.world.managers[baseAutoId].name).toBe('传奇老帅');

    // Run manager carousel and verify legacy manager entity is not overwritten by ID collision
    const carousel = simulateManagerCarousel(
      state.world,
      state.player,
      state.season,
      new SeededRNG('MGR-CAROUSEL'),
    );
    expect(state.world.managers[baseAutoId]).toBeDefined();
    expect(state.world.managers[baseAutoId].name).toBe('传奇老帅');
    expect(Array.isArray(carousel)).toBe(true);

    // End a real season where player stays with same manager: tenure increments before carousel
    const sSeason = makeFreshState('INV-10-TENURE');
    const curClubId = sSeason.player.clubId;
    const mgrBefore = Object.values(sSeason.world.managers).find((m) => m.currentClubId === curClubId)!;
    const tenureBefore = mgrBefore.seasonsWorkedTogether;
    const ended = runOneSeasonFast(sSeason);
    const mgrAfter = ended.world.managers[mgrBefore.id];
    // Either stayed with incremented tenure, or moved away after tenure was incremented
    expect(mgrAfter.seasonsWorkedTogether).toBeGreaterThanOrEqual(tenureBefore + 1);
  });

  // 11. careerImprint
  it('11. careerImprint: return-to-former-club boos NEVER trigger without actually transferring away', () => {
    const state = makeFreshState('INV-11-IMPRINT');
    const stage1 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_1_public_pledge')!;
    const stage2 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_2_superclub_gold')!;
    const stage3 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    const rng = new SeededRNG('IMPRINT-RNG');

    state.pendingEvent = stage1.build(state, rng);
    resolvePendingStoryEvent(state, 'pledge_loyal');
    const oathState = cloneGameState(state);
    oathState.pendingEvent = stage1.build(oathState, rng);
    const r1 = resolvePendingStoryEvent(oathState, 'pledge_loyal').state;
    r1.pendingEvent = stage2.build(r1, rng);
    const r2 = resolvePendingStoryEvent(r1, 'tempted_break').state;

    // Player has NOT transferred away yet -> Stage 3 MUST be false!
    expect(r2.player.clubId).toBe(state.player.clubId);
    expect(stage3.condition(r2)).toBe(false);
  });

  // 12. retirement
  it('12. retirement: ALL career-mutating commands strictly refuse after retirement', () => {
    const state = makeFreshState('INV-12-RETIRE');
    const targetClub = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;
    state.pendingOffers = [
      {
        id: 'ret_off_1',
        type: 'transfer',
        clubId: targetClub.id,
        clubName: targetClub.name,
        leagueName: '测试',
        countryCode: targetClub.countryCode,
        transferFee: 10_000_000,
        initialTerms: { ...state.player.contract, clubId: targetClub.id },
        competitors: [],
        tacticalFitScore: 72,
        expectedPlayingTimeLabel: '主力首发',
        continentalQualification: 'NONE',
        clubFinancialHealth: '稳健',
        expiresWeek: 50,
        reasonText: '邀请',
      },
    ];
    state.pendingLoanBuyout = {
      id: 'ret_buyout',
      season: state.season,
      borrowerClubId: targetClub.id,
      borrowerClubName: targetClub.name,
      parentClubId: state.player.clubId,
      parentClubName: '母队',
      buyoutFee: 5_000_000,
      isMandatory: false,
      proposedTerms: { ...state.player.contract, clubId: targetClub.id },
      reasonText: '买断',
    };

    const retired = retirePlayerCareer(state, '巅峰退役').state;
    expect(retired.player.retired).toBe(true);
    const snapshotBefore = JSON.stringify({
      week: retired.week,
      clubId: retired.player.clubId,
      balance: retired.player.finance.balance,
      lifestyle: retired.player.finance.lifestyleTier,
      staff: retired.player.finance.privateStaff,
      agentId: retired.player.agent.id,
      morale: retired.player.morale,
    });

    expect(advanceOneWeek(retired).stopReason).toBe('retired');
    expect(smartAdvance(retired, 5).stopReason).toBe('retired');
    expect(openRenewalNegotiation(retired).state.activeNegotiation).toBeNull();
    expect(openOfferNegotiation(retired, 'ret_off_1').state.activeNegotiation).toBeNull();
    expect(submitNegotiationCounter(retired, { ...retired.player.contract, weeklyWageGross: 999999, years: 5, squadStatus: 'key_player', releaseClauseAmount: 0 }).state.activeNegotiation).toBeNull();
    expect(acceptNegotiationDeal(retired).state.player.clubId).toBe(retired.player.clubId);
    expect(requestTransfer(retired).state.player.lockerRoom.promiseTracker.transferRequested).toBe(false);
    expect(requestWinterExit(retired, 'public_request').state.player.lockerRoom.promiseTracker.transferRequested).toBe(false);
    expect(respondToLoanBuyout(retired, true).state.player.clubId).toBe(retired.player.clubId);
    expect(performLockerRoomInteraction(retired, 'talk_manager').success).toBe(false);
    expect(changePlayerLifestyle(retired, 'extravagant').state.player.finance.lifestyleTier).toBe(retired.player.finance.lifestyleTier);
    expect(hirePrivateStaff(retired, 'physio').state.player.finance.privateStaff.physioLevel).toBe(retired.player.finance.privateStaff.physioLevel);
    expect(switchPlayerAgent(retired, 'agent_tier_4').state.player.agent.id).toBe(retired.player.agent.id);
    expect(rejectOffer(retired, 'ret_off_1').pendingOffers.length).toBe(retired.pendingOffers.length);

    const snapshotAfter = JSON.stringify({
      week: retired.week,
      clubId: retired.player.clubId,
      balance: retired.player.finance.balance,
      lifestyle: retired.player.finance.lifestyleTier,
      staff: retired.player.finance.privateStaff,
      agentId: retired.player.agent.id,
      morale: retired.player.morale,
    });
    expect(snapshotAfter).toBe(snapshotBefore);
  });

  // 13. schedulerConsistency & pacing & creation fairness
  it('13. schedulerConsistency: pacing presets preserve deterministic events, balanced converges, no role-switch PA reroll, quick3 deterministic', () => {
    // 13a. Creation fairness: switching roleId NEVER re-rolls PA or injuryProneness!
    const d1 = createInitialCreationDraft('modern', 2025, 'FAIR-ROLE-SEED');
    d1.position = 'ST';
    const roles = getRolesByPosition('ST');
    expect(roles.length).toBeGreaterThanOrEqual(2);
    const rA = rollScoutProfile({ ...d1, roleId: roles[0].id }, 'all', { consumeReroll: false });
    const rB = rollScoutProfile({ ...d1, roleId: roles[1].id }, 'all', { consumeReroll: false });
    expect(rA.generatedProfile!.hidden.pa).toBe(rB.generatedProfile!.hidden.pa);
    expect(rA.generatedProfile!.hidden.injuryProneness).toBe(rB.generatedProfile!.hidden.injuryProneness);
    expect(rA.generatedProfile!.hidden.bigMatchTendency).toBe(rB.generatedProfile!.hidden.bigMatchTendency);

    // 13b. Quick three candidates deterministic with same seed
    const q1 = generateQuickThreeCandidates('modern', 2025, 'QUICK3-SEED-X');
    const q2 = generateQuickThreeCandidates('modern', 2025, 'QUICK3-SEED-X');
    expect(q1.map((c) => `${c.seed}|${c.position}|${c.generatedProfile?.hidden.pa}`)).toEqual(
      q2.map((c) => `${c.seed}|${c.position}|${c.generatedProfile?.hidden.pa}`),
    );

    // 13c. Balanced preset first-season pauses converge cleanly & scheduler preserves event stream
    let sBal = applyPacingPreset(makeFreshState('INV-13-BALANCED'), 'balanced');
    let stops = 0;
    let storyStops = 0;
    let guard = 0;
    while (!sBal.pendingSeasonSummary && guard < 80) {
      guard += 1;
      if (sBal.activeLiveMatch) {
        if (sBal.activeLiveMatch.pendingPreMatchDilemma) {
          sBal = handlePreMatchMedicalDecision(sBal, 'rest').state;
        } else {
          sBal = skipRestOfLiveMatch(sBal).state;
          if (sBal.activeLiveMatch) sBal = finalizeCompletedLiveMatch(sBal).state;
        }
        continue;
      }
      if (sBal.pendingEvent) {
        sBal = resolvePendingStoryEvent(sBal, sBal.pendingEvent.choices[0].id).state;
        continue;
      }
      const adv = smartAdvance(sBal, 60);
      sBal = adv.state;
      if (adv.stopReason !== 'season_end') {
        stops += 1;
        if (adv.stopReason === 'story_event') storyStops += 1;
      }
    }
    expect(sBal.pendingSeasonSummary).not.toBeNull();
    // Balanced mode strictly enforces A-tier soft budget <= 7 & dramatically converges vs 50+/season
    expect(sBal.schedulerBudget?.aTierStopsUsed ?? 0).toBeLessThanOrEqual(7);
    expect(stops).toBeLessThan(35);
    expect(storyStops).toBeLessThanOrEqual(12);

    // Event generation parity: toggling stopOnStoryEvent under 'fast' vs 'balanced' (when budget is skipped)
    // still generates identical deterministic events via autoResolveEventByPersonality!
    let sFast = applyPacingPreset(makeFreshState('INV-13-PARITY'), 'fast');
    let sBalNoStop = applyPacingPreset(makeFreshState('INV-13-PARITY'), 'balanced');
    sFast = runOneSeasonFast(sFast);
    sBalNoStop = runOneSeasonFast(sBalNoStop);
    expect(sFast.triggeredEventIds.length).toBeGreaterThan(0);
    expect(sFast.triggeredEventIds).toEqual(sBalNoStop.triggeredEventIds);

    // Even when balanced vs immersive differs in pausing on A-tier, the FIRST triggered event is IDENTICAL!
    let sImm = applyPacingPreset(makeFreshState('INV-13-PARITY'), 'immersive');
    sImm.autoStop = {
      ...sImm.autoStop,
      stopOnKeyMatch: false,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    };
    let sFast2 = applyPacingPreset(makeFreshState('INV-13-PARITY'), 'fast');
    sFast2.autoStop = { ...sImm.autoStop };
    let firstImmEvent: string | null = null;
    for (let w = 0; w < 52 && !firstImmEvent; w++) {
      const adv = advanceOneWeek(sImm);
      sImm = adv.state;
      if (sImm.pendingEvent) firstImmEvent = sImm.pendingEvent.id;
      else if (sImm.triggeredEventIds.length > 0) firstImmEvent = sImm.triggeredEventIds[0];
    }
    let firstFastEvent: string | null = null;
    for (let w = 0; w < 52 && !firstFastEvent; w++) {
      const adv = advanceOneWeek(sFast2);
      sFast2 = adv.state;
      if (sFast2.pendingEvent) firstFastEvent = sFast2.pendingEvent.id;
      else if (sFast2.triggeredEventIds.length > 0) firstFastEvent = sFast2.triggeredEventIds[0];
    }
    expect(firstImmEvent).toBeTruthy();
    expect(firstImmEvent).toBe(firstFastEvent);
  });

  // 14. traitRegistry & signature trait decisions
  it('14. traitRegistry: zero orphan trait IDs across mentors/events/matchEngine; Stage 2/3 unlock signature decisions', () => {
    const validIds = new Set(TRAIT_CATALOG.map((t) => t.id));

    // Audit matchEngine.ts traitXpId & signatureTraitId statically
    const matchSrc = readFileSync(resolve('src/engine/matchEngine.ts'), 'utf8');
    const xpMatches = [...matchSrc.matchAll(/(?:traitXpId|signatureTraitId):\s*'([a-z0-9_]+)'/g)].map(
      (m) => m[1],
    );
    expect(xpMatches.length).toBeGreaterThan(15);
    for (const tid of xpMatches) {
      expect(validIds.has(tid), `matchEngine orphan trait ID: ${tid}`).toBe(true);
    }

    // Audit relationshipsAndLockerRoom.ts TEACHABLE_TRAITS
    const relSrc = readFileSync(resolve('src/engine/relationshipsAndLockerRoom.ts'), 'utf8');
    const teachBlock = relSrc.match(/const TEACHABLE_TRAITS = \[([\s\S]*?)\];/);
    expect(teachBlock).not.toBeNull();
    const teachIds = [...teachBlock![1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(teachIds.length).toBeGreaterThanOrEqual(10);
    for (const tid of teachIds) {
      expect(validIds.has(tid), `mentor TEACHABLE_TRAITS orphan ID: ${tid}`).toBe(true);
    }

    // Audit storyEvents.ts addTraitIfMissing calls
    const storySrc = readFileSync(resolve('src/data/storyEvents.ts'), 'utf8');
    const storyTraitIds = [
      ...storySrc.matchAll(/addTraitIfMissing\([^,]+,\s*'([a-z0-9_]+)'/g),
    ].map((m) => m[1]);
    for (const tid of storyTraitIds) {
      const canon = canonicalizeTraitId(tid);
      expect(Boolean(TRAITS_MAP[canon]), `storyEvents orphan trait ID: ${tid}`).toBe(true);
    }

    // Runtime check: Stage 2 (招牌) and Stage 3 (化境) traits unlock exclusive decisions with signatureTraitStage
    const state = makeFreshState('INV-14-SIG', { position: 'ST' });
    state.player.traits = [
      { id: 'clinical_finisher', stage: 2, xp: 100, acquiredSeason: 2024, source: '青训' },
      { id: 'killer_pass', stage: 3, xp: 260, acquiredSeason: 2024, source: '导师传授' },
      { id: 'ice_veins', stage: 3, xp: 260, acquiredSeason: 2024, source: '关键战' },
      { id: 'speed_demon', stage: 2, xp: 120, acquiredSeason: 2024, source: '训练' },
    ];
    const club = state.world.clubs[state.player.clubId];
    const opp = Object.values(state.world.clubs).find((c) => c.id !== club.id)!;
    const fx: MatchFixture = {
      id: 'fix_sig_test',
      season: state.season,
      week: 15,
      competitionType: 'ucl',
      competitionName: '欧冠联赛',
      roundName: '欧冠淘汰赛',
      homeClubId: club.id,
      awayClubId: opp.id,
      opponentName: opp.name,
      isHome: true,
      isDerby: true,
      isKeyMatch: true,
      importance: 5,
      played: false,
    };

    const mgrSig = getManagerForClub(state, club.id, 85);
    let foundSignatureChoice = false;
    let foundStage2or3: number[] = [];
    for (let trial = 0; trial < 8 && !foundSignatureChoice; trial++) {
      let live = initLiveMatch({
        fixture: fx,
        player: state.player,
        club,
        opponent: opp,
        manager: mgrSig,
        rng: new SeededRNG(`SIG-TRIAL-${trial}`),
        traitBonuses: TRAIT_BONUS_MAP,
      });
      for (let step = 0; step < 30 && !live.finished; step++) {
        live = stepLiveMatch(live, {
          fixture: fx,
          player: state.player,
          club,
          opponent: opp,
          manager: mgrSig,
          rng: new SeededRNG(`SIG-STEP-${trial}-${step}`),
          traitBonuses: TRAIT_BONUS_MAP,
        });
        if (live.pendingMoment) {
          for (const ch of live.pendingMoment.choices) {
            if (ch.signatureTraitStage === 2 || ch.signatureTraitStage === 3) {
              expect(validIds.has(ch.signatureTraitId ?? '')).toBe(true);
              foundSignatureChoice = true;
              foundStage2or3.push(ch.signatureTraitStage);
            }
          }
          live.pendingMoment = null;
        }
      }
    }
    expect(foundSignatureChoice).toBe(true);
    expect(foundStage2or3.length).toBeGreaterThanOrEqual(1);
    void acknowledgeSeasonSummary;
    void chooseLiveMatchDecision;
    void initializeWorldSeason;
  });
});

describe('Codex Round 2 — 11 New Cross-System Regression Invariants (#15-#24, #26)', () => {
  // 15. exactDirectedRoundRobin
  it('15. exactDirectedRoundRobin: every league has exact N*(N-1) unique directed home|away pairs totaling 7,114', () => {
    const state = makeFreshState('INV-15-DIR-RR', { startYear: 2025 });
    const leagueIds = Object.keys(state.world.leagues);
    expect(leagueIds.length).toBe(21);

    let grandTotal = 0;
    for (const leagueId of leagueIds) {
      const sch = state.world.leagueSchedules?.[leagueId];
      expect(sch, `schedule missing for ${leagueId}`).toBeDefined();
      const clubs = sch!.orderedClubIds;
      const n = clubs.length;
      const expectedDirected = n * (n - 1);
      const seenPairs = new Set<string>();
      let generatedCount = 0;

      for (let r = 0; r < sch!.totalRounds; r++) {
        const pairings = getCircleMethodRoundPairings(clubs, r);
        for (const p of pairings) {
          expect(p.homeClubId, `${leagueId} r${r} self match`).not.toBe(p.awayClubId);
          const key = `${p.homeClubId}|${p.awayClubId}`;
          expect(seenPairs.has(key), `${leagueId} duplicate pairing ${key} at round ${r}`).toBe(false);
          seenPairs.add(key);
          generatedCount += 1;
        }
      }

      expect(generatedCount, `${leagueId} generated count`).toBe(expectedDirected);
      expect(seenPairs.size, `${leagueId} unique directed pairs`).toBe(expectedDirected);
      grandTotal += seenPairs.size;
    }

    expect(grandTotal).toBe(7114);
  });

  // 16. uclPlayoffToFinalPlayerChain
  it('16. uclPlayoffToFinalPlayerChain: two-legged 2025/26 UCL Playoff->R16->QF->SF->Final handles comeback & penalties', () => {
    const state = makeFreshState('INV-16-UCL-KO', { startYear: 2025 });
    const ucl = state.world.continental.ucl;
    expect(ucl.format).toBe('swiss_36');

    const ensurePlayerFxForClub = (s: GameState, clubId: string, stageFilter?: string): void => {
      const comp = s.world.continental.ucl;
      for (const cf of comp.fixtures ?? []) {
        if (cf.played) continue;
        if (stageFilter && cf.stage !== stageFilter) continue;
        if (cf.homeClubId !== clubId && cf.awayClubId !== clubId) continue;
        if (s.fixtures.some((f) => f.id === cf.id)) continue;
        const isHome = cf.homeClubId === clubId;
        const oppId = isHome ? cf.awayClubId : cf.homeClubId;
        s.fixtures.push({
          id: cf.id,
          season: s.season,
          week: cf.week,
          competitionType: 'ucl',
          competitionId: 'ucl',
          competitionName: comp.name,
          roundName: cf.roundName,
          roundIndex: cf.matchday,
          homeClubId: cf.homeClubId,
          awayClubId: cf.awayClubId,
          opponentName: s.world.clubs[oppId]?.name ?? oppId,
          isHome,
          isDerby: false,
          isKeyMatch: true,
          importance: 5,
          played: false,
        });
      }
    };

    const rng = new SeededRNG('INV-16-SIM');
    // Finish league phase (weeks 1..30) so Playoff bracket (W32/W33) spawns cleanly
    for (let w = 1; w <= 31; w++) {
      state.week = w;
      for (const fx of state.fixtures) {
        if (fx.competitionType === 'ucl' && !fx.played && fx.week <= w) {
          settleFixture(state, fx.id, makeDummyResult(2, 1, 90, true), rng);
        }
      }
      simulateWorldWeek(state, rng);
    }

    const playoffFixtures = (ucl.fixtures ?? []).filter((f) => f.stage === 'playoff');
    expect(playoffFixtures.length).toBe(16);
    expect([...new Set(playoffFixtures.map((f) => f.week))].sort((a, b) => a - b)).toEqual([32, 33]);

    // Put player at a club entering the playoff leg 1!
    const firstPlayoffLeg1 = playoffFixtures.find((f) => f.leg === 1)!;
    const playerClubId = firstPlayoffLeg1.homeClubId;
    state.player.clubId = playerClubId;
    state.player.lastClubId = playerClubId;
    state.player.contract.clubId = playerClubId;
    state.player.isFreeAgent = false;
    state.fixtures = [];

    // Comeback test in Playoff: Leg 1 lose 0-2 (at home), Leg 2 win 3-0 (away) -> aggregate 3-2 advance!
    ensurePlayerFxForClub(state, playerClubId, 'playoff');
    const poLeg1 = state.fixtures.find((f) => f.id === firstPlayoffLeg1.id)!;
    const poLeg2Cf = playoffFixtures.find(
      (f) => f.tieId === firstPlayoffLeg1.tieId && f.leg === 2,
    )!;
    expect(poLeg1).toBeDefined();
    expect(poLeg2Cf).toBeDefined();

    state.week = 32;
    settleFixture(state, poLeg1.id, makeDummyResult(0, 2, 90, true), rng);
    simulateWorldWeek(state, rng);

    state.week = 33;
    const poLeg2 = state.fixtures.find((f) => f.id === poLeg2Cf.id)!;
    expect(poLeg2).toBeDefined();
    // poLeg2 is away for playerClubId (home=opponent, away=playerClubId) -> 0-3 means player wins 3-0
    settleFixture(state, poLeg2.id, makeDummyResult(0, 3, 90, true), rng);
    simulateWorldWeek(state, rng);

    expect(firstPlayoffLeg1.winnerClubId).toBe(playerClubId);
    expect(poLeg2Cf.winnerClubId).toBe(playerClubId);
    expect(firstPlayoffLeg1.decidedByPenalties).toBe(false);
    expect(poLeg2Cf.decidedByPenalties).toBe(false);

    // R16 (W35/W36) must include playerClubId!
    const r16Fixtures = (ucl.fixtures ?? []).filter((f) => f.stage === 'r16');
    expect(r16Fixtures.length).toBe(16);
    expect([...new Set(r16Fixtures.map((f) => f.week))].sort((a, b) => a - b)).toEqual([35, 36]);
    const r16Leg1 = r16Fixtures.find(
      (f) => f.leg === 1 && (f.homeClubId === playerClubId || f.awayClubId === playerClubId),
    )!;
    expect(r16Leg1).toBeDefined();
    const r16Leg2 = r16Fixtures.find((f) => f.tieId === r16Leg1.tieId && f.leg === 2)!;

    // Penalties test in R16: Leg 1 home wins 1-0, Leg 2 away wins 1-0 -> aggregate 1-1 -> decidedByPenalties === true!
    ensurePlayerFxForClub(state, playerClubId, 'r16');
    state.week = 35;
    const r16PlayerLeg1 = state.fixtures.find((f) => f.id === r16Leg1.id)!;
    settleFixture(state, r16PlayerLeg1.id, makeDummyResult(1, 0, 90, true), rng);
    simulateWorldWeek(state, rng);

    state.week = 36;
    const r16PlayerLeg2 = state.fixtures.find((f) => f.id === r16Leg2.id)!;
    settleFixture(state, r16PlayerLeg2.id, makeDummyResult(1, 0, 90, true), rng);
    simulateWorldWeek(state, rng);

    expect(r16Leg1.decidedByPenalties).toBe(true);
    expect(r16Leg2.decidedByPenalties).toBe(true);
    expect(r16Leg1.winnerClubId).toBe(r16Leg2.winnerClubId);
    expect([r16Leg1.homeClubId, r16Leg1.awayClubId]).toContain(r16Leg1.winnerClubId);

    // Move player to whoever won R16 so we walk QF -> SF -> Final on the real player fixture chain
    const qfClubId = r16Leg1.winnerClubId!;
    state.player.clubId = qfClubId;
    state.player.lastClubId = qfClubId;
    state.player.contract.clubId = qfClubId;

    const driveStageToWin = (stage: 'qf' | 'sf', legWeeks: [number, number]): string => {
      const stageFx = (ucl.fixtures ?? []).filter((f) => f.stage === stage);
      expect([...new Set(stageFx.map((f) => f.week))].sort((a, b) => a - b)).toEqual(legWeeks);
      const curClub = state.player.clubId;
      ensurePlayerFxForClub(state, curClub, stage);
      const l1 = stageFx.find(
        (f) => f.leg === 1 && (f.homeClubId === curClub || f.awayClubId === curClub),
      )!;
      const l2 = stageFx.find((f) => f.tieId === l1.tieId && f.leg === 2)!;
      expect(l1).toBeDefined();
      expect(l2).toBeDefined();

      state.week = legWeeks[0];
      const l1Home = l1.homeClubId === curClub;
      settleFixture(
        state,
        l1.id,
        l1Home ? makeDummyResult(2, 0, 90, true) : makeDummyResult(0, 2, 90, true),
        rng,
      );
      simulateWorldWeek(state, rng);

      state.week = legWeeks[1];
      const l2Home = l2.homeClubId === curClub;
      settleFixture(
        state,
        l2.id,
        l2Home ? makeDummyResult(1, 0, 90, true) : makeDummyResult(0, 1, 90, true),
        rng,
      );
      simulateWorldWeek(state, rng);
      expect(l1.winnerClubId).toBe(curClub);
      return curClub;
    };

    for (let w = 37; w <= 39; w++) {
      state.week = w;
      simulateWorldWeek(state, rng);
    }
    driveStageToWin('qf', [40, 41]);

    for (let w = 42; w <= 43; w++) {
      state.week = w;
      simulateWorldWeek(state, rng);
    }
    driveStageToWin('sf', [44, 45]);

    for (let w = 46; w <= 48; w++) {
      state.week = w;
      simulateWorldWeek(state, rng);
    }
    const finalFxList = (ucl.fixtures ?? []).filter((f) => f.stage === 'final');
    expect(finalFxList.length).toBe(1);
    expect(finalFxList[0].week).toBe(49);
    ensurePlayerFxForClub(state, state.player.clubId, 'final');
    state.week = 49;
    const fFx = state.fixtures.find((f) => f.id === finalFxList[0].id)!;
    expect(fFx).toBeDefined();
    settleFixture(
      state,
      fFx.id,
      fFx.isHome ? makeDummyResult(3, 1, 90, true) : makeDummyResult(1, 3, 90, true),
      rng,
    );
    simulateWorldWeek(state, rng);

    expect(ucl.championClubId).toBe(state.player.clubId);
  });

  // 17. freeAgentWorldIndependence
  it('17. freeAgentWorldIndependence: free agent skipping all offers for a full 52-week season never blocks 21 leagues, cups, or UCL', () => {
    let s1 = makeFreshState('INV-17-FA', { startYear: 2025, preferredLeagueId: 'ger_1' });
    // Force Dortmund if present
    if (s1.world.clubs['bvb']) {
      changeClubRegistration(
        s1,
        {
          kind: 'transfer',
          targetClubId: 'bvb',
          agreedTerms: { ...s1.player.contract, clubId: 'bvb', endSeason: s1.season, extensionOption: 'none' },
          transferFee: 0,
        },
        new SeededRNG('INV-17-BVB'),
      );
    }
    s1.player.contract.endSeason = s1.season;
    s1.player.contract.extensionOption = 'none';
    s1.player.preSignedContract = null;

    // Finish season 1 to trigger real free agency transition
    s1 = runOneSeasonFast(s1);
    expect(s1.pendingSeasonSummary).not.toBeNull();
    let sFa = acknowledgeSeasonSummary(s1);
    expect(sFa.player.isFreeAgent).toBe(true);
    expect(sFa.player.contract.weeklyWageGross).toBe(0);
    expect(sFa.fixtures.length).toBe(0);

    // Ensure zero auto-stop noise, and NEVER accept any offer for the entire 52-week season
    sFa.autoStop = {
      ...sFa.autoStop,
      stopOnKeyMatch: false,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    };

    const startBalance = sFa.player.finance.balance;
    let maxWageSeen = 0;
    let maxNetWageSeen = 0;
    let maxFixturesSeen = 0;
    let weeksStepped = 0;

    while (!sFa.pendingSeasonSummary && weeksStepped < 60) {
      if (sFa.pendingEvent) {
        sFa = resolvePendingStoryEvent(sFa, sFa.pendingEvent.choices[0].id).state;
        continue;
      }
      const adv = advanceOneWeek(sFa);
      sFa = adv.state;
      weeksStepped += 1;
      maxWageSeen = Math.max(maxWageSeen, sFa.player.contract.weeklyWageGross);
      maxNetWageSeen = Math.max(maxNetWageSeen, sFa.player.contract.weeklyWageNet);
      maxFixturesSeen = Math.max(maxFixturesSeen, sFa.fixtures.length);
      expect(sFa.player.isFreeAgent).toBe(true);
    }

    expect(sFa.pendingSeasonSummary).not.toBeNull();
    expect(weeksStepped).toBeGreaterThanOrEqual(50);
    expect(maxFixturesSeen).toBe(0);
    expect(maxWageSeen).toBe(0);
    expect(maxNetWageSeen).toBe(0);
    expect(sFa.player.currentSeasonStats.appearances).toBe(0);
    expect(sFa.player.currentSeasonStats.minutes).toBe(0);
    void startBalance;

    // All 21 leagues completed full 2*(N-1) schedule
    const leagueIds = Object.keys(sFa.world.leagues);
    expect(leagueIds.length).toBe(21);
    for (const lid of leagueIds) {
      const table = sFa.world.standings[lid];
      const expected = 2 * (table.length - 1);
      for (const row of table) {
        expect(row.played, `${lid}:${row.clubId}`).toBe(expected);
      }
    }

    // Domestic cups & UCL produced valid champions without deadlock
    const cups = Object.values(sFa.world.domesticCups ?? {});
    expect(cups.length).toBeGreaterThan(0);
    for (const cup of cups) {
      expect(cup.championClubId, `cup ${cup.name} (${cup.countryCode}) champion`).toBeTruthy();
    }
    expect(sFa.world.continental.ucl.championClubId).toBeTruthy();
  });

  // 18. bosmanBlocksAllRegistrationChanges
  it('18. bosmanBlocksAllRegistrationChanges: preSignedContract blocks clause, transfer, loan, renewal, and loan buyout', () => {
    const state = makeFreshState('INV-18-BOS-LOCK');
    state.week = 28;
    state.player.contract.endSeason = state.season;
    state.player.contract.extensionOption = 'none';

    const others = Object.values(state.world.clubs).filter((c) => c.id !== state.player.clubId);
    const clubBos = others[0];
    const clubClause = others[1];
    const clubTrans = others[2];
    const clubLoan = others[3];

    const mkOffer = (
      id: string,
      type: TransferOffer['type'],
      club: typeof clubBos,
      bonus: number,
      acquisitionRoute?: TransferOffer['acquisitionRoute'],
    ): TransferOffer => ({
      id,
      type,
      acquisitionRoute,
      clubId: club.id,
      clubName: club.name,
      leagueName: state.world.leagues[club.leagueId]?.name ?? '测试联赛',
      countryCode: club.countryCode,
      transferFee: type === 'bosman' || type === 'loan' ? 0 : 20_000_000,
      initialTerms: {
        ...state.player.contract,
        clubId: club.id,
        years: 3,
        weeklyWageGross: 55_000,
        weeklyWageNet: computeNetWage(55_000, 0.4),
        signingBonus: bonus,
        agentFeePercent: 0,
        taxRate: 0,
        startSeason: type === 'bosman' ? state.season + 1 : state.season,
        endSeason: type === 'bosman' ? state.season + 3 : state.season + 2,
      },
      competitors: [],
      tacticalFitScore: 76,
      expectedPlayingTimeLabel: '主力首发',
      continentalQualification: 'NONE',
      clubFinancialHealth: '稳健',
      expiresWeek: 40,
      reasonText: '测试邀约',
    });

    const bosOffer = mkOffer('off_bos_lock', 'bosman', clubBos, 450_000);
    state.pendingOffers = [bosOffer];

    let s = openOfferNegotiation(state, bosOffer.id).state;
    expect(s.activeNegotiation).not.toBeNull();
    s = acceptNegotiationDeal(s).state;
    expect(s.player.preSignedContract?.clubId).toBe(clubBos.id);

    const lockedPreSigned = structuredClone(s.player.preSignedContract);
    const balanceAfterBos = s.player.finance.balance;
    const origClubId = s.player.clubId;

    // 1. Release clause transfer MUST fail
    const clauseOff = mkOffer('off_clause_blk', 'transfer', clubClause, 900_000, 'release_clause');
    s.pendingOffers = [clauseOff];
    const clauseRes = openOfferNegotiation(s, clauseOff.id);
    expect(clauseRes.state.activeNegotiation).toBeNull();
    expect(validateNegotiationAction(s, { kind: 'start_offer', offer: clauseOff }).allowed).toBe(false);
    expect(
      validateContractCommit(
        s,
        {
          id: 'fake_clause',
          type: 'transfer',
          offerId: clauseOff.id,
          clubId: clubClause.id,
          clubName: clubClause.name,
          transferFee: 20_000_000,
          round: 1,
          patience: 100,
          status: 'active',
          clubOffer: clauseOff.initialTerms,
          playerDemand: clauseOff.initialTerms,
          agentAdvice: {
            recommendedWageGross: clauseOff.initialTerms.weeklyWageGross,
            recommendedStatus: clauseOff.initialTerms.squadStatus,
            assessment: 'test',
            leverageNote: 'test',
          },
          history: [],
        },
        clauseOff,
      ).allowed,
    ).toBe(false);

    // 2. Normal transfer MUST fail
    const transOff = mkOffer('off_trans_blk', 'transfer', clubTrans, 800_000, 'negotiated');
    s.pendingOffers = [transOff];
    expect(openOfferNegotiation(s, transOff.id).state.activeNegotiation).toBeNull();
    expect(validateNegotiationAction(s, { kind: 'start_offer', offer: transOff }).allowed).toBe(false);

    // 3. Loan MUST fail
    const loanOff = mkOffer('off_loan_blk', 'loan', clubLoan, 200_000);
    s.pendingOffers = [loanOff];
    expect(openOfferNegotiation(s, loanOff.id).state.activeNegotiation).toBeNull();
    expect(validateNegotiationAction(s, { kind: 'start_offer', offer: loanOff }).allowed).toBe(false);

    // 4. Renewal MUST fail
    const renRes = openRenewalNegotiation(s);
    expect(renRes.state.activeNegotiation).toBeNull();
    expect(validateNegotiationAction(s, { kind: 'start_renewal', clubId: origClubId }).allowed).toBe(false);

    // 5. Loan buyout MUST fail
    const sBuyout = cloneGameState(s);
    sBuyout.pendingLoanBuyout = {
      id: 'buyout_blk',
      season: sBuyout.season,
      borrowerClubId: clubLoan.id,
      borrowerClubName: clubLoan.name,
      parentClubId: origClubId,
      parentClubName: sBuyout.world.clubs[origClubId].name,
      buyoutFee: 10_000_000,
      isMandatory: false,
      proposedTerms: { ...sBuyout.player.contract, clubId: clubLoan.id, signingBonus: 700_000 },
      reasonText: '测试买断拦截',
    };
    const buyRes = respondToLoanBuyout(sBuyout, true);
    expect(buyRes.state.player.clubId).toBe(origClubId);
    expect(buyRes.state.player.finance.balance).toBe(balanceAfterBos);
    expect(buyRes.state.player.preSignedContract).toEqual(lockedPreSigned);

    // Confirm original state untouched
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.finance.balance).toBe(balanceAfterBos);
    expect(s.player.preSignedContract).toEqual(lockedPreSigned);
  });

  // 19. expiredNegotiationCannotCommit
  it('19. expiredNegotiationCannotCommit: winter W28 negotiation cannot commit at W37 after window close & expiry', () => {
    const state = makeFreshState('INV-19-EXPIRED');
    state.week = 28;
    const target = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;
    const winterOffer: TransferOffer = {
      id: 'off_win_exp',
      type: 'transfer',
      acquisitionRoute: 'negotiated',
      clubId: target.id,
      clubName: target.name,
      leagueName: state.world.leagues[target.leagueId]?.name ?? '联赛',
      countryCode: target.countryCode,
      transferFee: 15_000_000,
      initialTerms: {
        ...state.player.contract,
        clubId: target.id,
        years: 4,
        weeklyWageGross: 50_000,
        weeklyWageNet: computeNetWage(50_000, 0.4),
        signingBonus: 300_000,
        startSeason: state.season,
        endSeason: state.season + 3,
      },
      competitors: [],
      tacticalFitScore: 74,
      expectedPlayingTimeLabel: '主力轮换',
      continentalQualification: 'NONE',
      clubFinancialHealth: '稳健',
      expiresWeek: 30,
      reasonText: '冬窗报价',
    };
    state.pendingOffers = [winterOffer];

    const opened = openOfferNegotiation(state, winterOffer.id).state;
    expect(opened.activeNegotiation).not.toBeNull();
    const origClubId = opened.player.clubId;

    // Directly jump to W37 (7 weeks past window close) and attempt commit
    const stale = cloneGameState(opened);
    stale.week = 37;
    const commitRes = acceptNegotiationDeal(stale);
    expect(commitRes.success).toBe(false);
    expect(commitRes.state.activeNegotiation).toBeNull();
    expect(commitRes.state.player.clubId).toBe(origClubId);

    // Natural week completion at W37 also prunes expired offer & stale negotiation
    const pruned = cloneGameState(opened);
    pruned.week = 36;
    completeWeek(pruned, new SeededRNG('INV-19-PRUNE'));
    expect(pruned.activeNegotiation).toBeNull();
    expect(pruned.player.clubId).toBe(origClubId);
  });

  // 20. rejectedOfferInvalidatesNegotiation
  it('20. rejectedOfferInvalidatesNegotiation: rejectOffer clears active negotiation; rejecting clause bid grants loyalty drama', () => {
    // Part A: Normal transfer offer rejected closes negotiation
    const sA = makeFreshState('INV-20-REJ-A');
    sA.week = 28;
    const targetA = Object.values(sA.world.clubs).find((c) => c.id !== sA.player.clubId)!;
    const offerA: TransferOffer = {
      id: 'off_rej_norm',
      type: 'transfer',
      acquisitionRoute: 'negotiated',
      clubId: targetA.id,
      clubName: targetA.name,
      leagueName: sA.world.leagues[targetA.leagueId]?.name ?? '联赛',
      countryCode: targetA.countryCode,
      transferFee: 12_000_000,
      initialTerms: { ...sA.player.contract, clubId: targetA.id },
      competitors: [],
      tacticalFitScore: 70,
      expectedPlayingTimeLabel: '主力',
      continentalQualification: 'NONE',
      clubFinancialHealth: '稳健',
      expiresWeek: 35,
      reasonText: '常规求购',
    };
    sA.pendingOffers = [offerA];

    let cur = openOfferNegotiation(sA, offerA.id).state;
    expect(cur.activeNegotiation?.offerId).toBe(offerA.id);
    const origClubA = cur.player.clubId;

    cur = rejectOffer(cur, offerA.id);
    expect(cur.activeNegotiation).toBeNull();
    expect(cur.pendingOffers.some((o) => o.id === offerA.id)).toBe(false);

    // Subsequent counter/accept must fail cleanly
    const counterAttempt = submitNegotiationCounter(cur, {
      ...offerA.initialTerms,
      weeklyWageGross: 99_999,
      years: 4,
      squadStatus: 'key_player',
      releaseClauseAmount: 0,
    });
    expect(counterAttempt.state.activeNegotiation).toBeNull();
    expect(acceptNegotiationDeal(cur).state.player.clubId).toBe(origClubA);

    // Part B: Rejecting release_clause bid from a bigger club triggers trust/fan/morale boost, news & loyal_totem imprint
    const sB = makeFreshState('INV-20-REJ-CLAUSE');
    const curClubB = sB.world.clubs[sB.player.clubId];
    // Pick a high-reputation superclub
    const superClub = Object.values(sB.world.clubs)
      .filter((c) => c.id !== curClubB.id)
      .sort((a, b) => b.reputation - a.reputation)[0];
    // Ensure reputation delta >= 6 for guaranteed superclub loyalty totem
    if (superClub.reputation < curClubB.reputation + 6) {
      sB.world.clubs[curClubB.id] = { ...curClubB, reputation: superClub.reputation - 8 };
    }
    const mgrBefore = Object.values(sB.world.managers).find((m) => m.currentClubId === curClubB.id);
    if (mgrBefore) mgrBefore.trustInPlayer = 50;
    sB.player.lockerRoom.fanApproval = 50;
    sB.player.lockerRoom.dressingRoomSupport = 50;
    sB.player.morale = 50;

    const clauseOffer: TransferOffer = {
      id: 'off_rej_clause',
      type: 'transfer',
      acquisitionRoute: 'release_clause',
      clubId: superClub.id,
      clubName: superClub.name,
      leagueName: sB.world.leagues[superClub.leagueId]?.name ?? '豪门联赛',
      countryCode: superClub.countryCode,
      transferFee: 60_000_000,
      initialTerms: { ...sB.player.contract, clubId: superClub.id },
      competitors: [],
      tacticalFitScore: 82,
      expectedPlayingTimeLabel: '关键核心',
      continentalQualification: 'UCL',
      clubFinancialHealth: '富裕',
      expiresWeek: 45,
      reasonText: '激活解约金',
    };
    sB.pendingOffers = [clauseOffer];
    const newsBefore = sB.news.length;
    const milestonesBefore = sB.milestones.length;

    const afterReject = rejectOffer(sB, clauseOffer.id);
    const mgrAfter = Object.values(afterReject.world.managers).find((m) => m.currentClubId === curClubB.id);
    if (mgrBefore && mgrAfter) {
      expect(mgrAfter.trustInPlayer).toBeGreaterThan(50);
    }
    expect(afterReject.player.lockerRoom.fanApproval).toBeGreaterThan(50);
    expect(afterReject.player.lockerRoom.dressingRoomSupport).toBeGreaterThan(50);
    expect(afterReject.player.morale).toBeGreaterThan(50);
    expect(afterReject.news.length).toBeGreaterThan(newsBefore);
    expect(afterReject.news.some((n) => n.isImportant && n.headline.includes('解约金'))).toBe(true);
    expect(afterReject.milestones.length).toBeGreaterThan(milestonesBefore);
    expect(afterReject.player.imprints.some((i) => i.id === 'loyal_totem')).toBe(true);
  });

  // 21. zeroAppearanceNoPersonalCupTrophy
  it('21. zeroAppearanceNoPersonalCupTrophy: winning UCL final with 0 minutes grants NO personal trophy immediately or at season end', () => {
    const state = makeFreshState('INV-21-NO-MEDAL', { startYear: 2025 });
    const ucl = state.world.continental.ucl;
    const clubId = ucl.participants[0];
    const oppId = ucl.participants[1];
    state.player.clubId = clubId;
    state.player.lastClubId = clubId;
    state.player.contract.clubId = clubId;
    state.player.isFreeAgent = false;
    // Player played lots of league games, ZERO UCL games!
    state.player.currentSeasonStats.appearances = 30;
    state.player.currentSeasonStats.minutes = 2700;
    state.player.competitionStats = {
      [`${state.season}|${clubId}|${state.world.clubs[clubId].leagueId}`]: {
        season: state.season,
        clubId,
        clubName: state.world.clubs[clubId].name,
        competitionId: state.world.clubs[clubId].leagueId,
        competitionType: 'league',
        appearances: 30,
        starts: 30,
        minutes: 2700,
        goals: 12,
        assists: 8,
        cleanSheets: 0,
        ratingSum: 225,
      },
    };

    const finalCfId = `cont_${state.season}_ucl_final_0`;
    ucl.fixtures = [
      ...(ucl.fixtures ?? []),
      {
        id: finalCfId,
        competitionId: 'ucl',
        stage: 'final',
        roundName: '欧冠决赛',
        matchday: 13,
        week: 49,
        homeClubId: clubId,
        awayClubId: oppId,
        played: false,
      },
    ];
    state.fixtures.push({
      id: finalCfId,
      season: state.season,
      week: 49,
      competitionType: 'ucl',
      competitionId: 'ucl',
      competitionName: ucl.name,
      roundName: '欧冠决赛',
      roundIndex: 13,
      homeClubId: clubId,
      awayClubId: oppId,
      opponentName: state.world.clubs[oppId].name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    });
    state.week = 49;

    const elig = getTrophyEligibility(state.player, clubId, 'ucl', 'ucl', undefined, state.season);
    expect(elig.eligible).toBe(false);

    settleFixture(state, finalCfId, makeDummyResult(2, 0, 0, false, 0, 6.0), new SeededRNG('INV-21-FINAL'));
    expect(ucl.championClubId).toBe(clubId);
    expect(state.trophies.some((t) => t.competitionType === 'ucl')).toBe(false);
    expect(state.player.currentSeasonStats.trophies.some((t) => t.includes('欧冠'))).toBe(false);
    expect(state.news.some((n) => n.headline.includes('未获个人奖牌') || n.body.includes('未获个人奖牌'))).toBe(true);

    // Season-end authoritative settlement MUST also grant NO personal UCL trophy
    processSeasonEndWorld(state, new SeededRNG('INV-21-END'));
    expect(state.trophies.some((t) => t.competitionType === 'ucl')).toBe(false);
    expect(state.player.currentSeasonStats.trophies.some((t) => t.includes('欧冠'))).toBe(false);
  });

  // 22. retiredStateRejectsLowLevelMutations
  it('22. retiredStateRejectsLowLevelMutations: settleFixture, changeClubRegistration, and completeWeek are 100% no-op after retirement', () => {
    const state = makeFreshState('INV-22-LOW-RET');
    const fx = state.fixtures.find((f) => !f.played)!;
    const otherClub = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;

    const retired = retirePlayerCareer(state, '光荣退役').state;
    expect(retired.player.retired).toBe(true);

    const before = JSON.stringify({
      appearances: retired.player.currentSeasonStats.appearances,
      clubId: retired.player.clubId,
      season: retired.season,
      week: retired.week,
      balance: retired.player.finance.balance,
      fxPlayed: retired.fixtures.find((f) => f.id === fx.id)?.played,
      trophies: retired.trophies.length,
    });

    const settleRes = settleFixture(retired, fx.id, makeDummyResult(4, 0, 90, true), new SeededRNG('RET-S1'));
    expect(settleRes.settled).toBe(false);

    const regRes = changeClubRegistration(
      retired,
      {
        kind: 'transfer',
        targetClubId: otherClub.id,
        agreedTerms: { ...retired.player.contract, clubId: otherClub.id },
        transferFee: 5_000_000,
      },
      new SeededRNG('RET-S2'),
    );
    expect(regRes.movedToClubId).toBe(retired.player.clubId);

    completeWeek(retired, new SeededRNG('RET-S3'));

    const after = JSON.stringify({
      appearances: retired.player.currentSeasonStats.appearances,
      clubId: retired.player.clubId,
      season: retired.season,
      week: retired.week,
      balance: retired.player.finance.balance,
      fxPlayed: retired.fixtures.find((f) => f.id === fx.id)?.played,
      trophies: retired.trophies.length,
    });
    expect(after).toBe(before);
  });

  // 23. mentorMustBelongToCurrentClub
  it('23. mentorMustBelongToCurrentClub: mentor session strictly picks current-club mentor, enforces 3-week CD & targeted trait XP', () => {
    const state = makeFreshState('INV-23-MENTOR');
    const bvbId = state.world.clubs['bvb'] ? 'bvb' : state.player.clubId;
    const rmaId = state.world.clubs['rma']
      ? 'rma'
      : Object.values(state.world.clubs).find((c) => c.id !== bvbId)!.id;

    // Place player at BVB with a BVB mentor
    if (state.player.clubId !== bvbId) {
      changeClubRegistration(
        state,
        {
          kind: 'transfer',
          targetClubId: bvbId,
          agreedTerms: { ...state.player.contract, clubId: bvbId },
        },
        new SeededRNG('INV-23-TO-BVB'),
      );
    }
    state.relationships.push({
      id: 'rel_mentor_bvb',
      name: '多特老队长',
      nationality: 'GER',
      age: 34,
      position: 'CM',
      clubId: bvbId,
      clubName: state.world.clubs[bvbId].name,
      type: 'mentor',
      ovr: 84,
      affinity: 70,
      intensity: 40,
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      teachableTraitId: 'clinical_finisher',
      historyNotes: ['多特导师'],
    });

    // Transfer player to RMA (old BVB mentor remains in relationships!)
    changeClubRegistration(
      state,
      {
        kind: 'transfer',
        targetClubId: rmaId,
        agreedTerms: { ...state.player.contract, clubId: rmaId },
      },
      new SeededRNG('INV-23-TO-RMA'),
    );
    expect(state.player.clubId).toBe(rmaId);

    // Strip any auto-generated RMA mentor so ONLY the old BVB mentor remains
    state.relationships = state.relationships.filter(
      (r) => !(r.type === 'mentor' && r.clubId === rmaId),
    );
    expect(state.relationships.some((r) => r.id === 'rel_mentor_bvb')).toBe(true);
    expect(state.relationships.some((r) => r.type === 'mentor' && r.clubId === rmaId)).toBe(false);

    // Before adding any RMA mentor -> MUST reject (never fall back to BVB mentor!)
    const noLocalMentor = performLockerRoomInteraction(state, 'mentor_session');
    expect(noLocalMentor.success).toBe(false);
    expect(noLocalMentor.state.relationships.find((r) => r.id === 'rel_mentor_bvb')!.affinity).toBe(70);

    // Give player traits[0] = clinical_finisher, traits[1] = killer_pass
    state.player.traits = [
      { id: 'clinical_finisher', stage: 1, xp: 10, acquiredSeason: state.season, source: '初始' },
      { id: 'killer_pass', stage: 1, xp: 20, acquiredSeason: state.season, source: '训练' },
    ];
    // Add RMA mentor whose teachableTraitId is killer_pass (NOT traits[0]!)
    state.relationships.push({
      id: 'rel_mentor_rma',
      name: '皇马中场大师',
      nationality: 'CRO',
      age: 37,
      position: 'CM',
      clubId: rmaId,
      clubName: state.world.clubs[rmaId].name,
      type: 'mentor',
      ovr: 87,
      affinity: 68,
      intensity: 45,
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      teachableTraitId: 'killer_pass',
      historyNotes: ['皇马导师'],
    });

    const firstSession = performLockerRoomInteraction(state, 'mentor_session');
    expect(firstSession.success).toBe(true);
    expect(firstSession.message).toContain('皇马中场大师');
    expect(firstSession.message).not.toContain('多特老队长');
    expect(firstSession.state.relationships.find((r) => r.id === 'rel_mentor_bvb')!.affinity).toBe(70);
    expect(firstSession.state.relationships.find((r) => r.id === 'rel_mentor_rma')!.affinity).toBe(74);
    // traits[0] (clinical_finisher) MUST NOT gain free XP; killer_pass MUST gain +12 XP!
    expect(firstSession.state.player.traits.find((t) => t.id === 'clinical_finisher')!.xp).toBe(10);
    expect(firstSession.state.player.traits.find((t) => t.id === 'killer_pass')!.xp).toBe(32);

    // 3-week cooldown enforcement
    const w1 = cloneGameState(firstSession.state);
    w1.week += 1;
    expect(performLockerRoomInteraction(w1, 'mentor_session').success).toBe(false);

    const w2 = cloneGameState(firstSession.state);
    w2.week += 2;
    expect(performLockerRoomInteraction(w2, 'mentor_session').success).toBe(false);

    const w3 = cloneGameState(firstSession.state);
    w3.week += 3;
    expect(performLockerRoomInteraction(w3, 'mentor_session').success).toBe(true);
  });

  // 24. oathbreakerRequiresRealAwayFixture
  it('24. oathbreakerRequiresRealAwayFixture: arc_ot_3_return_boos & dyn_ps_return_former_club only fire with a real upcoming away fixture at former club', () => {
    const state = makeFreshState('INV-24-OATH');
    const oldClubId = state.player.clubId;
    const oldLeagueId = state.world.clubs[oldClubId].leagueId;
    const foreignClub = Object.values(state.world.clubs).find((c) => c.leagueId !== oldLeagueId)!;

    const stage1 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_1_public_pledge')!;
    const stage2 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_2_superclub_gold')!;
    const stage3 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    const dynReturn = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_ps_return_former_club')!;
    const rng = new SeededRNG('INV-24-RNG');

    state.pendingEvent = stage1.build(state, rng);
    const r1 = resolvePendingStoryEvent(state, 'pledge_loyal').state;
    r1.pendingEvent = stage2.build(r1, rng);
    const r2 = resolvePendingStoryEvent(r1, 'tempted_break').state;

    // Actually transfer away to a club in another league
    changeClubRegistration(
      r2,
      {
        kind: 'transfer',
        targetClubId: foreignClub.id,
        agreedTerms: { ...r2.player.contract, clubId: foreignClub.id },
      },
      new SeededRNG('INV-24-MOVE'),
    );
    expect(r2.player.clubId).toBe(foreignClub.id);
    expect(r2.player.formerClubIds).toContain(oldClubId);

    // Case 1: Zero fixtures
    const sEmpty = cloneGameState(r2);
    sEmpty.fixtures = [];
    expect(stage3.condition(sEmpty)).toBe(false);
    expect(dynReturn.condition(sEmpty)).toBe(false);

    // Case 2: Home fixture vs old club within 2 weeks (NOT away!)
    const sHome = cloneGameState(r2);
    sHome.fixtures = [
      {
        id: 'fx_home_vs_old',
        season: sHome.season,
        week: sHome.week + 1,
        competitionType: 'ucl',
        competitionName: '欧冠联赛',
        roundName: '欧冠小组赛',
        homeClubId: foreignClub.id,
        awayClubId: oldClubId,
        opponentName: sHome.world.clubs[oldClubId].name,
        isHome: true,
        isDerby: false,
        isKeyMatch: true,
        importance: 5,
        played: false,
      },
    ];
    expect(stage3.condition(sHome)).toBe(false);
    expect(dynReturn.condition(sHome)).toBe(false);

    // Case 3: Real away fixture vs old club within 2 weeks -> BOTH trigger!
    const sAwaySoon = cloneGameState(r2);
    sAwaySoon.fixtures = [
      {
        id: 'fx_away_at_old',
        season: sAwaySoon.season,
        week: sAwaySoon.week + 1,
        competitionType: 'ucl',
        competitionName: '欧冠联赛',
        roundName: '欧冠小组赛',
        homeClubId: oldClubId,
        awayClubId: foreignClub.id,
        opponentName: sAwaySoon.world.clubs[oldClubId].name,
        isHome: false,
        isDerby: false,
        isKeyMatch: true,
        importance: 5,
        played: false,
      },
    ];
    expect(stage3.condition(sAwaySoon)).toBe(true);
    expect(dynReturn.condition(sAwaySoon)).toBe(true);

    // Verify dynamic event text mentions real former club name
    const builtDyn = dynReturn.build(sAwaySoon, rng);
    expect(builtDyn.title + builtDyn.body + (builtDyn.speakerRole ?? '')).toContain(
      sAwaySoon.world.clubs[oldClubId].name,
    );
  });

  // 26. balancedFifteenSeasonPauseDistribution + dynamic national team champions
  it('26. balancedFifteenSeasonPauseDistribution: 3 seeds x 15 seasons average <= 14 pauses/season & non-top-9 nations can win World Cup', () => {
    const seeds = ['BAL15-ALPHA', 'BAL15-BETA', 'BAL15-GAMMA'];
    const perSeasonPauses: number[] = [];
    const byReason: Record<string, number> = {};

    for (const seed of seeds) {
      let cur = applyPacingPreset(makeFreshState(seed, { startYear: 2025 }), 'balanced');
      for (let sIdx = 0; sIdx < 15; sIdx++) {
        let seasonPauses = 0;
        let guard = 0;
        while (!cur.pendingSeasonSummary && !cur.player.retired && guard < 120) {
          guard += 1;
          if (cur.activeLiveMatch) {
            if (cur.activeLiveMatch.pendingPreMatchDilemma) {
              cur = handlePreMatchMedicalDecision(cur, 'rest').state;
            } else {
              cur = skipRestOfLiveMatch(cur).state;
              if (cur.activeLiveMatch) cur = finalizeCompletedLiveMatch(cur).state;
            }
            continue;
          }
          if (cur.pendingEvent) {
            cur = resolvePendingStoryEvent(cur, cur.pendingEvent.choices[0].id).state;
            continue;
          }
          if (cur.pendingLoanBuyout) {
            cur = respondToLoanBuyout(cur, false).state;
            continue;
          }
          if (cur.player.isFreeAgent && cur.pendingOffers.length > 0 && !cur.activeNegotiation) {
            cur = openOfferNegotiation(cur, cur.pendingOffers[0].id).state;
            if (cur.activeNegotiation) {
              cur = acceptNegotiationDeal(cur).state;
              continue;
            }
          }

          const adv = smartAdvance(cur, 16);
          cur = adv.state;
          if (adv.stopReason !== 'season_end' && adv.stopReason !== 'max_weeks' && adv.stopReason !== 'retired') {
            seasonPauses += 1;
            byReason[adv.stopReason] = (byReason[adv.stopReason] ?? 0) + 1;
          }
        }
        perSeasonPauses.push(seasonPauses);
        if (cur.pendingSeasonSummary) {
          cur = acknowledgeSeasonSummary(cur);
        }
        if (cur.player.retired) break;
      }
    }

    expect(perSeasonPauses.length).toBeGreaterThanOrEqual(30);
    const sorted = [...perSeasonPauses].sort((a, b) => a - b);
    const totalPauses = perSeasonPauses.reduce((sum, v) => sum + v, 0);
    const mean = totalPauses / perSeasonPauses.length;
    const median = sorted[Math.floor(sorted.length / 2)];
    const p90 = sorted[Math.floor(sorted.length * 0.9)];

    console.log(
      `[Balanced 3x15 Pacing] seasons=${perSeasonPauses.length} total=${totalPauses} mean=${mean.toFixed(2)} median=${median} p90=${p90} min=${sorted[0]} max=${sorted[sorted.length - 1]}`,
    );
    console.log('[Balanced 3x15 Pacing Breakdown]', byReason);

    expect(mean).toBeLessThanOrEqual(14);

    // Dynamic national team champion pool: non-top-9 nations (JPN / CHN) must have strictly non-zero win probability!
    const top9 = new Set(['ARG', 'FRA', 'BRA', 'ESP', 'ENG', 'GER', 'POR', 'NED', 'ITA']);
    const wcBase = makeFreshState('INV-26-WC-JPN', { startYear: 2026 });
    wcBase.player.nationality = 'JPN';
    wcBase.player.ovr = 92;
    wcBase.player.hidden.bigMatchTendency = 18;
    wcBase.player.currentSeasonStats.avgRating = 8.0;
    wcBase.player.medical.activeInjury = null;
    wcBase.world.internationalTournament = {
      type: 'world_cup',
      name: '2026 国际足联世界杯',
      year: 2026,
      calledUp: true,
      stageReached: 'group',
      playerMatches: 0,
      playerGoals: 0,
      playerAssists: 0,
      championCountryCode: null,
    };

    const champCounts: Record<string, number> = {};
    let nonTop9Wins = 0;
    let jpnWins = 0;
    for (let i = 0; i < 300; i++) {
      const sim = cloneGameState(wcBase);
      processSeasonEndWorld(sim, new SeededRNG(`WC-DYN-${i}`));
      const winner = sim.world.internationalTournament?.championCountryCode;
      if (winner) {
        champCounts[winner] = (champCounts[winner] ?? 0) + 1;
        if (!top9.has(winner)) nonTop9Wins += 1;
        if (winner === 'JPN') jpnWins += 1;
      }
    }
    console.log('[Dynamic World Cup 300 sims]', {
      distinctWinners: Object.keys(champCounts).length,
      nonTop9Wins,
      jpnWins,
    });
    expect(nonTop9Wins).toBeGreaterThan(0);
    expect(jpnWins).toBeGreaterThan(0);
  }, 120_000);

  // 27. preSignedContractLocksLowLevelRegistration
  it('27. preSignedContractLocksLowLevelRegistration: direct changeClubRegistration rejects transfer/loan/buyout/wrong bosman and preserves preSignedContract', () => {
    const s = makeFreshState('INV-27-BOSMAN-LOCK');
    const origClubId = s.player.clubId;
    const allClubIds = Object.keys(s.world.clubs).filter((id) => id !== origClubId);
    const bosmanClubId = allClubIds[0];
    const thirdClubId = allClubIds[1];

    s.player.preSignedContract = {
      ...s.player.contract,
      clubId: bosmanClubId,
      startSeason: s.season + 1,
      endSeason: s.season + 3,
      years: 3,
    };
    const snapshotPreSigned = structuredClone(s.player.preSignedContract);

    // Transfer rejected
    const txRes = changeClubRegistration(
      s,
      {
        kind: 'transfer',
        targetClubId: thirdClubId,
        agreedTerms: { ...s.player.contract, clubId: thirdClubId },
        transferFee: 10_000_000,
      },
      new SeededRNG('INV-27-TX'),
    );
    expect(txRes.rejected).toBe(true);
    expect(txRes.movedToClubId).toBe(origClubId);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    // Loan rejected
    const loanRes = changeClubRegistration(
      s,
      {
        kind: 'loan',
        targetClubId: thirdClubId,
        agreedTerms: { ...s.player.contract, clubId: thirdClubId },
      },
      new SeededRNG('INV-27-LOAN'),
    );
    expect(loanRes.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    // Buyout rejected
    const buyoutRes = changeClubRegistration(
      s,
      {
        kind: 'loan_buyout',
        targetClubId: thirdClubId,
        agreedTerms: { ...s.player.contract, clubId: thirdClubId },
        loanBuyFee: 8_000_000,
      },
      new SeededRNG('INV-27-BUYOUT'),
    );
    expect(buyoutRes.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    // Mismatched bosman_join (wrong target club or missing activation reason) rejected
    const wrongBosman = changeClubRegistration(
      s,
      {
        kind: 'bosman_join',
        targetClubId: thirdClubId,
        agreedTerms: { ...s.player.contract, clubId: thirdClubId },
        reason: 'bosman_activation',
      },
      new SeededRNG('INV-27-WRONG-BOSMAN'),
    );
    expect(wrongBosman.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    const missingReason = changeClubRegistration(
      s,
      {
        kind: 'bosman_join',
        targetClubId: bosmanClubId,
        agreedTerms: snapshotPreSigned,
      },
      new SeededRNG('INV-27-NO-REASON'),
    );
    expect(missingReason.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    // Same-season premature activation via direct changeClubRegistration OR activatePreSignedContract is strictly rejected
    const prematureLowLevel = changeClubRegistration(
      s,
      {
        kind: 'bosman_join',
        targetClubId: bosmanClubId,
        agreedTerms: snapshotPreSigned,
        reason: 'bosman_activation',
      },
      new SeededRNG('INV-27-PREMATURE-LL'),
    );
    expect(prematureLowLevel.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    const prematureAct = activatePreSignedContract(s, new SeededRNG('INV-27-PREMATURE-ACT'));
    expect(prematureAct.activated).toBe(false);
    expect(prematureAct.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract).toEqual(snapshotPreSigned);

    // Legitimate activation ONLY succeeds once season reaches preSigned.startSeason, with original locked terms
    s.season = snapshotPreSigned.startSeason;
    const actRes = activatePreSignedContract(s, new SeededRNG('INV-27-ACT'));
    expect(actRes.activated).toBe(true);
    expect(actRes.rejected).toBeFalsy();
    expect(actRes.movedToClubId).toBe(bosmanClubId);
    expect(s.player.clubId).toBe(bosmanClubId);
    expect(s.player.contract.weeklyWageGross).toBe(snapshotPreSigned.weeklyWageGross);
    expect(s.player.contract.endSeason).toBe(snapshotPreSigned.endSeason);
    expect(s.player.preSignedContract).toBeNull();

    // Second activation attempt must fail idempotently
    const secondAct = activatePreSignedContract(s, new SeededRNG('INV-27-ACT-2'));
    expect(secondAct.activated).toBe(false);
    expect(secondAct.rejected).toBe(true);
  });

  // 28. instantFinalTrophyPersistsToSeasonSummaryAndHistory
  it('28. instantFinalTrophyPersistsToSeasonSummaryAndHistory: instant final trophy appears exactly once in trophies, summary.trophiesWon, and seasonHistory', () => {
    const s = makeFreshState('INV-28-INSTANT-TROPHY');
    const club = s.world.clubs[s.player.clubId];
    const uclComp = s.world.continental.ucl;
    const oppId = Object.keys(s.world.clubs).find((id) => id !== club.id)!;
    const oppClub = s.world.clubs[oppId];
    const finalFxId = `fx_inv28_ucl_final_${s.season}`;
    const trophyId = `tr_cont_ucl_${s.season}`;
    const compName = uclComp.name;

    // Seed an eligible UCL Final match & register it in both fixtures and uclComp.fixtures
    if (uclComp.fixtures) {
      for (const f of uclComp.fixtures) {
        f.played = true;
      }
      uclComp.fixtures.push({
        id: finalFxId,
        competitionId: 'ucl',
        stage: 'final',
        roundName: '决赛',
        matchday: 1,
        week: s.week,
        homeClubId: club.id,
        awayClubId: oppClub.id,
        played: false,
      });
    }
    uclComp.championClubId = null;
    s.fixtures.push({
      id: finalFxId,
      season: s.season,
      week: s.week,
      competitionType: 'ucl',
      competitionId: 'ucl',
      competitionName: compName,
      roundName: '决赛',
      homeClubId: club.id,
      awayClubId: oppClub.id,
      opponentName: oppClub.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    });
    s.player.competitionStats = s.player.competitionStats ?? {};
    s.player.competitionStats[`${s.season}|${club.id}|ucl`] = {
      season: s.season,
      clubId: club.id,
      clubName: club.name,
      competitionId: 'ucl',
      competitionType: 'ucl',
      appearances: 5,
      starts: 5,
      minutes: 450,
      goals: 4,
      assists: 2,
      cleanSheets: 0,
      ratingSum: 39.5,
    };

    const settleRes = settleFixture(
      s,
      finalFxId,
      makeDummyResult(3, 1, 90, true),
      new SeededRNG('INV-28-FINAL'),
    );
    expect(settleRes.settled).toBe(true);
    expect(s.trophies.filter((t) => t.id === trophyId)).toHaveLength(1);

    // Advance straight to season end summary
    const cur = runOneSeasonFast(s);
    expect(cur.pendingSeasonSummary).not.toBeNull();

    // 1. state.trophies has EXACTLY 1 UCL trophy for this season
    expect(cur.trophies.filter((t) => t.id === trophyId)).toHaveLength(1);

    // 2. pendingSeasonSummary.trophiesWon includes UCL EXACTLY 1 time
    const summaryMatches = cur.pendingSeasonSummary!.trophiesWon.filter((name) =>
      name.includes(compName),
    );
    expect(summaryMatches).toHaveLength(1);

    // 3. seasonHistory record for this season includes UCL EXACTLY 1 time
    const histEntry = cur.seasonHistory.find((h) => h.season === s.season);
    expect(histEntry).toBeDefined();
    const historyMatches = histEntry!.trophies.filter((name) => name.includes(compName));
    expect(historyMatches).toHaveLength(1);
    expect(summaryMatches[0]).toBe(historyMatches[0]);
  });

  // 31. freeAgencyClearsLegacyContractPerks
  it('31. freeAgencyClearsLegacyContractPerks: entering free agency zeros all old contract perks', () => {
    let s = makeFreshState('INV-31-FREE-AGENT');
    // Set rich perks and force natural contract expiry at end of current season
    s.player.contract = {
      ...s.player.contract,
      endSeason: s.season,
      years: 1,
      signingBonus: 2_500_000,
      releaseClauseType: 'standard',
      releaseClauseAmount: 85_000_000,
      goalBonus: 45_000,
      appearanceFee: 25_000,
      trophyBonus: 1_000_000,
      annualWageRisePercent: 8,
      extensionOption: 'none',
    };
    s.player.preSignedContract = null;

    s = runOneSeasonFast(s);
    expect(s.pendingSeasonSummary).not.toBeNull();
    s = acknowledgeSeasonSummary(s);

    expect(s.player.isFreeAgent).toBe(true);
    expect(s.player.contract.weeklyWageGross).toBe(0);
    expect(s.player.contract.weeklyWageNet).toBe(0);
    expect(s.player.contract.signingBonus).toBe(0);
    expect(s.player.contract.releaseClauseType).toBe('none');
    expect(s.player.contract.releaseClauseAmount).toBe(0);
    expect(s.player.contract.goalBonus).toBe(0);
    expect(s.player.contract.appearanceFee).toBe(0);
    expect(s.player.contract.trophyBonus).toBe(0);
    expect(s.player.contract.annualWageRisePercent).toBe(0);
    expect(s.player.contract.extensionOption).toBe('none');
    expect(s.player.contract.isLoan).toBe(false);
    expect(s.player.contract.parentClubId).toBeUndefined();
  });
});

// ============================================================================
// Wave 8C — Remaining Codex Mandatory Invariants (#36–#58)
// ============================================================================

function findIntlSeedWithLiveLaunch(
  baseLabel: string,
  options?: { nationality?: string; startYear?: number; freeAgent?: boolean },
): GameState {
  const nationality = options?.nationality ?? 'FRA';
  const startYear = options?.startYear ?? 2025; // season 2025 -> year 2026 World Cup
  for (let i = 0; i < 40; i++) {
    const s = makeFreshState(`${baseLabel}-${i}`, { startYear });
    s.player.nationality = nationality;
    s.player.ovr = 91;
    s.player.reputation = 88;
    s.player.currentSeasonStats.avgRating = 8.1;
    s.player.hidden.bigMatchTendency = 18;
    s.player.medical.activeInjury = null;
    s.player.discipline = createInitialDisciplineState();
    s.autoStop = {
      ...s.autoStop,
      stopOnKeyMatch: true,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    };
    if (options?.freeAgent) {
      s.player.isFreeAgent = true;
      s.player.contract = {
        ...s.player.contract,
        weeklyWageGross: 0,
        weeklyWageNet: 0,
        imageRightsPercent: 0,
        taxRate: 0,
        trophyBonus: 0,
      };
      s.fixtures = [];
      s.player.currentSeasonStats.clubId = '';
      s.player.currentSeasonStats.clubName = '自由球员';
      s.player.currentSeasonStats.appearances = 0;
    }
    s.week = 52;
    for (const fx of s.fixtures) {
      if (fx.week <= 52) fx.played = true;
    }
    s.pendingEvent = null;
    s.activeLiveMatch = null;
    s.pendingInternationalTournament = null;
    s.world.internationalTournament = null;
    const adv = advanceOneWeek(s);
    if (adv.state.activeLiveMatch && adv.state.pendingInternationalTournament) {
      return adv.state;
    }
  }
  throw new Error(`Failed to find seed producing playable international live match for ${baseLabel}`);
}

describe('Codex Wave 8C — Remaining Mandatory Invariants (#36, #37, #38, #41, #42, #45, #46, #47, #54, #56, #58)', () => {
  // 36. bosmanActivationCannotBeForged
  it('36. bosmanActivationCannotBeForged: rejects premature season, altered terms, invalid target club, and enforces single activation', () => {
    const s = makeFreshState('INV-36-BOSMAN-FORGE');
    const origClubId = s.player.clubId;
    const validTargetId = Object.keys(s.world.clubs).find((id) => id !== origClubId)!;
    const originalTerms = {
      ...s.player.contract,
      clubId: validTargetId,
      startSeason: s.season + 1,
      endSeason: s.season + 3,
      years: 3,
      weeklyWageGross: 88_000,
      weeklyWageNet: computeNetWage(88_000, 0.35),
      signingBonus: 1_200_000,
      trophyBonus: 400_000,
    };
    s.player.preSignedContract = { ...originalTerms };

    // 1. Premature season rejected by activatePreSignedContract
    const earlyRes = activatePreSignedContract(s, new SeededRNG('INV-36-EARLY'));
    expect(earlyRes.activated).toBe(false);
    expect(earlyRes.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract?.clubId).toBe(validTargetId);

    // 2. Forged/altered terms via direct changeClubRegistration rejected even in target season
    s.season = originalTerms.startSeason;
    const forgedTerms = { ...originalTerms, weeklyWageGross: 999_999, signingBonus: 99_000_000 };
    const forgedRes = changeClubRegistration(
      s,
      {
        kind: 'bosman_join',
        targetClubId: validTargetId,
        agreedTerms: forgedTerms,
        reason: 'bosman_activation',
      },
      new SeededRNG('INV-36-FORGED'),
    );
    expect(forgedRes.rejected).toBe(true);
    expect(s.player.clubId).toBe(origClubId);
    expect(s.player.preSignedContract?.weeklyWageGross).toBe(88_000);

    // 3. Invalid target club rejected by both activatePreSignedContract & changeClubRegistration
    const sBadClub = cloneGameState(s);
    sBadClub.player.preSignedContract = { ...originalTerms, clubId: 'club_does_not_exist_999' };
    const badClubRes = activatePreSignedContract(sBadClub, new SeededRNG('INV-36-BADCLUB'));
    expect(badClubRes.activated).toBe(false);
    expect(badClubRes.rejected).toBe(true);
    expect(sBadClub.player.clubId).toBe(origClubId);
    expect(sBadClub.player.preSignedContract?.clubId).toBe('club_does_not_exist_999');

    const badDirect = changeClubRegistration(
      makeFreshState('INV-36-BADDIRECT'),
      {
        kind: 'transfer',
        targetClubId: 'club_does_not_exist_999',
        agreedTerms: { ...originalTerms, clubId: 'club_does_not_exist_999' },
      },
      new SeededRNG('INV-36-BADDIRECT-RNG'),
    );
    expect(badDirect.rejected).toBe(true);

    // 4. Legitimate rollover activates ONCE using locked original terms (no tampering!)
    const okRes = activatePreSignedContract(s, new SeededRNG('INV-36-OK'));
    expect(okRes.activated).toBe(true);
    expect(okRes.rejected).toBeFalsy();
    expect(okRes.movedToClubId).toBe(validTargetId);
    expect(s.player.clubId).toBe(validTargetId);
    expect(s.player.contract.weeklyWageGross).toBe(88_000);
    expect(s.player.contract.trophyBonus).toBe(400_000);
    expect(s.player.preSignedContract).toBeNull();

    // 5. Repeat call strictly rejected (exactly once)
    const repeatRes = activatePreSignedContract(s, new SeededRNG('INV-36-REPEAT'));
    expect(repeatRes.activated).toBe(false);
    expect(repeatRes.rejected).toBe(true);
  });

  // 37. freeAgencyHasNoLegacyBenefits
  it('37. freeAgencyHasNoLegacyBenefits: drastically different prior imageRightsPercent & taxRate yield identical free-agent weekly commercial income', () => {
    const buildFreeAgent = (seed: string, imageRights: number, taxRate: number): GameState => {
      let s = makeFreshState(seed);
      s.player.reputation = 78;
      s.player.finance.socialFollowers = 250_000;
      s.player.finance.lifestyleTier = 'comfortable';
      s.player.finance.ratchetFloorWeeklyExpense = 10_000;
      s.player.finance.privateStaff = { physioLevel: 0, fitnessCoachLevel: 0, prTeamLevel: 1 };
      s.player.contract = {
        ...s.player.contract,
        endSeason: s.season,
        years: 1,
        extensionOption: 'none',
        imageRightsPercent: imageRights,
        taxRate,
        weeklyWageGross: 120_000,
        weeklyWageNet: computeNetWage(120_000, taxRate),
        signingBonus: 1_500_000,
        trophyBonus: 900_000,
        goalBonus: 30_000,
        appearanceFee: 15_000,
      };
      s.player.preSignedContract = null;
      s = runOneSeasonFast(s);
      s = acknowledgeSeasonSummary(s);
      expect(s.player.isFreeAgent).toBe(true);
      // Equalize dynamic state affected by random season performance to isolate legacy contract leakage
      s.player.reputation = 78;
      s.player.finance.socialFollowers = 250_000;
      s.player.finance.lifestyleTier = 'comfortable';
      s.player.finance.ratchetFloorWeeklyExpense = 10_000;
      s.player.finance.privateStaff = { physioLevel: 0, fitnessCoachLevel: 0, prTeamLevel: 1 };
      s.player.finance.balance = 500_000;
      return s;
    };

    const sHigh = buildFreeAgent('INV-37-FA-A', 95, 0.05);
    const sLow = buildFreeAgent('INV-37-FA-A', 5, 0.65);

    expect(sHigh.player.contract.imageRightsPercent).toBe(0);
    expect(sLow.player.contract.imageRightsPercent).toBe(0);
    expect(sHigh.player.contract.taxRate).toBe(0);
    expect(sLow.player.contract.taxRate).toBe(0);

    const rHigh = updateWeeklyFinances(sHigh.player, 80, new SeededRNG('INV-37-FIN-RNG'));
    const rLow = updateWeeklyFinances(sLow.player, 80, new SeededRNG('INV-37-FIN-RNG'));

    expect(rHigh.netWage).toBe(0);
    expect(rLow.netWage).toBe(0);
    expect(rHigh.sponsorIncome).toBeGreaterThan(0);
    expect(rHigh.sponsorIncome).toBe(rLow.sponsorIncome);
    expect(rHigh.expense).toBe(rLow.expense);
    expect(rHigh.netCashflow).toBe(rLow.netCashflow);
    expect(sHigh.player.finance.balance).toBe(sLow.player.finance.balance);
  });

  // 38. trophyOwnershipAcrossTransfers
  it('38. trophyOwnershipAcrossTransfers: winter exit old-club title + instant final win + immediate retirement keep exact club attribution', () => {
    const s = makeFreshState('INV-38-TROPHY-OWNER');
    const clubA = s.world.clubs[s.player.clubId];
    const leagueA = s.world.leagues[clubA.leagueId];
    const clubB = Object.values(s.world.clubs).find(
      (c) => c.id !== clubA.id && c.leagueId !== clubA.leagueId,
    )!;

    // Play eligible autumn stint at Club A
    const autumnApps = Math.max(10, leagueA.rules.medalMinAppearances);
    s.player.currentSeasonStats = {
      ...s.player.currentSeasonStats,
      season: s.season,
      clubId: clubA.id,
      clubName: clubA.name,
      leagueId: clubA.leagueId,
      leagueName: leagueA.name,
      appearances: autumnApps,
      starts: autumnApps,
      minutes: autumnApps * 80,
      goals: 7,
      assists: 4,
      avgRating: 7.5,
    };
    s.player.competitionStats = {
      [`${s.season}|${clubA.id}|${leagueA.id}`]: {
        season: s.season,
        clubId: clubA.id,
        clubName: clubA.name,
        competitionId: leagueA.id,
        competitionType: 'league',
        appearances: autumnApps,
        starts: autumnApps,
        minutes: autumnApps * 80,
        goals: 7,
        assists: 4,
        cleanSheets: 0,
        ratingSum: 7.5 * autumnApps,
      },
    };

    // Winter transfer to Club B
    s.week = 27;
    const moveRes = changeClubRegistration(
      s,
      {
        kind: 'transfer',
        targetClubId: clubB.id,
        agreedTerms: { ...s.player.contract, clubId: clubB.id, startSeason: s.season, endSeason: s.season + 3 },
        transferFee: 25_000_000,
      },
      new SeededRNG('INV-38-WINTER-TX'),
    );
    expect(moveRes.rejected).toBeFalsy();
    expect(s.player.clubId).toBe(clubB.id);

    // Club B wins UCL Final instantly
    const uclComp = s.world.continental.ucl;
    const oppId = Object.keys(s.world.clubs).find((id) => id !== clubA.id && id !== clubB.id)!;
    const oppClub = s.world.clubs[oppId];
    const finalFxId = `fx_inv38_ucl_final_${s.season}`;
    if (uclComp.fixtures) {
      for (const f of uclComp.fixtures) f.played = true;
      uclComp.fixtures.push({
        id: finalFxId,
        competitionId: 'ucl',
        stage: 'final',
        roundName: '决赛',
        matchday: 1,
        week: s.week,
        homeClubId: clubB.id,
        awayClubId: oppClub.id,
        played: false,
      });
    }
    uclComp.championClubId = null;
    s.fixtures.push({
      id: finalFxId,
      season: s.season,
      week: s.week,
      competitionType: 'ucl',
      competitionId: 'ucl',
      competitionName: uclComp.name,
      roundName: '决赛',
      homeClubId: clubB.id,
      awayClubId: oppClub.id,
      opponentName: oppClub.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    });
    s.player.competitionStats[`${s.season}|${clubB.id}|ucl`] = {
      season: s.season,
      clubId: clubB.id,
      clubName: clubB.name,
      competitionId: 'ucl',
      competitionType: 'ucl',
      appearances: 3,
      starts: 3,
      minutes: 270,
      goals: 2,
      assists: 1,
      cleanSheets: 0,
      ratingSum: 24,
    };
    const finalSettle = settleFixture(s, finalFxId, makeDummyResult(2, 0, 90, true), new SeededRNG('INV-38-UCL'));
    expect(finalSettle.settled).toBe(true);

    // Former Club A wins its league title (player is eligible from autumn stint!)
    const clubAElig = getTrophyEligibility(s.player, clubA.id, leagueA.id, 'league', leagueA, s.season);
    expect(clubAElig.eligible).toBe(true);
    const leagueTrophyName = `${leagueA.shortName}冠军`;
    const addedOld = grantPlayerTrophyOnce(s, {
      id: `tr_lg_${leagueA.id}_${s.season}`,
      season: s.season,
      name: `${s.season}/${String(s.season + 1).slice(-2)} ${leagueTrophyName}`,
      competitionType: 'league',
      clubName: clubA.name,
      tier: 'major',
    });
    expect(addedOld).toBe(true);

    // Retire IMMEDIATELY after final win!
    const ret = retirePlayerCareer(s, '欧冠登顶后急流勇退');
    const rs = ret.state;

    // 1. Trophy cabinet has exact club ownership
    const trOld = rs.trophies.filter((t) => t.competitionType === 'league' && t.clubName === clubA.name);
    const trNew = rs.trophies.filter((t) => t.competitionType === 'ucl' && t.clubName === clubB.name);
    expect(trOld).toHaveLength(1);
    expect(trNew).toHaveLength(1);

    // 2. seasonHistory attributes Club A's trophy to Club A and Club B's trophy to Club B (no cross-contamination!)
    const histA = rs.seasonHistory.find((h) => h.season === s.season && h.clubId === clubA.id);
    const histB = rs.seasonHistory.find((h) => h.season === s.season && h.clubId === clubB.id);
    expect(histA).toBeDefined();
    expect(histB).toBeDefined();
    expect(histA!.trophies.some((n) => n.includes(leagueTrophyName))).toBe(true);
    expect(histA!.trophies.some((n) => n.includes(uclComp.name))).toBe(false);
    expect(histB!.trophies.some((n) => n.includes(uclComp.name))).toBe(true);
    expect(histB!.trophies.some((n) => n.includes(leagueTrophyName))).toBe(false);

    // 3. Biography is clean and lists career honors
    expect(rs.player.retirementBiography).toBeTruthy();
    expect(rs.player.retirementBiography).not.toContain('undefined');
    expect(rs.player.retirementBiography).not.toContain('NaN');
  });

  // 41. nationalLiveMatchIsolation
  it('41. nationalLiveMatchIsolation: NT goals/assists/red card/ET/penalties never pollute club standings, promises, bonuses, or club discipline buckets', () => {
    const s = findIntlSeedWithLiveLaunch('INV-41-ISO');
    const live = s.activeLiveMatch!;
    const fx = live.fixture;

    // Snapshot club state BEFORE international match settlement
    const standingsBefore = JSON.stringify(s.world.standings);
    const promiseBefore = structuredClone(s.player.lockerRoom.promiseTracker);
    const balanceBefore = s.player.finance.balance;
    const earningsBefore = s.player.finance.careerEarningsNet;
    const paidBonusesBefore = [...(s.player.paidTrophyBonusIds ?? [])];
    const clubAppsBefore = s.player.currentSeasonStats.appearances;
    const clubGoalsBefore = s.player.currentSeasonStats.goals;
    const discBefore = structuredClone(s.player.discipline ?? createInitialDisciplineState());
    const ntCapsBefore = s.player.nationalTeamCaps;
    const ntGoalsBefore = s.player.nationalTeamGoals;
    const ntAssistsBefore = s.player.nationalTeamAssists;

    // Set rich club contract perks to ensure none leak into NT match
    s.player.contract.goalBonus = 50_000;
    s.player.contract.appearanceFee = 30_000;
    s.player.contract.trophyBonus = 2_000_000;

    const intlResult: MatchResult = {
      homeGoals: 1,
      awayGoals: 1,
      extraTime: true,
      penaltyShootout: { homePen: 5, awayPen: 4 },
      winnerTeamId: fx.homeClubId,
      manOfTheMatch: true,
      summaryLine: '国家队加时点球大战惊险晋级',
      playerStats: {
        minutes: 120,
        started: true,
        rating: 8.8,
        goals: 1,
        assists: 1,
        xg: 0.7,
        xa: 0.5,
        keyPasses: 3,
        dribbles: 4,
        tackles: 2,
        saves: 0,
        yellowCards: 1,
        redCard: true,
        fatigueCost: 22,
        playedWithInjection: false,
      },
    };

    const settled = settleFixture(s, fx.id, intlResult, new SeededRNG('INV-41-SETTLE'), {
      fixtureOverride: fx,
      decision: 'normal',
    });
    expect(settled.settled).toBe(true);

    // ZERO club pollution!
    expect(JSON.stringify(s.world.standings)).toBe(standingsBefore);
    expect(s.player.lockerRoom.promiseTracker).toEqual(promiseBefore);
    expect(s.player.finance.balance).toBe(balanceBefore);
    expect(s.player.finance.careerEarningsNet).toBe(earningsBefore);
    expect(s.player.paidTrophyBonusIds ?? []).toEqual(paidBonusesBefore);
    expect(s.player.currentSeasonStats.appearances).toBe(clubAppsBefore);
    expect(s.player.currentSeasonStats.goals).toBe(clubGoalsBefore);

    // Club yellow/suspension buckets UNTOUCHED; NT bucket UPDATED!
    expect(s.player.discipline!.yellowsByBucket.league).toBe(discBefore.yellowsByBucket.league);
    expect(s.player.discipline!.yellowsByBucket.domestic_cup).toBe(discBefore.yellowsByBucket.domestic_cup);
    expect(s.player.discipline!.yellowsByBucket.continental).toBe(discBefore.yellowsByBucket.continental);
    expect(s.player.discipline!.suspensionsByBucket.league).toBe(discBefore.suspensionsByBucket.league);
    expect(s.player.discipline!.suspensionsByBucket.domestic_cup).toBe(discBefore.suspensionsByBucket.domestic_cup);
    expect(s.player.discipline!.suspensionsByBucket.continental).toBe(discBefore.suspensionsByBucket.continental);
    expect(s.player.discipline!.suspensionsByBucket.international).toBeGreaterThanOrEqual(1);
    expect(s.player.discipline!.totalRedCards).toBe(discBefore.totalRedCards + 1);

    // Real NT stats updated cleanly
    expect(s.player.nationalTeamCaps).toBe(ntCapsBefore + 1);
    expect(s.player.nationalTeamGoals).toBe(ntGoalsBefore + 1);
    expect(s.player.nationalTeamAssists).toBe(ntAssistsBefore + 1);
  });

  // 42. internationalEligibilityAndMinutes
  it('42. internationalEligibilityAndMinutes: uncalled, injured, and suspended players never gain fake international caps or events', () => {
    // Case A: Injured player is NOT called up
    const sInj = makeFreshState('INV-42-INJ', { startYear: 2025 });
    sInj.player.nationality = 'ESP';
    sInj.player.ovr = 92;
    sInj.player.medical.activeInjury = {
      id: 'inj_nt_block',
      bodyPart: 'ankle',
      name: '脚踝扭伤',
      severity: 'moderate',
      weeksRemaining: 5,
      totalWeeks: 6,
      canPlayWithInjection: false,
      injectionRiskMultiplier: 2,
      sustainedWeek: 50,
      sustainedSeason: sInj.season,
    };
    expect(isPlayerCalledUpForNationalTeam(sInj.player)).toBe(false);
    const injTour = createInternationalTournament({
      year: 2026,
      season: sInj.season,
      player: sInj.player,
      rng: new SeededRNG('INV-42-INJ-TOUR'),
    })!;
    expect(injTour.calledUp).toBe(false);
    expect(buildInternationalFixtureForPlayer(injTour, sInj.season, 'ESP')).toBeNull();
    // Even passing a bogus played result into settleInternationalPlayerMatch must NOT grant caps/goals!
    const matchObj = injTour.matches![0];
    settleInternationalPlayerMatch(
      injTour,
      matchObj.id,
      makeDummyResult(2, 1, 90, true),
      new SeededRNG('INV-42-BOGUS'),
      'ESP',
    );
    expect(injTour.playerMatches).toBe(0);
    expect(injTour.playerGoals).toBe(0);
    expect(injTour.playerAssists).toBe(0);

    // Case B: Suspended player skips live match, consumes ban, gets 0 NT caps & 0 goals
    const sSusp = findIntlSeedWithLiveLaunch('INV-42-SUSP');
    const qfMatchId = sSusp.activeLiveMatch!.fixture.id;
    sSusp.activeLiveMatch = null;
    sSusp.pendingInternationalTournament!.activeFixtureId = qfMatchId;
    sSusp.player.discipline = createInitialDisciplineState();
    sSusp.player.discipline.suspensionsByBucket.international = 1;
    const capsBefore = sSusp.player.nationalTeamCaps;
    const goalsBefore = sSusp.player.nationalTeamGoals;
    const adv = advanceOneWeek(sSusp);
    // Suspension MUST be consumed on the QF knockout match!
    expect(adv.state.player.discipline!.suspensionsByBucket.international).toBe(0);
    expect(adv.state.player.nationalTeamCaps).toBe(capsBefore);
    expect(adv.state.player.nationalTeamGoals).toBe(goalsBefore);
    if (adv.state.activeLiveMatch) {
      // Advanced past QF due to team win without player -> next match is SF (or later), NEVER the same QF
      expect(adv.state.activeLiveMatch.fixture.id).not.toBe(qfMatchId);
    }
  });

  // 45. internationalSaveResumeDeterminism
  it('45. internationalSaveResumeDeterminism: JSON save/load mid-NT knockout match yields identical scores, winner & champion', () => {
    const startState = findIntlSeedWithLiveLaunch('INV-45-DET');
    if (startState.activeLiveMatch!.pendingPreMatchDilemma) {
      startState.activeLiveMatch = handlePreMatchMedicalDecision(startState, 'bench').state.activeLiveMatch;
    }
    const tickState = advanceLiveMatchTick(startState);

    const runToEnd = (initial: GameState, withMidRoundSave: boolean): GameState => {
      let cur = withMidRoundSave ? (JSON.parse(JSON.stringify(initial)) as GameState) : cloneGameState(initial);
      let guard = 0;
      while (!cur.pendingSeasonSummary && guard < 12) {
        guard += 1;
        if (cur.activeLiveMatch) {
          if (cur.activeLiveMatch.pendingPreMatchDilemma) {
            cur = handlePreMatchMedicalDecision(cur, 'bench').state;
          }
          if (cur.activeLiveMatch?.pendingMoment) {
            cur = chooseLiveMatchDecision(cur, cur.activeLiveMatch.pendingMoment.choices[0].id).state;
          } else {
            cur = skipRestOfLiveMatch(cur).state;
          }
          if (cur.activeLiveMatch?.finished) {
            if (withMidRoundSave) {
              cur = JSON.parse(JSON.stringify(cur)) as GameState;
            }
            cur = finalizeCompletedLiveMatch(cur).state;
          }
          continue;
        }
        cur = advanceOneWeek(cur).state;
      }
      return cur;
    };

    const branchDirect = runToEnd(tickState, false);
    const branchReloaded = runToEnd(tickState, true);

    expect(branchDirect.pendingSeasonSummary).not.toBeNull();
    expect(branchReloaded.pendingSeasonSummary).not.toBeNull();

    const tA = branchDirect.world.internationalTournament!;
    const tB = branchReloaded.world.internationalTournament!;
    expect(tA.completed).toBe(true);
    expect(tB.completed).toBe(true);
    expect(tB.championCountryCode).toBe(tA.championCountryCode);
    expect(tB.playerMatches).toBe(tA.playerMatches);
    expect(tB.playerGoals).toBe(tA.playerGoals);
    expect(tB.playerAssists).toBe(tA.playerAssists);
    expect(tB.stageReached).toBe(tA.stageReached);
    expect(
      (tB.matches ?? []).map((m) => [m.id, m.homeScore, m.awayScore, m.winnerCountryCode]),
    ).toEqual(
      (tA.matches ?? []).map((m) => [m.id, m.homeScore, m.awayScore, m.winnerCountryCode]),
    );
  });

  // 46. internationalSeasonBoundary
  it('46. internationalSeasonBoundary: no pendingSeasonSummary before NT completion; wages/aging/contract roll over exactly once', () => {
    let cur = findIntlSeedWithLiveLaunch('INV-46-BOUNDARY');
    const ageBefore = cur.player.age;
    const endSeasonBefore = cur.player.contract.endSeason;
    const balanceBefore = cur.player.finance.balance;
    const weekBefore = cur.week;

    // While NT live match is active, season summary MUST be null & repeat advanceOneWeek MUST NOT age/pay/rollover!
    expect(cur.pendingSeasonSummary).toBeNull();
    expect(cur.pendingInternationalTournament?.completed).toBe(false);
    const repeatAdv = advanceOneWeek(cur);
    expect(repeatAdv.state.pendingSeasonSummary).toBeNull();
    expect(repeatAdv.state.week).toBe(weekBefore);
    expect(repeatAdv.state.player.age).toBe(ageBefore);
    expect(repeatAdv.state.player.finance.history.filter((h) => h.season === cur.season)).toHaveLength(0);
    expect(repeatAdv.state.player.finance.balance).toBe(balanceBefore);
    expect(repeatAdv.state.player.contract.endSeason).toBe(endSeasonBefore);

    // Finish tournament completely across all remaining rounds (QF -> SF -> Final)
    let rounds = 0;
    while (!cur.pendingSeasonSummary && rounds < 10) {
      rounds += 1;
      if (cur.activeLiveMatch) {
        expect(cur.pendingSeasonSummary).toBeNull();
        if (cur.activeLiveMatch.pendingPreMatchDilemma) {
          cur = handlePreMatchMedicalDecision(cur, 'bench').state;
        }
        cur = skipRestOfLiveMatch(cur).state;
        cur = finalizeCompletedLiveMatch(cur).state;
      } else {
        cur = advanceOneWeek(cur).state;
      }
    }

    expect(cur.pendingSeasonSummary).not.toBeNull();
    expect(cur.pendingInternationalTournament).toBeNull();
    expect(cur.world.internationalTournament?.completed).toBe(true);
    // Aging happened EXACTLY once during endSeasonAndBuildSummary (+1)
    expect(cur.player.age).toBe(ageBefore + 1);
    // Finance snapshot recorded EXACTLY once for this season
    expect(cur.player.finance.history.filter((h) => h.season === cur.season)).toHaveLength(1);
    // Balance did NOT receive duplicate weekly wages during NT rounds
    expect(cur.player.finance.balance).toBe(balanceBefore);
    expect(cur.player.contract.endSeason).toBe(endSeasonBefore);
  });

  // 47. internationalFreeAgentAndInjury
  it('47. internationalFreeAgentAndInjury: free agent plays real NT tournament with no fabricated club stats and carries NT injury into next season', () => {
    let cur = findIntlSeedWithLiveLaunch('INV-47-FA-NT', { freeAgent: true });
    expect(cur.player.isFreeAgent).toBe(true);
    expect(cur.pendingInternationalTournament?.calledUp).toBe(true);
    const fx = cur.activeLiveMatch!.fixture;

    // Settle a tough NT match that results in a guaranteed injury carry-over
    const injResult: MatchResult = {
      homeGoals: 1,
      awayGoals: 2,
      manOfTheMatch: false,
      summaryLine: '自由身国脚鏖战负伤',
      playerStats: {
        minutes: 90,
        started: true,
        rating: 6.8,
        goals: 1,
        assists: 0,
        xg: 0.5,
        xa: 0.1,
        keyPasses: 1,
        dribbles: 2,
        tackles: 1,
        saves: 0,
        yellowCards: 0,
        redCard: false,
        fatigueCost: 20,
        playedWithInjection: true,
      },
    };
    cur.activeLiveMatch = null;
    const settled = settleFixture(cur, fx.id, injResult, new SeededRNG('INV-47-INJ-RNG'), {
      fixtureOverride: fx,
      decision: 'inject',
      baseRiskProb: 0.99,
      injuryExposureAccumulated: 0.8,
    });
    expect(settled.settled).toBe(true);
    expect(cur.player.medical.activeInjury).not.toBeNull();
    const injName = cur.player.medical.activeInjury!.name;

    // Zero fabricated club data!
    expect(cur.player.isFreeAgent).toBe(true);
    expect(cur.player.currentSeasonStats.appearances).toBe(0);
    expect(cur.player.currentSeasonStats.clubId).toBe('');
    expect(cur.fixtures).toHaveLength(0);
    expect(cur.player.nationalTeamCaps).toBeGreaterThanOrEqual(1);

    // Finish tournament & roll over to next season -> NT injury MUST persist!
    if (cur.pendingInternationalTournament && !cur.pendingInternationalTournament.completed) {
      finishInternationalTournamentFast(
        cur.pendingInternationalTournament,
        cur.player,
        new SeededRNG('INV-47-FIN-TOUR'),
      );
    }
    const endAdv = advanceOneWeek(cur);
    expect(endAdv.state.pendingSeasonSummary).not.toBeNull();
    expect(endAdv.state.player.medical.activeInjury?.name).toBe(injName);
    const nextSeasonState = acknowledgeSeasonSummary(endAdv.state);
    expect(nextSeasonState.season).toBe(cur.season + 1);
    expect(nextSeasonState.player.medical.activeInjury?.name).toBe(injName);
    expect(nextSeasonState.player.medical.activeInjury!.weeksRemaining).toBeGreaterThanOrEqual(1);
  });

  // 54. medicalRiskMonteCarlo
  it('54. medicalRiskMonteCarlo: 10,000 trials per decision prove rest===0%, bench < inject significantly', () => {
    const TRIALS = 10_000;
    const baseTemplate = makeFreshState('INV-54-MED-MC');
    baseTemplate.player.age = 27;
    baseTemplate.player.hidden.injuryProneness = 12;
    baseTemplate.player.medical.condition = 68;
    baseTemplate.player.medical.acwr = 1.42;
    baseTemplate.player.medical.activeInjury = {
      id: 'inj_mc_54',
      bodyPart: 'hamstring',
      name: '腿筋拉伤',
      severity: 'minor',
      weeksRemaining: 2,
      totalWeeks: 3,
      canPlayWithInjection: true,
      injectionRiskMultiplier: 2.2,
      sustainedWeek: 20,
      sustainedSeason: baseTemplate.season,
    };
    baseTemplate.player.finance.privateStaff.physioLevel = 1;

    const runTrials = (decision: 'rest' | 'bench' | 'inject', minutesPlayed: number) => {
      let aggravated = 0;
      let totalChronicAdded = 0;
      let probSample = 0;
      for (let i = 0; i < TRIALS; i++) {
        // Clone only minimal mutable player medical slice for blazing speed (~0.2s for 30,000 runs)
        const p = structuredClone(baseTemplate.player);
        const res = evaluatePostMatchMedicalReview(
          p,
          {
            decision,
            targetBodyPart: 'hamstring',
            playedWithInjection: decision === 'inject',
            minutesPlayed,
            injuryExposureAccumulated: decision === 'rest' ? 0 : 0.12,
          },
          new SeededRNG(`MED54-${decision}-${i}`),
          baseTemplate.season,
          22,
        );
        if (i === 0) probSample = res.reviewRiskProb;
        if (res.aggravatedInjury) aggravated += 1;
        totalChronicAdded += res.chronicRiskAdded;
      }
      return {
        aggravated,
        rate: aggravated / TRIALS,
        avgChronic: totalChronicAdded / TRIALS,
        probSample,
      };
    };

    const restStats = runTrials('rest', 0);
    const benchStats = runTrials('bench', 25);
    const injectStats = runTrials('inject', 85);

    console.log('[#54 Medical Risk Monte Carlo (10,000 trials each)]', {
      rest: `${(restStats.rate * 100).toFixed(2)}% (prob=${restStats.probSample}, avgChronic=${restStats.avgChronic.toFixed(4)})`,
      bench: `${(benchStats.rate * 100).toFixed(2)}% (prob=${benchStats.probSample}, avgChronic=${benchStats.avgChronic.toFixed(4)})`,
      inject: `${(injectStats.rate * 100).toFixed(2)}% (prob=${injectStats.probSample}, avgChronic=${injectStats.avgChronic.toFixed(4)})`,
    });

    expect(restStats.aggravated).toBe(0);
    expect(restStats.avgChronic).toBe(0);
    expect(benchStats.aggravated).toBeGreaterThan(0);
    expect(injectStats.rate).toBeGreaterThan(benchStats.rate);
    expect(benchStats.rate).toBeLessThan(injectStats.rate * 0.7);
    expect(injectStats.avgChronic).toBeGreaterThan(benchStats.avgChronic);
  });

  // 56. trophyBonusExactlyOnce
  it('56. trophyBonusExactlyOnce: club bonus pays once across instant win/season-end/reload; winter exit & NT titles pay 0', () => {
    const s = makeFreshState('INV-56-BONUS');
    const club = s.world.clubs[s.player.clubId];
    const otherClub = Object.values(s.world.clubs).find((c) => c.id !== club.id)!;
    const grossBonus = 1_000_000;
    const taxRate = 0.4;
    const expectedNet = Math.round(grossBonus * (1 - taxRate));

    s.player.contract.trophyBonus = grossBonus;
    s.player.contract.taxRate = taxRate;
    const startBal = s.player.finance.balance;
    const startNet = s.player.finance.careerEarningsNet;

    // 1. First payout for UCL succeeds with exact net-of-tax amount
    const p1 = settleTrophyBonusOnce(s, {
      trophyId: 'tr_cont_ucl_2025',
      clubId: club.id,
      competitionType: 'ucl',
      trophyName: '欧洲冠军联赛',
    });
    expect(p1).toEqual({ paid: true, gross: grossBonus, net: expectedNet });
    expect(s.player.finance.balance).toBe(startBal + expectedNet);
    expect(s.player.finance.careerEarningsNet).toBe(startNet + expectedNet);

    // 2. Duplicate call does NOT pay again
    const p2 = settleTrophyBonusOnce(s, {
      trophyId: 'tr_cont_ucl_2025',
      clubId: club.id,
      competitionType: 'ucl',
      trophyName: '欧洲冠军联赛',
    });
    expect(p2).toEqual({ paid: false, gross: 0, net: 0 });
    expect(s.player.finance.balance).toBe(startBal + expectedNet);

    // 3. After JSON save/load round-trip, still rejected!
    const reloaded = JSON.parse(JSON.stringify(s)) as GameState;
    const pReload = settleTrophyBonusOnce(reloaded, {
      trophyId: 'tr_cont_ucl_2025',
      clubId: club.id,
      competitionType: 'ucl',
      trophyName: '欧洲冠军联赛',
    });
    expect(pReload).toEqual({ paid: false, gross: 0, net: 0 });
    expect(reloaded.player.finance.balance).toBe(startBal + expectedNet);

    // 4. National team titles NEVER trigger club trophy bonus!
    const pWC = settleTrophyBonusOnce(reloaded, {
      trophyId: 'tr_nt_world_cup_2025',
      clubId: club.id,
      competitionType: 'world_cup',
      trophyName: '2026 国际足联世界杯',
    });
    const pEuro = settleTrophyBonusOnce(reloaded, {
      trophyId: 'tr_nt_continental_cup_2025',
      clubId: club.id,
      competitionType: 'continental_cup',
      trophyName: '2026 欧洲杯',
    });
    expect(pWC).toEqual({ paid: false, gross: 0, net: 0 });
    expect(pEuro).toEqual({ paid: false, gross: 0, net: 0 });
    expect(reloaded.player.finance.balance).toBe(startBal + expectedNet);

    // 5. After leaving old club (winter transfer), old club trophy bonus is NOT paid
    reloaded.player.contract.clubId = otherClub.id;
    reloaded.player.clubId = otherClub.id;
    reloaded.player.parentContract = null;
    const pOldClub = settleTrophyBonusOnce(reloaded, {
      trophyId: 'tr_lg_old_2025',
      clubId: club.id,
      competitionType: 'league',
      trophyName: '旧主联赛冠军',
    });
    expect(pOldClub).toEqual({ paid: false, gross: 0, net: 0 });
    expect(reloaded.player.finance.balance).toBe(startBal + expectedNet);

    // 6. Instant UCL final via settleFixture -> season end summary pays bonus EXACTLY once
    const sLive = makeFreshState('INV-56-FULL-FINAL');
    const cLive = sLive.world.clubs[sLive.player.clubId];
    const oppLive = Object.values(sLive.world.clubs).find((c) => c.id !== cLive.id)!;
    sLive.player.contract.trophyBonus = 800_000;
    sLive.player.contract.taxRate = 0.25;
    const expectedLiveNet = 600_000;
    const finalFxId = `fx_inv56_ucl_${sLive.season}`;
    const uclComp = sLive.world.continental.ucl;
    if (uclComp.fixtures) {
      for (const f of uclComp.fixtures) f.played = true;
      uclComp.fixtures.push({
        id: finalFxId,
        competitionId: 'ucl',
        stage: 'final',
        roundName: '决赛',
        matchday: 1,
        week: sLive.week,
        homeClubId: cLive.id,
        awayClubId: oppLive.id,
        played: false,
      });
    }
    uclComp.championClubId = null;
    sLive.fixtures.push({
      id: finalFxId,
      season: sLive.season,
      week: sLive.week,
      competitionType: 'ucl',
      competitionId: 'ucl',
      competitionName: uclComp.name,
      roundName: '决赛',
      homeClubId: cLive.id,
      awayClubId: oppLive.id,
      opponentName: oppLive.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    });
    sLive.player.competitionStats = {
      [`${sLive.season}|${cLive.id}|ucl`]: {
        season: sLive.season,
        clubId: cLive.id,
        clubName: cLive.name,
        competitionId: 'ucl',
        competitionType: 'ucl',
        appearances: 5,
        starts: 5,
        minutes: 450,
        goals: 3,
        assists: 1,
        cleanSheets: 0,
        ratingSum: 39,
      },
    };
    const balPre = sLive.player.finance.balance;
    sLive.player.contract.appearanceFee = 0;
    sLive.player.contract.goalBonus = 0;
    settleFixture(sLive, finalFxId, makeDummyResult(3, 0, 90, true), new SeededRNG('INV-56-FINAL'));
    expect(sLive.player.finance.balance).toBe(balPre + expectedLiveNet);
    expect(sLive.player.paidTrophyBonusIds).toEqual([`tr_cont_ucl_${sLive.season}`]);
    const endS = runOneSeasonFast(sLive);
    expect(endS.player.paidTrophyBonusIds!.filter((id) => id === `tr_cont_ucl_${sLive.season}`)).toHaveLength(1);
  });

  // 58. legacyTierContributionBalance
  it('58. legacyTierContributionBalance: single bench UCL win stays low tier while sustained core stars reach top tiers', () => {
    // 1. Bench passenger who makes 1 UCL sub app and wins UCL
    const sBench = makeFreshState('INV-58-BENCH');
    const cBench = sBench.world.clubs[sBench.player.clubId];
    sBench.player.ovr = 71;
    sBench.player.age = 24;
    sBench.player.nationalTeamCaps = 0;
    sBench.player.nationalTeamGoals = 0;
    sBench.player.nationalTeamAssists = 0;
    sBench.seasonHistory = [
      {
        ...sBench.player.currentSeasonStats,
        season: sBench.season,
        clubId: cBench.id,
        clubName: cBench.name,
        appearances: 3,
        starts: 0,
        minutes: 45,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        avgRating: 6.4,
        endOvr: 71,
        trophies: ['欧洲冠军联赛'],
      },
    ];
    sBench.player.competitionStats = {
      [`${sBench.season}|${cBench.id}|ucl`]: {
        season: sBench.season,
        clubId: cBench.id,
        clubName: cBench.name,
        competitionId: 'ucl',
        competitionType: 'ucl',
        appearances: 1,
        starts: 0,
        minutes: 12,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        ratingSum: 6.3,
      },
    };
    sBench.trophies = [
      {
        id: 'tr_bench_ucl',
        season: sBench.season,
        name: '2025/26 欧洲冠军联赛',
        competitionType: 'ucl',
        clubName: cBench.name,
        tier: 'legendary',
      },
    ];
    const hofBench = buildHallOfFameEntry(sBench);
    expect(hofBench.legacyTier).not.toBe('一代宗师');
    expect(hofBench.legacyTier).not.toBe('足坛传奇');
    expect(hofBench.legacyTier).toBe('职业旅人');

    // 2. Solid league regular (no UCL, no Ballon d'Or)
    const sReg = makeFreshState('INV-58-REG');
    const cReg = sReg.world.clubs[sReg.player.clubId];
    sReg.player.ovr = 79;
    sReg.player.age = 33;
    sReg.player.nationalTeamCaps = 15;
    sReg.player.nationalTeamGoals = 3;
    sReg.player.nationalTeamAssists = 4;
    sReg.seasonHistory = Array.from({ length: 10 }, (_, idx) => ({
      ...sReg.player.currentSeasonStats,
      season: 2016 + idx,
      clubId: cReg.id,
      clubName: cReg.name,
      appearances: 32,
      starts: 28,
      minutes: 2500,
      goals: 7,
      assists: 6,
      cleanSheets: 0,
      avgRating: 7.25,
      endOvr: idx === 5 ? 81 : 78,
      trophies: [],
    }));
    sReg.trophies = [];
    const hofReg = buildHallOfFameEntry(sReg);
    expect(['联赛名将', '顶级名宿']).toContain(hofReg.legacyTier);
    expect(hofReg.legacyScore).toBeGreaterThan(hofBench.legacyScore);

    // 3. Sustained elite core star with UCLs & Ballon d'Or
    const sLegend = makeFreshState('INV-58-STAR');
    const cLegend = sLegend.world.clubs[sLegend.player.clubId];
    sLegend.player.ovr = 89;
    sLegend.player.age = 35;
    sLegend.player.nationalTeamCaps = 95;
    sLegend.player.nationalTeamGoals = 48;
    sLegend.player.nationalTeamAssists = 25;
    sLegend.seasonHistory = Array.from({ length: 12 }, (_, idx) => ({
      ...sLegend.player.currentSeasonStats,
      season: 2014 + idx,
      clubId: cLegend.id,
      clubName: cLegend.name,
      appearances: 42,
      starts: 40,
      minutes: 3600,
      goals: 24,
      assists: 11,
      cleanSheets: 0,
      avgRating: idx >= 2 && idx <= 8 ? 7.85 : 7.35,
      endOvr: idx === 5 ? 92 : 87,
      trophies: idx === 4 || idx === 7 ? ['欧洲冠军联赛'] : [],
    }));
    sLegend.player.competitionStats = {
      [`2018|${cLegend.id}|ucl`]: {
        season: 2018,
        clubId: cLegend.id,
        clubName: cLegend.name,
        competitionId: 'ucl',
        competitionType: 'ucl',
        appearances: 11,
        starts: 11,
        minutes: 990,
        goals: 9,
        assists: 4,
        cleanSheets: 0,
        ratingSum: 88,
      },
      [`2021|${cLegend.id}|ucl`]: {
        season: 2021,
        clubId: cLegend.id,
        clubName: cLegend.name,
        competitionId: 'ucl',
        competitionType: 'ucl',
        appearances: 10,
        starts: 10,
        minutes: 900,
        goals: 8,
        assists: 3,
        cleanSheets: 0,
        ratingSum: 79,
      },
    };
    sLegend.trophies = [
      { id: 'tr_l_ucl1', season: 2018, name: '2018/19 欧洲冠军联赛', competitionType: 'ucl', clubName: cLegend.name, tier: 'legendary' },
      { id: 'tr_l_ucl2', season: 2021, name: '2021/22 欧洲冠军联赛', competitionType: 'ucl', clubName: cLegend.name, tier: 'legendary' },
      { id: 'tr_l_bd1', season: 2019, name: '2019 金球奖', competitionType: 'award', clubName: cLegend.name, tier: 'legendary' },
    ];
    const hofLegend = buildHallOfFameEntry(sLegend);
    expect(['一代宗师', '足坛传奇']).toContain(hofLegend.legacyTier);
    expect(hofLegend.legacyScore).toBeGreaterThan(hofReg.legacyScore);
  });

  it('63. internationalSuspensionStrictlyConsumed: both fast-sim and live-off paths deduct ban with 0 apps/goals/boost', () => {
    // Part A: Direct finishInternationalTournamentFast with 1-match international suspension
    const s = makeFreshState('INV-63-INTL-FAST');
    s.player.nationality = 'ESP';
    s.player.ovr = 92;
    s.player.reputation = 95;
    s.player.discipline = createInitialDisciplineState();
    s.player.discipline.suspensionsByBucket.international = 1;

    const tour = createInternationalTournament({
      year: 2026,
      season: 2025,
      player: s.player,
      rng: new SeededRNG('INV-63-TOUR-1'),
    });
    expect(tour).not.toBeNull();
    // Ensure player's nation is definitely in the QF bracket and called up
    const t = tour!;
    t.calledUp = true;
    t.playerEliminated = false;
    t.completed = false;
    t.currentStage = 'qf';
    if (!t.matches!.some((m) => m.homeCountryCode === 'ESP' || m.awayCountryCode === 'ESP')) {
      t.matches![0].homeCountryCode = 'ESP';
    }
    const qfMatch = t.matches!.find(
      (m) => m.stage === 'qf' && (m.homeCountryCode === 'ESP' || m.awayCountryCode === 'ESP'),
    )!;
    // Force a seed where we verify suspension is consumed before match 1
    const preMatches = t.playerMatches;
    const preGoals = t.playerGoals;
    const preAssists = t.playerAssists;
    const boostSpyRng = new SeededRNG('INV-63-RUN-FAST');

    // Run only QF via finishInternationalTournamentFast by making QF the last played match if eliminated,
    // or verify strictly: if ESP won QF -> played SF only (1 fewer match than rounds played by ESP!).
    // Even simpler: compare exact number of ESP matches played in bracket vs tournament.playerMatches!
    finishInternationalTournamentFast(t, s.player, boostSpyRng);

    const espMatchesInBracket = t.matches!.filter(
      (m) => m.played && (m.homeCountryCode === 'ESP' || m.awayCountryCode === 'ESP'),
    );
    expect(espMatchesInBracket.length).toBeGreaterThanOrEqual(1);
    expect(s.player.discipline.suspensionsByBucket.international).toBe(0);
    // Because the player was suspended for QF, their apps MUST be strictly espMatchesInBracket.length - 1!
    expect(t.playerMatches - preMatches).toBe(espMatchesInBracket.length - 1);
    if (espMatchesInBracket.length === 1) {
      expect(t.playerGoals - preGoals).toBe(0);
      expect(t.playerAssists - preAssists).toBe(0);
    }

    // Verify QF match itself specifically consumed suspension with 0 boost: compare identical RNG run
    // of a player with suspension=1 vs uncalled (0 boost) on the exact same QF matchup!
    const makeQfTour = (): InternationalTournamentState => ({
      tournamentId: 'intl_wc_2026_cmp',
      name: '2026 国际足联世界杯',
      type: 'world_cup' as const,
      confederation: 'FIFA' as const,
      year: 2026,
      calledUp: true,
      stageReached: '八强赛',
      championCountryCode: null,
      playerMatches: 0,
      playerGoals: 0,
      playerAssists: 0,
      teams: ['ESP', 'FRA'],
      matches: [
        {
          id: 'cmp_final_0',
          tournamentId: 'intl_wc_2026_cmp',
          stage: 'final' as const,
          roundName: '决赛',
          homeCountryCode: 'ESP',
          awayCountryCode: 'FRA',
          played: false,
        },
      ],
      currentStage: 'final' as const,
      activeFixtureId: 'cmp_final_0',
      playerEliminated: false,
      completed: false,
    });

    const pSusp = cloneGameState(s).player;
    pSusp.ovr = 99;
    pSusp.discipline = createInitialDisciplineState();
    pSusp.discipline.suspensionsByBucket.international = 1;
    const tSusp = makeQfTour();
    finishInternationalTournamentFast(tSusp, pSusp, new SeededRNG('INV-63-EXACT-BOOST'));

    const pUncalled = cloneGameState(s).player;
    pUncalled.ovr = 99;
    pUncalled.discipline = createInitialDisciplineState();
    const tUncalled = makeQfTour();
    tUncalled.calledUp = false;
    finishInternationalTournamentFast(tUncalled, pUncalled, new SeededRNG('INV-63-EXACT-BOOST'));

    expect(pSusp.discipline.suspensionsByBucket.international).toBe(0);
    expect(tSusp.playerMatches).toBe(0);
    expect(tSusp.playerGoals).toBe(0);
    expect(tSusp.playerAssists).toBe(0);
    // Identical scoreline proves playerBoost === 0 during suspended match!
    expect(tSusp.matches![0].homeScore).toBe(tUncalled.matches![0].homeScore);
    expect(tSusp.matches![0].awayScore).toBe(tUncalled.matches![0].awayScore);

    // Part B: Verify discipline accumulation updates international bucket in fast-sim across many trials
    let sawIntlYellowOrBan = false;
    for (let i = 0; i < 40; i++) {
      const pDisc = cloneGameState(s).player;
      pDisc.discipline = createInitialDisciplineState();
      const tDisc = makeQfTour();
      finishInternationalTournamentFast(tDisc, pDisc, new SeededRNG(`INV-63-DISC-${i}`));
      if (pDisc.discipline.yellowsByBucket.international > 0 || pDisc.discipline.totalYellowCards > 0) {
        sawIntlYellowOrBan = true;
        expect(pDisc.discipline.yellowsByBucket.league).toBe(0);
        expect(pDisc.discipline.yellowsByBucket.continental).toBe(0);
        break;
      }
    }
    expect(sawIntlYellowOrBan).toBe(true);
    expect(qfMatch.id).toBeTruthy();

    // Part C: Non-key-match fast path (stopOnKeyMatch = false) checks suspension cleanly
    const sLiveOff = makeFreshState('INV-63-LIVE-OFF');
    sLiveOff.player.nationality = 'ESP';
    sLiveOff.player.ovr = 92;
    sLiveOff.player.discipline = createInitialDisciplineState();
    sLiveOff.player.discipline.suspensionsByBucket.international = 1;
    sLiveOff.autoStop.stopOnKeyMatch = false;
    expect(isSuspendedForCompetition(sLiveOff.player, 'world_cup')).toBe(true);
    const tOff = makeQfTour();
    finishInternationalTournamentFast(tOff, sLiveOff.player, new SeededRNG('INV-63-OFF'));
    expect(sLiveOff.player.discipline.suspensionsByBucket.international).toBe(0);
    expect(tOff.playerMatches).toBe(0);
    expect(tOff.playerGoals).toBe(0);
  });

  it('64. trueSingleLegFinalOnly: WC QF/SF never trigger 88th-min final penalty or champion memories', () => {
    // Exhaustive roundName matrix
    expect(isTrueSingleLegFinal({ roundName: '决赛', competitionType: 'world_cup' })).toBe(true);
    expect(isTrueSingleLegFinal({ roundName: '世界杯决赛', competitionType: 'world_cup' })).toBe(true);
    expect(isTrueSingleLegFinal({ roundName: 'UEFA Champions League Final', competitionType: 'ucl' })).toBe(true);
    expect(isTrueSingleLegFinal({ roundName: '四分之一决赛', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '半决赛', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '1/4决赛', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '1/2决赛', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: 'QF', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: 'SF', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '八强赛', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: 'Quarter-final', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: 'Semi-final', competitionType: 'world_cup' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '决赛 首回合', competitionType: 'ucl' })).toBe(false);
    expect(isTrueSingleLegFinal({ roundName: '四分之一决赛 次回合', competitionType: 'ucl' })).toBe(false);

    const s = makeFreshState('INV-64-WC-ROUND');
    const club = s.world.clubs[s.player.clubId];
    const opp = Object.values(s.world.clubs).find((c) => c.id !== club.id)!;
    const mgr = getManagerForClub(s, club.id);
    s.player.medical.activeInjury = null;
    s.player.medical.condition = 100;
    s.player.contract.squadStatus = 'key_player';

    for (const roundName of ['八强赛', '四分之一决赛', '半决赛']) {
      const fx: MatchFixture = {
        id: `fx_wc_${roundName}`,
        season: 2025,
        week: 52,
        competitionId: 'wc_2026',
        competitionType: 'world_cup',
        competitionName: '2026 国际足联世界杯',
        roundName,
        matchContext: { scope: 'international', countryCode: s.player.nationality, tournamentId: 'wc_2026' },
        homeClubId: s.player.nationality,
        awayClubId: 'FRA',
        opponentName: '法国',
        isHome: true,
        isDerby: false,
        isKeyMatch: true,
        importance: 5,
        played: false,
      };
      const live = initLiveMatch({
        player: s.player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: fx,
        rng: new SeededRNG(`INV-64-${roundName}`),
        traitBonuses: TRAIT_BONUS_MAP,
        forceFinalPenalty: true,
      });
      // Force player to play 0..90 so 88' is strictly within [enteredAt, exitedAt]
      live.pendingPreMatchDilemma = null;
      live.enteredAt = 0;
      live.exitedAt = 90;
      live.selectionStatus = 'starter';
      live.homeScore = 1;
      live.awayScore = 0;
      live.momentsRemaining = [];
      let sawPenPrompt = false;
      for (let guard = 0; guard < 60 && !live.finished; guard++) {
        if (live.pendingMoment) {
          if (live.pendingMoment.id.startsWith('pen88_')) sawPenPrompt = true;
          chooseLiveMatchDecision(s, live.pendingMoment.choices[0].id);
          live.pendingMoment = null;
        }
        stepLiveMatch(live, {
          player: s.player,
          club,
          opponent: opp,
          manager: mgr,
          fixture: fx,
          rng: new SeededRNG(`INV-64-STEP-${roundName}-${guard}`),
          traitBonuses: TRAIT_BONUS_MAP,
          forceFinalPenalty: true,
        });
      }
      expect(sawPenPrompt, `${roundName} must NEVER trigger 88th-min final penalty`).toBe(false);
      expect(live.events.some((e) => e.text.includes('【决赛点球】'))).toBe(false);
      expect(live.memoryTagsTriggered?.some((m) => m.tag === 'final_winner')).toBe(false);
      expect(live.memoryTagsTriggered?.some((m) => m.tag === 'international_glory')).toBe(false);
    }

    // Genuine Final DOES trigger 88th-min final penalty & glory memory on win
    const finalFx: MatchFixture = {
      id: 'fx_wc_true_final',
      season: 2025,
      week: 52,
      competitionId: 'wc_2026',
      competitionType: 'world_cup',
      competitionName: '2026 国际足联世界杯',
      roundName: '决赛',
      matchContext: { scope: 'international', countryCode: s.player.nationality, tournamentId: 'wc_2026' },
      homeClubId: s.player.nationality,
      awayClubId: 'FRA',
      opponentName: '法国',
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    };
    const finalLive = initLiveMatch({
      player: s.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: finalFx,
      rng: new SeededRNG('INV-64-TRUE-FINAL'),
      traitBonuses: TRAIT_BONUS_MAP,
      forceFinalPenalty: true,
    });
    finalLive.pendingPreMatchDilemma = null;
    finalLive.enteredAt = 0;
    finalLive.exitedAt = 90;
    finalLive.selectionStatus = 'starter';
    finalLive.minute = 85;
    finalLive.homeScore = 2;
    finalLive.awayScore = 1;
    finalLive.momentsRemaining = [];
    let sawFinalPen = false;
    for (let guard = 0; guard < 15 && !finalLive.finished; guard++) {
      if (finalLive.pendingMoment) {
        if (finalLive.pendingMoment.id.startsWith('pen88_')) sawFinalPen = true;
        finalLive.pendingMoment = null;
      }
      finalLive.homeScore = 2;
      finalLive.awayScore = 1;
      stepLiveMatch(finalLive, {
        player: s.player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: finalFx,
        rng: new SeededRNG(`INV-64-FINAL-STEP-${guard}`),
        traitBonuses: TRAIT_BONUS_MAP,
        forceFinalPenalty: true,
      });
    }
    expect(sawFinalPen).toBe(true);
    expect(finalLive.winnerTeamId).toBe(finalFx.homeClubId);
    expect(finalLive.memoryTagsTriggered?.some((m) => m.tag === 'international_glory')).toBe(true);
  });

  it('65. uclFirstLegZeroExtraTime: 10,000 fast sims of UCL QF first leg produce 0 ET and 0 penalties', () => {
    const s = makeFreshState('INV-65-UCL-LEG1');
    const club = s.world.clubs[s.player.clubId];
    const opp = Object.values(s.world.clubs).find((c) => c.id !== club.id)!;
    const mgr = getManagerForClub(s, club.id);
    s.player.medical.activeInjury = null;
    s.player.medical.condition = 95;

    const leg1Fixture: MatchFixture = {
      id: 'fx_ucl_qf_leg1_10k',
      season: 2025,
      week: 40,
      competitionId: 'ucl',
      competitionType: 'ucl',
      competitionName: '欧洲冠军联赛',
      roundName: '四分之一决赛 首回合',
      tieLeg: 1,
      homeClubId: club.id,
      awayClubId: opp.id,
      opponentName: opp.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 4,
      played: false,
    };

    expect(isFirstLegFixture(leg1Fixture)).toBe(true);
    expect(isKnockoutFixture(leg1Fixture)).toBe(false);
    expect(allowsExtraTimeAtFullTime(leg1Fixture, 1, 1)).toBe(false);

    let draws = 0;
    let extraTimes = 0;
    let shootouts = 0;
    for (let i = 0; i < 10_000; i++) {
      const res = simulateFastMatch({
        player: s.player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: leg1Fixture,
        rng: new SeededRNG(`INV-65-${i}`),
        traitBonuses: TRAIT_BONUS_MAP,
        forcedMinutes: 90,
        forcedStarted: true,
      });
      if (res.homeGoals === res.awayGoals) draws += 1;
      if (res.extraTime) extraTimes += 1;
      if (res.penaltyShootout) shootouts += 1;
      expect(res.winnerTeamId).toBeUndefined();
    }
    expect(draws).toBeGreaterThan(1000);
    expect(extraTimes).toBe(0);
    expect(shootouts).toBe(0);
  });

  it('66. uclSecondLegAggregateOnlyExtraTime: ET/pens happen strictly on two-legged aggregate tie', () => {
    const s = makeFreshState('INV-66-UCL-LEG2');
    const club = s.world.clubs[s.player.clubId];
    const opp = Object.values(s.world.clubs).find((c) => c.id !== club.id)!;
    const mgr = getManagerForClub(s, club.id);

    // Leg 1: opp (home) 2 - 1 club (away)
    const leg1Score = {
      homeClubId: opp.id,
      awayClubId: club.id,
      homeGoals: 2,
      awayGoals: 1,
    };
    // Leg 2: club (home) vs opp (away)
    const leg2Fx: MatchFixture = {
      id: 'fx_ucl_qf_leg2',
      season: 2025,
      week: 41,
      competitionId: 'ucl',
      competitionType: 'ucl',
      competitionName: '欧洲冠军联赛',
      roundName: '四分之一决赛 次回合',
      tieLeg: 2,
      firstLegScore: leg1Score,
      homeClubId: club.id,
      awayClubId: opp.id,
      opponentName: opp.name,
      isHome: true,
      isDerby: false,
      isKeyMatch: true,
      importance: 4,
      played: false,
    };
    expect(isSecondLegFixture(leg2Fx)).toBe(true);

    // Single-leg 0-0 draw, aggregate is club 1 - 2 opp -> NO ET!
    expect(allowsExtraTimeAtFullTime(leg2Fx, 0, 0)).toBe(false);
    // Single-leg 1-0 win, aggregate is club 2 - 2 opp -> YES ET!
    expect(allowsExtraTimeAtFullTime(leg2Fx, 1, 0)).toBe(true);
    // Single-leg 2-0 win, aggregate is club 3 - 2 opp -> NO ET!
    expect(allowsExtraTimeAtFullTime(leg2Fx, 2, 0)).toBe(false);

    // Live match check A: leg 2 is 0-0 at 90' (agg 1-2) -> finishes at 90' with NO ET and opp advances
    const liveNoEt = initLiveMatch({
      player: s.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: leg2Fx,
      rng: new SeededRNG('INV-66-NO-ET'),
      traitBonuses: TRAIT_BONUS_MAP,
      firstLegScore: leg1Score,
    });
    liveNoEt.pendingPreMatchDilemma = null;
    liveNoEt.enteredAt = 0;
    liveNoEt.exitedAt = 90;
    liveNoEt.selectionStatus = 'starter';
    liveNoEt.minute = 89;
    liveNoEt.homeScore = 0;
    liveNoEt.awayScore = 0;
    liveNoEt.momentsRemaining = [];
    stepLiveMatch(liveNoEt, {
      player: s.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: leg2Fx,
      rng: new SeededRNG('INV-66-NO-ET-STEP'),
      traitBonuses: TRAIT_BONUS_MAP,
      firstLegScore: leg1Score,
    });
    expect(liveNoEt.extraTimePlayed).toBe(false);
    expect(liveNoEt.penaltyShootout).toBeNull();
    expect(liveNoEt.finished).toBe(true);
    expect(liveNoEt.winnerTeamId).toBe(opp.id);

    // Live match check B: leg 2 is 1-0 at 90' (agg 2-2) -> enters ET!
    const liveYesEt = initLiveMatch({
      player: s.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: leg2Fx,
      rng: new SeededRNG('INV-66-YES-ET'),
      traitBonuses: TRAIT_BONUS_MAP,
      firstLegScore: leg1Score,
    });
    liveYesEt.pendingPreMatchDilemma = null;
    liveYesEt.enteredAt = 0;
    liveYesEt.exitedAt = 90;
    liveYesEt.selectionStatus = 'starter';
    liveYesEt.minute = 89;
    liveYesEt.homeScore = 1;
    liveYesEt.awayScore = 0;
    liveYesEt.momentsRemaining = [];
    stepLiveMatch(liveYesEt, {
      player: s.player,
      club,
      opponent: opp,
      manager: mgr,
      fixture: leg2Fx,
      rng: new SeededRNG('INV-66-YES-ET-STEP'),
      traitBonuses: TRAIT_BONUS_MAP,
      firstLegScore: leg1Score,
    });
    expect(liveYesEt.extraTimePlayed).toBe(true);
    expect(liveYesEt.finished).toBe(false);
  });

  it('67. liveTimelineMonotonicAndSpaceGuard: all event minutes non-decreasing; AppShell Space skips repeat & interactive controls', () => {
    const s = makeFreshState('INV-67-TIMELINE');
    const club = s.world.clubs[s.player.clubId];
    const opp = Object.values(s.world.clubs).find((c) => c.id !== club.id)!;
    const mgr = getManagerForClub(s, club.id);
    s.player.medical.activeInjury = null;
    s.player.medical.condition = 100;

    // Deliberately stress-test unsorted / overlapping moments + tactical instruction + final penalty across 30 matches
    for (let i = 0; i < 30; i++) {
      const fx: MatchFixture = {
        id: `fx_mono_${i}`,
        season: 2025,
        week: 49,
        competitionId: 'ucl',
        competitionType: 'ucl',
        competitionName: '欧洲冠军联赛',
        roundName: '决赛',
        homeClubId: club.id,
        awayClubId: opp.id,
        opponentName: opp.name,
        isHome: true,
        isDerby: false,
        isKeyMatch: true,
        importance: 5,
        played: false,
      };
      const live = initLiveMatch({
        player: s.player,
        club,
        opponent: opp,
        manager: mgr,
        fixture: fx,
        rng: new SeededRNG(`INV-67-INIT-${i}`),
        traitBonuses: TRAIT_BONUS_MAP,
        forceFinalPenalty: true,
      });
      live.pendingPreMatchDilemma = null;
      live.enteredAt = 0;
      live.exitedAt = 90;
      live.selectionStatus = 'starter';
      // Deliberately unsorted moments overlapping instMinute (68-76) and 88' penalty
      live.momentsRemaining = [86, 71, 69, 25, 74];
      const stepRng = new SeededRNG(`INV-67-STEP-${i}`);
      for (let g = 0; g < 80 && !live.finished; g++) {
        if (live.pendingMoment) {
          live.pendingMoment = null;
        }
        stepLiveMatch(live, {
          player: s.player,
          club,
          opponent: opp,
          manager: mgr,
          fixture: fx,
          rng: stepRng,
          traitBonuses: TRAIT_BONUS_MAP,
          forceFinalPenalty: true,
        });
      }
      for (let k = 1; k < live.events.length; k++) {
        expect(
          live.events[k].minute,
          `Match ${i} event[${k}] minute (${live.events[k].minute}) regressed below event[${k - 1}] (${live.events[k - 1].minute})`,
        ).toBeGreaterThanOrEqual(live.events[k - 1].minute);
      }
    }

    // Verify AppShell global Space handler explicitly guards repeat & interactive elements
    const appShellSrc = readFileSync(
      resolve(process.cwd(), 'src/components/layout/AppShell.tsx'),
      'utf-8',
    );
    expect(appShellSrc).toContain('e.repeat');
    expect(appShellSrc).toContain("'BUTTON'");
    expect(appShellSrc).toContain("'A'");
    expect(appShellSrc).toContain('role="button"');
    expect(appShellSrc).toContain('role="switch"');
  });
});
