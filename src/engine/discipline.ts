// Pure TypeScript Cross-Match Discipline & Suspension Engine
// Zero React/DOM dependencies — competition-isolated yellow/red card tracking

import type {
  DisciplineBucket,
  MatchCompetitionType,
  PlayerDisciplineState,
  PlayerState,
} from './types';

export const YELLOW_CARD_BAN_THRESHOLD: Record<DisciplineBucket, number> = {
  league: 5,
  domestic_cup: 2,
  continental: 3,
  international: 2,
};

const ALL_BUCKETS: readonly DisciplineBucket[] = [
  'league',
  'domestic_cup',
  'continental',
  'international',
] as const;

const BUCKET_LABELS: Record<DisciplineBucket, string> = {
  league: '联赛',
  domestic_cup: '国内杯赛',
  continental: '洲际俱乐部赛事',
  international: '国家队正式赛事',
};

export function createInitialDisciplineState(): PlayerDisciplineState {
  return {
    yellowsByBucket: {
      league: 0,
      domestic_cup: 0,
      continental: 0,
      international: 0,
    },
    suspensionsByBucket: {
      league: 0,
      domestic_cup: 0,
      continental: 0,
      international: 0,
    },
    totalYellowCards: 0,
    totalRedCards: 0,
  };
}

export function ensureDisciplineState(player: PlayerState): PlayerDisciplineState {
  if (!player.discipline) {
    player.discipline = createInitialDisciplineState();
    return player.discipline;
  }
  // Defensive normalization for older saves loaded without all buckets
  const defaults = createInitialDisciplineState();
  for (const b of ALL_BUCKETS) {
    if (typeof player.discipline.yellowsByBucket[b] !== 'number') {
      player.discipline.yellowsByBucket[b] = defaults.yellowsByBucket[b];
    }
    if (typeof player.discipline.suspensionsByBucket[b] !== 'number') {
      player.discipline.suspensionsByBucket[b] = defaults.suspensionsByBucket[b];
    }
  }
  if (typeof player.discipline.totalYellowCards !== 'number') {
    player.discipline.totalYellowCards = 0;
  }
  if (typeof player.discipline.totalRedCards !== 'number') {
    player.discipline.totalRedCards = 0;
  }
  return player.discipline;
}

export function competitionTypeToDisciplineBucket(
  type: MatchCompetitionType,
): DisciplineBucket | null {
  switch (type) {
    case 'league':
      return 'league';
    case 'domestic_cup':
      return 'domestic_cup';
    case 'ucl':
    case 'uel':
    case 'uecl':
    case 'libertadores':
    case 'afc_cl':
      return 'continental';
    case 'world_cup':
    case 'continental_cup':
      return 'international';
    case 'friendly':
      return null;
    default:
      return null;
  }
}

export function getDisciplineBucketLabel(bucket: DisciplineBucket): string {
  return BUCKET_LABELS[bucket];
}

export function isSuspendedForCompetition(
  player: PlayerState,
  competitionType: MatchCompetitionType,
): boolean {
  const bucket = competitionTypeToDisciplineBucket(competitionType);
  if (!bucket) return false;
  const remaining = player.discipline?.suspensionsByBucket?.[bucket] ?? 0;
  return remaining > 0;
}

export function consumeSuspensionForMatch(
  player: PlayerState,
  competitionType: MatchCompetitionType,
): boolean {
  const bucket = competitionTypeToDisciplineBucket(competitionType);
  if (!bucket) return false;
  const discipline = ensureDisciplineState(player);
  const current = discipline.suspensionsByBucket[bucket] ?? 0;
  if (current <= 0) return false;
  discipline.suspensionsByBucket[bucket] = Math.max(0, current - 1);
  return true;
}

export interface RecordDisciplineCardsInput {
  yellowCards: number;
  redCard: boolean;
  severeRed?: boolean;
}

export interface RecordDisciplineResult {
  suspendedAdded: number;
  reason: string | null;
}

export function recordMatchDiscipline(
  player: PlayerState,
  competitionType: MatchCompetitionType,
  cards: RecordDisciplineCardsInput,
  contextNote?: string,
): RecordDisciplineResult {
  const bucket = competitionTypeToDisciplineBucket(competitionType);
  // Friendlies neither accumulate cards toward bans nor add suspensions
  if (!bucket) {
    return { suspendedAdded: 0, reason: null };
  }

  const discipline = ensureDisciplineState(player);
  const safeYellows = Math.max(0, Math.round(cards.yellowCards || 0));
  const isTwoYellowRed = safeYellows >= 2;
  const isDismissed = Boolean(cards.redCard) || isTwoYellowRed;

  let suspendedAdded = 0;
  const reasons: string[] = [];

  if (safeYellows > 0) {
    discipline.totalYellowCards += isTwoYellowRed ? 2 : 1;
  }

  if (isDismissed) {
    discipline.totalRedCards += 1;
    const redBan = !isTwoYellowRed && cards.severeRed ? 2 : 1;
    discipline.suspensionsByBucket[bucket] += redBan;
    suspendedAdded += redBan;

    const redReason = isTwoYellowRed
      ? `两黄变红离场，${BUCKET_LABELS[bucket]}停赛 ${redBan} 场`
      : cards.severeRed
        ? `恶劣犯规直红离场，${BUCKET_LABELS[bucket]}停赛 ${redBan} 场`
        : `直红离场，${BUCKET_LABELS[bucket]}停赛 ${redBan} 场`;

    reasons.push(redReason);
    discipline.lastDismissalNote = contextNote ? `${contextNote} · ${redReason}` : redReason;
  }

  // Single yellow card accumulates toward the competition bucket threshold.
  // Two yellows resulting in a dismissal are handled solely by the red-card ban above.
  if (safeYellows === 1 && !isTwoYellowRed) {
    const threshold = YELLOW_CARD_BAN_THRESHOLD[bucket];
    discipline.yellowsByBucket[bucket] += 1;
    if (discipline.yellowsByBucket[bucket] >= threshold) {
      discipline.yellowsByBucket[bucket] = 0;
      discipline.suspensionsByBucket[bucket] += 1;
      suspendedAdded += 1;
      reasons.push(
        `${BUCKET_LABELS[bucket]}累计 ${threshold} 张黄牌，追加停赛 1 场`,
      );
    }
  }

  return {
    suspendedAdded,
    reason: reasons.length > 0 ? reasons.join('；') : null,
  };
}

/**
 * Resets accumulated single-yellow counts at season rollover.
 * Unserved red-card / prior suspensions legally carry over into the new season.
 */
export function resetDisciplineForNewSeason(player: PlayerState): void {
  const discipline = ensureDisciplineState(player);
  for (const bucket of ALL_BUCKETS) {
    discipline.yellowsByBucket[bucket] = 0;
  }
  // suspensionsByBucket intentionally preserved across seasons!
}

export function getPendingSuspensionSummary(
  player: PlayerState,
): { bucket: DisciplineBucket; label: string; games: number }[] {
  const discipline = player.discipline;
  if (!discipline) return [];
  const items: { bucket: DisciplineBucket; label: string; games: number }[] = [];
  for (const bucket of ALL_BUCKETS) {
    const games = discipline.suspensionsByBucket[bucket] ?? 0;
    if (games > 0) {
      items.push({ bucket, label: BUCKET_LABELS[bucket], games });
    }
  }
  return items;
}
