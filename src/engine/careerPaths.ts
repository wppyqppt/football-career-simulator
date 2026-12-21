// ============================================================================
// Pure Emergent Career Path Evaluation Engine (Wave 9D-2: #97-#100)
// Derives One-Club Icon vs Elite Nomad vs Wandering Journeyman purely from
// existing career records. Zero persisted fields, zero RNG, zero mutation,
// zero circular dependencies, zero fog-of-war leaks.
// ============================================================================

import { isFiniteNumber, isPlainObject, isSafeEntityKey, safeGet } from './safeLookup';
import type { ClubData, GameState } from './types';

// ============================================================================
// Public UI Report Types (Fog-of-War Safe)
// ============================================================================

export type EmergentCareerPathId =
  | 'one_club_icon'
  | 'elite_nomad'
  | 'wandering_journeyman'
  | 'uncommitted';

export type EmergentCareerPathStage = 'none' | 'budding' | 'established' | 'legend';

export interface EmergentCareerPathReport {
  pathId: EmergentCareerPathId;
  stage: EmergentCareerPathStage;
  title: string;
  stageLabel: string;
  badgeText: string;
  anchorClubId: string | null;
  anchorClubName: string | null;
  permanentClubCount: number;
  eliteClubCount: number;
  distinctLeagueCount: number;
  anchorSeasons: number;
  summary: string;
  gainNote: string;
  sacrificeNote: string;
  negotiationHint: string | null;
}

// ============================================================================
// Engine-Internal Profile Types (NEVER expose raw numbers directly to UI)
// ============================================================================

export interface CareerPathNegotiationProfile {
  pathId: EmergentCareerPathId;
  stage: EmergentCareerPathStage;
  toleranceDelta: number;
  patienceLossMultiplier: number;
  renewalWageFloorMultiplier: number;
  signingBonusMultiplier: number;
  qualitativeClubNote: string | null;
}

export interface CareerPathLockerRoomProfile {
  pathId: EmergentCareerPathId;
  stage: EmergentCareerPathStage;
  standingScoreDelta: number;
  arrivalSupportFloor: number;
}

// ============================================================================
// Internal Prototype-Safe Helpers
// ============================================================================

interface PermanentClubEntry {
  clubId: string;
  clubName: string;
  seasons: Set<number>;
  apps: number;
  leagueId: string | null;
  isElite: boolean;
}

const CORRUPTED_TEXT_RE = /\[object Object\]|\bNaN\b|\b(?:-)?Infinity\b|\bundefined\b/g;
const EXTRA_UNSAFE_KEYS = new Set<string>([
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
]);

function isSafeKey(value: unknown): value is string {
  return isSafeEntityKey(value) && !EXTRA_UNSAFE_KEYS.has(value);
}

function isValidSeason(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 1900 && value <= 2200;
}

function nonNegInt(value: unknown): number {
  if (!isFiniteNumber(value) || value <= 0) return 0;
  return Math.trunc(value);
}

function cleanLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(CORRUPTED_TEXT_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned && cleaned !== 'null' ? cleaned : fallback;
}

function getClubRecord(clubs: unknown, clubId: string): ClubData | undefined {
  if (!isPlainObject(clubs) || !isSafeKey(clubId)) return undefined;
  const raw = safeGet(clubs, clubId);
  return isPlainObject(raw) ? (raw as unknown as ClubData) : undefined;
}

function resolveClubName(clubs: unknown, clubId: string, fallbackName?: unknown): string {
  const club = getClubRecord(clubs, clubId);
  if (club) {
    const name = cleanLabel(club.name, '');
    if (name) return name;
    const shortName = cleanLabel(club.shortName, '');
    if (shortName) return shortName;
  }
  const fallback = cleanLabel(fallbackName, '');
  return fallback || clubId;
}

function resolveLeagueId(clubs: unknown, clubId: string, fallbackLeagueId?: unknown): string | null {
  const club = getClubRecord(clubs, clubId);
  if (club && isSafeKey(club.leagueId)) return club.leagueId;
  if (isSafeKey(fallbackLeagueId)) return fallbackLeagueId;
  return null;
}

function isClubElite(clubs: unknown, clubId: string): boolean {
  const club = getClubRecord(clubs, clubId);
  return Boolean(club && isFiniteNumber(club.reputation) && club.reputation >= 80);
}

function ensurePermanentClub(
  map: Map<string, PermanentClubEntry>,
  clubs: unknown,
  clubId: string,
  fallbackName?: unknown,
  fallbackLeagueId?: unknown,
): PermanentClubEntry {
  const existing = map.get(clubId);
  if (existing) {
    if (!existing.leagueId) {
      existing.leagueId = resolveLeagueId(clubs, clubId, fallbackLeagueId);
    }
    if (!existing.isElite) {
      existing.isElite = isClubElite(clubs, clubId);
    }
    const candidateName = resolveClubName(clubs, clubId, fallbackName);
    if (existing.clubName === clubId && candidateName !== clubId) {
      existing.clubName = candidateName;
    }
    return existing;
  }
  const created: PermanentClubEntry = {
    clubId,
    clubName: resolveClubName(clubs, clubId, fallbackName),
    seasons: new Set<number>(),
    apps: 0,
    leagueId: resolveLeagueId(clubs, clubId, fallbackLeagueId),
    isElite: isClubElite(clubs, clubId),
  };
  map.set(clubId, created);
  return created;
}

function countMajorTrophies(rawTrophies: unknown, fallbackSeason: number): number {
  if (!Array.isArray(rawTrophies)) return 0;
  const seen = new Set<string>();
  let count = 0;
  for (const item of rawTrophies) {
    if (!isPlainObject(item)) continue;
    const tier = item.tier;
    if (tier !== 'major' && tier !== 'legendary') continue;
    const season = isValidSeason(item.season) ? item.season : fallbackSeason;
    const name = cleanLabel(item.name, '');
    const clubName = cleanLabel(item.clubName, '');
    const dedupKey = isSafeKey(item.id) ? `id:${item.id}` : `sig:${season}|${name}|${clubName}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    count++;
  }
  return count;
}

// ============================================================================
// Narrative Copy Builders (Qualitative Only — ZERO %, ZERO Hidden Numbers)
// ============================================================================

function buildReportCopy(
  pathId: EmergentCareerPathId,
  stage: EmergentCareerPathStage,
  anchorClubName: string | null,
): Pick<
  EmergentCareerPathReport,
  'title' | 'stageLabel' | 'badgeText' | 'summary' | 'gainNote' | 'sacrificeNote' | 'negotiationHint'
> {
  const anchor = anchorClubName ?? '母队';

  if (pathId === 'one_club_icon') {
    const title = '一人一城';
    if (stage === 'legend') {
      return {
        title,
        stageLabel: '永恒图腾',
        badgeText: '一人一城 · 永恒图腾',
        summary: `纵贯漫长岁月始终守护 ${anchor}，拒绝浮华喧嚣，把整个黄金时代刻进了同一片看台的记忆里。`,
        gainNote: '在母队续约时赢得管理层额外敬重与诚意，更衣室凝聚力与主场威望显著稳固。',
        sacrificeNote: '放弃了跨联赛逐鹿豪门的漂泊红利，转投他队谈判时对方往往更加审慎，也少了多重豪门履历光环。',
        negotiationHint: '母队续约时管理层更愿展现额外诚意；若转投他队，对方谈判节奏将更趋谨慎。',
      };
    }
    if (stage === 'established') {
      return {
        title,
        stageLabel: '球队旗帜',
        badgeText: '一人一城 · 球队旗帜',
        summary: `连续多年扎根 ${anchor}，用稳定的坚守与担当逐步成长为球队不可或缺的精神旗帜。`,
        gainNote: '在母队续约时更受管理层信赖与厚待，更衣室话语权稳步提升。',
        sacrificeNote: '主动舍弃了频繁跳槽带来的签字费与新鲜舞台，他队在谈判桌上也会顾虑这份深厚羁绊。',
        negotiationHint: '留守母队续约更易赢得信任空间；若转投他队，对方会顾虑你与旧主的羁绊。',
      };
    }
    return {
      title,
      stageLabel: '城市之子',
      badgeText: '一人一城 · 城市之子',
      summary: `已在 ${anchor} 连续效力多个赛季，一人一城的轮廓正伴随着主场歌声悄然浮现。`,
      gainNote: '正在积累母队球迷与更衣室的长期信任，尚未形成实质性的谈判倾斜。',
      sacrificeNote: '若此时转身远走，多年扎根母队攒下的归属感与传奇可能都将从头开始。',
      negotiationHint: null,
    };
  }

  if (pathId === 'elite_nomad') {
    const title = '豪门漂泊者';
    if (stage === 'legend') {
      return {
        title,
        stageLabel: '跨国征服者',
        badgeText: '豪门漂泊者 · 跨国征服者',
        summary: '穿梭于多家顶级豪门与联赛之间，用跨国履历与大场面历练铸就了极具锋芒的漂泊传奇。',
        gainNote: '在约转会或博斯曼预签时更具市场号召力，新东家更愿开出优厚签字费，入队初期也能迅速站稳更衣室。',
        sacrificeNote: '漂泊履历令现任管理层续约时更加戒备，初登新更衣室的第一季仍需亲手化解老臣的审视目光。',
        negotiationHint: '在约转会与博斯曼预签时新东家更愿开出高额签字费；但与现东家续约时对方会更加谨慎。',
      };
    }
    if (stage === 'established') {
      return {
        title,
        stageLabel: '豪门雇佣兵',
        badgeText: '豪门漂泊者 · 豪门雇佣兵',
        summary: '先后辗转多支豪门劲旅并跨足不同联赛，逐步活成了转会市场上备受追捧的即战力名片。',
        gainNote: '在约转会与博斯曼预签中更容易争取丰厚签字费，加盟新东家后也能更快赢得更衣室尊重。',
        sacrificeNote: '现任东家在续约时难免顾虑你的流动倾向，初到新球队的首个赛季更衣室根基也偏脆弱。',
        negotiationHint: '在约转会与博斯曼预签更看重你的豪门履历；但现东家在续约谈判中会保留更多戒心。',
      };
    }
    return {
      title,
      stageLabel: '冠军逐梦者',
      badgeText: '豪门漂泊者 · 冠军逐梦者',
      summary: '已开始在不同豪门与舞台之间寻找更高上限，一条锐意进取的逐冠迁徙路线正在成形。',
      gainNote: '正在累积豪门即战力履历，尚未在谈判桌或更衣室触发明显倾斜。',
      sacrificeNote: '若继续频繁更换门庭，很难在任何一座主场沉淀出一人一城的深厚归属。',
      negotiationHint: null,
    };
  }

  if (pathId === 'wandering_journeyman') {
    const title = '绿茵旅人';
    if (stage === 'legend') {
      return {
        title,
        stageLabel: '四海为家',
        badgeText: '绿茵旅人 · 四海为家',
        summary: '足迹遍布多座城市与不同联赛，没有豪门光环庇佑，却用顽强的适应力写下真实的足坛漂泊志。',
        gainNote: '多队历练赋予你开阔的足球视野与环境适应力，谈判与更衣室节奏保持中性平稳。',
        sacrificeNote: '辗转之间难以累积单一母队的长期威望，也暂未形成顶级豪门履历的议价加成。',
        negotiationHint: null,
      };
    }
    if (stage === 'established') {
      return {
        title,
        stageLabel: '联赛过客',
        badgeText: '绿茵旅人 · 联赛过客',
        summary: '辗转多家俱乐部积累了丰富的赛场阅历，是见惯风雨与更迭的职业旅人。',
        gainNote: '多队历练赋予你开阔的足球视野与环境适应力，谈判与更衣室节奏保持中性平稳。',
        sacrificeNote: '辗转之间难以累积单一母队的长期威望，也暂未形成顶级豪门履历的议价加成。',
        negotiationHint: null,
      };
    }
    return {
      title,
      stageLabel: '浪迹初程',
      badgeText: '绿茵旅人 · 浪迹初程',
      summary: '已经历过多次环境转换，正在寻找真正能够停驻或者冲刺巅峰的下一站。',
      gainNote: '多队历练赋予你开阔的足球视野与环境适应力，谈判与更衣室节奏保持中性平稳。',
      sacrificeNote: '辗转之间难以累积单一母队的长期威望，也暂未形成顶级豪门履历的议价加成。',
      negotiationHint: null,
    };
  }

  return {
    title: '旅途初启',
    stageLabel: '尚未定型',
    badgeText: '旅途初启 · 尚未定型',
    summary: '职业轨迹仍在展开之中，既有机会在熟悉的主场扎根成长，也可能踏上奔赴四方豪门的征途。',
    gainNote: '当前暂无路径倾斜，每一次留守或转会都将悄然塑造你的长期标签。',
    sacrificeNote: '尚未沉淀出明确的路线红利，也未背负路径带来的额外顾虑。',
    negotiationHint: null,
  };
}

// ============================================================================
// Core Pure Evaluator (#97)
// ============================================================================

export function evaluateEmergentCareerPath(state: Readonly<GameState>): EmergentCareerPathReport {
  const player = isPlainObject(state) && isPlainObject(state.player) ? state.player : null;
  const world = isPlainObject(state) && isPlainObject(state.world) ? state.world : null;
  const clubs = world && isPlainObject(world.clubs) ? world.clubs : null;
  const currentSeason = isPlainObject(state) && isValidSeason(state.season) ? state.season : 2025;

  if (!player) {
    const copy = buildReportCopy('uncommitted', 'none', null);
    return {
      pathId: 'uncommitted',
      stage: 'none',
      ...copy,
      anchorClubId: null,
      anchorClubName: null,
      permanentClubCount: 0,
      eliteClubCount: 0,
      distinctLeagueCount: 0,
      anchorSeasons: 0,
    };
  }

  const permanentClubMap = new Map<string, PermanentClubEntry>();
  const loanClubIds = new Set<string>();
  const mergedSeasonClubKeys = new Set<string>();
  const seenExactHistoryRows = new Set<string>();

  // 1. Collect from authoritative seasonHistory (deduplicating exact duplicate rows for P2-01)
  const history = Array.isArray(state.seasonHistory) ? state.seasonHistory : [];
  for (const row of history) {
    if (!isPlainObject(row)) continue;
    const clubId = row.clubId;
    if (!isSafeKey(clubId)) continue;

    if (row.isLoan === true) {
      loanClubIds.add(clubId);
      continue;
    }

    const apps = nonNegInt(row.appearances);
    const hasTrophies = Array.isArray(row.trophies) && row.trophies.length > 0;
    if (apps === 0 && !hasTrophies) continue;

    const exactSig = `${isValidSeason(row.season) ? row.season : 'na'}|${clubId}|${apps}|${nonNegInt(row.starts)}|${nonNegInt(row.minutes)}|${nonNegInt(row.goals)}|${nonNegInt(row.assists)}|${hasTrophies ? row.trophies.filter((t): t is string => typeof t === 'string').join(',') : ''}`;
    if (seenExactHistoryRows.has(exactSig)) continue;
    seenExactHistoryRows.add(exactSig);

    const entry = ensurePermanentClub(permanentClubMap, clubs, clubId, row.clubName, row.leagueId);
    entry.apps += apps;
    if (isValidSeason(row.season)) {
      entry.seasons.add(row.season);
      mergedSeasonClubKeys.add(`${row.season}|${clubId}`);
    }
  }

  // 2. Collect current registered club / pure loan parent handling
  const isFreeAgent = player.isFreeAgent === true;
  const contract = isPlainObject(player.contract) ? player.contract : null;
  const isOnLoan = Boolean(!isFreeAgent && contract && contract.isLoan === true);
  // P2-02: A permanent non-loan registration at a different club (e.g. post-loan_buyout at 0 apps)
  // immediately revokes one_club_icon even before the first appearance at the new club.
  let hasPermanentMoveAway = false;

  if (isOnLoan) {
    if (isSafeKey(player.clubId)) {
      loanClubIds.add(player.clubId);
    }
    const parentClubId = isSafeKey(contract?.parentClubId)
      ? contract.parentClubId
      : isPlainObject(player.parentContract) && isSafeKey(player.parentContract.clubId)
        ? player.parentContract.clubId
        : null;
    if (parentClubId) {
      ensurePermanentClub(permanentClubMap, clubs, parentClubId);
    }
  } else if (!isFreeAgent && isSafeKey(player.clubId)) {
    const curClubId = player.clubId;
    if (permanentClubMap.size > 0 && !permanentClubMap.has(curClubId)) {
      hasPermanentMoveAway = true;
    }
    const curStats = isPlainObject(player.currentSeasonStats) ? player.currentSeasonStats : null;
    const curStatsMatchesClub = Boolean(
      curStats &&
        curStats.isLoan !== true &&
        (!isSafeKey(curStats.clubId) || curStats.clubId === curClubId),
    );
    const curStatsApps = curStatsMatchesClub ? nonNegInt(curStats?.appearances) : 0;
    const curStatsSeason =
      curStatsMatchesClub && isValidSeason(curStats?.season)
        ? curStats.season
        : isValidSeason(state.season)
          ? state.season
          : null;

    const isFirstClub = permanentClubMap.size === 0;
    const alreadyInPermanent = permanentClubMap.has(curClubId);
    const shouldIncludeCurrent = curStatsApps > 0 || alreadyInPermanent || isFirstClub;

    if (shouldIncludeCurrent) {
      const entry = ensurePermanentClub(
        permanentClubMap,
        clubs,
        curClubId,
        curStatsMatchesClub ? curStats?.clubName : undefined,
        curStatsMatchesClub ? curStats?.leagueId : undefined,
      );
      const seasonClubKey = curStatsSeason !== null ? `${curStatsSeason}|${curClubId}` : null;
      const alreadyMerged = seasonClubKey !== null && mergedSeasonClubKeys.has(seasonClubKey);
      if (curStatsApps > 0 && !alreadyMerged) {
        entry.apps += curStatsApps;
      }
      if ((curStatsApps > 0 || isFirstClub) && curStatsSeason !== null) {
        entry.seasons.add(curStatsSeason);
      }
    }
  }

  // 3. Conservative formerClubIds check (#97 fail-closed)
  let hasUnexplainedFormerClub = false;
  if (Array.isArray(player.formerClubIds)) {
    for (const formerId of player.formerClubIds) {
      if (!isSafeKey(formerId)) continue;
      if (!permanentClubMap.has(formerId) && !loanClubIds.has(formerId)) {
        hasUnexplainedFormerClub = true;
      }
    }
  }

  // 4. Oathbreaker imprint immediately overrides loyal_totem & disqualifies one_club_icon
  const hasOathbreaker =
    Array.isArray(player.imprints) &&
    player.imprints.some((im) => isPlainObject(im) && im.id === 'oathbreaker');

  // 5. Aggregates across permanent clubs only
  const permanentEntries = Array.from(permanentClubMap.values()).sort(
    (a, b) =>
      b.seasons.size - a.seasons.size ||
      b.apps - a.apps ||
      a.clubId.localeCompare(b.clubId),
  );

  const permanentClubCount = permanentEntries.length;
  const eliteClubCount = permanentEntries.filter((e) => e.isElite).length;
  const distinctLeagues = new Set<string>();
  let totalPermanentApps = 0;
  for (const e of permanentEntries) {
    if (e.leagueId) distinctLeagues.add(e.leagueId);
    totalPermanentApps += e.apps;
  }
  const distinctLeagueCount = distinctLeagues.size;
  const anchorEntry = permanentEntries[0] ?? null;
  const anchorClubId = anchorEntry ? anchorEntry.clubId : null;
  const anchorClubName = anchorEntry ? anchorEntry.clubName : null;
  const anchorSeasons = anchorEntry ? anchorEntry.seasons.size : 0;
  const anchorApps = anchorEntry ? anchorEntry.apps : 0;
  const majorTrophies = countMajorTrophies(state.trophies, currentSeason);

  // 6. Strict Mutual-Exclusion Path Classification
  let pathId: EmergentCareerPathId = 'uncommitted';
  let stage: EmergentCareerPathStage = 'none';

  if (!hasOathbreaker && permanentClubCount === 1 && !hasUnexplainedFormerClub && !hasPermanentMoveAway) {
    if (anchorSeasons >= 8 && anchorApps >= 180) {
      pathId = 'one_club_icon';
      stage = 'legend';
    } else if (anchorSeasons >= 5 && anchorApps >= 90) {
      pathId = 'one_club_icon';
      stage = 'established';
    } else if (anchorSeasons >= 3 && anchorApps >= 30) {
      pathId = 'one_club_icon';
      stage = 'budding';
    }
  }

  if (pathId === 'uncommitted' && permanentClubCount >= 2) {
    if (
      (eliteClubCount >= 3 && distinctLeagueCount >= 2 && totalPermanentApps >= 120) ||
      (eliteClubCount >= 2 &&
        distinctLeagueCount >= 3 &&
        totalPermanentApps >= 120 &&
        majorTrophies >= 2)
    ) {
      pathId = 'elite_nomad';
      stage = 'legend';
    } else if (
      (eliteClubCount >= 2 && distinctLeagueCount >= 2 && totalPermanentApps >= 60) ||
      (permanentClubCount >= 3 &&
        eliteClubCount >= 1 &&
        distinctLeagueCount >= 2 &&
        totalPermanentApps >= 80)
    ) {
      pathId = 'elite_nomad';
      stage = 'established';
    } else if (
      (eliteClubCount >= 2 && totalPermanentApps >= 35) ||
      (permanentClubCount >= 3 && eliteClubCount >= 1 && totalPermanentApps >= 45)
    ) {
      pathId = 'elite_nomad';
      stage = 'budding';
    }
  }

  if (pathId === 'uncommitted' && permanentClubCount >= 3 && totalPermanentApps >= 45) {
    pathId = 'wandering_journeyman';
    if (permanentClubCount >= 5 && distinctLeagueCount >= 2) {
      stage = 'legend';
    } else if (permanentClubCount >= 4) {
      stage = 'established';
    } else {
      stage = 'budding';
    }
  }

  const copy = buildReportCopy(pathId, stage, anchorClubName);
  return {
    pathId,
    stage,
    ...copy,
    anchorClubId,
    anchorClubName,
    permanentClubCount,
    eliteClubCount,
    distinctLeagueCount,
    anchorSeasons,
  };
}

// ============================================================================
// Negotiation & Locker Room Engine-Internal Profiles (#98, #99)
// ============================================================================

export function getCareerPathNegotiationProfile(
  state: Readonly<GameState>,
  type: 'renewal' | 'transfer' | 'loan' | 'bosman',
  targetClubId: string,
): CareerPathNegotiationProfile {
  const report = evaluateEmergentCareerPath(state);
  const neutral: CareerPathNegotiationProfile = {
    pathId: report.pathId,
    stage: report.stage,
    toleranceDelta: 0,
    patienceLossMultiplier: 1,
    renewalWageFloorMultiplier: 1,
    signingBonusMultiplier: 1,
    qualitativeClubNote: null,
  };

  const player = isPlainObject(state) && isPlainObject(state.player) ? state.player : null;
  if (!player || player.retired === true || player.isFreeAgent === true) return neutral;
  if (type === 'loan' || !isSafeKey(targetClubId)) return neutral;
  if (report.stage === 'none' || report.stage === 'budding') return neutral;
  if (report.pathId === 'uncommitted' || report.pathId === 'wandering_journeyman') return neutral;

  const isLegend = report.stage === 'legend';
  const currentRegisteredClubId = isSafeKey(player.clubId) ? player.clubId : null;

  if (report.pathId === 'one_club_icon') {
    if (type === 'renewal' && targetClubId === report.anchorClubId) {
      return {
        pathId: report.pathId,
        stage: report.stage,
        toleranceDelta: isLegend ? 3.5 : 2.0,
        patienceLossMultiplier: isLegend ? 0.82 : 0.88,
        renewalWageFloorMultiplier: isLegend ? 1.07 : 1.04,
        signingBonusMultiplier: 1,
        qualitativeClubNote: '管理层敬重你多年一人一城的坚守，在续约桌上展现了额外诚意。',
      };
    }
    if ((type === 'transfer' || type === 'bosman') && targetClubId !== report.anchorClubId) {
      return {
        pathId: report.pathId,
        stage: report.stage,
        toleranceDelta: isLegend ? -1.5 : -1.0,
        patienceLossMultiplier: isLegend ? 1.1 : 1.06,
        renewalWageFloorMultiplier: 1,
        signingBonusMultiplier: 1,
        qualitativeClubNote: '你与母队多年的深厚羁绊让谈判节奏更趋谨慎。',
      };
    }
    return neutral;
  }

  if (report.pathId === 'elite_nomad') {
    if ((type === 'transfer' || type === 'bosman') && targetClubId !== currentRegisteredClubId) {
      return {
        pathId: report.pathId,
        stage: report.stage,
        toleranceDelta: isLegend ? 3.5 : 2.0,
        patienceLossMultiplier: isLegend ? 0.88 : 0.92,
        renewalWageFloorMultiplier: 1,
        signingBonusMultiplier: isLegend ? 1.16 : 1.1,
        qualitativeClubNote: '你跨联赛征战豪门的履历让新东家更愿意以高额签字费争取即战力。',
      };
    }
    if (type === 'renewal' && targetClubId === currentRegisteredClubId) {
      return {
        pathId: report.pathId,
        stage: report.stage,
        toleranceDelta: isLegend ? -2.5 : -1.5,
        patienceLossMultiplier: isLegend ? 1.15 : 1.1,
        renewalWageFloorMultiplier: 1,
        signingBonusMultiplier: 1,
        qualitativeClubNote: '管理层对你过往频繁转会的履历仍有顾虑，续约空间更趋谨慎。',
      };
    }
  }

  return neutral;
}

/**
 * Context-aware qualitative negotiation hint for UI (#98, #100, P2-03).
 * Returns a safe qualitative hint ONLY when the active negotiation actually has
 * non-neutral emergent path leverage/caution (returns null for free agents, loans,
 * uncommitted/budding stages, or invalid targets so UI never contradicts mechanics).
 */
export function getCareerPathNegotiationHint(
  state: Readonly<GameState>,
  type: 'renewal' | 'transfer' | 'loan' | 'bosman',
  targetClubId: string,
): string | null {
  const profile = getCareerPathNegotiationProfile(state, type, targetClubId);
  const isActiveModifier =
    profile.toleranceDelta !== 0 ||
    profile.patienceLossMultiplier !== 1 ||
    profile.renewalWageFloorMultiplier !== 1 ||
    profile.signingBonusMultiplier !== 1;
  if (!isActiveModifier) return null;
  return profile.qualitativeClubNote;
}

/**
 * Deduplicated consecutive seasons count for the player's current registered club spell (#99, P1-01).
 * Immune to whether finalizeSeasonAndAdvance has already merged currentSeasonStats into seasonHistory:
 * - Season 1 at a new club returns 1 (both before AND after seasonHistory.push).
 * - Season 2 at the same club returns 2.
 */
export function getDistinctSeasonsAtCurrentClub(state: Readonly<GameState>): number {
  if (!isPlainObject(state) || !isPlainObject(state.player)) return 0;
  const player = state.player;
  if (player.isFreeAgent === true || !isSafeKey(player.clubId)) return 0;
  const curClubId = player.clubId;

  const seasonClubOrder: Array<{ season: number; clubId: string }> = [];
  const history = Array.isArray(state.seasonHistory) ? state.seasonHistory : [];
  for (const row of history) {
    if (!isPlainObject(row) || row.isLoan === true) continue;
    if (!isSafeKey(row.clubId) || !isValidSeason(row.season)) continue;
    seasonClubOrder.push({ season: row.season, clubId: row.clubId });
  }

  const curContract = isPlainObject(player.contract) ? player.contract : null;
  const isOnLoan = Boolean(curContract && curContract.isLoan === true);
  if (!isOnLoan) {
    const curStats = isPlainObject(player.currentSeasonStats) ? player.currentSeasonStats : null;
    const activeSeason =
      curStats && isValidSeason(curStats.season)
        ? curStats.season
        : isValidSeason(state.season)
          ? state.season
          : null;
    if (activeSeason !== null) {
      seasonClubOrder.push({ season: activeSeason, clubId: curClubId });
    }
  }

  // Group clubs per season, then walk descending from the latest season to count the current consecutive spell
  const clubsBySeason = new Map<number, Set<string>>();
  for (const entry of seasonClubOrder) {
    let set = clubsBySeason.get(entry.season);
    if (!set) {
      set = new Set<string>();
      clubsBySeason.set(entry.season, set);
    }
    set.add(entry.clubId);
  }

  const sortedSeasons = Array.from(clubsBySeason.keys()).sort((a, b) => b - a);
  const consecutiveSeasons = new Set<number>();
  for (const s of sortedSeasons) {
    const clubsInSeason = clubsBySeason.get(s)!;
    if (clubsInSeason.has(curClubId)) {
      consecutiveSeasons.add(s);
      // If the player transferred mid-season into curClubId from another club in the same season,
      // stop counting earlier seasons from the previous club spell.
      if (clubsInSeason.size > 1) break;
    } else if (consecutiveSeasons.size > 0) {
      break;
    }
  }

  return consecutiveSeasons.size;
}

export function getCareerPathLockerRoomProfile(
  state: Readonly<GameState>,
  seasonsAtClub: number,
): CareerPathLockerRoomProfile {
  const report = evaluateEmergentCareerPath(state);
  const neutral: CareerPathLockerRoomProfile = {
    pathId: report.pathId,
    stage: report.stage,
    standingScoreDelta: 0,
    arrivalSupportFloor: 0,
  };

  const player = isPlainObject(state) && isPlainObject(state.player) ? state.player : null;
  if (!player || player.retired === true || player.isFreeAgent === true) return neutral;
  if (report.stage === 'none' || report.stage === 'budding') return neutral;

  const isOnLoan = isPlainObject(player.contract) && player.contract.isLoan === true;
  const currentRegisteredClubId = isSafeKey(player.clubId) ? player.clubId : null;

  if (
    report.pathId === 'one_club_icon' &&
    !isOnLoan &&
    currentRegisteredClubId !== null &&
    currentRegisteredClubId === report.anchorClubId
  ) {
    return {
      pathId: report.pathId,
      stage: report.stage,
      standingScoreDelta: report.stage === 'legend' ? 7 : 4,
      arrivalSupportFloor: 0,
    };
  }

  if (report.pathId === 'elite_nomad') {
    const safeSeasonsAtClub = isFiniteNumber(seasonsAtClub) ? seasonsAtClub : 0;
    return {
      pathId: report.pathId,
      stage: report.stage,
      standingScoreDelta: safeSeasonsAtClub <= 1 ? -3 : 0,
      arrivalSupportFloor: isOnLoan ? 0 : report.stage === 'legend' ? 58 : 52,
    };
  }

  return neutral;
}
