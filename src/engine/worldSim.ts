// ============================================================================
// Pure TypeScript Engine: Global Leagues, Domestic Cups, Continental Cups,
// International Tournaments, Promotion/Relegation, AI Transfers & World Awards
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

import type {
  ClubData,
  ContinentalBracketItem,
  ContinentalCompetitionState,
  ContinentalFixture,
  ContinentalGroup,
  CountryData,
  DomesticCupState,
  DomesticCupTie,
  GameState,
  InternationalTournamentState,
  LeagueData,
  LeagueSeasonSchedule,
  LeagueTableRow,
  MatchCompetitionType,
  MatchFixture,
  NewsArticle,
  PlayerState,
  Position,
  TrophyRecord,
  WorldAwardEntry,
  WorldRuntimeState,
  WorldTransferLogItem,
} from './types';
import { clamp, formatSeasonLabel, getRegisteredClubId } from './constants';
import { hashSeedString, SeededRNG } from './prng';
import { COUNTRIES_MAP } from '../data/countries';
import {
  createInternationalTournament,
  finishInternationalTournamentFast,
  getScheduledTournamentForCountry,
} from './internationalTournament';
import {
  simulateManagerCarousel,
  updateMediaPersonaAndImprints,
  type ManagerCarouselEvent,
} from './relationshipsAndLockerRoom';
import { pushNewsArticles } from './narrativeEngine';

// ============================================================================
// Constants & Helpers
// ============================================================================

const SCHEDULE_VERSION = 2;
const BYE_CLUB_ID = '__BYE__';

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

const CUP_ROUND_META: { roundIndex: number; roundName: string; week: number }[] = [
  { roundIndex: 0, roundName: '十六强赛', week: 14 },
  { roundIndex: 1, roundName: '八强赛', week: 24 },
  { roundIndex: 2, roundName: '半决赛', week: 39 },
  { roundIndex: 3, roundName: '决赛', week: 47 },
];

const GROUP_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;
const UCL_GROUP_WEEKS = [10, 13, 16, 19, 22, 25];
const UCL_SWISS_WEEKS = [10, 13, 16, 19, 22, 25, 28, 30];
const CONT_KO_LEG_WEEKS: Record<'playoff' | 'r16' | 'qf' | 'sf' | 'final', [number] | [number, number]> = {
  playoff: [32, 33],
  r16: [35, 36],
  qf: [40, 41],
  sf: [44, 45],
  final: [49],
};
const CONT_KO_STAGE_MATCHDAY: Record<'playoff' | 'r16' | 'qf' | 'sf' | 'final', number> = {
  playoff: 9,
  r16: 10,
  qf: 11,
  sf: 12,
  final: 13,
};
const CONT_STAGE_LABELS: Record<ContinentalFixture['stage'], string> = {
  group: '小组赛',
  league_phase: '联赛阶段',
  playoff: '淘汰赛附加赛',
  r16: '十六强',
  qf: '四分之一决赛',
  sf: '半决赛',
  final: '决赛',
};

const CONTINENTAL_ORDER: ContinentalCompetitionState['id'][] = [
  'ucl',
  'uel',
  'uecl',
  'libertadores',
  'afc_cl',
];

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

export interface TrophyEligibilityResult {
  eligible: boolean;
  appearances: number;
  required: number;
  reason: string;
}

export interface WorldMatchSettlementResult {
  settled: boolean;
  winnerClubId?: string;
  decidedByPenalties?: boolean;
  progressedFixtures: MatchFixture[];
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

function applyGoalsToRows(
  h: LeagueTableRow | undefined,
  a: LeagueTableRow | undefined,
  homeGoals: number,
  awayGoals: number,
): void {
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

export function applyMatchToStandings(
  rows: LeagueTableRow[],
  homeClubId: string,
  awayClubId: string,
  homeGoals: number,
  awayGoals: number,
): void {
  const h = rows.find((r) => r.clubId === homeClubId);
  const a = rows.find((r) => r.clubId === awayClubId);
  applyGoalsToRows(h, a, homeGoals, awayGoals);
}

function getLeagueClubs(world: WorldRuntimeState, leagueId: string): ClubData[] {
  return Object.values(world.clubs).filter((c) => c.leagueId === leagueId);
}

function getCountryCupName(world: WorldRuntimeState, countryCode: string): string {
  const leagues = Object.values(world.leagues)
    .filter((l) => l.countryCode === countryCode)
    .sort((a, b) => a.tier - b.tier || b.reputation - a.reputation);
  return leagues[0]?.cupName ?? `${getCountrySafe(countryCode).name}杯`;
}

function getPlayerLeagueRank(state: GameState): number {
  const registeredClubId = getRegisteredClubId(state.player);
  if (!registeredClubId) return 0;
  const club = state.world.clubs[registeredClubId];
  if (!club) return 0;
  const rows = state.world.standings[club.leagueId] ?? [];
  const idx = rows.findIndex((r) => r.clubId === club.id);
  return idx >= 0 ? idx + 1 : 0;
}

function resolveClubContinentalComp(
  world: WorldRuntimeState,
  clubId: string,
): ContinentalCompetitionState | null {
  for (const key of CONTINENTAL_ORDER) {
    const comp = world.continental[key];
    if (comp && comp.participants.includes(clubId)) return comp;
  }
  return null;
}

export function getContinentalCompetitionForClub(
  world: WorldRuntimeState,
  clubId: string,
): ContinentalCompetitionState | null {
  return resolveClubContinentalComp(world, clubId);
}

export function getDomesticCupStateForClub(
  world: WorldRuntimeState,
  clubId: string,
): DomesticCupState | null {
  const club = world.clubs[clubId];
  if (!club) return null;
  return world.domesticCups?.[club.countryCode] ?? null;
}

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

function resolvePenaltyWinner(
  home: ClubData | undefined,
  away: ClubData | undefined,
  homeClubId: string,
  awayClubId: string,
  rng: SeededRNG,
): string {
  const hStr = home ? clubStrength(home) : 70;
  const aStr = away ? clubStrength(away) : 70;
  const homeWinProb = clamp(0.5 + (hStr - aStr) * 0.012, 0.35, 0.65);
  return rng.chance(homeWinProb) ? homeClubId : awayClubId;
}

// ============================================================================
// 1. Deterministic Circle Method Double Round-Robin & Calendar
// ============================================================================

export function makeLeagueFixtureId(
  season: number,
  leagueId: string,
  roundIndex: number,
  homeClubId: string,
  awayClubId: string,
): string {
  return `fx_${season}_lg_${leagueId}_r${roundIndex}_${homeClubId}_${awayClubId}`;
}

/**
 * Pure O(N) Circle Method pairing generator for strict double round-robin.
 * - First half (0 .. effectiveN - 2): every pair meets exactly once.
 * - Second half (effectiveN - 1 .. 2*(effectiveN - 1) - 1): strictly reverses home/away.
 * - Odd team counts automatically insert a BYE placeholder and omit BYE pairings.
 */
export function getCircleMethodRoundPairings(
  orderedClubIds: string[],
  roundIndex: number,
): { homeClubId: string; awayClubId: string }[] {
  const n = orderedClubIds.length;
  if (n < 2) return [];

  const teams = n % 2 === 1 ? [...orderedClubIds, BYE_CLUB_ID] : orderedClubIds;
  const effectiveN = teams.length;
  const halfRounds = effectiveN - 1;
  const totalRounds = halfRounds * 2;
  if (roundIndex < 0 || roundIndex >= totalRounds) return [];

  const isSecondHalf = roundIndex >= halfRounds;
  const r = roundIndex % halfRounds;

  const getSlot = (pos: number): string => {
    if (pos === 0) return teams[0];
    return teams[1 + ((pos - 1 + r) % halfRounds)];
  };

  const pairings: { homeClubId: string; awayClubId: string }[] = [];
  const matchesPerRound = effectiveN / 2;

  for (let i = 0; i < matchesPerRound; i++) {
    const tA = getSlot(i);
    const tB = getSlot(effectiveN - 1 - i);
    if (tA === BYE_CLUB_ID || tB === BYE_CLUB_ID) continue;

    // Balance home/away cleanly in first half; strictly invert in second half
    const flipFirstHalf = i === 0 ? r % 2 === 1 : (i + r) % 2 === 1;
    let homeClubId = flipFirstHalf ? tB : tA;
    let awayClubId = flipFirstHalf ? tA : tB;

    if (isSecondHalf) {
      const tmp = homeClubId;
      homeClubId = awayClubId;
      awayClubId = tmp;
    }

    pairings.push({ homeClubId, awayClubId });
  }

  return pairings;
}

function buildRoundCalendar(totalRounds: number, hasWinterBreak: boolean): Record<number, number[]> {
  const calendar: Record<number, number[]> = {};
  if (totalRounds <= 0) return calendar;

  const availableWeeks: number[] = [];
  for (let w = 4; w <= 49; w++) {
    if (hasWinterBreak && (w === 25 || w === 26)) continue;
    availableWeeks.push(w);
  }

  for (let r = 0; r < totalRounds; r++) {
    const idx = Math.min(
      availableWeeks.length - 1,
      Math.floor((r * availableWeeks.length) / totalRounds),
    );
    const week = availableWeeks[idx];
    if (!calendar[week]) calendar[week] = [];
    calendar[week].push(r);
  }

  return calendar;
}

export function getLeagueScheduleWeekForRound(
  schedule: LeagueSeasonSchedule,
  roundIndex: number,
): number {
  const entries = Object.entries(schedule.roundCalendar);
  for (const [weekStr, rounds] of entries) {
    if (rounds.includes(roundIndex)) {
      return Number(weekStr);
    }
  }
  // Fallback linear interpolation across W4..W49
  if (schedule.totalRounds <= 1) return 4;
  return clamp(4 + Math.round((roundIndex / (schedule.totalRounds - 1)) * 45), 4, 49);
}

function buildLeagueSeasonSchedule(
  league: LeagueData,
  clubs: ClubData[],
  season: number,
): LeagueSeasonSchedule {
  const seasonSeed = hashSeedString(`${season}|league_schedule|${league.id}`);
  const schedRng = new SeededRNG(seasonSeed);
  const canonicalIds = clubs.map((c) => c.id).sort((a, b) => a.localeCompare(b));
  const orderedClubIds = schedRng.shuffle(canonicalIds);
  const effectiveN = orderedClubIds.length % 2 === 1 ? orderedClubIds.length + 1 : orderedClubIds.length;
  const totalRounds = effectiveN >= 2 ? 2 * (effectiveN - 1) : 0;

  return {
    leagueId: league.id,
    season,
    seasonSeed,
    scheduleVersion: SCHEDULE_VERSION,
    orderedClubIds,
    totalRounds,
    roundCalendar: buildRoundCalendar(totalRounds, league.rules.hasWinterBreak),
    nextRoundIndex: 0,
    settledFixtureIds: [],
  };
}

function makeLeagueMatchRng(
  season: number,
  leagueId: string,
  roundIndex: number,
  homeClubId: string,
  awayClubId: string,
): SeededRNG {
  return new SeededRNG(hashSeedString(`${season}|${leagueId}|r${roundIndex}|${homeClubId}|${awayClubId}`));
}

// ============================================================================
// 2. Domestic Cup Single-Elimination Bracket
// ============================================================================

function getCupStartRoundIndex(clubCount: number): number {
  if (clubCount >= 16) return 0; // R16 -> QF -> SF -> Final
  if (clubCount >= 8) return 1;  // QF -> SF -> Final (e.g. Scotland 12 clubs)
  if (clubCount >= 4) return 2;  // SF -> Final
  return 3;                      // Final
}

function getCupBracketSize(startRoundIndex: number): number {
  return Math.pow(2, 4 - startRoundIndex);
}

function buildDomesticCupForCountry(
  world: WorldRuntimeState,
  countryCode: string,
  season: number,
  playerClubId?: string,
): DomesticCupState | null {
  const clubs = Object.values(world.clubs)
    .filter((c) => c.countryCode === countryCode)
    .sort((a, b) => {
      const la = world.leagues[a.leagueId]?.tier ?? 2;
      const lb = world.leagues[b.leagueId]?.tier ?? 2;
      if (la !== lb) return la - lb;
      return (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)) || a.id.localeCompare(b.id);
    });

  if (clubs.length < 2) return null;

  const startRoundIndex = getCupStartRoundIndex(clubs.length);
  const bracketSize = getCupBracketSize(startRoundIndex);
  const selected = clubs.slice(0, bracketSize);

  // Guarantee player's club participates when in this country
  if (
    playerClubId &&
    world.clubs[playerClubId]?.countryCode === countryCode &&
    !selected.some((c) => c.id === playerClubId)
  ) {
    const playerClub = world.clubs[playerClubId];
    if (playerClub && selected.length > 0) {
      selected[selected.length - 1] = playerClub;
    }
  }

  const drawRng = new SeededRNG(hashSeedString(`${season}|cup|${countryCode}|draw`));
  const drawn = drawRng.shuffle(selected);
  const roundMeta = CUP_ROUND_META[startRoundIndex];
  const ties: DomesticCupTie[] = [];

  for (let i = 0; i + 1 < drawn.length; i += 2) {
    ties.push({
      id: `cup_${season}_${countryCode}_r${startRoundIndex}_${i / 2}`,
      roundIndex: startRoundIndex,
      roundName: roundMeta.roundName,
      week: roundMeta.week,
      homeClubId: drawn[i].id,
      awayClubId: drawn[i + 1].id,
      played: false,
    });
  }

  return {
    countryCode,
    name: getCountryCupName(world, countryCode),
    season,
    currentRoundIndex: startRoundIndex,
    ties,
    championClubId: null,
  };
}

/**
 * Ensures the player's club is included in their country's domestic cup initial draw
 * (only if the opening round has not yet been played).
 */
export function ensurePlayerInDomesticCup(
  world: WorldRuntimeState,
  playerClubId: string,
  season: number,
): void {
  const playerClub = world.clubs[playerClubId];
  if (!playerClub) return;

  if (!world.domesticCups) world.domesticCups = {};
  let cup = world.domesticCups[playerClub.countryCode];
  if (!cup) {
    const created = buildDomesticCupForCountry(world, playerClub.countryCode, season, playerClubId);
    if (created) {
      world.domesticCups[playerClub.countryCode] = created;
    }
    return;
  }

  if (cup.ties.some((t) => t.homeClubId === playerClubId || t.awayClubId === playerClubId)) {
    return;
  }

  const initialRound = Math.min(...cup.ties.map((t) => t.roundIndex));
  const initialTies = cup.ties.filter((t) => t.roundIndex === initialRound);
  if (initialTies.some((t) => t.played)) return;

  // Replace the lowest-reputation non-player team in the opening round
  let replaceTie: DomesticCupTie | null = null;
  let replaceSide: 'home' | 'away' = 'away';
  let lowestRep = Infinity;

  for (const tie of initialTies) {
    const hRep = world.clubs[tie.homeClubId]?.reputation ?? 0;
    const aRep = world.clubs[tie.awayClubId]?.reputation ?? 0;
    if (hRep < lowestRep) {
      lowestRep = hRep;
      replaceTie = tie;
      replaceSide = 'home';
    }
    if (aRep < lowestRep) {
      lowestRep = aRep;
      replaceTie = tie;
      replaceSide = 'away';
    }
  }

  if (replaceTie) {
    if (replaceSide === 'home') replaceTie.homeClubId = playerClubId;
    else replaceTie.awayClubId = playerClubId;
  }
}

function advanceDomesticCupRoundIfReady(
  cup: DomesticCupState,
  roundIndex: number,
): DomesticCupTie[] {
  const roundTies = cup.ties.filter((t) => t.roundIndex === roundIndex);
  if (roundTies.length === 0 || !roundTies.every((t) => t.played && t.winnerClubId)) {
    return [];
  }

  if (roundIndex >= 3 || roundTies.length === 1) {
    const finalTie = roundTies[0];
    cup.championClubId = finalTie.winnerClubId ?? null;
    cup.currentRoundIndex = 4;
    return [];
  }

  const nextRoundIndex = roundIndex + 1;
  if (cup.ties.some((t) => t.roundIndex === nextRoundIndex)) {
    return [];
  }

  const winners = roundTies
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => t.winnerClubId!)
    .filter(Boolean);

  const meta = CUP_ROUND_META[nextRoundIndex] ?? {
    roundIndex: nextRoundIndex,
    roundName: '决赛',
    week: 47,
  };
  const nextTies: DomesticCupTie[] = [];
  for (let i = 0; i + 1 < winners.length; i += 2) {
    const tie: DomesticCupTie = {
      id: `cup_${cup.season}_${cup.countryCode}_r${nextRoundIndex}_${i / 2}`,
      roundIndex: nextRoundIndex,
      roundName: meta.roundName,
      week: meta.week,
      homeClubId: winners[i],
      awayClubId: winners[i + 1],
      played: false,
    };
    cup.ties.push(tie);
    nextTies.push(tie);
  }
  cup.currentRoundIndex = nextRoundIndex;
  return nextTies;
}

function applyDomesticCupTieResult(
  cup: DomesticCupState,
  tie: DomesticCupTie,
  homeGoals: number,
  awayGoals: number,
  clubs: Record<string, ClubData>,
  penRng?: SeededRNG,
): { winnerClubId: string; decidedByPenalties: boolean; createdTies: DomesticCupTie[] } {
  tie.played = true;
  tie.homeScore = homeGoals;
  tie.awayScore = awayGoals;

  if (homeGoals > awayGoals) {
    tie.winnerClubId = tie.homeClubId;
    tie.decidedByPenalties = false;
  } else if (awayGoals > homeGoals) {
    tie.winnerClubId = tie.awayClubId;
    tie.decidedByPenalties = false;
  } else {
    const rng = penRng ?? new SeededRNG(hashSeedString(`${cup.season}|cup_pen|${tie.id}`));
    tie.winnerClubId = resolvePenaltyWinner(
      clubs[tie.homeClubId],
      clubs[tie.awayClubId],
      tie.homeClubId,
      tie.awayClubId,
      rng,
    );
    tie.decidedByPenalties = true;
  }

  const createdTies = advanceDomesticCupRoundIfReady(cup, tie.roundIndex);
  return {
    winnerClubId: tie.winnerClubId,
    decidedByPenalties: Boolean(tie.decidedByPenalties),
    createdTies,
  };
}

// ============================================================================
// 3. Continental Competitions (group_32, swiss_36 & knockout)
// ============================================================================

function buildGroup32Stage(
  compId: ContinentalCompetitionState['id'],
  season: number,
  participants: string[],
  clubs: Record<string, ClubData>,
): { groups: ContinentalGroup[]; fixtures: ContinentalFixture[]; orderedParticipants: string[] } {
  const ranked = [...participants].sort((a, b) => {
    const ca = clubs[a];
    const cb = clubs[b];
    const sa = ca ? ca.reputation + clubStrength(ca) : 0;
    const sb = cb ? cb.reputation + clubStrength(cb) : 0;
    return sb - sa || a.localeCompare(b);
  });

  const drawRng = new SeededRNG(hashSeedString(`${season}|cont_group_draw|${compId}`));
  const potSize = Math.ceil(ranked.length / 4);
  const pots: string[][] = [];
  for (let p = 0; p < 4; p++) {
    pots.push(drawRng.shuffle(ranked.slice(p * potSize, (p + 1) * potSize)));
  }

  const groupCount = Math.min(8, potSize);
  const groups: ContinentalGroup[] = [];
  const fixtures: ContinentalFixture[] = [];
  const orderedParticipants: string[] = [];

  for (let g = 0; g < groupCount; g++) {
    const groupId = GROUP_IDS[g] ?? `G${g + 1}`;
    const clubIds: string[] = [];
    for (let p = 0; p < 4; p++) {
      const cid = pots[p][g];
      if (cid) clubIds.push(cid);
    }
    if (clubIds.length < 2) continue;

    orderedParticipants.push(...clubIds);
    groups.push({
      groupId,
      clubIds,
      table: clubIds.map((cid) => emptyRow(cid)),
    });

    const totalRounds = (clubIds.length % 2 === 1 ? clubIds.length + 1 : clubIds.length) - 1;
    const doubleRounds = Math.min(6, totalRounds * 2);
    for (let md = 0; md < doubleRounds; md++) {
      const pairings = getCircleMethodRoundPairings(clubIds, md);
      const week = UCL_GROUP_WEEKS[md] ?? (10 + md * 3);
      pairings.forEach((pair, idx) => {
        fixtures.push({
          id: `cont_${season}_${compId}_grp_${groupId}_m${md + 1}_${idx}`,
          competitionId: compId,
          stage: 'group',
          roundName: `小组赛${groupId}组 第${md + 1}轮`,
          matchday: md + 1,
          week,
          groupId,
          homeClubId: pair.homeClubId,
          awayClubId: pair.awayClubId,
          played: false,
        });
      });
    }
  }

  return { groups, fixtures, orderedParticipants };
}

/**
 * Generates an exact 8-matchday Swiss league phase schedule for N clubs (36 for UCL/UEL):
 * - Every club plays EXACTLY 8 distinct opponents (1 per matchday, W10/13/16/19/22/25/28/30).
 * - Uses Eulerian cycle orientation so EVERY club gets EXACTLY 4 home & 4 away matches.
 */
function buildSwissLeaguePhaseFixtures(
  compId: ContinentalCompetitionState['id'],
  season: number,
  participants: string[],
): ContinentalFixture[] {
  const n = participants.length;
  if (n < 2) return [];

  const drawRng = new SeededRNG(hashSeedString(`${season}|cont_swiss_draw|${compId}`));
  const ordered = drawRng.shuffle(participants);
  const effectiveN = n % 2 === 1 ? n + 1 : n;
  const halfRounds = effectiveN - 1;
  const targetMatchdays = Math.min(8, halfRounds);

  // Pick 8 distinct rounds from first-half Circle Method so all opponents are guaranteed distinct
  const allRoundIndices = drawRng.shuffle(Array.from({ length: halfRounds }, (_, i) => i));
  const selectedRounds = allRoundIndices.slice(0, targetMatchdays).sort((a, b) => a - b);

  interface EdgeRec {
    u: string;
    v: string;
    md: number;
    week: number;
    homeClubId: string;
    awayClubId: string;
    used: boolean;
  }

  const edges: EdgeRec[] = [];
  const adj = new Map<string, number[]>();
  for (const cid of ordered) adj.set(cid, []);

  selectedRounds.forEach((circleRound, mdIdx) => {
    const pairings = getCircleMethodRoundPairings(ordered, circleRound);
    const week = UCL_SWISS_WEEKS[mdIdx] ?? (10 + mdIdx * 3);
    for (const pair of pairings) {
      const edgeIdx = edges.length;
      edges.push({
        u: pair.homeClubId,
        v: pair.awayClubId,
        md: mdIdx + 1,
        week,
        homeClubId: pair.homeClubId,
        awayClubId: pair.awayClubId,
        used: false,
      });
      adj.get(pair.homeClubId)?.push(edgeIdx);
      adj.get(pair.awayClubId)?.push(edgeIdx);
    }
  });

  // Eulerian orientation: guarantees every vertex with even degree (8) gets exact 4 home / 4 away
  const cursor = new Map<string, number>();
  for (const cid of ordered) cursor.set(cid, 0);

  for (const startNode of ordered) {
    while (true) {
      let startIdx = cursor.get(startNode) ?? 0;
      const startList = adj.get(startNode) ?? [];
      while (startIdx < startList.length && edges[startList[startIdx]].used) {
        startIdx += 1;
      }
      cursor.set(startNode, startIdx);
      if (startIdx >= startList.length) break;

      let curr = startNode;
      while (true) {
        const list = adj.get(curr) ?? [];
        let cIdx = cursor.get(curr) ?? 0;
        while (cIdx < list.length && edges[list[cIdx]].used) {
          cIdx += 1;
        }
        cursor.set(curr, cIdx);
        if (cIdx >= list.length) break;

        const eIdx = list[cIdx];
        const edge = edges[eIdx];
        edge.used = true;
        const next = edge.u === curr ? edge.v : edge.u;
        edge.homeClubId = curr;
        edge.awayClubId = next;
        curr = next;
      }
    }
  }

  // Group into matchday fixtures with stable IDs
  const mdCounts: Record<number, number> = {};
  return edges.map((e) => {
    const idx = mdCounts[e.md] ?? 0;
    mdCounts[e.md] = idx + 1;
    return {
      id: `cont_${season}_${compId}_swiss_m${e.md}_${idx}`,
      competitionId: compId,
      stage: 'league_phase',
      roundName: `联赛阶段 第${e.md}轮`,
      matchday: e.md,
      week: e.week,
      homeClubId: e.homeClubId,
      awayClubId: e.awayClubId,
      played: false,
    };
  });
}

function buildKnockoutStageFixtures(
  comp: ContinentalCompetitionState,
  season: number,
  stage: 'playoff' | 'r16' | 'qf' | 'sf' | 'final',
  pairs: [string, string][],
): ContinentalFixture[] {
  const legWeeks = CONT_KO_LEG_WEEKS[stage];
  const label = CONT_STAGE_LABELS[stage];
  const matchday = CONT_KO_STAGE_MATCHDAY[stage];
  const created: ContinentalFixture[] = [];
  if (!comp.fixtures) comp.fixtures = [];

  pairs.forEach(([clubA, clubB], idx) => {
    const tieId = `cont_tie_${season}_${comp.id}_${stage}_${idx}`;

    if (stage === 'final') {
      const cf: ContinentalFixture = {
        id: `cont_${season}_${comp.id}_${stage}_${idx}`,
        competitionId: comp.id,
        stage,
        roundName: label,
        matchday,
        week: legWeeks[0],
        tieId,
        homeClubId: clubA,
        awayClubId: clubB,
        played: false,
      };
      comp.fixtures!.push(cf);
      created.push(cf);
      return;
    }

    // Two-legged tie: Leg 1 at clubA, Leg 2 at clubB
    const [leg1Week, leg2Week] = legWeeks as [number, number];
    const leg1: ContinentalFixture = {
      id: `cont_${season}_${comp.id}_${stage}_${idx}_leg1`,
      competitionId: comp.id,
      stage,
      roundName: `${label} 首回合`,
      matchday,
      week: leg1Week,
      tieId,
      leg: 1,
      homeClubId: clubA,
      awayClubId: clubB,
      played: false,
    };
    const leg2: ContinentalFixture = {
      id: `cont_${season}_${comp.id}_${stage}_${idx}_leg2`,
      competitionId: comp.id,
      stage,
      roundName: `${label} 次回合`,
      matchday,
      week: leg2Week,
      tieId,
      leg: 2,
      homeClubId: clubB,
      awayClubId: clubA,
      played: false,
    };
    comp.fixtures!.push(leg1, leg2);
    created.push(leg1, leg2);
  });

  return created;
}

function buildInitialKnockoutCompetition(
  id: ContinentalCompetitionState['id'],
  name: string,
  season: number,
  participants: string[],
): ContinentalCompetitionState {
  const drawRng = new SeededRNG(hashSeedString(`${season}|cont_ko_draw|${id}`));
  const shuffled = drawRng.shuffle(participants);
  const comp: ContinentalCompetitionState = {
    id,
    name,
    format: 'knockout',
    participants: shuffled,
    fixtures: [],
    leaguePhaseTable: shuffled.map((cid) => emptyRow(cid)),
    knockoutRounds: [],
    championClubId: null,
  };

  if (shuffled.length >= 2) {
    const stage: 'r16' | 'qf' | 'sf' | 'final' =
      shuffled.length >= 16 ? 'r16' : shuffled.length >= 8 ? 'qf' : shuffled.length >= 4 ? 'sf' : 'final';
    const pairs: [string, string][] = [];
    for (let i = 0; i + 1 < shuffled.length; i += 2) {
      pairs.push([shuffled[i], shuffled[i + 1]]);
    }
    buildKnockoutStageFixtures(comp, season, stage, pairs);
  }

  return comp;
}

function syncCombinedGroupTable(
  comp: ContinentalCompetitionState,
  clubs: Record<string, ClubData>,
): void {
  if (!comp.groups) return;
  const rows: LeagueTableRow[] = [];
  for (const g of comp.groups) {
    g.table = sortStandings(g.table, clubs);
    rows.push(...g.table.map((r) => ({ ...r })));
  }
  comp.leaguePhaseTable = sortStandings(rows, clubs);
}

function getStageTieWinners(
  fixtures: ContinentalFixture[],
  stage: 'playoff' | 'r16' | 'qf' | 'sf',
): string[] {
  const tieMap = new Map<string, ContinentalFixture[]>();
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (f.stage !== stage) continue;
    const key = f.tieId ?? f.id;
    let list = tieMap.get(key);
    if (!list) {
      list = [];
      tieMap.set(key, list);
    }
    list.push(f);
  }

  const orderedKeys = [...tieMap.keys()].sort((a, b) => {
    const numA = Number(a.split('_').pop());
    const numB = Number(b.split('_').pop());
    if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) return numA - numB;
    return a.localeCompare(b);
  });

  const winners: string[] = [];
  for (const key of orderedKeys) {
    const group = tieMap.get(key)!;
    const deciding = group.find((f) => f.leg === 2) ?? group[group.length - 1];
    if (deciding?.winnerClubId) {
      winners.push(deciding.winnerClubId);
    }
  }
  return winners;
}

function advanceContinentalStageIfReady(
  comp: ContinentalCompetitionState,
  season: number,
  clubs: Record<string, ClubData>,
): ContinentalFixture[] {
  const fixtures = comp.fixtures ?? [];
  if (fixtures.length === 0) return [];

  const hasStage = (s: ContinentalFixture['stage']) => fixtures.some((f) => f.stage === s);
  const stageComplete = (s: ContinentalFixture['stage']) => {
    const sf = fixtures.filter((f) => f.stage === s);
    return sf.length > 0 && sf.every((f) => f.played);
  };

  // 1. Group stage (group_32) -> R16 (group winners vs runners-up from different groups)
  if (comp.format === 'group_32' && !hasStage('r16') && stageComplete('group')) {
    const groups = comp.groups ?? [];
    syncCombinedGroupTable(comp, clubs);
    const winners: string[] = [];
    const runnersUp: string[] = [];
    for (const g of groups) {
      if (g.table[0]) winners.push(g.table[0].clubId);
      if (g.table[1]) runnersUp.push(g.table[1].clubId);
    }
    const pairs: [string, string][] = [];
    const n = Math.min(winners.length, runnersUp.length);
    for (let i = 0; i < n; i++) {
      pairs.push([winners[i], runnersUp[(i + 1) % n]]);
    }
    if (pairs.length > 0) {
      return buildKnockoutStageFixtures(comp, season, 'r16', pairs);
    }
  }

  // 2. Swiss league phase (swiss_36) -> Playoff (9th-24th)
  if (comp.format === 'swiss_36' && !hasStage('playoff') && !hasStage('r16') && stageComplete('league_phase')) {
    comp.leaguePhaseTable = sortStandings(comp.leaguePhaseTable, clubs);
    const playoffField = comp.leaguePhaseTable.slice(8, 24).map((r) => r.clubId);
    if (playoffField.length >= 2) {
      const pairs: [string, string][] = [];
      const half = Math.floor(playoffField.length / 2);
      for (let i = 0; i < half; i++) {
        // Seed 9 vs 24, 10 vs 23, ...
        pairs.push([playoffField[i], playoffField[playoffField.length - 1 - i]]);
      }
      return buildKnockoutStageFixtures(comp, season, 'playoff', pairs);
    }
    // Small-field fallback straight to R16/QF
    const direct = comp.leaguePhaseTable.slice(0, 8).map((r) => r.clubId);
    const pairs: [string, string][] = [];
    for (let i = 0; i + 1 < direct.length; i += 2) pairs.push([direct[i], direct[i + 1]]);
    if (pairs.length > 0) return buildKnockoutStageFixtures(comp, season, 'qf', pairs);
  }

  // 3. Playoff (swiss_36) -> R16 (top 8 direct qualifiers vs 8 playoff aggregate winners)
  if (hasStage('playoff') && !hasStage('r16') && stageComplete('playoff')) {
    comp.leaguePhaseTable = sortStandings(comp.leaguePhaseTable, clubs);
    const top8 = comp.leaguePhaseTable.slice(0, 8).map((r) => r.clubId);
    const poWinners = getStageTieWinners(fixtures, 'playoff');
    const pairs: [string, string][] = [];
    const n = Math.min(top8.length, poWinners.length);
    for (let i = 0; i < n; i++) {
      pairs.push([top8[i], poWinners[n - 1 - i]]);
    }
    if (pairs.length > 0) {
      return buildKnockoutStageFixtures(comp, season, 'r16', pairs);
    }
  }

  // 4. R16 -> QF -> SF -> Final -> Champion
  const koProgression: { from: 'r16' | 'qf' | 'sf'; to: 'qf' | 'sf' | 'final' }[] = [
    { from: 'r16', to: 'qf' },
    { from: 'qf', to: 'sf' },
    { from: 'sf', to: 'final' },
  ];

  for (const { from, to } of koProgression) {
    if (hasStage(from) && !hasStage(to) && stageComplete(from)) {
      const winners = getStageTieWinners(fixtures, from);
      const pairs: [string, string][] = [];
      for (let i = 0; i + 1 < winners.length; i += 2) {
        pairs.push([winners[i], winners[i + 1]]);
      }
      if (pairs.length > 0) {
        return buildKnockoutStageFixtures(comp, season, to, pairs);
      }
    }
  }

  if (hasStage('final') && stageComplete('final')) {
    const finalFx = fixtures.find((f) => f.stage === 'final');
    if (finalFx?.winnerClubId) {
      comp.championClubId = finalFx.winnerClubId;
    }
  }

  return [];
}

function applyContinentalFixtureResult(
  comp: ContinentalCompetitionState,
  cf: ContinentalFixture,
  homeGoals: number,
  awayGoals: number,
  season: number,
  clubs: Record<string, ClubData>,
  penRng?: SeededRNG,
  preferredWinnerClubId?: string,
): { winnerClubId?: string; decidedByPenalties?: boolean; createdFixtures: ContinentalFixture[] } {
  cf.played = true;
  cf.homeScore = homeGoals;
  cf.awayScore = awayGoals;
  let decidedByPenalties: boolean | undefined;

  if (cf.stage === 'group') {
    const group = comp.groups?.find((g) => g.groupId === cf.groupId);
    if (group) {
      applyMatchToStandings(group.table, cf.homeClubId, cf.awayClubId, homeGoals, awayGoals);
      group.table = sortStandings(group.table, clubs);
    }
    applyMatchToStandings(comp.leaguePhaseTable, cf.homeClubId, cf.awayClubId, homeGoals, awayGoals);
    comp.leaguePhaseTable = sortStandings(comp.leaguePhaseTable, clubs);
    if (homeGoals > awayGoals) cf.winnerClubId = cf.homeClubId;
    else if (awayGoals > homeGoals) cf.winnerClubId = cf.awayClubId;
  } else if (cf.stage === 'league_phase') {
    applyMatchToStandings(comp.leaguePhaseTable, cf.homeClubId, cf.awayClubId, homeGoals, awayGoals);
    comp.leaguePhaseTable = sortStandings(comp.leaguePhaseTable, clubs);
    if (homeGoals > awayGoals) cf.winnerClubId = cf.homeClubId;
    else if (awayGoals > homeGoals) cf.winnerClubId = cf.awayClubId;
  } else if (cf.stage === 'final') {
    // Single-leg final: draw resolved by penalties
    if (homeGoals > awayGoals) {
      cf.winnerClubId = cf.homeClubId;
      decidedByPenalties = false;
    } else if (awayGoals > homeGoals) {
      cf.winnerClubId = cf.awayClubId;
      decidedByPenalties = false;
    } else {
      if (
        preferredWinnerClubId &&
        (preferredWinnerClubId === cf.homeClubId || preferredWinnerClubId === cf.awayClubId)
      ) {
        cf.winnerClubId = preferredWinnerClubId;
      } else {
        const rng = penRng ?? new SeededRNG(hashSeedString(`${season}|cont_pen|${cf.id}`));
        cf.winnerClubId = resolvePenaltyWinner(
          clubs[cf.homeClubId],
          clubs[cf.awayClubId],
          cf.homeClubId,
          cf.awayClubId,
          rng,
        );
      }
      decidedByPenalties = true;
    }
    cf.decidedByPenalties = decidedByPenalties;

    comp.knockoutRounds.push({
      round: CONT_STAGE_LABELS[cf.stage],
      homeClubId: cf.homeClubId,
      awayClubId: cf.awayClubId,
      homeScore: homeGoals,
      awayScore: awayGoals,
      winnerClubId: cf.winnerClubId,
    });
    comp.championClubId = cf.winnerClubId;
  } else {
    // Two-legged knockout stage (playoff / r16 / qf / sf)
    const pairedLeg = cf.tieId
      ? comp.fixtures?.find((f) => f.tieId === cf.tieId && f.id !== cf.id)
      : undefined;

    if (pairedLeg) {
      if (pairedLeg.played) {
        // Both legs are now complete — decide tie strictly by two-legged aggregate score!
        const leg1 = cf.leg === 1 ? cf : pairedLeg;
        const leg2 = cf.leg === 2 ? cf : pairedLeg;
        const clubA = leg1.homeClubId;
        const clubB = leg1.awayClubId;

        let clubAGoals = 0;
        let clubBGoals = 0;
        for (const legFx of [leg1, leg2]) {
          if (legFx.homeClubId === clubA) {
            clubAGoals += legFx.homeScore ?? 0;
            clubBGoals += legFx.awayScore ?? 0;
          } else {
            clubBGoals += legFx.homeScore ?? 0;
            clubAGoals += legFx.awayScore ?? 0;
          }
        }

        let tieWinner: string;
        if (clubAGoals > clubBGoals) {
          tieWinner = clubA;
          decidedByPenalties = false;
        } else if (clubBGoals > clubAGoals) {
          tieWinner = clubB;
          decidedByPenalties = false;
        } else {
          if (
            preferredWinnerClubId &&
            (preferredWinnerClubId === clubA || preferredWinnerClubId === clubB)
          ) {
            tieWinner = preferredWinnerClubId;
          } else {
            const rng = penRng ?? new SeededRNG(hashSeedString(`${season}|cont_pen|${cf.tieId ?? cf.id}`));
            tieWinner = resolvePenaltyWinner(
              clubs[leg2.homeClubId],
              clubs[leg2.awayClubId],
              leg2.homeClubId,
              leg2.awayClubId,
              rng,
            );
          }
          decidedByPenalties = true;
        }

        leg1.winnerClubId = tieWinner;
        leg2.winnerClubId = tieWinner;
        leg1.decidedByPenalties = decidedByPenalties;
        leg2.decidedByPenalties = decidedByPenalties;

        const bracketItem: ContinentalBracketItem = {
          round: CONT_STAGE_LABELS[cf.stage],
          homeClubId: clubA,
          awayClubId: clubB,
          homeScore: clubAGoals,
          awayScore: clubBGoals,
          winnerClubId: tieWinner,
        };
        comp.knockoutRounds.push(bracketItem);
      }
      // If pairedLeg is not played yet, defer winnerClubId until aggregate is decided
    } else {
      // Legacy single-leg fallback (backward compatibility for pre-existing saves)
      if (homeGoals > awayGoals) {
        cf.winnerClubId = cf.homeClubId;
        decidedByPenalties = false;
      } else if (awayGoals > homeGoals) {
        cf.winnerClubId = cf.awayClubId;
        decidedByPenalties = false;
      } else {
        const rng = penRng ?? new SeededRNG(hashSeedString(`${season}|cont_pen|${cf.id}`));
        cf.winnerClubId = resolvePenaltyWinner(
          clubs[cf.homeClubId],
          clubs[cf.awayClubId],
          cf.homeClubId,
          cf.awayClubId,
          rng,
        );
        decidedByPenalties = true;
      }
      cf.decidedByPenalties = decidedByPenalties;

      comp.knockoutRounds.push({
        round: CONT_STAGE_LABELS[cf.stage],
        homeClubId: cf.homeClubId,
        awayClubId: cf.awayClubId,
        homeScore: homeGoals,
        awayScore: awayGoals,
        winnerClubId: cf.winnerClubId,
      });
    }
  }

  const createdFixtures = advanceContinentalStageIfReady(comp, season, clubs);
  return { winnerClubId: cf.winnerClubId, decidedByPenalties, createdFixtures };
}

function selectContinentalParticipants(
  world: WorldRuntimeState,
  prevRanksByLeague: Record<string, string[]>,
  uclSize: number,
  uelSize: number,
  ueclSize: number,
): { uclIds: string[]; uelIds: string[]; ueclIds: string[]; southAmIds: string[]; asiaIds: string[] } {
  const euroLeagues = Object.values(world.leagues)
    .filter((l) => EUROPEAN_TOP_LEAGUES.has(l.id))
    .sort((a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id));

  const rankedByLeague = (leagueId: string): string[] => {
    const currentClubs = getLeagueClubs(world, leagueId);
    const currentSet = new Set(currentClubs.map((c) => c.id));
    const ordered: string[] = [];

    const prev = prevRanksByLeague[leagueId];
    if (prev && prev.length > 0) {
      for (const cid of prev) {
        if (currentSet.has(cid) && !ordered.includes(cid)) ordered.push(cid);
      }
    }

    const fallback = [...currentClubs]
      .filter((c) => !ordered.includes(c.id))
      .sort((a, b) => (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)) || a.id.localeCompare(b.id));
    for (const c of fallback) ordered.push(c.id);
    return ordered;
  };

  const assigned = new Set<string>();
  const uclIds: string[] = [];
  const uelIds: string[] = [];
  const ueclIds: string[] = [];

  // Allocate slots from league rules based on previous-season standings (fallback strength on season 1)
  const leaguePools: Record<string, string[]> = {};
  for (const league of euroLeagues) {
    leaguePools[league.id] = rankedByLeague(league.id);
  }

  for (const league of euroLeagues) {
    const pool = leaguePools[league.id];
    const uclSlots = league.rules.uclSlots || 0;
    let added = 0;
    for (const cid of pool) {
      if (added >= uclSlots || uclIds.length >= uclSize) break;
      if (!assigned.has(cid)) {
        uclIds.push(cid);
        assigned.add(cid);
        added += 1;
      }
    }
  }

  for (const league of euroLeagues) {
    const pool = leaguePools[league.id];
    const uelSlots = league.rules.uelSlots || 0;
    let added = 0;
    for (const cid of pool) {
      if (added >= uelSlots || uelIds.length >= uelSize) break;
      if (!assigned.has(cid)) {
        uelIds.push(cid);
        assigned.add(cid);
        added += 1;
      }
    }
  }

  for (const league of euroLeagues) {
    const pool = leaguePools[league.id];
    const ueclSlots = league.rules.ueclSlots || 0;
    let added = 0;
    for (const cid of pool) {
      if (added >= ueclSlots || ueclIds.length >= ueclSize) break;
      if (!assigned.has(cid)) {
        ueclIds.push(cid);
        assigned.add(cid);
        added += 1;
      }
    }
  }

  // Top up remaining continental berths from best unassigned European top-league clubs
  const remainingEuro = Object.values(world.clubs)
    .filter((c) => EUROPEAN_TOP_LEAGUES.has(c.leagueId) && !assigned.has(c.id))
    .sort((a, b) => (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)) || a.id.localeCompare(b.id))
    .map((c) => c.id);

  for (const cid of remainingEuro) {
    if (uclIds.length < uclSize) {
      uclIds.push(cid);
      assigned.add(cid);
    } else if (uelIds.length < uelSize) {
      uelIds.push(cid);
      assigned.add(cid);
    } else if (ueclIds.length < ueclSize) {
      ueclIds.push(cid);
      assigned.add(cid);
    } else {
      break;
    }
  }

  const southAmIds = Object.values(world.clubs)
    .filter((c) => SOUTH_AMERICAN_LEAGUES.has(c.leagueId))
    .sort((a, b) => (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)) || a.id.localeCompare(b.id))
    .slice(0, 16)
    .map((c) => c.id);

  const asiaIds = Object.values(world.clubs)
    .filter((c) => ASIAN_LEAGUES.has(c.leagueId))
    .sort((a, b) => (b.reputation + clubStrength(b)) - (a.reputation + clubStrength(a)) || a.id.localeCompare(b.id))
    .slice(0, 16)
    .map((c) => c.id);

  return { uclIds, uelIds, ueclIds, southAmIds, asiaIds };
}

// ============================================================================
// 4. Initialize World Season (21 Leagues + Domestic Cups + 5 Continental + NT)
// ============================================================================

function buildInternationalTournamentForSeason(
  season: number,
  playerCountryCode: string,
): InternationalTournamentState | null {
  const tournamentYear = season + 1;
  const scheduled = getScheduledTournamentForCountry(tournamentYear, playerCountryCode);
  if (!scheduled) return null;

  return {
    tournamentId: `intl_${scheduled.type}_${tournamentYear}`,
    name: scheduled.name,
    type: scheduled.type,
    confederation: scheduled.confederation,
    year: tournamentYear,
    calledUp: false,
    stageReached: '未参赛',
    championCountryCode: null,
    playerMatches: 0,
    playerGoals: 0,
    playerAssists: 0,
    completed: false,
  };
}

export function initializeWorldSeason(
  world: WorldRuntimeState,
  season: number,
  _rng: SeededRNG,
  playerCountryCode = 'ENG',
  playerClubId?: string,
): void {
  // Capture previous season standings order BEFORE resetting tables (for European qualification inheritance)
  const prevRanksByLeague: Record<string, string[]> = {};
  for (const [leagueId, rows] of Object.entries(world.standings)) {
    if (rows && rows.length >= 2 && rows.some((r) => r.played > 0)) {
      prevRanksByLeague[leagueId] = sortStandings(rows, world.clubs).map((r) => r.clubId);
    }
  }

  // 1. Initialize standings & deterministic Circle Method schedules for all 21 leagues
  const standings: Record<string, LeagueTableRow[]> = {};
  const leagueSchedules: Record<string, LeagueSeasonSchedule> = {};

  for (const league of Object.values(world.leagues)) {
    const clubs = getLeagueClubs(world, league.id);
    league.rules.teamCount = clubs.length;
    const sorted = [...clubs].sort(
      (a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id),
    );
    standings[league.id] = sorted.map((c) => emptyRow(c.id));
    leagueSchedules[league.id] = buildLeagueSeasonSchedule(league, clubs, season);
  }
  world.standings = standings;
  world.leagueSchedules = leagueSchedules;

  // 2. Initialize single-elimination domestic cup brackets for every country with leagues
  const domesticCups: Record<string, DomesticCupState> = {};
  const countryCodes = new Set(Object.values(world.leagues).map((l) => l.countryCode));
  for (const countryCode of countryCodes) {
    const cup = buildDomesticCupForCountry(world, countryCode, season, playerClubId);
    if (cup) domesticCups[countryCode] = cup;
  }
  world.domesticCups = domesticCups;

  // 3. Initialize 5 continental competitions (STRICT UCL format switch: < 2024 => group_32, >= 2024 => swiss_36)
  const uclFormat: 'group_32' | 'swiss_36' = season < 2024 ? 'group_32' : 'swiss_36';
  const uelFormat: 'group_32' | 'swiss_36' = season < 2024 ? 'group_32' : 'swiss_36';
  const uclSize = uclFormat === 'swiss_36' ? 36 : 32;
  const uelSize = uelFormat === 'swiss_36' ? 36 : 32;

  const { uclIds, uelIds, ueclIds, southAmIds, asiaIds } = selectContinentalParticipants(
    world,
    prevRanksByLeague,
    uclSize,
    uelSize,
    16,
  );

  const buildEuroComp = (
    id: 'ucl' | 'uel',
    name: string,
    format: 'group_32' | 'swiss_36',
    participants: string[],
  ): ContinentalCompetitionState => {
    if (format === 'group_32') {
      const { groups, fixtures, orderedParticipants } = buildGroup32Stage(
        id,
        season,
        participants,
        world.clubs,
      );
      return {
        id,
        name,
        format,
        participants: orderedParticipants,
        groups,
        fixtures,
        leaguePhaseTable: orderedParticipants.map((cid) => emptyRow(cid)),
        knockoutRounds: [],
        championClubId: null,
      };
    }

    const fixtures = buildSwissLeaguePhaseFixtures(id, season, participants);
    return {
      id,
      name,
      format,
      participants: [...participants],
      fixtures,
      leaguePhaseTable: participants.map((cid) => emptyRow(cid)),
      knockoutRounds: [],
      championClubId: null,
    };
  };

  world.continental = {
    ucl: buildEuroComp('ucl', '欧洲冠军联赛', uclFormat, uclIds),
    uel: buildEuroComp('uel', '欧罗巴联赛', uelFormat, uelIds),
    uecl: buildInitialKnockoutCompetition('uecl', '欧洲协会联赛', season, ueclIds),
    libertadores: buildInitialKnockoutCompetition('libertadores', '南美解放者杯', season, southAmIds),
    afc_cl: buildInitialKnockoutCompetition('afc_cl', '亚冠精英联赛', season, asiaIds),
  };

  // 4. International tournament scheduled for summer at end of season
  world.internationalTournament = buildInternationalTournamentForSeason(season, playerCountryCode);
}

// ============================================================================
// 5. Fixture Derivation from Authoritative Schedules & Brackets
// ============================================================================

function makePlayerMatchFixture(params: {
  id: string;
  season: number;
  week: number;
  competitionId: string;
  competitionType: MatchCompetitionType;
  competitionName: string;
  roundName: string;
  roundIndex?: number;
  club: ClubData;
  opponent: ClubData;
  isHome: boolean;
  importance: 1 | 2 | 3 | 4 | 5;
  forceKey?: boolean;
  keyReason?: string;
  tieLeg?: 1 | 2;
  firstLegScore?: MatchFixture['firstLegScore'];
}): MatchFixture {
  const rivalsSet = new Set(params.club.rivals);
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
    season: params.season,
    week: clamp(params.week, 1, 52),
    competitionId: params.competitionId,
    competitionType: params.competitionType,
    competitionName: params.competitionName,
    roundName: params.roundName,
    roundIndex: params.roundIndex,
    ...(params.tieLeg ? { tieLeg: params.tieLeg } : {}),
    ...(params.firstLegScore ? { firstLegScore: params.firstLegScore } : {}),
    homeClubId: params.isHome ? params.club.id : params.opponent.id,
    awayClubId: params.isHome ? params.opponent.id : params.club.id,
    opponentName: params.opponent.name,
    isHome: params.isHome,
    isDerby,
    isKeyMatch: isKey,
    keyMatchReason,
    importance: isDerby ? (Math.max(params.importance, 4) as 4 | 5) : params.importance,
    played: false,
  };
}

function deriveDomesticCupFixture(
  season: number,
  club: ClubData,
  cup: DomesticCupState,
  tie: DomesticCupTie,
  clubs: Record<string, ClubData>,
): MatchFixture | null {
  const isHome = tie.homeClubId === club.id;
  const oppId = isHome ? tie.awayClubId : tie.homeClubId;
  const opp = clubs[oppId];
  if (!opp) return null;

  const importance: 2 | 3 | 4 | 5 =
    tie.roundIndex >= 3 ? 5 : tie.roundIndex === 2 ? 4 : tie.roundIndex === 1 ? 3 : 2;
  const keyReason =
    tie.roundIndex >= 3
      ? `${cup.name}决赛`
      : tie.roundIndex === 2
        ? `${cup.name}半决赛`
        : undefined;

  return makePlayerMatchFixture({
    id: tie.id,
    season,
    week: tie.week,
    competitionId: `cup_${cup.countryCode}`,
    competitionType: 'domestic_cup',
    competitionName: cup.name,
    roundName: tie.roundName,
    roundIndex: tie.roundIndex,
    club,
    opponent: opp,
    isHome,
    importance,
    forceKey: importance >= 4,
    keyReason,
  });
}

function deriveContinentalMatchFixture(
  season: number,
  club: ClubData,
  comp: ContinentalCompetitionState,
  cf: ContinentalFixture,
  clubs: Record<string, ClubData>,
): MatchFixture | null {
  const isHome = cf.homeClubId === club.id;
  const oppId = isHome ? cf.awayClubId : cf.homeClubId;
  const opp = clubs[oppId];
  if (!opp) return null;

  const isKo = cf.stage !== 'group' && cf.stage !== 'league_phase';
  const importance: 3 | 4 | 5 =
    cf.stage === 'final' || cf.stage === 'sf' ? 5 : isKo ? 4 : 3;
  const keyReason =
    cf.stage === 'final'
      ? `${comp.name}巅峰决赛！`
      : cf.stage === 'sf'
        ? `${comp.name}${cf.roundName}生死战`
        : isKo
          ? `${comp.name}${cf.roundName}`
          : undefined;

  const pairedLeg1 =
    cf.leg === 2 && cf.tieId && comp.fixtures
      ? comp.fixtures.find((f) => f.tieId === cf.tieId && f.leg === 1 && f.played)
      : undefined;
  const firstLegScore =
    pairedLeg1 && pairedLeg1.homeScore !== undefined && pairedLeg1.awayScore !== undefined
      ? {
          homeClubId: pairedLeg1.homeClubId,
          awayClubId: pairedLeg1.awayClubId,
          homeGoals: pairedLeg1.homeScore,
          awayGoals: pairedLeg1.awayScore,
        }
      : undefined;

  return makePlayerMatchFixture({
    id: cf.id,
    season,
    week: cf.week,
    competitionId: comp.id,
    competitionType: comp.id,
    competitionName: comp.name,
    roundName: cf.roundName,
    roundIndex: cf.matchday,
    club,
    opponent: opp,
    isHome,
    importance,
    forceKey: isKo,
    keyReason,
    tieLeg: cf.leg,
    firstLegScore,
  });
}

function ensureLeagueSchedule(world: WorldRuntimeState, leagueId: string, season: number): LeagueSeasonSchedule | null {
  const league = world.leagues[leagueId];
  if (!league) return null;
  if (!world.leagueSchedules) world.leagueSchedules = {};
  const existing = world.leagueSchedules[leagueId];
  if (existing && existing.season === season && existing.orderedClubIds.length >= 2) {
    return existing;
  }
  const clubs = getLeagueClubs(world, leagueId);
  if (clubs.length < 2) return null;
  const created = buildLeagueSeasonSchedule(league, clubs, season);
  world.leagueSchedules[leagueId] = created;
  return created;
}

/**
 * Derives all remaining unplayed authoritative fixtures for `clubId` from `fromWeek` onwards
 * (does NOT reset league progress or drop unplayed current-week fixtures on cross-league transfers!).
 */
export function buildPlayerRemainingFixturesForClub(
  state: GameState,
  clubId: string,
  fromWeek: number,
  _rng?: SeededRNG,
): MatchFixture[] {
  const { world, season, player } = state;
  const club = world.clubs[clubId];
  if (!club) return [];
  const league = world.leagues[club.leagueId];
  if (!league) return [];

  const fixtures: MatchFixture[] = [];
  const isDebutCareer =
    state.seasonHistory.length === 0 &&
    player.currentSeasonStats.appearances === 0 &&
    fromWeek <= 4;

  // 1. League fixtures derived directly from the frozen Circle Method schedule
  const schedule = ensureLeagueSchedule(world, league.id, season);
  if (schedule) {
    const settledSet = new Set(schedule.settledFixtureIds);
    const totalRounds = schedule.totalRounds;
    for (let r = 0; r < totalRounds; r++) {
      const roundWeek = getLeagueScheduleWeekForRound(schedule, r);
      // Skip rounds already dispatched by AI (unless a matching unplayed fixture already exists)
      // and skip rounds strictly before fromWeek
      if (r < schedule.nextRoundIndex || roundWeek < fromWeek) continue;

      const pairings = getCircleMethodRoundPairings(schedule.orderedClubIds, r);
      const pair = pairings.find((p) => p.homeClubId === club.id || p.awayClubId === club.id);
      if (!pair) continue;

      const fxId = makeLeagueFixtureId(season, league.id, r, pair.homeClubId, pair.awayClubId);
      if (settledSet.has(fxId)) continue;

      const isHome = pair.homeClubId === club.id;
      const oppId = isHome ? pair.awayClubId : pair.homeClubId;
      const opp = world.clubs[oppId];
      if (!opp) continue;

      const isOpener = r === 0;
      const isFinale = r === totalRounds - 1;
      const isTopOpp = opp.reputation >= Math.max(club.reputation + 2, 82);
      const isDerby = club.rivals.includes(opp.id);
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
      } else if (isDerby) {
        forceKey = true;
        keyReason = '同城 / 宿敌德比焦点战';
      } else if (isTopOpp && league.tier === 1 && r > 4 && r % 3 === 0) {
        forceKey = true;
        keyReason = '联赛强强对话';
      }

      fixtures.push(
        makePlayerMatchFixture({
          id: fxId,
          season,
          week: roundWeek,
          competitionId: league.id,
          competitionType: 'league',
          competitionName: league.shortName,
          roundName: `第 ${r + 1} 轮`,
          roundIndex: r,
          club,
          opponent: opp,
          isHome,
          importance,
          forceKey,
          keyReason,
        }),
      );
    }
  }

  // 2. Active unplayed domestic cup tie (only if club is still alive in the cup!)
  const cup = world.domesticCups?.[club.countryCode];
  if (cup) {
    const activeTies = cup.ties.filter(
      (t) => !t.played && t.week >= fromWeek && (t.homeClubId === club.id || t.awayClubId === club.id),
    );
    for (const tie of activeTies) {
      const fx = deriveDomesticCupFixture(season, club, cup, tie, world.clubs);
      if (fx) fixtures.push(fx);
    }
  }

  // 3. Unplayed continental fixtures involving this club
  const contComp = resolveClubContinentalComp(world, club.id);
  if (contComp && contComp.fixtures) {
    const contMatches = contComp.fixtures.filter(
      (cf) =>
        !cf.played &&
        cf.week >= fromWeek &&
        (cf.homeClubId === club.id || cf.awayClubId === club.id),
    );
    for (const cf of contMatches) {
      const fx = deriveContinentalMatchFixture(season, club, contComp, cf, world.clubs);
      if (fx) fixtures.push(fx);
    }
  }

  return fixtures.sort((a, b) => a.week - b.week || b.importance - a.importance);
}

export function generatePlayerSeasonFixtures(
  state: GameState,
  rng: SeededRNG,
): MatchFixture[] {
  const { player, world, season } = state;
  const registeredClubId = getRegisteredClubId(player);
  if (!registeredClubId) return [];
  const club = world.clubs[registeredClubId];
  if (!club) return [];

  // Ensure the player's club is inside the domestic cup draw if opening round hasn't started
  ensurePlayerInDomesticCup(world, club.id, season);

  const fromWeek = state.week <= 3 ? 1 : state.week;
  const fixtures = buildPlayerRemainingFixturesForClub(state, club.id, fromWeek, rng);

  // Add pre-season friendly at W3 only at season start
  const schedule = world.leagueSchedules?.[club.leagueId];
  if (state.week <= 3 && (!schedule || schedule.nextRoundIndex === 0)) {
    const friendlyPool = Object.values(world.clubs).filter(
      (c) => c.id !== club.id && c.countryCode !== club.countryCode,
    );
    if (friendlyPool.length > 0) {
      const friendlyOpp = rng.pick(friendlyPool);
      fixtures.push(
        makePlayerMatchFixture({
          id: `fx_${season}_fr_${club.id}_1`,
          season,
          week: 3,
          competitionId: 'friendly',
          competitionType: 'friendly',
          competitionName: '季前热身赛',
          roundName: '热身赛',
          roundIndex: 0,
          club,
          opponent: friendlyOpp,
          isHome: rng.chance(0.5),
          importance: 1,
        }),
      );
    }
  }

  return fixtures.sort((a, b) => a.week - b.week || b.importance - a.importance);
}

// ============================================================================
// 6. Authoritative Unified Match Settlement
// ============================================================================

function syncProgressedFixturesIntoState(
  state: GameState,
  created: MatchFixture[],
): MatchFixture[] {
  const added: MatchFixture[] = [];
  for (const fx of created) {
    if (!state.fixtures.some((existing) => existing.id === fx.id)) {
      state.fixtures.push(fx);
      added.push(fx);
    }
  }
  if (added.length > 0) {
    state.fixtures.sort((a, b) => a.week - b.week || b.importance - a.importance);
  }
  return added;
}

/**
 * Single authoritative world settlement entry point for player matches.
 * Idempotent across league (via settledFixtureIds), domestic cup (via tie.played),
 * and continental fixtures (via cf.played).
 */
export function settleWorldMatchResult(
  state: GameState,
  fixture: MatchFixture,
  homeGoals: number,
  awayGoals: number,
  rng?: SeededRNG,
  preferredWinnerClubId?: string,
): WorldMatchSettlementResult {
  const { world, player, season } = state;

  if (fixture.competitionType === 'league') {
    const leagueId = fixture.competitionId ?? world.clubs[fixture.homeClubId]?.leagueId;
    if (!leagueId) return { settled: false, progressedFixtures: [] };
    const rows = world.standings[leagueId];
    if (!rows) return { settled: false, progressedFixtures: [] };

    const schedule = ensureLeagueSchedule(world, leagueId, season);
    if (schedule && schedule.settledFixtureIds.includes(fixture.id)) {
      return {
        settled: false,
        winnerClubId: homeGoals > awayGoals ? fixture.homeClubId : awayGoals > homeGoals ? fixture.awayClubId : undefined,
        progressedFixtures: [],
      };
    }

    applyMatchToStandings(rows, fixture.homeClubId, fixture.awayClubId, homeGoals, awayGoals);
    world.standings[leagueId] = sortStandings(rows, world.clubs);
    if (schedule) {
      schedule.settledFixtureIds.push(fixture.id);
    }

    return {
      settled: true,
      winnerClubId: homeGoals > awayGoals ? fixture.homeClubId : awayGoals > homeGoals ? fixture.awayClubId : undefined,
      progressedFixtures: [],
    };
  }

  if (fixture.competitionType === 'domestic_cup') {
    const countryCode =
      (fixture.competitionId?.startsWith('cup_')
        ? fixture.competitionId.slice(4)
        : undefined) ?? world.clubs[fixture.homeClubId]?.countryCode;
    const cup = countryCode ? world.domesticCups?.[countryCode] : undefined;
    if (!cup) return { settled: false, progressedFixtures: [] };

    const tie =
      cup.ties.find((t) => t.id === fixture.id) ??
      cup.ties.find(
        (t) =>
          !t.played &&
          t.homeClubId === fixture.homeClubId &&
          t.awayClubId === fixture.awayClubId,
      );
    if (!tie) return { settled: false, progressedFixtures: [] };
    if (tie.played) {
      return {
        settled: false,
        winnerClubId: tie.winnerClubId,
        decidedByPenalties: tie.decidedByPenalties,
        progressedFixtures: [],
      };
    }

    const res = applyDomesticCupTieResult(cup, tie, homeGoals, awayGoals, world.clubs, rng);
    const derived: MatchFixture[] = [];
    const registeredClubId = getRegisteredClubId(player);
    const playerClub = registeredClubId ? world.clubs[registeredClubId] : undefined;
    if (playerClub) {
      for (const nextTie of res.createdTies) {
        if (nextTie.homeClubId === playerClub.id || nextTie.awayClubId === playerClub.id) {
          const fx = deriveDomesticCupFixture(season, playerClub, cup, nextTie, world.clubs);
          if (fx) derived.push(fx);
        }
      }
    }
    const progressedFixtures = syncProgressedFixturesIntoState(state, derived);
    return {
      settled: true,
      winnerClubId: res.winnerClubId,
      decidedByPenalties: res.decidedByPenalties,
      progressedFixtures,
    };
  }

  if (
    fixture.competitionType === 'ucl' ||
    fixture.competitionType === 'uel' ||
    fixture.competitionType === 'uecl' ||
    fixture.competitionType === 'libertadores' ||
    fixture.competitionType === 'afc_cl'
  ) {
    const comp = world.continental[fixture.competitionType];
    if (!comp || !comp.fixtures) return { settled: false, progressedFixtures: [] };

    const cf =
      comp.fixtures.find((f) => f.id === fixture.id) ??
      comp.fixtures.find(
        (f) =>
          !f.played &&
          f.week === fixture.week &&
          f.homeClubId === fixture.homeClubId &&
          f.awayClubId === fixture.awayClubId,
      );
    if (!cf) return { settled: false, progressedFixtures: [] };
    if (cf.played) {
      return {
        settled: false,
        winnerClubId: cf.winnerClubId,
        decidedByPenalties: cf.decidedByPenalties,
        progressedFixtures: [],
      };
    }

    const res = applyContinentalFixtureResult(
      comp,
      cf,
      homeGoals,
      awayGoals,
      season,
      world.clubs,
      rng,
      preferredWinnerClubId,
    );
    // Propagate leg 1 score onto the player's matching leg 2 fixture for aggregate-aware ET/pens (#66)
    if (cf.leg === 1 && cf.tieId) {
      const pairedLeg2 = comp.fixtures.find((f) => f.tieId === cf.tieId && f.leg === 2);
      if (pairedLeg2) {
        const leg2PlayerFx = state.fixtures.find((f) => f.id === pairedLeg2.id);
        if (leg2PlayerFx) {
          leg2PlayerFx.tieLeg = 2;
          leg2PlayerFx.firstLegScore = {
            homeClubId: cf.homeClubId,
            awayClubId: cf.awayClubId,
            homeGoals,
            awayGoals,
          };
        }
      }
    }
    const derived: MatchFixture[] = [];
    const registeredClubId = getRegisteredClubId(player);
    const playerClub = registeredClubId ? world.clubs[registeredClubId] : undefined;
    if (playerClub) {
      for (const nextCf of res.createdFixtures) {
        if (nextCf.homeClubId === playerClub.id || nextCf.awayClubId === playerClub.id) {
          const fx = deriveContinentalMatchFixture(season, playerClub, comp, nextCf, world.clubs);
          if (fx) derived.push(fx);
        }
      }
    }
    const progressedFixtures = syncProgressedFixturesIntoState(state, derived);
    return {
      settled: true,
      winnerClubId: res.winnerClubId,
      decidedByPenalties: res.decidedByPenalties,
      progressedFixtures,
    };
  }

  return { settled: true, progressedFixtures: [] };
}

// ============================================================================
// 7. Weekly Global League, Domestic Cup & Continental Simulation
// ============================================================================

function buildPlayerLeagueFixtureIndex(
  playerFixtures: MatchFixture[],
  season: number,
  leagueId: string,
): { byId: Map<string, MatchFixture>; byPair: Map<string, MatchFixture> } | null {
  let byId: Map<string, MatchFixture> | null = null;
  let byPair: Map<string, MatchFixture> | null = null;
  for (let i = 0; i < playerFixtures.length; i++) {
    const f = playerFixtures[i];
    if (f.competitionType !== 'league' || f.season !== season) continue;
    if (f.competitionId !== undefined && f.competitionId !== leagueId) continue;
    if (!byId) {
      byId = new Map();
      byPair = new Map();
    }
    byId.set(f.id, f);
    const key =
      f.roundIndex !== undefined
        ? `${f.roundIndex}|${f.homeClubId}|${f.awayClubId}`
        : `*|${f.homeClubId}|${f.awayClubId}`;
    if (!byPair!.has(key)) {
      byPair!.set(key, f);
    }
  }
  return byId && byPair ? { byId, byPair } : null;
}

function simulateLeagueRoundBySchedule(
  world: WorldRuntimeState,
  schedule: LeagueSeasonSchedule,
  roundIndex: number,
  playerFixtures: MatchFixture[],
  forceFinishUnplayedPlayerMatch: boolean,
  registeredClubId: string | null,
  playerFxIndex?: { byId: Map<string, MatchFixture>; byPair: Map<string, MatchFixture> } | null,
  rowByClubId?: Map<string, LeagueTableRow>,
  settledSet?: Set<string>,
): void {
  const rows = world.standings[schedule.leagueId];
  if (!rows || rows.length < 2) return;

  const pairings = getCircleMethodRoundPairings(schedule.orderedClubIds, roundIndex);
  const hasSettled = schedule.settledFixtureIds.length > 0;
  const localSettled =
    settledSet ?? (hasSettled ? new Set(schedule.settledFixtureIds) : null);
  const localRowMap =
    rowByClubId ?? new Map(rows.map((r) => [r.clubId, r] as const));
  const localFxIdx =
    playerFxIndex !== undefined
      ? playerFxIndex
      : buildPlayerLeagueFixtureIndex(playerFixtures, schedule.season, schedule.leagueId);
  const roundRng = new SeededRNG(
    ((schedule.seasonSeed ^ Math.imul(roundIndex + 1, 0x9e3779b1)) >>> 0) || 0x6d2b79f5,
  );

  for (let i = 0; i < pairings.length; i++) {
    const pair = pairings[i];
    let fxId = '';
    if (localSettled !== null || localFxIdx !== null) {
      fxId = makeLeagueFixtureId(
        schedule.season,
        schedule.leagueId,
        roundIndex,
        pair.homeClubId,
        pair.awayClubId,
      );
      if (localSettled !== null && localSettled.has(fxId)) continue;
    }

    const matchingPlayerFx = localFxIdx
      ? (localFxIdx.byId.get(fxId) ??
          localFxIdx.byPair.get(`${roundIndex}|${pair.homeClubId}|${pair.awayClubId}`) ??
          localFxIdx.byPair.get(`*|${pair.homeClubId}|${pair.awayClubId}`))
      : undefined;

    if (matchingPlayerFx) {
      if (matchingPlayerFx.played) {
        // Already settled by gameController (either via settleWorldMatchResult or legacy applyMatchToStandings)
        schedule.settledFixtureIds.push(matchingPlayerFx.id);
        if (localSettled) localSettled.add(fxId);
        continue;
      }
      const playerOwnsFixture =
        registeredClubId !== null &&
        (pair.homeClubId === registeredClubId || pair.awayClubId === registeredClubId);
      if (!forceFinishUnplayedPlayerMatch && playerOwnsFixture) {
        // Wait for the currently registered player to play this scheduled match
        continue;
      }
    }

    const home = world.clubs[pair.homeClubId];
    const away = world.clubs[pair.awayClubId];
    if (!home || !away) continue;

    const matchRng = matchingPlayerFx
      ? makeLeagueMatchRng(
          schedule.season,
          schedule.leagueId,
          roundIndex,
          pair.homeClubId,
          pair.awayClubId,
        )
      : roundRng;
    const { homeGoals, awayGoals } = simulateAiPairing(home, away, matchRng);
    applyGoalsToRows(
      localRowMap.get(pair.homeClubId),
      localRowMap.get(pair.awayClubId),
      homeGoals,
      awayGoals,
    );

    if (matchingPlayerFx) {
      schedule.settledFixtureIds.push(matchingPlayerFx.id);
      if (localSettled) localSettled.add(fxId);
    }
  }

  world.standings[schedule.leagueId] = sortStandings(rows, world.clubs);
}

function simulateDomesticCupsUpToWeek(
  state: GameState,
  maxWeek: number,
  forceFinishUnplayedPlayerTie: boolean,
): void {
  const { world, player, season } = state;
  if (!world.domesticCups) return;

  const registeredClubId = getRegisteredClubId(player);
  const playerClub = registeredClubId ? world.clubs[registeredClubId] : undefined;
  const derivedForPlayer: MatchFixture[] = [];

  // Pre-index existing domestic cup player fixtures once (O(1) per tie)
  let cupFxById: Map<string, MatchFixture> | null = null;
  let cupFxByKey: Map<string, MatchFixture> | null = null;
  for (let i = 0; i < state.fixtures.length; i++) {
    const f = state.fixtures[i];
    if (f.competitionType !== 'domestic_cup') continue;
    if (!cupFxById) {
      cupFxById = new Map();
      cupFxByKey = new Map();
    }
    cupFxById.set(f.id, f);
    if (f.season === season && f.roundIndex !== undefined) {
      const k = `${f.roundIndex}|${f.homeClubId}|${f.awayClubId}`;
      if (!cupFxByKey!.has(k)) cupFxByKey!.set(k, f);
    }
  }

  for (const cup of Object.values(world.domesticCups)) {
    if (cup.championClubId) continue;
    let safety = 0;
    while (safety < 6) {
      safety += 1;
      let hasDue = false;
      for (let ti = 0; ti < cup.ties.length; ti++) {
        const t = cup.ties[ti];
        if (!t.played && t.week <= maxWeek) {
          hasDue = true;
          break;
        }
      }
      if (!hasDue) break;
      const dueTies = cup.ties.filter((t) => !t.played && t.week <= maxWeek);

      let progressedAny = false;
      for (const tie of dueTies) {
        const playerFx = cupFxById
          ? (cupFxById.get(tie.id) ??
              cupFxByKey?.get(`${tie.roundIndex}|${tie.homeClubId}|${tie.awayClubId}`))
          : undefined;
        const playerOwnsTie = Boolean(
          playerClub && (tie.homeClubId === playerClub.id || tie.awayClubId === playerClub.id),
        );

        let homeGoals: number;
        let awayGoals: number;
        if (playerFx?.played && playerFx.result) {
          homeGoals = playerFx.result.homeGoals;
          awayGoals = playerFx.result.awayGoals;
        } else if (playerFx && playerOwnsTie && !forceFinishUnplayedPlayerTie) {
          continue; // Wait for registered player to play their cup tie
        } else {
          const h = world.clubs[tie.homeClubId];
          const a = world.clubs[tie.awayClubId];
          if (!h || !a) continue;
          const matchRng = new SeededRNG(hashSeedString(`${season}|cup|${tie.id}`));
          ({ homeGoals, awayGoals } = simulateAiPairing(h, a, matchRng));
        }

        const res = applyDomesticCupTieResult(cup, tie, homeGoals, awayGoals, world.clubs);
        progressedAny = true;

        if (playerClub) {
          for (const nextTie of res.createdTies) {
            if (nextTie.homeClubId === playerClub.id || nextTie.awayClubId === playerClub.id) {
              const fx = deriveDomesticCupFixture(season, playerClub, cup, nextTie, world.clubs);
              if (fx) {
                derivedForPlayer.push(fx);
                if (!cupFxById) {
                  cupFxById = new Map();
                  cupFxByKey = new Map();
                }
                cupFxById.set(fx.id, fx);
              }
            }
          }
        }
      }

      if (!progressedAny) break;
    }
  }

  if (derivedForPlayer.length > 0) {
    syncProgressedFixturesIntoState(state, derivedForPlayer);
  }
}

function simulateContinentalUpToWeek(
  state: GameState,
  maxWeek: number,
  forceFinishUnplayedPlayerMatch: boolean,
): void {
  const { world, player, season } = state;
  const registeredClubId = getRegisteredClubId(player);
  const playerClub = registeredClubId ? world.clubs[registeredClubId] : undefined;
  const derivedForPlayer: MatchFixture[] = [];

  for (const comp of Object.values(world.continental)) {
    if (comp.championClubId || !comp.fixtures || comp.fixtures.length === 0) continue;

    // Pre-index player fixtures for this continental competition once (O(1) per fixture)
    let compFxById: Map<string, MatchFixture> | null = null;
    let compFxByKey: Map<string, MatchFixture> | null = null;
    for (let i = 0; i < state.fixtures.length; i++) {
      const f = state.fixtures[i];
      if (f.competitionType !== comp.id) continue;
      if (!compFxById) {
        compFxById = new Map();
        compFxByKey = new Map();
      }
      compFxById.set(f.id, f);
      if (f.season === season) {
        const k = `${f.week}|${f.homeClubId}|${f.awayClubId}`;
        if (!compFxByKey!.has(k)) compFxByKey!.set(k, f);
      }
    }

    let safety = 0;
    while (safety < 12) {
      safety += 1;
      let hasDue = false;
      for (let fi = 0; fi < comp.fixtures.length; fi++) {
        const cf = comp.fixtures[fi];
        if (!cf.played && cf.week <= maxWeek) {
          hasDue = true;
          break;
        }
      }
      if (!hasDue) break;
      const due = comp.fixtures.filter((cf) => !cf.played && cf.week <= maxWeek);
      if (due.length === 0) break;

      let progressedAny = false;
      for (const cf of due) {
        const playerFx = compFxById
          ? (compFxById.get(cf.id) ??
              compFxByKey?.get(`${cf.week}|${cf.homeClubId}|${cf.awayClubId}`))
          : undefined;
        const playerOwnsFixture = Boolean(
          playerClub && (cf.homeClubId === playerClub.id || cf.awayClubId === playerClub.id),
        );

        let homeGoals: number;
        let awayGoals: number;
        if (playerFx?.played && playerFx.result) {
          homeGoals = playerFx.result.homeGoals;
          awayGoals = playerFx.result.awayGoals;
        } else if (playerFx && playerOwnsFixture && !forceFinishUnplayedPlayerMatch) {
          continue; // Wait for registered player; free agents / former clubs are simulated by AI!
        } else {
          const h = world.clubs[cf.homeClubId];
          const a = world.clubs[cf.awayClubId];
          if (!h || !a) continue;
          const matchRng = new SeededRNG(hashSeedString(`${season}|${comp.id}|${cf.id}`));
          ({ homeGoals, awayGoals } = simulateAiPairing(h, a, matchRng));
        }

        const res = applyContinentalFixtureResult(comp, cf, homeGoals, awayGoals, season, world.clubs);
        progressedAny = true;

        if (playerClub) {
          for (const nextCf of res.createdFixtures) {
            if (nextCf.homeClubId === playerClub.id || nextCf.awayClubId === playerClub.id) {
              const fx = deriveContinentalMatchFixture(season, playerClub, comp, nextCf, world.clubs);
              if (fx) {
                derivedForPlayer.push(fx);
                if (!compFxById) {
                  compFxById = new Map();
                  compFxByKey = new Map();
                }
                compFxById.set(fx.id, fx);
              }
            }
          }
        }
      }

      if (!progressedAny) break;
    }
  }

  if (derivedForPlayer.length > 0) {
    syncProgressedFixturesIntoState(state, derivedForPlayer);
  }
}

export function simulateWorldWeek(state: GameState, _rng: SeededRNG): void {
  const { world, week, season } = state;
  const registeredClubId = getRegisteredClubId(state.player);
  const leagueIds = Object.keys(world.leagues);

  // 1. Advance all 21 leagues strictly via their frozen Circle Method roundCalendar
  for (let li = 0; li < leagueIds.length; li++) {
    const leagueId = leagueIds[li];
    const schedule = ensureLeagueSchedule(world, leagueId, season);
    if (!schedule || schedule.nextRoundIndex >= schedule.totalRounds) continue;

    // Fast path: collect only scheduled rounds up to current week not yet dispatched
    const cal = schedule.roundCalendar;
    const roundsToRun: number[] = [];
    for (let w = 1; w <= week; w++) {
      const roundList = cal[w];
      if (!roundList) continue;
      for (let j = 0; j < roundList.length; j++) {
        const r = roundList[j];
        if (r >= schedule.nextRoundIndex) {
          roundsToRun.push(r);
        }
      }
    }
    if (roundsToRun.length === 0) continue;
    if (roundsToRun.length > 1) roundsToRun.sort((a, b) => a - b);

    const rows = world.standings[leagueId];
    const rowByClubId = rows ? new Map(rows.map((r) => [r.clubId, r] as const)) : undefined;
    const playerFxIndex = buildPlayerLeagueFixtureIndex(state.fixtures, season, leagueId);
    const settledSet = new Set(schedule.settledFixtureIds);

    for (let k = 0; k < roundsToRun.length; k++) {
      const r = roundsToRun[k];
      simulateLeagueRoundBySchedule(
        world,
        schedule,
        r,
        state.fixtures,
        false,
        registeredClubId,
        playerFxIndex,
        rowByClubId,
        settledSet,
      );
      schedule.nextRoundIndex = Math.max(schedule.nextRoundIndex, r + 1);
    }
  }

  // 2. Advance domestic cup ties scheduled up to current week
  simulateDomesticCupsUpToWeek(state, week, false);

  // 3. Advance continental competition fixtures scheduled up to current week
  simulateContinentalUpToWeek(state, week, false);
}

// ============================================================================
// 8. Season-End World Resolution
// ============================================================================

function finishAllLeagues(state: GameState): void {
  const { world, season } = state;
  const registeredClubId = getRegisteredClubId(state.player);
  const leagueIds = Object.keys(world.leagues);
  for (let li = 0; li < leagueIds.length; li++) {
    const leagueId = leagueIds[li];
    const schedule = ensureLeagueSchedule(world, leagueId, season);
    if (!schedule) continue;

    const rows = world.standings[leagueId];
    const rowByClubId = rows ? new Map(rows.map((r) => [r.clubId, r] as const)) : undefined;
    const playerFxIndex = buildPlayerLeagueFixtureIndex(state.fixtures, season, leagueId);
    const settledSet = new Set(schedule.settledFixtureIds);

    // Ensure every single round 0..totalRounds-1 is strictly finished (never random catch-up!)
    for (let r = 0; r < schedule.totalRounds; r++) {
      if (r < schedule.nextRoundIndex) {
        // AI matches already ran; only settle any postponed player fixture in this round
        if (!playerFxIndex) continue;
        const pairings = getCircleMethodRoundPairings(schedule.orderedClubIds, r);
        for (const pair of pairings) {
          const fxId = makeLeagueFixtureId(season, leagueId, r, pair.homeClubId, pair.awayClubId);
          if (settledSet.has(fxId)) continue;
          const matchingPlayerFx =
            playerFxIndex.byId.get(fxId) ??
            playerFxIndex.byPair.get(`${r}|${pair.homeClubId}|${pair.awayClubId}`) ??
            playerFxIndex.byPair.get(`*|${pair.homeClubId}|${pair.awayClubId}`);
          if (!matchingPlayerFx) continue;
          if (matchingPlayerFx.played) {
            schedule.settledFixtureIds.push(matchingPlayerFx.id);
            settledSet.add(fxId);
            continue;
          }
          const h = world.clubs[pair.homeClubId];
          const a = world.clubs[pair.awayClubId];
          if (!h || !a) continue;
          const matchRng = makeLeagueMatchRng(season, leagueId, r, pair.homeClubId, pair.awayClubId);
          const { homeGoals, awayGoals } = simulateAiPairing(h, a, matchRng);
          applyGoalsToRows(
            rowByClubId?.get(pair.homeClubId),
            rowByClubId?.get(pair.awayClubId),
            homeGoals,
            awayGoals,
          );
          schedule.settledFixtureIds.push(matchingPlayerFx.id);
          settledSet.add(fxId);
        }
      } else {
        simulateLeagueRoundBySchedule(
          world,
          schedule,
          r,
          state.fixtures,
          true,
          registeredClubId,
          playerFxIndex,
          rowByClubId,
          settledSet,
        );
        schedule.nextRoundIndex = r + 1;
      }
    }

    if (world.standings[leagueId]) {
      world.standings[leagueId] = sortStandings(world.standings[leagueId], world.clubs);
    }
  }
}

function finishAllDomesticCups(state: GameState): void {
  simulateDomesticCupsUpToWeek(state, 52, true);
}

function finishAllContinentalCompetitions(state: GameState): void {
  simulateContinentalUpToWeek(state, 52, true);
}

function executePromotionAndRelegation(
  world: WorldRuntimeState,
  playerClubId: string | null,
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

      if (playerClubId && relClub.id === playerClubId) {
        playerNote = `随 ${relClub.name} 遗憾降入 ${lowLeague.shortName}`;
      } else if (playerClubId && proClub.id === playerClubId) {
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
  const registeredClubId = getRegisteredClubId(player);
  const country = getCountrySafe(player.nationality);
  const wasCompleted = Boolean(tour.completed && tour.championCountryCode);
  const prevMatches = tour.playerMatches ?? 0;
  const prevGoals = tour.playerGoals ?? 0;
  const prevAssists = tour.playerAssists ?? 0;

  let activeTour: InternationalTournamentState | null = tour;
  if (!wasCompleted) {
    if (!activeTour.matches || activeTour.matches.length === 0) {
      activeTour = createInternationalTournament({
        year: tour.year,
        season,
        player,
        rng,
      });
      if (!activeTour) {
        world.internationalTournament = null;
        player.nationalTeamCallUp = false;
        return { trophiesWon };
      }
    }
    activeTour = finishInternationalTournamentFast(activeTour, player, rng);
    world.internationalTournament = activeTour;
  }

  const calledUp = activeTour.calledUp;
  player.nationalTeamCallUp = calledUp;

  const champCode = activeTour.championCountryCode;
  if (!champCode) {
    return { trophiesWon };
  }

  if (!calledUp) {
    activeTour.stageReached = '未获征召';
    return {
      summary: `${activeTour.name}落幕，冠军为 ${getCountrySafe(champCode).name}（你本期遗憾落选大名单）。`,
      trophiesWon,
    };
  }

  // Only credit stats deltas for matches newly simulated here (never double-count live matches)
  if (!wasCompleted) {
    const deltaMatches = Math.max(0, activeTour.playerMatches - prevMatches);
    const deltaGoals = Math.max(0, activeTour.playerGoals - prevGoals);
    const deltaAssists = Math.max(0, activeTour.playerAssists - prevAssists);

    player.nationalTeamCaps += deltaMatches;
    player.nationalTeamGoals += deltaGoals;
    player.nationalTeamAssists += deltaAssists;
    player.currentSeasonStats.nationalCaps += deltaMatches;
    player.currentSeasonStats.nationalGoals += deltaGoals;
  }

  const isChamp = champCode === player.nationality;
  const stage = activeTour.stageReached;
  const matches = activeTour.playerMatches;
  const goals = activeTour.playerGoals;
  const assists = activeTour.playerAssists;

  if (isChamp) {
    const added = grantPlayerTrophyOnce(state, {
      id: `tr_nt_${activeTour.type}_${season}`,
      season,
      name: activeTour.name,
      competitionType: activeTour.type === 'world_cup' ? 'world_cup' : 'continental_cup',
      clubName: country.name,
      tier: activeTour.type === 'world_cup' ? 'legendary' : 'major',
    });
    if (added) {
      trophiesWon.push(activeTour.name);
      updateMediaPersonaAndImprints(player, {
        type: 'national_hero',
        season,
        clubId: registeredClubId ?? undefined,
        clubName: country.name,
      });
      state.milestones.push({
        season,
        week: 52,
        title: `率领${country.name}夺得 ${activeTour.name}`,
        detail: `大赛出场 ${matches} 次，贡献 ${goals} 球 ${assists} 助攻，站上国际足坛之巅！`,
        category: 'international',
      });
    }
  }

  return {
    summary: `${activeTour.name}：${country.name}止步「${stage}」，你出战 ${matches} 场（${goals}球${assists}助）；最终冠军：${getCountrySafe(champCode).name}。`,
    trophiesWon,
  };
}

function simulateAiTransfers(
  world: WorldRuntimeState,
  playerClubId: string | null,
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
    const targetPool = richClubs.filter(
      (c) => c.id !== star.clubId && (!playerClubId || c.id !== playerClubId),
    );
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

interface AggregatedSeasonStats {
  appearances: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  avgRating: number;
  leagueGoals: number;
  usedCompetitionStats: boolean;
}

function aggregatePlayerSeasonStats(state: GameState): AggregatedSeasonStats {
  const { player, season } = state;
  const entries = Object.values(player.competitionStats ?? {}).filter(
    (s) => s.season === season && s.competitionType !== 'friendly',
  );

  if (entries.length === 0) {
    const ss = player.currentSeasonStats;
    return {
      appearances: ss.appearances,
      goals: ss.goals,
      assists: ss.assists,
      cleanSheets: ss.cleanSheets,
      avgRating: ss.avgRating,
      leagueGoals: ss.goals,
      usedCompetitionStats: false,
    };
  }

  let appearances = 0;
  let goals = 0;
  let assists = 0;
  let cleanSheets = 0;
  let ratingSum = 0;
  let leagueGoals = 0;

  for (const e of entries) {
    appearances += e.appearances;
    goals += e.goals;
    assists += e.assists;
    cleanSheets += e.cleanSheets;
    ratingSum += e.ratingSum;
    if (e.competitionType === 'league') {
      leagueGoals += e.goals;
    }
  }

  return {
    appearances,
    goals,
    assists,
    cleanSheets,
    avgRating: appearances > 0 ? ratingSum / appearances : 0,
    leagueGoals,
    usedCompetitionStats: true,
  };
}

/**
 * Single authoritative trophy/medal eligibility check shared by gameController and worldSim.
 * Strictly reads per-season, per-club, per-competition appearances from `player.competitionStats`
 * (zero fallback to global appearances — prevents freeloading UCL/cup/league medals with 0 mins).
 */
export function getTrophyEligibility(
  player: PlayerState,
  clubId: string,
  competitionId: string,
  competitionType: MatchCompetitionType,
  league?: LeagueData,
  season?: number,
): TrophyEligibilityResult {
  if (!clubId) {
    return {
      eligible: false,
      appearances: 0,
      required: 1,
      reason: '缺少有效俱乐部注册记录，无法获得团队奖杯资格',
    };
  }

  const targetSeason = season ?? player.currentSeasonStats.season;
  const compStats = player.competitionStats;
  let appearances = 0;

  if (compStats) {
    const exactKey = `${targetSeason}|${clubId}|${competitionId}`;
    const exact = compStats[exactKey];
    if (exact) {
      appearances = exact.appearances;
    } else if (competitionType !== 'league' && competitionType !== 'friendly') {
      // Allow matching cup/continental stats recorded under either competitionId (e.g. 'cup_ENG')
      // or competitionType (e.g. 'domestic_cup'), while strictly isolating club, season, and type.
      const entries = Object.values(compStats);
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (
          e.season === targetSeason &&
          e.clubId === clubId &&
          e.competitionType === competitionType
        ) {
          appearances += e.appearances;
        }
      }
    }
  }

  if (competitionType === 'league') {
    const required = Math.max(1, league?.rules.medalMinAppearances ?? 5);
    const eligible = appearances >= required;
    return {
      eligible,
      appearances,
      required,
      reason: eligible
        ? `本季代表该队联赛出场 ${appearances} 次，达到奖牌门槛（${required} 次）`
        : `本季代表该队联赛出场 ${appearances} 次，未达奖牌门槛（需至少 ${required} 次）`,
    };
  }

  if (competitionType === 'domestic_cup') {
    const required = 1;
    const eligible = appearances >= required;
    return {
      eligible,
      appearances,
      required,
      reason: eligible
        ? `本季代表该队国内杯赛出场 ${appearances} 次，具备冠军奖牌资格`
        : '本季代表该队国内杯赛 0 出场，无缘个人冠军奖牌',
    };
  }

  if (
    competitionType === 'ucl' ||
    competitionType === 'uel' ||
    competitionType === 'uecl' ||
    competitionType === 'libertadores' ||
    competitionType === 'afc_cl'
  ) {
    const required = 1;
    const eligible = appearances >= required;
    return {
      eligible,
      appearances,
      required,
      reason: eligible
        ? `本季代表该队该洲际赛事出场 ${appearances} 次，具备冠军奖杯资格`
        : '本季代表该队该洲际赛事 0 出场，无缘个人洲际奖杯',
    };
  }

  if (competitionType === 'friendly') {
    return {
      eligible: false,
      appearances,
      required: 0,
      reason: '热身赛不颁发正式冠军奖杯',
    };
  }

  const required = 1;
  const eligible = appearances >= required;
  return {
    eligible,
    appearances,
    required,
    reason: eligible ? `本季参赛出场 ${appearances} 次，具备荣誉资格` : '本季未在该赛事登场，无缘个人奖杯',
  };
}

/**
 * Idempotently grants a trophy to `state.trophies` and `player.currentSeasonStats.trophies`
 * deduplicated strictly by `(season, competitionType, name, clubName)` (and `id` if supplied).
 * Prevents duplicate awards between instant final settlement and season-end aggregation.
 */
export function grantPlayerTrophyOnce(
  state: GameState,
  trophy: Omit<TrophyRecord, 'id'> & { id?: string },
): boolean {
  const duplicate = state.trophies.some(
    (t) =>
      (Boolean(trophy.id) && t.id === trophy.id) ||
      (t.season === trophy.season &&
        t.competitionType === trophy.competitionType &&
        t.name === trophy.name &&
        t.clubName === trophy.clubName),
  );
  if (duplicate) return false;

  const id =
    trophy.id ??
    `tr_${trophy.competitionType}_${trophy.season}_${hashSeedString(
      `${trophy.season}|${trophy.competitionType}|${trophy.name}|${trophy.clubName}`,
    ).toString(36)}`;

  state.trophies.push({
    id,
    season: trophy.season,
    name: trophy.name,
    competitionType: trophy.competitionType,
    clubName: trophy.clubName,
    tier: trophy.tier,
  });

  const isClubScopedTrophy =
    trophy.competitionType !== 'world_cup' &&
    trophy.competitionType !== 'continental_cup' &&
    trophy.competitionType !== 'award';

  if (trophy.season === state.player.currentSeasonStats.season) {
    const matchesCurrentClub =
      !isClubScopedTrophy ||
      !state.player.currentSeasonStats.clubName ||
      trophy.clubName === state.player.currentSeasonStats.clubName;
    if (matchesCurrentClub) {
      if (!state.player.currentSeasonStats.trophies.includes(trophy.name)) {
        state.player.currentSeasonStats.trophies.push(trophy.name);
      }
    } else {
      const priorHist = state.seasonHistory.find(
        (h) => h.season === trophy.season && h.clubName === trophy.clubName,
      );
      if (priorHist && !priorHist.trophies.includes(trophy.name)) {
        priorHist.trophies.push(trophy.name);
      }
    }
  }
  return true;
}

function computeWorldAwards(
  state: GameState,
  playerLeagueWon: boolean,
  playerUclWon: boolean,
  playerNtWon: boolean,
  rng: SeededRNG,
): { entry: WorldAwardEntry; playerAwards: string[] } {
  const { world, player, season } = state;
  const registeredClubId = getRegisteredClubId(player);
  const playerClub = registeredClubId ? world.clubs[registeredClubId] : undefined;
  const playerLeague: LeagueData | undefined = playerClub ? world.leagues[playerClub.leagueId] : undefined;
  const playerCountry = getCountrySafe(player.nationality);
  const playerAgg = aggregatePlayerSeasonStats(state);
  const playerAwards: string[] = [];

  const playerLeagueWeight = playerLeague?.rules.ballonDorLeagueWeight ?? 0.7;

  interface Candidate {
    name: string;
    clubName: string;
    countryCode: string;
    isPlayer: boolean;
    score: number;
    goals: number;
    leagueGoals: number;
    age: number;
    leagueId: string;
    isEurope: boolean;
  }

  const candidates: Candidate[] = [];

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
      leagueGoals: aiGoals,
      age: star.age,
      leagueId: league?.id ?? 'esp_1',
      isEurope: EUROPEAN_TOP_LEAGUES.has(league?.id ?? ''),
    });
  }

  // Player candidate aggregates ALL official clubs/competitions across the full season (handles winter transfers!)
  const pTrophyBonus =
    (playerUclWon ? 20 : 0) +
    (playerLeagueWon ? 11 : 0) +
    (playerNtWon ? 18 : 0);
  const pPerf =
    player.position === 'GK'
      ? playerAgg.cleanSheets * 1.45 + Math.max(0, playerAgg.avgRating - 6.2) * 14
      : playerAgg.goals * 0.92 + playerAgg.assists * 0.58 + Math.max(0, playerAgg.avgRating - 6.3) * 10;
  const playerScore =
    playerAgg.appearances >= 12
      ? (player.ovr * 0.8 + pPerf + pTrophyBonus) * playerLeagueWeight + (playerCountry.ballonDorWeight - 0.8) * 6
      : 0;

  if (playerAgg.appearances >= 10) {
    candidates.push({
      name: player.name,
      clubName: playerClub?.name ?? '',
      countryCode: player.nationality,
      isPlayer: true,
      score: Math.round(Math.max(0, playerScore) * 10) / 10,
      goals: playerAgg.goals,
      leagueGoals: playerAgg.usedCompetitionStats ? playerAgg.leagueGoals : playerAgg.goals,
      age: player.age,
      leagueId: playerLeague?.id ?? '',
      isEurope: EUROPEAN_TOP_LEAGUES.has(playerLeague?.id ?? ''),
    });
  }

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
    grantPlayerTrophyOnce(state, {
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

  const youngCandidates = candidates.filter((c) => c.age <= 21 && c.isEurope).sort((a, b) => b.score - a.score);
  const goldenBoyWinner = youngCandidates[0] ?? {
    name: '足坛新星',
    clubName: '欧洲青训营',
    countryCode: 'ESP',
    isPlayer: false,
  };
  if (goldenBoyWinner.isPlayer) {
    playerAwards.push('欧洲金童奖');
    grantPlayerTrophyOnce(state, {
      id: `tr_gboy_${season}`,
      season,
      name: `${season} 欧洲金童奖`,
      competitionType: 'award',
      clubName: playerClub?.name ?? '',
      tier: 'individual',
    });
  }

  // European Golden Shoe: uses full-season league goals across winter transfers in Europe
  const euroShooters = candidates
    .filter((c) => c.isEurope && c.leagueGoals > 0)
    .sort((a, b) => b.leagueGoals - a.leagueGoals);
  const goldenShoeWinner = euroShooters[0] ?? {
    name: '欧洲射手王',
    clubName: '欧洲豪门',
    leagueGoals: 24,
    isPlayer: false,
  };
  if (goldenShoeWinner.isPlayer && goldenShoeWinner.leagueGoals >= 18) {
    playerAwards.push('欧洲金靴奖');
    grantPlayerTrophyOnce(state, {
      id: `tr_gshoe_${season}`,
      season,
      name: `${season} 欧洲金靴奖`,
      competitionType: 'award',
      clubName: playerClub?.name ?? '',
      tier: 'individual',
    });
  }

  const scorerLeagues = new Set(['eng_1', 'esp_1', 'ita_1', 'ger_1', 'fra_1']);
  if (playerLeague) scorerLeagues.add(playerLeague.id);
  const leagueTopScorer: WorldAwardEntry['leagueTopScorer'] = [];

  for (const lid of scorerLeagues) {
    const inLeague = candidates
      .filter((c) => c.leagueId === lid)
      .sort((a, b) => b.leagueGoals - a.leagueGoals);
    if (inLeague.length > 0 && inLeague[0].leagueGoals >= 10) {
      leagueTopScorer.push({
        leagueId: lid,
        name: inLeague[0].name,
        clubName: inLeague[0].clubName,
        goals: inLeague[0].leagueGoals,
        isPlayer: inLeague[0].isPlayer,
      });
      if (inLeague[0].isPlayer && lid === playerLeague?.id) {
        const name = `${playerLeague.shortName}金靴`;
        playerAwards.push(name);
        grantPlayerTrophyOnce(state, {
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
      goals: goldenShoeWinner.leagueGoals,
      isPlayer: goldenShoeWinner.isPlayer,
    },
    leagueTopScorer,
  };

  world.awardsHistory = [entry, ...world.awardsHistory].slice(0, 30);
  return { entry, playerAwards };
}

function scoreManagerCarouselEvent(
  ev: ManagerCarouselEvent,
  playerClubId: string | null,
  formerClubIds: Set<string>,
): number {
  let score = 0;
  if (ev.type === 'mentor_promoted') score += 100;
  else if (ev.type === 'rival_arrived') score += 95;
  else if (ev.type === 'mentor_arrived') score += 90;
  else if (ev.type === 'poached') score += 40;
  else score += 10;

  if (playerClubId && (ev.toClubId === playerClubId || ev.fromClubId === playerClubId)) {
    score += 50;
  } else if (
    (ev.toClubId && formerClubIds.has(ev.toClubId)) ||
    (ev.fromClubId && formerClubIds.has(ev.fromClubId))
  ) {
    score += 25;
  }
  return score;
}

export function processSeasonEndWorld(
  state: GameState,
  rng: SeededRNG,
): SeasonEndWorldResult {
  const { world, player, season } = state;
  const registeredClubId = getRegisteredClubId(player);
  const trophiesWon: string[] = [];
  const pushTrophyOnce = (name: string) => {
    if (!trophiesWon.includes(name)) trophiesWon.push(name);
  };

  // 1. Finish all 21 league tables strictly via remaining Circle Method rounds
  finishAllLeagues(state);
  const leagueFinish = getPlayerLeagueRank(state);

  // League medals: strictly checked via authoritative getTrophyEligibility (winter-exit old club eligible too!)
  let playerLeagueWon = false;
  for (const league of Object.values(world.leagues)) {
    const champClubId = world.standings[league.id]?.[0]?.clubId;
    if (!champClubId) continue;
    const champClub = world.clubs[champClubId];
    if (!champClub) continue;

    const elig = getTrophyEligibility(player, champClubId, league.id, 'league', league, season);
    if (elig.eligible) {
      playerLeagueWon = true;
      const trophyId = `tr_lg_${league.id}_${season}`;
      const titleName = `${league.shortName}冠军`;
      const added = grantPlayerTrophyOnce(state, {
        id: trophyId,
        season,
        name: `${formatSeasonLabel(season)} ${titleName}`,
        competitionType: 'league',
        clubName: champClub.name,
        tier: league.tier === 1 ? 'major' : 'minor',
      });
      if (added || state.trophies.some((t) => t.id === trophyId)) {
        pushTrophyOnce(titleName);
      }
    }
  }

  // 2. Finish real single-elimination domestic cup trees & award from cup.championClubId ONLY
  finishAllDomesticCups(state);
  for (const cup of Object.values(world.domesticCups ?? {})) {
    const champClubId = cup.championClubId;
    if (!champClubId) continue;
    const champClub = world.clubs[champClubId];
    if (!champClub) continue;

    const elig = getTrophyEligibility(
      player,
      champClubId,
      `cup_${cup.countryCode}`,
      'domestic_cup',
      undefined,
      season,
    );
    if (elig.eligible) {
      const trophyId = `tr_cup_${cup.countryCode}_${season}`;
      const added = grantPlayerTrophyOnce(state, {
        id: trophyId,
        season,
        name: `${formatSeasonLabel(season)} ${cup.name}`,
        competitionType: 'domestic_cup',
        clubName: champClub.name,
        tier: 'minor',
      });
      if (added || state.trophies.some((t) => t.id === trophyId)) {
        pushTrophyOnce(cup.name);
      }
    }
  }

  // 3. Finish all 5 continental competitions strictly from comp.fixtures & award from comp.championClubId ONLY
  finishAllContinentalCompetitions(state);
  let playerUclWon = false;
  for (const comp of Object.values(world.continental)) {
    const champClubId = comp.championClubId;
    if (!champClubId) continue;
    const champClub = world.clubs[champClubId];
    if (!champClub) continue;

    const elig = getTrophyEligibility(player, champClubId, comp.id, comp.id, undefined, season);
    if (elig.eligible) {
      if (comp.id === 'ucl') playerUclWon = true;
      const trophyId = `tr_cont_${comp.id}_${season}`;
      const added = grantPlayerTrophyOnce(state, {
        id: trophyId,
        season,
        name: `${formatSeasonLabel(season)} ${comp.name}`,
        competitionType: comp.id,
        clubName: champClub.name,
        tier: comp.id === 'ucl' ? 'legendary' : 'major',
      });
      if (added || state.trophies.some((t) => t.id === trophyId)) {
        pushTrophyOnce(comp.name);
      }
    }
  }

  // 4. International tournament
  const intlRes = simulateInternationalTournament(state, rng);
  for (const name of intlRes.trophiesWon) {
    pushTrophyOnce(name);
  }

  // 5. Compute World Awards BEFORE promotion/relegation mutates club leagues
  const { entry: awardEntry, playerAwards } = computeWorldAwards(
    state,
    playerLeagueWon,
    playerUclWon,
    intlRes.trophiesWon.length > 0,
    rng,
  );

  // 6. Execute promotion/relegation & playoffs across the 5 linked top-2 tiers
  const prRes = executePromotionAndRelegation(world, registeredClubId, rng);

  // 7. Global AI blockbuster transfers & manager carousel (SORTED BY PLAYER RELEVANCE FIRST!)
  const transferHeadlines = simulateAiTransfers(world, registeredClubId, season, rng);
  const rawCarouselEvents = simulateManagerCarousel(world, player, season, rng);
  const formerClubSet = new Set(player.formerClubIds ?? []);
  const prioritizedCarousel = [...rawCarouselEvents].sort(
    (a, b) =>
      scoreManagerCarouselEvent(b, registeredClubId, formerClubSet) -
      scoreManagerCarouselEvent(a, registeredClubId, formerClubSet),
  );
  const managerHeadlines = prioritizedCarousel.map((e) => e.headline);

  if (prioritizedCarousel.length > 0) {
    pushNewsArticles(
      state,
      prioritizedCarousel.slice(0, 3).map((ev, i) => ({
        id: `news_mgr_${season}_${i}_${rng.int(100, 999)}`,
        season,
        week: 52,
        voice: 'official',
        outletName: '足坛人事快讯',
        headline: ev.headline,
        body: ev.detail,
        tags: ['主帅', '足坛'],
        isImportant:
          ev.type === 'mentor_arrived' ||
          ev.type === 'rival_arrived' ||
          ev.type === 'mentor_promoted' ||
          (registeredClubId !== null &&
            (ev.toClubId === registeredClubId || ev.fromClubId === registeredClubId)),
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
