import {
  composeMatchPressArticles,
  composeRetirementBiography,
  composeSeasonEndSpecial,
  composeTransferOrContractArticle,
  composeWeeklyDigestArticle,
  OUTLET_NAMES,
  type TransferContractNewsContext,
} from '../data/mediaTemplates';
import {
  STORY_ARCS_META,
  STORY_EVENT_TEMPLATES,
  inferEventPriority,
  type EventResolutionResult,
  type StoryArcMeta,
  type StoryEventTemplate,
} from '../data/storyEvents';
import {
  CAUSAL_EVENT_TEMPLATES,
  MAX_CAUSAL_EVENTS_PER_SEASON,
  countCausalStoryEventsThisSeason,
  hasCausalEcho,
  hasFormerClubReceptionTriggered,
  isValidCausalMeta,
  promoteRetiringMentorsToManagers,
  recordCausalEchoOnce,
} from './causalChains';
import { isSummerWindow, isWinterWindow } from './constants';
import { SeededRNG } from './prng';
import type {
  ActiveStoryEvent,
  EventChoice,
  EventPriority,
  GameState,
  NewsArticle,
  StoryArcProgress,
} from './types';

// ============================================================================
// Pure TypeScript Narrative Engine & Press Dispatcher
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

const MAX_NEWS_HISTORY = 120;
const COOLDOWN_PREFIX = '__cd__:';

export interface StoryArcSummaryView {
  meta: StoryArcMeta;
  progress: StoryArcProgress;
  status: 'unstarted' | 'active' | 'completed';
}

export {
  OUTLET_NAMES,
  STORY_ARCS_META,
  STORY_EVENT_TEMPLATES,
  CAUSAL_EVENT_TEMPLATES,
  MAX_CAUSAL_EVENTS_PER_SEASON,
  countCausalStoryEventsThisSeason,
  hasFormerClubReceptionTriggered,
  promoteRetiringMentorsToManagers,
  recordCausalEchoOnce,
  inferEventPriority,
  composeMatchPressArticles,
  composeWeeklyDigestArticle,
  composeTransferOrContractArticle,
  composeSeasonEndSpecial,
  composeRetirementBiography,
};
export type {
  EventResolutionResult,
  StoryArcMeta,
  StoryEventTemplate,
  TransferContractNewsContext,
};

const TEMPLATE_BY_ID = new Map<string, StoryEventTemplate>(
  [...STORY_EVENT_TEMPLATES, ...CAUSAL_EVENT_TEMPLATES].map((tpl) => [tpl.id, tpl]),
);
const CAUSAL_TEMPLATE_IDS = new Set<string>(
  CAUSAL_EVENT_TEMPLATES.map((tpl) => tpl.id),
);

function getCooldownSeason(state: GameState, eventId: string): number | null {
  const entry = state.storyArcs[`${COOLDOWN_PREFIX}${eventId}`];
  return entry ? entry.lastTriggeredSeason : null;
}

function recordCooldownSeason(state: GameState, eventId: string): void {
  state.storyArcs[`${COOLDOWN_PREFIX}${eventId}`] = {
    arcId: `${COOLDOWN_PREFIX}${eventId}`,
    stage: 1,
    completed: true,
    flags: {},
    lastTriggeredSeason: state.season,
  };
}

function isTemplateOnCooldown(state: GameState, tpl: StoryEventTemplate): boolean {
  if (tpl.oneTime && state.triggeredEventIds.includes(tpl.id)) {
    return true;
  }
  if (!tpl.oneTime && tpl.cooldownSeasons > 0) {
    const lastSeason = getCooldownSeason(state, tpl.id);
    if (lastSeason !== null && state.season - lastSeason < tpl.cooldownSeasons) {
      return true;
    }
  }
  return false;
}

function computeWeeklyDynamicChance(state: GameState): number {
  let chance = 0.34;
  if (isSummerWindow(state.week) || isWinterWindow(state.week)) chance += 0.12;
  if (state.player.medical.activeInjury) chance += 0.10;
  if (state.player.medical.acwr >= 1.4) chance += 0.08;
  if (state.player.contract.endSeason - state.season <= 1) chance += 0.08;
  if (state.player.nationalTeamCallUp) chance += 0.05;
  return Math.min(0.68, chance);
}

/** Prepend news articles safely and keep `state.news` bounded. */
export function pushNewsArticles(state: GameState, articles: NewsArticle[]): void {
  if (articles.length === 0) return;
  state.news = [...articles, ...state.news].slice(0, MAX_NEWS_HISTORY);
}

/**
 * Evaluate and trigger at most one weekly story event following strict priority:
 * 1) Tutorial scripted milestones (when `state.mode === 'tutorial'`)
 * 2) Multi-stage Story Arcs (active arcs advancing to next stage, then new eligible arcs)
 * 3) Weighted dynamic conditional event pool
 */
export function checkAndTriggerWeeklyEvent(
  state: GameState,
  rng: SeededRNG,
  options?: {
    forceDynamic?: boolean;
    ignoreWeeklyRoll?: boolean;
    freeAgentOnlyCausal?: boolean;
  },
): ActiveStoryEvent | null {
  if (state.pendingEvent || state.player.retired) {
    return null;
  }

  // Free-agent safe lane: only permit legal `causal_mentor_summons`
  if (options?.freeAgentOnlyCausal) {
    if (countCausalStoryEventsThisSeason(state) >= MAX_CAUSAL_EVENTS_PER_SEASON) {
      return null;
    }
    const summonsTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_mentor_summons');
    if (!summonsTpl || !summonsTpl.condition(state)) {
      return null;
    }
    const causalRng = rng.fork(`causal_fa_s${state.season}_w${state.week}`);
    const shouldFire = options.ignoreWeeklyRoll ? true : causalRng.chance(0.45);
    if (!shouldFire) {
      return null;
    }
    const built = summonsTpl.build(state, causalRng);
    state.pendingEvent = built;
    return built;
  }

  // Priority 1: Tutorial milestone script
  if (state.mode === 'tutorial') {
    const tutorialCandidates = STORY_EVENT_TEMPLATES.filter(
      (tpl) =>
        tpl.category === 'tutorial' &&
        !state.triggeredEventIds.includes(tpl.id) &&
        tpl.condition(state),
    );
    if (tutorialCandidates.length > 0) {
      const chosen = tutorialCandidates[0];
      const built = chosen.build(state, rng);
      state.pendingEvent = built;
      return built;
    }
    return null;
  }

  // Priority 2: Multi-stage Story Arcs
  // 2a) Active arcs take priority so storylines feel cohesive and responsive
  const activeArcCandidates = STORY_EVENT_TEMPLATES.filter((tpl) => {
    if (!tpl.arcId || !tpl.arcStage) return false;
    const progress = state.storyArcs[tpl.arcId];
    if (!progress || progress.completed) return false;
    if (isTemplateOnCooldown(state, tpl)) return false;
    return tpl.arcStage === progress.stage + 1 && tpl.condition(state);
  });

  const activeSTierArcs = activeArcCandidates.filter(
    (tpl) => inferEventPriority(tpl) === 'S',
  );
  if (activeSTierArcs.length > 0) {
    const shouldFireArc = options?.ignoreWeeklyRoll ? true : rng.chance(0.58);
    if (shouldFireArc) {
      const chosen = rng.weightedPick(
        activeSTierArcs.map((item) => ({ item, weight: item.weight })),
      );
      const built = chosen.build(state, rng);
      state.pendingEvent = built;
      return built;
    }
  }

  // Priority 2b: Cross-Season Causal Chains (max 2/season, priority 'A', derived RNG stream)
  if (
    !options?.forceDynamic &&
    countCausalStoryEventsThisSeason(state) < MAX_CAUSAL_EVENTS_PER_SEASON
  ) {
    const causalCandidates = CAUSAL_EVENT_TEMPLATES.filter((tpl) => tpl.condition(state));
    if (causalCandidates.length > 0) {
      const causalRng = rng.fork(`causal_s${state.season}_w${state.week}`);
      const shouldFireCausal = options?.ignoreWeeklyRoll ? true : causalRng.chance(0.42);
      if (shouldFireCausal) {
        const chosen = causalRng.weightedPick(
          causalCandidates.map((item) => ({ item, weight: item.weight })),
        );
        const built = chosen.build(state, causalRng);
        state.pendingEvent = built;
        return built;
      }
    }
  }

  const remainingActiveArcs = activeArcCandidates.filter(
    (tpl) => inferEventPriority(tpl) !== 'S',
  );
  if (remainingActiveArcs.length > 0) {
    const shouldFireArc = options?.ignoreWeeklyRoll ? true : rng.chance(0.58);
    if (shouldFireArc) {
      const chosen = rng.weightedPick(
        remainingActiveArcs.map((item) => ({ item, weight: item.weight })),
      );
      const built = chosen.build(state, rng);
      state.pendingEvent = built;
      return built;
    }
  }

  // 2b) Eligible Stage-1 arc starters
  const starterArcCandidates = STORY_EVENT_TEMPLATES.filter((tpl) => {
    if (!tpl.arcId || tpl.arcStage !== 1) return false;
    const progress = state.storyArcs[tpl.arcId];
    if (progress && (progress.completed || progress.stage > 0)) return false;
    if (isTemplateOnCooldown(state, tpl)) return false;
    return tpl.condition(state);
  });

  if (starterArcCandidates.length > 0) {
    const shouldStartArc = options?.ignoreWeeklyRoll ? true : rng.chance(0.32);
    if (shouldStartArc) {
      const chosen = rng.weightedPick(
        starterArcCandidates.map((item) => ({ item, weight: item.weight })),
      );
      const built = chosen.build(state, rng);
      state.pendingEvent = built;
      return built;
    }
  }

  // Priority 3: Dynamic conditional event pool
  const roll =
    options?.forceDynamic || options?.ignoreWeeklyRoll
      ? true
      : rng.chance(computeWeeklyDynamicChance(state));
  if (!roll) {
    return null;
  }

  const dynamicCandidates = STORY_EVENT_TEMPLATES.filter((tpl) => {
    if (tpl.category === 'tutorial' || tpl.arcId) return false;
    if (isTemplateOnCooldown(state, tpl)) return false;
    return tpl.condition(state);
  });

  if (dynamicCandidates.length === 0) {
    return null;
  }

  const chosen = rng.weightedPick(
    dynamicCandidates.map((item) => ({ item, weight: item.weight })),
  );
  const built = chosen.build(state, rng);
  state.pendingEvent = built;
  return built;
}

/**
 * Resolve the currently active `state.pendingEvent` with the player's chosen option.
 * Updates story arc state, cooldowns, tutorial step, news feed, and clears `pendingEvent`.
 */
export function resolveStoryEventChoice(
  state: GameState,
  choiceId: string,
  rng: SeededRNG,
): EventResolutionResult | null {
  // #83: Retirement is 100% irreversible — zero state/RNG mutation after retirement
  if (state.player.retired) return null;

  const active = state.pendingEvent;
  if (!active) return null;

  const isCausal = CAUSAL_TEMPLATE_IDS.has(active.id);
  // #75/#76 (R2-06/R3-03): Fail closed when a causal event lacks valid frozen causalMeta identity
  if (isCausal && !isValidCausalMeta(active.causalMeta, active.id as Parameters<typeof isValidCausalMeta>[1])) {
    state.pendingEvent = null;
    return {
      summary: '该因果事件身份信息缺失，已安全归档。',
      succeeded: false,
      statChanges: [],
    };
  }

  // #75/#76: Pre-commit causal idempotency & seasonal cap guard before any mutation
  if (
    active.causalMeta &&
    (hasCausalEcho(state, active.causalMeta.echoId) ||
      countCausalStoryEventsThisSeason(state) >= MAX_CAUSAL_EVENTS_PER_SEASON)
  ) {
    state.pendingEvent = null;
    return {
      summary: '该因果事件已完成归档，不再重复结算。',
      succeeded: false,
      statChanges: [],
    };
  }

  const template = TEMPLATE_BY_ID.get(active.id);
  if (!template) {
    state.pendingEvent = null;
    return {
      summary: '你已作出决定，生活与赛程继续向前推进。',
      succeeded: true,
      statChanges: [],
    };
  }

  // R2-04: Isolate causal event resolution & presentation news ID from main career RNG stream
  const effectiveRng = isCausal
    ? rng.fork(`causal_res_${active.causalMeta!.echoId}_${state.season}_${state.week}`)
    : rng;

  const result = template.resolve(state, choiceId, effectiveRng);

  // Record triggered ID (deduplicated)
  if (!state.triggeredEventIds.includes(template.id)) {
    state.triggeredEventIds.push(template.id);
  }

  // Record cooldown for repeatable events
  if (!template.oneTime && template.cooldownSeasons > 0) {
    recordCooldownSeason(state, template.id);
  }

  // Advance story arc progress
  if (result.arcUpdates) {
    const { arcId, nextStage, completed, flags } = result.arcUpdates;
    const prev = state.storyArcs[arcId] ?? {
      arcId,
      stage: 0,
      completed: false,
      flags: {},
      lastTriggeredSeason: state.season,
    };
    state.storyArcs[arcId] = {
      arcId,
      stage: typeof nextStage === 'number' ? Math.max(prev.stage, nextStage) : prev.stage,
      completed: completed ?? prev.completed,
      flags: { ...prev.flags, ...(flags ?? {}) },
      lastTriggeredSeason: state.season,
    };
  }

  // Advance tutorial step counter when resolving tutorial milestone events
  if (state.mode === 'tutorial' && template.category === 'tutorial') {
    state.tutorialStep = Math.max(state.tutorialStep + 1, 1);
  }

  // Generate accompanying news article if template returned one
  if (result.news) {
    const uniqueSuffix = Math.floor(effectiveRng.next() * 1_000_000)
      .toString(36)
      .padStart(4, '0');
    const article: NewsArticle = {
      id: `news_evt_${state.season}_${state.week}_${uniqueSuffix}`,
      season: state.season,
      week: state.week,
      voice: result.news.voice,
      outletName: OUTLET_NAMES[result.news.voice],
      headline: result.news.headline,
      body: result.news.body,
      tags: result.news.tags,
      isImportant: result.news.isImportant ?? false,
    };
    pushNewsArticles(state, [article]);
  }

  state.pendingEvent = null;
  return result;
}

/** Clean UI-facing view of the 8 real Story Arcs (excludes internal cooldown entries). */
export function getStoryArcSummaries(state: GameState): StoryArcSummaryView[] {
  return STORY_ARCS_META.map((meta) => {
    const progress = state.storyArcs[meta.arcId] ?? {
      arcId: meta.arcId,
      stage: 0,
      completed: false,
      flags: {},
      lastTriggeredSeason: 0,
    };
    const status: StoryArcSummaryView['status'] = progress.completed
      ? 'completed'
      : progress.stage > 0
        ? 'active'
        : 'unstarted';
    return { meta, progress, status };
  });
}

export function getEventPriority(
  eventOrTemplate: Pick<ActiveStoryEvent, 'id' | 'arcId' | 'arcStage' | 'category' | 'priority'>,
): EventPriority {
  return eventOrTemplate.priority ?? inferEventPriority(eventOrTemplate);
}

/**
 * Resolve a low-priority / budget-exhausted story event automatically according to
 * the player's personality traits (`professionalism`, `ambition`, `loyalty`, `temperament`).
 * Always records a compact weekly news entry so world events are never silently erased.
 */
export function autoResolveEventByPersonality(
  state: GameState,
  event: ActiveStoryEvent,
  rng: SeededRNG,
): EventResolutionResult {
  // #83: Retirement is 100% irreversible — zero state/RNG mutation after retirement
  if (state.player.retired) {
    return {
      summary: '球员已退役，生涯定格。',
      succeeded: false,
      statChanges: [],
    };
  }

  const isCausal = CAUSAL_TEMPLATE_IDS.has(event.id);
  // #75/#76 (R2-06/R3-03): Fail closed when a causal event lacks valid frozen causalMeta identity
  if (isCausal && !isValidCausalMeta(event.causalMeta, event.id as Parameters<typeof isValidCausalMeta>[1])) {
    if (state.pendingEvent?.id === event.id) {
      state.pendingEvent = null;
    }
    return {
      summary: `「${event.title}」身份信息缺失，已安全归档。`,
      succeeded: false,
      statChanges: [],
    };
  }

  // #75/#76: Idempotent & seasonal cap pre-check before any scoring/news/stat mutation
  if (
    event.causalMeta &&
    (hasCausalEcho(state, event.causalMeta.echoId) ||
      countCausalStoryEventsThisSeason(state) >= MAX_CAUSAL_EVENTS_PER_SEASON)
  ) {
    if (
      state.pendingEvent?.id === event.id &&
      state.pendingEvent.causalMeta?.echoId === event.causalMeta.echoId
    ) {
      state.pendingEvent = null;
    }
    return {
      summary: `「${event.title}」已归档处理。`,
      succeeded: false,
      statChanges: [],
    };
  }

  // R2-04: Isolate causal auto-resolve scoring, resolution, and digest news ID from main RNG
  const effectiveRng = isCausal
    ? rng.fork(`causal_auto_${event.causalMeta!.echoId}_${state.season}_${state.week}`)
    : rng;

  const choices = event.choices ?? [];
  if (choices.length === 0) {
    if (state.pendingEvent?.id === event.id) {
      state.pendingEvent = null;
    }
    return {
      summary: `你低调处理了「${event.title}」，专注下一阶段赛程。`,
      succeeded: true,
      statChanges: [],
    };
  }

  const m = state.player.mental;
  const prof = (m.professionalism - 50) / 50; // -1..+1
  const amb = (m.ambition - 50) / 50;
  const loy = (m.loyalty - 50) / 50;
  const temp = (m.temperament - 50) / 50; // high = calm

  const scoreChoice = (choice: EventChoice): number => {
    const text = `${choice.id} ${choice.label} ${choice.description} ${choice.effectHint}`.toLowerCase();
    let score = 0;

    // Professionalism favors steady, training, rehab, humble, compliant options
    if (/稳健|标准|协议|康复|睡眠|理疗|谦逊|低调|研究|专注|合练|balanced|humble|study|rehab|rest|safe|protocol|smart/.test(text)) {
      score += prof * 2.4;
    }
    if (/熬夜|派对|放纵|旷训|赌|忽略|night|party|gaming|skip/.test(text)) {
      score -= prof * 2.0;
    }

    // Ambition favors bold, starting spot, higher stage, negotiation, challenge options
    if (/主力|豪门|野心|加练|挑战|谈判|涨薪|解约金|高薪|破局|突破|bold|starter|big_stage|tempted|raise|push|challenge|shoot/.test(text)) {
      score += amb * 2.3;
    }

    // Loyalty favors team unity, fans, oath, staying, respect, mentorship options
    if (/忠诚|留队|誓言|队徽|球迷|看台|全队|团结|尊重|传承|致歉|拥抱|loyal|pledge|honor|stay|unite|respect|apologize|team/.test(text)) {
      score += loy * 2.5;
    }
    if (/背誓|强行|罢训|转投死敌|break|strike|force/.test(text)) {
      score -= loy * 2.2;
    }

    // Temperament (calm vs fiery)
    if (/冷静|克制|和平|握手|沉默|忽视|理智|理性|calm|ignore|handshake|defuse|peace/.test(text)) {
      score += temp * 2.1;
    }
    if (/反击|怒吼|回怼|争吵|硬刚|冲突|发火|rebel|fight|angry|clap|confront|provoke/.test(text)) {
      score -= temp * 2.1;
    }

    // Deterministic tie-breaker on the caller-provided independent RNG stream
    score += effectiveRng.range(-0.45, 0.45);
    return score;
  };

  let bestChoice = choices[0];
  let bestScore = scoreChoice(choices[0]);
  for (let i = 1; i < choices.length; i++) {
    const s = scoreChoice(choices[i]);
    if (s > bestScore) {
      bestScore = s;
      bestChoice = choices[i];
    }
  }

  const prevPending = state.pendingEvent;
  const shouldRestoreOtherPending = Boolean(prevPending && prevPending.id !== event.id);
  state.pendingEvent = event;

  const result =
    resolveStoryEventChoice(state, bestChoice.id, effectiveRng) ?? {
      summary: `你根据自身性格选择了「${bestChoice.label}」。`,
      succeeded: true,
      statChanges: [],
    };

  if (shouldRestoreOtherPending && !state.pendingEvent) {
    state.pendingEvent = prevPending;
  }

  // Always add a compact digest entry if the event itself didn't publish a news item
  if (!result.news) {
    const priority = getEventPriority(event);
    const suffix = Math.floor(effectiveRng.next() * 1_000_000)
      .toString(36)
      .padStart(4, '0');
    const summaryArticle: NewsArticle = {
      id: `news_auto_${state.season}_${state.week}_${suffix}`,
      season: state.season,
      week: state.week,
      voice: 'official',
      outletName: OUTLET_NAMES.official,
      headline: `【周报简讯·${priority}级】${event.title}`,
      body: `依据你的性格倾向，你选择「${bestChoice.label}」——${result.summary}`,
      tags: ['自动处理', event.category, `优先级${priority}`],
      isImportant: false,
    };
    pushNewsArticles(state, [summaryArticle]);
  }

  return result;
}

/** Generate and attach a weekly digest article to `state.news`. */
export function appendWeeklyDigestNews(state: GameState, rng: SeededRNG): NewsArticle {
  const article = composeWeeklyDigestArticle(state, rng);
  pushNewsArticles(state, [article]);
  return article;
}

/** Generate and attach match press coverage to `state.news`. */
export function appendMatchPressNews(
  state: GameState,
  fixture: Parameters<typeof composeMatchPressArticles>[1],
  result: Parameters<typeof composeMatchPressArticles>[2],
  rng: SeededRNG,
): NewsArticle[] {
  const articles = composeMatchPressArticles(state, fixture, result, rng);
  pushNewsArticles(state, articles);
  return articles;
}

/** Generate and attach transfer/contract/oath news to `state.news`. */
export function appendTransferOrContractNews(
  state: GameState,
  context: TransferContractNewsContext,
  rng: SeededRNG,
): NewsArticle[] {
  const articles = composeTransferOrContractArticle(state, context, rng);
  pushNewsArticles(state, articles);
  return articles;
}

/** Generate and attach the 4-voice season-end special to `state.news`. */
export function appendSeasonEndSpecialNews(
  state: GameState,
  summary: Parameters<typeof composeSeasonEndSpecial>[1],
  rng: SeededRNG,
): NewsArticle[] {
  const articles = composeSeasonEndSpecial(state, summary, rng);
  pushNewsArticles(state, articles);
  return articles;
}
