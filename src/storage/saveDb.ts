// ============================================================================
// IndexedDB Persistence Layer (Dexie.js) with safe Node/Vitest Fallback
// Stores multi-slot saves, cross-run Hall of Fame, and custom world data packs
// ============================================================================

import Dexie, { type Table } from 'dexie';
import type {
  CustomWorldPack,
  GameState,
  HallOfFameEntry,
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
  const clubName = state.world.clubs[state.player.clubId]?.name ?? state.player.clubId;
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

export async function saveGameSlot(state: GameState): Promise<SaveSlotSummary> {
  const stampedState: GameState = {
    ...deepClone(state),
    lastUpdatedAt: Date.now(),
  };
  const summary = buildSaveSummary(stampedState);
  const record: StoredSaveRecord = {
    saveId: stampedState.saveId,
    lastUpdatedAt: stampedState.lastUpdatedAt,
    retired: stampedState.player.retired ? 1 : 0,
    summary,
    state: stampedState,
  };

  const db = getDb();
  if (db) {
    await db.saves.put(record);
  } else {
    memorySaves.set(record.saveId, record);
  }
  return summary;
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

// ============================================================================
// JSON Import / Export
// ============================================================================

export function exportSaveToJson(state: GameState): string {
  const payload = {
    format: 'pitchside-save',
    exportedAt: Date.now(),
    state,
  };
  return JSON.stringify(payload, null, 2);
}

export function importSaveFromJson(json: string): GameState {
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
  const candidate =
    obj.format === 'pitchside-save' && obj.state && typeof obj.state === 'object'
      ? (obj.state as Record<string, unknown>)
      : obj;

  const requiredKeys = ['saveId', 'seed', 'season', 'week', 'player', 'world'];
  for (const key of requiredKeys) {
    if (!(key in candidate) || candidate[key] === null || candidate[key] === undefined) {
      throw new Error(`存档导入失败：缺少关键字段 "${key}"。`);
    }
  }

  const player = candidate.player as Record<string, unknown>;
  if (typeof player.name !== 'string' || typeof player.ovr !== 'number') {
    throw new Error('存档导入失败：球员档案字段不完整。');
  }

  return deepClone(candidate as unknown as GameState);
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
