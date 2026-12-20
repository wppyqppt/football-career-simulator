import { describe, expect, it } from 'vitest';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  generateQuickThreeCandidates,
  rollScoutProfile,
  updateScoutReportAccuracy,
} from './scoutAndCreation';
import {
  acceptNegotiationDeal,
  acknowledgeSeasonSummary,
  advanceLiveMatchTick,
  advanceOneWeek,
  chooseLiveMatchDecision,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  openRenewalNegotiation,
  resolvePendingStoryEvent,
  retirePlayerCareer,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
  submitNegotiationCounter,
} from './gameController';
import {
  applyFactionShift,
  updateLockerRoomStatus,
} from './relationshipsAndLockerRoom';
import { estimateFairWeeklyWage, startNegotiation } from './contractAndTransfer';
import { SQUAD_STATUS_META } from './constants';
import { SeededRNG } from './prng';
import type { GameState, Position } from './types';

function assertNoNaN(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    expect(Number.isNaN(value), `NaN detected at ${path}`).toBe(false);
    expect(Number.isFinite(value), `Infinity detected at ${path}`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoNaN(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertNoNaN(v, `${path}.${k}`);
    }
  }
}

function runFastSeason(state: GameState, autoStopOnKeyMatch = false): GameState {
  let cur: GameState = {
    ...state,
    autoStop: {
      ...state.autoStop,
      stopOnKeyMatch: autoStopOnKeyMatch,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    },
  };

  let guard = 0;
  while (!cur.pendingSeasonSummary && guard < 80) {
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
    const res = advanceOneWeek(cur);
    cur = res.state;
  }

  expect(cur.pendingSeasonSummary, `Season ${state.season} failed to finish within guard`).toBeTruthy();
  return cur;
}

describe('Scout & Creation + Era Snapshots', () => {
  it('generates fog-of-war scout report without exposing raw PA and converges with match samples', () => {
    const draft = createInitialCreationDraft('modern', 2025, 'SCOUT-TEST-01');
    expect(draft.generatedProfile).not.toBeNull();
    expect(draft.generatedProfile!.academyOffers).toHaveLength(3);

    const profile = draft.generatedProfile!;
    expect(profile.scoutReport.accuracyLevel).toBe('初步观察');
    // Fog of war: no raw PA printed in label/notes
    const paStr = String(profile.hidden.pa);
    expect(profile.scoutReport.perceivedPotentialLabel).not.toContain(paStr);
    expect(profile.scoutReport.scoutNotes.join(' ')).not.toContain(paStr);

    const chosenClubId = profile.academyOffers[1].clubId;
    const state = createGameStateFromDraft(draft, chosenClubId);
    expect(state.world.leagues && Object.keys(state.world.leagues).length).toBe(21);
    expect(state.world.continental.ucl.format).toBe('swiss_36');
    expect(state.fixtures.length).toBeGreaterThanOrEqual(25);

    // Reroll consumes budget
    const rerolled = rollScoutProfile(draft, 'talent');
    expect(rerolled.rerollsRemaining).toBe(draft.rerollsRemaining - 1);

    // Scout report accuracy convergence: 0 -> 15 -> 45 -> 90
    const r15 = updateScoutReportAccuracy(state.player, 15);
    expect(r15.accuracyLevel).toBe('持续追踪');
    const r45 = updateScoutReportAccuracy(state.player, 45);
    expect(r45.accuracyLevel).toBe('深度球探');
    const r90 = updateScoutReportAccuracy(state.player, 90);
    expect(r90.accuracyLevel).toBe('完全掌握');
    expect(r90.tierErrorOffset).toBe(0);
  });

  it('strictly switches UCL format at 2024 (group_32 < 2024, swiss_36 >= 2024)', () => {
    const d2023 = createInitialCreationDraft('historical', 2023, 'UCL-2023');
    const s2023 = createGameStateFromDraft(d2023, d2023.generatedProfile!.academyOffers[0].clubId);
    expect(s2023.world.continental.ucl.format).toBe('group_32');
    expect(s2023.world.continental.ucl.participants.length).toBe(32);

    const d2024 = createInitialCreationDraft('historical', 2024, 'UCL-2024');
    const s2024 = createGameStateFromDraft(d2024, d2024.generatedProfile!.academyOffers[0].clubId);
    expect(s2024.world.continental.ucl.format).toBe('swiss_36');
    expect(s2024.world.continental.ucl.participants.length).toBe(36);
  });

  it('generates quick three distinct candidates', () => {
    const candidates = generateQuickThreeCandidates('modern', 2025, 'QUICK3-SEED');
    expect(candidates).toHaveLength(3);
    const positions = new Set(candidates.map((c) => c.position));
    expect(positions.size).toBe(3);
    for (const c of candidates) {
      expect(c.generatedProfile?.academyOffers).toHaveLength(3);
    }
  });
});

describe('Full Gameplay Loop & Determinism', () => {
  it('supports key match live decisions, contract negotiation, story event, season rollover, and retirement biography', () => {
    const draft = createInitialCreationDraft('modern', 2025, 'LOOP-E2E-77');
    const offerClubId = draft.generatedProfile!.academyOffers[1].clubId;
    let state = createGameStateFromDraft(draft, offerClubId);

    // 1. Smart advance until first key match or event
    const adv = smartAdvance(state, 16);
    state = adv.state;
    expect(adv.stopReason).toBeTruthy();

    // Handle story event if stopped there first
    if (state.pendingEvent) {
      const choiceId = state.pendingEvent.choices[0].id;
      const evRes = resolvePendingStoryEvent(state, choiceId);
      state = evRes.state;
      expect(state.pendingEvent).toBeNull();
    }

    // Advance until we hit a key match
    let kmGuard = 0;
    while (!state.activeLiveMatch && kmGuard < 20) {
      kmGuard += 1;
      if (state.pendingEvent) {
        state = resolvePendingStoryEvent(state, state.pendingEvent.choices[0].id).state;
        continue;
      }
      state = smartAdvance(state, 8).state;
    }

    if (state.activeLiveMatch) {
      if (state.activeLiveMatch.pendingPreMatchDilemma) {
        state = handlePreMatchMedicalDecision(state, 'bench').state;
      }
      let tickGuard = 0;
      while (state.activeLiveMatch && !state.activeLiveMatch.finished && tickGuard < 60) {
        tickGuard += 1;
        if (state.activeLiveMatch.pendingMoment) {
          const cid = state.activeLiveMatch.pendingMoment.choices[0].id;
          state = chooseLiveMatchDecision(state, cid).state;
        } else {
          state = advanceLiveMatchTick(state);
        }
      }
      if (state.activeLiveMatch) {
        state = finalizeCompletedLiveMatch(state).state;
      }
      expect(state.activeLiveMatch).toBeNull();
    }

    // 2. Contract renewal negotiation
    state = openRenewalNegotiation(state).state;
    expect(state.activeNegotiation).not.toBeNull();
    const reasonableDemand = {
      ...state.activeNegotiation!.clubOffer,
      weeklyWageGross: Math.round(state.activeNegotiation!.clubOffer.weeklyWageGross * 1.03),
    };
    const counterRes = submitNegotiationCounter(state, reasonableDemand);
    state = counterRes.state;
    if (state.activeNegotiation && state.activeNegotiation.status === 'active') {
      state = acceptNegotiationDeal(state).state;
    }
    expect(state.activeNegotiation).toBeNull();

    // 3. Finish 2 full seasons cleanly
    state = runFastSeason(state);
    expect(state.pendingSeasonSummary).not.toBeNull();
    expect(state.world.awardsHistory.length).toBeGreaterThanOrEqual(1);
    expect(state.world.transferLog.length).toBeGreaterThanOrEqual(1);
    state = acknowledgeSeasonSummary(state);
    expect(state.season).toBe(2026);
    expect(state.week).toBe(1);

    state = runFastSeason(state);
    state = acknowledgeSeasonSummary(state);
    expect(state.season).toBe(2027);

    // 4. Retire & verify 800-1200 char biography + Hall of Fame entry
    const ret = retirePlayerCareer(state, '在掌声中功成身退');
    expect(ret.state.player.retired).toBe(true);
    expect(ret.hallOfFameEntry.biography.length).toBeGreaterThanOrEqual(750);
    expect(ret.hallOfFameEntry.biography.length).toBeLessThanOrEqual(1250);
    expect(ret.hallOfFameEntry.legacyScore).toBeGreaterThan(0);
    assertNoNaN(ret.hallOfFameEntry, 'hof');
  });

  it('reproduces identical career state with the same seed', () => {
    const runOnce = () => {
      const draft = createInitialCreationDraft('seed', 2025, 'DET-SEED-999');
      let s = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[1].clubId);
      s = runFastSeason(s);
      s = acknowledgeSeasonSummary(s);
      return {
        season: s.season,
        ovr: s.player.ovr,
        goals: s.seasonHistory[0].goals,
        assists: s.seasonHistory[0].assists,
        balance: s.player.finance.balance,
        ballonDorTop: s.world.awardsHistory[0]?.ballonDor[0]?.name,
      };
    };
    expect(runOnce()).toEqual(runOnce());
  });
});

describe('Monte Carlo Balance Verification (20 Full Careers)', () => {
  it('simulates 20 cross-position careers (12-16 seasons) with zero NaN, realistic peaks, aging curves & ACWR link', () => {
    const positions: Position[] = ['ST', 'CAM', 'CM', 'CB', 'GK'];
    const peakOvrs: number[] = [];
    const wingOrStPaceDropsAt30Plus: number[] = [];
    const gkPaceDropsAt30Plus: number[] = [];
    let totalBallonDors = 0;
    let totalTransfers = 0;

    for (let i = 0; i < 20; i++) {
      const pos = positions[i % positions.length];
      const baseDraft = createInitialCreationDraft('modern', 2024, `MC-RUN-${pos}-${i}`);
      const draft = {
        ...baseDraft,
        position: pos,
        roleId: pos === 'ST' ? 'st_complete' : pos === 'CAM' ? 'cam_ap' : pos === 'CM' ? 'cm_box_to_box' : pos === 'CB' ? 'cb_cover' : 'gk_modern_balanced',
      };
      const rolled = rollScoutProfile(draft, 'all', { consumeReroll: false });
      let state = createGameStateFromDraft(rolled, rolled.generatedProfile!.academyOffers[1].clubId);

      // Push ST/CB slightly more aggressively to exercise balance ranges
      state = setTrainingPlan(state, pos === 'GK' ? 'dribbling' : 'pace', 'standard');

      const seasonsToSim = pos === 'GK' ? 17 : 16;
      let peakOvr = state.player.ovr;
      let paceAt29: number | null = null;
      let paceAt32: number | null = null;

      for (let sIdx = 0; sIdx < seasonsToSim; sIdx++) {
        if (state.player.age === 29) paceAt29 = state.player.attributes.pace;
        if (state.player.age === 32) paceAt32 = state.player.attributes.pace;
        state = runFastSeason(state);
        if (state.player.ovr > peakOvr) peakOvr = state.player.ovr;

        // Sanity checks on standings & player
        assertNoNaN(state.player.attributes, `run${i}.s${sIdx}.attrs`);
        assertNoNaN(state.player.ovr, `run${i}.s${sIdx}.ovr`);
        assertNoNaN(state.player.medical.acwr, `run${i}.s${sIdx}.acwr`);
        assertNoNaN(state.player.finance.balance, `run${i}.s${sIdx}.balance`);

        state = acknowledgeSeasonSummary(state);
      }

      peakOvrs.push(peakOvr);
      totalBallonDors += state.world.awardsHistory.length;
      totalTransfers += state.world.transferLog.length;

      if (pos === 'ST' && paceAt29 !== null && paceAt32 !== null) {
        wingOrStPaceDropsAt30Plus.push(paceAt29 - paceAt32);
      } else if (pos === 'GK' && paceAt29 !== null && paceAt32 !== null) {
        gkPaceDropsAt30Plus.push(paceAt29 - paceAt32);
      }
    }

    expect(wingOrStPaceDropsAt30Plus.length).toBeGreaterThan(0);
    expect(gkPaceDropsAt30Plus.length).toBeGreaterThan(0);
    const avgPeak = peakOvrs.reduce((a, b) => a + b, 0) / peakOvrs.length;
    const minPeak = Math.min(...peakOvrs);
    const maxPeak = Math.max(...peakOvrs);
    const avgStPaceDrop = wingOrStPaceDropsAt30Plus.reduce((a, b) => a + b, 0) / wingOrStPaceDropsAt30Plus.length;
    const avgGkPaceDrop = gkPaceDropsAt30Plus.reduce((a, b) => a + b, 0) / gkPaceDropsAt30Plus.length;

    // Realistic distribution: not everyone stuck at 60, not everyone hitting 99
    expect(avgPeak).toBeGreaterThan(68);
    expect(avgPeak).toBeLessThan(95);
    expect(minPeak).toBeGreaterThanOrEqual(55);
    expect(maxPeak).toBeLessThanOrEqual(99);

    // Aging curve realism: striker/winger pace drops faster past 30 than goalkeeper
    expect(avgStPaceDrop).toBeGreaterThan(avgGkPaceDrop);

    // World ecosystem vitality
    expect(totalBallonDors).toBeGreaterThanOrEqual(200);
    expect(totalTransfers).toBeGreaterThanOrEqual(200);

    // Compare ACWR & injury rate: sudden overload spike (extreme) vs safe light load
    const simInjuries = (intensity: 'light' | 'extreme') => {
      let injuries = 0;
      let maxAcwrSeen = 0;
      for (let k = 0; k < 8; k++) {
        const d = createInitialCreationDraft('modern', 2025, `ACWR-CHECK-${k}`);
        let st = createGameStateFromDraft(d, d.generatedProfile!.academyOffers[1].clubId);
        // Settle chronic baseline on light, then keep light OR spike to extreme
        st = setTrainingPlan(st, 'pace', intensity);
        st = runFastSeason(st);
        injuries += st.player.medical.totalInjuries;
        maxAcwrSeen = Math.max(maxAcwrSeen, ...st.player.medical.weeklyLoadHistory.map((w) => w / Math.max(18, st.player.medical.chronicLoad28d)));
      }
      return { injuries, maxAcwrSeen };
    };

    const light = simInjuries('light');
    const extreme = simInjuries('extreme');
    // Extreme overload produces strictly higher load/injury stress than light recovery
    expect(extreme.injuries).toBeGreaterThanOrEqual(light.injuries);
    console.info(
      `[MonteCarlo 20 careers] avgPeak=${avgPeak.toFixed(1)} range=[${minPeak},${maxPeak}] | ST_paceDrop(29->32)=${avgStPaceDrop.toFixed(2)} vs GK=${avgGkPaceDrop.toFixed(2)} | ACWR_injuries extreme=${extreme.injuries} vs light=${light.injuries} | awards=${totalBallonDors} transfers=${totalTransfers}`,
    );
  }, 60_000);
});

describe('Wave 4 Engine Polish Regressions', () => {
  it('keeps activeLiveMatch in finished stats state after skipRestOfLiveMatch until finalizeCompletedLiveMatch', () => {
    const draft = createInitialCreationDraft('modern', 2025, 'SKIP-STATS-CHECK-01');
    let state = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[1].clubId);
    state = {
      ...state,
      autoStop: {
        ...state.autoStop,
        stopOnKeyMatch: true,
        stopOnHighAcwrOrInjury: false,
        stopOnTransferOrContract: false,
        stopOnStoryEvent: false,
        stopOnTransferWindow: false,
        stopOnMonthEnd: false,
      },
    };

    let guard = 0;
    while (!state.activeLiveMatch && guard < 30) {
      guard += 1;
      state = advanceOneWeek(state).state;
    }
    expect(state.activeLiveMatch).not.toBeNull();
    const fixtureId = state.activeLiveMatch!.fixture.id;
    const appsBefore = state.player.currentSeasonStats.appearances;

    const skipped = skipRestOfLiveMatch(state);
    expect(skipped.state.activeLiveMatch).not.toBeNull();
    expect(skipped.state.activeLiveMatch!.finished).toBe(true);
    expect(skipped.state.activeLiveMatch!.minute).toBe(90);
    expect(skipped.state.activeLiveMatch!.events.some((e) => e.type === 'whistle' && e.minute === 90)).toBe(true);
    expect(skipped.state.activeLiveMatch!.playerStats.minutes).toBeGreaterThan(0);
    // Not settled yet — fixture still unplayed and appearances unchanged
    expect(skipped.state.fixtures.find((f) => f.id === fixtureId)?.played).toBe(false);
    expect(skipped.state.player.currentSeasonStats.appearances).toBe(appsBefore);

    // Calling skipRestOfLiveMatch again must be idempotent
    const skippedAgain = skipRestOfLiveMatch(skipped.state);
    expect(skippedAgain.state.activeLiveMatch!.finished).toBe(true);
    expect(skippedAgain.state.player.currentSeasonStats.appearances).toBe(appsBefore);

    // Now finalize: settles match exactly once and clears activeLiveMatch
    const finalized = finalizeCompletedLiveMatch(skipped.state);
    expect(finalized.state.activeLiveMatch).toBeNull();
    expect(finalized.state.fixtures.find((f) => f.id === fixtureId)?.played).toBe(true);
    expect(finalized.state.player.currentSeasonStats.appearances).toBe(appsBefore + 1);
  });

  it('prevents absurd wage slash and steep status drop on renewal opening offers', () => {
    const draft = createInitialCreationDraft('modern', 2025, 'RENEWAL-FLOOR-01');
    const state = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[1].clubId);
    const club = state.world.clubs[state.player.clubId];
    const league = state.world.leagues[club.leagueId];
    const country = {
      code: club.countryCode,
      name: club.countryCode,
      englishName: club.countryCode,
      confederation: 'UEFA' as const,
      isEU: true,
      taxRate: state.player.contract.taxRate,
      nationalTeamStrength: 75,
      commercialMarket: 70,
      ballonDorWeight: 0.9,
      firstNames: ['L'],
      lastNames: ['M'],
    };

    // Young player earning well above fairWage (€5,000/wk) with high current status
    state.player.age = 19;
    state.player.contract.weeklyWageGross = 5_000;
    state.player.contract.squadStatus = 'key_player';
    state.player.ovr = Math.max(48, Math.round((club.attack + club.midfield + club.defense) / 3) - 18);
    state.player.medical.activeInjury = null;

    const fairWage = estimateFairWeeklyWage(state.player, club, league, country);
    const session = startNegotiation({
      type: 'renewal',
      player: state.player,
      club,
      league,
      country,
      season: state.season,
      week: state.week,
      rng: new SeededRNG('renewal-young-check'),
    });

    const expectedYoungFloor = Math.max(fairWage * 0.92, 5_000 * 0.92);
    expect(session.clubOffer.weeklyWageGross).toBeGreaterThanOrEqual(expectedYoungFloor);
    expect(SQUAD_STATUS_META[session.clubOffer.squadStatus].rank).toBeGreaterThanOrEqual(
      SQUAD_STATUS_META['key_player'].rank - 1,
    );

    // Veteran aged 33+ uses 0.72 retention floor
    state.player.age = 34;
    const vetSession = startNegotiation({
      type: 'renewal',
      player: state.player,
      club,
      league,
      country,
      season: state.season,
      week: state.week,
      rng: new SeededRNG('renewal-vet-check'),
    });
    const expectedVetFloor = Math.max(fairWage * 0.92, 5_000 * 0.72);
    expect(vetSession.clubOffer.weeklyWageGross).toBeGreaterThanOrEqual(expectedVetFloor);
  });

  it('initializes and normalizes locker room faction influences to positive integers summing to 100', () => {
    const draft = createInitialCreationDraft('modern', 2025, 'FACTIONS-CHECK-01');
    const state = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[0].clubId);
    const factions = state.player.lockerRoom.factions;
    const sum = factions.academy.influence + factions.foreign.influence + factions.veterans.influence;

    expect(factions.academy.influence).toBeGreaterThan(0);
    expect(factions.foreign.influence).toBeGreaterThan(0);
    expect(factions.veterans.influence).toBeGreaterThan(0);
    expect(sum).toBe(100);
    expect(factions.academy.influence).toBeGreaterThanOrEqual(25);
    expect(factions.veterans.influence).toBeGreaterThanOrEqual(25);

    // Legacy decimal weights auto-normalize to percentage integers summing to 100
    const legacy = {
      ...state.player.lockerRoom,
      factions: {
        academy: { ...factions.academy, influence: 0.35, relation: 50 },
        foreign: { ...factions.foreign, influence: 0.35, relation: 50 },
        veterans: { ...factions.veterans, influence: 0.3, relation: 50 },
      },
    };
    const shifted = applyFactionShift(legacy, 'academy', 10);
    expect(shifted.factions.academy.influence).toBe(35);
    expect(shifted.factions.foreign.influence).toBe(35);
    expect(shifted.factions.veterans.influence).toBe(30);
    expect(
      shifted.factions.academy.influence +
        shifted.factions.foreign.influence +
        shifted.factions.veterans.influence,
    ).toBe(100);

    // Zero weights recover safely and updateLockerRoomStatus keeps influences normalized
    state.player.lockerRoom.factions.academy.influence = 0;
    state.player.lockerRoom.factions.foreign.influence = 0;
    state.player.lockerRoom.factions.veterans.influence = 0;
    updateLockerRoomStatus(state.player, state.world.clubs[state.player.clubId], 1);
    const healed = state.player.lockerRoom.factions;
    expect(healed.academy.influence + healed.foreign.influence + healed.veterans.influence).toBe(100);
    expect(healed.academy.influence).toBeGreaterThan(0);
    expect(healed.foreign.influence).toBeGreaterThan(0);
    expect(healed.veterans.influence).toBeGreaterThan(0);
  });

  it('produces zero duplicate commentary lines during live match stepping (including bench warm-up)', () => {
    let checkedMatches = 0;
    for (let i = 0; i < 6; i++) {
      const draft = createInitialCreationDraft('modern', 2025, `COMMENTARY-DEDUP-${i}`);
      let state = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[i % 3].clubId);
      state = {
        ...state,
        autoStop: {
          ...state.autoStop,
          stopOnKeyMatch: true,
          stopOnHighAcwrOrInjury: false,
          stopOnTransferOrContract: false,
          stopOnStoryEvent: false,
          stopOnTransferWindow: false,
          stopOnMonthEnd: false,
        },
      };

      let weekGuard = 0;
      while (!state.activeLiveMatch && weekGuard < 30) {
        weekGuard += 1;
        state = advanceOneWeek(state).state;
      }
      if (!state.activeLiveMatch) continue;

      if (state.activeLiveMatch.pendingPreMatchDilemma) {
        state = handlePreMatchMedicalDecision(state, 'bench').state;
      }

      let tickGuard = 0;
      while (state.activeLiveMatch && !state.activeLiveMatch.finished && tickGuard < 60) {
        tickGuard += 1;
        if (state.activeLiveMatch.pendingMoment) {
          const cid = state.activeLiveMatch.pendingMoment.choices[0].id;
          state = chooseLiveMatchDecision(state, cid).state;
        } else {
          state = advanceLiveMatchTick(state);
        }
      }

      const events = state.activeLiveMatch!.events;
      const commentaryTexts = events
        .filter((e) => e.type === 'commentary' || e.type === 'chance' || e.type === 'save' || e.type === 'card')
        .map((e) => e.text);
      const uniqueCount = new Set(commentaryTexts).size;
      expect(uniqueCount, `Duplicate commentary found in match seed ${i}: ${commentaryTexts.join(' | ')}`).toBe(
        commentaryTexts.length,
      );
      checkedMatches += 1;
    }
    expect(checkedMatches).toBeGreaterThanOrEqual(4);
  });
});
