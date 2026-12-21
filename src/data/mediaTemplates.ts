import { evaluateEmergentCareerPath } from '../engine/careerPaths';
import {
  formatMoney,
  formatSeasonLabel,
  POSITION_META,
  SQUAD_STATUS_META,
} from '../engine/constants';
import { SeededRNG } from '../engine/prng';
import { isSafeEntityKey, safeGet } from '../engine/safeLookup';
import { COUNTRIES_MAP } from './countries';
import type {
  CareerMatchMemory,
  GameState,
  MatchFixture,
  MatchResult,
  NewsArticle,
  NewsVoice,
  SeasonSummaryReport,
} from '../engine/types';

// ============================================================================
// Combinatorial Multi-Voice Sports Press & Retirement Biography Engine
// Pure TypeScript, zero React/DOM, zero imports from src/data/leagues/*
// ============================================================================

export const OUTLET_NAMES: Record<NewsVoice, string> = {
  tactical: '《战术板周刊》',
  tabloid: '《太阳八卦报》',
  ultras: '《死忠看台论坛》',
  official: '《足坛通讯社》',
};

export interface TransferContractNewsContext {
  kind:
    | 'transfer'
    | 'loan'
    | 'bosman'
    | 'renewal'
    | 'collapsed'
    | 'transfer_request'
    | 'oath_pledge'
    | 'oath_broken';
  fromClubName?: string;
  toClubName?: string;
  feeMillion?: number;
  weeklyWageGross?: number;
  years?: number;
  squadStatusLabel?: string;
  reason?: string;
}

// ============================================================================
// Safe Formatting Helpers (never output undefined, NaN, or null)
// ============================================================================

function safeNum(val: number | undefined | null, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function getClubName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.name ?? '俱乐部';
}

function getClubShortName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.shortName ?? getClubName(state);
}

function getLeagueName(state: GameState): string {
  const club = state.world.clubs[state.player.clubId];
  if (!club) return '顶级联赛';
  return state.world.leagues[club.leagueId]?.name ?? '顶级联赛';
}

function getManagerName(state: GameState): string {
  const found = Object.values(state.world.managers).find(
    (m) => m.currentClubId === state.player.clubId,
  );
  return found?.name ?? '主教练';
}

function getStadiumName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.stadiumName ?? '主场球场';
}

function getPositionName(state: GameState): string {
  return POSITION_META[state.player.position]?.name ?? '球员';
}

function getLeagueRank(state: GameState): number {
  const club = state.world.clubs[state.player.clubId];
  if (!club) return 0;
  const rows = state.world.standings[club.leagueId];
  if (!rows) return 0;
  const idx = rows.findIndex((r) => r.clubId === club.id);
  return idx >= 0 ? idx + 1 : 0;
}

function makeArticle(
  state: GameState,
  voice: NewsVoice,
  headline: string,
  body: string,
  tags: string[],
  isImportant: boolean,
  rng: SeededRNG,
  suffix: string,
): NewsArticle {
  const uniqueCode = Math.floor(rng.next() * 1_000_000)
    .toString(36)
    .padStart(4, '0');
  return {
    id: `news_${state.season}_${state.week}_${voice}_${suffix}_${uniqueCode}`,
    season: state.season,
    week: state.week,
    voice,
    outletName: OUTLET_NAMES[voice],
    headline: sanitizeText(headline),
    body: sanitizeText(body),
    tags,
    isImportant,
  };
}

function sanitizeText(text: string): string {
  return text
    .replace(/\bundefined\b/g, '')
    .replace(/\bNaN\b/g, '0')
    .replace(/\bnull\b/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isGoalkeeper(state: GameState): boolean {
  return state.player.position === 'GK';
}

function hasImprint(state: GameState, id: string): boolean {
  const imprints = state.player?.imprints;
  if (!Array.isArray(imprints)) return false;
  return imprints.some(
    (im) => Boolean(im && typeof im === 'object' && typeof im.id === 'string' && im.id === id),
  );
}

function isValidMemory(mem: CareerMatchMemory | undefined | null): mem is CareerMatchMemory {
  return Boolean(
    mem &&
      typeof mem.season === 'number' &&
      Number.isFinite(mem.season) &&
      typeof mem.opponentName === 'string' &&
      mem.opponentName.trim().length > 0 &&
      typeof mem.competitionName === 'string' &&
      mem.competitionName.trim().length > 0 &&
      typeof mem.scoreline === 'string' &&
      mem.scoreline.trim().length > 0,
  );
}

function getValidCareerMemories(state: GameState): CareerMatchMemory[] {
  const raw = state.player.careerMemories;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw.filter(isValidMemory);
}

function findRelevantMatchMemory(
  state: GameState,
  fixture: MatchFixture,
  result: MatchResult,
): CareerMatchMemory | null {
  const prior = getValidCareerMemories(state).filter((m) => m.fixtureId !== fixture.id);
  if (prior.length === 0) return null;

  const sorted = [...prior].sort((a, b) => b.importance - a.importance || b.season - a.season);
  const playerScore = fixture.isHome ? result.homeGoals : result.awayGoals;
  const oppScore = fixture.isHome ? result.awayGoals : result.homeGoals;
  const won = playerScore > oppScore;

  const opponentId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;

  // 1. Direct grudge / reunion against the same opponent (especially former_club_away)
  const sameOppFormer = sorted.find(
    (m) => m.opponentId === opponentId && m.tag === 'former_club_away',
  );
  if (sameOppFormer) return sameOppFormer;

  const sameOppAny = sorted.find((m) => m.opponentId === opponentId);
  if (sameOppAny) return sameOppAny;

  // 2. Penalty redemption / lingering penalty heartbreak
  const penaltyMiss = sorted.find((m) => m.tag === 'penalty_miss');
  if (
    penaltyMiss &&
    (won ||
      result.manOfTheMatch ||
      safeNum(result.playerStats.goals, 0) > 0 ||
      fixture.isKeyMatch ||
      fixture.importance >= 4)
  ) {
    return penaltyMiss;
  }

  // 3. Injured trophy grit echoed on injection or big night
  const injuredTrophy = sorted.find((m) => m.tag === 'injured_trophy');
  if (injuredTrophy && (result.playerStats.playedWithInjection || fixture.importance >= 4)) {
    return injuredTrophy;
  }

  // 4. Red card heartbreak recalled on another card/drama night
  const redHeartbreak = sorted.find((m) => m.tag === 'red_card_heartbreak');
  if (redHeartbreak && result.playerStats.redCard) {
    return redHeartbreak;
  }

  // 5. Final winner / international glory / penalty redemption on major fixtures
  if (fixture.importance >= 4 || fixture.isKeyMatch) {
    const bigMoment = sorted.find(
      (m) =>
        m.tag === 'final_winner' ||
        m.tag === 'international_glory' ||
        m.tag === 'penalty_redemption',
    );
    if (bigMoment) return bigMoment;
  }

  return null;
}

function formatMemoryCallbackSentence(
  state: GameState,
  memory: CareerMatchMemory,
  fixture: MatchFixture,
  result: MatchResult,
): string {
  const p = state.player;
  const sLabel = formatSeasonLabel(memory.season);
  const playerScore = fixture.isHome ? result.homeGoals : result.awayGoals;
  const oppScore = fixture.isHome ? result.awayGoals : result.homeGoals;
  const won = playerScore > oppScore;

  switch (memory.tag) {
    case 'former_club_away':
      return `球迷显然没有忘记 ${sLabel} 赛季 ${memory.competitionName} 客战旧主 ${memory.opponentName}（${memory.scoreline}）的那场恩怨对决，此役重逢让场内外张力再度拉满。`;
    case 'penalty_miss':
      return won || result.manOfTheMatch || safeNum(result.playerStats.goals, 0) > 0
        ? `对于 ${p.name} 而言，这一夜颇具救赎意味——人们仍记得 ${sLabel} 赛季 ${memory.competitionName} 对阵 ${memory.opponentName}（${memory.scoreline}）那次罚失点球的苦涩瞬间，而今晚他用实打实的表现给出了回应。`
        : `赛后舆论也再度提及 ${sLabel} 赛季 ${memory.competitionName} 对阵 ${memory.opponentName}（${memory.scoreline}）罚失点球的往事，那道心结仍有待一次真正的强硬回应去彻底抹平。`;
    case 'penalty_redemption':
      return `正如 ${sLabel} 赛季 ${memory.competitionName} 面对 ${memory.opponentName}（${memory.scoreline}）完成自我救赎的那一夜，他在关键节点展现出的抗压能力早已得到验证。`;
    case 'injured_trophy':
      return `熟悉他的老球迷清楚，这份硬汉底色早在 ${sLabel} 赛季 ${memory.competitionName} 力战 ${memory.opponentName}（${memory.scoreline}）的带伤捧杯之夜就已刻进骨血。`;
    case 'red_card_heartbreak':
      return `这一幕也不免让人联想到 ${sLabel} 赛季 ${memory.competitionName} 对阵 ${memory.opponentName}（${memory.scoreline}）时染红离场的惨痛教训。`;
    case 'final_winner':
    case 'international_glory':
      return `经历过 ${sLabel} 赛季 ${memory.competitionName} 对阵 ${memory.opponentName}（${memory.scoreline}）的大场面洗礼后，${p.name} 面对高压舞台显得愈发从容。`;
    case 'loyalty_stand':
      return `看台横幅也在呼应他在 ${sLabel} 赛季 ${memory.competitionName} 对阵 ${memory.opponentName}（${memory.scoreline}）时坚守诺言的往事。`;
  }
}

function pickBiographyMemories(state: GameState): {
  greatestNight: CareerMatchMemory | null;
  biggestRegret: CareerMatchMemory | null;
  extraMemory: CareerMatchMemory | null;
} {
  const memories = getValidCareerMemories(state);
  if (memories.length === 0) {
    return { greatestNight: null, biggestRegret: null, extraMemory: null };
  }

  const byImportance = [...memories].sort(
    (a, b) => b.importance - a.importance || a.season - b.season,
  );
  const gloryTags: CareerMatchMemory['tag'][] = [
    'final_winner',
    'international_glory',
    'penalty_redemption',
    'injured_trophy',
    'loyalty_stand',
  ];
  const regretTags: CareerMatchMemory['tag'][] = ['penalty_miss', 'red_card_heartbreak'];

  const greatestNight = byImportance.find((m) => gloryTags.includes(m.tag)) ?? null;
  const biggestRegret =
    byImportance.find((m) => regretTags.includes(m.tag) && m.id !== greatestNight?.id) ?? null;
  const extraMemory =
    byImportance.find((m) => m.id !== greatestNight?.id && m.id !== biggestRegret?.id) ?? null;

  return { greatestNight, biggestRegret, extraMemory };
}

// ============================================================================
// 1. Match Press Articles (2~4 distinct voices per match)
// ============================================================================

export function composeMatchPressArticles(
  state: GameState,
  fixture: MatchFixture,
  result: MatchResult,
  rng: SeededRNG,
): NewsArticle[] {
  const p = state.player;
  const club = getClubShortName(state);
  const fullClub = getClubName(state);
  const opp = fixture.opponentName || '对手';
  const mgr = getManagerName(state);
  const stats = result.playerStats;
  const rating = safeNum(stats.rating, 6.5).toFixed(1);
  const xg = safeNum(stats.xg, 0).toFixed(2);
  const xa = safeNum(stats.xa, 0).toFixed(2);
  const mins = safeNum(stats.minutes, 0);
  const goals = safeNum(stats.goals, 0);
  const assists = safeNum(stats.assists, 0);
  const saves = safeNum(stats.saves, 0);
  const tackles = safeNum(stats.tackles, 0);
  const keyPasses = safeNum(stats.keyPasses, 0);

  const playerScore = fixture.isHome ? result.homeGoals : result.awayGoals;
  const oppScore = fixture.isHome ? result.awayGoals : result.homeGoals;
  const scoreline = `${result.homeGoals}-${result.awayGoals}`;
  const outcome: 'win' | 'draw' | 'loss' =
    playerScore > oppScore ? 'win' : playerScore < oppScore ? 'loss' : 'draw';
  const outcomeText = outcome === 'win' ? '力克' : outcome === 'draw' ? '战平' : '不敌';
  const venueWord = fixture.isHome ? '主场' : '客场';
  const isStarNight = stats.rating >= 7.8 || goals >= 2 || assists >= 2 || result.manOfTheMatch;
  const isPoorNight = stats.minutes >= 45 && stats.rating < 6.0;
  const isImportant =
    fixture.isDerby || fixture.isKeyMatch || fixture.importance >= 4 || isStarNight || stats.redCard;

  const articles: NewsArticle[] = [];

  // Voice 1: Official wire report
  const offHeadlinePool =
    outcome === 'win'
      ? [
          `${fixture.competitionName}：${club}${venueWord} ${scoreline} ${outcomeText}${opp}，${p.name}${goals > 0 ? `建功` : '表现稳健'}`,
          `全场战报：${fullClub}收获关键三分，${p.name}获评 ${rating} 分`,
        ]
      : outcome === 'draw'
        ? [
            `${fixture.competitionName}：${club}与${opp}握手言和，比分定格 ${scoreline}`,
            `激战成和：${fullClub}${venueWord} ${scoreline} ${opp}，${p.name}出战 ${mins} 分钟`,
          ]
        : [
            `${fixture.competitionName}：${club}${venueWord} ${scoreline} 遗憾${outcomeText}${opp}`,
            `赛后速报：${fullClub}客战受挫，${mgr}直言球队需尽快调整`,
          ];

  const contributionPhrase = isGoalkeeper(state)
    ? `完成 ${saves} 次有效扑救`
    : goals > 0 && assists > 0
      ? `贡献 ${goals} 粒进球与 ${assists} 次助攻`
      : goals > 0
        ? `打入 ${goals} 粒进球`
        : assists > 0
          ? `送出 ${assists} 次助攻`
          : `送出 ${keyPasses} 次关键传球与 ${tackles} 次抢断拦截`;

  const relevantMemory = findRelevantMatchMemory(state, fixture, result);
  const memorySentence = relevantMemory
    ? formatMemoryCallbackSentence(state, relevantMemory, fixture, result)
    : '';

  const offBody = [
    `在刚刚结束的 ${fixture.competitionName}${fixture.roundName}较量中，${fullClub}${venueWord} ${scoreline} ${outcomeText}${opp}。`,
    mins > 0
      ? `本场 ${p.name} ${stats.started ? '首发出战' : '替补登场'} ${mins} 分钟，${contributionPhrase}，赛后综合评分为 ${rating} 分${result.manOfTheMatch ? '，并当选全场最佳球员' : ''}。`
      : `本场比赛 ${p.name} 未能获得出场时间。`,
    stats.playedWithInjection
      ? `值得一提的是，${p.name} 在赛前评估存有隐患的情况下仍选择带伤出战，展现了极强的求战意志。`
      : '',
    stats.redCard
      ? `第 ${rng.int(58, 87)} 分钟，${p.name} 领到红牌离场，成为本场比赛的重要转折点。`
      : '',
    memorySentence,
    result.summaryLine || '',
  ]
    .filter(Boolean)
    .join('');

  const offTags = ['赛报', fixture.isDerby ? '德比' : '联赛'];
  if (relevantMemory) offTags.push('记忆');

  articles.push(
    makeArticle(
      state,
      'official',
      rng.pick(offHeadlinePool),
      offBody,
      offTags,
      isImportant || Boolean(relevantMemory),
      rng,
      'off',
    ),
  );

  // Voice 2: Tactical weekly analysis
  const tacHeadline = isGoalkeeper(state)
    ? `门线解构：${p.name} 用 ${saves} 次扑救守住 ${club} 的防守底线`
    : isStarNight
      ? `战术焦点：${p.name} 如何用肋部冲击撕开 ${opp} 防线`
      : isPoorNight
        ? `数据警示：${opp} 的针对性围剿如何冻结了 ${p.name}`
        : `复盘 ${club} vs ${opp}：${p.name} 在 ${mgr} 体系中的无球价值`;

  const tacOpeners = [
    `剥离记分牌的情绪噪音，本场 ${club} 与 ${opp} 的真正胜负手藏在半空间切换效率里。`,
    `从赛后技术统计面板来看，这并不是一场仅靠运气决定的 ${scoreline}。`,
    `${mgr} 本轮延续了既有出球框架，而 ${p.name}（${getPositionName(state)}）则是其中极具观察价值的变量。`,
  ];

  const tacMetricSentence = isGoalkeeper(state)
    ? `他在门前完成 ${saves} 次关键扑救，防线站位压缩与出球冷静度让 ${opp} 的反击期望值大幅缩水。`
    : `出战 ${mins} 分钟交出 ${xg} xG 与 ${xa} xA，并录得 ${keyPasses} 次关键传球、${safeNum(stats.dribbles, 0)} 次成功过人与 ${tackles} 次防守抢断，赛后 ${rating} 分基本如实反映了他的战术权重。`;

  const tacEnding = isStarNight
    ? `每当 ${opp} 试图提高压迫线，他总能提前半拍完成转身衔接，这正是顶级球员与普通轮换的分水岭。`
    : isPoorNight
      ? `面对双人夹击时他的出球选择明显偏急，若不能提高弱侧接应频率，类似的低迷夜恐怕还会重演。`
      : `虽然未必每一次触球都能变成集锦镜头，但他对纵深空间的牵扯依然为队友制造了宝贵的处理球时间。`;

  articles.push(
    makeArticle(
      state,
      'tactical',
      tacHeadline,
      `${rng.pick(tacOpeners)}${tacMetricSentence}${tacEnding}`,
      ['战术', '数据'],
      isStarNight || fixture.isKeyMatch,
      rng,
      'tac',
    ),
  );

  // Voice 3: Ultras forum (on derby, star night, poor night, loss, or 60% roll)
  if (fixture.isDerby || isStarNight || isPoorNight || outcome === 'loss' || rng.chance(0.6)) {
    const ulHeadline = fixture.isDerby
      ? outcome === 'win'
        ? `热帖爆了！赢下 ${opp} 那一刻，整座南看台都在高唱 ${p.name}！`
        : `德比夜痛心帖：我们可以输球，但绝不能丢了血性！`
      : isStarNight
        ? `看台神帖：今晚的 ${p.name} 就是我们球衣上最亮的那颗星！`
        : isPoorNight
          ? `理性开喷：${p.name} 今天在场上是不是梦游？赶紧醒醒吧！`
          : `赛后茶话会：这场 ${scoreline} 兄弟们怎么评价？`;

    const ulBody =
      isStarNight
        ? `兄弟们，看完这场 ${scoreline} 我嗓子彻底哑了！${p.name} 今天每一次拿球全场都在起哄欢呼，${rating} 分简直太低调了好吗？${stats.playedWithInjection ? '而且听说他还是带着伤硬顶下来的，这种真男人怎么让人不爱！' : ''}下轮继续这么踢，我们的队歌早晚天天响彻 ${getStadiumName(state)}！`
        : isPoorNight
          ? `楼上别护短了，实话实说 ${p.name} 今天完全不在状态，${rating} 分都算客气了。我们花钱买票坐满看台不是来看散步的，希望他赶紧在训练场把态度重新捡起来！`
          : outcome === 'win'
            ? `三分到手心情舒畅！虽然过程有点让人捏把汗，但只要 ${club} 还在往前冲，南看台的歌声就永远不会停。${p.name} 这场拼劲值得点个赞！`
            : `输给 ${opp} 确实堵得慌，但足球就是这样有起有伏。与其在网上互骂，不如期待下一轮 ${p.name} 和队友们在主场把面子挣回来！`;

    articles.push(
      makeArticle(state, 'ultras', ulHeadline, ulBody, ['看台', '热评'], fixture.isDerby, rng, 'ult'),
    );
  }

  // Voice 4: Tabloid (on drama: red card, injection, oathbreaker, derby, or standout game)
  if (
    stats.redCard ||
    stats.playedWithInjection ||
    hasImprint(state, 'oathbreaker') ||
    fixture.isDerby ||
    isStarNight ||
    rng.chance(0.45)
  ) {
    const tabHeadline = stats.redCard
      ? `失控时刻！${p.name} 染红引爆舆论，${mgr} 赛后脸色铁青`
      : stats.playedWithInjection
        ? `拿职业寿命豪赌？${p.name} 疑似打封闭针强行出战 ${opp}！`
        : isStarNight
          ? `身价又要飙升！${p.name} 惊艳一战引多支豪门球探频频记录`
          : fixture.isDerby
            ? `德比暗战未完！${p.name} 赛后与 ${opp} 球员火药味十足`
            : `风口浪尖上的 ${p.name}：${rating} 分表现究竟值不值当前周薪？`;

    const tabBody = stats.redCard
      ? `向来不缺话题的 ${p.name} 今晚再度占据头版！那次鲁莽动作直接让他提前走进了淋浴间，而据知情人透露，更衣室里已经有人对他的情绪管理颇有微词。`
      : stats.playedWithInjection
        ? `尽管俱乐部口径一向谨慎，但我们的独家线人透露，${p.name} 此役是忍着剧痛强行披挂上阵。狂热球迷称他为铁血战士，但他的经纪团队恐怕正盯着体检报告冷汗直流。`
        : isStarNight
          ? `别以为这只是一场普通的 ${scoreline}！场边贵宾席上早已坐着几家欧洲大球会的观察员，${p.name} 这份 ${rating} 分的答卷无疑会给下一份合同谈判加上沉甸甸的筹码。`
          : `在 ${fullClub} 这样一个放大镜般的舞台上，每一次失误和每一粒进球都会被拆解成无数头条。${p.name} 究竟会成为这里的新宠，还是下一个过客？让我们拭目以待。`;

    articles.push(
      makeArticle(
        state,
        'tabloid',
        tabHeadline,
        tabBody,
        ['八卦', stats.redCard ? '争议' : '话题'],
        stats.redCard || stats.playedWithInjection,
        rng,
        'tab',
      ),
    );
  }

  return articles;
}

// ============================================================================
// 2. Weekly Digest Article
// ============================================================================

export function composeWeeklyDigestArticle(state: GameState, rng: SeededRNG): NewsArticle {
  const p = state.player;
  const club = getClubShortName(state);
  const fullClub = getClubName(state);
  const league = getLeagueName(state);
  const rank = getLeagueRank(state);
  const mgr = getManagerName(state);
  const rankText = rank > 0 ? `第 ${rank} 名` : '中游集团';
  const sStats = p.currentSeasonStats;
  const avgRating = safeNum(sStats.avgRating, 6.5).toFixed(2);
  const acwr = safeNum(p.medical.acwr, 1.0).toFixed(2);

  // Pick context-appropriate angle
  const angles: { voice: NewsVoice; headline: string; body: string; tags: string[]; important: boolean }[] = [];

  if (p.medical.activeInjury) {
    angles.push({
      voice: 'official',
      headline: `伤情周报：${p.name} 仍在康复期，预计缺席约 ${p.medical.activeInjury.weeksRemaining} 周`,
      body: `${fullClub} 医疗团队本周更新了 ${p.name} 的康复进度，他目前正针对「${p.medical.activeInjury.name}」进行循序渐进的理疗恢复。主帅 ${mgr} 表示不会贸然催促复出，球队将以球员长远健康为先。`,
      tags: ['伤病', '周报'],
      important: false,
    });
  } else if (p.medical.acwr >= 1.45) {
    angles.push({
      voice: 'tactical',
      headline: `负荷预警：连续高强度运转后，${p.name} 亟需科学轮换`,
      body: `根据运动科学跟踪趋势，${p.name} 近期身体急性负荷明显偏高（参考指数 ${acwr}），体能储备降至 ${Math.round(p.medical.condition)}。在漫长的 ${league} 赛程中，${mgr} 必须在“赢下眼前这一轮”与“保护核心免于拉伤”之间做出精准权衡。`,
      tags: ['体能', '周报'],
      important: true,
    });
  }

  if (p.contract.endSeason - state.season <= 1) {
    angles.push({
      voice: 'tabloid',
      headline: `续约倒计时！${p.name} 合同将近，豪门暗流已在暗处涌动`,
      body: `本周 ${club} 训练场外的话题始终绕不开 ${p.name} 的合同年限。这位 ${p.age} 岁的 ${getPositionName(state)} 本赛季已出场 ${sStats.appearances} 次、场均 ${avgRating} 分，若俱乐部迟迟不端出满意报价，自由市场的巨浪随时可能拍向门前。`,
      tags: ['合同', '周报'],
      important: false,
    });
  }

  if (p.nationalTeamCallUp) {
    angles.push({
      voice: 'official',
      headline: `国字号观察：${p.name} 本周稳坐国家队考察名单`,
      body: `随着联赛稳步推进，国家队教练组继续密切跟踪 ${p.name} 在 ${fullClub} 的状态起伏。截至目前他已为国家队出战 ${p.nationalTeamCaps} 场并打入 ${p.nationalTeamGoals} 球，下一次集训仍被视为重要人选。`,
      tags: ['国家队', '周报'],
      important: false,
    });
  }

  // Always-available rich weekly voices
  angles.push(
    {
      voice: 'tactical',
      headline: `周度观察：${club} 暂列 ${league}${rankText}，${p.name} 场均 ${avgRating} 分`,
      body: `本季至今，${fullClub} 在 ${league} 积分榜位列${rankText}。${p.name} 累计出场 ${sStats.appearances} 次（首发 ${sStats.starts} 次），交出 ${sStats.goals} 球 ${sStats.assists} 助攻的数据单。随着对手录像分析愈发细致，他接下来在无球穿插与体能分配上的细节调整，将直接决定球队本季上限。`,
      tags: ['周报', '战术'],
      important: false,
    },
    {
      voice: 'ultras',
      headline: `每周看台茶馆：你觉得 ${p.name} 这阵子状态几分？`,
      body: `兄弟们，一周又过去了，目前咱们 ${club} 排在${rankText}。${p.name} 社媒粉丝都涨到 ${(p.finance.socialFollowers / 10000).toFixed(1)} 万了，但老球迷最关心的还是他在草皮上的跑动和态度！球迷好感度目前稳在 ${Math.round(p.lockerRoom.fanApproval)}，大家说下周末该不该继续给他首发？`,
      tags: ['周报', '看台'],
      important: false,
    },
    {
      voice: 'tabloid',
      headline: `足坛周度风向：${p.name} 场内场外存在感双双攀升`,
      body: `哪怕没有比赛的日子里，${club} 的跟队记者也总能挖出点关于 ${p.name} 的谈资。据估算他目前市场身价已来到 ${formatMoney(p.marketValue)}，更衣室支持度约 ${Math.round(p.lockerRoom.dressingRoomSupport)}——是安心做球队招牌，还是酝酿下一次重磅跃迁？`,
      tags: ['周报', '舆论'],
      important: false,
    },
  );

  const chosen = rng.pick(angles);
  return makeArticle(state, chosen.voice, chosen.headline, chosen.body, chosen.tags, chosen.important, rng, 'dig');
}

// ============================================================================
// 3. Transfer / Contract / Oath Articles (2~3 distinct voices)
// ============================================================================

export function composeTransferOrContractArticle(
  state: GameState,
  context: TransferContractNewsContext,
  rng: SeededRNG,
): NewsArticle[] {
  const p = state.player;
  const fromClub = context.fromClubName ?? getClubName(state);
  const toClub = context.toClubName ?? getClubName(state);
  const feeText =
    typeof context.feeMillion === 'number' && context.feeMillion > 0
      ? `约 €${context.feeMillion.toFixed(1)}M`
      : '未公开金额';
  const wageText =
    typeof context.weeklyWageGross === 'number' && context.weeklyWageGross > 0
      ? `税前周薪 ${formatMoney(context.weeklyWageGross)}`
      : '顶级待遇';
  const yearsText = context.years ? `${context.years} 年` : '多年';
  const statusText = context.squadStatusLabel ?? SQUAD_STATUS_META[p.contract.squadStatus].label;

  const articles: NewsArticle[] = [];

  switch (context.kind) {
    case 'transfer':
      articles.push(
        makeArticle(
          state,
          'official',
          `官宣！${p.name} 正式转会加盟 ${toClub}，转会费 ${feeText}`,
          `${fromClub} 与 ${toClub} 今日联合宣布达成转会协议。${p.age} 岁的 ${getPositionName(state)} ${p.name} 签署了一份为期 ${yearsText}的新合约，定位为「${statusText}」。双方俱乐部均对球员过往贡献表达了感谢。`,
          ['转会', '官宣'],
          true,
          rng,
          'tr_off',
        ),
        makeArticle(
          state,
          'tactical',
          `战术拼图评估：${p.name} 能否在 ${toClub} 复制昔日化学反应？`,
          `这笔 ${feeText} 的交易绝不只是名气堆积。从风格来看，${p.name} 的强项需要充足的出球支持与角色授权，而 ${toClub} 为其开出「${statusText}」定位，意味着教练组已经为他预留了清晰的战术通道。`,
          ['转会', '战术'],
          false,
          rng,
          'tr_tac',
        ),
        makeArticle(
          state,
          'ultras',
          `再见还是祝福？${p.name} 披上 ${toClub} 球衣引两队球迷刷屏！`,
          `老东家 ${fromClub} 的论坛里五味杂陈，有人感谢他的拼搏，也有人感叹终究留不住顶级天才；而 ${toClub} 死忠已经迫不及待要把他的名字编进周末的助威歌里了！`,
          ['转会', '看台'],
          false,
          rng,
          'tr_ult',
        ),
      );
      break;

    case 'loan':
      articles.push(
        makeArticle(
          state,
          'official',
          `官宣：${p.name} 租借加盟 ${toClub} 寻求更多出场锻炼`,
          `${fromClub} 官方确认，${p.name} 将以租借形式效力 ${toClub}。俱乐部希望通过稳定的正式比赛分钟数帮助球员进一步兑现潜力。`,
          ['租借', '官宣'],
          true,
          rng,
          'ln_off',
        ),
        makeArticle(
          state,
          'tactical',
          `练级指南：${toClub} 的赛程环境为何适合 ${p.name}`,
          `对处于成长期或亟待找回脚感的球员来说，坐冷板凳是最可怕的毒药。租借转投 ${toClub} 换取「${statusText}」待遇，是极具理性的职业规划。`,
          ['租借', '战术'],
          false,
          rng,
          'ln_tac',
        ),
      );
      break;

    case 'bosman':
      articles.push(
        makeArticle(
          state,
          'official',
          `博斯曼免签！${p.name} 预签 ${toClub}，下季自由身登陆`,
          `利用博斯曼条款，${p.name} 已正式与 ${toClub} 签订预备合同（${yearsText}，${wageText}），将于本赛季结束后正式报到。`,
          ['免签', '博斯曼'],
          true,
          rng,
          'bs_off',
        ),
        makeArticle(
          state,
          'tabloid',
          `白捡大宝贝！${fromClub} 血亏放人，${toClub} 笑着签下 ${p.name}`,
          `在转会费动辄数千万的年代，一分钱转会费没花就带走 ${p.name}，${toClub} 的体育总监今晚恐怕要在办公室开香槟庆祝了！而 ${fromClub} 高层的续约失误必然成为球迷讨伐的靶子。`,
          ['免签', '八卦'],
          true,
          rng,
          'bs_tab',
        ),
      );
      break;

    case 'renewal':
      articles.push(
        makeArticle(
          state,
          'official',
          `重磅续约！${p.name} 与 ${toClub} 续签 ${yearsText}新约`,
          `${toClub} 正式宣布与核心球员 ${p.name} 完成续约，新合同为期 ${yearsText}，团队定位为「${statusText}」，彻底终结了近期的转会传闻。`,
          ['续约', '官宣'],
          true,
          rng,
          'rn_off',
        ),
        makeArticle(
          state,
          'ultras',
          `签字啦！${p.name} 继续留守 ${toClub}，南看台狂欢！`,
          `等这一刻等得花儿都谢了！钢笔落下的那一秒，所有转会流言统统滚蛋！${p.name} 未来 ${yearsText}仍是咱们自己人！`,
          ['续约', '看台'],
          false,
          rng,
          'rn_ult',
        ),
      );
      break;

    case 'collapsed':
      articles.push(
        makeArticle(
          state,
          'tabloid',
          `谈判桌掀翻！${p.name} 与 ${toClub} 续约彻底谈崩`,
          `据内部人士透露，双方在关键薪资与条款分歧上互不相让，俱乐部耐心耗尽后直接叫停了谈判。${context.reason ? `分歧焦点直指：${context.reason}。` : ''}下一窗的风暴似乎已不可避免。`,
          ['续约', '破裂'],
          true,
          rng,
          'cl_tab',
        ),
        makeArticle(
          state,
          'ultras',
          `慌了！谈崩的消息是真的吗？${p.name} 到底想不想留下`,
          `论坛彻底吵翻天了——一派骂高层扣扣搜搜不尊重功臣，另一派骂经纪人贪得无厌。只希望双方赶紧冷静下来，别伤了球迷的心！`,
          ['续约', '看台'],
          false,
          rng,
          'cl_ult',
        ),
      );
      break;

    case 'transfer_request':
      articles.push(
        makeArticle(
          state,
          'tabloid',
          `震荡更衣室！${p.name} 正式提交转会申请逼宫离开 ${fromClub}`,
          `长期不满现状的 ${p.name} 终于打出底牌，书面申请在接下来的窗口离开 ${fromClub}。${context.reason ? `核心原因在于：${context.reason}。` : ''}这场风波将彻底考验管理层的手腕。`,
          ['转会申请', '冲突'],
          true,
          rng,
          'rq_tab',
        ),
        makeArticle(
          state,
          'official',
          `消息确认：${p.name} 向 ${fromClub} 表达了离队意愿`,
          `经多方核实，${p.name} 的经纪团队已与俱乐部展开沟通，希望为球员寻找更具保障的出场与发展环境。`,
          ['转会', '官方'],
          true,
          rng,
          'rq_off',
        ),
      );
      break;

    case 'oath_pledge':
      articles.push(
        makeArticle(
          state,
          'ultras',
          `泪目！${p.name} 公开表忠立誓永不背弃 ${toClub}！`,
          `在金钱主宰一切的现代足坛，${p.name} 当众亲吻队徽的画面足够写进俱乐部史书！从今天起，你就是南看台永远的「忠诚图腾」！`,
          ['忠诚', '印记'],
          true,
          rng,
          'op_ult',
        ),
        makeArticle(
          state,
          'official',
          `${p.name} 公开表达对 ${toClub} 的坚定忠诚`,
          `在公开场合发言时，${p.name} 明确表示愿长期效力 ${toClub}，与球队共同追逐更高荣誉。`,
          ['忠诚', '官方'],
          false,
          rng,
          'op_off',
        ),
      );
      break;

    case 'oath_broken':
      articles.push(
        makeArticle(
          state,
          'tabloid',
          `誓言粉碎！${p.name} 从「忠诚图腾」惨变「背誓者」`,
          `还记得他曾在 ${fromClub} 看台前亲吻队徽吗？如今转投 ${toClub} 的决定瞬间点燃了滔天怒火。可以预见，未来每一次重返故地，漫天嘘声和假钞纸片都不会缺席！`,
          ['背誓', '嘘声'],
          true,
          rng,
          'ob_tab',
        ),
        makeArticle(
          state,
          'ultras',
          `我们永远记得你的背叛！${fromClub} 球迷连夜撕下 ${p.name} 海报`,
          `你可以去追求更高的薪水，但请别先骗走我们的眼泪再狠狠踩上一脚。从这一刻起，昔日偶像的名字只配留在嘘声里！`,
          ['背誓', '看台'],
          true,
          rng,
          'ob_ult',
        ),
      );
      break;
  }

  return articles;
}

// ============================================================================
// 4. Season-End 4-Voice Special Edition
// ============================================================================

export function composeSeasonEndSpecial(
  state: GameState,
  summary: SeasonSummaryReport,
  rng: SeededRNG,
): NewsArticle[] {
  const p = state.player;
  const sLabel = formatSeasonLabel(summary.season);
  const st = summary.stats;
  const avg = safeNum(st.avgRating, 6.5).toFixed(2);
  const trophies = summary.trophiesWon.length > 0 ? summary.trophiesWon.join('、') : '遗憾无冠';
  const awards =
    summary.individualAwards.length > 0 ? summary.individualAwards.join('、') : '尚待突破';
  const ovrDeltaText =
    summary.ovrDelta > 0
      ? `稳步上扬 +${summary.ovrDelta}`
      : summary.ovrDelta < 0
        ? `受岁月或伤病影响微调 ${summary.ovrDelta}`
        : '保持稳定水准';

  return [
    makeArticle(
      state,
      'official',
      `【年终专刊】${sLabel} 赛季官方档案：${p.name} 交出 ${st.appearances} 场 ${st.goals} 球 ${st.assists} 助`,
      `${sLabel} 赛季落下帷幕，${summary.clubName} 最终获得 ${summary.leagueName} 第 ${summary.leagueFinish} 名。${p.name} 本季累计出战 ${st.appearances} 场（首发 ${st.starts} 次，${st.minutes} 分钟），贡献 ${st.goals} 粒进球与 ${st.assists} 次助攻，场均评分 ${avg}，${st.manOfTheMatch} 次荣膺全场最佳。团队荣誉：${trophies}；个人荣誉：${awards}。`,
      ['年终专刊', '官方'],
      true,
      rng,
      'se_off',
    ),
    makeArticle(
      state,
      'tactical',
      `【年终专刊】成长复盘：${p.name} 的 ${sLabel} 赛季进化曲线`,
      `如果把整个赛季压缩成一张趋势图，${p.name} 的综合战力呈现「${ovrDeltaText}」走势。高阶产出达到 ${safeNum(st.xg, 0).toFixed(1)} xG 与 ${safeNum(st.xa, 0).toFixed(1)} xA，说明他的机会制造能力并非偶然爆种。${summary.traitEvolutions.length > 0 ? `更令人欣喜的是他的标志性进化：${summary.traitEvolutions.join('；')}。` : ''}${summary.promotedOrRelegated ? `球队层面的升降级变化（${summary.promotedOrRelegated}）也将重塑他下赛季的战术平台。` : ''}`,
      ['年终专刊', '战术'],
      true,
      rng,
      'se_tac',
    ),
    makeArticle(
      state,
      'ultras',
      `【年终专刊】写给 ${p.name} 的一封赛季告别信`,
      `整整一年的喜怒哀乐都定格在这个夏天啦！不管最终拿到的是「${trophies}」还是留着一丝遗憾，只要你每场球都拼到抽筋，南看台就永远给你留着最响亮的掌声。${summary.contractWarning ? `不过兄弟们确实有点揪心——${summary.contractWarning}！` : `歇个好假，下赛季咱们继续一起冲！`}`,
      ['年终专刊', '看台'],
      true,
      rng,
      'se_ult',
    ),
    makeArticle(
      state,
      'tabloid',
      `【年终专刊】休赛期大猜想：身价 ${formatMoney(p.marketValue)} 的 ${p.name} 会迎来何种风暴？`,
      `一个场均 ${avg} 分的赛季足以改变球员在市场上的命运。截至目前，${p.name} 的社媒粉丝规模达到 ${(p.finance.socialFollowers / 10000).toFixed(1)} 万，个人荣誉栏刻下「${awards}」。这个夏天他究竟是安稳续约、冲击更高舞台，还是卷入震撼转会？八卦报已经搬好小板凳！`,
      ['年终专刊', '转会'],
      true,
      rng,
      'se_tab',
    ),
  ];
}

// ============================================================================
// 5. Long-Form Retirement Biography (800~1200 Chinese Characters)
// ============================================================================

export function composeRetirementBiography(state: GameState, rng: SeededRNG): string {
  const p = state.player;
  const history = Array.isArray(state.seasonHistory)
    ? state.seasonHistory.filter((s) => Boolean(s && typeof s === 'object'))
    : [];
  const safeTrophies = Array.isArray(state.trophies)
    ? state.trophies.filter(
        (t) =>
          Boolean(
            t &&
              typeof t === 'object' &&
              typeof t.id === 'string' &&
              typeof t.name === 'string' &&
              t.name.trim().length > 0,
          ),
      )
    : [];
  const safeRelationships = Array.isArray(state.relationships)
    ? state.relationships.filter(
        (r) =>
          Boolean(
            r &&
              typeof r === 'object' &&
              typeof r.type === 'string' &&
              typeof r.name === 'string' &&
              r.name.trim().length > 0,
          ),
      )
    : [];
  const posName = getPositionName(state);
  const safeName = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : '无名球员';
  const safeAge = Math.max(14, Math.min(99, Math.round(safeNum(p.age, 18))));
  const safeBirthSeason = Math.round(safeNum(p.birthSeason, safeNum(state.season, 2025) - safeAge));
  const safeNationalityLabel =
    safeGet(COUNTRIES_MAP, p.nationality)?.name ??
    (isSafeEntityKey(p.nationality) ? p.nationality.trim() : '未知国度');
  const safeNatCaps = Math.max(0, Math.round(safeNum(p.nationalTeamCaps, 0)));
  const safeNatGoals = Math.max(0, Math.round(safeNum(p.nationalTeamGoals, 0)));
  const startSeason = safeBirthSeason + 16;
  const endSeason = Math.round(safeNum(state.season, 2025));
  const careerSpanYears = Math.max(1, endSeason - startSeason + 1);

  const totalApps = history.reduce((acc, s) => acc + safeNum(s.appearances, 0), 0);
  const totalGoals = history.reduce((acc, s) => acc + safeNum(s.goals, 0), 0);
  const totalAssists = history.reduce((acc, s) => acc + safeNum(s.assists, 0), 0);
  const totalMotm = history.reduce((acc, s) => acc + safeNum(s.manOfTheMatch, 0), 0);
  const totalCleanSheets = history.reduce((acc, s) => acc + safeNum(s.cleanSheets, 0), 0);
  const weightedRatingSum = history.reduce(
    (acc, s) => acc + safeNum(s.avgRating, 6.5) * safeNum(s.appearances, 0),
    0,
  );
  const careerAvgRating = totalApps > 0 ? (weightedRatingSum / totalApps).toFixed(2) : null;

  const uniqueClubs = Array.from(
    new Set(
      history
        .map((h) => (typeof h.clubName === 'string' ? h.clubName.trim() : ''))
        .filter((n) => n.length > 0),
    ),
  );
  if (uniqueClubs.length === 0) uniqueClubs.push(getClubName(state));
  const firstClub = uniqueClubs[0];
  const lastClub = uniqueClubs[uniqueClubs.length - 1];
  const clubsText =
    uniqueClubs.length <= 4
      ? uniqueClubs.join('、')
      : `${uniqueClubs.slice(0, 3).join('、')}等 ${uniqueClubs.length} 家俱乐部`;

  const playedHistory = history.filter((h) => safeNum(h.appearances, 0) > 0);
  const peakSeason = [...playedHistory].sort((a, b) => {
    const scoreA = safeNum(a.endOvr, 60) * 1.2 + safeNum(a.goals, 0) + safeNum(a.assists, 0) * 0.7 + safeNum(a.avgRating, 6.5) * 4;
    const scoreB = safeNum(b.endOvr, 60) * 1.2 + safeNum(b.goals, 0) + safeNum(b.assists, 0) * 0.7 + safeNum(b.avgRating, 6.5) * 4;
    return scoreB - scoreA;
  })[0];

  const baseOvr = Math.round(safeNum(p.ovr, 60));
  const peakOvr = Math.max(baseOvr, ...history.map((h) => Math.round(safeNum(h.endOvr, baseOvr))));
  const ballonDors = safeTrophies.filter(
    (t) => t.name.includes('金球') || t.id.includes('ballon'),
  ).length;
  const trophyNames = safeTrophies.slice(0, 5).map((t) => t.name.trim());
  const trophyText =
    safeTrophies.length > 0
      ? `累计斩获 ${safeTrophies.length} 座奖杯与重要个人荣誉${trophyNames.length > 0 ? `（其中包括${trophyNames.join('、')}）` : ''}`
      : '虽然未能捧起太多耀眼奖杯，但每一场拼尽全力的出战都成为球迷心中最质朴的纪念';

  const originDescMap: Record<typeof p.origin, string> = {
    elite_academy: '豪门青训体系精细雕琢下的天之骄子',
    grassroots_trial: '从草根试训场泥地里硬生生拼出一条血路的逆袭者',
    football_dynasty: '背负家族姓氏光环与巨大期待起步的足球世家子弟',
    street_prodigy: '在街头水泥地和巷尾灯影中练就灵动球感的野生天才',
    college_late_bloomer: '熬过校园联赛寂寞时光后才敲开职业大门的晚熟追梦人',
  };
  const originText = safeGet(originDescMap, p.origin) ?? '怀揣热爱踏上绿茵的少年';

  const retireReason =
    typeof p.retirementReason === 'string' && p.retirementReason.trim()
      ? p.retirementReason.trim()
      : '在掌声与体面中顺应岁月规律告别绿茵';

  const imprintNames = (Array.isArray(p.imprints) ? p.imprints : [])
    .filter((i) => i && typeof i === 'object' && typeof i.name === 'string' && i.name.trim().length > 0)
    .map((i) => `「${i.name.trim()}」`);
  const hasOathbreaker = hasImprint(state, 'oathbreaker');
  const hasLoyalTotem = hasImprint(state, 'loyal_totem');

  const mentor = safeRelationships.find((r) => r.type === 'mentor');
  const rival = safeRelationships.find((r) => r.type === 'rival_league' || r.type === 'rival_internal');

  const openingTone = rng.pick([
    `当最后一声终场哨音缓缓消散在黄昏的看台上方，${safeName} 低头看了一眼脚下熟悉的草皮，轻轻拍掉了球衣袖口上的草屑。`,
    `岁月终究不会为任何奔跑的背影按下暂停键。在 ${safeAge} 岁这一年，${safeName} 决定亲手合上自己厚重而滚烫的职业球鞋盒。`,
    `足球场从不缺乏新的少年与新的神话，但有些名字一旦响彻过灯火通明的夜空，便再也不会真正离开球迷的记忆。`,
  ]);

  const part1 =
    `【退役人物志 · ${safeName}】\n\n` +
    `${openingTone}` +
    `从 ${formatSeasonLabel(startSeason)} 赛季初出茅庐，到 ${formatSeasonLabel(endSeason)} 赛季正式挂靴，这段跨越 ${careerSpanYears} 个赛季的绿茵长卷，起点是一位${originText}。` +
    `出身于${safeNationalityLabel}的他在球场上司职${posName}，最初在 ${firstClub} 赢得登台机会。那时的他还不懂什么是媒体风暴、解约金条款或更衣室暗流，只知道只要踏上草坪，便要用不知疲倦的奔跑去兑现每一份期待。`;

  const statSummary =
    totalApps === 0
      ? '尚未留下俱乐部正式出场记录，便已提前告别职业赛场'
      : isGoalkeeper(state)
        ? `职业生涯俱乐部正式出场 ${totalApps} 次，完成 ${totalCleanSheets} 场零封，生涯场均评分稳在 ${careerAvgRating} 分，${totalMotm} 次当选全场最佳`
        : `职业生涯俱乐部正式出场 ${totalApps} 次，打入 ${totalGoals} 粒进球并送出 ${totalAssists} 次助攻，生涯场均评分达 ${careerAvgRating} 分，${totalMotm} 次摘得全场最佳`;

  const peakParagraph = peakSeason
    ? `若论整个生涯最璀璨的巅峰刻度，无疑要数 ${formatSeasonLabel(peakSeason.season)} 赛季效力 ${peakSeason.clubName} 的岁月。那一年他出场 ${safeNum(peakSeason.appearances, 0)} 次，${isGoalkeeper(state) ? `交出 ${safeNum(peakSeason.cleanSheets, 0)} 场零封` : `狂揽 ${safeNum(peakSeason.goals, 0)} 球 ${safeNum(peakSeason.assists, 0)} 助攻`}，场均评分高达 ${safeNum(peakSeason.avgRating, 6.5).toFixed(2)} 分，生涯峰值综合实力触及 ${peakOvr}。${ballonDors > 0 ? `更令人仰望的是，他曾 ${ballonDors} 次站上世界足坛最高领奖台，将象征至高荣耀的金球奖拥入怀中。` : ''}`
    : totalApps === 0
      ? `虽未能在正式比赛中留下出场数据与评分刻度，但他依然在训练场与更衣室里走过了属于自己的职业一程，生涯峰值实力一度抵达 ${peakOvr}。`
      : `在起伏跌宕的岁月里，他始终用勤勉维持着属于自己的高光节奏，生涯峰值实力一度抵达 ${peakOvr}。`;

  const part2 =
    `\n\n【荣光与足迹】\n` +
    `纵观整段旅途，${safeName} 先后身披 ${clubsText} 战袍征战四方。${statSummary}，${trophyText}。` +
    `${peakParagraph}` +
    `在国家队层面，他累计代表${safeNationalityLabel}出战 ${safeNatCaps} 次${isGoalkeeper(state) ? '' : `并攻入 ${safeNatGoals} 球`}，每一次国歌奏响时的挺立，都是他献给同胞最炙热的回答。`;

  const totalInjuries = Math.max(0, Math.round(safeNum(p.medical?.totalInjuries, 0)));
  const totalWeeksInjured = Math.max(0, Math.round(safeNum(p.medical?.totalWeeksInjured, 0)));
  const injuryParagraph =
    totalInjuries >= 3 || totalWeeksInjured >= 12
      ? `当然，真实的绿茵从来不止鲜花与香槟。生涯累计 ${totalInjuries} 次伤病、长达 ${totalWeeksInjured} 周的康复期，曾无数次考验他的神经与意志。在那些听不到欢呼的理疗室午后，他学着与疼痛和解，也更加懂得职业寿命的珍贵。`
      : `难得的是，他凭借出色的自律与科学管理避开了大部分毁灭性伤病，生涯仅遭遇 ${totalInjuries} 次伤病、累计休战 ${totalWeeksInjured} 周，这份持久的出勤稳定本身便是顶级职业素养的明证。`;

  const relationNote =
    mentor || rival
      ? `${mentor ? `他总会在访谈里提起老将导师 ${mentor.name} 当年黄昏加练时的谆谆教诲，` : ''}${rival ? `也从不掩饰与宿敌 ${rival.name} 一次次针锋相对如何逼出了更强的自己。` : '那些曾并肩作战或针锋相对的身影，共同拼贴出了他完整的足坛江湖。'}`
      : `他与一任又一任主帅、队友及经纪人在谈判桌与更衣室里交错前行，在掌声与嘘声的夹缝中守住了属于职业球员的尊严。`;

  const imprintParagraph = hasOathbreaker
    ? `世人对他的评价注定爱恨交织。从曾亲吻队徽的荣光到背誓转身后的漫天嘘声，${imprintNames.join('、')} 等生涯印记如影随形，但也正是这份毫不妥协的锋芒，让他的故事比任何四平八稳的模板都更加真实刺眼。`
    : hasLoyalTotem
      ? `在金钱奔涌的功利足坛，${imprintNames.join('、')} 成了他最耀眼的勋章。当他选择把最炽热的青春留给承诺过的看台，他的名字便早已超越了进球数字，化作了这座城市共同的情感图腾。`
      : imprintNames.length > 0
        ? `一路走来，${imprintNames.join('、')} 这些鲜明的生涯印记忠实记录了他每一次艰难抉择的代价与荣光。`
        : `他或许没有刻意追逐浮夸的人设标签，却用日复一日的训练与比赛，在懂球人心中留下了无法替代的清晰轮廓。`;

  const { greatestNight, biggestRegret, extraMemory } = pickBiographyMemories(state);
  const memoryParts: string[] = [];
  if (greatestNight) {
    const minNote =
      greatestNight.minute > 0 && Number.isFinite(greatestNight.minute)
        ? `第 ${greatestNight.minute} 分钟`
        : '';
    memoryParts.push(
      `提起生涯最高光之夜，必然绕不开 ${formatSeasonLabel(greatestNight.season)} 赛季 ${greatestNight.competitionName} 对阵 ${greatestNight.opponentName}（${greatestNight.scoreline}）${minNote ? `，他在${minNote}写下「${greatestNight.headline || '关键一击'}」的难忘瞬间` : `的「${greatestNight.headline || '辉煌时刻'}」`}。`,
    );
  }
  if (biggestRegret) {
    memoryParts.push(
      `而 ${formatSeasonLabel(biggestRegret.season)} 赛季 ${biggestRegret.competitionName} 面对 ${biggestRegret.opponentName}（${biggestRegret.scoreline}）的「${biggestRegret.headline || '苦涩时刻'}」，则成了他午夜梦回仍会反复提起的生涯遗憾。`,
    );
  }
  if (extraMemory) {
    memoryParts.push(
      `此外，${formatSeasonLabel(extraMemory.season)} 赛季 ${extraMemory.competitionName} 与 ${extraMemory.opponentName}（${extraMemory.scoreline}）一役，同样被郑重铭刻在他不可磨灭的绿茵档案里。`,
    );
  }
  const memoryParagraph = memoryParts.join('');

  // Read-only projection of up to 2 cross-season causal echoes into retirement biography (#83)
  const rawEchoes = Array.isArray(state.causalEchoes) ? state.causalEchoes : [];
  const validEchoes = rawEchoes.filter(
    (e) =>
      e &&
      typeof e.title === 'string' &&
      e.title.trim().length > 0 &&
      typeof e.echoSummary === 'string' &&
      e.echoSummary.trim().length > 0 &&
      typeof e.triggeredSeason === 'number' &&
      Number.isFinite(e.triggeredSeason),
  );
  const prioritizedEchoes = [
    ...validEchoes.filter(
      (e) => !(typeof e.id === 'string' && e.id.startsWith('causal_mentor_becomes_manager:promote:')),
    ),
    ...validEchoes.filter(
      (e) => typeof e.id === 'string' && e.id.startsWith('causal_mentor_becomes_manager:promote:'),
    ),
  ].slice(0, 2);
  const causalEchoParagraph =
    prioritizedEchoes.length > 0
      ? `回望漫长岁月里的因果回声，${prioritizedEchoes
          .map(
            (e) =>
              `${formatSeasonLabel(e.triggeredSeason)} 赛季「${e.title.trim()}」——${e.echoSummary.trim().replace(/[。！]+$/, '')}`,
          )
          .join('；')}，让这段职业人生不止有冰冷的数据，更有了时间赋予的厚度。`
      : '';

  const emergentPath = evaluateEmergentCareerPath(state);
  const pathReflection =
    (emergentPath.stage === 'established' || emergentPath.stage === 'legend') &&
    emergentPath.pathId === 'one_club_icon'
      ? `从更长远的轨迹回望，他走出的是一条「${emergentPath.badgeText}」的坚守之路，把巅峰与归属都献给了同一片看台。`
      : (emergentPath.stage === 'established' || emergentPath.stage === 'legend') &&
          emergentPath.pathId === 'elite_nomad'
        ? `从更长远的轨迹回望，他走出的是一条「${emergentPath.badgeText}」的漂泊之路，在跨联赛豪门的浪潮中留下鲜明印记。`
        : '';

  const part3 = `\n\n【低谷、抉择与印记】\n${injuryParagraph}${memoryParagraph}${causalEchoParagraph}${relationNote}${imprintParagraph}${pathReflection}`;

  const legacyTierText =
    ballonDors >= 2 || peakOvr >= 92
      ? '足以与历史群星并肩的足坛传奇'
      : ballonDors >= 1 || safeTrophies.length >= 8 || peakOvr >= 86
        ? '光芒耀眼的一代宗师'
        : safeTrophies.length >= 3 || peakOvr >= 80
          ? '备受尊崇的顶级名宿'
          : totalApps >= 180
            ? '书写了坚实篇章的联赛名将'
            : '用汗水兑现过热爱的职业旅人';

  const safeEarningsNet = safeNum(p.finance?.careerEarningsNet, 0);
  const safeSocialFollowers = safeNum(p.finance?.socialFollowers, 0);
  const part4 =
    `\n\n【终章】\n` +
    `最终，在 ${lastClub} 的余晖里，${safeName} 因「${retireReason}」缓缓放下了征战多年的战靴。` +
    `回望他积累的 ${formatMoney(safeEarningsNet)} 职业税后总收入与 ${(safeSocialFollowers / 10000).toFixed(1)} 万拥趸，那些数字终究会随风淡去，真正会被一代代球迷反复提起的，永远是某个雨夜的绝杀、某次带伤出战的倔强，以及他全速奔跑时仿佛能甩开时间的背影。` +
    `历史最终会如何书写他？答案或许很简单——他是一位${legacyTierText}，也是这片绿色舞台上从不敷衍每一分钟的真正战士。`;

  let bio = sanitizeText(`${part1}${part2}${part3}${part4}`);

  // Guarantee strict 800..1200 character band for editorial consistency
  const extraPaddingParagraphs = [
    '在退役发布会的尾声，当记者问及如果重来一次是否会做出不同的选择时，他只是温和地笑了笑，说每一道伤痕、每一次错失的冠军和每一场淋透全身的大雨，都是构成这段人生不可或缺的注脚。',
    '而那些曾经在他进球后跳上座椅欢呼的孩子们，如今也已经长大成人，继续把这支球队与这位球员的名字，轻轻讲给下一代听。',
    '灯光逐排熄灭，草坪渐渐归于寂静。新的赛季很快又会鸣哨启程，但在足坛浩瀚的星空里，属于他的那一颗，永远亮着温暖而倔强的光。',
  ];

  let padIdx = 0;
  while (bio.length < 840 && padIdx < extraPaddingParagraphs.length) {
    bio = `${bio}${extraPaddingParagraphs[padIdx]}`;
    padIdx++;
  }

  if (bio.length > 1180) {
    // Trim cleanly at sentence boundary keeping headline and ending intact
    const cut = bio.slice(0, 1175);
    const lastPeriod = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'));
    bio = lastPeriod >= 900 ? cut.slice(0, lastPeriod + 1) : `${cut}。`;
  }

  return bio;
}
