import {
  clamp,
  formatMoney,
  getRegisteredClubId,
  hasActiveClubRegistration,
  isSummerWindow,
  isWinterWindow,
  POSITION_META,
  probabilityToQualitativeOdds,
} from '../engine/constants';
import {
  hasFormerClubReceptionTriggered,
  markFormerClubFixtureConsumed,
} from '../engine/causalChains';
import { SeededRNG } from '../engine/prng';
import { TRAITS_MAP } from './rolesAndTraits';
import type {
  ActiveStoryEvent,
  CareerImprint,
  CareerImprintId,
  CoreAttributes,
  EventChoice,
  EventPriority,
  FactionId,
  GameState,
  ManagerEntity,
  MatchFixture,
  MentalAttributes,
  NewsVoice,
  NpcRelationship,
  StoryArcProgress,
  TraitStage,
} from '../engine/types';

// ============================================================================
// Offline Conditioned Event Graph & Multi-Stage Story Arcs
// Pure TypeScript, zero React/DOM, zero imports from src/data/leagues/*
// ============================================================================

export interface EventResolutionResult {
  summary: string;
  succeeded?: boolean;
  statChanges?: string[];
  arcUpdates?: {
    arcId: string;
    nextStage?: number;
    completed?: boolean;
    flags?: Record<string, string | number | boolean>;
  };
  news?: {
    voice: NewsVoice;
    headline: string;
    body: string;
    tags: string[];
    isImportant?: boolean;
  };
}

export interface StoryEventTemplate {
  id: string;
  arcId?: string;
  arcStage?: number;
  priority?: EventPriority;
  category: ActiveStoryEvent['category'];
  weight: number;
  cooldownSeasons: number;
  oneTime: boolean;
  condition: (state: GameState) => boolean;
  build: (state: GameState, rng: SeededRNG) => ActiveStoryEvent;
  resolve: (state: GameState, choiceId: string, rng: SeededRNG) => EventResolutionResult;
}

export function inferEventPriority(meta: {
  id: string;
  arcId?: string;
  arcStage?: number;
  category: ActiveStoryEvent['category'];
  priority?: EventPriority;
}): EventPriority {
  if (meta.priority) return meta.priority;
  if (meta.category === 'tutorial') return 'S';
  if (
    meta.arcId === 'arc_oath_temptation' ||
    meta.id === 'arc_mt_3_passing_torch' ||
    meta.id === 'arc_ic_4_standing_ovation'
  ) {
    return 'S';
  }
  if (meta.arcId) return 'A';
  if (
    meta.category === 'national_team' ||
    meta.category === 'manager' ||
    meta.category === 'rival'
  ) {
    return 'A';
  }
  if (meta.category === 'personal' || meta.id.startsWith('dyn_md_') || meta.id.startsWith('dyn_ps_')) {
    return 'C';
  }
  return 'B';
}

export interface StoryArcMeta {
  arcId: string;
  title: string;
  totalStages: number;
  description: string;
}

export const STORY_ARCS_META: StoryArcMeta[] = [
  {
    arcId: 'arc_youth_breakthrough',
    title: '青训破壳',
    totalStages: 4,
    description: '从青年梯队的汗水到一线队首秀夜，证明自己配得上这件球衣。',
  },
  {
    arcId: 'arc_manager_clash',
    title: '战术分歧',
    totalStages: 4,
    description: '与主教练在球场定位上的碰撞，最终走向冰释前嫌还是彻底决裂。',
  },
  {
    arcId: 'arc_contract_standoff',
    title: '续约博弈',
    totalStages: 4,
    description: '薪资、地位与媒体风向交织的谈判暗战，每一步都影响球迷口碑。',
  },
  {
    arcId: 'arc_mentor_torch',
    title: '薪火相传',
    totalStages: 3,
    description: '与队内老将导师在黄昏加练中建立羁绊，继承他的球场绝技与心法。',
  },
  {
    arcId: 'arc_derby_rivalry',
    title: '德比宿怨',
    totalStages: 3,
    description: '同城死敌球员通道的火花，一路燃至舆论战与巅峰对决。',
  },
  {
    arcId: 'arc_injury_comeback',
    title: '重伤涅槃',
    totalStages: 4,
    description: '熬过康复室的漫长低谷，击败心魔并迎回看台山呼海啸的掌声。',
  },
  {
    arcId: 'arc_national_glory',
    title: '为国出征',
    totalStages: 3,
    description: '从深夜征召短信到国歌响起的大赛之夜，书写属于自己的国民记忆。',
  },
  {
    arcId: 'arc_oath_temptation',
    title: '誓言与诱惑',
    totalStages: 3,
    description: '公开表忠赢得忠诚图腾，却面临豪门天价挖角与背誓嘘声的灵魂拷问。',
  },
];

// ============================================================================
// Safe Context Helpers (never return undefined or NaN)
// ============================================================================

function getClubName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.name ?? '俱乐部';
}

function getClubShortName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.shortName ?? getClubName(state);
}

function getStadiumName(state: GameState): string {
  return state.world.clubs[state.player.clubId]?.stadiumName ?? '主场球场';
}

function getClubReputation(state: GameState): number {
  return state.world.clubs[state.player.clubId]?.reputation ?? 60;
}

function getCurrentManager(state: GameState): ManagerEntity | null {
  const clubId = state.player.clubId;
  const list = Object.values(state.world.managers);
  return list.find((m) => m.currentClubId === clubId) ?? null;
}

function getManagerName(state: GameState): string {
  return getCurrentManager(state)?.name ?? '主教练';
}

function getRivalClub(state: GameState): { id: string; name: string } {
  const club = state.world.clubs[state.player.clubId];
  if (club && club.rivals.length > 0) {
    const found = club.rivals
      .map((id) => state.world.clubs[id])
      .find((c): c is NonNullable<typeof c> => Boolean(c));
    if (found) return { id: found.id, name: found.name };
  }
  const anyOther = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId);
  return { id: anyOther?.id ?? 'rival_fc', name: anyOther?.name ?? '同城死敌' };
}

function getSuitorClub(state: GameState): { id: string; name: string } {
  const currentRep = getClubReputation(state);
  const currentClub = state.world.clubs[state.player.clubId];
  const rivalIds = new Set(currentClub?.rivals ?? []);
  const candidate = Object.values(state.world.clubs)
    .filter((c) => c.id !== state.player.clubId && !rivalIds.has(c.id))
    .sort((a, b) => b.reputation - a.reputation)
    .find((c) => c.reputation >= currentRep);
  if (candidate) return { id: candidate.id, name: candidate.name };
  const fallback = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId);
  return { id: fallback?.id ?? 'super_fc', name: fallback?.name ?? '欧洲豪门' };
}

function getMentorNpc(state: GameState): NpcRelationship | null {
  return (
    state.relationships.find(
      (r) => r.type === 'mentor' && r.clubId === state.player.clubId && !r.retiredToManagerId,
    ) ?? null
  );
}

function getMentorName(state: GameState): string {
  return getMentorNpc(state)?.name ?? '队内老队长';
}

function hasTransferredAwayFrom(state: GameState, clubId: string | undefined | null): boolean {
  if (!clubId) return false;
  const regClubId = getRegisteredClubId(state.player);
  return regClubId !== null && regClubId !== clubId;
}

function getUpcomingAwayFixtureAtClub(state: GameState, clubId: string): MatchFixture | null {
  if (!clubId) return null;
  const matches = state.fixtures
    .filter(
      (f) =>
        !f.played &&
        !f.isHome &&
        f.homeClubId === clubId &&
        f.week >= state.week &&
        f.week <= state.week + 2,
    )
    .sort((a, b) => a.week - b.week);
  return matches[0] ?? null;
}

function getFormerClubIds(state: GameState): string[] {
  const regClubId = getRegisteredClubId(state.player);
  if (regClubId === null) return [];
  const ids = new Set<string>();
  for (const id of state.player.formerClubIds ?? []) {
    if (id && id !== regClubId) ids.add(id);
  }
  for (const row of state.seasonHistory ?? []) {
    if (row.clubId && row.clubId !== regClubId) ids.add(row.clubId);
  }
  return [...ids];
}

function getMatchedFormerClubReturn(state: GameState): {
  id: string;
  name: string;
  stadiumName: string;
  fixture: MatchFixture;
} | null {
  const regClubId = getRegisteredClubId(state.player);
  if (regClubId === null) return null;

  const formerIds = getFormerClubIds(state);
  if (formerIds.length === 0) return null;

  for (const id of formerIds) {
    const fixture = getUpcomingAwayFixtureAtClub(state, id);
    if (fixture) {
      const club = state.world.clubs[id];
      const fromHistory = state.seasonHistory.find((h) => h.clubId === id)?.clubName;
      return {
        id,
        name: club?.name ?? fixture.opponentName ?? fromHistory ?? '旧主',
        stadiumName: club?.stadiumName ?? `${club?.name ?? fixture.opponentName ?? '旧主'}主场`,
        fixture,
      };
    }
  }
  return null;
}

function getRivalNpc(state: GameState): NpcRelationship | null {
  return (
    state.relationships.find((r) => r.type === 'rival_league') ??
    state.relationships.find((r) => r.type === 'rival_internal') ??
    null
  );
}

function getRivalNpcName(state: GameState): string {
  return getRivalNpc(state)?.name ?? '宿敌王牌';
}

function getAllyName(state: GameState): string {
  return state.relationships.find((r) => r.type === 'ally')?.name ?? '青训发小';
}

function getInternalRivalName(state: GameState): string {
  return state.relationships.find((r) => r.type === 'rival_internal')?.name ?? '同位置队友';
}

function getAgentName(state: GameState): string {
  return state.player.agent?.name ?? '经纪人';
}

function getPositionLabel(state: GameState): string {
  return POSITION_META[state.player.position]?.name ?? '球员';
}

function getLeaguePosition(state: GameState): number {
  const club = state.world.clubs[state.player.clubId];
  if (!club) return 10;
  const rows = state.world.standings[club.leagueId];
  if (!rows) return 10;
  const idx = rows.findIndex((r) => r.clubId === club.id);
  return idx >= 0 ? idx + 1 : 10;
}

function getArc(state: GameState, arcId: string): StoryArcProgress | undefined {
  return state.storyArcs[arcId];
}

function getArcStage(state: GameState, arcId: string): number {
  return state.storyArcs[arcId]?.stage ?? 0;
}

function isArcCompleted(state: GameState, arcId: string): boolean {
  return state.storyArcs[arcId]?.completed === true;
}

function getStartRatio(state: GameState): number {
  const apps = state.player.currentSeasonStats.appearances;
  if (apps <= 0) return state.player.lockerRoom.promiseTracker.actualStartRatio;
  return state.player.currentSeasonStats.starts / Math.max(1, apps);
}

function getUpcomingDerby(state: GameState): boolean {
  return state.fixtures.some(
    (f) => !f.played && f.week >= state.week && f.week <= state.week + 2 && f.isDerby,
  );
}

function getRecentFormCount(state: GameState): { wins: number; losses: number; scorelessMatches: number } {
  const played = state.fixtures
    .filter((f) => f.played && f.result)
    .sort((a, b) => b.week - a.week)
    .slice(0, 6);
  let wins = 0;
  let losses = 0;
  let scorelessMatches = 0;
  for (const fx of played) {
    if (!fx.result) continue;
    const myGoals = fx.isHome ? fx.result.homeGoals : fx.result.awayGoals;
    const oppGoals = fx.isHome ? fx.result.awayGoals : fx.result.homeGoals;
    if (myGoals > oppGoals) wins++;
    else if (myGoals < oppGoals) losses++;
    if (fx.result.playerStats.goals === 0) scorelessMatches++;
  }
  return { wins, losses, scorelessMatches };
}

function isOutfieldScorer(state: GameState): boolean {
  return ['ST', 'LW', 'RW', 'CAM', 'LM', 'RM'].includes(state.player.position);
}

// ============================================================================
// Safe State Mutation Helpers
// ============================================================================

function deltaMorale(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.morale = clamp(state.player.morale + d, 0, 100);
  log.push(`士气 ${d > 0 ? `+${d}` : d}`);
}

function deltaTrust(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  const mgr = getCurrentManager(state);
  if (!mgr) return;
  mgr.trustInPlayer = clamp(mgr.trustInPlayer + d, 0, 100);
  if (mgr.trustInPlayer >= 85) mgr.relationshipTag = '恩师';
  else if (mgr.trustInPlayer >= 65) mgr.relationshipTag = '信任';
  else if (mgr.trustInPlayer >= 40) mgr.relationshipTag = '中立';
  else if (mgr.trustInPlayer >= 22) mgr.relationshipTag = '怀疑';
  else mgr.relationshipTag = '交恶';
  log.push(`主帅信任 ${d > 0 ? `+${d}` : d}`);
}

function deltaSupport(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.lockerRoom.dressingRoomSupport = clamp(
    state.player.lockerRoom.dressingRoomSupport + d,
    0,
    100,
  );
  log.push(`更衣室支持 ${d > 0 ? `+${d}` : d}`);
}

function deltaFans(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.lockerRoom.fanApproval = clamp(state.player.lockerRoom.fanApproval + d, 0, 100);
  log.push(`球迷好感 ${d > 0 ? `+${d}` : d}`);
}

function deltaMedia(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.lockerRoom.mediaReputation = clamp(
    state.player.lockerRoom.mediaReputation + d,
    0,
    100,
  );
  log.push(`媒体口碑 ${d > 0 ? `+${d}` : d}`);
}

function deltaReputation(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.reputation = clamp(state.player.reputation + d, 0, 100);
  log.push(`声望 ${d > 0 ? `+${d}` : d}`);
}

function deltaCondition(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.medical.condition = clamp(state.player.medical.condition + d, 0, 100);
  log.push(`体能 ${d > 0 ? `+${d}` : d}`);
}

function deltaSharpness(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.medical.sharpness = clamp(state.player.medical.sharpness + d, 0, 100);
  log.push(`竞技状态 ${d > 0 ? `+${d}` : d}`);
}

function deltaFaction(state: GameState, faction: FactionId, d: number, log: string[]): void {
  const f = state.player.lockerRoom.factions[faction];
  if (!f || d === 0) return;
  f.relation = clamp(f.relation + d, 0, 100);
  log.push(`${f.name} ${d > 0 ? `+${d}` : d}`);
}

function deltaMental(
  state: GameState,
  key: keyof MentalAttributes,
  d: number,
  log: string[],
): void {
  if (d === 0) return;
  const labels: Record<keyof MentalAttributes, string> = {
    composure: '冷静',
    workRate: '勤奋',
    determination: '决心',
    ambition: '野心',
    loyalty: '忠诚',
    leadership: '领导力',
    professionalism: '职业素养',
    temperament: '情绪控制',
  };
  state.player.mental[key] = clamp(state.player.mental[key] + d, 1, 99);
  log.push(`${labels[key]} ${d > 0 ? `+${d}` : d}`);
}

function deltaCoreAttr(
  state: GameState,
  key: keyof CoreAttributes,
  d: number,
  log: string[],
): void {
  if (d === 0) return;
  const labels: Record<keyof CoreAttributes, string> = {
    pace: '速度',
    shooting: '射门',
    passing: '传球',
    dribbling: '盘带',
    defending: '防守',
    physical: '身体',
  };
  state.player.attributes[key] = clamp(state.player.attributes[key] + d, 1, 99);
  log.push(`${labels[key]} ${d > 0 ? `+${d}` : d}`);
}

function deltaMoney(state: GameState, amount: number, log: string[]): void {
  if (amount === 0) return;
  state.player.finance.balance = Math.max(0, state.player.finance.balance + amount);
  if (amount > 0) state.player.finance.careerEarningsNet += amount;
  log.push(`存款 ${amount > 0 ? `+${formatMoney(amount)}` : `-${formatMoney(Math.abs(amount))}`}`);
}

function deltaFollowers(state: GameState, amount: number, log: string[]): void {
  if (amount === 0) return;
  state.player.finance.socialFollowers = Math.max(0, state.player.finance.socialFollowers + amount);
  const label = Math.abs(amount) >= 10000 ? `${(amount / 10000).toFixed(1)}万` : `${amount}`;
  log.push(`社媒粉丝 ${amount > 0 ? `+${label}` : label}`);
}

function deltaAgentRel(state: GameState, d: number, log: string[]): void {
  if (d === 0) return;
  state.player.agent.relationship = clamp(state.player.agent.relationship + d, 0, 100);
  log.push(`经纪人默契 ${d > 0 ? `+${d}` : d}`);
}

const LEGACY_TRAIT_ALIAS_MAP: Record<string, string> = {
  big_match_player: 'ice_veins',
  big_game_nerve: 'ice_veins',
  big_game_clutch: 'ice_veins',
  calm_composure: 'ice_veins',
  playmaker_vision: 'killer_pass',
  pressing_engine: 'fierce_pressing',
  relentless_press: 'fierce_pressing',
  aggressive_presser: 'fierce_pressing',
  set_piece_wizard: 'set_piece_delivery',
  dead_ball_master: 'set_piece_delivery',
  dead_ball_specialist: 'set_piece_delivery',
  box_to_box: 'marathon_engine',
  iron_lungs: 'marathon_engine',
  leadership_aura: 'leader_voice',
  speed_burst: 'speed_demon',
  speed_dribbler: 'dribble_wizard',
  curled_finesse: 'curled_shot',
  long_shot_specialist: 'shoot_on_sight',
  poacher: 'clinical_finisher',
  iron_man: 'iron_body',
  cat_reflexes: 'reflex_cat',
  shot_stopper: 'reflex_cat',
  sweeper_keeper: 'sweeper_gamble',
  reckless_tackler: 'card_magnet',
  injury_prone: 'glass_body',
  fragile_knee: 'glass_body',
  fragile_ankle: 'glass_body',
};

function resolveCanonicalTraitId(rawId: string): string | null {
  if (TRAITS_MAP[rawId]) return rawId;
  const mapped = LEGACY_TRAIT_ALIAS_MAP[rawId];
  return mapped && TRAITS_MAP[mapped] ? mapped : null;
}

function addTraitIfMissing(state: GameState, id: string, stage: TraitStage, source: string, log: string[]): void {
  const canonicalId = resolveCanonicalTraitId(id);
  if (!canonicalId) return;
  const def = TRAITS_MAP[canonicalId];
  if (!def) return;

  const existing = state.player.traits.find((t) => t.id === canonicalId);
  if (existing) {
    existing.xp += 35;
    log.push(`特性「${def.name}」熟练度提升`);
    return;
  }

  // Respect mutexGroup: never add a conflicting trait in the same mutual-exclusion group
  if (def.mutexGroup) {
    const conflict = state.player.traits.find((t) => TRAITS_MAP[t.id]?.mutexGroup === def.mutexGroup);
    if (conflict) {
      conflict.xp += 20;
      log.push(`与现有特性互斥，改为强化已有特性熟练度`);
      return;
    }
  }

  state.player.traits.push({
    id: canonicalId,
    stage,
    xp: stage === 1 ? 25 : 110,
    acquiredSeason: state.season,
    source,
  });
  log.push(`解锁新特性「${def.name}」`);
}

function addOrFlipImprint(
  state: GameState,
  imprint: Omit<CareerImprint, 'earnedSeason'>,
  replaceId: CareerImprintId | null,
  log: string[],
): void {
  if (replaceId) {
    const idx = state.player.imprints.findIndex((i) => i.id === replaceId);
    if (idx >= 0) {
      state.player.imprints.splice(idx, 1);
      state.player.imprints.push({
        ...imprint,
        earnedSeason: state.season,
        flippedFrom: replaceId,
      });
      log.push(`印记翻转：「${imprint.name}」`);
      return;
    }
  }
  if (!state.player.imprints.some((i) => i.id === imprint.id)) {
    state.player.imprints.push({
      ...imprint,
      earnedSeason: state.season,
    });
    log.push(`获得印记：「${imprint.name}」`);
  }
}

function calcMentalProb(state: GameState, key: keyof MentalAttributes, base = 0.45): number {
  const val = state.player.mental[key];
  return clamp(base + (val - 55) * 0.006, 0.16, 0.90);
}

function calcOvrProb(state: GameState, threshold: number, base = 0.55): number {
  return clamp(base + (state.player.ovr - threshold) * 0.02, 0.18, 0.90);
}

function calcTrustProb(state: GameState, base = 0.48): number {
  const trust = getCurrentManager(state)?.trustInPlayer ?? 50;
  return clamp(base + (trust - 50) * 0.006, 0.18, 0.88);
}

// Helper for concise dynamic event creation
interface DynamicChoiceDef {
  id: string;
  label: string;
  description: string;
  effectHint: string;
  prob?: (state: GameState) => number;
  apply: (state: GameState, rng: SeededRNG, passed: boolean, log: string[]) => {
    summary: string;
    headline?: string;
    voice?: NewsVoice;
    newsBody?: string;
    tags?: string[];
    isImportant?: boolean;
  };
}

interface DynamicEventDef {
  id: string;
  priority?: EventPriority;
  category: ActiveStoryEvent['category'];
  weight: number;
  cooldownSeasons: number;
  oneTime?: boolean;
  condition?: (state: GameState) => boolean;
  title: string | ((state: GameState) => string);
  body: (state: GameState) => string;
  speakerName?: string | ((state: GameState) => string);
  speakerRole?: string | ((state: GameState) => string);
  choices: DynamicChoiceDef[];
}

function makeDynamicEvent(def: DynamicEventDef): StoryEventTemplate {
  const priority = inferEventPriority({ id: def.id, category: def.category, priority: def.priority });
  return {
    id: def.id,
    priority,
    category: def.category,
    weight: def.weight,
    cooldownSeasons: def.cooldownSeasons,
    oneTime: def.oneTime ?? false,
    condition: (s) => (s.mode === 'tutorial' ? false : def.condition ? def.condition(s) : true),
    build: (s) => {
      const choices: EventChoice[] = def.choices.map((c) => {
        const ch: EventChoice = {
          id: c.id,
          label: c.label,
          description: c.description,
          effectHint: c.effectHint,
        };
        if (c.prob) {
          ch.oddsLabel = probabilityToQualitativeOdds(c.prob(s));
        }
        return ch;
      });
      return {
        id: def.id,
        priority,
        title: typeof def.title === 'function' ? def.title(s) : def.title,
        category: def.category,
        body: def.body(s),
        speakerName:
          typeof def.speakerName === 'function' ? def.speakerName(s) : def.speakerName,
        speakerRole:
          typeof def.speakerRole === 'function' ? def.speakerRole(s) : def.speakerRole,
        choices,
      };
    },
    resolve: (s, choiceId, rng) => {
      const choice = def.choices.find((c) => c.id === choiceId) ?? def.choices[0];
      const passed = choice.prob ? rng.chance(choice.prob(s)) : true;
      const log: string[] = [];
      const out = choice.apply(s, rng, passed, log);
      const result: EventResolutionResult = {
        summary: out.summary,
        succeeded: passed,
        statChanges: log,
      };
      if (out.headline && out.voice) {
        result.news = {
          voice: out.voice,
          headline: out.headline,
          body: out.newsBody ?? out.summary,
          tags: out.tags ?? [def.category],
          isImportant: out.isImportant ?? false,
        };
      }
      return result;
    },
  };
}

// ============================================================================
// SECTION 1: Tutorial Scripted Milestone Events (5 events)
// ============================================================================

const TUTORIAL_EVENTS: StoryEventTemplate[] = [
  {
    id: 'tut_01_welcome_training',
    category: 'tutorial',
    weight: 100,
    cooldownSeasons: 99,
    oneTime: true,
    condition: (s) => s.mode === 'tutorial' && s.tutorialStep === 0 && s.week >= 1,
    build: (s) => ({
      id: 'tut_01_welcome_training',
      title: '【教学 1/5】第一堂体能与负荷课',
      category: 'tutorial',
      speakerName: getManagerName(s),
      speakerRole: `${getClubShortName(s)} 主教练`,
      body: `欢迎来到 ${getClubName(s)} 一线队训练基地。记住：每周的训练方向和强度都会累积身体负荷（ACWR）。当赛程密集叠加魔鬼加练时，肌肉拉伤的风险会陡然上升。今天开季第一课，你打算怎么给教练留印象？`,
      choices: [
        {
          id: 'balanced',
          label: '稳健完成标准合练',
          description: '严格按照体能教练的节奏热身与牵拉，确保体能指标健康。',
          effectHint: '主帅信任小幅提升，体能保持充沛',
        },
        {
          id: 'extra_sprint',
          label: '加练折返冲刺抢眼球',
          description: '在场地灯亮起前多跑两组冲刺，展示求战欲望。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'workRate', 0.62)),
          effectHint: '成功大幅提升信任与决心，失败略有疲惫',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'extra_sprint') {
        const ok = rng.chance(calcMentalProb(s, 'workRate', 0.62));
        if (ok) {
          deltaTrust(s, 7, log);
          deltaMental(s, 'determination', 2, log);
          deltaCondition(s, -5, log);
          return {
            summary: '你的折返跑节奏惊艳了教练组，不过体能教练提醒你留意周中恢复，学会在“拼劲”和“防伤”间找平衡。',
            succeeded: true,
            statChanges: log,
            news: {
              voice: 'official',
              headline: `${s.player.name}季前首训主动加练，获教练组点赞`,
              body: `在 ${getClubName(s)} 的首堂合练结束后，年仅 ${s.player.age} 岁的 ${s.player.name} 主动加练了冲刺折返，展现了积极的职业态度。`,
              tags: ['教学', '训练'],
            },
          };
        }
        deltaCondition(s, -10, log);
        deltaTrust(s, 2, log);
        return {
          summary: '加练时略显吃力，小腿有些发紧。你意识到合理控负荷（ACWR）比盲目硬扛更重要。',
          succeeded: false,
          statChanges: log,
        };
      }
      deltaTrust(s, 4, log);
      deltaCondition(s, 3, log);
      deltaMental(s, 'professionalism', 2, log);
      return {
        summary: '教科书般的职业开局！你的体能数据和训练态度让教练组非常放心。',
        succeeded: true,
        statChanges: log,
      };
    },
  },
  {
    id: 'tut_02_first_squad_chance',
    category: 'tutorial',
    weight: 100,
    cooldownSeasons: 99,
    oneTime: true,
    condition: (s) => s.mode === 'tutorial' && s.tutorialStep === 1 && s.week >= 4,
    build: (s) => ({
      id: 'tut_02_first_squad_chance',
      title: '【教学 2/5】出场时间决定成长主权',
      category: 'tutorial',
      speakerName: getMentorName(s),
      speakerRole: '队内老大哥',
      body: `小子，光在训练场挥汗不够——真正决定你能否兑现天赋的，是在正式比赛里的每一分钟和每次关键瞬间决策。本周末教练可能在比赛后半段让你热身，你做好上场准备了吗？`,
      choices: [
        {
          id: 'study_tape',
          label: '提前研究对手防线录像',
          description: '记下对位球员的转身习惯与弱侧空当。',
          effectHint: '竞技状态与冷静提升，主帅更安心',
        },
        {
          id: 'vocal_ready',
          label: '主动向助教请缨踢关键球',
          description: '展现初生牛犊的胆气，哪怕只踢 15 分钟也想制造威胁。',
          effectHint: '士气与野心提升，赢得更衣室关注',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'study_tape') {
        deltaSharpness(s, 6, log);
        deltaMental(s, 'composure', 2, log);
        deltaTrust(s, 4, log);
        return {
          summary: '你把对手的防守习惯记在笔记本上。在比赛中的关键决策时刻，观察力与冷静往往比蛮力更能改写比分。',
          succeeded: true,
          statChanges: log,
        };
      }
      deltaMorale(s, 8, log);
      deltaMental(s, 'ambition', 2, log);
      deltaSupport(s, 3, log);
      return {
        summary: '助教笑着拍拍你的肩：“保持这股劲头，机会很快会敲门。”',
        succeeded: true,
        statChanges: log,
      };
    },
  },
  {
    id: 'tut_03_media_voice',
    category: 'tutorial',
    weight: 100,
    cooldownSeasons: 99,
    oneTime: true,
    condition: (s) => s.mode === 'tutorial' && s.tutorialStep === 2 && s.week >= 8,
    build: () => ({
      id: 'tut_03_media_voice',
      title: '【教学 3/5】混合采访区的第一支麦克风',
      category: 'tutorial',
      speakerName: '当地记者',
      speakerRole: '混采区跟队记者',
      body: `赛后通道里几台摄像机突然对准了你。你要记住：足坛舆论有多副面孔——《战术板周刊》看数据，《太阳八卦报》盯争议，《死忠看台论坛》只看态度。面对“本赛季目标是什么”的提问，你打算怎么答？`,
      choices: [
        {
          id: 'humble',
          label: '谦逊表态：“先为球队拼下每一分钟”',
          description: '稳重得体的标准官话，赢得教练与死忠球迷好感。',
          effectHint: '主帅信任与球迷好感提升',
        },
        {
          id: 'bold',
          label: '豪言立志：“我要成为球队主力核心”',
          description: '话题度拉满，吸引关注但也可能招来老将白眼。',
          effectHint: '社媒粉丝与声望提升，略损更衣室支持',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'bold') {
        deltaFollowers(s, 18000, log);
        deltaReputation(s, 3, log);
        deltaSupport(s, -2, log);
        deltaMedia(s, 4, log);
        return {
          summary: '你的豪言瞬间登上体育新闻头条，但也提醒了自己：说出去的话，最终要靠球场评分来兑现。',
          succeeded: true,
          statChanges: log,
          news: {
            voice: 'tabloid',
            headline: `新星 ${s.player.name} 放话剑指主力！更衣室前辈会怎么看？`,
            body: `初出茅庐的 ${s.player.name} 在混采区毫不掩饰野心，这番话已经在死忠论坛引发两派激烈争论。`,
            tags: ['教学', '舆论'],
          },
        };
      }
      deltaTrust(s, 5, log);
      deltaFans(s, 6, log);
      deltaMedia(s, 5, log);
      return {
        summary: '沉稳的回应赢得全场赞许，你在《足坛通讯社》和看台球迷眼里留下了踏实的好印象。',
        succeeded: true,
        statChanges: log,
      };
    },
  },
  {
    id: 'tut_04_agent_contract',
    category: 'tutorial',
    weight: 100,
    cooldownSeasons: 99,
    oneTime: true,
    condition: (s) => s.mode === 'tutorial' && s.tutorialStep === 3 && s.week >= 14,
    build: (s) => ({
      id: 'tut_04_agent_contract',
      title: '【教学 4/5】经纪人与合同桌的门道',
      category: 'tutorial',
      speakerName: getAgentName(s),
      speakerRole: '你的经纪人',
      body: `聊句掏心窝的话：踢球不仅看进球，还要看合同。周薪要看税后，解约金决定你有没有跳槽自由，而“承诺地位”更是你的护身符——一旦俱乐部违背承诺长期让你枯坐板凳，你就能正当要求离队。现在你更看重什么？`,
      choices: [
        {
          id: 'playing_time',
          label: '“出场机会永远排第一”',
          description: '先打磨实力、稳步升档，不急着为钱去当看客。',
          effectHint: '职业素养与忠诚提升，经纪人默契小增',
        },
        {
          id: 'big_stage',
          label: '“盯紧豪门动向和解约金条款”',
          description: '保持野心，让经纪人为你的未来铺好跳板。',
          effectHint: '野心与经纪人默契大幅提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'big_stage') {
        deltaMental(s, 'ambition', 3, log);
        deltaAgentRel(s, 8, log);
        return {
          summary: `${getAgentName(s)} 会心一笑：“有格局！等你攒够评分数据，我们去谈判桌上把话语权抢回来。”`,
          succeeded: true,
          statChanges: log,
        };
      }
      deltaMental(s, 'professionalism', 2, log);
      deltaMental(s, 'loyalty', 2, log);
      deltaAgentRel(s, 5, log);
      return {
        summary: '稳扎稳打是年轻球员最好的投资。记得随时在“合同与转会”页关注承诺出场率与生活开销棘轮。',
        succeeded: true,
        statChanges: log,
      };
    },
  },
  {
    id: 'tut_05_locker_politics',
    category: 'tutorial',
    weight: 100,
    cooldownSeasons: 99,
    oneTime: true,
    condition: (s) => s.mode === 'tutorial' && s.tutorialStep === 4 && s.week >= 22,
    build: (s) => ({
      id: 'tut_05_locker_politics',
      title: '【教学 5/5】更衣室派系与生涯印记',
      category: 'tutorial',
      speakerName: getMentorName(s),
      speakerRole: '更衣室领袖',
      body: `你已经渐渐摸清职业足坛的规则了。最后一课关于人：更衣室里有青训本土派、外援派和元老派；而你在关键节点的表态与抉择，会沉淀为难以抹去的“生涯印记”——比如对球迷的誓言可能成就忠诚图腾，背叛则换来漫天嘘声。准备开启真正属于你的传奇了吗？`,
      choices: [
        {
          id: 'unite_all',
          label: '向所有队友致意，立誓拼到终场',
          description: '在更衣室各派系之间广结善缘，稳固口碑。',
          effectHint: '三大派系关系与更衣室支持全面提升',
        },
        {
          id: 'lone_wolf',
          label: '只用脚下实力说话，靠表现征服众人',
          description: '减少场外社交，把精力集中于突破自己。',
          effectHint: '决心、冷静与竞技状态显著提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'lone_wolf') {
        deltaMental(s, 'determination', 3, log);
        deltaMental(s, 'composure', 2, log);
        deltaSharpness(s, 6, log);
        return {
          summary: '教学里程碑全部完成！从这一刻起，整座足坛的剧情弧与风云事件将向你全面敞开。',
          succeeded: true,
          statChanges: log,
        };
      }
      deltaFaction(s, 'academy', 5, log);
      deltaFaction(s, 'foreign', 5, log);
      deltaFaction(s, 'veterans', 5, log);
      deltaSupport(s, 6, log);
      return {
        summary: '教学里程碑全部完成！你赢得了一线队上下的尊重，属于你的真实职业生涯正式启航。',
        succeeded: true,
        statChanges: log,
        news: {
          voice: 'ultras',
          headline: `看台热帖：那个叫 ${s.player.name} 的小伙子，真的懂什么是更衣室！`,
          body: `不少老球迷在论坛留言称，${s.player.name} 身上有种难得的成熟感，“希望他能在这座球场待得久一点”。`,
          tags: ['教学', '更衣室'],
        },
      };
    },
  },
];

// ============================================================================
// SECTION 2: 8 Multi-Stage Story Arcs (28 Events)
// ============================================================================

const STORY_ARC_EVENTS: StoryEventTemplate[] = [
  // ---- ARC 1: arc_youth_breakthrough (4 stages) ----
  {
    id: 'arc_yb_1_reserve_shine',
    arcId: 'arc_youth_breakthrough',
    arcStage: 1,
    category: 'manager',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      s.player.age <= 20 &&
      getArcStage(s, 'arc_youth_breakthrough') === 0 &&
      !isArcCompleted(s, 'arc_youth_breakthrough'),
    build: (s) => ({
      id: 'arc_yb_1_reserve_shine',
      arcId: 'arc_youth_breakthrough',
      arcStage: 1,
      title: '铁丝网外的注视',
      category: 'manager',
      speakerName: getManagerName(s),
      speakerRole: `${getClubShortName(s)} 主教练`,
      body: `黄昏的预备队教学赛刚刚结束，场边铁丝网后却站着一道熟悉的身影——一线队主教练 ${getManagerName(s)} 抱着手臂看完了最后三十分钟。你的脚踝还沾着草屑，助教小跑过来低声说：“主帅想和你聊两句。”`,
      choices: [
        {
          id: 'bold_pitch',
          label: '直视主帅：“我准备好了，给我一线队合练机会”',
          description: '用眼神传递饥渴感，搏一个破格提拔的机会。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'determination', 0.56)),
          effectHint: '成功大幅赢得赏识并加速晋升，失败略显冒进',
        },
        {
          id: 'humble_ask',
          label: '虚心请教自己刚才跑位的不足',
          description: '展现战术理解力与受教态度，稳步进入视野。',
          effectHint: '主帅信任与职业素养稳定提升',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'bold_pitch') {
        const ok = rng.chance(calcMentalProb(s, 'determination', 0.56));
        if (ok) {
          deltaTrust(s, 9, log);
          deltaMorale(s, 8, log);
          deltaMental(s, 'determination', 2, log);
          return {
            summary: `${getManagerName(s)} 挑了挑眉，嘴角浮现一丝笑意：“够狂，下周二上午九点，去一线队报到。”`,
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 1, flags: { approach: 'bold' } },
          };
        }
        deltaTrust(s, 2, log);
        deltaMorale(s, -3, log);
        return {
          summary: '主帅淡淡摆手：“勇气不错，但一线队需要的不只是喊口号。”不过你确实已经上了他的观察名单。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 1, flags: { approach: 'bold_fail' } },
        };
      }
      deltaTrust(s, 6, log);
      deltaMental(s, 'professionalism', 2, log);
      deltaFaction(s, 'academy', 4, log);
      return {
        summary: `你问到了肋部接应的细节，${getManagerName(s)} 难得停下来给你画了三分钟跑位路线，满意地点头离去。`,
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 1, flags: { approach: 'humble' } },
      };
    },
  },
  {
    id: 'arc_yb_2_first_team_trial',
    arcId: 'arc_youth_breakthrough',
    arcStage: 2,
    category: 'locker_room',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_youth_breakthrough') === 1 && !isArcCompleted(s, 'arc_youth_breakthrough'),
    build: (s) => ({
      id: 'arc_yb_2_first_team_trial',
      arcId: 'arc_youth_breakthrough',
      arcStage: 2,
      title: '一线队抢圈里的下马威',
      category: 'locker_room',
      speakerName: getInternalRivalName(s),
      speakerRole: '一线队主力',
      body: `第一天跟一线队合练，对抗赛刚开两分钟，${getInternalRivalName(s)} 就带着一股火药味凶狠铲球擦过你的脚背，嘴里嘟囔着“小孩别挡道”。周围几名老将抱臂看着，显然在试探你这位青训菜鸟的成色。`,
      choices: [
        {
          id: 'skill_reply',
          label: '不嘴炮，下一回合用脚下技术过掉他',
          description: '用纯足球的方式赢得更衣室最干脆的尊重。',
          oddsLabel: probabilityToQualitativeOdds(calcOvrProb(s, 64, 0.50)),
          effectHint: '成功轰动训练场大幅加支持，失败可能遭冷眼',
        },
        {
          id: 'stand_ground',
          label: '立刻起身顶牛，寸步不让',
          description: '告诉所有人你绝不是软柿子，但可能引发主帅不满。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'temperament', 0.45)),
          effectHint: '成功展现血性，失败吃训斥降信任',
        },
        {
          id: 'keep_cool',
          label: '拍拍草屑一笑置之，继续跑空当',
          description: '展现远超年龄的克制，把力气留给战术分组对抗。',
          effectHint: '冷静与老将关系稳步提升',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'skill_reply') {
        const ok = rng.chance(calcOvrProb(s, 64, 0.50));
        if (ok) {
          deltaSupport(s, 9, log);
          deltaTrust(s, 7, log);
          deltaMorale(s, 8, log);
          deltaFaction(s, 'academy', 6, log);
          return {
            summary: '下一个回合你用一记轻巧的油炸丸子从他身侧掠过，顺势送出穿透直塞！场边几名外援忍不住吹起口哨。',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 2 },
            news: {
              voice: 'tabloid',
              headline: `训练场惊现名场面！小将 ${s.player.name} 戏耍主力引爆围观`,
              body: `据基地内部消息，刚升上一线队合练的 ${s.player.name} 在对抗赛中用连续突破赢得了队内前辈的掌声。`,
              tags: ['青训', '更衣室'],
            },
          };
        }
        deltaSupport(s, -2, log);
        deltaMorale(s, -4, log);
        return {
          summary: '你试图炫技却被经验丰富的老主力提前卡位断球，训练场一阵低笑——一线队的节奏比你想象中更快。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 2 },
        };
      }
      if (choiceId === 'stand_ground') {
        const ok = rng.chance(calcMentalProb(s, 'temperament', 0.45));
        if (ok) {
          deltaSupport(s, 6, log);
          deltaMental(s, 'leadership', 2, log);
          return {
            summary: '你眼神狠狠盯回去没有退半步，对方反倒笑了：“有点种，别让我看扁你。”',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 2 },
          };
        }
        deltaTrust(s, -5, log);
        deltaFaction(s, 'veterans', -4, log);
        return {
          summary: '两人险些推搡起来，哨声刺耳地响起，主帅黑着脸把你们俩都叫出了对抗组。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 2 },
        };
      }
      deltaMental(s, 'composure', 2, log);
      deltaFaction(s, 'veterans', 5, log);
      deltaTrust(s, 4, log);
      return {
        summary: '你没有掉进情绪陷阱，反而用两次无球回防赢得了教练组的连连称赞。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 2 },
      };
    },
  },
  {
    id: 'arc_yb_3_debut_eve',
    arcId: 'arc_youth_breakthrough',
    arcStage: 3,
    category: 'personal',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_youth_breakthrough') === 2 && !isArcCompleted(s, 'arc_youth_breakthrough'),
    build: (s) => ({
      id: 'arc_yb_3_debut_eve',
      arcId: 'arc_youth_breakthrough',
      arcStage: 3,
      title: '首秀名单公布前夜',
      category: 'personal',
      speakerName: s.player.name,
      speakerRole: '基地宿舍窗前',
      body: `更衣室白板上贴出了本轮比赛的大名单，你的名字赫然在列。夜深人静，手机屏幕不断弹出家人的祝福短信，明天踏上 ${getStadiumName(s)} 的草皮，几万双眼睛将第一次真正记住你。你今晚怎么度过？`,
      choices: [
        {
          id: 'sleep_early',
          label: '关掉手机早早入睡，保持最佳身体指标',
          description: '职业球员的自律从关键夜的第一觉开始。',
          effectHint: '体能与竞技状态提升，心理更稳',
        },
        {
          id: 'family_call',
          label: '给父母打一通长电话，分享多年来的酸甜',
          description: '让爱意卸掉紧绷的包袱，带着初心踏上球场。',
          effectHint: '士气与决心大幅提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'family_call') {
        deltaMorale(s, 10, log);
        deltaMental(s, 'determination', 2, log);
        deltaMental(s, 'loyalty', 2, log);
        return {
          summary: '电话那头沉默了三秒，接着传来父亲强忍哽咽的叮嘱：“放开踢，全家都在看台上。”你忽然觉得脚下无比轻盈。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 3 },
        };
      }
      deltaCondition(s, 6, log);
      deltaSharpness(s, 6, log);
      deltaMental(s, 'professionalism', 2, log);
      return {
        summary: '你把球衣平整地叠在椅背上，十点半准时关灯。第二天清晨醒来，整个人状态拉满。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 3 },
      };
    },
  },
  {
    id: 'arc_yb_4_breakthrough_seal',
    arcId: 'arc_youth_breakthrough',
    arcStage: 4,
    category: 'media',
    weight: 95,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_youth_breakthrough') === 3 &&
      !isArcCompleted(s, 'arc_youth_breakthrough') &&
      s.player.currentSeasonStats.appearances >= 3,
    build: (s) => ({
      id: 'arc_yb_4_breakthrough_seal',
      arcId: 'arc_youth_breakthrough',
      arcStage: 4,
      title: '破壳之夜：属于自己的看台歌声',
      category: 'media',
      speakerName: getManagerName(s),
      speakerRole: `${getClubShortName(s)} 新闻发布会`,
      body: `赛后新闻发布厅里闪光灯连成一片。从梯队小透明到被球迷编成助威歌的名字，你只用了一个赛季。${getManagerName(s)} 在话筒前将你拉到身边，俱乐部官方准备为你推出“青训之子”专题纪录短片。`,
      choices: [
        {
          id: 'academy_son',
          label: '致敬青训营与所有教练，扛起传承旗帜',
          description: '在球迷心中刻下深深的归属感印记。',
          effectHint: '获得「青训之子」印记，球迷好感与忠诚飙升',
        },
        {
          id: 'sky_limit',
          label: '感谢球队，并宣告这仅仅是梦的起点',
          description: '立下更高的个人雄心，赢得媒体热烈追捧。',
          effectHint: '声望与社媒粉丝大幅增长，野心提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'academy_son') {
        addOrFlipImprint(
          s,
          {
            id: 'academy_son',
            name: '青训之子',
            description: `从 ${getClubName(s)} 梯队一路破壳而出，深受本土球迷宠爱的自家孩子。`,
            polarity: 'positive',
            clubId: s.player.clubId,
            clubName: getClubName(s),
          },
          null,
          log,
        );
        deltaFans(s, 12, log);
        deltaMental(s, 'loyalty', 4, log);
        deltaFaction(s, 'academy', 10, log);
        return {
          summary: '青训破壳剧情弧圆满收官！看台上的横幅从此多了一行只属于你的名字。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 4, completed: true },
          news: {
            voice: 'ultras',
            headline: `我们自己的孩子！${s.player.name} 获封 ${getClubShortName(s)}「青训之子」`,
            body: `发布会上 ${s.player.name} 一一念出了启蒙教练的名字。论坛置顶帖瞬间破万：“别问值多少钱，他流的是我们球衣的颜色！”`,
            tags: ['青训', '印记'],
            isImportant: true,
          },
        };
      }
      deltaReputation(s, 6, log);
      deltaFollowers(s, 45000, log);
      deltaMental(s, 'ambition', 4, log);
      deltaMedia(s, 8, log);
      return {
        summary: '青训破壳剧情弧圆满收官！整个联赛都开始记住这个锐不可当的名字。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_youth_breakthrough', nextStage: 4, completed: true },
        news: {
          voice: 'tactical',
          headline: `从梯队到焦点：${s.player.name} 用一季完成跨越式破壳`,
          body: `数据不会说谎——这位年轻的 ${getPositionLabel(s)} 已经完成了从适应节奏到主宰局部空间的蜕变，他的天花板值得全欧球探持续关注。`,
          tags: ['青训', '战术'],
          isImportant: true,
        },
      };
    },
  },

  // ---- ARC 2: arc_manager_clash (4 stages) ----
  {
    id: 'arc_mc_1_role_friction',
    arcId: 'arc_manager_clash',
    arcStage: 1,
    category: 'manager',
    weight: 70,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) => {
      const mgr = getCurrentManager(s);
      return (
        s.mode !== 'tutorial' &&
        getArcStage(s, 'arc_manager_clash') === 0 &&
        !isArcCompleted(s, 'arc_manager_clash') &&
        s.player.currentSeasonStats.appearances >= 4 &&
        Boolean(mgr && mgr.trustInPlayer <= 58)
      );
    },
    build: (s) => ({
      id: 'arc_mc_1_role_friction',
      arcId: 'arc_manager_clash',
      arcStage: 1,
      title: '战术板前的第一次火花',
      category: 'manager',
      speakerName: getManagerName(s),
      speakerRole: `${getClubShortName(s)} 主教练`,
      body: `录像复盘会上，${getManagerName(s)} 突然按下暂停键，红笔重重圈住你的位置：“你太粘球、回防也慢半拍！在我的体系里，个人灵感必须让位给整体压迫。”全屋鸦雀无声，队友们都偷偷瞄着你。`,
      choices: [
        {
          id: 'defend_style',
          label: '当场提出反驳：“把我绑死在边线，浪费了进攻威力”',
          description: '直抒胸臆捍卫自己的踢法，但会激化与主帅的矛盾。',
          effectHint: '开启强势对抗线，野心提升但主帅信任骤降',
        },
        {
          id: 'swallow_pride',
          label: '点头服从，私下再寻找沟通窗口',
          description: '先保住队内和谐与出场顺位，忍一时风平浪静。',
          effectHint: '主帅信任微升，士气小幅受压',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'defend_style') {
        deltaTrust(s, -10, log);
        deltaMental(s, 'ambition', 3, log);
        deltaSupport(s, 3, log);
        return {
          summary: `${getManagerName(s)} 砰地合上战术板：“散会！”会议室空气瞬间降至冰点，你们之间的暗战正式打响。`,
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_manager_clash', nextStage: 1, flags: { stance: 'rebel' } },
        };
      }
      deltaTrust(s, 4, log);
      deltaMorale(s, -4, log);
      deltaMental(s, 'temperament', 2, log);
      return {
        summary: '你咽下了到嘴边的辩解。但你知道，这套战术限制与你骨子里的踢球本能正在越走越远。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_manager_clash', nextStage: 1, flags: { stance: 'patient' } },
      };
    },
  },
  {
    id: 'arc_mc_2_bench_message',
    arcId: 'arc_manager_clash',
    arcStage: 2,
    category: 'media',
    weight: 85,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_manager_clash') === 1 && !isArcCompleted(s, 'arc_manager_clash'),
    build: (s) => ({
      id: 'arc_mc_2_bench_message',
      arcId: 'arc_manager_clash',
      arcStage: 2,
      title: '冷板凳后的话筒陷阱',
      category: 'media',
      speakerName: '跟队名记',
      speakerRole: '赛后混合区',
      body: `连续两场你都被安排在替补席末尾。离场时，嗅觉灵敏的记者一把拦住你：“外界都在传你和 ${getManagerName(s)} 的战术理念彻底决裂了，你觉得自己配得上首发吗？”`,
      choices: [
        {
          id: 'cryptic_post',
          label: '冷笑回应：“有些问题该去问排阵的人”',
          description: '借舆论向教练施压，爽快一时却可能彻底激怒对方。',
          effectHint: '社媒话题度暴涨，主帅信任大跌，更衣室分化',
        },
        {
          id: 'pro_reply',
          label: '滴水不漏：“尊重教练安排，我会在训练里证明自己”',
          description: '把球踢回给职业态度，不给小报留把柄。',
          effectHint: '媒体口碑与主帅信任回暖',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'cryptic_post') {
        deltaTrust(s, -12, log);
        deltaFollowers(s, 32000, log);
        deltaMedia(s, -5, log);
        deltaSupport(s, -3, log);
        return {
          summary: '这句话半小时内冲上热搜。第二天一早，你的储物柜上多了一张去主帅办公室的约谈条。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_manager_clash', nextStage: 2, flags: { mediaWar: true } },
          news: {
            voice: 'tabloid',
            headline: `将帅失和实锤？${s.player.name} 公开发声暗讽 ${getManagerName(s)}！`,
            body: `冷板凳上的 ${s.player.name} 终于忍不住了，这番锋利表态无疑把俱乐部推上了舆论火药桶。`,
            tags: ['将帅', '冲突'],
            isImportant: true,
          },
        };
      }
      deltaTrust(s, 6, log);
      deltaMedia(s, 6, log);
      deltaMental(s, 'professionalism', 2, log);
      return {
        summary: '记者没捞到猛料只能悻悻收麦，倒是几位老将在大巴上默默向你竖起了大拇指。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_manager_clash', nextStage: 2, flags: { mediaWar: false } },
      };
    },
  },
  {
    id: 'arc_mc_3_private_office',
    arcId: 'arc_manager_clash',
    arcStage: 3,
    category: 'manager',
    weight: 90,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_manager_clash') === 2 && !isArcCompleted(s, 'arc_manager_clash'),
    build: (s) => ({
      id: 'arc_mc_3_private_office',
      arcId: 'arc_manager_clash',
      arcStage: 3,
      title: '办公室里的闭门摊牌',
      category: 'manager',
      speakerName: getManagerName(s),
      speakerRole: '战术办公室',
      body: `百叶窗紧闭，桌上摊着你本赛季的热点图与跑动报告。${getManagerName(s)} 倒了两杯黑咖啡，语气比之前平缓了许多：“说说你的真实想法吧。是愿意为我的体系磨掉一点棱角，还是觉得这里已经装不下你了？”`,
      choices: [
        {
          id: 'tactical_compromise',
          label: '摊开战术板，提出折中方案',
          description: '承诺增加回防跑动，换取前场特定区域的自由度。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'leadership', 0.54)),
          effectHint: '成功大幅修复信任并解锁战术适配，失败继续冷战',
        },
        {
          id: 'hard_line',
          label: '强硬表态：“强行改造成工具人，赢不了硬仗”',
          description: '把底线摆上桌面，准备迎接最后的命运对决。',
          effectHint: '决心提升，但将帅关系逼近决裂边缘',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'tactical_compromise') {
        const ok = rng.chance(calcMentalProb(s, 'leadership', 0.54));
        if (ok) {
          deltaTrust(s, 14, log);
          deltaMorale(s, 8, log);
          deltaMental(s, 'composure', 2, log);
          return {
            summary: `你拿起笔在肋部画了个箭头，${getManagerName(s)} 盯着看了十秒，忽然笑出声：“没想到你小子还真研究过我的体系。行，下场让你试试！”`,
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_manager_clash', nextStage: 3, flags: { reconciled: true } },
          };
        }
        deltaTrust(s, -3, log);
        deltaMorale(s, -4, log);
        return {
          summary: '你的设想很有想法，但主帅显然不愿轻易修改成型的攻防平衡。这场对话无果而终。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_manager_clash', nextStage: 3, flags: { reconciled: false } },
        };
      }
      deltaTrust(s, -8, log);
      deltaMental(s, 'determination', 3, log);
      return {
        summary: '咖啡彻底凉了。你推门离开时清楚地感觉到，这段师徒关系已经来到十字路口。',
        succeeded: false,
        statChanges: log,
        arcUpdates: { arcId: 'arc_manager_clash', nextStage: 3, flags: { reconciled: false } },
      };
    },
  },
  {
    id: 'arc_mc_4_reckoning',
    arcId: 'arc_manager_clash',
    arcStage: 4,
    category: 'manager',
    weight: 95,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_manager_clash') === 3 && !isArcCompleted(s, 'arc_manager_clash'),
    build: (s) => {
      const reconciled = getArc(s, 'arc_manager_clash')?.flags?.reconciled === true;
      return {
        id: 'arc_mc_4_reckoning',
        arcId: 'arc_manager_clash',
        arcStage: 4,
        title: reconciled ? '冰释前嫌：黄金搭档的重生' : '终极决裂：没有退路的宣言',
        category: 'manager',
        speakerName: getManagerName(s),
        speakerRole: '赛季关键战前',
        body: reconciled
          ? `自从那次闭门深谈后，你们在训练场上频繁碰头微调细节。这场关键硬仗前，${getManagerName(s)} 把你叫到阵型图最核心的位置，郑重拍了拍你的后背：“今天，全队围绕你来打。”`
          : `你与 ${getManagerName(s)} 的裂痕已经无法掩盖。俱乐部高层暗示只给你最后一次表态机会——要么低头认错换回首发，要么彻底摊牌让经纪人寻找下家。`,
        choices: reconciled
          ? [
              {
                id: 'embrace_mentor',
                label: '全力回应信任，与主帅共进退',
                description: '彻底修复关系并升华战术默契。',
                effectHint: '主帅信任、士气与竞技状态飙升',
              },
            ]
          : [
              {
                id: 'make_peace',
                label: '为了球队荣誉，主动递出橄榄枝',
                description: '放下身段以大局为重，挽回部分信任。',
                effectHint: '主帅信任与更衣室支持回升',
              },
              {
                id: 'total_break',
                label: '彻底决裂，让经纪人运作离队',
                description: '背水一战捍卫自我，但也可能背上刺头名声。',
                effectHint: '获得「刺头天才」印记，野心飙升但信任清冷',
              },
            ],
      };
    },
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'total_break') {
        deltaTrust(s, -15, log);
        deltaMental(s, 'ambition', 4, log);
        deltaFollowers(s, 38000, log);
        addOrFlipImprint(
          s,
          {
            id: 'enfant_terrible',
            name: '刺头天才',
            description: '绝不为庸才体系低头的倔强灵魂，天才与争议并存。',
            polarity: 'mixed',
            clubId: s.player.clubId,
            clubName: getClubName(s),
          },
          null,
          log,
        );
        return {
          summary: '战术分歧剧情弧走向彻底决裂。整个足坛都知道你不好惹，但下家豪门也看中了你的锋芒。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_manager_clash', nextStage: 4, completed: true },
          news: {
            voice: 'tabloid',
            headline: `彻底决裂！${s.player.name} 与 ${getManagerName(s)} 宣布再无妥协可能`,
            body: `这场持续数周的将帅风暴终于撕破脸皮，冬季转会窗或将成为双方解脱的唯一出口。`,
            tags: ['将帅', '印记'],
            isImportant: true,
          },
        };
      }
      deltaTrust(s, choiceId === 'embrace_mentor' ? 16 : 9, log);
      deltaMorale(s, 10, log);
      deltaSharpness(s, 6, log);
      return {
        summary: '风波化作默契。经历了理念碰撞后的你与主帅，反而比从前更加懂得彼此的底线与野心。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_manager_clash', nextStage: 4, completed: true },
        news: {
          voice: 'tactical',
          headline: `破冰之后见真章：${getManagerName(s)} 如何重新激活 ${s.player.name}`,
          body: `将帅从对立走向共生，近期战术板明显为 ${s.player.name} 释放了更多半空间接球自由度。`,
          tags: ['战术', '将帅'],
          isImportant: true,
        },
      };
    },
  },

  // ---- ARC 3: arc_contract_standoff (4 stages) ----
  {
    id: 'arc_cs_1_opening_lowball',
    arcId: 'arc_contract_standoff',
    arcStage: 1,
    category: 'agent',
    weight: 78,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      s.player.contract.endSeason - s.season <= 1 &&
      getArcStage(s, 'arc_contract_standoff') === 0 &&
      !isArcCompleted(s, 'arc_contract_standoff'),
    build: (s) => ({
      id: 'arc_cs_1_opening_lowball',
      arcId: 'arc_contract_standoff',
      arcStage: 1,
      title: '续约桌上的试探性冷遇',
      category: 'agent',
      speakerName: getAgentName(s),
      speakerRole: '经纪人来电',
      body: `你的合同已经进入关键年。刚从 ${getClubName(s)} 办公室出来的 ${getAgentName(s)} 语气不太妙：“体育总监递来的首份续约草案比你市场估值低了一截，理由是‘俱乐部财政紧绷’。我们要不要强硬一点？”`,
      choices: [
        {
          id: 'stay_calm',
          label: '先礼后兵，让经纪人带回数据反驳',
          description: '用进球、评分与出勤率讲道理，不破坏球迷关系。',
          effectHint: '媒体口碑与职业素养提升',
        },
        {
          id: 'freeze_talks',
          label: '暂停续约谈判，静观市场风向',
          description: '释放“不加薪就走人”的信号，试探董事会底线。',
          effectHint: '野心与经纪人默契提升，略损俱乐部忠诚观感',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'freeze_talks') {
        deltaMental(s, 'ambition', 3, log);
        deltaAgentRel(s, 7, log);
        deltaFans(s, -3, log);
        return {
          summary: '你叫停了第一轮对话，消息很快在俱乐部高层传开——一场没有硝烟的续约博弈拉开了序幕。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 1, flags: { tactic: 'hard' } },
        };
      }
      deltaMental(s, 'professionalism', 2, log);
      deltaMedia(s, 4, log);
      deltaAgentRel(s, 4, log);
      return {
        summary: '你要求经纪人整理本赛季的完整高阶数据。谈钱之前，先把尊重谈明白。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 1, flags: { tactic: 'data' } },
      };
    },
  },
  {
    id: 'arc_cs_2_agent_leak',
    arcId: 'arc_contract_standoff',
    arcStage: 2,
    category: 'agent',
    weight: 85,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_contract_standoff') === 1 && !isArcCompleted(s, 'arc_contract_standoff'),
    build: (s) => ({
      id: 'arc_cs_2_agent_leak',
      arcId: 'arc_contract_standoff',
      arcStage: 2,
      title: '放风给大嘴巴记者？',
      category: 'agent',
      speakerName: getAgentName(s),
      speakerRole: '深夜加密消息',
      body: `${getAgentName(s)} 发来一条提议：“${getSuitorClub(s).name} 的球探上周刚来看过球。只要我给相熟的转会专家漏点风，头条一挂出来，体育总监今晚就得睡不着觉。干不干？”`,
      choices: [
        {
          id: 'approve_leak',
          label: '默许放风，抬高筹码',
          description: '职业足坛的经典手段，能施压董事会但也可能惹怒球迷。',
          oddsLabel: probabilityToQualitativeOdds(clamp(0.4 + s.player.agent.negotiation * 0.005, 0.3, 0.9)),
          effectHint: '成功大赚谈判筹码与粉丝，失败遭球迷骂财迷',
        },
        {
          id: 'refuse_leak',
          label: '严词拒绝：“别拿我的名字去炒作”',
          description: '守住底线，不把续约变成肥皂剧。',
          effectHint: '球迷好感与忠诚提升，经纪人略感可惜',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'approve_leak') {
        const ok = rng.chance(clamp(0.4 + s.player.agent.negotiation * 0.005, 0.3, 0.9));
        if (ok) {
          deltaReputation(s, 4, log);
          deltaFollowers(s, 26000, log);
          deltaFans(s, -4, log);
          return {
            summary: `果然，第二天早报头版赫然写着「${getSuitorClub(s).name} 密切关注 ${s.player.name}」。董事会紧急约见了你的团队！`,
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 2, flags: { leaked: true } },
            news: {
              voice: 'tabloid',
              headline: `重磅流言！${getSuitorClub(s).name} 盯上 ${s.player.name}，续约悬念陡升`,
              body: `知情人士透露，豪门球探已经多次现身看台记录 ${s.player.name} 的表现，而球员方面至今尚未在续约协议上签字。`,
              tags: ['转会', '续约'],
              isImportant: true,
            },
          };
        }
        deltaFans(s, -9, log);
        deltaMedia(s, -6, log);
        return {
          summary: '风声放得太拙劣，球迷一眼看穿是经纪人抬价，主场看台零星响起了刺耳的嘘声。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 2, flags: { leaked: true } },
        };
      }
      deltaFans(s, 8, log);
      deltaMental(s, 'loyalty', 3, log);
      deltaAgentRel(s, -3, log);
      return {
        summary: '你按下了经纪人的炒作计划。“球迷配得上坦诚，而不是每天看八卦新闻猜我去哪儿。”',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 2, flags: { leaked: false } },
      };
    },
  },
  {
    id: 'arc_cs_3_board_ultimatum',
    arcId: 'arc_contract_standoff',
    arcStage: 3,
    category: 'agent',
    weight: 90,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_contract_standoff') === 2 && !isArcCompleted(s, 'arc_contract_standoff'),
    build: (s) => ({
      id: 'arc_cs_3_board_ultimatum',
      arcId: 'arc_contract_standoff',
      arcStage: 3,
      title: '体育总监的最后通牒',
      category: 'agent',
      speakerName: '体育总监',
      speakerRole: `${getClubShortName(s)} 董事会`,
      body: `续约拉锯进入白热化。董事会发来最后通牒：这是俱乐部薪资结构能承受的顶薪上限，且只给你 7 天考虑时间。要么签字继续做旗帜，要么夏天进入转会名单甚至面临雪藏风险。`,
      choices: [
        {
          id: 'take_bonus',
          label: '要求提高签字费与出场奖金作为妥协',
          description: '在俱乐部薪资帽内争取更聪明的实惠。',
          effectHint: '立即获得奖金激励，谈判圆满推进',
        },
        {
          id: 'stand_firm',
          label: '拒绝低头，准备靠博斯曼/转会离队',
          description: '赌自己的市场价值足以引来更高平台邀约。',
          effectHint: '野心与决心提升，球迷关系紧张',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'take_bonus') {
        const bonus = Math.max(50000, Math.round(s.player.contract.weeklyWageGross * 6));
        deltaMoney(s, bonus, log);
        deltaMorale(s, 6, log);
        return {
          summary: '巧妙的结构性妥协！你在基本周薪之外争取到了一笔可观的承诺奖，双方终于看见了签字的曙光。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 3, flags: { stayed: true } },
        };
      }
      deltaMental(s, 'ambition', 3, log);
      deltaFans(s, -7, log);
      deltaTrust(s, -6, log);
      return {
        summary: '你没有在通牒下屈服，而是冷峻地告知俱乐部：职业生涯只有一次，你要去最高的舞台检验自己。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 3, flags: { stayed: false } },
      };
    },
  },
  {
    id: 'arc_cs_4_signing_day',
    arcId: 'arc_contract_standoff',
    arcStage: 4,
    category: 'media',
    weight: 95,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_contract_standoff') === 3 && !isArcCompleted(s, 'arc_contract_standoff'),
    build: (s) => {
      const stayed = getArc(s, 'arc_contract_standoff')?.flags?.stayed !== false;
      return {
        id: 'arc_cs_4_signing_day',
        arcId: 'arc_contract_standoff',
        arcStage: 4,
        title: stayed ? '尘埃落定：签字桌上的微笑' : '自由风暴：倒计时的掌声与嘘声',
        category: 'media',
        speakerName: getAgentName(s),
        speakerRole: '续约博弈终章',
        body: stayed
          ? `漫长的续约博弈终于迎来句点。${getClubName(s)} 官方摄影师已经在会议室架好了灯，球迷们在社交媒体上狂刷你的名字。拿起钢笔前，你打算向外界定调什么？`
          : `你的续约僵局彻底引爆了转会市场。球场外举着“留下”和“滚蛋”两种标语的球迷各占一半，下一份合同将彻底改变你的职业轨迹。`,
        choices: stayed
          ? [
              {
                id: 'fan_heart',
                label: '高举围巾：“钱不是唯一，我爱这座城”',
                description: '完美抚平谈判期间的所有杂音，重塑英雄形象。',
                effectHint: '球迷好感、更衣室支持与士气飙升',
              },
            ]
          : [
              {
                id: 'honest_bye',
                label: '发长文感谢俱乐部栽培，坦然追求新高度',
                description: '尽力保留体面与尊重，减少舆论反噬。',
                effectHint: '媒体口碑回升，野心与声望增加',
              },
              {
                id: 'money_talk',
                label: '直言“我要匹配自身价值的顶级合同”',
                description: '毫不掩饰职业属性，可能被贴上雇佣兵标签。',
                effectHint: '获得「佣兵」印记，但经纪人默契极高',
              },
            ],
      };
    },
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'fan_heart') {
        deltaFans(s, 14, log);
        deltaSupport(s, 6, log);
        deltaMorale(s, 10, log);
        return {
          summary: '续约博弈完美落幕！所有拉锯的刺痛都被这一刻的拥抱融化，你将以更高地位迎接新赛季。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 4, completed: true },
          news: {
            voice: 'official',
            headline: `尘埃落定！${s.player.name} 与 ${getClubName(s)} 达成续约共识`,
            body: `经历数轮拉锯后，${s.player.name} 最终选择继续身披 ${getClubShortName(s)} 战袍，球队核心架构得以稳固。`,
            tags: ['续约', '官方'],
            isImportant: true,
          },
        };
      }
      if (choiceId === 'money_talk') {
        addOrFlipImprint(
          s,
          {
            id: 'mercenary',
            name: '职业雇佣兵',
            description: '始终冷静计算价值与回报，把每一份合同都当作精确的商业博弈。',
            polarity: 'mixed',
          },
          null,
          log,
        );
        deltaAgentRel(s, 10, log);
        deltaFans(s, -10, log);
        return {
          summary: '续约博弈终章落幕。你选择了最赤裸的职业逻辑，看台上的情怀党很难原谅，但豪门经理们却欣赏你的清醒。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 4, completed: true },
        };
      }
      deltaMedia(s, 8, log);
      deltaReputation(s, 4, log);
      return {
        summary: '一封克制而真诚的信缓和了离别前夕的剑拔弩张。你在下一站谈判桌上的筹码愈发厚重。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_contract_standoff', nextStage: 4, completed: true },
      };
    },
  },

  // ---- ARC 4: arc_mentor_torch (3 stages) ----
  {
    id: 'arc_mt_1_after_hours',
    arcId: 'arc_mentor_torch',
    arcStage: 1,
    category: 'locker_room',
    weight: 76,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      s.player.age <= 24 &&
      Boolean(getMentorNpc(s)) &&
      getArcStage(s, 'arc_mentor_torch') === 0 &&
      !isArcCompleted(s, 'arc_mentor_torch'),
    build: (s) => ({
      id: 'arc_mt_1_after_hours',
      arcId: 'arc_mentor_torch',
      arcStage: 1,
      title: '黄昏训练场的最后两个人',
      category: 'locker_room',
      speakerName: getMentorName(s),
      speakerRole: '传奇老将导师',
      body: `大多数队友早已开着跑车离开基地，只剩球场尽头的投光灯还亮着。${getMentorName(s)} 抱着一袋旧皮球走过来，朝你扬了扬下巴：“想学点战术书上永远不会写的东西吗？给我十五分钟。”`,
      choices: [
        {
          id: 'accept_drill',
          label: '立刻系紧鞋带，留下来加练',
          description: '虚心跟随老将打磨细节与阅读比赛的直觉。',
          effectHint: '竞技状态与元老派关系提升，开启传承链',
        },
        {
          id: 'ask_story',
          label: '一边牵拉放松，一边听他讲大赛往事',
          description: '优先保护体能负荷，同时收获心理经验。',
          effectHint: '冷静、情绪控制与士气提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'accept_drill') {
        deltaSharpness(s, 7, log);
        deltaCondition(s, -4, log);
        deltaFaction(s, 'veterans', 8, log);
        const mentor = getMentorNpc(s);
        if (mentor) mentor.affinity = clamp(mentor.affinity + 12, -100, 100);
        return {
          summary: `${getMentorName(s)} 示范的脚腕微调动作让你豁然开朗：“明天再来，我教你下一步。”`,
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 1 },
        };
      }
      deltaMental(s, 'composure', 3, log);
      deltaMental(s, 'temperament', 2, log);
      deltaMorale(s, 6, log);
      return {
        summary: '听完他在欧冠客场点球前的呼吸节奏后，你感觉整个人沉静了许多。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 1 },
      };
    },
  },
  {
    id: 'arc_mt_2_secret_notebook',
    arcId: 'arc_mentor_torch',
    arcStage: 2,
    category: 'personal',
    weight: 85,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      Boolean(getMentorNpc(s)) &&
      getArcStage(s, 'arc_mentor_torch') === 1 &&
      !isArcCompleted(s, 'arc_mentor_torch'),
    build: (s) => ({
      id: 'arc_mt_2_secret_notebook',
      arcId: 'arc_mentor_torch',
      arcStage: 2,
      title: '泛黄的牛皮纸笔记',
      category: 'personal',
      speakerName: getMentorName(s),
      speakerRole: '更衣室角落',
      body: `比赛前夕，${getMentorName(s)} 悄悄塞给你一本卷了边的牛皮纸笔记，里面密密麻麻记着他十五年职业生涯里对付顶级对手的小窍门、假动作节奏和低谷自我对话。“别外传，”他眨眨眼，“这玩意比经纪人管用。”`,
      choices: [
        {
          id: 'master_tech',
          label: '钻研里面的招牌技术细节',
          description: '把老将的看家本领融入自己的技术动作。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'workRate', 0.58)),
          effectHint: '成功提升核心技术属性，稳步铺垫特性继承',
        },
        {
          id: 'master_mind',
          label: '重点研读他的大赛心态与领袖笔记',
          description: '学会如何在九十分钟高压下稳住更衣室情绪。',
          effectHint: '冷静、领导力与决心大幅提升',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'master_tech') {
        const ok = rng.chance(calcMentalProb(s, 'workRate', 0.58));
        if (ok) {
          deltaCoreAttr(s, isOutfieldScorer(s) ? 'shooting' : 'passing', 2, log);
          deltaSharpness(s, 5, log);
          return {
            summary: '你在第二天对抗赛里复刻了笔记上的那一招，老将站在边线边笑得合不拢嘴！',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 2, flags: { focus: 'tech' } },
          };
        }
        deltaSharpness(s, 3, log);
        return {
          summary: '动作还有点生涩，但思路已经被彻底打开——再磨几周就会化作本能。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 2, flags: { focus: 'tech' } },
        };
      }
      deltaMental(s, 'composure', 3, log);
      deltaMental(s, 'leadership', 3, log);
      deltaMental(s, 'determination', 2, log);
      return {
        summary: '那一页写着：“越想赢，脚踝越要软。”你把这句话刻进了心里。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 2, flags: { focus: 'mind' } },
      };
    },
  },
  {
    id: 'arc_mt_3_passing_torch',
    arcId: 'arc_mentor_torch',
    arcStage: 3,
    category: 'locker_room',
    weight: 92,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      Boolean(getMentorNpc(s)) &&
      getArcStage(s, 'arc_mentor_torch') === 2 &&
      !isArcCompleted(s, 'arc_mentor_torch'),
    build: (s) => ({
      id: 'arc_mt_3_passing_torch',
      arcId: 'arc_mentor_torch',
      arcStage: 3,
      title: '薪火相传：接过他的旗帜',
      category: 'locker_room',
      speakerName: getMentorName(s),
      speakerRole: '主队通道告别时刻',
      body: `时光飞逝，${getMentorName(s)} 的膝盖已经无法支撑一周双赛。他把一枚磨得发亮的护腿板绑带递到你手里：“以后的加练时间，换你来叫年轻小伙子们留下来了。”全场起立鼓掌。`,
      choices: [
        {
          id: 'inherit_clutch',
          label: '接过护腕，立誓继承他的「大场面先生」绝技',
          description: '把导师最珍贵的特性与精神力量延续下去。',
          effectHint: '解锁招牌特性、提升领导力与声望',
        },
        {
          id: 'inherit_captaincy',
          label: '拥抱告别，向全队承诺守护更衣室传统',
          description: '凝聚派系人心，迈向更衣室领袖阶梯。',
          effectHint: '更衣室支持、球迷好感与忠诚飙升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      const mentor = getMentorNpc(s);
      const traitId = resolveCanonicalTraitId(mentor?.teachableTraitId ?? 'ice_veins') ?? 'ice_veins';
      if (choiceId === 'inherit_clutch') {
        addTraitIfMissing(s, traitId, 1, `承袭自导师 ${getMentorName(s)}`, log);
        deltaMental(s, 'leadership', 4, log);
        deltaReputation(s, 5, log);
      } else {
        addTraitIfMissing(s, traitId, 1, `承袭自导师 ${getMentorName(s)}`, log);
        deltaSupport(s, 12, log);
        deltaFans(s, 10, log);
        deltaMental(s, 'loyalty', 3, log);
      }
      return {
        summary: `薪火相传剧情弧圆满收官！你正式接过了 ${getMentorName(s)} 留下的衣钵与灵魂。`,
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_mentor_torch', nextStage: 3, completed: true },
        news: {
          voice: 'official',
          headline: `薪火相传！${getMentorName(s)} 亲手将衣钵交给 ${s.player.name}`,
          body: `在感人至深的更衣室告别仪式后，老将 ${getMentorName(s)} 公开力挺 ${s.player.name} 成为新一代球队精神支柱。`,
          tags: ['传承', '更衣室'],
          isImportant: true,
        },
      };
    },
  },

  // ---- ARC 5: arc_derby_rivalry (3 stages) ----
  {
    id: 'arc_dr_1_tunnel_spark',
    arcId: 'arc_derby_rivalry',
    arcStage: 1,
    category: 'rival',
    weight: 82,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      getArcStage(s, 'arc_derby_rivalry') === 0 &&
      !isArcCompleted(s, 'arc_derby_rivalry') &&
      (getUpcomingDerby(s) || s.relationships.some((r) => r.type === 'rival_league')),
    build: (s) => ({
      id: 'arc_dr_1_tunnel_spark',
      arcId: 'arc_derby_rivalry',
      arcStage: 1,
      title: '球员通道里的肩撞火花',
      category: 'rival',
      speakerName: getRivalNpcName(s),
      speakerRole: `${getRivalClub(s).name} 王牌`,
      body: `同城德比的空气里仿佛能闻到硝烟味。赛前刚踏进狭长球员通道，${getRivalClub(s).name} 的核心 ${getRivalNpcName(s)} 故意侧过身撞了你一下肩膀，贴近耳边冷笑：“今天这块草皮，不欢迎你们这种手下败将。”`,
      choices: [
        {
          id: 'glare_back',
          label: '冷冷盯住他：“九十分钟后看记分牌说话”',
          description: '不吃挑衅，同时让全队看到你的冷血气场。',
          effectHint: '决心与士气大增，开启德比宿怨弧',
        },
        {
          id: 'trash_talk',
          label: '反唇相讥，激起两边球员的推搡对峙',
          description: '点燃看台情绪，但也容易背上暴躁标签。',
          effectHint: '死忠球迷狂喜，情绪控制小降',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'trash_talk') {
        deltaFans(s, 9, log);
        deltaMental(s, 'temperament', -2, log);
        deltaMorale(s, 6, log);
        return {
          summary: '保安费了九牛二虎之力才把两边拉开。还没开球，整座球场的分贝已经炸裂！',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 1, flags: { heated: true } },
        };
      }
      deltaMental(s, 'determination', 3, log);
      deltaMental(s, 'composure', 2, log);
      deltaMorale(s, 8, log);
      return {
        summary: '你的冷静让对方一拳打在棉花上。身边队友纷纷击掌：“漂亮，把怒火留在脚下。”',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 1, flags: { heated: false } },
      };
    },
  },
  {
    id: 'arc_dr_2_media_war',
    arcId: 'arc_derby_rivalry',
    arcStage: 2,
    category: 'media',
    weight: 88,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_derby_rivalry') === 1 && !isArcCompleted(s, 'arc_derby_rivalry'),
    build: (s) => ({
      id: 'arc_dr_2_media_war',
      arcId: 'arc_derby_rivalry',
      arcStage: 2,
      title: '德比前夜的舆论口水战',
      category: 'media',
      speakerName: '体育晚报记者',
      speakerRole: '德比专访',
      body: `${getRivalNpcName(s)} 在昨日采访中嘲讽 ${getClubShortName(s)} “靠运气苟活”。此刻全国体育台都把镜头对准了你，等着看你如何接招。`,
      choices: [
        {
          id: 'fuel_fire',
          label: '强硬回击：“德比只看这座城市谁是真正的主人”',
          description: '让两家死忠瞬间炸锅，压力与流量同时拉满。',
          effectHint: '社媒粉丝与球迷好感暴涨，背负更高期待',
        },
        {
          id: 'zen_focus',
          label: '淡然一笑：“他爱怎么说随他，我专注比赛”',
          description: '不受嘴炮干扰，以大师姿态降维打击。',
          effectHint: '媒体口碑与竞技状态提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'fuel_fire') {
        deltaFans(s, 11, log);
        deltaFollowers(s, 36000, log);
        deltaMorale(s, 5, log);
        return {
          summary: '你的宣言被死忠球迷做成了巨型横幅！德比日尚未到来，整座城市已经沸腾。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 2 },
          news: {
            voice: 'ultras',
            headline: `燃爆德比前夜！${s.player.name} 一句话刷屏整座城市！`,
            body: `论坛热帖瞬间盖过千楼：“就等他亲手让 ${getRivalClub(s).name} 闭嘴！周日南看台不见不散！”`,
            tags: ['德比', '宿敌'],
            isImportant: true,
          },
        };
      }
      deltaMedia(s, 7, log);
      deltaSharpness(s, 5, log);
      deltaMental(s, 'composure', 2, log);
      return {
        summary: '评论员们称赞你拥有大将风度：“越是重要的德比，越需要一颗滚烫的脑袋配一颗冰冷的心。”',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 2 },
      };
    },
  },
  {
    id: 'arc_dr_3_final_showdown',
    arcId: 'arc_derby_rivalry',
    arcStage: 3,
    category: 'rival',
    weight: 95,
    cooldownSeasons: 5,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_derby_rivalry') === 2 && !isArcCompleted(s, 'arc_derby_rivalry'),
    build: (s) => ({
      id: 'arc_dr_3_final_showdown',
      arcId: 'arc_derby_rivalry',
      arcStage: 3,
      title: '宿命终章：德比英雄的加冕礼',
      category: 'rival',
      speakerName: getRivalNpcName(s),
      speakerRole: '终场哨响时刻',
      body: `一场消耗到最后一滴汗水的死敌交锋终于落下帷幕。${getRivalNpcName(s)} 抹了把脸上的汗水和草屑，朝你走了过来——全场的摄像机都在死死盯着你们两人之间最后这两米距离。`,
      choices: [
        {
          id: 'respect_handshake',
          label: '伸手握手交换球衣，致敬彼此的拼搏',
          description: '英雄惜英雄的经典画面，赢得中立球迷盛赞。',
          effectHint: '声望、媒体口碑与「大场面先生」印记双赢',
        },
        {
          id: 'celebrate_fans',
          label: '转身冲向自家死忠看台怒吼庆祝',
          description: '彻底坐实死敌头号公敌与自家圣殿宠儿的地位。',
          effectHint: '球迷好感爆棚，宿敌恩怨拉满',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      addOrFlipImprint(
        s,
        {
          id: 'big_game_clutch',
          name: '大场面杀手',
          description: '越是硝烟弥漫的德比与焦点战，越能嗅到血腥味并主宰夜晚。',
          polarity: 'positive',
        },
        null,
        log,
      );
      if (choiceId === 'respect_handshake') {
        deltaReputation(s, 7, log);
        deltaMedia(s, 9, log);
        const rival = getRivalNpc(s);
        if (rival) rival.affinity = clamp(rival.affinity + 18, -100, 100);
        return {
          summary: '德比宿怨剧情弧圆满收官！你们交换球衣的照片成为了本赛季足坛最具史诗感的定格。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 3, completed: true },
        };
      }
      deltaFans(s, 14, log);
      deltaMorale(s, 10, log);
      const rival = getRivalNpc(s);
      if (rival) rival.intensity = clamp(rival.intensity + 20, 0, 100);
      return {
        summary: '德比宿怨剧情弧圆满收官！从此以后，每一场同城德比都会因你的名字而沸腾。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_derby_rivalry', nextStage: 3, completed: true },
      };
    },
  },

  // ---- ARC 6: arc_injury_comeback (4 stages) ----
  {
    id: 'arc_ic_1_dark_ward',
    arcId: 'arc_injury_comeback',
    arcStage: 1,
    category: 'medical',
    weight: 95,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      getArcStage(s, 'arc_injury_comeback') === 0 &&
      !isArcCompleted(s, 'arc_injury_comeback') &&
      Boolean(s.player.medical.activeInjury || s.player.medical.totalInjuries >= 1),
    build: (s) => ({
      id: 'arc_ic_1_dark_ward',
      arcId: 'arc_injury_comeback',
      arcStage: 1,
      title: '康复室里的漫长午后',
      category: 'medical',
      speakerName: '球队首席队医',
      speakerRole: '医疗康复中心',
      body: `窗外是一线队热火朝天的合练哨声，而你只能盯着自己敷满冰袋的 ${s.player.medical.activeInjury?.name ?? '伤处'}。社交媒体上已经开始出现“是不是要废了”的冷言冷语。你打算怎么熬过最黑暗的这一周？`,
      choices: [
        {
          id: 'strict_rehab',
          label: '严格执行每一组枯燥的康复训练',
          description: '用钢铁般的自律加快身体复原，守住运动寿命。',
          effectHint: '职业素养与决心提升，体能恢复加快',
        },
        {
          id: 'study_tactics',
          label: '在看台用战术视角看队友比赛做笔记',
          description: '身体歇着，球商不能生锈。',
          effectHint: '冷静与主帅信任提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'strict_rehab') {
        deltaMental(s, 'professionalism', 3, log);
        deltaMental(s, 'determination', 3, log);
        deltaCondition(s, 6, log);
        return {
          summary: '物理治疗师对你的耐受度啧啧称奇：“照这个状态，你不仅能回来，还会更结实。”',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 1 },
        };
      }
      deltaMental(s, 'composure', 3, log);
      deltaTrust(s, 5, log);
      return {
        summary: '坐在高处俯瞰全场后，你第一次真正看懂了球队中前场轮转的所有空当。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 1 },
      };
    },
  },
  {
    id: 'arc_ic_2_rush_temptation',
    arcId: 'arc_injury_comeback',
    arcStage: 2,
    category: 'medical',
    weight: 90,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_injury_comeback') === 1 && !isArcCompleted(s, 'arc_injury_comeback'),
    build: (s) => ({
      id: 'arc_ic_2_rush_temptation',
      arcId: 'arc_injury_comeback',
      arcStage: 2,
      title: '提前复出的诱惑',
      category: 'medical',
      speakerName: getManagerName(s),
      speakerRole: '伤情评估会议',
      body: `球队近期战绩吃紧，${getManagerName(s)} 焦急地望向你：“队医说再等十天最稳妥，但如果打一针保守理疗，周末或许就能坐上替补席。”队医则在旁边疯狂给你使眼色。`,
      choices: [
        {
          id: 'listen_doctor',
          label: '咬牙说不：“宁可多歇一周，也要彻底根治”',
          description: '尊重医学规律，保护漫长的职业生涯。',
          effectHint: '体能稳固，避免复发隐患',
        },
        {
          id: 'risk_rush',
          label: '主动请缨进入替补席陪队出征',
          description: '用铁血姿态鼓舞全队，但身体承受风险。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'professionalism', 0.50)),
          effectHint: '成功大赚信任与球迷好感，失败加重疲劳',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'risk_rush') {
        const ok = rng.chance(calcMentalProb(s, 'professionalism', 0.50));
        if (ok) {
          deltaTrust(s, 9, log);
          deltaFans(s, 8, log);
          deltaCondition(s, -6, log);
          return {
            summary: '你的归来像一针强心剂注入更衣室，身体也没有出现不良反应，全队士气大振。',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 2 },
          };
        }
        deltaCondition(s, -12, log);
        deltaMorale(s, -5, log);
        return {
          summary: '热身时伤处明显发紧，不得不临时撤出名单。教训很深刻：别拿未来赌一时意气。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 2 },
        };
      }
      deltaCondition(s, 8, log);
      deltaMental(s, 'professionalism', 2, log);
      return {
        summary: '主帅虽有遗憾，但还是尊重了你的决定。科学恢复给了你彻底重生所需的地基。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 2 },
      };
    },
  },
  {
    id: 'arc_ic_3_first_sprint',
    arcId: 'arc_injury_comeback',
    arcStage: 3,
    category: 'medical',
    weight: 90,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_injury_comeback') === 2 && !isArcCompleted(s, 'arc_injury_comeback'),
    build: (s) => ({
      id: 'arc_ic_3_first_sprint',
      arcId: 'arc_injury_comeback',
      arcStage: 3,
      title: '草皮上的第一次全速变向',
      category: 'medical',
      speakerName: '体能康复师',
      speakerRole: '基地边线',
      body: `终于重新穿上了带钉球鞋踏上真草。康复师在三十米外摆好标志桶，喊道：“最后一个心理关——全速冲刺急停变向！别犹豫，身体已经好了，现在只看你敢不敢信自己！”`,
      choices: [
        {
          id: 'full_throttle',
          label: '深吸一口气，全速踩下油门',
          description: '一举击碎受伤的心理阴影！',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'determination', 0.62)),
          effectHint: '成功击碎心魔状态暴涨，失败略显保守',
        },
        {
          id: 'gradual_build',
          label: '八成发力循序渐进，寻找脚感',
          description: '稳字当头，确保肌肉记忆平滑回归。',
          effectHint: '竞技状态与体能稳步上升',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'full_throttle') {
        const ok = rng.chance(calcMentalProb(s, 'determination', 0.62));
        if (ok) {
          deltaSharpness(s, 12, log);
          deltaMorale(s, 10, log);
          deltaMental(s, 'determination', 2, log);
          return {
            summary: '鞋钉深深刨起草屑，你像一阵风般完成变向——没有疼痛，只有久违的自由！场边所有人一起鼓掌。',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 3 },
          };
        }
        deltaSharpness(s, 4, log);
        return {
          summary: '临门一脚还是本能地收了力。心魔需要靠真正踏上正式赛场去彻底粉碎。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 3 },
        };
      }
      deltaSharpness(s, 7, log);
      deltaCondition(s, 5, log);
      return {
        summary: '脚感正在一寸一寸找回来，你已经可以闻到周末草坪的味道了。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 3 },
      };
    },
  },
  {
    id: 'arc_ic_4_phoenix_return',
    arcId: 'arc_injury_comeback',
    arcStage: 4,
    category: 'personal',
    weight: 95,
    cooldownSeasons: 6,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_injury_comeback') === 3 && !isArcCompleted(s, 'arc_injury_comeback'),
    build: (s) => ({
      id: 'arc_ic_4_phoenix_return',
      arcId: 'arc_injury_comeback',
      arcStage: 4,
      title: '重返赛场：山呼海啸的掌声',
      category: 'personal',
      speakerName: '主场广播员',
      speakerRole: getStadiumName(s),
      body: `当你重新站在边线等待换人牌举起时，${getStadiumName(s)} 四面看台同时起立爆发出雷鸣般的掌声。那些漫长孤独的理疗夜晚，在这一秒终于获得了最动人的回响。`,
      choices: [
        {
          id: 'kiss_badge',
          label: '向看台鞠躬致谢，带着钢铁意志归来',
          description: '铭刻这段浴火重生的记忆，化作职业生涯徽章。',
          effectHint: '获得「逆转之王 / 涅槃归来」印记，球迷与士气飙升',
        },
      ],
    }),
    resolve: (s) => {
      const log: string[] = [];
      addOrFlipImprint(
        s,
        {
          id: 'comeback_king',
          name: '涅槃归来',
          description: '曾被伤病按在至暗谷底，却带着比从前更坚硬的灵魂重返巅峰。',
          polarity: 'positive',
        },
        null,
        log,
      );
      deltaFans(s, 14, log);
      deltaMorale(s, 14, log);
      deltaSharpness(s, 8, log);
      deltaMental(s, 'determination', 3, log);
      return {
        summary: '重伤涅槃剧情弧圆满收官！伤痕没有击垮你，反而成了你最耀眼的勋章。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_injury_comeback', nextStage: 4, completed: true },
        news: {
          voice: 'official',
          headline: `动容一幕！${s.player.name} 伤愈复出获全场起立致敬`,
          body: `熬过漫长康复期的 ${s.player.name} 终于重返草皮，球场内的掌声持续了整整一分钟。`,
          tags: ['复出', '印记'],
          isImportant: true,
        },
      };
    },
  },

  // ---- ARC 7: arc_national_glory (3 stages) ----
  {
    id: 'arc_ng_1_first_callout',
    arcId: 'arc_national_glory',
    arcStage: 1,
    category: 'national_team',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      getArcStage(s, 'arc_national_glory') === 0 &&
      !isArcCompleted(s, 'arc_national_glory') &&
      (s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1 || s.player.ovr >= 74),
    build: () => ({
      id: 'arc_ng_1_first_callout',
      arcId: 'arc_national_glory',
      arcStage: 1,
      title: '凌晨一点的国字号征召短信',
      category: 'national_team',
      speakerName: '国家队主帅团队',
      speakerRole: '国家队联络官',
      body: `深夜手机突然亮屏，一条带着国家队徽标的官方通知弹出：“恭喜！你已入选本期国家队集训大名单。”盯着天花板，你忽然想起小时候披着国旗在院子里踢塑料瓶的画面。`,
      choices: [
        {
          id: 'share_gratitude',
          label: '转发官宣致谢所有培养过自己的人',
          description: '用真诚赢下全国球迷的第一波好感。',
          effectHint: '声望、社媒粉丝与士气暴涨',
        },
        {
          id: 'quiet_prep',
          label: '低调回复报到，先研究国家队战术录像',
          description: '还没站稳脚跟，先把位置赢到手再庆祝。',
          effectHint: '职业素养、冷静与竞技状态提升',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'share_gratitude') {
        deltaReputation(s, 7, log);
        deltaFollowers(s, 55000, log);
        deltaMorale(s, 10, log);
      } else {
        deltaMental(s, 'professionalism', 3, log);
        deltaMental(s, 'composure', 2, log);
        deltaSharpness(s, 6, log);
      }
      return {
        summary: '披上胸前印有国徽的球衣，意味着你不再只为一座俱乐部球场而战，而是背负着千百万人的梦。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_national_glory', nextStage: 1 },
        news: {
          voice: 'official',
          headline: `圆梦时刻！${s.player.name} 正式入选国家队本期名单`,
          body: `凭借俱乐部里的稳定高光发挥，${s.player.name} 顺利敲开了国家队大门，有望迎来为国出战的新篇章。`,
          tags: ['国家队', '征召'],
          isImportant: true,
        },
      };
    },
  },
  {
    id: 'arc_ng_2_anthem_pressure',
    arcId: 'arc_national_glory',
    arcStage: 2,
    category: 'national_team',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_national_glory') === 1 && !isArcCompleted(s, 'arc_national_glory'),
    build: (s) => ({
      id: 'arc_ng_2_anthem_pressure',
      arcId: 'arc_national_glory',
      arcStage: 2,
      title: '国歌响起前的首发之争',
      category: 'national_team',
      speakerName: '国家队队长',
      speakerRole: '国家队更衣室',
      body: `大赛出征前的最后一场分组对抗，你的状态与一名功勋老将不分伯仲。队长悄悄拉住你：“全国直播镜头盯着呢，压力远比联赛大十倍。如果明天让你首发，你怕不怕背锅？”`,
      choices: [
        {
          id: 'claim_spot',
          label: '“把球交给我，责任我一肩扛！”',
          description: '用强大的自信和野心说服教练组放手一搏。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'composure', 0.56)),
          effectHint: '成功坐稳关键位置并大幅涨声望，失败承受舆论压力',
        },
        {
          id: 'team_first',
          label: '“无论是首发还是替补，只要赢球我都拼命”',
          description: '展现团队格局，赢得国家队老将们的偏爱。',
          effectHint: '士气、领导力与媒体口碑稳定提升',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      if (choiceId === 'claim_spot') {
        const ok = rng.chance(calcMentalProb(s, 'composure', 0.56));
        if (ok) {
          deltaReputation(s, 6, log);
          deltaMorale(s, 10, log);
          deltaMental(s, 'leadership', 2, log);
          return {
            summary: '对抗赛中你送出两次极具威胁的传射，国家队主帅当场拍板：“明天你上！”',
            succeeded: true,
            statChanges: log,
            arcUpdates: { arcId: 'arc_national_glory', nextStage: 2 },
          };
        }
        deltaMorale(s, -4, log);
        return {
          summary: '过度紧绷让你错失了一次良机。你深深吐了口气，决定把节奏重新握在手里。',
          succeeded: false,
          statChanges: log,
          arcUpdates: { arcId: 'arc_national_glory', nextStage: 2 },
        };
      }
      deltaMorale(s, 7, log);
      deltaMental(s, 'leadership', 2, log);
      deltaMedia(s, 6, log);
      return {
        summary: '队长赞许地用力拍拍你的后背：“有这颗心，未来十年这支球队少不了你。”',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_national_glory', nextStage: 2 },
      };
    },
  },
  {
    id: 'arc_ng_3_national_legacy',
    arcId: 'arc_national_glory',
    arcStage: 3,
    category: 'national_team',
    weight: 95,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_national_glory') === 2 && !isArcCompleted(s, 'arc_national_glory'),
    build: (s) => ({
      id: 'arc_ng_3_national_legacy',
      arcId: 'arc_national_glory',
      arcStage: 3,
      title: '国民记忆：十二码点前的寂静',
      category: 'national_team',
      speakerName: s.player.name,
      speakerRole: '国际大赛关键夜',
      body: `数万人的看台在那一秒安静得能听见自己的心跳。无论此前俱乐部的转会流言多么喧嚣，此刻站在罚球点前的你，只想着让身后千万块屏幕前的同胞跳起来欢呼。`,
      choices: [
        {
          id: 'step_up',
          label: '主动走向点球点，踢出致命一击',
          description: '成则为国家英雄，败亦敢于担当。',
          oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'composure', 0.62)),
          effectHint: '成功获「国家英雄」印记，声望与粉丝炸裂',
        },
        {
          id: 'rally_huddle',
          label: '召集全队围圈鼓气，把信心传递给队友',
          description: '用领袖气场凝聚集体力量，稳定拿下勋章。',
          effectHint: '领导力、士气与声望大幅提升，获「国家英雄」印记',
        },
      ],
    }),
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      const ok = choiceId === 'rally_huddle' ? true : rng.chance(calcMentalProb(s, 'composure', 0.62));
      if (ok) {
        addOrFlipImprint(
          s,
          {
            id: 'national_hero',
            name: '国家英雄',
            description: '在万众瞩目的国际赛场挺身而出，名字被写进了国民记忆里。',
            polarity: 'positive',
          },
          null,
          log,
        );
        deltaReputation(s, 10, log);
        deltaFollowers(s, 90000, log);
        deltaMorale(s, 14, log);
        return {
          summary: '为国出征剧情弧圆满收官！你的名字从此不止属于一家俱乐部，更属于整个国家的夏夜！',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_national_glory', nextStage: 3, completed: true },
          news: {
            voice: 'official',
            headline: `写入史册！${s.player.name} 成为新一代「国家英雄」`,
            body: `国际大赛的闪光时刻让 ${s.player.name} 的声望达到全新高度，全国各地的广场都在高呼他的名字。`,
            tags: ['国家队', '印记'],
            isImportant: true,
          },
        };
      }
      deltaMental(s, 'determination', 3, log);
      deltaMorale(s, -6, log);
      deltaReputation(s, 4, log);
      return {
        summary: '皮球擦着立柱飞出，你的泪水模糊了视线。但没有人怪你——因为你敢于在所有人都害怕的时刻站出来。',
        succeeded: false,
        statChanges: log,
        arcUpdates: { arcId: 'arc_national_glory', nextStage: 3, completed: true },
      };
    },
  },

  // ---- ARC 8: arc_oath_temptation (3 stages: loyal_totem -> temptation -> oathbreaker/return boos) ----
  {
    id: 'arc_ot_1_public_pledge',
    arcId: 'arc_oath_temptation',
    arcStage: 1,
    category: 'media',
    weight: 85,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      s.mode !== 'tutorial' &&
      getArcStage(s, 'arc_oath_temptation') === 0 &&
      !isArcCompleted(s, 'arc_oath_temptation') &&
      s.player.ovr >= 72 &&
      s.player.lockerRoom.fanApproval >= 58,
    build: (s) => ({
      id: 'arc_ot_1_public_pledge',
      arcId: 'arc_oath_temptation',
      arcStage: 1,
      title: '南看台前的麦克风：你敢立誓吗？',
      category: 'media',
      speakerName: '死忠球迷代表',
      speakerRole: getStadiumName(s),
      body: `比赛结束后，你被邀请走到南看台前接过话筒。几万名球迷高唱你的名字，横幅上写着“留在这里，做我们的永恒传奇！”。此刻全场屏息，你敢不敢亲吻队徽立下忠诚誓言？`,
      choices: [
        {
          id: 'pledge_loyal',
          label: '亲吻队徽：“只要俱乐部需要，我永不背弃！”',
          description: '立刻获封「忠诚图腾」，但日后若反悔将遭遇最猛烈的反噬！',
          effectHint: '获得「忠诚图腾」印记，球迷好感与更衣室支持暴涨',
        },
        {
          id: 'stay_prudent',
          label: '挥手致谢：“感谢大家，我会拼尽这一季”',
          description: '表达真心却不把话说绝，给自己留足职业空间。',
          effectHint: '球迷好感稳步提升，不锁定终生誓言',
        },
      ],
    }),
    resolve: (s, choiceId) => {
      const log: string[] = [];
      if (choiceId === 'pledge_loyal') {
        s.player.lockerRoom.publicLoyaltyClubId = s.player.clubId;
        addOrFlipImprint(
          s,
          {
            id: 'loyal_totem',
            name: '忠诚图腾',
            description: `曾在 ${getStadiumName(s)} 当着数万死忠亲吻队徽，誓与 ${getClubName(s)} 同荣辱。`,
            polarity: 'positive',
            clubId: s.player.clubId,
            clubName: getClubName(s),
          },
          null,
          log,
        );
        deltaFans(s, 18, log);
        deltaSupport(s, 10, log);
        deltaMental(s, 'loyalty', 5, log);
        return {
          summary: `看台彻底陷入癫狂！从今晚起，你是 ${getClubName(s)} 活生生的图腾——记住这份誓言的重量。`,
          succeeded: true,
          statChanges: log,
          arcUpdates: {
            arcId: 'arc_oath_temptation',
            nextStage: 1,
            flags: { pledged: true, oathClubId: s.player.clubId, oathClubName: getClubName(s) },
          },
          news: {
            voice: 'ultras',
            headline: `灵魂誓言！${s.player.name} 亲吻队徽获封「忠诚图腾」`,
            body: `多少年没见过这样的画面了？在功利足球盛行的年代，${s.player.name} 当众立誓留守 ${getClubShortName(s)}，南看台瞬间热泪盈眶。`,
            tags: ['忠诚', '印记'],
            isImportant: true,
          },
        };
      }
      deltaFans(s, 7, log);
      deltaMedia(s, 5, log);
      return {
        summary: '你用真诚而理性的致谢赢得了掌声，也保留了未来转会窗里的灵活性。',
        succeeded: true,
        statChanges: log,
        arcUpdates: {
          arcId: 'arc_oath_temptation',
          nextStage: 1,
          flags: { pledged: false, oathClubId: s.player.clubId, oathClubName: getClubName(s) },
        },
      };
    },
  },
  {
    id: 'arc_ot_2_superclub_gold',
    arcId: 'arc_oath_temptation',
    arcStage: 2,
    category: 'agent',
    weight: 90,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) =>
      getArcStage(s, 'arc_oath_temptation') === 1 && !isArcCompleted(s, 'arc_oath_temptation'),
    build: (s) => {
      const suitor = getSuitorClub(s);
      const pledged = getArc(s, 'arc_oath_temptation')?.flags?.pledged === true;
      return {
        id: 'arc_ot_2_superclub_gold',
        arcId: 'arc_oath_temptation',
        arcStage: 2,
        title: pledged ? '誓言的试炼：豪门天价密信' : '豪门的黄金邀请函',
        category: 'agent',
        speakerName: getAgentName(s),
        speakerRole: '秘密会面',
        body: `${getAgentName(s)} 反锁了包厢门，推过来一份令人心跳加速的草签报价——来自 ${suitor.name}！双倍周薪、顶级欧战舞台、还有惊人的签字费。${pledged ? '但你脑海里瞬间浮现了南看台那句“我永不背弃”。' : '经纪人盯着你：“这种列车一辈子可能只开过一次。”'}`,
        choices: [
          {
            id: 'honor_oath',
            label: pledged ? '撕掉草约，信守誓言拒绝豪门' : '婉拒邀约，继续留队冲击荣誉',
            description: '守住内心与看台的信任，也许这正是传奇之路。',
            effectHint: '球迷好感与忠诚飙升，收获无上尊崇',
          },
          {
            id: 'tempted_break',
            label: pledged ? '动摇背誓，暗示经纪人强行运作转会' : '接受诱惑，开启豪门转会通道',
            description: pledged
              ? '「忠诚图腾」将面临翻转为「背誓者」的命运！'
              : '赚取丰厚签字费并大幅提高野心与声望。',
            effectHint: pledged
              ? '获得巨额签字试探金，但忠诚印记危在旦夕'
              : '存款、野心与声望提升，略损球迷好感',
          },
        ],
      };
    },
    resolve: (s, choiceId) => {
      const log: string[] = [];
      const pledged = getArc(s, 'arc_oath_temptation')?.flags?.pledged === true;
      const suitor = getSuitorClub(s);
      if (choiceId === 'tempted_break') {
        deltaMoney(s, Math.max(120000, Math.round(s.player.contract.weeklyWageGross * 12)), log);
        deltaMental(s, 'ambition', 4, log);
        if (pledged) {
          deltaFans(s, -20, log);
          deltaSupport(s, -10, log);
          deltaMental(s, 'loyalty', -10, log);
        } else {
          deltaFans(s, -6, log);
        }
        return {
          summary: pledged
            ? `消息还是走漏了。昔日为你高歌的 ${getClubShortName(s)} 球迷连夜撕下海报——一旦你真的转会离开，重返这座球场必将承受最猛烈的嘘声！`
            : `你决定拥抱 ${suitor.name} 的蓝图，足球世界永远属于敢于跃迁的人。`,
          succeeded: true,
          statChanges: log,
          arcUpdates: {
            arcId: 'arc_oath_temptation',
            nextStage: 2,
            flags: {
              tempted: pledged,
              broken: false,
              oathClubId: String(getArc(s, 'arc_oath_temptation')?.flags?.oathClubId ?? s.player.clubId),
              oathClubName: String(getArc(s, 'arc_oath_temptation')?.flags?.oathClubName ?? getClubName(s)),
              suitorName: suitor.name,
            },
          },
        };
      }
      deltaFans(s, 14, log);
      deltaSupport(s, 8, log);
      deltaMental(s, 'loyalty', 5, log);
      return {
        summary: `你把 ${suitor.name} 的报价退了回去。第二天训练场外，球迷们拉起了长长的致敬横幅。`,
        succeeded: true,
        statChanges: log,
        arcUpdates: {
          arcId: 'arc_oath_temptation',
          nextStage: 2,
          flags: {
            tempted: false,
            broken: false,
            oathClubId: String(getArc(s, 'arc_oath_temptation')?.flags?.oathClubId ?? s.player.clubId),
            oathClubName: String(getArc(s, 'arc_oath_temptation')?.flags?.oathClubName ?? getClubName(s)),
            suitorName: suitor.name,
          },
        },
      };
    },
  },
  {
    id: 'arc_ot_3_return_boos',
    arcId: 'arc_oath_temptation',
    arcStage: 3,
    priority: 'S',
    category: 'rival',
    weight: 95,
    cooldownSeasons: 10,
    oneTime: true,
    condition: (s) => {
      if (getArcStage(s, 'arc_oath_temptation') !== 2 || isArcCompleted(s, 'arc_oath_temptation')) {
        return false;
      }
      const regClubId = getRegisteredClubId(s.player);
      if (regClubId === null) {
        return false;
      }
      const arc = getArc(s, 'arc_oath_temptation');
      const flags = arc?.flags ?? {};
      const oathClubId = String(flags.oathClubId ?? s.player.lockerRoom.publicLoyaltyClubId ?? '');
      const hasOathbreakerAway = s.player.imprints.some(
        (i) => i.id === 'oathbreaker' && i.clubId && i.clubId !== regClubId,
      );
      const pledgedAndTempted =
        flags.pledged === true && (flags.tempted === true || flags.broken === true);

      // Betrayal return boos path: MUST be registered at a different club
      // AND have a real unplayed upcoming away fixture at the former oath club's stadium
      if (pledgedAndTempted || hasOathbreakerAway) {
        const targetClubId =
          oathClubId ||
          s.player.imprints.find((i) => i.id === 'oathbreaker')?.clubId ||
          '';
        if (!hasTransferredAwayFrom(s, targetClubId)) {
          return false;
        }
        const awayFixture = getUpcomingAwayFixtureAtClub(s, targetClubId);
        return awayFixture !== null && !hasFormerClubReceptionTriggered(s, awayFixture.id);
      }

      // Loyal totem coronation path: must still be registered at the oath club
      return !oathClubId || regClubId === oathClubId;
    },
    build: (s) => {
      const arc = getArc(s, 'arc_oath_temptation');
      const flags = arc?.flags ?? {};
      const regClubId = getRegisteredClubId(s.player);
      const oathClubId = String(
        flags.oathClubId ??
          s.player.imprints.find((i) => i.id === 'oathbreaker')?.clubId ??
          s.player.lockerRoom.publicLoyaltyClubId ??
          '',
      );
      const actuallyLeft = hasTransferredAwayFrom(s, oathClubId);
      const awayFixture = oathClubId ? getUpcomingAwayFixtureAtClub(s, oathClubId) : null;
      const broken =
        actuallyLeft &&
        awayFixture !== null &&
        ((flags.pledged === true && (flags.tempted === true || flags.broken === true)) ||
          s.player.imprints.some((i) => i.id === 'oathbreaker' && i.clubId !== regClubId));
      const oathClubName = String(
        flags.oathClubName ??
          (oathClubId ? s.world.clubs[oathClubId]?.name : undefined) ??
          awayFixture?.opponentName ??
          getClubName(s),
      );
      const awayStadiumName =
        (oathClubId ? s.world.clubs[oathClubId]?.stadiumName : undefined) ??
        `${oathClubName}主场`;
      return {
        id: 'arc_ot_3_return_boos',
        arcId: 'arc_oath_temptation',
        arcStage: 3,
        priority: 'S',
        title: broken ? `重返${awayStadiumName}：震耳欲聋的漫天嘘声` : '一人一城：永恒图腾的加冕',
        category: 'rival',
        speakerName: broken ? `${oathClubName} 南看台` : `${oathClubName} 死忠看台`,
        speakerRole: broken && awayFixture ? `第${awayFixture.week}周 客战${oathClubName}` : '命运审判夜',
        body: broken
          ? `第${awayFixture?.week ?? s.week}周客场挑战 ${oathClubName}，当你以新东家球员身份再次踏入 ${awayStadiumName} 的草坪热身时，四面看台掀起了海啸般的嘘声与漫天飞舞的假钞纸片。昔日高喊你名字的人，如今眼里满是被背叛的怒火。这是一场最残酷的心态检定！`
          : `拒掉豪门天价邀约后，你用行动守住了南看台的誓言。赛前热身时，看台展开了覆盖整整三层楼的巨幅 Tifo，画面正是你亲吻队徽的身影。`,
        choices: broken
          ? [
              {
                id: 'face_boos',
                label: '面无表情迎接嘘声，用脚下表现堵住所有人嘴',
                description: '接受「背誓者」的宿命，用顶级冷静抗住重压。',
                oddsLabel: probabilityToQualitativeOdds(calcMentalProb(s, 'composure', 0.46)),
                effectHint: '印记翻转为「背誓者」，检定成功大幅提升声望与冷静',
              },
              {
                id: 'apologize_wave',
                label: '赛前向旧主看台默默鼓掌致歉',
                description: '承认亏欠，接受嘘声但试图挽回最后一丝体面。',
                effectHint: '印记翻转为「背誓者」，媒体口碑缓和',
              },
            ]
          : [
              {
                id: 'eternal_totem',
                label: '走向看台深鞠一躬，成就足坛佳话',
                description: '彻底锁定「忠诚图腾」之名，载入俱乐部史册。',
                effectHint: '声望、球迷好感与更衣室支持达到巅峰',
              },
            ],
      };
    },
    resolve: (s, choiceId, rng) => {
      const log: string[] = [];
      const arc = getArc(s, 'arc_oath_temptation');
      const flags = arc?.flags ?? {};
      const regClubId = getRegisteredClubId(s.player);
      const oathClubId = String(
        flags.oathClubId ??
          s.player.imprints.find((i) => i.id === 'oathbreaker')?.clubId ??
          s.player.lockerRoom.publicLoyaltyClubId ??
          '',
      );
      const actuallyLeft = hasTransferredAwayFrom(s, oathClubId);
      const awayFixture = oathClubId ? getUpcomingAwayFixtureAtClub(s, oathClubId) : null;
      const hasOathbreakerIntent =
        choiceId === 'face_boos' ||
        choiceId === 'apologize_wave' ||
        (flags.pledged === true && (flags.tempted === true || flags.broken === true)) ||
        s.player.imprints.some((i) => i.id === 'oathbreaker' && i.clubId !== regClubId);

      // R3-02 (#80): Completed oath arc or stale/consumed oathbreaker event MUST fail closed
      // and NEVER fall through into the loyalty coronation reward branch!
      if (arc?.completed === true) {
        return {
          summary: '这段誓言与命运的篇章早已尘埃落定。',
          succeeded: false,
          statChanges: log,
        };
      }
      if (
        hasOathbreakerIntent &&
        (!actuallyLeft || !awayFixture || hasFormerClubReceptionTriggered(s, awayFixture.id))
      ) {
        return {
          summary: '这场客战旧主的看台风暴已被记录，赛程继续向前推进。',
          succeeded: false,
          statChanges: log,
        };
      }

      const broken = actuallyLeft && awayFixture !== null && hasOathbreakerIntent;
      const oathClubName = String(
        flags.oathClubName ??
          (oathClubId ? s.world.clubs[oathClubId]?.name : undefined) ??
          awayFixture?.opponentName ??
          getClubName(s),
      );
      if (broken) {
        if (awayFixture && hasFormerClubReceptionTriggered(s, awayFixture.id)) {
          return {
            summary: '这场客战旧主的看台风暴已被记录，赛程继续向前推进。',
            succeeded: false,
            statChanges: log,
          };
        }
        if (awayFixture) {
          markFormerClubFixtureConsumed(s, awayFixture.id);
        }
        addOrFlipImprint(
          s,
          {
            id: 'oathbreaker',
            name: '背誓者',
            description: `曾对 ${oathClubName} 亲吻队徽许下诺言，却在豪门天价诱惑下转身离去，从此重返故地必伴随漫天嘘声。`,
            polarity: 'negative',
            clubId: oathClubId || undefined,
            clubName: oathClubName,
          },
          'loyal_totem',
          log,
        );
        if (choiceId === 'face_boos') {
          const ok = rng.chance(calcMentalProb(s, 'composure', 0.46));
          if (ok) {
            deltaMental(s, 'composure', 4, log);
            deltaReputation(s, 7, log);
            deltaFollowers(s, 60000, log);
            return {
              summary: '嘘声越大，你的脚步越稳！誓言已碎，但你在最敌对的客场证明了自己拥有一颗冰冷的大心脏。',
              succeeded: true,
              statChanges: log,
              arcUpdates: { arcId: 'arc_oath_temptation', nextStage: 3, completed: true },
              news: {
                voice: 'tabloid',
                headline: `从「忠诚图腾」沦为「背誓者」！${s.player.name} 顶住嘘声完成心理大考`,
                body: `震耳欲聋的嘘声没有击垮 ${s.player.name}，这位极具争议的球星从此踏上爱恨交织的传奇路。`,
                tags: ['背誓', '嘘声', '印记'],
                isImportant: true,
              },
            };
          }
          deltaMorale(s, -10, log);
          deltaSharpness(s, -5, log);
          return {
            summary: '嘘声像钢针般扎进耳膜，你的两次停球都出现了罕见失误。背誓的代价，比想象中更沉重。',
            succeeded: false,
            statChanges: log,
            arcUpdates: { arcId: 'arc_oath_temptation', nextStage: 3, completed: true },
          };
        }
        deltaMedia(s, 5, log);
        deltaMorale(s, -3, log);
        return {
          summary: '掌声没能换回原谅，却也平息了一部分极端仇恨。你将带着「背誓者」的印记继续前行。',
          succeeded: true,
          statChanges: log,
          arcUpdates: { arcId: 'arc_oath_temptation', nextStage: 3, completed: true },
        };
      }
      deltaFans(s, 18, log);
      deltaReputation(s, 8, log);
      deltaSupport(s, 10, log);
      deltaMorale(s, 12, log);
      return {
        summary: '誓言与诱惑终章收官！在金钱横行的时代，你的坚守成了足球世界里最动人的童话。',
        succeeded: true,
        statChanges: log,
        arcUpdates: { arcId: 'arc_oath_temptation', nextStage: 3, completed: true },
        news: {
          voice: 'ultras',
          headline: `致敬传奇！${s.player.name} 用坚守书写「忠诚图腾」`,
          body: `豪门支票买不走一颗炽热的心，${oathClubName} 的整整三层看台用巨幅 Tifo 宣告：他已经是这座球场的永恒雕塑！`,
          tags: ['忠诚', '传奇'],
          isImportant: true,
        },
      };
    },
  },
];

// ============================================================================
// SECTION 3: 68 High-Density Dynamic Conditional Events
// ============================================================================

const DYNAMIC_EVENTS: StoryEventTemplate[] = [
  // ---------- Locker Room (12) ----------
  makeDynamicEvent({
    id: 'dyn_lr_penalty_taker',
    category: 'locker_room',
    weight: 70,
    cooldownSeasons: 2,
    condition: (s) => isOutfieldScorer(s) && s.player.currentSeasonStats.appearances >= 3,
    title: '点球主罚权之争',
    body: (s) => `队内训练后，你和 ${getInternalRivalName(s)} 同时把球抱到了十二码点上。主教练说下一粒点球谁感觉好谁罚，但你们心里都明白，这关系到队内头号射手的尊严。`,
    speakerName: getInternalRivalName,
    speakerRole: '更衣室竞争者',
    choices: [
      {
        id: 'claim_pk',
        label: '硬气接过皮球：“下一粒我来主罚”',
        description: '展示王牌担当，但可能得罪队内竞争者。',
        prob: (s) => calcMentalProb(s, 'composure', 0.55),
        effectHint: '成功坐稳主罚权涨声望，失败遭队友冷笑',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaTrust(s, 5, log);
            deltaMental(s, 'ambition', 2, log);
            deltaSupport(s, -2, log);
            return { summary: '你连续三次稳稳命中死角，连门将都服气了。点球主罚顺位向你倾斜。', voice: 'tabloid', headline: `${s.player.name} 抢下点球大权，队内金靴暗战升级`, tags: ['更衣室', '点球'] };
          }
          deltaMorale(s, -4, log);
          deltaSupport(s, -3, log);
          return { summary: '你一脚打在横梁上，对方耸耸肩拿走了球——主罚权还得再等机会。' };
        },
      },
      {
        id: 'share_pk',
        label: '大度相让：“谁造的点球谁来罚，或者轮流来”',
        description: '用团队精神化解火药味。',
        effectHint: '更衣室支持与主帅信任稳定提升',
        apply: (s, _rng, _ok, log) => {
          deltaSupport(s, 7, log);
          deltaTrust(s, 4, log);
          deltaMental(s, 'leadership', 2, log);
          return { summary: '气氛瞬间缓和下来，老队长在一旁赞许地点了点头。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_faction_dinner',
    category: 'locker_room',
    weight: 68,
    cooldownSeasons: 2,
    title: '同一晚的两场聚餐邀约',
    body: () => `难得的无赛周末，你的手机同时收到两条群消息：青训本土派约你去老街酒馆聚餐，外援派却在市中心高档餐厅包下了露台。只能选一场，你怎么表态？`,
    speakerName: getAllyName,
    speakerRole: '队友私聊',
    choices: [
      {
        id: 'academy_dinner',
        label: '赴约本土酒馆，守住青训根基',
        description: '加深与本土派的情感纽带。',
        effectHint: '青训本土派关系大增，外援派微降',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'academy', 9, log);
          deltaFaction(s, 'foreign', -3, log);
          deltaFans(s, 4, log);
          return { summary: '几杯啤酒下肚，本地小伙子们把你当成了自己人。' };
        },
      },
      {
        id: 'foreign_dinner',
        label: '参加外援派对，拓展国际朋友圈',
        description: '提升在队内大牌外援中的话语权。',
        effectHint: '外援派关系大增，本土派微降',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'foreign', 9, log);
          deltaFaction(s, 'academy', -3, log);
          deltaFollowers(s, 12000, log);
          return { summary: '外援老大哥们聊起了欧洲各豪门的趣闻，你拓宽了自己的视野。' };
        },
      },
      {
        id: 'split_evening',
        label: '两头露面打招呼，早早回家休息',
        description: '端水大师的高情商解法，还不伤体能。',
        effectHint: '双派系小幅加好感，体能保持最佳',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'academy', 3, log);
          deltaFaction(s, 'foreign', 3, log);
          deltaCondition(s, 4, log);
          return { summary: '你两桌各喝了一杯气泡水，体面抽身回家，两派都没挑出毛病。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_wage_unrest',
    category: 'locker_room',
    weight: 56,
    cooldownSeasons: 3,
    title: '奖金拖欠引发的更衣室罢训传闻',
    body: () => `俱乐部近期财务吃紧，上月的赢球奖金迟迟未发。几位外援脾气火爆，在群里提议明天训练消极怠工向董事会施压。更衣室目光纷纷投向你。`,
    speakerName: '匿名队内老将',
    speakerRole: '内部群聊',
    choices: [
      {
        id: 'back_teammates',
        label: '声援队友，要求俱乐部履行承诺',
        description: '为团队出头赢尽人心，但会触怒高层。',
        effectHint: '更衣室支持暴涨，主帅与高层略微不满',
        apply: (s, _rng, _ok, log) => {
          deltaSupport(s, 11, log);
          deltaFaction(s, 'foreign', 6, log);
          deltaTrust(s, -6, log);
          return { summary: '你的仗义执言让全队更加团结，但董事会记住了你的名字。', voice: 'tabloid', headline: `${getClubShortName(s)} 传出奖金拖欠风波，${s.player.name} 挺身声援队友`, tags: ['更衣室', '财务'] };
        },
      },
      {
        id: 'urge_training',
        label: '劝大家照常训练，交由工会与经纪人交涉',
        description: '职业态度拉满，避免联赛成绩崩盘。',
        effectHint: '主帅信任与职业素养大幅提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 7, log);
          deltaMental(s, 'professionalism', 3, log);
          deltaSupport(s, -3, log);
          return { summary: '你成功摁住了罢训苗头，教练组感激你在危机时刻稳住了更衣室。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_teammate_transfer',
    category: 'locker_room',
    weight: 62,
    cooldownSeasons: 2,
    title: '队友闹转会，要你帮忙说情',
    body: (s) => `${getAllyName(s)} 在停车场拉住你，神情焦虑：“我想去能踢欧战的队，但俱乐部死咬解约金不放。你跟教练和媒体关系不错，能不能替我美言两句？”`,
    speakerName: getAllyName,
    speakerRole: '队内好友',
    choices: [
      {
        id: 'help_friend',
        label: '私下替他向主帅求情放人',
        description: '讲义气，但教练可能觉得你多管闲事。',
        effectHint: '好友关系与支持小涨，信任微降',
        apply: (s, _rng, _ok, log) => {
          deltaSupport(s, 5, log);
          deltaTrust(s, -4, log);
          return { summary: '主帅皱眉听了你的话没多表态，但更衣室都夸你够朋友。' };
        },
      },
      {
        id: 'advise_pro',
        label: '劝他别闹罢训，用场上表现争取放行',
        description: '理性建议，不把自己的声誉押在别人的转会上。',
        effectHint: '冷静与职业素养提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'professionalism', 2, log);
          deltaTrust(s, 3, log);
          return { summary: '好友虽然郁闷，但也听懂了你的良苦用心。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_rookie_attitude',
    category: 'locker_room',
    weight: 60,
    cooldownSeasons: 2,
    condition: (s) => s.player.age >= 21 || s.player.lockerRoom.tier === 'core_leader' || s.player.lockerRoom.tier === 'captain',
    title: '刺头小将训练顶嘴',
    body: () => `一名刚提拔上来的 17 岁青训小将训练中不传球还冲老队员翻白眼，老将们已经打算在更衣室给他点颜色瞧瞧。`,
    speakerName: '青训新兵',
    speakerRole: '一线队更衣室',
    choices: [
      {
        id: 'mentor_kid',
        label: '私下拉他去喝咖啡，温和点醒他',
        description: '展现领袖格局，化干戈为玉帛。',
        effectHint: '领导力、青训派与更衣室支持大增',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'leadership', 3, log);
          deltaFaction(s, 'academy', 7, log);
          deltaSupport(s, 5, log);
          return { summary: '小伙子听完红了耳根，第二天主动向全队鞠躬道歉。' };
        },
      },
      {
        id: 'stern_check',
        label: '当场严肃敲打，立下更衣室规矩',
        description: '树立威严，但方法偏硬。',
        effectHint: '元老派好感提升，青训派略显紧张',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'veterans', 7, log);
          deltaFaction(s, 'academy', -3, log);
          deltaTrust(s, 3, log);
          return { summary: '老将们对你的铁腕颇为欣赏，更衣室秩序迅速恢复。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_lineup_leak',
    category: 'locker_room',
    weight: 54,
    cooldownSeasons: 3,
    title: '首发名单提前泄密疑云',
    body: (s) => `关键战前 24 小时，${getClubShortName(s)} 的变阵首发竟被小报精准剧透！更衣室陷入猜忌，大家都盯着彼此的手机。`,
    speakerName: getManagerName,
    speakerRole: '赛前闭门会议',
    choices: [
      {
        id: 'defend_unity',
        label: '主动起身呼吁放下猜忌，先把这场球赢下来',
        description: '避免球队在开球前先从内部瓦解。',
        effectHint: '领导力与更衣室支持显著提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'leadership', 3, log);
          deltaSupport(s, 8, log);
          deltaTrust(s, 5, log);
          return { summary: '你的几句话瞬间拉住了即将失控的情绪，全队重新把矛头对准了对手。' };
        },
      },
      {
        id: 'stay_silent',
        label: '管好自己，拒绝对内鬼猜测发表评论',
        description: '明哲保身，远离旋涡中心。',
        effectHint: '情绪控制提升，毫无风波波及',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'temperament', 2, log);
          return { summary: '你在风暴眼中保持安静，没人能把脏水泼到你身上。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_armband_offer',
    category: 'locker_room',
    weight: 66,
    cooldownSeasons: 4,
    condition: (s) => s.player.lockerRoom.dressingRoomSupport >= 60,
    title: '临时接过队长袖标',
    body: () => `原定队长赛前突发轻微感冒无法首发，主教练拿着那条沉甸甸的队长袖标走到你面前：“今晚，由你带着大家走出球员通道。”`,
    speakerName: getManagerName,
    speakerRole: '赛前更衣室',
    choices: [
      {
        id: 'accept_armband',
        label: '欣然佩戴，发表一段热血动员',
        description: '承担领袖职责，迎接更衣室的检验。',
        prob: (s) => calcMentalProb(s, 'leadership', 0.58),
        effectHint: '成功获全队拥戴，声望与信任飙升',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaMental(s, 'leadership', 4, log);
            deltaSupport(s, 9, log);
            deltaTrust(s, 7, log);
            deltaFans(s, 6, log);
            return { summary: '你的赛前喊话让全场血脉偾张！袖标仿佛天生属于你的手臂。', voice: 'ultras', headline: `领袖气质初显！${s.player.name} 佩戴袖标赢得全队喝彩`, tags: ['队长', '更衣室'] };
          }
          deltaMorale(s, -3, log);
          return { summary: '动员词有些紧张卡壳，但队友们依然拍着你的肩给了你鼓励。' };
        },
      },
      {
        id: 'suggest_vet',
        label: '谦让给资历更深的老将',
        description: '尊重资历换取元老派的绝对支持。',
        effectHint: '元老派好感大增',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'veterans', 10, log);
          deltaSupport(s, 4, log);
          return { summary: '老将感动地握紧了你的手，你的谦逊赢得了整间更衣室的尊敬。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_bottle_kick',
    category: 'locker_room',
    weight: 60,
    cooldownSeasons: 2,
    title: '被提前换下后的水瓶诱惑',
    body: () => `第 62 分钟，你在感觉状态正热时突然看见自己的号码出现在换人牌上。路过替补席边的冰水箱，一股无名火直冲脑门。`,
    speakerName: '第四官员',
    speakerRole: '边线换人区',
    choices: [
      {
        id: 'clap_fans',
        label: '强压怒火，向看台鼓掌并与主帅击掌',
        description: '展现顶级职业素养，赢得镜头盛赞。',
        effectHint: '主帅信任、情绪控制与媒体口碑大增',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 6, log);
          deltaMental(s, 'temperament', 3, log);
          deltaMedia(s, 5, log);
          return { summary: '镜头精准捕捉到了你的克制，评论员直呼“这就是成熟球星的样子”。' };
        },
      },
      {
        id: 'kick_bottle',
        label: '一脚踹飞矿泉水瓶，径直冲进通道',
        description: '宣泄求战欲，但必上明天小报头版。',
        effectHint: '社媒话题激增，但信任与口碑受损',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, -8, log);
          deltaMedia(s, -5, log);
          deltaFollowers(s, 18000, log);
          return { summary: '水瓶在镜头前炸开水花，明天全城媒体都要讨论你的脾气了。', voice: 'tabloid', headline: `不满被换！${s.player.name} 怒踹水瓶黑脸离场`, tags: ['冲突', '更衣室'] };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_groupchat_leak',
    category: 'locker_room',
    weight: 50,
    cooldownSeasons: 3,
    title: '私人吐槽群截图外泄',
    body: () => `有队友在朋友聚会时不小心把球队群聊里吐槽训练强度的表情包漏了出去，小报趁机炒作“更衣室公然反对主帅”。`,
    speakerName: '俱乐部新闻官',
    speakerRole: '紧急公关群',
    choices: [
      {
        id: 'laugh_it_off',
        label: '发一条训练大汗淋漓的自拍幽默化解',
        description: '用轻松自嘲瓦解危机。',
        effectHint: '媒体口碑与球迷好感双升',
        apply: (s, _rng, _ok, log) => {
          deltaMedia(s, 6, log);
          deltaFans(s, 6, log);
          deltaTrust(s, 3, log);
          return { summary: '幽默是最好的防弹衣，连主帅看了你的配文都忍不住乐了。' };
        },
      },
      {
        id: 'deny_strictly',
        label: '严肃发声斥责媒体断章取义',
        description: '护短队友，但容易延长热搜寿命。',
        effectHint: '更衣室支持上升，媒体口碑略降',
        apply: (s, _rng, _ok, log) => {
          deltaSupport(s, 6, log);
          deltaMedia(s, -3, log);
          return { summary: '队友们感谢你站出来挡箭，不过小报又缠着你炒了两天冷饭。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_veteran_birthday',
    category: 'locker_room',
    weight: 64,
    cooldownSeasons: 2,
    title: '老将生日宴与融冰时刻',
    body: () => `队内功勋老将过 33 岁生日，准备请全队吃烤肉。你正好有空，顺便挑一份礼物吗？`,
    speakerName: getMentorName,
    speakerRole: '寿星老将',
    choices: [
      {
        id: 'thoughtful_gift',
        label: '送上一瓶定制年份红酒，用心写上祝福卡片',
        description: '小钱办大事，稳固更衣室元老关系。',
        effectHint: '元老派关系与更衣室支持大增',
        apply: (s, _rng, _ok, log) => {
          deltaMoney(s, -2500, log);
          deltaFaction(s, 'veterans', 10, log);
          deltaSupport(s, 5, log);
          return { summary: '老将眼睛都亮了，当场举杯宣布：“以后在场上谁欺负这小子，先过我这一关！”' };
        },
      },
      {
        id: 'attend_simple',
        label: '准时到场献唱祝福歌，保持轻盈氛围',
        description: '不破费也能收获满满欢笑。',
        effectHint: '士气与更衣室支持提升',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 6, log);
          deltaSupport(s, 4, log);
          return { summary: '一屋子人在笑声里唱跑了调，凝聚力悄然升温。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_music_dj',
    category: 'locker_room',
    weight: 58,
    cooldownSeasons: 2,
    title: '谁来掌控更衣室音响？',
    body: () => `赛前更衣室里，摇滚党、拉丁电音派和嘻哈小组为蓝牙音响连接权争得面红耳赤。所有人突然把手机递给了你。`,
    speakerName: '全体队友',
    speakerRole: '赛前更衣室',
    choices: [
      {
        id: 'anthem_mix',
        label: '放出俱乐部经典队歌混音点燃全场',
        description: '绝对不会出错的团结神曲！',
        effectHint: '士气、球迷好感与三大派系共同微涨',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 7, log);
          deltaFaction(s, 'academy', 3, log);
          deltaFaction(s, 'foreign', 3, log);
          deltaFaction(s, 'veterans', 3, log);
          return { summary: '前奏刚响全屋就跟着敲起储物柜——这就是赢球的氛围！' };
        },
      },
      {
        id: 'quiet_focus',
        label: '提议关小音量，保持五分钟静音专注',
        description: '把躁动收束为刺刀见红的冷静。',
        effectHint: '冷静与竞技状态提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaSharpness(s, 4, log);
          return { summary: '短暂的沉默后，每个人的眼神都锐利了起来。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_lr_defeat_blame',
    category: 'locker_room',
    weight: 66,
    cooldownSeasons: 2,
    condition: (s) => getRecentFormCount(s).losses >= 2,
    title: '连败后的更衣室互相甩锅',
    body: () => `又一场苦涩的失利。后卫嫌前锋不回防，前锋怪中场不直塞，空气里弥漫着火药味。`,
    speakerName: '全队',
    speakerRole: '赛后更衣室',
    choices: [
      {
        id: 'take_blame',
        label: '主动站出来：“丢球我有责任，下次我跑得更狠”',
        description: '率先揽责能立刻止住互相指责的恶循环。',
        effectHint: '领导力与更衣室支持大幅提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'leadership', 3, log);
          deltaSupport(s, 9, log);
          deltaTrust(s, 5, log);
          return { summary: '屋里瞬间安静了下来。几名队友羞愧地低下头，开始认真反思自己的失误。' };
        },
      },
      {
        id: 'cool_exit',
        label: '默默洗完澡离开，不参与无意义争吵',
        description: '拒绝情绪内耗，回家看录像找答案。',
        effectHint: '情绪控制提升，竞技状态小增',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'temperament', 2, log);
          deltaSharpness(s, 3, log);
          return { summary: '有些火气，发在场下只会越烧越旺；不如留到下一场反击。' };
        },
      },
    ],
  }),

  // ---------- Manager (10) ----------
  makeDynamicEvent({
    id: 'dyn_mg_winter_ultimatum',
    category: 'manager',
    weight: 85,
    cooldownSeasons: 2,
    condition: (s) => isWinterWindow(s.week) && getStartRatio(s) < 0.35 && !s.player.medical.activeInjury,
    title: '冬窗逼宫：我要知道自己的未来',
    body: (s) => `一月转会窗已经开启，你前半程的健康出勤率不低，却总在替补席上看比赛。今天敲开 ${getManagerName(s)} 的办公室门，是时候谈谈下半季的承诺了。`,
    speakerName: getManagerName,
    speakerRole: (s) => `${getClubShortName(s)} 主教练`,
    choices: [
      {
        id: 'demand_loan',
        label: '礼貌提出：“若没有机会，请放我冬窗租借出去”',
        description: '用成长逻辑说服教练，争取正当出场通道。',
        prob: (s) => calcTrustProb(s, 0.52),
        effectHint: '成功获谅解并解锁主动权，失败可能被冷落',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaMorale(s, 6, log);
            deltaMental(s, 'ambition', 2, log);
            s.player.lockerRoom.promiseTracker.justifiedTransferUnlocked = true;
            log.push('解锁正当离队诉求');
            return { summary: '主帅叹了口气点头：“行，我会和总监沟通，不耽误你的成长。”', voice: 'official', headline: `${s.player.name} 与俱乐部达成沟通，冬窗不排除租借离队`, tags: ['冬窗', '出场'] };
          }
          deltaTrust(s, -6, log);
          return { summary: '主帅冷脸拒绝：“球队需要板凳厚度，别动歪心思。”' };
        },
      },
      {
        id: 'fight_for_spot',
        label: '立下军令状：“再给我一个月，我会抢回首发”',
        description: '激发主帅欣赏，拼一次队内逆袭。',
        effectHint: '主帅信任、决心与竞技状态提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 7, log);
          deltaMental(s, 'determination', 3, log);
          deltaSharpness(s, 5, log);
          return { summary: '你的骨气打动了他：“好，周三杯赛你首发，抓不抓得住看你自己。”' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_new_position',
    category: 'manager',
    weight: 60,
    cooldownSeasons: 3,
    title: '主帅要求你临时客串新位置',
    body: (s) => `球队遭遇伤病潮，${getManagerName(s)} 把你叫到战术板前，希望你在未来两周客串一个陌生的战术角色，替团队渡过难关。`,
    speakerName: getManagerName,
    speakerRole: '战术简报室',
    choices: [
      {
        id: 'accept_shift',
        label: '“球队需要我踢哪，我就去哪”',
        description: '绝对团队球员，赢得极高信任。',
        effectHint: '主帅信任、更衣室支持大涨，战术理解提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 10, log);
          deltaSupport(s, 6, log);
          deltaCoreAttr(s, 'passing', 1, log);
          return { summary: '你的万金油精神赢得了教练组全员起立称赞。' };
        },
      },
      {
        id: 'express_concern',
        label: '委婉提醒客串可能削弱自己的拿手发挥',
        description: '保护个人数据与状态，但略显自我。',
        effectHint: '主帅信任微降，自身数据定位稳固',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, -4, log);
          deltaMental(s, 'ambition', 2, log);
          return { summary: '主帅点点头表示理解，但目光很快转向了旁边的替补。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_praise_streak',
    category: 'manager',
    weight: 68,
    cooldownSeasons: 2,
    condition: (s) => getRecentFormCount(s).wins >= 3,
    title: '连胜期间主帅突然变阵降温',
    body: (s) => `球队刚豪取连胜，全城媒体都在吹捧夺冠热门，但 ${getManagerName(s)} 却在训练场上狠狠掐断了放松情绪，加练了一整套保守防守套路。`,
    speakerName: getManagerName,
    speakerRole: '训练场中圈',
    choices: [
      {
        id: 'echo_caution',
        label: '公开响应主帅：“我们还没赢得任何东西”',
        description: '成为教练最信任的场上传声筒。',
        effectHint: '主帅信任、冷静与职业素养大增',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 7, log);
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '沉稳的发言压住了更衣室的飘飘然，连胜底气反而更足了。' };
        },
      },
      {
        id: 'keep_swagger',
        label: '保留进攻自信，享受连胜势头',
        description: '趁热打铁继续燃烧状态。',
        effectHint: '士气与球迷好感大增',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 8, log);
          deltaFans(s, 6, log);
          return { summary: '足球有时候就是一口气——你希望全队继续昂着头横扫对手！' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_defense_critique',
    category: 'manager',
    weight: 62,
    cooldownSeasons: 2,
    title: '被点名批评回防不够积极',
    body: (s) => `战术课上，${getManagerName(s)} 盯着大屏幕上的回追速度表，直接点了你的名：“丢球后五秒反抢，你不能永远等队友给你擦屁股。”`,
    speakerName: getManagerName,
    speakerRole: '录像分析室',
    choices: [
      {
        id: 'extra_trackback',
        label: '承诺下场提升压迫频次与防守覆盖',
        description: '积极补短板，赢回信任。',
        effectHint: '防守属性与主帅信任提升',
        apply: (s, _rng, _ok, log) => {
          deltaCoreAttr(s, 'defending', 1, log);
          deltaTrust(s, 7, log);
          deltaMental(s, 'workRate', 2, log);
          return { summary: '下一次训练课你成了反抢最拼的人，助教笑称“你像换了块电池”。' };
        },
      },
      {
        id: 'conserve_energy',
        label: '解释需要保留体能用在反击冲刺',
        description: '逻辑合理，但需要靠进球数据说话。',
        effectHint: '保留体能，信任略微承压',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 4, log);
          deltaTrust(s, -3, log);
          return { summary: '主帅没有立刻反驳，只是冷冷扔下一句：“那下场给我把机会踢进去。”' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_assistant_tip',
    category: 'manager',
    weight: 62,
    cooldownSeasons: 2,
    title: '助教递来的选人风向标',
    body: () => `第一助教在食堂盛汤时低声提醒你：“老板最近嫌球队中前场传球太拖沓，谁在合练里一脚出球最快，下周末就轮到谁首发。”`,
    speakerName: '球队第一助教',
    speakerRole: '训练基地餐厅',
    choices: [
      {
        id: 'one_touch_drill',
        label: '立刻加练一脚触球配合',
        description: '精准投其所好，抢占战术先机。',
        effectHint: '传球、竞技状态与主帅信任提升',
        apply: (s, _rng, _ok, log) => {
          deltaCoreAttr(s, 'passing', 1, log);
          deltaSharpness(s, 5, log);
          deltaTrust(s, 5, log);
          return { summary: '第二天的抢圈课上你的出球节奏快到惊人，主帅频频点头记录。' };
        },
      },
      {
        id: 'stick_routine',
        label: '按原定计划循序渐进',
        description: '避免临阵打乱自身舒适区。',
        effectHint: '体能稳固，保持心态平稳',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 5, log);
          return { summary: '你坚持了自己的节奏，相信实力最终会说明一切。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_sacking_rumor',
    category: 'manager',
    weight: 56,
    cooldownSeasons: 3,
    condition: (s) => getLeaguePosition(s) >= 12 || getRecentFormCount(s).losses >= 3,
    title: '主帅下课传闻中的更衣室表态',
    body: (s) => `球队战绩滑坡，${getManagerName(s)} 的帅位摇摇欲坠。记者追问球员们是否依然信任主帅，你的态度将被无限放大。`,
    speakerName: '场边媒体',
    speakerRole: '训练基地外',
    choices: [
      {
        id: 'back_boss',
        label: '公开力挺主帅：“问题在我们球员身上”',
        description: '患难见真情，可能收获一位永远记得你的恩师。',
        effectHint: '主帅信任飙升，媒体称赞有情有义',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 14, log);
          deltaMedia(s, 6, log);
          deltaMental(s, 'loyalty', 3, log);
          return { summary: `${getManagerName(s)} 看到采访后眼眶微红，私下拍着你的肩说：“我记住今天的话了。”`, voice: 'official', headline: `${s.player.name} 公开力挺帅位摇晃的 ${getManagerName(s)}`, tags: ['主帅', '忠诚'] };
        },
      },
      {
        id: 'neutral_statement',
        label: '官方答复：“决定权在董事会，我们专注比赛”',
        description: '绝不赌上自己的未来，稳妥避开站队风险。',
        effectHint: '职业素养与冷静保持平稳',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaTrust(s, -2, log);
          return { summary: '你滴水不漏地绕开了风暴眼，无论谁坐镇教练席都不会记恨你。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_heavy_defeat_tape',
    category: 'manager',
    weight: 56,
    cooldownSeasons: 2,
    condition: (s) => getRecentFormCount(s).losses >= 2,
    title: '客场惨败后的清晨加练',
    body: (s) => `昨夜客场失利后大巴清晨才回到基地。${getManagerName(s)} 却取消了假期，要求全队立刻上场跑十组折返。`,
    speakerName: getManagerName,
    speakerRole: '基地阴雨早晨',
    choices: [
      {
        id: 'lead_runs',
        label: '咬牙跑在最前面，带头扛过惩罚',
        description: '铁血态度感染全队，但也消耗不少体能。',
        effectHint: '信任、决心与更衣室支持大增，体能下降',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 9, log);
          deltaSupport(s, 6, log);
          deltaMental(s, 'determination', 3, log);
          deltaCondition(s, -8, log);
          return { summary: '你第一个冲过终点线喘着粗气，全队的颓气被这场大雨彻底冲刷掉了。' };
        },
      },
      {
        id: 'pace_self',
        label: '控制配速，保护肌肉别在高疲劳期拉伤',
        description: '科学避险，毕竟受伤对球队损失更大。',
        effectHint: '体能受损较小，主帅略微不悦',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, -2, log);
          deltaTrust(s, -3, log);
          return { summary: '你稳稳跑完了全部距离，身体报警灯没有亮起。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_help_new_signing',
    category: 'manager',
    weight: 60,
    cooldownSeasons: 3,
    title: '主帅托你照看刚加盟的年轻外援',
    body: (s) => `球队刚签下一名语言不通的新援，${getManagerName(s)} 觉得你性格靠谱，拜托你带他熟悉城市和训练节奏。`,
    speakerName: getManagerName,
    speakerRole: '训练场边',
    choices: [
      {
        id: 'warm_welcome',
        label: '当好东道主，带他吃地道的本地餐馆',
        description: '人脉与外援派关系双丰收。',
        effectHint: '外援派、更衣室支持与信任大幅提升',
        apply: (s, _rng, _ok, log) => {
          deltaFaction(s, 'foreign', 9, log);
          deltaSupport(s, 5, log);
          deltaTrust(s, 5, log);
          return { summary: '新援迅速融入了体系，场下更是把你当成了最信赖的哥哥。' };
        },
      },
      {
        id: 'training_only',
        label: '只在战术课上帮他翻译跑位要领',
        description: '公事公办，留出自己的私人恢复时间。',
        effectHint: '主帅信任与体能微升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 3, log);
          deltaCondition(s, 3, log);
          return { summary: '高效且分寸得体，你们的场上配合迅速成型。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_tactical_freedom',
    category: 'manager',
    weight: 64,
    cooldownSeasons: 2,
    condition: (s) => s.player.ovr >= 74,
    title: '申请前场自由开火权',
    body: () => `最近两场你觉得自己的脚感烫得发紫，决定在赛前讨论中向教练争取更多内切与自由换位的权限。`,
    speakerName: getManagerName,
    speakerRole: '赛前布置会',
    choices: [
      {
        id: 'ask_free_role',
        label: '用最近的高分数据申请战术自由度',
        description: '如果教练信任你，你将彻底起飞。',
        prob: (s) => calcTrustProb(s, 0.56),
        effectHint: '成功获自由度加成，竞技状态与射门/传球手感拉满',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaSharpness(s, 8, log);
            deltaMorale(s, 7, log);
            return { summary: '主帅笑着画了个自由箭标：“好，你来决定什么时候撕开肋部。”' };
          }
          deltaTrust(s, -3, log);
          return { summary: '教练摇摇头要求你严格留在阵型格子内，个人灵气暂时被收束了。' };
        },
      },
      {
        id: 'obey_grid',
        label: '先严格执行阵型纪律，等机会来临',
        description: '稳妥积攒教练的绝对信赖。',
        effectHint: '主帅信任稳定提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 5, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '教练组满意地将你列为体系执行度最高的范本。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_mg_pep_talk_request',
    category: 'manager',
    weight: 58,
    cooldownSeasons: 3,
    condition: (s) => s.player.lockerRoom.tier === 'core_leader' || s.player.lockerRoom.tier === 'captain' || s.player.mental.leadership >= 68,
    title: '关键战前的更衣室发言权',
    body: (s) => `决战前夕，${getManagerName(s)} 画完最后一个定位球站位后，把记号笔放回桌沿，转身看向你：“最后三分钟，交给球员自己说话。”`,
    speakerName: getManagerName,
    speakerRole: '出征更衣室',
    choices: [
      {
        id: 'fire_speech',
        label: '激昂怒吼，点燃全队求胜欲',
        description: '让每个人像战士一样冲进通道。',
        effectHint: '士气、领导力与更衣室支持大幅飙升',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 11, log);
          deltaSupport(s, 7, log);
          deltaMental(s, 'leadership', 2, log);
          return { summary: '最后一声击掌几乎震碎天花板，每个人眼里都燃着火！' };
        },
      },
      {
        id: 'calm_speech',
        label: '轻声叮嘱细节，消除全队紧张感',
        description: '稳如泰山的领航气质。',
        effectHint: '冷静与竞技状态显著提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 3, log);
          deltaSharpness(s, 7, log);
          return { summary: '你让几个紧绷的年轻队友重新找回了呼吸节奏。' };
        },
      },
    ],
  }),

  // ---------- Media (11) ----------
  makeDynamicEvent({
    id: 'dyn_md_nightclub_photo',
    category: 'media',
    weight: 58,
    cooldownSeasons: 3,
    title: '小报夜店偷拍公关危机',
    body: () => `《太阳八卦报》凌晨扔出一组模糊照片，称你在赛前两晚现身市中心夜店至两点。其实那只是朋友生日的普通露台餐会，但舆论已经炸开了锅。`,
    speakerName: '私人公关 / 经纪人',
    speakerRole: '紧急电话',
    choices: [
      {
        id: 'pr_clarify',
        label: '晒出消费小票与九点回家打卡，精准反击',
        description: '有理有据打脸八卦小报。',
        prob: (s) => clamp(0.55 + s.player.finance.privateStaff.prTeamLevel * 0.12, 0.5, 0.92),
        effectHint: '成功大涨口碑与球迷支持，失败仍被纠缠',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaMedia(s, 8, log);
            deltaFans(s, 6, log);
            return { summary: '铁证一出，八卦报灰溜溜删帖道歉，评论区全在夸你清醒自律。', voice: 'tabloid', headline: `反转！${s.player.name} 晒铁证打脸偷拍谣言，舆论风向彻底逆转`, tags: ['公关', '舆论'] };
          }
          deltaMedia(s, -5, log);
          deltaFans(s, -4, log);
          return { summary: '小报反咬你“急于自证心虚”，这场口水战让你白白消耗了不少精力。' };
        },
      },
      {
        id: 'silence_pitch',
        label: '不理狗仔，用下一场跑动数据回击',
        description: '最古典也最硬气的球星法则。',
        effectHint: '主帅信任微升，球迷略微担心',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 4, log);
          deltaFans(s, -3, log);
          deltaMental(s, 'composure', 2, log);
          return { summary: '你的沉默压住了无聊的炒作，但大家都等着看你周末的体能表现。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_social_like',
    category: 'media',
    weight: 58,
    cooldownSeasons: 2,
    title: '社媒手滑点赞秒删风波',
    body: () => `深夜刷手机时你一不小心点赞了一条质疑球队战术的粉丝评论，虽然三秒内火速取消，但手快的网友已经截图发遍了全网！`,
    speakerName: getAgentName,
    speakerRole: '紧急微信',
    choices: [
      {
        id: 'honest_oops',
        label: '坦率自嘲：“大半夜眼睛花点错了，绝对支持球队！”',
        description: '抢占笑点就能立刻化解猜忌。',
        effectHint: '社媒粉丝增长，危机圆满落地',
        apply: (s, _rng, _ok, log) => {
          deltaFollowers(s, 14000, log);
          deltaTrust(s, 2, log);
          deltaMedia(s, 4, log);
          return { summary: '网友被你的真实反应逗乐了，梗图刷了一天就翻篇了。' };
        },
      },
      {
        id: 'blame_hack',
        label: '推说“账号被盗”，发布严肃声明',
        description: '老套借口，懂行的球迷反而觉得假。',
        effectHint: '球迷好感微降，主帅略带怀疑',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, -5, log);
          deltaTrust(s, -4, log);
          return { summary: '“又被盗号了？”评论区一阵无情的嘲讽。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_pundit_jab',
    category: 'media',
    weight: 64,
    cooldownSeasons: 2,
    title: '名宿专栏点名敲打“飘了”',
    body: () => `一位以毒舌著称的电视台名宿在专栏里点名批评你：“天赋确实不错，但踢球花哨动作太多，远没有达到外界吹捧的高度。”`,
    speakerName: '知名电视台名宿',
    speakerRole: '赛后点评节目',
    choices: [
      {
        id: 'humble_accept',
        label: '公开回应：“感谢前辈提醒，我会看录像改进”',
        description: '大格局回击反而让名宿哑口无言。',
        effectHint: '媒体口碑与职业素养大增',
        apply: (s, _rng, _ok, log) => {
          deltaMedia(s, 9, log);
          deltaMental(s, 'professionalism', 2, log);
          deltaMental(s, 'temperament', 2, log);
          return { summary: '名宿下一期节目果然态度大转弯，称赞你“虚心程度远超同龄人”。' };
        },
      },
      {
        id: 'clap_back',
        label: '幽默回怼：“他那个年代节奏慢，现在不一样了”',
        description: '流量爆炸，但可能激怒一帮老派球迷。',
        effectHint: '社媒粉丝暴涨，媒体口碑小幅承压',
        apply: (s, _rng, _ok, log) => {
          deltaFollowers(s, 30000, log);
          deltaMedia(s, -4, log);
          deltaMorale(s, 5, log);
          return { summary: '这句回怼瞬间引爆年轻球迷社群，话题热度直冲榜首！' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_doc_crew',
    category: 'media',
    weight: 55,
    cooldownSeasons: 3,
    title: '纪录片剧组请求贴身跟拍一周',
    body: () => `一家知名流媒体想为本赛季拍摄更衣室幕后纪录片，开出了不菲的配合费，希望在你家里和基地放机位跟拍。`,
    speakerName: '纪录片导演',
    speakerRole: '制片邀约',
    choices: [
      {
        id: 'accept_doc',
        label: '答应跟拍，借机打造个人全球影响力',
        description: '丰厚商业收益与粉丝暴涨，但稍微分心。',
        effectHint: '存款与社媒粉丝大增，体能/专注略有消耗',
        apply: (s, _rng, _ok, log) => {
          deltaMoney(s, 45000, log);
          deltaFollowers(s, 42000, log);
          deltaCondition(s, -4, log);
          return { summary: '镜头前的松弛感为你圈了一大波海外粉丝，商业价值水涨船高。', voice: 'official', headline: `揭秘幕后！${s.player.name} 个人纪录片特辑即将上线`, tags: ['商业', '媒体'] };
        },
      },
      {
        id: 'decline_doc',
        label: '礼貌婉拒，保持训练与生活边界',
        description: '纯粹的足球人哲学，赢得主帅点赞。',
        effectHint: '主帅信任与职业素养提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 6, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '“球场之外越安静，球场之内越危险。”教练对你愈发放心。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_podcast_slip',
    category: 'media',
    weight: 56,
    cooldownSeasons: 2,
    title: '做客热门播客，主持人抛出刁钻快问快答',
    body: () => `录音棚氛围轻松，主持人突然坏笑着抛出灵魂拷问：“如果要选一位联赛里最难缠的后卫和一位最欣赏的教练，你会选谁？”`,
    speakerName: '足球播客主播',
    speakerRole: '录制现场',
    choices: [
      {
        id: 'praise_boss',
        label: '毫不犹豫盛赞自家主帅和队内老将',
        description: '高情商满分答案，皆大欢喜。',
        effectHint: '主帅信任与更衣室支持稳升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 6, log);
          deltaSupport(s, 4, log);
          deltaFollowers(s, 10000, log);
          return { summary: '一段剪辑在社交媒体疯传，队友们在评论区排队点赞。' };
        },
      },
      {
        id: 'speak_honest',
        label: '坦诚说出一位豪门名帅的名字',
        description: '真心话最容易被解读为转会示好。',
        effectHint: '声望小增，但球迷可能略微敏感',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 3, log);
          deltaFans(s, -4, log);
          return { summary: '果然，切片刚发出来就有球迷担忧你是不是心猿意马了。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_ballboy_jersey',
    category: 'media',
    weight: 66,
    cooldownSeasons: 2,
    title: '雨战终场，冻得发抖的小球童',
    body: () => `倾盆大雨中的终场哨响起，场边一名十岁小球童浑身湿透却依然冲你用力鼓掌。`,
    speakerName: '场边小球童',
    speakerRole: '角旗区边线',
    choices: [
      {
        id: 'give_shirt',
        label: '脱下自己的落场球衣披在他肩上并合影',
        description: '最纯粹的足球温度，瞬间暖哭全网。',
        effectHint: '球迷好感、媒体口碑与粉丝大幅暴涨',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 12, log);
          deltaMedia(s, 9, log);
          deltaFollowers(s, 25000, log);
          deltaMental(s, 'loyalty', 2, log);
          return { summary: '小球童捂着球衣愣在原地随即放声大哭——这张照片成了本轮联赛最温暖的封面。', voice: 'ultras', headline: `暖心一幕！${s.player.name} 雨战脱衣赠予小球童刷屏全网`, tags: ['球迷', '温情'] };
        },
      },
      {
        id: 'high_five',
        label: '热情击掌致意，匆匆跑回更衣室避寒',
        description: '避免着凉感冒影响下周比赛。',
        effectHint: '体能稳固，球迷好感微增',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 4, log);
          deltaFans(s, 3, log);
          return { summary: '小球童开心地挥着手，你也及时冲上了热水澡防止感冒。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_mixzone_trap',
    category: 'media',
    weight: 60,
    cooldownSeasons: 2,
    title: '混合采访区的裁判判罚陷阱',
    body: () => `刚结束的比赛出现了一次争议点球判罚。记者把麦戳到你嘴边：“你觉得裁判今晚是不是偏袒对手？”`,
    speakerName: '直播记者',
    speakerRole: '混合采访区',
    choices: [
      {
        id: 'dodge_ref',
        label: '“裁判工作很难，我们更该检讨自己没早点杀死比赛”',
        description: '躲开足协罚款和口水战，展现大将气度。',
        effectHint: '媒体口碑与职业素养大增',
        apply: (s, _rng, _ok, log) => {
          deltaMedia(s, 7, log);
          deltaMental(s, 'professionalism', 2, log);
          deltaFans(s, 3, log);
          return { summary: '巧妙拆雷！连足协官员都在内部通气会上肯定了你的克制。' };
        },
      },
      {
        id: 'slam_ref',
        label: '怒批：“每个盲人都能看清那是个误判！”',
        description: '极度解压，球迷叫好，但可能吃一张罚单。',
        effectHint: '球迷好感大增，但可能罚款损口碑',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 9, log);
          deltaMoney(s, -15000, log);
          deltaMedia(s, -5, log);
          return { summary: '球迷封你为“嘴替英雄”，但三天后一张 €15K 的纪律委员会罚单寄到了俱乐部。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_award_campaign',
    category: 'media',
    weight: 60,
    cooldownSeasons: 3,
    condition: (s) => s.player.ovr >= 78 && s.player.currentSeasonStats.avgRating >= 7.0,
    title: '权威杂志邀约年度评选专访',
    body: () => `本赛季你的表现惊艳四座，一家顶级足球杂志邀请你拍摄封面故事，为年底个人奖项提前造势。`,
    speakerName: '杂志主编',
    speakerRole: '专访邀约',
    choices: [
      {
        id: 'shoot_cover',
        label: '精心配合拍摄，大方畅谈个人雄心',
        description: '提升全球媒体能见度与商业吸引力。',
        effectHint: '声望、媒体口碑与粉丝大幅提升',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 6, log);
          deltaMedia(s, 7, log);
          deltaFollowers(s, 35000, log);
          return { summary: '封面一经发布立刻售罄，你正式踏入了世界级讨论的圈层！', voice: 'tactical', headline: `封面专访：${s.player.name} 如何跻身顶级球星行列`, tags: ['荣誉', '媒体'] };
        },
      },
      {
        id: 'credit_team',
        label: '把聚光灯让给团队：“先帮球队拿冠军再说”',
        description: '谦逊姿态赢得更衣室由衷敬佩。',
        effectHint: '更衣室支持、主帅信任与球迷好感大增',
        apply: (s, _rng, _ok, log) => {
          deltaSupport(s, 8, log);
          deltaTrust(s, 5, log);
          deltaFans(s, 6, log);
          return { summary: '杂志标题最终改成了《团队至上》，你的格局折服了所有读者。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_forum_rumor',
    category: 'media',
    weight: 56,
    cooldownSeasons: 2,
    title: '死忠论坛热帖造谣你“训练偷懒”',
    body: () => `一个自称“基地知情人”的匿名账号在球迷论坛发帖称你最近沉迷游戏、训练迟到，帖子已被顶上热榜。`,
    speakerName: '球迷协会干事',
    speakerRole: '私信提醒',
    choices: [
      {
        id: 'post_gps',
        label: '晒出本周训练跑动热力图，优雅辟谣',
        description: '用硬核数据让造谣者无地自容。',
        effectHint: '球迷好感与媒体口碑大幅反弹',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 8, log);
          deltaMedia(s, 6, log);
          return { summary: '实锤打脸！帖主连夜删号跑路，粉丝纷纷在下面刷起了“对不起大哥”。' };
        },
      },
      {
        id: 'ignore_trolls',
        label: '一笑了之，绝不跟键盘侠耗费心神',
        description: '专注球场才是最高级的傲慢。',
        effectHint: '冷静与情绪控制提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'temperament', 2, log);
          return { summary: '谣言在几天后自行烟消云散，你的内心毫无波澜。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_rival_press_jab',
    category: 'media',
    weight: 58,
    cooldownSeasons: 2,
    title: '客队当地媒体赛前讽刺你的身价',
    body: (s) => `下轮客战前，对手城市的报纸登出大标题嘲讽：“${s.player.name} 根本不值现在的身价，周末让我们的铁卫教他做人。”`,
    speakerName: '对手地方报',
    speakerRole: '赛前头条',
    choices: [
      {
        id: 'cut_clipping',
        label: '把报纸剪下来贴在自己储物柜上',
        description: '化作最纯粹的赛场复仇燃料！',
        effectHint: '决心、士气与竞技状态飙升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'determination', 3, log);
          deltaMorale(s, 8, log);
          deltaSharpness(s, 6, log);
          return { summary: '队友路过瞥见那张剪报，纷纷露出了心领神会的坏笑。' };
        },
      },
      {
        id: 'brush_off',
        label: '随手扔进垃圾桶：“连看的价值都没有”',
        description: '保持松弛，不被对方牵着鼻子走。',
        effectHint: '冷静提升，保持平稳心态',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          return { summary: '真正的高手从不需要靠对手的口水来给自己点火。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_md_kid_letter',
    category: 'media',
    weight: 62,
    cooldownSeasons: 3,
    title: '手绘歪扭画作的球迷来信',
    body: (s) => `俱乐部前台转交了一封带着蜡笔画的信，一个刚做完手术的小球迷写道：“我康复后也想踢 ${getPositionLabel(s)}，你能给我签个名吗？”`,
    speakerName: '俱乐部邮收室',
    speakerRole: '球迷来信',
    choices: [
      {
        id: 'visit_gift',
        label: '亲手回信并寄去全队签名球衣与比赛票',
        description: '用善意守护一个少年的足球梦。',
        effectHint: '球迷好感、士气与声望提升',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 10, log);
          deltaMorale(s, 9, log);
          deltaReputation(s, 3, log);
          return { summary: '孩子母亲后来发了一张照片：他穿着你的球衣第一次重新走上了草坪。' };
        },
      },
    ],
  }),

  // ---------- Agent (9) ----------
  makeDynamicEvent({
    id: 'dyn_ag_push_transfer',
    category: 'agent',
    weight: 66,
    cooldownSeasons: 2,
    condition: (s) => s.player.agent.greed >= 55 || isSummerWindow(s.week) || isWinterWindow(s.week),
    title: '经纪人深夜怂恿逼宫转会',
    body: (s) => `你的经纪人 ${getAgentName(s)} 打来长途电话，声音充满蛊惑：“你现在处于上升期，呆在 ${getClubShortName(s)} 太亏了！只要你递交一纸转会申请，我保证给你谈下一份涨薪一半的肥约！”`,
    speakerName: getAgentName,
    speakerRole: '经纪人电话',
    choices: [
      {
        id: 'stay_loyal',
        label: '冷静否决：“现在走太早，我还要在这里拿荣誉”',
        description: '守住节奏不被佣金逻辑绑架。',
        effectHint: '忠诚、球迷好感与主帅信任提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'loyalty', 3, log);
          deltaFans(s, 6, log);
          deltaTrust(s, 4, log);
          deltaAgentRel(s, -4, log);
          return { summary: `${getAgentName(s)} 叹气挂断了电话，但你心里很踏实——职业生涯的舵盘必须握在自己手里。` };
        },
      },
      {
        id: 'green_light',
        label: '让他悄悄打听其他豪门意向，先不撕破脸',
        description: '兼顾体面与市场触角，随时保持跃迁准备。',
        effectHint: '经纪人默契与野心提升',
        apply: (s, _rng, _ok, log) => {
          deltaAgentRel(s, 8, log);
          deltaMental(s, 'ambition', 2, log);
          return { summary: '“聪明！”经纪人压低声音，“我只放风给真正的买家。”' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_scout_stands',
    category: 'agent',
    weight: 66,
    cooldownSeasons: 2,
    condition: (s) => s.player.ovr >= 70,
    title: '豪门球探连续三场现身看台',
    body: (s) => `赛前热身时 ${getAgentName(s)} 发来短信：“看台西区第三排，坐着 ${getSuitorClub(s).name} 的首席球探，专门记录你的无球跑动。”`,
    speakerName: getAgentName,
    speakerRole: '赛前短信',
    choices: [
      {
        id: 'show_best',
        label: '保持平常心，用团队串联证明实力',
        description: '越成熟越能赢得豪门总监的青睐。',
        effectHint: '冷静、竞技状态与声望稳定提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaSharpness(s, 6, log);
          deltaReputation(s, 4, log);
          return { summary: '你在球探笔记本上收获了满满几行红字评语——下次转会窗值得期待！' };
        },
      },
      {
        id: 'try_flashy',
        label: '摩拳擦掌，打算多秀几次个人单干绝技',
        description: '想一战惊艳全场，但可能失误偏多。',
        prob: (s) => calcOvrProb(s, 76, 0.48),
        effectHint: '成功粉丝与声望飙升，失败遭教练训斥',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaReputation(s, 7, log);
            deltaFollowers(s, 28000, log);
            return { summary: '两记令人惊叹的个人秀直接让球探提前合上了笔记本准备发邮件汇报！' };
          }
          deltaTrust(s, -5, log);
          return { summary: '太急于表现反而两次强突丢球，球探微微皱眉摇了摇头。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_superagent_pitch',
    category: 'agent',
    weight: 50,
    cooldownSeasons: 4,
    condition: (s) => s.player.ovr >= 75,
    title: '顶级鳄鱼经纪人的挖角晚宴',
    body: () => `足坛赫赫有名的超级经纪人托人邀你共进晚餐，暗示只要换到他的旗下，两年内保证把你运作进欧冠争冠豪门。`,
    speakerName: '超级经纪人代表',
    speakerRole: '私密晚宴',
    choices: [
      {
        id: 'stay_current',
        label: '礼貌婉拒，不忘初心力挺现任经纪人',
        description: '重情重义，现任经纪人将死心塌地为你卖命。',
        effectHint: '现任经纪人默契与忠诚暴涨',
        apply: (s, _rng, _ok, log) => {
          deltaAgentRel(s, 15, log);
          deltaMental(s, 'loyalty', 3, log);
          return { summary: `${getAgentName(s)} 听说后感动得差点说不出话：“我这辈子一定把你送上巅峰！”` };
        },
      },
      {
        id: 'keep_contact',
        label: '留一张私人名片，保持开放合作可能',
        description: '不轻易背叛，但也不把顶级人脉关在门外。',
        effectHint: '野心与声望微涨',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'ambition', 3, log);
          deltaReputation(s, 3, log);
          return { summary: '你在更高的商业棋盘上，悄悄给自己留了一手底牌。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_exotic_gold',
    category: 'agent',
    weight: 52,
    cooldownSeasons: 3,
    condition: (s) => s.player.ovr >= 72 || s.player.age >= 26,
    title: '海外金元联赛的试探性天价报价',
    body: () => `一份来自海外新兴土豪联赛的试探短信震动了你的手机：税后周薪暴涨数倍，但代价是远离欧洲主流舆论与金球奖视野。`,
    speakerName: getAgentName,
    speakerRole: '加密邮件',
    choices: [
      {
        id: 'dream_first',
        label: '“趁还能跑得动，荣誉比钞票更值钱”',
        description: '赢得主流足坛与球迷的由衷致敬。',
        effectHint: '声望、球迷好感与野心大增',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 6, log);
          deltaFans(s, 8, log);
          deltaMental(s, 'ambition', 3, log);
          return { summary: '你在诱惑面前守住了竞技纯粹性，主流媒体一片称赞。' };
        },
      },
      {
        id: 'ask_details',
        label: '让经纪人仔细核算税后收益与签约条款',
        description: '理性评估职业与家族未来的每一种可能。',
        effectHint: '经纪人默契提升，提前了解市场行情',
        apply: (s, _rng, _ok, log) => {
          deltaAgentRel(s, 7, log);
          deltaMoney(s, 15000, log);
          return { summary: '看清真实数字后，你对自己的商业议价权有了全新的认知。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_sponsor_shoot',
    category: 'agent',
    weight: 64,
    cooldownSeasons: 2,
    title: '商业拍摄与训练恢复撞期',
    body: () => `运动品牌赞助商突然要求你飞往邻国拍摄新战靴广告，承诺支付高额加急出场费，但往返折腾恰逢周中关键恢复日。`,
    speakerName: '品牌公关总监',
    speakerRole: '商业通告',
    choices: [
      {
        id: 'fly_shoot',
        label: '咬牙连夜飞去拍摄，赚下这笔快钱',
        description: '钱包鼓起来了，但双腿明显发沉。',
        effectHint: '存款与社媒粉丝大增，体能下降',
        apply: (s, _rng, _ok, log) => {
          deltaMoney(s, 55000, log);
          deltaFollowers(s, 22000, log);
          deltaCondition(s, -8, log);
          return { summary: '闪光灯拍到凌晨三点，支票很漂亮，但第二天清晨的小腿酸胀也很真实。' };
        },
      },
      {
        id: 'reschedule_shoot',
        label: '坚持赛程优先，要求改到休赛期再拍',
        description: '保护竞技状态与主帅好感。',
        effectHint: '主帅信任、体能与职业素养提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 5, log);
          deltaCondition(s, 4, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '赞助商虽然嘟囔了两句，但更加尊重你的专业底线。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_image_rights',
    category: 'agent',
    weight: 56,
    cooldownSeasons: 3,
    title: '俱乐部想回购你的部分肖像权',
    body: () => `俱乐部商务部提议一次性支付一笔不菲现金，换取你未来两年商业肖像权的额外分成。`,
    speakerName: '商务总监',
    speakerRole: '俱乐部办公楼',
    choices: [
      {
        id: 'take_cash',
        label: '欣然签约，落袋为安',
        description: '立刻获得丰厚流动资金。',
        effectHint: '存款显著增加',
        apply: (s, _rng, _ok, log) => {
          const payout = Math.max(40000, Math.round(s.player.contract.weeklyWageGross * 5));
          deltaMoney(s, payout, log);
          deltaAgentRel(s, 4, log);
          return { summary: '干脆利落落袋为安，私人团队和理财账户都宽裕了不少。' };
        },
      },
      {
        id: 'keep_rights',
        label: '拒绝出让，保留个人 IP 完整主权',
        description: '长期商业潜力更大。',
        effectHint: '声望与野心提升',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 3, log);
          deltaMental(s, 'ambition', 2, log);
          return { summary: '你看好自己未来的全球影响力，不愿过早贱卖个人品牌。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_release_clause_buzz',
    category: 'agent',
    weight: 54,
    cooldownSeasons: 3,
    condition: (s) => s.player.contract.releaseClauseAmount > 0,
    title: '解约金数额被媒体曝光',
    body: (s) => `不知哪家消息灵通的媒体把你合同里的解约金 ${formatMoney(s.player.contract.releaseClauseAmount)} 晒上了头版，豪门球迷瞬间开始盘算“值不值得直接砸钱带走”。`,
    speakerName: getAgentName,
    speakerRole: '晨间简报',
    choices: [
      {
        id: 'cool_down',
        label: '淡定回应：“数字不重要，我的重心只在球场”',
        description: '稳住更衣室和俱乐部情绪。',
        effectHint: '主帅信任与球迷好感提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 4, log);
          deltaFans(s, 5, log);
          return { summary: '冷静的一句话让转会谣言迅速降温，俱乐部上下松了一口气。' };
        },
      },
      {
        id: 'stoke_value',
        label: '幽默表示：“这说明我的努力被世界看到了”',
        description: '拉高商业存在感，迎接豪门目光。',
        effectHint: '声望与粉丝小涨',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 4, log);
          deltaFollowers(s, 18000, log);
          return { summary: '你自信的笑容被各家转会栏目反复播放。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_caught_rival_coffee',
    category: 'agent',
    weight: 48,
    cooldownSeasons: 3,
    title: '经纪人私会死敌总监被拍个正着',
    body: (s) => `一张偷拍照片疯传：你的经纪人竟在郊外咖啡馆与 ${getRivalClub(s).name} 的体育总监相谈甚欢！球迷论坛瞬间炸锅。`,
    speakerName: '愤怒的球迷代表',
    speakerRole: '基地门口',
    choices: [
      {
        id: 'clarify_immediately',
        label: '立刻声明只是经纪人谈旗下其他球员，自己毫不知情',
        description: '火速切割保全名誉。',
        effectHint: '球迷好感止损回升，经纪人略感尴尬',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 6, log);
          deltaTrust(s, 4, log);
          deltaAgentRel(s, -6, log);
          return { summary: '澄清及时而坚决，球迷渐渐平息了怒火。' };
        },
      },
      {
        id: 'say_nothing',
        label: '不做任何解释，任由传闻发酵',
        description: '显得神秘莫测，但对球迷关系打击不小。',
        effectHint: '球迷好感下跌，但引起市场关注',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, -9, log);
          deltaFollowers(s, 20000, log);
          return { summary: '看台上的怀疑眼神明显变多了——你需要一场大胜才能堵住流言。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ag_deadline_call',
    category: 'agent',
    weight: 60,
    cooldownSeasons: 2,
    condition: (s) => s.week === 9 || s.week === 30,
    title: '转会关窗最后 24 小时的压哨来电',
    body: () => `距离关窗只剩不到一天，经纪人的两部手机同时响个不停，甚至有球探问你愿不愿意随时拎包飞往机场体检。`,
    speakerName: getAgentName,
    speakerRole: '关窗日直播',
    choices: [
      {
        id: 'stay_put',
        label: '关机早睡：“这个窗口我哪儿也不去”',
        description: '安心备战下半程，稳住军心。',
        effectHint: '体能、主帅信任与球迷好感提升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 6, log);
          deltaFans(s, 6, log);
          deltaCondition(s, 4, log);
          return { summary: '喧嚣的关窗夜过去后，你以最专注的状态迎接了新一轮赛程。' };
        },
      },
      {
        id: 'keep_phone_on',
        label: '保持电话畅通，随时留意惊喜邀约',
        description: '刺激心跳，也许下一秒就是人生转折。',
        effectHint: '野心与经纪人默契提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'ambition', 2, log);
          deltaAgentRel(s, 6, log);
          return { summary: '转会窗最终落下帷幕，但你的名字已经深深写进了各家总监的备忘录里。' };
        },
      },
    ],
  }),

  // ---------- Personal (10) ----------
  makeDynamicEvent({
    id: 'dyn_ps_goal_drought',
    category: 'personal',
    weight: 76,
    cooldownSeasons: 2,
    condition: (s) => isOutfieldScorer(s) && getRecentFormCount(s).scorelessMatches >= 4,
    title: '连续球荒后的深夜自我怀疑',
    body: () => `已经连续好几场没能把球送进球网了。关上灯躺在床上，脑海里反复回放着那几次击中门柱和擦柱而出的瞬间，压力像潮水一样涌来。`,
    speakerName: (s) => s.player.name,
    speakerRole: '深夜日记',
    choices: [
      {
        id: 'extra_finishing',
        label: '明天加练 200 次基础推射找回肌肉记忆',
        description: '用汗水砸碎心魔，射门感觉终会回归。',
        prob: (s) => calcMentalProb(s, 'determination', 0.58),
        effectHint: '成功射门手感与竞技状态飙升',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaSharpness(s, 10, log);
            deltaMorale(s, 8, log);
            deltaCoreAttr(s, 'shooting', 1, log);
            return { summary: '第五十次推射撞网的清脆声响，终于把心里那块大石头震碎了！' };
          }
          deltaCondition(s, -5, log);
          deltaMorale(s, -3, log);
          return { summary: '腿有些发沉，你提醒自己球荒急不得，往往在不经意间才会破冰。' };
        },
      },
      {
        id: 'sports_psych',
        label: '约见运动心理专家做一次深度疏导',
        description: '科学卸下包袱，让心态重归轻松。',
        effectHint: '冷静与士气稳步回升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 3, log);
          deltaMorale(s, 9, log);
          return { summary: '“别去追赶进球，去做正确的那一次跑位。”你睡了一个久违的安稳觉。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_hot_streak',
    category: 'personal',
    weight: 68,
    cooldownSeasons: 2,
    condition: (s) => getRecentFormCount(s).wins >= 4,
    title: '火热状态下的心态降温剂',
    body: () => `连战连捷的你成了街边海报和咖啡馆闲聊的绝对主角，连出门买杯面包都会被路人围住求合影。`,
    speakerName: getMentorName,
    speakerRole: '训练场提醒',
    choices: [
      {
        id: 'stay_grounded',
        label: '关掉吹捧推送，继续把每一场当作决赛',
        description: '真正的巨星懂得在赞美声里保持清醒。',
        effectHint: '冷静、职业素养与竞技状态提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'professionalism', 2, log);
          deltaSharpness(s, 5, log);
          return { summary: '你删掉了几个吹捧最狠的账号，眼神比连胜之前更平静也更危险。' };
        },
      },
      {
        id: 'enjoy_moment',
        label: '大方拥抱球迷热情，享受职业巅峰快感',
        description: '顺势把关注度转化为影响力与自信。',
        effectHint: '士气、球迷好感与社媒粉丝大增',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 10, log);
          deltaFans(s, 7, log);
          deltaFollowers(s, 20000, log);
          return { summary: '踢球本来就该如此快乐！自信心爆棚的你感觉脚下生风。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_supercar_paparazzi',
    category: 'personal',
    weight: 54,
    cooldownSeasons: 3,
    condition: (s) => s.player.finance.lifestyleTier === 'luxury' || s.player.finance.lifestyleTier === 'extravagant',
    title: '限量超跑停在训练场外的非议',
    body: () => `你开着新提的炫彩跑车驶入基地，正好赶上球队上轮输球。外头举着手机的球迷表情微妙，小报马上配文“输球不影响享乐”。`,
    speakerName: '社交媒体评论区',
    speakerRole: '舆论风波',
    choices: [
      {
        id: 'switch_lowkey',
        label: '下周改开低调家用车通勤，用诚意安抚看台',
        description: '识趣收敛锋芒，快速止住恶评。',
        effectHint: '球迷好感与主帅信任回暖',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 8, log);
          deltaTrust(s, 4, log);
          return { summary: '球迷最在意的是态度——看到你低调下来，恶评很快就消退了。' };
        },
      },
      {
        id: 'own_it',
        label: '“合法收入买的车，我在场上拼满 90 分钟就够了”',
        description: '洒脱自信，赢得个性派年轻粉丝追捧。',
        effectHint: '社媒粉丝增加，传统球迷略微皱眉',
        apply: (s, _rng, _ok, log) => {
          deltaFollowers(s, 24000, log);
          deltaFans(s, -5, log);
          return { summary: '争议与流量并存，但下一场你必须拼出双倍跑动才能服众。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_charity_gala',
    category: 'personal',
    weight: 60,
    cooldownSeasons: 3,
    title: '社区儿童慈善基金会的邀请',
    body: () => `当地一家儿童足球公益组织想邀请你出任年度大使，并希望你捐出一笔启动资金帮贫困社区翻新五人制球场。`,
    speakerName: '公益基金会负责人',
    speakerRole: '慈善晚宴',
    choices: [
      {
        id: 'donate_big',
        label: '慷慨捐款并亲自出席揭幕仪式',
        description: '回馈社区最好的方式，名声与人心双赢。',
        effectHint: '球迷好感、媒体口碑与声望飙升，花费一笔存款',
        apply: (s, _rng, _ok, log) => {
          deltaMoney(s, -25000, log);
          deltaFans(s, 11, log);
          deltaMedia(s, 10, log);
          deltaReputation(s, 4, log);
          return { summary: '揭幕那天你和几十个孩子踢了一小时野球，笑容比赢下德比还灿烂。', voice: 'official', headline: `${s.player.name} 捐资翻新社区球场，获当地市民盛赞`, tags: ['公益', '形象'] };
        },
      },
      {
        id: 'attend_only',
        label: '免费出席剪彩并捐赠签名装备',
        description: '兼顾公益形象与财务稳健。',
        effectHint: '球迷好感与媒体口碑稳步上升',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 5, log);
          deltaMedia(s, 4, log);
          return { summary: '亲切的签名合影同样给孩子们带去了满满能量。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_family_stands',
    category: 'personal',
    weight: 64,
    cooldownSeasons: 2,
    title: '远道而来的家人现身看台',
    body: () => `赛前热身绕场时，你一眼在人群里看见了举着老旧围巾朝你拼命挥手的家人。他们坐了一夜火车，只为亲眼看你踢这九十分钟。`,
    speakerName: '看台上的家人',
    speakerRole: getStadiumName,
    choices: [
      {
        id: 'salute_family',
        label: '跑到场边拥抱他们，把这场比赛献给家人',
        description: '内心被滚烫的力量彻底填满。',
        effectHint: '士气、决心与竞技状态飙升',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 12, log);
          deltaMental(s, 'determination', 2, log);
          deltaSharpness(s, 6, log);
          return { summary: '胸口那股温热的力量驱散了所有疲惫——今天无论如何也要踢出一场代表作！' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_side_business',
    category: 'personal',
    weight: 50,
    cooldownSeasons: 3,
    condition: (s) => s.player.finance.balance >= 120000,
    title: '好友邀你入股网红餐厅与电竞战队',
    body: () => `老友拿着精美的商业计划书来找你，称稳赚不赔，只需要你掏 €60K 挂名站台即可分红。`,
    speakerName: '发小好友',
    speakerRole: '咖啡厅洽谈',
    choices: [
      {
        id: 'invest_risk',
        label: '豪爽入股，试试球场外的生意头脑',
        description: '机遇与陷阱并存，考验运气。',
        prob: () => 0.48,
        effectHint: '成功大赚一笔投资收益，失败亏损本金',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaMoney(s, 95000, log);
            deltaFollowers(s, 15000, log);
            return { summary: '开业即爆火！你不仅收回成本还大赚一笔，连队友都来问门道。' };
          }
          deltaMoney(s, -60000, log);
          deltaMorale(s, -5, log);
          return { summary: '经营不善叠加供应链爆雷，半年后黯然关张——职业球员还是专心踢球最靠谱。' };
        },
      },
      {
        id: 'say_no_invest',
        label: '婉拒投机，把资金交给稳健托管',
        description: '远离职业运动员常见的理财陷阱。',
        effectHint: '冷静提升，钱包安稳无虞',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaMoney(s, 10000, log);
          return { summary: '你躲过了一场潜在风波，稳健理财带来了一份踏实的利息。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_nutrition_upgrade',
    category: 'personal',
    weight: 60,
    cooldownSeasons: 3,
    title: '私人厨师推荐抗炎饮食方案',
    body: () => `随着赛程进入密集期，一位顶级运动营养师联系到你，提议定制专属碳水循环与抗炎食谱，但价格不菲。`,
    speakerName: '运动营养师',
    speakerRole: '体能优化咨询',
    choices: [
      {
        id: 'hire_chef',
        label: '果断采纳，向顶级自律球星看齐',
        description: '花钱买状态与更长的巅峰期。',
        effectHint: '体能、竞技状态与职业素养提升',
        apply: (s, _rng, _ok, log) => {
          deltaMoney(s, -12000, log);
          deltaCondition(s, 9, log);
          deltaSharpness(s, 6, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '一个月后你的体脂率创下生涯新低，第 85 分钟的冲刺依然轻盈。' };
        },
      },
      {
        id: 'club_canteen',
        label: '继续吃俱乐部食堂，省下这笔开支',
        description: '经济实惠，也不差多少。',
        effectHint: '体能小幅保持',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 3, log);
          return { summary: '俱乐部大厨的手艺其实也相当不错，简单自律同样有效。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_hometown_academy',
    category: 'personal',
    weight: 56,
    cooldownSeasons: 4,
    title: '重返童年起步的泥土球场',
    body: () => `休假抽空路过小时候练球的那片球场，破旧的球网还在风里晃荡，几个孩子光着脚追着一颗漏气的皮球笑声不断。`,
    speakerName: '启蒙老教练',
    speakerRole: '家乡球场',
    choices: [
      {
        id: 'join_kids',
        label: '换上旧球鞋，陪孩子们踢完夕阳下的一场球',
        description: '找回最初爱上足球的理由。',
        effectHint: '士气、决心与忠诚大幅回满',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 14, log);
          deltaMental(s, 'loyalty', 3, log);
          deltaMental(s, 'determination', 2, log);
          return { summary: '晚风吹过旧球场，你突然记起了那个纯粹快乐、不为合同和舆论发愁的自己。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_return_former_club',
    priority: 'A',
    category: 'personal',
    weight: 70,
    cooldownSeasons: 3,
    condition: (s) => {
      const former = getMatchedFormerClubReturn(s);
      return Boolean(former && !hasFormerClubReceptionTriggered(s, former.fixture.id));
    },
    title: (s) => {
      const former = getMatchedFormerClubReturn(s);
      return `客战前夜：重返 ${former?.name ?? '旧主'} 的宿命感`;
    },
    body: (s) => {
      const former = getMatchedFormerClubReturn(s);
      const isOathbreaker = s.player.imprints.some(
        (i) => i.id === 'oathbreaker' && (!former || i.clubId === former.id),
      );
      const stadiumText = former?.stadiumName ?? `${former?.name ?? '旧主'}主场`;
      const weekText = former ? `第${former.fixture.week}周客战` : '客战';
      return isOathbreaker
        ? `${weekText} ${former?.name ?? '旧主'} 前夕，大巴驶入熟悉的城市，通往 ${stadiumText} 的街角早已贴满针对你的抗议标语。背负着旧日的争议誓言重返故地，踏上那块草皮迎接你的将是震天嘘声！`
        : `${weekText} ${former?.name ?? '旧主'} 前夕，大巴驶入熟悉的城市，街角的面包店和 ${stadiumText} 的灯塔一一掠过窗外。明天踏上那块草皮，迎接你的究竟是掌声还是嘘声？`;
    },
    speakerName: (s) => s.player.name,
    speakerRole: (s) => {
      const former = getMatchedFormerClubReturn(s);
      return former ? `${former.stadiumName} 客队酒店` : '客队酒店窗边';
    },
    choices: [
      {
        id: 'iron_mind',
        label: '屏蔽过往记忆，冷峻迎接客场大考',
        description: '无论掌声或嘘声，用顶级心态应对一切。',
        prob: (s) => calcMentalProb(s, 'composure', 0.56),
        effectHint: '成功获超强心态加成，竞技状态飙升',
        apply: (s, _rng, ok, log) => {
          const matched = getMatchedFormerClubReturn(s);
          if (!matched || hasFormerClubReceptionTriggered(s, matched.fixture.id)) {
            return { summary: '这场客战旧主的赛前风波已成过往。' };
          }
          markFormerClubFixtureConsumed(s, matched.fixture.id);
          if (ok) {
            deltaSharpness(s, 9, log);
            deltaMental(s, 'composure', 2, log);
            return { summary: '喧嚣终究是背景音，你在曾经奔跑过的草坪上踢出了从容不迫的气场。' };
          }
          deltaMorale(s, -5, log);
          return { summary: '熟悉的气味还是让你略微恍神了几秒，情感羁绊比想象中更深。' };
        },
      },
      {
        id: 'respect_past',
        label: '公开表达对旧主的尊重与感恩',
        description: '赢得中立球迷与老东家的双重体面。',
        effectHint: '媒体口碑与声望提升',
        apply: (s, _rng, _ok, log) => {
          const matched = getMatchedFormerClubReturn(s);
          if (!matched || hasFormerClubReceptionTriggered(s, matched.fixture.id)) {
            return { summary: '这场客战旧主的赛前风波已成过往。' };
          }
          markFormerClubFixtureConsumed(s, matched.fixture.id);
          deltaMedia(s, 7, log);
          deltaReputation(s, 3, log);
          return { summary: '“若进球我不会庆祝。”这句话让不少旧主老球迷放下了敌意。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_ps_boot_clash',
    category: 'personal',
    weight: 50,
    cooldownSeasons: 3,
    title: '个人代言品牌与俱乐部赞助商起冲突',
    body: () => `你的私人球鞋代言与俱乐部新签约的装备赞助商是死对头，商务部发来邮件提醒你拍摄宣传照时小心遮挡商标。`,
    speakerName: '商务协调员',
    speakerRole: '合同合规提示',
    choices: [
      {
        id: 'smart_balance',
        label: '请经纪人拟定合规边界，各让一步',
        description: '专业化解商业夹缝，谁都不得罪。',
        effectHint: '职业素养、经纪人默契与存款微升',
        apply: (s, _rng, _ok, log) => {
          deltaAgentRel(s, 6, log);
          deltaMoney(s, 15000, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '滴水不漏的职业公关，两家金主都满意地点了头。' };
        },
      },
    ],
  }),

  // ---------- National Team (6) ----------
  makeDynamicEvent({
    id: 'dyn_nt_long_flight',
    category: 'national_team',
    weight: 66,
    cooldownSeasons: 2,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1,
    title: '世预赛跨洲长途飞行舟车劳顿',
    body: () => `刚踢完国家队客场，十二小时红眼航班落地后，俱乐部周末联赛只剩不到三天备战时间，时差让双腿灌了铅似的发沉。`,
    speakerName: '俱乐部体能师',
    speakerRole: '机场接机口',
    choices: [
      {
        id: 'rest_recovery',
        label: '主动申请周中轻恢复，周末先坐替补席',
        description: '科学防伤，守住整个赛季的出勤稳定。',
        effectHint: '体能大幅回血，主帅信任微调',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 11, log);
          deltaTrust(s, -2, log);
          return { summary: '一场深度睡眠和冷水浴让身体迅速重启，避开了 FIFA 病毒陷阱。' };
        },
      },
      {
        id: 'push_play',
        label: '喝下双份浓缩咖啡请缨首发硬扛',
        description: '展示铁人斗志，但身体负荷飙升。',
        effectHint: '主帅信任大增，体能下降',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 7, log);
          deltaCondition(s, -9, log);
          deltaMental(s, 'determination', 2, log);
          return { summary: '主帅感动于你的职业斗志，不过体能师盯着你的数据捏了把冷汗。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_nt_club_pressure',
    category: 'national_team',
    weight: 56,
    cooldownSeasons: 3,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1,
    title: '俱乐部主帅暗示你退出国家队热身赛',
    body: (s) => `下周俱乐部就要踢关键淘汰赛，${getManagerName(s)} 私下暗示你：“不如给国家队发封信说肌肉有点紧，这场友谊赛就别飞了。”`,
    speakerName: getManagerName,
    speakerRole: '更衣室走廊',
    choices: [
      {
        id: 'answer_country',
        label: '坚定拒绝：“只要国徽召我，我就必须去”',
        description: '国家队荣誉绝不妥协，全国球迷盛赞。',
        effectHint: '声望、球迷好感与忠诚大增，主帅略微无奈',
        apply: (s, _rng, _ok, log) => {
          deltaReputation(s, 5, log);
          deltaMental(s, 'loyalty', 3, log);
          deltaTrust(s, -4, log);
          return { summary: '你的骨气赢得了国家队主帅与全国媒体的一致掌声。' };
        },
      },
      {
        id: 'club_first',
        label: '权衡轻重，向国家队请假专注俱乐部大战',
        description: '赢得俱乐部主帅绝对信赖，保护体能。',
        effectHint: '主帅信任与体能大幅提升，国家队舆论略有非议',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 9, log);
          deltaCondition(s, 8, log);
          deltaMedia(s, -4, log);
          return { summary: '你留在基地静养蓄力，俱乐部上下都看在眼里。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_nt_position_duel',
    category: 'national_team',
    weight: 58,
    cooldownSeasons: 3,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 2,
    title: '国家队训练场上的头牌之争',
    body: () => `在国家队集训营里，每个位置都挤满了各路豪门骨干。一次五对五高强度对抗中，你需要证明自己不只是俱乐部体系的产物。`,
    speakerName: '国家队助教',
    speakerRole: '国家队集训基地',
    choices: [
      {
        id: 'shine_drill',
        label: '主动要球组织，用高强度表现征服众人',
        description: '在国家队牢牢占据主力席位。',
        prob: (s) => calcOvrProb(s, 76, 0.56),
        effectHint: '成功声望与竞技状态大增',
        apply: (s, _rng, ok, log) => {
          if (ok) {
            deltaReputation(s, 5, log);
            deltaSharpness(s, 8, log);
            deltaMorale(s, 6, log);
            return { summary: '连平时眼高于顶的豪门队友都主动跑过来击掌：“下次还这么配合！”' };
          }
          deltaMorale(s, -3, log);
          return { summary: '节奏比平时陌生了一点，你默默把配合细节记了下来。' };
        },
      },
      {
        id: 'link_stars',
        label: '低调做好脏活累活，为大牌队友输送炮弹',
        description: '极高团队智商，最讨国家队主帅喜欢。',
        effectHint: '冷静与职业素养稳升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'workRate', 2, log);
          return { summary: '低调无私的踢法让你成了阵容里最让教练放心的粘合剂。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_nt_senior_chat',
    category: 'national_team',
    weight: 56,
    cooldownSeasons: 3,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1,
    title: '国家队百场老大哥的宵夜谈心',
    body: () => `集训营晚餐后，代表国家队出场过百次的老将端着热茶坐到你对面，聊起当年自己世界杯点球失利的漫长阴影。`,
    speakerName: '国家队传奇老将',
    speakerRole: '国家队餐厅',
    choices: [
      {
        id: 'listen_wisdom',
        label: '静静倾听，汲取大赛阅历与胸怀',
        description: '前辈的教诲能少走五年弯路。',
        effectHint: '冷静、决心与领导力全面提升',
        apply: (s, _rng, _ok, log) => {
          deltaMental(s, 'composure', 3, log);
          deltaMental(s, 'leadership', 2, log);
          deltaMental(s, 'determination', 2, log);
          return { summary: '“为国家踢球会痛，但永远值得。”这句话让你心里亮堂了许多。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_nt_qualifier_eve',
    category: 'national_team',
    weight: 60,
    cooldownSeasons: 3,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1,
    title: '大赛预选赛生死战前夕',
    body: () => `明晚赢球直接晋级正赛，平局就得看别人脸色。酒店楼下聚集了上千名通宵唱歌助威的本国球迷。`,
    speakerName: '国家队全体队友',
    speakerRole: '客场酒店阳台',
    choices: [
      {
        id: 'wave_anthem',
        label: '走上阳台向球迷挥手，凝聚全国力量',
        description: '热血沸腾的仪式感！',
        effectHint: '士气、声望与社媒粉丝大增',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 11, log);
          deltaReputation(s, 5, log);
          deltaFollowers(s, 30000, log);
          return { summary: '整条街道在歌声中颤抖——你从未如此渴望为身前的国徽赢下一场球。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_nt_jetlag_fog',
    category: 'national_team',
    weight: 54,
    cooldownSeasons: 2,
    condition: (s) => s.player.nationalTeamCallUp || s.player.nationalTeamCaps >= 1,
    title: '归队后的凌晨三点时差清醒',
    body: () => `国际比赛日刚归队，凌晨三点你却精神抖擞毫无睡意，明天一早还要参加俱乐部战术合练。`,
    speakerName: (s) => s.player.name,
    speakerRole: '卧室床头',
    choices: [
      {
        id: 'meditate',
        label: '放下手机做呼吸冥想，强制身体放松',
        description: '老道的恢复习惯拯救第二天状态。',
        effectHint: '体能与情绪控制小幅回暖',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 5, log);
          deltaMental(s, 'temperament', 2, log);
          return { summary: '四点半终于沉沉睡去，第二天总算赶上了早训节奏。' };
        },
      },
      {
        id: 'watch_highlights',
        label: '干脆起来复盘国家队比赛录像',
        description: '虽略显困倦，但球商又长了一截。',
        effectHint: '竞技状态上升，体能微降',
        apply: (s, _rng, _ok, log) => {
          deltaSharpness(s, 6, log);
          deltaCondition(s, -4, log);
          return { summary: '你看清了自己无球穿插的两个盲区，困归困，收获挺大。' };
        },
      },
    ],
  }),

  // ---------- Rival (5) ----------
  makeDynamicEvent({
    id: 'dyn_rv_jersey_swap',
    category: 'rival',
    weight: 60,
    cooldownSeasons: 2,
    condition: (s) => s.relationships.some((r) => r.type === 'rival_league'),
    title: '联赛宿敌的赛后球衣交换邀请',
    body: (s) => `终场哨响，和你缠斗了整整 90 分钟的宿敌 ${getRivalNpcName(s)} 走过来扯了扯球衣下摆：“换一件？”但南看台死忠就在十米外冷冷盯着。`,
    speakerName: getRivalNpcName,
    speakerRole: '中圈附近',
    choices: [
      {
        id: 'swap_tunnel',
        label: '低声示意“进通道再换”，两不得罪',
        description: '既尊重对手又顾全自家看台情绪。',
        effectHint: '媒体口碑与球迷好感双赢',
        apply: (s, _rng, _ok, log) => {
          deltaMedia(s, 6, log);
          deltaFans(s, 5, log);
          return { summary: '高情商处理！通道里你们互相拍肩致意，看台上也没有一丝不满。' };
        },
      },
      {
        id: 'refuse_cold',
        label: '冷冷摆手拒绝，只忠于自家颜色',
        description: '死忠球迷最爱的狠人姿态。',
        effectHint: '球迷好感大增，宿敌火药味升级',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 9, log);
          deltaMedia(s, -3, log);
          return { summary: '看台上爆发出一阵欢呼，但宿敌离开前的眼神仿佛写着“下次走着瞧”。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_rv_golden_boot_banter',
    category: 'rival',
    weight: 56,
    cooldownSeasons: 2,
    condition: (s) => isOutfieldScorer(s) && s.player.currentSeasonStats.goals >= 4,
    title: '射手榜直接竞争者隔空喊话',
    body: () => `联赛金靴榜排在你旁边的竞争者刚刚打进两球，采访中笑着点了你的名：“我会一直领跑到五月的，看他追不追得上。”`,
    speakerName: getRivalNpcName,
    speakerRole: '联赛榜单风云',
    choices: [
      {
        id: 'accept_challenge',
        label: '霸气接招：“五月见，别掉链子”',
        description: '把个人对决彻底点燃成赛季大戏。',
        effectHint: '士气、决心与社媒粉丝飙升',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 9, log);
          deltaMental(s, 'determination', 3, log);
          deltaFollowers(s, 22000, log);
          return { summary: '两人的隔空互动瞬间霸占体育热榜，接下来每轮联赛都像双人竞速！' };
        },
      },
      {
        id: 'team_trophy_reply',
        label: '淡定回应：“金靴归他无所谓，冠军我要定了”',
        description: '格局高下立判。',
        effectHint: '主帅信任与更衣室支持上升',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 6, log);
          deltaSupport(s, 6, log);
          return { summary: '更衣室一片叫好——有这样的核心，球队何愁不能捧杯！' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_rv_expensive_signing',
    category: 'rival',
    weight: 60,
    cooldownSeasons: 3,
    condition: (s) => isSummerWindow(s.week) || isWinterWindow(s.week),
    title: '俱乐部豪掷千金买来你的同位置新援',
    body: (s) => `官方刚官宣签下一名身价不菲的 ${getPositionLabel(s)}，球迷都在议论：“是不是要取代 ${s.player.name} 了？”`,
    speakerName: '体育新闻头条',
    speakerRole: '转会窗震撼弹',
    choices: [
      {
        id: 'welcome_duel',
        label: '大方发帖欢迎，并宣告“良性竞争让球队更强”',
        description: '自信心爆棚且情商极高。',
        effectHint: '主帅信任、更衣室支持与决心大增',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 8, log);
          deltaSupport(s, 6, log);
          deltaMental(s, 'determination', 2, log);
          return { summary: '没有怨言，只有迎战的微笑——你的气度反而让新援感到压力山大。' };
        },
      },
      {
        id: 'agent_probe',
        label: '私下让经纪人询问主帅对自己的真实定位',
        description: '未雨绸缪，守住职业权益。',
        effectHint: '经纪人默契与冷静微升',
        apply: (s, _rng, _ok, log) => {
          deltaAgentRel(s, 7, log);
          deltaMental(s, 'composure', 2, log);
          return { summary: '经纪人记下了这一笔——如果下月出场率下滑，随时启动备案。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_rv_derby_jersey_burn',
    category: 'rival',
    weight: 50,
    cooldownSeasons: 4,
    condition: (s) => getUpcomingDerby(s),
    title: '德比战前对手极端球迷焚烧海报',
    body: (s) => `赛前网上流出一段刺眼视频：几位 ${getRivalClub(s).name} 的极端球迷竟在街角点燃了印有你号码的假球衣。`,
    speakerName: '队内安保主管',
    speakerRole: '德比安保简报',
    choices: [
      {
        id: 'smile_back',
        label: '淡定回复：“说明他们真的很怕我在场上的表现”',
        description: '最高级的心理反击，瞬间赢得满堂彩。',
        effectHint: '球迷好感、士气与声望暴涨',
        apply: (s, _rng, _ok, log) => {
          deltaFans(s, 12, log);
          deltaMorale(s, 8, log);
          deltaReputation(s, 4, log);
          return { summary: '一句话把对手的恶意挑衅变成自己的封神前奏！' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_rv_continental_reunion',
    category: 'rival',
    weight: 54,
    cooldownSeasons: 3,
    condition: (s) => s.fixtures.some((f) => !f.played && (f.competitionType === 'ucl' || f.competitionType === 'uel')),
    title: '洲际赛场狭路相逢旧敌',
    body: () => `欧战抽签结果出炉，你们即将踏上灯火通明的欧洲夜场，迎战一支曾让你吃尽苦头的劲旅。`,
    speakerName: '欧战抽签直播',
    speakerRole: '战术准备室',
    choices: [
      {
        id: 'study_revenge',
        label: '连夜调出旧比赛录像，锁死对方弱点',
        description: '带着复仇心态与严谨准备踏上欧战草皮。',
        effectHint: '竞技状态、冷静与决心提升',
        apply: (s, _rng, _ok, log) => {
          deltaSharpness(s, 8, log);
          deltaMental(s, 'composure', 2, log);
          deltaMental(s, 'determination', 2, log);
          return { summary: '屏幕上的每一帧跑位都在告诉你：这一次，剧本该换人写了。' };
        },
      },
    ],
  }),

  // ---------- Medical (5) ----------
  makeDynamicEvent({
    id: 'dyn_med_tight_hamstring',
    category: 'medical',
    weight: 66,
    cooldownSeasons: 2,
    condition: (s) => s.player.medical.acwr >= 1.25 || s.player.medical.condition <= 72,
    title: '腿筋隐隐发紧的预警信号',
    body: () => `热身冲刺到最后一组时，大腿后侧传来一阵微妙的拉扯感。不算剧痛，但经验丰富的老将都清楚——忽略这种信号往往就是六周养伤的开始。`,
    speakerName: '队医顾问',
    speakerRole: '训练场边',
    choices: [
      {
        id: 'stop_early',
        label: '立刻举手示意，改做冰敷与拉伸恢复',
        description: '宁可少练半小时，绝不赌肌肉撕裂。',
        effectHint: '体能大幅回暖，职业素养提升',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 12, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '理疗师连连夸你聪明：“这一下至少帮你省了四周伤病表！”' };
        },
      },
      {
        id: 'push_through',
        label: '觉得问题不大，咬牙跑完最后三组对抗',
        description: '硬汉态度赢得主帅关注，但疲劳加剧。',
        effectHint: '主帅信任微升，体能大幅下降',
        apply: (s, _rng, _ok, log) => {
          deltaTrust(s, 4, log);
          deltaCondition(s, -9, log);
          return { summary: '虽然熬过了这堂课，但晚上上下楼梯时大腿后侧明显有些发硬。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_med_doctor_vs_physio',
    category: 'medical',
    weight: 54,
    cooldownSeasons: 3,
    condition: (s) => s.player.medical.totalInjuries >= 1 || s.player.medical.acwr >= 1.3,
    title: '队医与私人理疗师的方案分歧',
    body: () => `俱乐部队医倾向保守冰敷休息，你的私人理疗师却建议采用新型筋膜冲击疗法加速恢复。双方各执一词。`,
    speakerName: '理疗专家',
    speakerRole: '医疗室会诊',
    choices: [
      {
        id: 'trust_club_doc',
        label: '听从俱乐部队医的保守方案',
        description: '稳字当头，避免责任扯皮。',
        effectHint: '体能稳固回血，主帅放心',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 7, log);
          deltaTrust(s, 3, log);
          return { summary: '稳扎稳打是最可靠的护身符，身体正在安稳恢复。' };
        },
      },
      {
        id: 'try_modern',
        label: '自费尝试前沿理疗技术',
        description: '可能见效奇快，也可能只是交学费。',
        prob: () => 0.65,
        effectHint: '成功体能与竞技状态双飙升',
        apply: (s, _rng, ok, log) => {
          deltaMoney(s, -8000, log);
          if (ok) {
            deltaCondition(s, 11, log);
            deltaSharpness(s, 6, log);
            return { summary: '新技术奇效惊人，第二天清晨腿部轻盈得像换了一双新弹簧！' };
          }
          deltaCondition(s, 2, log);
          return { summary: '效果平平，算是交了点运动科学学费。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_med_muddy_pitch',
    category: 'medical',
    weight: 58,
    cooldownSeasons: 2,
    title: '暴雨泥泞客场的球鞋与护具抉择',
    body: () => `客场暴雨如注，草坪积水严重宛如沼泽。装备管理员递来两双鞋：钢钉重靴抓地极稳但沉重，轻量刀钉加速快却容易打滑扭脚。`,
    speakerName: '装备管理员',
    speakerRole: '雨战更衣室',
    choices: [
      {
        id: 'metal_studs',
        label: '换上稳健长钢钉并加厚脚踝绷带',
        description: '稳住重心防止脚踝意外扭伤。',
        effectHint: '体能与身体对抗稳健，保护脚踝',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 4, log);
          deltaMental(s, 'professionalism', 2, log);
          return { summary: '每一次急停都扎实地吃进了泥土，整场雨战你的脚踝稳如磐石。' };
        },
      },
      {
        id: 'light_blades',
        label: '坚持熟悉的速度型轻量战靴',
        description: '保留过人与冲刺灵动感。',
        effectHint: '竞技状态小涨，但耗费额外体能',
        apply: (s, _rng, _ok, log) => {
          deltaSharpness(s, 5, log);
          deltaCondition(s, -4, log);
          return { summary: '虽然险些滑倒两次，但你熟悉的触球脚感依然锐利无比。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_med_ice_bath',
    category: 'medical',
    weight: 60,
    cooldownSeasons: 2,
    title: '寒冬客场赛后的冰浴意志考验',
    body: () => `零度以下的寒夜客场踢满全场，回基地已经浑身发冷。理疗师指着漂满冰块的恢复池：“熬三分钟，明天乳酸就能少一半。”`,
    speakerName: '球队理疗师',
    speakerRole: '恢复区',
    choices: [
      {
        id: 'dive_ice',
        label: '咬牙跳进冰水浴完成全部恢复流程',
        description: '顶级职业球员的日常自律。',
        effectHint: '体能大幅回复，职业素养与决心提升',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 10, log);
          deltaMental(s, 'professionalism', 2, log);
          deltaMental(s, 'determination', 1, log);
          return { summary: '牙关直打颤的三分钟过去后，一股暖流重新涌回了双腿。' };
        },
      },
      {
        id: 'hot_shower',
        label: '直接去冲热水澡早点钻进被窝',
        description: '舒服至上，恢复效果稍微逊色一点。',
        effectHint: '士气微升，体能恢复一般',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 4, log);
          deltaCondition(s, 3, log);
          return { summary: '热水驱散了寒意，身心彻底放松了一把。' };
        },
      },
    ],
  }),
  makeDynamicEvent({
    id: 'dyn_med_congested_sleep',
    category: 'medical',
    weight: 62,
    cooldownSeasons: 2,
    condition: (s) => s.player.medical.weeklyLoadHistory.some((v) => v >= 55) || s.player.medical.condition <= 80,
    title: '一周双赛魔鬼赛程的睡眠警报',
    body: () => `最近连续两周都是周中欧战加周末联赛，高强度神经紧绷让你躺下也反复回放错过的机会，恢复指标亮起了黄灯。`,
    speakerName: '运动科学分析师',
    speakerRole: '负荷监控报告',
    choices: [
      {
        id: 'digital_detox',
        label: '十点断网睡前阅读，严格执行睡眠协议',
        description: '把身体重新拉回 ACWR 甜区。',
        effectHint: '体能大幅恢复，冷静提升',
        apply: (s, _rng, _ok, log) => {
          deltaCondition(s, 10, log);
          deltaMental(s, 'composure', 2, log);
          return { summary: '深睡眠时长拉满后，手环数据显示你的心率变异性重回绿灯！' };
        },
      },
      {
        id: 'night_gaming',
        label: '跟队友联机踢两局游戏彻底解压',
        description: '快乐是真快乐，但第二天会略显犯困。',
        effectHint: '士气与更衣室支持上升，体能小降',
        apply: (s, _rng, _ok, log) => {
          deltaMorale(s, 8, log);
          deltaSupport(s, 4, log);
          deltaCondition(s, -5, log);
          return { summary: '一晚笑声彻底吹散了魔鬼赛程的压抑感，不过早上咖啡得多加一勺。' };
        },
      },
    ],
  }),
];

// Events that make narrative sense without an active club registration (Free Agent safe)
const FREE_AGENT_SAFE_EVENT_IDS = new Set<string>([
  'dyn_ag_superagent_pitch',
  'dyn_ag_exotic_gold',
  'dyn_ps_hometown_academy',
]);

// Combine all event templates into the master pool with normalized S/A/B/C priorities
export const STORY_EVENT_TEMPLATES: StoryEventTemplate[] = [
  ...TUTORIAL_EVENTS,
  ...STORY_ARC_EVENTS,
  ...DYNAMIC_EVENTS,
].map((tpl) => {
  const priority = inferEventPriority(tpl);
  const freeAgentSafe = FREE_AGENT_SAFE_EVENT_IDS.has(tpl.id);
  return {
    ...tpl,
    priority,
    condition: (state: GameState): boolean => {
      if (!freeAgentSafe && !hasActiveClubRegistration(state.player)) {
        return false;
      }
      return tpl.condition(state);
    },
    build: (state: GameState, rng: SeededRNG): ActiveStoryEvent => {
      const built = tpl.build(state, rng);
      return {
        ...built,
        priority: built.priority ?? priority,
      };
    },
  };
});
