// ============================================================================
// Pure TypeScript Module: Wave 11 Tactical Mind Games (球场上的心理战)
// Zero React/DOM dependencies — Zero RNG consumption — Zero state mutation
// Enforces Fog of War (zero percentages/hidden stats) & 4-position asymmetry
// ============================================================================

import type {
  CoreAttributes,
  KeyMomentChoice,
  MatchTacticalMemory,
  MatchTacticalPatternEntry,
  PlayerState,
  Position,
  PositionGroup,
  TacticalClueTone,
  TacticalContextClue,
  TacticalPatternId,
} from './types';
import { safeGet } from './safeLookup';

export const TACTICAL_PATTERN_IDS: readonly TacticalPatternId[] = [
  'direct_finish',
  'playmake_link',
  'dribble_feint',
  'aggressive_duel',
  'composed_read',
] as const;

export const MAX_TACTICAL_MEMORY_ENTRIES = 8;
export const MAX_MIND_GAME_COUNTER = 8;
export const LATE_FATIGUE_REOPEN_MINUTE = 78;

/** Strict allowlist of qualitative mind-game badges & paired semantic tones (zero fog-of-war leaks). */
export const MIND_GAME_TAG_TONE_MAP: Readonly<Record<string, TacticalClueTone>> = Object.freeze({
  对手重点布防: 'crimson',
  对手已有防备: 'amber',
  尾声防线松动: 'sky',
  体能窗口微开: 'sky',
  假动作破局: 'emerald',
  诱骗反制: 'emerald',
  变招反制: 'emerald',
  节奏变化: 'emerald',
});

/** Defense-in-depth detector rejecting probability/fog-of-war leak strings in persisted notes/tags. */
export const FORBIDDEN_FOG_LEAK_RE = /[%％]|internalSuccessProb|hidden\.pa|\b0\.\d+/i;

export interface TacticalPatternMeta {
  id: TacticalPatternId;
  shortLabel: string;
  opponentReadPhrase: string;
  lockedOnPhrase: string;
  lateReopenPhrase: string;
  counterHint: string;
}

export const TACTICAL_PATTERN_META: Record<TacticalPatternId, TacticalPatternMeta> = {
  direct_finish: {
    id: 'direct_finish',
    shortLabel: '个人终结',
    opponentReadPhrase: '对方防线开始提前压缩你的起脚空间，注意封堵内切射门。',
    lockedOnPhrase: '对手中卫与门将已重点锁死你的常规射门线路，继续硬射极易被封堵。',
    lateReopenPhrase: '对手防线体能下滑，此前被封死的射门角度正重新松动。',
    counterHint: '假射真扣或横敲喂饼更容易惩罚对手过度前扑。',
  },
  playmake_link: {
    id: 'playmake_link',
    shortLabel: '传控串联',
    opponentReadPhrase: '对手后腰开始收紧肋部传球通道，提前预判你的分球路线。',
    lockedOnPhrase: '对手已针对你的出球习惯布下拦截网，常规直塞与横敲极易被断。',
    lateReopenPhrase: '尾声阶段对手横向协防脚步变沉，中路传球缝隙再次显现。',
    counterHint: '用眼神假传诱开协防后自主起脚或强突更具杀伤力。',
  },
  dribble_feint: {
    id: 'dribble_feint',
    shortLabel: '盘带突击',
    opponentReadPhrase: '对方边卫不再轻易吃晃，并开始招呼队友随时协防夹击。',
    lockedOnPhrase: '对手已形成双人合围盯防你的持球变向，继续黏球突破空间极小。',
    lateReopenPhrase: '对手防守球员体能告急，回追与变向跟防明显慢了半拍。',
    counterHint: '不等停球直接一脚出球或迎球抢射更能打对手一个措手不及。',
  },
  aggressive_duel: {
    id: 'aggressive_duel',
    shortLabel: '激进上抢',
    opponentReadPhrase: '对手进攻球员开始提防你的前扑与贴身上抢，准备借力变向。',
    lockedOnPhrase: '对手已摸清你偏爱主动出击的习惯，随时准备用扣球或挑射反抓身后。',
    lateReopenPhrase: '对手持球人尾声体能下降，控球精度下滑，上抢窗口重新打开。',
    counterHint: '改用佯动后稳健延阻/死守门线更容易让对方自己交出球权。',
  },
  composed_read: {
    id: 'composed_read',
    shortLabel: '沉稳站位',
    opponentReadPhrase: '对手看出你偏向稳守退让，开始更大胆地压上试探节奏。',
    lockedOnPhrase: '对手认定你会保守退防，正从容调整步点寻找致命一击的角度。',
    lateReopenPhrase: '比赛末段对手推进略显急躁，稳健卡位反而重新占据上风。',
    counterHint: '反其道而行之突然提速前抢或果断出击能瞬间打乱对手节奏。',
  },
};

const CHOICE_ID_TO_PATTERN: Record<string, TacticalPatternId> = {
  // ATT base
  curled_finesse: 'direct_finish',
  power_near_post: 'direct_finish',
  square_assist: 'playmake_link',
  round_keeper: 'dribble_feint',
  // MID base
  edge_shot: 'direct_finish',
  killer_through: 'playmake_link',
  safe_recycle: 'playmake_link',
  beat_press: 'dribble_feint',
  // DEF / CDM base
  sliding_tackle: 'aggressive_duel',
  tactical_foul: 'aggressive_duel',
  jockey_contain: 'composed_read',
  long_switch_counter: 'composed_read',
  // GK base
  rush_out: 'aggressive_duel',
  hold_line: 'composed_read',
  command_box: 'composed_read',
  // Signature trait choices (exact canonical IDs from matchEngine.ts + legacy aliases)
  sig_sweeper_keeper: 'aggressive_duel',
  sig_shot_stopper: 'composed_read',
  sig_killer_pass: 'playmake_link',
  sig_killer_through: 'playmake_link',
  sig_clinical_chip: 'direct_finish',
  sig_clinical_finish: 'direct_finish',
  sig_curled_finesse: 'direct_finish',
  sig_knuckle_freekick: 'direct_finish',
  sig_b2b_rocket: 'direct_finish',
  sig_clutch_takeover: 'dribble_feint',
  sig_dribble_magic: 'dribble_feint',
  sig_speed_overtake: 'dribble_feint',
  sig_relentless_press: 'aggressive_duel',
  // Wave 11 counter-feint choices
  feint_cutback: 'dribble_feint',
  feint_first_time: 'direct_finish',
  feint_solo_burst: 'dribble_feint',
  feint_disguised_shot: 'direct_finish',
  feint_no_look_pass: 'playmake_link',
  feint_bait_channel: 'composed_read',
  feint_snap_intercept: 'aggressive_duel',
  feint_bluff_rush: 'composed_read',
  feint_sudden_smother: 'aggressive_duel',
};

const COUNTER_MAP: Record<TacticalPatternId, readonly TacticalPatternId[]> = {
  direct_finish: ['playmake_link', 'dribble_feint'],
  playmake_link: ['direct_finish', 'dribble_feint'],
  dribble_feint: ['playmake_link', 'direct_finish'],
  aggressive_duel: ['composed_read'],
  composed_read: ['aggressive_duel'],
};

export function createEmptyTacticalMemory(): MatchTacticalMemory {
  return {
    recentPatterns: [],
    anticipatedPattern: null,
    adaptationLevel: 0,
    feintsSucceeded: 0,
    timesReadByOpponent: 0,
  };
}

export function getSafePatternMeta(pattern: unknown): TacticalPatternMeta | null {
  return safeGet(TACTICAL_PATTERN_META, pattern) ?? null;
}

export function classifyChoicePattern(
  choiceId: string,
  styleTag: string,
  posGroup: PositionGroup,
): TacticalPatternId {
  const direct = safeGet(CHOICE_ID_TO_PATTERN, choiceId);
  if (direct) return direct;

  if (posGroup === 'GK' || posGroup === 'DEF') {
    if (
      styleTag.includes('激进') ||
      styleTag.includes('铁血') ||
      styleTag.includes('逼抢') ||
      styleTag.includes('硬汉')
    ) {
      return 'aggressive_duel';
    }
    return 'composed_read';
  }

  if (styleTag.includes('大师') || styleTag.includes('团队') || styleTag.includes('稳控')) {
    return 'playmake_link';
  }
  if (styleTag.includes('个人') || styleTag.includes('灵动') || styleTag.includes('爆点')) {
    return 'dribble_feint';
  }
  return 'direct_finish';
}

export function isCounterPattern(
  anticipated: TacticalPatternId,
  candidate: TacticalPatternId,
): boolean {
  const counters = safeGet(COUNTER_MAP, anticipated);
  return Array.isArray(counters) ? counters.includes(candidate) : false;
}

export interface MindGameEvaluation {
  probDelta: number;
  /** True ONLY for explicit context-injected counter-feint options (`feint_*`). */
  isCounterFeint: boolean;
  /** True when a regular non-feint option naturally counters the anticipated pattern. */
  isPatternCounter: boolean;
  isPredicted: boolean;
  lateWindowReopened: boolean;
  mindGameTag?: string;
  mindGameTone?: TacticalClueTone;
}

export function evaluateMindGameModifier(
  memory: MatchTacticalMemory | undefined | null,
  choicePattern: TacticalPatternId,
  minute: number,
  explicitCounterFeint = false,
): MindGameEvaluation {
  if (!memory || memory.adaptationLevel === 0 || !memory.anticipatedPattern) {
    return {
      probDelta: 0,
      isCounterFeint: false,
      isPatternCounter: false,
      isPredicted: false,
      lateWindowReopened: false,
    };
  }

  const anticipated = memory.anticipatedPattern;
  const level = memory.adaptationLevel;
  const safeMinute = Number.isFinite(minute) ? minute : 0;
  const lateWindow = safeMinute >= LATE_FATIGUE_REOPEN_MINUTE;

  if (choicePattern === anticipated && !explicitCounterFeint) {
    if (lateWindow) {
      return {
        probDelta: level === 2 ? -0.03 : -0.015,
        isCounterFeint: false,
        isPatternCounter: false,
        isPredicted: true,
        lateWindowReopened: true,
        mindGameTag: level === 2 ? '尾声防线松动' : '体能窗口微开',
        mindGameTone: 'sky',
      };
    }
    return {
      probDelta: level === 2 ? -0.105 : -0.055,
      isCounterFeint: false,
      isPatternCounter: false,
      isPredicted: true,
      lateWindowReopened: false,
      mindGameTag: level === 2 ? '对手重点布防' : '对手已有防备',
      mindGameTone: level === 2 ? 'crimson' : 'amber',
    };
  }

  if (explicitCounterFeint) {
    return {
      probDelta: level === 2 ? 0.085 : 0.055,
      isCounterFeint: true,
      isPatternCounter: false,
      isPredicted: false,
      lateWindowReopened: false,
      mindGameTag: level === 2 ? '假动作破局' : '诱骗反制',
      mindGameTone: 'emerald',
    };
  }

  if (isCounterPattern(anticipated, choicePattern)) {
    return {
      probDelta: level === 2 ? 0.065 : 0.04,
      isCounterFeint: false,
      isPatternCounter: true,
      isPredicted: false,
      lateWindowReopened: false,
      mindGameTag: level === 2 ? '变招反制' : '节奏变化',
      mindGameTone: 'emerald',
    };
  }

  return {
    probDelta: 0,
    isCounterFeint: false,
    isPatternCounter: false,
    isPredicted: false,
    lateWindowReopened: false,
  };
}

export interface CounterFeintBuildParams {
  memory: MatchTacticalMemory | undefined | null;
  posGroup: PositionGroup;
  position: Position;
  attr: CoreAttributes;
  player: Pick<PlayerState, 'mental' | 'preferredFoot'>;
  oppDefNorm: number;
  oppAttNorm: number;
  makeChoice: (
    c: Omit<KeyMomentChoice, 'oddsLabel' | 'internalSuccessProb'>,
    baseProb: number,
    usesWeakFoot?: boolean,
  ) => KeyMomentChoice;
}

/**
 * Generates at most 1 context-aware Counter-Feint choice when the opponent
 * has started reading the player's previous habit (adaptationLevel >= 1).
 * Strictly zero RNG consumption; tailored to ATT / MID / DEF(CDM) / GK.
 */
export function buildCounterFeintChoice(
  params: CounterFeintBuildParams,
): KeyMomentChoice | null {
  const { memory, posGroup, position, attr, player, oppDefNorm, oppAttNorm, makeChoice } = params;
  if (!memory || memory.adaptationLevel === 0 || !memory.anticipatedPattern) {
    return null;
  }

  const anticipated = memory.anticipatedPattern;
  const composureNorm = (player.mental.composure - 65) * 0.004;
  const isDefenderRole = posGroup === 'DEF' || position === 'CDM';

  if (posGroup === 'GK') {
    if (anticipated === 'aggressive_duel') {
      return makeChoice(
        {
          id: 'feint_bluff_rush',
          label: '【心理反制】佯动出击·骗重心稳扑',
          description: '故意前迈半步诱使前锋仓促起脚，随即急停稳住重心封死角度！',
          styleTag: '门线博弈',
          statHint: '针对对手提防出击的心理反制 · 考验站位与冷静',
          isCounterFeint: true,
          onSuccess: {
            save: true,
            keyPass: true,
            ratingDelta: 0.78,
            trustDelta: 4,
            moraleDelta: 5,
            traitXpId: 'reflex_cat',
            commentary: '教科书般的门将心理战！你佯装出击骗对方提前低射，轻松倒地将球揽入怀中并迅速策动反击！',
          },
          onFailure: {
            concede: true,
            ratingDelta: -0.42,
            trustDelta: -2,
            moraleDelta: -3,
            commentary: '前锋识破了你的假动作稳住节奏推射死角，球门不幸失守。',
          },
        },
        0.58 + (attr.defending * 0.55 + attr.dribbling * 0.45 - 70) * 0.007 + composureNorm - oppAttNorm,
      );
    }
    return makeChoice(
      {
        id: 'feint_sudden_smother',
        label: '【心理反制】伪守门线·闪电封堵',
        description: '假装退守门线让前锋多做一次调整，瞬间全速扑出没收单刀！',
        styleTag: '门线博弈',
        statHint: '针对对手认定你保守守线的心理反制 · 考验爆发与决断',
        isCounterFeint: true,
        onSuccess: {
          save: true,
          ratingDelta: 0.82,
          trustDelta: 5,
          moraleDelta: 6,
          traitXpId: 'reflex_cat',
          commentary: '漂亮的时间差陷阱！对方刚准备调整步点，你如离弦之箭扑出把球直接按在脚下！',
        },
        onFailure: {
          concede: true,
          ratingDelta: -0.48,
          trustDelta: -2,
          moraleDelta: -4,
          commentary: '对方没有多做调整直接早射，你启动慢了半拍目送皮球入网。',
        },
      },
      0.54 + (attr.pace * 0.5 + attr.dribbling * 0.5 - 70) * 0.0075 + composureNorm - oppAttNorm,
    );
  }

  if (isDefenderRole) {
    if (anticipated === 'aggressive_duel' || anticipated === 'dribble_feint' || anticipated === 'direct_finish') {
      return makeChoice(
        {
          id: 'feint_bait_channel',
          label: '【心理反制】佯装上抢·诱敌入笼',
          description: '做出上抢假动作逼对方提前趟球，随后稳健卡死外线干净断球！',
          styleTag: '防守心机',
          statHint: '针对对手提防你猛扑的心理反制 · 考验选位与冷静',
          isCounterFeint: true,
          onSuccess: {
            tackle: true,
            keyPass: true,
            ratingDelta: 0.72,
            trustDelta: 4,
            moraleDelta: 5,
            traitXpId: 'anticipation',
            commentary: '老辣的防守心理战！对方吃晃提前趟球撞进你设好的外线口袋，你干净断球立刻转移！',
          },
          onFailure: {
            ratingDelta: -0.34,
            trustDelta: -1,
            moraleDelta: -2,
            commentary: '对方没有上钩，反而借你的佯动顺势内切制造了一波险情。',
          },
        },
        0.64 + (attr.defending * 0.65 + player.mental.composure * 0.35 - 70) * 0.0065 - oppAttNorm,
      );
    }
    return makeChoice(
      {
        id: 'feint_snap_intercept',
        label: '【心理反制】缓退突袭·闪电断球',
        description: '先假意缓退麻痹对手，趁其抬头观察瞬间突然爆发前抢反击！',
        styleTag: '防守心机',
        statHint: '针对对手以为你稳守退让的心理反制 · 考验爆发与预判',
        isCounterFeint: true,
        onSuccess: {
          tackle: true,
          keyPass: true,
          ratingDelta: 0.78,
          trustDelta: 5,
          moraleDelta: 6,
          traitXpId: 'anticipation',
          commentary: '突然变奏！对手正准备从容出球，你一步跨出精准断截并瞬间发起反击！',
        },
        onFailure: {
          yellowCard: false,
          ratingDelta: -0.38,
          trustDelta: -2,
          moraleDelta: -3,
          commentary: '对手警觉地拉球护住身位，你这次前抢扑了个空。',
        },
      },
      0.56 + (attr.defending * 0.55 + attr.pace * 0.45 - 70) * 0.0075 + composureNorm - oppAttNorm,
    );
  }

  if (posGroup === 'MID') {
    if (anticipated === 'playmake_link') {
      return makeChoice(
        {
          id: 'feint_disguised_shot',
          label: '【心理反制】假直塞真冷射',
          description: '摆出送直塞的起脚动作骗开补位后腰，顺势改推射直取死角！',
          styleTag: '假动作破局',
          statHint: '针对对手死掐传球线的心理反制 · 考验射门与冷静',
          isCounterFeint: true,
          onSuccess: {
            goal: true,
            ratingDelta: 1.06,
            trustDelta: 6,
            moraleDelta: 8,
            traitXpId: 'curled_shot',
            commentary: '绝妙的视线欺骗！对手全员往直塞方向移动，你突然兜射远角破门，全场惊呼！',
          },
          onFailure: {
            ratingDelta: -0.3,
            trustDelta: -1,
            moraleDelta: -2,
            commentary: '假动作骗开了第一道防线，可惜射门稍稍偏出立柱外侧。',
          },
        },
        0.48 + (attr.shooting * 0.65 + player.mental.composure * 0.35 - 70) * 0.0085 - oppDefNorm,
      );
    }
    return makeChoice(
      {
        id: 'feint_no_look_pass',
        label: '【心理反制】眼神诱骗·隐蔽直塞',
        description: '利用对方贴身包夹你射门/突破的惯性，一脚不看人直塞撕裂防线！',
        styleTag: '假动作破局',
        statHint: '针对对手围堵个人进攻的心理反制 · 考验视野与传球',
        isCounterFeint: true,
        onSuccess: {
          assist: true,
          keyPass: true,
          ratingDelta: 0.92,
          trustDelta: 6,
          moraleDelta: 7,
          traitXpId: 'killer_pass',
          commentary: '大师级心理戏耍！两名防守者刚扑上来封堵，你的隐蔽直塞已送队友单刀破门！',
        },
        onFailure: {
          ratingDelta: -0.24,
          trustDelta: -1,
          moraleDelta: -2,
          commentary: '这脚隐蔽传球想法极佳，遗憾的是队友启动慢了半步未能接应到。',
        },
      },
      0.54 + (attr.passing * 0.72 + player.mental.composure * 0.28 - 70) * 0.0085 - oppDefNorm,
    );
  }

  // ATT (ST, LW, RW)
  if (anticipated === 'direct_finish') {
    return makeChoice(
      {
        id: 'feint_cutback',
        label: '【心理反制】假射真扣·反向撕裂',
        description: '故意拉大摆腿动作骗对方中卫飞身封堵，突然扣球变向晃开空门！',
        styleTag: '假动作破局',
        statHint: '针对对手封堵射门的心理反制 · 考验盘带与冷静',
        isCounterFeint: true,
        onSuccess: {
          goal: true,
          ratingDelta: 1.08,
          trustDelta: 6,
          moraleDelta: 9,
          traitXpId: 'dribble_wizard',
          commentary: '太冷静了！对方中卫直接铲空滑出底线，你从容扣球换脚低射破门，完美拆解针对布防！',
        },
        onFailure: {
          ratingDelta: -0.34,
          trustDelta: -2,
          moraleDelta: -3,
          commentary: '扣球动作骗过第一名后卫，但门将果断倒地将球捅出危险区。',
        },
      },
      0.51 + (attr.dribbling * 0.62 + player.mental.composure * 0.38 - 70) * 0.0088 - oppDefNorm,
    );
  }

  if (anticipated === 'dribble_feint') {
    return makeChoice(
      {
        id: 'feint_first_time',
        label: '【心理反制】迎球不停·抢点冷射',
        description: '对手双人夹击等你停球做动作，你干脆不停球直接一脚出其不意推射！',
        styleTag: '假动作破局',
        statHint: '针对对手双人合围盘带的心理反制 · 考验终结与预判',
        isCounterFeint: true,
        onSuccess: {
          goal: true,
          ratingDelta: 1.04,
          trustDelta: 6,
          moraleDelta: 8,
          traitXpId: 'clinical_finisher',
          commentary: '反常识的节奏变化！包夹刚要合拢，你直接迎球一脚冷射窜入网底，对手呆立当场！',
        },
        onFailure: {
          ratingDelta: -0.32,
          trustDelta: -1,
          moraleDelta: -3,
          commentary: '不停球抢射打得相当突然，可惜角度略正被门将单掌化解。',
        },
      },
      0.52 + (attr.shooting * 0.68 + player.mental.composure * 0.32 - 70) * 0.0088 - oppDefNorm,
    );
  }

  // ATT when opponent anticipates playmake_link
  return makeChoice(
    {
      id: 'feint_solo_burst',
      label: '【心理反制】假传真突·单骑闯关',
      description: '眼神扫向中路队友骗开协防重心，突然加速变向杀入禁区直接终结！',
      styleTag: '假动作破局',
      statHint: '针对对手死掐横敲传球的心理反制 · 考验爆发与盘带',
      isCounterFeint: true,
      onSuccess: {
        goal: true,
        ratingDelta: 1.06,
        trustDelta: 6,
        moraleDelta: 8,
        traitXpId: 'dribble_wizard',
        commentary: '漂亮的假传骗招！对方防线全去堵你传球路线，你突然提速抹进小禁区推射得手！',
      },
      onFailure: {
        ratingDelta: -0.34,
        trustDelta: -2,
        moraleDelta: -3,
        commentary: '假传晃开半步空当，但最后起脚瞬间遭到补防干扰偏出球门。',
      },
    },
    0.5 + (attr.pace * 0.45 + attr.dribbling * 0.55 - 70) * 0.0088 - oppDefNorm,
  );
}

export interface UpdateMindGameInput {
  minute: number;
  choiceId: string;
  styleTag: string;
  posGroup: PositionGroup;
  succeeded: boolean;
  isCounterFeint: boolean;
  opponentName?: string;
}

function clampBoundedInt(raw: unknown, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return min;
  const n = Math.trunc(raw);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function sanitizePrevMemory(prevMemory: MatchTacticalMemory | undefined | null): MatchTacticalMemory {
  if (!prevMemory || typeof prevMemory !== 'object') return createEmptyTacticalMemory();
  const rawRecent = Array.isArray(prevMemory.recentPatterns) ? prevMemory.recentPatterns : [];
  const recentPatterns: MatchTacticalPatternEntry[] = [];
  for (const item of rawRecent.slice(-MAX_TACTICAL_MEMORY_ENTRIES)) {
    if (!item || typeof item !== 'object') continue;
    const pat = getSafePatternMeta(item.pattern) ? item.pattern : null;
    if (!pat || typeof item.choiceId !== 'string' || !item.choiceId.trim()) continue;
    recentPatterns.push({
      minute: clampBoundedInt(item.minute, 0, 130),
      pattern: pat,
      choiceId: item.choiceId,
      succeeded: Boolean(item.succeeded),
      ...(item.wasCounterFeint === true ? { wasCounterFeint: true } : {}),
    });
  }
  const rawAnticipated =
    prevMemory.anticipatedPattern !== null && getSafePatternMeta(prevMemory.anticipatedPattern)
      ? prevMemory.anticipatedPattern
      : null;
  const rawLevel =
    prevMemory.adaptationLevel === 1 || prevMemory.adaptationLevel === 2
      ? prevMemory.adaptationLevel
      : 0;
  const adaptationLevel: 0 | 1 | 2 = rawAnticipated ? rawLevel : 0;
  const anticipatedPattern: TacticalPatternId | null = adaptationLevel > 0 ? rawAnticipated : null;
  const safeNote =
    typeof prevMemory.lastMindGameNote === 'string' && !FORBIDDEN_FOG_LEAK_RE.test(prevMemory.lastMindGameNote)
      ? prevMemory.lastMindGameNote.slice(0, 200)
      : undefined;

  return {
    recentPatterns,
    anticipatedPattern,
    adaptationLevel,
    feintsSucceeded: clampBoundedInt(prevMemory.feintsSucceeded, 0, MAX_MIND_GAME_COUNTER),
    timesReadByOpponent: clampBoundedInt(prevMemory.timesReadByOpponent, 0, MAX_MIND_GAME_COUNTER),
    ...(safeNote ? { lastMindGameNote: safeNote } : {}),
  };
}

export function updateTacticalMemoryAfterChoice(
  prevMemory: MatchTacticalMemory | undefined | null,
  input: UpdateMindGameInput,
): MatchTacticalMemory {
  const prev = sanitizePrevMemory(prevMemory);
  const pattern = classifyChoicePattern(input.choiceId, input.styleTag, input.posGroup);
  const patternMeta = getSafePatternMeta(pattern) ?? TACTICAL_PATTERN_META.direct_finish;
  const rawOppLabel = input.opponentName?.trim() || '对手';
  const oppLabel = FORBIDDEN_FOG_LEAK_RE.test(rawOppLabel) ? '对手' : rawOppLabel;
  const safeChoiceId =
    typeof input.choiceId === 'string' && input.choiceId.trim().length > 0
      ? input.choiceId.trim()
      : 'unknown_choice';

  const nextEntry: MatchTacticalPatternEntry = {
    minute: clampBoundedInt(input.minute, 0, 130),
    pattern,
    choiceId: safeChoiceId,
    succeeded: Boolean(input.succeeded),
    ...(input.isCounterFeint ? { wasCounterFeint: true } : {}),
  };
  const recentPatterns = [...prev.recentPatterns, nextEntry].slice(-MAX_TACTICAL_MEMORY_ENTRIES);

  let anticipatedPattern = prev.anticipatedPattern;
  let adaptationLevel: 0 | 1 | 2 = prev.adaptationLevel;
  let feintsSucceeded = prev.feintsSucceeded;
  let timesReadByOpponent = prev.timesReadByOpponent;
  let lastMindGameNote = prev.lastMindGameNote;

  const wasAnticipated =
    prev.adaptationLevel > 0 && prev.anticipatedPattern === pattern && !input.isCounterFeint;
  const wasPatternCounter =
    !input.isCounterFeint &&
    prev.adaptationLevel > 0 &&
    prev.anticipatedPattern !== null &&
    isCounterPattern(prev.anticipatedPattern, pattern);

  if (input.isCounterFeint && input.succeeded && prev.adaptationLevel > 0) {
    // Player cleanly outplayed opponent's adaptation with an explicit counter-feint -> break their read!
    feintsSucceeded = Math.min(MAX_MIND_GAME_COUNTER, feintsSucceeded + 1);
    anticipatedPattern = null;
    adaptationLevel = 0;
    lastMindGameNote = `${nextEntry.minute}' 用假动作变招打乱了${oppLabel}的针对布防`;
  } else if (wasAnticipated && !input.succeeded) {
    // Opponent read & punished a predictable habit
    timesReadByOpponent = Math.min(MAX_MIND_GAME_COUNTER, timesReadByOpponent + 1);
    anticipatedPattern = pattern;
    adaptationLevel = 2;
    lastMindGameNote = `${nextEntry.minute}' ${oppLabel}提前看穿了你的「${patternMeta.shortLabel}」习惯`;
  } else if (wasPatternCounter && input.succeeded) {
    // Regular tactical switch succeeded: shifts opponent's read cleanly without inflating feint counter
    anticipatedPattern = pattern;
    adaptationLevel = 1;
    lastMindGameNote = `${nextEntry.minute}' 主动切换为「${patternMeta.shortLabel}」打破僵局，${oppLabel}正重新调整站位`;
  } else {
    // Count how often this pattern appeared in recent plays
    const patternCount = recentPatterns.filter((e) => e.pattern === pattern).length;
    if (patternCount >= 2) {
      anticipatedPattern = pattern;
      adaptationLevel = 2;
      lastMindGameNote = `${nextEntry.minute}' ${oppLabel}开始重点锁死你的「${patternMeta.shortLabel}」路线`;
    } else if (input.succeeded || prev.adaptationLevel === 0) {
      anticipatedPattern = pattern;
      adaptationLevel = 1;
      lastMindGameNote = `${nextEntry.minute}' ${oppLabel}已开始留意你的「${patternMeta.shortLabel}」倾向`;
    }
  }

  return {
    recentPatterns,
    anticipatedPattern,
    adaptationLevel,
    feintsSucceeded,
    timesReadByOpponent,
    ...(lastMindGameNote ? { lastMindGameNote: lastMindGameNote.slice(0, 200) } : {}),
  };
}

/**
 * Builds at most 1 strictly qualitative pre-decision clue describing the opponent's
 * current in-match read / adaptation (zero percentages or raw probabilities).
 */
export function buildMindGameContextClue(
  memory: MatchTacticalMemory | undefined | null,
  minute: number,
  opponentName?: string,
): TacticalContextClue | null {
  if (!memory || memory.adaptationLevel === 0 || !memory.anticipatedPattern) {
    return null;
  }
  const meta = getSafePatternMeta(memory.anticipatedPattern);
  if (!meta) return null;

  const oppLabel = opponentName?.trim() || '对手';
  const lateWindow = minute >= LATE_FATIGUE_REOPEN_MINUTE;

  if (lateWindow) {
    return {
      id: `mind_game_reopen_${meta.id}`,
      tag: '体能松动窗口',
      text: `${oppLabel}此前重点针对你的「${meta.shortLabel}」，但${meta.lateReopenPhrase}`,
      tone: 'sky',
    };
  }

  if (memory.adaptationLevel === 2) {
    return {
      id: `mind_game_locked_${meta.id}`,
      tag: '对手重点布防',
      text: `${meta.lockedOnPhrase}${meta.counterHint}`,
      tone: 'crimson',
    };
  }

  return {
    id: `mind_game_reading_${meta.id}`,
    tag: '对手变阵针对',
    text: `${meta.opponentReadPhrase}${meta.counterHint}`,
    tone: 'amber',
  };
}

/**
 * Composes a concise qualitative post-match mind-game clause for the tactical debrief.
 * Strictly returns null when no meaningful multi-turn mind-game occurred.
 */
export function buildMindGameDebriefSentence(
  memory: MatchTacticalMemory | undefined | null,
  opponentName?: string,
): string | null {
  if (!memory || memory.recentPatterns.length < 2) return null;
  const oppLabel = opponentName?.trim() || '对手';

  if (memory.feintsSucceeded >= 2) {
    return `全场心理博弈完胜：你多次识破${oppLabel}的针对布防并用假动作变招打穿防线。`;
  }
  if (memory.feintsSucceeded === 1 && memory.timesReadByOpponent === 0) {
    return `临场博弈老道：面对${oppLabel}的重点盯防，你果断用反制变招破局得手。`;
  }
  if (memory.feintsSucceeded >= 1 && memory.timesReadByOpponent >= 1) {
    return `双方在场内展开激烈心理拉锯：${oppLabel}一度看穿你的习惯，但你随后用变招扳回一城。`;
  }
  if (memory.timesReadByOpponent >= 2) {
    return `进攻/处理习惯略显单一：${oppLabel}连续预判并限制了你的惯用套路，后续比赛需增加节奏变化。`;
  }
  if (memory.timesReadByOpponent === 1) {
    return `${oppLabel}中段针对你的常用套路做出有效布防，及时变招能创造更大空间。`;
  }
  return null;
}

export interface MindGameHudSummary {
  headline: string;
  detail: string;
  tone: TacticalClueTone;
  feintsSucceeded: number;
  timesReadByOpponent: number;
}

/**
 * Pure presentation helper for Broadcast HUD & Stealth Table.
 * Never exposes numbers/percentages of probabilities.
 */
export function getMindGameHudSummary(
  memory: MatchTacticalMemory | undefined | null,
  minute: number,
): MindGameHudSummary | null {
  if (!memory) return null;
  const hasStats = memory.feintsSucceeded > 0 || memory.timesReadByOpponent > 0;
  const meta = memory.anticipatedPattern ? getSafePatternMeta(memory.anticipatedPattern) : null;

  if (meta && memory.adaptationLevel > 0) {
    const lateWindow = minute >= LATE_FATIGUE_REOPEN_MINUTE;
    if (lateWindow) {
      return {
        headline: `防线松动 · ${meta.shortLabel}`,
        detail: meta.lateReopenPhrase,
        tone: 'sky',
        feintsSucceeded: memory.feintsSucceeded,
        timesReadByOpponent: memory.timesReadByOpponent,
      };
    }
    if (memory.adaptationLevel === 2) {
      return {
        headline: `重点盯防 · ${meta.shortLabel}`,
        detail: meta.counterHint,
        tone: 'crimson',
        feintsSucceeded: memory.feintsSucceeded,
        timesReadByOpponent: memory.timesReadByOpponent,
      };
    }
    return {
      headline: `对手试探 · ${meta.shortLabel}`,
      detail: meta.counterHint,
      tone: 'amber',
      feintsSucceeded: memory.feintsSucceeded,
      timesReadByOpponent: memory.timesReadByOpponent,
    };
  }

  if (hasStats) {
    const safeFeints = clampBoundedInt(memory.feintsSucceeded, 0, MAX_MIND_GAME_COUNTER);
    const safeReads = clampBoundedInt(memory.timesReadByOpponent, 0, MAX_MIND_GAME_COUNTER);
    // Strictly derive HUD copy from structured state — never echo persisted raw note strings!
    const detail =
      safeFeints > 0 && safeReads === 0
        ? '你的假动作反制已彻底打乱对方布防，对手正在重新评估防守站位。'
        : safeFeints > 0 && safeReads > 0
          ? '双方心理博弈你来我往，对方防线已不敢再轻易押注单一线路。'
          : '对手此前一度预判了你的习惯，接下来宜主动切换处理节奏。';
    return {
      headline: safeFeints > 0 ? '已打乱对手布防' : '临场博弈胶着',
      detail,
      tone: safeFeints > 0 ? 'emerald' : 'sky',
      feintsSucceeded: safeFeints,
      timesReadByOpponent: safeReads,
    };
  }

  return null;
}
