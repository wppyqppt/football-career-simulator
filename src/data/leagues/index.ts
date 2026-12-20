import { clamp } from '../../engine/constants';
import type {
  ClubData,
  CountryData,
  CustomWorldPack,
  EraSnapshot,
  LeagueData,
  ManagerEntity,
  Position,
} from '../../engine/types';
import { COUNTRIES, COUNTRIES_MAP } from '../countries';
import { ERA_SNAPSHOTS, ERA_SNAPSHOTS_MAP, getEraSnapshot } from '../eraSnapshots';
import { MANAGERS, MANAGERS_MAP } from '../managers';
import { mergeCustomWorldPack } from '../schema/worldSchema';
import { EUROPE_OTHER_CLUBS, EUROPE_OTHER_LEAGUES } from './europeOther';
import { EUROPE_TOP5_CLUBS, EUROPE_TOP5_LEAGUES } from './europeTop5';
import { GLOBAL_CLUBS, GLOBAL_LEAGUES } from './globalLeagues';

export const ALL_LEAGUES: LeagueData[] = [
  ...EUROPE_TOP5_LEAGUES,
  ...EUROPE_OTHER_LEAGUES,
  ...GLOBAL_LEAGUES,
];

export const ALL_CLUBS: ClubData[] = [
  ...EUROPE_TOP5_CLUBS,
  ...EUROPE_OTHER_CLUBS,
  ...GLOBAL_CLUBS,
];

export const LEAGUES_MAP: Record<string, LeagueData> = Object.fromEntries(
  ALL_LEAGUES.map((l) => [l.id, l]),
);

export const CLUBS_MAP: Record<string, ClubData> = Object.fromEntries(
  ALL_CLUBS.map((c) => [c.id, c]),
);

export { COUNTRIES, COUNTRIES_MAP, ERA_SNAPSHOTS, ERA_SNAPSHOTS_MAP, MANAGERS, MANAGERS_MAP };

export function getClubsByLeague(leagueId: string): ClubData[] {
  return ALL_CLUBS.filter((c) => c.leagueId === leagueId);
}

export function getClubById(clubId: string): ClubData | undefined {
  return CLUBS_MAP[clubId];
}

export function getLeagueById(leagueId: string): LeagueData | undefined {
  return LEAGUES_MAP[leagueId];
}

export function getCountryByCode(countryCode: string): CountryData | undefined {
  return COUNTRIES_MAP[countryCode];
}

export interface BuiltWorldSnapshot {
  eraStartYear: number;
  era: EraSnapshot;
  uclFormat: 'group_32' | 'swiss_36';
  leagues: Record<string, LeagueData>;
  clubs: Record<string, ClubData>;
  managers: Record<string, ManagerEntity>;
  iconicStars: { name: string; clubId: string; countryCode: string; position: Position; ovr: number; age: number }[];
}

/**
 * Construct an isolated, mutable runtime snapshot of global leagues, clubs,
 * managers, and iconic stars for a given historical era (2014..2025),
 * optionally layered with a validated CustomWorldPack patch.
 */
export function buildWorldFromEra(
  startYear: number,
  customPack?: CustomWorldPack,
): BuiltWorldSnapshot {
  const era = getEraSnapshot(startYear);

  // Deep-clone base maps so runtime state never mutates static exports
  let leagues: Record<string, LeagueData> = {};
  for (const l of ALL_LEAGUES) {
    leagues[l.id] = { ...l, rules: { ...l.rules } };
  }

  let clubs: Record<string, ClubData> = {};
  for (const c of ALL_CLUBS) {
    clubs[c.id] = { ...c, rivals: [...c.rivals] };
  }

  let managers: Record<string, ManagerEntity> = {};
  for (const m of MANAGERS) {
    // Adjust manager age relative to the 2025 baseline dataset
    const ageOffset = Math.max(-15, Math.min(10, era.startYear - 2025));
    managers[m.id] = {
      ...m,
      age: Math.max(26, m.age + ageOffset),
      formerClubIds: [...m.formerClubIds],
      currentClubId: null, // reassigned cleanly below from era snapshot
    };
  }

  // Apply club overrides from historical era
  for (const [clubId, override] of Object.entries(era.clubOverrides)) {
    const club = clubs[clubId];
    if (!club) continue; // ignore non-club keys defensively
    if (override.leagueId && leagues[override.leagueId]) {
      club.leagueId = override.leagueId;
    }
    if (override.reputationDelta) {
      club.reputation = clamp(club.reputation + override.reputationDelta, 35, 99);
    }
    if (override.strengthDelta) {
      club.attack = clamp(club.attack + override.strengthDelta, 40, 96);
      club.midfield = clamp(club.midfield + override.strengthDelta, 40, 96);
      club.defense = clamp(club.defense + override.strengthDelta, 40, 96);
    }
    if (override.budgetTier) {
      club.budgetTier = override.budgetTier;
    }
  }

  // Apply era manager assignments
  for (const [clubId, managerId] of Object.entries(era.managerAssignments)) {
    const club = clubs[clubId];
    const mgr = managers[managerId];
    if (club && mgr) {
      // Clear previous club link if manager moved within snapshot
      if (mgr.currentClubId && clubs[mgr.currentClubId]?.initialManagerId === mgr.id) {
        clubs[mgr.currentClubId].initialManagerId = undefined;
      }
      mgr.currentClubId = clubId;
      club.initialManagerId = managerId;
    }
  }

  // Apply optional custom world pack patch on top
  if (customPack) {
    const merged = mergeCustomWorldPack({ leagues, clubs, managers }, customPack);
    leagues = merged.leagues;
    clubs = merged.clubs;
    managers = merged.managers;
  }

  // Keep league.rules.teamCount in sync after era swaps or custom clubs
  const countByLeague: Record<string, number> = {};
  for (const c of Object.values(clubs)) {
    countByLeague[c.leagueId] = (countByLeague[c.leagueId] ?? 0) + 1;
  }
  for (const [lid, league] of Object.entries(leagues)) {
    if (countByLeague[lid]) {
      league.rules.teamCount = countByLeague[lid];
    }
  }

  return {
    eraStartYear: era.startYear,
    era,
    uclFormat: era.uclFormat,
    leagues,
    clubs,
    managers,
    iconicStars: era.iconicStars.map((s) => ({ ...s })),
  };
}
