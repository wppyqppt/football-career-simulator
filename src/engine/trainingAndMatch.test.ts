import { describe, expect, it } from 'vitest';
import { SeededRNG } from './prng';
import type {
  ClubData,
  ManagerEntity,
  MatchFixture,
  PlayerMatchStats,
  PlayerState,
  Position,
} from './types';
import {
  applyMatchAndTrainingGrowth,
  applySeasonalAging,
  awardTraitXp,
  checkPreMatchMedicalDilemma,
  computeBaseAcwrInjuryRisk,
  computeOvr,
  createInitialMedicalProfile,
  evaluatePostMatchMedicalReview,
  getTraitStageMultiplier,
  processWeeklyTrainingAndLoad,
  recalculatePlayerOvrAndMarketValue,
  resolvePreMatchInjection,
} from './trainingAndMedical';
import {
  computeTacticalFit,
  decidePlayerSelection,
  finishLiveMatchImmediately,
  initLiveMatch,
  resolveKeyMomentChoice,
  simulateFastMatch,
  stepLiveMatch,
} from './matchEngine';

// ============================================================================
// Test Fixtures & Builders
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
    initialManagerId: 'mgr_1',
    ...overrides,
  };
}

function makeOpponent(overrides: Partial<ClubData> = {}): ClubData {
  return makeClub({
    id: 'club_away',
    name: '曼彻斯特天蓝',
    shortName: '天蓝',
    reputation: 88,
    attack: 85,
    midfield: 84,
    defense: 81,
    ...overrides,
  });
}

function makeManager(overrides: Partial<ManagerEntity> = {}): ManagerEntity {
  return {
    id: 'mgr_1',
    name: '阿尔特塔',
    nationality: 'ESP',
    age: 42,
    reputation: 85,
    tacticalStyle: 'tiki_taka',
    preferredFormation: '4-3-3',
    youthTrust: 78,
    strictness: 70,
    currentClubId: 'club_home',
    trustInPlayer: 72,
    seasonsWorkedTogether: 1,
    relationshipTag: '信任',
    formerClubIds: [],
    workedWithPlayer: true,
    ...overrides,
  };
}

function makeFixture(overrides: Partial<MatchFixture> = {}): MatchFixture {
  return {
    id: 'fix_1',
    season: 2025,
    week: 12,
    competitionType: 'league',
    competitionName: '英超联赛',
    roundName: '第12轮',
    homeClubId: 'club_home',
    awayClubId: 'club_away',
    opponentName: '曼彻斯特天蓝',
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
        ? { pace: 70, shooting: 45, passing: 68, dribbling: 58, defending: 82, physical: 83 }
        : position === 'CAM'
          ? { pace: 76, shooting: 74, passing: 84, dribbling: 85, defending: 48, physical: 64 }
          : { pace: 84, shooting: 81, passing: 71, dribbling: 79, defending: 42, physical: 77 };

  const player: PlayerState = {
    name: '林霄',
    nationality: 'CHN',
    position,
    roleId: 'role_default',
    shirtNumber: 9,
    age: 20,
    birthSeason: 2005,
    preferredFoot: 'right',
    weakFoot: 3,
    origin: 'elite_academy',
    attributes: { ...attrs },
    mental: {
      composure: 74,
      workRate: 78,
      determination: 82,
      ambition: 84,
      loyalty: 68,
      leadership: 65,
      professionalism: 78,
      temperament: 72,
    },
    hidden: {
      ca: 76,
      pa: 90,
      growthCurve: 'balanced',
      injuryProneness: 10,
      bigMatchTendency: 14,
      consistency: 13,
    },
    ovr: 76,
    morale: 75,
    reputation: 58,
    marketValue: 18_000_000,
    scoutReport: {
      accuracyLevel: '持续追踪',
      matchesObserved: 18,
      perceivedPotentialTier: 4,
      perceivedPotentialLabel: '豪门主力',
      tierErrorOffset: 0,
      growthHint: '稳步成长中',
      personalitySummary: '自律冷静',
      scoutNotes: [],
      comparisonPlayer: '范佩西',
    },
    traits: [
      {
        id: 'curled_finesse',
        stage: 1,
        xp: 0,
        acquiredSeason: 2025,
        source: '青训',
      },
    ],
    imprints: [],
    medical: createInitialMedicalProfile(),
    clubId: 'club_home',
    contract: {
      clubId: 'club_home',
      years: 3,
      weeklyWageGross: 45000,
      taxRate: 0.45,
      weeklyWageNet: 24750,
      signingBonus: 200000,
      agentFeePercent: 8,
      squadStatus: 'first_team',
      releaseClauseType: 'none',
      releaseClauseAmount: 0,
      goalBonus: 5000,
      appearanceFee: 2000,
      trophyBonus: 100000,
      annualWageRisePercent: 5,
      imageRightsPercent: 40,
      extensionOption: 'none',
      startSeason: 2025,
      endSeason: 2028,
    },
    preSignedContract: null,
    finance: {
      balance: 400000,
      careerEarningsNet: 900000,
      lifestyleTier: 'comfortable',
      ratchetFloorWeeklyExpense: 4000,
      weeklyExpense: 5500,
      weeklySponsorshipIncome: 2500,
      socialFollowers: 180000,
      privateStaff: { physioLevel: 0, fitnessCoachLevel: 0, prTeamLevel: 0 },
      history: [],
    },
    lockerRoom: {
      tier: 'regular',
      dressingRoomSupport: 62,
      factions: {
        academy: { id: 'academy', name: '青训本土派', influence: 35, relation: 68 },
        foreign: { id: 'foreign', name: '外援派', influence: 35, relation: 58 },
        veterans: { id: 'veterans', name: '核心元老派', influence: 30, relation: 54 },
      },
      promiseTracker: {
        promisedStatus: 'first_team',
        actualStartRatio: 0.72,
        matchesEvaluated: 10,
        consecutiveWeeksBroken: 0,
        justifiedTransferUnlocked: false,
        transferRequested: false,
      },
      mediaReputation: 64,
      fanApproval: 70,
      mediaPersona: '谦逊新星',
      publicLoyaltyClubId: null,
    },
    agent: {
      id: 'ag_1',
      name: '拉伊奥',
      agencyName: '顶峰体育',
      tier: 3,
      network: 80,
      negotiation: 82,
      greed: 65,
      loyalty: 60,
      commissionPercent: 8,
      relationship: 70,
      bio: '经验丰富的金牌经纪人',
    },
    nationalTeamCaps: 3,
    nationalTeamGoals: 1,
    nationalTeamAssists: 1,
    nationalTeamCallUp: true,
    currentSeasonStats: {
      season: 2025,
      age: 20,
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
      leaguePosition: 3,
      endOvr: 76,
      nationalCaps: 0,
      nationalGoals: 0,
    },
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
// Tests: Training, ACWR & Medical
// ============================================================================

describe('Training & Medical Engine', () => {
  it('initializes all 10 body parts with clean history', () => {
    const med = createInitialMedicalProfile();
    expect(Object.keys(med.bodyPartHistory)).toHaveLength(10);
    expect(med.bodyPartHistory.hamstring.count).toBe(0);
    expect(med.bodyPartHistory.knee_acl.chronicRisk).toBe(0);
    expect(med.acwr).toBe(1.0);
    expect(med.activeInjury).toBeNull();
  });

  it('ACWR > 1.55 produces nonlinearly higher injury rate than sweet spot (0.8-1.3)', () => {
    const safeRisk = computeBaseAcwrInjuryRisk(1.1);
    const cautionRisk = computeBaseAcwrInjuryRisk(1.45);
    const dangerRisk = computeBaseAcwrInjuryRisk(1.95);

    expect(cautionRisk).toBeGreaterThan(safeRisk * 3);
    expect(dangerRisk).toBeGreaterThan(cautionRisk * 3);

    // Monte Carlo check over 600 trials
    const trials = 600;
    let safeInjuries = 0;
    let dangerInjuries = 0;

    for (let i = 0; i < trials; i++) {
      const safeP = makePlayer('ST', { trainingIntensity: 'standard' });
      safeP.medical.chronicLoad28d = 45;
      safeP.medical.condition = 88;
      const rSafe = processWeeklyTrainingAndLoad(safeP, 16, 75, new SeededRNG(`safe_${i}`));
      if (rSafe.newInjury) safeInjuries += 1;

      const dangerP = makePlayer('ST', { trainingIntensity: 'extreme' });
      dangerP.medical.chronicLoad28d = 40;
      dangerP.medical.condition = 55;
      const rDanger = processWeeklyTrainingAndLoad(dangerP, 55, 75, new SeededRNG(`danger_${i}`));
      if (rDanger.newInjury) dangerInjuries += 1;
    }

    expect(dangerInjuries).toBeGreaterThan(safeInjuries * 4);
    expect(dangerInjuries).toBeGreaterThan(50);
  });

  it('private physio reduces injury rate over large sample', () => {
    const trials = 500;
    let noPhysio = 0;
    let maxPhysio = 0;
    for (let i = 0; i < trials; i++) {
      const p0 = makePlayer('ST', { trainingIntensity: 'extreme' });
      p0.medical.chronicLoad28d = 40;
      p0.medical.condition = 55;
      if (processWeeklyTrainingAndLoad(p0, 50, 60, new SeededRNG(`ph_${i}`)).newInjury) noPhysio++;

      const p3 = makePlayer('ST', { trainingIntensity: 'extreme' });
      p3.medical.chronicLoad28d = 40;
      p3.medical.condition = 55;
      p3.finance.privateStaff.physioLevel = 3;
      if (processWeeklyTrainingAndLoad(p3, 50, 60, new SeededRNG(`ph_${i}`)).newInjury) maxPhysio++;
    }
    expect(maxPhysio).toBeLessThan(noPhysio);
  });

  it('repeated injuries on same body part spike chronicRisk and trigger negative trait at >=3', () => {
    const p = makePlayer('LW', { trainingIntensity: 'extreme' });
    p.hidden.injuryProneness = 20;
    p.medical.condition = 42;
    p.medical.chronicLoad28d = 35;

    // Heavily weight hamstring via existing risk
    p.medical.bodyPartHistory.hamstring.count = 2;
    p.medical.bodyPartHistory.hamstring.chronicRisk = 0.5;

    let gotThirdInjury = false;
    for (let i = 0; i < 400; i++) {
      p.medical.activeInjury = null;
      p.medical.condition = 42;
      p.medical.chronicLoad28d = 35;
      const res = processWeeklyTrainingAndLoad(p, 60, 50, new SeededRNG(`ham_${i}`));
      if (res.newInjury && res.newInjury.bodyPart === 'hamstring') {
        gotThirdInjury = true;
        expect(p.medical.bodyPartHistory.hamstring.count).toBeGreaterThanOrEqual(3);
        expect(p.medical.bodyPartHistory.hamstring.chronicRisk).toBeGreaterThan(0.5);
        expect(p.traits.some((t) => t.id === 'fragile_hamstring')).toBe(true);
        break;
      }
    }
    expect(gotThirdInjury).toBe(true);
  });

  it('ACL injury inflicts permanent pace and physical penalty (2-5 points)', () => {
    const p = makePlayer('LW', { trainingIntensity: 'extreme' });
    p.hidden.injuryProneness = 20;
    p.medical.bodyPartHistory.knee_acl.chronicRisk = 1.0;
    p.medical.bodyPartHistory.knee_acl.count = 1;

    const paceBefore = p.attributes.pace;
    const physBefore = p.attributes.physical;
    let aclFound = false;

    for (let i = 0; i < 800; i++) {
      p.medical.activeInjury = null;
      p.medical.condition = 40;
      p.medical.chronicLoad28d = 30;
      p.attributes.pace = paceBefore;
      p.attributes.physical = physBefore;
      p.medical.bodyPartHistory.knee_acl.permanentPenalty = {};
      const res = processWeeklyTrainingAndLoad(p, 65, 50, new SeededRNG(`acl_${i}`));
      if (res.newInjury && res.newInjury.bodyPart === 'knee_acl' && res.newInjury.severity === 'catastrophic') {
        aclFound = true;
        const paceDrop = paceBefore - p.attributes.pace;
        const physDrop = physBefore - p.attributes.physical;
        expect(paceDrop).toBeGreaterThanOrEqual(2);
        expect(paceDrop).toBeLessThanOrEqual(5);
        expect(physDrop).toBeGreaterThanOrEqual(2);
        expect(physDrop).toBeLessThanOrEqual(5);
        expect(res.permanentLossNote).toBeTruthy();
        break;
      }
    }
    expect(aclFound).toBe(true);
  });

  it('triggers pre-match medical dilemma for minor injury in derby and resolves injection risk', () => {
    const p = makePlayer('ST');
    p.medical.activeInjury = {
      id: 'inj_test',
      bodyPart: 'hamstring',
      name: '腿筋轻度拉伤',
      severity: 'minor',
      weeksRemaining: 1,
      totalWeeks: 2,
      canPlayWithInjection: true,
      injectionRiskMultiplier: 2.2,
      sustainedWeek: 11,
      sustainedSeason: 2025,
    };
    const derby = makeFixture({ isDerby: true, isKeyMatch: true, importance: 5 });
    const dilemma = checkPreMatchMedicalDilemma(p, derby);
    expect(dilemma).not.toBeNull();
    expect(dilemma!.options).toHaveLength(3);
    // Qualitative labels only (no '%')
    for (const opt of dilemma!.options) {
      expect(opt.oddsLabel).not.toContain('%');
    }

    const res = resolvePreMatchInjection(p, 'inject', new SeededRNG('inject_seed'));
    expect(res.canStart).toBe(true);
    expect(res.moraleDelta).toBeGreaterThan(0);
    expect(p.medical.injectionsTaken).toBe(1);
    // Wave 6A: pre-match injection defers injury aggravation & chronic scar to post-match review
    expect(res.aggravatedInjury).toBeNull();
    expect(res.chronicRiskAdded).toBe(0);
    expect(res.riskProbability).toBeGreaterThan(0);

    // Post-match medical review evaluates actual aggravation / chronic scar based on minutes & exposure
    const review = evaluatePostMatchMedicalReview(
      p,
      {
        playedWithInjection: true,
        decision: 'inject',
        targetBodyPart: res.targetBodyPart,
        baseRiskProb: res.riskProbability,
        minutesPlayed: 90,
        injuryExposureAccumulated: 0.5,
      },
      new SeededRNG('inject_post_review_seed'),
      2025,
      11,
    );
    expect(review.reviewRiskProb).toBeGreaterThan(0);
    expect(review.chronicRiskAdded).toBeGreaterThan(0);
    expect(review.note).toBeTruthy();
  });

  it('enforces playing time sovereignty: age >=22 with 0 minutes does not grow positively', () => {
    const benchPlayer = makePlayer('CM', { age: 23 });
    benchPlayer.hidden.pa = 92;
    const ovrBefore = benchPlayer.ovr;
    let totalGrowth = 0;

    for (let i = 0; i < 30; i++) {
      const r = applyMatchAndTrainingGrowth(benchPlayer, null, 85, new SeededRNG(`bench_${i}`));
      totalGrowth += r.totalDelta;
    }
    expect(totalGrowth).toBeLessThanOrEqual(0);
    expect(benchPlayer.ovr).toBeLessThanOrEqual(ovrBefore);

    // Compare against starter of same profile
    const starter = makePlayer('CM', { age: 23 });
    starter.hidden.pa = 92;
    const goodMatch: PlayerMatchStats = {
      minutes: 90,
      started: true,
      rating: 7.8,
      goals: 0,
      assists: 1,
      xg: 0.2,
      xa: 0.4,
      keyPasses: 3,
      dribbles: 2,
      tackles: 2,
      saves: 0,
      yellowCards: 0,
      redCard: false,
      fatigueCost: 16,
      playedWithInjection: false,
    };
    let starterGrowth = 0;
    for (let i = 0; i < 30; i++) {
      const r = applyMatchAndTrainingGrowth(starter, goodMatch, 85, new SeededRNG(`start_${i}`));
      starterGrowth += r.totalDelta;
    }
    expect(starterGrowth).toBeGreaterThan(2.0);
    expect(starter.ovr).toBeGreaterThan(ovrBefore);
  });

  it('models position-differentiated aging: winger pace plunges while GK stays steady past 34', () => {
    const winger = makePlayer('LW', { age: 29 });
    winger.attributes = { pace: 90, shooting: 82, passing: 78, dribbling: 88, defending: 40, physical: 76 };
    winger.ovr = computeOvr(winger.attributes, 'LW');

    const gk = makePlayer('GK', { age: 29 });
    gk.attributes = { pace: 86, shooting: 85, passing: 74, dribbling: 87, defending: 86, physical: 80 };
    gk.ovr = computeOvr(gk.attributes, 'GK');

    const wingerStartPace = winger.attributes.pace;
    const gkStartOvr = gk.ovr;

    for (let i = 0; i < 5; i++) {
      applySeasonalAging(winger, new SeededRNG(`w_${i}`));
      applySeasonalAging(gk, new SeededRNG(`g_${i}`));
    }

    // At age 34, winger has lost substantial pace; GK still near peak
    expect(winger.age).toBe(34);
    expect(gk.age).toBe(34);
    expect(wingerStartPace - winger.attributes.pace).toBeGreaterThan(9);
    expect(gkStartOvr - gk.ovr).toBeLessThanOrEqual(2);
    expect(gk.ovr).toBeGreaterThan(winger.ovr);
  });

  it('evolves traits across 3 stages: 1.0x -> 1.5x -> 2.2x', () => {
    const p = makePlayer('ST');
    expect(p.traits[0].stage).toBe(1);
    expect(getTraitStageMultiplier(1)).toBe(1.0);

    const e1 = awardTraitXp(p, 'curled_finesse', 110);
    expect(e1.evolved).toBe(true);
    expect(e1.oldStage).toBe(1);
    expect(e1.newStage).toBe(2);
    expect(e1.multiplier).toBe(1.5);

    const e2 = awardTraitXp(p, 'curled_finesse', 150);
    expect(e2.evolved).toBe(true);
    expect(e2.oldStage).toBe(2);
    expect(e2.newStage).toBe(3);
    expect(e2.multiplier).toBe(2.2);
    expect(e2.xp).toBe(250);
    expect(e2.notification).toContain('化境');
  });

  it('recalculates realistic market value without NaN', () => {
    const youngStar = makePlayer('ST', { age: 21 });
    youngStar.attributes = { pace: 88, shooting: 86, passing: 76, dribbling: 85, defending: 42, physical: 80 };
    recalculatePlayerOvrAndMarketValue(youngStar, 90);
    expect(Number.isFinite(youngStar.marketValue)).toBe(true);
    expect(youngStar.marketValue).toBeGreaterThan(20_000_000);
  });
});

// ============================================================================
// Tests: Match Engine
// ============================================================================

describe('Dual-Track Match Engine', () => {
  it('computes tactical fit and player selection realistically', () => {
    const fitPerfect = computeTacticalFit(['tiki_taka'], 'tiki_taka', 'CAM');
    const fitClash = computeTacticalFit(['tiki_taka'], 'catenaccio', 'CAM');
    expect(fitPerfect).toBeGreaterThan(fitClash + 25);

    const injured = makePlayer('ST');
    injured.medical.activeInjury = {
      id: 'i1',
      bodyPart: 'ankle',
      name: '脚踝扭伤',
      severity: 'minor',
      weeksRemaining: 1,
      totalWeeks: 1,
      canPlayWithInjection: true,
      injectionRiskMultiplier: 2,
      sustainedWeek: 1,
      sustainedSeason: 2025,
    };
    const sel = decidePlayerSelection(injured, makeManager(), makeClub(), makeFixture(), new SeededRNG('sel1'));
    expect(sel.status).toBe('injured_out');
    expect(sel.expectedMinutes).toBe(0);
  });

  it('generates realistic, NaN-free position-specific stats across ST, CAM, CB, GK', () => {
    const club = makeClub();
    const opp = makeOpponent();
    const mgr = makeManager();
    const positions: Position[] = ['ST', 'CAM', 'CB', 'GK'];

    const aggregates: Record<string, { goals: number; assists: number; tackles: number; saves: number; keyPasses: number }> = {};

    for (const pos of positions) {
      aggregates[pos] = { goals: 0, assists: 0, tackles: 0, saves: 0, keyPasses: 0 };
      const player = makePlayer(pos);
      for (let i = 0; i < 60; i++) {
        const res = simulateFastMatch({
          player,
          club,
          opponent: opp,
          manager: mgr,
          fixture: makeFixture({ id: `f_${pos}_${i}`, isHome: i % 2 === 0 }),
          rng: new SeededRNG(`fast_${pos}_${i}`),
          forcedMinutes: 90,
          forcedStarted: true,
        });
        const s = res.playerStats;
        expect(Number.isNaN(res.homeGoals)).toBe(false);
        expect(Number.isNaN(res.awayGoals)).toBe(false);
        expect(Number.isNaN(s.rating)).toBe(false);
        expect(Number.isNaN(s.xg)).toBe(false);
        expect(Number.isNaN(s.xa)).toBe(false);
        expect(s.rating).toBeGreaterThanOrEqual(4.5);
        expect(s.rating).toBeLessThanOrEqual(10.0);

        const teamGoals = i % 2 === 0 ? res.homeGoals : res.awayGoals;
        expect(s.goals).toBeLessThanOrEqual(teamGoals);
        expect(s.goals + s.assists).toBeLessThanOrEqual(teamGoals);

        aggregates[pos].goals += s.goals;
        aggregates[pos].assists += s.assists;
        aggregates[pos].tackles += s.tackles;
        aggregates[pos].saves += s.saves;
        aggregates[pos].keyPasses += s.keyPasses;
      }
    }

    // Position realism sanity checks
    expect(aggregates.ST.goals).toBeGreaterThan(aggregates.CB.goals);
    expect(aggregates.CB.tackles).toBeGreaterThan(aggregates.ST.tackles * 2);
    expect(aggregates.CAM.keyPasses).toBeGreaterThan(aggregates.GK.keyPasses * 3);
    expect(aggregates.GK.goals).toBe(0);
    expect(aggregates.GK.saves).toBeGreaterThan(80);
  });

  it('runs complete live match flow with key moments and qualitative odds only', () => {
    const player = makePlayer('ST');
    const club = makeClub();
    const opp = makeOpponent();
    const mgr = makeManager();
    const fixture = makeFixture({ isDerby: true, isKeyMatch: true, importance: 5 });
    const params = { player, club, opponent: opp, manager: mgr, fixture, rng: new SeededRNG('live_001') };

    const live = initLiveMatch(params);
    expect(live.minute).toBe(0);
    expect(live.finished).toBe(false);
    expect(live.momentsRemaining.length).toBeGreaterThanOrEqual(3);

    let decisionsTaken = 0;
    let guard = 0;
    while (!live.finished && guard < 120) {
      guard += 1;
      stepLiveMatch(live, params);
      if (live.pendingMoment) {
        expect(live.pendingMoment.choices.length).toBeGreaterThanOrEqual(3);
        for (const ch of live.pendingMoment.choices) {
          expect(['十拿九稳', '颇有把握', '五五开', '冒险一搏', '孤注一掷']).toContain(ch.oddsLabel);
          expect(ch.label).not.toContain('%');
          expect(ch.description).not.toContain('%');
        }
        const chosen = live.pendingMoment.choices[0];
        const resolution = resolveKeyMomentChoice(live, chosen.id, player, params.rng);
        expect(typeof resolution.success).toBe('boolean');
        expect(live.pendingMoment).toBeNull();
        decisionsTaken += 1;
      }
    }

    expect(live.finished).toBe(true);
    expect(decisionsTaken).toBeGreaterThanOrEqual(2);
    expect(live.decisionOutcomes.length).toBe(decisionsTaken);
    expect(live.playerStats.rating).toBeGreaterThanOrEqual(4.5);
    expect(live.playerStats.rating).toBeLessThanOrEqual(10.0);
  });

  it('supports finishLiveMatchImmediately cleanly', () => {
    const player = makePlayer('CAM');
    const params = {
      player,
      club: makeClub(),
      opponent: makeOpponent(),
      manager: makeManager(),
      fixture: makeFixture({ isKeyMatch: true, importance: 4 }),
      rng: new SeededRNG('skip_seed'),
    };
    const live = initLiveMatch(params);
    const result = finishLiveMatchImmediately(live, params);
    expect(live.finished).toBe(true);
    expect(result.summaryLine.length).toBeGreaterThan(5);
    expect(Number.isNaN(result.playerStats.rating)).toBe(false);
  });

  it('is 100% deterministic with identical seeds', () => {
    const runOnce = () => {
      const p = makePlayer('LW');
      const r = simulateFastMatch({
        player: p,
        club: makeClub(),
        opponent: makeOpponent(),
        manager: makeManager(),
        fixture: makeFixture({ isDerby: true, isKeyMatch: true, importance: 5 }),
        rng: new SeededRNG('repro_seed_42'),
      });
      const liveParams = {
        player: makePlayer('LW'),
        club: makeClub(),
        opponent: makeOpponent(),
        manager: makeManager(),
        fixture: makeFixture({ isDerby: true, isKeyMatch: true, importance: 5 }),
        rng: new SeededRNG('repro_live_42'),
      };
      const live = initLiveMatch(liveParams);
      const liveResult = finishLiveMatchImmediately(live, liveParams);
      return { fast: r, live: liveResult };
    };

    expect(runOnce()).toEqual(runOnce());
  });
});
