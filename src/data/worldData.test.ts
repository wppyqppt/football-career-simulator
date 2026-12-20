import { describe, expect, it } from 'vitest';
import type { CareerImprintId, Position } from '../engine/types';
import {
  ALL_CLUBS,
  ALL_LEAGUES,
  buildWorldFromEra,
  CLUBS_MAP,
  COUNTRIES,
  COUNTRIES_MAP,
  ERA_SNAPSHOTS,
  getClubById,
  getClubsByLeague,
  getCountryByCode,
  getLeagueById,
  LEAGUES_MAP,
  MANAGERS,
  MANAGERS_MAP,
} from './leagues';
import {
  AGENT_CATALOG,
  CAREER_IMPRINT_CATALOG,
  getRolesByPosition,
  TACTICAL_ROLES,
  TRAIT_CATALOG,
} from './rolesAndTraits';
import { mergeCustomWorldPack, validateCustomWorldPack } from './schema/worldSchema';

const ALL_POSITIONS: Position[] = [
  'ST', 'LW', 'RW', 'CAM', 'LM', 'RM', 'CM', 'CDM', 'LB', 'RB', 'CB', 'GK',
];

const ALL_IMPRINT_IDS: CareerImprintId[] = [
  'loyal_totem', 'oathbreaker', 'big_game_clutch', 'glass_cannon', 'iron_man', 'media_darling',
  'enfant_terrible', 'journeyman', 'academy_son', 'mercenary', 'national_hero', 'comeback_king',
];

describe('Countries dataset', () => {
  it('contains 40+ countries across all 5 confederations with rich name pools', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(40);
    const confederations = new Set(COUNTRIES.map((c) => c.confederation));
    expect(confederations).toEqual(new Set(['UEFA', 'CONMEBOL', 'AFC', 'CAF', 'CONCACAF']));

    const seenCodes = new Set<string>();
    for (const c of COUNTRIES) {
      expect(seenCodes.has(c.code), `duplicate country code ${c.code}`).toBe(false);
      seenCodes.add(c.code);
      expect(c.taxRate).toBeGreaterThanOrEqual(0);
      expect(c.taxRate).toBeLessThanOrEqual(0.52);
      expect(c.firstNames.length).toBeGreaterThanOrEqual(15);
      expect(c.lastNames.length).toBeGreaterThanOrEqual(15);
      expect(c.ballonDorWeight).toBeGreaterThanOrEqual(0.35);
      expect(c.ballonDorWeight).toBeLessThanOrEqual(1.0);
    }

    // Spot-check realistic top marginal tax rates
    expect(COUNTRIES_MAP.ENG.taxRate).toBe(0.45);
    expect(COUNTRIES_MAP.ESP.taxRate).toBe(0.47);
    expect(COUNTRIES_MAP.ITA.taxRate).toBe(0.43);
    expect(COUNTRIES_MAP.GER.taxRate).toBe(0.45);
    expect(COUNTRIES_MAP.FRA.taxRate).toBe(0.49);
    expect(COUNTRIES_MAP.KSA.taxRate).toBe(0.0);
    expect(COUNTRIES_MAP.USA.taxRate).toBe(0.37);
  });
});

describe('Leagues and clubs integrity', () => {
  const expectedCounts: Record<string, number> = {
    eng_1: 20, eng_2: 24,
    esp_1: 20, esp_2: 22,
    ita_1: 20, ita_2: 20,
    ger_1: 18, ger_2: 18,
    fra_1: 18, fra_2: 18,
    por_1: 18, ned_1: 18, tur_1: 18, sco_1: 12, bel_1: 16,
    bra_1: 20, arg_1: 20, ksa_1: 18, usa_1: 20, chn_1: 16, jpn_1: 20,
  };

  it('has all 21 leagues with exact club counts', () => {
    expect(ALL_LEAGUES.length).toBe(21);
    const totalExpected = Object.values(expectedCounts).reduce((a, b) => a + b, 0);
    expect(ALL_CLUBS.length).toBe(totalExpected);

    for (const [leagueId, count] of Object.entries(expectedCounts)) {
      const league = getLeagueById(leagueId);
      expect(league, `missing league ${leagueId}`).toBeDefined();
      expect(league!.rules.teamCount).toBe(count);
      expect(getClubsByLeague(leagueId).length).toBe(count);
    }
  });

  it('reflects authentic league economic and regulatory rules', () => {
    expect(LEAGUES_MAP.esp_1.rules.releaseClauseMandate).toBe('mandatory');
    expect(LEAGUES_MAP.esp_2.rules.releaseClauseMandate).toBe('mandatory');
    expect(LEAGUES_MAP.por_1.rules.releaseClauseMandate).toBe('common');
    expect(LEAGUES_MAP.ksa_1.rules.wagePremiumMultiplier).toBe(2.4);
    expect(LEAGUES_MAP.ksa_1.rules.ballonDorLeagueWeight).toBeLessThan(0.6);
    expect(LEAGUES_MAP.tur_1.rules.wagePremiumMultiplier).toBeGreaterThan(1.2);
    expect(LEAGUES_MAP.usa_1.rules.relegationSlots).toBe(0);
  });

  it('has zero duplicate IDs and zero orphan references across leagues, clubs, and managers', () => {
    expect(new Set(ALL_LEAGUES.map((l) => l.id)).size).toBe(ALL_LEAGUES.length);
    expect(new Set(ALL_CLUBS.map((c) => c.id)).size).toBe(ALL_CLUBS.length);
    expect(new Set(MANAGERS.map((m) => m.id)).size).toBe(MANAGERS.length);
    expect(MANAGERS.length).toBeGreaterThanOrEqual(60);

    for (const league of ALL_LEAGUES) {
      expect(getCountryByCode(league.countryCode), `league ${league.id} country ${league.countryCode}`).toBeDefined();
      if (league.promotedToLeagueId) {
        expect(LEAGUES_MAP[league.promotedToLeagueId], `league ${league.id} promotedTo ${league.promotedToLeagueId}`).toBeDefined();
      }
      if (league.relegatedToLeagueId) {
        expect(LEAGUES_MAP[league.relegatedToLeagueId], `league ${league.id} relegatedTo ${league.relegatedToLeagueId}`).toBeDefined();
      }
    }

    const badRivals: string[] = [];
    for (const club of ALL_CLUBS) {
      expect(LEAGUES_MAP[club.leagueId], `club ${club.id} league ${club.leagueId}`).toBeDefined();
      expect(COUNTRIES_MAP[club.countryCode], `club ${club.id} country ${club.countryCode}`).toBeDefined();
      for (const rivalId of club.rivals) {
        if (!CLUBS_MAP[rivalId]) badRivals.push(`${club.id}->${rivalId}`);
        expect(rivalId, `self-rival on ${club.id}`).not.toBe(club.id);
      }
      if (club.initialManagerId) {
        expect(MANAGERS_MAP[club.initialManagerId], `club ${club.id} manager ${club.initialManagerId}`).toBeDefined();
      }
    }
    expect(badRivals, `orphan rival IDs: ${badRivals.join(', ')}`).toEqual([]);

    for (const mgr of MANAGERS) {
      expect(COUNTRIES_MAP[mgr.nationality], `manager ${mgr.id} nationality ${mgr.nationality}`).toBeDefined();
      if (mgr.currentClubId) {
        expect(getClubById(mgr.currentClubId), `manager ${mgr.id} currentClubId ${mgr.currentClubId}`).toBeDefined();
      }
      for (const formerId of mgr.formerClubIds) {
        expect(getClubById(formerId), `manager ${mgr.id} formerClubId ${formerId}`).toBeDefined();
      }
    }
  });
});

describe('Historical era snapshots (2014–2025)', () => {
  it('covers 12 consecutive eras with accurate UCL format transition', () => {
    expect(ERA_SNAPSHOTS.length).toBe(12);
    const years = ERA_SNAPSHOTS.map((e) => e.startYear).sort((a, b) => a - b);
    expect(years).toEqual([2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);

    for (const era of ERA_SNAPSHOTS) {
      expect(era.uclFormat).toBe(era.startYear >= 2024 ? 'swiss_36' : 'group_32');
      expect(era.iconicStars.length).toBeGreaterThanOrEqual(8);

      for (const [clubId, override] of Object.entries(era.clubOverrides)) {
        expect(CLUBS_MAP[clubId], `era ${era.startYear} override club ${clubId}`).toBeDefined();
        if (override.leagueId) {
          expect(LEAGUES_MAP[override.leagueId], `era ${era.startYear} override league ${override.leagueId}`).toBeDefined();
        }
      }

      for (const [clubId, managerId] of Object.entries(era.managerAssignments)) {
        expect(CLUBS_MAP[clubId], `era ${era.startYear} mgr club ${clubId}`).toBeDefined();
        expect(MANAGERS_MAP[managerId], `era ${era.startYear} mgr ${managerId}`).toBeDefined();
      }

      for (const star of era.iconicStars) {
        expect(CLUBS_MAP[star.clubId], `era ${era.startYear} star ${star.name} club ${star.clubId}`).toBeDefined();
        expect(COUNTRIES_MAP[star.countryCode], `era ${era.startYear} star ${star.name} country ${star.countryCode}`).toBeDefined();
        expect(ALL_POSITIONS).toContain(star.position);
      }
    }
  });

  it('builds isolated worlds per era without mutating static data', () => {
    const w2015 = buildWorldFromEra(2015);
    const w2024 = buildWorldFromEra(2024);

    expect(w2015.uclFormat).toBe('group_32');
    expect(w2015.managers.mgr_ranieri.currentClubId).toBe('lei');
    expect(w2015.clubs.lei.initialManagerId).toBe('mgr_ranieri');
    expect(w2015.clubs.s04.leagueId).toBe('ger_1');

    expect(w2024.uclFormat).toBe('swiss_36');
    expect(w2024.managers.mgr_slot.currentClubId).toBe('liv');
    expect(w2024.clubs.s04.leagueId).toBe('ger_2');

    // Mutate snapshot and confirm static CLUBS_MAP is untouched
    const originalMciRep = CLUBS_MAP.mci.reputation;
    w2024.clubs.mci.reputation = 40;
    expect(CLUBS_MAP.mci.reputation).toBe(originalMciRep);
  });
});

describe('Roles, traits, imprints, and agents', () => {
  it('provides 3–5 roles for every position with attrWeights summing to ~6.0', () => {
    expect(TACTICAL_ROLES.length).toBeGreaterThanOrEqual(42);
    expect(new Set(TACTICAL_ROLES.map((r) => r.id)).size).toBe(TACTICAL_ROLES.length);

    for (const pos of ALL_POSITIONS) {
      const roles = getRolesByPosition(pos);
      expect(roles.length).toBeGreaterThanOrEqual(3);
      expect(roles.length).toBeLessThanOrEqual(5);
      for (const r of roles) {
        const sum = Object.values(r.attrWeights).reduce((a, b) => a + b, 0);
        expect(sum, `role ${r.id} weight sum`).toBeCloseTo(6.0, 2);
      }
    }
  });

  it('provides 30+ traits across positive, double_edged, and negative categories', () => {
    expect(TRAIT_CATALOG.length).toBeGreaterThanOrEqual(30);
    expect(new Set(TRAIT_CATALOG.map((t) => t.id)).size).toBe(TRAIT_CATALOG.length);
    const categories = new Set(TRAIT_CATALOG.map((t) => t.category));
    expect(categories).toEqual(new Set(['positive', 'double_edged', 'negative']));
    for (const t of TRAIT_CATALOG) {
      expect(t.stageEffects.length).toBe(3);
    }
  });

  it('covers all 12 career imprints and 16 tiered agents', () => {
    for (const id of ALL_IMPRINT_IDS) {
      expect(CAREER_IMPRINT_CATALOG[id]).toBeDefined();
    }
    expect(AGENT_CATALOG.length).toBe(16);
    expect(new Set(AGENT_CATALOG.map((a) => a.id)).size).toBe(16);
    for (const tier of [1, 2, 3, 4] as const) {
      expect(AGENT_CATALOG.filter((a) => a.tier === tier).length).toBe(4);
    }
  });
});

describe('Custom world pack schema validator & merger', () => {
  it('accepts valid patch packs and merges overrides + new clubs cleanly', () => {
    const raw = {
      packName: '社区经典补丁',
      packVersion: '1.0.0',
      author: 'test',
      clubs: [
        { id: 'mci', reputation: 99, attack: 95 },
        {
          id: 'custom_fc',
          name: '星辰FC',
          shortName: '星辰',
          leagueId: 'eng_1',
          countryCode: 'ENG',
          reputation: 70,
          attack: 72,
          midfield: 70,
          defense: 68,
          youthFacility: 85,
          budgetTier: 3,
        },
      ],
      managers: [
        { id: 'mgr_custom', name: '林教头', nationality: 'CHN', age: 42, reputation: 78, tacticalStyle: 'gegenpress' },
      ],
    };

    const res = validateCustomWorldPack(raw);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.pack).not.toBeNull();

    const base = buildWorldFromEra(2025, res.pack!);
    expect(base.clubs.mci.reputation).toBe(99);
    expect(base.clubs.custom_fc.name).toBe('星辰FC');
    expect(base.managers.mgr_custom.name).toBe('林教头');
    expect(CLUBS_MAP.mci.reputation).not.toBe(99);

    // Direct merge helper check
    const merged = mergeCustomWorldPack(
      { leagues: LEAGUES_MAP, clubs: CLUBS_MAP, managers: MANAGERS_MAP },
      res.pack!,
    );
    expect(merged.clubs.custom_fc.stadiumName).toBe('星辰FC球场');
  });

  it('rejects malformed or out-of-range packs with detailed errors', () => {
    expect(validateCustomWorldPack(null).valid).toBe(false);
    expect(validateCustomWorldPack([]).valid).toBe(false);

    const invalid = validateCustomWorldPack({
      packName: '',
      packVersion: 123,
      clubs: [{ id: 'bad_club', reputation: 150, attack: 20, budgetTier: 9 }],
      managers: [{ id: 'bad_mgr', age: 10, tacticalStyle: 'invalid_style' }],
      leagues: [{ id: 'bad_lg', tier: 3, rules: { releaseClauseMandate: 'always' } }],
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(6);
    expect(invalid.pack).toBeNull();
  });

  it('emits warning for valid empty pack', () => {
    const empty = validateCustomWorldPack({ packName: '空补丁', packVersion: '0.1.0' });
    expect(empty.valid).toBe(true);
    expect(empty.warnings.length).toBeGreaterThan(0);
  });
});
