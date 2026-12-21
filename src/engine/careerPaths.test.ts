import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getRolesByPosition } from '../data/rolesAndTraits';
import {
  evaluateEmergentCareerPath,
  getCareerPathLockerRoomProfile,
  getCareerPathNegotiationProfile,
  type EmergentCareerPathReport,
} from './careerPaths';
import { createGameStateFromDraft, createInitialCreationDraft } from './scoutAndCreation';
import type { ClubData, GameState, SeasonStats } from './types';

function makeBaseState(seed = 'PATH-TEST-01'): GameState {
  const draft = createInitialCreationDraft('modern', 2025, seed);
  draft.name = '陈临风';
  draft.nationality = 'ENG';
  draft.position = 'CM';
  draft.roleId = getRolesByPosition('CM')[0].id;
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  const state = createGameStateFromDraft(draft, clubId);
  state.seasonHistory = [];
  state.trophies = [];
  state.player.formerClubIds = [];
  state.player.imprints = [];
  state.player.isFreeAgent = false;
  state.player.contract.isLoan = false;
  state.player.contract.parentClubId = undefined;
  state.player.parentContract = null;
  state.player.currentSeasonStats = makeSeasonRow({
    season: state.season,
    clubId,
    clubName: state.world.clubs[clubId]?.name ?? '母队',
    leagueId: state.world.clubs[clubId]?.leagueId ?? 'eng_1',
    appearances: 0,
    starts: 0,
    minutes: 0,
  });
  return state;
}

function makeClub(id: string, name: string, leagueId: string, reputation: number): ClubData {
  return {
    id,
    name,
    shortName: name,
    leagueId,
    countryCode: leagueId.slice(0, 3).toUpperCase(),
    reputation,
    attack: 80,
    midfield: 80,
    defense: 80,
    youthFacility: 75,
    budgetTier: reputation >= 80 ? 5 : 2,
    primaryColor: '#111111',
    secondaryColor: '#ffffff',
    rivals: [],
    stadiumName: `${name}球场`,
  };
}

function makeSeasonRow(overrides: Partial<SeasonStats>): SeasonStats {
  return {
    season: 2025,
    age: 20,
    clubId: 'club_a',
    clubName: '甲队',
    leagueId: 'eng_1',
    leagueName: '英超联赛',
    isLoan: false,
    appearances: 30,
    starts: 25,
    minutes: 2200,
    goals: 5,
    assists: 7,
    xg: 4.5,
    xa: 5.5,
    avgRating: 7.1,
    manOfTheMatch: 2,
    yellowCards: 2,
    redCards: 0,
    cleanSheets: 0,
    trophies: [],
    leaguePosition: 5,
    endOvr: 78,
    nationalCaps: 0,
    nationalGoals: 0,
    ...overrides,
  };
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

function assertCleanReport(report: EmergentCareerPathReport) {
  const serialized = JSON.stringify(report);
  expect(serialized).not.toContain('%');
  expect(serialized).not.toContain('[object Object]');
  expect(serialized).not.toMatch(/\bNaN\b/);
  expect(serialized).not.toMatch(/\b(?:-)?Infinity\b/);
  expect(serialized).not.toMatch(/\bundefined\b/);
  expect(serialized).not.toMatch(/\b(standingScore|tierErrorOffset|injuryProneness|internalSuccessProb|prngState)\b/);
  expect(report.gainNote).not.toMatch(/\d/);
  expect(report.gainNote).not.toMatch(/standingScore|patience/i);
  expect(report.sacrificeNote).not.toMatch(/\d/);
  if (report.negotiationHint !== null) {
    expect(report.negotiationHint).not.toMatch(/\d/);
    expect(report.negotiationHint).not.toContain('%');
  }
}

describe('careerPaths (Wave 9D-2: #97-#99)', () => {
  it('enforces pure DAG imports, zero RNG, zero fog-of-war leaks, and deep-freeze determinism', () => {
    const srcPath = path.resolve(process.cwd(), 'src/engine/careerPaths.ts');
    const srcText = fs.readFileSync(srcPath, 'utf-8');

    // Only import from ./types, ./safeLookup, ./constants
    const importMatches = Array.from(srcText.matchAll(/from\s+['"]([^'"]+)['"]/g)).map((m) => m[1]);
    for (const spec of importMatches) {
      expect(['./types', './safeLookup', './constants']).toContain(spec);
    }

    expect(srcText).not.toMatch(/\bMath\.random\b/);
    expect(srcText).not.toMatch(/\bDate\.now\b/);
    expect(srcText).not.toMatch(/\bSeededRNG\b/);
    expect(srcText).not.toMatch(/\.hidden\b/);
    expect(srcText).not.toMatch(/\btierErrorOffset\b/);
    expect(srcText).not.toMatch(/\binjuryProneness\b/);
    expect(srcText).not.toMatch(/\binternalSuccessProb\b/);
    expect(srcText).not.toMatch(/\bprngState\b/);
    expect(srcText).not.toMatch(/\.standingScore\b/);

    const state = makeBaseState('PATH-FREEZE-01');
    const cid = state.player.clubId;
    state.world.clubs[cid] = makeClub(cid, '北境城', 'eng_1', 74);
    state.season = 2033;
    state.seasonHistory = Array.from({ length: 8 }, (_, i) =>
      makeSeasonRow({
        season: 2025 + i,
        clubId: cid,
        clubName: '北境城',
        leagueId: 'eng_1',
        appearances: 25,
      }),
    );

    const snapshot = JSON.stringify(state);
    const frozen = deepFreeze(JSON.parse(snapshot) as GameState);
    const r1 = evaluateEmergentCareerPath(frozen);
    const r2 = evaluateEmergentCareerPath(JSON.parse(snapshot) as GameState);

    expect(r1).toEqual(r2);
    expect(JSON.stringify(state)).toBe(snapshot);
    assertCleanReport(r1);
  });

  it('classifies one_club_icon stages accurately and deduplicates seasons & merged currentSeasonStats', () => {
    const state = makeBaseState('PATH-OCI-01');
    const cid = 'club_home';
    state.player.clubId = cid;
    state.world.clubs[cid] = makeClub(cid, '海港联', 'eng_1', 75);

    // 2 seasons, 30 apps -> uncommitted
    state.season = 2027;
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 15 }),
      makeSeasonRow({ season: 2026, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 15 }),
    ];
    let report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('uncommitted');
    expect(report.stage).toBe('none');
    expect(report.anchorSeasons).toBe(2);
    assertCleanReport(report);

    // Mid-season 2027 with unmerged currentSeasonStats (10 apps) -> 3 distinct seasons, 40 apps -> budding
    state.player.currentSeasonStats = makeSeasonRow({
      season: 2027,
      clubId: cid,
      clubName: '海港联',
      leagueId: 'eng_1',
      appearances: 10,
    });
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('one_club_icon');
    expect(report.stage).toBe('budding');
    expect(report.badgeText).toBe('一人一城 · 城市之子');
    expect(report.anchorSeasons).toBe(3);
    assertCleanReport(report);

    // Duplicate season row + already-merged currentSeasonStats must NOT inflate anchorSeasons or apps
    state.seasonHistory.push(
      makeSeasonRow({ season: 2027, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 10 }),
      makeSeasonRow({ season: 2027, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 10 }),
    );
    report = evaluateEmergentCareerPath(state);
    expect(report.anchorSeasons).toBe(3);
    expect(report.stage).toBe('budding');

    // 5 seasons, 90 apps -> established
    state.season = 2030;
    state.player.currentSeasonStats = makeSeasonRow({ season: 2030, clubId: cid, appearances: 0 });
    state.seasonHistory = Array.from({ length: 5 }, (_, i) =>
      makeSeasonRow({ season: 2025 + i, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 18 }),
    );
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('one_club_icon');
    expect(report.stage).toBe('established');
    expect(report.badgeText).toBe('一人一城 · 球队旗帜');
    expect(report.anchorSeasons).toBe(5);
    assertCleanReport(report);

    // 8 seasons, 180 apps -> legend
    state.season = 2033;
    state.seasonHistory = Array.from({ length: 8 }, (_, i) =>
      makeSeasonRow({ season: 2025 + i, clubId: cid, clubName: '海港联', leagueId: 'eng_1', appearances: 23 }),
    );
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('one_club_icon');
    expect(report.stage).toBe('legend');
    expect(report.badgeText).toBe('一人一城 · 永恒图腾');
    expect(report.anchorSeasons).toBe(8);
    assertCleanReport(report);
  });

  it('respects pure loan parent handling, fails closed on unexplained formerClubIds, and lets oathbreaker override loyal_totem', () => {
    const state = makeBaseState('PATH-OCI-GUARDS');
    const parentId = 'club_parent';
    const loanId = 'club_loan';
    state.world.clubs[parentId] = makeClub(parentId, '母队城', 'eng_1', 76);
    state.world.clubs[loanId] = makeClub(loanId, '外租队', 'eng_2', 65);
    state.player.clubId = loanId;
    state.player.contract.isLoan = true;
    state.player.contract.parentClubId = parentId;
    state.player.formerClubIds = [loanId];
    state.season = 2030;
    state.seasonHistory = [
      ...Array.from({ length: 5 }, (_, i) =>
        makeSeasonRow({ season: 2025 + i, clubId: parentId, clubName: '母队城', leagueId: 'eng_1', appearances: 20 }),
      ),
      makeSeasonRow({ season: 2026, clubId: loanId, clubName: '外租队', leagueId: 'eng_2', isLoan: true, appearances: 18 }),
    ];

    // Pure loan must NOT break one_club_icon, and borrower club is NOT counted as permanent
    let report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('one_club_icon');
    expect(report.stage).toBe('established');
    expect(report.permanentClubCount).toBe(1);
    expect(report.anchorClubId).toBe(parentId);

    // While away on loan, locker room bonus at anchor is NOT active
    expect(getCareerPathLockerRoomProfile(state, 1)).toEqual({
      pathId: 'one_club_icon',
      stage: 'established',
      standingScoreDelta: 0,
      arrivalSupportFloor: 0,
    });

    // Unexplained formerClubId fails closed: disqualifies one_club_icon and does NOT inflate permanentClubCount
    state.player.formerClubIds = [loanId, 'mystery_club_x'];
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('uncommitted');
    expect(report.permanentClubCount).toBe(1);

    // Clear unexplained club, add loyal_totem + oathbreaker -> oathbreaker wins and disqualifies one_club_icon
    state.player.formerClubIds = [loanId];
    state.player.imprints = [
      { id: 'loyal_totem', name: '忠诚图腾', description: '', polarity: 'positive', earnedSeason: 2029, clubId: parentId, clubName: '母队城' },
      { id: 'oathbreaker', name: '背誓者', description: '', polarity: 'negative', earnedSeason: 2030, clubId: loanId, clubName: '外租队' },
    ];
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('uncommitted');
    expect(report.stage).toBe('none');
  });

  it('classifies elite_nomad budding/established/legend and wandering_journeyman cleanly', () => {
    const state = makeBaseState('PATH-NOMAD-01');
    state.world.clubs['e_eng1'] = makeClub('e_eng1', '英超豪门A', 'eng_1', 90);
    state.world.clubs['e_eng2'] = makeClub('e_eng2', '英超豪门B', 'eng_1', 85);
    state.world.clubs['e_esp1'] = makeClub('e_esp1', '西甲豪门', 'esp_1', 92);
    state.world.clubs['e_ita1'] = makeClub('e_ita1', '意甲豪门', 'ita_1', 86);
    state.world.clubs['m_1'] = makeClub('m_1', '中游一', 'fra_1', 68);
    state.world.clubs['m_2'] = makeClub('m_2', '中游二', 'fra_1', 69);
    state.world.clubs['m_3'] = makeClub('m_3', '中游三', 'ger_1', 70);
    state.world.clubs['m_4'] = makeClub('m_4', '中游四', 'ger_1', 67);
    state.world.clubs['m_5'] = makeClub('m_5', '中游五', 'por_1', 66);

    // Elite nomad budding: 2 elite clubs, same league, 35 apps
    state.player.clubId = 'e_eng2';
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'e_eng1', clubName: '英超豪门A', leagueId: 'eng_1', appearances: 20 }),
      makeSeasonRow({ season: 2026, clubId: 'e_eng2', clubName: '英超豪门B', leagueId: 'eng_1', appearances: 15 }),
    ];
    let report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('elite_nomad');
    expect(report.stage).toBe('budding');
    expect(report.badgeText).toBe('豪门漂泊者 · 冠军逐梦者');
    assertCleanReport(report);

    // Elite nomad established: 2 elite clubs, 2 distinct leagues, 60 apps
    state.player.clubId = 'e_esp1';
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'e_eng1', clubName: '英超豪门A', leagueId: 'eng_1', appearances: 30 }),
      makeSeasonRow({ season: 2026, clubId: 'e_esp1', clubName: '西甲豪门', leagueId: 'esp_1', appearances: 30 }),
    ];
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('elite_nomad');
    expect(report.stage).toBe('established');
    expect(report.badgeText).toBe('豪门漂泊者 · 豪门雇佣兵');
    assertCleanReport(report);

    // Elite nomad legend via 2 elite clubs + 3 distinct leagues + 120 apps + 2 major trophies
    state.player.clubId = 'm_1';
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'e_eng1', clubName: '英超豪门A', leagueId: 'eng_1', appearances: 45 }),
      makeSeasonRow({ season: 2027, clubId: 'e_esp1', clubName: '西甲豪门', leagueId: 'esp_1', appearances: 45 }),
      makeSeasonRow({ season: 2029, clubId: 'm_1', clubName: '中游一', leagueId: 'fra_1', appearances: 30 }),
    ];
    state.trophies = [
      { id: 't1', season: 2026, name: '英超冠军', competitionType: 'league', clubName: '英超豪门A', tier: 'major' },
    ];
    // Only 1 major trophy -> stays established
    expect(evaluateEmergentCareerPath(state).stage).toBe('established');
    state.trophies.push({
      id: 't2',
      season: 2028,
      name: '欧冠冠军',
      competitionType: 'ucl',
      clubName: '西甲豪门',
      tier: 'legendary',
    });
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('elite_nomad');
    expect(report.stage).toBe('legend');
    expect(report.badgeText).toBe('豪门漂泊者 · 跨国征服者');
    assertCleanReport(report);

    // Elite nomad legend via 3 elite clubs + 2 leagues + 120 apps (0 trophies needed)
    state.trophies = [];
    state.player.clubId = 'e_ita1';
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'e_eng1', clubName: '英超豪门A', leagueId: 'eng_1', appearances: 40 }),
      makeSeasonRow({ season: 2027, clubId: 'e_esp1', clubName: '西甲豪门', leagueId: 'esp_1', appearances: 40 }),
      makeSeasonRow({ season: 2029, clubId: 'e_ita1', clubName: '意甲豪门', leagueId: 'ita_1', appearances: 40 }),
    ];
    expect(evaluateEmergentCareerPath(state).stage).toBe('legend');

    // Wandering journeyman budding / established / legend (non-elite)
    state.player.clubId = 'm_3';
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'm_1', clubName: '中游一', leagueId: 'fra_1', appearances: 15 }),
      makeSeasonRow({ season: 2026, clubId: 'm_2', clubName: '中游二', leagueId: 'fra_1', appearances: 15 }),
      makeSeasonRow({ season: 2027, clubId: 'm_3', clubName: '中游三', leagueId: 'ger_1', appearances: 15 }),
    ];
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('wandering_journeyman');
    expect(report.stage).toBe('budding');
    expect(report.negotiationHint).toBeNull();

    state.player.clubId = 'm_4';
    state.seasonHistory.push(
      makeSeasonRow({ season: 2028, clubId: 'm_4', clubName: '中游四', leagueId: 'ger_1', appearances: 15 }),
    );
    expect(evaluateEmergentCareerPath(state).stage).toBe('established');

    state.player.clubId = 'm_5';
    state.seasonHistory.push(
      makeSeasonRow({ season: 2029, clubId: 'm_5', clubName: '中游五', leagueId: 'por_1', appearances: 15 }),
    );
    report = evaluateEmergentCareerPath(state);
    expect(report.pathId).toBe('wandering_journeyman');
    expect(report.stage).toBe('legend');
    assertCleanReport(report);
  });

  it('returns exact negotiation and locker room profiles and stays neutral for retired/free-agent/loan/budding', () => {
    // 1. One-club icon legend
    const oci = makeBaseState('PATH-PROF-OCI');
    oci.player.clubId = 'home';
    oci.world.clubs['home'] = makeClub('home', '守望城', 'eng_1', 78);
    oci.world.clubs['other'] = makeClub('other', '他队', 'eng_1', 82);
    oci.season = 2033;
    oci.seasonHistory = Array.from({ length: 8 }, (_, i) =>
      makeSeasonRow({ season: 2025 + i, clubId: 'home', clubName: '守望城', leagueId: 'eng_1', appearances: 25 }),
    );

    const ociRenew = getCareerPathNegotiationProfile(oci, 'renewal', 'home');
    expect(ociRenew.toleranceDelta).toBe(3.5);
    expect(ociRenew.patienceLossMultiplier).toBe(0.82);
    expect(ociRenew.renewalWageFloorMultiplier).toBe(1.07);
    expect(ociRenew.signingBonusMultiplier).toBe(1);
    expect(ociRenew.qualitativeClubNote).not.toBeNull();
    expect(ociRenew.qualitativeClubNote!).not.toMatch(/\d|%/);

    const ociLeave = getCareerPathNegotiationProfile(oci, 'transfer', 'other');
    expect(ociLeave.toleranceDelta).toBe(-1.5);
    expect(ociLeave.patienceLossMultiplier).toBe(1.1);
    expect(ociLeave.qualitativeClubNote).not.toMatch(/\d|%/);

    expect(getCareerPathNegotiationProfile(oci, 'loan', 'other').toleranceDelta).toBe(0);
    expect(getCareerPathNegotiationProfile(oci, 'renewal', '__proto__').toleranceDelta).toBe(0);
    expect(getCareerPathLockerRoomProfile(oci, 8)).toEqual({
      pathId: 'one_club_icon',
      stage: 'legend',
      standingScoreDelta: 7,
      arrivalSupportFloor: 0,
    });

    // Free agent & retired cap active profiles to neutral
    oci.player.isFreeAgent = true;
    expect(getCareerPathNegotiationProfile(oci, 'renewal', 'home').toleranceDelta).toBe(0);
    expect(getCareerPathLockerRoomProfile(oci, 8).standingScoreDelta).toBe(0);
    oci.player.isFreeAgent = false;
    oci.player.retired = true;
    expect(getCareerPathNegotiationProfile(oci, 'renewal', 'home').toleranceDelta).toBe(0);
    expect(getCareerPathLockerRoomProfile(oci, 8).standingScoreDelta).toBe(0);

    // 2. Elite nomad established & legend
    const nomad = makeBaseState('PATH-PROF-NOMAD');
    nomad.world.clubs['e1'] = makeClub('e1', '豪门一', 'eng_1', 88);
    nomad.world.clubs['e2'] = makeClub('e2', '豪门二', 'esp_1', 90);
    nomad.world.clubs['e3'] = makeClub('e3', '豪门三', 'ita_1', 86);
    nomad.world.clubs['e4'] = makeClub('e4', '豪门四', 'ger_1', 87);
    nomad.player.clubId = 'e2';
    nomad.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'e1', clubName: '豪门一', leagueId: 'eng_1', appearances: 35 }),
      makeSeasonRow({ season: 2027, clubId: 'e2', clubName: '豪门二', leagueId: 'esp_1', appearances: 35 }),
    ];

    const estTransfer = getCareerPathNegotiationProfile(nomad, 'transfer', 'e3');
    expect(estTransfer.toleranceDelta).toBe(2.0);
    expect(estTransfer.patienceLossMultiplier).toBe(0.92);
    expect(estTransfer.signingBonusMultiplier).toBe(1.1);
    expect(estTransfer.qualitativeClubNote).not.toMatch(/\d|%/);

    const estRenew = getCareerPathNegotiationProfile(nomad, 'renewal', 'e2');
    expect(estRenew.toleranceDelta).toBe(-1.5);
    expect(estRenew.patienceLossMultiplier).toBe(1.1);
    expect(estRenew.qualitativeClubNote).not.toMatch(/\d|%/);

    expect(getCareerPathLockerRoomProfile(nomad, 1)).toEqual({
      pathId: 'elite_nomad',
      stage: 'established',
      standingScoreDelta: -3,
      arrivalSupportFloor: 52,
    });
    expect(getCareerPathLockerRoomProfile(nomad, 2)).toEqual({
      pathId: 'elite_nomad',
      stage: 'established',
      standingScoreDelta: 0,
      arrivalSupportFloor: 52,
    });

    // Promote to legend (3 elite clubs, 120 apps)
    nomad.player.clubId = 'e3';
    nomad.seasonHistory.push(
      makeSeasonRow({ season: 2029, clubId: 'e3', clubName: '豪门三', leagueId: 'ita_1', appearances: 50 }),
    );
    const legBosman = getCareerPathNegotiationProfile(nomad, 'bosman', 'e4');
    expect(legBosman.toleranceDelta).toBe(3.5);
    expect(legBosman.patienceLossMultiplier).toBe(0.88);
    expect(legBosman.signingBonusMultiplier).toBe(1.16);
    const legRenew = getCareerPathNegotiationProfile(nomad, 'renewal', 'e3');
    expect(legRenew.toleranceDelta).toBe(-2.5);
    expect(legRenew.patienceLossMultiplier).toBe(1.15);
    expect(getCareerPathLockerRoomProfile(nomad, 1)).toEqual({
      pathId: 'elite_nomad',
      stage: 'legend',
      standingScoreDelta: -3,
      arrivalSupportFloor: 58,
    });
  });

  it('survives prototype keys and corrupted nested fields without throwing', () => {
    const poisoned = {
      season: Number.NaN,
      player: {
        clubId: '__proto__',
        isFreeAgent: false,
        formerClubIds: ['__proto__', 'constructor', 'toString', null],
        imprints: [null, { id: '__proto__' }],
        contract: { isLoan: true, parentClubId: 'constructor' },
        currentSeasonStats: { appearances: 'bad', clubId: 'prototype' },
      },
      world: {
        clubs: {
          __proto__: { name: 'BAD', reputation: 99 },
          constructor: { name: 'BAD', reputation: 99 },
        },
      },
      seasonHistory: [
        null,
        { season: 2025, clubId: '__proto__', appearances: 100, isLoan: false },
        { season: Number.NaN, clubId: 'toString', appearances: 50, isLoan: false },
      ],
      trophies: [null, { id: '__proto__', tier: 'legendary' }],
    } as unknown as GameState;

    const report = evaluateEmergentCareerPath(poisoned);
    expect(report.pathId).toBe('uncommitted');
    expect(report.permanentClubCount).toBe(0);
    assertCleanReport(report);
  });

  it('Codex R1 P2-01 & P2-03: duplicate seasonHistory rows do not inflate apps across thresholds, and free-agent/loan negotiation hints stay null', async () => {
    const { getCareerPathNegotiationHint } = await import('./careerPaths');
    const state = makeBaseState('P201-DUP');
    state.player.clubId = 'c_home';
    state.world.clubs['c_home'] = makeClub('c_home', '星辉竞技', 'l_eng', 78);
    state.season = 2029;
    state.seasonHistory = [
      makeSeasonRow({ season: 2025, clubId: 'c_home', clubName: '星辉竞技', leagueId: 'l_eng', appearances: 17 }),
      makeSeasonRow({ season: 2026, clubId: 'c_home', clubName: '星辉竞技', leagueId: 'l_eng', appearances: 18 }),
      makeSeasonRow({ season: 2027, clubId: 'c_home', clubName: '星辉竞技', leagueId: 'l_eng', appearances: 18 }),
      makeSeasonRow({ season: 2028, clubId: 'c_home', clubName: '星辉竞技', leagueId: 'l_eng', appearances: 18 }),
      makeSeasonRow({ season: 2029, clubId: 'c_home', clubName: '星辉竞技', leagueId: 'l_eng', appearances: 18 }),
    ];
    state.player.currentSeasonStats = makeSeasonRow({
      season: 2029,
      clubId: 'c_home',
      clubName: '星辉竞技',
      leagueId: 'l_eng',
      appearances: 18,
    });
    // 17+18+18+18+18 = 89 apps -> budding (below 90 threshold)
    expect(evaluateEmergentCareerPath(state).stage).toBe('budding');
    expect(getCareerPathNegotiationProfile(state, 'renewal', 'c_home').renewalWageFloorMultiplier).toBe(1);

    // Appending an identical duplicate of season 2025 MUST NOT inflate apps to 106 / flip to established!
    state.seasonHistory.push({ ...state.seasonHistory[0] });
    expect(evaluateEmergentCareerPath(state).stage).toBe('budding');
    expect(getCareerPathNegotiationProfile(state, 'renewal', 'c_home').renewalWageFloorMultiplier).toBe(1);

    // P2-03: Established elite_nomad gets hint for in-contract transfer/bosman/renewal, but NULL for free agent or loan!
    const nomad = makeBaseState('P203-HINT');
    nomad.world.clubs['c_eng'] = makeClub('c_eng', '皇家蓝城', 'l_eng', 86);
    nomad.world.clubs['c_esp'] = makeClub('c_esp', '白衣豪门', 'l_esp', 88);
    nomad.world.clubs['c_ita'] = makeClub('c_ita', '米兰红黑', 'l_ita', 85);
    nomad.player.clubId = 'c_esp';
    nomad.season = 2029;
    nomad.seasonHistory = [
      makeSeasonRow({ season: 2026, clubId: 'c_eng', clubName: '皇家蓝城', leagueId: 'l_eng', appearances: 34 }),
      makeSeasonRow({ season: 2027, clubId: 'c_esp', clubName: '白衣豪门', leagueId: 'l_esp', appearances: 34 }),
    ];
    nomad.player.currentSeasonStats = makeSeasonRow({
      season: 2029,
      clubId: 'c_esp',
      clubName: '白衣豪门',
      leagueId: 'l_esp',
      appearances: 10,
    });
    expect(evaluateEmergentCareerPath(nomad).pathId).toBe('elite_nomad');
    expect(getCareerPathNegotiationHint(nomad, 'transfer', 'c_ita')).toBeTruthy();
    expect(getCareerPathNegotiationHint(nomad, 'bosman', 'c_ita')).toBeTruthy();
    expect(getCareerPathNegotiationHint(nomad, 'renewal', 'c_esp')).toBeTruthy();
    expect(getCareerPathNegotiationHint(nomad, 'loan', 'c_ita')).toBeNull();

    nomad.player.isFreeAgent = true;
    expect(getCareerPathNegotiationHint(nomad, 'transfer', 'c_ita')).toBeNull();
    expect(getCareerPathNegotiationHint(nomad, 'bosman', 'c_ita')).toBeNull();
  });
});
