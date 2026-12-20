import { describe, expect, it } from 'vitest';
import { SeededRNG } from './prng';
import type {
  ClubData,
  ManagerEntity,
  MatchFixture,
  OpponentTacticalProfile,
  PlayerState,
  Position,
  TacticalInstructionChoice,
  TacticalStyle,
} from './types';
import { computeOvr, createInitialMedicalProfile } from './trainingAndMedical';
import {
  YELLOW_CARD_BAN_THRESHOLD,
  competitionTypeToDisciplineBucket,
  consumeSuspensionForMatch,
  createInitialDisciplineState,
  getPendingSuspensionSummary,
  isSuspendedForCompetition,
  recordMatchDiscipline,
  resetDisciplineForNewSeason,
} from './discipline';
import {
  MAX_CAREER_MEMORIES,
  recordCareerMemory,
  summarizeCareerMemories,
} from './careerMemories';
import {
  applyLiveMatchMedicalDecision,
  applyMomentOutcomeToLiveState,
  buildFinalPenaltyPrompt,
  buildMatchResultFromLiveState,
  computeTacticalCounterModifiers,
  decidePlayerSelection,
  dismissPlayerFromLiveMatch,
  getTacticalInstructionModifiers,
  inferOpponentTacticalProfile,
  initLiveMatch,
  resolveKeyMomentChoice,
  simulateFastMatch,
  simulatePenaltyShootout,
  stepLiveMatch,
} from './matchEngine';

// ============================================================================
// Shared Builders
// ============================================================================

function makeClub(overrides: Partial<ClubData> = {}): ClubData {
  return {
    id: 'club_home',
    name: '北伦敦红白',
    shortName: '红白',
    leagueId: 'epl',
    countryCode: 'ENG',
    reputation: 84,
    attack: 82,
    midfield: 81,
    defense: 80,
    youthFacility: 82,
    budgetTier: 4,
    primaryColor: '#ef0107',
    secondaryColor: '#ffffff',
    rivals: ['club_away'],
    stadiumName: '北伦敦球场',
    initialManagerId: 'mgr_home',
    ...overrides,
  };
}

function makeOpponent(overrides: Partial<ClubData> = {}): ClubData {
  return makeClub({
    id: 'club_away',
    name: '马德里白衣',
    shortName: '白衣',
    reputation: 86,
    attack: 82,
    midfield: 81,
    defense: 80,
    ...overrides,
  });
}

function makeManager(overrides: Partial<ManagerEntity> = {}): ManagerEntity {
  return {
    id: 'mgr_home',
    name: '米克尔',
    nationality: 'ESP',
    age: 42,
    reputation: 85,
    tacticalStyle: 'tiki_taka',
    preferredFormation: '4-3-3',
    youthTrust: 78,
    strictness: 70,
    currentClubId: 'club_home',
    trustInPlayer: 75,
    seasonsWorkedTogether: 1,
    relationshipTag: '信任',
    formerClubIds: [],
    workedWithPlayer: true,
    ...overrides,
  };
}

function makeFixture(overrides: Partial<MatchFixture> = {}): MatchFixture {
  return {
    id: 'fix_disc_1',
    season: 2025,
    week: 12,
    competitionId: 'epl',
    competitionType: 'league',
    competitionName: '英超联赛',
    roundName: '第12轮',
    homeClubId: 'club_home',
    awayClubId: 'club_away',
    opponentName: '马德里白衣',
    isHome: true,
    isDerby: false,
    isKeyMatch: false,
    importance: 3,
    played: false,
    ...overrides,
  };
}

function makePlayer(position: Position = 'ST', overrides: Partial<PlayerState> = {}): PlayerState {
  const attrs =
    position === 'GK'
      ? { pace: 78, shooting: 76, passing: 70, dribbling: 80, defending: 77, physical: 74 }
      : position === 'CB'
        ? { pace: 70, shooting: 48, passing: 68, dribbling: 60, defending: 83, physical: 82 }
        : { pace: 84, shooting: 82, passing: 75, dribbling: 80, defending: 45, physical: 78 };

  const player: PlayerState = {
    name: '林霄',
    nationality: 'CHN',
    position,
    roleId: 'role_default',
    shirtNumber: 9,
    age: 22,
    birthSeason: 2003,
    preferredFoot: 'right',
    weakFoot: 4,
    origin: 'elite_academy',
    attributes: { ...attrs },
    mental: {
      composure: 78,
      workRate: 80,
      determination: 84,
      ambition: 85,
      loyalty: 70,
      leadership: 72,
      professionalism: 80,
      temperament: 70,
    },
    hidden: {
      ca: 78,
      pa: 92,
      growthCurve: 'balanced',
      injuryProneness: 8,
      bigMatchTendency: 15,
      consistency: 14,
    },
    ovr: 78,
    morale: 76,
    reputation: 68,
    marketValue: 35_000_000,
    scoutReport: {
      accuracyLevel: '深度球探',
      matchesObserved: 30,
      perceivedPotentialTier: 4,
      perceivedPotentialLabel: '豪门主力',
      tierErrorOffset: 0,
      growthHint: '稳步上升',
      personalitySummary: '冷静果敢',
      scoutNotes: [],
      comparisonPlayer: '劳尔',
    },
    traits: [],
    imprints: [],
    medical: createInitialMedicalProfile(),
    clubId: 'club_home',
    contract: {
      clubId: 'club_home',
      years: 3,
      weeklyWageGross: 80_000,
      taxRate: 0.45,
      weeklyWageNet: 44_000,
      signingBonus: 500_000,
      agentFeePercent: 8,
      squadStatus: 'key_player',
      releaseClauseType: 'none',
      releaseClauseAmount: 0,
      goalBonus: 10_000,
      appearanceFee: 4_000,
      trophyBonus: 200_000,
      annualWageRisePercent: 5,
      imageRightsPercent: 40,
      extensionOption: 'none',
      startSeason: 2025,
      endSeason: 2027,
    },
    preSignedContract: null,
    finance: {
      balance: 1_000_000,
      careerEarningsNet: 2_000_000,
      lifestyleTier: 'comfortable',
      ratchetFloorWeeklyExpense: 4_000,
      weeklyExpense: 6_000,
      weeklySponsorshipIncome: 5_000,
      socialFollowers: 400_000,
      privateStaff: { physioLevel: 0, fitnessCoachLevel: 0, prTeamLevel: 0 },
      history: [],
    },
    lockerRoom: {
      tier: 'core_leader',
      dressingRoomSupport: 72,
      factions: {
        academy: { id: 'academy', name: '青训本土派', influence: 35, relation: 74 },
        foreign: { id: 'foreign', name: '外援派', influence: 35, relation: 70 },
        veterans: { id: 'veterans', name: '核心元老派', influence: 30, relation: 68 },
      },
      promiseTracker: {
        promisedStatus: 'key_player',
        actualStartRatio: 0.85,
        matchesEvaluated: 10,
        consecutiveWeeksBroken: 0,
        justifiedTransferUnlocked: false,
        transferRequested: false,
      },
      mediaReputation: 70,
      fanApproval: 76,
      mediaPersona: '大场面杀手',
      publicLoyaltyClubId: null,
    },
    agent: {
      id: 'ag_1',
      name: '门德',
      agencyName: '顶峰',
      tier: 4,
      network: 88,
      negotiation: 86,
      greed: 60,
      loyalty: 65,
      commissionPercent: 8,
      relationship: 75,
      bio: '顶级经纪人',
    },
    nationalTeamCaps: 18,
    nationalTeamGoals: 7,
    nationalTeamAssists: 4,
    nationalTeamCallUp: true,
    currentSeasonStats: {
      season: 2025,
      age: 22,
      clubId: 'club_home',
      clubName: '北伦敦红白',
      leagueId: 'epl',
      leagueName: '英超联赛',
      isLoan: false,
      appearances: 0,
      starts: 0,
      minutes: 0,
      goals: 0,
      assists: 0,
      xg: 0,
      xa: 0,
      avgRating: 0,
      manOfTheMatch: 0,
      yellowCards: 0,
      redCards: 0,
      cleanSheets: 0,
      trophies: [],
      leaguePosition: 2,
      endOvr: 78,
      nationalCaps: 0,
      nationalGoals: 0,
    },
    discipline: createInitialDisciplineState(),
    careerMemories: [],
    trainingFocus: 'shooting',
    trainingIntensity: 'standard',
    retired: false,
    ...overrides,
  };
  player.ovr = computeOvr(player.attributes, player.position);
  player.hidden.ca = player.ovr;
  return player;
}

// ============================================================================
// #48 & #50: Discipline Engine & Competition Isolation
// ============================================================================

describe('Discipline & Suspension Engine (#48, #50)', () => {
  it('maps competition types to isolated discipline buckets and null for friendlies', () => {
    expect(competitionTypeToDisciplineBucket('league')).toBe('league');
    expect(competitionTypeToDisciplineBucket('domestic_cup')).toBe('domestic_cup');
    expect(competitionTypeToDisciplineBucket('ucl')).toBe('continental');
    expect(competitionTypeToDisciplineBucket('uel')).toBe('continental');
    expect(competitionTypeToDisciplineBucket('uecl')).toBe('continental');
    expect(competitionTypeToDisciplineBucket('libertadores')).toBe('continental');
    expect(competitionTypeToDisciplineBucket('afc_cl')).toBe('continental');
    expect(competitionTypeToDisciplineBucket('world_cup')).toBe('international');
    expect(competitionTypeToDisciplineBucket('continental_cup')).toBe('international');
    expect(competitionTypeToDisciplineBucket('friendly')).toBeNull();
  });

  it('#48 triggers 1-match ban at yellow threshold, clears bucket yellows, and recovers after serving', () => {
    const p = makePlayer();
    expect(YELLOW_CARD_BAN_THRESHOLD).toEqual({
      league: 5,
      domestic_cup: 2,
      continental: 3,
      international: 2,
    });

    for (let i = 1; i <= 4; i++) {
      const res = recordMatchDiscipline(p, 'league', { yellowCards: 1, redCard: false });
      expect(res.suspendedAdded).toBe(0);
      expect(isSuspendedForCompetition(p, 'league')).toBe(false);
      expect(p.discipline!.yellowsByBucket.league).toBe(i);
    }

    const trigger = recordMatchDiscipline(p, 'league', { yellowCards: 1, redCard: false });
    expect(trigger.suspendedAdded).toBe(1);
    expect(trigger.reason).toContain('5');
    expect(p.discipline!.yellowsByBucket.league).toBe(0);
    expect(isSuspendedForCompetition(p, 'league')).toBe(true);
    expect(p.discipline!.totalYellowCards).toBe(5);

    expect(consumeSuspensionForMatch(p, 'league')).toBe(true);
    expect(isSuspendedForCompetition(p, 'league')).toBe(false);
    expect(consumeSuspensionForMatch(p, 'league')).toBe(false);
  });

  it('#48/#49 handles two-yellow dismissal (1 ban) and severe straight red (2 bans), preserving bans across new season', () => {
    const p = makePlayer();
    recordMatchDiscipline(p, 'league', { yellowCards: 1, redCard: false });
    const twoYellow = recordMatchDiscipline(p, 'league', { yellowCards: 2, redCard: true });
    expect(twoYellow.suspendedAdded).toBe(1);
    expect(twoYellow.reason).toContain('两黄变红');
    expect(p.discipline!.suspensionsByBucket.league).toBe(1);
    expect(p.discipline!.totalRedCards).toBe(1);
    // Single-yellow count stays 1 (two-yellow dismissal doesn't also increment bucket tally)
    expect(p.discipline!.yellowsByBucket.league).toBe(1);

    const severe = recordMatchDiscipline(p, 'ucl', { yellowCards: 0, redCard: true, severeRed: true });
    expect(severe.suspendedAdded).toBe(2);
    expect(p.discipline!.suspensionsByBucket.continental).toBe(2);
    expect(getPendingSuspensionSummary(p)).toHaveLength(2);

    // Season rollover clears yellows but KEEPS unserved red-card bans!
    p.discipline!.yellowsByBucket.domestic_cup = 1;
    resetDisciplineForNewSeason(p);
    expect(p.discipline!.yellowsByBucket.league).toBe(0);
    expect(p.discipline!.yellowsByBucket.domestic_cup).toBe(0);
    expect(p.discipline!.suspensionsByBucket.league).toBe(1);
    expect(p.discipline!.suspensionsByBucket.continental).toBe(2);
  });

  it('#50 isolates competitions so friendlies never accumulate cards or consume league bans', () => {
    const p = makePlayer();
    recordMatchDiscipline(p, 'league', { yellowCards: 0, redCard: true });
    expect(isSuspendedForCompetition(p, 'league')).toBe(true);
    expect(isSuspendedForCompetition(p, 'ucl')).toBe(false);
    expect(isSuspendedForCompetition(p, 'domestic_cup')).toBe(false);
    expect(isSuspendedForCompetition(p, 'world_cup')).toBe(false);
    expect(isSuspendedForCompetition(p, 'friendly')).toBe(false);

    // Friendly neither consumes league ban nor records cards
    expect(consumeSuspensionForMatch(p, 'friendly')).toBe(false);
    const fr = recordMatchDiscipline(p, 'friendly', { yellowCards: 2, redCard: true, severeRed: true });
    expect(fr.suspendedAdded).toBe(0);
    expect(fr.reason).toBeNull();
    expect(p.discipline!.totalRedCards).toBe(1);
    expect(p.discipline!.suspensionsByBucket.league).toBe(1);
    expect(isSuspendedForCompetition(p, 'league')).toBe(true);
  });
});

// ============================================================================
// #49 & #51: Red Card Minutes, Immediate Dismissal & Unbypassable Suspension
// ============================================================================

describe('Red Card Dismissal & Unbypassable Suspension (#49, #51)', () => {
  it('#49 fast-sim red card never increases a short substitute appearance duration', () => {
    const p = makePlayer('CB');
    p.mental.temperament = 15;
    p.traits.push({ id: 'card_magnet', stage: 3, xp: 250, acquiredSeason: 2025, source: 'test' });
    p.traits.push({ id: 'hot_headed', stage: 3, xp: 250, acquiredSeason: 2025, source: 'test' });

    let redsSeen = 0;
    for (let i = 0; i < 600; i++) {
      const res = simulateFastMatch({
        player: p,
        club: makeClub(),
        opponent: makeOpponent(),
        manager: makeManager(),
        fixture: makeFixture({ id: `red_sub_${i}` }),
        rng: new SeededRNG(`red_sub_seed_${i}`),
        forcedMinutes: 10,
        forcedStarted: false,
      });
      if (res.playerStats.redCard) {
        redsSeen += 1;
        expect(res.playerStats.minutes).toBeGreaterThanOrEqual(1);
        expect(res.playerStats.minutes).toBeLessThanOrEqual(10);
      }
    }
    expect(redsSeen).toBeGreaterThan(0);
  });

  it('#49 live match two-yellow dismissal immediately exits, clears momentsRemaining, logs memory, and caps minutes', () => {
    const p = makePlayer('CDM');
    const club = makeClub();
    const opp = makeOpponent();
    const mgr = makeManager();
    const fixture = makeFixture({ isKeyMatch: true, importance: 4 });
    const params = { player: p, club, opponent: opp, manager: mgr, fixture, rng: new SeededRNG('two_y_live') };

    const live = initLiveMatch(params);
    live.selectionStatus = 'starter';
    live.enteredAt = 0;
    live.exitedAt = 90;
    live.momentsRemaining = [52, 74, 85];
    live.minute = 38;

    // First yellow does not dismiss
    applyMomentOutcomeToLiveState(
      live,
      {
        scoreDeltaPlayerTeam: 0,
        scoreDeltaOpponentTeam: 0,
        ratingDelta: -0.2,
        trustDelta: -1,
        moraleDelta: -1,
        injuryExposure: 0,
        yellowCard: true,
      },
      p,
    );
    expect(live.dismissedAtMinute).toBeNull();
    expect(live.playerStats.redCard).toBe(false);
    expect(live.momentsRemaining).toHaveLength(3);

    // Second yellow at 41' -> immediate dismissal!
    live.minute = 41;
    applyMomentOutcomeToLiveState(
      live,
      {
        scoreDeltaPlayerTeam: 0,
        scoreDeltaOpponentTeam: 0,
        ratingDelta: -0.3,
        trustDelta: -2,
        moraleDelta: -3,
        injuryExposure: 0,
        yellowCard: true,
      },
      p,
    );
    expect(live.playerStats.redCard).toBe(true);
    expect(live.dismissedAtMinute).toBe(41);
    expect(live.exitedAt).toBe(41);
    expect(live.momentsRemaining).toEqual([]);
    expect(p.careerMemories!.some((m) => m.tag === 'red_card_heartbreak')).toBe(true);

    // Continue stepping to full time: NO sub-off message, minutes locked to 41!
    let guard = 0;
    while (!live.finished && guard < 60) {
      guard += 1;
      stepLiveMatch(live, params);
      expect(live.pendingMoment).toBeNull();
    }
    expect(live.finished).toBe(true);
    expect(live.playerStats.minutes).toBe(41);
    expect(live.events.some((e) => e.type === 'sub')).toBe(false);
  });

  it('#49 straight red dismissal works directly and enforces actualMinutes >= 1', () => {
    const p = makePlayer('CB');
    const fixture = makeFixture({ isKeyMatch: true, importance: 5 });
    const live = initLiveMatch({
      player: p,
      club: makeClub(),
      opponent: makeOpponent(),
      manager: makeManager(),
      fixture,
      rng: new SeededRNG('straight_red_1'),
    });
    live.enteredAt = 60;
    live.exitedAt = 90;
    live.momentsRemaining = [75, 86];
    dismissPlayerFromLiveMatch(live, p, 60, '暴力拉拽', false);
    expect(live.dismissedAtMinute).toBe(60);
    expect(live.momentsRemaining).toEqual([]);
    expect(live.playerStats.redCard).toBe(true);

    let guard = 0;
    while (!live.finished && guard < 40) {
      guard += 1;
      stepLiveMatch(live, {
        player: p,
        club: makeClub(),
        opponent: makeOpponent(),
        manager: makeManager(),
        fixture,
        rng: new SeededRNG(`sr_${guard}`),
      });
    }
    expect(live.playerStats.minutes).toBe(1);
  });

  it('#51 strictly blocks suspended players across selection, fast sim, injection, and live match', () => {
    const p = makePlayer('ST');
    recordMatchDiscipline(p, 'league', { yellowCards: 0, redCard: true });
    // Also give minor injury to confirm suspension skips medical dilemma!
    p.medical.activeInjury = {
      id: 'inj_1',
      bodyPart: 'hamstring',
      name: '腿筋轻度拉伤',
      severity: 'minor',
      weeksRemaining: 1,
      totalWeeks: 1,
      canPlayWithInjection: true,
      injectionRiskMultiplier: 2,
      sustainedWeek: 11,
      sustainedSeason: 2025,
    };

    const derby = makeFixture({ isDerby: true, isKeyMatch: true, importance: 5 });

    // Selection blocked
    const sel = decidePlayerSelection(p, makeManager(), makeClub(), derby, new SeededRNG('sel_sus'));
    expect(sel.status).toBe('suspended');
    expect(sel.expectedMinutes).toBe(0);

    // Fast sim blocked even with playedWithInjection & forcedMinutes!
    const fast = simulateFastMatch({
      player: p,
      club: makeClub(),
      opponent: makeOpponent(),
      manager: makeManager(),
      fixture: derby,
      rng: new SeededRNG('fast_sus'),
      playedWithInjection: true,
      forcedMinutes: 90,
      forcedStarted: true,
    });
    expect(fast.playerStats.minutes).toBe(0);
    expect(fast.playerStats.started).toBe(false);
    expect(fast.playerStats.playedWithInjection).toBe(false);

    // Live match skips pre-match medical dilemma & refuses injection override!
    const live = initLiveMatch({
      player: p,
      club: makeClub(),
      opponent: makeOpponent(),
      manager: makeManager(),
      fixture: derby,
      rng: new SeededRNG('live_sus'),
    });
    expect(live.selectionStatus).toBe('suspended');
    expect(live.pendingPreMatchDilemma).toBeNull();
    expect(live.enteredAt).toBeNull();
    expect(live.momentsRemaining).toEqual([]);

    applyLiveMatchMedicalDecision(live, 'inject', new SeededRNG('try_bypass'));
    expect(live.enteredAt).toBeNull();
    expect(live.playedWithInjection).toBe(false);
    expect(live.playerStats.minutes).toBe(0);
  });
});

// ============================================================================
// #52: 5,000 Paired Seeds Tactical Counter Matrix Verification
// ============================================================================

describe('Opponent Tactical Counter Matrix (#52)', () => {
  it('infers all 4 distinct opponent profiles from manager or club stats', () => {
    expect(inferOpponentTacticalProfile(makeOpponent(), makeManager({ tacticalStyle: 'gegenpress' }))).toBe('gegenpress');
    expect(inferOpponentTacticalProfile(makeOpponent(), makeManager({ tacticalStyle: 'catenaccio' }))).toBe('catenaccio');
    expect(inferOpponentTacticalProfile(makeOpponent(), makeManager({ tacticalStyle: 'tiki_taka' }))).toBe('high_line');
    expect(inferOpponentTacticalProfile(makeOpponent(), makeManager({ tacticalStyle: 'wing_play' }))).toBe('wing_play');

    expect(inferOpponentTacticalProfile(makeOpponent({ attack: 74, midfield: 76, defense: 86 }))).toBe('catenaccio');
    expect(inferOpponentTacticalProfile(makeOpponent({ attack: 88, midfield: 80, defense: 76 }))).toBe('high_line');
    expect(inferOpponentTacticalProfile(makeOpponent({ attack: 78, midfield: 86, defense: 78 }))).toBe('gegenpress');
    expect(inferOpponentTacticalProfile(makeOpponent({ attack: 86, midfield: 78, defense: 81 }))).toBe('wing_play');
  });

  it('verifies statistical direction & tradeoffs across 5,000 paired seeds for all 4 tactical profiles', () => {
    const N = 5000;
    const baseClub = makeClub({ attack: 80, midfield: 80, defense: 80 });
    const baseOpp = makeOpponent({ attack: 80, midfield: 80, defense: 80 });
    const player = makePlayer('ST');

    const measure = (
      oppProfile: OpponentTacticalProfile,
      style: TacticalStyle,
    ) => {
      let teamGoals = 0;
      let oppGoals = 0;
      let fatigue = 0;
      for (let i = 0; i < N; i++) {
        const res = simulateFastMatch({
          player,
          club: baseClub,
          opponent: baseOpp,
          manager: makeManager({ tacticalStyle: style }),
          fixture: makeFixture({ id: `tac_${i}`, opponentTacticalProfile: oppProfile }),
          rng: new SeededRNG(`paired_tactic_${i}`),
          forcedMinutes: 90,
          forcedStarted: true,
        });
        teamGoals += res.homeGoals;
        oppGoals += res.awayGoals;
        fatigue += res.playerStats.fatigueCost;
      }
      return {
        avgGF: teamGoals / N,
        avgGA: oppGoals / N,
        avgFatigue: fatigue / N,
      };
    };

    // 1. vs gegenpress: counter_attack beats catenaccio on GF & GA (high fatigue tradeoff)
    const ggCounter = measure('gegenpress', 'counter_attack');
    const ggLow = measure('gegenpress', 'catenaccio');
    expect(ggCounter.avgGF).toBeGreaterThan(ggLow.avgGF + 0.35);
    expect(ggCounter.avgGA).toBeLessThan(ggLow.avgGA - 0.15);
    expect(ggCounter.avgFatigue).toBeGreaterThan(17);

    // 2. vs catenaccio: wing_play breaks low block, counter_attack stalls
    const catWing = measure('catenaccio', 'wing_play');
    const catCounter = measure('catenaccio', 'counter_attack');
    expect(catWing.avgGF).toBeGreaterThan(catCounter.avgGF + 0.35);

    // 3. vs high_line: counter_attack feasts on space behind (+GF huge payoff), with slight open-game GA tradeoff
    const hlCounter = measure('high_line', 'counter_attack');
    const hlLow = measure('high_line', 'catenaccio');
    const hlBalanced = measure('high_line', 'balanced');
    expect(hlCounter.avgGF).toBeGreaterThan(hlLow.avgGF + 0.45);
    expect(hlCounter.avgGF).toBeGreaterThan(hlBalanced.avgGF + 0.2);
    expect(hlCounter.avgGA).toBeGreaterThan(hlLow.avgGA); // explicit tempo/tracking-back tradeoff vs passive low block

    // 4. vs wing_play: catenaccio shuts down crosses vs narrow tiki_taka
    const wpCompact = measure('wing_play', 'catenaccio');
    const wpTiki = measure('wing_play', 'tiki_taka');
    expect(wpCompact.avgGA).toBeLessThan(wpTiki.avgGA - 0.35);

    // Print measured 5,000-seed summary for verification logs
    console.log(
      '[5000 Paired Seeds Tactical Counter]',
      JSON.stringify({
        vsGegenpress: { counter: ggCounter, catenaccio: ggLow },
        vsCatenaccio: { wing: catWing, counter: catCounter },
        vsHighLine: { counter: hlCounter, catenaccio: hlLow },
        vsWingPlay: { catenaccio: wpCompact, tikiTaka: wpTiki },
      }),
    );

    // Verify modifier helper directly exposes explicit tradeoffs
    const mod = computeTacticalCounterModifiers('high_line', 'poacher', 'counter_attack');
    expect(mod.xgMult).toBeGreaterThan(1.1);
    expect(mod.successProbDelta).toBeGreaterThan(0);
    expect(mod.fatigueMult).toBeGreaterThan(1.0);
  }, 20_000);
});

// ============================================================================
// #53: Manager Mid-Match Tactical Instruction & Save/Load Determinism
// ============================================================================

describe('Mid-Match Tactical Instructions & Persistence (#53)', () => {
  it('presents instruction between 68-76, applies deterministic tradeoffs, and round-trips JSON identically', () => {
    const runWithInstruction = (choiceId: string) => {
      const p = makePlayer('CM');
      const club = makeClub();
      const opp = makeOpponent();
      const mgr = makeManager();
      const fixture = makeFixture({ id: 'inst_fix_101', isKeyMatch: true, importance: 4 });
      const rng = new SeededRNG('inst_seed_fixed');
      const params = { player: p, club, opponent: opp, manager: mgr, fixture, rng };

      let live = initLiveMatch(params);
      live.selectionStatus = 'starter';
      live.enteredAt = 0;
      live.exitedAt = 90;
      live.momentsRemaining = []; // isolate the tactical instruction prompt

      let instPromptMinute: number | null = null;
      let trustDeltaFromInst = 0;
      let guard = 0;
      while (!live.finished && guard < 80) {
        guard += 1;
        stepLiveMatch(live, params);
        if (live.pendingMoment && live.pendingMoment.id.startsWith('inst_')) {
          instPromptMinute = live.pendingMoment.minute;
          // Save/load round-trip mid-match right at the decision point!
          const savedRngState = rng.getState();
          live = JSON.parse(JSON.stringify(live));
          const restoredRng = new SeededRNG(savedRngState);
          const res = resolveKeyMomentChoice(live, choiceId, p, restoredRng);
          trustDeltaFromInst = res.trustDelta;
          // Continue with restored RNG
          while (!live.finished && guard < 120) {
            guard += 1;
            stepLiveMatch(live, { ...params, rng: restoredRng });
          }
          break;
        }
      }

      return {
        instPromptMinute,
        activeInstruction: live.activeInstruction,
        fatigueCost: live.playerStats.fatigueCost,
        trustDeltaFromInst,
        finished: live.finished,
      };
    };

    const defend = runWithInstruction('inst_obey_defend');
    const counter = runWithInstruction('inst_hold_counter');
    const press = runWithInstruction('inst_high_press');

    for (const r of [defend, counter, press]) {
      expect(r.finished).toBe(true);
      expect(r.instPromptMinute).toBeGreaterThanOrEqual(68);
      expect(r.instPromptMinute).toBeLessThanOrEqual(76);
    }

    expect(defend.activeInstruction).toBe('obey_defend' as TacticalInstructionChoice);
    expect(counter.activeInstruction).toBe('hold_counter' as TacticalInstructionChoice);
    expect(press.activeInstruction).toBe('high_press' as TacticalInstructionChoice);

    expect(press.fatigueCost).toBeGreaterThan(counter.fatigueCost);
    expect(counter.fatigueCost).toBeGreaterThan(defend.fatigueCost);
    expect(defend.trustDeltaFromInst).toBe(4);

    // Determinism check
    expect(runWithInstruction('inst_high_press')).toEqual(press);

    // Direct modifier ordering check
    expect(getTacticalInstructionModifiers('obey_defend').concedeMult).toBeLessThan(
      getTacticalInstructionModifiers('high_press').concedeMult,
    );
    expect(getTacticalInstructionModifiers('high_press').attackMult).toBeGreaterThan(
      getTacticalInstructionModifiers('obey_defend').attackMult,
    );
  });
});

// ============================================================================
// #43 & #44: 88' Final Penalty, Extra Time & Penalty Shootout
// ============================================================================

describe('Major Final 88m Penalty, Extra Time & Shootout (#43, #44)', () => {
  it('#43 triggers 88m final penalty: miss records memory & continues; redemption updates memories; captain delegation adds 0 personal goals', () => {
    const club = makeClub();
    const opp = makeOpponent();
    const mgr = makeManager();
    const finalFixture = makeFixture({
      id: 'wc_final_2026',
      competitionId: 'wc_2026',
      competitionType: 'world_cup',
      competitionName: '世界杯',
      roundName: '决赛',
      importance: 5,
      isKeyMatch: true,
      matchContext: { scope: 'international', countryCode: 'CHN', tournamentId: 'wc_2026' },
    });

    // 1. Force a deterministic miss using forced prob via prompt mutation
    const p = makePlayer('ST');
    const live = initLiveMatch({
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: finalFixture,
      rng: new SeededRNG('pen88_miss'),
      forceFinalPenalty: true,
    });
    live.enteredAt = 0;
    live.exitedAt = 90;
    live.momentsRemaining = [];
    live.minute = 84;
    stepLiveMatch(live, {
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: finalFixture,
      rng: new SeededRNG('pen88_step'),
      forceFinalPenalty: true,
    });
    expect(live.pendingMoment?.id).toBe('pen88_wc_final_2026');
    expect(live.minute).toBe(88);

    // Force miss
    live.pendingMoment!.choices.find((c) => c.id === 'pen_take_panenka')!.internalSuccessProb = 0;
    const missRes = resolveKeyMomentChoice(live, 'pen_take_panenka', p, new SeededRNG('miss_r'));
    expect(missRes.success).toBe(false);
    expect(live.playerStats.goals).toBe(0);
    expect(summarizeCareerMemories(p.careerMemories).hasUnredeemedPenaltyMiss).toBe(true);
    // Match legally continues!
    expect(live.finished).toBe(false);

    // 2. Subsequent final penalty redemption
    const laterFixture = { ...finalFixture, id: 'wc_final_2030', season: 2030 };
    const live2 = initLiveMatch({
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: laterFixture,
      rng: new SeededRNG('pen88_redeem'),
    });
    live2.minute = 88;
    live2.pendingMoment = buildFinalPenaltyPrompt(live2, {
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: laterFixture,
      rng: new SeededRNG('pen88_redeem'),
    });
    live2.pendingMoment.choices.find((c) => c.id === 'pen_take_low_left')!.internalSuccessProb = 1;
    const winRes = resolveKeyMomentChoice(live2, 'pen_take_low_left', p, new SeededRNG('win_r'));
    expect(winRes.success).toBe(true);
    expect(live2.homeScore).toBe(1);
    expect(live2.playerStats.goals).toBe(1);
    const sum = summarizeCareerMemories(p.careerMemories);
    expect(sum.hasUnredeemedPenaltyMiss).toBe(false);
    expect(p.careerMemories!.some((m) => m.tag === 'penalty_redemption')).toBe(true);
    expect(p.careerMemories!.some((m) => m.tag === 'final_winner')).toBe(true);

    // 3. Delegate to captain: team scores, personal goals stay 0!
    const live3 = initLiveMatch({
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: { ...finalFixture, id: 'wc_final_cap' },
      rng: new SeededRNG('pen88_cap'),
    });
    live3.minute = 88;
    live3.pendingMoment = buildFinalPenaltyPrompt(live3, {
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: { ...finalFixture, id: 'wc_final_cap' },
      rng: new SeededRNG('pen88_cap'),
    });
    live3.pendingMoment.choices.find((c) => c.id === 'pen_delegate_captain')!.internalSuccessProb = 1;
    resolveKeyMomentChoice(live3, 'pen_delegate_captain', p, new SeededRNG('cap_r'));
    expect(live3.homeScore).toBe(1);
    expect(live3.playerStats.goals).toBe(0);
  });

  it('#44 enters extra time (90->120) on knockout draw and resolves penalty shootout WITHOUT counting shootout goals as player goals', () => {
    const p = makePlayer('ST');
    const club = makeClub();
    const opp = makeOpponent();
    const mgr = makeManager();
    const koFixture = makeFixture({
      id: 'cup_final_et',
      competitionType: 'domestic_cup',
      competitionName: '足总杯',
      roundName: '决赛',
      importance: 5,
      isKeyMatch: true,
    });

    const live = initLiveMatch({
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: koFixture,
      rng: new SeededRNG('et_test_1'),
    });
    live.selectionStatus = 'starter';
    live.enteredAt = 0;
    live.exitedAt = 90;
    live.momentsRemaining = [];
    live.minute = 88;
    live.homeScore = 1;
    live.awayScore = 1;

    // Advance into extra time at 90'
    stepLiveMatch(live, {
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: koFixture,
      rng: new SeededRNG('et_to_90'),
    });
    expect(live.finished).toBe(false);
    expect(live.extraTimePlayed).toBe(true);
    expect(live.exitedAt).toBe(120);

    // Jump right before 120' keeping score tied so shootout triggers!
    live.minute = 118;
    live.momentsRemaining = [];
    live.homeScore = 1;
    live.awayScore = 1;
    const preGoals = live.playerStats.goals;
    stepLiveMatch(live, {
      player: p,
      club,
      opponent: opp,
      manager: mgr,
      fixture: koFixture,
      rng: new SeededRNG('et_to_120_shootout'),
    });

    expect(live.finished).toBe(true);
    expect(live.penaltyShootout).not.toBeNull();
    expect(live.penaltyShootout!.homePen).not.toBe(live.penaltyShootout!.awayPen);
    expect(live.playerStats.minutes).toBe(120);
    // Shootout goals MUST NEVER inflate player personal goals!
    expect(live.playerStats.goals).toBe(preGoals);

    const expectedWinner =
      live.penaltyShootout!.homePen > live.penaltyShootout!.awayPen
        ? koFixture.homeClubId
        : koFixture.awayClubId;
    expect(live.winnerTeamId).toBe(expectedWinner);

    const finalRes = buildMatchResultFromLiveState(live, p, new SeededRNG('ft_motm'));
    expect(finalRes.extraTime).toBe(true);
    expect(finalRes.penaltyShootout).toEqual(live.penaltyShootout);
    expect(finalRes.winnerTeamId).toBe(expectedWinner);

    // Standalone shootout helper always resolves a winner
    for (let i = 0; i < 50; i++) {
      const s = simulatePenaltyShootout(new SeededRNG(`sho_${i}`));
      expect(s.homePen).not.toBe(s.awayPen);
    }
  });
});

// ============================================================================
// #59: Persistent Career Memories Engine
// ============================================================================

describe('Career Memories Engine (#59)', () => {
  it('deduplicates, caps at 24 highest-impact memories, and summarizes accurately', () => {
    const p = makePlayer();

    // Insert 30 memories with mixed importance
    for (let i = 1; i <= 30; i++) {
      recordCareerMemory(p, {
        id: `mem_${i}`,
        fixtureId: `fix_${i}`,
        season: 2025 + Math.floor(i / 5),
        week: (i % 40) + 1,
        competitionId: 'epl',
        competitionName: '英超联赛',
        opponentId: 'opp_1',
        opponentName: '对手队',
        minute: 80,
        tag: i === 29 ? 'former_club_away' : 'loyalty_stand',
        scoreline: '2-1',
        headline: `记忆 ${i}`,
        importance: (i >= 20 ? 4 : 2) as 2 | 4,
        consequenceIds: [`c_${i}`],
      });
    }
    expect(p.careerMemories).toHaveLength(MAX_CAREER_MEMORIES);

    // Add landmark memories
    recordCareerMemory(p, {
      id: 'mem_miss',
      fixtureId: 'fix_miss',
      season: 2028,
      week: 50,
      competitionId: 'wc',
      competitionName: '世界杯',
      opponentId: 'fra',
      opponentName: '法国',
      minute: 88,
      tag: 'penalty_miss',
      scoreline: '1-1',
      headline: '决赛失点之夜',
      importance: 5,
      consequenceIds: [],
    });

    // Deduplicate same fixtureId + tag & merge consequenceIds
    recordCareerMemory(p, {
      id: 'mem_miss_dup',
      fixtureId: 'fix_miss',
      season: 2028,
      week: 50,
      competitionId: 'wc',
      competitionName: '世界杯',
      opponentId: 'fra',
      opponentName: '法国',
      minute: 88,
      tag: 'penalty_miss',
      scoreline: '1-1',
      headline: '决赛失点（更新）',
      importance: 5,
      consequenceIds: ['aftershock_1'],
    });
    expect(p.careerMemories!.filter((m) => m.fixtureId === 'fix_miss' && m.tag === 'penalty_miss')).toHaveLength(1);

    let sum = summarizeCareerMemories(p.careerMemories);
    expect(sum.topFiveMatches).toHaveLength(5);
    expect(sum.biggestRegret?.tag).toBe('penalty_miss');
    expect(sum.hasUnredeemedPenaltyMiss).toBe(true);
    expect(sum.hasFormerClubGrudge).toBe(true);

    // Add later final winner + penalty redemption
    recordCareerMemory(p, {
      id: 'mem_redeem',
      fixtureId: 'fix_wc2',
      season: 2032,
      week: 50,
      competitionId: 'wc',
      competitionName: '世界杯',
      opponentId: 'bra',
      opponentName: '巴西',
      minute: 88,
      tag: 'penalty_redemption',
      scoreline: '2-1',
      headline: '四年后救赎点球',
      importance: 5,
      consequenceIds: [],
    });
    recordCareerMemory(p, {
      id: 'mem_glory',
      fixtureId: 'fix_wc2',
      season: 2032,
      week: 50,
      competitionId: 'wc',
      competitionName: '世界杯',
      opponentId: 'bra',
      opponentName: '巴西',
      minute: 120,
      tag: 'final_winner',
      scoreline: '2-1',
      headline: '捧起大力神杯',
      importance: 5,
      consequenceIds: [],
    });

    sum = summarizeCareerMemories(p.careerMemories);
    expect(sum.greatestNight?.tag).toBe('final_winner');
    expect(sum.hasUnredeemedPenaltyMiss).toBe(false);
    expect(p.careerMemories).toHaveLength(MAX_CAREER_MEMORIES);
  });
});
