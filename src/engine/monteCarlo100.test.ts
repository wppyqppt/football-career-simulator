import { describe, expect, it } from 'vitest';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  rollScoutProfile,
} from './scoutAndCreation';
import {
  acceptNegotiationDeal,
  acknowledgeSeasonSummary,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  openOfferNegotiation,
  resolvePendingStoryEvent,
  retirePlayerCareer,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
} from './gameController';
import { getRolesByPosition } from '../data/rolesAndTraits';
import type { GameState, HallOfFameEntry, Position } from './types';

const ALL_POSITIONS: Position[] = [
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
];

const HISTORICAL_YEARS = [2014, 2015, 2017, 2019, 2020, 2022, 2023, 2024, 2025];

function assertNoNaNOrInf(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    if (Number.isNaN(value) || !Number.isFinite(value)) {
      throw new Error(`Invalid number (${value}) at ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoNaNOrInf(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      assertNoNaNOrInf(obj[key], `${path}.${key}`);
    }
  }
}

function runFastSeason(state: GameState): GameState {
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

  let guard = 0;
  while (!cur.pendingSeasonSummary && guard < 10) {
    guard += 1;
    if (cur.activeLiveMatch) {
      if (cur.activeLiveMatch.pendingPreMatchDilemma) {
        cur = handlePreMatchMedicalDecision(cur, 'rest').state;
      } else {
        cur = skipRestOfLiveMatch(cur).state;
        if (cur.activeLiveMatch) {
          cur = finalizeCompletedLiveMatch(cur).state;
        }
      }
      continue;
    }
    if (cur.pendingEvent) {
      cur = resolvePendingStoryEvent(cur, cur.pendingEvent.choices[0].id).state;
      continue;
    }
    if (cur.player.isFreeAgent && cur.pendingOffers.length > 0 && !cur.activeNegotiation) {
      const opened = openOfferNegotiation(cur, cur.pendingOffers[0].id);
      cur = opened.state;
      if (cur.activeNegotiation) {
        cur = acceptNegotiationDeal(cur).state;
        continue;
      }
    }
    cur = smartAdvance(cur, 60).state;
  }

  if (!cur.pendingSeasonSummary) {
    throw new Error(`Season ${state.season} failed to finish within guard (week=${cur.week})`);
  }
  return cur;
}

describe('100-Career All-Position Multi-Era Monte Carlo Stress Test', () => {
  it('simulates 100 complete careers across all 12 positions and 9 eras with zero anomalies and balanced curves', async () => {
    const t0 = Date.now();

    const peakByPos: Record<Position, number[]> = Object.fromEntries(
      ALL_POSITIONS.map((p) => [p, [] as number[]]),
    ) as Record<Position, number[]>;
    const startOvrByPos: Record<Position, number[]> = Object.fromEntries(
      ALL_POSITIONS.map((p) => [p, [] as number[]]),
    ) as Record<Position, number[]>;
    const paceDrop29to32ByPos: Record<Position, number[]> = Object.fromEntries(
      ALL_POSITIONS.map((p) => [p, [] as number[]]),
    ) as Record<Position, number[]>;
    const injuriesPerCareer: number[] = [];
    const tierCounts: Record<HallOfFameEntry['legacyTier'], number> = {
      足坛传奇: 0,
      一代宗师: 0,
      顶级名宿: 0,
      联赛名将: 0,
      职业旅人: 0,
    };

    const allPeaks: number[] = [];
    let totalSeasonsSimulated = 0;
    let totalTransfersLogged = 0;
    let totalBallonDorEntries = 0;
    let nonEuroBallonDorWins = 0;
    let saudiBallonDorWins = 0;
    let goldenBoyEntries = 0;
    let uclFormatSwitchVerified = 0;
    let bioIssues: string[] = [];
    let maxAcwrObserved = 0;
    let minFactionsSum = 100;
    let maxFactionsSum = 100;

    const NON_EURO_CLUB_MARKERS = ['利雅得', '吉达', '迈阿密', '洛杉矶', '上海', '北京', '山东', '广州', '浦和', '神户', '鹿岛'];
    const SAUDI_CLUB_MARKERS = ['利雅得', '吉达'];

    for (let i = 0; i < 100; i++) {
      const pos = ALL_POSITIONS[i % ALL_POSITIONS.length];
      const roles = getRolesByPosition(pos);
      const roleId = roles[i % roles.length].id;
      const startYear = HISTORICAL_YEARS[i % HISTORICAL_YEARS.length];
      const mode = startYear === 2025 ? 'modern' : 'historical';

      const baseDraft = createInitialCreationDraft(mode, startYear, `MC100-${pos}-${startYear}-${i}`);
      const draft = {
        ...baseDraft,
        position: pos,
        roleId,
      };
      const rolled = rollScoutProfile(draft, 'all', { consumeReroll: false });
      const offerIdx = i % rolled.generatedProfile!.academyOffers.length;
      let state = createGameStateFromDraft(rolled, rolled.generatedProfile!.academyOffers[offerIdx].clubId);

      // Rotate realistic training intensities across sample
      const intensity = i % 10 === 0 ? 'extreme' : i % 4 === 0 ? 'high' : i % 3 === 0 ? 'light' : 'standard';
      const focus = pos === 'GK' ? 'dribbling' : i % 2 === 0 ? 'pace' : 'tactical';
      state = setTrainingPlan(state, focus, intensity);

      const startOvr = state.player.ovr;
      startOvrByPos[pos].push(startOvr);
      let peakOvr = startOvr;
      let paceAt29: number | null = null;
      let paceAt32: number | null = null;
      const seasonsTarget = pos === 'GK' ? 18 : 16; // 18->36 (GK) / 18->34 (outfield) or up to age 37
      let prevSeasonFormat = state.world.continental.ucl.format;

      for (let sIdx = 0; sIdx < seasonsTarget; sIdx++) {
        if (state.player.retired) break;
        if (state.player.age === 29) paceAt29 = state.player.attributes.pace;
        if (state.player.age === 32) paceAt32 = state.player.attributes.pace;

        // Verify UCL format invariant every season
        if (state.season < 2024) {
          expect(state.world.continental.ucl.format, `run#${i} season ${state.season}`).toBe('group_32');
        } else {
          expect(state.world.continental.ucl.format, `run#${i} season ${state.season}`).toBe('swiss_36');
          if (prevSeasonFormat === 'group_32') {
            uclFormatSwitchVerified += 1;
          }
        }
        prevSeasonFormat = state.world.continental.ucl.format;

        state = runFastSeason(state);
        totalSeasonsSimulated += 1;

        if (state.player.ovr > peakOvr) peakOvr = state.player.ovr;
        if (state.player.medical.acwr > maxAcwrObserved) {
          maxAcwrObserved = state.player.medical.acwr;
        }

        // Faction influence sum invariant
        const f = state.player.lockerRoom.factions;
        const fSum = f.academy.influence + f.foreign.influence + f.veterans.influence;
        minFactionsSum = Math.min(minFactionsSum, fSum);
        maxFactionsSum = Math.max(maxFactionsSum, fSum);

        // NaN/Infinity audit on key numeric trees
        assertNoNaNOrInf(state.player.attributes, `run${i}.s${sIdx}.attrs`);
        assertNoNaNOrInf(state.player.ovr, `run${i}.s${sIdx}.ovr`);
        assertNoNaNOrInf(state.player.marketValue, `run${i}.s${sIdx}.marketValue`);
        assertNoNaNOrInf(state.player.medical.acwr, `run${i}.s${sIdx}.acwr`);
        assertNoNaNOrInf(state.player.finance.balance, `run${i}.s${sIdx}.balance`);

        state = acknowledgeSeasonSummary(state);
      }

      peakByPos[pos].push(peakOvr);
      allPeaks.push(peakOvr);
      injuriesPerCareer.push(state.player.medical.totalInjuries);
      totalTransfersLogged += state.world.transferLog.length;

      if (paceAt29 !== null && paceAt32 !== null) {
        paceDrop29to32ByPos[pos].push(paceAt29 - paceAt32);
      }

      // Inspect awards history produced in this career
      for (const aw of state.world.awardsHistory) {
        totalBallonDorEntries += 1;
        const winner = aw.ballonDor[0];
        if (winner) {
          if (NON_EURO_CLUB_MARKERS.some((m) => winner.clubName.includes(m))) {
            nonEuroBallonDorWins += 1;
          }
          if (SAUDI_CLUB_MARKERS.some((m) => winner.clubName.includes(m))) {
            saudiBallonDorWins += 1;
          }
        }
        if (aw.goldenBoy?.name) {
          goldenBoyEntries += 1;
        }
      }

      // Retire and verify biography & Hall of Fame entry
      const ret = retirePlayerCareer(state, '在掌声与欢呼中圆满谢幕');
      const hof = ret.hallOfFameEntry;
      tierCounts[hof.legacyTier] += 1;
      assertNoNaNOrInf(hof, `run${i}.hof`);

      if (
        !hof.biography ||
        hof.biography.includes('undefined') ||
        hof.biography.includes('NaN') ||
        hof.biography.includes('Infinity') ||
        hof.biography.includes('[object Object]')
      ) {
        bioIssues.push(`run#${i} (${pos}, ${startYear}): bad biography interpolation`);
      }
      // Yield periodically so Vitest worker RPC never stalls
      if (i % 5 === 4) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }

    const elapsedSec = (Date.now() - t0) / 1000;
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

    const avgPeakAll = avg(allPeaks);
    const minPeakAll = Math.min(...allPeaks);
    const maxPeakAll = Math.max(...allPeaks);
    const count85Plus = allPeaks.filter((x) => x >= 85).length;
    const countSub70 = allPeaks.filter((x) => x < 70).length;
    const avgInjuries = avg(injuriesPerCareer);
    const zeroInjuryCareers = injuriesPerCareer.filter((x) => x === 0).length;

    const attPaceDrop = avg([
      ...paceDrop29to32ByPos.ST,
      ...paceDrop29to32ByPos.LW,
      ...paceDrop29to32ByPos.RW,
    ]);
    const cbPaceDrop = avg(paceDrop29to32ByPos.CB);
    const gkPaceDrop = avg(paceDrop29to32ByPos.GK);
    const saudiRate = totalBallonDorEntries > 0 ? saudiBallonDorWins / totalBallonDorEntries : 0;

    // Print comprehensive Monte Carlo report
    const posLines = ALL_POSITIONS.map((p) => {
      const pAvg = avg(peakByPos[p]).toFixed(1);
      const pMin = Math.min(...peakByPos[p]);
      const pMax = Math.max(...peakByPos[p]);
      const sAvg = avg(startOvrByPos[p]).toFixed(1);
      const drop = paceDrop29to32ByPos[p].length ? avg(paceDrop29to32ByPos[p]).toFixed(2) : 'n/a';
      return `  ${p.padEnd(3)} | n=${peakByPos[p].length} | start=${sAvg} | peak=${pAvg} [${pMin},${pMax}] | paceDrop(29->32)=${drop}`;
    });

    console.info(
      [
        `\n[MonteCarlo 100 Careers] elapsed=${elapsedSec.toFixed(2)}s | seasons=${totalSeasonsSimulated} | uclSwitches=${uclFormatSwitchVerified}`,
        `  Peak OVR: avg=${avgPeakAll.toFixed(1)} range=[${minPeakAll},${maxPeakAll}] | >=85: ${count85Plus} | <70: ${countSub70}`,
        `  PaceDrop(29->32): ST/LW/RW=${attPaceDrop.toFixed(2)} | CB=${cbPaceDrop.toFixed(2)} | GK=${gkPaceDrop.toFixed(2)}`,
        `  Injuries: avg=${avgInjuries.toFixed(2)}/career | zeroInj=${zeroInjuryCareers}/100 | maxACWR=${maxAcwrObserved.toFixed(2)}`,
        `  Factions influence sum range: [${minFactionsSum}, ${maxFactionsSum}]`,
        `  World: transfers=${totalTransfersLogged} | BallonDor=${totalBallonDorEntries} | nonEuro=${nonEuroBallonDorWins} | Saudi=${saudiBallonDorWins} (${(saudiRate * 100).toFixed(2)}%) | GoldenBoy=${goldenBoyEntries}`,
        `  HoF Tiers: ${JSON.stringify(tierCounts)}`,
        `  Bio issues: ${bioIssues.length}`,
        ...posLines,
      ].join('\n'),
    );

    // Core invariants & balance assertions
    expect(bioIssues, bioIssues.join('; ')).toHaveLength(0);
    expect(uclFormatSwitchVerified).toBeGreaterThan(0);

    // Growth curve realism
    expect(avgPeakAll).toBeGreaterThan(68);
    expect(avgPeakAll).toBeLessThan(92);
    expect(minPeakAll).toBeGreaterThanOrEqual(52);
    expect(maxPeakAll).toBeLessThanOrEqual(99);
    expect(count85Plus).toBeGreaterThan(0);
    expect(countSub70).toBeGreaterThan(0);

    // Differentiated aging curves
    expect(attPaceDrop).toBeGreaterThan(cbPaceDrop);
    expect(attPaceDrop).toBeGreaterThan(gkPaceDrop);

    // Injuries reasonable (neither zero nor everyone crippled)
    expect(avgInjuries).toBeGreaterThan(1.5);
    expect(avgInjuries).toBeLessThan(25);
    expect(zeroInjuryCareers).toBeLessThan(30);

    // Faction sums invariant
    expect(minFactionsSum).toBe(100);
    expect(maxFactionsSum).toBe(100);

    // Awards & transfer vitality + Saudi non-monopoly
    expect(totalTransfersLogged).toBeGreaterThanOrEqual(500);
    expect(totalBallonDorEntries).toBeGreaterThanOrEqual(1000);
    expect(goldenBoyEntries).toBeGreaterThanOrEqual(1000);
    expect(saudiRate).toBeLessThan(0.05);

    // Hall of Fame tier diversity
    const nonEmptyTiers = Object.values(tierCounts).filter((c) => c > 0).length;
    expect(nonEmptyTiers).toBeGreaterThanOrEqual(3);
  }, 180_000);
});
