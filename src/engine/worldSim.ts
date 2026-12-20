// ============================================================================
// Pure TypeScript Engine: Global Leagues, Continental Cups, International
// Tournaments, Promotion/Relegation, AI Transfers & World Awards
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

import type {
  ClubData,
  ContinentalBracketItem,
  ContinentalCompetitionState,
  CountryData,
  GameState,
  InternationalTournamentState,
  LeagueData,
  LeagueTableRow,
  MatchCompetitionType,
  MatchFixture,
  NewsArticle,
  Position,
  WorldAwardEntry,
  WorldRuntimeState,
  WorldTransferLogItem,
} from './types';
import { clamp, formatSeasonLabel } from './constants';
import { SeededRNG } from './prng';
import { COUNTRIES_MAP } from '../data/countries';
import {
  simulateManagerCarousel,
  updateMediaPersonaAndImprints,
} from './relationshipsAndLockerRoom';
import { pushNewsArticles } from './narrativeEngine';

// ============================================================================
// Constants & Helpers
// ============================================================================

const PROMO_RELEGATION_PAIRS: [string, string][] = [
  ['eng_1', 'eng_2'],
  ['esp_1', 'esp_2'],
  ['ita_1', 'ita_2'],
  ['ger_1', 'ger_2'],
  ['fra_1', 'fra_2'],
];

const EUROPEAN_TOP_LEAGUES = new Set([
  'eng_1', 'esp_1', 'ita_1', 'ger_1', 'fra_1',
  'por_1', 'ned_1', 'tur_1', 'sco_1', 'bel_1',
]);

const SOUTH_AMERICAN_LEAGUES = new Set(['bra_1', 'arg_1']);
const ASIAN_LEAGUES = new Set(['ksa_1', 'jpn_1', 'chn_1']);

export interface SeasonEndWorldResult {
  leagueFinish: number;
  promotedOrRelegated?: string;
  trophiesWon: string[];
  individualAwards: string[];
  awardEntry: WorldAwardEntry;
  internationalSummary?: string;
  managerHeadlines: string[];
  transferHeadlines: string[];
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

function clubStrength(club: ClubData): number {
  return club.attack * 0.36 + club.midfield * 0.34 + club.defense * 0.3;
}

function emptyRow(clubId: string): LeagueTableRow {
  return {
    clubId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    points: 0,
  };
}

export function sortStandings(rows: LeagueTableRow[], clubs: Record<string, ClubData>): LeagueTableRow[] {
  return [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdA = a.gf - a.ga;
    const gdB = b.gf - b.ga;
    if (gdB !== gdA) return gdB - gdA;
    if (b.gf !== a.gf) return b.gf - a.gf;
    const repA = clubs[a.clubId]?.reputation ?? 0;
    const repB = clubs[b.clubId]?.reputation ?? 0;
    if (repB !== repA) return repB - repA;
    return a.clubId.localeCompare(b.clubId);
  });
}

function samplePoisson(lambda: number, rng: SeededRNG): number {
  const safe = clamp(lambda, 0.08, 5.5);
  const L = Math.exp(-safe);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng.next();
  } while (p > L && k < 10);
  return Math.max(0, k - 1);
}

export function applyMatchToStandings(
  rows: LeagueTableRow[],
  homeClubId: string,
  awayClubId: string,
  homeGoals: number,
  awayGoals: number,
): void {
  const h = rows.find((r) => r.clubId === homeClubId);
  const a = rows.find((r) => r.clubId === awayClubId);
  if (h) {
    h.played += 1;
    h.gf += homeGoals;
    h.ga += awayGoals;
    if (homeGoals > awayGoals) {
      h.won += 1;
      h.points += 3;
    } else if (homeGoals === awayGoals) {
      h.drawn += 1;
      h.points += 1;
    } else {
      h.lost += 1;
    }
  }
  if (a) {
    a.played += 1;
    a.gf += awayGoals;
    a.ga += homeGoals;
    if (awayGoals > homeGoals) {
      a.won += 1;
      a.points += 3;
    } else if (homeGoals === awayGoals) {
      a.drawn += 1;
      a.points += 1;
    } else {
      a.lost += 1;
    }
  }
}

function getLeagueClubs(world: WorldRuntimeState, leagueId: string): ClubData[] {
  return Object.values(world.clubs).filter((c) => c.leagueId === leagueId);
}

function getPlayerLeagueRank(state: GameState): number {
  const club = state.world.clubs[state.player.clubId];
  if (!club) return 0;
  const rows = state.world.standings[club.leagueId] ?? [];
  const idx = rows.findIndex((r) => r.clubId === club.id);
  return idx >= 0 ? idx + 1 : 0;
}

function resolveClubContinentalComp(
  world: WorldRuntimeState,
  clubId: string,
): ContinentalCompetitionState | null {
  for (const key of ['ucl', 'uel', 'uecl', 'libertadores', 'afc_cl']) {
    const comp = world.continental[key];
    if (comp && comp.participants.includes(clubId)) return comp;
  }
  return null;
}

// ============================================================================
// 1. Initialize World Season (21 Leagues + 5 Continental Comps + NT Tournament)
// ============================================================================

function buildInternationalTournamentForSeason(
  season: number,
  playerCountryCode: string,
): InternationalTournamentState | null {
  const tournamentYear = season + 1; // Season 2025/26 ends in Summer 2026
  const conf = getCountrySafe(playerCountryCode).confederation;

  if (tournamentYear % 4 === 2) {
    // 2018, 2022, 2026, 2030, 2034...
    return {
      name: `${tournamentYear} 国际足联世界杯`,
      type: 'world_cup',
      year: tournamentYear,
      calledUp: false,
      stageReached: '未参赛',
      championCountryCode: null,
      playerMatches: 0,
      playerGoals: 0,
      playerAssists: 0,
    };
  }

  if (tournamentYear % 4 === 0) {
    // 2016, 2020, 2024, 2028, 2032...
    if (conf === 'CONMEBOL') {
      return {
        name: `${tournamentYear} 美洲杯`,
        type: 'copa_america',
        year: tournamentYear,
        calledUp: false,
        stageReached: '未参赛',
        championCountryCode: null,
        playerMatches: 0,
        playerGoals: 0,
        playerAssists: 0,
      };
    }
    return {
      name: `${tournamentYear} 欧洲杯`,
      type: 'euro',
      year: tournamentYear,
      calledUp: false,
      stageReached: '未参赛',
      championCountryCode: null,
      playerMatches: 0,
      playerGoals: 0,
      playerAssists: 0,
    };
  }

  if (tournamentYear % 4 === 3 && (conf === 'AFC' || conf === 'CAF')) {
    return {
      name: conf === 'AFC' ? `${tournamentYear} 亚洲杯` : `${tournamentYear} 非洲国家杯`,
      type: conf === 'AFC' ? 'asian_cup' : 'afcon',
      year: tournamentYear,
      calledUp: false,
      stageReached: '未参赛',
      championCountryCode: null,
      playerMatches: 0,
      playerGoals: 0,
      playerAssists: 0,
    };
  }

  return null;
}

export function initializeWorldSeason(
  world: WorldRuntimeState,
  season: number,
  rng: SeededRNG,
  playerCountryCode = 'ENG',
): void {
  // 1. Initialize standings for all 21 leagues
  const standings: Record<string, LeagueTableRow[]> = {};
  for (const league of Object.values(world.leagues)) {
    const clubs = getLeagueClubs(world, league.id);
    league.rules.teamCount = clubs.length;
    const sorted = [...clubs].sort(
      (a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id),
    );
    standings[league.id] = sorted.map((c) => emptyRow(c.id));
  }
  world.standings = standings;

  // 2. Initialize 5 continental competitions
  // STRICT UCL format switch: < 2024 => group_32, >= 2024 => swiss_36
  const uclFormat: 'group_32' | 'swiss_36' = season < 2024 ? 'group_32' : 'swiss_36';
  const uelFormat: 'group_32' | 'swiss_36' = season < 2024 ? 'group_32' : 'swiss_36';

  const euroClubs = Object.values(world.clubs)
    .filter((c) => EUROPEAN_TOP_LEAGUES.has(c.leagueId))
    .sort((a, b) => (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)));

  const uclSize = uclFormat === 'swiss_36' ? 36 : 32;
  const uelSize = uelFormat === 'swiss_36' ? 36 : 32;
  const uclIds = euroClubs.slice(0, uclSize).map((c) => c.id);
  const uelIds = euroClubs.slice(uclSize, uclSize + Math.min(uelSize, Math.max(0, euroClubs.length - uclSize))).map((c) => c.id);
  const ueclStart = uclSize + uelIds.length;
  const ueclIds = euroClubs.slice(ueclStart, ueclStart + 16).map((c) => c.id);

  const southAmIds = Object.values(world.clubs)
    .filter((c) => SOUTH_AMERICAN_LEAGUES.has(c.leagueId))
    .sort((a, b) => b.reputation - a.reputation)
    .slice(0, 16)
    .map((c) => c.id);

  const asiaIds = Object.values(world.clubs)
    .filter((c) => ASIAN_LEAGUES.has(c.leagueId))
    .sort((a, b) => b.reputation - a.reputation)
    .slice(0, 16)
    .map((c) => c.id);

  const makeComp = (
    id: ContinentalCompetitionState['id'],
    name: string,
    format: ContinentalCompetitionState['format'],
    participants: string[],
  ): ContinentalCompetitionState => ({
    id,
    name,
    format,
    participants: rng.shuffle(participants),
    leaguePhaseTable: participants.map((cid) => emptyRow(cid)),
    knockoutRounds: [],
    championClubId: null,
  });

  world.continental = {
    ucl: makeComp('ucl', '欧洲冠军联赛', uclFormat, uclIds),
    uel: makeComp('uel', '欧罗巴联赛', uelFormat, uelIds),
    uecl: makeComp('uecl', '欧洲协会联赛', 'knockout', ueclIds),
    libertadores: makeComp('libertadores', '南美解放者杯', 'knockout', southAmIds),
    afc_cl: makeComp('afc_cl', '亚冠精英联赛', 'knockout', asiaIds),
  };

  // 3. International tournament scheduled for summer at end of season
  world.internationalTournament = buildInternationalTournamentForSeason(season, playerCountryCode);
}

// ============================================================================
// 2. Generate 52-Week Fixtures for Player's Club
// ============================================================================

export function generatePlayerSeasonFixtures(
  state: GameState,
  rng: SeededRNG,
): MatchFixture[] {
  const { player, world, season } = state;
  const club = world.clubs[player.clubId];
  if (!club) return [];
  const league = world.leagues[club.leagueId];
  if (!league) return [];

  const fixtures: MatchFixture[] = [];
  const isDebutCareer =
    state.seasonHistory.length === 0 && player.currentSeasonStats.appearances === 0;

  const sameLeagueOpponents = getLeagueClubs(world, league.id).filter((c) => c.id !== club.id);
  const allOtherClubs = Object.values(world.clubs).filter((c) => c.id !== club.id);
  const rivalsSet = new Set(club.rivals);

  const makeFixture = (params: {
    id: string;
    week: number;
    competitionType: MatchCompetitionType;
    competitionName: string;
    roundName: string;
    opponent: ClubData;
    isHome: boolean;
    importance: 1 | 2 | 3 | 4 | 5;
    forceKey?: boolean;
    keyReason?: string;
  }): MatchFixture => {
    const isDerby = rivalsSet.has(params.opponent.id);
    const isKey = Boolean(params.forceKey || isDerby || params.importance >= 4);
    const keyMatchReason =
      params.keyReason ??
      (isDerby
        ? '死敌德比焦点大战'
        : params.importance >= 5
          ? '冠军决战 / 生死淘汰赛'
          : params.importance === 4
            ? '关键战役'
            : undefined);
    return {
      id: params.id,
      season,
      week: clamp(params.week, 1, 52),
      competitionType: params.competitionType,
      competitionName: params.competitionName,
      roundName: params.roundName,
      homeClubId: params.isHome ? club.id : params.opponent.id,
      awayClubId: params.isHome ? params.opponent.id : club.id,
      opponentName: params.opponent.name,
      isHome: params.isHome,
      isDerby,
      isKeyMatch: isKey,
      keyMatchReason,
      importance: isDerby ? (Math.max(params.importance, 4) as 4 | 5) : params.importance,
      played: false,
    };
  };

  // Pre-season friendly at W3 (warm-up)
  const friendlyPool = allOtherClubs.filter((c) => c.countryCode !== club.countryCode);
  if (friendlyPool.length > 0) {
    const friendlyOpp = rng.pick(friendlyPool);
    fixtures.push(
      makeFixture({
        id: `fx_${season}_fr_1`,
        week: 3,
        competitionType: 'friendly',
        competitionName: '季前热身赛',
        roundName: '热身赛',
        opponent: friendlyOpp,
        isHome: rng.chance(0.5),
        importance: 1,
      }),
    );
  }

  // Build available weeks for league matches (skip winter break W25-W26 if enabled)
  const availableLeagueWeeks: number[] = [];
  for (let w = 6; w <= 50; w++) {
    if (league.rules.hasWinterBreak && (w === 25 || w === 26)) continue;
    // Reserve some slots for cups/continental if needed, but keep 36-43 league slots
    availableLeagueWeeks.push(w);
  }

  // Build balanced double round-robin pairings
  const firstHalf = rng.shuffle(sameLeagueOpponents);
  const secondHalf = rng.shuffle(sameLeagueOpponents);
  const leaguePairings: { opp: ClubData; isHome: boolean }[] = [];
  firstHalf.forEach((opp, idx) => {
    leaguePairings.push({ opp, isHome: idx % 2 === 0 });
  });
  secondHalf.forEach((opp, idx) => {
    leaguePairings.push({ opp, isHome: idx % 2 !== 0 });
  });

  // Cap to available weeks so each week stays clean and scannable
  const totalLeagueMatches = Math.min(leaguePairings.length, availableLeagueWeeks.length);
  const step = totalLeagueMatches > 1 ? (availableLeagueWeeks.length - 1) / (totalLeagueMatches - 1) : 1;

  for (let i = 0; i < totalLeagueMatches; i++) {
    const week = availableLeagueWeeks[Math.round(i * step)];
    const { opp, isHome } = leaguePairings[i];
    const isOpener = i === 0;
    const isFinale = i === totalLeagueMatches - 1;
    const isTopOpp = opp.reputation >= Math.max(club.reputation + 2, 82);
    const importance: 1 | 2 | 3 | 4 | 5 = isFinale
      ? 4
      : isTopOpp && league.tier === 1
        ? 4
        : isOpener
          ? 3
          : 2;

    let forceKey = false;
    let keyReason: string | undefined;
    if (isDebutCareer && isOpener) {
      forceKey = true;
      keyReason = '职业生涯一线队首秀！';
    } else if (isFinale) {
      forceKey = true;
      keyReason = '赛季收官决战';
    } else if (rivalsSet.has(opp.id)) {
      forceKey = true;
      keyReason = '同城 / 宿敌德比焦点战';
    } else if (isTopOpp && league.tier === 1 && i > 4 && i % 3 === 0) {
      forceKey = true;
      keyReason = '联赛强强对话';
    }

    fixtures.push(
      makeFixture({
        id: `fx_${season}_lg_${i + 1}`,
        week,
        competitionType: 'league',
        competitionName: league.shortName,
        roundName: `第 ${i + 1} 轮`,
        opponent: opp,
        isHome,
        importance,
        forceKey,
        keyReason,
      }),
    );
  }

  // Domestic Cup fixtures (placed on distinct cup weeks so player can play both cleanly)
  const domesticPool = allOtherClubs.filter((c) => c.countryCode === club.countryCode);
  if (domesticPool.length >= 2) {
    const cupRounds: { week: number; roundName: string; importance: 2 | 3 | 4 | 5; keyReason?: string }[] = [
      { week: 14, roundName: '十六强赛', importance: 2 },
      { week: 24, roundName: '八强赛', importance: 3 },
      { week: 39, roundName: '半决赛', importance: 4, keyReason: `${league.cupName}半决赛` },
      { week: 47, roundName: '决赛', importance: 5, keyReason: `${league.cupName}决赛` },
    ];
    for (let i = 0; i < cupRounds.length; i++) {
      // Lower-reputation clubs have smaller chance of deep cup runs scheduled later, or schedule top 3
      if (i >= 2 && club.reputation < 68 && rng.chance(0.4)) continue;
      const r = cupRounds[i];
      const opp = rng.pick(domesticPool);
      fixtures.push(
        makeFixture({
          id: `fx_${season}_cup_${i + 1}`,
          week: r.week,
          competitionType: 'domestic_cup',
          competitionName: league.cupName,
          roundName: r.roundName,
          opponent: opp,
          isHome: i === cupRounds.length - 1 ? true : rng.chance(0.5),
          importance: r.importance,
          forceKey: r.importance >= 4,
          keyReason: r.keyReason,
        }),
      );
    }
  }

  // Continental Competition fixtures if club qualifies
  const contComp = resolveClubContinentalComp(world, club.id);
  if (contComp) {
    const contPool = contComp.participants
      .filter((id) => id !== club.id)
      .map((id) => world.clubs[id])
      .filter((c): c is ClubData => Boolean(c));

    if (contPool.length > 0) {
      const stagePrefix = contComp.format === 'swiss_36' ? '瑞士轮' : contComp.format === 'group_32' ? '小组赛' : '淘汰赛';
      const contSchedule: { week: number; roundName: string; importance: 3 | 4 | 5; keyReason?: string }[] = [
        { week: 12, roundName: `${stagePrefix}第1轮`, importance: 3 },
        { week: 16, roundName: `${stagePrefix}第2轮`, importance: 3 },
        { week: 20, roundName: `${stagePrefix}第3轮`, importance: 3 },
        { week: 34, roundName: '十六强淘汰赛', importance: 4, keyReason: `${contComp.name}淘汰赛` },
        { week: 41, roundName: '四分之一决赛', importance: 4, keyReason: `${contComp.name}八强焦点战` },
        { week: 48, roundName: '半决赛生死战', importance: 5, keyReason: `${contComp.name}半决赛` },
      ];

      for (let i = 0; i < contSchedule.length; i++) {
        // Group/swiss stages always scheduled; late knockouts weighted by club strength
        if (i >= 4 && club.reputation < 76 && rng.chance(0.55)) continue;
        const s = contSchedule[i];
        const opp = rng.pick(contPool);
        fixtures.push(
          makeFixture({
            id: `fx_${season}_${contComp.id}_${i + 1}`,
            week: s.week,
            competitionType: contComp.id,
            competitionName: contComp.name,
            roundName: s.roundName,
            opponent: opp,
            isHome: rng.chance(0.5),
            importance: s.importance,
            forceKey: s.importance >= 4,
            keyReason: s.keyReason,
          }),
        );
      }
    }
  }

  return fixtures.sort((a, b) => a.week - b.week || b.importance - a.importance);
}

// ============================================================================
// 3. Weekly Global League & Continental Simulation
// ============================================================================

function simulateAiPairing(
  home: ClubData,
  away: ClubData,
  rng: SeededRNG,
): { homeGoals: number; awayGoals: number } {
  const diff = (clubStrength(home) + 3.2 - clubStrength(away)) * 0.042;
  const homeLambda = clamp(1.42 + diff, 0.35, 3.4);
  const awayLambda = clamp(1.18 - diff * 0.85, 0.28, 3.1);
  return {
    homeGoals: samplePoisson(homeLambda, rng),
    awayGoals: samplePoisson(awayLambda, rng),
  };
}

function simulateLeagueRound(
  rows: LeagueTableRow[],
  clubsMap: Record<string, ClubData>,
  rng: SeededRNG,
  excludeClubId?: string,
): LeagueTableRow[] {
  const pool = rng.shuffle(rows.map((r) => r.clubId));
  for (let i = 0; i + 1 < pool.length; i += 2) {
    const hId = pool[i];
    const aId = pool[i + 1];
    if (excludeClubId && (hId === excludeClubId || aId === excludeClubId)) {
      continue; // Player's own club results recorded via player match resolution
    }
    const home = clubsMap[hId];
    const away = clubsMap[aId];
    if (!home || !away) continue;
    const { homeGoals, awayGoals } = simulateAiPairing(home, away, rng);
    applyMatchToStandings(rows, hId, aId, homeGoals, awayGoals);
  }
  return sortStandings(rows, clubsMap);
}

export function simulateWorldWeek(state: GameState, rng: SeededRNG): void {
  const { world, week, player } = state;

  // League active window: W6..W50
  if (week >= 6 && week <= 50) {
    const progressRatio = clamp((week - 5) / 43, 0, 1);

    for (const [leagueId, league] of Object.entries(world.leagues)) {
      if (league.rules.hasWinterBreak && (week === 25 || week === 26)) continue;
      const rows = world.standings[leagueId];
      if (!rows || rows.length < 2) continue;

      const fullMatchesPerTeam = Math.max(2, (rows.length - 1) * 2);
      const targetPlayed = Math.round(fullMatchesPerTeam * progressRatio);
      const avgPlayed = rows.reduce((sum, r) => sum + r.played, 0) / rows.length;

      if (avgPlayed < targetPlayed) {
        const excludeId =
          leagueId === world.clubs[player.clubId]?.leagueId ? player.clubId : undefined;
        world.standings[leagueId] = simulateLeagueRound(rows, world.clubs, rng, excludeId);
      }
    }
  }

  // Continental league/group phase progress (W10..W28)
  if (week >= 10 && week <= 28 && week % 3 === 0) {
    for (const comp of Object.values(world.continental)) {
      if (comp.format === 'knockout' || comp.leaguePhaseTable.length < 2) continue;
      const targetMatches = comp.format === 'swiss_36' ? 8 : 6;
      const avgPlayed =
        comp.leaguePhaseTable.reduce((s, r) => s + r.played, 0) / comp.leaguePhaseTable.length;
      if (avgPlayed < targetMatches) {
        comp.leaguePhaseTable = simulateLeagueRound(comp.leaguePhaseTable, world.clubs, rng);
      }
    }
  }
}

// ============================================================================
// 4. Season-End World Resolution
// ============================================================================

function finishAllLeagues(world: WorldRuntimeState, rng: SeededRNG): void {
  for (const [leagueId, rows] of Object.entries(world.standings)) {
    if (!rows || rows.length < 2) continue;
    const fullMatches = Math.max(2, (rows.length - 1) * 2);
    let guard = 0;
    while (guard < 45) {
      guard += 1;
      const minPlayed = Math.min(...rows.map((r) => r.played));
      if (minPlayed >= fullMatches) break;
      world.standings[leagueId] = simulateLeagueRound(world.standings[leagueId], world.clubs, rng);
    }
    world.standings[leagueId] = sortStandings(world.standings[leagueId], world.clubs);
  }
}

function simulateKnockoutTie(
  home: ClubData,
  away: ClubData,
  round: string,
  rng: SeededRNG,
): ContinentalBracketItem {
  const { homeGoals, awayGoals } = simulateAiPairing(home, away, rng);
  let winnerClubId: string;
  if (homeGoals > awayGoals) winnerClubId = home.id;
  else if (awayGoals > homeGoals) winnerClubId = away.id;
  else winnerClubId = rng.chance(clamp(0.5 + (clubStrength(home) - clubStrength(away)) * 0.015, 0.25, 0.75)) ? home.id : away.id;

  return {
    round,
    homeClubId: home.id,
    awayClubId: away.id,
    homeScore: homeGoals,
    awayScore: awayGoals,
    winnerClubId,
  };
}

function resolveContinentalCompetition(
  comp: ContinentalCompetitionState,
  clubs: Record<string, ClubData>,
  rng: SeededRNG,
): void {
  if (comp.participants.length === 0) {
    comp.championClubId = null;
    return;
  }

  let fieldIds: string[];
  if (comp.format !== 'knockout' && comp.leaguePhaseTable.length >= 8) {
    comp.leaguePhaseTable = sortStandings(comp.leaguePhaseTable, clubs);
    const advanceCount = comp.participants.length >= 16 ? 16 : 8;
    fieldIds = comp.leaguePhaseTable.slice(0, advanceCount).map((r) => r.clubId);
  } else {
    fieldIds = rng.shuffle(comp.participants).slice(0, comp.participants.length >= 16 ? 16 : Math.min(8, comp.participants.length));
  }

  const rounds: ContinentalBracketItem[] = [];
  let current = [...fieldIds];
  let safety = 0;
  while (current.length > 1 && safety < 6) {
    safety += 1;
    const roundName =
      current.length === 2
        ? '决赛'
        : current.length <= 4
          ? '半决赛'
          : current.length <= 8
            ? '四分之一决赛'
            : '十六强';
    const next: string[] = [];
    for (let i = 0; i + 1 < current.length; i += 2) {
      const h = clubs[current[i]];
      const a = clubs[current[i + 1]];
      if (!h || !a) {
        if (h) next.push(h.id);
        continue;
      }
      const tie = simulateKnockoutTie(h, a, roundName, rng);
      rounds.push(tie);
      next.push(tie.winnerClubId);
    }
    if (current.length % 2 === 1) {
      next.push(current[current.length - 1]);
    }
    current = next;
  }

  comp.knockoutRounds = rounds;
  comp.championClubId = current[0] ?? null;
}

function executePromotionAndRelegation(
  world: WorldRuntimeState,
  playerClubId: string,
  rng: SeededRNG,
): { playerNote?: string; headlines: NewsArticle[]; seasonNote: string } {
  const headlines: NewsArticle[] = [];
  let playerNote: string | undefined;

  for (const [topId, lowId] of PROMO_RELEGATION_PAIRS) {
    const topLeague = world.leagues[topId];
    const lowLeague = world.leagues[lowId];
    const topRows = world.standings[topId];
    const lowRows = world.standings[lowId];
    if (!topLeague || !lowLeague || !topRows || !lowRows) continue;

    const relCount = clamp(topLeague.rules.relegationSlots || 3, 1, Math.min(3, Math.floor(topRows.length / 4)));
    const directPromo = clamp(lowLeague.rules.promotionSlots || 2, 1, Math.min(relCount, Math.floor(lowRows.length / 4)));
    const hasPlayoff = relCount > directPromo && lowRows.length >= directPromo + 2;

    const relegatedIds = topRows.slice(-relCount).map((r) => r.clubId);
    const promotedIds = lowRows.slice(0, directPromo).map((r) => r.clubId);

    if (hasPlayoff) {
      const playoffPool = lowRows
        .slice(directPromo, directPromo + Math.max(2, lowLeague.rules.playoffSlots || 4))
        .map((r) => world.clubs[r.clubId])
        .filter((c): c is ClubData => Boolean(c));
      if (playoffPool.length > 0) {
        const winner = rng.weightedPick(
          playoffPool.map((c) => ({ item: c, weight: Math.max(10, clubStrength(c) - 45) })),
        );
        promotedIds.push(winner.id);
      }
    }

    const swapCount = Math.min(relegatedIds.length, promotedIds.length);
    for (let i = 0; i < swapCount; i++) {
      const relClub = world.clubs[relegatedIds[i]];
      const proClub = world.clubs[promotedIds[i]];
      if (!relClub || !proClub) continue;

      relClub.leagueId = lowId;
      relClub.reputation = clamp(relClub.reputation - 2, 42, 96);
      proClub.leagueId = topId;
      proClub.reputation = clamp(proClub.reputation + 3, 45, 96);

      if (relClub.id === playerClubId) {
        playerNote = `随 ${relClub.name} 遗憾降入 ${lowLeague.shortName}`;
      } else if (proClub.id === playerClubId) {
        playerNote = `随 ${proClub.name} 成功升入 ${topLeague.shortName}！`;
      }
    }

    topLeague.rules.teamCount = getLeagueClubs(world, topId).length;
    lowLeague.rules.teamCount = getLeagueClubs(world, lowId).length;
  }

  return { playerNote, headlines, seasonNote: playerNote ?? '' };
}

function simulateInternationalTournament(
  state: GameState,
  rng: SeededRNG,
): { summary?: string; trophiesWon: string[] } {
  const { world, player, season } = state;
  const tour = world.internationalTournament;
  if (!tour) return { trophiesWon: [] };

  const trophiesWon: string[] = [];
  const country = getCountrySafe(player.nationality);
  const strength = country.nationalTeamStrength;

  // Determine call-up threshold relative to national team strength
  const threshold = clamp(strength - 16, 56, 79);
  const formBonus = player.currentSeasonStats.avgRating >= 7.1 ? 4 : 0;
  const calledUp = !player.medical.activeInjury && player.ovr + formBonus >= threshold;

  tour.calledUp = calledUp;
  player.nationalTeamCallUp = calledUp;

  // Pick tournament champion weighted by confederation strength
  const candidateCodes =
    tour.type === 'euro'
      ? ['FRA', 'ESP', 'ENG', 'GER', 'POR', 'NED', 'ITA', 'BEL', 'CRO']
      : tour.type === 'copa_america'
        ? ['ARG', 'BRA', 'URU', 'COL', 'CHI', 'ECU']
        : tour.type === 'asian_cup'
          ? ['JPN', 'KOR', 'IRN', 'AUS', 'KSA', 'CHN']
          : tour.type === 'afcon'
            ? ['MAR', 'SEN', 'NGA', 'EGY', 'CIV', 'GHA', 'CMR']
            : ['ARG', 'FRA', 'ESP', 'ENG', 'BRA', 'GER', 'POR', 'NED', 'ITA'];

  const weighted = candidateCodes.map((code) => {
    const c = getCountrySafe(code);
    const boost = code === player.nationality && calledUp ? Math.max(0, (player.ovr - 78) * 1.4) : 0;
    return { item: code, weight: Math.pow(Math.max(10, c.nationalTeamStrength - 52 + boost), 2.1) };
  });

  const champCode = rng.weightedPick(weighted);
  tour.championCountryCode = champCode;

  if (!calledUp) {
    tour.stageReached = '未获征召';
    return {
      summary: `${tour.name}落幕，冠军为 ${getCountrySafe(champCode).name}（你本期遗憾落选大名单）。`,
      trophiesWon,
    };
  }

  // Player participated!
  const isChamp = champCode === player.nationality;
  let stage: string;
  let matches: number;
  if (isChamp) {
    stage = '冠军！';
    matches = 6;
  } else {
    const strengthDiff = strength - 74;
    const roll = rng.next() + strengthDiff * 0.015;
    if (roll > 0.85) {
      stage = '亚军（决赛惜败）';
      matches = 6;
    } else if (roll > 0.65) {
      stage = '四强';
      matches = 5;
    } else if (roll > 0.38) {
      stage = '八强';
      matches = 4;
    } else if (roll > 0.18) {
      stage = '十六强';
      matches = 4;
    } else {
      stage = '小组赛出局';
      matches = 3;
    }
  }

  const posGoalRate =
    player.position === 'ST' ? 0.45 : player.position === 'LW' || player.position === 'RW' || player.position === 'CAM' ? 0.28 : player.position === 'GK' ? 0 : 0.1;
  const posAssistRate =
    player.position === 'CAM' || player.position === 'LW' || player.position === 'RW' ? 0.26 : player.position === 'GK' ? 0 : 0.12;

  const goals = samplePoisson(matches * posGoalRate * clamp(player.ovr / 78, 0.7, 1.35), rng);
  const assists = samplePoisson(matches * posAssistRate * clamp(player.ovr / 78, 0.7, 1.35), rng);

  tour.stageReached = stage;
  tour.playerMatches = matches;
  tour.playerGoals = goals;
  tour.playerAssists = assists;

  player.nationalTeamCaps += matches;
  player.nationalTeamGoals += goals;
  player.nationalTeamAssists += assists;
  player.currentSeasonStats.nationalCaps += matches;
  player.currentSeasonStats.nationalGoals += goals;

  if (isChamp) {
    trophiesWon.push(tour.name);
    state.trophies.push({
      id: `tr_nt_${tour.type}_${season}`,
      season,
      name: tour.name,
      competitionType: tour.type === 'world_cup' ? 'world_cup' : 'continental_cup',
      clubName: country.name,
      tier: tour.type === 'world_cup' ? 'legendary' : 'major',
    });
    updateMediaPersonaAndImprints(player, {
      type: 'national_hero',
      season,
      clubId: player.clubId,
      clubName: country.name,
    });
    state.milestones.push({
      season,
      week: 52,
      title: `率领${country.name}夺得 ${tour.name}`,
      detail: `大赛出场 ${matches} 次，贡献 ${goals} 球 ${assists} 助攻，站上国际足坛之巅！`,
      category: 'international',
    });
  }

  return {
    summary: `${tour.name}：${country.name}止步「${stage}」，你出战 ${matches} 场（${goals}球${assists}助）；最终冠军：${getCountrySafe(champCode).name}。`,
    trophiesWon,
  };
}

function simulateAiTransfers(
  world: WorldRuntimeState,
  playerClubId: string,
  season: number,
  rng: SeededRNG,
): string[] {
  const headlines: string[] = [];
  const moveCount = rng.int(4, 7);
  const stars = world.iconicStars.filter((s) => s.age <= 34);
  const richClubs = Object.values(world.clubs).filter((c) => c.budgetTier >= 4 && c.reputation >= 78);

  if (richClubs.length < 3 || stars.length === 0) return headlines;

  const shuffledStars = rng.shuffle(stars);
  for (const star of shuffledStars) {
    if (headlines.length >= moveCount) break;
    if (headlines.length >= 2 && rng.chance(0.42)) continue;
    const fromClub = world.clubs[star.clubId];
    const targetPool = richClubs.filter((c) => c.id !== star.clubId && c.id !== playerClubId);
    if (!fromClub || targetPool.length === 0) continue;
    const toClub = rng.pick(targetPool);
    const feeMillion = Math.round(clamp((star.ovr - 72) * 5.8 + rng.range(-10, 22), 18, 185));
    const entry: WorldTransferLogItem = {
      season,
      week: rng.int(1, 9),
      playerName: star.name,
      fromClubName: fromClub.name,
      toClubName: toClub.name,
      feeMillion,
      isPlayer: false,
    };
    star.clubId = toClub.id;
    world.transferLog = [entry, ...world.transferLog].slice(0, 60);
    headlines.push(`${star.name} 以 €${feeMillion}M 从 ${fromClub.name} 转投 ${toClub.name}`);
  }

  return headlines;
}

function ageAndRefreshIconicStars(world: WorldRuntimeState, rng: SeededRNG): void {
  const nextStars = [];
  const positions: Position[] = ['ST', 'LW', 'RW', 'CAM', 'CM', 'CB', 'GK'];
  const countryCodes = ['ENG', 'ESP', 'FRA', 'BRA', 'ARG', 'GER', 'ITA', 'POR', 'NED'];
  const topClubs = Object.values(world.clubs).filter((c) => c.reputation >= 82);

  for (const star of world.iconicStars) {
    const aged = { ...star, age: star.age + 1 };
    if (aged.age <= 24) {
      aged.ovr = clamp(aged.ovr + rng.int(0, 2), 75, 95);
    } else if (aged.age >= 31) {
      aged.ovr = clamp(aged.ovr - rng.int(1, 3), 68, 95);
    }
    if (aged.age <= 38 && aged.ovr >= 74) {
      nextStars.push(aged);
    }
  }

  // Keep a vibrant pool of 10-12 AI world-class rivals
  while (nextStars.length < 10 && topClubs.length > 0) {
    const code = rng.pick(countryCodes);
    const country = getCountrySafe(code);
    const club = rng.pick(topClubs);
    nextStars.push({
      name: `${rng.pick(country.firstNames)}·${rng.pick(country.lastNames)}`,
      clubId: club.id,
      countryCode: code,
      position: rng.pick(positions),
      ovr: rng.int(84, 92),
      age: rng.int(19, 23),
    });
  }

  world.iconicStars = nextStars;
}

function computeWorldAwards(
  state: GameState,
  playerLeagueWon: boolean,
  playerUclWon: boolean,
  playerNtWon: boolean,
  rng: SeededRNG,
): { entry: WorldAwardEntry; playerAwards: string[] } {
  const { world, player, season } = state;
  const playerClub = world.clubs[player.clubId];
  const playerLeague: LeagueData | undefined = playerClub ? world.leagues[playerClub.leagueId] : undefined;
  const playerCountry = getCountrySafe(player.nationality);
  const playerStats = player.currentSeasonStats;
  const playerAwards: string[] = [];

  // Strict Ballon d'Or league weight (e.g., PL/LaLiga 1.0, KSA 0.55, MLS 0.6)
  const playerLeagueWeight = playerLeague?.rules.ballonDorLeagueWeight ?? 0.7;

  interface Candidate {
    name: string;
    clubName: string;
    countryCode: string;
    isPlayer: boolean;
    score: number;
    goals: number;
    age: number;
    leagueId: string;
    isEurope: boolean;
  }

  const candidates: Candidate[] = [];

  // Add AI iconic stars
  for (const star of world.iconicStars) {
    const club = world.clubs[star.clubId];
    const league = club ? world.leagues[club.leagueId] : undefined;
    const lw = league?.rules.ballonDorLeagueWeight ?? 0.85;
    const goalBase = star.position === 'ST' ? 24 : star.position === 'LW' || star.position === 'RW' ? 17 : star.position === 'CAM' ? 12 : star.position === 'GK' ? 0 : 6;
    const aiGoals = star.position === 'GK' ? 0 : Math.max(2, Math.round(goalBase * clamp(star.ovr / 87, 0.7, 1.35) + rng.int(-5, 9)));
    const aiAssists = star.position === 'GK' ? 0 : rng.int(4, 15);
    const aiTrophyBonus =
      (world.continental.ucl?.championClubId === star.clubId ? 18 : 0) +
      (world.standings[club?.leagueId ?? '']?.[0]?.clubId === star.clubId ? 10 : 0) +
      (world.internationalTournament?.championCountryCode === star.countryCode ? 16 : 0);

    const score = (star.ovr * 0.82 + aiGoals * 0.75 + aiAssists * 0.45 + aiTrophyBonus) * lw + rng.range(-4, 6);
    candidates.push({
      name: star.name,
      clubName: club?.name ?? '欧洲豪门',
      countryCode: star.countryCode,
      isPlayer: false,
      score: Math.round(score * 10) / 10,
      goals: aiGoals,
      age: star.age,
      leagueId: league?.id ?? 'esp_1',
      isEurope: EUROPEAN_TOP_LEAGUES.has(league?.id ?? ''),
    });
  }

  // Add player candidate
  const pTrophyBonus =
    (playerUclWon ? 20 : 0) +
    (playerLeagueWon ? 11 : 0) +
    (playerNtWon ? 18 : 0);
  const pPerf =
    player.position === 'GK'
      ? playerStats.cleanSheets * 1.45 + Math.max(0, playerStats.avgRating - 6.2) * 14
      : playerStats.goals * 0.92 + playerStats.assists * 0.58 + Math.max(0, playerStats.avgRating - 6.3) * 10;
  const playerScore =
    playerStats.appearances >= 12
      ? (player.ovr * 0.8 + pPerf + pTrophyBonus) * playerLeagueWeight + (playerCountry.ballonDorWeight - 0.8) * 6
      : 0;

  if (playerStats.appearances >= 10) {
    candidates.push({
      name: player.name,
      clubName: playerClub?.name ?? '',
      countryCode: player.nationality,
      isPlayer: true,
      score: Math.round(Math.max(0, playerScore) * 10) / 10,
      goals: playerStats.goals,
      age: player.age,
      leagueId: playerLeague?.id ?? '',
      isEurope: EUROPEAN_TOP_LEAGUES.has(playerLeague?.id ?? ''),
    });
  }

  // Sort Ballon d'Or Top 5
  const ballonDorTop = [...candidates]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((c) => ({
      name: c.name,
      clubName: c.clubName,
      countryCode: c.countryCode,
      isPlayer: c.isPlayer,
      score: c.score,
    }));

  if (ballonDorTop[0]?.isPlayer) {
    playerAwards.push('金球奖');
    state.trophies.push({
      id: `tr_bdor_${season}`,
      season,
      name: `${season} 金球奖`,
      competitionType: 'award',
      clubName: playerClub?.name ?? '',
      tier: 'legendary',
    });
    state.milestones.push({
      season,
      week: 52,
      title: '荣膺世界足坛最高荣耀：金球奖！',
      detail: `${formatSeasonLabel(season)} 赛季力压群雄捧起金球奖！`,
      category: 'trophy',
    });
  }

  // Golden Boy (<= 21)
  const youngCandidates = candidates.filter((c) => c.age <= 21 && c.isEurope).sort((a, b) => b.score - a.score);
  const goldenBoyWinner = youngCandidates[0] ?? {
    name: '足坛新星',
    clubName: '欧洲青训营',
    countryCode: 'ESP',
    isPlayer: false,
  };
  if (goldenBoyWinner.isPlayer) {
    playerAwards.push('欧洲金童奖');
    state.trophies.push({
      id: `tr_gboy_${season}`,
      season,
      name: `${season} 欧洲金童奖`,
      competitionType: 'award',
      clubName: playerClub?.name ?? '',
      tier: 'individual',
    });
  }

  // European Golden Shoe
  const euroShooters = candidates
    .filter((c) => c.isEurope && c.goals > 0)
    .sort((a, b) => b.goals - a.goals);
  const goldenShoeWinner = euroShooters[0] ?? {
    name: '欧洲射手王',
    clubName: '欧洲豪门',
    goals: 24,
    isPlayer: false,
  };
  if (goldenShoeWinner.isPlayer && goldenShoeWinner.goals >= 18) {
    playerAwards.push('欧洲金靴奖');
    state.trophies.push({
      id: `tr_gshoe_${season}`,
      season,
      name: `${season} 欧洲金靴奖`,
      competitionType: 'award',
      clubName: playerClub?.name ?? '',
      tier: 'individual',
    });
  }

  // League Top Scorers (top 5 + player league)
  const scorerLeagues = new Set(['eng_1', 'esp_1', 'ita_1', 'ger_1', 'fra_1']);
  if (playerLeague) scorerLeagues.add(playerLeague.id);
  const leagueTopScorer: WorldAwardEntry['leagueTopScorer'] = [];

  for (const lid of scorerLeagues) {
    const inLeague = candidates.filter((c) => c.leagueId === lid).sort((a, b) => b.goals - a.goals);
    if (inLeague.length > 0 && inLeague[0].goals >= 10) {
      leagueTopScorer.push({
        leagueId: lid,
        name: inLeague[0].name,
        clubName: inLeague[0].clubName,
        goals: inLeague[0].goals,
        isPlayer: inLeague[0].isPlayer,
      });
      if (inLeague[0].isPlayer && lid === playerLeague?.id) {
        const name = `${playerLeague.shortName}金靴`;
        playerAwards.push(name);
        state.trophies.push({
          id: `tr_lgs_${lid}_${season}`,
          season,
          name: `${formatSeasonLabel(season)} ${name}`,
          competitionType: 'award',
          clubName: playerClub?.name ?? '',
          tier: 'individual',
        });
      }
    }
  }

  const entry: WorldAwardEntry = {
    season,
    ballonDor: ballonDorTop,
    goldenBoy: {
      name: goldenBoyWinner.name,
      clubName: goldenBoyWinner.clubName,
      countryCode: goldenBoyWinner.countryCode,
      isPlayer: goldenBoyWinner.isPlayer,
    },
    europeanGoldenShoe: {
      name: goldenShoeWinner.name,
      clubName: goldenShoeWinner.clubName,
      goals: goldenShoeWinner.goals,
      isPlayer: goldenShoeWinner.isPlayer,
    },
    leagueTopScorer,
  };

  world.awardsHistory = [entry, ...world.awardsHistory].slice(0, 30);
  return { entry, playerAwards };
}

export function processSeasonEndWorld(
  state: GameState,
  rng: SeededRNG,
): SeasonEndWorldResult {
  const { world, player, season } = state;
  const playerClub = world.clubs[player.clubId];
  const playerLeague = playerClub ? world.leagues[playerClub.leagueId] : undefined;

  // 1. Finish all league tables
  finishAllLeagues(world, rng);
  const leagueFinish = getPlayerLeagueRank(state);
  const trophiesWon: string[] = [];

  let playerLeagueWon = false;
  if (playerClub && playerLeague && leagueFinish === 1) {
    const minApps = playerLeague.rules.medalMinAppearances ?? 5;
    if (player.currentSeasonStats.appearances >= minApps) {
      const titleName = `${playerLeague.shortName}冠军`;
      trophiesWon.push(titleName);
      playerLeagueWon = true;
      state.trophies.push({
        id: `tr_lg_${playerLeague.id}_${season}`,
        season,
        name: `${formatSeasonLabel(season)} ${titleName}`,
        competitionType: 'league',
        clubName: playerClub.name,
        tier: playerLeague.tier === 1 ? 'major' : 'minor',
      });
    }
  }

  // 2. Domestic Cup champion (quick weighted resolution)
  if (playerClub && playerLeague) {
    const sameCountry = Object.values(world.clubs).filter((c) => c.countryCode === playerClub.countryCode);
    if (sameCountry.length > 0) {
      const cupWinner = rng.weightedPick(
        sameCountry.map((c) => ({ item: c, weight: Math.pow(Math.max(10, clubStrength(c) - 42), 2.2) })),
      );
      if (cupWinner.id === playerClub.id && player.currentSeasonStats.appearances >= 2) {
        const cupTitle = playerLeague.cupName;
        trophiesWon.push(cupTitle);
        state.trophies.push({
          id: `tr_cup_${playerLeague.id}_${season}`,
          season,
          name: `${formatSeasonLabel(season)} ${cupTitle}`,
          competitionType: 'domestic_cup',
          clubName: playerClub.name,
          tier: 'minor',
        });
      }
    }
  }

  // 3. Resolve all 5 continental competitions
  let playerUclWon = false;
  for (const comp of Object.values(world.continental)) {
    resolveContinentalCompetition(comp, world.clubs, rng);
    if (
      playerClub &&
      comp.championClubId === playerClub.id &&
      player.currentSeasonStats.appearances >= 3
    ) {
      trophiesWon.push(comp.name);
      if (comp.id === 'ucl') playerUclWon = true;
      state.trophies.push({
        id: `tr_cont_${comp.id}_${season}`,
        season,
        name: `${formatSeasonLabel(season)} ${comp.name}`,
        competitionType: comp.id,
        clubName: playerClub.name,
        tier: comp.id === 'ucl' ? 'legendary' : 'major',
      });
    }
  }

  // 4. International tournament
  const intlRes = simulateInternationalTournament(state, rng);
  trophiesWon.push(...intlRes.trophiesWon);

  // 5. Compute World Awards BEFORE promotion/relegation mutates club leagues
  const { entry: awardEntry, playerAwards } = computeWorldAwards(
    state,
    playerLeagueWon,
    playerUclWon,
    intlRes.trophiesWon.length > 0,
    rng,
  );

  // 6. Execute promotion/relegation & playoffs across the 5 linked top-2 tiers
  const prRes = executePromotionAndRelegation(world, player.clubId, rng);

  // 7. Global AI blockbuster transfers & manager carousel
  const transferHeadlines = simulateAiTransfers(world, player.clubId, season, rng);
  const carouselEvents = simulateManagerCarousel(world, player, season, rng);
  const managerHeadlines = carouselEvents.map((e) => e.headline);

  if (carouselEvents.length > 0) {
    pushNewsArticles(
      state,
      carouselEvents.slice(0, 3).map((ev, i) => ({
        id: `news_mgr_${season}_${i}_${rng.int(100, 999)}`,
        season,
        week: 52,
        voice: 'official',
        outletName: '足坛人事快讯',
        headline: ev.headline,
        body: ev.detail,
        tags: ['主帅', '足坛'],
        isImportant: ev.type === 'mentor_arrived' || ev.type === 'rival_arrived' || ev.type === 'mentor_promoted',
      })),
    );
  }

  // 8. Refresh AI iconic stars pool
  ageAndRefreshIconicStars(world, rng);

  return {
    leagueFinish,
    promotedOrRelegated: prRes.playerNote,
    trophiesWon,
    individualAwards: playerAwards,
    awardEntry,
    internationalSummary: intlRes.summary,
    managerHeadlines,
    transferHeadlines,
  };
}
