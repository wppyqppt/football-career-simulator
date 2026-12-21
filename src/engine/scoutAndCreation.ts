// ============================================================================
// Pure TypeScript Engine: Player Creation, Scout Fog-of-War & Initial Offers
// Zero React/DOM dependencies — 100% deterministic via SeededRNG
// ============================================================================

import type {
  AgentEntity,
  BackgroundOrigin,
  ClubData,
  ContractTerms,
  CoreAttributes,
  CountryData,
  CreationDraft,
  CustomWorldPack,
  GameMode,
  GameState,
  GrowthCurve,
  HiddenProfile,
  LeagueData,
  LockerRoomState,
  ManagerEntity,
  MentalAttributes,
  PlayerState,
  PlayerTrait,
  Position,
  ScoutAccuracyLevel,
  ScoutReport,
  SeasonStats,
  SquadStatus,
  WeakFootLevel,
} from './types';
import {
  POSITION_META,
  calculateContractEndSeason,
  clamp,
  formatSeasonLabel,
} from './constants';
import { SeededRNG, generateReadableSeed } from './prng';
import {
  buildWorldFromEra,
  COUNTRIES_MAP,
} from '../data/leagues/index';
import {
  AGENT_CATALOG,
  TRAIT_CATALOG,
  getRoleById,
  getRolesByPosition,
} from '../data/rolesAndTraits';
import {
  computeOvr,
  createInitialMedicalProfile,
  recalculatePlayerOvrAndMarketValue,
} from './trainingAndMedical';
import {
  calculateReleaseClauseDefault,
  computeNetWage,
  estimateFairWeeklyWage,
} from './contractAndTransfer';
import {
  createUniqueAutoManagerId,
  deriveManagerRelationTag,
  syncClubRelationships,
} from './relationshipsAndLockerRoom';
import {
  appendWeeklyDigestNews,
  pushNewsArticles,
} from './narrativeEngine';
import {
  generatePlayerSeasonFixtures,
  initializeWorldSeason,
} from './worldSim';
import { createInitialDisciplineState } from './discipline';

// ============================================================================
// Constants & Comparison Templates
// ============================================================================

const ATTR_KEYS: readonly (keyof CoreAttributes)[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
];

const CJK_SURNAME_FIRST_COUNTRIES = new Set(['CHN', 'JPN', 'KOR']);

const POTENTIAL_TIER_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  5: '世代奇才（世界级上限）',
  4: '豪门主力潜质',
  3: '顶级联赛骨干',
  2: '次级核心 / 稳定轮换',
  1: '潜力相对有限',
};

const ORIGIN_META: Record<
  BackgroundOrigin,
  { label: string; baseCaDelta: number; curveBias: GrowthCurve; note: string; age: number }
> = {
  elite_academy: {
    label: '豪门青训',
    baseCaDelta: 4,
    curveBias: 'early',
    note: '自幼接受顶级学院战术与营养雕琢，基本功极度扎实。',
    age: 17,
  },
  grassroots_trial: {
    label: '草根试训',
    baseCaDelta: -2,
    curveBias: 'balanced',
    note: '从试训营泥地里硬生生拼出合同，意志力远超同龄人。',
    age: 18,
  },
  football_dynasty: {
    label: '足球世家',
    baseCaDelta: 3,
    curveBias: 'balanced',
    note: '承袭父辈职业阅历与更衣室资源，但同时也背负着更挑剔的放大镜。',
    age: 17,
  },
  street_prodigy: {
    label: '街头天才',
    baseCaDelta: 1,
    curveBias: 'early',
    note: '水泥球场与巷尾灯影赋予你鬼魅球感，但战术纪律尚需打磨。',
    age: 17,
  },
  college_late_bloomer: {
    label: '校园晚熟',
    baseCaDelta: 2,
    curveBias: 'late',
    note: '在大学联赛完成身心积淀后叩开职业大门，心理成熟度出众。',
    age: 20,
  },
};

const COMPARISON_PLAYERS: Record<'ATT' | 'MID' | 'DEF' | 'GK', Record<1 | 2 | 3 | 4 | 5, string[]>> = {
  ATT: {
    5: ['巅峰罗纳尔多', '基利安·姆巴佩', '蒂埃里·亨利', '罗伯特·莱万多夫斯基'],
    4: ['哈里·凯恩', '卡里姆·本泽马', '埃丁森·卡瓦尼', '奥利维耶·吉鲁'],
    3: ['米罗斯拉夫·克洛泽', '马里奥·曼朱基奇', '杰米·瓦尔迪'],
    2: ['克里斯·伍德', '特洛伊·迪尼', '阿尔瓦罗·内格雷多'],
    1: ['扎实的次级联赛终结者'],
  },
  MID: {
    5: ['凯文·德布劳内', '卢卡·莫德里奇', '安德烈斯·伊涅斯塔', '齐内丁·齐达内'],
    4: ['托尼·克罗斯', '布鲁诺·费尔南德斯', '伊尔卡伊·京多安', '马雷克·哈姆西克'],
    3: ['乔丹·亨德森', '伊万·拉基蒂奇', '詹姆斯·米尔纳'],
    2: ['汤姆·克莱维利', '勒鲁瓦·费尔', '丹尼·德林克沃特'],
    1: ['勤勉的工兵型中场'],
  },
  DEF: {
    5: ['维吉尔·范戴克', '塞尔吉奥·拉莫斯', '保罗·马尔蒂尼', '卡洛斯·普约尔'],
    4: ['鲁本·迪亚斯', '拉斐尔·瓦拉内', '蒂亚戈·席尔瓦', '乔治·基耶利尼'],
    3: ['加里·卡希尔', '韦斯·摩根', '达利·布林德'],
    2: ['格兰特·汉利', '刘易斯·邓克', '克里斯托弗·艾耶'],
    1: ['务实的防线蓝领球员'],
  },
  GK: {
    5: ['曼努埃尔·诺伊尔', '詹路易吉·布冯', '蒂博·库尔图瓦', '伊克尔·卡西利亚斯'],
    4: ['阿利松·贝克尔', '扬·奥布拉克', '埃德森·莫赖斯', '大卫·德赫亚'],
    3: ['乌戈·洛里斯', '沃伊切赫·什琴斯尼', '卡斯帕·舒梅切尔'],
    2: ['尼克·波普', '本·福斯特', '法比安斯基'],
    1: ['稳健的门线替补门将'],
  },
};

function getCountrySafe(code: string): CountryData {
  return (
    COUNTRIES_MAP[code] ?? {
      code: 'ENG',
      name: '英格兰',
      englishName: 'England',
      confederation: 'UEFA',
      isEU: false,
      taxRate: 0.45,
      nationalTeamStrength: 88,
      commercialMarket: 96,
      ballonDorWeight: 1.0,
      firstNames: ['哈里', '裘德', '布卡约', '菲尔'],
      lastNames: ['凯恩', '贝林厄姆', '萨卡', '福登'],
    }
  );
}

// ============================================================================
// 1. Name Generation
// ============================================================================

export function generateRandomPlayerName(countryCode: string, rng: SeededRNG): string {
  const country = getCountrySafe(countryCode);
  const first = rng.pick(country.firstNames);
  const last = rng.pick(country.lastNames);
  if (CJK_SURNAME_FIRST_COUNTRIES.has(country.code)) {
    return `${first}${last}`;
  }
  return `${first}·${last}`;
}

// ============================================================================
// 2. Potential Tier Helpers (Fog of War — NEVER expose raw PA!)
// ============================================================================

export function paToTrueTier(pa: number): 1 | 2 | 3 | 4 | 5 {
  if (pa >= 90) return 5;
  if (pa >= 84) return 4;
  if (pa >= 77) return 3;
  if (pa >= 70) return 2;
  return 1;
}

function buildScoutReportFromHidden(
  position: Position,
  hidden: HiddenProfile,
  mental: MentalAttributes,
  origin: BackgroundOrigin,
  matchesObserved: number,
  previousErrorOffset: -1 | 0 | 1 | null,
  rng: SeededRNG,
): ScoutReport {
  let accuracyLevel: ScoutAccuracyLevel = '初步观察';
  let errorOffset: -1 | 0 | 1 = 0;

  if (matchesObserved >= 90) {
    accuracyLevel = '完全掌握';
    errorOffset = 0;
  } else if (matchesObserved >= 45) {
    accuracyLevel = '深度球探';
    if (previousErrorOffset !== null && previousErrorOffset !== 0) {
      errorOffset = rng.chance(0.78) ? 0 : previousErrorOffset;
    } else {
      errorOffset = rng.chance(0.18) ? (rng.chance(0.5) ? 1 : -1) : 0;
    }
  } else if (matchesObserved >= 15) {
    accuracyLevel = '持续追踪';
    if (previousErrorOffset !== null) {
      errorOffset = rng.chance(0.45) ? 0 : previousErrorOffset;
    } else {
      errorOffset = rng.chance(0.45) ? (rng.chance(0.5) ? 1 : -1) : 0;
    }
  } else {
    accuracyLevel = '初步观察';
    if (previousErrorOffset !== null) {
      errorOffset = previousErrorOffset;
    } else {
      errorOffset = rng.pick([-1, 0, 1] as const);
    }
  }

  const trueTier = paToTrueTier(hidden.pa);
  const perceivedTier = clamp(trueTier + errorOffset, 1, 5) as 1 | 2 | 3 | 4 | 5;
  const effectiveError = clamp(perceivedTier - trueTier, -1, 1) as -1 | 0 | 1;

  const group = POSITION_META[position].group;
  const compPool = COMPARISON_PLAYERS[group][perceivedTier];
  const comparisonPlayer = rng.pick(compPool);

  let growthHint: string;
  if (matchesObserved < 15) {
    // 初步观察阶段：严禁泄露 16 岁真实成长曲线
    const vagueHints = [
      '样本尚少，成长节奏待持续观察。',
      '球探初步评估：尚需更多正式比赛方能判断其爆发窗口。',
      '目前资料有限，暂时无法断定其属于早熟型还是大器晚成型。',
    ];
    growthHint = rng.pick(vagueHints);
  } else if (matchesObserved < 45) {
    // 持续追踪阶段：大概率给出大致方向，仍保留少量模糊/误判迷雾
    if (rng.chance(0.32)) {
      growthHint = '持续追踪中：身体与球商发展速度仍在波动，成长曲线尚待进一步确认。';
    } else if (hidden.growthCurve === 'early') {
      growthHint = '追踪印象：早期成熟度高于同龄人，有望在青年阶段较快兑现天赋。';
    } else if (hidden.growthCurve === 'late') {
      growthHint = '追踪印象：目前尚未完全定型，后续几年仍可能迎来二次跃升。';
    } else {
      growthHint = '追踪印象：成长节奏相对平稳，持续比赛有助于稳步提升。';
    }
  } else {
    // 深度球探 / 完全掌握：准确揭示真实曲线
    growthHint =
      hidden.growthCurve === 'early'
        ? '爆发节奏偏早，18~21岁是兑现天赋的黄金窗口。'
        : hidden.growthCurve === 'late'
          ? '典型大器晚成型，22~26岁仍有显著跃升空间。'
          : '成长曲线均衡平稳，稳定出场即可稳步兑现上限。';
  }

  const personalityTags: string[] = [];
  if (mental.professionalism >= 72) personalityTags.push('极其自律');
  else if (mental.professionalism <= 46) personalityTags.push('偶有松懈');
  if (mental.determination >= 74) personalityTags.push('斗志顽强');
  if (mental.ambition >= 75) personalityTags.push('野心勃勃');
  if (mental.loyalty >= 74) personalityTags.push('重情守信');
  if (mental.temperament <= 46) personalityTags.push('性情火爆');
  if (mental.leadership >= 72) personalityTags.push('具领袖气场');
  if (personalityTags.length === 0) personalityTags.push('沉稳务实');

  const personalitySummary = `性格侧写：${personalityTags.join(' · ')}。`;

  const scoutNotes: string[] = [
    ORIGIN_META[origin].note,
    accuracyLevel === '初步观察'
      ? '样本尚浅，球探报告仍存在一定误判空间，需更多正式比赛校准。'
      : accuracyLevel === '持续追踪'
        ? '已积累初步实战录像，评估置信度较初见时明显提高。'
        : accuracyLevel === '深度球探'
          ? '长期追踪显示其技术上限与心理特质已基本明朗。'
          : '经过大量正式赛事验证，俱乐部球探部门已彻底摸清其发展上限。',
    hidden.injuryProneness >= 14 && matchesObserved >= 15
      ? '医疗观察：肌肉负荷耐受度偏低，高密度赛程需严格控制强度。'
      : hidden.injuryProneness <= 6 && matchesObserved >= 15
        ? '医疗观察：体格韧性极佳，具备极强的连续作战能力。'
        : `参考模板：比赛气质神似 ${comparisonPlayer}。`,
  ];

  return {
    accuracyLevel,
    matchesObserved,
    perceivedPotentialTier: perceivedTier,
    perceivedPotentialLabel: POTENTIAL_TIER_LABELS[perceivedTier],
    tierErrorOffset: effectiveError,
    growthHint,
    personalitySummary,
    scoutNotes,
    comparisonPlayer,
  };
}

// ============================================================================
// 3. Academy Offer Selection (3 Distinct Positioning Paths)
// ============================================================================

function buildAcademyOffers(
  draft: CreationDraft,
  ovr: number,
  customPack: CustomWorldPack | undefined,
  rng: SeededRNG,
): NonNullable<CreationDraft['generatedProfile']>['academyOffers'] {
  const world = buildWorldFromEra(draft.startYear, customPack);
  const clubs = Object.values(world.clubs).filter((c) => Boolean(world.leagues[c.leagueId]));
  const used = new Set<string>();

  const pickClub = (predicate: (c: ClubData) => boolean, fallbackPredicate: (c: ClubData) => boolean): ClubData => {
    let pool = clubs.filter((c) => !used.has(c.id) && predicate(c));
    if (pool.length === 0) {
      pool = clubs.filter((c) => !used.has(c.id) && fallbackPredicate(c));
    }
    if (pool.length === 0) {
      pool = clubs.filter((c) => !used.has(c.id));
    }
    const chosen = rng.pick(pool);
    used.add(chosen.id);
    return chosen;
  };

  // Path 1: High-platform superclub academy (fierce competition, prestigious ceiling)
  const giantClub = pickClub(
    (c) => {
      const l = world.leagues[c.leagueId];
      return l.tier === 1 && c.reputation >= 86 && c.budgetTier >= 4;
    },
    (c) => c.reputation >= 80,
  );

  // Path 2: Mid-table / second-tier club offering fast playing-time pathway
  const pathwayClub = pickClub(
    (c) => {
      const l = world.leagues[c.leagueId];
      const matchesHome = c.countryCode === draft.nationality;
      return (
        ((l.tier === 2 && c.reputation >= 56 && c.reputation <= 72) ||
          (l.tier === 1 && c.reputation >= 60 && c.reputation <= 75)) &&
        (matchesHome || rng.chance(0.85))
      );
    },
    (c) => c.reputation >= 55 && c.reputation <= 76,
  );

  // Path 3: Renowned youth-development springboard (top youth facility for rapid growth)
  const springboardClub = pickClub(
    (c) => c.youthFacility >= 84 && c.reputation >= 70 && c.reputation <= 88,
    (c) => c.youthFacility >= 78,
  );

  const mockPlayerForWage = {
    ovr,
    age: draft.generatedProfile?.origin ? ORIGIN_META[draft.generatedProfile.origin].age : 17,
    reputation: 24,
    marketValue: Math.max(300_000, ovr * ovr * 160),
    position: draft.position,
  } as PlayerState;

  const makeOfferTerms = (
    club: ClubData,
    league: LeagueData,
    squadStatus: SquadStatus,
    years: number,
    wageMult: number,
  ): ContractTerms => {
    const country = getCountrySafe(club.countryCode);
    const fair = estimateFairWeeklyWage(mockPlayerForWage, club, league, country);
    const gross = Math.max(400, Math.round((fair * wageMult) / 50) * 50);
    const clause = calculateReleaseClauseDefault(mockPlayerForWage, club, league);
    return {
      clubId: club.id,
      years,
      weeklyWageGross: gross,
      taxRate: country.taxRate,
      weeklyWageNet: computeNetWage(gross, country.taxRate),
      signingBonus: Math.round(gross * 4),
      agentFeePercent: 5,
      squadStatus,
      releaseClauseType: clause.type,
      releaseClauseAmount: clause.amount,
      goalBonus: Math.round(gross * 0.1),
      appearanceFee: Math.round(gross * 0.08),
      trophyBonus: Math.round(gross * 10),
      annualWageRisePercent: 5,
      imageRightsPercent: 30,
      extensionOption: 'club_1yr',
      startSeason: draft.startYear,
      endSeason: calculateContractEndSeason(draft.startYear, years),
    };
  };

  const configs: {
    club: ClubData;
    tag: string;
    pitch: string;
    expectedPath: string;
    status: SquadStatus;
    years: number;
    wageMult: number;
  }[] = [
    {
      club: giantClub,
      tag: '豪门青训',
      pitch: '顶级聚光灯与欧冠平台，但一线队同位置群星云集，前期需耐心争取零星替补时间。',
      expectedPath: '梯队起步 → 杯赛考察 → 竞争主力（高风险高上限）',
      status: ovr >= 67 ? 'impact_sub' : 'youth',
      years: 4,
      wageMult: 0.92,
    },
    {
      club: pathwayClub,
      tag: '出场快车道',
      pitch: '一线队急需新鲜血液，主帅承诺给足正式比赛分钟数，最利实战涨球与积累口碑。',
      expectedPath: '迅速轮换/首发 → 联赛核心 → 跳槽豪门',
      status: ovr >= 62 ? 'rotation' : 'impact_sub',
      years: 3,
      wageMult: 1.0,
    },
    {
      club: springboardClub,
      tag: '黄金跳板',
      pitch: '享誉足坛的造星工厂，顶级青训设施与鼓励年轻人的战术氛围，堪称巨星摇篮。',
      expectedPath: '体系精雕 → 欧战历练 → 高价跃迁五大联赛',
      status: 'impact_sub',
      years: 4,
      wageMult: 0.95,
    },
  ];

  return configs.map((cfg) => {
    const league = world.leagues[cfg.club.leagueId];
    return {
      clubId: cfg.club.id,
      clubName: cfg.club.name,
      leagueName: league.name,
      pitch: cfg.pitch,
      tag: cfg.tag,
      expectedPath: cfg.expectedPath,
      youthFacility: cfg.club.youthFacility,
      clubReputation: cfg.club.reputation,
      initialTerms: makeOfferTerms(cfg.club, league, cfg.status, cfg.years, cfg.wageMult),
    };
  });
}

// ============================================================================
// 4. Creation Draft & Scout Profile Rolling
// ============================================================================

function pickInitialTraits(position: Position, rng: SeededRNG): PlayerTrait[] {
  const compatible = TRAIT_CATALOG.filter(
    (t) =>
      t.category !== 'negative' &&
      (!t.positions || t.positions.includes(position)),
  );
  const count = rng.chance(0.55) ? 2 : 1;
  const chosen: PlayerTrait[] = [];
  const usedGroups = new Set<string>();
  const pool = rng.shuffle(compatible);

  for (const def of pool) {
    if (chosen.length >= count) break;
    if (def.mutexGroup && usedGroups.has(def.mutexGroup)) continue;
    if (def.mutexGroup) usedGroups.add(def.mutexGroup);
    chosen.push({
      id: def.id,
      stage: 1,
      xp: rng.int(0, 22),
      acquiredSeason: 0,
      source: '青训天赋',
    });
  }

  return chosen;
}

function generateAttributesForRole(
  position: Position,
  roleId: string,
  origin: BackgroundOrigin,
  rng: SeededRNG,
): CoreAttributes {
  const role = getRoleById(roleId);
  const weights = role?.attrWeights ?? {
    pace: 1,
    shooting: 1,
    passing: 1,
    dribbling: 1,
    defending: 1,
    physical: 1,
  };
  const baseTarget = 59 + ORIGIN_META[origin].baseCaDelta + rng.int(-2, 3);
  const noisePerKey: Record<keyof CoreAttributes, number> = {
    pace: rng.int(-5, 5),
    shooting: rng.int(-5, 5),
    passing: rng.int(-5, 5),
    dribbling: rng.int(-5, 5),
    defending: rng.int(-5, 5),
    physical: rng.int(-5, 5),
  };
  const stDefCap = rng.int(36, 52);
  const cbShtCap = rng.int(34, 50);
  const result = {} as CoreAttributes;

  for (const key of ATTR_KEYS) {
    const w = weights[key];
    // Role-important stats start slightly higher (weights reallocate initial shape only)
    const roleBonus = (w - 1.0) * 6.5;
    const originBonus =
      origin === 'street_prodigy' && (key === 'dribbling' || key === 'pace')
        ? 4
        : origin === 'elite_academy' && key === 'passing'
          ? 3
          : origin === 'college_late_bloomer' && key === 'physical'
            ? 3
            : 0;
    result[key] = clamp(Math.round(baseTarget + roleBonus + originBonus + noisePerKey[key]), 38, 78);
  }

  // Keep outfielder defending/shooting sanity realistic
  if (position === 'ST' && result.defending > 55) result.defending = stDefCap;
  if (position === 'CB' && result.shooting > 55) result.shooting = cbShtCap;

  return result;
}

function generateMentalAttributes(origin: BackgroundOrigin, rng: SeededRNG): MentalAttributes {
  const base = () => clamp(Math.round(52 + rng.normal(0, 11)), 32, 82);
  return {
    composure: clamp(base() + (origin === 'football_dynasty' ? 6 : origin === 'college_late_bloomer' ? 5 : 0), 34, 86),
    workRate: clamp(base() + (origin === 'grassroots_trial' ? 10 : 0), 34, 88),
    determination: clamp(base() + (origin === 'grassroots_trial' ? 12 : 0), 38, 90),
    ambition: clamp(base() + (origin === 'football_dynasty' ? 5 : 0), 34, 88),
    loyalty: clamp(base() + (origin === 'college_late_bloomer' ? 6 : 0), 30, 88),
    leadership: clamp(base() + (origin === 'football_dynasty' ? 4 : -4), 28, 84),
    professionalism: clamp(base() + (origin === 'elite_academy' ? 8 : origin === 'street_prodigy' ? -5 : 0), 32, 88),
    temperament: clamp(base() + (origin === 'street_prodigy' ? -4 : 2), 30, 88),
  };
}

function generateHiddenProfile(
  ovr: number,
  origin: BackgroundOrigin,
  rng: SeededRNG,
): HiddenProfile {
  // Realistic PA distribution: rare generational talents, plenty of solid pros
  const tierRoll = rng.next();
  let pa: number;
  if (tierRoll < 0.14) pa = rng.int(90, 96);
  else if (tierRoll < 0.42) pa = rng.int(84, 89);
  else if (tierRoll < 0.78) pa = rng.int(77, 83);
  else pa = rng.int(70, 76);

  if (origin === 'elite_academy') pa = clamp(pa + rng.int(1, 3), 72, 97);
  if (origin === 'street_prodigy') pa = clamp(pa + rng.int(-2, 4), 70, 96);
  pa = Math.max(ovr + 8, pa);

  const curveRoll = rng.next();
  let growthCurve: GrowthCurve = ORIGIN_META[origin].curveBias;
  if (curveRoll < 0.25) growthCurve = 'early';
  else if (curveRoll < 0.55) growthCurve = 'late';
  else if (curveRoll < 0.85) growthCurve = 'balanced';

  return {
    ca: ovr,
    pa: clamp(pa, 68, 97),
    growthCurve,
    injuryProneness: clamp(Math.round(rng.normal(9.5, 3.6)), 2, 18),
    bigMatchTendency: clamp(Math.round(rng.normal(11, 3.6)), 3, 19),
    consistency: clamp(Math.round(rng.normal(11.5, 3.2)), 4, 19),
  };
}

export function createInitialCreationDraft(
  mode: GameMode,
  startYear = 2025,
  seed?: string,
): CreationDraft {
  const safeYear = clamp(Math.round(startYear), 2014, 2025);
  const resolvedSeed = seed && seed.trim().length > 0 ? seed.trim() : generateReadableSeed();
  const rng = new SeededRNG(`${resolvedSeed}|init|${mode}|${safeYear}`);
  const nationality = 'ENG';
  const position: Position = 'ST';
  const roles = getRolesByPosition(position);
  const roleId = roles[0]?.id ?? 'st_poacher';
  const rerollsRemaining = mode === 'tutorial' ? 3 : mode === 'seed' ? 2 : 5;

  const baseDraft: CreationDraft = {
    mode,
    startYear: safeYear,
    seed: resolvedSeed,
    name: generateRandomPlayerName(nationality, rng),
    nationality,
    position,
    roleId,
    shirtNumber: 9,
    preferredFoot: rng.chance(0.76) ? 'right' : 'left',
    weakFoot: rng.weightedPick<WeakFootLevel>([
      { item: 2, weight: 20 },
      { item: 3, weight: 46 },
      { item: 4, weight: 28 },
      { item: 5, weight: 6 },
    ]),
    rerollsRemaining,
    generatedProfile: null,
  };

  return rollScoutProfile(baseDraft, 'all', { consumeReroll: false });
}

export function rollScoutProfile(
  draft: CreationDraft,
  dimension: 'all' | 'talent' | 'origin' | 'offers' = 'all',
  options?: { consumeReroll?: boolean; customPack?: CustomWorldPack },
): CreationDraft {
  const consume = options?.consumeReroll ?? (draft.generatedProfile !== null);
  if (consume && draft.rerollsRemaining <= 0) {
    return draft;
  }

  const nextRerolls = consume ? Math.max(0, draft.rerollsRemaining - 1) : draft.rerollsRemaining;
  // Talent/hidden/origin/mental/scout RNG strictly excludes draft.roleId
  // so switching tactical roles NEVER re-rolls PA or hidden attributes!
  const coreSeedBase = `${draft.seed}|${draft.startYear}|${draft.position}|${draft.nationality}|r${nextRerolls}`;
  const originRng = new SeededRNG(`${coreSeedBase}|origin`);
  const talentRng = new SeededRNG(`${coreSeedBase}|talent`);
  const attrRng = new SeededRNG(`${coreSeedBase}|attrs`);
  const hiddenRng = new SeededRNG(`${coreSeedBase}|hidden`);
  const traitsRng = new SeededRNG(`${coreSeedBase}|traits`);
  const scoutRng = new SeededRNG(`${coreSeedBase}|scout`);
  const offersRng = new SeededRNG(`${coreSeedBase}|offers`);

  const role = getRoleById(draft.roleId) ?? getRolesByPosition(draft.position)[0];
  const prev = draft.generatedProfile;

  const origins: BackgroundOrigin[] = [
    'elite_academy',
    'grassroots_trial',
    'football_dynasty',
    'street_prodigy',
    'college_late_bloomer',
  ];

  const origin: BackgroundOrigin =
    prev && dimension !== 'all' && dimension !== 'origin'
      ? prev.origin
      : originRng.pick(origins);

  const rerollTalent = !prev || dimension === 'all' || dimension === 'talent' || dimension === 'origin';
  const attributes = rerollTalent
    ? generateAttributesForRole(draft.position, role.id, origin, attrRng)
    : { ...prev.attributes };
  const mental = rerollTalent
    ? generateMentalAttributes(origin, talentRng)
    : { ...prev.mental };
  const ovr = computeOvr(attributes, draft.position, role.attrWeights);
  const hidden = rerollTalent
    ? { ...generateHiddenProfile(0, origin, hiddenRng), ca: ovr }
    : { ...prev.hidden, ca: ovr };
  hidden.pa = Math.max(ovr + 6, hidden.pa);
  const initialTraits = rerollTalent
    ? pickInitialTraits(draft.position, traitsRng)
    : prev.initialTraits.map((t) => ({ ...t }));

  // Update scout report whenever talent/origin rolls
  const scoutReport = rerollTalent
    ? buildScoutReportFromHidden(draft.position, hidden, mental, origin, 0, null, scoutRng)
    : { ...prev.scoutReport, scoutNotes: [...prev.scoutReport.scoutNotes] };

  const draftWithPartial: CreationDraft = {
    ...draft,
    roleId: role.id,
    rerollsRemaining: nextRerolls,
    generatedProfile: {
      attributes,
      mental,
      hidden,
      ovr,
      origin,
      scoutReport,
      initialTraits,
      academyOffers: prev?.academyOffers ?? [],
    },
  };

  const rerollOffers = !prev || dimension === 'all' || dimension === 'offers';
  const academyOffers = rerollOffers
    ? buildAcademyOffers(draftWithPartial, ovr, options?.customPack, offersRng)
    : prev.academyOffers.map((o) => ({ ...o, initialTerms: { ...o.initialTerms } }));

  draftWithPartial.generatedProfile!.academyOffers = academyOffers;
  return draftWithPartial;
}

export function generateQuickThreeCandidates(
  mode: GameMode,
  startYear = 2025,
  seed?: string,
): CreationDraft[] {
  const safeYear = clamp(Math.round(startYear), 2014, 2025);
  // Purely deterministic from (seed + startYear + mode) — NEVER uses Date.now()
  const baseSeed =
    seed && seed.trim().length > 0 ? seed.trim() : `QUICK-${safeYear}-${mode}`;
  const rng = new SeededRNG(`${baseSeed}|quick3|${mode}|${safeYear}`);

  const templates: { position: Position; nationality: string; shirtNumber: number }[] = [
    { position: rng.pick(['ST', 'LW', 'RW'] as const), nationality: rng.pick(['ESP', 'BRA', 'FRA', 'ENG', 'CHN'] as const), shirtNumber: rng.pick([9, 7, 11]) },
    { position: rng.pick(['CAM', 'CM', 'CDM'] as const), nationality: rng.pick(['ARG', 'GER', 'NED', 'POR', 'JPN'] as const), shirtNumber: rng.pick([10, 8, 6]) },
    { position: rng.pick(['CB', 'LB', 'RB', 'GK'] as const), nationality: rng.pick(['ITA', 'ENG', 'CRO', 'NED', 'KOR'] as const), shirtNumber: rng.pick([4, 2, 1]) },
  ];

  return templates.map((tpl, idx) => {
    const candidateSeed = `${baseSeed}-C${idx + 1}`;
    const cRng = new SeededRNG(candidateSeed);
    const roles = getRolesByPosition(tpl.position);
    const role = cRng.pick(roles);
    const draft: CreationDraft = {
      mode,
      startYear: safeYear,
      seed: candidateSeed,
      name: generateRandomPlayerName(tpl.nationality, cRng),
      nationality: tpl.nationality,
      position: tpl.position,
      roleId: role.id,
      shirtNumber: tpl.shirtNumber,
      preferredFoot: cRng.chance(0.75) ? 'right' : 'left',
      weakFoot: cRng.weightedPick<WeakFootLevel>([
        { item: 2, weight: 18 },
        { item: 3, weight: 46 },
        { item: 4, weight: 30 },
        { item: 5, weight: 6 },
      ]),
      rerollsRemaining: 3,
      generatedProfile: null,
    };
    return rollScoutProfile(draft, 'all', { consumeReroll: false });
  });
}

// ============================================================================
// 5. Scout Report Progressive Calibration (0 -> 15 -> 45 -> 90 matches)
// ============================================================================

export function updateScoutReportAccuracy(
  player: PlayerState,
  totalCareerMatches?: number,
): ScoutReport {
  const observed = Math.max(
    player.scoutReport.matchesObserved,
    totalCareerMatches ?? player.currentSeasonStats.appearances,
  );
  const rng = new SeededRNG(
    `scout|${player.name}|${player.birthSeason}|${observed}`,
  );
  const updated = buildScoutReportFromHidden(
    player.position,
    player.hidden,
    player.mental,
    player.origin,
    observed,
    player.scoutReport.tierErrorOffset,
    rng,
  );
  player.scoutReport = updated;
  return updated;
}

// ============================================================================
// 6. Full GameState Bootstrap from Draft
// ============================================================================

function pickStartingAgent(countryCode: string, rng: SeededRNG): AgentEntity {
  const tier1 = AGENT_CATALOG.filter((a) => a.tier === 1);
  if (countryCode === 'CHN' || countryCode === 'JPN' || countryCode === 'KOR') {
    const chen = tier1.find((a) => a.id === 'agent_t1_chen');
    if (chen) return { ...chen };
  }
  if (countryCode === 'ENG' || countryCode === 'SCO') {
    const hart = tier1.find((a) => a.id === 'agent_t1_hart');
    if (hart) return { ...hart };
  }
  if (countryCode === 'ITA') {
    const rossi = tier1.find((a) => a.id === 'agent_t1_rossi');
    if (rossi) return { ...rossi };
  }
  if (countryCode === 'BRA' || countryCode === 'ARG' || countryCode === 'POR' || countryCode === 'ESP') {
    const santos = tier1.find((a) => a.id === 'agent_t1_santos');
    if (santos) return { ...santos };
  }
  return { ...rng.pick(tier1) };
}

function ensureClubManager(
  managers: Record<string, ManagerEntity>,
  club: ClubData,
  season: number,
  rng: SeededRNG,
): ManagerEntity {
  const existing = Object.values(managers).find((m) => m.currentClubId === club.id);
  if (existing) {
    existing.trustInPlayer = clamp(50 + rng.int(-4, 8), 38, 66);
    existing.workedWithPlayer = true;
    existing.seasonsWorkedTogether = 0;
    existing.relationshipTag = deriveManagerRelationTag(existing.trustInPlayer, 0);
    return existing;
  }

  // Try assigning an available free-agent manager first
  const free = Object.values(managers).filter((m) => m.currentClubId === null);
  if (free.length > 0) {
    const picked = free.sort(
      (a, b) => Math.abs(a.reputation - club.reputation) - Math.abs(b.reputation - club.reputation),
    )[0];
    picked.currentClubId = club.id;
    club.initialManagerId = picked.id;
    picked.trustInPlayer = clamp(52 + rng.int(-4, 8), 40, 68);
    picked.workedWithPlayer = true;
    picked.seasonsWorkedTogether = 0;
    picked.relationshipTag = deriveManagerRelationTag(picked.trustInPlayer, 0);
    return picked;
  }

  // Fallback synthetic manager so every club always has a boss
  const pool = getCountrySafe(club.countryCode);
  const newId = createUniqueAutoManagerId(club.id, season, managers);
  const synthetic: ManagerEntity = {
    id: newId,
    name: `${rng.pick(pool.firstNames)}·${rng.pick(pool.lastNames)}`,
    nationality: club.countryCode,
    age: rng.int(40, 58),
    reputation: clamp(club.reputation + rng.int(-8, 4), 45, 88),
    tacticalStyle: rng.pick(['balanced', 'gegenpress', 'tiki_taka', 'counter_attack', 'wing_play'] as const),
    preferredFormation: rng.pick(['4-3-3', '4-2-3-1', '4-4-2', '3-5-2'] as const),
    youthTrust: rng.int(50, 78),
    strictness: rng.int(42, 74),
    currentClubId: club.id,
    trustInPlayer: 52,
    seasonsWorkedTogether: 0,
    relationshipTag: '中立',
    formerClubIds: [],
    workedWithPlayer: true,
  };
  managers[newId] = synthetic;
  club.initialManagerId = newId;
  return synthetic;
}

export function createEmptySeasonStats(
  season: number,
  age: number,
  club: ClubData,
  league: LeagueData,
  isLoan = false,
): SeasonStats {
  return {
    season,
    age,
    clubId: club.id,
    clubName: club.name,
    leagueId: league.id,
    leagueName: league.name,
    isLoan,
    appearances: 0,
    starts: 0,
    minutes: 0,
    goals: 0,
    assists: 0,
    xg: 0,
    xa: 0,
    avgRating: 0,
    manOfTheMatch: 0,
    yellowCards: 0,
    redCards: 0,
    cleanSheets: 0,
    trophies: [],
    leaguePosition: 0,
    endOvr: 0,
    nationalCaps: 0,
    nationalGoals: 0,
  };
}

export function createGameStateFromDraft(
  draft: CreationDraft,
  chosenClubId: string,
  customPack?: CustomWorldPack,
): GameState {
  const readyDraft = draft.generatedProfile
    ? draft
    : rollScoutProfile(draft, 'all', { consumeReroll: false, customPack });
  const profile = readyDraft.generatedProfile!;
  const rng = new SeededRNG(`${readyDraft.seed}|start|${chosenClubId}|${readyDraft.startYear}`);

  const built = buildWorldFromEra(readyDraft.startYear, customPack);
  const chosenClub =
    built.clubs[chosenClubId] ??
    built.clubs[profile.academyOffers[0]?.clubId] ??
    Object.values(built.clubs)[0];
  const chosenLeague = built.leagues[chosenClub.leagueId];
  const chosenCountry = getCountrySafe(chosenClub.countryCode);

  const chosenOffer = profile.academyOffers.find((o) => o.clubId === chosenClub.id);
  const initialTerms: ContractTerms = chosenOffer
    ? { ...chosenOffer.initialTerms }
    : {
        clubId: chosenClub.id,
        years: 3,
        weeklyWageGross: 1500,
        taxRate: chosenCountry.taxRate,
        weeklyWageNet: computeNetWage(1500, chosenCountry.taxRate),
        signingBonus: 6000,
        agentFeePercent: 5,
        squadStatus: 'impact_sub',
        releaseClauseType: 'none',
        releaseClauseAmount: 0,
        goalBonus: 150,
        appearanceFee: 120,
        trophyBonus: 15000,
        annualWageRisePercent: 5,
        imageRightsPercent: 30,
        extensionOption: 'club_1yr',
        startSeason: readyDraft.startYear,
        endSeason: calculateContractEndSeason(readyDraft.startYear, 3),
      };

  const age = ORIGIN_META[profile.origin].age;
  const startingAgent = pickStartingAgent(readyDraft.nationality, rng);
  const initialSupport = profile.origin === 'elite_academy' ? 42 : profile.origin === 'football_dynasty' ? 45 : 34;

  const lockerRoom: LockerRoomState = {
    tier: initialTerms.squadStatus === 'rotation' || initialTerms.squadStatus === 'first_team' ? 'fringe' : 'youth_rookie',
    dressingRoomSupport: initialSupport,
    factions: {
      academy: {
        id: 'academy',
        name: '青训本土派',
        influence: 35,
        relation: profile.origin === 'elite_academy' ? 54 : profile.origin === 'football_dynasty' ? 46 : 38,
      },
      foreign: {
        id: 'foreign',
        name: '外援国际派',
        influence: 35,
        relation: profile.origin === 'football_dynasty' ? 44 : 34,
      },
      veterans: {
        id: 'veterans',
        name: '更衣室老将派',
        influence: 30,
        relation: profile.origin === 'football_dynasty' ? 45 : profile.origin === 'elite_academy' ? 37 : 30,
      },
    },
    promiseTracker: {
      promisedStatus: initialTerms.squadStatus,
      actualStartRatio: 0,
      matchesEvaluated: 0,
      consecutiveWeeksBroken: 0,
      justifiedTransferUnlocked: false,
      transferRequested: false,
    },
    mediaReputation: 46,
    fanApproval: 52,
    mediaPersona: '初出茅庐的青训新星',
    publicLoyaltyClubId: null,
  };

  const playerTraits = profile.initialTraits.map((t) => ({
    ...t,
    acquiredSeason: readyDraft.startYear,
  }));

  const seasonStats = createEmptySeasonStats(readyDraft.startYear, age, chosenClub, chosenLeague, false);
  seasonStats.endOvr = profile.ovr;

  const player: PlayerState = {
    name: readyDraft.name.trim() || generateRandomPlayerName(readyDraft.nationality, rng),
    nationality: readyDraft.nationality,
    position: readyDraft.position,
    roleId: readyDraft.roleId,
    shirtNumber: readyDraft.shirtNumber || 9,
    age,
    birthSeason: readyDraft.startYear - age,
    preferredFoot: readyDraft.preferredFoot,
    weakFoot: readyDraft.weakFoot,
    origin: profile.origin,
    attributes: { ...profile.attributes },
    mental: { ...profile.mental },
    hidden: { ...profile.hidden },
    ovr: profile.ovr,
    morale: 76,
    reputation: clamp(Math.round(chosenClub.reputation * 0.25 + (profile.origin === 'football_dynasty' ? 8 : 0)), 15, 42),
    marketValue: 500_000,
    scoutReport: {
      ...profile.scoutReport,
      scoutNotes: [...profile.scoutReport.scoutNotes],
    },
    traits: playerTraits,
    imprints: [],
    medical: createInitialMedicalProfile(),
    clubId: chosenClub.id,
    isFreeAgent: false,
    contract: initialTerms,
    parentContract: null,
    preSignedContract: null,
    formerClubIds: [chosenClub.id],
    finance: {
      balance: initialTerms.signingBonus + (profile.origin === 'football_dynasty' ? 45_000 : 12_000),
      careerEarningsNet: initialTerms.signingBonus,
      lifestyleTier: 'frugal',
      ratchetFloorWeeklyExpense: 400,
      weeklyExpense: 400,
      weeklySponsorshipIncome: 0,
      socialFollowers: profile.origin === 'football_dynasty' ? 18_000 : profile.origin === 'street_prodigy' ? 8_500 : 2_400,
      privateStaff: {
        physioLevel: 0,
        fitnessCoachLevel: 0,
        prTeamLevel: 0,
      },
      history: [],
    },
    lockerRoom,
    agent: startingAgent,
    nationalTeamCaps: 0,
    nationalTeamGoals: 0,
    nationalTeamAssists: 0,
    nationalTeamCallUp: false,
    currentSeasonStats: seasonStats,
    competitionStats: {},
    discipline: createInitialDisciplineState(),
    paidTrophyBonusIds: [],
    careerMemories: [],
    trainingFocus: readyDraft.position === 'GK' ? 'dribbling' : readyDraft.position === 'CB' ? 'defending' : 'shooting',
    trainingIntensity: 'standard',
    retired: false,
  };

  const role = getRoleById(player.roleId);
  recalculatePlayerOvrAndMarketValue(player, chosenClub.reputation, role?.attrWeights);

  // Initialize manager assignment for starting club
  ensureClubManager(built.managers, chosenClub, readyDraft.startYear, rng);

  const world = {
    eraStartYear: built.eraStartYear,
    clubs: built.clubs,
    leagues: built.leagues,
    standings: {},
    managers: built.managers,
    continental: {},
    internationalTournament: null,
    awardsHistory: [],
    transferLog: [],
    iconicStars: built.iconicStars.map((s) => ({ ...s })),
  };

  initializeWorldSeason(world, readyDraft.startYear, rng.fork('world_init'));

  const now = Date.now();
  const state: GameState = {
    saveId: `save_${readyDraft.seed}_${now}`,
    version: '1.0.0',
    schemaVersion: 2,
    mode: readyDraft.mode,
    seed: readyDraft.seed,
    prngState: rng.getState(),
    season: readyDraft.startYear,
    week: 1,
    player,
    world,
    relationships: [],
    fixtures: [],
    weekContext: {
      season: readyDraft.startYear,
      week: 1,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    },
    schedulerBudget: {
      season: readyDraft.startYear,
      aTierStopsUsed: 0,
      aTierBudgetMax: 7,
      lastATierStopWeek: -99,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    },
    activeLiveMatch: null,
    pendingOffers: [],
    pendingLoanBuyout: null,
    activeNegotiation: null,
    negotiationCooldowns: {},
    pendingEvent: null,
    storyArcs: {},
    triggeredEventIds: [],
    causalEchoes: [],
    news: [],
    seasonHistory: [],
    trophies: [],
    milestones: [
      {
        season: readyDraft.startYear,
        week: 1,
        title: '职业生涯正式启航',
        detail: `以${ORIGIN_META[profile.origin].label}身份加盟 ${chosenClub.name}，开启 ${formatSeasonLabel(readyDraft.startYear)} 征程。`,
        category: 'debut',
      },
    ],
    pendingSeasonSummary: null,
    autoStop: {
      preset: 'balanced',
      stopOnKeyMatch: true,
      stopOnHighAcwrOrInjury: true,
      stopOnTransferOrContract: true,
      stopOnStoryEvent: true,
      stopOnTransferWindow: true,
      stopOnMonthEnd: false,
      autoPlayStyle: 'balanced',
    },
    tutorialStep: readyDraft.mode === 'tutorial' ? 0 : 99,
    lastUpdatedAt: now,
  };

  const namePool = getCountrySafe(chosenClub.countryCode);
  syncClubRelationships(state, namePool, rng.fork('rels'));

  state.fixtures = generatePlayerSeasonFixtures(state, rng.fork('fixtures'));

  pushNewsArticles(state, [
    {
      id: `news_open_${readyDraft.startYear}_1`,
      season: readyDraft.startYear,
      week: 1,
      voice: 'official',
      outletName: '俱乐部官方公告',
      headline: `欢迎加盟！${chosenClub.name} 正式签下 ${age} 岁${POSITION_META[player.position].name} ${player.name}`,
      body: `${chosenClub.name} 今日确认与 ${player.nationality} 新星 ${player.name} 签署职业合约，球衣号码为 ${player.shirtNumber} 号。球探部门评价他为「${player.scoutReport.perceivedPotentialLabel}」，期待他在新赛季书写自己的篇章。`,
      tags: ['官宣', '新人', '开篇'],
      isImportant: true,
    },
  ]);
  appendWeeklyDigestNews(state, rng.fork('open_digest'));

  state.prngState = rng.getState();
  return state;
}
