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
  type EventResolutionResult,
  type StoryArcMeta,
  type StoryEventTemplate,
} from '../data/storyEvents';
import { isSummerWindow, isWinterWindow } from './constants';
import { SeededRNG } from './prng';
import type {
  ActiveStoryEvent,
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
  STORY_EVENT_TEMPLATES.map((tpl) => [tpl.id, tpl]),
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
  options?: { forceDynamic?: boolean; ignoreWeeklyRoll?: boolean },
): ActiveStoryEvent | null {
  if (state.pendingEvent || state.player.retired) {
    return null;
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

  if (activeArcCandidates.length > 0) {
    const shouldFireArc = options?.ignoreWeeklyRoll ? true : rng.chance(0.58);
    if (shouldFireArc) {
      const chosen = rng.weightedPick(
        activeArcCandidates.map((item) => ({ item, weight: item.weight })),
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
  const active = state.pendingEvent;
  if (!active) return null;

  const template = TEMPLATE_BY_ID.get(active.id);
  if (!template) {
    state.pendingEvent = null;
    return {
      summary: '你已作出决定，生活与赛程继续向前推进。',
      succeeded: true,
      statChanges: [],
    };
  }

  const result = template.resolve(state, choiceId, rng);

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
    const uniqueSuffix = Math.floor(rng.next() * 1_000_000)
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
