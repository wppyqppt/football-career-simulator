import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COUNTRIES_MAP } from '../data/countries';
import { composeRetirementBiography } from '../data/mediaTemplates';
import { getRolesByPosition } from '../data/rolesAndTraits';
import { SeededRNG } from './prng';
import {
  buildCareerMuseum,
  isValidRun2ChallengeHook,
  matchesRun2ChallengeHook,
  sanitizeDisplayCareerMemories,
  sanitizeDisplayCausalEchoes,
  sanitizeDisplayMilestones,
  sanitizeDisplayTrophies,
  sanitizeOptionalDisplayText,
  type CareerMuseumReport,
} from './careerMuseum';
import { retirePlayerCareer } from './gameController';
import { createGameStateFromDraft, createInitialCreationDraft } from './scoutAndCreation';
import type { GameState, Position, SeasonStats } from './types';

function makeFreshState(seed: string, position: Position = 'ST', nationality = 'ENG'): GameState {
  const draft = createInitialCreationDraft('modern', 2025, seed);
  draft.name = '周行远';
  draft.nationality = nationality;
  draft.position = position;
  draft.roleId = getRolesByPosition(position)[0].id;
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  return createGameStateFromDraft(draft, clubId);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function makeSeasonRow(overrides: Partial<SeasonStats>): SeasonStats {
  return {
    season: 2025,
    age: 19,
    clubId: 'ars',
    clubName: '阿森纳',
    leagueId: 'eng_1',
    leagueName: '英超联赛',
    isLoan: false,
    appearances: 30,
    starts: 26,
    minutes: 2300,
    goals: 12,
    assists: 6,
    xg: 10.5,
    xa: 5.2,
    avgRating: 7.15,
    manOfTheMatch: 3,
    yellowCards: 2,
    redCards: 0,
    cleanSheets: 0,
    trophies: [],
    leaguePosition: 6,
    endOvr: 78,
    nationalCaps: 0,
    nationalGoals: 0,
    ...overrides,
  };
}

function assertCleanOutput(report: CareerMuseumReport) {
  const serialized = JSON.stringify(report);
  expect(serialized).not.toContain('[object Object]');
  expect(serialized).not.toMatch(/\bNaN\b/);
  expect(serialized).not.toMatch(/\b(?:-)?Infinity\b/);
  expect(serialized).not.toMatch(/\bundefined\b/);
  expect(report.run2Hooks.length).toBeGreaterThanOrEqual(1);
  expect(report.run2Hooks.length).toBeLessThanOrEqual(2);
  for (const hook of report.run2Hooks) {
    expect(isValidRun2ChallengeHook(hook)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(COUNTRIES_MAP, hook.suggestedNationality)).toBe(true);
    expect(getRolesByPosition(hook.suggestedPosition).length).toBeGreaterThan(0);
  }
  expect(report.timeline.length).toBeLessThanOrEqual(10);
  expect(report.keyPeople.length).toBeLessThanOrEqual(3);
}

describe('careerMuseum (#93 / #94 / #96)', () => {
  it('#93 purity: executes safely on deeply frozen GameState with zero mutation', () => {
    const state = makeFreshState('MUSEUM-FREEZE-01');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '母队';
    state.season = 2029;
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId, clubName, appearances: 28, goals: 9, assists: 4, avgRating: 6.9 }),
      makeSeasonRow({ season: 2027, clubId, clubName, appearances: 34, goals: 18, assists: 7, avgRating: 7.4 }),
      makeSeasonRow({ season: 2029, clubId, clubName, appearances: 22, goals: 7, assists: 3, avgRating: 6.8 }),
    ];
    state.player.retired = true;

    const beforeSnapshot = JSON.stringify(state);
    const frozen = deepFreeze(JSON.parse(beforeSnapshot) as GameState);

    const reportFromFrozen = buildCareerMuseum(frozen);
    const reportFromMutable = buildCareerMuseum(state);

    expect(reportFromFrozen).toEqual(reportFromMutable);
    expect(JSON.stringify(state)).toBe(beforeSnapshot);
    assertCleanOutput(reportFromFrozen);
  });

  it('#93 determinism: byte-for-byte identical across repeated calls and JSON round-trip', () => {
    const state = makeFreshState('MUSEUM-DET-01');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '俱乐部';
    state.season = 2032;
    state.seasonHistory = [
      makeSeasonRow({ season: 2026, clubId, clubName, appearances: 32, goals: 11, assists: 8, avgRating: 7.05 }),
      makeSeasonRow({ season: 2030, clubId, clubName, appearances: 36, goals: 20, assists: 9, avgRating: 7.55 }),
    ];
    state.trophies = [
      { id: 'tr_1', season: 2030, name: '英超联赛冠军', competitionType: 'league', clubName, tier: 'major' },
    ];
    state.player.careerMemories = [
      {
        id: 'mem_1',
        fixtureId: 'fx_final',
        season: 2030,
        week: 44,
        competitionId: 'cup_ENG',
        competitionName: '足总杯',
        opponentId: 'che',
        opponentName: '切尔西',
        minute: 88,
        tag: 'final_winner',
        scoreline: '2-1',
        headline: '第88分钟门前绝杀',
        importance: 5,
        consequenceIds: [],
      },
    ];
    state.player.retired = true;

    const run1 = JSON.stringify(buildCareerMuseum(state));
    const roundTripped = JSON.parse(JSON.stringify(state)) as GameState;
    const run2 = JSON.stringify(buildCareerMuseum(roundTripped));

    expect(run1).toBe(run2);
    assertCleanOutput(JSON.parse(run1) as CareerMuseumReport);
  });

  it('#93 fog-of-war: source and output never touch hidden attributes, internal odds, or RNG', () => {
    const sourcePath = path.resolve(process.cwd(), 'src/engine/careerMuseum.ts');
    const sourceText = fs.readFileSync(sourcePath, 'utf-8');

    expect(sourceText).not.toMatch(/\.hidden\b/);
    expect(sourceText).not.toMatch(/\btierErrorOffset\b/);
    expect(sourceText).not.toMatch(/\bstandingScore\b/);
    expect(sourceText).not.toMatch(/\binternalSuccessProb\b/);
    expect(sourceText).not.toMatch(/\binjuryProneness\b/);
    expect(sourceText).not.toMatch(/\bMath\.random\b/);
    expect(sourceText).not.toMatch(/\bDate\.now\b/);
    expect(sourceText).not.toMatch(/\bSeededRNG\b/);

    const state = makeFreshState('MUSEUM-FOG-01');
    state.player.hidden.pa = 97;
    state.player.hidden.injuryProneness = 19;
    state.player.scoutReport.tierErrorOffset = -1;
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    const out = JSON.stringify(report);
    expect(out).not.toContain('97');
    expect(out).not.toContain('%');
    expect(out).not.toContain('tierErrorOffset');
    expect(out).not.toContain('standingScore');
    expect(out).not.toContain('internalSuccessProb');
    assertCleanOutput(report);
  });

  it('#94 zero-trophy ordinary hero (one-club loyalist): dignified epitaph grounded in real club & people', () => {
    const state = makeFreshState('MUSEUM-HERO-01', 'CM', 'ENG');
    const clubId = state.player.clubId;
    const club = state.world.clubs[clubId];
    const clubName = club?.name ?? '诺丁汉森林';
    const stadiumName = club?.stadiumName ?? '';

    state.season = 2034;
    state.player.age = 31;
    state.player.imprints = [
      { id: 'loyal_totem', name: '忠诚图腾', description: '一人一城', polarity: 'positive', earnedSeason: 2030, clubId, clubName },
    ];
    state.player.lockerRoom.tier = 'captain';
    state.player.lockerRoom.fanApproval = 92;
    state.seasonHistory = Array.from({ length: 10 }, (_, idx) =>
      makeSeasonRow({
        season: 2025 + idx,
        age: 19 + idx,
        clubId,
        clubName,
        appearances: 32,
        starts: 30,
        minutes: 2700,
        goals: 4,
        assists: 7,
        avgRating: 7.0 + (idx === 5 ? 0.45 : 0),
        endOvr: 76 + Math.min(4, idx),
      }),
    );
    state.trophies = [];
    state.world.managers['mgr_loyal_boss'] = {
      id: 'mgr_loyal_boss',
      name: '亚历克斯·莫里斯',
      nationality: 'ENG',
      age: 56,
      reputation: 72,
      tacticalStyle: 'balanced',
      preferredFormation: '4-3-3',
      youthTrust: 80,
      strictness: 60,
      currentClubId: clubId,
      trustInPlayer: 92,
      seasonsWorkedTogether: 7,
      relationshipTag: '恩师',
      formerClubIds: [],
      workedWithPlayer: true,
    };
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.ordinaryHeroTitle).toContain('无冕');
    expect(report.epitaph).toContain(clubName);
    expect(report.epitaph).toContain('320');
    expect(report.whoRemembersMe).toContain(clubName);
    if (stadiumName) {
      expect(report.whoRemembersMe).toContain(stadiumName);
    }
    expect(report.whoRemembersMe).toContain('亚历克斯·莫里斯');
    expect(report.whatILeftBehind).toContain('320');
    expect(report.honestRegrets.some((r) => r.includes('未捧起') || r.includes('冠军'))).toBe(true);
    expect(report.run2Hooks.some((h) => h.id === 'run2_crown_hunter')).toBe(true);
    expect(report.careerAvgRatingLabel).not.toBe('—');
  });

  it('#94 zero-trophy injury comeback & GK footnotes render honestly', () => {
    const state = makeFreshState('MUSEUM-GK-01', 'GK', 'GER');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '俱乐部';
    state.season = 2030;
    state.player.medical.totalInjuries = 4;
    state.player.medical.totalWeeksInjured = 26;
    state.player.medical.injectionsTaken = 2;
    state.seasonHistory = [
      makeSeasonRow({
        season: 2025,
        clubId,
        clubName,
        appearances: 25,
        goals: 0,
        assists: 0,
        cleanSheets: 11,
        avgRating: 7.1,
      }),
      makeSeasonRow({
        season: 2028,
        clubId,
        clubName,
        appearances: 30,
        goals: 0,
        assists: 0,
        cleanSheets: 14,
        avgRating: 7.2,
      }),
    ];
    state.trophies = [];
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.ordinaryHeroTitle).toContain('伤病');
    expect(report.humanFootnotes.some((f) => f.label === '门线零封' && f.value === '25 场')).toBe(true);
    expect(report.humanFootnotes.some((f) => f.note.includes('封闭针'))).toBe(true);
    expect(report.run2Hooks.some((h) => h.id === 'run2_iron_longevity')).toBe(true);
  });

  it('#94 zero-appearance immediate retirement returns "—" rating and fabricates nothing', () => {
    const fresh = makeFreshState('MUSEUM-ZERO-01');
    const { state } = retirePlayerCareer(fresh, '因家庭原因提前告别绿茵');

    // Clear relationships to simulate completely empty zero-match archive
    state.relationships = [];
    Object.values(state.world.managers).forEach((m) => {
      m.workedWithPlayer = false;
    });
    state.trophies = [];
    state.milestones = [];
    state.player.careerMemories = [];
    state.causalEchoes = [];

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.careerAvgRatingLabel).toBe('—');
    expect(report.careerAvgRatingLabel).not.toBe('6.60');
    expect(report.timeline).toHaveLength(0);
    expect(report.keyPeople).toHaveLength(0);
    expect(report.honestRegrets.length).toBeGreaterThanOrEqual(1);
    expect(report.honestRegrets.join('')).not.toContain('点球');
    expect(report.honestRegrets.join('')).not.toContain('奖杯');
    expect(report.run2Hooks[0].id).toBe('run2_first_whistle');
  });

  it('#94 legend multi-club + national team + World Cup: caps timeline at 10 (chronological) and keyPeople at 3', () => {
    const state = makeFreshState('MUSEUM-LEGEND-01', 'ST', 'ARG');
    state.season = 2040;
    state.player.age = 34;
    state.player.nationalTeamCaps = 112;
    state.player.nationalTeamGoals = 68;
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'riv', clubName: '河床', appearances: 30, goals: 14, assists: 5, avgRating: 7.2, endOvr: 77 }),
      makeSeasonRow({ season: 2028, clubId: 'fcb', clubName: '巴塞罗那', appearances: 48, goals: 35, assists: 14, avgRating: 8.1, endOvr: 92 }),
      makeSeasonRow({ season: 2033, clubId: 'mci', clubName: '曼城', appearances: 44, goals: 29, assists: 11, avgRating: 7.9, endOvr: 90 }),
      makeSeasonRow({ season: 2038, clubId: 'mia', clubName: '迈阿密国际', appearances: 28, goals: 16, assists: 10, avgRating: 7.4, endOvr: 82 }),
    ];
    state.trophies = [
      { id: 't_wc', season: 2030, name: '世界杯冠军', competitionType: 'world_cup', clubName: '阿根廷', tier: 'legendary' },
      { id: 't_bd1', season: 2029, name: '金球奖', competitionType: 'award', clubName: '巴塞罗那', tier: 'individual' },
      { id: 't_ucl', season: 2028, name: '欧冠冠军', competitionType: 'ucl', clubName: '巴塞罗那', tier: 'legendary' },
      { id: 't_ll1', season: 2028, name: '西甲冠军', competitionType: 'league', clubName: '巴塞罗那', tier: 'major' },
      { id: 't_ll2', season: 2029, name: '西甲冠军', competitionType: 'league', clubName: '巴塞罗那', tier: 'major' },
      { id: 't_epl', season: 2033, name: '英超冠军', competitionType: 'league', clubName: '曼城', tier: 'major' },
      { id: 't_cup1', season: 2027, name: '国王杯', competitionType: 'domestic_cup', clubName: '巴塞罗那', tier: 'minor' },
    ];
    state.milestones = Array.from({ length: 8 }, (_, i) => ({
      season: 2025 + i * 2,
      week: 10 + i,
      title: `里程碑节点 ${i + 1}`,
      detail: `第 ${i + 1} 个真实生涯刻度`,
      category: 'record' as const,
    }));

    // Add unrelated world manager who never worked with player
    state.world.managers['mgr_unrelated'] = {
      id: 'mgr_unrelated',
      name: '无关路人主帅',
      nationality: 'ITA',
      age: 50,
      reputation: 90,
      tacticalStyle: 'catenaccio',
      preferredFormation: '3-5-2',
      youthTrust: 40,
      strictness: 80,
      currentClubId: 'juv',
      trustInPlayer: 50,
      seasonsWorkedTogether: 0,
      relationshipTag: '中立',
      formerClubIds: [],
      workedWithPlayer: false,
    };

    // Add transformed mentor->manager (should merge into 1 entry!)
    state.world.managers['mgr_promoted_mentor'] = {
      id: 'mgr_promoted_mentor',
      name: '哈维尔·萨拉',
      nationality: 'ARG',
      age: 42,
      reputation: 68,
      tacticalStyle: 'tiki_taka',
      preferredFormation: '4-3-3',
      youthTrust: 85,
      strictness: 55,
      currentClubId: 'riv',
      trustInPlayer: 90,
      seasonsWorkedTogether: 2,
      relationshipTag: '恩师',
      formerClubIds: [],
      workedWithPlayer: true,
    };
    state.relationships = [
      {
        id: 'npc_mentor_1',
        name: '哈维尔·萨拉',
        nationality: 'ARG',
        age: 38,
        position: 'CM',
        clubId: 'riv',
        clubName: '河床',
        type: 'mentor',
        ovr: 76,
        affinity: 88,
        intensity: 65,
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        historyNotes: ['黄昏陪你加练任意球的老大哥。'],
        firstMetSeason: 2025,
        retiredToManagerId: 'mgr_promoted_mentor',
      },
      {
        id: 'npc_rival_1',
        name: '卡洛斯·费雷尔',
        nationality: 'BRA',
        age: 33,
        position: 'CB',
        clubId: 'rma',
        clubName: '皇家马德里',
        type: 'rival_league',
        ovr: 89,
        affinity: -35,
        intensity: 90,
        headToHeadMatches: 18,
        playerWins: 10,
        npcWins: 5,
        playerGoalsAgainst: 9,
        npcGoalsAgainst: 2,
        historyNotes: ['十年德比死敌。'],
        firstMetSeason: 2027,
      },
      {
        id: 'npc_ally_1',
        name: '莱昂·席尔瓦',
        nationality: 'BRA',
        age: 32,
        position: 'CAM',
        clubId: 'fcb',
        clubName: '巴塞罗那',
        type: 'ally',
        ovr: 86,
        affinity: 75,
        intensity: 40,
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        historyNotes: ['最佳搭档。'],
        firstMetSeason: 2028,
      },
    ];
    state.causalEchoes = [
      {
        id: 'causal_mentor_becomes_manager:promote:npc_mentor_1',
        chainId: 'causal_mentor_becomes_manager',
        title: '老将挂靴执教',
        originSummary: '昔日更衣室导师',
        echoSummary: '哈维尔·萨拉挂靴后走上了场边教练席。',
        sourceSeason: 2025,
        triggeredSeason: 2031,
        triggeredWeek: 52,
        sourceNpcId: 'npc_mentor_1',
        sourceNpcName: '哈维尔·萨拉',
        consequenceManagerId: 'mgr_promoted_mentor',
      },
    ];
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.ordinaryHeroTitle).toContain('传奇');
    expect(report.timeline).toHaveLength(10);
    for (let i = 1; i < report.timeline.length; i++) {
      const prev = report.timeline[i - 1];
      const curr = report.timeline[i];
      expect(prev.season < curr.season || (prev.season === curr.season && prev.week <= curr.week)).toBe(true);
    }

    expect(report.keyPeople.length).toBeLessThanOrEqual(3);
    expect(report.keyPeople.some((p) => p.name === '无关路人主帅')).toBe(false);
    // Mentor -> Manager merged into exactly 1 entry
    const mentorEntries = report.keyPeople.filter((p) => p.name === '哈维尔·萨拉');
    expect(mentorEntries).toHaveLength(1);
    expect(mentorEntries[0].roleLabel).toContain('转型主帅');
    expect(report.run2Hooks.some((h) => h.id === 'run2_one_club')).toBe(true);
  });

  it('#94 redeemed penalty miss MUST NOT enter honestRegrets and MUST appear in turningPoints', () => {
    const state = makeFreshState('MUSEUM-REDEEM-01');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '俱乐部';
    state.season = 2031;
    state.seasonHistory = [
      makeSeasonRow({ season: 2026, clubId, clubName, appearances: 34, goals: 15, assists: 5, avgRating: 7.2 }),
      makeSeasonRow({ season: 2029, clubId, clubName, appearances: 36, goals: 21, assists: 6, avgRating: 7.6 }),
    ];
    state.trophies = [
      { id: 't_1', season: 2029, name: '足总杯冠军', competitionType: 'domestic_cup', clubName, tier: 'major' },
    ];
    state.player.careerMemories = [
      {
        id: 'mem_miss',
        fixtureId: 'fx_miss',
        season: 2026,
        week: 40,
        competitionId: 'cup_ENG',
        competitionName: '足总杯',
        opponentId: 'che',
        opponentName: '切尔西',
        minute: 90,
        tag: 'penalty_miss',
        scoreline: '1-2',
        headline: '罚失关键点球',
        importance: 5,
        consequenceIds: [],
      },
      {
        id: 'mem_redeem',
        fixtureId: 'fx_redeem',
        season: 2029,
        week: 44,
        competitionId: 'cup_ENG',
        competitionName: '足总杯',
        opponentId: 'che',
        opponentName: '切尔西',
        minute: 89,
        tag: 'penalty_redemption',
        scoreline: '2-1',
        headline: '稳稳罚入绝杀点球',
        importance: 5,
        consequenceIds: [],
      },
    ];
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.honestRegrets.join('')).not.toContain('失点');
    expect(report.honestRegrets.join('')).not.toContain('点球');
    expect(report.turningPoints.some((tp) => tp.includes('点球救赎'))).toBe(true);
    expect(report.regretResolutionNote).toContain('救赎');
    expect(report.run2Hooks.some((h) => h.id === 'run2_penalty_vow')).toBe(false);
  });

  it('#94 unredeemed penalty miss MUST enter honestRegrets and trigger penalty Run2 hook', () => {
    const state = makeFreshState('MUSEUM-UNREDEEM-01');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '俱乐部';
    state.season = 2031;
    state.seasonHistory = [
      makeSeasonRow({ season: 2027, clubId, clubName, appearances: 30, goals: 14, assists: 5, avgRating: 7.1 }),
      makeSeasonRow({ season: 2030, clubId, clubName, appearances: 31, goals: 16, assists: 4, avgRating: 7.2 }),
    ];
    state.player.careerMemories = [
      {
        id: 'mem_old_redeem',
        fixtureId: 'fx_old_r',
        season: 2027,
        week: 20,
        competitionId: 'eng_1',
        competitionName: '英超联赛',
        opponentId: 'liv',
        opponentName: '利物浦',
        minute: 75,
        tag: 'penalty_redemption',
        scoreline: '2-1',
        headline: '早年罚中点球',
        importance: 4,
        consequenceIds: [],
      },
      {
        id: 'mem_later_miss',
        fixtureId: 'fx_later_m',
        season: 2030,
        week: 44,
        competitionId: 'ucl',
        competitionName: '欧冠决赛',
        opponentId: 'rma',
        opponentName: '皇家马德里',
        minute: 88,
        tag: 'penalty_miss',
        scoreline: '0-1',
        headline: '决赛罚失点球',
        importance: 5,
        consequenceIds: [],
      },
    ];
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    expect(report.honestRegrets.some((r) => r.includes('失点') && r.includes('皇家马德里'))).toBe(true);
    expect(report.run2Hooks[0].id).toBe('run2_penalty_vow');
  });

  it('#96 prototype safety & corrupted nested fields never throw or leak bad strings', () => {
    const poisoned = {
      saveId: 'corrupt',
      season: Number.NaN,
      week: Number.POSITIVE_INFINITY,
      player: {
        name: '林远',
        nationality: '__proto__',
        position: 'constructor',
        clubId: 'toString',
        lastClubId: 'prototype',
        age: Number.NaN,
        birthSeason: Number.POSITIVE_INFINITY,
        ovr: Number.NaN,
        nationalTeamCaps: Number.NaN,
        nationalTeamGoals: Number.POSITIVE_INFINITY,
        medical: { totalInjuries: 'bad', totalWeeksInjured: Number.NaN, injectionsTaken: {} },
        imprints: [null, { id: '__proto__', name: {} }],
        lockerRoom: { tier: 'captain', fanApproval: Number.NaN },
        careerMemories: [
          null,
          { tag: 'final_winner', season: Number.NaN, week: -5, opponentName: {}, headline: 'NaN [object Object] 绝杀' },
        ],
      },
      world: {
        clubs: { ars: { id: 'ars', name: '阿森纳' } },
        managers: {
          __proto__: { name: 'BAD' },
          constructor: { name: 'BAD' },
          toString: { name: 'BAD', workedWithPlayer: true },
        },
        internationalTournament: { type: 'world_cup', calledUp: true, playerMatches: Number.NaN },
      },
      relationships: [
        null,
        { id: '__proto__', name: 'Evil', type: 'mentor' },
        { id: 'constructor', name: 'Evil2', type: 'ally' },
        { id: 'toString', name: 'Evil3', type: 'ally' },
        { id: 'valid_rel', name: '正常老友', clubId: 'toString', type: 'ally', affinity: Number.NaN, historyNotes: [{}] },
      ],
      seasonHistory: [
        null,
        'oops',
        {
          season: 2025,
          clubId: '__proto__',
          clubName: '正常俱乐部 constructor 展示名',
          appearances: 20,
          starts: 100,
          minutes: Number.POSITIVE_INFINITY,
          goals: 5,
          assists: Number.NaN,
          avgRating: Number.NaN,
          endOvr: Number.POSITIVE_INFINITY,
        },
      ],
      trophies: [
        null,
        { id: '__proto__', season: Number.NaN, name: '超级杯', clubName: {}, tier: 'bogus' },
      ],
      milestones: [
        null,
        { season: 2025, week: 999, title: 'A'.repeat(400), detail: {}, category: 'record' },
      ],
      causalEchoes: [
        null,
        {
          id: 'echo_bad',
          chainId: 'not_a_chain',
          title: 'Bad',
          echoSummary: 'Bad',
        },
        {
          id: 'echo_good',
          chainId: 'causal_academy_letter',
          title: '青训来信',
          echoSummary: '老教练寄来信件，提到 Infinity undefined [object Object] 仍记得你的名字。',
          sourceSeason: 2025,
          triggeredSeason: 2028,
          triggeredWeek: 12,
          sourceNpcId: 'toString',
          sourceNpcName: '老教练',
        },
      ],
    } as unknown as GameState;

    const report = buildCareerMuseum(poisoned);
    assertCleanOutput(report);

    // Normal display text preserved
    expect(report.playerName).toBe('林远');
    expect(report.whoRemembersMe).toContain('正常俱乐部 constructor 展示名');
    expect(report.careerAvgRatingLabel).toBe('—'); // avgRating was NaN so no valid rated apps
    // Prototype keys excluded from keyPeople
    expect(report.keyPeople.some((p) => p.name === 'Evil' || p.name === 'Evil2' || p.name === 'Evil3')).toBe(false);
    expect(report.keyPeople.some((p) => p.name === '正常老友')).toBe(true);
    // Long milestone title safely truncated
    const msMoment = report.timeline.find((m) => m.title.startsWith('AAAA'));
    if (msMoment) {
      expect(msMoment.title.length).toBeLessThanOrEqual(72);
    }
  });

  it('isValidRun2ChallengeHook validates positive and rejects malformed / prototype inputs', () => {
    const valid = {
      id: 'run2_crown_hunter',
      title: '逐冠挑战',
      tagline: '向最高领奖台发起冲击。',
      inspirationNote: '上一世遗憾无冠。',
      suggestedMode: 'modern' as const,
      suggestedStartYear: 2025,
      suggestedPosition: 'ST' as Position,
      suggestedNationality: 'ENG',
      seedTag: 'RUN2-CROWN-HUNTER',
    };
    expect(isValidRun2ChallengeHook(valid)).toBe(true);

    const invalidCases: unknown[] = [
      null,
      undefined,
      [],
      'str',
      { ...valid, id: '__proto__' },
      { ...valid, id: 'constructor' },
      { ...valid, id: 'toString' },
      { ...valid, suggestedPosition: '__proto__' },
      { ...valid, suggestedPosition: 'SWEEPER' },
      { ...valid, suggestedNationality: 'ZZZ' },
      { ...valid, suggestedNationality: 'constructor' },
      { ...valid, suggestedMode: 'historical' },
      { ...valid, suggestedStartYear: 2024 },
      { ...valid, suggestedStartYear: 2099 },
      { ...valid, suggestedStartYear: 2025.5 },
      { ...valid, suggestedStartYear: Number.NaN },
      { ...valid, seedTag: 'bad tag!' },
      { ...valid, title: '含有 [object Object]' },
      { ...valid, tagline: 'NaN' },
      { ...valid, inspirationNote: '   ' },
    ];

    for (const c of invalidCases) {
      expect(isValidRun2ChallengeHook(c)).toBe(false);
    }
  });

  it('P2-01 timeline never fabricates exact weeks or emits weeks beyond 2029 W6 retirement date', () => {
    const playtestPath = path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
    const envelope = JSON.parse(fs.readFileSync(playtestPath, 'utf-8')) as { state?: GameState } & GameState;
    const rawSave = envelope.state ?? envelope;
    const { state } = retirePlayerCareer(rawSave, '在 2029 W6 提前挂靴');
    expect(state.season).toBe(2029);
    expect(state.week).toBe(6);

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    for (const moment of report.timeline) {
      expect(
        moment.season < 2029 || (moment.season === 2029 && moment.week <= 6),
      ).toBe(true);
      if (['首秀启程', '巅峰赛季', '终章谢幕', '捧杯时刻', '世界之巅', '至高荣誉', '个人荣光'].includes(moment.tag)) {
        expect(moment.hasExactWeek).toBe(false);
      }
    }

    // Explicit test with future-dated milestone in 2029 W40 and finale in 2029
    state.milestones.push({
      season: 2029,
      week: 40,
      title: '异常未来周次节点',
      detail: '不应标记为精确周次',
      category: 'record',
    });
    const reportWithFuture = buildCareerMuseum(state);
    const futureNode = reportWithFuture.timeline.find((m) => m.title === '异常未来周次节点');
    if (futureNode) {
      expect(futureNode.week).toBeLessThanOrEqual(6);
      expect(futureNode.hasExactWeek).toBe(false);
    }
  });

  it('P2-03 out-of-order 4-entry penalty sequence [redeemA, missB, missA, redeemB] pairs strictly forward in time', () => {
    const state = makeFreshState('MUSEUM-PEN-ORDER-01');
    const clubId = state.player.clubId;
    const clubName = state.world.clubs[clubId]?.name ?? '俱乐部';
    state.season = 2031;
    state.week = 20;
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId, clubName, appearances: 30, goals: 10, assists: 5, avgRating: 7.0 }),
      makeSeasonRow({ season: 2030, clubId, clubName, appearances: 32, goals: 14, assists: 6, avgRating: 7.3 }),
    ];
    // Intentionally scrambled order: [救赎A (2026), 失点B (2029), 失点A (2025), 救赎B (2030)]
    state.player.careerMemories = [
      {
        id: 'mem_redeem_a',
        fixtureId: 'fx_ra',
        season: 2026,
        week: 30,
        competitionId: 'eng_1',
        competitionName: '英超联赛',
        opponentId: 'opp_ra',
        opponentName: '救赎A队',
        minute: 82,
        tag: 'penalty_redemption',
        scoreline: '2-1',
        headline: '第一次点球救赎',
        importance: 4,
        consequenceIds: [],
      },
      {
        id: 'mem_miss_b',
        fixtureId: 'fx_mb',
        season: 2029,
        week: 40,
        competitionId: 'cup_ENG',
        competitionName: '足总杯',
        opponentId: 'opp_mb',
        opponentName: '失点B队',
        minute: 88,
        tag: 'penalty_miss',
        scoreline: '1-2',
        headline: '第二次关键失点',
        importance: 5,
        consequenceIds: [],
      },
      {
        id: 'mem_miss_a',
        fixtureId: 'fx_ma',
        season: 2025,
        week: 20,
        competitionId: 'eng_1',
        competitionName: '英超联赛',
        opponentId: 'opp_ma',
        opponentName: '失点A队',
        minute: 75,
        tag: 'penalty_miss',
        scoreline: '0-1',
        headline: '第一次失点',
        importance: 3,
        consequenceIds: [],
      },
      {
        id: 'mem_redeem_b',
        fixtureId: 'fx_rb',
        season: 2030,
        week: 44,
        competitionId: 'cup_ENG',
        competitionName: '足总杯',
        opponentId: 'opp_rb',
        opponentName: '救赎B队',
        minute: 90,
        tag: 'penalty_redemption',
        scoreline: '3-2',
        headline: '第二次绝杀救赎',
        importance: 5,
        consequenceIds: [],
      },
    ];
    state.player.retired = true;

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    const redemptionTp = report.turningPoints.find((tp) => tp.includes('点球救赎'));
    expect(redemptionTp).toBeDefined();
    expect(redemptionTp).toContain('2029/30');
    expect(redemptionTp).toContain('失点B队');
    expect(redemptionTp).toContain('2030/31');
    expect(redemptionTp).toContain('救赎B队');
    expect(redemptionTp).not.toContain('救赎A队');
    expect(report.honestRegrets.join('')).not.toContain('失点');
  });

  it('shared helpers enforce strict Run2 equality and sanitize display records safely', () => {
    const auth = {
      id: 'run2_crown_hunter',
      title: '逐冠之旅',
      tagline: '向最高领奖台发起冲击。',
      inspirationNote: '上一世无冠。',
      suggestedMode: 'modern' as const,
      suggestedStartYear: 2025,
      suggestedPosition: 'ST' as Position,
      suggestedNationality: 'ENG',
      seedTag: 'RUN2-CROWN-HUNTER',
    };
    expect(matchesRun2ChallengeHook({ ...auth }, auth)).toBe(true);
    expect(matchesRun2ChallengeHook({ ...auth, suggestedPosition: 'GK' }, auth)).toBe(false);
    expect(matchesRun2ChallengeHook({ ...auth, title: '被篡改标题' }, auth)).toBe(false);
    expect(matchesRun2ChallengeHook({ ...auth, seedTag: 'TAMPERED-TAG' }, auth)).toBe(false);

    expect(sanitizeOptionalDisplayText('  退役文案 NaN [object Object] \n\n\n结尾 ')).toBe('退役文案\n\n结尾');
    expect(sanitizeOptionalDisplayText({ text: 'bad' })).toBeNull();
    expect(sanitizeOptionalDisplayText(123)).toBeNull();
    expect(sanitizeOptionalDisplayText('   ')).toBeNull();

    const trophies = sanitizeDisplayTrophies([
      null,
      { id: '__proto__', season: 2026, name: 'Bad', clubName: 'Club' },
      { id: 't_bad_season', season: Number.NaN, name: 'Bad', clubName: 'Club' },
      { id: 't_bad_club', season: 2026, name: '联赛杯', clubName: {} },
      { id: 't_ok', season: 2026, name: '英超冠军', competitionType: 'league', clubName: '阿森纳', tier: 'major' },
      { id: 't_ok', season: 2026, name: '重复', competitionType: 'league', clubName: '阿森纳', tier: 'major' },
    ]);
    expect(trophies).toHaveLength(1);
    expect(trophies[0].id).toBe('t_ok');

    const milestones = sanitizeDisplayMilestones([
      null,
      { season: 2026, week: 53, title: '越界周次', detail: 'bad', category: 'record' },
      { season: 2026, week: 10, title: '正常节点', detail: '真实发生', category: '__proto__' },
      { season: 2026, week: 12, title: '坏细节', detail: {}, category: 'debut' },
    ]);
    expect(milestones).toHaveLength(1);
    expect(milestones[0].category).toBe('record');

    const echoes = sanitizeDisplayCausalEchoes([
      null,
      { id: 'e_bad', chainId: 'invalid', title: 'X', echoSummary: 'Y', sourceSeason: 2025, triggeredSeason: 2026, triggeredWeek: 5 },
      {
        id: 'e_ok',
        chainId: 'causal_academy_letter',
        title: '青训来信',
        originSummary: '昔日起点',
        echoSummary: '老教练来信致意。',
        choiceLabel: { bad: true },
        sourceSeason: 2025,
        triggeredSeason: 2028,
        triggeredWeek: 10,
      },
    ]);
    expect(echoes).toHaveLength(1);
    expect(echoes[0].choiceLabel).toBeUndefined();

    const mems = sanitizeDisplayCareerMemories([
      null,
      { id: 'm_bad', tag: 'unknown', season: 2025, week: 1, competitionName: 'X', opponentName: 'Y', headline: 'Z' },
      {
        id: 'm_ok',
        fixtureId: 'fx_1',
        tag: 'final_winner',
        season: 2028,
        week: 44,
        competitionName: '足总杯',
        opponentName: '切尔西',
        scoreline: '2-1',
        headline: '决赛绝杀',
        minute: 88,
        importance: 5,
        consequenceIds: ['__proto__', 'c1'],
      },
    ]);
    expect(mems).toHaveLength(1);
    expect(mems[0].consequenceIds).toEqual(['c1']);
  });

  it('Round2 R2-P2-01 & R2-P2-02: missing season never earns hasExactWeek & same-week multi-penalty regrets pick latest minute', () => {
    const state = makeFreshState('R2-P2-01-02');
    state.seasonHistory = [
      makeSeasonRow({ season: 2028, age: 21, appearances: 30, goals: 12, assists: 5, avgRating: 7.1 }),
    ];
    state.season = 2029;
    state.week = 10;
    state.player.retired = true;

    // R2-P2-01: milestone / memory / echo missing valid season MUST have hasExactWeek === false
    state.milestones = [
      { season: undefined as unknown as number, week: 2, title: 'NO_SEASON_MS', detail: '缺赛季里程碑', category: 'debut' },
    ];
    state.player.careerMemories = [
      {
        id: 'mem_no_season',
        fixtureId: 'fx_ns',
        season: Number.NaN,
        week: 3,
        competitionId: 'eng_1',
        competitionName: '英超',
        opponentId: 'che',
        opponentName: '切尔西',
        minute: 40,
        tag: 'final_winner',
        scoreline: '1-0',
        headline: 'NO_SEASON_MEM',
        importance: 5,
        consequenceIds: [],
      },
      // R2-P2-02: same-week 2028 W2 multi-penalty sequence out of order:
      // 60' miss vs team60 -> 70' redemption vs team70 -> 80' miss vs team80
      // Unredeemed regret MUST be team80 (80'), NEVER team60 (60')!
      {
        id: 'mem_m60',
        fixtureId: 'fx_m60',
        season: 2028,
        week: 2,
        competitionId: 'eng_1',
        competitionName: '联赛杯',
        opponentId: 't60',
        opponentName: 'team60',
        minute: 60,
        tag: 'penalty_miss',
        scoreline: '0-1',
        headline: '60分失点',
        importance: 4,
        consequenceIds: [],
      },
      {
        id: 'mem_m80',
        fixtureId: 'fx_m80',
        season: 2028,
        week: 2,
        competitionId: 'eng_1',
        competitionName: '联赛杯',
        opponentId: 't80',
        opponentName: 'team80',
        minute: 80,
        tag: 'penalty_miss',
        scoreline: '1-2',
        headline: '80分再失点',
        importance: 4,
        consequenceIds: [],
      },
      {
        id: 'mem_r70',
        fixtureId: 'fx_r70',
        season: 2028,
        week: 2,
        competitionId: 'eng_1',
        competitionName: '联赛杯',
        opponentId: 't70',
        opponentName: 'team70',
        minute: 70,
        tag: 'penalty_redemption',
        scoreline: '1-1',
        headline: '70分救赎',
        importance: 4,
        consequenceIds: [],
      },
    ];
    state.causalEchoes = [
      {
        id: 'echo_no_season',
        chainId: 'causal_academy_letter',
        title: 'NO_SEASON_ECHO',
        originSummary: '青训起点',
        echoSummary: '缺触发赛季的因果回响。',
        sourceSeason: 2025,
        triggeredSeason: undefined as unknown as number,
        triggeredWeek: 4,
      },
    ];

    const report = buildCareerMuseum(state);
    assertCleanOutput(report);

    for (const title of ['NO_SEASON_MS', 'NO_SEASON_MEM', 'NO_SEASON_ECHO']) {
      const node = report.timeline.find((m) => m.title.includes(title));
      if (node) {
        expect(node.hasExactWeek, `${title} hasExactWeek`).toBe(false);
      }
    }
    expect(report.honestRegrets.some((r) => r.includes('team80'))).toBe(true);
    expect(report.honestRegrets.some((r) => r.includes('team60'))).toBe(false);
  });

  it('Wave 9D-2 (#100): embeds emergentPath, contrasting Run-2 hooks, and biography reflection within 800..1200 chars', () => {
    // 1. One-club icon legend -> contrasting elite nomad hook
    const oci = makeFreshState('MUSEUM-PATH-OCI', 'CM', 'ENG');
    const clubId = oci.player.clubId;
    const clubName = oci.world.clubs[clubId]?.name ?? '母队';
    oci.season = 2033;
    oci.player.age = 30;
    oci.player.formerClubIds = [];
    oci.seasonHistory = Array.from({ length: 8 }, (_, idx) =>
      makeSeasonRow({
        season: 2025 + idx,
        age: 19 + idx,
        clubId,
        clubName,
        leagueId: oci.world.clubs[clubId]?.leagueId ?? 'eng_1',
        appearances: 30,
        goals: 6,
        assists: 8,
        avgRating: 7.25,
      }),
    );
    oci.trophies = [
      { id: 't_oci_1', season: 2030, name: '英超冠军', competitionType: 'league', clubName, tier: 'major' },
    ];
    oci.player.retired = true;

    const ociReport = buildCareerMuseum(oci);
    assertCleanOutput(ociReport);
    expect(ociReport.emergentPath.pathId).toBe('one_club_icon');
    expect(ociReport.emergentPath.stage).toBe('legend');
    const ociHook = ociReport.run2Hooks.find((h) => h.id === 'hook_path_elite_nomad');
    expect(ociHook).toBeDefined();
    expect(isValidRun2ChallengeHook(ociHook)).toBe(true);
    expect(matchesRun2ChallengeHook({ ...ociHook! }, ociHook!)).toBe(true);

    const ociBio = composeRetirementBiography(oci, new SeededRNG(42));
    expect(ociBio.length).toBeGreaterThanOrEqual(800);
    expect(ociBio.length).toBeLessThanOrEqual(1200);
    expect(ociBio).toContain('一人一城 · 永恒图腾');
    expect(ociBio).not.toMatch(/\[object Object\]|\bNaN\b|\bundefined\b/);

    // 2. Elite nomad legend -> contrasting one-club icon hook
    const nomad = makeFreshState('MUSEUM-PATH-NOMAD', 'ST', 'ESP');
    nomad.world.clubs['c_e1'] = { ...nomad.world.clubs[nomad.player.clubId], id: 'c_e1', name: '马德里白军', leagueId: 'esp_1', reputation: 92 };
    nomad.world.clubs['c_e2'] = { ...nomad.world.clubs[nomad.player.clubId], id: 'c_e2', name: '伦敦蓝军', leagueId: 'eng_1', reputation: 88 };
    nomad.world.clubs['c_e3'] = { ...nomad.world.clubs[nomad.player.clubId], id: 'c_e3', name: '米兰红黑', leagueId: 'ita_1', reputation: 86 };
    nomad.player.clubId = 'c_e3';
    nomad.player.formerClubIds = ['c_e1', 'c_e2'];
    nomad.season = 2033;
    nomad.player.age = 31;
    nomad.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'c_e1', clubName: '马德里白军', leagueId: 'esp_1', appearances: 45, goals: 28 }),
      makeSeasonRow({ season: 2028, clubId: 'c_e2', clubName: '伦敦蓝军', leagueId: 'eng_1', appearances: 45, goals: 26 }),
      makeSeasonRow({ season: 2031, clubId: 'c_e3', clubName: '米兰红黑', leagueId: 'ita_1', appearances: 45, goals: 24 }),
    ];
    nomad.trophies = [
      { id: 't_n1', season: 2026, name: '西甲冠军', competitionType: 'league', clubName: '马德里白军', tier: 'major' },
      { id: 't_n2', season: 2029, name: '英超冠军', competitionType: 'league', clubName: '伦敦蓝军', tier: 'major' },
    ];
    nomad.player.retired = true;

    const nomadReport = buildCareerMuseum(nomad);
    assertCleanOutput(nomadReport);
    expect(nomadReport.emergentPath.pathId).toBe('elite_nomad');
    expect(nomadReport.emergentPath.stage).toBe('legend');
    const nomadHook = nomadReport.run2Hooks.find((h) => h.id === 'hook_path_one_club_icon');
    expect(nomadHook).toBeDefined();
    expect(isValidRun2ChallengeHook(nomadHook)).toBe(true);
    expect(matchesRun2ChallengeHook({ ...nomadHook! }, nomadHook!)).toBe(true);

    const nomadBio = composeRetirementBiography(nomad, new SeededRNG(42));
    expect(nomadBio.length).toBeGreaterThanOrEqual(800);
    expect(nomadBio.length).toBeLessThanOrEqual(1200);
    expect(nomadBio).toContain('豪门漂泊者 · 跨国征服者');
    expect(nomadBio).not.toMatch(/\[object Object\]|\bNaN\b|\bundefined\b/);
  });
});
