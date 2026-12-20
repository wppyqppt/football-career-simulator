import { describe, expect, it } from 'vitest';
import {
  composeMatchPressArticles,
  composeRetirementBiography,
  composeSeasonEndSpecial,
  composeTransferOrContractArticle,
  composeWeeklyDigestArticle,
  OUTLET_NAMES,
} from '../data/mediaTemplates';
import { STORY_ARCS_META, STORY_EVENT_TEMPLATES } from '../data/storyEvents';
import {
  appendMatchPressNews,
  appendSeasonEndSpecialNews,
  appendTransferOrContractNews,
  appendWeeklyDigestNews,
  checkAndTriggerWeeklyEvent,
  getStoryArcSummaries,
  resolveStoryEventChoice,
} from './narrativeEngine';
import { SeededRNG } from './prng';
import type {
  BodyPart,
  BodyPartHistory,
  GameState,
  MatchFixture,
  MatchResult,
  NewsVoice,
  SeasonSummaryReport,
} from './types';

const ALLOWED_ODDS_LABELS = new Set([
  '十拿九稳',
  '颇有把握',
  '五五开',
  '冒险一搏',
  '孤注一掷',
]);

function makeBodyPartHistory(): Record<BodyPart, BodyPartHistory> {
  const parts: BodyPart[] = [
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
  const out = {} as Record<BodyPart, BodyPartHistory>;
  for (const part of parts) {
    out[part] = {
      count: 0,
      totalWeeksMissed: 0,
      chronicRisk: 0,
      permanentPenalty: {},
    };
  }
  return out;
}

function createMockGameState(overrides?: {
  mode?: GameState['mode'];
  season?: number;
  week?: number;
  age?: number;
  ovr?: number;
  position?: GameState['player']['position'];
}): GameState {
  const season = overrides?.season ?? 2025;
  const week = overrides?.week ?? 10;
  const age = overrides?.age ?? 19;
  const ovr = overrides?.ovr ?? 76;
  const position = overrides?.position ?? 'ST';
  const mode = overrides?.mode ?? 'modern';

  return {
    saveId: 'save_test_narrative',
    version: '1.0.0',
    mode,
    seed: 'DERBY-2025-TEST',
    prngState: 123456,
    season,
    week,
    player: {
      name: '林晨',
      nationality: '中国',
      position,
      roleId: 'poacher',
      shirtNumber: 9,
      age,
      birthSeason: season - age,
      preferredFoot: 'right',
      weakFoot: 4,
      origin: 'elite_academy',
      attributes: {
        pace: 80,
        shooting: 79,
        passing: 72,
        dribbling: 77,
        defending: 42,
        physical: 74,
      },
      mental: {
        composure: 68,
        workRate: 74,
        determination: 76,
        ambition: 75,
        loyalty: 70,
        leadership: 65,
        professionalism: 72,
        temperament: 66,
      },
      hidden: {
        ca: ovr,
        pa: 90,
        growthCurve: 'balanced',
        injuryProneness: 8,
        bigMatchTendency: 14,
        consistency: 13,
      },
      ovr,
      morale: 72,
      reputation: 58,
      marketValue: 18_000_000,
      scoutReport: {
        accuracyLevel: '深度球探',
        matchesObserved: 22,
        perceivedPotentialTier: 4,
        perceivedPotentialLabel: '豪门主力',
        tierErrorOffset: 0,
        growthHint: '稳步上升',
        personalitySummary: '冷静好胜',
        scoutNotes: ['跑位灵敏'],
        comparisonPlayer: '劳塔罗',
      },
      traits: [
        {
          id: 'clinical_finisher',
          stage: 1,
          xp: 40,
          acquiredSeason: season - 1,
          source: '青训',
        },
      ],
      imprints: [],
      medical: {
        condition: 86,
        sharpness: 84,
        acuteLoad7d: 52,
        chronicLoad28d: 46,
        acwr: 1.13,
        weeklyLoadHistory: [44, 48, 50, 52, 46, 54, 49, 52],
        activeInjury: null,
        rehabObservationWeeks: 0,
        bodyPartHistory: makeBodyPartHistory(),
        totalInjuries: 1,
        totalWeeksInjured: 3,
        injectionsTaken: 0,
      },
      clubId: 'club_home',
      contract: {
        clubId: 'club_home',
        years: 3,
        weeklyWageGross: 35_000,
        taxRate: 0.45,
        weeklyWageNet: 19_250,
        signingBonus: 120_000,
        agentFeePercent: 8,
        squadStatus: 'first_team',
        releaseClauseType: 'standard',
        releaseClauseAmount: 45_000_000,
        goalBonus: 5_000,
        appearanceFee: 3_000,
        trophyBonus: 100_000,
        annualWageRisePercent: 5,
        imageRightsPercent: 60,
        extensionOption: 'none',
        startSeason: season - 2,
        endSeason: season + 1,
      },
      preSignedContract: null,
      finance: {
        balance: 350_000,
        careerEarningsNet: 950_000,
        lifestyleTier: 'comfortable',
        ratchetFloorWeeklyExpense: 4_500,
        weeklyExpense: 5_000,
        weeklySponsorshipIncome: 6_000,
        socialFollowers: 240_000,
        privateStaff: { physioLevel: 1, fitnessCoachLevel: 1, prTeamLevel: 1 },
        history: [],
      },
      lockerRoom: {
        tier: 'regular',
        dressingRoomSupport: 64,
        factions: {
          academy: { id: 'academy', name: '青训本土派', influence: 35, relation: 65 },
          foreign: { id: 'foreign', name: '外援派', influence: 35, relation: 58 },
          veterans: { id: 'veterans', name: '核心元老派', influence: 30, relation: 62 },
        },
        promiseTracker: {
          promisedStatus: 'first_team',
          actualStartRatio: 0.72,
          matchesEvaluated: 12,
          consecutiveWeeksBroken: 0,
          justifiedTransferUnlocked: false,
          transferRequested: false,
        },
        mediaReputation: 63,
        fanApproval: 68,
        mediaPersona: '谦逊新锐',
        publicLoyaltyClubId: null,
      },
      agent: {
        id: 'agent_1',
        name: '周远帆',
        agencyName: '星跃体育',
        tier: 2,
        network: 66,
        negotiation: 68,
        greed: 60,
        loyalty: 62,
        commissionPercent: 8,
        relationship: 65,
        bio: '擅长青年球员升档规划',
      },
      nationalTeamCaps: 3,
      nationalTeamGoals: 1,
      nationalTeamAssists: 1,
      nationalTeamCallUp: true,
      currentSeasonStats: {
        season,
        age,
        clubId: 'club_home',
        clubName: '海港联队',
        leagueId: 'eng_1',
        leagueName: '英格兰超级联赛',
        isLoan: false,
        appearances: 12,
        starts: 9,
        minutes: 840,
        goals: 7,
        assists: 3,
        xg: 6.1,
        xa: 2.8,
        avgRating: 7.35,
        manOfTheMatch: 2,
        yellowCards: 1,
        redCards: 0,
        cleanSheets: 0,
        trophies: [],
        leaguePosition: 5,
        endOvr: ovr,
        nationalCaps: 3,
        nationalGoals: 1,
      },
      trainingFocus: 'shooting',
      trainingIntensity: 'standard',
      retired: false,
    },
    world: {
      eraStartYear: 2025,
      clubs: {
        club_home: {
          id: 'club_home',
          name: '海港联队',
          shortName: '海港联',
          leagueId: 'eng_1',
          countryCode: 'ENG',
          reputation: 78,
          attack: 79,
          midfield: 77,
          defense: 76,
          youthFacility: 82,
          budgetTier: 3,
          primaryColor: '#1d4ed8',
          secondaryColor: '#ffffff',
          rivals: ['club_rival'],
          stadiumName: '蓝潮竞技场',
          initialManagerId: 'mgr_1',
        },
        club_rival: {
          id: 'club_rival',
          name: '铁锤城',
          shortName: '铁锤城',
          leagueId: 'eng_1',
          countryCode: 'ENG',
          reputation: 76,
          attack: 75,
          midfield: 76,
          defense: 75,
          youthFacility: 75,
          budgetTier: 3,
          primaryColor: '#7f1d1d',
          secondaryColor: '#38bdf8',
          rivals: ['club_home'],
          stadiumName: '红铁球场',
        },
        club_giant: {
          id: 'club_giant',
          name: '皇家银河',
          shortName: '皇银',
          leagueId: 'esp_1',
          countryCode: 'ESP',
          reputation: 96,
          attack: 91,
          midfield: 90,
          defense: 88,
          youthFacility: 90,
          budgetTier: 5,
          primaryColor: '#ffffff',
          secondaryColor: '#eab308',
          rivals: [],
          stadiumName: '星辰伯纳乌',
        },
      },
      leagues: {
        eng_1: {
          id: 'eng_1',
          name: '英格兰超级联赛',
          shortName: '英超',
          countryCode: 'ENG',
          tier: 1,
          reputation: 95,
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
            wagePremiumMultiplier: 1.15,
            ballonDorLeagueWeight: 1.0,
            medalMinAppearances: 5,
            hasWinterBreak: false,
          },
        },
        esp_1: {
          id: 'esp_1',
          name: '西班牙甲级联赛',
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
            wagePremiumMultiplier: 1.0,
            ballonDorLeagueWeight: 1.0,
            medalMinAppearances: 8,
            hasWinterBreak: true,
          },
        },
      },
      standings: {
        eng_1: [
          { clubId: 'club_home', played: 12, won: 7, drawn: 3, lost: 2, gf: 24, ga: 12, points: 24 },
          { clubId: 'club_rival', played: 12, won: 6, drawn: 3, lost: 3, gf: 19, ga: 14, points: 21 },
        ],
      },
      managers: {
        mgr_1: {
          id: 'mgr_1',
          name: '马库斯·霍恩',
          nationality: '英格兰',
          age: 46,
          reputation: 79,
          tacticalStyle: 'gegenpress',
          preferredFormation: '4-3-3',
          youthTrust: 78,
          strictness: 65,
          currentClubId: 'club_home',
          trustInPlayer: 56,
          seasonsWorkedTogether: 2,
          relationshipTag: '中立',
          formerClubIds: [],
          workedWithPlayer: true,
        },
      },
      continental: {},
      internationalTournament: null,
      awardsHistory: [],
      transferLog: [],
      iconicStars: [],
    },
    relationships: [
      {
        id: 'npc_mentor',
        name: '杰克·米勒',
        nationality: '英格兰',
        age: 34,
        position: 'CM',
        clubId: 'club_home',
        clubName: '海港联队',
        type: 'mentor',
        ovr: 78,
        affinity: 68,
        intensity: 60,
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        teachableTraitId: 'big_match_player',
        historyNotes: [],
      },
      {
        id: 'npc_rival',
        name: '卡洛斯·席尔瓦',
        nationality: '巴西',
        age: 24,
        position: 'ST',
        clubId: 'club_rival',
        clubName: '铁锤城',
        type: 'rival_league',
        ovr: 80,
        affinity: -30,
        intensity: 82,
        headToHeadMatches: 4,
        playerWins: 2,
        npcWins: 2,
        playerGoalsAgainst: 3,
        npcGoalsAgainst: 2,
        historyNotes: [],
      },
      {
        id: 'npc_internal',
        name: '奥利弗·沃克',
        nationality: '英格兰',
        age: 26,
        position: 'ST',
        clubId: 'club_home',
        clubName: '海港联队',
        type: 'rival_internal',
        ovr: 77,
        affinity: 10,
        intensity: 66,
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        historyNotes: [],
      },
      {
        id: 'npc_ally',
        name: '汤姆·布莱克',
        nationality: '英格兰',
        age: 20,
        position: 'CM',
        clubId: 'club_home',
        clubName: '海港联队',
        type: 'ally',
        ovr: 72,
        affinity: 75,
        intensity: 50,
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        historyNotes: [],
      },
    ],
    fixtures: [
      {
        id: 'fx_derby_next',
        season,
        week: week + 1,
        competitionType: 'league',
        competitionName: '英格兰超级联赛',
        roundName: '第13轮',
        homeClubId: 'club_home',
        awayClubId: 'club_rival',
        opponentName: '铁锤城',
        isHome: true,
        isDerby: true,
        isKeyMatch: true,
        keyMatchReason: '同城德比',
        importance: 5,
        played: false,
      },
      {
        id: 'fx_ucl_next',
        season,
        week: week + 2,
        competitionType: 'ucl',
        competitionName: '欧洲冠军联赛',
        roundName: '联赛阶段第4轮',
        homeClubId: 'club_home',
        awayClubId: 'club_giant',
        opponentName: '皇家银河',
        isHome: true,
        isDerby: false,
        isKeyMatch: true,
        importance: 5,
        played: false,
      },
    ],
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
    lastUpdatedAt: Date.now(),
  };
}

function assertCleanText(text: string, context: string): void {
  expect(text.length, `${context} should not be empty`).toBeGreaterThan(0);
  expect(text, `${context} leaked undefined`).not.toContain('undefined');
  expect(text, `${context} leaked NaN`).not.toContain('NaN');
  expect(text, `${context} leaked null`).not.toContain('null');
}

describe('Story Event Pool Integrity', () => {
  it('contains at least 90 unique, well-formed events covering all 8 story arcs and 5 tutorial milestones', () => {
    expect(STORY_EVENT_TEMPLATES.length).toBeGreaterThanOrEqual(90);

    const idSet = new Set<string>();
    for (const tpl of STORY_EVENT_TEMPLATES) {
      expect(idSet.has(tpl.id), `duplicate event id: ${tpl.id}`).toBe(false);
      idSet.add(tpl.id);
      expect(tpl.weight).toBeGreaterThan(0);
      expect(tpl.cooldownSeasons).toBeGreaterThanOrEqual(0);
      if (tpl.arcId) {
        expect(STORY_ARCS_META.some((a) => a.arcId === tpl.arcId)).toBe(true);
        expect(tpl.arcStage).toBeGreaterThanOrEqual(1);
      }
    }

    const tutorialCount = STORY_EVENT_TEMPLATES.filter((t) => t.category === 'tutorial').length;
    expect(tutorialCount).toBe(5);

    expect(STORY_ARCS_META.length).toBe(8);
    for (const arc of STORY_ARCS_META) {
      const stages = STORY_EVENT_TEMPLATES.filter((t) => t.arcId === arc.arcId);
      expect(stages.length, `arc ${arc.arcId} stage count`).toBe(arc.totalStages);
    }
  });

  it('builds and resolves every single event cleanly with qualitative odds only and zero leaks', () => {
    const rng = new SeededRNG('ALL-EVENTS-CHECK');
    for (const tpl of STORY_EVENT_TEMPLATES) {
      const state = createMockGameState({
        mode: tpl.category === 'tutorial' ? 'tutorial' : 'modern',
        age: 19,
        ovr: 76,
      });

      // Ensure condition runs cleanly without throwing
      expect(() => tpl.condition(state)).not.toThrow();

      const built = tpl.build(state, rng);
      assertCleanText(built.title, `${tpl.id}.title`);
      assertCleanText(built.body, `${tpl.id}.body`);
      expect(built.choices.length).toBeGreaterThanOrEqual(1);

      // No raw percentage exposed anywhere
      expect(built.body).not.toMatch(/\d+(\.\d+)?%/);

      for (const ch of built.choices) {
        assertCleanText(ch.label, `${tpl.id}.${ch.id}.label`);
        assertCleanText(ch.description, `${tpl.id}.${ch.id}.description`);
        assertCleanText(ch.effectHint, `${tpl.id}.${ch.id}.effectHint`);
        expect(ch.description).not.toMatch(/\d+(\.\d+)?%/);
        expect(ch.effectHint).not.toMatch(/\d+(\.\d+)?%/);
        if (ch.oddsLabel) {
          expect(
            ALLOWED_ODDS_LABELS.has(ch.oddsLabel),
            `invalid odds label ${ch.oddsLabel} in ${tpl.id}`,
          ).toBe(true);
        }

        // Resolve each choice against a fresh state
        const resolveState = createMockGameState({
          mode: tpl.category === 'tutorial' ? 'tutorial' : 'modern',
        });
        const res = tpl.resolve(resolveState, ch.id, rng);
        assertCleanText(res.summary, `${tpl.id}.${ch.id}.summary`);
        if (res.news) {
          assertCleanText(res.news.headline, `${tpl.id}.${ch.id}.news.headline`);
          assertCleanText(res.news.body, `${tpl.id}.${ch.id}.news.body`);
        }
        expect(Number.isNaN(resolveState.player.morale)).toBe(false);
        expect(Number.isNaN(resolveState.player.medical.condition)).toBe(false);
        expect(Number.isNaN(resolveState.player.lockerRoom.fanApproval)).toBe(false);
      }
    }
  });
});

describe('Narrative Engine Flow & Story Arc Progression', () => {
  it('triggers all 5 tutorial milestone events in strict order', () => {
    const state = createMockGameState({ mode: 'tutorial', week: 1 });
    const rng = new SeededRNG('TUTORIAL-SEED');
    const weeks = [1, 4, 8, 14, 22];
    const seenIds: string[] = [];

    for (let i = 0; i < weeks.length; i++) {
      state.week = weeks[i];
      const evt = checkAndTriggerWeeklyEvent(state, rng);
      expect(evt).not.toBeNull();
      expect(evt!.category).toBe('tutorial');
      seenIds.push(evt!.id);
      const res = resolveStoryEventChoice(state, evt!.choices[0].id, rng);
      expect(res).not.toBeNull();
      expect(state.tutorialStep).toBe(i + 1);
      expect(state.pendingEvent).toBeNull();
    }

    expect(seenIds).toEqual([
      'tut_01_welcome_training',
      'tut_02_first_squad_chance',
      'tut_03_media_voice',
      'tut_04_agent_contract',
      'tut_05_locker_politics',
    ]);

    // No further tutorial events after step 5
    state.week = 30;
    expect(checkAndTriggerWeeklyEvent(state, rng)).toBeNull();
  });

  it('progresses arc_oath_temptation from loyal_totem to oathbreaker with return boos', () => {
    const state = createMockGameState({ ovr: 80 });
    const rng = new SeededRNG('OATH-ARC-SEED');

    // Stage 1: Public pledge -> loyal_totem
    const stage1 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_1_public_pledge')!;
    expect(stage1.condition(state)).toBe(true);
    state.pendingEvent = stage1.build(state, rng);
    const r1 = resolveStoryEventChoice(state, 'pledge_loyal', rng);
    expect(r1).not.toBeNull();
    expect(state.player.imprints.some((im) => im.id === 'loyal_totem')).toBe(true);
    expect(state.storyArcs.arc_oath_temptation.stage).toBe(1);
    expect(state.storyArcs.arc_oath_temptation.completed).toBe(false);

    // Stage 2: Superclub temptation -> tempted (NOT yet broken until actually transferred away!)
    const stage2 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_2_superclub_gold')!;
    expect(stage2.condition(state)).toBe(true);
    state.pendingEvent = stage2.build(state, rng);
    resolveStoryEventChoice(state, 'tempted_break', rng);
    expect(state.storyArcs.arc_oath_temptation.stage).toBe(2);
    expect(state.storyArcs.arc_oath_temptation.flags.tempted).toBe(true);
    expect(state.storyArcs.arc_oath_temptation.flags.broken).toBe(false);

    // Stage 3 MUST NOT trigger while still playing at the oath club
    const stage3 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    expect(stage3.condition(state)).toBe(false);

    // Simulate an actual transfer away from oath club + recorded formerClubIds + away fixture
    state.player.formerClubIds = ['club_home'];
    state.player.clubId = 'club_giant';
    state.player.contract.clubId = 'club_giant';
    state.world.transferLog.push({
      season: state.season,
      week: state.week,
      playerName: state.player.name,
      isPlayer: true,
      fromClubName: '海港联队',
      toClubName: '皇家银河',
      feeMillion: 55,
    });
    state.fixtures.push({
      id: 'fix_return_boos',
      season: state.season,
      week: state.week + 1,
      competitionType: 'ucl',
      competitionName: '欧冠联赛',
      roundName: '欧冠八强',
      opponentName: '海港联队',
      homeClubId: 'club_home',
      awayClubId: 'club_giant',
      isHome: false,
      isDerby: false,
      isKeyMatch: true,
      importance: 5,
      played: false,
    });

    // Stage 3: Return boos -> flips loyal_totem to oathbreaker
    expect(stage3.condition(state)).toBe(true);
    state.pendingEvent = stage3.build(state, rng);
    resolveStoryEventChoice(state, 'face_boos', rng);
    expect(state.storyArcs.arc_oath_temptation.completed).toBe(true);
    expect(state.player.imprints.some((im) => im.id === 'loyal_totem')).toBe(false);
    const oathbreaker = state.player.imprints.find((im) => im.id === 'oathbreaker');
    expect(oathbreaker).toBeDefined();
    expect(oathbreaker?.flippedFrom).toBe('loyal_totem');

    const summaries = getStoryArcSummaries(state);
    expect(summaries.length).toBe(8);
    expect(summaries.find((s) => s.meta.arcId === 'arc_oath_temptation')?.status).toBe('completed');
  });

  it('respects specific trigger conditions (injury comeback and winter bench)', () => {
    const healthyState = createMockGameState({ week: 12 });
    healthyState.player.medical.activeInjury = null;
    healthyState.player.medical.totalInjuries = 0;
    const injuryArc = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ic_1_dark_ward')!;
    expect(injuryArc.condition(healthyState)).toBe(false);

    healthyState.player.medical.activeInjury = {
      id: 'inj_1',
      bodyPart: 'hamstring',
      name: '腿筋拉伤',
      severity: 'moderate',
      weeksRemaining: 5,
      totalWeeks: 5,
      canPlayWithInjection: false,
      injectionRiskMultiplier: 2,
      sustainedWeek: 12,
      sustainedSeason: 2025,
    };
    expect(injuryArc.condition(healthyState)).toBe(true);

    const winterState = createMockGameState({ week: 28 });
    winterState.player.currentSeasonStats.appearances = 10;
    winterState.player.currentSeasonStats.starts = 1;
    const winterEvt = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_mg_winter_ultimatum')!;
    expect(winterEvt.condition(winterState)).toBe(true);
  });

  it('enforces oneTime and cooldownSeasons across seasons', () => {
    const state = createMockGameState({ season: 2025, week: 10 });
    const rng = new SeededRNG('COOLDOWN-TEST');
    const dynamic = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_lr_penalty_taker')!;

    state.pendingEvent = dynamic.build(state, rng);
    resolveStoryEventChoice(state, 'share_pk', rng);

    // Same season cooldown entry should be recorded internally
    expect(state.storyArcs['__cd__:dyn_lr_penalty_taker']?.lastTriggeredSeason).toBe(2025);
    // UI summary must hide internal cooldown entries
    expect(getStoryArcSummaries(state).every((s) => !s.meta.arcId.startsWith('__cd__'))).toBe(true);
  });

  it('produces 100% deterministic outcomes for the same seed', () => {
    const s1 = createMockGameState();
    const s2 = createMockGameState();
    const r1 = new SeededRNG('DETERMINISM-999');
    const r2 = new SeededRNG('DETERMINISM-999');

    const e1 = checkAndTriggerWeeklyEvent(s1, r1, { ignoreWeeklyRoll: true });
    const e2 = checkAndTriggerWeeklyEvent(s2, r2, { ignoreWeeklyRoll: true });
    expect(e1?.id).toBe(e2?.id);
    expect(e1?.title).toBe(e2?.title);

    if (e1 && e2) {
      const res1 = resolveStoryEventChoice(s1, e1.choices[0].id, r1);
      const res2 = resolveStoryEventChoice(s2, e2.choices[0].id, r2);
      expect(res1?.summary).toBe(res2?.summary);
      expect(s1.player.morale).toBe(s2.player.morale);
    }
  });
});

describe('Multi-Voice Press Engine & Retirement Biography', () => {
  it('generates clean match press articles across multiple voices', () => {
    const state = createMockGameState();
    const rng = new SeededRNG('PRESS-MATCH');
    const fixture: MatchFixture = state.fixtures[0];
    const result: MatchResult = {
      homeGoals: 3,
      awayGoals: 1,
      manOfTheMatch: true,
      summaryLine: '林晨梅开二度主宰德比。',
      playerStats: {
        minutes: 90,
        started: true,
        rating: 8.9,
        goals: 2,
        assists: 1,
        xg: 1.45,
        xa: 0.62,
        keyPasses: 4,
        dribbles: 5,
        tackles: 2,
        saves: 0,
        yellowCards: 1,
        redCard: false,
        fatigueCost: 14,
        playedWithInjection: false,
      },
    };

    const articles = composeMatchPressArticles(state, fixture, result, rng);
    expect(articles.length).toBe(4);
    const voices = new Set<NewsVoice>(articles.map((a) => a.voice));
    expect(voices).toEqual(new Set(['official', 'tactical', 'ultras', 'tabloid']));

    for (const art of articles) {
      expect(art.outletName).toBe(OUTLET_NAMES[art.voice]);
      assertCleanText(art.headline, `${art.voice}.headline`);
      assertCleanText(art.body, `${art.voice}.body`);
    }

    appendMatchPressNews(state, fixture, result, rng);
    expect(state.news.length).toBe(4);
  });

  it('generates weekly digest, transfer/contract articles, and 4-voice season-end special', () => {
    const state = createMockGameState();
    const rng = new SeededRNG('PRESS-MISC');

    const digest = composeWeeklyDigestArticle(state, rng);
    assertCleanText(digest.headline, 'digest.headline');
    assertCleanText(digest.body, 'digest.body');
    appendWeeklyDigestNews(state, rng);

    const kinds = [
      'transfer',
      'loan',
      'bosman',
      'renewal',
      'collapsed',
      'transfer_request',
      'oath_pledge',
      'oath_broken',
    ] as const;

    for (const kind of kinds) {
      const arts = composeTransferOrContractArticle(
        state,
        {
          kind,
          fromClubName: '海港联队',
          toClubName: '皇家银河',
          feeMillion: 55,
          weeklyWageGross: 180_000,
          years: 5,
          reason: '薪资与核心定位分歧',
        },
        rng,
      );
      expect(arts.length).toBeGreaterThanOrEqual(2);
      for (const a of arts) {
        assertCleanText(a.headline, `${kind}.headline`);
        assertCleanText(a.body, `${kind}.body`);
      }
    }
    appendTransferOrContractNews(state, { kind: 'renewal', toClubName: '海港联队', years: 4 }, rng);

    const summary: SeasonSummaryReport = {
      season: 2025,
      clubName: '海港联队',
      leagueName: '英格兰超级联赛',
      leagueFinish: 2,
      stats: state.player.currentSeasonStats,
      trophiesWon: ['足总杯冠军'],
      individualAwards: ['英超最佳新秀'],
      ovrDelta: 4,
      attributeDeltas: { shooting: 3, pace: 2 },
      traitEvolutions: ['冷血杀手：熟练 → 招牌'],
      narrativeHeadline: '横空出世',
      narrativeBody: '完成了突破性一季。',
    };

    const special = composeSeasonEndSpecial(state, summary, rng);
    expect(special.length).toBe(4);
    expect(new Set(special.map((s) => s.voice))).toEqual(
      new Set(['official', 'tactical', 'ultras', 'tabloid']),
    );
    for (const s of special) {
      assertCleanText(s.headline, `special.${s.voice}.headline`);
      assertCleanText(s.body, `special.${s.voice}.body`);
    }
    appendSeasonEndSpecialNews(state, summary, rng);
    expect(state.news.length).toBeGreaterThanOrEqual(7);
  });

  it('composes an immersive 800-1200 char retirement biography with zero leaks and determinism', () => {
    // Case A: Legend with Ballon d'Or + oathbreaker
    const legend = createMockGameState({ season: 2041, age: 35, ovr: 82 });
    legend.player.birthSeason = 2006;
    legend.player.nationalTeamCaps = 88;
    legend.player.nationalTeamGoals = 46;
    legend.player.retirementReason = '膝盖伤势反复，选择在掌声中体面告别';
    legend.player.medical.totalInjuries = 6;
    legend.player.medical.totalWeeksInjured = 38;
    legend.player.imprints.push({
      id: 'oathbreaker',
      name: '背誓者',
      description: '曾亲吻队徽却转投豪门。',
      polarity: 'negative',
      earnedSeason: 2031,
    });
    legend.trophies.push(
      { id: 'ballon_1', season: 2034, name: '金球奖', competitionType: 'award', clubName: '皇家银河', tier: 'individual' },
      { id: 'ucl_1', season: 2034, name: '欧冠冠军', competitionType: 'ucl', clubName: '皇家银河', tier: 'legendary' },
    );
    legend.seasonHistory = [
      {
        ...legend.player.currentSeasonStats,
        season: 2025,
        age: 19,
        clubName: '海港联队',
        appearances: 30,
        goals: 12,
        assists: 6,
        avgRating: 7.2,
        endOvr: 77,
      },
      {
        ...legend.player.currentSeasonStats,
        season: 2034,
        age: 28,
        clubName: '皇家银河',
        appearances: 44,
        goals: 36,
        assists: 14,
        avgRating: 8.35,
        endOvr: 93,
      },
    ];

    const bio1 = composeRetirementBiography(legend, new SeededRNG('BIO-SEED-1'));
    const bio2 = composeRetirementBiography(legend, new SeededRNG('BIO-SEED-1'));
    expect(bio1).toBe(bio2);
    assertCleanText(bio1, 'legend.bio');
    expect(bio1.length).toBeGreaterThanOrEqual(800);
    expect(bio1.length).toBeLessThanOrEqual(1200);
    expect(bio1).toContain('林晨');
    expect(bio1).toContain('背誓者');
    expect(bio1).toContain('金球奖');

    // Case B: Minimal journeyman career with empty history
    const rookie = createMockGameState({ season: 2028, age: 22, ovr: 68 });
    rookie.player.birthSeason = 2006;
    rookie.seasonHistory = [];
    rookie.relationships = [];
    const bioRookie = composeRetirementBiography(rookie, new SeededRNG('BIO-SEED-2'));
    assertCleanText(bioRookie, 'rookie.bio');
    expect(bioRookie.length).toBeGreaterThanOrEqual(800);
    expect(bioRookie.length).toBeLessThanOrEqual(1200);
  });
});
