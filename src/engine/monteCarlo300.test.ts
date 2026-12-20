import { describe, expect, it } from 'vitest';
import {
  acceptNegotiationDeal,
  acknowledgeSeasonSummary,
  changePlayerLifestyle,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  openOfferNegotiation,
  openRenewalNegotiation,
  rejectOffer,
  resolvePendingStoryEvent,
  respondToLoanBuyout,
  retirePlayerCareer,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
  walkAwayNegotiationDeal,
} from './gameController';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  rollScoutProfile,
} from './scoutAndCreation';
import { getRolesByPosition } from '../data/rolesAndTraits';
import type {
  GameState,
  HallOfFameEntry,
  Position,
  TransferOffer,
} from './types';

type PlayerArchetype =
  | 'loyal'
  | 'ambition'
  | 'mercenary'
  | 'ironman'
  | 'disciplined'
  | 'journeyman';

const ARCHETYPES: readonly PlayerArchetype[] = [
  'loyal',
  'ambition',
  'mercenary',
  'ironman',
  'disciplined',
  'journeyman',
] as const;

const ALL_POSITIONS: readonly Position[] = [
  'ST',
  'LW',
  'RW',
  'CAM',
  'LM',
  'RM',
  'CM',
  'CDM',
  'LB',
  'RB',
  'CB',
  'GK',
] as const;

const START_YEARS = [2015, 2018, 2020, 2022, 2024, 2025] as const;

interface ArchetypeStats {
  archetype: PlayerArchetype;
  careers: number;
  seasons: number;
  playerTransfers: number;
  oneClubCareers: number;
  freeAgentWeeks: number;
  peakOvrs: number[];
  paceDrops29to32: number[];
  netEarnings: number[];
  injuries: number[];
  tierCounts: Record<HallOfFameEntry['legacyTier'], number>;
}

function emptyTierCounts(): Record<HallOfFameEntry['legacyTier'], number> {
  return {
    足坛传奇: 0,
    一代宗师: 0,
    顶级名宿: 0,
    联赛名将: 0,
    职业旅人: 0,
  };
}

function assertFiniteNumbers(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid numeric value (${value}) at ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertFiniteNumbers(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      assertFiniteNumbers(obj[key], `${path}.${key}`);
    }
  }
}

function pickOfferForArchetype(
  state: GameState,
  archetype: PlayerArchetype,
): TransferOffer | null {
  const offers = state.pendingOffers;
  if (offers.length === 0) return null;

  const curClub = state.world.clubs[state.player.clubId];
  const curRep = curClub?.reputation ?? 60;
  const curWage = state.player.contract.weeklyWageGross;

  if (state.player.isFreeAgent) {
    // Free agents eagerly evaluate best matching offer
    if (archetype === 'mercenary') {
      return [...offers].sort(
        (a, b) => b.initialTerms.weeklyWageGross - a.initialTerms.weeklyWageGross,
      )[0];
    }
    return [...offers].sort((a, b) => {
      const repA = state.world.clubs[a.clubId]?.reputation ?? 50;
      const repB = state.world.clubs[b.clubId]?.reputation ?? 50;
      return repB - repA;
    })[0];
  }

  // Players already committed to a Bosman pre-signed deal cannot accept another offer
  if (state.player.preSignedContract) return null;

  switch (archetype) {
    case 'loyal':
      // One-club soul: never leaves voluntarily unless released into free agency
      return null;
    case 'disciplined': {
      // Conservative career growth: only steps up to clearly stronger clubs when contract has <=1 yr left
      if (state.player.contract.endSeason > state.season + 1) return null;
      const best = [...offers].sort((a, b) => {
        const repA = state.world.clubs[a.clubId]?.reputation ?? 50;
        const repB = state.world.clubs[b.clubId]?.reputation ?? 50;
        return repB - repA;
      })[0];
      const bestRep = state.world.clubs[best.clubId]?.reputation ?? 50;
      return bestRep >= curRep + 6 ? best : null;
    }
    case 'ironman': {
      // Moves only for clearly better squad status or higher-rep club
      const best = [...offers].sort((a, b) => {
        const repA = state.world.clubs[a.clubId]?.reputation ?? 50;
        const repB = state.world.clubs[b.clubId]?.reputation ?? 50;
        return repB - repA;
      })[0];
      const bestRep = state.world.clubs[best.clubId]?.reputation ?? 50;
      return bestRep >= curRep + 4 ? best : null;
    }
    case 'ambition': {
      // Chases bigger reputation & UCL football
      const best = [...offers].sort((a, b) => {
        const repA = state.world.clubs[a.clubId]?.reputation ?? 50;
        const repB = state.world.clubs[b.clubId]?.reputation ?? 50;
        return repB - repA;
      })[0];
      const bestRep = state.world.clubs[best.clubId]?.reputation ?? 50;
      return bestRep > curRep ? best : null;
    }
    case 'mercenary': {
      // Always chases higher gross wage + signing bonus
      const best = [...offers].sort(
        (a, b) =>
          b.initialTerms.weeklyWageGross +
          b.initialTerms.signingBonus / 100 -
          (a.initialTerms.weeklyWageGross + a.initialTerms.signingBonus / 100),
      )[0];
      return best.initialTerms.weeklyWageGross >= Math.max(curWage * 1.15, curWage + 3_000)
        ? best
        : null;
    }
    case 'journeyman': {
      // Loves exploring new clubs & leagues (prefers unvisited clubs)
      const visited = new Set([state.player.clubId, ...(state.player.formerClubIds ?? [])]);
      const fresh = offers.find((o) => !visited.has(o.clubId));
      return fresh ?? offers[0];
    }
  }
}

function maybeHandleContractAndOffers(
  state: GameState,
  archetype: PlayerArchetype,
): { state: GameState; moved: boolean } {
  let cur = state;
  let moved = false;

  if (cur.pendingLoanBuyout) {
    const acceptBuyout = archetype === 'journeyman' || archetype === 'ambition' || archetype === 'mercenary';
    const prevClub = cur.player.clubId;
    cur = respondToLoanBuyout(cur, acceptBuyout).state;
    if (cur.player.clubId !== prevClub) moved = true;
  }

  // Handle incoming transfer / bosman / free-agent offers
  if (cur.pendingOffers.length > 0 && !cur.activeNegotiation) {
    const chosen = pickOfferForArchetype(cur, archetype);
    if (chosen) {
      const prevClub = cur.player.clubId;
      const wasFreeAgent = cur.player.isFreeAgent;
      const opened = openOfferNegotiation(cur, chosen.id);
      cur = opened.state;
      if (cur.activeNegotiation) {
        const accepted = acceptNegotiationDeal(cur);
        cur = accepted.state;
        if (cur.activeNegotiation) {
          cur = walkAwayNegotiationDeal(cur).state;
        } else if (
          (!wasFreeAgent && cur.player.clubId !== prevClub) ||
          (wasFreeAgent && !cur.player.isFreeAgent)
        ) {
          moved = true;
        }
      }
    } else if (archetype === 'loyal' && !cur.player.isFreeAgent) {
      // Loyal player politely rejects outside approaches during season
      cur = rejectOffer(cur, cur.pendingOffers[0].id);
    }
  }

  // Renew expiring contract for loyal / disciplined / ironman / ambition players who didn't pre-sign
  if (
    !cur.player.isFreeAgent &&
    !cur.player.preSignedContract &&
    !cur.activeNegotiation &&
    cur.player.contract.endSeason <= cur.season &&
    cur.week >= 28 &&
    archetype !== 'journeyman'
  ) {
    const renewed = openRenewalNegotiation(cur);
    cur = renewed.state;
    if (cur.activeNegotiation) {
      const accepted = acceptNegotiationDeal(cur);
      cur = accepted.state;
      if (cur.activeNegotiation) {
        cur = walkAwayNegotiationDeal(cur).state;
      }
    }
  }

  return { state: cur, moved };
}

function runFastSeasonForArchetype(
  state: GameState,
  archetype: PlayerArchetype,
): { state: GameState; freeAgentWeeks: number; movedCount: number } {
  let cur: GameState = {
    ...state,
    autoStop: {
      ...state.autoStop,
      stopOnKeyMatch: false,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    },
  };

  let freeAgentWeeks = 0;
  let movedCount = 0;
  let guard = 0;

  while (!cur.pendingSeasonSummary && guard < 18) {
    guard += 1;
    if (cur.activeLiveMatch) {
      if (cur.activeLiveMatch.pendingPreMatchDilemma) {
        const medChoice = archetype === 'ironman' ? 'inject' : 'rest';
        cur = handlePreMatchMedicalDecision(cur, medChoice).state;
      } else {
        cur = skipRestOfLiveMatch(cur).state;
        if (cur.activeLiveMatch) {
          cur = finalizeCompletedLiveMatch(cur).state;
        }
      }
      continue;
    }
    if (cur.pendingEvent) {
      const choices = cur.pendingEvent.choices;
      const choiceIdx =
        archetype === 'loyal'
          ? 0
          : archetype === 'mercenary'
            ? Math.min(1, choices.length - 1)
            : 0;
      cur = resolvePendingStoryEvent(cur, choices[choiceIdx].id).state;
      continue;
    }

    const handled = maybeHandleContractAndOffers(cur, archetype);
    cur = handled.state;
    if (handled.moved) movedCount += 1;

    const weekBefore = cur.week;
    const wasFA = cur.player.isFreeAgent;
    const adv = smartAdvance(cur, 18);
    cur = adv.state;
    if (wasFA) {
      freeAgentWeeks += Math.max(0, cur.week - weekBefore);
    }
  }

  if (!cur.pendingSeasonSummary) {
    throw new Error(
      `Season ${state.season} (${archetype}) did not finish within guard (week=${cur.week})`,
    );
  }
  return { state: cur, freeAgentWeeks, movedCount };
}

describe('#57 careerMonteCarloEconomicBalance — 300 Complete Careers × 6 Player Archetypes', () => {
  it('simulates 300 full careers (50 per archetype) with balanced transfers, economy, aging, injuries & HoF scarcity', async () => {
    const t0 = Date.now();
    const PER_ARCHETYPE = 50;
    const statsByArch = Object.fromEntries(
      ARCHETYPES.map((a) => [
        a,
        {
          archetype: a,
          careers: 0,
          seasons: 0,
          playerTransfers: 0,
          oneClubCareers: 0,
          freeAgentWeeks: 0,
          peakOvrs: [],
          paceDrops29to32: [],
          netEarnings: [],
          injuries: [],
          tierCounts: emptyTierCounts(),
        },
      ]),
    ) as unknown as Record<PlayerArchetype, ArchetypeStats>;

    const globalTiers = emptyTierCounts();
    const globalPeaks: number[] = [];
    const globalEarnings: number[] = [];
    const globalInjuries: number[] = [];
    const globalPaceDrops: number[] = [];
    let totalCareers = 0;
    let totalSeasons = 0;
    let totalPlayerTransfers = 0;
    let totalOneClubCareers = 0;
    let totalFreeAgentWeeks = 0;
    let badBiographies = 0;

    for (let aIdx = 0; aIdx < ARCHETYPES.length; aIdx++) {
      const archetype = ARCHETYPES[aIdx];
      const bucket = statsByArch[archetype];

      for (let i = 0; i < PER_ARCHETYPE; i++) {
        const idx = aIdx * PER_ARCHETYPE + i;
        const pos = ALL_POSITIONS[idx % ALL_POSITIONS.length];
        const roles = getRolesByPosition(pos);
        const roleId = roles[idx % roles.length].id;
        const startYear = START_YEARS[idx % START_YEARS.length];
        const mode = startYear === 2025 ? 'modern' : 'historical';

        const baseDraft = createInitialCreationDraft(
          mode,
          startYear,
          `MC300-${archetype}-${pos}-${startYear}-${i}`,
        );
        const rolled = rollScoutProfile(
          { ...baseDraft, position: pos, roleId },
          'all',
          { consumeReroll: false },
        );
        const offerIdx = i % rolled.generatedProfile!.academyOffers.length;
        let state = createGameStateFromDraft(
          rolled,
          rolled.generatedProfile!.academyOffers[offerIdx].clubId,
        );

        // Configure archetype training & lifestyle profile
        if (archetype === 'ironman') {
          state = setTrainingPlan(state, pos === 'GK' ? 'dribbling' : 'pace', 'high');
        } else if (archetype === 'disciplined') {
          state = setTrainingPlan(state, 'tactical', 'standard');
          state = changePlayerLifestyle(state, 'frugal').state;
        } else if (archetype === 'mercenary') {
          state = setTrainingPlan(state, 'shooting', 'standard');
          state = changePlayerLifestyle(state, 'luxury').state;
        } else if (archetype === 'ambition') {
          state = setTrainingPlan(state, pos === 'GK' ? 'dribbling' : 'pace', 'standard');
        } else {
          state = setTrainingPlan(state, pos === 'GK' ? 'dribbling' : 'passing', 'standard');
        }

        const startClubId = state.player.clubId;
        const clubsSeen = new Set<string>([startClubId]);
        let peakOvr = state.player.ovr;
        let pace29: number | null = null;
        let pace32: number | null = null;
        let careerMoves = 0;
        let careerFaWeeks = 0;
        const seasonsTarget = pos === 'GK' ? 16 : 14;

        for (let sIdx = 0; sIdx < seasonsTarget; sIdx++) {
          if (state.player.retired) break;
          if (state.player.age === 29) pace29 = state.player.attributes.pace;
          if (state.player.age === 32) pace32 = state.player.attributes.pace;

          const res = runFastSeasonForArchetype(state, archetype);
          state = res.state;
          careerFaWeeks += res.freeAgentWeeks;
          careerMoves += res.movedCount;
          if (!state.player.isFreeAgent && state.player.clubId) {
            clubsSeen.add(state.player.clubId);
          }

          if (state.player.ovr > peakOvr) peakOvr = state.player.ovr;
          bucket.seasons += 1;
          totalSeasons += 1;

          // Finite numeric invariant per season
          assertFiniteNumbers(state.player.ovr, `${archetype}#${i}.s${sIdx}.ovr`);
          assertFiniteNumbers(state.player.marketValue, `${archetype}#${i}.s${sIdx}.mv`);
          assertFiniteNumbers(state.player.finance.balance, `${archetype}#${i}.s${sIdx}.bal`);
          assertFiniteNumbers(
            state.player.finance.careerEarningsNet,
            `${archetype}#${i}.s${sIdx}.net`,
          );
          assertFiniteNumbers(state.player.medical.acwr, `${archetype}#${i}.s${sIdx}.acwr`);

          state = acknowledgeSeasonSummary(state);
          if (!state.player.isFreeAgent && state.player.clubId) {
            clubsSeen.add(state.player.clubId);
          }
        }

        const clubsCount = clubsSeen.size;
        const transferCount = Math.max(careerMoves, clubsCount - 1);
        const isOneClub = clubsCount === 1;

        const ret = retirePlayerCareer(state, `按 ${archetype} 风格完成职业生涯`);
        const hof = ret.hallOfFameEntry;
        assertFiniteNumbers(hof, `${archetype}#${i}.hof`);

        if (
          !hof.biography ||
          hof.biography.includes('undefined') ||
          hof.biography.includes('NaN') ||
          hof.biography.includes('Infinity')
        ) {
          badBiographies += 1;
        }

        bucket.careers += 1;
        bucket.playerTransfers += transferCount;
        if (isOneClub) bucket.oneClubCareers += 1;
        bucket.freeAgentWeeks += careerFaWeeks;
        bucket.peakOvrs.push(peakOvr);
        bucket.netEarnings.push(state.player.finance.careerEarningsNet);
        bucket.injuries.push(state.player.medical.totalInjuries);
        bucket.tierCounts[hof.legacyTier] += 1;

        globalPeaks.push(peakOvr);
        globalEarnings.push(state.player.finance.careerEarningsNet);
        globalInjuries.push(state.player.medical.totalInjuries);
        globalTiers[hof.legacyTier] += 1;
        totalCareers += 1;
        totalPlayerTransfers += transferCount;
        if (isOneClub) totalOneClubCareers += 1;
        totalFreeAgentWeeks += careerFaWeeks;

        if (pace29 !== null && pace32 !== null) {
          const drop = pace29 - pace32;
          bucket.paceDrops29to32.push(drop);
          globalPaceDrops.push(drop);
        }

        if (idx % 10 === 9) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
    }

    const elapsedSec = (Date.now() - t0) / 1000;
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    const pct = (count: number, total: number) => `${((count / Math.max(1, total)) * 100).toFixed(1)}%`;

    const summaryRows = ARCHETYPES.map((a) => {
      const b = statsByArch[a];
      const tiers = `L:${b.tierCounts['足坛传奇']} M:${b.tierCounts['一代宗师']} I:${b.tierCounts['顶级名宿']} R:${b.tierCounts['联赛名将']} J:${b.tierCounts['职业旅人']}`;
      return (
        `  ${a.padEnd(11)} | xfer=${(b.playerTransfers / b.careers).toFixed(2)} | ` +
        `1club=${pct(b.oneClubCareers, b.careers).padStart(5)} | ` +
        `faWks=${(b.freeAgentWeeks / b.careers).toFixed(1).padStart(4)} | ` +
        `peak=${avg(b.peakOvrs).toFixed(1)} | ` +
        `paceΔ=${avg(b.paceDrops29to32).toFixed(2)} | ` +
        `net=€${(avg(b.netEarnings) / 1_000_000).toFixed(1)}M | ` +
        `inj=${avg(b.injuries).toFixed(1)} | ${tiers}`
      );
    });

    console.info(
      [
        `\n[#57 MonteCarlo 300 Careers × 6 Archetypes] elapsed=${elapsedSec.toFixed(2)}s | careers=${totalCareers} | seasons=${totalSeasons}`,
        `  Overall: avgTransfers=${(totalPlayerTransfers / totalCareers).toFixed(2)} | oneClub=${pct(totalOneClubCareers, totalCareers)} | avgFAWeeks=${(totalFreeAgentWeeks / totalCareers).toFixed(1)}`,
        `  PeakOVR=${avg(globalPeaks).toFixed(1)} [${Math.min(...globalPeaks)},${Math.max(...globalPeaks)}] | avgPaceDrop(29->32)=${avg(globalPaceDrops).toFixed(2)} | avgNet=€${(avg(globalEarnings) / 1_000_000).toFixed(1)}M | avgInj=${avg(globalInjuries).toFixed(2)}`,
        `  HoF 5-Tier (N=300): 足坛传奇=${globalTiers['足坛传奇']} (${pct(globalTiers['足坛传奇'], totalCareers)}) | 一代宗师=${globalTiers['一代宗师']} (${pct(globalTiers['一代宗师'], totalCareers)}) | 顶级名宿=${globalTiers['顶级名宿']} (${pct(globalTiers['顶级名宿'], totalCareers)}) | 联赛名将=${globalTiers['联赛名将']} (${pct(globalTiers['联赛名将'], totalCareers)}) | 职业旅人=${globalTiers['职业旅人']} (${pct(globalTiers['职业旅人'], totalCareers)})`,
        ...summaryRows,
      ].join('\n'),
    );

    // Zero anomalies
    expect(totalCareers).toBe(300);
    expect(badBiographies).toBe(0);

    // Behavioral differentiation across archetypes
    const loyalAvgXfer = statsByArch.loyal.playerTransfers / statsByArch.loyal.careers;
    const journeymanAvgXfer =
      statsByArch.journeyman.playerTransfers / statsByArch.journeyman.careers;
    const loyalOneClubRate = statsByArch.loyal.oneClubCareers / statsByArch.loyal.careers;
    expect(journeymanAvgXfer).toBeGreaterThan(loyalAvgXfer);
    expect(loyalOneClubRate).toBeGreaterThan(0.5);

    // Aging curve & injury sanity
    expect(avg(globalPaceDrops)).toBeGreaterThan(0);
    expect(avg(globalInjuries)).toBeGreaterThan(1);
    expect(avg(globalInjuries)).toBeLessThan(25);
    expect(avg(statsByArch.ironman.injuries)).toBeGreaterThan(0);

    // Economic sanity
    expect(avg(globalEarnings)).toBeGreaterThan(500_000);
    expect(avg(globalPeaks)).toBeGreaterThan(68);
    expect(avg(globalPeaks)).toBeLessThan(92);

    // HoF 5-tier scarcity health checks (non-degenerate, legend truly scarce!)
    const legendPct = globalTiers['足坛传奇'] / totalCareers;
    const masterPct = globalTiers['一代宗师'] / totalCareers;
    const journeymanPct = globalTiers['职业旅人'] / totalCareers;
    expect(Object.values(globalTiers).every((c) => c > 0)).toBe(true);
    expect(legendPct).toBeGreaterThanOrEqual(0.01);
    expect(legendPct).toBeLessThanOrEqual(0.15);
    expect(masterPct).toBeGreaterThanOrEqual(0.04);
    expect(masterPct).toBeLessThanOrEqual(0.28);
    expect(journeymanPct).toBeGreaterThanOrEqual(0.05);
    expect(journeymanPct).toBeLessThanOrEqual(0.40);
  }, 180_000);
});
