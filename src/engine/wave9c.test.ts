import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScheduleMatchTab } from '../components/tabs/ScheduleMatchTab';
import { useGameStore } from '../store/useGameStore';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
} from './scoutAndCreation';
import {
  CAUSAL_CHAIN_IDS,
  CAUSAL_EVENT_TEMPLATES,
  MAX_CAUSAL_EVENTS_PER_SEASON,
  countCausalStoryEventsThisSeason,
  hasFormerClubReceptionTriggered,
  promoteRetiringMentorsToManagers,
  recordCausalEchoOnce,
} from './causalChains';
import {
  autoResolveEventByPersonality,
  checkAndTriggerWeeklyEvent,
  composeRetirementBiography,
  resolveStoryEventChoice,
} from './narrativeEngine';
import {
  buildFinalPenaltyPrompt,
  buildMatchContextClues,
  buildMatchResultFromLiveState,
  buildTacticalInstructionPrompt,
  composeTacticalDebrief,
  initLiveMatch,
  simulateFastMatch,
  stepLiveMatch,
} from './matchEngine';
import {
  buildInternationalFixtureForPlayer,
  createInternationalTournament,
  finishInternationalTournamentFast,
} from './internationalTournament';
import {
  advanceOneWeek,
  applyPacingPreset,
  performLockerRoomInteraction,
  resolvePendingStoryEvent,
  retirePlayerCareer,
  skipRestOfLiveMatch,
} from './gameController';
import { STORY_EVENT_TEMPLATES } from '../data/storyEvents';
import {
  exportSaveToJson,
  importSaveFromJson,
  loadGameSlot,
  saveGameSlot,
} from '../storage/saveDb';
import { SeededRNG } from './prng';
import type { GameState } from './types';

function makeFreshState(seed: string, startYear = 2025): GameState {
  const draft = createInitialCreationDraft('modern', startYear, seed);
  draft.name = '周行远';
  draft.nationality = 'ENG';
  draft.position = 'ST';
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  return createGameStateFromDraft(draft, clubId);
}

function createQualifiedWorldCup(state: GameState, seedPrefix: string) {
  for (let i = 0; i < 40; i++) {
    const t = createInternationalTournament({
      year: 2026,
      season: state.season,
      player: state.player,
      rng: new SeededRNG(`${seedPrefix}_${i}`),
    });
    if (!t) continue;
    const fx = buildInternationalFixtureForPlayer(t, state.season, state.player.nationality);
    if (fx) return { tournament: t, fixture: fx };
  }
  throw new Error('Failed to generate qualified World Cup bracket for test');
}

describe('Wave 9C Invariants (#75–#87): Cross-Season Causal Chains & Readable Tactical Clues/Debrief', () => {
  it('#75 causal ledger idempotency: repeated checks, resolution, auto-resolve & JSON round-trip commit each chain at most once', () => {
    const state = makeFreshState('W9C-75-IDEMPOTENT');
    const firstClubId = state.player.clubId;
    state.season = 2030;
    state.player.age = 23;
    state.player.nationalTeamCaps = 5;
    state.player.formerClubIds = [firstClubId];
    state.seasonHistory = [
      {
        ...state.player.currentSeasonStats,
        season: 2025,
        clubId: firstClubId,
      },
    ];

    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter')!;
    expect(tpl.condition(state)).toBe(true);
    // Repeated candidate checks never mutate causalEchoes
    expect(state.causalEchoes?.length ?? 0).toBe(0);
    expect(tpl.condition(state)).toBe(true);
    expect(state.causalEchoes?.length ?? 0).toBe(0);

    const rng = new SeededRNG('W9C-75-RES');
    state.pendingEvent = tpl.build(state, rng);
    const res = resolveStoryEventChoice(state, state.pendingEvent.choices[0].id, rng);
    expect(res).not.toBeNull();
    expect(state.causalEchoes?.length).toBe(1);

    // Condition must now be false and duplicate recordCausalEchoOnce must be no-op
    expect(tpl.condition(state)).toBe(false);
    const dup = recordCausalEchoOnce(state, state.causalEchoes![0]);
    expect(dup).toBe(false);
    expect(state.causalEchoes?.length).toBe(1);

    // JSON round-trip preserves ledger and keeps chain non-retriggerable
    const restored = importSaveFromJson(exportSaveToJson(state), { asCopy: true });
    expect(restored.causalEchoes?.length).toBe(1);
    expect(tpl.condition(restored)).toBe(false);
  });

  it('#76 scheduler priority & cap: all 10 causal templates are A-tier (zero S-tier) and capped at <= 2/season', () => {
    expect(CAUSAL_CHAIN_IDS.length).toBe(10);
    expect(CAUSAL_EVENT_TEMPLATES.length).toBe(10);
    for (const tpl of CAUSAL_EVENT_TEMPLATES) {
      expect(tpl.priority).toBe('A');
    }
    expect(MAX_CAUSAL_EVENTS_PER_SEASON).toBe(2);
  });

  it('#77 mentor summons respects Bosman preSignedContract lock, free agency route, and never mutates contract directly', () => {
    const state = makeFreshState('W9C-77-MENTOR-SUMMONS');
    state.season = 2029;
    state.week = 2; // Summer window open
    state.player.age = 29;
    const otherClub = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;
    const mentorMgr = Object.values(state.world.managers)[0];
    mentorMgr.workedWithPlayer = true;
    mentorMgr.relationshipTag = '恩师';
    mentorMgr.seasonsWorkedTogether = 2;
    mentorMgr.currentClubId = otherClub.id;

    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_mentor_summons')!;

    // 1. With Bosman preSignedContract -> strictly blocked (#18/#27/#77)
    state.player.preSignedContract = { ...state.player.contract, clubId: otherClub.id, startSeason: 2030 };
    expect(tpl.condition(state)).toBe(false);

    // 2. Without Bosman lock as Free Agent -> eligible and creates a legal free_agent offer without changing clubId
    state.player.preSignedContract = null;
    state.player.lastClubId = state.player.clubId;
    state.player.isFreeAgent = true;
    state.player.clubId = '';
    expect(tpl.condition(state)).toBe(true);

    const rng = new SeededRNG('W9C-77-RESOLVE');
    const ev = checkAndTriggerWeeklyEvent(state, rng, {
      freeAgentOnlyCausal: true,
      ignoreWeeklyRoll: true,
    });
    expect(ev?.id).toBe('causal_mentor_summons');
    const acceptChoice = ev!.choices[0];
    resolveStoryEventChoice(state, acceptChoice.id, rng);

    expect(state.player.isFreeAgent).toBe(true);
    expect(state.player.clubId).toBe('');
    const summonsOffers = state.pendingOffers.filter((o) => o.summonedByMentorId === mentorMgr.id);
    expect(summonsOffers.length).toBe(1);
    expect(summonsOffers[0].acquisitionRoute).toBe('free_agent');
    expect(summonsOffers[0].transferFee).toBe(0);
    // Re-running template does not duplicate offer
    expect(tpl.condition(state)).toBe(false);
  });

  it('#78 retiring mentor promotes 1:1 to unique ManagerEntity, blocks future mentor_session & never duplicates on re-entry', () => {
    const state = makeFreshState('W9C-78-MENTOR-MGR');
    const mentor = state.relationships.find((r) => r.type === 'mentor')!;
    mentor.age = 36;
    mentor.affinity = 65;

    const beforeMgrCount = Object.keys(state.world.managers).length;
    const promoted1 = promoteRetiringMentorsToManagers(state);
    expect(promoted1.length).toBe(1);
    expect(mentor.retiredToManagerId).toBeTruthy();

    const newMgrId = mentor.retiredToManagerId!;
    const createdMgr = state.world.managers[newMgrId];
    expect(createdMgr).toBeDefined();
    expect(createdMgr.name).toBe(mentor.name);
    expect(createdMgr.currentClubId).toBeNull(); // no double-manager at club
    expect(Object.keys(state.world.managers).length).toBe(beforeMgrCount + 1);

    // Re-entry is 100% idempotent
    const promoted2 = promoteRetiringMentorsToManagers(state);
    expect(promoted2.length).toBe(0);
    expect(Object.keys(state.world.managers).length).toBe(beforeMgrCount + 1);

    // Retired mentor CANNOT still run mentor_session (#23/#78)
    const sessionRes = performLockerRoomInteraction(state, 'mentor_session');
    expect(sessionRes.success).toBe(false);
  });

  it('#79 relationship fidelity: displaced teammate reunion uses stable ID & real club; decade rival accurately reflects real years span', () => {
    const state = makeFreshState('W9C-79-FIDELITY');
    state.season = 2036;
    const upcomingFx = state.fixtures.find((f) => !f.played)!;
    const oppClubId = upcomingFx.isHome ? upcomingFx.awayClubId : upcomingFx.homeClubId;
    const oppClub = state.world.clubs[oppClubId];

    // 1. Displaced teammate now playing for upcoming opponent
    const displacedNpc = {
      id: 'npc_ri_stable_01',
      name: '亚历克斯·贝克',
      nationality: 'ENG',
      age: 26,
      position: state.player.position,
      clubId: oppClubId,
      clubName: oppClub.name,
      formerClubId: state.player.clubId,
      type: 'rival_internal' as const,
      ovr: 79,
      affinity: -15,
      intensity: 72,
      headToHeadMatches: 0,
      playerWins: 0,
      npcWins: 0,
      playerGoalsAgainst: 0,
      npcGoalsAgainst: 0,
      historyNotes: ['昔日同队竞争主力。'],
      firstMetSeason: 2026,
    };
    state.relationships.push(displacedNpc);
    const dispTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_displaced_teammate_reunion')!;
    expect(dispTpl.condition(state)).toBe(true);
    const dispEv = dispTpl.build(state, new SeededRNG('W9C-79-D'));
    expect(dispEv.body).toContain('亚历克斯·贝克');
    expect(dispEv.body).toContain(oppClub.name);

    // 2. Rival with 4-year span uses "数载宿敌" (not fake "十年"), while 10-year span uses "十年"
    const rival = state.relationships.find((r) => r.type === 'rival_league')!;
    rival.headToHeadMatches = 6;
    rival.firstMetSeason = 2032; // 4-year span
    const decadeTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_decade_rival_respect')!;
    expect(decadeTpl.condition(state)).toBe(true);
    const ev4Yr = decadeTpl.build(state, new SeededRNG('W9C-79-4Y'));
    expect(ev4Yr.title).not.toContain('十年');

    rival.firstMetSeason = 2025; // 11-year span >= 10
    const ev10Yr = decadeTpl.build(state, new SeededRNG('W9C-79-10Y'));
    expect(ev10Yr.title).toContain('十年');
  });

  it('#80 former-club reception requires real unplayed away fixture and is mutually exclusive with legacy return-boos templates', () => {
    const state = makeFreshState('W9C-80-FORMER-CLUB');
    const currentClubId = state.player.clubId;
    const awayFixture = state.fixtures.find((f) => !f.played && !f.isHome)!;
    const formerClubId = awayFixture.homeClubId;
    state.player.formerClubIds = [formerClubId, currentClubId];

    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_former_club_reception')!;
    expect(tpl.condition(state)).toBe(true);

    // Resolve causal former club reception
    const rng = new SeededRNG('W9C-80-RES');
    state.pendingEvent = tpl.build(state, rng);
    resolveStoryEventChoice(state, state.pendingEvent.choices[0].id, rng);

    expect(hasFormerClubReceptionTriggered(state, awayFixture.id)).toBe(true);
    expect(tpl.condition(state)).toBe(false);

    // Legacy story events MUST be blocked for the same fixtureId (#80)
    state.player.imprints.push({
      id: 'oathbreaker',
      name: '背誓者',
      description: 'test',
      polarity: 'negative',
      earnedSeason: state.season,
      clubId: formerClubId,
    });
    const legacyArc = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    const legacyDyn = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_ps_return_former_club')!;
    expect(legacyArc.condition(state)).toBe(false);
    expect(legacyDyn.condition(state)).toBe(false);

    // Home fixture or played fixture or free agent must NOT trigger
    const stateHomeOnly = makeFreshState('W9C-80-HOME');
    const homeFx = stateHomeOnly.fixtures.find((f) => !f.played && f.isHome)!;
    stateHomeOnly.player.formerClubIds = [homeFx.awayClubId, stateHomeOnly.player.clubId];
    stateHomeOnly.fixtures = [homeFx];
    expect(tpl.condition(stateHomeOnly)).toBe(false);
  });

  it('#81 injured-trophy echo requires real injured_trophy memory + real bodyPart evidence and adds zero duplicate injury/load', () => {
    const state = makeFreshState('W9C-81-INJ-ECHO');
    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_injured_trophy_echo')!;

    // No memory -> false
    expect(tpl.condition(state)).toBe(false);

    // Memory without any bodyPart / bodyPartHistory -> false (never fabricates #81)
    state.season = 2028;
    state.player.careerMemories = [
      {
        id: 'mem_inj_test',
        fixtureId: 'fx_final_2026',
        season: 2026,
        week: 44,
        competitionId: 'ucl',
        competitionName: '欧冠',
        opponentId: 'rma',
        opponentName: '皇马',
        minute: 90,
        tag: 'injured_trophy',
        scoreline: '2-1',
        headline: '带伤夺冠',
        importance: 5,
        consequenceIds: ['fx_final_2026'],
      },
    ];
    expect(tpl.condition(state)).toBe(false);

    // Add real bodyPart evidence -> eligible
    state.player.careerMemories[0].bodyPart = 'ankle';
    state.player.medical.bodyPartHistory.ankle.count = 1;
    state.player.medical.acwr = 1.35;
    expect(tpl.condition(state)).toBe(true);

    const injCountBefore = state.player.medical.totalInjuries;
    const loadBefore = state.player.medical.acuteLoad7d;
    const rng = new SeededRNG('W9C-81-RES');
    state.pendingEvent = tpl.build(state, rng);
    resolveStoryEventChoice(state, state.pendingEvent.choices[0].id, rng);

    expect(state.player.medical.totalInjuries).toBe(injCountBefore);
    expect(state.player.medical.acuteLoad7d).toBe(loadBefore);
    expect(state.causalEchoes?.[0]?.bodyPart).toBe('ankle');
  });

  it('#82 temporal causality: redeemed penalty_miss cannot trigger unredeemed arc; national hero requires registered club', () => {
    const state = makeFreshState('W9C-82-TEMPORAL');
    state.season = 2028;
    const penTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_penalty_redemption_arc')!;
    state.player.careerMemories = [
      {
        id: 'mem_pen_miss',
        fixtureId: 'fx_miss',
        season: 2026,
        week: 40,
        competitionId: 'ucl',
        competitionName: '欧冠',
        opponentId: 'rma',
        opponentName: '皇马',
        minute: 88,
        tag: 'penalty_miss',
        scoreline: '1-2',
        headline: '失点遗憾',
        importance: 4,
        consequenceIds: ['fx_miss'],
      },
      {
        id: 'mem_pen_redeem',
        fixtureId: 'fx_redeem',
        season: 2027,
        week: 42,
        competitionId: 'ucl',
        competitionName: '欧冠',
        opponentId: 'rma',
        opponentName: '皇马',
        minute: 89,
        tag: 'penalty_redemption',
        scoreline: '2-1',
        headline: '点球救赎',
        importance: 5,
        consequenceIds: ['fx_redeem'],
      },
    ];
    expect(penTpl.condition(state)).toBe(false);

    // National hero return blocked while Free Agent
    const natTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_national_hero_return')!;
    state.player.careerMemories.push({
      id: 'mem_wc_glory',
      fixtureId: 'wc_final',
      season: 2026,
      week: 50,
      competitionId: 'world_cup',
      competitionName: '世界杯',
      opponentId: 'FRA',
      opponentName: '法国',
      minute: 90,
      tag: 'international_glory',
      scoreline: '2-1',
      headline: '世界杯夺冠',
      importance: 5,
      consequenceIds: ['wc_final'],
    });
    state.player.isFreeAgent = true;
    state.player.clubId = '';
    expect(natTpl.condition(state)).toBe(false);
  });

  it('#83 retirement immutability: retired state is 100% immutable across causal triggers, mentor promotion & biography projection', () => {
    const base = makeFreshState('W9C-83-RETIRED');
    const mentor = base.relationships.find((r) => r.type === 'mentor')!;
    mentor.age = 37;
    mentor.affinity = 80;
    const retired = retirePlayerCareer(base, '功成身退').state;
    const snapshot = JSON.stringify(retired);

    expect(checkAndTriggerWeeklyEvent(retired, new SeededRNG('r1'), { ignoreWeeklyRoll: true })).toBeNull();
    expect(promoteRetiringMentorsToManagers(retired)).toEqual([]);
    expect(
      recordCausalEchoOnce(retired, {
        id: 'forged_after_retire',
        chainId: 'causal_academy_letter',
        title: 'forged',
        originSummary: 'x',
        echoSummary: 'y',
        sourceSeason: 2025,
        triggeredSeason: 2026,
        triggeredWeek: 1,
      }),
    ).toBe(false);
    expect(advanceOneWeek(retired).stopReason).toBe('retired');
    const bio = composeRetirementBiography(retired, new SeededRNG('bio-r1'));
    expect(bio).not.toMatch(/NaN|undefined|null/);
    expect(JSON.stringify(retired)).toBe(snapshot);
  });

  it('#84 all-entry save normalization: loadGameSlot & importSaveFromJson backfill causalEchoes and preserve international live checkpoint', async () => {
    const state = makeFreshState('W9C-84-LOAD');
    delete (state as Partial<GameState>).causalEchoes;
    await saveGameSlot(state);
    const loaded = await loadGameSlot(state.saveId);
    expect(Array.isArray(loaded?.causalEchoes)).toBe(true);

    // International live match checkpoint survives JSON round-trip (#84)
    const intlState = makeFreshState('W9C-84-INTL');
    intlState.player.ovr = 88;
    intlState.player.reputation = 82;
    intlState.player.nationalTeamCallUp = true;
    const { tournament: t, fixture: fx } = createQualifiedWorldCup(intlState, 'W9C-84-WC');
    intlState.pendingInternationalTournament = t;
    // Intentionally NOT in club fixtures array, only in pendingInternationalTournament.matches
    const dummyClub = Object.values(intlState.world.clubs)[0];
    const dummyMgr = Object.values(intlState.world.managers)[0];
    intlState.activeLiveMatch = initLiveMatch({
      fixture: fx,
      player: intlState.player,
      club: dummyClub,
      opponent: dummyClub,
      manager: dummyMgr,
      rng: new SeededRNG('W9C-84-LIVE'),
    });
    const roundTripped = importSaveFromJson(exportSaveToJson(intlState), { asCopy: true });
    expect(roundTripped.activeLiveMatch?.fixtureId).toBe(fx.id);
  });

  it('#85 tactical clues: all 3 prompt types have 2-3 qualitative clues with zero %/hidden leaks & zero RNG drift', () => {
    const state = makeFreshState('W9C-85-CLUES');
    const fixture = state.fixtures.find((f) => !f.played)!;
    fixture.isKeyMatch = true;
    fixture.opponentTacticalProfile = 'gegenpress';
    const club = state.world.clubs[state.player.clubId];
    const opp = state.world.clubs[fixture.isHome ? fixture.awayClubId : fixture.homeClubId] ?? club;
    const manager = Object.values(state.world.managers)[0];

    const rngA = new SeededRNG('W9C-85-SEED');
    const live = initLiveMatch({ fixture, player: state.player, club, opponent: opp, manager, rng: rngA });
    const rngStateBeforeClues = rngA.getState();

    // Regular clues
    const regClues = buildMatchContextClues({
      fixture,
      player: state.player,
      liveState: live,
      manager,
      opponentTacticalProfile: 'gegenpress',
      promptKind: 'moment',
    });
    expect(regClues.length).toBeGreaterThanOrEqual(2);
    expect(regClues.length).toBeLessThanOrEqual(3);

    // Instruction prompt clues
    const instPrompt = buildTacticalInstructionPrompt(75, live, {
      fixture,
      player: state.player,
      club,
      opponent: opp,
      manager,
      rng: rngA,
    });
    expect(instPrompt.contextClues!.length).toBeGreaterThanOrEqual(2);
    expect(instPrompt.contextClues!.length).toBeLessThanOrEqual(3);

    // Final penalty prompt clues
    const penPrompt = buildFinalPenaltyPrompt(live, {
      fixture,
      player: state.player,
      club,
      opponent: opp,
      manager,
      rng: rngA,
    });
    expect(penPrompt.contextClues!.length).toBeGreaterThanOrEqual(2);
    expect(penPrompt.contextClues!.length).toBeLessThanOrEqual(3);

    // Zero % / hidden PA / probability leak across all clues
    for (const c of [...regClues, ...instPrompt.contextClues!, ...penPrompt.contextClues!]) {
      expect(c.text).not.toMatch(/%|PA|internalSuccessProb|ovrInternal|tierErrorOffset/i);
      expect(c.tag.length).toBeGreaterThan(0);
    }
    expect(rngA.getState()).toBe(rngStateBeforeClues);
  });

  it('#86 live & fast tactical debrief share composeTacticalDebrief; 0-minute / suspended never fabricate on-pitch play', () => {
    const state = makeFreshState('W9C-86-DEBRIEF');
    const fixture = state.fixtures.find((f) => !f.played)!;
    const club = state.world.clubs[state.player.clubId];
    const opp = state.world.clubs[fixture.isHome ? fixture.awayClubId : fixture.homeClubId] ?? club;
    const manager = Object.values(state.world.managers)[0];

    // Fast match produces tacticalDebrief
    const fastRes = simulateFastMatch({
      fixture,
      player: state.player,
      club,
      opponent: opp,
      manager,
      rng: new SeededRNG('W9C-86-FAST'),
    });
    expect(fastRes.tacticalDebrief).toBeTruthy();
    expect(fastRes.tacticalDebrief!).not.toMatch(/%|NaN|undefined/);

    // Live match caches tacticalDebrief idempotently on liveState & finalResult
    let live = initLiveMatch({
      fixture,
      player: state.player,
      club,
      opponent: opp,
      manager,
      rng: new SeededRNG('W9C-86-LIVE'),
    });
    live.pendingPreMatchDilemma = null;
    const liveRng = new SeededRNG('W9C-86-STEP');
    let guard = 0;
    while (!live.finished && guard < 40) {
      if (live.pendingMoment) live.pendingMoment = null;
      live = stepLiveMatch(live, { fixture, player: state.player, club, opponent: opp, manager, rng: liveRng });
      guard += 1;
    }
    const r1 = buildMatchResultFromLiveState(live, state.player, liveRng);
    const r2 = buildMatchResultFromLiveState(live, state.player, liveRng);
    expect(r1.tacticalDebrief).toBeTruthy();
    expect(live.tacticalDebrief).toBe(r1.tacticalDebrief);
    expect(r2.tacticalDebrief).toBe(r1.tacticalDebrief);

    // 0-minute / suspended debrief NEVER fabricates on-pitch action
    const suspDebrief = composeTacticalDebrief({
      fixture,
      player: state.player,
      homeGoals: 2,
      awayGoals: 1,
      playerStats: {
        ...fastRes.playerStats,
        minutes: 0,
        started: false,
        goals: 0,
        assists: 0,
        rating: 6.0,
      },
      selectionStatus: 'suspended',
      opponentTacticalProfile: 'balanced',
    });
    expect(suspDebrief).toContain('停赛');
    expect(suspDebrief).not.toContain('你首发');
  });

  it('#87 international fast-sim & clues strictly isolate club manager/tactics and populate knockout tacticalDebrief', () => {
    const state = makeFreshState('W9C-87-INTL');
    state.player.ovr = 88;
    state.player.reputation = 85;
    state.player.nationalTeamCallUp = true;

    const { tournament: t, fixture: fx } = createQualifiedWorldCup(state, 'W9C-87-WC');

    // Clues with drastically different club managers MUST be 100% identical on international fixture
    const mgrA = { ...Object.values(state.world.managers)[0], name: '俱乐部主帅甲', tacticalStyle: 'gegenpress' as const };
    const mgrB = { ...Object.values(state.world.managers)[0], name: '俱乐部主帅乙', tacticalStyle: 'catenaccio' as const };
    const dummyClub = Object.values(state.world.clubs)[0];
    const live = initLiveMatch({
      fixture: fx,
      player: state.player,
      club: dummyClub,
      opponent: dummyClub,
      manager: mgrA,
      rng: new SeededRNG('W9C-87-LIVE'),
    });

    const cluesA = buildMatchContextClues({
      fixture: fx,
      player: state.player,
      liveState: live,
      manager: mgrA,
      opponentTacticalProfile: 'balanced',
      promptKind: 'moment',
    });
    const cluesB = buildMatchContextClues({
      fixture: fx,
      player: state.player,
      liveState: live,
      manager: mgrB,
      opponentTacticalProfile: 'balanced',
      promptKind: 'moment',
    });
    expect(cluesA).toEqual(cluesB);
    expect(JSON.stringify(cluesA)).not.toContain('俱乐部主帅甲');

    // Fast-sim entire international tournament -> player's played knockout matches carry tacticalDebrief
    const finished = finishInternationalTournamentFast(t, state.player, new SeededRNG('W9C-87-FAST'));
    const playerPlayed = (finished.matches ?? []).filter(
      (m) =>
        m.played &&
        (m.homeCountryCode === state.player.nationality || m.awayCountryCode === state.player.nationality),
    );
    expect(playerPlayed.length).toBeGreaterThanOrEqual(1);
    for (const m of playerPlayed) {
      expect(m.tacticalDebrief).toBeTruthy();
      expect(m.tacticalDebrief!).not.toMatch(/%|NaN|undefined|俱乐部主帅/);
    }
  });

  it('autoResolveEventByPersonality resolves causal chain events cleanly and writes causalEchoes', () => {
    const state = makeFreshState('W9C-AUTO-CAUSAL');
    state.season = 2030;
    state.player.nationalTeamCaps = 4;
    state.seasonHistory = [
      { ...state.player.currentSeasonStats, season: 2025, clubId: state.player.clubId },
    ];
    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter')!;
    const rng = new SeededRNG('W9C-AUTO-1');
    const ev = tpl.build(state, rng);
    state.pendingEvent = ev;
    const res = autoResolveEventByPersonality(state, ev, rng);
    expect(res.summary).toBeTruthy();
    expect(state.pendingEvent).toBeNull();
    expect(state.causalEchoes?.length).toBe(1);
  });

  // ============================================================================
  // Wave 9C.1 Adversarial Closure Regressions (W9C-01 .. W9C-14)
  // ============================================================================

  it('W9C-01 (#83): retired state is 100% immutable in resolveStoryEventChoice & autoResolveEventByPersonality', () => {
    const base = makeFreshState('W9C-01-RET');
    base.season = 2030;
    base.player.nationalTeamCaps = 4;
    base.seasonHistory = [
      { ...base.player.currentSeasonStats, season: 2025, clubId: base.player.clubId },
    ];
    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter')!;
    const builtEvent = tpl.build(base, new SeededRNG('W9C-01-BUILD'));

    const retired = retirePlayerCareer(base, '功成身退').state;
    retired.pendingEvent = builtEvent;
    const snapshot = JSON.stringify(retired);

    const rng1 = new SeededRNG('W9C-01-R1');
    const stateBeforeRng1 = rng1.getState();
    expect(resolveStoryEventChoice(retired, builtEvent.choices[0].id, rng1)).toBeNull();
    expect(JSON.stringify(retired)).toBe(snapshot);
    expect(rng1.getState()).toBe(stateBeforeRng1);

    const rng2 = new SeededRNG('W9C-01-R2');
    const stateBeforeRng2 = rng2.getState();
    const autoRes = autoResolveEventByPersonality(retired, builtEvent, rng2);
    expect(autoRes.succeeded).toBe(false);
    expect(JSON.stringify(retired)).toBe(snapshot);
    expect(rng2.getState()).toBe(stateBeforeRng2);
  });

  it('W9C-02 & W9C-14 (#75/#76): frozen causalMeta blocks re-resolution across multiple away fixtures AND enforces 2/season cap', () => {
    const state = makeFreshState('W9C-02-CAP');
    state.season = 2030;
    state.week = 10;
    const currentClubId = state.player.clubId;
    const otherClub = Object.values(state.world.clubs).find((c) => c.id !== currentClubId)!;
    state.player.formerClubIds = [otherClub.id, currentClubId];

    // Seed 3 unplayed away fixtures at former club
    const templateFx = state.fixtures.find((f) => !f.played)!;
    const away0 = { ...templateFx, id: 'fx_away_0', week: 10, isHome: false, homeClubId: otherClub.id, awayClubId: currentClubId, played: false };
    const away1 = { ...templateFx, id: 'fx_away_1', week: 11, isHome: false, homeClubId: otherClub.id, awayClubId: currentClubId, played: false };
    const away2 = { ...templateFx, id: 'fx_away_2', week: 12, isHome: false, homeClubId: otherClub.id, awayClubId: currentClubId, played: false };
    state.fixtures = [away0, away1, away2];

    const formerTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_former_club_reception')!;
    const ev = formerTpl.build(state, new SeededRNG('W9C-02-B'));
    expect(ev.causalMeta?.sourceFixtureId).toBe('fx_away_0');

    // Replay the exact same event 3x via autoResolveEventByPersonality
    const rng = new SeededRNG('W9C-02-AUTO');
    autoResolveEventByPersonality(state, ev, rng);
    const fansAfterFirst = state.player.lockerRoom.fanApproval;
    const mediaAfterFirst = state.player.lockerRoom.mediaReputation;
    const newsLenAfterFirst = state.news.length;

    autoResolveEventByPersonality(state, ev, rng);
    autoResolveEventByPersonality(state, ev, rng);

    expect(state.causalEchoes?.length).toBe(1);
    expect(state.causalEchoes?.[0].sourceFixtureId).toBe('fx_away_0');
    expect(state.player.lockerRoom.fanApproval).toBe(fansAfterFirst);
    expect(state.player.lockerRoom.mediaReputation).toBe(mediaAfterFirst);
    expect(state.news.length).toBe(newsLenAfterFirst);

    // 2nd distinct causal event in same season succeeds (reaches cap = 2)
    state.player.nationalTeamCaps = 5;
    state.seasonHistory = [{ ...state.player.currentSeasonStats, season: 2025, clubId: otherClub.id }];
    const academyTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter')!;
    const ev2 = academyTpl.build(state, rng);
    state.pendingEvent = ev2;
    resolveStoryEventChoice(state, ev2.choices[0].id, rng);
    expect(countCausalStoryEventsThisSeason(state)).toBe(2);

    // 3rd distinct causal candidate in same season MUST be blocked by MAX_CAUSAL_EVENTS_PER_SEASON = 2
    state.player.careerMemories = state.player.careerMemories ?? [];
    state.player.careerMemories.push({
      id: 'mem_wc_cap_test',
      fixtureId: 'fx_wc_cap',
      season: 2028,
      week: 50,
      competitionId: 'world_cup',
      competitionName: '世界杯',
      opponentId: 'FRA',
      opponentName: '法国',
      minute: 90,
      tag: 'international_glory',
      scoreline: '2-1',
      headline: '世界杯夺冠',
      importance: 5,
      consequenceIds: ['fx_wc_cap'],
    });
    const natTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_national_hero_return')!;
    expect(natTpl.condition(state)).toBe(true);
    // Scheduler will not pick a 3rd causal event
    const scheduled = checkAndTriggerWeeklyEvent(state, new SeededRNG('W9C-14-SCHED'), { ignoreWeeklyRoll: true });
    expect(scheduled?.id).not.toBe('causal_national_hero_return');
    state.pendingEvent = null;

    // Even direct resolution of a 3rd causal event is blocked by pre-commit cap guard with zero stat mutation
    const ev3 = natTpl.build(state, rng);
    const supportBefore = state.player.lockerRoom.dressingRoomSupport;
    const moraleBefore = state.player.morale;
    state.pendingEvent = ev3;
    const res3 = resolveStoryEventChoice(state, ev3.choices[0].id, rng);
    expect(res3?.succeeded).toBe(false);
    expect(countCausalStoryEventsThisSeason(state)).toBe(2);
    expect(state.player.lockerRoom.dressingRoomSupport).toBe(supportBefore);
    expect(state.player.morale).toBe(moraleBefore);
  });

  it('W9C-03 (#80): former-club mutex is strictly bidirectional (Old dyn/arc -> New causal blocked)', () => {
    // Path 1: dyn_ps_return_former_club resolved -> blocks causal_former_club_reception & arc_ot_3_return_boos
    const s1 = makeFreshState('W9C-03-DYN');
    const awayFx1 = s1.fixtures.find((f) => !f.played && !f.isHome)!;
    s1.week = awayFx1.week;
    s1.player.formerClubIds = [awayFx1.homeClubId, s1.player.clubId];
    const dynTpl = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_ps_return_former_club')!;
    const causalTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_former_club_reception')!;
    const arcTpl = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    expect(dynTpl.condition(s1)).toBe(true);
    const rng1 = new SeededRNG('W9C-03-R1');
    s1.pendingEvent = dynTpl.build(s1, rng1);
    resolveStoryEventChoice(s1, s1.pendingEvent.choices[0].id, rng1);
    expect(hasFormerClubReceptionTriggered(s1, awayFx1.id)).toBe(true);
    expect(causalTpl.condition(s1)).toBe(false);
    expect(dynTpl.condition(s1)).toBe(false);

    // Path 2: arc_ot_3_return_boos resolved -> blocks causal_former_club_reception & dyn_ps_return_former_club
    const s2 = makeFreshState('W9C-03-ARC');
    const awayFx2 = s2.fixtures.find((f) => !f.played && !f.isHome)!;
    s2.week = awayFx2.week;
    s2.player.formerClubIds = [awayFx2.homeClubId, s2.player.clubId];
    s2.player.imprints.push({
      id: 'oathbreaker',
      name: '背誓者',
      description: 'test',
      polarity: 'negative',
      earnedSeason: s2.season,
      clubId: awayFx2.homeClubId,
    });
    s2.storyArcs['arc_oath_temptation'] = {
      arcId: 'arc_oath_temptation',
      stage: 2,
      completed: false,
      flags: { pledged: true, tempted: true, oathClubId: awayFx2.homeClubId },
      lastTriggeredSeason: s2.season - 1,
    };
    expect(arcTpl.condition(s2)).toBe(true);
    const rng2 = new SeededRNG('W9C-03-R2');
    s2.pendingEvent = arcTpl.build(s2, rng2);
    resolveStoryEventChoice(s2, s2.pendingEvent.choices[0].id, rng2);
    expect(hasFormerClubReceptionTriggered(s2, awayFx2.id)).toBe(true);
    expect(causalTpl.condition(s2)).toBe(false);
    expect(dynTpl.condition(s2)).toBe(false);
  });

  it('W9C-04 & W9C-05 (#77): mentor summons blocks closing week W9/W30 and active negotiationCooldowns, succeeds at W8->W9', () => {
    const state = makeFreshState('W9C-04-05');
    state.season = 2029;
    state.player.age = 30;
    const otherClub = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;
    const mentorMgr = Object.values(state.world.managers)[0];
    mentorMgr.workedWithPlayer = true;
    mentorMgr.relationshipTag = '恩师';
    mentorMgr.seasonsWorkedTogether = 2;
    mentorMgr.currentClubId = otherClub.id;

    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_mentor_summons')!;

    // Closing weeks W9 & W30 strictly blocked for non-FA discovery (so W+1 never lands outside window)
    state.week = 9;
    expect(tpl.condition(state)).toBe(false);
    state.week = 30;
    expect(tpl.condition(state)).toBe(false);

    // Active negotiationCooldowns[club.id] > week strictly blocks summons
    state.week = 8;
    state.negotiationCooldowns[otherClub.id] = 12;
    expect(tpl.condition(state)).toBe(false);

    // Clear cooldown at W8 -> eligible -> advance to W9 (still inside summer window) -> accept creates legal offer!
    delete state.negotiationCooldowns[otherClub.id];
    expect(tpl.condition(state)).toBe(true);
    const rng = new SeededRNG('W9C-04-RES');
    state.pendingEvent = tpl.build(state, rng);
    state.week = 9; // simulates advanceOneWeek increment before player clicks choice
    const res = resolveStoryEventChoice(state, 'accept_summons', rng);
    expect(res?.succeeded).toBe(true);
    expect(state.pendingOffers.some((o) => o.clubId === otherClub.id && o.summonedByMentorId === mentorMgr.id)).toBe(true);
  });

  it('W9C-06 (#78): retired-to-manager mentor cannot trigger legacy active-mentor story arcs', () => {
    const state = makeFreshState('W9C-06-MENTOR');
    const mentor = state.relationships.find((r) => r.type === 'mentor')!;
    mentor.age = 37;
    mentor.affinity = 75;
    promoteRetiringMentorsToManagers(state);

    const arc1 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_mt_1_after_hours')!;
    const arc3 = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_mt_3_passing_torch')!;
    state.player.age = 20;
    expect(arc1.condition(state)).toBe(false);
    state.storyArcs['arc_mentor_torch'] = {
      arcId: 'arc_mentor_torch',
      stage: 2,
      completed: false,
      flags: {},
      lastTriggeredSeason: state.season,
    };
    expect(arc3.condition(state)).toBe(false);
  });

  it('W9C-07 & W9C-09 (#79/#84/#72): legacy saves backfill firstMetSeason & reject/sanitize malformed causalEchoes', async () => {
    const state = makeFreshState('W9C-07-09');
    const rival = state.relationships.find((r) => r.type === 'rival_league')!;
    rival.headToHeadMatches = 6;
    delete rival.firstMetSeason;
    state.seasonHistory = [{ ...state.player.currentSeasonStats, season: 2025, clubId: state.player.clubId }];
    state.season = 2029;

    // 1. JSON round-trip backfills rival.firstMetSeason from history so decade_rival triggers truthfully
    const restored = importSaveFromJson(exportSaveToJson(state), { asCopy: true });
    const restoredRival = restored.relationships.find((r) => r.id === rival.id)!;
    expect(restoredRival.firstMetSeason).toBeLessThanOrEqual(2025);
    const decadeTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_decade_rival_respect')!;
    expect(decadeTpl.condition(restored)).toBe(true);

    // 2. Malformed causalEchoes: [null] is rejected cleanly on importSaveFromJson
    const rawObj = JSON.parse(exportSaveToJson(state)) as { state: Record<string, unknown> };
    rawObj.state.causalEchoes = [null];
    expect(() => importSaveFromJson(JSON.stringify(rawObj))).toThrow();

    // 3. Corrupted causalEchoes stored directly in IndexedDB is sanitized on loadGameSlot without crashing
    const dirtyState = makeFreshState('W9C-09-DIRTY');
    (dirtyState as unknown as { causalEchoes: unknown[] }).causalEchoes = [null, { broken: true }];
    await saveGameSlot(dirtyState);
    const loaded = await loadGameSlot(dirtyState.saveId);
    expect(loaded).not.toBeNull();
    expect(loaded!.causalEchoes).toEqual([]);
    expect(countCausalStoryEventsThisSeason(loaded!)).toBe(0);
  });

  it('W9C-08 (#81): injured_trophy without match-level bodyPart does NOT attribute unrelated later ACL injury', () => {
    const state = makeFreshState('W9C-08-ACL');
    state.season = 2029;
    state.player.careerMemories = [
      {
        id: 'mem_inj_no_part',
        fixtureId: 'fx_2026_final',
        season: 2026,
        week: 44,
        competitionId: 'ucl',
        competitionName: '欧冠',
        opponentId: 'rma',
        opponentName: '皇马',
        minute: 90,
        tag: 'injured_trophy',
        scoreline: '1-0',
        headline: '带伤捧杯',
        importance: 5,
        consequenceIds: ['fx_2026_final'],
        // bodyPart intentionally omitted
      },
    ];
    // Later unrelated ACL injury in bodyPartHistory
    state.player.medical.bodyPartHistory.knee_acl.count = 1;
    state.player.medical.bodyPartHistory.knee_acl.totalWeeksMissed = 28;
    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_injured_trophy_echo')!;
    expect(tpl.condition(state)).toBe(false);
  });

  it('W9C-10 (#86): real advanceOneWeek with league suspension emits suspended tacticalDebrief (not bench)', () => {
    const state = makeFreshState('W9C-10-SUSP');
    const leagueFx = state.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
    state.week = leagueFx.week;
    state.player.discipline!.suspensionsByBucket.league = 1;

    const { state: next } = advanceOneWeek(state);
    const played = next.fixtures.find((f) => f.id === leagueFx.id)!;
    expect(played.played).toBe(true);
    expect(played.result?.playerStats.minutes).toBe(0);
    expect(played.result?.tacticalDebrief).toContain('停赛');
    expect(played.result?.tacticalDebrief).not.toContain('全场待命');
  });

  it('W9C-11 (#85): minute 90 regular league match without extraTimePlayed does NOT claim 加时鏖战', () => {
    const state = makeFreshState('W9C-11-90MIN');
    const fx = state.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
    const club = state.world.clubs[state.player.clubId];
    const opp = state.world.clubs[fx.isHome ? fx.awayClubId : fx.homeClubId] ?? club;
    const manager = Object.values(state.world.managers)[0];
    const live = initLiveMatch({
      fixture: fx,
      player: state.player,
      club,
      opponent: opp,
      manager,
      rng: new SeededRNG('W9C-11-LIVE'),
    });
    live.minute = 90;
    live.extraTimePlayed = false;
    live.homeScore = 1;
    live.awayScore = 1;

    const clues = buildMatchContextClues({
      fixture: fx,
      player: state.player,
      liveState: live,
      manager,
      opponentTacticalProfile: 'balanced',
      promptKind: 'moment',
    });
    expect(JSON.stringify(clues)).not.toContain('加时鏖战');
  });

  // ============================================================================
  // Wave 9C.2 Round 2 Closure Regressions (R2-01 .. R2-06)
  // ============================================================================

  it('R2-01 (#86/#87): international suspension fast-sim emits suspended debrief (never bench)', () => {
    const state = makeFreshState('R2-01-INTL-SUSP');
    state.player.ovr = 88;
    state.player.reputation = 85;
    state.player.nationalTeamCallUp = true;
    const { tournament } = createQualifiedWorldCup(state, 'R2-01-WC');
    state.pendingInternationalTournament = tournament;
    state.world.internationalTournament = tournament;
    state.week = 52;
    state.player.discipline!.suspensionsByBucket.international = 1;

    const { state: next, messages } = advanceOneWeek(state);
    expect(messages.some((m) => m.includes('停赛缺席'))).toBe(true);
    const playedMatch = (next.world.internationalTournament?.matches ?? []).find(
      (m) =>
        m.played &&
        (m.homeCountryCode === state.player.nationality || m.awayCountryCode === state.player.nationality),
    );
    expect(playedMatch?.tacticalDebrief).toBeTruthy();
    expect(playedMatch?.tacticalDebrief).toContain('停赛');
    expect(playedMatch?.tacticalDebrief).not.toContain('全场待命');
  });

  it('R2-02 (#86): unavailable-live key-match fallback (not_selected) preserves selectionStatus debrief', () => {
    const state = applyPacingPreset(makeFreshState('W9C-04-05'), 'immersive');
    const fx = state.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
    fx.isKeyMatch = true;
    fx.importance = 5;
    state.week = fx.week;
    state.player.medical.condition = 40;
    state.prngState = 2;

    const { state: next, messages } = advanceOneWeek(state);
    const played = next.fixtures.find((f) => f.id === fx.id)!;
    expect(played.played).toBe(true);
    expect(messages.some((m) => m.includes('未入选大名单'))).toBe(true);
    expect(played.result?.tacticalDebrief).toBeTruthy();
    expect(played.result?.tacticalDebrief).not.toContain('全场待命');
    expect(played.result?.tacticalDebrief).toMatch(/大名单|未入选|看台/);
  });

  it('R2-03 (#72/#84): malformed optional fields on causalEchoes (choiceLabel object / invalid bodyPart) rejected on import & sanitized on load', async () => {
    const state = makeFreshState('R2-03-OPT-FIELDS');
    state.causalEchoes = [
      {
        id: 'causal_academy_letter:valid',
        chainId: 'causal_academy_letter',
        title: '青训伯乐跨年书信',
        originSummary: '起源',
        echoSummary: '回响',
        choiceLabel: '回信致谢',
        sourceSeason: 2025,
        triggeredSeason: 2029,
        triggeredWeek: 10,
      },
    ];
    // 1. Corrupt choiceLabel into a non-string object -> importSaveFromJson MUST reject
    const exportedObj = JSON.parse(exportSaveToJson(state)) as {
      state: { causalEchoes: Record<string, unknown>[] };
    };
    exportedObj.state.causalEchoes[0].choiceLabel = { bad: true };
    expect(() => importSaveFromJson(JSON.stringify(exportedObj))).toThrow();

    // 2. Corrupt bodyPart into invalid string -> importSaveFromJson MUST reject
    const exportedBadPart = JSON.parse(exportSaveToJson(state)) as {
      state: { causalEchoes: Record<string, unknown>[] };
    };
    exportedBadPart.state.causalEchoes[0].bodyPart = 'laser_knee';
    expect(() => importSaveFromJson(JSON.stringify(exportedBadPart))).toThrow();

    // 3. Same corruption persisted in IndexedDB -> loadGameSlot strips corrupted record cleanly
    const dirty = makeFreshState('R2-03-DIRTY-IDB');
    dirty.causalEchoes = [
      {
        ...state.causalEchoes[0],
        choiceLabel: { bad: true } as unknown as string,
      },
    ];
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.causalEchoes).toEqual([]);
  });

  it('R2-04 (RNG isolation): manual resolvePendingStoryEvent on causal event with news preserves main career prngState', () => {
    const base = makeFreshState('R2-04-RNG-ISO');
    base.season = 2029;
    base.week = 6;
    base.player.age = 30;
    const otherClub = Object.values(base.world.clubs).find((c) => c.id !== base.player.clubId)!;
    const mentorMgr = Object.values(base.world.managers)[0];
    mentorMgr.workedWithPlayer = true;
    mentorMgr.relationshipTag = '恩师';
    mentorMgr.seasonsWorkedTogether = 2;
    mentorMgr.currentClubId = otherClub.id;

    const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_mentor_summons')!;
    const ev = tpl.build(base, new SeededRNG('R2-04-BUILD'));
    base.pendingEvent = ev;
    const initialPrng = base.prngState;

    const acceptOut = resolvePendingStoryEvent(base, 'accept_summons');
    const declineOut = resolvePendingStoryEvent(base, 'politely_decline');
    expect(acceptOut.result?.succeeded).toBe(true);
    expect(declineOut.result?.succeeded).toBe(true);
    expect(acceptOut.state.prngState).toBe(initialPrng);
    expect(declineOut.state.prngState).toBe(initialPrng);
  });

  it('R2-05 & R2-06 (#75/#80): replayed legacy dyn_ps_return_former_club & causal event stripped of causalMeta fail closed with zero reward', () => {
    // R2-05: Replay already-resolved dyn_ps_return_former_club
    const s1 = makeFreshState('R2-05-REPLAY');
    const awayFx = s1.fixtures.find((f) => !f.played && !f.isHome)!;
    s1.week = awayFx.week;
    s1.player.formerClubIds = [awayFx.homeClubId, s1.player.clubId];
    const dynTpl = STORY_EVENT_TEMPLATES.find((t) => t.id === 'dyn_ps_return_former_club')!;
    const ev1 = dynTpl.build(s1, new SeededRNG('R2-05-B'));
    s1.pendingEvent = ev1;
    resolveStoryEventChoice(s1, 'respect_past', new SeededRNG('R2-05-R1'));
    const mediaAfter1 = s1.player.lockerRoom.mediaReputation;
    const repAfter1 = s1.player.reputation;

    // Force-replay exact same event -> zero extra rewards!
    s1.pendingEvent = ev1;
    resolveStoryEventChoice(s1, 'respect_past', new SeededRNG('R2-05-R2'));
    expect(s1.player.lockerRoom.mediaReputation).toBe(mediaAfter1);
    expect(s1.player.reputation).toBe(repAfter1);

    // R2-06: Stale pending causal event with causalMeta stripped fails closed with zero echo/reward
    const s2 = makeFreshState('R2-06-STRIPPED');
    const otherClub = Object.values(s2.world.clubs).find((c) => c.id !== s2.player.clubId)!;
    s2.player.formerClubIds = [otherClub.id, s2.player.clubId];
    const tplFx = s2.fixtures.find((f) => !f.played)!;
    s2.week = 10;
    s2.fixtures = [
      { ...tplFx, id: 'fx_r206_1', week: 10, isHome: false, homeClubId: otherClub.id, awayClubId: s2.player.clubId, played: true },
      { ...tplFx, id: 'fx_r206_2', week: 11, isHome: false, homeClubId: otherClub.id, awayClubId: s2.player.clubId, played: false },
    ];
    const causalTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_former_club_reception')!;
    const built = causalTpl.build(s2, new SeededRNG('R2-06-B'));
    delete built.causalMeta; // Strip frozen metadata!
    s2.pendingEvent = built;
    const fansBefore = s2.player.lockerRoom.fanApproval;
    const res = resolveStoryEventChoice(s2, built.choices[0].id, new SeededRNG('R2-06-R'));
    expect(res?.succeeded).toBe(false);
    expect(s2.causalEchoes?.length ?? 0).toBe(0);
    expect(s2.player.lockerRoom.fanApproval).toBe(fansBefore);
  });

  // ============================================================================
  // Wave 9C.3 Round 3 Closure Regressions (R3-01 .. R3-03)
  // ============================================================================

  it('R3-01 (#72/#84/#86): malformed tacticalDebrief / contextClues rejected on import, sanitized on load, and renders cleanly in ScheduleMatchTab', async () => {
    const base = makeFreshState('W9C-04-05');
    const fx = base.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
    fx.isKeyMatch = false;
    base.autoStop.stopOnKeyMatch = false;
    base.week = fx.week;
    const { state: afterMatch } = advanceOneWeek(base);
    const playedIdx = afterMatch.fixtures.findIndex((f) => f.id === fx.id && f.played && f.result);
    expect(playedIdx).toBeGreaterThanOrEqual(0);

    // 1. Corrupt fixtures[].result.tacticalDebrief -> importSaveFromJson MUST reject
    const badDebriefExport = JSON.parse(exportSaveToJson(afterMatch)) as {
      state: { fixtures: { result?: Record<string, unknown> }[] };
    };
    badDebriefExport.state.fixtures[playedIdx].result!.tacticalDebrief = { bad: true };
    expect(() => importSaveFromJson(JSON.stringify(badDebriefExport))).toThrow();

    // 2. Corrupt activeLiveMatch.pendingMoment.contextClues -> importSaveFromJson MUST reject
    const club = afterMatch.world.clubs[afterMatch.player.clubId];
    const nextFx = afterMatch.fixtures.find((f) => !f.played)!;
    const opp = afterMatch.world.clubs[nextFx.isHome ? nextFx.awayClubId : nextFx.homeClubId] ?? club;
    const mgr = Object.values(afterMatch.world.managers)[0];
    const live = initLiveMatch({
      fixture: nextFx,
      player: afterMatch.player,
      club,
      opponent: opp,
      manager: mgr,
      rng: new SeededRNG('R3-01-LIVE'),
    });
    live.pendingMoment = buildTacticalInstructionPrompt(75, live, {
      fixture: nextFx,
      player: afterMatch.player,
      club,
      opponent: opp,
      manager: mgr,
      rng: new SeededRNG('R3-01-INST'),
    });
    afterMatch.activeLiveMatch = live;
    const badCluesExport = JSON.parse(exportSaveToJson(afterMatch)) as {
      state: { activeLiveMatch: { pendingMoment: { contextClues: unknown } } };
    };
    badCluesExport.state.activeLiveMatch.pendingMoment.contextClues = [{ id: 'x', tag: { bad: true }, text: 't', tone: 'sky' }];
    expect(() => importSaveFromJson(JSON.stringify(badCluesExport))).toThrow();

    // 3. Corrupted record stored in IndexedDB -> loadGameSlot sanitizes AND ScheduleMatchTab renders without crashing React!
    const dirtyIdb = structuredClone(afterMatch);
    (dirtyIdb.fixtures[playedIdx].result as unknown as Record<string, unknown>).tacticalDebrief = { bad: true };
    (dirtyIdb.activeLiveMatch!.pendingMoment as unknown as Record<string, unknown>).contextClues = [
      { id: 'broken', tag: { bad: true }, text: 'broken', tone: 'sky' },
    ];
    await saveGameSlot(dirtyIdb);
    const loaded = await loadGameSlot(dirtyIdb.saveId);
    expect(loaded).not.toBeNull();
    expect(loaded!.fixtures[playedIdx].result?.tacticalDebrief).toBeUndefined();
    expect(loaded!.activeLiveMatch?.pendingMoment?.contextClues).toEqual([]);

    // Real React render of ScheduleMatchTab against the sanitized loaded state
    loaded!.activeLiveMatch = null;
    useGameStore.setState({ game: loaded! });
    const html = renderToStaticMarkup(React.createElement(ScheduleMatchTab));
    expect(html.length).toBeGreaterThan(100);
  });

  it('R3-02 (#80): replaying legacy arc_ot_3_return_boos after fixture becomes played NEVER grants loyalty rewards', () => {
    const s = makeFreshState('W9C-03-ARC');
    const awayFx = s.fixtures.find((f) => !f.played && !f.isHome)!;
    s.week = awayFx.week;
    s.player.formerClubIds = [awayFx.homeClubId, s.player.clubId];
    s.player.imprints.push({
      id: 'oathbreaker',
      name: '背誓者',
      description: 'test',
      polarity: 'negative',
      earnedSeason: s.season,
      clubId: awayFx.homeClubId,
    });
    s.storyArcs['arc_oath_temptation'] = {
      arcId: 'arc_oath_temptation',
      stage: 2,
      completed: false,
      flags: { pledged: true, tempted: true, oathClubId: awayFx.homeClubId },
      lastTriggeredSeason: s.season - 1,
    };

    const arcTpl = STORY_EVENT_TEMPLATES.find((t) => t.id === 'arc_ot_3_return_boos')!;
    const built = arcTpl.build(s, new SeededRNG('R3-02-B'));
    s.pendingEvent = built;
    resolveStoryEventChoice(s, built.choices[0].id, new SeededRNG('R3-02-R1'));

    // Now mark the fixture played and force-replay the stale oathbreaker event!
    awayFx.played = true;
    const fansBefore = s.player.lockerRoom.fanApproval;
    const repBefore = s.player.reputation;
    const supportBefore = s.player.lockerRoom.dressingRoomSupport;
    const moraleBefore = s.player.morale;

    s.pendingEvent = built;
    const replayRes = resolveStoryEventChoice(s, built.choices[0].id, new SeededRNG('R3-02-R2'));
    expect(replayRes?.succeeded).toBe(false);
    expect(s.player.lockerRoom.fanApproval).toBe(fansBefore);
    expect(s.player.reputation).toBe(repBefore);
    expect(s.player.lockerRoom.dressingRoomSupport).toBe(supportBefore);
    expect(s.player.morale).toBe(moraleBefore);
  });

  it('R3-03 (#75/#76): malformed optional causalMeta fields (e.g. builtWeek object) fail closed on both import & resolution', () => {
    const s = makeFreshState('R2-06-STRIPPED');
    const otherClub = Object.values(s.world.clubs).find((c) => c.id !== s.player.clubId)!;
    s.player.formerClubIds = [otherClub.id, s.player.clubId];
    const tplFx = s.fixtures.find((f) => !f.played)!;
    s.week = 10;
    s.fixtures = [
      { ...tplFx, id: 'fx_r303_1', week: 10, isHome: false, homeClubId: otherClub.id, awayClubId: s.player.clubId, played: true },
      { ...tplFx, id: 'fx_r303_2', week: 11, isHome: false, homeClubId: otherClub.id, awayClubId: s.player.clubId, played: false },
    ];
    const causalTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_former_club_reception')!;
    const built = causalTpl.build(s, new SeededRNG('R3-03-B'));

    // Mutate optional builtWeek to malformed object
    const badEvent = {
      ...built,
      causalMeta: {
        ...built.causalMeta!,
        builtWeek: { bad: true } as unknown as number,
      },
    };
    s.pendingEvent = badEvent;

    // 1. Export/Import rejects malformed pendingEvent.causalMeta
    expect(() => importSaveFromJson(exportSaveToJson(s))).toThrow();

    // 2. Direct resolution fails closed with zero echoes/rewards
    const fansBefore = s.player.lockerRoom.fanApproval;
    const res = resolveStoryEventChoice(s, badEvent.choices[0].id, new SeededRNG('R3-03-R'));
    expect(res?.succeeded).toBe(false);
    expect(s.causalEchoes?.length ?? 0).toBe(0);
    expect(s.player.lockerRoom.fanApproval).toBe(fansBefore);
  });

  // ============================================================================
  // Wave 9C.4 Round 4 Closure Regression (R4-01)
  // ============================================================================

  it('R4-01 (#72/#79/#84): malformed relationship IDs & memory bodyPart rejected on import, sanitized on load, and weekly progression never crashes', async () => {
    const base = makeFreshState('R4-01-REL-CORRUPT');
    const mentor = base.relationships.find((r) => r.type === 'mentor')!;
    const rival = base.relationships.find((r) => r.type === 'rival_league')!;

    // 1. Corrupt retiredToManagerId -> importSaveFromJson MUST reject
    const badMgrExport = JSON.parse(exportSaveToJson(base)) as {
      state: { relationships: Record<string, unknown>[] };
    };
    const badMentor = badMgrExport.state.relationships.find((r) => r.id === mentor.id)!;
    badMentor.retiredToManagerId = { toString: 'bad' };
    expect(() => importSaveFromJson(JSON.stringify(badMgrExport))).toThrow();

    // 2. Corrupt formerClubId & firstMetSeason -> importSaveFromJson MUST reject
    const badFormerExport = JSON.parse(exportSaveToJson(base)) as {
      state: { relationships: Record<string, unknown>[] };
    };
    const badRival = badFormerExport.state.relationships.find((r) => r.id === rival.id)!;
    badRival.formerClubId = { toString: 'bad' };
    expect(() => importSaveFromJson(JSON.stringify(badFormerExport))).toThrow();

    const badSeasonExport = JSON.parse(exportSaveToJson(base)) as {
      state: { relationships: Record<string, unknown>[] };
    };
    const badRivalSeason = badSeasonExport.state.relationships.find((r) => r.id === rival.id)!;
    badRivalSeason.firstMetSeason = 'not-a-number';
    expect(() => importSaveFromJson(JSON.stringify(badSeasonExport))).toThrow();

    // 3. Corrupt careerMemories[].bodyPart -> importSaveFromJson MUST reject
    base.player.careerMemories = [
      {
        id: 'mem_r401',
        fixtureId: 'fx_r401',
        season: 2025,
        week: 10,
        competitionId: 'league',
        competitionName: '联赛',
        opponentId: 'opp',
        opponentName: '对手',
        minute: 90,
        tag: 'injured_trophy',
        scoreline: '1-0',
        headline: '带伤夺冠',
        importance: 5,
        consequenceIds: ['fx_r401'],
        bodyPart: 'ankle',
      },
    ];
    const badMemExport = JSON.parse(exportSaveToJson(base)) as {
      state: { player: { careerMemories: Record<string, unknown>[] } };
    };
    badMemExport.state.player.careerMemories[0].bodyPart = { bad: true };
    expect(() => importSaveFromJson(JSON.stringify(badMemExport))).toThrow();

    // 4. Persisted damaged record in IndexedDB -> loadGameSlot sanitizes AND advanceOneWeek progresses cleanly!
    const dirtyIdb = structuredClone(base);
    const dirtyMentor = dirtyIdb.relationships.find((r) => r.id === mentor.id)!;
    const dirtyRival = dirtyIdb.relationships.find((r) => r.id === rival.id)!;
    (dirtyMentor as unknown as Record<string, unknown>).retiredToManagerId = { toString: 'bad' };
    (dirtyRival as unknown as Record<string, unknown>).formerClubId = { toString: 'bad' };
    (dirtyRival as unknown as Record<string, unknown>).firstMetSeason = 'bad';
    (dirtyIdb.player.careerMemories![0] as unknown as Record<string, unknown>).bodyPart = { bad: true };

    await saveGameSlot(dirtyIdb);
    const loaded = await loadGameSlot(dirtyIdb.saveId);
    expect(loaded).not.toBeNull();
    const cleanedMentor = loaded!.relationships.find((r) => r.id === mentor.id)!;
    const cleanedRival = loaded!.relationships.find((r) => r.id === rival.id)!;
    expect(cleanedMentor.retiredToManagerId).toBeUndefined();
    expect(cleanedRival.formerClubId).toBeUndefined();
    expect(typeof cleanedRival.firstMetSeason).toBe('number');
    expect(loaded!.player.careerMemories?.[0].bodyPart).toBeUndefined();

    // Weekly progression must succeed without throwing TypeError!
    const weekBefore = loaded!.week;
    const { state: advanced } = advanceOneWeek(loaded!);
    expect(advanced.week).toBeGreaterThanOrEqual(weekBefore);
  });

  // ============================================================================
  // Wave 9C.5 Round 5 Closure Regression (R5-01)
  // ============================================================================

  it('R5-01 (#72/#84/#85/#86): malformed activeInstruction & opponentTacticalProfile rejected on import, normalized on load, and never crash clues/debrief/live-skip', async () => {
    const base = makeFreshState('R5-01-INST-CORRUPT');
    const fx = base.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
    const club = base.world.clubs[base.player.clubId];
    const opp = base.world.clubs[fx.isHome ? fx.awayClubId : fx.homeClubId] ?? club;
    const mgr = Object.values(base.world.managers)[0];
    const live = initLiveMatch({
      fixture: fx,
      player: base.player,
      club,
      opponent: opp,
      manager: mgr,
      rng: new SeededRNG('R5-01-LIVE'),
    });
    live.pendingPreMatchDilemma = null;
    live.selectionStatus = 'starter';
    live.playerStats.started = true;
    live.playerStats.minutes = 89;
    live.minute = 89;
    base.activeLiveMatch = live;

    // 1. Direct runtime resilience against malformed strings, prototype keys, and objects
    for (const badVal of ['bad', 'toString', { bad: true }] as unknown[]) {
      const poisonedLive = {
        ...structuredClone(live),
        activeInstruction: badVal as never,
        opponentTacticalProfile: badVal as never,
      };
      const clues = buildMatchContextClues({
        fixture: fx,
        player: base.player,
        liveState: poisonedLive,
        manager: mgr,
        opponentTacticalProfile: badVal as never,
        promptKind: 'moment',
      });
      expect(clues.length).toBeGreaterThanOrEqual(2);

      const debrief = composeTacticalDebrief({
        fixture: fx,
        player: base.player,
        homeGoals: 1,
        awayGoals: 0,
        playerStats: poisonedLive.playerStats,
        manager: mgr,
        activeInstruction: badVal as never,
        opponentTacticalProfile: badVal as never,
      });
      expect(typeof debrief).toBe('string');
      expect(debrief.length).toBeGreaterThan(10);
    }

    // 2. JSON import strictly rejects malformed activeInstruction & opponentTacticalProfile
    for (const badInst of ['bad', 'toString', { bad: true }]) {
      const exported = JSON.parse(exportSaveToJson(base)) as {
        state: { activeLiveMatch: Record<string, unknown> };
      };
      exported.state.activeLiveMatch.activeInstruction = badInst;
      expect(() => importSaveFromJson(JSON.stringify(exported))).toThrow();
    }
    const badProfExport = JSON.parse(exportSaveToJson(base)) as {
      state: { activeLiveMatch: Record<string, unknown> };
    };
    badProfExport.state.activeLiveMatch.opponentTacticalProfile = 'toString';
    expect(() => importSaveFromJson(JSON.stringify(badProfExport))).toThrow();

    // 3. Damaged IndexedDB slot normalizes activeInstruction -> null & opponentTacticalProfile -> 'balanced', and skipRestOfLiveMatch finishes cleanly
    const dirtyIdb = structuredClone(base);
    (dirtyIdb.activeLiveMatch as unknown as Record<string, unknown>).activeInstruction = 'bad';
    (dirtyIdb.activeLiveMatch as unknown as Record<string, unknown>).opponentTacticalProfile = 'toString';
    await saveGameSlot(dirtyIdb);
    const loaded = await loadGameSlot(dirtyIdb.saveId);
    expect(loaded?.activeLiveMatch?.activeInstruction).toBeNull();
    expect(loaded?.activeLiveMatch?.opponentTacticalProfile).toBe('balanced');

    const { state: skipped } = skipRestOfLiveMatch(loaded!);
    expect(skipped.activeLiveMatch?.finished).toBe(true);
    expect(skipped.activeLiveMatch?.tacticalDebrief).toBeTruthy();
  });
});
