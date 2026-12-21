// ============================================================================
// Pure Read-Only Retired Career Museum Projection Engine
// Zero React/DOM dependencies, zero RNG, zero mutation, zero fog-of-war leaks.
// Enforces Invariants #93 (Purity & Fog), #94 (Ordinary Hero Dignity),
// and #96 (Prototype Safety & Corrupted Nested Field Defense).
// ============================================================================

import { COUNTRIES_MAP } from '../data/countries';
import { getRolesByPosition } from '../data/rolesAndTraits';
import { summarizeCareerMemories } from './careerMemories';
import { evaluateEmergentCareerPath, type EmergentCareerPathReport } from './careerPaths';
import { formatSeasonLabel, POSITION_META } from './constants';
import {
  BODY_PART_SET,
  CAREER_MEMORY_TAG_SET,
  CAUSAL_CHAIN_ID_SET,
  hasOwn,
  isEnumValue,
  isFiniteNumber,
  isNonEmptyString,
  isPlainObject,
  isSafeEntityKey,
  MATCH_COMPETITION_TYPE_SET,
  safeGet,
} from './safeLookup';
import type {
  BodyPart,
  CareerMatchMemory,
  CareerMemoryTag,
  CareerMilestone,
  CausalEchoRecord,
  ClubData,
  GameState,
  ManagerEntity,
  MatchCompetitionType,
  NpcRelationship,
  Position,
  TrophyRecord,
} from './types';

// ============================================================================
// Exported Contract Types
// ============================================================================

export interface CareerMuseumMoment {
  id: string;
  season: number;
  week: number;
  hasExactWeek?: boolean;
  tag: string;
  title: string;
  detail: string;
  clubOrTeam: string;
  tone: 'gold' | 'emerald' | 'sky' | 'amber' | 'crimson';
}

export interface CareerMuseumPerson {
  id: string;
  name: string;
  roleLabel: string;
  clubOrContext: string;
  relationNote: string;
  seasonsTogetherLabel: string;
}

export interface CareerMuseumFootnote {
  label: string;
  value: string;
  note: string;
}

export interface Run2ChallengeHook {
  id: string;
  title: string;
  tagline: string;
  inspirationNote: string;
  suggestedMode: 'modern';
  suggestedStartYear: number;
  suggestedPosition: Position;
  suggestedNationality: string;
  seedTag: string;
}

export interface CareerMuseumReport {
  playerName: string;
  careerSpanLabel: string;
  ordinaryHeroTitle: string;
  epitaph: string;
  whoRemembersMe: string;
  whatILeftBehind: string;
  careerAvgRatingLabel: string;
  humanFootnotes: CareerMuseumFootnote[];
  timeline: CareerMuseumMoment[];
  keyPeople: CareerMuseumPerson[];
  turningPoints: string[];
  honestRegrets: string[];
  regretResolutionNote: string;
  emergentPath: EmergentCareerPathReport;
  run2Hooks: Run2ChallengeHook[];
}

// ============================================================================
// Constants & Prototype-Safe Helpers (#89 / #96)
// ============================================================================

const MODERN_START_YEAR = 2025;
const FALLBACK_NATIONALITY = 'ENG';
const FALLBACK_POSITION: Position = 'CM';
const MAX_TIMELINE_MOMENTS = 10;
const MAX_KEY_PEOPLE = 3;
const MAX_TURNING_POINTS = 5;
const MAX_HONEST_REGRETS = 4;
const MAX_RUN2_HOOKS = 2;

const EXTRA_UNSAFE_KEYS = new Set<string>(['toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf']);
const CORRUPTED_TEXT_RE = /\[object Object\]|\bNaN\b|\b(?:-)?Infinity\b|\bundefined\b/g;
const SEED_TAG_RE = /^[A-Z0-9_-]{3,48}$/;
const VALID_TROPHY_TIERS = new Set<TrophyRecord['tier']>(['legendary', 'major', 'minor', 'individual']);
const VALID_MILESTONE_CATEGORIES = new Set<CareerMilestone['category']>([
  'debut',
  'transfer',
  'trophy',
  'injury',
  'record',
  'imprint',
  'international',
  'retirement',
]);

function isValidExactSeason(raw: unknown): raw is number {
  return isFiniteNumber(raw) && Number.isInteger(raw) && raw >= 1950 && raw < Number.MAX_SAFE_INTEGER - 1000;
}

function isValidExactWeek(raw: unknown): raw is number {
  return isFiniteNumber(raw) && Number.isInteger(raw) && raw >= 1 && raw <= 52;
}

/**
 * Shared pure finite integer sanitizer for direct UI numeric fields (age, caps, goals, assists, OVR, etc.).
 * Prevents malformed objects (`{ bad: 1 }`), NaN, or Infinity from crashing React SSR or leaking dirty text.
 */
export function sanitizeDisplayInt(raw: unknown, fallback = 0, min = 0, max = 999_999): number {
  if (!isFiniteNumber(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

function isWithinCareerDate(
  season: number,
  week: number,
  currentSeason: number,
  currentWeek: number,
): boolean {
  return season < currentSeason || (season === currentSeason && week <= currentWeek);
}

/**
 * Shared pure sanitizer for optional display text (e.g. retirementBiography, retirementReason).
 * Rejects non-strings (objects, numbers, null, undefined) and strips corrupted formatting tokens.
 */
export function sanitizeOptionalDisplayText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
    .replace(CORRUPTED_TEXT_RE, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned || cleaned === 'null') return null;
  return cleaned;
}

/**
 * Shared pure sanitizer for display TrophyRecord arrays (UI + archive safe).
 * Filters null/non-objects and entries missing valid id/name/season/clubName.
 */
export function sanitizeDisplayTrophies(raw: unknown): TrophyRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TrophyRecord[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (!isSafeLookupKey(item.id)) continue;
    if (!isFiniteNumber(item.season) || !Number.isInteger(item.season) || item.season < 1900 || item.season > 2200) {
      continue;
    }
    const name = cleanText(item.name, '', 80);
    const clubName = cleanText(item.clubName, '', 64);
    if (!name || !clubName) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const competitionType: MatchCompetitionType | 'award' =
      item.competitionType === 'award' || isEnumValue(item.competitionType, MATCH_COMPETITION_TYPE_SET)
        ? (item.competitionType as MatchCompetitionType | 'award')
        : 'award';
    const tier: TrophyRecord['tier'] =
      typeof item.tier === 'string' && VALID_TROPHY_TIERS.has(item.tier as TrophyRecord['tier'])
        ? (item.tier as TrophyRecord['tier'])
        : 'minor';
    out.push({
      id: item.id,
      season: item.season,
      name,
      competitionType,
      clubName,
      tier,
    });
  }
  return out;
}

/**
 * Shared pure sanitizer for display CareerMilestone arrays (UI + archive safe).
 * Filters null/non-objects, validates title/detail/season/week, and forces category allowlist.
 */
export function sanitizeDisplayMilestones(raw: unknown): CareerMilestone[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CareerMilestone[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (!isFiniteNumber(item.season) || !Number.isInteger(item.season) || item.season < 1900 || item.season > 2200) {
      continue;
    }
    if (!isValidExactWeek(item.week)) continue;
    const title = cleanText(item.title, '', 80);
    const detail = cleanText(item.detail, '', 200);
    if (!title || !detail) continue;
    const category: CareerMilestone['category'] =
      typeof item.category === 'string' &&
      !isDangerousKey(item.category) &&
      VALID_MILESTONE_CATEGORIES.has(item.category as CareerMilestone['category'])
        ? (item.category as CareerMilestone['category'])
        : 'record';
    const dedupKey = `${item.season}|${item.week}|${title}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({
      season: item.season,
      week: item.week,
      title,
      detail,
      category,
    });
  }
  return out;
}

/**
 * Shared pure sanitizer for display CausalEchoRecord arrays (UI + archive safe).
 */
export function sanitizeDisplayCausalEchoes(raw: unknown): CausalEchoRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CausalEchoRecord[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (!isSafeLookupKey(item.id)) continue;
    if (!isEnumValue(item.chainId, CAUSAL_CHAIN_ID_SET)) continue;
    if (
      !isFiniteNumber(item.sourceSeason) ||
      !Number.isInteger(item.sourceSeason) ||
      item.sourceSeason < 1900 ||
      item.sourceSeason > 2200
    ) {
      continue;
    }
    if (
      !isFiniteNumber(item.triggeredSeason) ||
      !Number.isInteger(item.triggeredSeason) ||
      item.triggeredSeason < 1900 ||
      item.triggeredSeason > 2200
    ) {
      continue;
    }
    if (!isValidExactWeek(item.triggeredWeek)) continue;
    const title = cleanText(item.title, '', 80);
    const originSummary = cleanText(item.originSummary, '', 160);
    const echoSummary = cleanText(item.echoSummary, '', 240);
    if (!title || !echoSummary) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const rec: CausalEchoRecord = {
      id: item.id,
      chainId: item.chainId,
      title,
      originSummary,
      echoSummary,
      sourceSeason: item.sourceSeason,
      triggeredSeason: item.triggeredSeason,
      triggeredWeek: item.triggeredWeek,
    };
    if (typeof item.choiceLabel === 'string') {
      const choiceLabel = cleanText(item.choiceLabel, '', 80);
      if (choiceLabel) rec.choiceLabel = choiceLabel;
    }
    if (isSafeLookupKey(item.sourceNpcId)) rec.sourceNpcId = item.sourceNpcId;
    if (typeof item.sourceNpcName === 'string') {
      const sourceNpcName = cleanText(item.sourceNpcName, '', 48);
      if (sourceNpcName) rec.sourceNpcName = sourceNpcName;
    }
    if (isSafeLookupKey(item.sourceClubId)) rec.sourceClubId = item.sourceClubId;
    if (isSafeLookupKey(item.sourceFixtureId)) rec.sourceFixtureId = item.sourceFixtureId;
    if (isSafeLookupKey(item.sourceMemoryId)) rec.sourceMemoryId = item.sourceMemoryId;
    if (isEnumValue(item.bodyPart, BODY_PART_SET)) rec.bodyPart = item.bodyPart as BodyPart;
    if (isSafeLookupKey(item.consequenceManagerId)) rec.consequenceManagerId = item.consequenceManagerId;
    if (isSafeLookupKey(item.consequenceOfferId)) rec.consequenceOfferId = item.consequenceOfferId;
    out.push(rec);
  }
  return out;
}

/**
 * Shared pure sanitizer for display CareerMatchMemory arrays (UI + archive safe).
 */
export function sanitizeDisplayCareerMemories(raw: unknown): CareerMatchMemory[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CareerMatchMemory[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (!isSafeLookupKey(item.id)) continue;
    if (!isEnumValue(item.tag, CAREER_MEMORY_TAG_SET)) continue;
    if (
      !isFiniteNumber(item.season) ||
      !Number.isInteger(item.season) ||
      item.season < 1900 ||
      item.season > 2200
    ) {
      continue;
    }
    if (!isValidExactWeek(item.week)) continue;
    const competitionName = cleanText(item.competitionName, '', 64);
    const opponentName = cleanText(item.opponentName, '', 64);
    const scoreline = cleanText(item.scoreline, '', 24);
    const headline = cleanText(item.headline, '', 140);
    if (!competitionName || !opponentName || !headline) continue;
    const fixtureId = isSafeLookupKey(item.fixtureId) ? item.fixtureId : item.id;
    const dedupKey = `fx:${fixtureId}|${item.tag}`;
    if (seen.has(item.id) || seen.has(dedupKey)) continue;
    seen.add(item.id);
    seen.add(dedupKey);
    const minute = safeNonNegInt(item.minute, 0, 130);
    const importance = Math.min(5, Math.max(1, Math.trunc(safeNum(item.importance, 3)))) as 1 | 2 | 3 | 4 | 5;
    const rec: CareerMatchMemory = {
      id: item.id,
      fixtureId,
      season: item.season,
      week: item.week,
      competitionId: cleanText(item.competitionId, '', 48),
      competitionName,
      opponentId: cleanText(item.opponentId, '', 48),
      opponentName,
      minute,
      tag: item.tag,
      scoreline,
      headline,
      importance,
      consequenceIds: Array.isArray(item.consequenceIds)
        ? item.consequenceIds.filter((c): c is string => isSafeLookupKey(c))
        : [],
    };
    if (isEnumValue(item.bodyPart, BODY_PART_SET)) rec.bodyPart = item.bodyPart as BodyPart;
    out.push(rec);
  }
  return out;
}

function isDangerousKey(value: string): boolean {
  return value === '__proto__' || value === 'constructor' || value === 'prototype' || EXTRA_UNSAFE_KEYS.has(value);
}

function isSafeLookupKey(value: unknown): value is string {
  return isSafeEntityKey(value) && !EXTRA_UNSAFE_KEYS.has(value);
}

function cleanText(raw: unknown, fallback = '', maxLen = 120): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(CORRUPTED_TEXT_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === 'null') return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function hasCorruptedToken(text: string): boolean {
  return (
    text.includes('[object Object]') ||
    /\bNaN\b/.test(text) ||
    /\b(?:-)?Infinity\b/.test(text) ||
    /\bundefined\b/.test(text)
  );
}

function safeNum(raw: unknown, fallback = 0): number {
  return isFiniteNumber(raw) ? raw : fallback;
}

function safeNonNegInt(raw: unknown, fallback = 0, max = 1_000_000): number {
  const n = Math.trunc(safeNum(raw, fallback));
  if (n < 0) return 0;
  return Math.min(max, n);
}

function safeSeason(raw: unknown, fallback = MODERN_START_YEAR): number {
  const n = Math.trunc(safeNum(raw, fallback));
  if (n < 1900 || n > 2200) return fallback;
  return n;
}

function safeWeek(raw: unknown, fallback = 1): number {
  const n = Math.trunc(safeNum(raw, fallback));
  if (n < 1) return 1;
  if (n > 52) return 52;
  return n;
}

function safePosition(raw: unknown): Position {
  if (isSafeLookupKey(raw) && hasOwn(POSITION_META, raw)) {
    const pos = raw as Position;
    if (getRolesByPosition(pos).length > 0) return pos;
  }
  return FALLBACK_POSITION;
}

function safeNationalityCode(raw: unknown): string {
  if (isSafeLookupKey(raw) && safeGet(COUNTRIES_MAP, raw) !== undefined) {
    return raw;
  }
  return FALLBACK_NATIONALITY;
}

function safeCountryDisplayName(raw: unknown): string {
  if (isSafeLookupKey(raw)) {
    const data = safeGet(COUNTRIES_MAP, raw);
    if (data && isNonEmptyString(data.name)) {
      return cleanText(data.name, raw, 32);
    }
  }
  return cleanText(raw, '未知国家', 32);
}

function safeClubRecord(clubs: unknown, clubId: unknown): ClubData | undefined {
  if (!isPlainObject(clubs) || !isSafeLookupKey(clubId)) return undefined;
  const raw = safeGet(clubs, clubId);
  return isPlainObject(raw) ? (raw as unknown as ClubData) : undefined;
}

function safeClubName(clubs: unknown, clubId: unknown, fallback = ''): string {
  const club = safeClubRecord(clubs, clubId);
  if (!club) return fallback;
  return cleanText(club.name, cleanText(club.shortName, fallback, 48), 48);
}

function safeStadiumName(clubs: unknown, clubId: unknown): string {
  const club = safeClubRecord(clubs, clubId);
  if (!club) return '';
  return cleanText(club.stadiumName, '', 48);
}

function safeManagerRecord(managers: unknown, managerId: unknown): ManagerEntity | undefined {
  if (!isPlainObject(managers) || !isSafeLookupKey(managerId)) return undefined;
  const raw = safeGet(managers, managerId);
  return isPlainObject(raw) ? (raw as unknown as ManagerEntity) : undefined;
}

function formatSafeSeasonLabel(season: number): string {
  return formatSeasonLabel(safeSeason(season, MODERN_START_YEAR));
}

function ensureSentenceEnd(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return /[。！？!?]$/.test(t) ? t : `${t}。`;
}

function stripTrailingPunct(text: string): string {
  return text.trim().replace(/[。！!；;，,]+$/, '');
}

// ============================================================================
// Defensive Normalization of Read-Only Slices
// ============================================================================

interface SafeSeasonRow {
  season: number;
  age: number;
  clubId: string;
  clubName: string;
  leagueName: string;
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  avgRating: number;
  manOfTheMatch: number;
  yellowCards: number;
  redCards: number;
  cleanSheets: number;
  endOvr: number;
}

interface SafeTrophy {
  id: string;
  season: number;
  name: string;
  competitionType: string;
  clubName: string;
  tier: 'legendary' | 'major' | 'minor' | 'individual';
}

interface SafeMilestone {
  season: number;
  week: number;
  hasValidWeek: boolean;
  title: string;
  detail: string;
  category: string;
}

interface SafeMemory {
  raw: CareerMatchMemory;
  id: string;
  fixtureId: string;
  season: number;
  week: number;
  hasValidWeek: boolean;
  minute: number;
  tag: CareerMemoryTag;
  competitionName: string;
  opponentName: string;
  scoreline: string;
  headline: string;
  importance: number;
}

interface SafeEcho {
  id: string;
  chainId: string;
  title: string;
  originSummary: string;
  echoSummary: string;
  sourceSeason: number;
  triggeredSeason: number;
  triggeredWeek: number;
  hasValidWeek: boolean;
  sourceNpcId: string;
  sourceNpcName: string;
  sourceClubId: string;
  consequenceManagerId: string;
}

interface SafeRelationship {
  id: string;
  name: string;
  clubId: string;
  clubName: string;
  type: 'rival_internal' | 'rival_league' | 'mentor' | 'ally';
  affinity: number;
  intensity: number;
  headToHeadMatches: number;
  firstMetSeason: number | null;
  retiredToManagerId: string;
  historyNotes: string[];
}

function normalizeSeasonRow(
  raw: unknown,
  clubs: unknown,
  fallbackSeason: number,
): SafeSeasonRow | null {
  if (!isPlainObject(raw)) return null;
  const season = safeSeason(raw.season, fallbackSeason);
  const clubId = isSafeLookupKey(raw.clubId) ? raw.clubId : '';
  const clubName = cleanText(raw.clubName, safeClubName(clubs, clubId, ''), 48);
  const appearances = safeNonNegInt(raw.appearances, 0, 120);
  const starts = Math.min(appearances, safeNonNegInt(raw.starts, 0, 120));
  const rawAvg = safeNum(raw.avgRating, 0);
  const avgRating = rawAvg > 0 && rawAvg <= 10 ? rawAvg : 0;
  return {
    season,
    age: safeNonNegInt(raw.age, 0, 60),
    clubId,
    clubName,
    leagueName: cleanText(raw.leagueName, '', 40),
    appearances,
    starts,
    minutes: safeNonNegInt(raw.minutes, 0, 15_000),
    goals: safeNonNegInt(raw.goals, 0, 200),
    assists: safeNonNegInt(raw.assists, 0, 200),
    avgRating,
    manOfTheMatch: safeNonNegInt(raw.manOfTheMatch, 0, 120),
    yellowCards: safeNonNegInt(raw.yellowCards, 0, 60),
    redCards: safeNonNegInt(raw.redCards, 0, 20),
    cleanSheets: safeNonNegInt(raw.cleanSheets, 0, 120),
    endOvr: safeNonNegInt(raw.endOvr, 0, 99),
  };
}

function extractSeasonRows(state: Readonly<GameState>): SafeSeasonRow[] {
  const world = isPlainObject(state.world) ? state.world : null;
  const clubs = world ? world.clubs : null;
  const fallbackSeason = safeSeason(state.season, MODERN_START_YEAR);
  const rows: SafeSeasonRow[] = [];

  if (Array.isArray(state.seasonHistory)) {
    for (const item of state.seasonHistory) {
      const normalized = normalizeSeasonRow(item, clubs, fallbackSeason);
      if (normalized) rows.push(normalized);
    }
  }

  // Read-only inclusion of unmerged currentSeasonStats when appearances > 0
  const player = isPlainObject(state.player) ? state.player : null;
  if (player && isPlainObject(player.currentSeasonStats)) {
    const current = normalizeSeasonRow(player.currentSeasonStats, clubs, fallbackSeason);
    if (current && current.appearances > 0) {
      const alreadyExists = rows.some(
        (r) => r.season === current.season && r.clubId === current.clubId && r.clubName === current.clubName,
      );
      if (!alreadyExists) {
        rows.push(current);
      }
    }
  }

  rows.sort((a, b) => a.season - b.season || b.appearances - a.appearances || a.clubId.localeCompare(b.clubId));
  return rows;
}

function extractTrophies(rawTrophies: unknown, clubs: unknown, fallbackSeason: number): SafeTrophy[] {
  if (!Array.isArray(rawTrophies)) return [];
  const validTiers = new Set(['legendary', 'major', 'minor', 'individual']);
  const seen = new Set<string>();
  const out: SafeTrophy[] = [];

  for (let i = 0; i < rawTrophies.length; i++) {
    const item = rawTrophies[i];
    if (!isPlainObject(item)) continue;
    const raw = item as Partial<TrophyRecord>;
    const name = cleanText(raw.name, '', 60);
    if (!name) continue;
    const season = safeSeason(raw.season, fallbackSeason);
    const clubName = cleanText(raw.clubName, safeClubName(clubs, (raw as { clubId?: unknown }).clubId, ''), 48);
    const id = isSafeLookupKey(raw.id) ? raw.id : `trophy_${season}_${i}_${name}`;
    const dedupKey = isSafeLookupKey(raw.id) ? `id:${raw.id}` : `sig:${season}|${name}|${clubName}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const tier =
      typeof raw.tier === 'string' && validTiers.has(raw.tier)
        ? (raw.tier as SafeTrophy['tier'])
        : 'minor';
    out.push({
      id,
      season,
      name,
      competitionType: cleanText(raw.competitionType, 'award', 32),
      clubName,
      tier,
    });
  }

  return out;
}

function extractMilestones(rawMilestones: unknown, fallbackSeason: number): SafeMilestone[] {
  if (!Array.isArray(rawMilestones)) return [];
  const seen = new Set<string>();
  const out: SafeMilestone[] = [];

  for (const item of rawMilestones) {
    if (!isPlainObject(item)) continue;
    const raw = item as Partial<CareerMilestone>;
    const title = cleanText(raw.title, '', 72);
    if (!title) continue;
    const season = safeSeason(raw.season, fallbackSeason);
    const hasValidWeek = isValidExactSeason(raw.season) && isValidExactWeek(raw.week);
    const week = safeWeek(raw.week, 1);
    const key = `${season}|${week}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      season,
      week,
      hasValidWeek,
      title,
      detail: cleanText(raw.detail, '', 180),
      category: cleanText(raw.category, 'record', 24),
    });
  }

  return out;
}

function extractMemories(rawMemories: unknown, fallbackSeason: number): SafeMemory[] {
  if (!Array.isArray(rawMemories)) return [];
  const seen = new Set<string>();
  const out: SafeMemory[] = [];

  for (let i = 0; i < rawMemories.length; i++) {
    const item = rawMemories[i];
    if (!isPlainObject(item)) continue;
    if (!isEnumValue(item.tag, CAREER_MEMORY_TAG_SET)) continue;
    const season = safeSeason(item.season, fallbackSeason);
    const hasValidWeek = isValidExactSeason(item.season) && isValidExactWeek(item.week);
    const week = safeWeek(item.week, 1);
    const minute = safeNonNegInt(item.minute, 0, 130);
    const fixtureId = isSafeLookupKey(item.fixtureId) ? item.fixtureId : '';
    const id = isSafeLookupKey(item.id) ? item.id : `mem_${season}_${week}_${item.tag}_${i}`;
    const dedupKey = fixtureId ? `fx:${fixtureId}|${item.tag}` : `id:${id}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const competitionName = cleanText(item.competitionName, '关键赛事', 48);
    const opponentName = cleanText(item.opponentName, '对手', 48);
    const scoreline = cleanText(item.scoreline, '', 24);
    const headline = cleanText(item.headline, '', 120);
    const importance = Math.min(5, Math.max(1, Math.trunc(safeNum(item.importance, 3))));

    const sanitizedRaw: CareerMatchMemory = {
      id,
      fixtureId: fixtureId || id,
      season,
      week,
      competitionId: cleanText(item.competitionId, '', 40),
      competitionName,
      opponentId: cleanText(item.opponentId, '', 40),
      opponentName,
      minute,
      tag: item.tag,
      scoreline,
      headline,
      importance: importance as 1 | 2 | 3 | 4 | 5,
      consequenceIds: Array.isArray(item.consequenceIds)
        ? item.consequenceIds.filter((c): c is string => isSafeLookupKey(c))
        : [],
    };

    out.push({
      raw: sanitizedRaw,
      id,
      fixtureId: fixtureId || id,
      season,
      week,
      hasValidWeek,
      minute,
      tag: item.tag,
      competitionName,
      opponentName,
      scoreline,
      headline,
      importance,
    });
  }

  return out;
}

function extractCausalEchoes(rawEchoes: unknown, fallbackSeason: number): SafeEcho[] {
  if (!Array.isArray(rawEchoes)) return [];
  const seen = new Set<string>();
  const out: SafeEcho[] = [];

  for (let i = 0; i < rawEchoes.length; i++) {
    const item = rawEchoes[i];
    if (!isPlainObject(item)) continue;
    const raw = item as Partial<CausalEchoRecord>;
    if (!isEnumValue(raw.chainId, CAUSAL_CHAIN_ID_SET)) continue;
    const title = cleanText(raw.title, '', 72);
    const echoSummary = cleanText(raw.echoSummary, '', 200);
    if (!title || !echoSummary) continue;
    const id = isSafeLookupKey(raw.id) ? raw.id : `echo_${raw.chainId}_${i}`;
    if (seen.has(id)) continue;
    seen.add(id);

    out.push({
      id,
      chainId: raw.chainId,
      title,
      originSummary: cleanText(raw.originSummary, '', 140),
      echoSummary,
      sourceSeason: safeSeason(raw.sourceSeason, fallbackSeason),
      triggeredSeason: safeSeason(raw.triggeredSeason, fallbackSeason),
      triggeredWeek: safeWeek(raw.triggeredWeek, 1),
      hasValidWeek: isValidExactSeason(raw.triggeredSeason) && isValidExactWeek(raw.triggeredWeek),
      sourceNpcId: isSafeLookupKey(raw.sourceNpcId) ? raw.sourceNpcId : '',
      sourceNpcName: cleanText(raw.sourceNpcName, '', 48),
      sourceClubId: isSafeLookupKey(raw.sourceClubId) ? raw.sourceClubId : '',
      consequenceManagerId: isSafeLookupKey(raw.consequenceManagerId) ? raw.consequenceManagerId : '',
    });
  }

  return out;
}

function extractRelationships(rawRels: unknown, clubs: unknown): SafeRelationship[] {
  if (!Array.isArray(rawRels)) return [];
  const validTypes = new Set(['rival_internal', 'rival_league', 'mentor', 'ally']);
  const seen = new Set<string>();
  const out: SafeRelationship[] = [];

  for (const item of rawRels) {
    if (!isPlainObject(item)) continue;
    const raw = item as Partial<NpcRelationship>;
    if (!isSafeLookupKey(raw.id)) continue;
    const name = cleanText(raw.name, '', 48);
    if (!name || seen.has(raw.id)) continue;
    seen.add(raw.id);

    const type =
      typeof raw.type === 'string' && validTypes.has(raw.type)
        ? (raw.type as SafeRelationship['type'])
        : 'ally';
    const clubId = isSafeLookupKey(raw.clubId) ? raw.clubId : '';
    const clubName = cleanText(raw.clubName, safeClubName(clubs, clubId, ''), 48);
    const firstMetSeason = isFiniteNumber(raw.firstMetSeason)
      ? safeSeason(raw.firstMetSeason, MODERN_START_YEAR)
      : null;
    const historyNotes = Array.isArray(raw.historyNotes)
      ? raw.historyNotes.map((n) => cleanText(n, '', 100)).filter(Boolean)
      : [];

    out.push({
      id: raw.id,
      name,
      clubId,
      clubName,
      type,
      affinity: Math.max(-100, Math.min(100, safeNum(raw.affinity, 0))),
      intensity: Math.max(0, Math.min(100, safeNum(raw.intensity, 0))),
      headToHeadMatches: safeNonNegInt(raw.headToHeadMatches, 0, 200),
      firstMetSeason,
      retiredToManagerId: isSafeLookupKey(raw.retiredToManagerId) ? raw.retiredToManagerId : '',
      historyNotes,
    });
  }

  return out;
}

// ============================================================================
// Key People Builder (Max 3, Strictly Real Entities Only)
// ============================================================================

function managerRoleLabel(tag: string, hasEcho: boolean): string {
  switch (tag) {
    case '恩师':
      return hasEcho ? '生涯恩师 · 因果重逢' : '生涯恩师';
    case '信任':
      return '信赖主帅';
    case '怀疑':
      return '严苛主帅';
    case '交恶':
      return '昔日摩擦主帅';
    default:
      return hasEcho ? '共事主帅 · 旧谊回响' : '共事主帅';
  }
}

function buildKeyPeople(
  state: Readonly<GameState>,
  relationships: readonly SafeRelationship[],
  echoes: readonly SafeEcho[],
  endSeason: number,
): CareerMuseumPerson[] {
  const world = isPlainObject(state.world) ? state.world : null;
  const clubs = world ? world.clubs : null;
  const managersObj = world && isPlainObject(world.managers) ? world.managers : null;

  const referencedManagerIds = new Set<string>();
  const echoByEntityId = new Map<string, SafeEcho[]>();

  const attachEcho = (entityId: string, echo: SafeEcho) => {
    if (!isSafeLookupKey(entityId)) return;
    const list = echoByEntityId.get(entityId) ?? [];
    list.push(echo);
    echoByEntityId.set(entityId, list);
  };

  for (const e of echoes) {
    if (e.sourceNpcId) {
      attachEcho(e.sourceNpcId, e);
      if (managersObj && safeManagerRecord(managersObj, e.sourceNpcId)) {
        referencedManagerIds.add(e.sourceNpcId);
      }
    }
    if (e.consequenceManagerId) {
      attachEcho(e.consequenceManagerId, e);
      referencedManagerIds.add(e.consequenceManagerId);
    }
  }

  const retiredManagerOwner = new Map<string, SafeRelationship>();
  for (const rel of relationships) {
    if (rel.retiredToManagerId) {
      referencedManagerIds.add(rel.retiredToManagerId);
      retiredManagerOwner.set(rel.retiredToManagerId, rel);
    }
  }

  interface Candidate {
    id: string;
    score: number;
    person: CareerMuseumPerson;
  }

  const candidates: Candidate[] = [];
  const usedIds = new Set<string>();
  const usedManagerIds = new Set<string>();

  // 1. Relationships (merging 1:1 transformed mentor->manager entities)
  for (const rel of relationships) {
    const transformedMgr = rel.retiredToManagerId
      ? safeManagerRecord(managersObj, rel.retiredToManagerId)
      : undefined;
    const relEchoes = [
      ...(echoByEntityId.get(rel.id) ?? []),
      ...(rel.retiredToManagerId ? echoByEntityId.get(rel.retiredToManagerId) ?? [] : []),
    ];
    const uniqueEchoes = Array.from(new Map(relEchoes.map((e) => [e.id, e])).values());

    const mgrClubName = transformedMgr
      ? safeClubName(clubs, transformedMgr.currentClubId, '')
      : '';
    const clubContext = transformedMgr
      ? mgrClubName
        ? `${rel.clubName || '昔日同队'} → 执教${mgrClubName}`
        : `${rel.clubName || '昔日同队'} → 转型主帅`
      : rel.clubName || '职业赛场';

    const spanYears =
      rel.firstMetSeason !== null && endSeason >= rel.firstMetSeason
        ? endSeason - rel.firstMetSeason + 1
        : 0;
    const seasonsTogetherLabel =
      spanYears >= 2
        ? `跨越 ${spanYears} 季`
        : rel.headToHeadMatches > 0
          ? `交手 ${rel.headToHeadMatches} 场`
          : transformedMgr
            ? '从并肩到执教'
            : rel.type === 'mentor'
              ? '师徒相伴'
              : '曾同场同行';

    let roleLabel = '绿茵挚友';
    let roleBonus = 8;
    if (transformedMgr) {
      roleLabel = rel.type === 'mentor' ? '老将导师 · 转型主帅' : '旧日队友 · 转型主帅';
      roleBonus = 30;
    } else if (rel.type === 'mentor') {
      roleLabel = '更衣室导师';
      roleBonus = 18;
    } else if (rel.type === 'rival_league') {
      roleLabel = '联赛宿敌';
      roleBonus = 12;
    } else if (rel.type === 'rival_internal') {
      roleLabel = '队内劲敌';
      roleBonus = 10;
    }

    let relationNote = '';
    if (uniqueEchoes.length > 0) {
      relationNote = ensureSentenceEnd(stripTrailingPunct(uniqueEchoes[0].echoSummary));
    } else if (rel.historyNotes.length > 0) {
      relationNote = ensureSentenceEnd(stripTrailingPunct(rel.historyNotes[rel.historyNotes.length - 1]));
    } else if (transformedMgr) {
      relationNote = `昔日在 ${rel.clubName || '更衣室'} 传授经验的老将，后来亲自站上了场边教练席。`;
    } else if (rel.type === 'mentor') {
      relationNote = `在年轻起步与陷入低谷的岁月里，始终留在更衣室提供经验与支撑。`;
    } else if (rel.type === 'rival_league' || rel.type === 'rival_internal') {
      relationNote =
        rel.headToHeadMatches > 0
          ? `累计 ${rel.headToHeadMatches} 次正面交锋，彼此逼出了更强一面的自己。`
          : `在同赛场上的长期竞争，成为这段生涯最清晰的镜像。`;
    } else {
      relationNote = `曾在同一段赛程里并肩扛过胜负起伏的队友。`;
    }

    const score =
      uniqueEchoes.length * 40 +
      roleBonus +
      Math.min(24, spanYears * 3) +
      Math.abs(rel.affinity) * 0.45 +
      rel.intensity * 0.3 +
      Math.min(20, rel.headToHeadMatches * 2);

    usedIds.add(rel.id);
    if (rel.retiredToManagerId) {
      usedManagerIds.add(rel.retiredToManagerId);
    }

    candidates.push({
      id: rel.id,
      score,
      person: {
        id: rel.id,
        name: rel.name,
        roleLabel,
        clubOrContext: cleanText(clubContext, '职业赛场', 64),
        relationNote: cleanText(relationNote, '曾共同走过这段绿茵岁月。', 140),
        seasonsTogetherLabel,
      },
    });
  }

  // 2. Real Managers (strictly workedWithPlayer === true OR referenced by echoes / retiredToManagerId)
  if (managersObj) {
    const keys = Object.keys(managersObj).sort();
    for (const key of keys) {
      if (!isSafeLookupKey(key) || usedManagerIds.has(key) || usedIds.has(key)) continue;
      if (retiredManagerOwner.has(key)) continue;
      const mgr = safeManagerRecord(managersObj, key);
      if (!mgr) continue;
      const mgrId = isSafeLookupKey(mgr.id) ? mgr.id : key;
      if (usedManagerIds.has(mgrId) || usedIds.has(mgrId)) continue;

      const mgrEchoes = echoByEntityId.get(mgrId) ?? echoByEntityId.get(key) ?? [];
      const workedWithPlayer = mgr.workedWithPlayer === true;
      const isReferenced = referencedManagerIds.has(mgrId) || referencedManagerIds.has(key);
      if (!workedWithPlayer && !isReferenced) continue;

      const name = cleanText(mgr.name, '', 48);
      if (!name) continue;
      const seasons = safeNonNegInt(mgr.seasonsWorkedTogether, 0, 30);
      const trust = Math.max(0, Math.min(100, safeNum(mgr.trustInPlayer, 50)));
      const relTag = cleanText(mgr.relationshipTag, '中立', 16);
      const clubName =
        safeClubName(clubs, mgr.currentClubId, '') ||
        (Array.isArray(mgr.formerClubIds)
          ? mgr.formerClubIds.map((id) => safeClubName(clubs, id, '')).find(Boolean) ?? ''
          : '');

      const roleLabel = managerRoleLabel(relTag, mgrEchoes.length > 0);
      const seasonsTogetherLabel =
        seasons >= 1 ? `共事 ${seasons} 季` : mgrEchoes.length > 0 ? '跨季因果重逢' : '曾在场边指引';

      let relationNote = '';
      if (mgrEchoes.length > 0) {
        relationNote = ensureSentenceEnd(stripTrailingPunct(mgrEchoes[0].echoSummary));
      } else if (relTag === '恩师') {
        relationNote = `执教期间给予高度信任${seasons > 0 ? `，共事 ${seasons} 个赛季` : ''}，是生涯最关键的领路人之一。`;
      } else if (relTag === '交恶') {
        relationNote = `战术理念与出场安排的碰撞曾让更衣室气氛紧张，却也塑造了更强的心理韧性。`;
      } else if (relTag === '信任') {
        relationNote = `多次在关键阶段将主力位置交到脚下，见证了这段职业曲线的稳步成长。`;
      } else {
        relationNote = seasons > 0 ? `在 ${clubName || '俱乐部'} 并肩度过 ${seasons} 个赛季。` : `曾在重要节点留下真实的执教交集。`;
      }

      const roleBonus = relTag === '恩师' ? 20 : relTag === '交恶' ? 12 : relTag === '信任' ? 10 : 4;
      const score =
        mgrEchoes.length * 40 +
        roleBonus +
        Math.min(32, seasons * 8) +
        Math.abs(trust - 50) * 0.65;

      usedIds.add(mgrId);
      usedManagerIds.add(mgrId);

      candidates.push({
        id: mgrId,
        score,
        person: {
          id: mgrId,
          name,
          roleLabel,
          clubOrContext: cleanText(clubName || '主帅席位', '主帅席位', 64),
          relationNote: cleanText(relationNote, '曾共同走过这段绿茵岁月。', 140),
          seasonsTogetherLabel,
        },
      });
    }
  }

  // 3. Causal echo witnesses whose NPC record is not present in managers/relationships
  for (const e of echoes) {
    if (!e.sourceNpcId || !e.sourceNpcName) continue;
    if (usedIds.has(e.sourceNpcId) || usedManagerIds.has(e.sourceNpcId)) continue;
    usedIds.add(e.sourceNpcId);
    candidates.push({
      id: e.sourceNpcId,
      score: 36,
      person: {
        id: e.sourceNpcId,
        name: e.sourceNpcName,
        roleLabel: '因果故人',
        clubOrContext: safeClubName(clubs, e.sourceClubId, '昔日赛场'),
        relationNote: cleanText(ensureSentenceEnd(stripTrailingPunct(e.echoSummary)), '时间记住了这次重逢。', 140),
        seasonsTogetherLabel: `${formatSafeSeasonLabel(e.sourceSeason)} 起`,
      },
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return candidates.slice(0, MAX_KEY_PEOPLE).map((c) => c.person);
}

// ============================================================================
// Timeline Builder (Max 10, Chronological & Deduplicated)
// ============================================================================

interface MomentCandidate {
  moment: CareerMuseumMoment;
  priority: number;
  tieOrder: number;
  dedupKey: string;
}

function memoryMeta(tag: CareerMemoryTag): {
  label: string;
  tone: CareerMuseumMoment['tone'];
  bonus: number;
} {
  switch (tag) {
    case 'final_winner':
      return { label: '决赛铭刻', tone: 'gold', bonus: 42 };
    case 'international_glory':
      return { label: '国家荣耀', tone: 'gold', bonus: 44 };
    case 'penalty_redemption':
      return { label: '点球救赎', tone: 'emerald', bonus: 38 };
    case 'injured_trophy':
      return { label: '带伤捧杯', tone: 'amber', bonus: 36 };
    case 'loyalty_stand':
      return { label: '忠诚坚守', tone: 'emerald', bonus: 30 };
    case 'penalty_miss':
      return { label: '苦涩失点', tone: 'crimson', bonus: 30 };
    case 'red_card_heartbreak':
      return { label: '染红教训', tone: 'crimson', bonus: 26 };
    case 'former_club_away':
      return { label: '重返旧主', tone: 'sky', bonus: 28 };
  }
}

function memoryChronoOrder(m: SafeMemory): number {
  return m.season * 10_000 + m.week * 150 + Math.min(130, Math.max(0, m.minute));
}

function clampToCareerDate(
  season: number,
  week: number,
  currentSeason: number,
  currentWeek: number,
): { season: number; week: number } {
  const cappedSeason = Math.min(season, currentSeason);
  if (cappedSeason === currentSeason) {
    return { season: cappedSeason, week: Math.min(Math.max(1, week), currentWeek) };
  }
  return { season: cappedSeason, week: Math.min(52, Math.max(1, week)) };
}

function buildTimeline(
  rows: readonly SafeSeasonRow[],
  trophies: readonly SafeTrophy[],
  milestones: readonly SafeMilestone[],
  memories: readonly SafeMemory[],
  echoes: readonly SafeEcho[],
  isGK: boolean,
  hasRedeemedPenalty: boolean,
  currentSeason: number,
  currentWeek: number,
): CareerMuseumMoment[] {
  const candidates: MomentCandidate[] = [];

  // 1. Season anchors (debut, peak, finale) — only when real appearances exist (hasExactWeek: false)
  const playedRows = rows.filter((r) => r.appearances > 0);
  if (playedRows.length > 0) {
    const debut = playedRows[0];
    const finale = playedRows[playedRows.length - 1];
    const peak = [...playedRows].sort((a, b) => {
      const sa = a.endOvr * 1.1 + a.goals * 1.2 + a.assists * 0.9 + a.avgRating * 6 + a.cleanSheets * (isGK ? 1.5 : 0);
      const sb = b.endOvr * 1.1 + b.goals * 1.2 + b.assists * 0.9 + b.avgRating * 6 + b.cleanSheets * (isGK ? 1.5 : 0);
      return sb - sa || a.season - b.season;
    })[0];

    const debutDate = clampToCareerDate(debut.season, 1, currentSeason, currentWeek);
    candidates.push({
      priority: 95,
      tieOrder: 1,
      dedupKey: `season_debut_${debut.season}_${debut.clubId}`,
      moment: {
        id: `debut_${debut.season}_${debut.clubId || 'club'}`,
        season: debutDate.season,
        week: debutDate.week,
        hasExactWeek: false,
        tag: '首秀启程',
        title: `初登职业赛场（${formatSafeSeasonLabel(debut.season)}）`,
        detail: isGK
          ? `代表 ${debut.clubName || '俱乐部'} 出战 ${debut.appearances} 场，完成 ${debut.cleanSheets} 场零封。`
          : `代表 ${debut.clubName || '俱乐部'} 出战 ${debut.appearances} 场，留下 ${debut.goals} 球 ${debut.assists} 助攻。`,
        clubOrTeam: debut.clubName || '职业起步',
        tone: 'sky',
      },
    });

    if (
      peak &&
      !(peak.season === debut.season && peak.clubId === debut.clubId) &&
      !(peak.season === finale.season && peak.clubId === finale.clubId)
    ) {
      const peakDate = clampToCareerDate(peak.season, 38, currentSeason, currentWeek);
      candidates.push({
        priority: 86,
        tieOrder: 2,
        dedupKey: `season_peak_${peak.season}_${peak.clubId}`,
        moment: {
          id: `peak_${peak.season}_${peak.clubId || 'club'}`,
          season: peakDate.season,
          week: peakDate.week,
          hasExactWeek: false,
          tag: '巅峰赛季',
          title: `生涯最滚烫的一季（${formatSafeSeasonLabel(peak.season)}）`,
          detail: `${peak.appearances} 场${isGK ? ` · ${peak.cleanSheets} 场零封` : ` · ${peak.goals} 球 ${peak.assists} 助攻`}${peak.avgRating > 0 ? ` · 场均 ${peak.avgRating.toFixed(2)} 分` : ''}。`,
          clubOrTeam: peak.clubName || '巅峰之地',
          tone: 'emerald',
        },
      });
    }

    if (playedRows.length > 1 && !(finale.season === debut.season && finale.clubId === debut.clubId)) {
      // Never exceed actual retirement week (e.g. W6 of 2029/30)
      const finaleDate = clampToCareerDate(
        finale.season,
        finale.season === currentSeason ? currentWeek : 52,
        currentSeason,
        currentWeek,
      );
      candidates.push({
        priority: 92,
        tieOrder: 9,
        dedupKey: `season_finale_${finale.season}_${finale.clubId}`,
        moment: {
          id: `finale_${finale.season}_${finale.clubId || 'club'}`,
          season: finaleDate.season,
          week: finaleDate.week,
          hasExactWeek: false,
          tag: '终章谢幕',
          title: `最后一次身披战袍（${formatSafeSeasonLabel(finale.season)}）`,
          detail: `在 ${finale.clubName || '俱乐部'} 完成收官季 ${finale.appearances} 次出场，把余晖留给看台。`,
          clubOrTeam: finale.clubName || '收官之地',
          tone: 'amber',
        },
      });
    }
  }

  // 2. Trophies (season-level record, hasExactWeek: false)
  for (const t of trophies) {
    const isWorldCup = t.competitionType === 'world_cup' || t.name.includes('世界杯');
    const isBallon = t.name.includes('金球') || t.id.includes('ballon');
    const priority =
      t.tier === 'legendary' || isWorldCup || isBallon
        ? 98
        : t.tier === 'major'
          ? 84
          : t.tier === 'individual'
            ? 78
            : 66;
    const trophyDate = clampToCareerDate(
      t.season,
      t.season === currentSeason ? currentWeek : 44,
      currentSeason,
      currentWeek,
    );
    candidates.push({
      priority,
      tieOrder: 4,
      dedupKey: `trophy_${t.season}_${t.name}`,
      moment: {
        id: `trophy_${t.id}`,
        season: trophyDate.season,
        week: trophyDate.week,
        hasExactWeek: false,
        tag: isWorldCup ? '世界之巅' : isBallon ? '至高荣誉' : t.tier === 'individual' ? '个人荣光' : '捧杯时刻',
        title: `加冕「${t.name}」`,
        detail: `${formatSafeSeasonLabel(t.season)} 赛季${t.clubName ? `随 ${t.clubName}` : ''} 正式刻入荣誉殿堂。`,
        clubOrTeam: t.clubName || '荣誉档案',
        tone: 'gold',
      },
    });
  }

  // 3. Career match memories (authoritative exact week only when valid and <= retirement date)
  for (const m of memories) {
    const meta = memoryMeta(m.tag);
    // When penalty miss has been redeemed, frame the miss neutrally as part of the redemption arc
    const isRedeemedMiss = m.tag === 'penalty_miss' && hasRedeemedPenalty;
    const exact = m.hasValidWeek && isWithinCareerDate(m.season, m.week, currentSeason, currentWeek);
    const date = clampToCareerDate(m.season, m.week, currentSeason, currentWeek);
    candidates.push({
      priority: 52 + m.importance * 6 + meta.bonus * 0.4,
      tieOrder: 5,
      dedupKey: `mem_${m.fixtureId}_${m.tag}`,
      moment: {
        id: `mem_${m.id}`,
        season: date.season,
        week: date.week,
        hasExactWeek: exact,
        tag: isRedeemedMiss ? '风雨低谷' : meta.label,
        title: m.headline || `${m.competitionName} 对阵 ${m.opponentName}`,
        detail: `${m.competitionName} · 对阵 ${m.opponentName}${m.scoreline ? `（${m.scoreline}）` : ''}${isRedeemedMiss ? '，这段挫败在后来得到了正面回应。' : '。'}`,
        clubOrTeam: m.opponentName || m.competitionName,
        tone: isRedeemedMiss ? 'amber' : meta.tone,
      },
    });
  }

  // 4. Causal echoes (authoritative exact week only when valid and <= retirement date)
  for (const e of echoes) {
    const exact =
      e.hasValidWeek &&
      isWithinCareerDate(e.triggeredSeason, e.triggeredWeek, currentSeason, currentWeek);
    const date = clampToCareerDate(e.triggeredSeason, e.triggeredWeek, currentSeason, currentWeek);
    candidates.push({
      priority: e.chainId === 'causal_penalty_redemption_arc' ? 88 : 74,
      tieOrder: 6,
      dedupKey: `echo_${e.id}`,
      moment: {
        id: `echo_${e.id}`,
        season: date.season,
        week: date.week,
        hasExactWeek: exact,
        tag: '岁月回响',
        title: e.title,
        detail: ensureSentenceEnd(stripTrailingPunct(e.echoSummary)),
        clubOrTeam: e.sourceNpcName || formatSafeSeasonLabel(e.sourceSeason),
        tone: e.chainId === 'causal_mentor_becomes_manager' || e.chainId === 'causal_penalty_redemption_arc' ? 'emerald' : 'sky',
      },
    });
  }

  // 5. Milestones (authoritative exact week only when valid and <= retirement date)
  for (let i = 0; i < milestones.length; i++) {
    const ms = milestones[i];
    const exact =
      ms.hasValidWeek && isWithinCareerDate(ms.season, ms.week, currentSeason, currentWeek);
    const date = clampToCareerDate(ms.season, ms.week, currentSeason, currentWeek);
    const catTone: CareerMuseumMoment['tone'] =
      ms.category === 'trophy' || ms.category === 'international'
        ? 'gold'
        : ms.category === 'injury'
          ? 'crimson'
          : ms.category === 'imprint'
            ? 'emerald'
            : ms.category === 'transfer'
              ? 'sky'
              : 'amber';
    const catTag =
      ms.category === 'debut'
        ? '首秀节点'
        : ms.category === 'transfer'
          ? '转会节点'
          : ms.category === 'trophy'
            ? '夺冠节点'
            : ms.category === 'injury'
              ? '伤病考验'
              : ms.category === 'international'
                ? '国家队'
                : ms.category === 'imprint'
                  ? '生涯印记'
                  : ms.category === 'retirement'
                    ? '挂靴时刻'
                    : '里程碑';
    const prio =
      ms.category === 'international' || ms.category === 'imprint'
        ? 72
        : ms.category === 'debut'
          ? playedRows.length > 0
            ? 55
            : 90
          : ms.category === 'retirement'
            ? 68
            : ms.category === 'transfer'
              ? 64
              : ms.category === 'injury'
                ? 60
                : 58;

    candidates.push({
      priority: prio,
      tieOrder: 7,
      dedupKey: `ms_${ms.season}_${ms.week}_${ms.title}`,
      moment: {
        id: `ms_${ms.season}_${ms.week}_${i}`,
        season: date.season,
        week: date.week,
        hasExactWeek: exact,
        tag: catTag,
        title: ms.title,
        detail: ms.detail || `${formatSafeSeasonLabel(ms.season)} 赛季的重要节点。`,
        clubOrTeam: formatSafeSeasonLabel(ms.season),
        tone: catTone,
      },
    });
  }

  // Deduplicate keeping highest priority
  const deduped = new Map<string, MomentCandidate>();
  for (const c of candidates) {
    const existing = deduped.get(c.dedupKey);
    if (!existing || c.priority > existing.priority) {
      deduped.set(c.dedupKey, c);
    }
  }

  // Pick top 10 by priority, then sort chronologically ascending
  const picked = Array.from(deduped.values())
    .sort((a, b) => b.priority - a.priority || a.moment.season - b.moment.season || a.moment.id.localeCompare(b.moment.id))
    .slice(0, MAX_TIMELINE_MOMENTS);

  picked.sort(
    (a, b) =>
      a.moment.season - b.moment.season ||
      a.moment.week - b.moment.week ||
      a.tieOrder - b.tieOrder ||
      a.moment.id.localeCompare(b.moment.id),
  );

  return picked.map((p) => p.moment);
}

// ============================================================================
// Run 2 Challenge Hooks & Strict Validator
// ============================================================================

interface Run2Context {
  nationality: string;
  position: Position;
  totalApps: number;
  trophiesCount: number;
  uniqueClubCount: number;
  hasUnredeemedPenaltyMiss: boolean;
  hasUnresolvedRedCard: boolean;
  hasWorldCupStage: boolean;
  totalWeeksInjured: number;
  retireAge: number;
  longestClubName: string;
  isOneClub: boolean;
  emergentPath: EmergentCareerPathReport;
}

function rotatePositionForNewHorizon(pos: Position): Position {
  if (pos === 'GK') return 'ST';
  if (pos === 'ST' || pos === 'LW' || pos === 'RW') return 'CM';
  if (pos === 'CB' || pos === 'LB' || pos === 'RB') return 'CAM';
  return 'ST';
}

function buildRun2Hooks(ctx: Run2Context): Run2ChallengeHook[] {
  const hooks: Run2ChallengeHook[] = [];
  const usedIds = new Set<string>();
  const nat = safeNationalityCode(ctx.nationality);
  const pos = safePosition(ctx.position);

  const pushHook = (hook: Run2ChallengeHook) => {
    if (hooks.length >= MAX_RUN2_HOOKS || usedIds.has(hook.id)) return;
    if (isValidRun2ChallengeHook(hook)) {
      usedIds.add(hook.id);
      hooks.push(hook);
    }
  };

  if (ctx.totalApps === 0) {
    pushHook({
      id: 'run2_first_whistle',
      title: '重返起跑线：完成真正首秀',
      tagline: '系紧鞋带，至少把名字写进一份正式比赛名单。',
      inspirationNote: '上一世还没来得及在绿茵留下数字便已告别，这一次从第 1 分钟重新开始。',
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-FIRST-WHISTLE',
    });
    return hooks;
  }

  if (ctx.hasUnredeemedPenaltyMiss) {
    pushHook({
      id: 'run2_penalty_vow',
      title: '十二码复仇之约',
      tagline: '带着未解的心结重返罚球点，这一次亲自把球送进网窝。',
      inspirationNote: '本世曾留下未救赎的点球遗憾，下一世用更冷静的心态赢回关键战。',
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-PENALTY-VOW',
    });
  } else if (ctx.hasUnresolvedRedCard) {
    pushHook({
      id: 'run2_discipline_vow',
      title: '克制与加冕',
      tagline: '保留血性，但绝不在生死夜提前走进球员通道。',
      inspirationNote: '曾因染红离场留下刻骨悔意，下一世用完整的 90 分钟改写结局。',
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-DISCIPLINE-VOW',
    });
  }

  // Contrasting Emergent Path Run-2 Challenge Hook (#100)
  if (ctx.emergentPath.stage === 'established' || ctx.emergentPath.stage === 'legend') {
    if (ctx.emergentPath.pathId === 'one_club_icon') {
      pushHook({
        id: 'hook_path_elite_nomad',
        title: '二周目反转：豪门漂泊者',
        tagline: '告别熟悉的母队看台，尝试横跨多国豪门书写漂泊传奇。',
        inspirationNote: `上一世在 ${ctx.emergentPath.anchorClubName || ctx.longestClubName || '母队'} 走完了一人一城的坚守，二周目不妨体验跨联赛逐鹿豪门的锋芒。`,
        suggestedMode: 'modern',
        suggestedStartYear: MODERN_START_YEAR,
        suggestedPosition: pos,
        suggestedNationality: nat,
        seedTag: 'RUN2-PATH-ELITE-NOMAD',
      });
    } else if (ctx.emergentPath.pathId === 'elite_nomad') {
      pushHook({
        id: 'hook_path_one_club_icon',
        title: '二周目反转：一人一城',
        tagline: '收起跨越联赛的行囊，只把整个职业生涯献给同一片看台。',
        inspirationNote: `上一世足迹横跨 ${ctx.emergentPath.distinctLeagueCount || 2} 个联赛与多支豪门，二周目不妨守住一座城池直到挂靴。`,
        suggestedMode: 'modern',
        suggestedStartYear: MODERN_START_YEAR,
        suggestedPosition: pos,
        suggestedNationality: nat,
        seedTag: 'RUN2-PATH-ONE-CLUB',
      });
    }
  }

  if (ctx.trophiesCount === 0 && ctx.isOneClub) {
    pushHook({
      id: 'run2_crown_hunter',
      title: '走出舒适区 · 逐冠之旅',
      tagline: '这一次不妨告别旧看台，去最高舞台摸一摸真正的冠军奖杯。',
      inspirationNote: `上一世在 ${ctx.longestClubName || '母队'} 守候了整个青春却未能捧杯，换一种活法再闯一次。`,
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-CROWN-HUNTER',
    });
  } else if (ctx.trophiesCount === 0 && ctx.totalApps >= 20) {
    pushHook({
      id: 'run2_break_drought',
      title: '破冰之冠',
      tagline: '让下一座档案馆里，不再只有掌声与遗憾。',
      inspirationNote: `累计出战 ${ctx.totalApps} 场仍与冠军擦肩，这一次向联赛与杯赛最高领奖台发起冲击。`,
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-BREAK-DROUGHT',
    });
  }

  if (ctx.uniqueClubCount >= 3) {
    pushHook({
      id: 'run2_one_club',
      title: '一人一城 · 终老看台',
      tagline: '拒绝漂泊与喧嚣，把整个职业生涯写进同一家俱乐部的队史。',
      inspirationNote: `本世先后效力 ${ctx.uniqueClubCount} 家俱乐部，下一世试试守住一座城池直到挂靴。`,
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-ONE-CLUB',
    });
  }

  if (ctx.totalWeeksInjured >= 12 || ctx.retireAge <= 26) {
    pushHook({
      id: 'run2_iron_longevity',
      title: '铁人长青挑战',
      tagline: '远离漫长的理疗室，完整跑完一段属于自己的黄金巅峰。',
      inspirationNote:
        ctx.totalWeeksInjured >= 12
          ? `曾被伤病带走 ${ctx.totalWeeksInjured} 周光阴，下一世科学管理负荷，守住出勤底线。`
          : `本世在 ${ctx.retireAge} 岁提前谢幕，下一世试着把职业寿命延续到更远的黄昏。`,
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-IRON-LONGEVITY',
    });
  }

  if (!ctx.hasWorldCupStage && ctx.totalApps >= 20) {
    pushHook({
      id: 'run2_world_dream',
      title: '国家队圆梦 · 世界舞台',
      tagline: '身披国家战袍，亲耳听一次世界杯赛场响起的国歌。',
      inspirationNote: '上一世未能在世界杯舞台留下足迹，下一世为国字号再拼一次夏天的荣耀。',
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: pos,
      suggestedNationality: nat,
      seedTag: 'RUN2-WORLD-DREAM',
    });
  }

  if (hooks.length === 0) {
    const nextPos = rotatePositionForNewHorizon(pos);
    const nextPosName = POSITION_META[nextPos]?.name ?? nextPos;
    pushHook({
      id: 'run2_new_horizon',
      title: `换个视角再登峰 · ${nextPosName}`,
      tagline: '从熟悉的位置转身出发，用全新的角色重写另一段绿茵传奇。',
      inspirationNote: '上一世已足够耀眼，换一个位置与国籍起点，看看足球还能给出怎样的答案。',
      suggestedMode: 'modern',
      suggestedStartYear: MODERN_START_YEAR,
      suggestedPosition: nextPos,
      suggestedNationality: nat === 'ENG' ? 'ESP' : 'ENG',
      seedTag: 'RUN2-NEW-HORIZON',
    });
  }

  return hooks;
}

export function isValidRun2ChallengeHook(raw: unknown): raw is Run2ChallengeHook {
  if (!isPlainObject(raw)) return false;
  if (!isSafeLookupKey(raw.id) || raw.id.length > 64) return false;
  if (!isNonEmptyString(raw.title) || raw.title.length > 80 || hasCorruptedToken(raw.title)) return false;
  if (!isNonEmptyString(raw.tagline) || raw.tagline.length > 120 || hasCorruptedToken(raw.tagline)) return false;
  if (!isNonEmptyString(raw.inspirationNote) || raw.inspirationNote.length > 240 || hasCorruptedToken(raw.inspirationNote)) return false;
  if (raw.suggestedMode !== 'modern') return false;
  if (!isFiniteNumber(raw.suggestedStartYear) || !Number.isInteger(raw.suggestedStartYear)) return false;
  if (raw.suggestedStartYear !== MODERN_START_YEAR) return false;
  if (!isSafeLookupKey(raw.suggestedPosition) || !hasOwn(POSITION_META, raw.suggestedPosition)) return false;
  if (getRolesByPosition(raw.suggestedPosition as Position).length === 0) return false;
  if (!isSafeLookupKey(raw.suggestedNationality) || safeGet(COUNTRIES_MAP, raw.suggestedNationality) === undefined) return false;
  if (!isNonEmptyString(raw.seedTag) || !SEED_TAG_RE.test(raw.seedTag)) return false;
  return true;
}

/**
 * Strict field-by-field equality check against an authoritative Run2ChallengeHook
 * derived from buildCareerMuseum(state). Closes same-ID payload tampering (P1-01).
 */
export function matchesRun2ChallengeHook(
  candidate: Run2ChallengeHook,
  authoritative: Run2ChallengeHook,
): boolean {
  if (!isValidRun2ChallengeHook(candidate) || !isValidRun2ChallengeHook(authoritative)) {
    return false;
  }
  return (
    candidate.id === authoritative.id &&
    candidate.title === authoritative.title &&
    candidate.tagline === authoritative.tagline &&
    candidate.inspirationNote === authoritative.inspirationNote &&
    candidate.suggestedMode === authoritative.suggestedMode &&
    candidate.suggestedStartYear === authoritative.suggestedStartYear &&
    candidate.suggestedPosition === authoritative.suggestedPosition &&
    candidate.suggestedNationality === authoritative.suggestedNationality &&
    candidate.seedTag === authoritative.seedTag
  );
}

// ============================================================================
// Main Read-Only Museum Projection (#93, #94, #96)
// ============================================================================

export function buildCareerMuseum(state: Readonly<GameState>): CareerMuseumReport {
  const player = isPlainObject(state.player) ? state.player : null;
  const world = isPlainObject(state.world) ? state.world : null;
  const clubs = world ? world.clubs : null;

  const playerName = cleanText(player?.name, '无名球员', 48);
  const nationality = safeNationalityCode(player?.nationality);
  const countryLabel = safeCountryDisplayName(nationality);
  const position = safePosition(player?.position);
  const posName = POSITION_META[position]?.name ?? '球员';
  const isGK = position === 'GK';

  const currentSeason = safeSeason(state.season, MODERN_START_YEAR);
  const currentWeek = safeWeek(state.week, 52);
  const rows = extractSeasonRows(state);
  const trophies = extractTrophies(state.trophies, clubs, currentSeason);
  const milestones = extractMilestones(state.milestones, currentSeason);
  const memories = extractMemories(player?.careerMemories, currentSeason);
  const echoes = extractCausalEchoes(state.causalEchoes, currentSeason);
  const relationships = extractRelationships(state.relationships, clubs);

  // Career aggregates (zero hidden fields accessed)
  let totalApps = 0;
  let totalStarts = 0;
  let totalMinutes = 0;
  let totalGoals = 0;
  let totalAssists = 0;
  let totalMotm = 0;
  let totalCleanSheets = 0;
  let totalYellows = 0;
  let totalReds = 0;
  let ratedApps = 0;
  let weightedRatingSum = 0;
  let peakAvg = 0;
  let peakOvr = safeNonNegInt(player?.ovr, 0, 99);

  const clubAppsMap = new Map<string, { name: string; clubId: string; apps: number; seasons: Set<number> }>();

  for (const r of rows) {
    totalApps += r.appearances;
    totalStarts += r.starts;
    totalMinutes += r.minutes;
    totalGoals += r.goals;
    totalAssists += r.assists;
    totalMotm += r.manOfTheMatch;
    totalCleanSheets += r.cleanSheets;
    totalYellows += r.yellowCards;
    totalReds += r.redCards;
    if (r.appearances > 0 && r.avgRating > 0) {
      ratedApps += r.appearances;
      weightedRatingSum += r.avgRating * r.appearances;
      if (r.avgRating > peakAvg) peakAvg = r.avgRating;
    }
    if (r.endOvr > peakOvr) peakOvr = r.endOvr;

    const clubKey = r.clubName || r.clubId;
    if (clubKey && r.appearances > 0) {
      const existing = clubAppsMap.get(clubKey) ?? {
        name: r.clubName || safeClubName(clubs, r.clubId, '俱乐部'),
        clubId: r.clubId,
        apps: 0,
        seasons: new Set<number>(),
      };
      existing.apps += r.appearances;
      existing.seasons.add(r.season);
      clubAppsMap.set(clubKey, existing);
    }
  }

  // Strictly '—' when there are 0 official appearances (never fabricate 6.60)
  const careerAvgRatingLabel =
    totalApps > 0 && ratedApps > 0 ? (weightedRatingSum / ratedApps).toFixed(2) : '—';

  // Unique clubs
  const clubEntries = Array.from(clubAppsMap.values()).sort(
    (a, b) => b.apps - a.apps || b.seasons.size - a.seasons.size || a.name.localeCompare(b.name),
  );
  const currentClubName = safeClubName(clubs, player?.clubId, '') || safeClubName(clubs, player?.lastClubId, '');
  const firstClubName = rows.find((r) => r.clubName)?.clubName || currentClubName || '起点俱乐部';
  const longestClub = clubEntries[0] ?? null;
  const longestClubName = longestClub?.name || firstClubName;
  const uniqueClubCount = clubEntries.length;

  // Career span
  const birthSeason = isFiniteNumber(player?.birthSeason) ? safeSeason(player.birthSeason, currentSeason - 18) : null;
  const startSeason = rows.length > 0
    ? rows[0].season
    : birthSeason !== null && birthSeason + 16 <= currentSeason
      ? birthSeason + 16
      : currentSeason;
  const endSeason = rows.length > 0 ? Math.max(currentSeason, rows[rows.length - 1].season) : currentSeason;
  const spanYears = Math.max(1, endSeason - startSeason + 1);
  const careerSpanLabel =
    totalApps === 0 && rows.length === 0
      ? `${formatSafeSeasonLabel(endSeason)}`
      : `${formatSafeSeasonLabel(startSeason)} — ${formatSafeSeasonLabel(endSeason)}`;

  const retireAge = safeNonNegInt(player?.age, 20, 60);
  const nationalCaps = safeNonNegInt(player?.nationalTeamCaps, 0, 300);
  const nationalGoals = safeNonNegInt(player?.nationalTeamGoals, 0, 200);

  // Medical summary (public career history only)
  const medical = player && isPlainObject(player.medical) ? player.medical : null;
  const totalInjuries = safeNonNegInt(medical?.totalInjuries, 0, 200);
  const totalWeeksInjured = safeNonNegInt(medical?.totalWeeksInjured, 0, 1000);
  const injectionsTaken = safeNonNegInt(medical?.injectionsTaken, 0, 200);

  // Imprints
  const imprints = Array.isArray(player?.imprints)
    ? player.imprints.filter(isPlainObject).map((im) => ({
        id: cleanText(im.id, '', 40),
        name: cleanText(im.name, '', 40),
      }))
    : [];
  const hasLoyalTotem = imprints.some((im) => im.id === 'loyal_totem');
  const isOneClub = uniqueClubCount === 1 && (spanYears >= 4 || totalApps >= 60 || hasLoyalTotem);

  // Locker room summary (public sentiment only)
  const lockerRoom = player && isPlainObject(player.lockerRoom) ? player.lockerRoom : null;
  const fanApproval = safeNum(lockerRoom?.fanApproval, 50);
  const isCaptain = lockerRoom?.tier === 'captain';

  // Trophies summary
  const ballonDors = trophies.filter((t) => t.name.includes('金球') || t.id.includes('ballon')).length;
  const hasWorldCupTrophy = trophies.some(
    (t) => t.competitionType === 'world_cup' || t.name.includes('世界杯'),
  );
  const intlTournament = world && isPlainObject(world.internationalTournament) ? world.internationalTournament : null;
  const hasWorldCupStage =
    hasWorldCupTrophy ||
    memories.some((m) => m.competitionName.includes('世界杯') || m.tag === 'international_glory') ||
    milestones.some((ms) => ms.title.includes('世界杯') || ms.detail.includes('世界杯')) ||
    Boolean(
      intlTournament &&
        intlTournament.type === 'world_cup' &&
        intlTournament.calledUp === true &&
        safeNonNegInt(intlTournament.playerMatches, 0, 20) > 0,
    );

  // Authoritative memory summary (handles penalty redemption vs unredeemed!)
  const memorySummary = summarizeCareerMemories(memories.map((m) => m.raw));
  const hasUnredeemedPenaltyMiss = memorySummary.hasUnredeemedPenaltyMiss;
  const hasPenaltyMissMemory = memories.some((m) => m.tag === 'penalty_miss');
  const hasPenaltyRedemptionMemory = memories.some((m) => m.tag === 'penalty_redemption');
  const hasRedeemedPenalty = hasPenaltyMissMemory && !hasUnredeemedPenaltyMiss;
  const hasRedCardMaturityEcho = echoes.some((e) => e.chainId === 'causal_red_card_maturity');
  const hasRedCardHeartbreak = memories.some((m) => m.tag === 'red_card_heartbreak');
  const hasUnresolvedRedCard = hasRedCardHeartbreak && !hasRedCardMaturityEcho;

  // Build real Key People first so "whoRemembersMe" references actual people!
  const keyPeople = buildKeyPeople(state, relationships, echoes, endSeason);

  // Ordinary Hero Title & Epitaph (#94)
  let ordinaryHeroTitle = '';
  let epitaph = '';

  if (totalApps === 0) {
    ordinaryHeroTitle = '绿茵门前的短暂背影';
    epitaph = `${playerName} 还没来得及在正式比赛留下数字，便已与职业赛场告别；但每一份系紧鞋带的起点，都值得被如实收进档案。`;
  } else if (ballonDors >= 1 || hasWorldCupTrophy) {
    ordinaryHeroTitle =
      hasWorldCupTrophy && ballonDors >= 1
        ? '加冕世界之巅的绿茵传奇'
        : hasWorldCupTrophy
          ? '为国家捧起金杯的时代英雄'
          : '站在世界足坛中央的领奖者';
    epitaph = `${spanYears} 个赛季、${totalApps} 场正式出场、${trophies.length} 座荣誉奖杯——${playerName} 用双脚把自己的名字刻进了足球史册。`;
  } else if (trophies.length === 0) {
    // Dignified, evidence-grounded 0-trophy Ordinary Hero arcs
    if ((isOneClub && (hasLoyalTotem || totalApps >= 150 || spanYears >= 8)) || (hasLoyalTotem && uniqueClubCount <= 1)) {
      ordinaryHeroTitle = '一生一队的无冕队魂';
      epitaph = `没有金球奖，也没有豪门冠军游行，但 ${longestClubName} 的球迷知道：${totalApps} 次披挂上阵里，${playerName} 从未缺席过最需要他的夜晚。`;
    } else if (totalInjuries >= 3 || totalWeeksInjured >= 12) {
      ordinaryHeroTitle = '与伤病搏斗的绿茵铁骨';
      epitaph = `在漫长的 ${totalWeeksInjured} 周康复室时光之外，${playerName} 依然咬牙拼下了 ${totalApps} 场正式比赛；奖杯柜或许空着，但坚持本身从不输给任何人。`;
    } else if (isOneClub) {
      ordinaryHeroTitle = '一生一队的无冕队魂';
      epitaph = `没有金球奖，也没有豪门冠军游行，但 ${longestClubName} 的球迷知道：${totalApps} 次披挂上阵里，${playerName} 从未缺席过最需要他的夜晚。`;
    } else if (totalApps >= 180 || spanYears >= 10) {
      ordinaryHeroTitle = '十年如一日的更衣室脊梁';
      epitaph = `${spanYears} 个赛季、${totalApps} 场全力以赴——或许从未站上最高领奖台，却用漫长而诚实的出勤，撑起了球队最踏实的底色。`;
    } else if ((isGK && totalCleanSheets >= 40) || (!isGK && totalGoals + totalAssists >= 60) || peakAvg >= 7.2) {
      ordinaryHeroTitle = isGK ? '距奖杯一步之遥的门线屏障' : '距王冠一步之遥的孤独锋芒';
      epitaph = isGK
        ? `${totalCleanSheets} 场零封却始终与冠军擦肩，数据会证明 ${playerName} 曾无数次独自守住防线最后的体面。`
        : `${totalGoals} 球 ${totalAssists} 助攻却始终与冠军擦肩，这份写进草皮的火力，本就不该只用奖杯数量衡量。`;
    } else if (nationalCaps >= 15) {
      ordinaryHeroTitle = '身披国家战袍的寂静老兵';
      epitaph = `俱乐部生涯未能捧起桂冠，但代表${countryLabel}出战的 ${nationalCaps} 场国际赛事，足以让这段背影被同胞郑重铭记。`;
    } else if (uniqueClubCount >= 3) {
      ordinaryHeroTitle = '漂泊绿茵的无冠行者';
      epitaph = `先后身披 ${uniqueClubCount} 家俱乐部战袍、出战 ${totalApps} 场正式比赛，${playerName} 用双脚丈量过足球世界真实的烟火与冷暖。`;
    } else {
      ordinaryHeroTitle = '认真踢过每一分钟的普通人';
      epitaph = `没有铺天盖地的神话，也没有奖杯柜里的金属光泽，只有 ${totalApps} 场真实踢过的比赛，和一场不曾敷衍的青春。`;
    }
  } else if (isOneClub) {
    ordinaryHeroTitle = '这座城市记得的冠军功臣';
    epitaph = `留守 ${longestClubName} 的 ${spanYears} 个赛季里，${playerName} 交出 ${totalApps} 场与 ${trophies.length} 座荣誉，把最好的年华留给了同一片看台。`;
  } else if (totalInjuries >= 3 || totalWeeksInjured >= 12) {
    ordinaryHeroTitle = '带着伤痕捧杯的硬汉';
    epitaph = `顶过 ${totalWeeksInjured} 周伤停的煎熬，${playerName} 依然用 ${totalApps} 场拼杀换来了 ${trophies.length} 座真实铭刻在档案里的奖杯。`;
  } else {
    ordinaryHeroTitle = trophies.length >= 6 ? '荣誉等身的冠军缔造者' : '用双脚兑现诺言的绿茵名将';
    epitaph = `${careerSpanLabel}，${playerName} 以${posName}之姿征战 ${totalApps} 场，斩获 ${trophies.length} 座荣誉，留下了坦荡而扎实的职业印记。`;
  }

  // Who remembers me (grounded strictly in real entities)
  let whoRemembersMe = '';
  if (totalApps === 0 && keyPeople.length === 0) {
    whoRemembersMe = `档案里还没有正式比赛与并肩故人的记录；只有 ${firstClubName} 的注册名单，还静静保留着 ${playerName} 当年踏上起点时的名字。`;
  } else {
    const rememberParts: string[] = [];
    if (longestClub) {
      const stadium = safeStadiumName(clubs, longestClub.clubId);
      const fanTone =
        isCaptain || hasLoyalTotem || fanApproval >= 70
          ? '的老球迷与南看台死忠'
          : '看过他拼抢的老观众';
      rememberParts.push(
        `${longestClub.name}${stadium ? `（${stadium}）` : ''}${fanTone}`,
      );
    }
    if (keyPeople.length > 0) {
      const peoplePhrase = keyPeople
        .slice(0, 2)
        .map((kp) => `${kp.roleLabel.split(' · ')[0]}${kp.name}`)
        .join('、');
      rememberParts.push(`曾真实交集的${peoplePhrase}`);
    }
    if (nationalCaps > 0) {
      rememberParts.push(`记住过这 ${nationalCaps} 次国家队出场的${countryLabel}球迷`);
    }
    whoRemembersMe =
      rememberParts.length > 0
        ? `最不会忘记 ${playerName} 的，是${rememberParts.join('，以及')}——那些一起经历过雨夜、伤病与终场哨的人，比榜单更懂这段名字的分量。`
        : `${firstClubName} 的旧赛程单与 ${totalApps} 场出场名单，仍清晰保留着这个名字。`;
  }

  // What I left behind (grounded strictly in real records)
  let whatILeftBehind = '';
  if (totalApps === 0) {
    whatILeftBehind = '没有留下正式比赛的数据栏，只留下一份真实签下的职业起点档案，以及一次重新出发的可能。';
  } else {
    const outputPart = isGK
      ? `${totalApps} 次出场与 ${totalCleanSheets} 场零封`
      : `${totalApps} 次出场、${totalGoals} 粒进球与 ${totalAssists} 次助攻`;
    const trophyPart =
      trophies.length > 0
        ? `，以及 ${trophies.length} 座刻进俱乐部史册的荣誉`
        : uniqueClubCount === 1
          ? '，以及一份在浮躁足坛尤为罕见的一人一城坚守'
          : '，以及一段从未对比赛敷衍的扎实出勤记录';
    const echoBonus =
      echoes.length > 0
        ? `此外，还有 ${echoes.length} 段跨越赛季的真实因果回响留在世界档案里。`
        : totalWeeksInjured >= 12
          ? `一次次从 ${totalWeeksInjured} 周伤停中重新站起来的背影，本身就是留给更衣室的答案。`
          : '';
    whatILeftBehind = `在绿茵场上实打实留下的，是 ${outputPart}${trophyPart}。${echoBonus}`.trim();
  }

  // Human Footnotes (3–6 grounded entries)
  const humanFootnotes: CareerMuseumFootnote[] = [
    {
      label: '正式出场',
      value: totalApps > 0 ? `${totalApps} 场` : '0 场',
      note:
        totalApps > 0
          ? `首发 ${totalStarts} 场 · 累计 ${totalMinutes.toLocaleString('en-US')} 分钟 · 场均 ${careerAvgRatingLabel}`
          : '尚未踏入正式比赛计时',
    },
    isGK
      ? {
          label: '门线零封',
          value: `${totalCleanSheets} 场`,
          note: totalMotm > 0 ? `曾 ${totalMotm} 次获评全场最佳` : '每一次扑救都算数',
        }
      : {
          label: '进球 · 助攻',
          value: `${totalGoals} / ${totalAssists}`,
          note: totalMotm > 0 ? `曾 ${totalMotm} 次获评全场最佳` : `司职${posName}的真实产出`,
        },
    {
      label: '效力足迹',
      value: uniqueClubCount > 0 ? `${uniqueClubCount} 家俱乐部` : firstClubName,
      note:
        longestClub && longestClub.apps > 0
          ? `最久停留 ${longestClub.name}（${longestClub.seasons.size} 季 · ${longestClub.apps} 场）`
          : `起点：${firstClubName}`,
    },
    {
      label: '国家队征途',
      value: `${nationalCaps} 场`,
      note:
        nationalCaps > 0
          ? isGK
            ? `代表${countryLabel}出战国际赛场`
            : `代表${countryLabel}攻入 ${nationalGoals} 球`
          : `暂未完成${countryLabel}成年队亮相`,
    },
    {
      label: '伤病与咬牙坚持',
      value: totalInjuries > 0 ? `${totalInjuries} 次 · ${totalWeeksInjured} 周` : '零大伤记录',
      note:
        injectionsTaken > 0
          ? `曾打过 ${injectionsTaken} 次封闭针带伤上阵`
          : totalInjuries > 0
            ? '在理疗室里赢回了再次上场的机会'
            : '以稳健自律守住了出勤健康',
    },
  ];
  if (echoes.length > 0 || totalYellows > 0 || totalReds > 0) {
    humanFootnotes.push({
      label: echoes.length > 0 ? '因果与纪律' : '赛场纪律',
      value: echoes.length > 0 ? `${echoes.length} 段回响` : `${totalYellows} 黄 · ${totalReds} 红`,
      note:
        echoes.length > 0
          ? `累计 ${totalYellows} 黄 ${totalReds} 红 · 岁月记住了 ${echoes.length} 次重逢`
          : totalReds === 0
            ? '整个职业生涯保持零红牌克制'
            : '情绪与边界都在比赛里付过学费',
    });
  }

  // Timeline (max 10, chronological, clamped to actual retirement date)
  const timeline = buildTimeline(
    rows,
    trophies,
    milestones,
    memories,
    echoes,
    isGK,
    hasRedeemedPenalty,
    currentSeason,
    currentWeek,
  );

  // Turning Points (max 5, strictly real; redeemed penalty strictly forward in time!)
  const turningPoints: string[] = [];
  if (hasRedeemedPenalty && hasPenaltyRedemptionMemory) {
    const sortedMisses = memories
      .filter((m) => m.tag === 'penalty_miss')
      .sort((a, b) => memoryChronoOrder(a) - memoryChronoOrder(b) || a.id.localeCompare(b.id));
    const sortedRedemptions = memories
      .filter((m) => m.tag === 'penalty_redemption')
      .sort((a, b) => memoryChronoOrder(a) - memoryChronoOrder(b) || a.id.localeCompare(b.id));

    let pairedMiss: SafeMemory | undefined;
    let pairedRedemption: SafeMemory | undefined;
    for (let i = sortedMisses.length - 1; i >= 0; i--) {
      const candidateMiss = sortedMisses[i];
      const missOrder = memoryChronoOrder(candidateMiss);
      const laterRedemption = sortedRedemptions.find((r) => memoryChronoOrder(r) > missOrder);
      if (laterRedemption) {
        pairedMiss = candidateMiss;
        pairedRedemption = laterRedemption;
        break;
      }
    }

    if (pairedMiss && pairedRedemption) {
      turningPoints.push(
        `从 ${formatSafeSeasonLabel(pairedMiss.season)} 对阵 ${pairedMiss.opponentName} 失点的至暗时刻，到 ${formatSafeSeasonLabel(pairedRedemption.season)} 面对 ${pairedRedemption.opponentName} 完成点球救赎——那道心结亲手解开了。`,
      );
    } else if (sortedRedemptions.length > 0) {
      const latestRedemp = sortedRedemptions[sortedRedemptions.length - 1];
      turningPoints.push(
        `${formatSafeSeasonLabel(latestRedemp.season)} 对阵 ${latestRedemp.opponentName} 的点球救赎之夜，彻底翻过了过往失手的一页。`,
      );
    }
  }
  for (const e of echoes) {
    if (turningPoints.length >= MAX_TURNING_POINTS) break;
    if (e.chainId === 'causal_penalty_redemption_arc' && hasRedeemedPenalty && turningPoints.length > 0) {
      continue;
    }
    turningPoints.push(
      `${formatSafeSeasonLabel(e.triggeredSeason)}「${e.title}」：${ensureSentenceEnd(stripTrailingPunct(e.echoSummary))}`,
    );
  }
  for (const m of memories) {
    if (turningPoints.length >= MAX_TURNING_POINTS) break;
    if (
      m.tag === 'final_winner' ||
      m.tag === 'international_glory' ||
      m.tag === 'injured_trophy' ||
      m.tag === 'loyalty_stand'
    ) {
      const label = m.headline || `${m.competitionName} 力克 ${m.opponentName}`;
      turningPoints.push(`${formatSafeSeasonLabel(m.season)} · ${label}（${m.opponentName}）。`);
    }
  }
  if (turningPoints.length < MAX_TURNING_POINTS && uniqueClubCount >= 2) {
    const transferMs = milestones.find((ms) => ms.category === 'transfer');
    if (transferMs) {
      turningPoints.push(`${formatSafeSeasonLabel(transferMs.season)} · ${transferMs.title}：${transferMs.detail || '开启了全新俱乐部篇章。'}`);
    }
  }
  if (turningPoints.length === 0 && totalApps > 0) {
    turningPoints.push(
      `${formatSafeSeasonLabel(startSeason)} 迈出职业第一步，在 ${firstClubName} 写下了真实而平静的开篇。`,
    );
  }

  // Honest Regrets & Resolution Note (redeemed penalty NEVER listed as unredeemed regret!)
  const honestRegrets: string[] = [];
  const resolvedNotes: string[] = [];

  if (hasRedeemedPenalty) {
    resolvedNotes.push('曾有过的十二码失手已在此后完成了正面救赎，不再列作未解遗憾。');
  }
  if (hasRedCardHeartbreak && hasRedCardMaturityEcho) {
    resolvedNotes.push('年轻时染红离场的教训已在后来的赛季沉淀为成熟与克制。');
  }

  if (totalApps === 0) {
    honestRegrets.push('尚未在正式比赛中留下足够样本，未完成的起跑线本身便是这段档案唯一的留白。');
  } else {
    if (hasUnredeemedPenaltyMiss) {
      const missMem = [...memories]
        .filter((m) => m.tag === 'penalty_miss')
        .sort((a, b) => memoryChronoOrder(b) - memoryChronoOrder(a))[0];
      honestRegrets.push(
        missMem
          ? `${formatSafeSeasonLabel(missMem.season)} ${missMem.competitionName} 对阵 ${missMem.opponentName} 的那次失点，始终没能在后续赛场等来一次正面救赎。`
          : '职业生涯曾留有未曾救赎的点球遗憾。',
      );
    }
    if (hasUnresolvedRedCard) {
      const redMem = memories.find((m) => m.tag === 'red_card_heartbreak');
      honestRegrets.push(
        redMem
          ? `${formatSafeSeasonLabel(redMem.season)} ${redMem.competitionName} 对阵 ${redMem.opponentName} 的染红离场，成为难以抹去的冲动代价。`
          : '关键战役里的红牌离场留下了挥之不去的懊悔。',
      );
    }
    if (trophies.length === 0 && totalApps >= 30 && honestRegrets.length < MAX_HONEST_REGRETS) {
      honestRegrets.push(`累计出战 ${totalApps} 场仍未捧起过一座正式冠军奖杯，是这段生涯最安静的不甘。`);
    }
    if (totalWeeksInjured >= 16 && honestRegrets.length < MAX_HONEST_REGRETS) {
      honestRegrets.push(`累计 ${totalWeeksInjured} 周伤停，悄然偷走了本该属于巅峰期的许多夜晚。`);
    }
    if (!hasWorldCupStage && totalApps >= 50 && honestRegrets.length < MAX_HONEST_REGRETS) {
      honestRegrets.push(`始终没能站上世界杯舞台，替${countryLabel}踢完一场盛夏的淘汰赛。`);
    }
  }

  let regretResolutionNote = '';
  if (resolvedNotes.length > 0) {
    regretResolutionNote = resolvedNotes.join('');
  } else if (honestRegrets.length === 0) {
    regretResolutionNote = '这段档案里没有悬而未决的尖锐心结——胜负都已各自落定，足以坦然合上球鞋盒。';
  } else if (totalApps === 0) {
    regretResolutionNote = '有些故事来不及展开就停在第一章，但下一份存档随时可以重新吹响开场哨。';
  } else {
    regretResolutionNote = '不是每一道遗憾都要被修饰成圆满，正因这些不完美，才让这段职业人生像真的活过一次。';
  }

  // Emergent Career Path (pure read-only evaluation, zero fog-of-war leaks)
  const emergentPath = evaluateEmergentCareerPath(state);

  // Run 2 Challenge Hooks (1–2 validated hooks, zero hidden fields)
  const run2Hooks = buildRun2Hooks({
    nationality,
    position,
    totalApps,
    trophiesCount: trophies.length,
    uniqueClubCount,
    hasUnredeemedPenaltyMiss,
    hasUnresolvedRedCard,
    hasWorldCupStage,
    totalWeeksInjured,
    retireAge,
    longestClubName,
    isOneClub,
    emergentPath,
  });

  // Final safety check ensures no leaked formatting artifacts exist in output
  return {
    playerName,
    careerSpanLabel,
    ordinaryHeroTitle,
    epitaph,
    whoRemembersMe,
    whatILeftBehind,
    careerAvgRatingLabel,
    humanFootnotes,
    timeline,
    keyPeople,
    turningPoints,
    honestRegrets,
    regretResolutionNote,
    emergentPath,
    run2Hooks,
  };
}
