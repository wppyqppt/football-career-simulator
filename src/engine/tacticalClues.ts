// ============================================================================
// Pure TypeScript Module: Tactical Context Clues & Post-Match Tactical Debrief
// Zero React/DOM dependencies — Zero RNG consumption — Zero state mutation
// Enforces Invariants #85 (Fog of War & Zero Drift), #86 (Honest 0-Min Debrief),
// and #87 (Strict International / Club Isolation)
// ============================================================================

import type {
  LiveMatchState,
  ManagerEntity,
  MatchFixture,
  MatchSelectionStatus,
  MatchTacticalMemory,
  OpponentTacticalProfile,
  PlayerMatchStats,
  PlayerState,
  TacticalClueTone,
  TacticalContextClue,
  TacticalInstructionChoice,
} from './types';
import { TACTICAL_STYLE_LABELS } from './constants';
import { safeGet } from './safeLookup';
import { TRAITS_MAP, canonicalizeTraitId } from '../data/rolesAndTraits';
import { buildMindGameContextClue, buildMindGameDebriefSentence } from './tacticalMindGames';

// ============================================================================
// Public Parameter Interfaces
// ============================================================================

export interface TacticalClueParams {
  player: Pick<PlayerState, 'medical' | 'traits'>;
  fixture: MatchFixture;
  liveState: Pick<
    LiveMatchState,
    | 'homeScore'
    | 'awayScore'
    | 'minute'
    | 'opponentTacticalProfile'
    | 'activeInstruction'
    | 'extraTimePlayed'
    | 'playerStats'
    | 'selectionStatus'
    | 'tacticalMemory'
  >;
  opponentTacticalProfile?: OpponentTacticalProfile | null;
  /** Club manager metadata — strictly ignored for international fixtures (#87). */
  manager?: Pick<ManagerEntity, 'name' | 'tacticalStyle'> | null;
  opponentName?: string;
  promptKind?: 'moment' | 'instruction' | 'final_penalty';
}

export interface TacticalDebriefParams {
  fixture: MatchFixture;
  homeGoals: number;
  awayGoals: number;
  playerStats: PlayerMatchStats;
  player: Pick<PlayerState, 'position' | 'roleId' | 'nationality'>;
  opponentName?: string;
  opponentTacticalProfile?: OpponentTacticalProfile | null;
  /** Club manager metadata — strictly ignored for international fixtures (#87). */
  manager?: Pick<ManagerEntity, 'name' | 'tacticalStyle'> | null;
  selectionStatus?: MatchSelectionStatus;
  activeInstruction?: TacticalInstructionChoice | null;
  tacticalMemory?: MatchTacticalMemory | null;
  extraTime?: boolean;
  penaltyShootout?: { homePen: number; awayPen: number } | null;
  winnerTeamId?: string | null;
  manOfTheMatch?: boolean;
}

// ============================================================================
// Qualitative Label Dictionaries (Strictly Zero Percentages / Hidden Stats)
// ============================================================================

const OPP_TACTICAL_PROFILE_META: Record<
  OpponentTacticalProfile,
  { tag: string; label: string; clueText: string; tone: TacticalClueTone }
> = {
  gegenpress: {
    tag: '高位逼抢',
    label: '高位逼抢',
    clueText: '对手前场压迫凶猛，一脚出球或直击身后更容易化解围抢。',
    tone: 'amber',
  },
  catenaccio: {
    tag: '密集防守',
    label: '密集防守',
    clueText: '对手三条线回收紧凑，拉开宽度与耐心渗透更易撕开防线。',
    tone: 'sky',
  },
  high_line: {
    tag: '激进高位线',
    label: '激进高位线',
    clueText: '对手防线压得靠前，纵深反越位与边路冲刺威胁更大。',
    tone: 'emerald',
  },
  wing_play: {
    tag: '两翼冲击',
    label: '两翼冲击',
    clueText: '对手频繁走边传中，边路协防与禁区保护尤为关键。',
    tone: 'amber',
  },
  balanced: {
    tag: '均势对抗',
    label: '均势对抗',
    clueText: '对手阵型攻守均衡，局势更取决于临场处理与个人执行。',
    tone: 'sky',
  },
};

const INSTRUCTION_CLUE_META: Record<
  TacticalInstructionChoice,
  { tag: string; text: string; debriefLabel: string; tone: TacticalClueTone }
> = {
  obey_defend: {
    tag: '稳守指令',
    text: '当前正在执行回防稳守部署，优先保护禁区与减少失误。',
    debriefLabel: '回防稳守',
    tone: 'sky',
  },
  hold_counter: {
    tag: '反击待命',
    text: '当前保留反击站位，等待对手压上后的转换空间。',
    debriefLabel: '保留反击站位',
    tone: 'emerald',
  },
  high_press: {
    tag: '高压指令',
    text: '当前处于主动高位逼抢节奏，机会增多但体能损耗偏高。',
    debriefLabel: '主动高位逼抢',
    tone: 'amber',
  },
};

// ============================================================================
// Internal Pure Helpers
// ============================================================================

function getSafeOppProfileMeta(
  profile: unknown,
): { tag: string; label: string; clueText: string; tone: TacticalClueTone } | null {
  return safeGet(OPP_TACTICAL_PROFILE_META, profile) ?? null;
}

function getSafeInstructionMeta(
  instruction: unknown,
): { tag: string; text: string; debriefLabel: string; tone: TacticalClueTone } | null {
  return safeGet(INSTRUCTION_CLUE_META, instruction) ?? null;
}

function isInternationalFixture(
  fixture: Pick<MatchFixture, 'competitionType' | 'matchContext'>,
): boolean {
  return (
    fixture.matchContext?.scope === 'international' ||
    fixture.competitionType === 'world_cup' ||
    fixture.competitionType === 'continental_cup'
  );
}

function getBestSignatureTrait(
  traits: PlayerState['traits'] | undefined,
): { id: string; name: string; stage: 2 | 3 } | null {
  if (!traits || traits.length === 0) return null;
  let best: { id: string; name: string; stage: 2 | 3 } | null = null;
  for (const t of traits) {
    if (!t || typeof t.id !== 'string' || t.stage < 2) continue;
    const canonical = canonicalizeTraitId(t.id);
    const def = safeGet(TRAITS_MAP, canonical);
    if (!def || def.category === 'negative') continue;
    const stage: 2 | 3 = t.stage === 3 ? 3 : 2;
    if (!best || stage > best.stage) {
      best = { id: canonical, name: def.name, stage };
    }
  }
  return best;
}

function isAbsentStatus(
  stats: PlayerMatchStats,
  selectionStatus?: MatchSelectionStatus,
): boolean {
  return (
    stats.minutes <= 0 ||
    selectionStatus === 'suspended' ||
    selectionStatus === 'not_selected' ||
    selectionStatus === 'injured_out'
  );
}

function resolveTeamOutcomePhrase(params: {
  fixture: MatchFixture;
  homeGoals: number;
  awayGoals: number;
  extraTime?: boolean;
  penaltyShootout?: { homePen: number; awayPen: number } | null;
  winnerTeamId?: string | null;
}): string {
  const { fixture, homeGoals, awayGoals, extraTime, penaltyShootout, winnerTeamId } = params;
  const playerTeamId = fixture.isHome ? fixture.homeClubId : fixture.awayClubId;
  const playerGoals = fixture.isHome ? homeGoals : awayGoals;
  const oppGoals = fixture.isHome ? awayGoals : homeGoals;
  const scoreStr = `${homeGoals}-${awayGoals}`;

  if (penaltyShootout) {
    const penStr = `点球 ${penaltyShootout.homePen}-${penaltyShootout.awayPen}`;
    const wonPens = winnerTeamId
      ? winnerTeamId === playerTeamId
      : fixture.isHome
        ? penaltyShootout.homePen > penaltyShootout.awayPen
        : penaltyShootout.awayPen > penaltyShootout.homePen;
    return `${scoreStr}（加时，${penStr}）${wonPens ? '险胜' : '惜败'}`;
  }

  const etNote = extraTime ? '（加时）' : '';
  if (playerGoals > oppGoals) return `${scoreStr}${etNote}取胜`;
  if (playerGoals < oppGoals) return `${scoreStr}${etNote}落败`;
  return `${scoreStr}${etNote}战平`;
}

// ============================================================================
// 1. Pre-Decision Tactical Context Clues (2–3 items, zero RNG, fog-of-war safe)
// ============================================================================

export function buildMatchContextClues(params: TacticalClueParams): TacticalContextClue[] {
  const { player, fixture, liveState, promptKind = 'moment' } = params;
  const isIntl = isInternationalFixture(fixture);
  const oppName = params.opponentName || fixture.opponentName;
  const minute = liveState.minute ?? 0;
  const oppProfile: OpponentTacticalProfile =
    params.opponentTacticalProfile ??
    liveState.opponentTacticalProfile ??
    fixture.opponentTacticalProfile ??
    'balanced';

  const clues: TacticalContextClue[] = [];
  const seenIds = new Set<string>();
  const pushClue = (clue: TacticalContextClue): void => {
    if (seenIds.has(clue.id) || clues.length >= 3) return;
    seenIds.add(clue.id);
    clues.push(clue);
  };

  // 1. Final penalty high-stakes cue
  if (promptKind === 'final_penalty') {
    pushClue({
      id: 'final_penalty_stakes',
      tag: '决胜点球',
      text: `终场前的十二码点对决，面对${oppName}，此刻冷静与心理博弈决定归属。`,
      tone: 'crimson',
    });
  }

  // 2. Own yellow card warning (strictly real observable fact)
  if ((liveState.playerStats?.yellowCards ?? 0) >= 1) {
    pushClue({
      id: 'own_yellow_warning',
      tag: '染黄警告',
      text: '你已身背黄牌，再次莽撞犯规将面临两黄变红的风险。',
      tone: 'crimson',
    });
  }

  // 2.5. Wave 11 in-match tactical mind-game clue (moment prompts only, strictly zero %)
  if (promptKind === 'moment') {
    const mindGameClue = buildMindGameContextClue(liveState.tacticalMemory, minute, oppName);
    if (mindGameClue) {
      pushClue(mindGameClue);
    }
  }

  // 3. Opponent tactical profile (always truthful & actionable, safe against malformed persisted values)
  const profileMeta = getSafeOppProfileMeta(oppProfile) ?? OPP_TACTICAL_PROFILE_META.balanced;
  const safeProfileKey = getSafeOppProfileMeta(oppProfile) ? oppProfile : 'balanced';
  pushClue({
    id: `opp_profile_${safeProfileKey}`,
    tag: profileMeta.tag,
    text: profileMeta.clueText,
    tone: profileMeta.tone,
  });

  // 4. Stamina red/amber threshold (no percentage numbers)
  const baseCondition = player.medical?.condition ?? 80;
  const fatigueCost = liveState.playerStats?.fatigueCost ?? 0;
  const effectiveEnergy = baseCondition - fatigueCost;
  if (baseCondition < 48 || effectiveEnergy < 30 || fatigueCost >= 22) {
    pushClue({
      id: 'stamina_red_line',
      tag: '体能红线',
      text: '体能已逼近临界点，高强度冲刺与对抗动作需格外谨慎。',
      tone: 'crimson',
    });
  } else if (baseCondition < 65 || effectiveEnergy < 50 || fatigueCost >= 15) {
    pushClue({
      id: 'stamina_amber_line',
      tag: '体能预警',
      text: '体能储备有所下滑，后续处理球宜兼顾节奏与节省消耗。',
      tone: 'amber',
    });
  }

  // 5. Active live tactical instruction (never references club manager in intl matches #87; safe lookup R5-01)
  const instMeta = getSafeInstructionMeta(liveState.activeInstruction);
  if (instMeta) {
    pushClue({
      id: `active_inst_${liveState.activeInstruction}`,
      tag: instMeta.tag,
      text: instMeta.text,
      tone: instMeta.tone,
    });
  }

  // 6. Score margin & clock / extra time pressure
  const playerGoals = fixture.isHome ? liveState.homeScore : liveState.awayScore;
  const oppGoals = fixture.isHome ? liveState.awayScore : liveState.homeScore;
  const diff = playerGoals - oppGoals;

  if (liveState.extraTimePlayed || minute > 90) {
    pushClue({
      id: 'extra_time_pressure',
      tag: '加时鏖战',
      text: '比赛进入加时阶段，每一次失误或闪光都可能一锤定音。',
      tone: 'crimson',
    });
  } else if (minute >= 75) {
    if (diff < 0) {
      pushClue({
        id: 'late_trailing',
        tag: '末段追分',
        text: '时间所剩无几且比分落后，球队急需高效出手撕开缺口。',
        tone: 'crimson',
      });
    } else if (diff > 0) {
      pushClue({
        id: 'late_leading',
        tag: '末段守成',
        text: '比赛临近尾声且手握领先，稳妥处理球权尤为重要。',
        tone: 'emerald',
      });
    } else {
      pushClue({
        id: 'late_level',
        tag: '绝杀窗口',
        text: '末段仍处平局僵持，沉着一击或许就能改变全场结局。',
        tone: 'amber',
      });
    }
  } else if (diff <= -2) {
    pushClue({
      id: 'score_deficit',
      tag: '逆风局面',
      text: '当前处于两球以上落后，需要更果断的进攻推进扳回势头。',
      tone: 'crimson',
    });
  } else if (diff >= 2) {
    pushClue({
      id: 'score_cushion',
      tag: '两球领先',
      text: '球队已确立两球以上优势，控制节奏可减少无谓消耗。',
      tone: 'emerald',
    });
  }

  // 7. Player Stage 2 / Stage 3 signature or mastery trait
  const sigTrait = getBestSignatureTrait(player.traits);
  if (sigTrait) {
    pushClue({
      id: `trait_stage_${sigTrait.id}`,
      tag: sigTrait.stage === 3 ? '化境绝学' : '招牌武器',
      text:
        sigTrait.stage === 3
          ? `「${sigTrait.name}」已达化境，高压时刻可凭专属动作改写局势。`
          : `「${sigTrait.name}」已成招牌，遇到合适空当可主动施展。`,
      tone: sigTrait.stage === 3 ? 'emerald' : 'sky',
    });
  }

  // 8. Venue / match nature (guarantees at least 2 clues even in calm early league minutes)
  if (isIntl) {
    pushClue({
      id: 'venue_international',
      tag: '国际赛场',
      text: `${fixture.competitionName}${fixture.roundName}胜负立判，每个回合都牵动国家队前景。`,
      tone: 'sky',
    });
  } else if (fixture.isDerby) {
    pushClue({
      id: 'venue_derby',
      tag: '德比鏖战',
      text: '德比死敌交锋火药味十足，场上情绪容易放大每一次对抗尺度。',
      tone: 'amber',
    });
  } else if (fixture.isHome) {
    pushClue({
      id: 'venue_home',
      tag: '主场作战',
      text: '现场球迷助威声势强劲，主动推进更容易带动全队节奏。',
      tone: 'emerald',
    });
  } else {
    pushClue({
      id: 'venue_away',
      tag: '客场挑战',
      text: '客场氛围充满压力，保持耐心与防守专注更为关键。',
      tone: 'sky',
    });
  }

  return clues;
}

// ============================================================================
// 2. Post-Match Tactical Debrief (1 sentence, honest 0-min, intl isolated)
// ============================================================================

export function composeTacticalDebrief(params: TacticalDebriefParams): string {
  const {
    fixture,
    homeGoals,
    awayGoals,
    playerStats,
    player,
    selectionStatus,
    activeInstruction,
    extraTime,
    penaltyShootout,
    winnerTeamId,
    manOfTheMatch,
  } = params;

  const isIntl = isInternationalFixture(fixture);
  const oppName = params.opponentName || fixture.opponentName;
  const oppProfile = params.opponentTacticalProfile ?? fixture.opponentTacticalProfile ?? null;
  const oppProfileLabel = getSafeOppProfileMeta(oppProfile)?.label ?? null;
  const outcomePhrase = resolveTeamOutcomePhrase({
    fixture,
    homeGoals,
    awayGoals,
    extraTime,
    penaltyShootout,
    winnerTeamId,
  });

  // Strict international isolation (#87): NEVER read club manager name/style on intl matches
  const clubManager = isIntl ? null : params.manager ?? null;
  const clubStyleLabel = clubManager
    ? safeGet(TACTICAL_STYLE_LABELS, clubManager.tacticalStyle) ?? null
    : null;

  // Honest sideline / absence debrief (#86, #87): never fabricate on-pitch play
  if (isAbsentStatus(playerStats, selectionStatus)) {
    const contextPrefix = isIntl
      ? `国家队${fixture.competitionName}${fixture.roundName}对阵${oppName}`
      : oppProfileLabel
        ? `本场面对采用${oppProfileLabel}的${oppName}`
        : `本场对阵${oppName}`;

    const absencePhrase =
      selectionStatus === 'suspended'
        ? '你因纪律停赛缺席，未参与场上战术执行'
        : selectionStatus === 'not_selected'
          ? '你未入选本场大名单，未参与场上战术执行'
          : selectionStatus === 'injured_out'
            ? '你因伤停休战未获登场，只能在场边关注球队'
            : '你全场待命未获登场机会，只能在场边见证球队';

    return `${contextPrefix}，${absencePhrase}，球队最终以 ${outcomePhrase}。`;
  }

  // Normal on-pitch appearance debrief
  const oppGoals = fixture.isHome ? awayGoals : homeGoals;
  const entryLabel = playerStats.started ? '首发' : '替补';
  const durationLabel = `${entryLabel}${playerStats.minutes}分钟`;

  const highlights: string[] = [];
  if (playerStats.goals >= 3) highlights.push(`攻入${playerStats.goals}球`);
  else if (playerStats.goals === 2) highlights.push('梅开二度');
  else if (playerStats.goals === 1) highlights.push('打入1球');

  if (playerStats.assists >= 2) highlights.push(`送出${playerStats.assists}次助攻`);
  else if (playerStats.assists === 1) highlights.push('贡献1次助攻');

  if (player.position === 'GK') {
    if (oppGoals === 0) highlights.push(`完成零封（${playerStats.saves}次扑救）`);
    else if (playerStats.saves > 0) highlights.push(`做出${playerStats.saves}次扑救`);
  } else if (highlights.length === 0) {
    if (playerStats.tackles >= 3) highlights.push(`贡献${playerStats.tackles}次抢断`);
    else if (playerStats.keyPasses >= 2) highlights.push(`送出${playerStats.keyPasses}次关键传球`);
  }

  if (playerStats.redCard) {
    highlights.push('染红离场');
  } else if (playerStats.yellowCards > 0) {
    highlights.push('领到黄牌');
  }
  if (manOfTheMatch && !playerStats.redCard) {
    highlights.push('当选全场最佳');
  }

  const contribText = highlights.length > 0 ? highlights.join('、') : '稳健执行场上分工';
  const debriefInstMeta = getSafeInstructionMeta(activeInstruction);
  const instNote = debriefInstMeta ? `并执行${debriefInstMeta.debriefLabel}` : '';
  const ratingText = `评分 ${playerStats.rating.toFixed(1)}`;
  const mindGameClause = buildMindGameDebriefSentence(params.tacticalMemory, oppName);
  const mindGameSuffix = mindGameClause ?? '';

  if (isIntl) {
    const intlPrefix = `国家队${fixture.competitionName}${fixture.roundName}对阵${oppName}`;
    return `${intlPrefix}，你${durationLabel}${instNote}，${contribText}，${ratingText}，球队最终以 ${outcomePhrase}。${mindGameSuffix}`;
  }

  const tacticPart = oppProfileLabel
    ? `面对采用${oppProfileLabel}的${oppName}`
    : `面对${oppName}`;
  const stylePart = clubStyleLabel ? `你在${clubStyleLabel}部署下` : '你';

  return `${tacticPart}，${stylePart}${durationLabel}${instNote}，${contribText}，${ratingText}，随队以 ${outcomePhrase}。${mindGameSuffix}`;
}
