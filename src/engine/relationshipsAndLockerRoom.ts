// ============================================================================
// Pure TypeScript Engine: Locker Room, Managers, Rivals, Imprints & Agents
// Zero React/DOM/Data imports — strictly decoupled simulation core
// ============================================================================

import type {
  AgentEntity,
  CareerImprint,
  CareerImprintId,
  ClubData,
  FactionId,
  GameState,
  LockerRoomState,
  LockerRoomTier,
  ManagerEntity,
  ManagerRelationTag,
  NpcRelationship,
  PlayerState,
  TacticalStyle,
  WorldRuntimeState,
} from './types';
import { SQUAD_STATUS_META, clamp } from './constants';
import { SeededRNG } from './prng';

// ============================================================================
// Manager Tactical Fit & Trust Evolution
// ============================================================================

const STYLE_COMPATIBILITY: Record<TacticalStyle, Partial<Record<TacticalStyle, number>>> = {
  gegenpress: { gegenpress: 92, wing_play: 78, counter_attack: 74, balanced: 72, tiki_taka: 66, catenaccio: 54 },
  tiki_taka: { tiki_taka: 92, balanced: 78, wing_play: 68, gegenpress: 70, counter_attack: 56, catenaccio: 48 },
  counter_attack: { counter_attack: 92, catenaccio: 82, wing_play: 76, gegenpress: 72, balanced: 70, tiki_taka: 54 },
  wing_play: { wing_play: 92, gegenpress: 78, counter_attack: 76, balanced: 74, tiki_taka: 64, catenaccio: 60 },
  catenaccio: { catenaccio: 92, counter_attack: 82, balanced: 70, wing_play: 62, gegenpress: 56, tiki_taka: 48 },
  balanced: { balanced: 88, tiki_taka: 76, gegenpress: 74, wing_play: 74, counter_attack: 74, catenaccio: 70 },
};

export function computeManagerTacticalFit(
  rolePreferredStyles: TacticalStyle[],
  managerStyle: TacticalStyle,
): number {
  if (!rolePreferredStyles || rolePreferredStyles.length === 0) {
    return 70;
  }

  let bestScore = 48;
  rolePreferredStyles.forEach((style, idx) => {
    const raw = STYLE_COMPATIBILITY[style]?.[managerStyle] ?? 65;
    // Slight edge for player's primary tactical preference
    const weighted = idx === 0 ? raw : Math.min(raw, raw - 3);
    if (weighted > bestScore) {
      bestScore = weighted;
    }
  });

  return clamp(Math.round(bestScore), 35, 98);
}

export function createUniqueAutoManagerId(
  clubId: string,
  season: number,
  existingManagers: Record<string, ManagerEntity>,
): string {
  const base = `mgr_auto_${clubId}_s${season}`;
  if (!existingManagers[base]) return base;
  let seq = 2;
  while (existingManagers[`${base}_${seq}`]) {
    seq += 1;
  }
  return `${base}_${seq}`;
}

export function deriveManagerRelationTag(
  trust: number,
  seasonsWorkedTogether = 0,
): ManagerRelationTag {
  if (trust >= 88 || (trust >= 82 && seasonsWorkedTogether >= 1)) return '恩师';
  if (trust >= 65) return '信任';
  if (trust >= 40) return '中立';
  if (trust >= 20) return '怀疑';
  return '交恶';
}

export function adjustManagerTrust(
  manager: ManagerEntity,
  delta: number,
): {
  previousTag: ManagerRelationTag;
  newTag: ManagerRelationTag;
  trust: number;
  tagChanged: boolean;
} {
  const previousTag = manager.relationshipTag;
  const nextTrust = clamp(Math.round(manager.trustInPlayer + delta), 0, 100);
  manager.trustInPlayer = nextTrust;
  const newTag = deriveManagerRelationTag(nextTrust, manager.seasonsWorkedTogether);
  manager.relationshipTag = newTag;

  return {
    previousTag,
    newTag,
    trust: nextTrust,
    tagChanged: previousTag !== newTag,
  };
}

// ============================================================================
// Global Manager Carousel (Sackings, Poachings & Mentor/Rival Linkage)
// ============================================================================

export interface ManagerCarouselEvent {
  type: 'mentor_promoted' | 'rival_arrived' | 'mentor_arrived' | 'club_sacked' | 'poached';
  managerId: string;
  managerName: string;
  fromClubId: string | null;
  toClubId: string | null;
  headline: string;
  detail: string;
}

function recordFormerClub(manager: ManagerEntity, clubId: string | null): void {
  if (!clubId) return;
  if (!manager.formerClubIds.includes(clubId)) {
    manager.formerClubIds.push(clubId);
  }
}

export function simulateManagerCarousel(
  world: WorldRuntimeState,
  player: PlayerState,
  season: number,
  rng: SeededRNG,
): ManagerCarouselEvent[] {
  const events: ManagerCarouselEvent[] = [];
  const managers = Object.values(world.managers);
  if (managers.length === 0) return events;

  const freeAgents = managers.filter((m) => m.currentClubId === null);
  const clubIds = Object.keys(world.clubs);

  // Build quick standing rank map (leagueId -> clubId -> rank 1-based)
  const rankMap: Record<string, number> = {};
  for (const rows of Object.values(world.standings)) {
    rows.forEach((row, idx) => {
      rankMap[row.clubId] = idx + 1;
    });
  }

  // 1. Check clubs for sackings (underperforming relative to club reputation)
  const vacantClubIds: string[] = [];
  const activeManagersByClub: Record<string, ManagerEntity> = {};
  for (const m of managers) {
    if (m.currentClubId) {
      activeManagersByClub[m.currentClubId] = m;
    }
  }

  for (const clubId of clubIds) {
    const club = world.clubs[clubId];
    const mgr = activeManagersByClub[clubId];
    if (!mgr) continue;

    const league = world.leagues[club.leagueId];
    const rank = rankMap[clubId];
    const teamCount = league?.rules.teamCount ?? 20;
    let sackChance = 0.08;
    if (rank !== undefined && teamCount > 0) {
      const expectedRank = Math.max(1, Math.round((1 - (club.reputation - 45) / 55) * teamCount));
      const underperform = rank - expectedRank;
      if (underperform >= 5) sackChance = 0.42;
      else if (underperform >= 3) sackChance = 0.24;
      else if (underperform <= -2) sackChance = 0.02;
    }

    if (rng.chance(sackChance)) {
      recordFormerClub(mgr, clubId);
      mgr.currentClubId = null;
      delete activeManagersByClub[clubId];
      vacantClubIds.push(clubId);
      freeAgents.push(mgr);

      if (club.reputation >= 76 || clubId === player.clubId) {
        events.push({
          type: 'club_sacked',
          managerId: mgr.id,
          managerName: mgr.name,
          fromClubId: clubId,
          toClubId: null,
          headline: `${club.name}官宣解雇主帅${mgr.name}`,
          detail: `${season}/${String((season + 1) % 100).padStart(2, '0')}赛季战绩未达预期，${club.name}决定换帅重整旗鼓。`,
        });
      }
    }
  }

  // 2. Elite poaching for vacant high-reputation clubs (prioritize dramatic mentor/rival moves)
  for (const clubId of rng.shuffle(vacantClubIds)) {
    const club = world.clubs[clubId];
    if (!club) continue;

    // Candidate pool: free agents + slightly lower-reputation active managers
    const poachPool = managers.filter((m) => {
      if (m.currentClubId === clubId) return false;
      if (m.formerClubIds.includes(clubId) && rng.chance(0.8)) return false;
      if (m.currentClubId === null) {
        return Math.abs(m.reputation - club.reputation) <= 22;
      }
      const curClub = world.clubs[m.currentClubId];
      if (!curClub) return false;
      return club.reputation >= curClub.reputation + 5 && m.reputation >= club.reputation - 15;
    });

    if (poachPool.length === 0) continue;

    // Weight managers slightly favoring reputation fit & mentor drama
    const chosen = rng.weightedPick(
      poachPool.map((m) => ({
        item: m,
        weight:
          Math.max(1, 28 - Math.abs(m.reputation - club.reputation)) +
          (m.relationshipTag === '恩师' && club.reputation >= 75 ? 10 : 0) +
          (m.relationshipTag === '交恶' && clubId === player.clubId ? 8 : 0),
      })),
    );

    const prevClubId = chosen.currentClubId;
    if (prevClubId) {
      recordFormerClub(chosen, prevClubId);
      delete activeManagersByClub[prevClubId];
    }
    chosen.currentClubId = clubId;
    activeManagersByClub[clubId] = chosen;

    const prevClubName = prevClubId ? world.clubs[prevClubId]?.name ?? '原东家' : '自由身';

    if (clubId === player.clubId && (chosen.relationshipTag === '交恶' || (chosen.workedWithPlayer && chosen.trustInPlayer < 25))) {
      player.morale = clamp(player.morale - 10, 0, 100);
      events.push({
        type: 'rival_arrived',
        managerId: chosen.id,
        managerName: chosen.name,
        fromClubId: prevClubId,
        toClubId: clubId,
        headline: `宿敌降临！${chosen.name}空降出任${club.name}主帅`,
        detail: `曾与你交恶的主帅${chosen.name}接过${club.name}教鞭，你的首发席位瞬间拉响红色警报！`,
      });
    } else if (clubId === player.clubId && chosen.relationshipTag === '恩师') {
      player.morale = clamp(player.morale + 10, 0, 100);
      events.push({
        type: 'mentor_arrived',
        managerId: chosen.id,
        managerName: chosen.name,
        fromClubId: prevClubId,
        toClubId: clubId,
        headline: `恩师重聚！${chosen.name}执掌${club.name}`,
        detail: `最信任你的恩师${chosen.name}正式入主${club.name}，你在更衣室与战术体系中的话语权大幅提升。`,
      });
    } else if (
      chosen.relationshipTag === '恩师' &&
      clubId !== player.clubId &&
      (!prevClubId || (world.clubs[prevClubId]?.reputation ?? 0) < club.reputation)
    ) {
      events.push({
        type: 'mentor_promoted',
        managerId: chosen.id,
        managerName: chosen.name,
        fromClubId: prevClubId,
        toClubId: clubId,
        headline: `恩师高升！${chosen.name}从${prevClubName}转投${club.name}`,
        detail: `知遇之恩的${chosen.name}登陆更大舞台${club.name}，转会窗开启后他很可能会亲自致电邀你加盟。`,
      });
    } else if (prevClubId && club.reputation >= 78) {
      events.push({
        type: 'poached',
        managerId: chosen.id,
        managerName: chosen.name,
        fromClubId: prevClubId,
        toClubId: clubId,
        headline: `${club.name}重金挖角${chosen.name}`,
        detail: `${chosen.name}告别${prevClubName}，正式接手${club.name}帅位。`,
      });
    }
  }

  return events;
}

// ============================================================================
// Persistent Club & League Relationships (Internal Rival / Mentor / Ally / Rival)
// ============================================================================

const TEACHABLE_TRAITS = [
  'clinical_finisher',
  'ice_veins',
  'killer_pass',
  'curled_shot',
  'marathon_engine',
  'dribble_wizard',
  'anticipation',
  'leader_voice',
  'first_time_pass',
  'set_piece_delivery',
  'penalty_specialist',
  'model_pro',
];

function makeRandomNpcName(
  namePool: { firstNames: string[]; lastNames: string[] },
  rng: SeededRNG,
  used: Set<string>,
): string {
  const first = namePool.firstNames.length > 0 ? namePool.firstNames : ['卢卡斯', '马特奥', '大卫', '阿德里安'];
  const last = namePool.lastNames.length > 0 ? namePool.lastNames : ['席尔瓦', '加西亚', '米勒', '莫雷诺'];
  for (let i = 0; i < 6; i++) {
    const full = `${rng.pick(first)}·${rng.pick(last)}`;
    if (!used.has(full)) {
      used.add(full);
      return full;
    }
  }
  const fallback = `${rng.pick(first)}·${rng.pick(last)} ${rng.int(2, 9)}`;
  used.add(fallback);
  return fallback;
}

export function syncClubRelationships(
  state: GameState,
  namePool: { firstNames: string[]; lastNames: string[] },
  rng: SeededRNG,
): NpcRelationship[] {
  const { player, world } = state;
  const currentClub = world.clubs[player.clubId];
  if (!currentClub) return state.relationships;

  const relationships = [...state.relationships];
  const usedNames = new Set(relationships.map((r) => r.name));
  const clubAvg = currentClub.attack * 0.35 + currentClub.midfield * 0.35 + currentClub.defense * 0.3;

  // Ensure 1 internal same-position rival
  const hasInternalRival = relationships.some(
    (r) => r.type === 'rival_internal' && r.clubId === currentClub.id,
  );
  if (!hasInternalRival) {
    relationships.push({
      id: `npc_ri_${currentClub.id}_${state.season}_${rng.int(100, 999)}`,
      name: makeRandomNpcName(namePool, rng, usedNames),
      nationality: currentClub.countryCode,
      age: rng.int(21, 28),
      position: player.position,
      clubId: currentClub.id,
      clubName: currentClub.name,
      type: 'rival_internal',
      ovr: clamp(Math.round(clubAvg + rng.int(-2, 4)), 55, 92),
      affinity: rng.int(-25, 10),
      intensity: rng.int(45, 72),
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      historyNotes: [`在${currentClub.name}与你直接竞争${player.position}首发位置。`],
      firstMetSeason: state.season,
      formerClubId: currentClub.id,
    });
  }

  // Ensure 1 veteran mentor (exclude retired-to-manager mentors #78)
  const hasMentor = relationships.some(
    (r) => r.type === 'mentor' && r.clubId === currentClub.id && !r.retiredToManagerId,
  );
  if (!hasMentor) {
    relationships.push({
      id: `npc_mt_${currentClub.id}_${state.season}_${rng.int(100, 999)}`,
      name: makeRandomNpcName(namePool, rng, usedNames),
      nationality: currentClub.countryCode,
      age: rng.int(30, 35),
      position: player.position,
      clubId: currentClub.id,
      clubName: currentClub.name,
      type: 'mentor',
      ovr: clamp(Math.round(clubAvg + rng.int(0, 5)), 60, 90),
      affinity: rng.int(40, 70),
      intensity: rng.int(25, 50),
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      teachableTraitId: rng.pick(TEACHABLE_TRAITS),
      historyNotes: [`${currentClub.name}更衣室老将，愿意在训练场上提点你的比赛细节。`],
      firstMetSeason: state.season,
    });
  }

  // Ensure 1 dressing room ally
  const hasAlly = relationships.some(
    (r) => r.type === 'ally' && r.clubId === currentClub.id,
  );
  if (!hasAlly) {
    const allyPos = player.position === 'GK' ? 'CB' : player.position === 'ST' ? 'CAM' : 'CM';
    relationships.push({
      id: `npc_al_${currentClub.id}_${state.season}_${rng.int(100, 999)}`,
      name: makeRandomNpcName(namePool, rng, usedNames),
      nationality: rng.chance(0.5) ? player.nationality : currentClub.countryCode,
      age: clamp(player.age + rng.int(-2, 4), 17, 30),
      position: allyPos,
      clubId: currentClub.id,
      clubName: currentClub.name,
      type: 'ally',
      ovr: clamp(Math.round(clubAvg + rng.int(-4, 2)), 54, 89),
      affinity: rng.int(50, 78),
      intensity: rng.int(20, 45),
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      historyNotes: [`你在${currentClub.name}最默契的死党队友，私交甚笃。`],
      firstMetSeason: state.season,
    });
  }

  // Ensure at least 1 cross-season league rival
  const hasLeagueRival = relationships.some((r) => r.type === 'rival_league');
  if (!hasLeagueRival) {
    const rivalClubCandidates = currentClub.rivals
      .map((id) => world.clubs[id])
      .filter((c): c is ClubData => Boolean(c));
    const fallbackSameLeague = Object.values(world.clubs).filter(
      (c) => c.leagueId === currentClub.leagueId && c.id !== currentClub.id,
    );
    const rivalClub =
      rivalClubCandidates.length > 0
        ? rng.pick(rivalClubCandidates)
        : fallbackSameLeague.length > 0
          ? rng.pick(fallbackSameLeague)
          : null;

    if (rivalClub) {
      const rivalAvg = rivalClub.attack * 0.35 + rivalClub.midfield * 0.35 + rivalClub.defense * 0.3;
      relationships.push({
        id: `npc_rl_${rivalClub.id}_${state.season}_${rng.int(100, 999)}`,
        name: makeRandomNpcName(namePool, rng, usedNames),
        nationality: rivalClub.countryCode,
        age: clamp(player.age + rng.int(-1, 3), 18, 29),
        position: player.position,
        clubId: rivalClub.id,
        clubName: rivalClub.name,
        type: 'rival_league',
        ovr: clamp(Math.round(Math.max(player.ovr, rivalAvg) + rng.int(-2, 4)), 60, 94),
        affinity: rng.int(-55, -20),
        intensity: rng.int(60, 82),
        headToHeadMatches: 0,
        playerWins: 0,
        npcWins: 0,
        playerGoalsAgainst: 0,
        npcGoalsAgainst: 0,
        historyNotes: [`效力于死敌${rivalClub.name}的同位置强敌，德比战火药味十足。`],
        firstMetSeason: state.season,
      });
    }
  }

  state.relationships = relationships;
  return relationships;
}

export interface RivalHeadToHeadParams {
  opponentClubId: string;
  playerGoals: number;
  opponentTeamGoals?: number;
  matchOutcome?: 'win' | 'draw' | 'loss';
  playerMinutes?: number;
  playerWon?: boolean;
}

export function recordRivalHeadToHead(
  relationships: NpcRelationship[],
  opponentClubId: string,
  playerWon: boolean,
  playerGoals: number,
  rng: SeededRNG,
): NpcRelationship[];
export function recordRivalHeadToHead(
  relationships: NpcRelationship[],
  params: RivalHeadToHeadParams,
  rng: SeededRNG,
): NpcRelationship[];
export function recordRivalHeadToHead(
  relationships: NpcRelationship[],
  opponentOrParams: string | RivalHeadToHeadParams,
  playerWonOrRng: boolean | SeededRNG,
  playerGoalsMaybe?: number,
  rngMaybe?: SeededRNG,
): NpcRelationship[] {
  let opponentClubId: string;
  let playerGoals: number;
  let opponentTeamGoals: number | undefined;
  let outcome: 'win' | 'draw' | 'loss';
  let playerMinutes: number | undefined;
  let rng: SeededRNG;

  if (typeof opponentOrParams === 'string') {
    opponentClubId = opponentOrParams;
    const won = Boolean(playerWonOrRng);
    outcome = won ? 'win' : 'loss';
    playerGoals = playerGoalsMaybe ?? 0;
    rng = rngMaybe!;
  } else {
    opponentClubId = opponentOrParams.opponentClubId;
    playerGoals = opponentOrParams.playerGoals;
    opponentTeamGoals = opponentOrParams.opponentTeamGoals;
    playerMinutes = opponentOrParams.playerMinutes;
    if (opponentOrParams.matchOutcome) {
      outcome = opponentOrParams.matchOutcome;
    } else if (opponentOrParams.playerWon !== undefined) {
      outcome = opponentOrParams.playerWon ? 'win' : 'loss';
    } else {
      outcome = 'draw';
    }
    rng = playerWonOrRng as SeededRNG;
  }

  // Player did not step onto the pitch — do not record head-to-head encounter
  if (playerMinutes !== undefined && playerMinutes <= 0) {
    return relationships;
  }

  const safePlayerGoals = Math.max(0, Math.round(playerGoals));

  return relationships.map((npc) => {
    if (npc.type !== 'rival_league' || npc.clubId !== opponentClubId) return npc;

    let rolledGoals: number;
    if (opponentTeamGoals !== undefined) {
      const cap = Math.max(0, Math.round(opponentTeamGoals));
      if (cap === 0) {
        rolledGoals = 0;
      } else {
        const scoreChance = outcome === 'win' ? 0.35 : outcome === 'draw' ? 0.5 : 0.65;
        rolledGoals = rng.chance(scoreChance) ? Math.min(cap, rng.int(1, Math.min(2, cap))) : 0;
      }
    } else {
      rolledGoals = rng.chance(outcome === 'win' ? 0.25 : outcome === 'draw' ? 0.4 : 0.55)
        ? rng.int(1, 2)
        : 0;
    }

    const npcGoals =
      opponentTeamGoals !== undefined
        ? Math.min(Math.max(0, Math.round(opponentTeamGoals)), rolledGoals)
        : rolledGoals;

    const headToHeadMatches = npc.headToHeadMatches + 1;
    const playerWins = npc.playerWins + (outcome === 'win' ? 1 : 0);
    const npcWins = npc.npcWins + (outcome === 'loss' ? 1 : 0);
    const draws = (npc.draws ?? 0) + (outcome === 'draw' ? 1 : 0);
    const playerGoalsAgainst = npc.playerGoalsAgainst + safePlayerGoals;
    const npcGoalsAgainst = npc.npcGoalsAgainst + npcGoals;
    const intensity = clamp(npc.intensity + (safePlayerGoals > 0 || npcGoals > 0 ? 6 : 3), 0, 100);
    const affinity = clamp(
      npc.affinity - (outcome === 'win' ? 3 : outcome === 'draw' ? 1 : 2),
      -100,
      100,
    );

    const note =
      outcome === 'win'
        ? `第${headToHeadMatches}次直接对话你带队胜出（你打入${safePlayerGoals}球，对手${npcGoals}球）。`
        : outcome === 'draw'
          ? `第${headToHeadMatches}次直接对话双方握手言和（你打入${safePlayerGoals}球，对手${npcGoals}球）。`
          : `第${headToHeadMatches}次直接对话落败（你打入${safePlayerGoals}球，对手${npcGoals}球）。`;

    const historyNotes = [...npc.historyNotes, note].slice(-12);

    return {
      ...npc,
      headToHeadMatches,
      playerWins,
      npcWins,
      draws,
      playerGoalsAgainst,
      npcGoalsAgainst,
      intensity,
      affinity,
      historyNotes,
    };
  });
}

// ============================================================================
// Locker Room Hierarchy, Factions, Media Persona & Career Imprints
// ============================================================================

const LOCKER_TIER_ORDER: LockerRoomTier[] = [
  'youth_rookie',
  'fringe',
  'regular',
  'core_leader',
  'captain',
];

export function normalizeFactionInfluences(
  factions: LockerRoomState['factions'],
): LockerRoomState['factions'] {
  const keys: FactionId[] = ['academy', 'foreign', 'veterans'];
  const defaults: Record<FactionId, number> = { academy: 35, foreign: 35, veterans: 30 };
  const next: LockerRoomState['factions'] = {
    academy: { ...factions.academy },
    foreign: { ...factions.foreign },
    veterans: { ...factions.veterans },
  };

  const raw = keys.map((k) => {
    const v = next[k].influence;
    return Number.isFinite(v) && v > 0 ? v : 0;
  });
  const rawSum = raw.reduce((a, b) => a + b, 0);
  if (rawSum <= 0) {
    for (const k of keys) next[k].influence = defaults[k];
    return next;
  }

  // Scale to 100 and enforce a floor of 10 per faction so no faction ever shows 0%
  const scaled = raw.map((v) => (v / rawSum) * 100);
  const clamped = scaled.map((v) => Math.max(10, v));
  const clampedSum = clamped.reduce((a, b) => a + b, 0);
  const exact = clamped.map((v) => (v / clampedSum) * 100);

  // Largest-remainder rounding guarantees exact sum === 100
  const floored = exact.map((v) => Math.floor(v));
  const remainder = 100 - floored.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - floored[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let r = 0; r < remainder; r++) {
    floored[order[r % order.length].i] += 1;
  }

  keys.forEach((k, i) => {
    next[k].influence = Math.max(1, floored[i]);
  });
  return next;
}

export function updateLockerRoomStatus(
  player: PlayerState,
  club: ClubData,
  seasonsAtClub: number,
  pathStandingDelta = 0,
): {
  previousTier: LockerRoomTier;
  newTier: LockerRoomTier;
  promoted: boolean;
  demoted: boolean;
} {
  player.lockerRoom.factions = normalizeFactionInfluences(player.lockerRoom.factions);
  const previousTier = player.lockerRoom.tier;
  const clubAvg = club.attack * 0.35 + club.midfield * 0.35 + club.defense * 0.3;
  const support = player.lockerRoom.dressingRoomSupport;
  const statusRank = SQUAD_STATUS_META[player.contract.squadStatus].rank;
  const safePathDelta = Number.isFinite(pathStandingDelta) ? clamp(pathStandingDelta, -6, 8) : 0;

  const standingScore =
    support * 0.55 +
    player.mental.leadership * 0.22 +
    clamp(seasonsAtClub, 0, 6) * 4.5 +
    clamp((player.ovr - clubAvg) * 1.6, -12, 16) +
    statusRank * 3.5 +
    safePathDelta;

  let newTier: LockerRoomTier = 'youth_rookie';
  if (
    standingScore >= 92 &&
    support >= 78 &&
    player.mental.leadership >= 65 &&
    (seasonsAtClub >= 2 || (player.age >= 25 && player.reputation >= 80))
  ) {
    newTier = 'captain';
  } else if (standingScore >= 72 && support >= 62) {
    newTier = 'core_leader';
  } else if (standingScore >= 52 && support >= 40) {
    newTier = 'regular';
  } else if (standingScore >= 34) {
    newTier = 'fringe';
  } else {
    newTier = 'youth_rookie';
  }

  player.lockerRoom.tier = newTier;
  const prevIdx = LOCKER_TIER_ORDER.indexOf(previousTier);
  const nextIdx = LOCKER_TIER_ORDER.indexOf(newTier);

  return {
    previousTier,
    newTier,
    promoted: nextIdx > prevIdx,
    demoted: nextIdx < prevIdx,
  };
}

export function applyFactionShift(
  lockerRoom: LockerRoomState,
  factionId: FactionId,
  delta: number,
): LockerRoomState {
  const nextFactions = normalizeFactionInfluences(lockerRoom.factions);

  nextFactions[factionId].relation = clamp(
    Math.round(nextFactions[factionId].relation + delta),
    0,
    100,
  );

  // Recalculate dressing room support weighted by normalized faction influence (sum === 100)
  let totalInfluence = 0;
  let weightedRelation = 0;
  for (const key of ['academy', 'foreign', 'veterans'] as FactionId[]) {
    const f = nextFactions[key];
    totalInfluence += f.influence;
    weightedRelation += f.influence * f.relation;
  }

  const nextSupport = clamp(
    Math.round(weightedRelation / Math.max(1, totalInfluence)),
    0,
    100,
  );

  return {
    ...lockerRoom,
    factions: nextFactions,
    dressingRoomSupport: nextSupport,
  };
}

export interface MediaImprintEventContext {
  type:
    | 'public_loyalty_pledge'
    | 'strike_or_force_exit'
    | 'join_arch_rival'
    | 'clutch_winner'
    | 'media_praise'
    | 'scandal'
    | 'iron_man_season'
    | 'injury_prone'
    | 'mercenary_move'
    | 'comeback_from_injury'
    | 'national_hero'
    | 'academy_breakthrough'
    | 'journeyman_milestone';
  season: number;
  clubId?: string;
  clubName?: string;
  targetClubId?: string;
  rivalsOfLoyaltyClub?: string[];
}

const IMPRINT_CATALOG: Record<
  CareerImprintId,
  { name: string; description: string; polarity: 'positive' | 'negative' | 'mixed' }
> = {
  loyal_totem: {
    name: '忠诚图腾',
    description: '曾公开向球迷宣誓留队，成为看台心中的城市信仰。',
    polarity: 'positive',
  },
  oathbreaker: {
    name: '背誓者',
    description: '公开表忠后却在巅峰期罢训离队或投奔死敌，重返旧主将承受漫天嘘声。',
    polarity: 'negative',
  },
  big_game_clutch: {
    name: '大场面先生',
    description: '越是生死决战越冷静致命，频频在焦点战一剑封喉。',
    polarity: 'positive',
  },
  glass_cannon: {
    name: '玻璃人',
    description: '天赋耀眼但伤病反复，俱乐部对你的出勤率始终心存忌惮。',
    polarity: 'negative',
  },
  iron_man: {
    name: '铁人',
    description: '整个赛季几乎全勤出战，是主帅最信赖的体能怪兽。',
    polarity: 'positive',
  },
  media_darling: {
    name: '媒体宠儿',
    description: '谈吐得体且极具商业魅力，长期占据头条正面版面。',
    polarity: 'positive',
  },
  enfant_terrible: {
    name: '坏小子',
    description: '桀骜不驯、争议不断，既有狂热拥趸也有无数批评者。',
    polarity: 'mixed',
  },
  journeyman: {
    name: '足坛浪人',
    description: '辗转多家俱乐部与联赛，阅历丰富但少有归属感。',
    polarity: 'mixed',
  },
  academy_son: {
    name: '青训之子',
    description: '从自家梯队一路成长为一线队骨干，自带本土光环。',
    polarity: 'positive',
  },
  mercenary: {
    name: '雇佣兵',
    description: '唯高薪马首是瞻，在转会市场声誉极具争议。',
    polarity: 'negative',
  },
  national_hero: {
    name: '国家英雄',
    description: '在大赛舞台为祖国挺身而出，载入国家队史册。',
    polarity: 'positive',
  },
  comeback_king: {
    name: '涅槃之王',
    description: '历经重伤低谷后强势归来，书写教科书级复出传奇。',
    polarity: 'positive',
  },
};

function makeImprint(
  id: CareerImprintId,
  season: number,
  clubId?: string,
  clubName?: string,
  flippedFrom?: CareerImprintId,
): CareerImprint {
  const def = IMPRINT_CATALOG[id];
  return {
    id,
    name: def.name,
    description: clubName ? `${def.description}（${clubName}）` : def.description,
    polarity: def.polarity,
    earnedSeason: season,
    clubId,
    clubName,
    flippedFrom,
  };
}

function computeMediaPersona(player: PlayerState): string {
  const ids = new Set(player.imprints.map((i) => i.id));
  if (ids.has('oathbreaker')) return '众矢之的 · 背誓者';
  if (ids.has('loyal_totem') && ids.has('national_hero')) return '国家与城市双料图腾';
  if (ids.has('loyal_totem')) return '球队忠魂 · 城市图腾';
  if (ids.has('enfant_terrible')) return '极具争议的足坛叛逆者';
  if (ids.has('mercenary')) return '争议重重的逐利巨星';
  if (ids.has('big_game_clutch') && player.reputation >= 75) return '聚光灯下的关键先生';
  if (ids.has('media_darling')) return '镁光灯宠儿';
  if (ids.has('comeback_king')) return '不屈斗士';
  if (player.lockerRoom.mediaReputation >= 80 && player.lockerRoom.fanApproval >= 78) {
    return '全民偶像';
  }
  if (player.lockerRoom.mediaReputation <= 30) return '舆论风暴中心';
  if (player.lockerRoom.fanApproval >= 70) return '看台宠儿';
  return '低调务实的职业球员';
}

export function updateMediaPersonaAndImprints(
  player: PlayerState,
  eventContext: MediaImprintEventContext,
): {
  addedImprint?: CareerImprint;
  flippedImprint?: CareerImprint;
  mediaPersona: string;
  fanApprovalDelta: number;
  mediaReputationDelta: number;
} {
  let addedImprint: CareerImprint | undefined;
  let flippedImprint: CareerImprint | undefined;
  let fanApprovalDelta = 0;
  let mediaReputationDelta = 0;

  const ensureImprint = (id: CareerImprintId) => {
    if (!player.imprints.some((imp) => imp.id === id)) {
      const imp = makeImprint(id, eventContext.season, eventContext.clubId, eventContext.clubName);
      player.imprints.push(imp);
      addedImprint = imp;
    }
  };

  switch (eventContext.type) {
    case 'public_loyalty_pledge': {
      player.lockerRoom.publicLoyaltyClubId = eventContext.clubId ?? player.clubId;
      ensureImprint('loyal_totem');
      fanApprovalDelta = 14;
      mediaReputationDelta = 10;
      break;
    }
    case 'strike_or_force_exit':
    case 'join_arch_rival': {
      const loyalIdx = player.imprints.findIndex((imp) => imp.id === 'loyal_totem');
      const loyaltyClubId = player.lockerRoom.publicLoyaltyClubId;
      const isArchRivalMove =
        eventContext.type === 'join_arch_rival' &&
        (!loyaltyClubId ||
          !eventContext.rivalsOfLoyaltyClub ||
          eventContext.rivalsOfLoyaltyClub.length === 0 ||
          (eventContext.targetClubId !== undefined &&
            eventContext.rivalsOfLoyaltyClub.includes(eventContext.targetClubId)));

      if (loyalIdx >= 0 && (eventContext.type === 'strike_or_force_exit' || isArchRivalMove)) {
        const old = player.imprints[loyalIdx];
        const flipped = makeImprint(
          'oathbreaker',
          eventContext.season,
          old.clubId ?? eventContext.clubId,
          old.clubName ?? eventContext.clubName,
          'loyal_totem',
        );
        player.imprints[loyalIdx] = flipped;
        flippedImprint = flipped;
        player.lockerRoom.publicLoyaltyClubId = null;
        fanApprovalDelta = -32;
        mediaReputationDelta = -22;
      } else if (loyaltyClubId && (eventContext.type === 'strike_or_force_exit' || isArchRivalMove)) {
        const imp = makeImprint(
          'oathbreaker',
          eventContext.season,
          loyaltyClubId,
          eventContext.clubName,
          'loyal_totem',
        );
        player.imprints.push(imp);
        flippedImprint = imp;
        player.lockerRoom.publicLoyaltyClubId = null;
        fanApprovalDelta = -26;
        mediaReputationDelta = -18;
      } else {
        fanApprovalDelta = -14;
        mediaReputationDelta = -10;
        if (eventContext.type === 'strike_or_force_exit') {
          ensureImprint('enfant_terrible');
        }
      }
      break;
    }
    case 'clutch_winner':
      ensureImprint('big_game_clutch');
      fanApprovalDelta = 8;
      mediaReputationDelta = 7;
      break;
    case 'media_praise':
      if (player.lockerRoom.mediaReputation >= 70) ensureImprint('media_darling');
      fanApprovalDelta = 4;
      mediaReputationDelta = 6;
      break;
    case 'scandal':
      ensureImprint('enfant_terrible');
      fanApprovalDelta = -12;
      mediaReputationDelta = -15;
      break;
    case 'iron_man_season':
      ensureImprint('iron_man');
      fanApprovalDelta = 6;
      mediaReputationDelta = 5;
      break;
    case 'injury_prone':
      ensureImprint('glass_cannon');
      mediaReputationDelta = -5;
      break;
    case 'mercenary_move':
      ensureImprint('mercenary');
      fanApprovalDelta = -10;
      mediaReputationDelta = -8;
      break;
    case 'comeback_from_injury':
      ensureImprint('comeback_king');
      fanApprovalDelta = 10;
      mediaReputationDelta = 8;
      break;
    case 'national_hero':
      ensureImprint('national_hero');
      fanApprovalDelta = 16;
      mediaReputationDelta = 14;
      break;
    case 'academy_breakthrough':
      ensureImprint('academy_son');
      fanApprovalDelta = 9;
      mediaReputationDelta = 5;
      break;
    case 'journeyman_milestone':
      ensureImprint('journeyman');
      mediaReputationDelta = 2;
      break;
  }

  player.lockerRoom.fanApproval = clamp(player.lockerRoom.fanApproval + fanApprovalDelta, 0, 100);
  player.lockerRoom.mediaReputation = clamp(
    player.lockerRoom.mediaReputation + mediaReputationDelta,
    0,
    100,
  );
  player.lockerRoom.mediaPersona = computeMediaPersona(player);

  return {
    addedImprint,
    flippedImprint,
    mediaPersona: player.lockerRoom.mediaPersona,
    fanApprovalDelta,
    mediaReputationDelta,
  };
}

// ============================================================================
// Agent Switching
// ============================================================================

export function switchAgent(
  player: PlayerState,
  newAgent: AgentEntity,
): {
  previousAgent: AgentEntity;
  newAgent: AgentEntity;
  buyoutFee: number;
  loyaltyPenalty: number;
  message: string;
} {
  const previousAgent = { ...player.agent };
  const rawBuyout = Math.round(
    Math.max(0, player.contract.weeklyWageGross * (previousAgent.tier * 2 + (previousAgent.loyalty >= 65 ? 2 : 0))),
  );
  // Cap severance fee to at most 20% of player balance so switching remains playable
  const buyoutFee = Math.min(rawBuyout, Math.max(0, Math.round(player.finance.balance * 0.2)));
  player.finance.balance -= buyoutFee;

  const loyaltyPenalty = previousAgent.relationship >= 70 ? -3 : 0;
  if (loyaltyPenalty !== 0) {
    player.lockerRoom.mediaReputation = clamp(player.lockerRoom.mediaReputation + loyaltyPenalty, 0, 100);
  }

  const assigned: AgentEntity = { ...newAgent };
  player.agent = assigned;

  const feeText = buyoutFee > 0 ? `支付解约违约金 €${buyoutFee.toLocaleString()}` : '协商和平解约';
  return {
    previousAgent,
    newAgent: assigned,
    buyoutFee,
    loyaltyPenalty,
    message: `你与${previousAgent.name}${feeText}，正式签约${assigned.agencyName}经纪人${assigned.name}。`,
  };
}
