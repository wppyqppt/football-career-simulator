import type {
  ClubData,
  CustomWorldPack,
  LeagueData,
  ManagerEntity,
  TacticalStyle,
} from '../../engine/types';

export interface WorldPackValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  pack: CustomWorldPack | null;
}

const VALID_TACTICAL_STYLES: Set<TacticalStyle> = new Set([
  'gegenpress',
  'tiki_taka',
  'counter_attack',
  'wing_play',
  'catenaccio',
  'balanced',
]);

const VALID_MANDATES = new Set(['mandatory', 'common', 'rare']);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isFiniteNumberInRange(val: unknown, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

/**
 * Strictly validate an unknown parsed JSON payload as a CustomWorldPack.
 * Never throws; returns structured errors and warnings.
 */
export function validateCustomWorldPack(raw: unknown): WorldPackValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isPlainObject(raw)) {
    return {
      valid: false,
      errors: ['数据包根节点必须是 JSON 对象（{ ... }）。'],
      warnings,
      pack: null,
    };
  }

  if (!isNonEmptyString(raw.packName)) {
    errors.push('缺少必填字段 packName（非空字符串）。');
  }
  if (!isNonEmptyString(raw.packVersion)) {
    errors.push('缺少必填字段 packVersion（非空字符串）。');
  }
  if (raw.author !== undefined && typeof raw.author !== 'string') {
    errors.push('字段 author 必须是字符串。');
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    errors.push('字段 description 必须是字符串。');
  }

  // Validate leagues
  if (raw.leagues !== undefined) {
    if (!Array.isArray(raw.leagues)) {
      errors.push('字段 leagues 必须是数组。');
    } else {
      raw.leagues.forEach((item, idx) => {
        if (!isPlainObject(item)) {
          errors.push(`leagues[${idx}] 必须是对象。`);
          return;
        }
        if (!isNonEmptyString(item.id)) {
          errors.push(`leagues[${idx}].id 必须是非空字符串。`);
        }
        if (item.name !== undefined && !isNonEmptyString(item.name)) {
          errors.push(`leagues[${idx}].name 必须是非空字符串。`);
        }
        if (item.tier !== undefined && item.tier !== 1 && item.tier !== 2) {
          errors.push(`leagues[${idx}].tier 只能是 1 或 2。`);
        }
        if (item.reputation !== undefined && !isFiniteNumberInRange(item.reputation, 1, 100)) {
          errors.push(`leagues[${idx}].reputation 必须是 1~100 之间的数值。`);
        }
        if (item.rules !== undefined) {
          if (!isPlainObject(item.rules)) {
            errors.push(`leagues[${idx}].rules 必须是对象。`);
          } else {
            if (
              item.rules.releaseClauseMandate !== undefined &&
              (typeof item.rules.releaseClauseMandate !== 'string' ||
                !VALID_MANDATES.has(item.rules.releaseClauseMandate))
            ) {
              errors.push(`leagues[${idx}].rules.releaseClauseMandate 必须是 mandatory / common / rare。`);
            }
            if (
              item.rules.wagePremiumMultiplier !== undefined &&
              !isFiniteNumberInRange(item.rules.wagePremiumMultiplier, 0.1, 10)
            ) {
              errors.push(`leagues[${idx}].rules.wagePremiumMultiplier 必须在 0.1~10 之间。`);
            }
            if (
              item.rules.ballonDorLeagueWeight !== undefined &&
              !isFiniteNumberInRange(item.rules.ballonDorLeagueWeight, 0.1, 1.5)
            ) {
              errors.push(`leagues[${idx}].rules.ballonDorLeagueWeight 必须在 0.1~1.5 之间。`);
            }
          }
        }
      });
    }
  }

  // Validate clubs
  if (raw.clubs !== undefined) {
    if (!Array.isArray(raw.clubs)) {
      errors.push('字段 clubs 必须是数组。');
    } else {
      raw.clubs.forEach((item, idx) => {
        if (!isPlainObject(item)) {
          errors.push(`clubs[${idx}] 必须是对象。`);
          return;
        }
        if (!isNonEmptyString(item.id)) {
          errors.push(`clubs[${idx}].id 必须是非空字符串。`);
        }
        if (item.name !== undefined && !isNonEmptyString(item.name)) {
          errors.push(`clubs[${idx}].name 必须是非空字符串。`);
        }
        for (const stat of ['reputation', 'youthFacility'] as const) {
          if (item[stat] !== undefined && !isFiniteNumberInRange(item[stat], 1, 100)) {
            errors.push(`clubs[${idx}].${stat} 必须是 1~100 之间的数值。`);
          }
        }
        for (const attr of ['attack', 'midfield', 'defense'] as const) {
          if (item[attr] !== undefined && !isFiniteNumberInRange(item[attr], 40, 99)) {
            errors.push(`clubs[${idx}].${attr} 必须是 40~99 之间的数值。`);
          }
        }
        if (
          item.budgetTier !== undefined &&
          (typeof item.budgetTier !== 'number' ||
            !Number.isInteger(item.budgetTier) ||
            item.budgetTier < 1 ||
            item.budgetTier > 5)
        ) {
          errors.push(`clubs[${idx}].budgetTier 必须是 1~5 的整数。`);
        }
        if (
          item.rivals !== undefined &&
          (!Array.isArray(item.rivals) || !item.rivals.every((r) => typeof r === 'string'))
        ) {
          errors.push(`clubs[${idx}].rivals 必须是字符串数组。`);
        }
      });
    }
  }

  // Validate managers
  if (raw.managers !== undefined) {
    if (!Array.isArray(raw.managers)) {
      errors.push('字段 managers 必须是数组。');
    } else {
      raw.managers.forEach((item, idx) => {
        if (!isPlainObject(item)) {
          errors.push(`managers[${idx}] 必须是对象。`);
          return;
        }
        if (!isNonEmptyString(item.id)) {
          errors.push(`managers[${idx}].id 必须是非空字符串。`);
        }
        if (item.name !== undefined && !isNonEmptyString(item.name)) {
          errors.push(`managers[${idx}].name 必须是非空字符串。`);
        }
        if (item.age !== undefined && !isFiniteNumberInRange(item.age, 22, 90)) {
          errors.push(`managers[${idx}].age 必须在 22~90 之间。`);
        }
        for (const stat of ['reputation', 'youthTrust', 'strictness'] as const) {
          if (item[stat] !== undefined && !isFiniteNumberInRange(item[stat], 1, 100)) {
            errors.push(`managers[${idx}].${stat} 必须是 1~100 之间的数值。`);
          }
        }
        if (
          item.tacticalStyle !== undefined &&
          (typeof item.tacticalStyle !== 'string' ||
            !VALID_TACTICAL_STYLES.has(item.tacticalStyle as TacticalStyle))
        ) {
          errors.push(`managers[${idx}].tacticalStyle 不是合法的战术风格。`);
        }
      });
    }
  }

  const hasContent =
    (Array.isArray(raw.clubs) && raw.clubs.length > 0) ||
    (Array.isArray(raw.leagues) && raw.leagues.length > 0) ||
    (Array.isArray(raw.managers) && raw.managers.length > 0);
  if (errors.length === 0 && !hasContent) {
    warnings.push('数据包中未包含任何 clubs / leagues / managers 覆写或新增条目。');
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, pack: null };
  }

  return {
    valid: true,
    errors: [],
    warnings,
    pack: raw as unknown as CustomWorldPack,
  };
}

export interface WorldBaseMaps {
  leagues: Record<string, LeagueData>;
  clubs: Record<string, ClubData>;
  managers: Record<string, ManagerEntity>;
}

/**
 * Pure merge of a validated CustomWorldPack into cloned world entity maps.
 * Existing entities are patched; new entities with required minimal fields are appended.
 */
export function mergeCustomWorldPack(base: WorldBaseMaps, pack: CustomWorldPack): WorldBaseMaps {
  const leagues: Record<string, LeagueData> = {};
  for (const [id, l] of Object.entries(base.leagues)) {
    leagues[id] = { ...l, rules: { ...l.rules } };
  }
  const clubs: Record<string, ClubData> = {};
  for (const [id, c] of Object.entries(base.clubs)) {
    clubs[id] = { ...c, rivals: [...c.rivals] };
  }
  const managers: Record<string, ManagerEntity> = {};
  for (const [id, m] of Object.entries(base.managers)) {
    managers[id] = { ...m, formerClubIds: [...m.formerClubIds] };
  }

  // Merge leagues
  for (const patch of pack.leagues ?? []) {
    if (!patch.id) continue;
    const existing = leagues[patch.id];
    if (existing) {
      leagues[patch.id] = {
        ...existing,
        ...patch,
        id: existing.id,
        rules: patch.rules ? { ...existing.rules, ...patch.rules } : existing.rules,
      };
    } else if (patch.name && patch.countryCode) {
      leagues[patch.id] = {
        id: patch.id,
        name: patch.name,
        shortName: patch.shortName ?? patch.name,
        countryCode: patch.countryCode,
        tier: patch.tier ?? 1,
        reputation: patch.reputation ?? 60,
        cupName: patch.cupName ?? `${patch.name}杯`,
        promotedToLeagueId: patch.promotedToLeagueId,
        relegatedToLeagueId: patch.relegatedToLeagueId,
        rules: {
          teamCount: 18,
          promotionSlots: 0,
          playoffSlots: 0,
          relegationSlots: 2,
          uclSlots: 0,
          uelSlots: 0,
          ueclSlots: 0,
          releaseClauseMandate: 'rare',
          wagePremiumMultiplier: 1.0,
          ballonDorLeagueWeight: 0.7,
          medalMinAppearances: 6,
          hasWinterBreak: false,
          ...(patch.rules ?? {}),
        },
      };
    }
  }

  // Merge clubs
  for (const patch of pack.clubs ?? []) {
    if (!patch.id) continue;
    const existing = clubs[patch.id];
    if (existing) {
      clubs[patch.id] = {
        ...existing,
        ...patch,
        id: existing.id,
        rivals: patch.rivals ? [...patch.rivals] : existing.rivals,
      };
    } else if (patch.name && patch.leagueId && patch.countryCode) {
      clubs[patch.id] = {
        id: patch.id,
        name: patch.name,
        shortName: patch.shortName ?? patch.name,
        leagueId: patch.leagueId,
        countryCode: patch.countryCode,
        reputation: patch.reputation ?? 65,
        attack: patch.attack ?? 65,
        midfield: patch.midfield ?? 65,
        defense: patch.defense ?? 65,
        youthFacility: patch.youthFacility ?? 65,
        budgetTier: patch.budgetTier ?? 2,
        primaryColor: patch.primaryColor ?? '#1B5E20',
        secondaryColor: patch.secondaryColor ?? '#FFFFFF',
        rivals: patch.rivals ? [...patch.rivals] : [],
        stadiumName: patch.stadiumName ?? `${patch.name}球场`,
        initialManagerId: patch.initialManagerId,
      };
    }
  }

  // Merge managers
  for (const patch of pack.managers ?? []) {
    if (!patch.id) continue;
    const existing = managers[patch.id];
    if (existing) {
      managers[patch.id] = {
        ...existing,
        ...patch,
        id: existing.id,
        formerClubIds: patch.formerClubIds ? [...patch.formerClubIds] : existing.formerClubIds,
      };
    } else if (patch.name) {
      managers[patch.id] = {
        id: patch.id,
        name: patch.name,
        nationality: patch.nationality ?? 'ENG',
        age: patch.age ?? 45,
        reputation: patch.reputation ?? 70,
        tacticalStyle: patch.tacticalStyle ?? 'balanced',
        preferredFormation: patch.preferredFormation ?? '4-2-3-1',
        youthTrust: patch.youthTrust ?? 65,
        strictness: patch.strictness ?? 65,
        currentClubId: patch.currentClubId ?? null,
        trustInPlayer: patch.trustInPlayer ?? 50,
        seasonsWorkedTogether: patch.seasonsWorkedTogether ?? 0,
        relationshipTag: patch.relationshipTag ?? '中立',
        formerClubIds: patch.formerClubIds ? [...patch.formerClubIds] : [],
        workedWithPlayer: patch.workedWithPlayer ?? false,
      };
    }
  }

  return { leagues, clubs, managers };
}
