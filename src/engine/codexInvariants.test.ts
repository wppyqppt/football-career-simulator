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
} from './gameController';
import {
  buildMatchResultFromLiveState,
  initLiveMatch,
  planDecisionMinutesForWindow,
  simulateFastMatch,
  stepLiveMatch,
} from './matchEngine';
import {
  computeNetWage,
  evaluateLoanBuyoutDecision,
  validateNegotiationAction,
} from './contractAndTransfer';
import {
  createUniqueAutoManagerId,
  simulateManagerCarousel,
} from './relationshipsAndLockerRoom';
import { SeededRNG } from './prng';
import {
  getContinentalCompetitionForClub,
  getDomesticCupStateForClub,
  initializeWorldSeason,
  processSeasonEndWorld,
  simulateWorldWeek,
  sortStandings,
} from './worldSim';
import type {
  GameState,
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
