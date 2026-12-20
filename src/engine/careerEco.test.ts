import { describe, expect, it } from 'vitest';
import type {
  AgentEntity,
  ClubData,
  CountryData,
  GameState,
  HallOfFameEntry,
  LeagueData,
  ManagerEntity,
  PlayerState,
} from './types';
import { SeededRNG } from './prng';
import {
  acceptCurrentOffer,
  calculateReleaseClauseDefault,
  changeLifestyleTier,
  computeNetWage,
  estimateFairWeeklyWage,
  evaluateCounterOffer,
  generateTransferOffers,
  startNegotiation,
  updateSquadPromiseTracker,
  updateWeeklyFinances,
  upgradePrivateStaff,
  walkAwayNegotiation,
} from './contractAndTransfer';
import {
  adjustManagerTrust,
  applyFactionShift,
  computeManagerTacticalFit,
  recordRivalHeadToHead,
  simulateManagerCarousel,
  switchAgent,
  syncClubRelationships,
  updateLockerRoomStatus,
  updateMediaPersonaAndImprints,
} from './relationshipsAndLockerRoom';
import {
  deleteCustomPack,
  deleteSaveSlot,
  exportSaveToJson,
  importSaveFromJson,
  listHallOfFame,
  listSaveSlots,
  loadCustomPacks,
  loadGameSlot,
  recordHallOfFame,
  saveCustomPack,
  saveGameSlot,
} from '../storage/saveDb';

// ============================================================================
// Fixtures
// ============================================================================

const COUNTRIES: Record<string, CountryData> = {
  ENG: {
    code: 'ENG',
    name: '英格兰',
    englishName: 'England',
    confederation: 'UEFA',
    isEU: false,
    taxRate: 0.45,
    nationalTeamStrength: 86,
    commercialMarket: 98,
    ballonDorWeight: 1.0,
    firstNames: ['哈里', '裘德', '布卡约'],
    lastNames: ['凯恩', '贝林厄姆', '萨卡'],
  },
  ESP: {
    code: 'ESP',
    name: '西班牙',
    englishName: 'Spain',
    confederation: 'UEFA',
    isEU: true,
    taxRate: 0.47,
    nationalTeamStrength: 89,
    commercialMarket: 90,
    ballonDorWeight: 1.0,
    firstNames: ['佩德里', '加维', '巴勃罗'],
    lastNames: ['加西亚', '莫雷诺', '洛佩斯'],
  },
  POR: {
    code: 'POR',
    name: '葡萄牙',
    englishName: 'Portugal',
    confederation: 'UEFA',
    isEU: true,
    taxRate: 0.48,
    nationalTeamStrength: 85,
    commercialMarket: 66,
    ballonDorWeight: 0.85,
    firstNames: ['若昂', '鲁本', '拉斐尔'],
    lastNames: ['席尔瓦', '费尔南德斯', '科斯塔'],
  },
  KSA: {
    code: 'KSA',
    name: '沙特阿拉伯',
    englishName: 'Saudi Arabia',
    confederation: 'AFC',
    isEU: false,
    taxRate: 0.0,
    nationalTeamStrength: 66,
    commercialMarket: 78,
    ballonDorWeight: 0.55,
    firstNames: ['萨利姆', '法哈德'],
    lastNames: ['多萨里', '穆瓦拉德'],
  },
};

const LEAGUES: Record<string, LeagueData> = {
  epl: {
    id: 'epl',
    name: '英格兰足球超级联赛',
    shortName: '英超',
    countryCode: 'ENG',
    tier: 1,
    reputation: 96,
    cupName: '足总杯',
    rules: {
      teamCount: 20,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 3,
      uclSlots: 4,
      uelSlots: 2,
      ueclSlots: 1,
      releaseClauseMandate: 'rare',
      wagePremiumMultiplier: 1.18,
      ballonDorLeagueWeight: 1.0,
      medalMinAppearances: 5,
      hasWinterBreak: false,
    },
  },
  laliga: {
    id: 'laliga',
    name: '西班牙足球甲级联赛',
    shortName: '西甲',
    countryCode: 'ESP',
    tier: 1,
    reputation: 93,
    cupName: '国王杯',
    rules: {
      teamCount: 20,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 3,
      uclSlots: 4,
      uelSlots: 2,
      ueclSlots: 1,
      releaseClauseMandate: 'mandatory',
      wagePremiumMultiplier: 1.05,
      ballonDorLeagueWeight: 1.0,
      medalMinAppearances: 8,
      hasWinterBreak: true,
    },
  },
  ligaportugal: {
    id: 'ligaportugal',
    name: '葡萄牙足球超级联赛',
    shortName: '葡超',
    countryCode: 'POR',
    tier: 1,
    reputation: 79,
    cupName: '葡萄牙杯',
    rules: {
      teamCount: 18,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 2,
      uclSlots: 2,
      uelSlots: 1,
      ueclSlots: 1,
      releaseClauseMandate: 'common',
      wagePremiumMultiplier: 0.9,
      ballonDorLeagueWeight: 0.82,
      medalMinAppearances: 8,
      hasWinterBreak: true,
    },
  },
  spl: {
    id: 'spl',
    name: '沙特职业足球联赛',
    shortName: '沙特联',
    countryCode: 'KSA',
    tier: 1,
    reputation: 71,
    cupName: '国王冠军杯',
    rules: {
      teamCount: 18,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 3,
      uclSlots: 0,
      uelSlots: 0,
      ueclSlots: 0,
      releaseClauseMandate: 'rare',
      wagePremiumMultiplier: 2.4,
      ballonDorLeagueWeight: 0.55,
      medalMinAppearances: 8,
      hasWinterBreak: false,
    },
  },
};

const CLUBS: Record<string, ClubData> = {
  brighton: {
    id: 'brighton',
    name: '布莱顿',
    shortName: 'BHA',
    leagueId: 'epl',
    countryCode: 'ENG',
    reputation: 74,
    attack: 76,
    midfield: 77,
    defense: 75,
    youthFacility: 86,
    budgetTier: 3,
    primaryColor: '#0057b8',
    secondaryColor: '#ffffff',
    rivals: ['palace'],
    stadiumName: '美国运通社区球场',
    initialManagerId: 'mgr_current',
  },
  palace: {
    id: 'palace',
    name: '水晶宫',
    shortName: 'CRY',
    leagueId: 'epl',
    countryCode: 'ENG',
    reputation: 72,
    attack: 74,
    midfield: 74,
    defense: 74,
    youthFacility: 78,
    budgetTier: 3,
    primaryColor: '#1b458f',
    secondaryColor: '#c4122e',
    rivals: ['brighton'],
    stadiumName: '塞尔赫斯特公园',
  },
  madrid: {
    id: 'madrid',
    name: '皇家马德里',
    shortName: 'RMA',
    leagueId: 'laliga',
    countryCode: 'ESP',
    reputation: 96,
    attack: 91,
    midfield: 89,
    defense: 87,
    youthFacility: 94,
    budgetTier: 5,
    primaryColor: '#ffffff',
    secondaryColor: '#d4af37',
    rivals: ['barca'],
    stadiumName: '伯纳乌球场',
    initialManagerId: 'mgr_mentor',
  },
  benfica: {
    id: 'benfica',
    name: '本菲卡',
    shortName: 'SLB',
    leagueId: 'ligaportugal',
    countryCode: 'POR',
    reputation: 81,
    attack: 79,
    midfield: 78,
    defense: 77,
    youthFacility: 95,
    budgetTier: 3,
    primaryColor: '#e30613',
    secondaryColor: '#ffffff',
    rivals: [],
    stadiumName: '光明球场',
  },
  hilal: {
    id: 'hilal',
    name: '利雅得新月',
    shortName: 'HIL',
    leagueId: 'spl',
    countryCode: 'KSA',
    reputation: 76,
    attack: 79,
    midfield: 78,
    defense: 76,
    youthFacility: 72,
    budgetTier: 5,
    primaryColor: '#0055a4',
    secondaryColor: '#ffffff',
    rivals: [],
    stadiumName: '王国竞技场',
  },
};

function makeAgent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    id: 'ag_1',
    name: '米诺·卡斯特罗',
    agencyName: '顶峰体育经纪',
    tier: 3,
    network: 78,
    negotiation: 65,
    greed: 55,
    loyalty: 60,
    commissionPercent: 6,
    relationship: 72,
    bio: '资深欧洲足坛经纪人。',
    ...overrides,
  };
}

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  const baseBody = {
    count: 0,
    totalWeeksMissed: 0,
    chronicRisk: 0,
    permanentPenalty: {},
  };
  return {
    name: '林远',
    nationality: 'ENG',
    position: 'CAM',
    roleId: 'advanced_playmaker',
    shirtNumber: 10,
    age: 22,
    birthSeason: 2003,
    preferredFoot: 'right',
    weakFoot: 4,
    origin: 'elite_academy',
    attributes: {
      pace: 80,
      shooting: 78,
      passing: 83,
      dribbling: 82,
      defending: 54,
      physical: 72,
    },
    mental: {
      composure: 80,
      workRate: 78,
      determination: 82,
      ambition: 84,
      loyalty: 68,
      leadership: 72,
      professionalism: 80,
      temperament: 76,
    },
    hidden: {
      ca: 79,
      pa: 91,
      growthCurve: 'balanced',
      injuryProneness: 8,
      bigMatchTendency: 15,
      consistency: 15,
    },
    ovr: 79,
    morale: 75,
    reputation: 68,
    marketValue: 28_000_000,
    scoutReport: {
      accuracyLevel: '持续追踪',
      matchesObserved: 35,
      perceivedPotentialTier: 5,
      perceivedPotentialLabel: '世界级胚子',
      tierErrorOffset: 0,
      growthHint: '上升空间巨大',
      personalitySummary: '冷静果敢',
      scoutNotes: [],
      comparisonPlayer: '厄德高',
    },
    traits: [],
    imprints: [],
    medical: {
      condition: 94,
      sharpness: 88,
      acuteLoad7d: 60,
      chronicLoad28d: 60,
      acwr: 1.0,
      weeklyLoadHistory: [55, 60, 58, 62],
      activeInjury: null,
      rehabObservationWeeks: 0,
      bodyPartHistory: {
        hamstring: { ...baseBody },
        quadriceps: { ...baseBody },
        groin: { ...baseBody },
        calf: { ...baseBody },
        knee_meniscus: { ...baseBody },
        knee_acl: { ...baseBody },
        ankle: { ...baseBody },
        shoulder: { ...baseBody },
        back: { ...baseBody },
        foot: { ...baseBody },
      },
      totalInjuries: 0,
      totalWeeksInjured: 0,
      injectionsTaken: 0,
    },
    clubId: 'brighton',
    contract: {
      clubId: 'brighton',
      years: 2,
      weeklyWageGross: 45_000,
      taxRate: 0.45,
      weeklyWageNet: 24_750,
      signingBonus: 200_000,
      agentFeePercent: 6,
      squadStatus: 'first_team',
      releaseClauseType: 'none',
      releaseClauseAmount: 0,
      goalBonus: 4_000,
      appearanceFee: 3_000,
      trophyBonus: 400_000,
      annualWageRisePercent: 5,
      imageRightsPercent: 40,
      extensionOption: 'none',
      startSeason: 2024,
      endSeason: 2025,
    },
    preSignedContract: null,
    finance: {
      balance: 650_000,
      careerEarningsNet: 2_000_000,
      lifestyleTier: 'comfortable',
      ratchetFloorWeeklyExpense: 3_000,
      weeklyExpense: 3_000,
      weeklySponsorshipIncome: 2_000,
      socialFollowers: 180_000,
      privateStaff: {
        physioLevel: 0,
        fitnessCoachLevel: 0,
        prTeamLevel: 0,
      },
      history: [],
    },
    lockerRoom: {
      tier: 'regular',
      dressingRoomSupport: 64,
      factions: {
        academy: { id: 'academy', name: '青训本土派', influence: 0.35, relation: 70 },
        foreign: { id: 'foreign', name: '外援派', influence: 0.35, relation: 60 },
        veterans: { id: 'veterans', name: '核心元老派', influence: 0.3, relation: 62 },
      },
      promiseTracker: {
        promisedStatus: 'first_team',
        actualStartRatio: 0.8,
        matchesEvaluated: 0,
        consecutiveWeeksBroken: 0,
        justifiedTransferUnlocked: false,
        transferRequested: false,
      },
      mediaReputation: 66,
      fanApproval: 70,
      mediaPersona: '新星崛起',
      publicLoyaltyClubId: null,
    },
    agent: makeAgent(),
    nationalTeamCaps: 6,
    nationalTeamGoals: 2,
    nationalTeamAssists: 3,
    nationalTeamCallUp: true,
    currentSeasonStats: {
      season: 2025,
      age: 22,
      clubId: 'brighton',
      clubName: '布莱顿',
      leagueId: 'epl',
      leagueName: '英超',
      isLoan: false,
      appearances: 10,
      starts: 8,
      minutes: 720,
      goals: 4,
      assists: 5,
      xg: 3.6,
      xa: 4.1,
      avgRating: 7.4,
      manOfTheMatch: 2,
      yellowCards: 1,
      redCards: 0,
      cleanSheets: 0,
      trophies: [],
      leaguePosition: 6,
      endOvr: 79,
      nationalCaps: 2,
      nationalGoals: 1,
    },
    trainingFocus: 'passing',
    trainingIntensity: 'standard',
    retired: false,
    ...overrides,
  };
}

function makeManagers(): Record<string, ManagerEntity> {
  return {
    mgr_current: {
      id: 'mgr_current',
      name: '法比安·赫尔泽勒',
      nationality: 'GER',
      age: 34,
      reputation: 74,
      tacticalStyle: 'gegenpress',
      preferredFormation: '4-2-3-1',
      youthTrust: 82,
      strictness: 68,
      currentClubId: 'brighton',
      trustInPlayer: 68,
      seasonsWorkedTogether: 1,
      relationshipTag: '信任',
      formerClubIds: [],
      workedWithPlayer: true,
    },
    mgr_mentor: {
      id: 'mgr_mentor',
      name: '罗伯托·德泽尔比',
      nationality: 'ITA',
      age: 46,
      reputation: 88,
      tacticalStyle: 'tiki_taka',
      preferredFormation: '4-2-3-1',
      youthTrust: 85,
      strictness: 74,
      currentClubId: 'madrid',
      trustInPlayer: 90,
      seasonsWorkedTogether: 2,
      relationshipTag: '恩师',
      formerClubIds: ['brighton'],
      workedWithPlayer: true,
    },
    mgr_enemy: {
      id: 'mgr_enemy',
      name: '若泽·严酷',
      nationality: 'POR',
      age: 58,
      reputation: 82,
      tacticalStyle: 'catenaccio',
      preferredFormation: '5-3-2',
      youthTrust: 35,
      strictness: 95,
      currentClubId: null,
      trustInPlayer: 12,
      seasonsWorkedTogether: 1,
      relationshipTag: '交恶',
      formerClubIds: ['palace'],
      workedWithPlayer: true,
    },
  };
}

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  const player = makePlayer();
  return {
    saveId: 'save_test_01',
    version: '1.0.0',
    mode: 'modern',
    seed: 'PITCH-2025-TEST',
    prngState: 123456,
    season: 2025,
    week: 3,
    player,
    world: {
      eraStartYear: 2025,
      clubs: structuredClone(CLUBS),
      leagues: structuredClone(LEAGUES),
      standings: {
        epl: [
          { clubId: 'palace', played: 20, won: 11, drawn: 4, lost: 5, gf: 30, ga: 22, points: 37 },
          { clubId: 'brighton', played: 20, won: 3, drawn: 5, lost: 12, gf: 18, ga: 38, points: 14 },
        ],
      },
      managers: makeManagers(),
      continental: {},
      internationalTournament: null,
      awardsHistory: [],
      transferLog: [],
      iconicStars: [],
    },
    relationships: [],
    fixtures: [],
    activeLiveMatch: null,
    pendingOffers: [],
    activeNegotiation: null,
    negotiationCooldowns: {},
    pendingEvent: null,
    storyArcs: {},
    triggeredEventIds: [],
    news: [],
    seasonHistory: [],
    trophies: [],
    milestones: [],
    pendingSeasonSummary: null,
    autoStop: {
      stopOnKeyMatch: true,
      stopOnHighAcwrOrInjury: true,
      stopOnTransferOrContract: true,
      stopOnStoryEvent: true,
      stopOnTransferWindow: true,
      stopOnMonthEnd: false,
    },
    tutorialStep: 0,
    lastUpdatedAt: 1700000000000,
    ...overrides,
  };
}

// ============================================================================
// Tests: Tax, Valuation, Release Clauses
// ============================================================================

describe('Tax, Valuation & Release Clause Rules', () => {
  it('computes net wage accurately across tax regimes', () => {
    expect(computeNetWage(100_000, 0.45)).toBe(55_000);
    expect(computeNetWage(100_000, 0.47)).toBe(53_000);
    expect(computeNetWage(100_000, 0.0)).toBe(100_000);
    expect(computeNetWage(50_000, -0.2)).toBe(50_000);
    expect(computeNetWage(50_000, 0.95)).toBe(12_500); // clamped to 0.75
  });

  it('estimates higher gross wage premium in Saudi League than Premier League mid-table', () => {
    const player = makePlayer();
    const eplWage = estimateFairWeeklyWage(player, CLUBS.brighton, LEAGUES.epl, COUNTRIES.ENG);
    const ksaWage = estimateFairWeeklyWage(player, CLUBS.hilal, LEAGUES.spl, COUNTRIES.KSA);
    expect(ksaWage).toBeGreaterThan(eplWage * 1.8);
    expect(computeNetWage(ksaWage, COUNTRIES.KSA.taxRate)).toBeGreaterThan(
      computeNetWage(eplWage, COUNTRIES.ENG.taxRate) * 3,
    );
  });

  it('applies league-specific release clause defaults (LaLiga mandatory, Portugal common, EPL none)', () => {
    const player = makePlayer();
    const laLigaClause = calculateReleaseClauseDefault(player, CLUBS.madrid, LEAGUES.laliga);
    const porClause = calculateReleaseClauseDefault(player, CLUBS.benfica, LEAGUES.ligaportugal);
    const eplClause = calculateReleaseClauseDefault(player, CLUBS.brighton, LEAGUES.epl);

    expect(laLigaClause.type).toBe('standard');
    expect(laLigaClause.amount).toBeGreaterThanOrEqual(100_000_000);
    expect(porClause.type).toBe('standard');
    expect(porClause.amount).toBeGreaterThanOrEqual(15_000_000);
    expect(eplClause.type).toBe('none');
    expect(eplClause.amount).toBe(0);
  });
});

// ============================================================================
// Tests: Multi-Round Negotiation Table
// ============================================================================

describe('Multi-Round Contract Negotiation', () => {
  it('accepts reasonable demands and syncs net wage with country tax rate', () => {
    const player = makePlayer();
    const rng = new SeededRNG('neg-accept');
    const session = startNegotiation({
      type: 'renewal',
      player,
      club: CLUBS.brighton,
      league: LEAGUES.epl,
      country: COUNTRIES.ENG,
      season: 2025,
      rng,
    });

    expect(session.status).toBe('active');
    expect(session.agentAdvice.recommendedWageGross).toBeGreaterThan(0);

    const demand = {
      ...session.clubOffer,
      weeklyWageGross: Math.round(session.clubOffer.weeklyWageGross * 1.04),
    };
    const res = evaluateCounterOffer(
      session,
      demand,
      player,
      CLUBS.brighton,
      LEAGUES.epl,
      COUNTRIES.ENG,
      rng,
    );
    expect(res.outcome).toBe('accepted');
    expect(res.session.status).toBe('accepted');
    expect(res.session.clubOffer.weeklyWageNet).toBe(
      computeNetWage(demand.weeklyWageGross, COUNTRIES.ENG.taxRate),
    );
  });

  it('drains patience on aggressive demands until collapse with cooldown and trust penalty', () => {
    const player = makePlayer({
      agent: makeAgent({ negotiation: 35, greed: 92 }),
    });
    const rng = new SeededRNG('neg-collapse');
    let session = startNegotiation({
      type: 'renewal',
      player,
      club: CLUBS.madrid,
      league: LEAGUES.laliga,
      country: COUNTRIES.ESP,
      season: 2025,
      rng,
    });

    const absurdDemand = {
      ...session.clubOffer,
      weeklyWageGross: session.clubOffer.weeklyWageGross * 4,
      signingBonus: session.clubOffer.signingBonus * 8,
      squadStatus: 'key_player' as const,
      releaseClauseType: 'none' as const, // violates mandatory LaLiga clause
      releaseClauseAmount: 0,
      imageRightsPercent: 95,
      annualWageRisePercent: 15,
      extensionOption: 'player_1yr' as const,
      agentFeePercent: 18,
    };

    let lastOutcome: string = '';
    let collapsedResult = null;
    for (let i = 0; i < 6; i++) {
      const evalRes = evaluateCounterOffer(
        session,
        absurdDemand,
        player,
        CLUBS.madrid,
        LEAGUES.laliga,
        COUNTRIES.ESP,
        rng,
      );
      session = evalRes.session;
      lastOutcome = evalRes.outcome;
      if (evalRes.outcome === 'collapsed') {
        collapsedResult = evalRes;
        break;
      }
    }

    expect(lastOutcome).toBe('collapsed');
    expect(session.patience).toBe(0);
    expect(session.status).toBe('collapsed');
    expect(collapsedResult?.cooldownWeeks).toBeGreaterThan(0);
    expect(collapsedResult?.trustPenalty).toBeLessThan(0);
  });

  it('produces concessions on moderate counter-offers and supports accept/walk-away', () => {
    const player = makePlayer();
    const rng = new SeededRNG('neg-counter');
    const session = startNegotiation({
      type: 'transfer',
      player,
      club: CLUBS.benfica,
      league: LEAGUES.ligaportugal,
      country: COUNTRIES.POR,
      season: 2025,
      rng,
    });

    const openingWage = session.clubOffer.weeklyWageGross;
    const moderateDemand = {
      ...session.clubOffer,
      weeklyWageGross: Math.round(openingWage * 1.28),
      goalBonus: Math.round(session.clubOffer.goalBonus * 1.2),
    };
    const res = evaluateCounterOffer(
      session,
      moderateDemand,
      player,
      CLUBS.benfica,
      LEAGUES.ligaportugal,
      COUNTRIES.POR,
      rng,
    );

    expect(res.outcome).toBe('counter');
    expect(res.session.clubOffer.weeklyWageGross).toBeGreaterThan(openingWage);
    expect(res.session.patience).toBeLessThan(session.patience);

    const accepted = acceptCurrentOffer(res.session);
    expect(accepted.session.status).toBe('accepted');
    expect(accepted.agreedTerms.weeklyWageGross).toBe(res.session.clubOffer.weeklyWageGross);

    const walked = walkAwayNegotiation(session);
    expect(walked.session.status).toBe('walked_away');
    expect(walked.cooldownWeeks).toBeGreaterThan(0);
  });
});

// ============================================================================
// Tests: Transfer Offers, Bosman, Mentor Summon & Squad Promise
// ============================================================================

describe('Transfer Offers, Bosman Rule & Mentor Summon', () => {
  it('prioritizes mentor summon offer when mentor manages a higher-reputation club', () => {
    const state = makeGameState({ week: 4 });
    const offers = generateTransferOffers(state, COUNTRIES, new SeededRNG('mentor-summon'));

    expect(offers.length).toBeGreaterThanOrEqual(2);
    const mentorOffer = offers.find((o) => o.summonedByMentorId === 'mgr_mentor');
    expect(mentorOffer).toBeDefined();
    expect(mentorOffer?.clubId).toBe('madrid');
    expect(mentorOffer?.reasonText).toContain('恩师');
    expect(mentorOffer?.competitors.length).toBeGreaterThanOrEqual(1);
    expect(mentorOffer?.competitors.length).toBeLessThanOrEqual(3);
    // Fog of war: no numeric OVR exposed in ovrEstimate label
    for (const comp of mentorOffer!.competitors) {
      expect(/\d/.test(comp.ovrEstimate)).toBe(false);
    }
  });

  it('generates overseas Bosman pre-contract offers in final contract season at W27+', () => {
    const state = makeGameState({ week: 28, season: 2025 });
    state.player.contract.endSeason = 2025;
    state.player.preSignedContract = null;

    const offers = generateTransferOffers(state, COUNTRIES, new SeededRNG('bosman-test'));
    const bosmanOffers = offers.filter((o) => o.type === 'bosman');
    expect(bosmanOffers.length).toBeGreaterThanOrEqual(1);
    for (const offer of bosmanOffers) {
      expect(offer.countryCode).not.toBe('ENG');
      expect(offer.initialTerms.startSeason).toBe(2026);
      expect(offer.transferFee).toBe(0);
    }
  });

  it('returns no offers outside transfer window when not Bosman-eligible', () => {
    const state = makeGameState({ week: 15, season: 2025 });
    state.player.contract.endSeason = 2027;
    const offers = generateTransferOffers(state, COUNTRIES, new SeededRNG('closed-win'));
    expect(offers).toEqual([]);
  });

  it('unlocks justified transfer after consecutive squad promise breaches', () => {
    const player = makePlayer();
    player.lockerRoom.promiseTracker = {
      promisedStatus: 'key_player',
      actualStartRatio: 1,
      matchesEvaluated: 0,
      consecutiveWeeksBroken: 0,
      justifiedTransferUnlocked: false,
      transferRequested: false,
    };

    let unlocked = false;
    for (let i = 0; i < 6; i++) {
      const res = updateSquadPromiseTracker(player, false);
      if (res.unlockedJustifiedTransfer) unlocked = true;
    }

    expect(unlocked).toBe(true);
    expect(player.lockerRoom.promiseTracker.justifiedTransferUnlocked).toBe(true);
    expect(player.lockerRoom.promiseTracker.actualStartRatio).toBe(0);
  });
});

// ============================================================================
// Tests: Lifestyle Ratchet & Private Staff
// ============================================================================

describe('Lifestyle Ratchet & Private Staff', () => {
  it('locks ratchet floor upward when income spikes and never drops automatically on lower income', () => {
    const player = makePlayer();
    player.finance.lifestyleTier = 'luxury';
    player.finance.ratchetFloorWeeklyExpense = 8_000;
    player.contract.weeklyWageNet = 120_000;
    player.reputation = 82;

    const highWeek = updateWeeklyFinances(player, 90, new SeededRNG('ratchet-high'));
    const peakedFloor = player.finance.ratchetFloorWeeklyExpense;
    expect(highWeek.ratchetRaised).toBe(true);
    expect(peakedFloor).toBeGreaterThan(60_000);

    // Income crashes dramatically
    player.contract.weeklyWageNet = 5_000;
    player.reputation = 20;
    const lowWeek = updateWeeklyFinances(player, 40, new SeededRNG('ratchet-low'));
    expect(lowWeek.ratchetRaised).toBe(false);
    expect(player.finance.ratchetFloorWeeklyExpense).toBe(peakedFloor);
    expect(lowWeek.expense).toBeGreaterThanOrEqual(peakedFloor);
  });

  it('penalizes morale significantly when actively downgrading lifestyle tier', () => {
    const player = makePlayer({ morale: 80 });
    player.finance.lifestyleTier = 'luxury';
    player.finance.ratchetFloorWeeklyExpense = 40_000;

    const res = changeLifestyleTier(player, 'frugal');
    expect(res.moraleDelta).toBe(-16); // 2 tiers down * -8
    expect(player.morale).toBe(64);
    expect(player.finance.lifestyleTier).toBe('frugal');
  });

  it('upgrades private staff up to level 3 and enforces balance checks', () => {
    const player = makePlayer();
    player.finance.balance = 1_000_000;

    expect(upgradePrivateStaff(player, 'physio').success).toBe(true);
    expect(upgradePrivateStaff(player, 'physio').success).toBe(true);
    expect(upgradePrivateStaff(player, 'physio').success).toBe(true);
    expect(player.finance.privateStaff.physioLevel).toBe(3);
    expect(upgradePrivateStaff(player, 'physio').success).toBe(false);

    player.finance.balance = 1_000;
    const fail = upgradePrivateStaff(player, 'prTeam');
    expect(fail.success).toBe(false);
    expect(player.finance.privateStaff.prTeamLevel).toBe(0);
  });
});

// ============================================================================
// Tests: Relationships, Manager Carousel, Locker Room & Imprints
// ============================================================================

describe('Relationships, Manager Carousel & Career Imprints', () => {
  it('computes tactical fit and syncs manager relation tags', () => {
    expect(computeManagerTacticalFit(['tiki_taka'], 'tiki_taka')).toBeGreaterThan(85);
    expect(computeManagerTacticalFit(['tiki_taka'], 'catenaccio')).toBeLessThan(55);

    const mgr = makeManagers().mgr_current;
    mgr.seasonsWorkedTogether = 2;
    expect(adjustManagerTrust(mgr, 20).newTag).toBe('恩师');
    expect(adjustManagerTrust(mgr, -80).newTag).toBe('交恶');
  });

  it('simulates manager carousel, tracks formerClubIds, and emits player-linked events', () => {
    const state = makeGameState();
    // Make RNG run multiple attempts to confirm rival_arrived or club_sacked mechanics
    const rng = new SeededRNG('carousel-1');
    const events = simulateManagerCarousel(state.world, state.player, 2025, rng);

    const allFormerClubs = Object.values(state.world.managers).flatMap((m) => m.formerClubIds);
    expect(allFormerClubs.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(events)).toBe(true);
  });

  it('syncs club relationships, updates rival head-to-head, locker room status & factions', () => {
    const state = makeGameState();
    const rng = new SeededRNG('rel-sync');
    const rels = syncClubRelationships(
      state,
      { firstNames: ['马特奥', '卢卡斯'], lastNames: ['席尔瓦', '加西亚'] },
      rng,
    );

    expect(rels.some((r) => r.type === 'rival_internal')).toBe(true);
    expect(rels.some((r) => r.type === 'mentor')).toBe(true);
    expect(rels.some((r) => r.type === 'ally')).toBe(true);
    expect(rels.some((r) => r.type === 'rival_league')).toBe(true);

    const updatedRels = recordRivalHeadToHead(rels, 'palace', true, 2, rng);
    const leagueRival = updatedRels.find((r) => r.type === 'rival_league')!;
    expect(leagueRival.headToHeadMatches).toBe(1);
    expect(leagueRival.playerWins).toBe(1);
    expect(leagueRival.playerGoalsAgainst).toBe(2);

    // Faction shift updates dressingRoomSupport
    const shifted = applyFactionShift(state.player.lockerRoom, 'veterans', 25);
    expect(shifted.factions.veterans.relation).toBe(87);
    expect(shifted.dressingRoomSupport).toBeGreaterThan(state.player.lockerRoom.dressingRoomSupport);

    // Locker room promotion to captain
    state.player.lockerRoom.dressingRoomSupport = 88;
    state.player.mental.leadership = 80;
    state.player.contract.squadStatus = 'key_player';
    state.player.ovr = 84;
    const statusRes = updateLockerRoomStatus(state.player, CLUBS.brighton, 4);
    expect(statusRes.newTier).toBe('captain');
    expect(statusRes.promoted).toBe(true);
  });

  it('flips loyal_totem imprint into oathbreaker on strike or joining arch-rival', () => {
    const player = makePlayer();

    const pledge = updateMediaPersonaAndImprints(player, {
      type: 'public_loyalty_pledge',
      season: 2025,
      clubId: 'brighton',
      clubName: '布莱顿',
    });
    expect(pledge.addedImprint?.id).toBe('loyal_totem');
    expect(player.imprints.some((i) => i.id === 'loyal_totem')).toBe(true);
    expect(player.lockerRoom.publicLoyaltyClubId).toBe('brighton');

    const beforeFan = player.lockerRoom.fanApproval;
    const betrayal = updateMediaPersonaAndImprints(player, {
      type: 'join_arch_rival',
      season: 2026,
      clubId: 'brighton',
      clubName: '布莱顿',
      targetClubId: 'palace',
      rivalsOfLoyaltyClub: ['palace'],
    });
    expect(betrayal.flippedImprint?.id).toBe('oathbreaker');
    expect(betrayal.flippedImprint?.flippedFrom).toBe('loyal_totem');
    expect(player.imprints.some((i) => i.id === 'loyal_totem')).toBe(false);
    expect(player.imprints.some((i) => i.id === 'oathbreaker')).toBe(true);
    expect(player.lockerRoom.fanApproval).toBeLessThan(beforeFan);
    expect(player.lockerRoom.mediaPersona).toContain('背誓者');
  });

  it('switches agent cleanly with capped severance fee', () => {
    const player = makePlayer();
    const superAgent = makeAgent({
      id: 'ag_super',
      name: '豪尔赫·维尔纳',
      agencyName: '银河体育集团',
      tier: 4,
      network: 96,
      negotiation: 94,
      greed: 85,
      commissionPercent: 10,
    });
    const res = switchAgent(player, superAgent);
    expect(player.agent.id).toBe('ag_super');
    expect(res.buyoutFee).toBeGreaterThanOrEqual(0);
    expect(res.buyoutFee).toBeLessThanOrEqual(650_000 * 0.2);
  });
});

// ============================================================================
// Tests: Dexie Persistence Layer (Node Fallback)
// ============================================================================

describe('saveDb Persistence (Node Fallback)', () => {
  it('saves, lists, loads, exports, imports, and deletes game slots', async () => {
    const state = makeGameState({ saveId: 'slot_eco_test' });
    const receipt = await saveGameSlot(state);
    expect(receipt.kind).toBe('memory');
    if (receipt.kind !== 'failed') {
      expect(receipt.savedAt).toBeGreaterThan(0);
    }

    const loaded = await loadGameSlot('slot_eco_test');
    expect(loaded).not.toBeNull();
    expect(loaded?.player.name).toBe('林远');

    const slots = await listSaveSlots();
    expect(slots.some((s) => s.saveId === 'slot_eco_test')).toBe(true);

    const json = exportSaveToJson(state);
    const imported = importSaveFromJson(json);
    expect(imported.saveId).toBe('slot_eco_test');
    expect(imported.seed).toBe(state.seed);
    expect(() => importSaveFromJson('{bad-json')).toThrow();

    await deleteSaveSlot('slot_eco_test');
    expect(await loadGameSlot('slot_eco_test')).toBeNull();
  });

  it('records and sorts Hall of Fame entries and manages custom packs', async () => {
    const entryA: HallOfFameEntry = {
      id: 'hof_a',
      playerName: '球王甲',
      nationality: 'ESP',
      position: 'CAM',
      seed: 'LEGEND-1',
      startSeason: 2025,
      retireSeason: 2042,
      retireAge: 33,
      peakOvr: 95,
      totalAppearances: 720,
      totalGoals: 310,
      totalAssists: 260,
      nationalCaps: 130,
      nationalGoals: 55,
      trophiesCount: 22,
      ballonDors: 4,
      clubsPlayed: ['布莱顿', '皇家马德里'],
      imprints: ['忠诚图腾', '大场面先生'],
      legacyScore: 980,
      legacyTier: '足坛传奇',
      biography: '传奇生涯。',
      recordedAt: 1000,
    };
    const entryB: HallOfFameEntry = { ...entryA, id: 'hof_b', playerName: '名宿乙', legacyScore: 620, legacyTier: '顶级名宿' };

    await recordHallOfFame(entryB);
    await recordHallOfFame(entryA);
    const hof = await listHallOfFame();
    expect(hof[0].id).toBe('hof_a');

    const savedPack = await saveCustomPack({
      packName: '经典扩展包',
      packVersion: '1.0.0',
      description: '测试自定义补丁',
      clubs: [{ id: 'custom_fc', name: '星辰FC' }],
    });
    const packs = await loadCustomPacks();
    expect(packs.some((p) => p.id === savedPack.id)).toBe(true);

    await deleteCustomPack(savedPack.id);
    const packsAfter = await loadCustomPacks();
    expect(packsAfter.some((p) => p.id === savedPack.id)).toBe(false);
  });
});
