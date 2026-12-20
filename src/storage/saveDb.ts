// ============================================================================
// IndexedDB Persistence Layer (Dexie.js) with safe Node/Vitest Fallback
// Stores multi-slot saves, cross-run Hall of Fame, and custom world data packs
// ============================================================================

import Dexie, { type Table } from 'dexie';
import type {
  CustomWorldPack,
  GameState,
  HallOfFameEntry,
  SaveReceipt,
  SaveSlotSummary,
} from '../engine/types';

export interface StoredSaveRecord {
  saveId: string;
  lastUpdatedAt: number;
  retired: number; // 0 or 1 for clean IndexedDB indexing
  summary: SaveSlotSummary;
  state: GameState;
}

export interface StoredCustomPack extends CustomWorldPack {
  id: string;
  savedAt: number;
}

export class PitchsideDB extends Dexie {
  saves!: Table<StoredSaveRecord, string>;
  hallOfFame!: Table<HallOfFameEntry, string>;
  customPacks!: Table<StoredCustomPack, string>;

  constructor(name = 'pitchside_football_career_db') {
    super(name);
    this.version(1).stores({
      saves: 'saveId, lastUpdatedAt, retired',
      hallOfFame: 'id, legacyScore, recordedAt',
      customPacks: 'id, packName, savedAt',
    });
  }
}

function isIndexedDbAvailable(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

export function isPersistentStorageAvailable(): boolean {
  return isIndexedDbAvailable();
}

let dbInstance: PitchsideDB | null = null;

function getDb(): PitchsideDB | null {
  if (!isIndexedDbAvailable()) return null;
  if (!dbInstance) {
    dbInstance = new PitchsideDB();
  }
  return dbInstance;
}

// Transparent in-memory fallback for non-browser environments (e.g., Vitest Node)
const memorySaves = new Map<string, StoredSaveRecord>();
const memoryHallOfFame = new Map<string, HallOfFameEntry>();
const memoryCustomPacks = new Map<string, StoredCustomPack>();

function buildSaveSummary(state: GameState): SaveSlotSummary {
  const clubName = state.player.isFreeAgent
    ? '自由球员'
    : (state.world.clubs[state.player.clubId]?.name ?? state.player.clubId);
  return {
    saveId: state.saveId,
    playerName: state.player.name,
    nationality: state.player.nationality,
    position: state.player.position,
    age: state.player.age,
    ovr: state.player.ovr,
    clubName,
    season: state.season,
    week: state.week,
    mode: state.mode,
    seed: state.seed,
    retired: state.player.retired,
    lastUpdatedAt: state.lastUpdatedAt,
  };
}

function deepClone<T>(val: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(val);
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

// ============================================================================
// Save Slots CRUD
// ============================================================================

export async function saveGameSlot(state: GameState): Promise<SaveReceipt> {
  try {
    const savedAt = Date.now();
    const stampedState: GameState = {
      ...deepClone(state),
      lastUpdatedAt: savedAt,
    };
    const summary = buildSaveSummary(stampedState);
    const record: StoredSaveRecord = {
      saveId: stampedState.saveId,
      lastUpdatedAt: savedAt,
      retired: stampedState.player.retired ? 1 : 0,
      summary,
      state: stampedState,
    };

    const RETIRED_OVERWRITE_ERR =
      '目标存档已永久退役，禁止用未退役旧快照覆盖原槽位（请勾选「作为新存档副本导入」）。';

    const db = getDb();
    if (db) {
      let rejected = false;
      await db.transaction('rw', db.saves, async () => {
        const existing = await db.saves.get(record.saveId);
        if (
          existing &&
          (existing.retired === 1 || existing.state?.player?.retired) &&
          !stampedState.player.retired
        ) {
          rejected = true;
          return;
        }
        await db.saves.put(record);
      });
      if (rejected) {
        return { kind: 'failed', error: RETIRED_OVERWRITE_ERR, revision: 0 };
      }
      return { kind: 'persistent', savedAt, revision: 0 };
    }

    const existingMem = memorySaves.get(record.saveId);
    if (
      existingMem &&
      (existingMem.retired === 1 || existingMem.state?.player?.retired) &&
      !stampedState.player.retired
    ) {
      return { kind: 'failed', error: RETIRED_OVERWRITE_ERR, revision: 0 };
    }
    memorySaves.set(record.saveId, record);
    return { kind: 'memory', savedAt, revision: 0 };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err ?? '本地存储写入失败');
    return { kind: 'failed', error, revision: 0 };
  }
}

export async function loadGameSlot(saveId: string): Promise<GameState | null> {
  const db = getDb();
  if (db) {
    const rec = await db.saves.get(saveId);
    return rec ? deepClone(rec.state) : null;
  }
  const rec = memorySaves.get(saveId);
  return rec ? deepClone(rec.state) : null;
}

export async function listSaveSlots(): Promise<SaveSlotSummary[]> {
  const db = getDb();
  if (db) {
    const records = await db.saves.orderBy('lastUpdatedAt').reverse().toArray();
    return records.map((r) => deepClone(r.summary));
  }
  return Array.from(memorySaves.values())
    .sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt)
    .map((r) => deepClone(r.summary));
}

export async function deleteSaveSlot(saveId: string): Promise<void> {
  const db = getDb();
  if (db) {
    await db.saves.delete(saveId);
  } else {
    memorySaves.delete(saveId);
  }
}

// ============================================================================
// Hall of Fame
// ============================================================================

export async function recordHallOfFame(entry: HallOfFameEntry): Promise<HallOfFameEntry> {
  const cloned = deepClone(entry);
  const db = getDb();
  if (db) {
    await db.hallOfFame.put(cloned);
  } else {
    memoryHallOfFame.set(cloned.id, cloned);
  }
  return cloned;
}

export async function listHallOfFame(): Promise<HallOfFameEntry[]> {
  const db = getDb();
  if (db) {
    const items = await db.hallOfFame.orderBy('legacyScore').reverse().toArray();
    return items.map((e) => deepClone(e));
  }
  return Array.from(memoryHallOfFame.values())
    .sort((a, b) => b.legacyScore - a.legacyScore || b.recordedAt - a.recordedAt)
    .map((e) => deepClone(e));
}

export async function saveRetirementAtomically(
  state: GameState,
  hofEntry: HallOfFameEntry,
): Promise<SaveReceipt> {
  try {
    const savedAt = Date.now();
    const stampedState: GameState = {
      ...deepClone(state),
      lastUpdatedAt: savedAt,
    };
    const summary = buildSaveSummary(stampedState);
    const record: StoredSaveRecord = {
      saveId: stampedState.saveId,
      lastUpdatedAt: savedAt,
      retired: stampedState.player.retired ? 1 : 0,
      summary,
      state: stampedState,
    };
    const entryCloned = deepClone(hofEntry);

    const db = getDb();
    if (db) {
      await db.transaction('rw', db.saves, db.hallOfFame, async () => {
        await db.saves.put(record);
        await db.hallOfFame.put(entryCloned);
      });
      return { kind: 'persistent', savedAt, revision: 0 };
    }
    memorySaves.set(record.saveId, record);
    memoryHallOfFame.set(entryCloned.id, entryCloned);
    return { kind: 'memory', savedAt, revision: 0 };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err ?? '退役存档写入失败');
    return { kind: 'failed', error, revision: 0 };
  }
}

// ============================================================================
// JSON Import / Export & Spoiler-Free Career Share Report
// ============================================================================

export interface ImportSaveOptions {
  asCopy?: boolean;
}

export interface ExportShareReportOptions {
  includeSeed?: boolean;
}

export function exportSaveToJson(state: GameState): string {
  const payload = {
    format: 'pitchside-save',
    schemaVersion: state.schemaVersion ?? 2,
    exportedAt: Date.now(),
    state,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Exports a spoiler-free public career share report JSON.
 * Strictly strips ALL hidden values (hidden.pa, injuryProneness, tierErrorOffset,
 * internalSuccessProb, injectionRiskProb, ovrInternal, prngState, etc.).
 * Raw `seed` is omitted by default unless `options?.includeSeed === true`.
 */
export function exportCareerShareReport(
  state: GameState,
  options?: ExportShareReportOptions,
): string {
  const currentClub = state.player.isFreeAgent
    ? undefined
    : state.world.clubs[state.player.clubId];
  const currentLeague = currentClub ? state.world.leagues[currentClub.leagueId] : undefined;
  const allSeasonStats =
    state.player.currentSeasonStats.appearances > 0 &&
    !state.seasonHistory.some(
      (s) =>
        s.season === state.player.currentSeasonStats.season &&
        s.clubId === state.player.currentSeasonStats.clubId &&
        s.appearances === state.player.currentSeasonStats.appearances,
    )
      ? [...state.seasonHistory, state.player.currentSeasonStats]
      : [...state.seasonHistory];

  const totalAppearances = allSeasonStats.reduce((sum, s) => sum + s.appearances, 0);
  const totalGoals = allSeasonStats.reduce((sum, s) => sum + s.goals, 0);
  const totalAssists = allSeasonStats.reduce((sum, s) => sum + s.assists, 0);
  const peakOvr = Math.max(
    state.player.ovr,
    ...allSeasonStats.map((s) => s.endOvr || state.player.ovr),
  );

  const report = {
    format: 'pitchside-career-share',
    schemaVersion: 1,
    exportedAt: Date.now(),
    ...(options?.includeSeed === true ? { seed: state.seed } : {}),
    mode: state.mode,
    eraStartYear: state.world.eraStartYear,
    currentSeason: state.season,
    currentWeek: state.week,
    retired: state.player.retired,
    player: {
      name: state.player.name,
      nationality: state.player.nationality,
      position: state.player.position,
      roleId: state.player.roleId,
      age: state.player.age,
      shirtNumber: state.player.shirtNumber,
      preferredFoot: state.player.preferredFoot,
      weakFoot: state.player.weakFoot,
      origin: state.player.origin,
      ovr: state.player.ovr,
      reputation: state.player.reputation,
      marketValue: state.player.marketValue,
      clubName: state.player.isFreeAgent ? '自由球员' : (currentClub?.name ?? state.player.clubId),
      leagueName: state.player.isFreeAgent ? '自由身市场' : (currentLeague?.name ?? ''),
      isFreeAgent: Boolean(state.player.isFreeAgent),
      attributes: deepClone(state.player.attributes),
      scoutSummary: {
        accuracyLevel: state.player.scoutReport.accuracyLevel,
        matchesObserved: state.player.scoutReport.matchesObserved,
        perceivedPotentialTier: state.player.scoutReport.perceivedPotentialTier,
        perceivedPotentialLabel: state.player.scoutReport.perceivedPotentialLabel,
        comparisonPlayer: state.player.scoutReport.comparisonPlayer,
        growthHint: state.player.scoutReport.growthHint,
      },
      traits: state.player.traits.map((t) => ({
        id: t.id,
        stage: t.stage,
        acquiredSeason: t.acquiredSeason,
        source: t.source,
      })),
      imprints: state.player.imprints.map((im) => ({
        id: im.id,
        name: im.name,
        polarity: im.polarity,
        earnedSeason: im.earnedSeason,
        clubName: im.clubName,
      })),
      nationalTeamCaps: state.player.nationalTeamCaps,
      nationalTeamGoals: state.player.nationalTeamGoals,
      nationalTeamAssists: state.player.nationalTeamAssists,
      retirementReason: state.player.retirementReason,
      retirementBiography: state.player.retirementBiography,
    },
    careerTotals: {
      totalAppearances,
      totalGoals,
      totalAssists,
      peakOvr,
      trophiesCount: state.trophies.length,
      clubsPlayed: Array.from(
        new Set(
          (state.player.formerClubIds ?? [])
            .map((id) => state.world.clubs[id]?.name)
            .filter((name): name is string => Boolean(name)),
        ),
      ),
    },
    seasonHistory: deepClone(allSeasonStats),
    trophies: deepClone(state.trophies),
    milestones: deepClone(state.milestones),
  };

  return JSON.stringify(report, null, 2);
}

export function importSaveFromJson(json: string, options?: ImportSaveOptions): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('存档导入失败：JSON 格式无效。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('存档导入失败：数据内容为空或格式不正确。');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format === 'pitchside-career-share') {
    throw new Error('存档导入失败：这是“生涯分享战报”文件，不含完整模拟状态，无法作为存档恢复。');
  }

  const candidate =
    obj.format === 'pitchside-save' && obj.state && typeof obj.state === 'object'
      ? (obj.state as Record<string, unknown>)
      : obj;

  const requiredKeys = ['saveId', 'seed', 'season', 'week', 'prngState', 'player', 'world', 'fixtures'];
  for (const key of requiredKeys) {
    if (!(key in candidate) || candidate[key] === null || candidate[key] === undefined) {
      throw new Error(`存档导入失败：缺少关键字段 "${key}"。`);
    }
  }

  if (typeof candidate.prngState !== 'number' || !Number.isFinite(candidate.prngState)) {
    throw new Error('存档导入失败：随机种子状态 prngState 无效。');
  }
  if (typeof candidate.season !== 'number' || typeof candidate.week !== 'number') {
    throw new Error('存档导入失败：赛季或周次字段无效。');
  }
  if (!Array.isArray(candidate.fixtures)) {
    throw new Error('存档导入失败：赛程 fixtures 字段必须为数组。');
  }

  const player = candidate.player as Record<string, unknown>;
  if (typeof player.name !== 'string' || typeof player.ovr !== 'number') {
    throw new Error('存档导入失败：球员档案字段不完整。');
  }
  if (!player.medical || typeof player.medical !== 'object') {
    throw new Error('存档导入失败：球员医疗档案 medical 缺失或损坏。');
  }
  if (!player.contract || typeof player.contract !== 'object') {
    throw new Error('存档导入失败：球员合同 contract 缺失或损坏。');
  }
  if (typeof player.clubId !== 'string' || !player.clubId) {
    throw new Error('存档导入失败：球员所属俱乐部 clubId 无效。');
  }

  const world = candidate.world as Record<string, unknown>;
  if (!world.clubs || typeof world.clubs !== 'object') {
    throw new Error('存档导入失败：世界俱乐部数据 world.clubs 缺失。');
  }
  const clubs = world.clubs as Record<string, unknown>;
  if (!(player.clubId in clubs)) {
    throw new Error(`存档导入失败：引用断裂，未在世界数据中找到俱乐部 "${player.clubId}"。`);
  }

  const migrated = deepClone(candidate as unknown as GameState);

  // Version / legacy field safe migration
  migrated.schemaVersion = Math.max(2, migrated.schemaVersion ?? 1);
  if (!Array.isArray(migrated.player.formerClubIds)) {
    const historyIds = migrated.seasonHistory.map((s) => s.clubId).filter(Boolean);
    migrated.player.formerClubIds = Array.from(new Set([...historyIds, migrated.player.clubId]));
  }
  if (migrated.player.isFreeAgent === undefined) {
    migrated.player.isFreeAgent = false;
  }
  if (migrated.player.parentContract === undefined) {
    migrated.player.parentContract = null;
  }
  if (!migrated.player.competitionStats) {
    migrated.player.competitionStats = {};
  }
  if (!migrated.autoStop.preset) {
    migrated.autoStop.preset = 'balanced';
  }
  if (!migrated.autoStop.autoPlayStyle) {
    migrated.autoStop.autoPlayStyle = 'balanced';
  }
  if (migrated.pendingLoanBuyout === undefined) {
    migrated.pendingLoanBuyout = null;
  }

  // Repair legacy activeLiveMatch.fixtureId reference
  if (migrated.activeLiveMatch) {
    const live = migrated.activeLiveMatch;
    if (!live.fixtureId && live.fixture?.id) {
      live.fixtureId = live.fixture.id;
    }
    const referenced = migrated.fixtures.find((f) => f.id === live.fixtureId);
    if (!referenced) {
      // If the referenced fixture vanished or is invalid, clear stale live match cleanly
      migrated.activeLiveMatch = null;
    } else if (referenced.played) {
      migrated.activeLiveMatch = null;
    } else {
      live.fixture = deepClone(referenced);
    }
  }

  // Option: import as an independent copy so existing slot is never overwritten
  if (options?.asCopy) {
    const randSuffix = Math.floor(Math.random() * 10_000)
      .toString(36)
      .padStart(3, '0');
    migrated.saveId = `save_${migrated.seed}_${Date.now()}_c${randSuffix}`;
  }

  migrated.lastUpdatedAt = Date.now();
  return migrated;
}

// ============================================================================
// Custom World Data Packs
// ============================================================================

function generatePackId(packName: string): string {
  const slug = packName
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `pack_${slug || 'custom'}_${Date.now()}`;
}

export async function saveCustomPack(pack: CustomWorldPack): Promise<StoredCustomPack> {
  if (!pack.packName || !pack.packVersion) {
    throw new Error('自定义数据包缺少 packName 或 packVersion 字段。');
  }
  const existingId = (pack as Partial<StoredCustomPack>).id;
  const stored: StoredCustomPack = {
    ...deepClone(pack),
    id: existingId && typeof existingId === 'string' ? existingId : generatePackId(pack.packName),
    savedAt: Date.now(),
  };

  const db = getDb();
  if (db) {
    await db.customPacks.put(stored);
  } else {
    memoryCustomPacks.set(stored.id, stored);
  }
  return stored;
}

export async function loadCustomPacks(): Promise<StoredCustomPack[]> {
  const db = getDb();
  if (db) {
    const packs = await db.customPacks.orderBy('savedAt').reverse().toArray();
    return packs.map((p) => deepClone(p));
  }
  return Array.from(memoryCustomPacks.values())
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((p) => deepClone(p));
}

export async function deleteCustomPack(id: string): Promise<void> {
  const db = getDb();
  if (db) {
    await db.customPacks.delete(id);
  } else {
    memoryCustomPacks.delete(id);
  }
}
