// Pure TypeScript Career Match Memories Engine
// Persists up to 24 landmark match memories for press, archive, and retirement biography

import type { CareerMatchMemory, CareerMemoryTag, PlayerState } from './types';

export const MAX_CAREER_MEMORIES = 24;

const POSITIVE_TAGS: ReadonlySet<CareerMemoryTag> = new Set([
  'final_winner',
  'international_glory',
  'penalty_redemption',
  'injured_trophy',
  'loyalty_stand',
]);

const REGRET_TAGS: ReadonlySet<CareerMemoryTag> = new Set([
  'penalty_miss',
  'red_card_heartbreak',
]);

const TAG_PRIORITY: Record<CareerMemoryTag, number> = {
  final_winner: 100,
  international_glory: 96,
  penalty_redemption: 92,
  injured_trophy: 88,
  penalty_miss: 84,
  red_card_heartbreak: 80,
  former_club_away: 76,
  loyalty_stand: 74,
};

function memoryOrderScore(a: CareerMatchMemory): number {
  return a.season * 10_000 + a.week * 150 + Math.min(130, Math.max(0, a.minute));
}

function compareMemoriesByImpact(a: CareerMatchMemory, b: CareerMatchMemory): number {
  if (b.importance !== a.importance) return b.importance - a.importance;
  const tagDiff = (TAG_PRIORITY[b.tag] ?? 50) - (TAG_PRIORITY[a.tag] ?? 50);
  if (tagDiff !== 0) return tagDiff;
  return memoryOrderScore(b) - memoryOrderScore(a);
}

/**
 * Records a high-impact match memory on player.careerMemories.
 * Deduplicates by memory.id or (fixtureId + tag), retaining the highest-importance version,
 * and keeps at most the 24 most significant memories.
 */
export function recordCareerMemory(
  player: PlayerState,
  memory: CareerMatchMemory,
): CareerMatchMemory[] {
  const existing = Array.isArray(player.careerMemories) ? [...player.careerMemories] : [];
  const idx = existing.findIndex(
    (m) =>
      m.id === memory.id ||
      (Boolean(memory.fixtureId) && m.fixtureId === memory.fixtureId && m.tag === memory.tag),
  );

  if (idx >= 0) {
    const prev = existing[idx];
    // Merge consequenceIds and prefer higher importance / fresher text
    const mergedConsequences = Array.from(
      new Set([...prev.consequenceIds, ...memory.consequenceIds]),
    );
    if (memory.importance >= prev.importance) {
      existing[idx] = { ...memory, consequenceIds: mergedConsequences };
    } else {
      existing[idx] = { ...prev, consequenceIds: mergedConsequences };
    }
  } else {
    existing.push({
      ...memory,
      consequenceIds: Array.from(new Set(memory.consequenceIds)),
    });
  }

  existing.sort(compareMemoriesByImpact);
  const capped = existing.slice(0, MAX_CAREER_MEMORIES);
  player.careerMemories = capped;
  return capped;
}

export interface CareerMemorySummary {
  topFiveMatches: CareerMatchMemory[];
  greatestNight: CareerMatchMemory | null;
  biggestRegret: CareerMatchMemory | null;
  hasUnredeemedPenaltyMiss: boolean;
  hasFormerClubGrudge: boolean;
}

export function summarizeCareerMemories(
  memories: readonly CareerMatchMemory[] | undefined,
): CareerMemorySummary {
  const list = Array.isArray(memories) ? [...memories] : [];
  if (list.length === 0) {
    return {
      topFiveMatches: [],
      greatestNight: null,
      biggestRegret: null,
      hasUnredeemedPenaltyMiss: false,
      hasFormerClubGrudge: false,
    };
  }

  const sortedByImpact = [...list].sort(compareMemoriesByImpact);
  const topFiveMatches = sortedByImpact.slice(0, 5);

  const positives = sortedByImpact.filter((m) => POSITIVE_TAGS.has(m.tag));
  const regrets = sortedByImpact.filter((m) => REGRET_TAGS.has(m.tag));

  const greatestNight = positives.length > 0 ? positives[0] : null;
  const biggestRegret = regrets.length > 0 ? regrets[0] : null;

  let latestMissOrder = -1;
  let latestRedemptionOrder = -1;
  for (const m of list) {
    const order = memoryOrderScore(m);
    if (m.tag === 'penalty_miss' && order > latestMissOrder) {
      latestMissOrder = order;
    }
    if (m.tag === 'penalty_redemption' && order > latestRedemptionOrder) {
      latestRedemptionOrder = order;
    }
  }

  const hasUnredeemedPenaltyMiss =
    latestMissOrder >= 0 && latestRedemptionOrder <= latestMissOrder;
  const hasFormerClubGrudge = list.some((m) => m.tag === 'former_club_away');

  return {
    topFiveMatches,
    greatestNight,
    biggestRegret,
    hasUnredeemedPenaltyMiss,
    hasFormerClubGrudge,
  };
}
