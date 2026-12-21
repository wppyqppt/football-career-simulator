// ============================================================================
// Pure TypeScript Engine: Geographically Compliant International Tournaments
// Real Knockout Bracket State Machine (QF -> SF -> Final), Live Fixture Gen,
// Extra Time & Penalty Shootouts, and Calibrated National Match Simulation.
// Zero React/DOM dependencies — 100% deterministic via SeededRNG.
// ============================================================================

import type {
  Confederation,
  CountryData,
  InternationalKnockoutMatch,
  InternationalTournamentState,
  InternationalTournamentType,
  MatchCompetitionType,
  MatchFixture,
  MatchResult,
  PlayerState,
} from './types';
import { clamp } from './constants';
import { SeededRNG } from './prng';
import { COUNTRIES, COUNTRIES_MAP } from '../data/countries';
import {
  consumeSuspensionForMatch,
  isSuspendedForCompetition,
  recordMatchDiscipline,
} from './discipline';
import { composeTacticalDebrief } from './tacticalClues';

// ============================================================================
// Calibrated Probability Constants (Codex #55 — 50,000 WC Simulations)
//   - Unboosted strongest nation win rate: 8% – 22% (target ~16.6%)
//   - Unboosted outside Top 9 combined:    12% – 35% (target ~23.8%)
//   - Boosted strongest nation win rate:   <= 40% (target ~32.1%)
//   - Same-nation superstar absolute lift: <= 20pp (target ~+15.5pp)
//   - Mid-tier nation (JPN) w/ superstar:  realistic chance, no monopoly (~4%)
// ============================================================================

const QUALIFICATION_STRENGTH_SLOPE = 0.115;
const QUALIFICATION_CENTER_STRENGTH = 78;
const MATCH_STRENGTH_SLOPE = 0.036;
const MATCH_BASE_LAMBDA = 1.32;
const EXTRA_TIME_LAMBDA_MULT = 0.34;
const MAX_PLAYER_NATIONAL_BOOST = 5.0;

const STAGE_ORDER: readonly ('qf' | 'sf' | 'final')[] = ['qf', 'sf', 'final'];

const STAGE_LABELS: Record<'qf' | 'sf' | 'final' | 'completed', string> = {
  qf: '八强赛',
  sf: '半决赛',
  final: '决赛',
  completed: '已完赛',
};

const STAGE_ELIMINATED_LABELS: Record<'qf' | 'sf' | 'final', string> = {
  qf: '八强',
  sf: '四强',
  final: '亚军（决赛惜败）',
};

const STAGE_ROUND_INDEX: Record<'qf' | 'sf' | 'final', number> = {
  qf: 0,
  sf: 1,
  final: 2,
};

const TOURNAMENT_CONFEDERATION: Record<InternationalTournamentType, Confederation | 'FIFA'> = {
  world_cup: 'FIFA',
  euro: 'UEFA',
  copa_america: 'CONMEBOL',
  gold_cup: 'CONCACAF',
  asian_cup: 'AFC',
  afcon: 'CAF',
};

export interface ScheduledTournamentInfo {
  type: InternationalTournamentType;
  name: string;
  confederation: Confederation | 'FIFA';
}

export interface NationalMatchSimulationResult {
  homeScore: number;
  awayScore: number;
  extraTime: boolean;
  penaltyShootout?: { homePen: number; awayPen: number };
  winnerCountryCode: string;
}

// ============================================================================
// Internal Helpers
// ============================================================================

function samplePoisson(lambda: number, rng: SeededRNG): number {
  const safe = clamp(lambda, 0.08, 4.8);
  const L = Math.exp(-safe);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng.next();
  } while (p > L && k < 10);
  return Math.max(0, k - 1);
}

function getCountryOrFallback(code: string): CountryData | null {
  return COUNTRIES_MAP[code] ?? null;
}

function getCountryStrength(code: string): number {
  return COUNTRIES_MAP[code]?.nationalTeamStrength ?? 72;
}

function makeTournamentId(type: InternationalTournamentType, year: number): string {
  return `intl_${type}_${year}`;
}

function makeMatchId(
  tournamentId: string,
  stage: 'qf' | 'sf' | 'final',
  slotIndex: number,
): string {
  return `${tournamentId}_${stage}_${slotIndex}`;
}

function getBracketSizeForPool(poolSize: number): 8 | 4 | 2 {
  if (poolSize >= 8) return 8;
  if (poolSize >= 4) return 4;
  return 2;
}

function getInitialStageForBracketSize(size: 8 | 4 | 2): 'qf' | 'sf' | 'final' {
  if (size === 8) return 'qf';
  if (size === 4) return 'sf';
  return 'final';
}

function buildPenaltyShootout(
  homeEffStrength: number,
  awayEffStrength: number,
  rng: SeededRNG,
): { homePen: number; awayPen: number; winnerSide: 'home' | 'away' } {
  const edge = clamp((homeEffStrength - awayEffStrength) * 0.004, -0.05, 0.05);
  const homeConvertProb = clamp(0.75 + edge, 0.68, 0.82);
  const awayConvertProb = clamp(0.75 - edge, 0.68, 0.82);

  let homePen = 0;
  let awayPen = 0;

  // Standard best-of-5 with early clinching
  for (let round = 1; round <= 5; round++) {
    if (rng.chance(homeConvertProb)) homePen += 1;
    const remAfterHome = 5 - round;
    if (homePen > awayPen + remAfterHome + 1 || awayPen > homePen + remAfterHome) {
      break;
    }
    if (rng.chance(awayConvertProb)) awayPen += 1;
    const rem = 5 - round;
    if (homePen > awayPen + rem || awayPen > homePen + rem) {
      break;
    }
  }

  // Sudden death until strictly decided
  let guard = 0;
  while (homePen === awayPen && guard < 20) {
    guard += 1;
    const hScored = rng.chance(homeConvertProb);
    const aScored = rng.chance(awayConvertProb);
    if (hScored) homePen += 1;
    if (aScored) awayPen += 1;
  }

  if (homePen === awayPen) {
    const homeWinProb = clamp(0.5 + (homeEffStrength - awayEffStrength) * 0.008, 0.38, 0.62);
    if (rng.chance(homeWinProb)) homePen += 1;
    else awayPen += 1;
  }

  return {
    homePen,
    awayPen,
    winnerSide: homePen > awayPen ? 'home' : 'away',
  };
}

function weightedSampleWithoutReplacement(
  pool: readonly CountryData[],
  count: number,
  playerBoostMap: Partial<Record<string, number>>,
  rng: SeededRNG,
): CountryData[] {
  const remaining = pool.map((country) => {
    const eff = country.nationalTeamStrength + (playerBoostMap[country.code] ?? 0);
    return {
      country,
      weight: Math.exp((eff - QUALIFICATION_CENTER_STRENGTH) * QUALIFICATION_STRENGTH_SLOPE),
    };
  });

  const picked: CountryData[] = [];
  const target = Math.min(count, remaining.length);

  while (picked.length < target && remaining.length > 0) {
    let totalWeight = 0;
    for (let i = 0; i < remaining.length; i++) {
      totalWeight += remaining[i].weight;
    }
    let idx = remaining.length - 1;
    if (totalWeight > 0) {
      let r = rng.next() * totalWeight;
      for (let i = 0; i < remaining.length; i++) {
        r -= remaining[i].weight;
        if (r <= 0) {
          idx = i;
          break;
        }
      }
    } else {
      idx = Math.floor(rng.next() * remaining.length);
    }
    picked.push(remaining[idx].country);
    remaining.splice(idx, 1);
  }

  return picked;
}

function buildStageMatches(
  tournamentId: string,
  stage: 'qf' | 'sf' | 'final',
  teamCodes: readonly string[],
): InternationalKnockoutMatch[] {
  const matches: InternationalKnockoutMatch[] = [];
  const roundName = STAGE_LABELS[stage];
  for (let i = 0; i + 1 < teamCodes.length; i += 2) {
    matches.push({
      id: makeMatchId(tournamentId, stage, i / 2),
      tournamentId,
      stage,
      roundName,
      homeCountryCode: teamCodes[i],
      awayCountryCode: teamCodes[i + 1],
      played: false,
    });
  }
  return matches;
}

function getNextStage(stage: 'qf' | 'sf' | 'final'): 'sf' | 'final' | 'completed' {
  if (stage === 'qf') return 'sf';
  if (stage === 'sf') return 'final';
  return 'completed';
}

function resolveMatchWinnerFromScore(
  match: InternationalKnockoutMatch,
): string | null {
  if (match.homeScore === undefined || match.awayScore === undefined) return null;
  if (match.homeScore > match.awayScore) return match.homeCountryCode;
  if (match.awayScore > match.homeScore) return match.awayCountryCode;
  if (
    match.penaltyShootout &&
    match.penaltyShootout.homePen !== match.penaltyShootout.awayPen
  ) {
    return match.penaltyShootout.homePen > match.penaltyShootout.awayPen
      ? match.homeCountryCode
      : match.awayCountryCode;
  }
  return match.winnerCountryCode ?? null;
}

function findUnplayedPlayerMatchInCurrentStage(
  tournament: InternationalTournamentState,
  playerNationality: string,
): InternationalKnockoutMatch | null {
  if (
    !tournament.matches ||
    !tournament.currentStage ||
    tournament.currentStage === 'completed'
  ) {
    return null;
  }
  return (
    tournament.matches.find(
      (m) =>
        m.stage === tournament.currentStage &&
        !m.played &&
        (m.homeCountryCode === playerNationality || m.awayCountryCode === playerNationality),
    ) ?? null
  );
}

// ============================================================================
// 1. Strict Geographical Confederation Eligibility (#39)
// ============================================================================

/**
 * Returns the scheduled international tournament for a given calendar year
 * and country code, strictly enforcing confederation geography:
 * - `year % 4 === 2`: FIFA World Cup (all 43 valid countries)
 * - `year % 4 === 0`: UEFA -> Euro, CONMEBOL -> Copa America, CONCACAF -> Gold Cup;
 *                     AFC / CAF return `null` (NEVER Euro!)
 * - `year % 4 === 3`: AFC -> Asian Cup, CAF -> AFCON; others return `null`
 * - `year % 4 === 1`: `null`
 */
export function getScheduledTournamentForCountry(
  year: number,
  countryCode: string,
): ScheduledTournamentInfo | null {
  const country = getCountryOrFallback(countryCode);
  if (!country) return null;

  const mod = ((year % 4) + 4) % 4;
  if (mod === 2) {
    return {
      type: 'world_cup',
      name: `${year} 国际足联世界杯`,
      confederation: 'FIFA',
    };
  }

  if (mod === 0) {
    if (country.confederation === 'UEFA') {
      return {
        type: 'euro',
        name: `${year} 欧洲杯`,
        confederation: 'UEFA',
      };
    }
    if (country.confederation === 'CONMEBOL') {
      return {
        type: 'copa_america',
        name: `${year} 美洲杯`,
        confederation: 'CONMEBOL',
      };
    }
    if (country.confederation === 'CONCACAF') {
      return {
        type: 'gold_cup',
        name: `${year} 中北美金杯赛`,
        confederation: 'CONCACAF',
      };
    }
    // AFC / CAF nations are strictly ineligible in Euro / Copa / Gold Cup years
    return null;
  }

  if (mod === 3) {
    if (country.confederation === 'AFC') {
      return {
        type: 'asian_cup',
        name: `${year} 亚洲杯`,
        confederation: 'AFC',
      };
    }
    if (country.confederation === 'CAF') {
      return {
        type: 'afcon',
        name: `${year} 非洲国家杯`,
        confederation: 'CAF',
      };
    }
    return null;
  }

  return null;
}

/**
 * Returns the strictly compliant country pool for a tournament type.
 * World Cup includes all 43 countries; continental tournaments return ONLY
 * countries belonging to that tournament's confederation.
 */
export function getEligibleCountryPool(type: InternationalTournamentType): CountryData[] {
  if (type === 'world_cup') {
    return [...COUNTRIES];
  }
  const conf = TOURNAMENT_CONFEDERATION[type];
  return COUNTRIES.filter((c) => c.confederation === conf);
}

// ============================================================================
// 2. Call-up & Superstar Boost Helpers
// ============================================================================

/**
 * Computes a gentle, capped effective strength lift for a called-up player.
 * Max boost is capped at 5.0 points so a single superstar uplifts their nation
 * meaningfully without breaking tournament balance (Codex #55).
 */
export function computePlayerNationalBoost(player: PlayerState | null | undefined): number {
  if (!player) return 0;
  const bigMatch = player.hidden?.bigMatchTendency ?? 10;
  const avgRating = player.currentSeasonStats?.avgRating ?? 6.8;
  const ovrLift = Math.max(0, (player.ovr - 74) * 0.22);
  const bigMatchLift = Math.max(0, (bigMatch - 10) * 0.08);
  const formLift = Math.max(0, (avgRating - 6.8) * 0.5);
  return clamp(ovrLift + bigMatchLift + formLift, 0, MAX_PLAYER_NATIONAL_BOOST);
}

/**
 * Determines whether a player earns national team call-up.
 * Free agents qualify purely on ability, reputation, recent form, and fitness
 * (never blocked by lack of a club contract).
 */
export function isPlayerCalledUpForNationalTeam(
  player: PlayerState,
  country?: CountryData | null,
): boolean {
  if (player.retired || player.medical?.activeInjury) return false;
  const resolvedCountry = country ?? getCountryOrFallback(player.nationality);
  if (!resolvedCountry) return false;

  const strength = resolvedCountry.nationalTeamStrength;
  const threshold = clamp(strength - 16, 56, 79);
  const formBonus = (player.currentSeasonStats?.avgRating ?? 0) >= 7.1 ? 4 : 0;
  const repBonus = (player.reputation ?? 0) >= 72 ? 2 : 0;
  return player.ovr + formBonus + repBonus >= threshold;
}

// ============================================================================
// 3. Real Knockout Bracket State Machine (#40, #43, #44, #45, #47)
// ============================================================================

export function createInternationalTournament(params: {
  year: number;
  season: number;
  player: PlayerState;
  rng: SeededRNG;
}): InternationalTournamentState | null {
  const { year, player, rng } = params;
  const schedule = getScheduledTournamentForCountry(year, player.nationality);
  if (!schedule) return null;

  const pool = getEligibleCountryPool(schedule.type);
  if (pool.length < 2) return null;

  const country = getCountryOrFallback(player.nationality);
  const calledUp = isPlayerCalledUpForNationalTeam(player, country);
  const playerBoost = calledUp ? computePlayerNationalBoost(player) : 0;
  const boostMap: Partial<Record<string, number>> = calledUp
    ? { [player.nationality]: playerBoost }
    : {};

  const bracketSize = getBracketSizeForPool(pool.length);
  const initialStage = getInitialStageForBracketSize(bracketSize);
  const qualified = weightedSampleWithoutReplacement(pool, bracketSize, boostMap, rng);
  const shuffledTeams = rng.shuffle(qualified.map((c) => c.code));

  const tournamentId = makeTournamentId(schedule.type, year);
  const matches = buildStageMatches(tournamentId, initialStage, shuffledTeams);
  const playerInBracket = calledUp && shuffledTeams.includes(player.nationality);
  const openingMatch = playerInBracket
    ? matches.find(
        (m) =>
          m.homeCountryCode === player.nationality ||
          m.awayCountryCode === player.nationality,
      ) ?? null
    : null;

  const stageReached = !calledUp
    ? '未获征召'
    : playerInBracket
      ? STAGE_LABELS[initialStage]
      : '小组赛出局';

  return {
    tournamentId,
    name: schedule.name,
    type: schedule.type,
    confederation: schedule.confederation,
    year,
    calledUp,
    stageReached,
    championCountryCode: null,
    playerMatches: 0,
    playerGoals: 0,
    playerAssists: 0,
    teams: shuffledTeams,
    matches,
    currentStage: initialStage,
    activeFixtureId: openingMatch?.id ?? null,
    playerEliminated: !playerInBracket,
    completed: false,
  };
}

/**
 * Generates a playable `MatchFixture` for the player's current unplayed knockout
 * match so the pitch viewer, injections, extra time, and penalties reuse the
 * canonical match engine seamlessly.
 */
export function buildInternationalFixtureForPlayer(
  tournament: InternationalTournamentState,
  season: number,
  playerNationality: string,
): MatchFixture | null {
  if (
    !tournament.calledUp ||
    tournament.playerEliminated ||
    tournament.completed ||
    !tournament.currentStage ||
    tournament.currentStage === 'completed'
  ) {
    return null;
  }

  const match = findUnplayedPlayerMatchInCurrentStage(tournament, playerNationality);
  if (!match) return null;

  const isHome = match.homeCountryCode === playerNationality;
  const opponentCode = isHome ? match.awayCountryCode : match.homeCountryCode;
  const opponentCountry = getCountryOrFallback(opponentCode);
  const tournamentId =
    tournament.tournamentId ?? makeTournamentId(tournament.type, tournament.year);

  return {
    id: match.id,
    season,
    week: 52,
    competitionId: tournamentId,
    competitionType: tournament.type === 'world_cup' ? 'world_cup' : 'continental_cup',
    competitionName: tournament.name,
    roundName: match.roundName,
    roundIndex: STAGE_ROUND_INDEX[match.stage],
    matchContext: {
      scope: 'international',
      countryCode: playerNationality,
      tournamentId,
    },
    homeClubId: match.homeCountryCode,
    awayClubId: match.awayCountryCode,
    opponentName: opponentCountry?.name ?? opponentCode,
    isHome,
    isDerby: false,
    isKeyMatch: true,
    keyMatchReason: `${tournament.name} · ${match.roundName}`,
    importance: 5,
    played: false,
  };
}

/**
 * Simulates a single neutral-venue national team knockout match.
 * - 90 minutes via calibrated Poisson goal model
 * - Drawn at 90' -> extra time (`extraTime: true`)
 * - Drawn at 120' -> penalty shootout (`penaltyShootout: { homePen, awayPen }`)
 * Always returns a strict winner (`winnerCountryCode`).
 */
export function simulateNationalMatchScore(
  homeCode: string,
  awayCode: string,
  playerBoostForCode: Partial<Record<string, number>> | undefined,
  rng: SeededRNG,
): NationalMatchSimulationResult {
  const homeEff = getCountryStrength(homeCode) + (playerBoostForCode?.[homeCode] ?? 0);
  const awayEff = getCountryStrength(awayCode) + (playerBoostForCode?.[awayCode] ?? 0);

  const diff = (homeEff - awayEff) * MATCH_STRENGTH_SLOPE;
  const homeLambda = clamp(MATCH_BASE_LAMBDA + diff, 0.32, 3.3);
  const awayLambda = clamp(MATCH_BASE_LAMBDA - diff, 0.32, 3.3);

  let homeScore = samplePoisson(homeLambda, rng);
  let awayScore = samplePoisson(awayLambda, rng);
  let extraTime = false;
  let penaltyShootout: { homePen: number; awayPen: number } | undefined;
  let winnerCountryCode: string;

  if (homeScore === awayScore) {
    extraTime = true;
    homeScore += samplePoisson(homeLambda * EXTRA_TIME_LAMBDA_MULT, rng);
    awayScore += samplePoisson(awayLambda * EXTRA_TIME_LAMBDA_MULT, rng);
  }

  if (homeScore > awayScore) {
    winnerCountryCode = homeCode;
  } else if (awayScore > homeScore) {
    winnerCountryCode = awayCode;
  } else {
    const pens = buildPenaltyShootout(homeEff, awayEff, rng);
    penaltyShootout = { homePen: pens.homePen, awayPen: pens.awayPen };
    winnerCountryCode = pens.winnerSide === 'home' ? homeCode : awayCode;
  }

  return {
    homeScore,
    awayScore,
    extraTime,
    penaltyShootout,
    winnerCountryCode,
  };
}

/**
 * Settles a completed player international match into the tournament state.
 * - Penalty shootout kicks NEVER count toward `playerGoals`.
 * - Strictly idempotent on already-played matches.
 * - Guarantees a valid `winnerCountryCode` even on drawn results.
 */
export function settleInternationalPlayerMatch(
  tournament: InternationalTournamentState,
  matchId: string,
  result: MatchResult,
  rng: SeededRNG,
  playerCountryCode?: string,
): InternationalKnockoutMatch | null {
  const match = tournament.matches?.find((m) => m.id === matchId);
  if (!match) return null;
  if (match.played) return match;

  match.homeScore = result.homeGoals;
  match.awayScore = result.awayGoals;
  match.extraTime = Boolean(result.extraTime || result.penaltyShootout);

  if (result.homeGoals > result.awayGoals) {
    match.winnerCountryCode = match.homeCountryCode;
  } else if (result.awayGoals > result.homeGoals) {
    match.winnerCountryCode = match.awayCountryCode;
  } else if (
    result.penaltyShootout &&
    result.penaltyShootout.homePen !== result.penaltyShootout.awayPen
  ) {
    match.penaltyShootout = {
      homePen: result.penaltyShootout.homePen,
      awayPen: result.penaltyShootout.awayPen,
    };
    match.extraTime = true;
    match.winnerCountryCode =
      result.penaltyShootout.homePen > result.penaltyShootout.awayPen
        ? match.homeCountryCode
        : match.awayCountryCode;
  } else if (
    result.winnerTeamId === match.homeCountryCode ||
    result.winnerTeamId === match.awayCountryCode
  ) {
    match.winnerCountryCode = result.winnerTeamId;
  } else {
    const pens = buildPenaltyShootout(
      getCountryStrength(match.homeCountryCode),
      getCountryStrength(match.awayCountryCode),
      rng,
    );
    match.extraTime = true;
    match.penaltyShootout = { homePen: pens.homePen, awayPen: pens.awayPen };
    match.winnerCountryCode =
      pens.winnerSide === 'home' ? match.homeCountryCode : match.awayCountryCode;
  }

  match.played = true;
  if (result.tacticalDebrief) {
    match.tacticalDebrief = result.tacticalDebrief;
  }

  // Player match stats: uncalled players never accumulate stats; penalty shootout kicks are NEVER included in playerGoals
  const stats = result.playerStats;
  if (tournament.calledUp && stats && (stats.minutes > 0 || stats.started)) {
    tournament.playerMatches += 1;
    tournament.playerGoals += Math.max(0, stats.goals);
    tournament.playerAssists += Math.max(0, stats.assists);
  }

  if (tournament.activeFixtureId === matchId) {
    tournament.activeFixtureId = null;
  }

  if (
    playerCountryCode &&
    (match.homeCountryCode === playerCountryCode || match.awayCountryCode === playerCountryCode)
  ) {
    if (match.winnerCountryCode !== playerCountryCode) {
      tournament.playerEliminated = true;
      tournament.stageReached = STAGE_ELIMINATED_LABELS[match.stage];
    } else if (match.stage === 'final') {
      tournament.stageReached = '冠军！';
    }
  }

  return match;
}

/**
 * Simulates any unplayed AI matches in the current knockout stage, enforces
 * elimination of losers, and advances winners to the next round (or crowns
 * the champion after the Final).
 */
export function advanceInternationalTournamentRound(
  tournament: InternationalTournamentState,
  playerCode: string,
  playerBoost: number,
  rng: SeededRNG,
): InternationalTournamentState {
  if (tournament.completed || tournament.currentStage === 'completed') {
    return tournament;
  }

  if (!tournament.matches || tournament.matches.length === 0) {
    return tournament;
  }

  const stage = tournament.currentStage ?? STAGE_ORDER.find((s) =>
    tournament.matches!.some((m) => m.stage === s),
  );
  if (!stage) return tournament;

  const boostMap: Partial<Record<string, number>> =
    tournament.calledUp && playerBoost > 0 ? { [playerCode]: playerBoost } : {};

  const stageMatches = tournament.matches.filter((m) => m.stage === stage);
  for (const match of stageMatches) {
    if (!match.played) {
      const sim = simulateNationalMatchScore(
        match.homeCountryCode,
        match.awayCountryCode,
        boostMap,
        rng,
      );
      match.homeScore = sim.homeScore;
      match.awayScore = sim.awayScore;
      match.extraTime = sim.extraTime;
      if (sim.penaltyShootout) match.penaltyShootout = sim.penaltyShootout;
      match.winnerCountryCode = sim.winnerCountryCode;
      match.played = true;
    } else if (!match.winnerCountryCode) {
      const resolved = resolveMatchWinnerFromScore(match);
      if (resolved) {
        match.winnerCountryCode = resolved;
      } else {
        const pens = buildPenaltyShootout(
          getCountryStrength(match.homeCountryCode) + (boostMap[match.homeCountryCode] ?? 0),
          getCountryStrength(match.awayCountryCode) + (boostMap[match.awayCountryCode] ?? 0),
          rng,
        );
        match.extraTime = true;
        match.penaltyShootout = { homePen: pens.homePen, awayPen: pens.awayPen };
        match.winnerCountryCode =
          pens.winnerSide === 'home' ? match.homeCountryCode : match.awayCountryCode;
      }
    }

    // Track player elimination strictly when their country loses
    const playerPlayedThisMatch =
      match.homeCountryCode === playerCode || match.awayCountryCode === playerCode;
    if (playerPlayedThisMatch && match.winnerCountryCode !== playerCode) {
      tournament.playerEliminated = true;
      if (tournament.calledUp) {
        tournament.stageReached = STAGE_ELIMINATED_LABELS[stage];
      }
    }
  }

  const nextStage = getNextStage(stage);
  if (nextStage === 'completed') {
    const finalMatch = stageMatches[0];
    tournament.championCountryCode = finalMatch?.winnerCountryCode ?? null;
    tournament.currentStage = 'completed';
    tournament.completed = true;
    tournament.activeFixtureId = null;

    if (tournament.calledUp && tournament.championCountryCode === playerCode) {
      tournament.stageReached = '冠军！';
    }
    return tournament;
  }

  // Strictly pair winners in bracket order; losers never advance
  const winners = stageMatches.map((m) => m.winnerCountryCode!).filter(Boolean);
  const tournamentId =
    tournament.tournamentId ?? makeTournamentId(tournament.type, tournament.year);
  const alreadyHasNext = tournament.matches.some((m) => m.stage === nextStage);
  if (!alreadyHasNext && winners.length >= 2) {
    const nextMatches = buildStageMatches(tournamentId, nextStage, winners);
    tournament.matches.push(...nextMatches);
  }

  tournament.currentStage = nextStage;

  const playerNextMatch =
    tournament.calledUp && !tournament.playerEliminated
      ? findUnplayedPlayerMatchInCurrentStage(tournament, playerCode)
      : null;

  if (playerNextMatch) {
    tournament.activeFixtureId = playerNextMatch.id;
    tournament.stageReached = STAGE_LABELS[nextStage];
  } else {
    tournament.activeFixtureId = null;
    if (tournament.calledUp && !tournament.playerEliminated) {
      tournament.playerEliminated = true;
    }
  }

  return tournament;
}

/**
 * Rapidly completes all remaining rounds of an international tournament
 * (used by quick-sim, Monte Carlo suites, and auto-finishing after a player
 * is not called up or has been eliminated). Idempotent once completed.
 */
export function finishInternationalTournamentFast(
  tournament: InternationalTournamentState,
  player: PlayerState,
  rng: SeededRNG,
): InternationalTournamentState {
  if (tournament.completed && tournament.championCountryCode) {
    return tournament;
  }

  const playerCode = player.nationality;
  const compType: MatchCompetitionType =
    tournament.type === 'world_cup' ? 'world_cup' : 'continental_cup';
  const basePlayerBoost = tournament.calledUp ? computePlayerNationalBoost(player) : 0;

  let safety = 0;
  while (!tournament.completed && tournament.currentStage !== 'completed' && safety < 5) {
    safety += 1;

    let roundPlayerBoost = basePlayerBoost;

    // Fast-simulate player's own unplayed match first to capture goals/assists (excluding pens!)
    if (tournament.calledUp && !tournament.playerEliminated) {
      const playerMatch = findUnplayedPlayerMatchInCurrentStage(tournament, playerCode);
      if (playerMatch) {
        // Strictly enforce & consume international suspensions per knockout match (#63)
        const suspended = isSuspendedForCompetition(player, compType);
        if (suspended) {
          consumeSuspensionForMatch(player, compType);
          roundPlayerBoost = 0;
        }
        const matchBoostMap: Partial<Record<string, number>> =
          !suspended && roundPlayerBoost > 0 ? { [playerCode]: roundPlayerBoost } : {};

        const sim = simulateNationalMatchScore(
          playerMatch.homeCountryCode,
          playerMatch.awayCountryCode,
          matchBoostMap,
          rng,
        );

        const buildDebriefFixture = (): MatchFixture => {
          const isHome = playerMatch.homeCountryCode === playerCode;
          const opponentCode = isHome ? playerMatch.awayCountryCode : playerMatch.homeCountryCode;
          const opponentCountry = getCountryOrFallback(opponentCode);
          const tournamentId =
            tournament.tournamentId ?? makeTournamentId(tournament.type, tournament.year);
          return {
            id: playerMatch.id,
            season: tournament.year,
            week: 52,
            competitionId: tournamentId,
            competitionType: compType,
            competitionName: tournament.name,
            roundName: playerMatch.roundName,
            roundIndex: STAGE_ROUND_INDEX[playerMatch.stage],
            matchContext: {
              scope: 'international',
              countryCode: playerCode,
              tournamentId,
            },
            homeClubId: playerMatch.homeCountryCode,
            awayClubId: playerMatch.awayCountryCode,
            opponentName: opponentCountry?.name ?? opponentCode,
            isHome,
            isDerby: false,
            isKeyMatch: true,
            importance: 5,
            played: true,
          };
        };

        if (suspended) {
          const suspendedStats = {
            minutes: 0,
            started: false,
            rating: 6.0,
            goals: 0,
            assists: 0,
            xg: 0,
            xa: 0,
            keyPasses: 0,
            dribbles: 0,
            tackles: 0,
            saves: 0,
            yellowCards: 0,
            redCard: false,
            fatigueCost: 0,
            playedWithInjection: false,
          };
          const suspendedResult: MatchResult = {
            homeGoals: sim.homeScore,
            awayGoals: sim.awayScore,
            extraTime: sim.extraTime,
            penaltyShootout: sim.penaltyShootout,
            winnerTeamId: sim.winnerCountryCode,
            manOfTheMatch: false,
            summaryLine: `${playerMatch.roundName} ${sim.homeScore}-${sim.awayScore}（停赛缺席）`,
            playerStats: suspendedStats,
            tacticalDebrief: composeTacticalDebrief({
              fixture: buildDebriefFixture(),
              homeGoals: sim.homeScore,
              awayGoals: sim.awayScore,
              playerStats: suspendedStats,
              player,
              manager: null,
              selectionStatus: 'suspended',
              extraTime: sim.extraTime,
              penaltyShootout: sim.penaltyShootout,
              winnerTeamId: sim.winnerCountryCode,
              manOfTheMatch: false,
            }),
          };
          settleInternationalPlayerMatch(
            tournament,
            playerMatch.id,
            suspendedResult,
            rng,
            playerCode,
          );
        } else {
          const playerIsHome = playerMatch.homeCountryCode === playerCode;
          const teamScore = playerIsHome ? sim.homeScore : sim.awayScore;
          const posGoalShare =
            player.position === 'ST'
              ? 0.38
              : player.position === 'LW' || player.position === 'RW' || player.position === 'CAM'
                ? 0.24
                : player.position === 'GK'
                  ? 0
                  : 0.08;
          const posAssistShare =
            player.position === 'CAM' || player.position === 'LW' || player.position === 'RW'
              ? 0.22
              : player.position === 'GK'
                ? 0
                : 0.10;
          const ovrMult = clamp(player.ovr / 80, 0.7, 1.35);

          let goals = 0;
          let assists = 0;
          if (teamScore > 0) {
            goals = samplePoisson(teamScore * posGoalShare * ovrMult, rng);
            if (goals > teamScore) goals = teamScore;
            assists = samplePoisson(Math.max(0, teamScore - goals) * posAssistShare * ovrMult, rng);
            if (goals + assists > teamScore) assists = Math.max(0, teamScore - goals);
          }

          const yellowCards = rng.chance(0.14) ? 1 : 0;
          const redCard = false;

          const fastStats = {
            minutes: sim.extraTime ? 120 : 90,
            started: true,
            rating: clamp(6.6 + goals * 0.8 + assists * 0.45, 5.5, 9.8),
            goals,
            assists,
            xg: goals * 0.7,
            xa: assists * 0.6,
            keyPasses: assists + (rng.chance(0.45) ? 1 : 0),
            dribbles: player.position === 'GK' ? 0 : rng.int(1, 4),
            tackles: player.position === 'GK' ? 0 : rng.int(0, 3),
            saves: player.position === 'GK' ? rng.int(2, 6) : 0,
            yellowCards,
            redCard,
            fatigueCost: sim.extraTime ? 20 : 14,
            playedWithInjection: false,
          };
          const fastResult: MatchResult = {
            homeGoals: sim.homeScore,
            awayGoals: sim.awayScore,
            extraTime: sim.extraTime,
            penaltyShootout: sim.penaltyShootout,
            winnerTeamId: sim.winnerCountryCode,
            manOfTheMatch: goals >= 2,
            summaryLine: `${playerMatch.roundName} ${sim.homeScore}-${sim.awayScore}`,
            playerStats: fastStats,
            tacticalDebrief: composeTacticalDebrief({
              fixture: buildDebriefFixture(),
              homeGoals: sim.homeScore,
              awayGoals: sim.awayScore,
              playerStats: fastStats,
              player,
              manager: null,
              selectionStatus: 'starter',
              extraTime: sim.extraTime,
              penaltyShootout: sim.penaltyShootout,
              winnerTeamId: sim.winnerCountryCode,
              manOfTheMatch: goals >= 2,
            }),
          };

          if (yellowCards > 0 || redCard) {
            recordMatchDiscipline(
              player,
              compType,
              { yellowCards, redCard },
              `${tournament.name} ${playerMatch.roundName}`,
            );
          }

          settleInternationalPlayerMatch(tournament, playerMatch.id, fastResult, rng, playerCode);
        }
      }
    }

    advanceInternationalTournamentRound(tournament, playerCode, roundPlayerBoost, rng);
  }

  return tournament;
}
