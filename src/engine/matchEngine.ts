// Pure TypeScript Dual-Track Match Engine
// Fast Simulation + Key Match Live Text Commentary & Tactical Decisions
// Zero React/DOM dependencies — 100% deterministic via SeededRNG

import type {
  AutoPlayStyle,
  CareerMemoryTag,
  ClubData,
  KeyMomentChoice,
  KeyMomentPrompt,
  LiveMatchEvent,
  LiveMatchState,
  ManagerEntity,
  MatchFixture,
  MatchResult,
  MatchSelectionStatus,
  MomentOutcome,
  OpponentTacticalProfile,
  PlayerMatchStats,
  PlayerState,
  Position,
  TacticalInstructionChoice,
  TacticalStyle,
  TraitStage,
} from './types';
import {
  POSITION_META,
  SQUAD_STATUS_META,
  clamp,
  probabilityToQualitativeOdds,
} from './constants';
import { SeededRNG } from './prng';
import {
  awardTraitXp,
  checkPreMatchMedicalDilemma,
  getTraitStageMultiplier,
  normalizeTraitId,
  type TraitEvolutionResult,
} from './trainingAndMedical';
import { isSuspendedForCompetition } from './discipline';
import { recordCareerMemory, summarizeCareerMemories } from './careerMemories';
import { buildMatchContextClues, composeTacticalDebrief } from './tacticalClues';
import {
  buildCounterFeintChoice,
  classifyChoicePattern,
  evaluateMindGameModifier,
  updateTacticalMemoryAfterChoice,
} from './tacticalMindGames';

export { buildMatchContextClues, composeTacticalDebrief };
export type { TacticalClueParams, TacticalDebriefParams } from './tacticalClues';

// ============================================================================
// Types
// ============================================================================

export interface MatchTraitBonus {
  goalMod?: number;
  assistMod?: number;
  ratingMod?: number;
  cardRiskMod?: number;
  fatigueMod?: number;
  injuryMod?: number;
  bigMatchMod?: number;
}

export type MatchTraitBonusMap = Record<string, MatchTraitBonus>;

export interface PlayerSelectionDecision {
  status: 'starter' | 'sub' | 'unused' | 'not_selected' | 'injured_out' | 'suspended';
  selectionStatus: MatchSelectionStatus;
  expectedMinutes: number;
  startChance: number;
  reason: string;
}

export interface FirstLegScore {
  homeClubId: string;
  awayClubId: string;
  homeGoals: number;
  awayGoals: number;
}

export interface FastMatchParams {
  player: PlayerState;
  club: ClubData;
  opponent: ClubData;
  manager: ManagerEntity;
  fixture: MatchFixture;
  rng: SeededRNG;
  traitBonuses?: MatchTraitBonusMap;
  rolePreferredStyles?: TacticalStyle[];
  opponentManager?: ManagerEntity | null;
  opponentTacticalProfile?: OpponentTacticalProfile;
  playedWithInjection?: boolean;
  forcedMinutes?: number;
  forcedStarted?: boolean;
  forcedSelectionStatus?: MatchSelectionStatus;
  firstLegScore?: FirstLegScore | null;
}

export interface LiveMatchParams {
  player: PlayerState;
  club: ClubData;
  opponent: ClubData;
  manager: ManagerEntity;
  fixture: MatchFixture;
  rng: SeededRNG;
  traitBonuses?: MatchTraitBonusMap;
  rolePreferredStyles?: TacticalStyle[];
  opponentManager?: ManagerEntity | null;
  opponentTacticalProfile?: OpponentTacticalProfile;
  forceFinalPenalty?: boolean;
  firstLegScore?: FirstLegScore | null;
}

export interface TacticalCounterModifiers {
  xgMult: number;
  concedeMult: number;
  successProbDelta: number;
  fatigueMult: number;
  label: string;
  tradeoffNote: string;
}

export interface TacticalInstructionModifiers {
  attackMult: number;
  concedeMult: number;
  fatigueMult: number;
  label: string;
}

export interface KeyMomentResolution {
  success: boolean;
  choice: KeyMomentChoice;
  event: LiveMatchEvent;
  ratingDelta: number;
  trustDelta: number;
  moraleDelta: number;
  injuryRiskTriggered: boolean;
  traitEvolution: TraitEvolutionResult | null;
}

// ============================================================================
// Built-in Fallback Trait Modifiers (canonical TRAIT_CATALOG IDs only)
// ============================================================================

const BUILTIN_TRAIT_BONUSES: MatchTraitBonusMap = {
  ice_veins: { ratingMod: 0.14, bigMatchMod: 0.25 },
  clinical_finisher: { goalMod: 0.18, ratingMod: 0.08 },
  killer_pass: { assistMod: 0.22, ratingMod: 0.1 },
  curled_shot: { goalMod: 0.13, ratingMod: 0.06 },
  marathon_engine: { fatigueMod: -0.18, ratingMod: 0.07 },
  dribble_wizard: { assistMod: 0.12, goalMod: 0.08, ratingMod: 0.12 },
  iron_body: { injuryMod: -0.28, fatigueMod: -0.06 },
  aerial_dominance: { goalMod: 0.1, ratingMod: 0.1 },
  anticipation: { ratingMod: 0.12, cardRiskMod: -0.15 },
  leader_voice: { ratingMod: 0.08, bigMatchMod: 0.12 },
  first_time_pass: { assistMod: 0.14, ratingMod: 0.08, fatigueMod: -0.05 },
  speed_demon: { goalMod: 0.11, assistMod: 0.08, ratingMod: 0.06 },
  reflex_cat: { ratingMod: 0.16, bigMatchMod: 0.18 },
  penalty_specialist: { goalMod: 0.08, bigMatchMod: 0.1 },
  model_pro: { fatigueMod: -0.08, injuryMod: -0.1 },
  set_piece_delivery: { assistMod: 0.18, ratingMod: 0.06 },
  fierce_pressing: { ratingMod: 0.09, cardRiskMod: 0.45, fatigueMod: 0.1 },
  shoot_on_sight: { goalMod: 0.16, assistMod: -0.14, ratingMod: -0.04 },
  showboat: { ratingMod: 0.05, injuryMod: 0.22, cardRiskMod: 0.1 },
  hot_headed: { bigMatchMod: 0.1, cardRiskMod: 0.6 },
  high_risk_pass: { assistMod: 0.2, ratingMod: -0.05 },
  sweeper_gamble: { ratingMod: 0.1, cardRiskMod: 0.25 },
  all_out_sprint: { ratingMod: 0.12, fatigueMod: 0.24, injuryMod: 0.15 },
  lone_wolf: { goalMod: 0.2, assistMod: -0.2 },
  fragile_hamstring: { injuryMod: 0.35, fatigueMod: 0.08 },
  glass_body: { injuryMod: 0.5, fatigueMod: 0.12 },
  big_match_ghost: { bigMatchMod: -0.28, ratingMod: -0.05 },
  inconsistent: { ratingMod: -0.08 },
  training_slacker: { fatigueMod: 0.1 },
  weak_stamina: { fatigueMod: 0.25 },
  card_magnet: { cardRiskMod: 0.5 },
  homesick: { ratingMod: -0.05 },
};

function getPlayerTraitStage(player: PlayerState, canonicalTraitId: string): TraitStage | 0 {
  let best: TraitStage | 0 = 0;
  for (const t of player.traits) {
    if (normalizeTraitId(t.id) === canonicalTraitId && t.stage > best) {
      best = t.stage;
    }
  }
  return best;
}

function aggregateTraitBonuses(
  player: PlayerState,
  customMap?: MatchTraitBonusMap,
): Required<MatchTraitBonus> {
  const sum: Required<MatchTraitBonus> = {
    goalMod: 0,
    assistMod: 0,
    ratingMod: 0,
    cardRiskMod: 0,
    fatigueMod: 0,
    injuryMod: 0,
    bigMatchMod: 0,
  };
  for (const t of player.traits) {
    const canonical = normalizeTraitId(t.id);
    const def = customMap?.[canonical] ?? customMap?.[t.id] ?? BUILTIN_TRAIT_BONUSES[canonical];
    if (!def) continue;
    const mult = getTraitStageMultiplier(t.stage);
    sum.goalMod += (def.goalMod ?? 0) * mult;
    sum.assistMod += (def.assistMod ?? 0) * mult;
    sum.ratingMod += (def.ratingMod ?? 0) * mult;
    sum.cardRiskMod += (def.cardRiskMod ?? 0) * mult;
    sum.fatigueMod += (def.fatigueMod ?? 0) * mult;
    sum.injuryMod += (def.injuryMod ?? 0) * mult;
    sum.bigMatchMod += (def.bigMatchMod ?? 0) * mult;
  }
  return sum;
}

// ============================================================================
// Helpers: Math & Poisson
// ============================================================================

function samplePoisson(lambda: number, rng: SeededRNG): number {
  const safeLambda = clamp(lambda, 0.05, 6.5);
  const L = Math.exp(-safeLambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng.next();
  } while (p > L && k < 12);
  return Math.max(0, k - 1);
}

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function emptyStats(): PlayerMatchStats {
  return {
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
}

function getStyleCompatibility(a: TacticalStyle, b: TacticalStyle): number {
  if (a === b) return 90;
  if (a === 'balanced' || b === 'balanced') return 76;
  const pairKey = [a, b].sort().join('|');
  const table: Record<string, number> = {
    'counter_attack|gegenpress': 72,
    'gegenpress|wing_play': 74,
    'gegenpress|tiki_taka': 78,
    'counter_attack|wing_play': 73,
    'catenaccio|counter_attack': 80,
    'tiki_taka|wing_play': 70,
    'catenaccio|wing_play': 58,
    'catenaccio|gegenpress': 56,
    'catenaccio|tiki_taka': 50,
  };
  return table[pairKey] ?? 64;
}

function getPositionStyleSynergy(pos: Position, style: TacticalStyle): number {
  if (style === 'wing_play' && (pos === 'LW' || pos === 'RW' || pos === 'LM' || pos === 'RM' || pos === 'LB' || pos === 'RB')) {
    return 5;
  }
  if (style === 'tiki_taka' && (pos === 'CAM' || pos === 'CM' || pos === 'CDM')) {
    return 5;
  }
  if (style === 'catenaccio' && (pos === 'CB' || pos === 'CDM' || pos === 'GK')) {
    return 5;
  }
  if (style === 'counter_attack' && (pos === 'ST' || pos === 'LW' || pos === 'RW')) {
    return 4;
  }
  if (style === 'gegenpress' && (pos === 'CM' || pos === 'CDM' || pos === 'ST' || pos === 'LW' || pos === 'RW')) {
    return 4;
  }
  return 0;
}

function clubOverall(club: ClubData): number {
  return (club.attack + club.midfield + club.defense) / 3;
}

function getWeakFootFactor(player: PlayerState, usesWeakFoot: boolean): number {
  if (!usesWeakFoot) return 0;
  // 1-star weak foot hurts heavily, 5-star is nearly neutral
  const table: Record<number, number> = {
    1: -0.22,
    2: -0.14,
    3: -0.06,
    4: -0.01,
    5: 0.03,
  };
  return table[player.weakFoot] ?? -0.08;
}

function formatScoreSnapshot(homeScore: number, awayScore: number): string {
  return `${homeScore}-${awayScore}`;
}

function simpleDeterministicHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function isFirstLegFixture(
  fixture: Pick<MatchFixture, 'roundName' | 'tieLeg'>,
): boolean {
  if (fixture.tieLeg === 1) return true;
  return /首回合|Leg\s*1|First\s*Leg/i.test(fixture.roundName ?? '');
}

export function isSecondLegFixture(
  fixture: Pick<MatchFixture, 'roundName' | 'tieLeg'>,
): boolean {
  if (fixture.tieLeg === 2) return true;
  return /次回合|Leg\s*2|Second\s*Leg/i.test(fixture.roundName ?? '');
}

/**
 * Strictly returns true ONLY for an actual single-leg Final match.
 * Excludes QF, SF, 1/4, 1/2, two-legged ties, group/swiss/playoff rounds, and league matchdays (#64).
 */
export function isTrueSingleLegFinal(
  fixture: Pick<MatchFixture, 'roundName' | 'competitionType'>,
): boolean {
  const round = (fixture.roundName ?? '').trim();
  if (!round) return false;
  if (
    /四分之一|半决赛|1\/4|1\/2|\bQF\b|\bSF\b|Quarter|Semi|八强|四强|十六强|首回合|次回合|First\s*Leg|Second\s*Leg|Leg\s*1|Leg\s*2|小组|瑞士|附加赛|Playoff|第\d+轮|联赛阶段/i.test(
      round,
    )
  ) {
    return false;
  }
  return /决赛|Final/i.test(round);
}

/**
 * Computes two-legged aggregate goals mapped onto the current 2nd-leg fixture's
 * (homeClubId, awayClubId). Returns null if no valid 1st-leg score is available.
 */
export function computeAggregateScoreForFixture(
  fixture: Pick<MatchFixture, 'homeClubId' | 'awayClubId' | 'firstLegScore'>,
  currentHomeGoals: number,
  currentAwayGoals: number,
  firstLegOverride?: FirstLegScore | null,
): { aggHome: number; aggAway: number } | null {
  const leg1 = firstLegOverride ?? fixture.firstLegScore;
  if (!leg1) return null;
  if (leg1.homeClubId === fixture.homeClubId && leg1.awayClubId === fixture.awayClubId) {
    return {
      aggHome: currentHomeGoals + leg1.homeGoals,
      aggAway: currentAwayGoals + leg1.awayGoals,
    };
  }
  if (leg1.homeClubId === fixture.awayClubId && leg1.awayClubId === fixture.homeClubId) {
    return {
      aggHome: currentHomeGoals + leg1.awayGoals,
      aggAway: currentAwayGoals + leg1.homeGoals,
    };
  }
  return null;
}

export function isKnockoutFixture(
  fixture: Pick<MatchFixture, 'roundName' | 'competitionType' | 'matchContext' | 'tieLeg'>,
): boolean {
  // Two-legged first legs strictly NEVER allow extra time or penalties (#65)
  if (isFirstLegFixture(fixture)) {
    return false;
  }
  if (
    fixture.matchContext?.scope === 'international' ||
    fixture.competitionType === 'world_cup' ||
    fixture.competitionType === 'continental_cup' ||
    fixture.competitionType === 'domestic_cup'
  ) {
    return true;
  }
  if (
    fixture.competitionType === 'ucl' ||
    fixture.competitionType === 'uel' ||
    fixture.competitionType === 'uecl' ||
    fixture.competitionType === 'libertadores' ||
    fixture.competitionType === 'afc_cl'
  ) {
    return isTrueSingleLegFinal(fixture) || isSecondLegFixture(fixture);
  }
  return false;
}

export function allowsExtraTimeAtFullTime(
  fixture: Pick<
    MatchFixture,
    'roundName' | 'competitionType' | 'matchContext' | 'tieLeg' | 'homeClubId' | 'awayClubId' | 'firstLegScore'
  >,
  currentHomeGoals: number,
  currentAwayGoals: number,
  firstLegOverride?: FirstLegScore | null,
): boolean {
  if (isFirstLegFixture(fixture)) return false;
  if (!isKnockoutFixture(fixture)) return false;
  if (isSecondLegFixture(fixture)) {
    const agg = computeAggregateScoreForFixture(
      fixture,
      currentHomeGoals,
      currentAwayGoals,
      firstLegOverride,
    );
    // Only go to extra time on the 2nd leg when the two-legged AGGREGATE score is level (#66)
    return agg !== null && agg.aggHome === agg.aggAway;
  }
  return currentHomeGoals === currentAwayGoals;
}

function isMajorFinalFixture(fixture: MatchFixture): boolean {
  if (fixture.importance < 5) return false;
  return isTrueSingleLegFinal(fixture);
}

function getLastEventMinute(liveState: LiveMatchState): number {
  let maxMin = liveState.minute;
  for (const ev of liveState.events) {
    if (ev.minute > maxMin) maxMin = ev.minute;
  }
  return maxMin;
}

function recordLiveMemory(
  liveState: LiveMatchState,
  player: PlayerState | undefined,
  tag: CareerMemoryTag,
  minute: number,
  headline: string,
  importance?: 1 | 2 | 3 | 4 | 5,
): void {
  if (!liveState.memoryTagsTriggered) {
    liveState.memoryTagsTriggered = [];
  }
  if (!liveState.memoryTagsTriggered.some((m) => m.tag === tag && m.minute === minute)) {
    liveState.memoryTagsTriggered.push({ tag, minute, headline });
  }
  if (!player) return;
  const fixture = liveState.fixture;
  const resolvedImportance = (importance ??
    Math.min(5, Math.max(3, fixture.importance))) as 1 | 2 | 3 | 4 | 5;
  recordCareerMemory(player, {
    id: `mem_${fixture.id}_${tag}`,
    fixtureId: fixture.id,
    season: fixture.season,
    week: fixture.week,
    competitionId: fixture.competitionId ?? fixture.competitionType,
    competitionName: fixture.competitionName,
    opponentId: fixture.isHome ? fixture.awayClubId : fixture.homeClubId,
    opponentName: fixture.opponentName,
    minute,
    tag,
    scoreline: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    headline,
    importance: resolvedImportance,
    consequenceIds: [],
  });
}

// ============================================================================
// 0. Opponent Tactical Profiles, Counter Matrix & Instructions
// ============================================================================

export function inferOpponentTacticalProfile(
  opponentClub: ClubData,
  opponentManager?: ManagerEntity | null,
): OpponentTacticalProfile {
  if (opponentManager) {
    switch (opponentManager.tacticalStyle) {
      case 'gegenpress':
        return 'gegenpress';
      case 'catenaccio':
      case 'counter_attack':
        return 'catenaccio';
      case 'wing_play':
        return 'wing_play';
      case 'tiki_taka':
        return 'high_line';
      case 'balanced':
        break;
    }
  }

  const { attack, midfield, defense } = opponentClub;
  if (defense >= attack + 4 && defense >= midfield + 2) return 'catenaccio';
  if (attack >= defense + 6 && midfield >= 75) return 'high_line';
  if (midfield >= attack + 3 && midfield >= defense + 2) return 'gegenpress';
  if (attack >= midfield + 3 && attack >= defense + 2) return 'wing_play';
  return 'balanced';
}

export function computeTacticalCounterModifiers(
  opponentProfile: OpponentTacticalProfile,
  playerRole: string,
  playerStyle: TacticalStyle,
  choiceStyleTag?: string,
): TacticalCounterModifiers {
  const roleLower = (playerRole || '').toLowerCase();
  const tag = choiceStyleTag || '';

  const isCounterApproach =
    playerStyle === 'counter_attack' ||
    /反击|闪电|超跑|攻守转换|纵深|直塞|单刀/.test(tag) ||
    /poacher|advanced_forward|inside_forward|shadow_striker|speed/.test(roleLower);

  const isControlApproach =
    playerStyle === 'tiki_taka' ||
    /传控|稳控|大师|灵动|优雅|死球|组织/.test(tag) ||
    /playmaker|regista|mezzala|creator|trequartista/.test(roleLower);

  const isWingApproach =
    playerStyle === 'wing_play' ||
    /边|传中|团队|重炮|制空|精准/.test(tag) ||
    /winger|target_man|wingback|fullback|cross/.test(roleLower);

  const isPressApproach =
    playerStyle === 'gegenpress' ||
    /逼抢|激进|铁血|高位/.test(tag) ||
    /destroyer|ball_winner|pressing|box_to_box|b2b/.test(roleLower);

  const isCompactApproach =
    playerStyle === 'catenaccio' ||
    /稳健|冷静|老辣|领袖|延阻/.test(tag) ||
    /stopper|anchor|sweeper|center_back/.test(roleLower);

  switch (opponentProfile) {
    case 'gegenpress':
      if (playerStyle === 'counter_attack' || playerStyle === 'tiki_taka' || (!isCompactApproach && (isCounterApproach || isControlApproach))) {
        return {
          xgMult: 1.14,
          concedeMult: 0.94,
          successProbDelta: 0.08,
          fatigueMult: 1.12,
          label: '破逼抢见效',
          tradeoffNote: '一脚出球/直击身后打穿高位压迫，但对抗强度仍带来更高体能消耗',
        };
      }
      if (playerStyle === 'catenaccio' || isCompactApproach) {
        return {
          xgMult: 0.88,
          concedeMult: 1.32,
          successProbDelta: -0.07,
          fatigueMult: 1.18,
          label: '遭高位窒息压制',
          tradeoffNote: '过度收缩后场出球受困，失误丢球风险与消耗同时上升',
        };
      }
      return {
        xgMult: 1.03,
        concedeMult: 1.1,
        successProbDelta: -0.01,
        fatigueMult: 1.2,
        label: '对攻消耗战',
        tradeoffNote: '节奏拉满双方都有机会，但失球风险与体能负荷偏高',
      };

    case 'catenaccio':
      if (playerStyle === 'wing_play' || playerStyle === 'tiki_taka' || isWingApproach || isControlApproach) {
        return {
          xgMult: 1.15,
          concedeMult: 0.92,
          successProbDelta: 0.08,
          fatigueMult: 1.02,
          label: '拉开宽度破铁桶',
          tradeoffNote: '边中结合与耐心渗透有效撕开密集防守',
        };
      }
      if (playerStyle === 'counter_attack' || isCounterApproach) {
        return {
          xgMult: 0.8,
          concedeMult: 0.88,
          successProbDelta: -0.09,
          fatigueMult: 0.96,
          label: '无纵深反击哑火',
          tradeoffNote: '对手主动退守不留身后，快攻空间被严重压缩',
        };
      }
      return {
        xgMult: 0.91,
        concedeMult: 0.86,
        successProbDelta: -0.03,
        fatigueMult: 0.95,
        label: '铁血密防泥潭',
        tradeoffNote: '双方机会都偏少，难以轻松打穿禁区',
      };

    case 'high_line':
      if (playerStyle === 'counter_attack' || playerStyle === 'wing_play' || isCounterApproach || isWingApproach) {
        return {
          xgMult: 1.2,
          concedeMult: 1.04,
          successProbDelta: 0.1,
          fatigueMult: 1.06,
          label: '反越位直击身后',
          tradeoffNote: '高速纵深与边路前插疯狂惩罚对手激进造越位线，代价是回防距离更长',
        };
      }
      if (playerStyle === 'catenaccio' || isCompactApproach) {
        return {
          xgMult: 0.86,
          concedeMult: 1.16,
          successProbDelta: -0.06,
          fatigueMult: 1.08,
          label: '缺乏出球支点被围攻',
          tradeoffNote: '放弃身后牵制让对手防线放心压到中圈持续施压',
        };
      }
      return {
        xgMult: 1.06,
        concedeMult: 1.1,
        successProbDelta: 0.01,
        fatigueMult: 1.08,
        label: '开放对攻局',
        tradeoffNote: '攻防空间都很大，比分容易被拉开',
      };

    case 'wing_play':
      if (playerStyle === 'gegenpress' || playerStyle === 'catenaccio' || isPressApproach || isCompactApproach) {
        return {
          xgMult: 1.04,
          concedeMult: 0.84,
          successProbDelta: 0.07,
          fatigueMult: 1.08,
          label: '锁死边路传中线',
          tradeoffNote: '压迫边后卫与禁区协防有效切断空中补给，体能投入略有上升',
        };
      }
      if (playerStyle === 'tiki_taka' || isControlApproach) {
        return {
          xgMult: 0.98,
          concedeMult: 1.18,
          successProbDelta: -0.06,
          fatigueMult: 1.05,
          label: '边路肋部暴露',
          tradeoffNote: '中路堆叠过多被对手频繁拉边下底轰炸禁区',
        };
      }
      return {
        xgMult: 1.02,
        concedeMult: 1.06,
        successProbDelta: 0,
        fatigueMult: 1.04,
        label: '边路拉锯',
        tradeoffNote: '两侧攻防转换频繁，边路体能与保护是胜负手',
      };

    case 'balanced':
    default:
      return {
        xgMult: 1.0,
        concedeMult: 1.0,
        successProbDelta: 0,
        fatigueMult: 1.0,
        label: '常规均势对抗',
        tradeoffNote: '无明显阵型克制，更取决于临场执行与球星发挥',
      };
  }
}

export function getTacticalInstructionModifiers(
  instruction: TacticalInstructionChoice | null | undefined,
): TacticalInstructionModifiers {
  switch (instruction) {
    case 'obey_defend':
      return {
        attackMult: 0.72,
        concedeMult: 0.68,
        fatigueMult: 0.84,
        label: '严格回防稳守',
      };
    case 'hold_counter':
      return {
        attackMult: 1.12,
        concedeMult: 1.04,
        fatigueMult: 0.98,
        label: '保留反击站位',
      };
    case 'high_press':
      return {
        attackMult: 1.26,
        concedeMult: 1.22,
        fatigueMult: 1.28,
        label: '主动高压逼抢',
      };
    default:
      return {
        attackMult: 1.0,
        concedeMult: 1.0,
        fatigueMult: 1.0,
        label: '常规执行',
      };
  }
}

export function simulatePenaltyShootout(
  rng: SeededRNG,
): { homePen: number; awayPen: number } {
  let homePen = 0;
  let awayPen = 0;
  const baseConvert = 0.76;
  // Standard 5 rounds
  for (let i = 0; i < 5; i++) {
    if (rng.chance(baseConvert)) homePen += 1;
    if (rng.chance(baseConvert)) awayPen += 1;
  }
  // Sudden death until winner decided
  let suddenRounds = 0;
  while (homePen === awayPen && suddenRounds < 20) {
    suddenRounds += 1;
    const h = rng.chance(0.72);
    const a = rng.chance(0.72);
    if (h) homePen += 1;
    if (a) awayPen += 1;
  }
  if (homePen === awayPen) {
    if (rng.chance(0.5)) homePen += 1;
    else awayPen += 1;
  }
  return { homePen, awayPen };
}

// ============================================================================
// 1. Tactical Fit & Selection Decision
// ============================================================================

export function computeTacticalFit(
  playerRolePreferredStyles: TacticalStyle[],
  managerStyle: TacticalStyle,
  playerPosition?: Position,
): number {
  const styles = playerRolePreferredStyles.length > 0 ? playerRolePreferredStyles : ['balanced' as TacticalStyle];
  let best = 0;
  for (const s of styles) {
    const score = getStyleCompatibility(s, managerStyle);
    if (score > best) best = score;
  }
  const synergy = playerPosition ? getPositionStyleSynergy(playerPosition, managerStyle) : 0;
  return Math.round(clamp(best + synergy, 35, 98));
}

export function decidePlayerSelection(
  player: PlayerState,
  manager: ManagerEntity,
  club: ClubData,
  fixture: MatchFixture,
  rng: SeededRNG,
  tacticalFit?: number,
): PlayerSelectionDecision {
  // Discipline suspension strictly cannot be bypassed by form, status, or medical injection
  if (isSuspendedForCompetition(player, fixture.competitionType)) {
    return {
      status: 'suspended',
      selectionStatus: 'suspended',
      expectedMinutes: 0,
      startChance: 0,
      reason: '停赛：本项赛事纪律停赛无法出场',
    };
  }

  if (player.medical.activeInjury) {
    return {
      status: 'injured_out',
      selectionStatus: 'injured_out',
      expectedMinutes: 0,
      startChance: 0,
      reason: `伤缺：${player.medical.activeInjury.name}`,
    };
  }

  const fit = tacticalFit ?? computeTacticalFit(['balanced'], manager.tacticalStyle, player.position);
  const statusRatio = SQUAD_STATUS_META[player.contract.squadStatus].expectedStartRatio;
  const avgClub = clubOverall(club);
  const ovrGap = player.ovr - avgClub;
  const youthBoost = player.age <= 20 ? ((manager.youthTrust - 50) / 100) * 0.22 : 0;
  const fitBoost = ((fit - 70) / 100) * 0.24;
  const trustBoost = ((manager.trustInPlayer - 50) / 100) * 0.38;
  const ovrBoost = clamp(ovrGap / 28, -0.35, 0.35);
  const fatiguePenalty =
    player.medical.condition < 50
      ? -0.45
      : player.medical.condition < 65
        ? -0.2
        : 0;
  const rehabPenalty = player.medical.rehabObservationWeeks > 0 ? -0.32 : 0;
  const cupRotation =
    fixture.competitionType === 'domestic_cup' && fixture.importance <= 2 && player.contract.squadStatus === 'key_player'
      ? -0.22
      : fixture.competitionType === 'domestic_cup' && player.age <= 21
        ? 0.16
        : 0;

  const startChance = clamp(
    statusRatio + trustBoost + ovrBoost + fitBoost + youthBoost + fatiguePenalty + rehabPenalty + cupRotation,
    0.04,
    0.97,
  );

  const roll = rng.next();
  if (roll < startChance) {
    const minutes =
      player.position === 'GK'
        ? 90
        : player.medical.condition < 65
          ? rng.int(60, 74)
          : rng.chance(0.58)
            ? 90
            : rng.int(68, 88);
    return {
      status: 'starter',
      selectionStatus: 'starter',
      expectedMinutes: minutes,
      startChance: round2(startChance),
      reason: player.ovr >= avgClub + 3 ? '实力出众，锁定首发' : '获得主帅信任，进入首发十一人',
    };
  }

  const subChance = clamp(startChance + 0.36, 0.22, 0.88);
  if (roll < subChance && player.position !== 'GK') {
    const minutes = rng.int(12, 36);
    return {
      status: 'sub',
      selectionStatus: 'bench',
      expectedMinutes: minutes,
      startChance: round2(startChance),
      reason:
        player.medical.rehabObservationWeeks > 0
          ? '复出观察期控制时间，替补待命'
          : '进入替补名单，随时准备上场改变战局',
    };
  }

  if (player.position === 'GK' && rng.chance(0.06)) {
    return {
      status: 'sub',
      selectionStatus: 'bench',
      expectedMinutes: rng.int(10, 45),
      startChance: round2(startChance),
      reason: '主力门将意外不适，你临危受命替补登场',
    };
  }

  const benchSquadChance = clamp(startChance + 0.62, 0.45, 0.94);
  if (roll < benchSquadChance || player.medical.condition >= 55) {
    return {
      status: 'unused',
      selectionStatus: 'bench',
      expectedMinutes: 0,
      startChance: round2(startChance),
      reason: player.medical.condition < 55 ? '体能偏低，主帅安排替补待命轮休' : '留在替补席未获登场机会',
    };
  }

  return {
    status: 'not_selected',
    selectionStatus: 'not_selected',
    expectedMinutes: 0,
    startChance: round2(startChance),
    reason:
      player.medical.condition < 50
        ? '体能严重透支，未入选本场大名单'
        : '战术取舍与状态考量，未进入本场大名单',
  };
}

// ============================================================================
// 2. Fast Match Simulation (Regular Matches)
// ============================================================================

function computeSummaryLine(
  fixture: MatchFixture,
  homeGoals: number,
  awayGoals: number,
  stats: PlayerMatchStats,
  player: PlayerState,
  manOfTheMatch: boolean,
): string {
  const playerGoals = fixture.isHome ? homeGoals : awayGoals;
  const oppGoals = fixture.isHome ? awayGoals : homeGoals;
  const resultWord = playerGoals > oppGoals ? '取胜' : playerGoals === oppGoals ? '战平' : '落败';
  const scoreStr = `${homeGoals}-${awayGoals}`;

  if (stats.minutes <= 0) {
    return `球队 ${scoreStr} ${resultWord} ${fixture.opponentName}，你本场未获得出场机会。`;
  }

  const highlights: string[] = [];
  if (stats.goals >= 3) highlights.push(`上演帽子戏法(${stats.goals}球)`);
  else if (stats.goals === 2) highlights.push(`梅开二度`);
  else if (stats.goals === 1) highlights.push(`斩获1粒进球`);

  if (stats.assists >= 2) highlights.push(`送出${stats.assists}次助攻`);
  else if (stats.assists === 1) highlights.push(`贡献1次助攻`);

  if (player.position === 'GK') {
    if (oppGoals === 0) highlights.push(`完成零封(${stats.saves}次扑救)`);
    else highlights.push(`完成${stats.saves}次扑救`);
  } else if (highlights.length === 0 && stats.tackles >= 4) {
    highlights.push(`奉献${stats.tackles}次成功抢断`);
  } else if (highlights.length === 0 && stats.keyPasses >= 3) {
    highlights.push(`送出${stats.keyPasses}次关键传球`);
  }

  if (stats.redCard) highlights.push('染红离场');
  if (manOfTheMatch) highlights.push('荣膺全场最佳');

  const perfStr = highlights.length > 0 ? highlights.join('，') : `出场${stats.minutes}分钟，表现中规中矩`;
  return `vs ${fixture.opponentName}（${scoreStr} ${resultWord}）：${perfStr}，赛后评分 ${stats.rating.toFixed(1)}。`;
}

export function simulateFastMatch(params: FastMatchParams): MatchResult {
  const {
    player,
    club,
    opponent,
    manager,
    fixture,
    rng,
    traitBonuses,
    rolePreferredStyles,
    opponentManager,
    opponentTacticalProfile: explicitOppProfile,
    playedWithInjection = false,
    forcedMinutes,
    forcedStarted,
    forcedSelectionStatus,
  } = params;

  const isSuspended = isSuspendedForCompetition(player, fixture.competitionType);
  const fit = computeTacticalFit(
    rolePreferredStyles ?? ['balanced'],
    manager.tacticalStyle,
    player.position,
  );
  const oppProfile =
    explicitOppProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, opponentManager);
  const tacticalMods = computeTacticalCounterModifiers(
    oppProfile,
    player.roleId,
    manager.tacticalStyle,
  );
  const bonuses = aggregateTraitBonuses(player, traitBonuses);
  const isBigMatch = fixture.isKeyMatch || fixture.isDerby || fixture.importance >= 4;

  // Determine participation (suspension strictly cannot be bypassed via injection or forcedMinutes)
  let started: boolean;
  let minutes: number;
  let selectionStatus: MatchSelectionStatus;
  let effectiveInjection = playedWithInjection;
  if (isSuspended) {
    started = false;
    minutes = 0;
    selectionStatus = 'suspended';
    effectiveInjection = false;
  } else if (typeof forcedMinutes === 'number') {
    minutes = clamp(Math.round(forcedMinutes), 0, 90);
    started = forcedStarted ?? minutes >= 55;
    selectionStatus =
      forcedSelectionStatus ?? (minutes <= 0 ? 'bench' : started ? 'starter' : 'bench');
  } else if (playedWithInjection) {
    started = true;
    minutes = rng.int(65, 90);
    selectionStatus = 'starter';
  } else {
    const sel = decidePlayerSelection(player, manager, club, fixture, rng, fit);
    started = sel.status === 'starter';
    minutes = sel.expectedMinutes;
    selectionStatus = sel.selectionStatus;
  }

  // Team expected goals
  const playerInfluence =
    minutes > 0 ? ((player.ovr - clubOverall(club)) * 0.14 + (fit - 70) * 0.04) * (minutes / 90) : 0;
  const moraleShift = minutes > 0 ? (player.morale - 55) * 0.025 : 0;
  const homeBonus = fixture.isHome ? 3.2 : -2.6;
  const styleTempo =
    manager.tacticalStyle === 'gegenpress'
      ? 1.1
      : manager.tacticalStyle === 'catenaccio'
        ? 0.84
        : 1.0;

  const teamAttackPower = club.attack + club.midfield * 0.4 + playerInfluence + moraleShift + homeBonus;
  const oppDefPower = opponent.defense + opponent.midfield * 0.35;
  const oppAttackPower = opponent.attack + opponent.midfield * 0.4 - homeBonus * 0.7;
  const teamDefPower = club.defense + club.midfield * 0.35 + (player.position === 'GK' || player.position === 'CB' ? playerInfluence * 0.8 : 0);

  const playerTeamLambda = clamp(
    (1.38 * styleTempo + (teamAttackPower - oppDefPower) * 0.036) * tacticalMods.xgMult,
    0.32,
    3.9,
  );
  const oppTeamLambda = clamp(
    (1.22 * styleTempo + (oppAttackPower - teamDefPower) * 0.034) * tacticalMods.concedeMult,
    0.25,
    3.7,
  );

  let playerTeamGoals = clamp(samplePoisson(playerTeamLambda, rng), 0, 7);
  let oppTeamGoals = clamp(samplePoisson(oppTeamLambda, rng), 0, 7);

  // Knockout extra-time & shootout handling for fast simulation (#65, #66)
  const firstLeg = params.firstLegScore ?? fixture.firstLegScore ?? null;
  const homeGoals90 = fixture.isHome ? playerTeamGoals : oppTeamGoals;
  const awayGoals90 = fixture.isHome ? oppTeamGoals : playerTeamGoals;
  let extraTime = false;
  let penaltyShootout: { homePen: number; awayPen: number } | undefined;
  let winnerTeamId: string | undefined;
  const canExtraTime = allowsExtraTimeAtFullTime(fixture, homeGoals90, awayGoals90, firstLeg);
  if (canExtraTime) {
    extraTime = true;
    const etPlayerGoals = samplePoisson(playerTeamLambda * 0.33, rng);
    const etOppGoals = samplePoisson(oppTeamLambda * 0.33, rng);
    playerTeamGoals = clamp(playerTeamGoals + etPlayerGoals, 0, 9);
    oppTeamGoals = clamp(oppTeamGoals + etOppGoals, 0, 9);
    if (minutes > 0 && minutes >= 85) {
      minutes = Math.min(120, minutes + 30);
    }
  }

  const homeGoals = fixture.isHome ? playerTeamGoals : oppTeamGoals;
  const awayGoals = fixture.isHome ? oppTeamGoals : playerTeamGoals;

  if (isFirstLegFixture(fixture)) {
    // First leg strictly ends at 90' without extra time, shootout, or tie winner
    winnerTeamId = undefined;
  } else if (isSecondLegFixture(fixture)) {
    const agg = computeAggregateScoreForFixture(fixture, homeGoals, awayGoals, firstLeg);
    if (agg) {
      if (agg.aggHome === agg.aggAway) {
        penaltyShootout = simulatePenaltyShootout(rng);
        winnerTeamId =
          penaltyShootout.homePen > penaltyShootout.awayPen
            ? fixture.homeClubId
            : fixture.awayClubId;
      } else {
        winnerTeamId = agg.aggHome > agg.aggAway ? fixture.homeClubId : fixture.awayClubId;
      }
    }
  } else if (isKnockoutFixture(fixture)) {
    if (homeGoals === awayGoals) {
      penaltyShootout = simulatePenaltyShootout(rng);
      winnerTeamId =
        penaltyShootout.homePen > penaltyShootout.awayPen
          ? fixture.homeClubId
          : fixture.awayClubId;
    } else {
      winnerTeamId = homeGoals > awayGoals ? fixture.homeClubId : fixture.awayClubId;
    }
  }

  if (minutes <= 0) {
    const unusedStats = emptyStats();
    return {
      homeGoals,
      awayGoals,
      extraTime: extraTime || undefined,
      penaltyShootout,
      winnerTeamId,
      playerStats: unusedStats,
      manOfTheMatch: false,
      summaryLine: isSuspended
        ? `停赛缺席：vs ${fixture.opponentName}（${homeGoals}-${awayGoals}），你因纪律停赛无法登场。`
        : computeSummaryLine(fixture, homeGoals, awayGoals, unusedStats, player, false),
      tacticalDebrief: composeTacticalDebrief({
        fixture,
        homeGoals,
        awayGoals,
        playerStats: unusedStats,
        player,
        opponentName: fixture.opponentName,
        opponentTacticalProfile: oppProfile,
        manager,
        selectionStatus,
        extraTime: extraTime || undefined,
        penaltyShootout,
        winnerTeamId,
        manOfTheMatch: false,
      }),
    };
  }

  // Player stat generation tailored by position
  const pos = player.position;
  const group = POSITION_META[pos].group;
  const minRatio = clamp(minutes / 90, 0.12, 1.0);
  const condFactor = clamp(0.75 + (player.medical.condition / 100) * 0.32, 0.72, 1.08);
  const bigMatchBoost = isBigMatch
    ? (player.hidden.bigMatchTendency - 10) * 0.02 + bonuses.bigMatchMod
    : 0;
  const attr = player.attributes;

  // Base xG / xA profiles per 90
  const xgBaseByPos: Record<Position, number> = {
    ST: 0.48,
    LW: 0.3,
    RW: 0.3,
    CAM: 0.24,
    LM: 0.16,
    RM: 0.16,
    CM: 0.1,
    CDM: 0.04,
    LB: 0.04,
    RB: 0.04,
    CB: 0.05,
    GK: 0.0,
  };
  const xaBaseByPos: Record<Position, number> = {
    ST: 0.14,
    LW: 0.24,
    RW: 0.24,
    CAM: 0.3,
    LM: 0.21,
    RM: 0.21,
    CM: 0.18,
    CDM: 0.08,
    LB: 0.15,
    RB: 0.15,
    CB: 0.03,
    GK: 0.01,
  };

  const shootScale = clamp(attr.shooting / 72, 0.6, 1.45);
  const passScale = clamp(attr.passing / 72, 0.6, 1.45);
  const dribbleScale = clamp(attr.dribbling / 72, 0.6, 1.45);
  const defScale = clamp(attr.defending / 72, 0.6, 1.45);
  const teamAttackScale = clamp(playerTeamLambda / 1.4, 0.6, 1.5);

  const xg =
    pos === 'GK'
      ? 0
      : round2(
          clamp(
            xgBaseByPos[pos] * shootScale * teamAttackScale * minRatio * condFactor * (1 + bonuses.goalMod + bigMatchBoost) * rng.range(0.55, 1.55),
            0,
            2.4,
          ),
        );

  const xa =
    pos === 'GK'
      ? round2(rng.chance(0.05) ? rng.range(0.02, 0.08) : 0)
      : round2(
          clamp(
            xaBaseByPos[pos] * passScale * teamAttackScale * minRatio * condFactor * (1 + bonuses.assistMod + bigMatchBoost * 0.6) * rng.range(0.5, 1.6),
            0,
            1.8,
          ),
        );

  // Sample personal goals capped realistically by playerTeamGoals
  let goals = 0;
  if (pos !== 'GK' && playerTeamGoals > 0) {
    const goalShareProb = clamp((xg / Math.max(0.65, playerTeamLambda)) * 1.15, 0.01, 0.85);
    for (let i = 0; i < playerTeamGoals; i++) {
      if (rng.chance(goalShareProb)) goals += 1;
    }
    goals = Math.min(goals, playerTeamGoals);
  }

  // Sample assists capped by remaining team goals (you cannot assist your own goal)
  let assists = 0;
  const assistEligibleGoals = Math.max(0, playerTeamGoals - goals);
  if (assistEligibleGoals > 0) {
    const assistShareProb = clamp((xa / Math.max(0.7, playerTeamLambda)) * 1.05, 0.01, 0.72);
    for (let i = 0; i < assistEligibleGoals; i++) {
      if (rng.chance(assistShareProb)) assists += 1;
    }
    assists = Math.min(assists, assistEligibleGoals);
  }

  const keyPasses =
    pos === 'GK'
      ? rng.chance(0.18 * minRatio)
        ? 1
        : 0
      : Math.max(assists, samplePoisson((xa * 4.2 + (group === 'MID' ? 1.1 : 0.45)) * minRatio, rng));

  const dribbles =
    pos === 'GK'
      ? 0
      : samplePoisson(
          (pos === 'LW' || pos === 'RW' || pos === 'CAM'
            ? 2.8
            : pos === 'LM' || pos === 'RM' || pos === 'ST'
              ? 1.7
              : pos === 'CM' || pos === 'LB' || pos === 'RB'
                ? 1.15
                : 0.45) *
            dribbleScale *
            minRatio,
          rng,
        );

  const tackles =
    pos === 'GK'
      ? 0
      : samplePoisson(
          (pos === 'CB' || pos === 'CDM'
            ? 3.1
            : pos === 'LB' || pos === 'RB'
              ? 2.7
              : pos === 'CM'
                ? 1.9
                : pos === 'LM' || pos === 'RM'
                  ? 1.2
                  : 0.55) *
            defScale *
            minRatio,
          rng,
        );

  let saves = 0;
  if (pos === 'GK') {
    const expectedShotsOnTarget = oppTeamLambda * 2.85 + 0.6;
    const saveAbility = clamp((attr.pace * 0.45 + attr.dribbling * 0.55) / 72, 0.72, 1.32);
    saves = Math.max(0, samplePoisson(expectedShotsOnTarget * saveAbility * minRatio, rng) - Math.floor(oppTeamGoals * 0.35));
    saves = clamp(saves, 0, 12);
  }

  // Cards
  const baseYellow =
    pos === 'CDM' || pos === 'CB'
      ? 0.24
      : pos === 'LB' || pos === 'RB' || pos === 'CM'
        ? 0.17
        : pos === 'GK'
          ? 0.03
          : 0.11;
  const temperMult = clamp(1.38 - (player.mental.temperament / 100) * 0.72, 0.55, 1.45);
  const yellowProb = clamp(baseYellow * minRatio * temperMult * (1 + bonuses.cardRiskMod), 0.01, 0.55);
  let yellowCards = rng.chance(yellowProb) ? 1 : 0;
  let redCard = false;
  // Red card strictly shrinks playing time — NEVER increases a short sub appearance!
  if (yellowCards === 1 && rng.chance(0.035 * temperMult * (1 + bonuses.cardRiskMod * 0.8))) {
    redCard = true;
    yellowCards = 2;
    minutes = Math.min(minutes, Math.max(1, Math.round(minutes * rng.range(0.45, 0.85))));
  } else if (yellowCards === 0 && rng.chance(0.008 * temperMult * (1 + bonuses.cardRiskMod))) {
    redCard = true;
    minutes = Math.min(minutes, Math.max(1, Math.round(minutes * rng.range(0.45, 0.85))));
  }

  // Rating calculation (4.5 - 10.0)
  const consistencyStd = clamp(0.62 - (player.hidden.consistency / 20) * 0.28, 0.26, 0.6);
  let rating = 6.55 + rng.normal(0, consistencyStd);
  rating += (playerTeamGoals - oppTeamGoals) * 0.22;
  rating += goals * (group === 'DEF' ? 1.15 : 0.92);
  rating += assists * 0.62;
  rating += (keyPasses - 1.2) * 0.08;
  rating += (dribbles - 1.0) * 0.04;
  rating += group === 'DEF' || pos === 'CDM' ? (tackles - 1.8) * 0.14 : tackles * 0.03;
  if (pos === 'GK') {
    rating += oppTeamGoals === 0 ? 0.68 : -oppTeamGoals * 0.26;
    rating += saves * 0.18;
  } else if (group === 'DEF' && oppTeamGoals === 0) {
    rating += 0.42;
  }
  rating += bonuses.ratingMod + bigMatchBoost * 0.65;
  rating -= yellowCards * 0.22;
  if (redCard) rating -= 1.35;
  if (effectiveInjection) rating += rng.range(-0.15, 0.35);

  // Subtle floor/ceiling adjustment for short sub appearances
  if (minutes < 25 && goals === 0 && assists === 0 && !redCard) {
    rating = rating * 0.55 + 6.4 * 0.45;
  }

  rating = round1(clamp(rating, 4.5, 10.0));

  // Fatigue cost (scaled by tactical counter matrix and extra time)
  const styleFatigue = manager.tacticalStyle === 'gegenpress' ? 1.18 : manager.tacticalStyle === 'catenaccio' ? 0.92 : 1.0;
  const posFatigue = pos === 'GK' ? 0.42 : group === 'ATT' ? 1.02 : 1.08;
  const physMitigation = clamp(1.18 - (player.attributes.physical / 100) * 0.36, 0.78, 1.12);
  const maxFatigueCap = extraTime ? 36 : 28;
  const fatigueCost = round1(
    clamp(
      (minutes / 90) *
        18 *
        styleFatigue *
        tacticalMods.fatigueMult *
        posFatigue *
        physMitigation *
        (1 + bonuses.fatigueMod),
      2,
      maxFatigueCap,
    ),
  );

  const stats: PlayerMatchStats = {
    minutes,
    started,
    rating,
    goals,
    assists,
    xg,
    xa,
    keyPasses,
    dribbles,
    tackles,
    saves,
    yellowCards,
    redCard,
    fatigueCost,
    playedWithInjection: effectiveInjection,
  };

  const manOfTheMatch =
    !redCard &&
    rating >= 7.7 &&
    playerTeamGoals >= oppTeamGoals &&
    rng.chance(clamp((rating - 7.3) * 0.45, 0.12, 0.92));

  return {
    homeGoals,
    awayGoals,
    extraTime: extraTime || undefined,
    penaltyShootout,
    winnerTeamId,
    playerStats: stats,
    manOfTheMatch,
    summaryLine: computeSummaryLine(fixture, homeGoals, awayGoals, stats, player, manOfTheMatch),
    tacticalDebrief: composeTacticalDebrief({
      fixture,
      homeGoals,
      awayGoals,
      playerStats: stats,
      player,
      opponentName: fixture.opponentName,
      opponentTacticalProfile: oppProfile,
      manager,
      selectionStatus,
      extraTime: extraTime || undefined,
      penaltyShootout,
      winnerTeamId,
      manOfTheMatch,
    }),
  };
}

// ============================================================================
// 3. Key Match Live Commentary & Interactive Tactical Decisions
// ============================================================================

export function planDecisionMinutesForWindow(
  enteredAt: number | null,
  exitedAt: number | null,
  fixture: MatchFixture,
  rng: SeededRNG,
): number[] {
  if (enteredAt === null || exitedAt === null) return [];
  const safeStart = clamp(Math.round(enteredAt), 0, 90);
  const safeEnd = clamp(Math.round(exitedAt), 0, 90);
  const duration = safeEnd - safeStart;
  if (duration < 6) return [];

  const minAllowed = Math.max(1, Math.min(89, safeStart + 2));
  const maxAllowed = Math.max(minAllowed, Math.min(89, safeEnd - 1));
  if (maxAllowed < minAllowed) return [];

  const targetCount =
    duration >= 70
      ? fixture.importance >= 5 || fixture.isDerby
        ? 4
        : 3
      : duration >= 40
        ? 2
        : duration >= 15
          ? 2
          : 1;

  const usableSpan = maxAllowed - minAllowed + 1;
  const count = Math.min(targetCount, usableSpan);
  const step = usableSpan / count;
  const minutes: number[] = [];

  for (let i = 0; i < count; i++) {
    const winStart = Math.max(minAllowed, Math.floor(minAllowed + i * step));
    const winEnd = Math.min(maxAllowed, Math.max(winStart, Math.floor(minAllowed + (i + 1) * step - 1)));
    let picked = rng.int(winStart, winEnd);
    if (minutes.length > 0 && picked <= minutes[minutes.length - 1]) {
      picked = Math.min(maxAllowed, minutes[minutes.length - 1] + 1);
    }
    if (!minutes.includes(picked) && picked >= safeStart && picked <= safeEnd) {
      minutes.push(picked);
    }
  }

  return minutes.sort((a, b) => a - b);
}

function buildSignatureTraitChoices(
  player: PlayerState,
  group: 'ATT' | 'MID' | 'DEF' | 'GK',
  pos: Position,
  attr: PlayerState['attributes'],
  oppDefNorm: number,
  oppAttNorm: number,
  isTrailingOrTied: boolean,
  makeChoice: (
    c: Omit<KeyMomentChoice, 'oddsLabel' | 'internalSuccessProb'>,
    baseProb: number,
    usesWeakFoot?: boolean,
  ) => KeyMomentChoice,
): KeyMomentChoice[] {
  const candidates: { stage: 2 | 3; choice: KeyMomentChoice }[] = [];

  const stageOf = (id: string): 2 | 3 | null => {
    const st = getPlayerTraitStage(player, id);
    return st >= 2 ? (st === 3 ? 3 : 2) : null;
  };
  const badge = (st: 2 | 3) => (st === 3 ? '化境' : '招牌');
  const stageBonus = (st: 2 | 3) => (st === 3 ? 0.08 : 0.03);
  const rewardMult = (st: 2 | 3) => (st === 3 ? 1.2 : 1.0);

  if (pos === 'GK') {
    const sweeperStage = stageOf('sweeper_gamble');
    if (sweeperStage) {
      candidates.push({
        stage: sweeperStage,
        choice: makeChoice(
          {
            id: 'sig_sweeper_keeper',
            label: `【${badge(sweeperStage)}】预判出击化解单刀`,
            description: '清道夫门将专属：提前读懂直塞路线冲出禁区干净解围并顺势发起快攻。',
            styleTag: '清道夫专属',
            statHint: '激进出击特性加成 · 考验站位预判与出球脚法',
            riskWarning: '若判断失误会被对方轻巧挑射空门',
            signatureTraitId: 'sweeper_gamble',
            signatureTraitName: '激进出击',
            signatureTraitStage: sweeperStage,
            onSuccess: {
              save: true,
              keyPass: true,
              ratingDelta: round2(0.86 * rewardMult(sweeperStage)),
              trustDelta: sweeperStage === 3 ? 6 : 5,
              moraleDelta: sweeperStage === 3 ? 7 : 5,
              traitXpId: 'sweeper_gamble',
              commentary:
                sweeperStage === 3
                  ? '化境清道夫！你宛如后防中坚般精准出击断球并一脚制导长传打穿半场！'
                  : '招牌出击！你在禁区弧外抢先半秒拦截单刀，稳稳化解危机！',
            },
            onFailure: {
              concede: true,
              yellowCard: sweeperStage === 2,
              ratingDelta: -0.52,
              trustDelta: -2,
              moraleDelta: -4,
              commentary: '这次出击赌得过凶，对手提前一脚挑射将球送入空门！',
            },
          },
          0.56 + stageBonus(sweeperStage) + (attr.defending * 0.5 + attr.passing * 0.5 - 70) * 0.008 - oppAttNorm,
        ),
      });
    }

    const reflexStage = stageOf('reflex_cat');
    if (reflexStage) {
      candidates.push({
        stage: reflexStage,
        choice: makeChoice(
          {
            id: 'sig_shot_stopper',
            label: `【${badge(reflexStage)}】极限侧扑拒绝死角`,
            description: '猫科反应专属：在皮球擦柱入网前逆生理极限舒展单掌托出！',
            styleTag: '门神专属',
            statHint: '猫科反应特性加成 · 考验扑救鱼跃与反应速度',
            signatureTraitId: 'reflex_cat',
            signatureTraitName: '猫科反应',
            signatureTraitStage: reflexStage,
            onSuccess: {
              save: true,
              ratingDelta: round2(0.82 * rewardMult(reflexStage)),
              trustDelta: reflexStage === 3 ? 6 : 4,
              moraleDelta: reflexStage === 3 ? 7 : 5,
              traitXpId: 'reflex_cat',
              commentary:
                reflexStage === 3
                  ? '化境神扑！你违背地心引力飞身指尖托出绝对死角球，对方前锋抱头不敢置信！'
                  : '招牌侧扑！你电光火石间飞身将直挂死角的射门拒之门外！',
            },
            onFailure: {
              concede: true,
              ratingDelta: -0.32,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '指尖距离皮球只差几厘米，对手射门贴着内柱弹入网窝。',
            },
          },
          0.63 + stageBonus(reflexStage) + (attr.pace * 0.45 + attr.dribbling * 0.55 - 70) * 0.008 - oppAttNorm,
        ),
      });
    }
  } else {
    // 1. killer_pass
    const kpStage = stageOf('killer_pass');
    if (kpStage && (group === 'MID' || group === 'ATT' || pos === 'CDM' || pos === 'LB' || pos === 'RB')) {
      candidates.push({
        stage: kpStage,
        choice: makeChoice(
          {
            id: 'sig_killer_pass',
            label: `【${badge(kpStage)}】外脚背贴地穿透直塞`,
            description: '手术刀直塞专属：用外脚背画出诡异贴地弧线，精准从两名中卫肋部缝隙切过！',
            styleTag: '直塞大师',
            statHint: '手术刀直塞特性加成 · 考验组织传球与比赛视野',
            signatureTraitId: 'killer_pass',
            signatureTraitName: '手术刀直塞',
            signatureTraitStage: kpStage,
            onSuccess: {
              assist: true,
              keyPass: true,
              ratingDelta: round2(0.96 * rewardMult(kpStage)),
              trustDelta: kpStage === 3 ? 7 : 5,
              moraleDelta: kpStage === 3 ? 8 : 6,
              traitXpId: 'killer_pass',
              commentary:
                kpStage === 3
                  ? '化境级外脚背穿透直塞！防线像纸一样被瞬间撕成两半，队友轻松推射破门！'
                  : '招牌外脚背贴地直塞！皮球紧贴草皮绕开三名防守队员，精准送到队友脚下得分！',
            },
            onFailure: {
              ratingDelta: -0.22,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '这记极具想象力的外脚背直塞被中卫伸脚勉强蹭出底线。',
            },
          },
          0.56 + stageBonus(kpStage) + (attr.passing - 70) * 0.009 - oppDefNorm,
        ),
      });
    }

    // 2. clinical_finisher
    const cfStage = stageOf('clinical_finisher');
    if (cfStage && (group === 'ATT' || pos === 'CAM')) {
      candidates.push({
        stage: cfStage,
        choice: makeChoice(
          {
            id: 'sig_clinical_chip',
            label: `【${badge(cfStage)}】观察门将重心提前挑射`,
            description: '冷血杀手专属：在门将下沉重心的瞬间轻巧搓出一脚绝美挑射。',
            styleTag: '杀手专属',
            statHint: '冷血杀手特性加成 · 考验射门终结与冷静心态',
            signatureTraitId: 'clinical_finisher',
            signatureTraitName: '冷血杀手',
            signatureTraitStage: cfStage,
            onSuccess: {
              goal: true,
              ratingDelta: round2(1.08 * rewardMult(cfStage)),
              trustDelta: cfStage === 3 ? 8 : 6,
              moraleDelta: cfStage === 3 ? 10 : 8,
              traitXpId: 'clinical_finisher',
              commentary:
                cfStage === 3
                  ? '化境挑射！你连抬头都没多看一眼，轻飘飘一脚过顶彩虹直坠网窝，全场鸦雀无声后轰然炸裂！'
                  : '招牌轻挑！你准确读懂门将重心提前下沉，皮球越过十指关优雅落网！',
            },
            onFailure: {
              ratingDelta: -0.3,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: '挑射力量稍轻，门将回撤单手跃起将球摘下。',
            },
          },
          0.58 + stageBonus(cfStage) + (attr.shooting * 0.65 + player.mental.composure * 0.35 - 70) * 0.0085 - oppDefNorm,
        ),
      });
    }

    // 3. set_piece_delivery (dead ball / knuckleball free-kick)
    const spStage = stageOf('set_piece_delivery');
    if (spStage && (group === 'ATT' || group === 'MID' || pos === 'LB' || pos === 'RB')) {
      candidates.push({
        stage: spStage,
        choice: makeChoice(
          {
            id: 'sig_knuckle_freekick',
            label: `【${badge(spStage)}】弧线电梯球直挂死角`,
            description: '精准脚法专属：抓准禁区外死球/弧顶机会，轰出急速下坠的招牌弧线电梯球！',
            styleTag: '死球大师',
            statHint: '精准传中/定位球特性加成 · 考验传球脚法与射门控制',
            signatureTraitId: 'set_piece_delivery',
            signatureTraitName: '精准传中',
            signatureTraitStage: spStage,
            onSuccess: {
              goal: true,
              ratingDelta: round2(1.06 * rewardMult(spStage)),
              trustDelta: spStage === 3 ? 7 : 6,
              moraleDelta: spStage === 3 ? 10 : 8,
              traitXpId: 'set_piece_delivery',
              commentary:
                spStage === 3
                  ? '化境电梯球！皮球越过人墙后如断线风筝骤然下坠砸入绝对死角，门将原地目送！'
                  : '招牌弧线电梯球！极佳的转速绕过人墙飞向球门上角破网！',
            },
            onFailure: {
              ratingDelta: -0.25,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '皮球急速下坠击中横梁外侧弹出，全场响起阵阵惊呼！',
            },
          },
          0.51 + stageBonus(spStage) + (attr.passing * 0.45 + attr.shooting * 0.55 - 70) * 0.0085 - oppDefNorm,
        ),
      });
    }

    // 4. ice_veins (big-game clutch)
    const ivStage = stageOf('ice_veins');
    if (ivStage && (isTrailingOrTied || ivStage === 3)) {
      candidates.push({
        stage: ivStage,
        choice: makeChoice(
          {
            id: 'sig_clutch_takeover',
            label: `【${badge(ivStage)}】逆境接管比赛稳心抽射`,
            description: '大心脏专属：无视震耳欲聋的看台压力，用最冷静的呼吸强行接管比赛！',
            styleTag: '大场面王者',
            statHint: '大心脏特性加成 · 考验冷静与大场面属性',
            signatureTraitId: 'ice_veins',
            signatureTraitName: '大心脏',
            signatureTraitStage: ivStage,
            onSuccess: {
              goal: group !== 'DEF',
              tackle: group === 'DEF',
              ratingDelta: round2(1.1 * rewardMult(ivStage)),
              trustDelta: ivStage === 3 ? 8 : 6,
              moraleDelta: ivStage === 3 ? 10 : 8,
              traitXpId: 'ice_veins',
              commentary:
                ivStage === 3
                  ? '化境大心脏！决战时刻只有你像冰山一样冷静，一击必杀接管整座球场！'
                  : '招牌冷静终结！高压之下你的心跳稳如止水，果断出手扭转局势！',
            },
            onFailure: {
              ratingDelta: -0.28,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '你顶住了压力完成高质量出手，可惜被对手门将拼命封堵。',
            },
          },
          0.57 + stageBonus(ivStage) + (player.mental.composure * 0.6 + player.hidden.bigMatchTendency * 3.0 - 70) * 0.0075 - oppDefNorm * 0.6,
        ),
      });
    }

    // 5. fierce_pressing (double-edged: card/load risk!)
    const fpStage = stageOf('fierce_pressing');
    if (fpStage) {
      candidates.push({
        stage: fpStage,
        choice: makeChoice(
          {
            id: 'sig_relentless_press',
            label: `【${badge(fpStage)}】高位疯狂反抢夺球快攻`,
            description: '凶狠逼抢专属：不惜体能与犯规风险疯狂围抢对手持球人，就地打反击！',
            styleTag: '铁血逼抢',
            statHint: '凶狠逼抢特性加成 · 双刃剑：吃牌与负荷风险上升',
            riskWarning: '失手容易吃到黄牌并加重比赛疲劳与伤病暴露',
            signatureTraitId: 'fierce_pressing',
            signatureTraitName: '凶狠逼抢',
            signatureTraitStage: fpStage,
            onSuccess: {
              tackle: true,
              assist: group === 'MID' || group === 'ATT',
              keyPass: true,
              ratingDelta: round2(0.9 * rewardMult(fpStage)),
              trustDelta: fpStage === 3 ? 7 : 5,
              moraleDelta: fpStage === 3 ? 8 : 6,
              traitXpId: 'fierce_pressing',
              commentary:
                fpStage === 3
                  ? '化境压迫！对手出球瞬间被你如同猎豹般生抢断下，瞬间策动致命反击破门！'
                  : '招牌高位反抢！你用窒息逼抢硬生生抢下球权发动快攻！',
            },
            onFailure: {
              yellowCard: true,
              injuryRisk: true,
              ratingDelta: -0.48,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: '逼抢动作过猛撞翻对手吃到黄牌，高强度冲刺也让肌肉隐隐发紧！',
            },
          },
          0.55 + stageBonus(fpStage) + (attr.defending * 0.45 + attr.physical * 0.55 - 70) * 0.0085 - oppAttNorm * 0.5,
        ),
      });
    }

    // 6. speed_demon
    const sdStage = stageOf('speed_demon');
    if (sdStage && (group === 'ATT' || pos === 'LM' || pos === 'RM' || pos === 'LB' || pos === 'RB')) {
      candidates.push({
        stage: sdStage,
        choice: makeChoice(
          {
            id: 'sig_speed_overtake',
            label: `【${badge(sdStage)}】外线生吃强行超车`,
            description: '超跑加速专属：一脚把球捅向前方空当，凭绝对爆发力绕外线强行超车！',
            styleTag: '闪电爆点',
            statHint: '超跑加速特性加成 · 考验速度爆发与盘带推进',
            signatureTraitId: 'speed_demon',
            signatureTraitName: '超跑加速',
            signatureTraitStage: sdStage,
            onSuccess: {
              goal: group === 'ATT',
              assist: group !== 'ATT',
              keyPass: true,
              ratingDelta: round2(0.95 * rewardMult(sdStage)),
              trustDelta: sdStage === 3 ? 7 : 5,
              moraleDelta: sdStage === 3 ? 8 : 6,
              traitXpId: 'speed_demon',
              commentary:
                sdStage === 3
                  ? '化境生吃！你在边线划出一道残影，直接超车后卫两个身位杀入禁区制造杀机！'
                  : '招牌超车！第一步爆发彻底甩开对手防线，强势内切制造破门良机！',
            },
            onFailure: {
              injuryRisk: true,
              ratingDelta: -0.34,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '高速变向时对手提前卡住身位，皮球被抢先捅出边线。',
            },
          },
          0.56 + stageBonus(sdStage) + (attr.pace * 0.7 + attr.dribbling * 0.3 - 70) * 0.0085 - oppDefNorm,
        ),
      });
    }

    // 7. marathon_engine (B2B late-arriving rocket)
    const b2bStage = stageOf('marathon_engine');
    if (b2bStage && (group === 'MID' || pos === 'CDM' || pos === 'LB' || pos === 'RB')) {
      candidates.push({
        stage: b2bStage,
        choice: makeChoice(
          {
            id: 'sig_b2b_rocket',
            label: `【${badge(b2bStage)}】后插上远射重炮轰门`,
            description: '跑不死的肺专属：凭恐怖续航从本方半场一路狂奔后排插上迎球爆射！',
            styleTag: '全能B2B',
            statHint: '跑不死的肺特性加成 · 考验体能覆盖与远射爆发',
            signatureTraitId: 'marathon_engine',
            signatureTraitName: '跑不死的肺',
            signatureTraitStage: b2bStage,
            onSuccess: {
              goal: true,
              ratingDelta: round2(1.04 * rewardMult(b2bStage)),
              trustDelta: b2bStage === 3 ? 7 : 5,
              moraleDelta: b2bStage === 3 ? 9 : 7,
              traitXpId: 'marathon_engine',
              commentary:
                b2bStage === 3
                  ? '化境B2B！全场狂奔后你依然抢先插上弧顶迎球怒射，世界波洞穿网窝！'
                  : '招牌后插上重炮！对手完全没跟住你的无球冲击，爆射直接撕开球门！',
            },
            onFailure: {
              ratingDelta: -0.28,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: '这脚发力十足的远射势大力沉，可惜稍稍擦着横梁上方飞出。',
            },
          },
          0.5 + stageBonus(b2bStage) + (attr.physical * 0.45 + attr.shooting * 0.55 - 70) * 0.0085 - oppDefNorm,
        ),
      });
    }
  }

  // Prioritize Stage 3 over Stage 2, cap at 2 extra signature choices per prompt
  candidates.sort((a, b) => b.stage - a.stage);
  return candidates.slice(0, 2).map((c) => c.choice);
}

function buildKeyMomentPrompt(
  minute: number,
  liveState: LiveMatchState,
  params: LiveMatchParams,
): KeyMomentPrompt {
  const { player, opponent, fixture, rng, traitBonuses } = params;
  const pos = player.position;
  const group = POSITION_META[pos].group;
  const attr = player.attributes;
  const bonuses = aggregateTraitBonuses(player, traitBonuses);
  const playerGoalsNow = fixture.isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoalsNow = fixture.isHome ? liveState.awayScore : liveState.homeScore;
  const latePressure = minute >= 75 && playerGoalsNow <= oppGoalsNow ? -0.03 : 0;
  const condMod = (player.medical.condition - 72) * 0.0028;
  const moraleMod = (player.morale - 60) * 0.0022;
  const composureMod = (player.mental.composure - 60) * 0.0025;
  const bigMatchMod =
    (fixture.isKeyMatch || fixture.isDerby ? (player.hidden.bigMatchTendency - 10) * 0.012 : 0) +
    bonuses.bigMatchMod * 0.5;
  const oppDefNorm = (opponent.defense - 72) * 0.0065;
  const oppAttNorm = (opponent.attack - 72) * 0.0065;
  const prefFootLabel = player.preferredFoot === 'right' ? '右脚' : '左脚';
  const weakFootLabel = player.preferredFoot === 'right' ? '左脚' : '右脚';

  const oppProfile =
    liveState.opponentTacticalProfile ??
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);

  const makeChoice = (
    c: Omit<KeyMomentChoice, 'oddsLabel' | 'internalSuccessProb'>,
    baseProb: number,
    usesWeakFoot = false,
  ): KeyMomentChoice => {
    const counterMods = computeTacticalCounterModifiers(
      oppProfile,
      player.roleId,
      params.manager.tacticalStyle,
      c.styleTag,
    );
    const pattern = classifyChoicePattern(c.id, c.styleTag, group);
    const mg = evaluateMindGameModifier(
      liveState.tacticalMemory,
      pattern,
      minute,
      Boolean(c.isCounterFeint),
    );
    const p = clamp(
      baseProb +
        latePressure +
        condMod +
        moraleMod +
        composureMod +
        bigMatchMod +
        counterMods.successProbDelta +
        mg.probDelta +
        getWeakFootFactor(player, usesWeakFoot),
      0.16,
      0.9,
    );
    return {
      ...c,
      internalSuccessProb: round2(p),
      oddsLabel: probabilityToQualitativeOdds(p),
      ...(mg.mindGameTag
        ? { mindGameTag: mg.mindGameTag, mindGameTone: mg.mindGameTone }
        : {}),
      ...(c.isCounterFeint ? { isCounterFeint: true } : {}),
    };
  };

  const contextClues = buildMatchContextClues({
    player,
    fixture,
    liveState,
    opponentTacticalProfile: oppProfile,
    manager: params.manager,
    opponentName: opponent.shortName,
    promptKind: 'moment',
  });

  const signatureChoices = buildSignatureTraitChoices(
    player,
    group,
    pos,
    attr,
    oppDefNorm,
    oppAttNorm,
    playerGoalsNow <= oppGoalsNow,
    makeChoice,
  );

  const counterFeintChoice = buildCounterFeintChoice({
    memory: liveState.tacticalMemory,
    posGroup: group,
    position: pos,
    attr,
    player,
    oppDefNorm,
    oppAttNorm,
    makeChoice,
  });
  const counterFeintChoices = counterFeintChoice ? [counterFeintChoice] : [];

  if (pos === 'GK') {
    const scenarios = [
      {
        title: '单刀封堵生死一刻',
        situation: `${opponent.shortName}前锋反越位杀入禁区形成单刀，看台瞬间屏住呼吸！`,
      },
      {
        title: '近距离折射救险',
        situation: `对手禁区弧顶重炮折射变线飞向球门，留给你的反应时间不足半秒！`,
      },
      {
        title: '角球混战出击',
        situation: `对方高球精准砸向小禁区核心区，三名高大中卫正朝你挤压过来。`,
      },
    ];
    const picked = pickUniqueScenario(scenarios, liveState, rng);
    return {
      id: `km_${fixture.id}_${minute}`,
      minute,
      title: picked.title,
      situation: picked.situation,
      contextClues,
      choices: [
        ...signatureChoices,
        ...counterFeintChoices,
        makeChoice(
          {
            id: 'rush_out',
            label: '果断出击张开双臂',
            description: '用极限封堵压缩对手射门角度，以勇气抢占先机。',
            styleTag: '激进出击',
            statHint: '考验扑救鱼跃与反应速度',
            riskWarning: '若被对手轻巧挑射过顶将直接失球',
            onSuccess: {
              save: true,
              ratingDelta: 0.75,
              trustDelta: 4,
              moraleDelta: 5,
              traitXpId: 'reflex_cat',
              commentary: `神级出击！你死死封住角度将必进球挡出底线，全场球迷高呼你的名字！`,
            },
            onFailure: {
              concede: true,
              ratingDelta: -0.55,
              trustDelta: -2,
              moraleDelta: -4,
              commentary: `你扑出太深，对手冷静推射空门得手，比分被改写！`,
            },
          },
          0.5 + (attr.pace * 0.5 + attr.dribbling * 0.5 - 70) * 0.008 - oppAttNorm,
        ),
        makeChoice(
          {
            id: 'hold_line',
            label: '死守门线预判扑救',
            description: '稳住重心等待对手出脚瞬间，凭顶级反应侧扑化解。',
            styleTag: '沉着稳健',
            statHint: '考验站位预判与手型控球',
            onSuccess: {
              save: true,
              ratingDelta: 0.55,
              trustDelta: 3,
              moraleDelta: 3,
              traitXpId: 'reflex_cat',
              commentary: `稳如磐石！你精准判断来球方向，单掌将球托出横梁！`,
            },
            onFailure: {
              concede: true,
              ratingDelta: -0.35,
              trustDelta: -1,
              moraleDelta: -3,
              commentary: `射门过于刁钻擦着立柱钻入死角，你飞身扑救仍鞭长莫及。`,
            },
          },
          0.62 + (attr.defending * 0.55 + attr.shooting * 0.45 - 70) * 0.007 - oppAttNorm,
        ),
        makeChoice(
          {
            id: 'command_box',
            label: '高声指挥防线造干扰',
            description: '果断呼叫中卫卡死内线并准备第一时间抱球发动反击。',
            styleTag: '领袖统御',
            statHint: '考验高空控制与领袖气质',
            onSuccess: {
              save: true,
              keyPass: true,
              ratingDelta: 0.65,
              trustDelta: 4,
              moraleDelta: 4,
              traitXpId: 'leader_voice',
              commentary: `在你的怒吼指挥下对手匆忙起脚偏出，你随即快发长传制造反击威胁！`,
            },
            onFailure: {
              concede: true,
              ratingDelta: -0.45,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: `禁区内沟通瞬间出现漏人，对手轻松抢点破门！`,
            },
          },
          0.56 + (attr.physical * 0.5 + player.mental.leadership * 0.5 - 70) * 0.007 - oppAttNorm,
        ),
      ],
    };
  }

  if (group === 'DEF' || pos === 'CDM') {
    const scenarios = [
      {
        title: '防线最后一道铁闸',
        situation: `${opponent.shortName}发动闪电反击，对方爆点边锋全速带球直扑你的防区！`,
      },
      {
        title: '禁区边缘一对一',
        situation: `对手核心在禁区线前连续踩单车试图晃开射门空间，身后再无协防队友！`,
      },
      {
        title: '高空球肉搏争顶',
        situation: `对方边路起脚传中砸向后点，对面中锋正发力卡位准备头球攻门！`,
      },
    ];
    const picked = pickUniqueScenario(scenarios, liveState, rng);
    return {
      id: `km_${fixture.id}_${minute}`,
      minute,
      title: picked.title,
      situation: picked.situation,
      contextClues,
      choices: [
        ...signatureChoices,
        ...counterFeintChoices,
        makeChoice(
          {
            id: 'sliding_tackle',
            label: '极限飞身铲断',
            description: '精准卡准触球时机倒地放铲，直接终结对方进攻。',
            styleTag: '铁血硬汉',
            statHint: '考验防守选位与身体爆发',
            riskWarning: '失手可能送出危险定位球甚至染黄',
            onSuccess: {
              tackle: true,
              ratingDelta: 0.68,
              trustDelta: 4,
              moraleDelta: 5,
              traitXpId: 'fierce_pressing',
              commentary: `干净利落的滑铲！连球带势化解危机，死忠看台爆发震天欢呼！`,
            },
            onFailure: {
              yellowCard: true,
              concede: rng.chance(0.28),
              ratingDelta: -0.58,
              trustDelta: -3,
              moraleDelta: -4,
              commentary: `铲球慢了半拍放倒对手，裁判毫不犹豫掏出黄牌警告！`,
            },
          },
          0.5 + (attr.defending * 0.65 + attr.pace * 0.35 - 70) * 0.0085 - oppAttNorm,
        ),
        makeChoice(
          {
            id: 'jockey_contain',
            label: '稳健延阻卡位',
            description: '不轻易下脚，降重心把对手逼向边路弱侧等待队友回防。',
            styleTag: '冷静老道',
            statHint: '考验防守选位与冷静心态',
            onSuccess: {
              tackle: true,
              ratingDelta: 0.45,
              trustDelta: 3,
              moraleDelta: 2,
              traitXpId: 'anticipation',
              commentary: `教科书般的延迟防守！对手被你逼入死角无奈回传，危机轻松化解。`,
            },
            onFailure: {
              concede: rng.chance(0.35),
              ratingDelta: -0.35,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: `对手强行变向挤出半个身位起脚劲射，防线惊出一身冷汗！`,
            },
          },
          0.69 + (attr.defending * 0.6 + player.mental.composure * 0.4 - 70) * 0.006 - oppAttNorm,
        ),
        makeChoice(
          {
            id: 'long_switch_counter',
            label: '强抢后直塞发动反击',
            description: '提前预判断球并立刻用一脚长传刺穿对手空虚身后。',
            styleTag: '攻守转换',
            statHint: '考验组织传球与防守预判',
            onSuccess: {
              tackle: true,
              assist: rng.chance(0.45),
              keyPass: true,
              ratingDelta: 0.78,
              trustDelta: 5,
              moraleDelta: 6,
              traitXpId: 'killer_pass',
              commentary: `精彩绝伦的预判抢断！你不停球一脚 40 米斜长传瞬间打穿整条防线！`,
            },
            onFailure: {
              concede: rng.chance(0.3),
              ratingDelta: -0.45,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: `出球瞬间被对手反抢断下，本方禁区门户大开！`,
            },
          },
          0.46 + (attr.passing * 0.55 + attr.defending * 0.45 - 70) * 0.0085 - oppAttNorm,
        ),
        makeChoice(
          {
            id: 'tactical_foul',
            label: '果断战术犯规断节奏',
            description: '在中圈前果断拉拽打断反击，避免球队陷入少防多险境。',
            styleTag: '老辣务实',
            statHint: '几乎必然吃牌风险，但极大降低丢球概率',
            onSuccess: {
              tackle: true,
              ratingDelta: 0.12,
              trustDelta: 2,
              moraleDelta: 0,
              commentary: `你干净地在中场战术犯规扼杀了这次致命反击，主帅在场边点头致意。`,
            },
            onFailure: {
              yellowCard: true,
              ratingDelta: -0.35,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: `战术犯规动作略大吃到黄牌，好在防线及时落位完成布防。`,
            },
          },
          0.74 + (player.mental.composure - 65) * 0.004,
        ),
      ],
    };
  }

  if (group === 'MID') {
    const scenarios = [
      {
        title: '肋部黄金一秒钟',
        situation: `你接球转身抬头，${opponent.shortName}后腰防线瞬间露出一道细微缝隙！`,
      },
      {
        title: '弧顶绝佳远射机会',
        situation: `队友倒三角回敲到你脚下，禁区前沿两米内无人贴身紧逼！`,
      },
      {
        title: '逆境中场控局',
        situation: `对手两人合围逼抢而来，球队需要有人稳住节奏或送出致命一击。`,
      },
    ];
    const picked = pickUniqueScenario(scenarios, liveState, rng);
    return {
      id: `km_${fixture.id}_${minute}`,
      minute,
      title: picked.title,
      situation: picked.situation,
      contextClues,
      choices: [
        ...signatureChoices,
        ...counterFeintChoices,
        makeChoice(
          {
            id: 'killer_through',
            label: `送出${prefFootLabel}手术刀直塞`,
            description: '瞄准对方中卫与边卫之间的空当，一脚穿透防线喂饼前锋。',
            styleTag: '大师视野',
            statHint: '考验组织传球与比赛阅读',
            onSuccess: {
              assist: true,
              keyPass: true,
              ratingDelta: 0.85,
              trustDelta: 5,
              moraleDelta: 6,
              traitXpId: 'killer_pass',
              commentary: `窒息级的传球！皮球宛如精确制导绕过三名后卫，队友顺势推射破门！`,
            },
            onFailure: {
              ratingDelta: -0.25,
              trustDelta: -1,
              moraleDelta: -2,
              commentary: `直塞力量稍大了一点，被对方门将抢先出击没收。`,
            },
          },
          0.49 + (attr.passing - 70) * 0.009 + bonuses.assistMod * 0.5 - oppDefNorm,
        ),
        makeChoice(
          {
            id: 'edge_shot',
            label: `用${weakFootLabel}迎球贴地斩`,
            description: '抢在后卫封堵前突然起脚冷射，直取球门左下死角。',
            styleTag: '冷箭穿心',
            statHint: '考验射门终结与逆足稳定性',
            riskWarning: '若逆足等级偏低容易打高或打偏',
            onSuccess: {
              goal: true,
              ratingDelta: 1.05,
              trustDelta: 6,
              moraleDelta: 8,
              traitXpId: 'shoot_on_sight',
              commentary: `世界波！皮球如出膛炮弹紧贴草皮窜入网窝，全场沸腾了！`,
            },
            onFailure: {
              ratingDelta: -0.32,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: `逆足发力略有偏差，皮球滑门而出擦着立柱飞出底线。`,
            },
          },
          0.43 + (attr.shooting - 70) * 0.009 + bonuses.goalMod * 0.5 - oppDefNorm,
          true,
        ),
        makeChoice(
          {
            id: 'beat_press',
            label: '连续油炸丸子突破',
            description: '凭脚下节奏晃过上抢后腰，强行杀入对手腹地搅乱阵型。',
            styleTag: '灵动核心',
            statHint: '考验盘带技术与身体对抗',
            onSuccess: {
              keyPass: true,
              assist: rng.chance(0.35),
              ratingDelta: 0.62,
              trustDelta: 4,
              moraleDelta: 5,
              traitXpId: 'dribble_wizard',
              commentary: `你轻盈转身连续过掉两名逼抢者，彻底点燃了球队的进攻气势！`,
            },
            onFailure: {
              injuryRisk: rng.chance(0.25),
              ratingDelta: -0.38,
              trustDelta: -2,
              moraleDelta: -3,
              commentary: `强行突破时被对方协防包夹断下，好在队友及时回追补位。`,
            },
          },
          0.54 + (attr.dribbling * 0.7 + attr.physical * 0.3 - 70) * 0.0085 - oppDefNorm,
        ),
        makeChoice(
          {
            id: 'safe_recycle',
            label: '稳妥横敲转移弱侧',
            description: '避免冒险丢球，迅速分边拉开场地宽度寻找下一波机会。',
            styleTag: '稳控节奏',
            statHint: '考验传球精度与大局观',
            onSuccess: {
              keyPass: true,
              ratingDelta: 0.28,
              trustDelta: 2,
              moraleDelta: 1,
              traitXpId: 'first_time_pass',
              commentary: `一脚极富耐心的调度将球转移到空当，球队牢牢掌握主动权。`,
            },
            onFailure: {
              ratingDelta: -0.18,
              trustDelta: -1,
              moraleDelta: -1,
              commentary: `转移球节奏偏慢，对手很快完成了横向阵型移动。`,
            },
          },
          0.81 + (attr.passing - 68) * 0.004,
        ),
      ],
    };
  }

  // ATT (ST, LW, RW)
  const scenarios = [
    {
      title: '单刀直面门将',
      situation: `队友一脚反击长传打穿防线，你反越位成功杀入禁区直面${opponent.shortName}门将！`,
    },
    {
      title: '禁区闪开一线空当',
      situation: `你背身倚住中卫转身抹进小禁区角，门将封近角、后卫正滑铲补防！`,
    },
    {
      title: '绝佳补射与分球抉择',
      situation: `门前一片混乱，皮球弹到你的脚前，中路包抄队友也在高声呼喊要球！`,
    },
  ];
  const picked = pickUniqueScenario(scenarios, liveState, rng);
  return {
    id: `km_${fixture.id}_${minute}`,
    minute,
    title: picked.title,
    situation: picked.situation,
    contextClues,
    choices: [
      ...signatureChoices,
      ...counterFeintChoices,
      makeChoice(
        {
          id: 'curled_finesse',
          label: `${prefFootLabel}兜弧线球搓远角`,
          description: '压低重心推射远端上角，用优雅弧线绕开门将指尖。',
          styleTag: '优雅杀手',
          statHint: '考验射门终结与冷静心态',
          onSuccess: {
            goal: true,
            ratingDelta: 0.98,
            trustDelta: 6,
            moraleDelta: 8,
            traitXpId: 'curled_shot',
            commentary: `球进了！一记美妙绝伦的弧线球绕过门将十指关砸入远角，球场瞬间炸裂！`,
          },
          onFailure: {
            ratingDelta: -0.35,
            trustDelta: -2,
            moraleDelta: -3,
            commentary: `弧线稍欠火候，门将舒展身体指尖一托将球挡出底线！`,
          },
        },
        0.5 + (attr.shooting * 0.72 + player.mental.composure * 0.28 - 70) * 0.009 + bonuses.goalMod * 0.55 - oppDefNorm,
      ),
      makeChoice(
        {
          id: 'power_near_post',
          label: `${weakFootLabel}暴力抽射近角`,
          description: '趁门将还未站稳发力爆射上角，用绝对力量摧毁防线。',
          styleTag: '重炮终结',
          statHint: '考验力量爆发与逆足功底',
          riskWarning: '逆足把握度较低，偏出概率不小',
          onSuccess: {
            goal: true,
            ratingDelta: 1.02,
            trustDelta: 6,
            moraleDelta: 8,
            traitXpId: 'clinical_finisher',
            commentary: `爆射破门！皮球狠狠砸在横梁下沿弹入球网，门将连反应都来不及！`,
          },
          onFailure: {
            ratingDelta: -0.4,
            trustDelta: -2,
            moraleDelta: -4,
            commentary: `球打高了！皮球重重飞向看台，你懊恼地双手抱头。`,
          },
        },
        0.44 + (attr.shooting * 0.55 + attr.physical * 0.45 - 70) * 0.009 + bonuses.goalMod * 0.5 - oppDefNorm,
        true,
      ),
      makeChoice(
        {
          id: 'square_assist',
          label: '无私横敲喂饼队友',
          description: '余光扫见插上的队友面对空门，冷静低平球横扫门前。',
          styleTag: '团队至上',
          statHint: '考验传球精度与球场视野',
          onSuccess: {
            assist: true,
            keyPass: true,
            ratingDelta: 0.72,
            trustDelta: 5,
            moraleDelta: 5,
            traitXpId: 'killer_pass',
            commentary: `无比无私的选择！你的横敲精准绕开门将，队友轻松推射空门得分！`,
          },
          onFailure: {
            ratingDelta: -0.22,
            trustDelta: -1,
            moraleDelta: -2,
            commentary: `对方回防中卫伸脚抢先一步解围，错失了这次绝佳团队配合。`,
          },
        },
        0.65 + (attr.passing * 0.75 + player.mental.composure * 0.25 - 70) * 0.0075 + bonuses.assistMod * 0.45 - oppDefNorm,
      ),
      makeChoice(
        {
          id: 'round_keeper',
          label: '假动作扣过门将推空门',
          description: '用极限步频欺骗门将重心，闪出空门后再从容破门。',
          styleTag: '个人英雄',
          statHint: '考验盘带技术与爆发速度',
          riskWarning: '失误极易错失良机并引来球迷嘘声',
          onSuccess: {
            goal: true,
            ratingDelta: 1.18,
            trustDelta: 7,
            moraleDelta: 10,
            traitXpId: 'dribble_wizard',
            commentary: `过掉门将！你用鬼魅般的假动作把门将晃倒在地，轻松推射空门完成绝美个人秀！`,
          },
          onFailure: {
            injuryRisk: rng.chance(0.22),
            ratingDelta: -0.5,
            trustDelta: -3,
            moraleDelta: -5,
            commentary: `趟球略大被门将飞身扑个正着，看台响起一片遗憾的叹息！`,
          },
        },
        0.38 + (attr.dribbling * 0.6 + attr.pace * 0.4 - 70) * 0.0095 - oppDefNorm,
      ),
    ],
  };
}

export function buildTacticalInstructionPrompt(
  minute: number,
  liveState: LiveMatchState,
  params: LiveMatchParams,
): KeyMomentPrompt {
  const { manager, fixture, player, opponent } = params;
  const oppProfile =
    liveState.opponentTacticalProfile ??
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);
  const contextClues = buildMatchContextClues({
    player,
    fixture,
    liveState,
    opponentTacticalProfile: oppProfile,
    manager,
    opponentName: opponent.shortName,
    promptKind: 'instruction',
  });
  const playerGoals = fixture.isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoals = fixture.isHome ? liveState.awayScore : liveState.homeScore;
  const scoreContext =
    playerGoals > oppGoals
      ? `目前球队 ${liveState.homeScore}-${liveState.awayScore} 领先`
      : playerGoals < oppGoals
        ? `目前球队 ${liveState.homeScore}-${liveState.awayScore} 落后`
        : `双方目前 ${liveState.homeScore}-${liveState.awayScore} 战平`;

  return {
    id: `inst_${fixture.id}_${minute}`,
    minute,
    title: '主帅临场战术指令',
    situation: `${scoreContext}，主帅${manager.name}在场边连续打出手势示意你调整最后阶段的踢法与站位！`,
    contextClues,
    choices: [
      {
        id: 'inst_obey_defend',
        label: '严格回防稳守',
        description: '坚决落位补防压缩空间，大幅降低失球风险并节省体能，但减少前场机会。',
        oddsLabel: '十拿九稳',
        internalSuccessProb: 1.0,
        styleTag: '严格回防',
        statHint: '降低丢球与消耗，提升主帅信任，牺牲部分进攻机会',
        onSuccess: {
          ratingDelta: 0.12,
          trustDelta: 4,
          moraleDelta: 1,
          commentary: `你坚决执行了${manager.name}的稳守指令，迅速收紧阵型保护禁区前沿。`,
        },
        onFailure: {
          ratingDelta: 0,
          trustDelta: 0,
          moraleDelta: 0,
          commentary: `你严格回防稳住阵型。`,
        },
      },
      {
        id: 'inst_hold_counter',
        label: '保留反击站位',
        description: '在中前场保留一线冲刺空间随时准备反击，体能消耗居中，攻守相对均衡。',
        oddsLabel: '十拿九稳',
        internalSuccessProb: 1.0,
        styleTag: '反击待命',
        statHint: '维持反击威胁与正常消耗，领先时可能微损主帅信任',
        onSuccess: {
          ratingDelta: 0.14,
          trustDelta: playerGoals > oppGoals ? -1 : 1,
          moraleDelta: 2,
          commentary: `你在前场保留了犀利的反击通道，随时准备惩罚对手压上后的空当。`,
        },
        onFailure: {
          ratingDelta: 0,
          trustDelta: 0,
          moraleDelta: 0,
          commentary: `你保持反击站位。`,
        },
      },
      {
        id: 'inst_high_press',
        label: '主动高压逼抢',
        description: '燃烧剩余体能发起全场反抢，大幅增加破门机会但身后风险与消耗飙升。',
        oddsLabel: '十拿九稳',
        internalSuccessProb: 1.0,
        styleTag: '高压逼抢',
        statHint: '机会与失球风险双升，体能消耗显著加大',
        riskWarning: '最后阶段体力透支风险与身后空当同步增大',
        onSuccess: {
          ratingDelta: 0.18,
          trustDelta: playerGoals < oppGoals ? 3 : -2,
          moraleDelta: 3,
          commentary: `你向队友挥手示意全线前提，用不惜体能的高位围抢掀起最后总攻！`,
        },
        onFailure: {
          ratingDelta: 0,
          trustDelta: 0,
          moraleDelta: 0,
          commentary: `你发起高压逼抢。`,
        },
      },
    ],
  };
}

export function buildFinalPenaltyPrompt(
  liveState: LiveMatchState,
  params: LiveMatchParams,
): KeyMomentPrompt {
  const { player, opponent, fixture, traitBonuses } = params;
  const bonuses = aggregateTraitBonuses(player, traitBonuses);
  const composureMod = (player.mental.composure - 65) * 0.003;
  const shootMod = (player.attributes.shooting - 70) * 0.0035;
  const penTraitBonus = getPlayerTraitStage(player, 'penalty_specialist') * 0.04;
  const bigMatchMod = (player.hidden.bigMatchTendency - 10) * 0.012 + bonuses.bigMatchMod * 0.4;
  const hasMissHistory = summarizeCareerMemories(player.careerMemories).hasUnredeemedPenaltyMiss;
  const nerveDelta = hasMissHistory ? -0.02 : 0;

  const mk = (
    c: Omit<KeyMomentChoice, 'oddsLabel' | 'internalSuccessProb'>,
    base: number,
  ): KeyMomentChoice => {
    const p = clamp(base, 0.3, 0.92);
    return {
      ...c,
      internalSuccessProb: round2(p),
      oddsLabel: probabilityToQualitativeOdds(p),
    };
  };

  const oppProfile =
    liveState.opponentTacticalProfile ??
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);
  const contextClues = buildMatchContextClues({
    player,
    fixture,
    liveState,
    opponentTacticalProfile: oppProfile,
    manager: params.manager,
    opponentName: opponent.shortName,
    promptKind: 'final_penalty',
  });

  return {
    id: `pen88_${fixture.id}`,
    minute: 88,
    title: '第 88 分钟决赛点球！',
    situation: `裁判指向十二码点！${fixture.competitionName}决赛第 88 分钟，比分 ${liveState.homeScore}-${liveState.awayScore}，整座球场瞬间寂静。你是否亲自站上点球点？`,
    contextClues,
    choices: [
      mk(
        {
          id: 'pen_take_low_left',
          label: '亲自罚点 · 稳推左下角',
          description: '深呼吸锁定门将重心，用最稳妥的内脚背贴地推射左下死角。',
          styleTag: '冷静点球',
          statHint: '考验射门精度与大场面冷静',
          riskWarning: '若罚失可能背负沉重遗憾，比赛仍将继续',
          onSuccess: {
            goal: true,
            ratingDelta: 1.2,
            trustDelta: 9,
            moraleDelta: 12,
            traitXpId: 'penalty_specialist',
            commentary: `球进了！第 88 分钟你的贴地低射擦着左立柱钻入网窝，全场山呼海啸！`,
          },
          onFailure: {
            ratingDelta: -0.95,
            trustDelta: -4,
            moraleDelta: -10,
            commentary: `第 88 分钟点球被${opponent.shortName}门将侧扑挡出！你捂脸跪地，比赛仍在继续！`,
          },
        },
        0.74 + composureMod + shootMod + penTraitBonus + bigMatchMod + nerveDelta,
      ),
      mk(
        {
          id: 'pen_take_panenka',
          label: '亲自罚点 · 勺子挑射中路',
          description: '以极度大胆的勺子挑射欺骗飞身扑救的门将，一球封神或遗恨终生。',
          styleTag: '王者勺子',
          statHint: '极高心理博弈，考验大心脏与脚感',
          riskWarning: '一旦被门将识破将沦为载入史册的失点',
          onSuccess: {
            goal: true,
            ratingDelta: 1.45,
            trustDelta: 11,
            moraleDelta: 15,
            traitXpId: 'ice_veins',
            commentary: `惊天勺子点球！皮球轻飘飘越过倒地门将坠入网窝，历史将永远铭记这一夜！`,
          },
          onFailure: {
            ratingDelta: -1.15,
            trustDelta: -6,
            moraleDelta: -12,
            commentary: `门将站在原地没动！第 88 分钟勺子挑射被直接抱住，全场发出震耳欲聋的叹息！`,
          },
        },
        0.58 + composureMod * 1.4 + bigMatchMod + penTraitBonus + nerveDelta,
      ),
      mk(
        {
          id: 'pen_take_top_corner',
          label: '亲自罚点 · 爆射右上死角',
          description: '不给门将任何扑救机会，助跑后发力轰向上角死角。',
          styleTag: '暴力点球',
          statHint: '考验射门力量与控制稳定性',
          riskWarning: '发力过猛有击中横梁或打飞风险',
          onSuccess: {
            goal: true,
            ratingDelta: 1.28,
            trustDelta: 9,
            moraleDelta: 13,
            traitXpId: 'clinical_finisher',
            commentary: `死角重炮！门将即便猜对方向也无可奈何，皮球撕裂球网！`,
          },
          onFailure: {
            ratingDelta: -0.98,
            trustDelta: -4,
            moraleDelta: -10,
            commentary: `皮球重重砸在横梁上沿弹出底线！全场鸦雀无声！`,
          },
        },
        0.68 + shootMod * 1.3 + penTraitBonus + bigMatchMod + nerveDelta,
      ),
      mk(
        {
          id: 'pen_delegate_captain',
          label: '交给队长 / 第一点球手主罚',
          description: '保持团队冷静把球权让给队内第一点球手，避免个人承担极端风险。',
          styleTag: '团队担当',
          statHint: '不计入个人进球，成败由队长承担',
          onSuccess: {
            ratingDelta: 0.25,
            trustDelta: 2,
            moraleDelta: 6,
            commentary: `队长顶住山呼海啸的压力稳稳罚进第 88 分钟点球！全队狂奔拥抱！`,
          },
          onFailure: {
            ratingDelta: -0.1,
            trustDelta: -1,
            moraleDelta: -5,
            commentary: `队长主罚的点球擦柱而出，全队无奈重新投入最后时刻的拼杀！`,
          },
        },
        0.78,
      ),
    ],
  };
}

function pickUniqueCommentary(
  candidates: string[],
  liveState: LiveMatchState,
  rng: SeededRNG,
): string {
  if (candidates.length === 0) return '比赛仍在激烈进行中。';
  const used = new Set(liveState.events.map((e) => e.text));
  const fresh = candidates.filter((c) => !used.has(c));
  if (fresh.length > 0) {
    return rng.pick(fresh);
  }
  const recent = new Set(liveState.events.slice(-6).map((e) => e.text));
  const nonRecent = candidates.filter((c) => !recent.has(c));
  if (nonRecent.length > 0) {
    return rng.pick(nonRecent);
  }
  return candidates[(liveState.events.length + rng.int(0, candidates.length - 1)) % candidates.length];
}

function pickUniqueScenario<T extends { title: string }>(
  scenarios: T[],
  liveState: LiveMatchState,
  rng: SeededRNG,
): T {
  const usedText = liveState.events.map((e) => e.text).join('\n');
  const unused = scenarios.filter((s) => !usedText.includes(s.title));
  return rng.pick(unused.length > 0 ? unused : scenarios);
}

function generateAmbientEvent(
  minute: number,
  liveState: LiveMatchState,
  params: LiveMatchParams,
): LiveMatchEvent {
  const { club, opponent, fixture, rng, manager, player } = params;
  const roll = rng.next();
  const isHome = fixture.isHome;
  const effectiveEnteredAt =
    liveState.enteredAt === undefined ? (liveState.startedAsSub ? 60 : 0) : liveState.enteredAt;
  const isOnBench = effectiveEnteredAt === null ? true : minute < effectiveEnteredAt;
  const playerGoals = isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoals = isHome ? liveState.awayScore : liveState.homeScore;
  const isLeading = playerGoals > oppGoals;
  const isTrailing = playerGoals < oppGoals;

  const oppProfile =
    liveState.opponentTacticalProfile ??
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);
  const counterMods = computeTacticalCounterModifiers(
    oppProfile,
    player.roleId,
    manager.tacticalStyle,
  );
  const instMods = getTacticalInstructionModifiers(liveState.activeInstruction);
  const playerGoalChance = 0.075 * counterMods.xgMult * instMods.attackMult;
  const oppGoalChance = 0.07 * counterMods.concedeMult * instMods.concedeMult;

  // Ambient goal rate tuned by opponent tactical counter matrix & active instruction
  if (roll < playerGoalChance) {
    if (isHome) liveState.homeScore += 1;
    else liveState.awayScore += 1;
    const text = pickUniqueCommentary(
      [
        `${club.shortName}在边路打出流畅二过一配合，禁区内推射远角破门！`,
        `角球开到前点形成混乱，本方队友抢点捅射得分！`,
        `本方快速反击三箭齐发，队长弧顶贴地斩直窜死角！`,
        `${club.shortName}前场断球后就地反击，斜传后点空位凌空扫射入网！`,
        `一次精准的过顶挑传撕开${opponent.shortName}越位线，队友冷静挑射破门！`,
        `禁区前沿连续短传渗透，${club.shortName}中场突然前插低射建功！`,
        `定位球二次进攻制造杀机，混战中本方球员近距离补射破网！`,
        `边后卫套上送出急促倒三角，插上的队友迎球怒射洞穿球门！`,
      ],
      liveState,
      rng,
    );
    return {
      minute,
      type: 'goal',
      isKey: true,
      team: 'player',
      text,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  if (roll < playerGoalChance + oppGoalChance) {
    if (isHome) liveState.awayScore += 1;
    else liveState.homeScore += 1;
    const text = pickUniqueCommentary(
      [
        `${opponent.shortName}抓住本方中场失误发动反击，低射近角得手。`,
        `对方定位球精准砸到后点，头球攻门砸入网窝！`,
        `${opponent.shortName}边锋内切兜射世界波破门，本方防线无奈摇头。`,
        `${opponent.shortName}打出快速直传配合，禁区弧顶一脚冷箭洞穿球门！`,
        `本方解围不远，对手迎球抽射折射变线飞入网窝！`,
        `${opponent.shortName}右路传中精确制导，中锋力压后卫俯冲头槌破门！`,
        `对方前腰巧妙直塞打穿肋部，前锋小角度劲射得分。`,
        `一次犀利的边路内切制造混乱，${opponent.shortName}跟进补射改写比分。`,
      ],
      liveState,
      rng,
    );
    return {
      minute,
      type: 'goal',
      isKey: true,
      team: 'opponent',
      text,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  if (roll < 0.34) {
    const onPitchChances = [
      `${club.shortName}前场高位逼抢险些断球成功，射门擦着立柱飞出。`,
      `你的积极无球跑动拉开了防线空间，队友跟上远射迫使门将飞身扑救。`,
      `本方连续一脚出球推进至禁区弧顶，最后一传被对方中卫惊险解围。`,
      `你与边路队友打出撞墙配合杀入肋部，传中球被门将抢先托出横梁。`,
      `${club.shortName}利用角球制造门前险情，前点头球摆渡稍稍高出横梁。`,
      `本方在左路连续撕扯防线，横传门前的包抄只差半步就能碰到皮球！`,
      `你提前反抢迫使对方后卫仓促回传，险些形成单刀良机。`,
      `${club.shortName}快发任意球发动奇袭，插上球员的劲射被立柱拒绝！`,
      `队友大范围长传精准找到弱侧空当，小角度凌空抽射偏出门柱。`,
      `连续的边中结合撕开缺口，本方在禁区线上的兜射被门将指尖捞出。`,
    ];
    const benchChances = [
      `${club.shortName}前场高位逼抢险些断球成功，射门擦着立柱飞出，替补席一片惋惜。`,
      `${club.shortName}边路快马突破下底传中，门前包抄差之毫厘！`,
      `本方连续一脚出球推进至禁区弧顶，最后一传被对方中卫惊险解围。`,
      `${club.shortName}利用角球制造门前险情，前点头球攻门稍稍高出横梁。`,
      `本方打出犀利快速反击，只可惜禁区前的终结略微偏出远门柱。`,
      `${club.shortName}中场远射势大力沉，对方门将飞身单掌将球扑出底线。`,
      `本方在左路打出精妙套边配合，倒三角回传被回防后腰勉强封堵。`,
      `前场定位球直接挂向死角，门将指尖轻蹭皮球击中横梁弹出！`,
    ];
    return {
      minute,
      type: 'chance',
      isKey: false,
      team: 'player',
      text: pickUniqueCommentary(isOnBench ? benchChances : onPitchChances, liveState, rng),
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  if (roll < 0.48) {
    const savePool = [
      `${opponent.shortName}尝试远程发炮，球被门将稳稳抱在怀中。`,
      `对手边路传中制造险情，本方防线奋力头球解围出底线。`,
      `${opponent.shortName}利用任意球直接攻门，门将精准站位没收皮球。`,
      `对方前锋在禁区内强行转身抽射，被本方中卫用身体奋勇封堵！`,
      `对手反击打出直塞球，本方门将果断冲出禁区大脚解围化解危机。`,
      `${opponent.shortName}连续倒脚后斜传后点，好在本方边卫及时回追铲断。`,
      `对手一记贴地斩直窜下角，本方门将反应神速倒地将球牢牢按住！`,
      `角球开向小禁区核心区，本方门将双拳强势击球解围出危险地带。`,
    ];
    return {
      minute,
      type: 'save',
      isKey: false,
      team: 'opponent',
      text: pickUniqueCommentary(savePool, liveState, rng),
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  if (roll < 0.56) {
    const cardPool = [
      `中场争抢激烈，对方后腰拉人犯规吃到裁判口头警告。`,
      `双方球员在边线发生短暂推搡，主裁判鸣哨控制了比赛情绪。`,
      `一次战术反击被对手中场背后绊倒打断，裁判果断吹罚犯规。`,
      `${opponent.shortName}边后卫滑铲慢了半拍，主裁判掏出黄牌示警。`,
      `高空球拼抢中双方手臂碰撞倒地，队医迅速挥手示意入场查看。`,
      `裁判对连续拖延发球时间的${opponent.shortName}门将给出严厉口头警告。`,
      `一次火药味十足的边路拼抢引来全场嘘声，双方队长上前隔开队友。`,
    ];
    return {
      minute,
      type: 'card',
      isKey: false,
      team: 'neutral',
      text: pickUniqueCommentary(cardPool, liveState, rng),
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  if (isOnBench) {
    const benchCommentaryPool = [
      `你披着替补背心坐在场边，目光紧锁${opponent.shortName}边后卫的站位习惯。`,
      `体能教练招呼你与几名队友来到角旗区旁慢跑热身，拉伸腿部肌群。`,
      `助理教练拿着战术平板走到替补席，低声向你点出对手防线的肋部空当。`,
      `场内拼抢白热化，你在边线旁做着小步频高抬腿与变向冲刺热身。`,
      `替补席前主帅频繁转身观察热身球员，似乎在盘算下半场的变招时机。`,
      `看台死忠球迷不断高唱队歌，你在热身时感受着球场扑面而来的声浪。`,
      `你在边线接过水壶补充水分，留意着场上队友在攻守转换中的体能消耗。`,
      `第四官员在场边走过，替补席几名球员互相对视，气氛悄然紧张起来。`,
      `场上节奏忽快忽慢，你默念着主帅赛前布置的跑位路线与反抢触发点。`,
      isTrailing
        ? `球队暂时落后，主帅朝热身区频频挥手，催促你把身体彻底活动开！`
        : isLeading
          ? `球队目前手握领先，助教提醒你在待命时也要做好随时稳控反击的准备。`
          : `僵局迟迟未能打破，场边热身的你已经开始频繁扭头看向教练席。`,
      `你观察着${club.shortName}中场的出球角度，思考登场后怎样更快接应前锋线。`,
      `场边记者的镜头扫过热身区，似乎也在期待你何时披挂上阵改变战局。`,
      `一次激烈的边线拼抢差点飞出底线，你侧身躲过皮球后顺手抛回场内。`,
      `球场广播响起本场上座人数播报，你加快了折返跑节奏，双腿渐渐进入最佳温度。`,
    ];
    return {
      minute,
      type: 'commentary',
      isKey: false,
      team: 'neutral',
      text: pickUniqueCommentary(benchCommentaryPool, liveState, rng),
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
  }

  const onPitchCommentaryPool = [
    `比赛进入拉锯阶段，双方在中场展开高强度对抗。`,
    `看台上主队球迷歌声嘹亮，主帅在场边不断挥手提醒阵型保持紧凑。`,
    `两队节奏逐渐加快，攻守转换令人目不暇接。`,
    `${club.shortName}通过耐心的后场倒脚横向拉扯，试图寻找对方防线的松动。`,
    `${opponent.shortName}主动收缩三条线阵型，把更多球权让给本方考验破密防能力。`,
    `一次精准的横向大转移瞬间打开了球场宽度，边路空当若隐若现。`,
    `场上逼抢强度陡然升级，双方球员几乎没有超过两秒的从容持球时间。`,
    `中场核心频频回撤接应，用一脚干净的转身摆脱化解了对方的合围。`,
    `边线球快发打出小范围配合，皮球在三名球员脚下快速流转推进过半场。`,
    `雨水/微风影响着球速，双方传球都开始更加注重脚下力量与提前量。`,
    `防线整体前压造越位配合默契，${opponent.shortName}前锋急躁地挥手抗议。`,
    `两队主帅几乎同时站在技术区边缘大声呼喊，重新微调各自边路防守分工。`,
    `一次成功的第二落点保护让${club.shortName}稳住了球权，全场响起鼓励掌声。`,
    `节奏短暂放缓，后防线上队友彼此击掌喊话，重新整理盯人站位。`,
    `你积极回防封堵传球线路，迫使${opponent.shortName}只能无奈把球回传门将。`,
    `本方连续在右侧发起试探性冲击，对方左后卫的体能已经开始经受考验。`,
    `场上对抗愈发硬朗，中圈附近每次五五开争抢都能点燃看台欢呼声。`,
    `队友利用精妙的假跑带走了对方中卫，中路短暂露出一片推进草原。`,
    isTrailing
      ? `时间一分一秒流逝，${club.shortName}全线压上围攻，看台响起整齐的助威呐喊！`
      : isLeading
        ? `${club.shortName}有意放慢控球节奏消耗对手耐心，稳扎稳打掌控比赛脉搏。`
        : `双方僵持不下，每一次失误或闪光都可能成为左右胜负的拐点。`,
    `比赛进入战术博弈深水区，两队边锋开始频繁换位寻找新的突破口。`,
  ];

  return {
    minute,
    type: 'commentary',
    isKey: false,
    team: 'neutral',
    text: pickUniqueCommentary(onPitchCommentaryPool, liveState, rng),
    scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
  };
}

export function applyLiveMatchMedicalDecision(
  liveState: LiveMatchState,
  decision: 'rest' | 'bench' | 'inject',
  rng: SeededRNG,
): LiveMatchState {
  // Discipline suspension strictly cannot be bypassed via medical injection decision
  if (liveState.selectionStatus === 'suspended') {
    liveState.pendingPreMatchDilemma = null;
    liveState.enteredAt = null;
    liveState.exitedAt = null;
    liveState.momentsRemaining = [];
    liveState.playedWithInjection = false;
    liveState.playerStats.started = false;
    liveState.playerStats.minutes = 0;
    liveState.playerStats.playedWithInjection = false;
    return liveState;
  }

  liveState.pendingPreMatchDilemma = null;

  if (decision === 'rest') {
    liveState.selectionStatus = 'injured_out';
    liveState.startedAsSub = true;
    liveState.enteredAt = null;
    liveState.exitedAt = null;
    liveState.plannedMinutesLimit = 0;
    liveState.playedWithInjection = false;
    liveState.momentsRemaining = [];
    liveState.playerStats.started = false;
    liveState.playerStats.minutes = 0;
    liveState.playerStats.playedWithInjection = false;
    return liveState;
  }

  if (decision === 'bench') {
    const enterMin = rng.int(60, 68);
    const exitMin = Math.min(90, enterMin + 30);
    liveState.selectionStatus = 'bench';
    liveState.startedAsSub = true;
    liveState.enteredAt = enterMin;
    liveState.exitedAt = exitMin;
    liveState.plannedMinutesLimit = 30;
    liveState.playedWithInjection = false;
    liveState.momentsRemaining = planDecisionMinutesForWindow(
      enterMin,
      exitMin,
      liveState.fixture,
      rng,
    );
    liveState.playerStats.started = false;
    liveState.playerStats.playedWithInjection = false;
    return liveState;
  }

  // decision === 'inject'
  liveState.selectionStatus = 'starter';
  liveState.startedAsSub = false;
  liveState.enteredAt = 0;
  liveState.exitedAt = 90;
  liveState.plannedMinutesLimit = 90;
  liveState.playedWithInjection = true;
  liveState.momentsRemaining = planDecisionMinutesForWindow(0, 90, liveState.fixture, rng);
  liveState.playerStats.started = true;
  liveState.playerStats.playedWithInjection = true;
  return liveState;
}

export function initLiveMatch(params: LiveMatchParams): LiveMatchState {
  const { player, club, opponent, manager, fixture, rng, rolePreferredStyles } = params;
  const oppProfile =
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);

  // Suspension check FIRST: skips pre-match medical dilemma so injection cannot bypass bans
  if (isSuspendedForCompetition(player, fixture.competitionType)) {
    const suspendedStats = emptyStats();
    suspendedStats.started = false;
    suspendedStats.minutes = 0;
    suspendedStats.rating = 6.0;
    return {
      fixtureId: fixture.id,
      fixture,
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      events: [
        {
          minute: 0,
          type: 'kickoff',
          isKey: true,
          team: 'neutral',
          text: `主裁判吹响开场哨！${fixture.competitionName}：${club.name} ${fixture.isHome ? '主场迎战' : '客场挑战'} ${fixture.opponentName}（你因纪律停赛在看台观战，无法登场）。`,
          scoreSnapshot: '0-0',
        },
      ],
      pendingPreMatchDilemma: null,
      pendingMoment: null,
      momentsRemaining: [],
      playedWithInjection: false,
      selectionStatus: 'suspended',
      enteredAt: null,
      exitedAt: null,
      startedAsSub: true,
      injuryExposureAccumulated: 0,
      pendingTrustDelta: 0,
      pendingMoraleDelta: 0,
      pendingTraitXp: [],
      dismissedAtMinute: null,
      opponentTacticalProfile: oppProfile,
      activeInstruction: null,
      extraTimePlayed: false,
      penaltyShootout: null,
      winnerTeamId: null,
      memoryTagsTriggered: [],
      playerStats: suspendedStats,
      finished: false,
      decisionOutcomes: [],
    };
  }

  const dilemma = checkPreMatchMedicalDilemma(player, fixture);
  const fit = computeTacticalFit(
    rolePreferredStyles ?? ['balanced'],
    manager.tacticalStyle,
    player.position,
  );
  const sel = decidePlayerSelection(player, manager, club, fixture, rng, fit);

  let selectionStatus: MatchSelectionStatus;
  let startedAsSub: boolean;
  let enteredAt: number | null;
  let exitedAt: number | null;
  let momentsRemaining: number[];

  if (dilemma) {
    // Defer final selection window & moment planning until applyLiveMatchMedicalDecision runs!
    selectionStatus = 'bench';
    startedAsSub = false;
    enteredAt = null;
    exitedAt = null;
    momentsRemaining = [];
  } else {
    selectionStatus = sel.selectionStatus;
    if (sel.status === 'starter') {
      startedAsSub = false;
      enteredAt = 0;
      exitedAt = sel.expectedMinutes >= 89 ? 90 : clamp(sel.expectedMinutes, 60, 89);
      momentsRemaining = planDecisionMinutesForWindow(enteredAt, exitedAt, fixture, rng);
    } else if (sel.status === 'sub' && sel.expectedMinutes > 0) {
      startedAsSub = true;
      enteredAt = rng.int(55, 72);
      exitedAt = 90;
      momentsRemaining = planDecisionMinutesForWindow(enteredAt, exitedAt, fixture, rng);
    } else {
      // unused sub / not_selected / injured_out / suspended -> strictly 0 minutes & 0 moments
      startedAsSub = true;
      enteredAt = null;
      exitedAt = null;
      momentsRemaining = [];
    }
  }

  const stats = emptyStats();
  stats.started = selectionStatus === 'starter' && !dilemma;
  stats.rating = enteredAt === null && !dilemma ? 6.0 : 6.5;

  const events: LiveMatchEvent[] = [
    {
      minute: 0,
      type: 'kickoff',
      isKey: true,
      team: 'neutral',
      text: `主裁判吹响开场哨！${fixture.competitionName}${fixture.isDerby ? '【德比焦点战】' : ''}：${club.name} ${fixture.isHome ? '主场迎战' : '客场挑战'} ${fixture.opponentName}！`,
      scoreSnapshot: '0-0',
    },
  ];

  return {
    fixtureId: fixture.id,
    fixture,
    minute: 0,
    homeScore: 0,
    awayScore: 0,
    events,
    pendingPreMatchDilemma: dilemma,
    pendingMoment: null,
    momentsRemaining,
    playedWithInjection: false,
    injectionTargetPart: dilemma?.bodyPart,
    selectionStatus,
    enteredAt,
    exitedAt,
    startedAsSub,
    injuryExposureAccumulated: 0,
    pendingTrustDelta: 0,
    pendingMoraleDelta: 0,
    pendingTraitXp: [],
    dismissedAtMinute: null,
    opponentTacticalProfile: oppProfile,
    activeInstruction: null,
    extraTimePlayed: false,
    penaltyShootout: null,
    winnerTeamId: null,
    memoryTagsTriggered: [],
    playerStats: stats,
    finished: false,
    decisionOutcomes: [],
  };
}

export function stepLiveMatch(liveState: LiveMatchState, params: LiveMatchParams): LiveMatchState {
  if (liveState.finished || liveState.pendingPreMatchDilemma || liveState.pendingMoment) {
    return liveState;
  }

  const { rng, player, manager, traitBonuses, opponent } = params;
  const matchEndMin = liveState.extraTimePlayed ? 120 : 90;
  const isDismissed = liveState.dismissedAtMinute != null;
  const lastEventMin = getLastEventMinute(liveState);

  const enteredAt = liveState.enteredAt === undefined ? (liveState.startedAsSub ? 60 : 0) : liveState.enteredAt;
  const exitedAt = liveState.exitedAt === undefined ? (enteredAt === null ? null : 90) : liveState.exitedAt;

  // Keep queued moments strictly sorted ascending so timeline never jumps backwards (#67)
  if (liveState.momentsRemaining.length > 1) {
    liveState.momentsRemaining.sort((a, b) => a - b);
  }
  while (
    liveState.momentsRemaining.length > 0 &&
    liveState.momentsRemaining[0] < Math.max(liveState.minute, lastEventMin)
  ) {
    liveState.momentsRemaining.shift();
  }

  // Determine target minute for this tick (never regress below last recorded minute)
  const floorMin = Math.max(liveState.minute, lastEventMin);
  let targetMin = Math.max(floorMin, Math.min(matchEndMin, liveState.minute + rng.int(4, 8)));

  // Always pause briefly at halftime milestone
  if (floorMin < 45 && targetMin > 45) {
    targetMin = 45;
  }

  // Gather eligible stop candidates in (floorMin, targetMin] sorted ascending by minute
  // so tactical instruction, key moment, final penalty, and sub events NEVER go backwards (#67).
  type StopCandidate =
    | { kind: 'sub_in'; minute: number }
    | { kind: 'instruction'; minute: number }
    | { kind: 'final_pen'; minute: number }
    | { kind: 'moment'; minute: number }
    | { kind: 'sub_out'; minute: number };

  const candidates: StopCandidate[] = [];

  if (
    !isDismissed &&
    enteredAt !== null &&
    enteredAt > 0 &&
    floorMin < enteredAt &&
    targetMin >= enteredAt
  ) {
    candidates.push({ kind: 'sub_in', minute: enteredAt });
  }

  const instMinute = 68 + (simpleDeterministicHash(liveState.fixtureId) % 9);
  const instAlreadyPrompted =
    liveState.activeInstruction != null ||
    liveState.events.some((e) => e.text.includes('【临场指令】'));
  if (
    !isDismissed &&
    !instAlreadyPrompted &&
    enteredAt !== null &&
    enteredAt <= 70 &&
    exitedAt !== null &&
    exitedAt >= instMinute &&
    floorMin < instMinute &&
    targetMin >= instMinute
  ) {
    candidates.push({ kind: 'instruction', minute: instMinute });
  }

  const penAlreadyPrompted = liveState.events.some((e) => e.text.includes('【决赛点球】'));
  if (
    !isDismissed &&
    !penAlreadyPrompted &&
    isMajorFinalFixture(liveState.fixture) &&
    enteredAt !== null &&
    exitedAt !== null &&
    exitedAt >= 88 &&
    Math.abs(liveState.homeScore - liveState.awayScore) <= 1 &&
    floorMin < 88 &&
    targetMin >= 88
  ) {
    candidates.push({ kind: 'final_pen', minute: 88 });
  }

  const nextMomentMin =
    !isDismissed && enteredAt !== null && liveState.momentsRemaining.length > 0
      ? liveState.momentsRemaining[0]
      : null;
  if (nextMomentMin !== null && targetMin >= nextMomentMin) {
    candidates.push({ kind: 'moment', minute: Math.max(floorMin, nextMomentMin) });
  }

  if (
    !isDismissed &&
    enteredAt !== null &&
    exitedAt !== null &&
    exitedAt < 90 &&
    floorMin < exitedAt &&
    targetMin >= exitedAt
  ) {
    candidates.push({ kind: 'sub_out', minute: exitedAt });
  }

  if (candidates.length > 0) {
    const kindOrder: Record<StopCandidate['kind'], number> = {
      sub_in: 0,
      moment: 1,
      instruction: 2,
      final_pen: 3,
      sub_out: 4,
    };
    candidates.sort((a, b) => a.minute - b.minute || kindOrder[a.kind] - kindOrder[b.kind]);

    for (const cand of candidates) {
      const evMin = Math.max(floorMin, cand.minute);
      if (cand.kind === 'sub_in') {
        liveState.minute = evMin;
        liveState.events.push({
          minute: evMin,
          type: 'sub',
          isKey: true,
          team: 'player',
          text: `场边换人牌亮起（第 ${evMin} 分钟）！你脱下替补背心迎着掌声登场，主帅嘱咐你用活力改写战局！`,
          scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
        });
        return liveState;
      }

      if (cand.kind === 'instruction') {
        liveState.minute = evMin;
        const instPrompt = buildTacticalInstructionPrompt(evMin, liveState, params);
        liveState.pendingMoment = instPrompt;
        liveState.events.push({
          minute: evMin,
          type: 'decision',
          isKey: true,
          team: 'player',
          text: `【临场指令】${instPrompt.title} — ${instPrompt.situation}`,
          scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
        });
        return liveState;
      }

      if (cand.kind === 'final_pen') {
        const triggerPenalty = Boolean(params.forceFinalPenalty) || rng.chance(0.55);
        if (triggerPenalty) {
          liveState.minute = evMin;
          const penPrompt = buildFinalPenaltyPrompt(liveState, params);
          liveState.pendingMoment = penPrompt;
          liveState.events.push({
            minute: evMin,
            type: 'decision',
            isKey: true,
            team: 'player',
            text: `【决赛点球】${penPrompt.title} — ${penPrompt.situation}`,
            scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
          });
          return liveState;
        }
        continue;
      }

      if (cand.kind === 'moment') {
        liveState.momentsRemaining.shift();
        if (enteredAt !== null && exitedAt !== null && evMin >= enteredAt && evMin <= exitedAt) {
          liveState.minute = evMin;
          const prompt = buildKeyMomentPrompt(evMin, liveState, params);
          liveState.pendingMoment = prompt;
          liveState.events.push({
            minute: evMin,
            type: 'decision',
            isKey: true,
            team: 'player',
            text: `【关键瞬间】${prompt.title} — ${prompt.situation}`,
            scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
          });
          return liveState;
        }
        continue;
      }

      if (cand.kind === 'sub_out') {
        liveState.minute = evMin;
        liveState.events.push({
          minute: evMin,
          type: 'sub',
          isKey: true,
          team: 'player',
          text: `第 ${evMin} 分钟，第四官员举起你的号码牌！在全场掌声中你被换下场休息。`,
          scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
        });
        return liveState;
      }
    }
  }

  targetMin = Math.max(floorMin, targetMin);
  liveState.minute = targetMin;

  if (targetMin === 45) {
    liveState.events.push({
      minute: 45,
      type: 'whistle',
      isKey: true,
      team: 'neutral',
      text: `半场哨响！双方暂时战成 ${liveState.homeScore}-${liveState.awayScore}，球员步入更衣室聆听战术部署。`,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    });
    return liveState;
  }

  // Knockout 90' draw (or 2nd-leg aggregate draw) -> enter Extra Time (90'–120') (#65, #66)
  const firstLeg = params.firstLegScore ?? liveState.fixture.firstLegScore ?? null;
  if (
    targetMin === 90 &&
    !liveState.extraTimePlayed &&
    allowsExtraTimeAtFullTime(liveState.fixture, liveState.homeScore, liveState.awayScore, firstLeg)
  ) {
    liveState.extraTimePlayed = true;
    const isLeg2 = isSecondLegFixture(liveState.fixture);
    const agg = isLeg2
      ? computeAggregateScoreForFixture(
          liveState.fixture,
          liveState.homeScore,
          liveState.awayScore,
          firstLeg,
        )
      : null;
    liveState.events.push({
      minute: 90,
      type: 'whistle',
      isKey: true,
      team: 'neutral',
      text:
        isLeg2 && agg
          ? `90 分钟常规时间结束，两回合总比分战成 ${agg.aggHome}-${agg.aggAway} 平！比赛进入 30 分钟加时赛！`
          : `90 分钟常规时间战成 ${liveState.homeScore}-${liveState.awayScore} 平局！淘汰赛进入 30 分钟加时赛！`,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    });
    if (!isDismissed && enteredAt !== null && exitedAt === 90) {
      liveState.exitedAt = 120;
      const etMin = rng.int(104, 116);
      liveState.momentsRemaining.push(etMin);
      liveState.momentsRemaining.sort((a, b) => a - b);
    }
    return liveState;
  }

  if (targetMin < matchEndMin) {
    liveState.events.push(generateAmbientEvent(targetMin, liveState, params));
    return liveState;
  }

  // Full time (90' or 120' after extra time)
  const fixture = liveState.fixture;
  if (isFirstLegFixture(fixture)) {
    liveState.winnerTeamId =
      liveState.homeScore > liveState.awayScore
        ? fixture.homeClubId
        : liveState.awayScore > liveState.homeScore
          ? fixture.awayClubId
          : null;
  } else if (isSecondLegFixture(fixture)) {
    const agg = computeAggregateScoreForFixture(
      fixture,
      liveState.homeScore,
      liveState.awayScore,
      firstLeg,
    );
    if (agg) {
      if (agg.aggHome === agg.aggAway) {
        const shootout = simulatePenaltyShootout(rng);
        liveState.penaltyShootout = shootout;
        liveState.winnerTeamId =
          shootout.homePen > shootout.awayPen ? fixture.homeClubId : fixture.awayClubId;
        liveState.events.push({
          minute: matchEndMin,
          type: 'whistle',
          isKey: true,
          team: 'neutral',
          text: `加时赛结束总比分仍为 ${agg.aggHome}-${agg.aggAway}，比赛进入点球大战！最终点球比分 ${shootout.homePen}-${shootout.awayPen}！`,
          scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
        });
      } else {
        liveState.winnerTeamId =
          agg.aggHome > agg.aggAway ? fixture.homeClubId : fixture.awayClubId;
      }
    } else {
      liveState.winnerTeamId =
        liveState.homeScore > liveState.awayScore
          ? fixture.homeClubId
          : liveState.awayScore > liveState.homeScore
            ? fixture.awayClubId
            : null;
    }
  } else if (isKnockoutFixture(fixture)) {
    if (liveState.homeScore === liveState.awayScore) {
      const shootout = simulatePenaltyShootout(rng);
      liveState.penaltyShootout = shootout;
      liveState.winnerTeamId =
        shootout.homePen > shootout.awayPen ? fixture.homeClubId : fixture.awayClubId;
      // CRITICAL: Penalty shootout goals NEVER count toward playerStats.goals!
      liveState.events.push({
        minute: matchEndMin,
        type: 'whistle',
        isKey: true,
        team: 'neutral',
        text: `120 分钟仍难分高下，比赛进入残酷的点球大战！最终点球比分 ${shootout.homePen}-${shootout.awayPen}！`,
        scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
      });
    } else {
      liveState.winnerTeamId =
        liveState.homeScore > liveState.awayScore ? fixture.homeClubId : fixture.awayClubId;
    }
  } else {
    liveState.winnerTeamId =
      liveState.homeScore > liveState.awayScore
        ? fixture.homeClubId
        : liveState.awayScore > liveState.homeScore
          ? fixture.awayClubId
          : null;
  }

  const bonuses = aggregateTraitBonuses(player, traitBonuses);
  const actualMinutes =
    enteredAt === null || exitedAt === null
      ? 0
      : isDismissed
        ? clamp(Math.max(1, Math.round(liveState.dismissedAtMinute! - enteredAt)), 1, matchEndMin)
        : exitedAt <= enteredAt
          ? 0
          : clamp(Math.round(exitedAt - enteredAt), 0, matchEndMin);

  liveState.playerStats.minutes = actualMinutes;
  liveState.playerStats.started = enteredAt === 0 && actualMinutes > 0;
  liveState.playerStats.playedWithInjection = actualMinutes > 0 && liveState.playedWithInjection;

  if (actualMinutes <= 0) {
    const oppProfile =
      liveState.opponentTacticalProfile ??
      params.opponentTacticalProfile ??
      fixture.opponentTacticalProfile ??
      inferOpponentTacticalProfile(opponent, params.opponentManager);
    liveState.playerStats.fatigueCost = 0;
    liveState.playerStats.rating = 6.0;
    liveState.tacticalDebrief = composeTacticalDebrief({
      fixture,
      homeGoals: liveState.homeScore,
      awayGoals: liveState.awayScore,
      playerStats: liveState.playerStats,
      player,
      opponentName: fixture.opponentName,
      opponentTacticalProfile: oppProfile,
      manager,
      selectionStatus: liveState.selectionStatus,
      activeInstruction: liveState.activeInstruction,
      tacticalMemory: liveState.tacticalMemory,
      extraTime: liveState.extraTimePlayed || undefined,
      penaltyShootout: liveState.penaltyShootout ?? undefined,
      winnerTeamId: liveState.winnerTeamId ?? undefined,
      manOfTheMatch: false,
    });
    liveState.finished = true;
    liveState.events.push({
      minute: matchEndMin,
      type: 'whistle',
      isKey: true,
      team: 'neutral',
      text:
        liveState.selectionStatus === 'suspended'
          ? `全场比赛结束！最终比分 ${liveState.homeScore}-${liveState.awayScore}，你本场因纪律停赛无法出场。`
          : liveState.selectionStatus === 'not_selected'
            ? `全场比赛结束！最终比分 ${liveState.homeScore}-${liveState.awayScore}，你本场未入选大名单。`
            : liveState.selectionStatus === 'injured_out'
              ? `全场比赛结束！最终比分 ${liveState.homeScore}-${liveState.awayScore}，你本场休战未登场。`
              : `全场比赛结束！最终比分 ${liveState.homeScore}-${liveState.awayScore}，你在替补席待命全场未获登场机会。`,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    });
    return liveState;
  }

  // Apply team result modifier to final rating
  const playerTeamId = fixture.isHome ? fixture.homeClubId : fixture.awayClubId;
  const wonViaShootout = Boolean(liveState.penaltyShootout && liveState.winnerTeamId === playerTeamId);
  const playerGoals = liveState.fixture.isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoals = liveState.fixture.isHome ? liveState.awayScore : liveState.homeScore;
  const resultAdj =
    playerGoals > oppGoals || wonViaShootout
      ? 0.35
      : playerGoals === oppGoals && !liveState.penaltyShootout
        ? 0.05
        : -0.25;
  const cleanSheetBonus =
    oppGoals === 0 && (player.position === 'GK' || POSITION_META[player.position].group === 'DEF')
      ? 0.45
      : 0;
  liveState.playerStats.rating = round1(
    clamp(liveState.playerStats.rating + resultAdj + cleanSheetBonus + bonuses.ratingMod * 0.5, 4.5, 10.0),
  );

  // Fatigue cost (includes tactical counter matrix & active instruction modifier)
  const oppProfile =
    liveState.opponentTacticalProfile ??
    params.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    inferOpponentTacticalProfile(opponent, params.opponentManager);
  const counterMods = computeTacticalCounterModifiers(
    oppProfile,
    player.roleId,
    manager.tacticalStyle,
  );
  const instMods = getTacticalInstructionModifiers(liveState.activeInstruction);
  const instFatigueBlend = liveState.activeInstruction
    ? 0.32 * instMods.fatigueMult + 0.68
    : 1.0;
  const styleFatigue = manager.tacticalStyle === 'gegenpress' ? 1.18 : 1.0;
  const maxFatigueCap = liveState.extraTimePlayed ? 36 : 28;
  liveState.playerStats.fatigueCost = round1(
    clamp(
      (actualMinutes / 90) *
        19 *
        styleFatigue *
        counterMods.fatigueMult *
        instFatigueBlend *
        (1 + bonuses.fatigueMod),
      4,
      maxFatigueCap,
    ),
  );
  if (liveState.playedWithInjection) {
    liveState.injuryExposureAccumulated = round2(
      (liveState.injuryExposureAccumulated ?? 0) + (actualMinutes / 90) * 0.65,
    );
  }

  // Record final trophy glory memory on winning a major final while participating
  if (isMajorFinalFixture(fixture) && liveState.winnerTeamId === playerTeamId && !isDismissed) {
    const isIntl =
      fixture.matchContext?.scope === 'international' ||
      fixture.competitionType === 'world_cup' ||
      fixture.competitionType === 'continental_cup';
    recordLiveMemory(
      liveState,
      player,
      isIntl ? 'international_glory' : 'final_winner',
      matchEndMin,
      `跟随球队捧起${fixture.competitionName}冠军奖杯（${liveState.homeScore}-${liveState.awayScore}${liveState.penaltyShootout ? `，点球 ${liveState.penaltyShootout.homePen}-${liveState.penaltyShootout.awayPen}` : ''}）！`,
      5,
    );
  }

  liveState.tacticalDebrief = composeTacticalDebrief({
    fixture,
    homeGoals: liveState.homeScore,
    awayGoals: liveState.awayScore,
    playerStats: liveState.playerStats,
    player,
    opponentName: fixture.opponentName,
    opponentTacticalProfile: oppProfile,
    manager,
    selectionStatus: liveState.selectionStatus,
    activeInstruction: liveState.activeInstruction,
    tacticalMemory: liveState.tacticalMemory,
    extraTime: liveState.extraTimePlayed || undefined,
    penaltyShootout: liveState.penaltyShootout ?? undefined,
    winnerTeamId: liveState.winnerTeamId ?? undefined,
  });

  liveState.finished = true;
  const penNote = liveState.penaltyShootout
    ? `（点球 ${liveState.penaltyShootout.homePen}-${liveState.penaltyShootout.awayPen}）`
    : liveState.extraTimePlayed
      ? '（加时）'
      : '';
  liveState.events.push({
    minute: matchEndMin,
    type: 'whistle',
    isKey: true,
    team: 'neutral',
    text: `全场比赛结束${penNote}！最终比分 ${liveState.homeScore}-${liveState.awayScore}，你的赛后评分为 ${liveState.playerStats.rating.toFixed(1)}。`,
    scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
  });

  return liveState;
}

export function dismissPlayerFromLiveMatch(
  liveState: LiveMatchState,
  player: PlayerState | undefined,
  minute: number,
  reason: string,
  isTwoYellow: boolean,
): void {
  if (liveState.dismissedAtMinute != null) return;
  const safeMinute = Math.max(getLastEventMinute(liveState), Math.max(1, Math.round(minute)));
  liveState.playerStats.redCard = true;
  liveState.dismissedAtMinute = safeMinute;
  liveState.exitedAt = safeMinute;
  liveState.momentsRemaining = [];
  liveState.playerStats.rating = round1(clamp(liveState.playerStats.rating - 0.85, 4.5, 10.0));

  const dismissalText = isTwoYellow
    ? `两黄变红！第 ${safeMinute} 分钟主裁判出示第二张黄牌随后红牌将你罚下！你不得不黯然离开球场！`
    : `红牌罚下！第 ${safeMinute} 分钟${reason}，主裁判直接亮出红牌将你驱逐出场！`;

  liveState.events.push({
    minute: safeMinute,
    type: 'card',
    isKey: true,
    team: 'player',
    text: dismissalText,
    scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
  });

  recordLiveMemory(
    liveState,
    player,
    'red_card_heartbreak',
    safeMinute,
    `${liveState.fixture.competitionName}对阵${liveState.fixture.opponentName}第 ${safeMinute} 分钟${isTwoYellow ? '两黄变红' : '直红'}离场！`,
    Math.min(5, Math.max(3, liveState.fixture.importance)) as 1 | 2 | 3 | 4 | 5,
  );
}

/**
 * Single authoritative domain mutator shared by manual choices and auto-skip.
 */
export function applyMomentOutcomeToLiveState(
  liveState: LiveMatchState,
  outcome: MomentOutcome,
  player?: PlayerState,
): void {
  const isHome = liveState.fixture.isHome;
  const stats = liveState.playerStats;

  if (outcome.scoreDeltaPlayerTeam !== 0) {
    if (isHome) liveState.homeScore = Math.max(0, liveState.homeScore + outcome.scoreDeltaPlayerTeam);
    else liveState.awayScore = Math.max(0, liveState.awayScore + outcome.scoreDeltaPlayerTeam);
  }
  if (outcome.scoreDeltaOpponentTeam !== 0) {
    if (isHome) liveState.awayScore = Math.max(0, liveState.awayScore + outcome.scoreDeltaOpponentTeam);
    else liveState.homeScore = Math.max(0, liveState.homeScore + outcome.scoreDeltaOpponentTeam);
  }

  if (outcome.goal) stats.goals += 1;
  if (outcome.assist) stats.assists += 1;
  if (outcome.keyPass) stats.keyPasses += 1;
  if (outcome.tackle) stats.tackles += 1;
  if (outcome.save) stats.saves += 1;
  if (outcome.yellowCard) stats.yellowCards += 1;

  stats.rating = round1(clamp(stats.rating + outcome.ratingDelta, 4.5, 10.0));
  liveState.pendingTrustDelta = (liveState.pendingTrustDelta ?? 0) + outcome.trustDelta;
  liveState.pendingMoraleDelta = (liveState.pendingMoraleDelta ?? 0) + outcome.moraleDelta;
  liveState.injuryExposureAccumulated = round2(
    (liveState.injuryExposureAccumulated ?? 0) + Math.max(0, outcome.injuryExposure),
  );

  if (outcome.traitXpId && outcome.traitXpAmount && outcome.traitXpAmount > 0) {
    const canonicalId = normalizeTraitId(outcome.traitXpId);
    if (!liveState.pendingTraitXp) liveState.pendingTraitXp = [];
    liveState.pendingTraitXp.push({ traitId: canonicalId, amount: outcome.traitXpAmount });
  }

  if (player && outcome.moraleDelta !== 0) {
    player.morale = clamp(player.morale + outcome.moraleDelta, 0, 100);
  }

  // Two yellow cards or straight red triggers immediate dismissal
  if ((stats.yellowCards >= 2 || stats.redCard) && liveState.dismissedAtMinute == null) {
    dismissPlayerFromLiveMatch(
      liveState,
      player,
      liveState.minute,
      '危险犯规',
      stats.yellowCards >= 2,
    );
  }
}

export function resolveKeyMomentChoice(
  liveState: LiveMatchState,
  choiceId: string,
  player: PlayerState,
  rng: SeededRNG,
): KeyMomentResolution {
  const prompt = liveState.pendingMoment;
  if (!prompt) {
    throw new Error('resolveKeyMomentChoice called when no pendingMoment exists');
  }
  const choice = prompt.choices.find((c) => c.id === choiceId) ?? prompt.choices[0];

  // Deterministic handler for mid-match manager tactical instructions (#53)
  if (prompt.id.startsWith('inst_')) {
    const mappedInstruction: TacticalInstructionChoice =
      choice.id === 'inst_obey_defend'
        ? 'obey_defend'
        : choice.id === 'inst_high_press'
          ? 'high_press'
          : 'hold_counter';
    liveState.activeInstruction = mappedInstruction;

    const outcome: MomentOutcome = {
      scoreDeltaPlayerTeam: 0,
      scoreDeltaOpponentTeam: 0,
      ratingDelta: choice.onSuccess.ratingDelta,
      trustDelta: choice.onSuccess.trustDelta,
      moraleDelta: choice.onSuccess.moraleDelta,
      injuryExposure: 0,
    };
    applyMomentOutcomeToLiveState(liveState, outcome, player);
    liveState.decisionOutcomes.push(`${prompt.minute}' ${choice.label} → 已执行`);

    const instEvent: LiveMatchEvent = {
      minute: Math.max(getLastEventMinute(liveState), prompt.minute),
      type: 'commentary',
      isKey: true,
      team: 'player',
      text: choice.onSuccess.commentary,
      scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
    };
    liveState.events.push(instEvent);
    liveState.pendingMoment = null;

    return {
      success: true,
      choice,
      event: instEvent,
      ratingDelta: choice.onSuccess.ratingDelta,
      trustDelta: choice.onSuccess.trustDelta,
      moraleDelta: choice.onSuccess.moraleDelta,
      injuryRiskTriggered: false,
      traitEvolution: null,
    };
  }

  const isFinalPenPrompt = prompt.id.startsWith('pen88_');
  const isDelegatedPen = isFinalPenPrompt && choice.id === 'pen_delegate_captain';
  const success = rng.chance(choice.internalSuccessProb);
  const stats = liveState.playerStats;

  let ratingDelta = 0;
  let trustDelta = 0;
  let moraleDelta = 0;
  let injuryRiskTriggered = false;
  let traitEvolution: TraitEvolutionResult | null = null;
  let eventType: LiveMatchEvent['type'] = 'chance';
  let team: LiveMatchEvent['team'] = 'player';
  let commentary = '';

  const outcome: MomentOutcome = {
    scoreDeltaPlayerTeam: 0,
    scoreDeltaOpponentTeam: 0,
    ratingDelta: 0,
    trustDelta: 0,
    moraleDelta: 0,
    injuryExposure: 0,
  };

  if (success) {
    const o = choice.onSuccess;
    ratingDelta = o.ratingDelta;
    trustDelta = o.trustDelta;
    moraleDelta = o.moraleDelta;
    commentary = o.commentary;

    outcome.ratingDelta = o.ratingDelta;
    outcome.trustDelta = o.trustDelta;
    outcome.moraleDelta = o.moraleDelta;

    if (isDelegatedPen) {
      // Captain scores the penalty: team score rises, player personal goals do NOT rise!
      outcome.scoreDeltaPlayerTeam = 1;
      eventType = 'goal';
    } else if (o.goal) {
      outcome.goal = true;
      outcome.scoreDeltaPlayerTeam = 1;
      stats.xg = round2(stats.xg + (isFinalPenPrompt ? 0.78 : rng.range(0.28, 0.55)));
      eventType = 'goal';
    } else if (o.assist) {
      outcome.assist = true;
      outcome.keyPass = true;
      outcome.scoreDeltaPlayerTeam = 1;
      stats.xa = round2(stats.xa + rng.range(0.22, 0.45));
      eventType = 'goal';
    } else if (o.save) {
      outcome.save = true;
      if (o.keyPass) outcome.keyPass = true;
      eventType = 'save';
    } else if (o.tackle) {
      outcome.tackle = true;
      if (o.keyPass) outcome.keyPass = true;
      eventType = 'commentary';
    } else if (o.keyPass) {
      outcome.keyPass = true;
      stats.xa = round2(stats.xa + 0.14);
      eventType = 'chance';
    }

    if (o.traitXpId) {
      const canonicalTraitId = normalizeTraitId(o.traitXpId);
      const xpAmt = rng.int(16, 28);
      outcome.traitXpId = canonicalTraitId;
      outcome.traitXpAmount = xpAmt;
      const evo = awardTraitXp(player, canonicalTraitId, xpAmt);
      if (evo.found) traitEvolution = evo;
    }
  } else {
    const o = choice.onFailure;
    ratingDelta = o.ratingDelta;
    trustDelta = o.trustDelta;
    moraleDelta = o.moraleDelta;
    commentary = o.commentary;
    team = o.concede ? 'opponent' : 'player';

    outcome.ratingDelta = o.ratingDelta;
    outcome.trustDelta = o.trustDelta;
    outcome.moraleDelta = o.moraleDelta;

    if (o.concede) {
      outcome.scoreDeltaOpponentTeam = 1;
      eventType = 'goal';
    }
    if (o.yellowCard) {
      outcome.yellowCard = true;
      eventType = 'card';
    }
    if (o.injuryRisk) {
      injuryRiskTriggered = true;
      outcome.injuryExposure = choice.signatureTraitId === 'fierce_pressing' ? 0.55 : 0.35;
    }
  }

  const hadUnredeemedMiss =
    isFinalPenPrompt && !isDelegatedPen && success
      ? summarizeCareerMemories(player.careerMemories).hasUnredeemedPenaltyMiss
      : false;

  applyMomentOutcomeToLiveState(liveState, outcome, player);

  if (isFinalPenPrompt && !isDelegatedPen && isTrueSingleLegFinal(liveState.fixture)) {
    if (success) {
      if (hadUnredeemedMiss) {
        recordLiveMemory(
          liveState,
          player,
          'penalty_redemption',
          prompt.minute,
          `${liveState.fixture.competitionName}决赛第 ${prompt.minute} 分钟罚进点球，完成自我救赎！`,
          5,
        );
      }
      recordLiveMemory(
        liveState,
        player,
        'final_winner',
        prompt.minute,
        `${liveState.fixture.competitionName}决赛第 ${prompt.minute} 分钟主罚命中（${liveState.homeScore}-${liveState.awayScore}）！`,
        5,
      );
    } else {
      recordLiveMemory(
        liveState,
        player,
        'penalty_miss',
        prompt.minute,
        `${liveState.fixture.competitionName}决赛第 ${prompt.minute} 分钟罚失点球！`,
        5,
      );
    }
  }

  // Straight red risk on reckless failed sliding tackle (when not already dismissed by 2nd yellow)
  if (
    !success &&
    choice.id === 'sliding_tackle' &&
    liveState.dismissedAtMinute == null &&
    rng.chance(0.08)
  ) {
    dismissPlayerFromLiveMatch(
      liveState,
      player,
      prompt.minute,
      '背后凶狠飞铲',
      false,
    );
  }

  const outcomeTag = `${prompt.minute}' ${choice.label} → ${success ? '成功' : '失手'}`;
  liveState.decisionOutcomes.push(outcomeTag);

  if (prompt.id.startsWith('km_')) {
    liveState.tacticalMemory = updateTacticalMemoryAfterChoice(liveState.tacticalMemory, {
      minute: prompt.minute,
      choiceId: choice.id,
      styleTag: choice.styleTag,
      posGroup: POSITION_META[player.position].group,
      succeeded: success,
      isCounterFeint: Boolean(choice.isCounterFeint),
      opponentName: liveState.fixture.opponentName,
    });
  }

  // Deduplicate repeated key-moment commentary if the player chooses the same action multiple times
  if (liveState.events.some((e) => e.text === commentary)) {
    const altPool = success
      ? eventType === 'goal'
        ? [
            `再次建功！你在关键时刻冷静处理，皮球稳稳滚入网窝！`,
            `无与伦比的终结嗅觉！你抓住稍纵即逝的机会再次改写比分！`,
            `看台瞬间陷入狂热！你的果断决定又一次撕开了对手防线！`,
          ]
        : eventType === 'save'
          ? [
              `又是神勇化解！你的门前专注度令人叹服，球门依然固若金汤！`,
              `你再次抢先判断出射门线路，稳稳将这次威胁化解！`,
            ]
          : [
              `你的决定再度奏效，稳稳帮助球队延续了场上主动权！`,
              `冷静而高效的执行！你再一次在高压下做出了正确处理！`,
            ]
      : eventType === 'goal'
        ? [
            `防线没能顶住第二波冲击，对手抓住了这次致命空当完成破门。`,
            `这次判断略有偏差，对方趁乱把球送入球门。`,
          ]
        : eventType === 'card'
          ? [
              `你的动作慢了半拍再次被裁判盯上，哨声响起出示黄牌！`,
              `激烈的对抗中犯规稍显鲁莽，主裁判果断出牌警告。`,
            ]
          : [
              `这次处理稍欠运气，皮球再次被对手防线惊险化解！`,
              `对手这一次早有防备，成功干扰了你的出手节奏。`,
              `差之毫厘！你的果敢尝试没能逃过对方门将与后卫的联手封堵。`,
            ];
    commentary = pickUniqueCommentary(altPool, liveState, rng);
  }

  const event: LiveMatchEvent = {
    minute: Math.max(getLastEventMinute(liveState), prompt.minute),
    type: eventType,
    isKey: true,
    team,
    text: commentary,
    scoreSnapshot: formatScoreSnapshot(liveState.homeScore, liveState.awayScore),
  };
  liveState.events.push(event);
  liveState.pendingMoment = null;

  return {
    success,
    choice,
    event,
    ratingDelta,
    trustDelta,
    moraleDelta,
    injuryRiskTriggered,
    traitEvolution,
  };
}

/**
 * Anti-cheat choice selector for auto-skip:
 * Strictly driven by player personality & AutoPlayStyle — NEVER reads internalSuccessProb or mindGameTag!
 */
export function pickAutoPlayChoice(
  choices: KeyMomentChoice[],
  player: PlayerState,
  autoPlayStyle: AutoPlayStyle = 'balanced',
  rng?: SeededRNG,
): KeyMomentChoice {
  const composureNorm = (player.mental.composure - 50) / 50;
  const ambitionNorm = (player.mental.ambition - 50) / 50;
  const tempNorm = (player.mental.temperament - 50) / 50;

  let bestChoice = choices[0];
  let bestScore = -Infinity;

  for (const ch of choices) {
    let score = 0;
    const isSafe =
      ch.id.includes('safe') ||
      ch.id.includes('jockey') ||
      ch.id.includes('hold_line') ||
      ch.id.includes('square_assist') ||
      ch.styleTag.includes('稳') ||
      ch.styleTag.includes('团队') ||
      ch.styleTag.includes('冷静');
    const isCreative =
      ch.id.startsWith('feint_') ||
      ch.id.includes('killer') ||
      ch.id.includes('curled') ||
      ch.id.includes('beat_press') ||
      ch.id.includes('round_keeper') ||
      ch.id.includes('chip') ||
      ch.id.includes('knuckle') ||
      ch.id.includes('long_switch') ||
      ch.styleTag.includes('大师') ||
      ch.styleTag.includes('优雅') ||
      ch.styleTag.includes('灵动');
    const isAggressive =
      ch.id.includes('power') ||
      ch.id.includes('sliding') ||
      ch.id.includes('rush_out') ||
      ch.id.includes('press') ||
      ch.id.includes('rocket') ||
      ch.id.includes('overtake') ||
      ch.id.includes('edge_shot') ||
      ch.styleTag.includes('重炮') ||
      ch.styleTag.includes('铁血') ||
      ch.styleTag.includes('激进');

    const hasRisk = Boolean(ch.riskWarning);
    const sigBonus =
      ch.signatureTraitStage === 3 ? 2.4 : ch.signatureTraitStage === 2 ? 1.5 : 0;

    if (autoPlayStyle === 'cautious') {
      if (isSafe) score += 3.0;
      if (hasRisk) score -= 2.2;
      if (isAggressive) score -= 1.2;
      score += composureNorm * 0.8 + sigBonus * 0.4;
    } else if (autoPlayStyle === 'creative') {
      if (isCreative) score += 3.0;
      if (ch.onSuccess.assist || ch.onSuccess.keyPass) score += 1.0;
      score += sigBonus * 1.1 + ambitionNorm * 0.6;
    } else if (autoPlayStyle === 'aggressive') {
      if (isAggressive) score += 3.0;
      if (ch.onSuccess.goal) score += 1.2;
      if (hasRisk) score += 0.3;
      score += ambitionNorm * 0.9 - tempNorm * 0.5 + sigBonus * 0.8;
    } else {
      // balanced
      if (isSafe) score += 1.2 + composureNorm * 0.6;
      if (isCreative) score += 1.0 + composureNorm * 0.4;
      if (isAggressive) score += 0.8 + ambitionNorm * 0.5;
      if (hasRisk) score -= 0.7;
      score += sigBonus * 0.95;
    }

    if (rng) {
      score += rng.range(-0.35, 0.35);
    }

    if (score > bestScore) {
      bestScore = score;
      bestChoice = ch;
    }
  }

  return bestChoice;
}

export function buildMatchResultFromLiveState(
  liveState: LiveMatchState,
  player: PlayerState,
  rng: SeededRNG,
): MatchResult {
  // Idempotent guard: generate FT result & Man of the Match exactly once
  if (liveState.finalResult) {
    return liveState.finalResult;
  }

  const playerGoals = liveState.fixture.isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoals = liveState.fixture.isHome ? liveState.awayScore : liveState.homeScore;
  const manOfTheMatch =
    liveState.playerStats.minutes > 0 &&
    !liveState.playerStats.redCard &&
    liveState.playerStats.rating >= 7.6 &&
    playerGoals >= oppGoals &&
    rng.chance(clamp((liveState.playerStats.rating - 7.1) * 0.45, 0.2, 0.94));

  const tacticalDebrief =
    liveState.tacticalDebrief ??
    composeTacticalDebrief({
      fixture: liveState.fixture,
      homeGoals: liveState.homeScore,
      awayGoals: liveState.awayScore,
      playerStats: liveState.playerStats,
      player,
      opponentName: liveState.fixture.opponentName,
      opponentTacticalProfile:
        liveState.opponentTacticalProfile ?? liveState.fixture.opponentTacticalProfile ?? null,
      manager: null,
      selectionStatus: liveState.selectionStatus,
      activeInstruction: liveState.activeInstruction,
      tacticalMemory: liveState.tacticalMemory,
      extraTime: liveState.extraTimePlayed || undefined,
      penaltyShootout: liveState.penaltyShootout ?? undefined,
      winnerTeamId: liveState.winnerTeamId ?? undefined,
      manOfTheMatch,
    });

  const result: MatchResult = {
    homeGoals: liveState.homeScore,
    awayGoals: liveState.awayScore,
    extraTime: liveState.extraTimePlayed || undefined,
    penaltyShootout: liveState.penaltyShootout ?? undefined,
    winnerTeamId: liveState.winnerTeamId ?? undefined,
    playerStats: { ...liveState.playerStats },
    manOfTheMatch,
    summaryLine: computeSummaryLine(
      liveState.fixture,
      liveState.homeScore,
      liveState.awayScore,
      liveState.playerStats,
      player,
      manOfTheMatch,
    ),
    tacticalDebrief,
  };

  liveState.tacticalDebrief = tacticalDebrief;
  liveState.finalResult = result;
  return result;
}

export function finishLiveMatchImmediately(
  liveState: LiveMatchState,
  params: LiveMatchParams,
  autoPlayStyle: AutoPlayStyle = 'balanced',
): MatchResult {
  // If user skips past pre-match dilemma, resolve safely using the window planner
  if (liveState.pendingPreMatchDilemma) {
    applyLiveMatchMedicalDecision(
      liveState,
      autoPlayStyle === 'cautious' ? 'rest' : 'bench',
      params.rng,
    );
  }

  let guard = 0;
  while (!liveState.finished && guard < 120) {
    guard += 1;
    if (liveState.pendingMoment) {
      const picked = pickAutoPlayChoice(
        liveState.pendingMoment.choices,
        params.player,
        autoPlayStyle,
        params.rng,
      );
      resolveKeyMomentChoice(liveState, picked.id, params.player, params.rng);
    } else {
      stepLiveMatch(liveState, params);
    }
  }

  return buildMatchResultFromLiveState(liveState, params.player, params.rng);
}
