import { describe, expect, it } from 'vitest';
import { COUNTRIES, COUNTRIES_MAP } from '../data/countries';
import { SeededRNG } from './prng';
import type { MatchResult, PlayerState } from './types';
import {
  advanceInternationalTournamentRound,
  buildInternationalFixtureForPlayer,
  computePlayerNationalBoost,
  createInternationalTournament,
  finishInternationalTournamentFast,
  getEligibleCountryPool,
  getScheduledTournamentForCountry,
  settleInternationalPlayerMatch,
  simulateNationalMatchScore,
} from './internationalTournament';
import { initializeWorldSeason } from './worldSim';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  rollScoutProfile,
} from './scoutAndCreation';

function makeMockPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    name: '测试球星',
    nationality: 'ENG',
    position: 'ST',
    roleId: 'poacher',
    shirtNumber: 9,
    age: 24,
    birthSeason: 2002,
    preferredFoot: 'right',
    weakFoot: 4,
    origin: 'elite_academy',
    attributes: {
      pace: 85,
      shooting: 88,
      passing: 78,
      dribbling: 84,
      defending: 40,
      physical: 80,
    },
    mental: {
      composure: 85,
      workRate: 80,
      determination: 85,
      ambition: 85,
      loyalty: 70,
      leadership: 75,
      professionalism: 84,
      temperament: 78,
    },
    hidden: {
      ca: 85,
      pa: 92,
      growthCurve: 'balanced',
      injuryProneness: 8,
      bigMatchTendency: 12,
      consistency: 14,
    },
    ovr: 85,
    morale: 80,
    reputation: 78,
    marketValue: 50_000_000,
    scoutReport: {
      accuracyLevel: '完全掌握',
      matchesObserved: 30,
      perceivedPotentialTier: 5,
      perceivedPotentialLabel: '世界级',
      tierErrorOffset: 0,
      growthHint: '',
      personalitySummary: '',
      scoutNotes: [],
      comparisonPlayer: '',
    },
    traits: [],
    imprints: [],
    medical: {
      condition: 95,
      sharpness: 92,
      acuteLoad7d: 40,
      chronicLoad28d: 40,
      acwr: 1.0,
      weeklyLoadHistory: [40, 40, 40, 40],
      activeInjury: null,
      rehabObservationWeeks: 0,
      bodyPartHistory: {} as PlayerState['medical']['bodyPartHistory'],
      totalInjuries: 0,
      totalWeeksInjured: 0,
      injectionsTaken: 0,
    },
    clubId: 'mci',
    contract: {
      clubId: 'mci',
      years: 3,
      weeklyWageGross: 100_000,
      taxRate: 0.45,
      weeklyWageNet: 55_000,
      signingBonus: 0,
      agentFeePercent: 5,
      squadStatus: 'first_team',
      releaseClauseType: 'none',
      releaseClauseAmount: 0,
      goalBonus: 0,
      appearanceFee: 0,
      trophyBonus: 0,
      annualWageRisePercent: 0,
      imageRightsPercent: 50,
      extensionOption: 'none',
      startSeason: 2025,
      endSeason: 2027,
    },
    preSignedContract: null,
    finance: {
      balance: 1_000_000,
      careerEarningsNet: 1_000_000,
      lifestyleTier: 'comfortable',
      ratchetFloorWeeklyExpense: 1500,
      weeklyExpense: 5000,
      weeklySponsorshipIncome: 0,
      socialFollowers: 100_000,
      privateStaff: { physioLevel: 0, fitnessCoachLevel: 0, prTeamLevel: 0 },
      history: [],
    },
    lockerRoom: {
      tier: 'regular',
      dressingRoomSupport: 65,
      factions: {
        academy: { id: 'academy', name: '青训派', influence: 30, relation: 60 },
        foreign: { id: 'foreign', name: '外援派', influence: 35, relation: 60 },
        veterans: { id: 'veterans', name: '老将派', influence: 35, relation: 60 },
      },
      promiseTracker: {
        promisedStatus: 'first_team',
        actualStartRatio: 0.8,
        matchesEvaluated: 10,
        consecutiveWeeksBroken: 0,
        justifiedTransferUnlocked: false,
        transferRequested: false,
      },
      mediaReputation: 70,
      fanApproval: 70,
      mediaPersona: '稳健核心',
      publicLoyaltyClubId: null,
    },
    agent: {
      id: 'ag_1',
      name: '经纪人',
      agencyName: '星辉体育',
      tier: 2,
      network: 75,
      negotiation: 75,
      greed: 40,
      loyalty: 75,
      commissionPercent: 5,
      relationship: 70,
      bio: '',
    },
    nationalTeamCaps: 0,
    nationalTeamGoals: 0,
    nationalTeamAssists: 0,
    nationalTeamCallUp: false,
    currentSeasonStats: {
      season: 2025,
      age: 24,
      clubId: 'mci',
      clubName: '曼城',
      leagueId: 'eng_1',
      leagueName: '英超',
      isLoan: false,
      appearances: 25,
      starts: 22,
      minutes: 2000,
      goals: 15,
      assists: 6,
      xg: 12,
      xa: 5,
      avgRating: 7.4,
      manOfTheMatch: 4,
      yellowCards: 2,
      redCards: 0,
      cleanSheets: 0,
      trophies: [],
      leaguePosition: 1,
      endOvr: 85,
      nationalCaps: 0,
      nationalGoals: 0,
    },
    trainingFocus: 'shooting',
    trainingIntensity: 'standard',
    retired: false,
    ...overrides,
  };
}

describe('International Tournament Engine', () => {
  describe('#39 Strict Geographical Confederation Eligibility', () => {
    it('validates all 43 countries across full 4-year tournament cycle with zero cross-confederation leaks', () => {
      const years = [2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031];
      expect(COUNTRIES).toHaveLength(43);

      for (const year of years) {
        const mod = ((year % 4) + 4) % 4;
        for (const country of COUNTRIES) {
          const sched = getScheduledTournamentForCountry(year, country.code);

          if (mod === 2) {
            expect(sched).not.toBeNull();
            expect(sched?.type).toBe('world_cup');
            expect(sched?.confederation).toBe('FIFA');
          } else if (mod === 0) {
            if (country.confederation === 'UEFA') {
              expect(sched?.type).toBe('euro');
              expect(sched?.confederation).toBe('UEFA');
            } else if (country.confederation === 'CONMEBOL') {
              expect(sched?.type).toBe('copa_america');
              expect(sched?.confederation).toBe('CONMEBOL');
            } else if (country.confederation === 'CONCACAF') {
              expect(sched?.type).toBe('gold_cup');
              expect(sched?.confederation).toBe('CONCACAF');
            } else {
              // AFC / CAF MUST NEVER enter Euro
              expect(sched).toBeNull();
            }
          } else if (mod === 3) {
            if (country.confederation === 'AFC') {
              expect(sched?.type).toBe('asian_cup');
              expect(sched?.confederation).toBe('AFC');
            } else if (country.confederation === 'CAF') {
              expect(sched?.type).toBe('afcon');
              expect(sched?.confederation).toBe('CAF');
            } else {
              expect(sched).toBeNull();
            }
          } else {
            expect(sched).toBeNull();
          }
        }
      }

      // Explicit regression checks for CHN / JPN / NGA in Euro years
      for (const euroYear of [2024, 2028, 2032]) {
        expect(getScheduledTournamentForCountry(euroYear, 'CHN')).toBeNull();
        expect(getScheduledTournamentForCountry(euroYear, 'JPN')).toBeNull();
        expect(getScheduledTournamentForCountry(euroYear, 'NGA')).toBeNull();
        expect(
          createInternationalTournament({
            year: euroYear,
            season: euroYear - 1,
            player: makeMockPlayer({ nationality: 'CHN' }),
            rng: new SeededRNG(`euro-chn-${euroYear}`),
          }),
        ).toBeNull();
        expect(
          createInternationalTournament({
            year: euroYear,
            season: euroYear - 1,
            player: makeMockPlayer({ nationality: 'JPN' }),
            rng: new SeededRNG(`euro-jpn-${euroYear}`),
          }),
        ).toBeNull();
        expect(
          createInternationalTournament({
            year: euroYear,
            season: euroYear - 1,
            player: makeMockPlayer({ nationality: 'NGA' }),
            rng: new SeededRNG(`euro-nga-${euroYear}`),
          }),
        ).toBeNull();
      }

      // Unknown country code returns null
      expect(getScheduledTournamentForCountry(2026, 'XXX')).toBeNull();
    });

    it('returns strictly confederation-filtered pools in getEligibleCountryPool', () => {
      const wcPool = getEligibleCountryPool('world_cup');
      expect(wcPool).toHaveLength(43);

      const checks: [Parameters<typeof getEligibleCountryPool>[0], string][] = [
        ['euro', 'UEFA'],
        ['copa_america', 'CONMEBOL'],
        ['gold_cup', 'CONCACAF'],
        ['asian_cup', 'AFC'],
        ['afcon', 'CAF'],
      ];

      for (const [type, expectedConf] of checks) {
        const pool = getEligibleCountryPool(type);
        expect(pool.length).toBeGreaterThanOrEqual(2);
        for (const c of pool) {
          expect(c.confederation).toBe(expectedConf);
        }
        if (type === 'euro') {
          expect(pool.some((c) => c.code === 'CHN')).toBe(false);
          expect(pool.some((c) => c.code === 'JPN')).toBe(false);
          expect(pool.some((c) => c.code === 'NGA')).toBe(false);
          expect(pool.some((c) => c.code === 'BRA')).toBe(false);
        }
      }
    });

    it('integrates with worldSim.initializeWorldSeason so AFC/CAF players have null tournament in Euro years', () => {
      const draft = createInitialCreationDraft('modern', 2025, 'INIT-CHECK');
      const rolled = rollScoutProfile(draft, 'all', { consumeReroll: false });
      const chosenClubId = rolled.generatedProfile!.academyOffers[0].clubId;
      const world = createGameStateFromDraft(rolled, chosenClubId).world;
      initializeWorldSeason(world, 2027, new SeededRNG('s2027-chn'), 'CHN'); // tournamentYear = 2028
      expect(world.internationalTournament).toBeNull();

      initializeWorldSeason(world, 2027, new SeededRNG('s2027-nga'), 'NGA'); // tournamentYear = 2028
      expect(world.internationalTournament).toBeNull();

      initializeWorldSeason(world, 2027, new SeededRNG('s2027-eng'), 'ENG'); // tournamentYear = 2028
      expect(world.internationalTournament?.type).toBe('euro');
      expect(world.internationalTournament?.confederation).toBe('UEFA');

      initializeWorldSeason(world, 2027, new SeededRNG('s2027-bra'), 'BRA'); // tournamentYear = 2028
      expect(world.internationalTournament?.type).toBe('copa_america');
      expect(world.internationalTournament?.confederation).toBe('CONMEBOL');

      initializeWorldSeason(world, 2027, new SeededRNG('s2027-usa'), 'USA'); // tournamentYear = 2028
      expect(world.internationalTournament?.type).toBe('gold_cup');
      expect(world.internationalTournament?.confederation).toBe('CONCACAF');

      initializeWorldSeason(world, 2026, new SeededRNG('s2026-jpn'), 'JPN'); // tournamentYear = 2027
      expect(world.internationalTournament?.type).toBe('asian_cup');
      expect(world.internationalTournament?.confederation).toBe('AFC');

      initializeWorldSeason(world, 2026, new SeededRNG('s2026-mar'), 'MAR'); // tournamentYear = 2027
      expect(world.internationalTournament?.type).toBe('afcon');
      expect(world.internationalTournament?.confederation).toBe('CAF');
    });
  });

  describe('#40/#43/#44/#45/#47 Knockout Bracket State Machine', () => {
    it('runs exact 8-team bracket (4 QF -> 2 SF -> 1 Final = 7 matches), eliminates losers, and crowns final winner', () => {
      const player = makeMockPlayer({ nationality: 'ARG', ovr: 91 });
      const rng = new SeededRNG('wc-bracket-2026');
      const tour = createInternationalTournament({ year: 2026, season: 2025, player, rng })!;

      expect(tour).not.toBeNull();
      expect(tour.teams).toHaveLength(8);
      expect(new Set(tour.teams).size).toBe(8);
      expect(tour.currentStage).toBe('qf');
      expect(tour.completed).toBe(false);
      expect(tour.matches).toHaveLength(4);
      expect(tour.matches!.every((m) => m.stage === 'qf' && !m.played)).toBe(true);

      // Advance QF -> SF
      advanceInternationalTournamentRound(tour, player.nationality, 3.0, rng);
      expect(tour.currentStage).toBe('sf');
      expect(tour.completed).toBe(false);
      const qfMatches = tour.matches!.filter((m) => m.stage === 'qf');
      const sfMatches = tour.matches!.filter((m) => m.stage === 'sf');
      expect(qfMatches).toHaveLength(4);
      expect(sfMatches).toHaveLength(2);

      const qfLosers = new Set(
        qfMatches.map((m) =>
          m.winnerCountryCode === m.homeCountryCode ? m.awayCountryCode : m.homeCountryCode,
        ),
      );
      const sfTeams = new Set(sfMatches.flatMap((m) => [m.homeCountryCode, m.awayCountryCode]));
      expect(sfTeams.size).toBe(4);
      for (const loser of qfLosers) {
        expect(sfTeams.has(loser)).toBe(false);
      }

      // Advance SF -> Final
      advanceInternationalTournamentRound(tour, player.nationality, 3.0, rng);
      expect(tour.currentStage).toBe('final');
      const finalMatches = tour.matches!.filter((m) => m.stage === 'final');
      expect(finalMatches).toHaveLength(1);
      const sfLosers = new Set(
        sfMatches.map((m) =>
          m.winnerCountryCode === m.homeCountryCode ? m.awayCountryCode : m.homeCountryCode,
        ),
      );
      const finalTeams = new Set([finalMatches[0].homeCountryCode, finalMatches[0].awayCountryCode]);
      for (const loser of sfLosers) {
        expect(finalTeams.has(loser)).toBe(false);
      }

      // Advance Final -> Completed
      advanceInternationalTournamentRound(tour, player.nationality, 3.0, rng);
      expect(tour.completed).toBe(true);
      expect(tour.currentStage).toBe('completed');
      expect(tour.matches).toHaveLength(7);
      expect(tour.championCountryCode).toBe(finalMatches[0].winnerCountryCode);
      expect(tour.activeFixtureId).toBeNull();
    });

    it('keeps continental brackets geographically pure with unique teams and valid champions', () => {
      const scenarios: { year: number; nationality: string; conf: string; expectedType: string }[] = [
        { year: 2028, nationality: 'FRA', conf: 'UEFA', expectedType: 'euro' },
        { year: 2028, nationality: 'ARG', conf: 'CONMEBOL', expectedType: 'copa_america' },
        { year: 2028, nationality: 'USA', conf: 'CONCACAF', expectedType: 'gold_cup' },
        { year: 2027, nationality: 'JPN', conf: 'AFC', expectedType: 'asian_cup' },
        { year: 2027, nationality: 'MAR', conf: 'CAF', expectedType: 'afcon' },
      ];

      for (const s of scenarios) {
        const player = makeMockPlayer({ nationality: s.nationality, ovr: 86 });
        const rng = new SeededRNG(`cont-${s.expectedType}-${s.year}`);
        const tour = createInternationalTournament({
          year: s.year,
          season: s.year - 1,
          player,
          rng,
        })!;

        expect(tour.type).toBe(s.expectedType);
        expect(tour.confederation).toBe(s.conf);
        expect(new Set(tour.teams).size).toBe(tour.teams!.length);
        for (const code of tour.teams!) {
          expect(COUNTRIES_MAP[code]?.confederation).toBe(s.conf);
        }

        finishInternationalTournamentFast(tour, player, rng);
        expect(tour.completed).toBe(true);
        expect(tour.championCountryCode).toBeTruthy();
        expect(COUNTRIES_MAP[tour.championCountryCode!]?.confederation).toBe(s.conf);
        const finalMatch = tour.matches!.find((m) => m.stage === 'final')!;
        expect(tour.championCountryCode).toBe(finalMatch.winnerCountryCode);
      }
    });

    it('allows eligible free agents to be called up and produces playable MatchFixtures', () => {
      const freeAgent = makeMockPlayer({
        nationality: 'ENG',
        ovr: 88,
        reputation: 84,
        clubId: '',
        isFreeAgent: true,
      });

      // Find a seed where ENG qualifies for QF
      let tour = null;
      for (let i = 0; i < 40; i++) {
        const candidate = createInternationalTournament({
          year: 2026,
          season: 2025,
          player: freeAgent,
          rng: new SeededRNG(`fa-wc-${i}`),
        })!;
        expect(candidate.calledUp).toBe(true);
        if (candidate.teams!.includes('ENG')) {
          tour = candidate;
          break;
        }
      }
      expect(tour).not.toBeNull();

      const fixture = buildInternationalFixtureForPlayer(tour!, 2025, 'ENG');
      expect(fixture).not.toBeNull();
      expect(fixture?.competitionType).toBe('world_cup');
      expect(fixture?.isKeyMatch).toBe(true);
      expect(fixture?.importance).toBe(5);
      expect(fixture?.matchContext).toEqual({
        scope: 'international',
        countryCode: 'ENG',
        tournamentId: tour!.tournamentId,
      });

      // Verify penalty shootout kicks NEVER count toward playerGoals
      const drawnResult: MatchResult = {
        homeGoals: 1,
        awayGoals: 1,
        extraTime: true,
        penaltyShootout: { homePen: 5, awayPen: 4 },
        winnerTeamId: fixture!.homeClubId,
        manOfTheMatch: true,
        summaryLine: '1-1 (5-4)',
        playerStats: {
          minutes: 120,
          started: true,
          rating: 8.1,
          goals: 1,
          assists: 0,
          xg: 0.8,
          xa: 0.2,
          keyPasses: 2,
          dribbles: 3,
          tackles: 1,
          saves: 0,
          yellowCards: 0,
          redCard: false,
          fatigueCost: 20,
          playedWithInjection: false,
        },
      };

      const settled = settleInternationalPlayerMatch(
        tour!,
        fixture!.id,
        drawnResult,
        new SeededRNG('settle-pen'),
        'ENG',
      );
      expect(settled?.played).toBe(true);
      expect(settled?.extraTime).toBe(true);
      expect(settled?.penaltyShootout).toEqual({ homePen: 5, awayPen: 4 });
      expect(tour!.playerMatches).toBe(1);
      expect(tour!.playerGoals).toBe(1); // Only the 1 in-play goal, NEVER shootout pens!

      // Double-settling must be idempotent
      settleInternationalPlayerMatch(
        tour!,
        fixture!.id,
        drawnResult,
        new SeededRNG('settle-pen-2'),
        'ENG',
      );
      expect(tour!.playerMatches).toBe(1);
      expect(tour!.playerGoals).toBe(1);

      // Fast-finishing an already completed tournament must be idempotent
      finishInternationalTournamentFast(tour!, freeAgent, new SeededRNG('finish-1'));
      const snapshot = {
        champ: tour!.championCountryCode,
        matches: tour!.playerMatches,
        goals: tour!.playerGoals,
      };
      finishInternationalTournamentFast(tour!, freeAgent, new SeededRNG('finish-2'));
      expect(tour!.championCountryCode).toBe(snapshot.champ);
      expect(tour!.playerMatches).toBe(snapshot.matches);
      expect(tour!.playerGoals).toBe(snapshot.goals);
    });

    it('resolves extra time and penalty shootouts cleanly in simulateNationalMatchScore', () => {
      const rng = new SeededRNG('et-pen-check');
      let sawExtraTime = false;
      let sawPenalties = false;
      for (let i = 0; i < 400; i++) {
        const res = simulateNationalMatchScore('FRA', 'ESP', {}, rng);
        expect([ 'FRA', 'ESP' ]).toContain(res.winnerCountryCode);
        if (res.extraTime) sawExtraTime = true;
        if (res.homeScore === res.awayScore) {
          sawPenalties = true;
          expect(res.extraTime).toBe(true);
          expect(res.penaltyShootout).toBeDefined();
          expect(res.penaltyShootout!.homePen).not.toBe(res.penaltyShootout!.awayPen);
          const expectedWinner =
            res.penaltyShootout!.homePen > res.penaltyShootout!.awayPen ? 'FRA' : 'ESP';
          expect(res.winnerCountryCode).toBe(expectedWinner);
        } else {
          expect(res.penaltyShootout).toBeUndefined();
          expect(res.winnerCountryCode).toBe(res.homeScore > res.awayScore ? 'FRA' : 'ESP');
        }
      }
      expect(sawExtraTime).toBe(true);
      expect(sawPenalties).toBe(true);
    });
  });

  describe('#55 World Cup 50,000-Simulation Probability Calibration', () => {
    it('satisfies all 6 Codex #55 probability acceptance bands across 50,000 independent World Cups', () => {
      const SIM_COUNT = 50_000;
      const top9 = new Set(['ARG', 'FRA', 'BRA', 'ESP', 'ENG', 'GER', 'POR', 'NED', 'ITA']);

      const superstarArg = makeMockPlayer({
        nationality: 'ARG',
        ovr: 95,
        reputation: 96,
        hidden: {
          ca: 95,
          pa: 95,
          growthCurve: 'balanced',
          injuryProneness: 6,
          bigMatchTendency: 20,
          consistency: 18,
        },
        currentSeasonStats: {
          ...makeMockPlayer().currentSeasonStats,
          avgRating: 8.4,
        },
      });
      const superstarJpn = makeMockPlayer({
        ...superstarArg,
        nationality: 'JPN',
      });
      const weakUnboosted = makeMockPlayer({
        nationality: 'ARG',
        ovr: 50,
        reputation: 30,
        medical: {
          ...makeMockPlayer().medical,
          activeInjury: {
            id: 'inj_test',
            bodyPart: 'hamstring',
            name: '腿筋拉伤',
            severity: 'minor',
            weeksRemaining: 2,
            totalWeeks: 2,
            canPlayWithInjection: false,
            injectionRiskMultiplier: 1,
            sustainedWeek: 50,
            sustainedSeason: 2025,
          },
        },
      });

      const runBatch = (player: PlayerState, seedTag: string): Record<string, number> => {
        const counts: Record<string, number> = {};
        const rng = new SeededRNG(seedTag);
        for (let i = 0; i < SIM_COUNT; i++) {
          const tour = createInternationalTournament({
            year: 2026,
            season: 2025,
            player,
            rng,
          })!;
          finishInternationalTournamentFast(tour, player, rng);
          const champ = tour.championCountryCode!;
          counts[champ] = (counts[champ] ?? 0) + 1;
        }
        return counts;
      };

      const baseCounts = runBatch(weakUnboosted, 'WC-50K-BASE-2026');
      const argBoostCounts = runBatch(superstarArg, 'WC-50K-BASE-2026');
      const jpnBoostCounts = runBatch(superstarJpn, 'WC-50K-JPN-2026');

      const baseSorted = Object.entries(baseCounts).sort((a, b) => b[1] - a[1]);
      const baseStrongestCode = baseSorted[0][0];
      const baseStrongestRate = baseSorted[0][1] / SIM_COUNT;
      const nonTop9Rate =
        Object.entries(baseCounts)
          .filter(([code]) => !top9.has(code))
          .reduce((acc, [, c]) => acc + c, 0) / SIM_COUNT;

      const argBaseRate = (baseCounts['ARG'] ?? 0) / SIM_COUNT;
      const argBoostedRate = (argBoostCounts['ARG'] ?? 0) / SIM_COUNT;
      const argLiftPp = (argBoostedRate - argBaseRate) * 100;
      const argBoostMaxRate = Math.max(...Object.values(argBoostCounts)) / SIM_COUNT;

      const jpnBaseRate = (baseCounts['JPN'] ?? 0) / SIM_COUNT;
      const jpnBoostedRate = (jpnBoostCounts['JPN'] ?? 0) / SIM_COUNT;

      const engBaseRate = (baseCounts['ENG'] ?? 0) / SIM_COUNT;
      const chnBaseRate = (baseCounts['CHN'] ?? 0) / SIM_COUNT;

      console.log(
        `[50,000 WC Calibration Report]\n` +
          `  Player boost cap (superstar): ${computePlayerNationalBoost(superstarArg).toFixed(2)}\n` +
          `  Base Top 10: ${baseSorted
            .slice(0, 10)
            .map(([k, v]) => `${k} ${((v / SIM_COUNT) * 100).toFixed(2)}%`)
            .join(', ')}\n` +
          `  1. Unboosted strongest (${baseStrongestCode}): ${(baseStrongestRate * 100).toFixed(2)}%  [band: 8%–22%]\n` +
          `  2. Unboosted non-Top9 combined: ${(nonTop9Rate * 100).toFixed(2)}%  [band: 12%–35%]\n` +
          `  3. Boosted strongest (ARG superstar): ${(argBoostMaxRate * 100).toFixed(2)}%  [band: <=40%]\n` +
          `  4. ARG superstar absolute lift: +${argLiftPp.toFixed(2)}pp (${(argBaseRate * 100).toFixed(2)}% -> ${(argBoostedRate * 100).toFixed(2)}%)  [band: <=20pp]\n` +
          `  5. JPN w/ superstar: ${(jpnBaseRate * 100).toFixed(2)}% -> ${(jpnBoostedRate * 100).toFixed(2)}%  [realistic & no monopoly]\n` +
          `  6. Strength gradient: ARG ${(argBaseRate * 100).toFixed(2)}% > ENG ${(engBaseRate * 100).toFixed(2)}% > JPN ${(jpnBaseRate * 100).toFixed(2)}% > CHN ${(chnBaseRate * 100).toFixed(3)}%`,
      );

      // 1. Unboosted strongest nation win rate: 8% – 22%
      expect(baseStrongestRate).toBeGreaterThanOrEqual(0.08);
      expect(baseStrongestRate).toBeLessThanOrEqual(0.22);

      // 2. Unboosted non-Top-9 nations combined win rate: 12% – 35%
      expect(nonTop9Rate).toBeGreaterThanOrEqual(0.12);
      expect(nonTop9Rate).toBeLessThanOrEqual(0.35);

      // 3. Top superstar boosted strongest nation win rate: <= 40%
      expect(argBoostMaxRate).toBeLessThanOrEqual(0.40);

      // 4. Same-nation superstar absolute lift: <= 20 percentage points
      expect(argLiftPp).toBeLessThanOrEqual(20);
      expect(argBoostedRate).toBeGreaterThan(argBaseRate);

      // 5. Mid-tier JPN w/ top superstar: meaningful win chance & no monopoly
      expect(jpnBoostedRate).toBeGreaterThanOrEqual(0.015);
      expect(jpnBoostedRate).toBeLessThanOrEqual(0.15);
      expect(jpnBoostedRate).toBeGreaterThan(jpnBaseRate);

      // 6. Clear strength progression gradient
      expect(argBaseRate).toBeGreaterThan(engBaseRate);
      expect(engBaseRate).toBeGreaterThan(jpnBaseRate);
      expect(jpnBaseRate).toBeGreaterThan(chnBaseRate);
    }, 60_000);
  });
});
