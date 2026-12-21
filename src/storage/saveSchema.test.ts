import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// In Zustand v5, React 19's renderToStaticMarkup reads getInitialState() as getServerSnapshot.
// Rebind getServerSnapshot to getState() inside this SSR test suite so store-connected tabs
// genuinely render the sanitized loaded GameState instead of silently showing the empty fallback.
vi.mock('zustand', async () => {
  const actual = await vi.importActual<typeof import('zustand')>('zustand');
  const vanilla = await vi.importActual<typeof import('zustand/vanilla')>('zustand/vanilla');
  const bind = (api: import('zustand').StoreApi<unknown>) => {
    const serverAwareApi: import('zustand').StoreApi<unknown> = {
      ...api,
      getInitialState: api.getState,
    };
    const useBound = (selector?: (s: unknown) => unknown) =>
      actual.useStore(serverAwareApi, selector as (s: unknown) => unknown);
    Object.assign(useBound, api);
    return useBound;
  };
  return {
    ...actual,
    create: ((cs?: unknown) =>
      cs
        ? bind(vanilla.createStore(cs as never) as unknown as import('zustand').StoreApi<unknown>)
        : (fn: unknown) =>
            bind(
              vanilla.createStore(fn as never) as unknown as import('zustand').StoreApi<unknown>,
            )) as typeof actual.create,
  };
});
import { ScheduleMatchTab } from '../components/tabs/ScheduleMatchTab';
import { TrainingMedicalTab } from '../components/tabs/TrainingMedicalTab';
import { LockerRoomTab } from '../components/tabs/LockerRoomTab';
import { WorldFootballTab } from '../components/tabs/WorldFootballTab';
import { CareerArchiveTab } from '../components/tabs/CareerArchiveTab';
import { StealthTableView } from '../components/common/StealthTableView';
import { COUNTRIES_MAP } from '../data/countries';
import { canonicalizeTraitId } from '../data/rolesAndTraits';
import { CAUSAL_EVENT_TEMPLATES } from '../engine/causalChains';
import {
  acknowledgeSeasonSummary,
  advanceOneWeek,
  finalizeCompletedLiveMatch,
  skipRestOfLiveMatch,
} from '../engine/gameController';
import {
  advanceInternationalTournamentRound,
  buildInternationalFixtureForPlayer,
  createInternationalTournament,
  finishInternationalTournamentFast,
} from '../engine/internationalTournament';
import { buildMatchResultFromLiveState, initLiveMatch } from '../engine/matchEngine';
import { resolveStoryEventChoice } from '../engine/narrativeEngine';
import { SeededRNG } from '../engine/prng';
import {
  BODY_PART_SET,
  CAUSAL_CHAIN_ID_SET,
  OPP_TACTICAL_PROFILE_SET,
  TACTICAL_CLUE_TONE_SET,
  TACTICAL_INSTRUCTION_SET,
  hasOwn,
  isEnumValue,
  isPlainObject,
  isSafeEntityKey,
  isValidCausalMeta,
  safeGet,
} from '../engine/safeLookup';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
} from '../engine/scoutAndCreation';
import type {
  CareerMatchMemory,
  CausalEchoRecord,
  GameState,
  TacticalContextClue,
} from '../engine/types';
import { useGameStore } from '../store/useGameStore';
import {
  deleteSaveSlot,
  exportCareerShareReport,
  exportSaveToJson,
  importSaveFromJson,
  loadGameSlot,
  saveGameSlot,
} from './saveDb';
import {
  PERSISTED_FIELD_REGISTRY,
  deepClone,
  isValidFixtureRecord,
  normalizeLoadedGameState,
  validateSavePayloadForImport,
} from './saveSchema';

// ============================================================================
// Shared Real-Engine Test Fixture Helpers (Zero Fake Hand-Crafted World State)
// ============================================================================

const createdSaveIds: string[] = [];

function trackSaveId(id: string): string {
  createdSaveIds.push(id);
  return id;
}

afterEach(async () => {
  while (createdSaveIds.length > 0) {
    const id = createdSaveIds.pop()!;
    await deleteSaveSlot(id);
  }
  useGameStore.setState({
    game: null,
    lastAdvanceNotice: null,
    lastHallOfFameEntry: null,
    lastSaveError: null,
  });
});

function makeFreshState(seed: string, startYear = 2025): GameState {
  const draft = createInitialCreationDraft('modern', startYear, seed);
  draft.name = '林测远';
  draft.nationality = 'ENG';
  draft.position = 'ST';
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  const state = createGameStateFromDraft(draft, clubId);
  // Ensure deterministic unique saveId per test case
  state.saveId = trackSaveId(`test_${seed}_${Math.random().toString(36).slice(2, 8)}`);
  return state;
}

function makeValidEcho(id = 'echo_valid_1', title = '青训伯乐跨年书信'): CausalEchoRecord {
  return {
    id,
    chainId: 'causal_academy_letter',
    title,
    originSummary: '2025 赛季离开母队。',
    echoSummary: '2026 赛季收到母队来信。',
    sourceSeason: 2025,
    triggeredSeason: 2026,
    triggeredWeek: 10,
    choiceLabel: '郑重回信',
    sourceClubId: 'club_src',
    bodyPart: 'ankle',
  };
}

function makeValidMemory(id = 'mem_valid_1'): CareerMatchMemory {
  return {
    id,
    fixtureId: 'fx_mem_1',
    season: 2025,
    week: 10,
    competitionId: 'league',
    competitionName: '联赛',
    opponentId: 'opp_1',
    opponentName: '对手俱乐部',
    minute: 88,
    tag: 'injured_trophy',
    scoreline: '2-1',
    headline: '带伤绝杀',
    importance: 5,
    consequenceIds: ['fx_mem_1'],
    bodyPart: 'ankle',
  };
}

function makeValidClue(id = 'clue_valid_1'): TacticalContextClue {
  return {
    id,
    tag: '体能',
    text: '对手高位压迫已现疲态，身后空间增大。',
    tone: 'emerald',
  };
}

function makeBaseScenario(seed: string): GameState {
  const state = makeFreshState(seed);
  state.seasonHistory = [
    {
      ...state.player.currentSeasonStats,
      season: state.season - 1,
      clubId: state.player.clubId,
      appearances: 12,
      starts: 8,
      goals: 4,
      assists: 2,
      avgRating: 7.1,
    },
  ];
  state.causalEchoes = [makeValidEcho()];
  state.player.careerMemories = [makeValidMemory()];
  // Add a real rival_internal and ensure mentor exists
  const otherClub = Object.values(state.world.clubs).find((c) => c.id !== state.player.clubId)!;
  if (!state.relationships.some((r) => r.type === 'rival_internal')) {
    state.relationships.push({
      id: 'npc_ri_matrix_01',
      name: '詹姆斯·里德',
      nationality: 'ENG',
      age: 22,
      position: state.player.position,
      clubId: otherClub.id,
      clubName: otherClub.name,
      formerClubId: state.player.clubId,
      type: 'rival_internal',
      ovr: 74,
      affinity: -10,
      intensity: 65,
      headToHeadMatches: 2,
      playerWins: 1,
      npcWins: 1,
      playerGoalsAgainst: 1,
      npcGoalsAgainst: 1,
      historyNotes: ['队内位置竞争。'],
      firstMetSeason: state.season - 1,
    });
  }
  const mentor = state.relationships.find((r) => r.type === 'mentor');
  if (mentor) {
    mentor.retiredToManagerId = Object.keys(state.world.managers)[0];
    mentor.formerClubId = state.player.clubId;
    mentor.firstMetSeason = state.season - 1;
  }
  const playedFx = state.fixtures.find((f) => f.competitionType === 'league');
  if (playedFx) {
    playedFx.opponentTacticalProfile = 'gegenpress';
    playedFx.played = true;
    playedFx.result = {
      homeGoals: 2,
      awayGoals: 1,
      playerStats: {
        minutes: 90,
        started: true,
        rating: 7.6,
        goals: 1,
        assists: 0,
        xg: 0.72,
        xa: 0.18,
        keyPasses: 2,
        dribbles: 3,
        tackles: 1,
        saves: 0,
        yellowCards: 0,
        redCard: false,
        fatigueCost: 14,
        playedWithInjection: false,
      },
      manOfTheMatch: true,
      summaryLine: '球队主场 2-1 取胜。',
      tacticalDebrief: '执行高位逼抢成功压制对手出球。',
    };
  }
  // Ensure there is still at least one unplayed upcoming fixture so week advance does real work
  const unplayed = state.fixtures.find((f) => !f.played);
  if (unplayed) {
    state.week = Math.min(state.week, unplayed.week);
  }
  return state;
}

function makeClubLiveScenario(seed: string): GameState {
  const state = makeBaseScenario(seed);
  const fx = state.fixtures.find((f) => !f.played && f.competitionType === 'league')!;
  fx.opponentTacticalProfile = 'gegenpress';
  const club = state.world.clubs[state.player.clubId];
  const opp = state.world.clubs[fx.isHome ? fx.awayClubId : fx.homeClubId] ?? club;
  const mgr =
    Object.values(state.world.managers).find((m) => m.currentClubId === club.id) ??
    Object.values(state.world.managers)[0];
  const live = initLiveMatch({
    fixture: fx,
    player: state.player,
    club,
    opponent: opp,
    manager: mgr,
    rng: new SeededRNG(`${seed}_LIVE`),
  });
  live.pendingPreMatchDilemma = null;
  live.selectionStatus = 'starter';
  live.playerStats.started = true;
  live.playerStats.minutes = 88;
  live.minute = 88;
  live.activeInstruction = 'high_press';
  live.opponentTacticalProfile = 'gegenpress';
  live.fixture.opponentTacticalProfile = 'high_line';
  live.tacticalDebrief = '实时赛后复盘初稿。';
  live.finalResult = buildMatchResultFromLiveState(
    live,
    state.player,
    new SeededRNG(`${seed}_FINAL`),
  );
  live.finalResult.tacticalDebrief = '终场复盘记录。';
  live.pendingMoment = {
    id: 'mom_matrix_1',
    minute: 88,
    title: '反击窗口',
    situation: '边路形成二打一。',
    contextClues: [makeValidClue('clue_valid_1')],
    choices: [
      {
        id: 'c_shoot',
        label: '内切射门',
        description: '考验门将扑救',
        oddsLabel: '五五开',
        internalSuccessProb: 0.55,
        styleTag: '直觉终结',
        statHint: '射门与冷静主导成功率',
        onSuccess: {
          goal: true,
          ratingDelta: 0.8,
          trustDelta: 3,
          moraleDelta: 4,
          commentary: '球直挂远角！',
        },
        onFailure: {
          ratingDelta: -0.2,
          trustDelta: -1,
          moraleDelta: -1,
          commentary: '门将飞身化解了射门。',
        },
      },
      {
        id: 'c_pass',
        label: '横传队友',
        description: '稳妥寻找空位',
        oddsLabel: '颇有把握',
        internalSuccessProb: 0.72,
        styleTag: '团队至上',
        statHint: '传球与视野主导成功率',
        onSuccess: {
          assist: true,
          keyPass: true,
          ratingDelta: 0.6,
          trustDelta: 4,
          moraleDelta: 3,
          commentary: '无私横传助攻队友破门！',
        },
        onFailure: {
          ratingDelta: -0.1,
          trustDelta: 0,
          moraleDelta: -1,
          commentary: '传球被对方中卫提前解围。',
        },
      },
    ],
  };
  state.activeLiveMatch = live;
  return state;
}

function makeIntlLiveScenario(seed: string): GameState {
  const state = makeBaseScenario(seed);
  state.player.ovr = 88;
  state.player.reputation = 82;
  state.player.nationalTeamCaps = 10;
  state.player.nationalTeamCallUp = true;
  let qualified: { tournament: NonNullable<GameState['world']['internationalTournament']>; fixture: NonNullable<ReturnType<typeof buildInternationalFixtureForPlayer>> } | null = null;
  for (let i = 0; i < 60; i++) {
    const t = createInternationalTournament({
      year: 2026,
      season: state.season,
      player: state.player,
      rng: new SeededRNG(`${seed}_WC_${i}`),
    });
    if (!t) continue;
    const fx = buildInternationalFixtureForPlayer(t, state.season, state.player.nationality);
    if (fx) {
      qualified = { tournament: t, fixture: fx };
      break;
    }
  }
  if (!qualified) {
    throw new Error(`Failed to generate qualified World Cup scenario for seed ${seed}`);
  }
  const { tournament, fixture } = qualified;
  // Seed a valid played match debrief inside both tournament references
  if (tournament.matches && tournament.matches.length > 0) {
    tournament.matches[0].tacticalDebrief = '国际大赛首战防守反击奏效。';
  }
  state.world.internationalTournament = deepClone(tournament);
  state.pendingInternationalTournament = deepClone(tournament);

  const club = state.world.clubs[state.player.clubId];
  const mgr = Object.values(state.world.managers)[0];
  const live = initLiveMatch({
    fixture,
    player: state.player,
    club,
    opponent: club,
    manager: mgr,
    rng: new SeededRNG(`${seed}_INTL_LIVE`),
  });
  live.pendingPreMatchDilemma = null;
  live.selectionStatus = 'starter';
  live.playerStats.started = true;
  live.playerStats.minutes = 88;
  live.minute = 88;
  live.activeInstruction = null;
  live.opponentTacticalProfile = 'balanced';
  state.activeLiveMatch = live;
  return state;
}

function makePendingCausalScenario(seed: string): GameState {
  const state = makeBaseScenario(seed);
  state.season = 2030;
  state.player.age = 23;
  state.player.nationalTeamCaps = 5;
  state.player.formerClubIds = [state.player.clubId];
  state.causalEchoes = []; // keep causal_academy_letter eligible
  state.seasonHistory = [
    {
      ...state.player.currentSeasonStats,
      season: 2025,
      clubId: state.player.clubId,
    },
  ];
  const tpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter')!;
  if (!tpl.condition(state)) {
    throw new Error('Expected causal_academy_letter condition to be true for matrix scenario');
  }
  state.pendingEvent = tpl.build(state, new SeededRNG(`${seed}_CAUSAL`));
  return state;
}

function makeExported(state: GameState): { format: string; schemaVersion: number; exportedAt: number; state: Record<string, unknown> } {
  return JSON.parse(exportSaveToJson(state)) as {
    format: string;
    schemaVersion: number;
    exportedAt: number;
    state: Record<string, unknown>;
  };
}

function renderAllFourViews(game: GameState): void {
  useGameStore.setState({
    game,
    lastAdvanceNotice: null,
    lastHallOfFameEntry: null,
    lastSaveError: null,
  });

  const club = game.world.clubs[game.player.clubId];
  const league = club ? game.world.leagues[club.leagueId] : undefined;
  const country = COUNTRIES_MAP[game.player.nationality];
  const views: Array<{ name: string; html: string; expectedSubstring: string }> = [
    {
      name: 'ScheduleMatchTab',
      html: renderToStaticMarkup(React.createElement(ScheduleMatchTab)),
      expectedSubstring: game.activeLiveMatch ? '比赛' : '赛程',
    },
    {
      name: 'LockerRoomTab',
      html: renderToStaticMarkup(React.createElement(LockerRoomTab)),
      expectedSubstring: '更衣室',
    },
    {
      name: 'CareerArchiveTab',
      html: renderToStaticMarkup(React.createElement(CareerArchiveTab)),
      expectedSubstring: game.player.name,
    },
    {
      name: 'StealthTableView',
      html: renderToStaticMarkup(
        React.createElement(StealthTableView, {
          season: game.season,
          week: game.week,
          playerName: game.player.name,
          nationalityLabel: country?.name ?? game.player.nationality,
          position: game.player.position,
          age: game.player.age,
          ovr: game.player.ovr,
          morale: game.player.morale,
          reputation: game.player.reputation,
          marketValue: game.player.marketValue,
          clubName: game.player.isFreeAgent ? '自由球员' : (club?.name ?? game.player.clubId),
          leagueName: game.player.isFreeAgent ? '待签约' : (league?.name ?? ''),
          potentialLabel: game.player.scoutReport.perceivedPotentialLabel,
          scoutAccuracy: game.player.scoutReport.accuracyLevel,
          medical: game.player.medical,
          trainingFocus: game.player.trainingFocus,
          trainingIntensity: game.player.trainingIntensity,
          contract: game.player.contract,
          isFreeAgent: game.player.isFreeAgent,
          financeBalance: game.player.finance.balance,
          weeklyExpense: game.player.finance.weeklyExpense,
          pendingOffersCount: game.pendingOffers.length,
          pendingOffers: game.pendingOffers,
          activeNegotiation: game.activeNegotiation,
          activeLiveMatch: game.activeLiveMatch,
          pendingEvent: game.pendingEvent,
          pendingLoanBuyout: game.pendingLoanBuyout ?? null,
          pendingSeasonSummary: game.pendingSeasonSummary,
          pendingInternationalTournament: game.pendingInternationalTournament ?? null,
          discipline: game.player.discipline,
          seasonHistory: game.seasonHistory,
          trophies: game.trophies,
          careerMemories: game.player.careerMemories,
          causalEchoes: game.causalEchoes,
          retired: game.player.retired,
          upcomingFixtures: game.fixtures.filter((f) => !f.played).slice(0, 5),
          recentNews: game.news.slice(0, 5),
          seasonStatsSummary: {
            appearances: game.player.currentSeasonStats.appearances,
            starts: game.player.currentSeasonStats.starts,
            goals: game.player.currentSeasonStats.goals,
            assists: game.player.currentSeasonStats.assists,
            avgRating: game.player.currentSeasonStats.avgRating,
          },
          activeTab: 'archive',
        }),
      ),
      expectedSubstring: game.player.name,
    },
  ];

  for (const v of views) {
    expect(v.html.length, `${v.name} rendered empty HTML`).toBeGreaterThan(50);
    expect(v.html, `${v.name} fell back to empty store state`).not.toContain('尚未载入职业生涯存档');
    expect(v.html, `${v.name} leaked [object Object]`).not.toContain('[object Object]');
    expect(v.html, `${v.name} missing expected content`).toContain(v.expectedSubstring);
  }
}

// ============================================================================
// #89 Safe Lookup & Zero Prototype-Chain Leakage
// ============================================================================

describe('#89 Safe lookup & zero prototype-chain leakage', () => {
  it('direct primitive tests cover proto keys, objects, null, arrays, NaN, Infinity, and null-prototype objects', () => {
    const plainDict: Record<string, string> = { realKey: 'realVal' };
    const nullProtoDict = Object.create(null) as Record<string, unknown>;
    nullProtoDict.realKey = 'nullProtoVal';
    Object.defineProperty(nullProtoDict, 'toString', {
      value: 'ownToString',
      enumerable: true,
      configurable: true,
    });

    // safeGet: rejects dangerous proto keys & inherited Object.prototype props & non-objects
    for (const protoKey of ['toString', 'constructor', '__proto__', 'prototype']) {
      expect(safeGet(plainDict, protoKey)).toBeUndefined();
    }
    expect(safeGet(plainDict, 'realKey')).toBe('realVal');
    expect(safeGet(nullProtoDict, 'realKey')).toBe('nullProtoVal');
    expect(safeGet(nullProtoDict, 'constructor')).toBeUndefined();
    expect(safeGet(nullProtoDict, '__proto__')).toBeUndefined();
    expect(safeGet(nullProtoDict, 'prototype')).toBeUndefined();
    // Non-string keys & bad containers
    expect(safeGet(plainDict, { toString: 'bad' })).toBeUndefined();
    expect(safeGet(plainDict, null)).toBeUndefined();
    expect(safeGet(plainDict, NaN)).toBeUndefined();
    expect(safeGet(plainDict, Infinity)).toBeUndefined();
    expect(safeGet(null, 'realKey')).toBeUndefined();
    expect(safeGet(undefined, 'realKey')).toBeUndefined();
    expect(safeGet([] as unknown as Record<string, string>, '0')).toBeUndefined();

    // hasOwn: never walks prototype chain, safe on null-proto & primitives
    expect(hasOwn(plainDict, 'realKey')).toBe(true);
    expect(hasOwn(plainDict, 'toString')).toBe(false);
    expect(hasOwn(plainDict, 'constructor')).toBe(false);
    expect(hasOwn(plainDict, '__proto__')).toBe(false);
    expect(hasOwn(plainDict, 'prototype')).toBe(false);
    expect(hasOwn(nullProtoDict, 'realKey')).toBe(true);
    expect(hasOwn(nullProtoDict, 'toString')).toBe(true);
    expect(hasOwn(nullProtoDict, 'constructor')).toBe(false);
    expect(hasOwn(null, 'a')).toBe(false);
    expect(hasOwn('str', 'length')).toBe(false);
    expect(hasOwn(NaN, 'toString')).toBe(false);

    // isPlainObject
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject(undefined)).toBe(false);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject('toString')).toBe(false);
    expect(isPlainObject(NaN)).toBe(false);
    expect(isPlainObject(Infinity)).toBe(false);

    // isSafeEntityKey
    expect(isSafeEntityKey('rma')).toBe(true);
    expect(isSafeEntityKey('constructor')).toBe(false);
    expect(isSafeEntityKey('__proto__')).toBe(false);
    expect(isSafeEntityKey('prototype')).toBe(false);
    expect(isSafeEntityKey('')).toBe(false);
    expect(isSafeEntityKey('   ')).toBe(false);
    expect(isSafeEntityKey({ toString: 'bad' })).toBe(false);
    expect(isSafeEntityKey(null)).toBe(false);
    expect(isSafeEntityKey([])).toBe(false);
    expect(isSafeEntityKey(NaN)).toBe(false);
    expect(isSafeEntityKey(Infinity)).toBe(false);

    // isEnumValue
    for (const set of [
      CAUSAL_CHAIN_ID_SET,
      BODY_PART_SET,
      TACTICAL_CLUE_TONE_SET,
      TACTICAL_INSTRUCTION_SET,
      OPP_TACTICAL_PROFILE_SET,
    ]) {
      for (const bad of ['toString', 'constructor', '__proto__', 'prototype', { toString: 'bad' }, null, [], NaN, Infinity]) {
        expect(isEnumValue(bad, set)).toBe(false);
      }
    }
    expect(isEnumValue('high_press', TACTICAL_INSTRUCTION_SET)).toBe(true);
    expect(isEnumValue('gegenpress', OPP_TACTICAL_PROFILE_SET)).toBe(true);
    expect(isEnumValue('ankle', BODY_PART_SET)).toBe(true);

    // isValidCausalMeta
    const validMeta = {
      echoId: 'echo_1',
      chainId: 'causal_academy_letter',
      builtWeek: 10,
      builtSeason: 2026,
      bodyPart: 'ankle',
    };
    expect(isValidCausalMeta(validMeta)).toBe(true);
    const nullProtoMeta = Object.assign(Object.create(null), validMeta);
    expect(isValidCausalMeta(nullProtoMeta)).toBe(true);
    expect(isValidCausalMeta(null)).toBe(false);
    expect(isValidCausalMeta([])).toBe(false);
    expect(isValidCausalMeta('toString')).toBe(false);
    expect(isValidCausalMeta({ toString: 'bad' })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, chainId: 'constructor' })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, chainId: '__proto__' })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, bodyPart: 'prototype' })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, builtWeek: NaN })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, builtSeason: Infinity })).toBe(false);
    expect(isValidCausalMeta({ ...validMeta, echoId: '' })).toBe(false);
  });

  it('importSaveFromJson rejects player.clubId proto keys and own "__proto__" club key in raw JSON', () => {
    const base = makeBaseScenario('PROTO-IMPORT');

    for (const badClubId of ['toString', 'constructor', '__proto__', 'prototype']) {
      const exp = makeExported(base);
      (exp.state.player as Record<string, unknown>).clubId = badClubId;
      (exp.state.player as Record<string, unknown>).isFreeAgent = false;
      expect(() => importSaveFromJson(JSON.stringify(exp))).toThrow();
    }

    // Raw JSON with an OWN "__proto__" property in world.clubs (JSON.parse creates an own data property)
    const baseJson = exportSaveToJson(base);
    const needle = '"clubs":{';
    const idx = baseJson.indexOf(needle);
    expect(idx).toBeGreaterThan(-1);
    const injectedClubsJson =
      baseJson.slice(0, idx + needle.length) +
      '"__proto__":{"id":"__proto__","name":"PoisonClub","leagueId":"eng1"},' +
      baseJson.slice(idx + needle.length);

    const parsedCheck = JSON.parse(injectedClubsJson) as {
      state: { world: { clubs: Record<string, unknown> }; player: { clubId: string; isFreeAgent: boolean } };
    };
    expect(Object.prototype.hasOwnProperty.call(parsedCheck.state.world.clubs, '__proto__')).toBe(true);
    expect(safeGet(parsedCheck.state.world.clubs, '__proto__')).toBeUndefined();

    const poisonedClubIdJson = injectedClubsJson.replace(
      `"clubId":"${base.player.clubId}"`,
      '"clubId":"__proto__"',
    );
    expect(() => importSaveFromJson(poisonedClubIdJson)).toThrow();
  });

  it('canonicalizeTraitId never returns a Function for prototype keys', () => {
    for (const key of ['toString', 'constructor', '__proto__', 'prototype', 'valueOf']) {
      const result = canonicalizeTraitId(key);
      expect(typeof result).toBe('string');
      expect(result).toBe(key);
    }
  });

  it('exportCareerShareReport never leaks Function or proto names when formerClubIds contain proto keys', () => {
    const state = makeBaseScenario('SHARE-PROTO');
    state.player.formerClubIds = [
      state.player.clubId,
      'toString',
      'constructor',
      '__proto__',
      'prototype',
    ];
    const report = JSON.parse(exportCareerShareReport(state)) as {
      careerTotals: { clubsPlayed: string[] };
    };
    const serialized = JSON.stringify(report.careerTotals.clubsPlayed);
    expect(serialized).not.toContain('Function');
    expect(serialized).not.toContain('toString');
    expect(serialized).not.toContain('constructor');
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('prototype');
    expect(report.careerTotals.clubsPlayed).toContain(state.world.clubs[state.player.clubId].name);
  });

  it('positive test: ordinary display strings containing "toString" or "constructor" are accepted', async () => {
    const state = makeBaseScenario('DISPLAY-TEXT-OK');
    state.causalEchoes = [
      {
        ...makeValidEcho('echo_display_ok', 'toString 回响与 constructor 记忆'),
        originSummary: '关于 toString() 的战术笔记',
        echoSummary: '主帅在 constructor 会议上提起旧事。',
      },
    ];
    const imported = importSaveFromJson(exportSaveToJson(state));
    expect(imported.causalEchoes?.[0].title).toBe('toString 回响与 constructor 记忆');

    await saveGameSlot(imported);
    const loaded = await loadGameSlot(imported.saveId);
    expect(loaded?.causalEchoes?.[0].title).toBe('toString 回响与 constructor 记忆');
  });
});

// ============================================================================
// #90 Unified Schema Contract, Nullable/Optional Precision & Idempotency
// ============================================================================

type ScenarioKind = 'normal' | 'club_live' | 'intl_live' | 'causal_event';

interface MatrixCase {
  scenario: ScenarioKind;
  /** Mutate a JSON-parsed export payload to trigger Layer 1 import rejection. */
  makeImportBadPayloads: (base: GameState) => Array<{
    label: string;
    via: 'json' | 'direct_validator';
    payload: unknown;
  }>;
  /** Corrupt a cloned GameState for Layer 2 saveGameSlot -> loadGameSlot (supports NaN/Infinity!). */
  corruptForLoad: (state: GameState) => void;
  /** Verify exact Layer 2 sanitization AND preserved valid array siblings. */
  assertLoadSanitized: (loaded: GameState, original: GameState) => void;
}

function makeMutatedExport(
  base: GameState,
  mutate: (state: Record<string, unknown>) => void,
): { format: string; schemaVersion: number; exportedAt: number; state: Record<string, unknown> } {
  const exp = makeExported(base);
  mutate(exp.state);
  return exp;
}

function makeMutatedDirectState(
  base: GameState,
  mutate: (state: Record<string, unknown>) => void,
): Record<string, unknown> {
  const cloned = deepClone(base) as unknown as Record<string, unknown>;
  mutate(cloned);
  return cloned;
}

const MATRIX_CASES: Record<string, MatrixCase> = {
  causalEchoes: {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'non-array string', via: 'json', payload: makeMutatedExport(base, (s) => { s.causalEchoes = 'bad'; }) },
      { label: 'null container', via: 'json', payload: makeMutatedExport(base, (s) => { s.causalEchoes = null; }) },
      { label: 'mixed valid + null', via: 'json', payload: makeMutatedExport(base, (s) => { s.causalEchoes = [makeValidEcho('echo_keep'), null]; }) },
      { label: 'bad chainId proto key', via: 'json', payload: makeMutatedExport(base, (s) => { s.causalEchoes = [{ ...makeValidEcho('echo_bad'), chainId: 'constructor' }]; }) },
      { label: 'bad bodyPart enum', via: 'json', payload: makeMutatedExport(base, (s) => { s.causalEchoes = [{ ...makeValidEcho('echo_bad'), bodyPart: 'invalid_part' }]; }) },
      { label: 'NaN triggeredSeason', via: 'direct_validator', payload: makeMutatedDirectState(base, (s) => { s.causalEchoes = [{ ...makeValidEcho('echo_nan'), triggeredSeason: NaN }]; }) },
    ],
    corruptForLoad: (state) => {
      state.causalEchoes = [
        makeValidEcho('echo_keep_sibling'),
        null as unknown as CausalEchoRecord,
        { ...makeValidEcho('echo_bad_chain'), chainId: 'toString' as unknown as CausalEchoRecord['chainId'] },
        { ...makeValidEcho('echo_nan_week'), triggeredWeek: NaN },
        { ...makeValidEcho('echo_bad_obj'), title: { bad: true } as unknown as string },
      ];
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.causalEchoes).toHaveLength(1);
      expect(loaded.causalEchoes?.[0].id).toBe('echo_keep_sibling');
    },
  },

  'fixtures[].result.tacticalDebrief': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => {
      const idx = base.fixtures.findIndex((f) => Boolean(f.result));
      expect(idx).toBeGreaterThanOrEqual(0);
      return [
        { label: 'object debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.fixtures as Record<string, unknown>[])[idx].result as Record<string, unknown>).tacticalDebrief = { bad: true }; }) },
        { label: 'null debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.fixtures as Record<string, unknown>[])[idx].result as Record<string, unknown>).tacticalDebrief = null; }) },
        { label: 'number debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.fixtures as Record<string, unknown>[])[idx].result as Record<string, unknown>).tacticalDebrief = 42; }) },
      ];
    },
    corruptForLoad: (state) => {
      const target = state.fixtures.find((f) => Boolean(f.result))!;
      (target.result as unknown as Record<string, unknown>).tacticalDebrief = { bad: true };
    },
    assertLoadSanitized: (loaded) => {
      const target = loaded.fixtures.find((f) => Boolean(f.result))!;
      expect(target.result?.tacticalDebrief).toBeUndefined();
      expect('tacticalDebrief' in (target.result ?? {})).toBe(false);
    },
  },

  'fixtures[].opponentTacticalProfile': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'unknown enum', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as Record<string, unknown>[])[0].opponentTacticalProfile = 'unknown_style'; }) },
      { label: 'proto key', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as Record<string, unknown>[])[0].opponentTacticalProfile = 'constructor'; }) },
      { label: 'null profile', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as Record<string, unknown>[])[0].opponentTacticalProfile = null; }) },
      { label: 'object profile', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as Record<string, unknown>[])[0].opponentTacticalProfile = { toString: 'bad' }; }) },
    ],
    corruptForLoad: (state) => {
      (state.fixtures[0] as unknown as Record<string, unknown>).opponentTacticalProfile = 'constructor';
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.fixtures[0].opponentTacticalProfile).toBeUndefined();
      expect('opponentTacticalProfile' in loaded.fixtures[0]).toBe(false);
    },
  },

  'activeLiveMatch.tacticalDebrief': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'object debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).tacticalDebrief = { bad: true }; }) },
      { label: 'null debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).tacticalDebrief = null; }) },
      { label: 'array debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).tacticalDebrief = ['x']; }) },
    ],
    corruptForLoad: (state) => {
      (state.activeLiveMatch as unknown as Record<string, unknown>).tacticalDebrief = { bad: true };
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.activeLiveMatch).not.toBeNull();
      expect(loaded.activeLiveMatch?.tacticalDebrief).toBeUndefined();
    },
  },

  'activeLiveMatch.finalResult.tacticalDebrief': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'object debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).finalResult as Record<string, unknown>).tacticalDebrief = { bad: true }; }) },
      { label: 'number debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).finalResult as Record<string, unknown>).tacticalDebrief = 123; }) },
      { label: 'null debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).finalResult as Record<string, unknown>).tacticalDebrief = null; }) },
    ],
    corruptForLoad: (state) => {
      (state.activeLiveMatch!.finalResult as unknown as Record<string, unknown>).tacticalDebrief = 999;
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.activeLiveMatch?.finalResult?.tacticalDebrief).toBeUndefined();
    },
  },

  'activeLiveMatch.pendingMoment.contextClues': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'non-array container', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).pendingMoment as Record<string, unknown>).contextClues = 'bad'; }) },
      { label: 'mixed valid + bad tone', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).pendingMoment as Record<string, unknown>).contextClues = [makeValidClue('clue_keep'), { id: 'c2', tag: 'x', text: 'y', tone: 'toString' }]; }) },
      { label: 'null element', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).pendingMoment as Record<string, unknown>).contextClues = [null]; }) },
      { label: 'object tag', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).pendingMoment as Record<string, unknown>).contextClues = [{ id: 'c2', tag: {}, text: 'y', tone: 'emerald' }]; }) },
    ],
    corruptForLoad: (state) => {
      state.activeLiveMatch!.pendingMoment!.contextClues = [
        makeValidClue('clue_keep_sibling'),
        null as unknown as TacticalContextClue,
        { id: 'bad_tone', tag: 't', text: 'x', tone: 'purple' as TacticalContextClue['tone'] },
        { id: 'bad_obj', tag: {} as unknown as string, text: 'x', tone: 'sky' },
      ];
    },
    assertLoadSanitized: (loaded) => {
      const clues = loaded.activeLiveMatch?.pendingMoment?.contextClues ?? [];
      expect(clues).toHaveLength(1);
      expect(clues[0].id).toBe('clue_keep_sibling');
    },
  },

  'activeLiveMatch.activeInstruction': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'invalid enum', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).activeInstruction = 'yolo_rush'; }) },
      { label: 'proto key', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).activeInstruction = '__proto__'; }) },
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).activeInstruction = { toString: 'bad' }; }) },
      { label: 'number value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).activeInstruction = 1; }) },
    ],
    corruptForLoad: (state) => {
      (state.activeLiveMatch as unknown as Record<string, unknown>).activeInstruction = 'toString';
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.activeLiveMatch?.activeInstruction).toBeNull();
    },
  },

  'activeLiveMatch.opponentTacticalProfile': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'invalid enum', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).opponentTacticalProfile = 'park_bus'; }) },
      { label: 'proto key', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).opponentTacticalProfile = 'constructor'; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).opponentTacticalProfile = null; }) },
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.activeLiveMatch as Record<string, unknown>).opponentTacticalProfile = { bad: true }; }) },
    ],
    corruptForLoad: (state) => {
      (state.activeLiveMatch as unknown as Record<string, unknown>).opponentTacticalProfile = { bad: true };
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.activeLiveMatch?.opponentTacticalProfile).toBe('balanced');
    },
  },

  'activeLiveMatch.fixture.opponentTacticalProfile': {
    scenario: 'club_live',
    makeImportBadPayloads: (base) => [
      { label: 'invalid enum', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).opponentTacticalProfile = 'bad_prof'; }) },
      { label: 'proto key', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).opponentTacticalProfile = 'prototype'; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).opponentTacticalProfile = null; }) },
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).opponentTacticalProfile = { toString: 'bad' }; }) },
    ],
    corruptForLoad: (state) => {
      (state.activeLiveMatch!.fixture as unknown as Record<string, unknown>).opponentTacticalProfile = 'constructor';
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.activeLiveMatch?.fixture.opponentTacticalProfile).toBeUndefined();
    },
  },

  'world.internationalTournament.matches[].tacticalDebrief': {
    scenario: 'intl_live',
    makeImportBadPayloads: (base) => [
      { label: 'object debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (((s.world as Record<string, unknown>).internationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = { bad: true }; }) },
      { label: 'null debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (((s.world as Record<string, unknown>).internationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = null; }) },
      { label: 'number debrief', via: 'json', payload: makeMutatedExport(base, (s) => { (((s.world as Record<string, unknown>).internationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = 77; }) },
    ],
    corruptForLoad: (state) => {
      (state.world.internationalTournament!.matches![0] as unknown as Record<string, unknown>).tacticalDebrief = { bad: true };
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.world.internationalTournament?.matches?.[0].tacticalDebrief).toBeUndefined();
    },
  },

  'pendingInternationalTournament.matches[].tacticalDebrief': {
    scenario: 'intl_live',
    makeImportBadPayloads: (base) => [
      { label: 'object debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.pendingInternationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = { bad: true }; }) },
      { label: 'null debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.pendingInternationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = null; }) },
      { label: 'boolean debrief', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.pendingInternationalTournament as Record<string, unknown>).matches as Record<string, unknown>[])[0].tacticalDebrief = false; }) },
    ],
    corruptForLoad: (state) => {
      (state.pendingInternationalTournament!.matches![0] as unknown as Record<string, unknown>).tacticalDebrief = 12345;
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.pendingInternationalTournament?.matches?.[0].tacticalDebrief).toBeUndefined();
    },
  },

  'pendingEvent.causalMeta': {
    scenario: 'causal_event',
    makeImportBadPayloads: (base) => [
      { label: 'null causalMeta', via: 'json', payload: makeMutatedExport(base, (s) => { (s.pendingEvent as Record<string, unknown>).causalMeta = null; }) },
      { label: 'string causalMeta', via: 'json', payload: makeMutatedExport(base, (s) => { (s.pendingEvent as Record<string, unknown>).causalMeta = 'bad'; }) },
      { label: 'bad chainId proto key', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.pendingEvent as Record<string, unknown>).causalMeta as Record<string, unknown>).chainId = 'constructor'; }) },
      { label: 'bad bodyPart enum', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.pendingEvent as Record<string, unknown>).causalMeta as Record<string, unknown>).bodyPart = 'elbow'; }) },
      { label: 'NaN builtWeek', via: 'direct_validator', payload: makeMutatedDirectState(base, (s) => { ((s.pendingEvent as Record<string, unknown>).causalMeta as Record<string, unknown>).builtWeek = NaN; }) },
    ],
    corruptForLoad: (state) => {
      (state.pendingEvent!.causalMeta as unknown as Record<string, unknown>).builtWeek = Infinity;
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.pendingEvent).not.toBeNull();
      expect(loaded.pendingEvent?.causalMeta).toBeUndefined();
    },
  },

  'relationships[].retiredToManagerId': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].retiredToManagerId = { toString: 'bad' }; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].retiredToManagerId = null; }) },
      { label: 'number value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].retiredToManagerId = 101; }) },
    ],
    corruptForLoad: (state) => {
      (state.relationships[0] as unknown as Record<string, unknown>).retiredToManagerId = { bad: true };
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.relationships[0].retiredToManagerId).toBeUndefined();
    },
  },

  'relationships[].formerClubId': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].formerClubId = { toString: 'bad' }; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].formerClubId = null; }) },
      { label: 'array value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].formerClubId = ['rma']; }) },
    ],
    corruptForLoad: (state) => {
      const target = state.relationships.find((r) => r.type === 'mentor') ?? state.relationships[0];
      (target as unknown as Record<string, unknown>).formerClubId = { toString: 'bad' };
    },
    assertLoadSanitized: (loaded) => {
      const target = loaded.relationships.find((r) => r.type === 'mentor') ?? loaded.relationships[0];
      expect(target.formerClubId).toBeUndefined();
    },
  },

  'relationships[].firstMetSeason': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'string value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].firstMetSeason = '2025'; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].firstMetSeason = null; }) },
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { (s.relationships as Record<string, unknown>[])[0].firstMetSeason = { bad: true }; }) },
      { label: 'NaN value', via: 'direct_validator', payload: makeMutatedDirectState(base, (s) => { (s.relationships as Record<string, unknown>[])[0].firstMetSeason = NaN; }) },
      { label: 'Infinity value', via: 'direct_validator', payload: makeMutatedDirectState(base, (s) => { (s.relationships as Record<string, unknown>[])[0].firstMetSeason = Infinity; }) },
    ],
    corruptForLoad: (state) => {
      (state.relationships[0] as unknown as Record<string, unknown>).firstMetSeason = NaN;
      if (state.relationships[1]) {
        (state.relationships[1] as unknown as Record<string, unknown>).firstMetSeason = Infinity;
      }
    },
    assertLoadSanitized: (loaded) => {
      expect(Number.isFinite(loaded.relationships[0].firstMetSeason)).toBe(true);
      if (loaded.relationships[1]) {
        expect(Number.isFinite(loaded.relationships[1].firstMetSeason)).toBe(true);
      }
    },
  },

  'player.careerMemories[].bodyPart': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'invalid enum', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.player as Record<string, unknown>).careerMemories as Record<string, unknown>[])[0].bodyPart = 'wrist'; }) },
      { label: 'proto key', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.player as Record<string, unknown>).careerMemories as Record<string, unknown>[])[0].bodyPart = 'toString'; }) },
      { label: 'null value', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.player as Record<string, unknown>).careerMemories as Record<string, unknown>[])[0].bodyPart = null; }) },
      { label: 'object value', via: 'json', payload: makeMutatedExport(base, (s) => { ((s.player as Record<string, unknown>).careerMemories as Record<string, unknown>[])[0].bodyPart = { bad: true }; }) },
    ],
    corruptForLoad: (state) => {
      (state.player.careerMemories![0] as unknown as Record<string, unknown>).bodyPart = 'constructor';
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.player.careerMemories?.[0].bodyPart).toBeUndefined();
      expect(loaded.player.careerMemories?.[0].id).toBe('mem_valid_1');
    },
  },

  seasonHistory: {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'non-array container', via: 'json', payload: makeMutatedExport(base, (s) => { s.seasonHistory = { bad: true }; }) },
      { label: 'null element', via: 'json', payload: makeMutatedExport(base, (s) => { s.seasonHistory = [null]; }) },
      { label: 'incomplete SeasonStats ({ season: 2025 } missing trophies/avgRating)', via: 'json', payload: makeMutatedExport(base, (s) => { s.seasonHistory = [{ season: 2025 }]; }) },
      { label: 'mixed valid + null', via: 'json', payload: makeMutatedExport(base, (s) => { s.seasonHistory = [(s.seasonHistory as unknown[])[0], null]; }) },
      { label: 'primitive element', via: 'json', payload: makeMutatedExport(base, (s) => { s.seasonHistory = ['not_an_object']; }) },
      { label: 'object with NaN season', via: 'direct_validator', payload: makeMutatedDirectState(base, (s) => { s.seasonHistory = [{ season: NaN }]; }) },
    ],
    corruptForLoad: (state) => {
      const validSibling = deepClone(state.seasonHistory[0]);
      state.seasonHistory = [
        validSibling,
        { season: 2025 } as unknown as GameState['seasonHistory'][number],
        null as unknown as GameState['seasonHistory'][number],
        'corrupt' as unknown as GameState['seasonHistory'][number],
      ];
    },
    assertLoadSanitized: (loaded, original) => {
      expect(loaded.seasonHistory).toHaveLength(1);
      expect(loaded.seasonHistory[0].season).toBe(original.seasonHistory[0].season);
      for (const rel of loaded.relationships) {
        expect(Number.isFinite(rel.firstMetSeason)).toBe(true);
      }
    },
  },

  fixtures: {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'null fixture element', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as unknown[]).unshift(null); }) },
      { label: 'incomplete fixture object', via: 'json', payload: makeMutatedExport(base, (s) => { (s.fixtures as unknown[]).unshift({ id: 'bad_fx' }); }) },
    ],
    corruptForLoad: (state) => {
      state.fixtures.unshift(null as unknown as GameState['fixtures'][number]);
    },
    assertLoadSanitized: (loaded, original) => {
      expect(loaded.fixtures.length).toBe(original.fixtures.length);
      expect(loaded.fixtures.every((f) => f && typeof f.id === 'string')).toBe(true);
    },
  },

  'player.medical': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      { label: 'empty medical object {}', via: 'json', payload: makeMutatedExport(base, (s) => { (s.player as Record<string, unknown>).medical = {}; }) },
      { label: 'missing ankle in bodyPartHistory', via: 'json', payload: makeMutatedExport(base, (s) => { delete (((s.player as Record<string, unknown>).medical as Record<string, unknown>).bodyPartHistory as Record<string, unknown>).ankle; }) },
    ],
    corruptForLoad: (state) => {
      (state.player as unknown as Record<string, unknown>).medical = null;
    },
    assertLoadSanitized: (loaded) => {
      expect(Array.isArray(loaded.player.medical.weeklyLoadHistory)).toBe(true);
      expect(loaded.player.medical.bodyPartHistory.hamstring.chronicRisk).toBe(0);
      expect(loaded.player.medical.bodyPartHistory.knee_acl.count).toBe(0);
    },
  },

  'player.clubId': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      {
        label: 'free agent with object clubId',
        via: 'json',
        payload: makeMutatedExport(base, (s) => {
          const p = s.player as Record<string, unknown>;
          p.isFreeAgent = true;
          p.clubId = { toString: 'bad' };
          delete p.lastClubId;
        }),
      },
      {
        label: 'free agent with proto key clubId',
        via: 'json',
        payload: makeMutatedExport(base, (s) => {
          const p = s.player as Record<string, unknown>;
          p.isFreeAgent = true;
          p.clubId = '__proto__';
        }),
      },
    ],
    corruptForLoad: (state) => {
      state.player.isFreeAgent = true;
      (state.player as unknown as Record<string, unknown>).clubId = { toString: 'bad' };
      delete state.player.lastClubId;
    },
    assertLoadSanitized: (loaded) => {
      expect(loaded.player.isFreeAgent).toBe(true);
      expect(loaded.player.clubId).toBe('');
      expect(loaded.player.lastClubId).toBeUndefined();
    },
  },

  'world.clubs': {
    scenario: 'normal',
    makeImportBadPayloads: (base) => [
      {
        label: 'own __proto__ null entry in world.clubs',
        via: 'direct_validator',
        payload: makeMutatedDirectState(base, (s) => {
          Object.defineProperty((s.world as Record<string, unknown>).clubs, '__proto__', {
            value: null,
            enumerable: true,
            configurable: true,
          });
        }),
      },
      {
        label: 'null club entry alongside valid clubs',
        via: 'json',
        payload: makeMutatedExport(base, (s) => {
          ((s.world as Record<string, unknown>).clubs as Record<string, unknown>).corrupt_club = null;
        }),
      },
    ],
    corruptForLoad: (state) => {
      Object.defineProperty(state.world.clubs, '__proto__', {
        value: null,
        enumerable: true,
        configurable: true,
      });
      (state.world.clubs as Record<string, unknown>).corrupt_club = null;
    },
    assertLoadSanitized: (loaded, original) => {
      expect(Object.prototype.hasOwnProperty.call(loaded.world.clubs, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(loaded.world.clubs, 'corrupt_club')).toBe(false);
      expect(loaded.world.clubs[original.player.clubId]?.id).toBe(original.player.clubId);
    },
  },
};

describe('#90 Unified schema contract, nullable/optional precision, idempotency & zero drift', () => {
  it('enforces bidirectional 100% registry coverage between PERSISTED_FIELD_REGISTRY and MATRIX_CASES', () => {
    const registryPaths = PERSISTED_FIELD_REGISTRY.map((d) => d.path).sort();
    const matrixPaths = Object.keys(MATRIX_CASES).sort();
    expect(matrixPaths).toEqual(registryPaths);
    expect(registryPaths).toHaveLength(21);
  });

  it('positive retention: activeInstruction (null & high_press), opponentTacticalProfile (undefined & gegenpress), club & intl live checkpoints survive import & load', async () => {
    // 1. Club live with null instruction + undefined opponent profile
    const clubNull = makeClubLiveScenario('POS-CLUB-NULL');
    clubNull.activeLiveMatch!.activeInstruction = null;
    delete clubNull.activeLiveMatch!.opponentTacticalProfile;

    const importedNull = importSaveFromJson(exportSaveToJson(clubNull));
    expect(importedNull.activeLiveMatch).not.toBeNull();
    expect(importedNull.activeLiveMatch?.activeInstruction).toBeNull();
    expect(importedNull.activeLiveMatch?.opponentTacticalProfile).toBeUndefined();
    await saveGameSlot(importedNull);
    const loadedNull = await loadGameSlot(importedNull.saveId);
    expect(loadedNull?.activeLiveMatch?.activeInstruction).toBeNull();
    expect(loadedNull?.activeLiveMatch?.opponentTacticalProfile).toBeUndefined();

    // 2. Club live with high_press + gegenpress
    const clubSet = makeClubLiveScenario('POS-CLUB-SET');
    clubSet.activeLiveMatch!.activeInstruction = 'high_press';
    clubSet.activeLiveMatch!.opponentTacticalProfile = 'gegenpress';
    const importedSet = importSaveFromJson(exportSaveToJson(clubSet));
    expect(importedSet.activeLiveMatch?.activeInstruction).toBe('high_press');
    expect(importedSet.activeLiveMatch?.opponentTacticalProfile).toBe('gegenpress');
    await saveGameSlot(importedSet);
    const loadedSet = await loadGameSlot(importedSet.saveId);
    expect(loadedSet?.activeLiveMatch?.activeInstruction).toBe('high_press');
    expect(loadedSet?.activeLiveMatch?.opponentTacticalProfile).toBe('gegenpress');

    // 3. International live match checkpoint survives import & load
    const intl = makeIntlLiveScenario('POS-INTL-LIVE');
    const intlFxId = intl.activeLiveMatch!.fixtureId;
    const importedIntl = importSaveFromJson(exportSaveToJson(intl));
    expect(importedIntl.activeLiveMatch).not.toBeNull();
    expect(importedIntl.activeLiveMatch?.fixtureId).toBe(intlFxId);
    await saveGameSlot(importedIntl);
    const loadedIntl = await loadGameSlot(importedIntl.saveId);
    expect(loadedIntl?.activeLiveMatch?.fixtureId).toBe(intlFxId);
  });

  it('seasonHistory: [null] and [{ season: NaN }] rejected on import and sanitized cleanly on load with finite firstMetSeason', async () => {
    const base = makeBaseScenario('SEASON-HIST-BAD');

    // Import rejection: [null]
    const nullHistExport = makeMutatedExport(base, (s) => {
      s.seasonHistory = [null];
    });
    expect(() => importSaveFromJson(JSON.stringify(nullHistExport))).toThrow();

    // Import rejection: [{ season: NaN }] (direct validator + JSON serialized)
    const nanHistDirect = makeMutatedDirectState(base, (s) => {
      s.seasonHistory = [{ season: NaN }];
    });
    expect(() => validateSavePayloadForImport(nanHistDirect)).toThrow();

    const nanHistJson = JSON.stringify(
      makeMutatedExport(base, (s) => {
        s.seasonHistory = [{ season: NaN }];
      }),
    );
    expect(() => importSaveFromJson(nanHistJson)).toThrow();

    // Load sanitization: neither throws nor yields Infinity in rel.firstMetSeason
    const dirtyNull = deepClone(base);
    dirtyNull.seasonHistory = [null as unknown as GameState['seasonHistory'][number]];
    (dirtyNull.relationships[0] as unknown as Record<string, unknown>).firstMetSeason = undefined;
    await saveGameSlot(dirtyNull);
    const loadedNull = await loadGameSlot(dirtyNull.saveId);
    expect(loadedNull?.seasonHistory).toEqual([]);
    expect(Number.isFinite(loadedNull?.relationships[0].firstMetSeason)).toBe(true);
    expect(loadedNull?.relationships[0].firstMetSeason).not.toBe(Infinity);

    const dirtyNaN = deepClone(base);
    dirtyNaN.saveId = trackSaveId(`${base.saveId}_nan`);
    dirtyNaN.seasonHistory = [{ season: NaN } as unknown as GameState['seasonHistory'][number]];
    (dirtyNaN.relationships[0] as unknown as Record<string, unknown>).firstMetSeason = undefined;
    await saveGameSlot(dirtyNaN);
    const loadedNaN = await loadGameSlot(dirtyNaN.saveId);
    expect(Number.isFinite(loadedNaN?.relationships[0].firstMetSeason)).toBe(true);
    expect(loadedNaN?.relationships[0].firstMetSeason).not.toBe(Infinity);
  });

  it('idempotency: N(N(state)) equals N(state) across fresh, v1 legacy, international live, and sanitized-dirty saves', () => {
    const fresh = makeBaseScenario('IDEMP-FRESH');

    const v1Legacy = makeBaseScenario('IDEMP-V1');
    const v1Raw = v1Legacy as unknown as Record<string, unknown>;
    delete v1Raw.schemaVersion;
    delete v1Raw.causalEchoes;
    delete v1Raw.autoStop;
    delete v1Raw.pendingLoanBuyout;
    delete v1Raw.pendingInternationalTournament;
    const v1Player = v1Legacy.player as unknown as Record<string, unknown>;
    delete v1Player.formerClubIds;
    delete v1Player.competitionStats;
    delete v1Player.discipline;
    delete v1Player.paidTrophyBonusIds;
    delete v1Player.careerMemories;
    delete v1Player.medical;
    delete (v1Legacy.relationships[0] as unknown as Record<string, unknown>).firstMetSeason;

    const intlLive = makeIntlLiveScenario('IDEMP-INTL');

    const dirty = makeClubLiveScenario('IDEMP-DIRTY');
    (dirty.activeLiveMatch as unknown as Record<string, unknown>).activeInstruction = 'toString';
    (dirty.activeLiveMatch as unknown as Record<string, unknown>).opponentTacticalProfile = { bad: true };
    dirty.causalEchoes = [makeValidEcho('echo_keep'), null as unknown as CausalEchoRecord];
    dirty.seasonHistory = [
      deepClone(dirty.seasonHistory[0]),
      null as unknown as GameState['seasonHistory'][number],
    ];
    (dirty.fixtures[0] as unknown as Record<string, unknown>).opponentTacticalProfile = 'constructor';
    (dirty.player.careerMemories![0] as unknown as Record<string, unknown>).bodyPart = 'bad_part';

    for (const [label, sample] of [
      ['fresh', fresh],
      ['v1Legacy', v1Legacy],
      ['intlLive', intlLive],
      ['dirty', dirty],
    ] as const) {
      const once = normalizeLoadedGameState(deepClone(sample));
      const twice = normalizeLoadedGameState(deepClone(once));
      expect(twice, `normalizeLoadedGameState not idempotent on ${label}`).toEqual(once);
    }
  });

  it('fixed-seed differential replay: imported save matches untouched deepClone across 4 weeks', () => {
    const base = makeBaseScenario('DIFF-REPLAY-4W');
    // Disable story/key-match stops so 4 consecutive advanceOneWeek calls compare cleanly
    base.autoStop = {
      ...base.autoStop,
      stopOnKeyMatch: false,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: false,
    };

    let cloneState = deepClone(base);
    let importedState = importSaveFromJson(exportSaveToJson(base));

    for (let i = 0; i < 4; i++) {
      const resClone = advanceOneWeek(cloneState);
      const resImported = advanceOneWeek(importedState);
      cloneState = resClone.state;
      importedState = resImported.state;

      expect(importedState.season).toBe(cloneState.season);
      expect(importedState.week).toBe(cloneState.week);
      expect(importedState.prngState).toBe(cloneState.prngState);
      expect(importedState.fixtures).toEqual(cloneState.fixtures);
    }
  });
});

// ============================================================================
// #91 4-Layer Automated Corrupt-Save Matrix (17/17 Registry Paths)
// ============================================================================

describe('#91 4-Layer Automated Corrupt-Save Matrix', () => {
  const scenarios: Record<ScenarioKind, () => GameState> = {
    normal: () => makeBaseScenario('M91-NORMAL'),
    club_live: () => makeClubLiveScenario('M91-CLUB-LIVE'),
    intl_live: () => makeIntlLiveScenario('M91-INTL-LIVE'),
    causal_event: () => makePendingCausalScenario('M91-CAUSAL-EVENT'),
  };

  for (const descriptor of PERSISTED_FIELD_REGISTRY) {
    const spec = MATRIX_CASES[descriptor.path];
    if (!spec) continue;

    it(`[${descriptor.path}] passes Layers 1 (Import), 2 (Load), 3 (Engine), and 4 (SSR)`, async () => {
      const base = scenarios[spec.scenario]();

      // Layer 1: Strict Import Rejection
      const badPayloads = spec.makeImportBadPayloads(base);
      expect(badPayloads.length).toBeGreaterThanOrEqual(2);
      for (const bad of badPayloads) {
        if (bad.via === 'json') {
          expect(
            () => importSaveFromJson(JSON.stringify(bad.payload)),
            `Layer 1 import should reject ${descriptor.path} (${bad.label})`,
          ).toThrow();
        } else {
          expect(
            () => validateSavePayloadForImport(bad.payload as Record<string, unknown>),
            `Layer 1 direct validator should reject ${descriptor.path} (${bad.label})`,
          ).toThrow();
        }
      }

      // Layer 2: Storage Load Sanitization (including NaN/Infinity via structuredClone)
      const dirty = deepClone(base);
      dirty.saveId = trackSaveId(`matrix_${descriptor.path.replace(/[^a-z0-9]/gi, '_')}_${Math.random().toString(36).slice(2, 6)}`);
      spec.corruptForLoad(dirty);
      await saveGameSlot(dirty);
      const loaded = await loadGameSlot(dirty.saveId);
      expect(loaded).not.toBeNull();
      spec.assertLoadSanitized(loaded!, base);

      // Layer 4: Real React SSR on sanitized loaded state (before Layer 3 mutates live/pending state)
      renderAllFourViews(loaded!);

      // Layer 3: Real Engine Execution with concrete state-transition assertions (zero early returns!)
      if (spec.scenario === 'normal') {
        const beforeWeek = loaded!.week;
        const beforeSeason = loaded!.season;
        const res = advanceOneWeek(loaded!);
        const advanced = res.state.season > beforeSeason || res.state.week > beforeWeek;
        const stoppedOnRealItem =
          res.stopReason !== null &&
          (Boolean(res.state.activeLiveMatch) ||
            Boolean(res.state.pendingEvent) ||
            Boolean(res.state.pendingLoanBuyout) ||
            Boolean(res.state.pendingSeasonSummary) ||
            res.state.pendingOffers.length > 0);
        expect(advanced || stoppedOnRealItem).toBe(true);
      } else if (spec.scenario === 'club_live' || spec.scenario === 'intl_live') {
        expect(loaded!.activeLiveMatch).not.toBeNull();
        const { state: skipped, messages } = skipRestOfLiveMatch(loaded!);
        expect(skipped.activeLiveMatch?.finished).toBe(true);
        expect(skipped.activeLiveMatch?.tacticalDebrief?.trim().length ?? 0).toBeGreaterThan(0);
        expect(messages.length).toBeGreaterThan(0);
      } else if (spec.scenario === 'causal_event') {
        expect(loaded!.pendingEvent).not.toBeNull();
        const choiceId = loaded!.pendingEvent!.choices[0].id;
        const working = deepClone(loaded!);
        const resolution = resolveStoryEventChoice(working, choiceId, new SeededRNG('M91-RESOLVE'));
        expect(resolution).not.toBeNull();
        expect(working.pendingEvent).toBeNull();
      }
    });
  }
});

// ============================================================================
// #92 Wave 9B-lite Mid-Career Showcase Save Live Regression
// ============================================================================

describe('#92 Wave 9B-lite Mid-Career Showcase Save regression', () => {
  const savePath = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');

  it('loads compact single-line showcase save, preserves rich history/echoes/mentor/key match, copies safely, advances cleanly, and round-trips', async () => {
    const raw = readFileSync(savePath, 'utf8');
    expect(raw.length).toBeGreaterThan(1000);
    // Compact single-line JSON without NaN/undefined/Infinity literals
    expect(raw).not.toContain('\n');
    expect(raw).not.toContain('\r');
    expect(raw).not.toContain(':NaN');
    expect(raw).not.toContain(':undefined');
    expect(raw).not.toContain(':Infinity');

    const imported = importSaveFromJson(raw);
    trackSaveId(imported.saveId);
    expect(imported.seasonHistory.length).toBeGreaterThanOrEqual(2);
    expect((imported.causalEchoes?.length ?? 0)).toBeGreaterThanOrEqual(1);

    // Verify a real promoted mentor exists in world.managers
    const promotedMentors = imported.relationships.filter(
      (r) =>
        typeof r.retiredToManagerId === 'string' &&
        Boolean(safeGet(imported.world.managers, r.retiredToManagerId)),
    );
    expect(promotedMentors.length).toBeGreaterThanOrEqual(1);

    // Verify an upcoming unplayed key match exists
    const upcomingUnplayed = imported.fixtures.find((f) => !f.played && f.week >= imported.week);
    expect(upcomingUnplayed).toBeDefined();

    // Verify asCopy produces distinct saveId and never overwrites original slot
    const originalReceipt = await saveGameSlot(imported);
    expect(originalReceipt.kind).not.toBe('failed');

    const copy = importSaveFromJson(raw, { asCopy: true });
    trackSaveId(copy.saveId);
    expect(copy.saveId).not.toBe(imported.saveId);
    copy.week = imported.week + 1;
    const copyReceipt = await saveGameSlot(copy);
    expect(copyReceipt.kind).not.toBe('failed');

    const reloadedOriginal = await loadGameSlot(imported.saveId);
    const reloadedCopy = await loadGameSlot(copy.saveId);
    expect(reloadedOriginal?.week).toBe(imported.week);
    expect(reloadedCopy?.week).toBe(imported.week + 1);

    // Verify advanceOneWeek executes cleanly (stops on key match or advances week)
    const weekBefore = imported.week;
    const adv = advanceOneWeek(imported);
    expect(adv.stopReason === 'key_match' || adv.state.week > weekBefore).toBe(true);

    // Verify re-export & re-import round-trip succeeds cleanly
    const reExported = exportSaveToJson(adv.state);
    const reImported = importSaveFromJson(reExported);
    expect(reImported.saveId).toBe(adv.state.saveId);
    expect(reImported.week).toBe(adv.state.week);
    expect(reImported.prngState).toBe(adv.state.prngState);
  });
});

// ============================================================================
// Wave 9D-0 Codex L4 Closure Regressions (P1-01..P1-05 & P2-03)
// ============================================================================

describe('Wave 9D-0 Codex L4 Closure Regressions (P1-01..P1-05 & P2-03)', () => {
  it('P1-01: incomplete seasonHistory ({ season: 2025 }) rejected on import, filtered on load, renders CareerArchiveTab cleanly', async () => {
    const base = makeBaseScenario('P1-01-HIST');
    const badExport = makeMutatedExport(base, (s) => {
      s.seasonHistory = [{ season: 2025 }];
    });
    expect(() => importSaveFromJson(JSON.stringify(badExport))).toThrow();

    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('p1_01_dirty');
    dirty.seasonHistory = [{ season: 2025 } as unknown as GameState['seasonHistory'][number]];
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.seasonHistory).toEqual([]);
    renderAllFourViews(loaded!);
  });

  it('P1-02: null fixture rejected on import, stripped on load, ScheduleMatchTab SSR & advanceOneWeek succeed', async () => {
    const base = makeBaseScenario('P1-02-FX');
    const badExport = makeMutatedExport(base, (s) => {
      (s.fixtures as unknown[]).unshift(null);
    });
    expect(() => importSaveFromJson(JSON.stringify(badExport))).toThrow();

    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('p1_02_dirty');
    dirty.fixtures.unshift(null as unknown as GameState['fixtures'][number]);
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.fixtures.length).toBe(base.fixtures.length);
    renderAllFourViews(loaded!);
    const { state: next } = advanceOneWeek(loaded!);
    expect(next.week).toBeGreaterThanOrEqual(loaded!.week);
  });

  it('P1-03 (A & B): missing medical on load & empty {} medical on import never crash training engine', async () => {
    const base = makeBaseScenario('P1-03-MED');

    // Variant B: empty medical object {} rejected on import
    const badEmptyMed = makeMutatedExport(base, (s) => {
      (s.player as Record<string, unknown>).medical = {};
    });
    expect(() => importSaveFromJson(JSON.stringify(badEmptyMed))).toThrow();

    // Variant A: null medical persisted in storage -> recovered with all 10 bodyPartHistory keys & weeklyLoadHistory
    const dirtyNull = deepClone(base);
    dirtyNull.saveId = trackSaveId('p1_03_null');
    (dirtyNull.player as unknown as Record<string, unknown>).medical = null;
    await saveGameSlot(dirtyNull);
    const loadedNull = await loadGameSlot(dirtyNull.saveId);
    expect(loadedNull?.player.medical.bodyPartHistory.hamstring.chronicRisk).toBe(0);
    expect(loadedNull?.player.medical.weeklyLoadHistory.length).toBeGreaterThan(0);
    expect(() => advanceOneWeek(loadedNull!)).not.toThrow();

    // Variant B on storage load: empty {} medical persisted in storage -> recovered cleanly
    const dirtyEmpty = deepClone(base);
    dirtyEmpty.saveId = trackSaveId('p1_03_empty');
    (dirtyEmpty.player as unknown as Record<string, unknown>).medical = {};
    await saveGameSlot(dirtyEmpty);
    const loadedEmpty = await loadGameSlot(dirtyEmpty.saveId);
    expect(loadedEmpty?.player.medical.bodyPartHistory.ankle.chronicRisk).toBe(0);
    expect(() => advanceOneWeek(loadedEmpty!)).not.toThrow();
  });

  it('P1-04: free-agent exemption validates clubId/lastClubId safely while preserving legacy empty free-agent clubId', async () => {
    const base = makeBaseScenario('P1-04-FA');

    // Legitimate legacy free agent (isFreeAgent: true, clubId: '') STILL passes!
    const validFa = deepClone(base);
    validFa.player.isFreeAgent = true;
    validFa.player.clubId = '';
    expect(() => importSaveFromJson(exportSaveToJson(validFa))).not.toThrow();

    // Malicious object clubId under isFreeAgent: true MUST be rejected on import
    const badFaExport = makeMutatedExport(base, (s) => {
      const p = s.player as Record<string, unknown>;
      p.isFreeAgent = true;
      p.clubId = { toString: 'bad' };
      delete p.lastClubId;
    });
    expect(() => importSaveFromJson(JSON.stringify(badFaExport))).toThrow();

    // Persisted bad free-agent clubId sanitized on load -> advanceOneWeek never throws
    const dirtyFa = deepClone(base);
    dirtyFa.saveId = trackSaveId('p1_04_dirty');
    dirtyFa.player.isFreeAgent = true;
    (dirtyFa.player as unknown as Record<string, unknown>).clubId = { toString: 'bad' };
    delete dirtyFa.player.lastClubId;
    await saveGameSlot(dirtyFa);
    const loadedFa = await loadGameSlot(dirtyFa.saveId);
    expect(loadedFa?.player.clubId).toBe('');
    expect(() => advanceOneWeek(loadedFa!)).not.toThrow();
  });

  it('P1-05: own __proto__ null entry in world.clubs alongside valid player.clubId is rejected on import & stripped on load', async () => {
    const base = makeBaseScenario('P1-05-PROTO');
    const rawWithOwnProto = exportSaveToJson(base).replace(
      '"clubs":{',
      '"clubs":{"__proto__":null,',
    );
    expect(() => importSaveFromJson(rawWithOwnProto)).toThrow();

    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('p1_05_dirty');
    Object.defineProperty(dirty.world.clubs, '__proto__', {
      value: null,
      enumerable: true,
      configurable: true,
    });
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(Object.prototype.hasOwnProperty.call(loaded!.world.clubs, '__proto__')).toBe(false);
    expect(() => advanceOneWeek(loaded!)).not.toThrow();
  });

  it('P2-03: direct loadGameSlot uniformly repairs vanished/played/legacy live checkpoints and preserves international checkpoints', async () => {
    // 1. Vanished fixture on direct loadGameSlot -> cleared cleanly
    const vanished = makeClubLiveScenario('P2-03-VAN');
    vanished.saveId = trackSaveId('p2_03_vanished');
    vanished.activeLiveMatch!.fixtureId = 'fx_nonexistent_999';
    await saveGameSlot(vanished);
    const loadedVanished = await loadGameSlot(vanished.saveId);
    expect(loadedVanished?.activeLiveMatch).toBeNull();

    // 2. Played fixture on direct loadGameSlot -> cleared cleanly (no double settlement)
    const played = makeClubLiveScenario('P2-03-PLAYED');
    played.saveId = trackSaveId('p2_03_played');
    const targetFx = played.fixtures.find((f) => f.id === played.activeLiveMatch!.fixtureId)!;
    targetFx.played = true;
    await saveGameSlot(played);
    const loadedPlayed = await loadGameSlot(played.saveId);
    expect(loadedPlayed?.activeLiveMatch).toBeNull();

    // 3. Missing legacy fixtureId restored from live.fixture.id on direct loadGameSlot
    const legacy = makeClubLiveScenario('P2-03-LEG');
    legacy.saveId = trackSaveId('p2_03_legacy');
    const expectedId = legacy.activeLiveMatch!.fixtureId;
    legacy.activeLiveMatch!.fixtureId = '';
    await saveGameSlot(legacy);
    const loadedLegacy = await loadGameSlot(legacy.saveId);
    expect(loadedLegacy?.activeLiveMatch?.fixtureId).toBe(expectedId);

    // 4. Valid international live checkpoint preserved on direct loadGameSlot
    const intl = makeIntlLiveScenario('P2-03-INTL');
    intl.saveId = trackSaveId('p2_03_intl');
    const intlId = intl.activeLiveMatch!.fixtureId;
    await saveGameSlot(intl);
    const loadedIntl = await loadGameSlot(intl.saveId);
    expect(loadedIntl?.activeLiveMatch?.fixtureId).toBe(intlId);
  });

  // ============================================================================
  // Wave 9D-0 Round 2 Codex L4 Closure Regressions (R2-P1-01..R2-P1-04 & R2-P2-01)
  // ============================================================================

  it('R2-P1-01: malformed fixture result ({} / missing playerStats / non-numeric rating) rejected on import, cleaned on load, renders ScheduleMatchTab cleanly', async () => {
    const base = makeBaseScenario('R2-P1-01-RES');
    const playedFx = base.fixtures.find((f) => f.played && f.result)!;
    const fxIdx = base.fixtures.indexOf(playedFx);

    // 1. Empty {} result rejected on import
    const badEmptyExport = makeMutatedExport(base, (s) => {
      ((s.fixtures as Record<string, unknown>[])[fxIdx]).result = {};
    });
    expect(() => importSaveFromJson(JSON.stringify(badEmptyExport))).toThrow();

    // 2. Non-numeric rating in playerStats rejected on import
    const badRatingExport = makeMutatedExport(base, (s) => {
      const fxObj = (s.fixtures as Record<string, unknown>[])[fxIdx];
      ((fxObj.result as Record<string, unknown>).playerStats as Record<string, unknown>).rating = 'seven';
    });
    expect(() => importSaveFromJson(JSON.stringify(badRatingExport))).toThrow();

    // 3. Persisted empty {} result stripped on load while keeping played=true -> ScheduleMatchTab renders without crashing
    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('r2_p1_01_dirty');
    (dirty.fixtures[fxIdx] as unknown as Record<string, unknown>).result = {};
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.fixtures[fxIdx].played).toBe(true);
    expect(loaded?.fixtures[fxIdx].result).toBeUndefined();
    renderAllFourViews(loaded!);
  });

  it('R2-P1-02: invalid activeInjury ({} / bad severity / NaN weeksRemaining) rejected on import, cleared on load, TrainingMedicalTab SSR & advanceOneWeek succeed', async () => {
    const base = makeBaseScenario('R2-P1-02-INJ');

    // 1. Empty {} activeInjury rejected on import
    const badInjExport = makeMutatedExport(base, (s) => {
      ((s.player as Record<string, unknown>).medical as Record<string, unknown>).activeInjury = {};
    });
    expect(() => importSaveFromJson(JSON.stringify(badInjExport))).toThrow();

    // 2. Persisted {} activeInjury cleared to null on load -> TrainingMedicalTab SSR & advanceOneWeek succeed with finite state
    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('r2_p1_02_dirty');
    (dirty.player.medical as unknown as Record<string, unknown>).activeInjury = {};
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.player.medical.activeInjury).toBeNull();

    useGameStore.setState({ game: loaded! });
    const medHtml = renderToStaticMarkup(React.createElement(TrainingMedicalTab));
    expect(medHtml.length).toBeGreaterThan(200);
    expect(medHtml).not.toContain('尚未载入职业生涯存档');
    expect(medHtml).not.toContain('[object Object]');

    const { state: next } = advanceOneWeek(loaded!);
    expect(next.player.medical.activeInjury).toBeNull();
  });

  it('R2-P1-03: world.leagues / world.clubs / world.managers entries with valid id but missing rules/structure rejected on import & repaired on load (ScheduleMatchTab + WorldFootballTab SSR pass)', async () => {
    const base = makeBaseScenario('R2-P1-03-DICT');
    const club = base.world.clubs[base.player.clubId];
    const leagueId = club.leagueId;

    // 1. League with valid id but missing rules rejected on import
    const badLeagueExport = makeMutatedExport(base, (s) => {
      ((s.world as Record<string, unknown>).leagues as Record<string, unknown>)[leagueId] = {
        id: leagueId,
        name: '残缺联赛',
      };
    });
    expect(() => importSaveFromJson(JSON.stringify(badLeagueExport))).toThrow();

    // 2. Club with valid id but missing attack/rivals rejected on import
    const badClubExport = makeMutatedExport(base, (s) => {
      ((s.world as Record<string, unknown>).clubs as Record<string, unknown>)[club.id] = {
        id: club.id,
      };
    });
    expect(() => importSaveFromJson(JSON.stringify(badClubExport))).toThrow();

    // 3. Persisted damaged league (missing rules) repaired on load -> ScheduleMatchTab & WorldFootballTab SSR succeed!
    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('r2_p1_03_dirty');
    (dirty.world.leagues as unknown as Record<string, unknown>)[leagueId] = {
      id: leagueId,
      name: '残缺联赛',
    };
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.world.leagues[leagueId]?.rules.medalMinAppearances).toBeGreaterThan(0);
    expect(Number.isFinite(loaded?.world.leagues[leagueId]?.rules.ballonDorLeagueWeight)).toBe(true);

    renderAllFourViews(loaded!);
    useGameStore.setState({ game: loaded! });
    const worldHtml = renderToStaticMarkup(React.createElement(WorldFootballTab));
    expect(worldHtml.length).toBeGreaterThan(200);
    expect(worldHtml).not.toContain('尚未载入职业生涯存档');
    expect(worldHtml).not.toContain('[object Object]');
  });

  it('R2-P1-04: international live checkpoint without embedded fixture is rejected on import & reconstructed on storage load (ScheduleMatchTab SSR passes)', async () => {
    const intl = makeIntlLiveScenario('R2-P1-04-INTL');
    const expectedFixtureId = intl.activeLiveMatch!.fixtureId;

    // 1. Deleting activeLiveMatch.fixture MUST be rejected on external JSON import
    const badImport = makeMutatedExport(intl, (s) => {
      delete (s.activeLiveMatch as Record<string, unknown>).fixture;
    });
    expect(() => importSaveFromJson(JSON.stringify(badImport))).toThrow();

    // 2. Persisted international live checkpoint missing embedded fixture is reconstructed from pendingInternationalTournament on load!
    const dirty = deepClone(intl);
    dirty.saveId = trackSaveId('r2_p1_04_dirty');
    delete (dirty.activeLiveMatch as unknown as Record<string, unknown>).fixture;
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.activeLiveMatch).not.toBeNull();
    expect(loaded?.activeLiveMatch?.fixture.id).toBe(expectedFixtureId);
    expect(loaded?.activeLiveMatch?.fixture.homeClubId).toBeTruthy();
    renderAllFourViews(loaded!);
  });

  it('R2-P2-01: legacy formerClubIds reconstruction never reintroduces forbidden __proto__ IDs from seasonHistory', async () => {
    const base = makeBaseScenario('R2-P2-01-FORMER');
    // Import rejects __proto__ in seasonHistory.clubId
    const badImport = makeMutatedExport(base, (s) => {
      delete (s.player as Record<string, unknown>).formerClubIds;
      ((s.seasonHistory as Record<string, unknown>[])[0]).clubId = '__proto__';
    });
    expect(() => importSaveFromJson(JSON.stringify(badImport))).toThrow();

    // Load sanitization drops invalid seasonHistory entry & never puts __proto__ in player.formerClubIds
    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('r2_p2_01_dirty');
    delete (dirty.player as unknown as Record<string, unknown>).formerClubIds;
    dirty.seasonHistory[0].clubId = '__proto__';
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.player.formerClubIds?.includes('__proto__')).toBe(false);
  });

  // ============================================================================
  // Wave 9D-0 Round 3 Codex L4 Closure Regressions (R3-P1-01 & R3-P1-02)
  // ============================================================================

  it('R3-P1-01: missing/null/malformed activeLiveMatch.playerStats rejected on import & cleared safely on load for BOTH club & international checkpoints', async () => {
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R3-P1-01-CLUB')],
      ['intl', () => makeIntlLiveScenario('R3-P1-01-INTL')],
    ] as const) {
      const intact = makeScenario();

      // Valid control still finishes cleanly
      const validImported = importSaveFromJson(exportSaveToJson(intact));
      expect(validImported.activeLiveMatch).not.toBeNull();
      const { state: validFinished } = skipRestOfLiveMatch(validImported);
      expect(validFinished.activeLiveMatch?.finished).toBe(true);

      // 1. Missing playerStats rejected on import
      const missingExport = makeMutatedExport(intact, (s) => {
        delete (s.activeLiveMatch as Record<string, unknown>).playerStats;
      });
      expect(
        () => importSaveFromJson(JSON.stringify(missingExport)),
        `${kind}: missing playerStats must reject import`,
      ).toThrow();

      // 2. Null playerStats rejected on import
      const nullExport = makeMutatedExport(intact, (s) => {
        (s.activeLiveMatch as Record<string, unknown>).playerStats = null;
      });
      expect(
        () => importSaveFromJson(JSON.stringify(nullExport)),
        `${kind}: null playerStats must reject import`,
      ).toThrow();

      // 3. Malformed playerStats ({}) rejected on import
      const badExport = makeMutatedExport(intact, (s) => {
        (s.activeLiveMatch as Record<string, unknown>).playerStats = {};
      });
      expect(
        () => importSaveFromJson(JSON.stringify(badExport)),
        `${kind}: empty {} playerStats must reject import`,
      ).toThrow();

      // 4. Storage load with missing/null/malformed playerStats clears unrecoverable checkpoint cleanly & renders/advances safely
      for (const variant of ['missing', 'null', 'bad'] as const) {
        const dirty = deepClone(intact);
        dirty.saveId = trackSaveId(`r3_p1_01_${kind}_${variant}`);
        const liveObj = dirty.activeLiveMatch as unknown as Record<string, unknown>;
        if (variant === 'missing') delete liveObj.playerStats;
        else if (variant === 'null') liveObj.playerStats = null;
        else liveObj.playerStats = { minutes: 'bad' };

        await saveGameSlot(dirty);
        const loaded = await loadGameSlot(dirty.saveId);
        expect(loaded?.activeLiveMatch).toBeNull();
        renderAllFourViews(loaded!);
        expect(() => advanceOneWeek(loaded!)).not.toThrow();
      }
    }
  });

  it('R3-P1-02: damaged club name ({ toString: "bad" }) with missing stadiumName never throws in repairClubOnLoad / loadGameSlot + SSR', async () => {
    const base = makeBaseScenario('R3-P1-02-CLUB');
    const clubId = base.player.clubId;

    // Import rejects malformed club name
    const badExport = makeMutatedExport(base, (s) => {
      const c = ((s.world as Record<string, unknown>).clubs as Record<string, unknown>)[
        clubId
      ] as Record<string, unknown>;
      c.name = { toString: 'bad' };
      delete c.stadiumName;
    });
    expect(() => importSaveFromJson(JSON.stringify(badExport))).toThrow();

    // Direct storage load recovers safe name & stadiumName without throwing TypeError
    const dirty = deepClone(base);
    dirty.saveId = trackSaveId('r3_p1_02_dirty');
    const clubObj = dirty.world.clubs[clubId] as unknown as Record<string, unknown>;
    clubObj.name = { toString: 'bad' };
    delete clubObj.stadiumName;

    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.world.clubs[clubId]?.name).toBe(clubId);
    expect(loaded?.world.clubs[clubId]?.stadiumName).toBe(`${clubId}主场`);
    renderAllFourViews(loaded!);
  });

  // ============================================================================
  // Wave 9D-0 Round 4 Codex L4 Closure Regressions (R4-P1-01 & R4-P1-02)
  // ============================================================================

  it('R4-P1-01: malformed activeLiveMatch.events elements (null / bad text / NaN minute / invalid type) rejected on import & discarded safely on load for BOTH club & international checkpoints', async () => {
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R4-P1-01-CLUB')],
      ['intl', () => makeIntlLiveScenario('R4-P1-01-INTL')],
    ] as const) {
      const intact = makeScenario();

      // Valid control preserves event history and finishes cleanly
      const validEventCount = intact.activeLiveMatch!.events.length;
      const validImported = importSaveFromJson(exportSaveToJson(intact));
      expect(validImported.activeLiveMatch?.events.length).toBe(validEventCount);
      const { state: validFinished } = skipRestOfLiveMatch(validImported);
      expect(validFinished.activeLiveMatch?.finished).toBe(true);

      const badEventPayloads: Array<{ label: string; events: unknown[] }> = [
        { label: 'null entry', events: [null] },
        {
          label: 'bad text object',
          events: [{ minute: 1, type: 'kickoff', isKey: false, team: 'neutral', text: { bad: true }, scoreSnapshot: '0-0' }],
        },
        {
          label: 'invalid minute string',
          events: [{ minute: 'ten', type: 'kickoff', isKey: false, team: 'neutral', text: '开球', scoreSnapshot: '0-0' }],
        },
        {
          label: 'invalid event discriminant',
          events: [{ minute: 1, type: 'toString', isKey: false, team: 'neutral', text: '开球', scoreSnapshot: '0-0' }],
        },
        {
          label: 'invalid team discriminant',
          events: [{ minute: 1, type: 'kickoff', isKey: false, team: 'referee', text: '开球', scoreSnapshot: '0-0' }],
        },
      ];

      for (const variant of badEventPayloads) {
        const badImport = makeMutatedExport(intact, (s) => {
          (s.activeLiveMatch as Record<string, unknown>).events = variant.events;
        });
        expect(
          () => importSaveFromJson(JSON.stringify(badImport)),
          `${kind}: ${variant.label} must reject import`,
        ).toThrow();

        const dirty = deepClone(intact);
        dirty.saveId = trackSaveId(`r4_p1_01_${kind}_${variant.label.replace(/\s+/g, '_')}`);
        (dirty.activeLiveMatch as unknown as Record<string, unknown>).events = variant.events;
        await saveGameSlot(dirty);
        const loaded = await loadGameSlot(dirty.saveId);
        expect(loaded?.activeLiveMatch).toBeNull();
        renderAllFourViews(loaded!);
        expect(() => advanceOneWeek(loaded!)).not.toThrow();
      }
    }
  });

  it('R4-P1-02: malformed activeLiveMatch.pendingMoment (missing choices / empty choices / bad choice / missing onSuccess / non-object) rejected on import & discarded safely on load for BOTH club & international checkpoints', async () => {
    const sampleMoment = deepClone(makeClubLiveScenario('R4-P1-02-TPL').activeLiveMatch!.pendingMoment!);
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R4-P1-02-CLUB')],
      [
        'intl',
        () => {
          const s = makeIntlLiveScenario('R4-P1-02-INTL');
          s.activeLiveMatch!.pendingMoment = deepClone(sampleMoment);
          return s;
        },
      ],
    ] as const) {
      const intact = makeScenario();

      // Valid control with populated pendingMoment survives import & completes via skipRestOfLiveMatch
      const validImported = importSaveFromJson(exportSaveToJson(intact));
      expect(validImported.activeLiveMatch?.pendingMoment?.choices.length).toBeGreaterThan(0);
      const { state: validFinished } = skipRestOfLiveMatch(validImported);
      expect(validFinished.activeLiveMatch?.finished).toBe(true);

      const mutations: Array<{ label: string; mutate: (live: Record<string, unknown>) => void }> = [
        {
          label: 'missing choices',
          mutate: (live) => {
            delete (live.pendingMoment as Record<string, unknown>).choices;
          },
        },
        {
          label: 'empty choices',
          mutate: (live) => {
            (live.pendingMoment as Record<string, unknown>).choices = [];
          },
        },
        {
          label: 'null choice element',
          mutate: (live) => {
            (live.pendingMoment as Record<string, unknown>).choices = [null];
          },
        },
        {
          label: 'missing onSuccess outcome',
          mutate: (live) => {
            const choices = (live.pendingMoment as Record<string, unknown>).choices as Record<string, unknown>[];
            delete choices[0].onSuccess;
          },
        },
        {
          label: 'non-object pendingMoment',
          mutate: (live) => {
            live.pendingMoment = 'corrupted';
          },
        },
        {
          label: 'bad title object',
          mutate: (live) => {
            (live.pendingMoment as Record<string, unknown>).title = { toString: 'bad' };
          },
        },
      ];

      for (const variant of mutations) {
        const badImport = makeMutatedExport(intact, (s) => {
          variant.mutate(s.activeLiveMatch as Record<string, unknown>);
        });
        expect(
          () => importSaveFromJson(JSON.stringify(badImport)),
          `${kind}: ${variant.label} must reject import`,
        ).toThrow();

        const dirty = deepClone(intact);
        dirty.saveId = trackSaveId(`r4_p1_02_${kind}_${variant.label.replace(/\s+/g, '_')}`);
        variant.mutate(dirty.activeLiveMatch as unknown as Record<string, unknown>);
        await saveGameSlot(dirty);
        const loaded = await loadGameSlot(dirty.saveId);
        expect(loaded?.activeLiveMatch).toBeNull();
        renderAllFourViews(loaded!);
        expect(() => advanceOneWeek(loaded!)).not.toThrow();
      }
    }
  });

  // ============================================================================
  // Wave 9D-0 Round 5 Codex L4 Closure Regressions (R5-P1-01..R5-P1-03)
  // ============================================================================

  it('R5-P1-01: invalid qualitative oddsLabel & malformed medical dilemma options rejected on import & discarded safely on load (ScheduleMatchTab SSR + finalizeCompletedLiveMatch)', async () => {
    const sampleMoment = deepClone(makeClubLiveScenario('R5-P1-01-TPL').activeLiveMatch!.pendingMoment!);
    const makeValidDilemma = (fixtureId: string) => ({
      fixtureId,
      matchLabel: '关键战役',
      injuryName: '轻度脚踝扭伤',
      bodyPart: 'ankle' as const,
      isRehabWindow: false,
      doctorAdvice: '建议谨慎评估登场风险。',
      options: [
        {
          id: 'rest' as const,
          label: '彻底休战',
          description: '保护身体避免恶化',
          oddsLabel: '十拿九稳' as const,
          riskText: '零额外伤病风险',
        },
      ],
    });

    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R5-P1-01-CLUB')],
      [
        'intl',
        () => {
          const s = makeIntlLiveScenario('R5-P1-01-INTL');
          s.activeLiveMatch!.pendingMoment = deepClone(sampleMoment);
          return s;
        },
      ],
    ] as const) {
      const intact = makeScenario();

      // Valid control completes full lifecycle: import -> storage -> SSR -> skip -> finalizeCompletedLiveMatch
      const validImported = importSaveFromJson(exportSaveToJson(intact));
      validImported.saveId = trackSaveId(`r5_p1_01_valid_${kind}`);
      await saveGameSlot(validImported);
      const validLoaded = await loadGameSlot(validImported.saveId);
      expect(validLoaded?.activeLiveMatch).not.toBeNull();
      renderAllFourViews(validLoaded!);
      const prevFixtureId = validLoaded!.activeLiveMatch!.fixtureId;
      const { state: skipped } = skipRestOfLiveMatch(validLoaded!);
      expect(skipped.activeLiveMatch?.finished).toBe(true);
      const { state: settled } = finalizeCompletedLiveMatch(skipped);
      if (kind === 'club') {
        expect(settled.activeLiveMatch).toBeNull();
      } else {
        // International knockout win advances to the next round's live match (different fixtureId); loss/final ends live match
        expect(
          settled.activeLiveMatch === null || settled.activeLiveMatch.fixtureId !== prevFixtureId,
        ).toBe(true);
      }

      // Malformed oddsLabel, outcome booleans, & medical dilemma variants
      for (const variant of [
        {
          label: 'bad moment oddsLabel',
          mutate: (live: Record<string, unknown>) => {
            const choices = (live.pendingMoment as Record<string, unknown>).choices as Record<string, unknown>[];
            choices[0].oddsLabel = 'invalid_odds';
          },
        },
        {
          label: 'bad moment outcome bool',
          mutate: (live: Record<string, unknown>) => {
            const choices = (live.pendingMoment as Record<string, unknown>).choices as Record<string, unknown>[];
            (choices[0].onSuccess as Record<string, unknown>).goal = 'yes';
          },
        },
        {
          label: 'bad dilemma oddsLabel',
          mutate: (live: Record<string, unknown>) => {
            const d = makeValidDilemma(String(live.fixtureId));
            (d.options[0] as unknown as Record<string, unknown>).oddsLabel = 'invalid_odds';
            live.pendingPreMatchDilemma = d;
          },
        },
        {
          label: 'bad dilemma option id',
          mutate: (live: Record<string, unknown>) => {
            const d = makeValidDilemma(String(live.fixtureId));
            (d.options[0] as unknown as Record<string, unknown>).id = 'yolo';
            live.pendingPreMatchDilemma = d;
          },
        },
        {
          label: 'empty dilemma options',
          mutate: (live: Record<string, unknown>) => {
            const d = makeValidDilemma(String(live.fixtureId));
            d.options = [];
            live.pendingPreMatchDilemma = d;
          },
        },
      ]) {
        const badImport = makeMutatedExport(intact, (s) => {
          variant.mutate(s.activeLiveMatch as Record<string, unknown>);
        });
        expect(
          () => importSaveFromJson(JSON.stringify(badImport)),
          `${kind}: ${variant.label} must reject import`,
        ).toThrow();

        const dirty = deepClone(intact);
        dirty.saveId = trackSaveId(`r5_p1_01_${kind}_${variant.label.replace(/\s+/g, '_')}`);
        variant.mutate(dirty.activeLiveMatch as unknown as Record<string, unknown>);
        await saveGameSlot(dirty);
        const loaded = await loadGameSlot(dirty.saveId);
        expect(loaded?.activeLiveMatch).toBeNull();
        renderAllFourViews(loaded!);
        expect(() => advanceOneWeek(loaded!)).not.toThrow();
      }
    }
  });

  it('R5-P1-02 & R5-P1-03: malformed dismissedAtMinute, penaltyShootout, postMatchMedicalNote & memoryTagsTriggered rejected on import, sanitized on load, and complete SSR + finalizeCompletedLiveMatch', async () => {
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R5-P1-02-CLUB')],
      ['intl', () => makeIntlLiveScenario('R5-P1-02-INTL')],
    ] as const) {
      const intact = makeScenario();

      const cases: Array<{
        label: string;
        mutate: (live: Record<string, unknown>) => void;
        assertLoaded: (live: NonNullable<GameState['activeLiveMatch']>) => void;
      }> = [
        {
          label: 'object dismissedAtMinute',
          mutate: (live) => {
            live.dismissedAtMinute = { bad: true };
          },
          assertLoaded: (live) => {
            expect(live.dismissedAtMinute).toBeNull();
          },
        },
        {
          label: 'object penaltyShootout score',
          mutate: (live) => {
            live.penaltyShootout = { homePen: {}, awayPen: 1 };
          },
          assertLoaded: (live) => {
            expect(live.penaltyShootout).toBeNull();
          },
        },
        {
          label: 'object postMatchMedicalNote',
          mutate: (live) => {
            live.postMatchMedicalNote = { bad: true };
          },
          assertLoaded: (live) => {
            expect(live.postMatchMedicalNote).toBeUndefined();
          },
        },
        {
          label: 'null memoryTagsTriggered entry',
          mutate: (live) => {
            live.memoryTagsTriggered = [
              null,
              { tag: 'final_winner', minute: 88, headline: '保留的合法记忆' },
              { tag: 'invalid_tag', minute: 70, headline: '应被过滤' },
            ];
          },
          assertLoaded: (live) => {
            expect(live.memoryTagsTriggered).toEqual([
              { tag: 'final_winner', minute: 88, headline: '保留的合法记忆' },
            ]);
          },
        },
      ];

      for (const c of cases) {
        const badImport = makeMutatedExport(intact, (s) => {
          c.mutate(s.activeLiveMatch as Record<string, unknown>);
        });
        expect(
          () => importSaveFromJson(JSON.stringify(badImport)),
          `${kind}: ${c.label} must reject import`,
        ).toThrow();

        const dirty = deepClone(intact);
        dirty.saveId = trackSaveId(`r5_p1_02_${kind}_${c.label.replace(/\s+/g, '_')}`);
        c.mutate(dirty.activeLiveMatch as unknown as Record<string, unknown>);
        await saveGameSlot(dirty);
        const loaded = await loadGameSlot(dirty.saveId);
        expect(loaded?.activeLiveMatch).not.toBeNull();
        c.assertLoaded(loaded!.activeLiveMatch!);
        renderAllFourViews(loaded!);
        const prevFixtureId = loaded!.activeLiveMatch!.fixtureId;
        const { state: skipped } = skipRestOfLiveMatch(loaded!);
        expect(skipped.activeLiveMatch?.finished).toBe(true);
        const { state: settled } = finalizeCompletedLiveMatch(skipped);
        if (kind === 'club') {
          expect(settled.activeLiveMatch).toBeNull();
        } else {
          expect(
            settled.activeLiveMatch === null || settled.activeLiveMatch.fixtureId !== prevFixtureId,
          ).toBe(true);
        }
      }
    }
  });

  // ============================================================================
  // Wave 9D-0 Round 6 Codex L4 Closure Regressions (R6-P1-01..R6-P1-03)
  // ============================================================================

  it('R6-P1-01: object-valued fixture.keyMatchReason rejected on import & sanitized on load for BOTH club & international live checkpoints (SSR passes)', async () => {
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R6-P1-01-CLUB')],
      ['intl', () => makeIntlLiveScenario('R6-P1-01-INTL')],
    ] as const) {
      const intact = makeScenario();
      const liveId = intact.activeLiveMatch!.fixtureId;

      const badImport = makeMutatedExport(intact, (s) => {
        if (kind === 'club') {
          const fx = (s.fixtures as Record<string, unknown>[]).find((f) => f.id === liveId)!;
          fx.keyMatchReason = { bad: true };
        } else {
          ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).keyMatchReason = {
            bad: true,
          };
        }
      });
      expect(
        () => importSaveFromJson(JSON.stringify(badImport)),
        `${kind}: object keyMatchReason must reject import`,
      ).toThrow();

      const dirty = deepClone(intact);
      dirty.saveId = trackSaveId(`r6_p1_01_${kind}`);
      if (kind === 'club') {
        const fx = dirty.fixtures.find((f) => f.id === liveId)!;
        (fx as unknown as Record<string, unknown>).keyMatchReason = { bad: true };
      } else {
        (dirty.activeLiveMatch!.fixture as unknown as Record<string, unknown>).keyMatchReason = {
          bad: true,
        };
      }
      await saveGameSlot(dirty);
      const loaded = await loadGameSlot(dirty.saveId);
      expect(loaded?.activeLiveMatch).not.toBeNull();
      expect(loaded?.activeLiveMatch?.fixture.keyMatchReason).toBeUndefined();
      renderAllFourViews(loaded!);
    }
  });

  it('R6-P1-02: malformed finalResult / fixture.result optional fields (penaltyShootout / extraTime / winnerTeamId) rejected on import, sanitized on load preserving debrief, and settle cleanly', async () => {
    for (const [kind, makeScenario] of [
      ['club', () => makeClubLiveScenario('R6-P1-02-CLUB')],
      ['intl', () => makeIntlLiveScenario('R6-P1-02-INTL')],
    ] as const) {
      const intact = makeScenario();
      const cached = buildMatchResultFromLiveState(
        intact.activeLiveMatch!,
        intact.player,
        new SeededRNG(`R6_P1_02_${kind}`),
      );
      cached.tacticalDebrief = '保留的合法复盘摘要。';
      intact.activeLiveMatch!.finalResult = deepClone(cached);
      intact.activeLiveMatch!.finished = true;

      // 1. Cached finalResult with bad penaltyShootout / extraTime / winnerTeamId rejected on import
      for (const [label, mutateRes] of [
        [
          'bad penaltyShootout',
          (r: Record<string, unknown>) => {
            r.penaltyShootout = { homePen: { toString: 1 }, awayPen: 2 };
          },
        ],
        [
          'bad extraTime',
          (r: Record<string, unknown>) => {
            r.extraTime = 'yes';
          },
        ],
        [
          'bad winnerTeamId',
          (r: Record<string, unknown>) => {
            r.winnerTeamId = { bad: true };
          },
        ],
      ] as const) {
        const badImport = makeMutatedExport(intact, (s) => {
          mutateRes((s.activeLiveMatch as Record<string, unknown>).finalResult as Record<string, unknown>);
        });
        expect(
          () => importSaveFromJson(JSON.stringify(badImport)),
          `${kind}: cached finalResult ${label} must reject import`,
        ).toThrow();
      }

      // Also reject malformed penaltyShootout on persisted fixtures[].result
      const playedFx = intact.fixtures.find((f) => f.played && f.result);
      if (playedFx) {
        const playedIdx = intact.fixtures.indexOf(playedFx);
        const badFxImport = makeMutatedExport(intact, (s) => {
          const res = ((s.fixtures as Record<string, unknown>[])[playedIdx]).result as Record<
            string,
            unknown
          >;
          res.penaltyShootout = { homePen: 'bad', awayPen: 2 };
        });
        expect(() => importSaveFromJson(JSON.stringify(badFxImport))).toThrow();
      }

      // 2. Storage load strips malformed penaltyShootout while preserving valid tacticalDebrief, then settles cleanly!
      const dirty = deepClone(intact);
      dirty.saveId = trackSaveId(`r6_p1_02_${kind}`);
      (dirty.activeLiveMatch!.finalResult as unknown as Record<string, unknown>).penaltyShootout = {
        homePen: { toString: 1 },
        awayPen: 2,
      };
      await saveGameSlot(dirty);
      const loaded = await loadGameSlot(dirty.saveId);
      expect(loaded?.activeLiveMatch?.finalResult?.tacticalDebrief).toBe('保留的合法复盘摘要。');
      expect(loaded?.activeLiveMatch?.finalResult?.penaltyShootout).toBeUndefined();
      renderAllFourViews(loaded!);
      const prevId = loaded!.activeLiveMatch!.fixtureId;
      const { state: settled } = finalizeCompletedLiveMatch(loaded!);
      if (kind === 'club') {
        expect(settled.activeLiveMatch).toBeNull();
        expect(settled.fixtures.find((f) => f.id === prevId)?.played).toBe(true);
      } else {
        expect(
          settled.activeLiveMatch === null || settled.activeLiveMatch.fixtureId !== prevId,
        ).toBe(true);
      }
    }
  });

  it('R6-P1-03: international live checkpoint with stale embedded fixture.played=true rejected on import & reconciled on storage load with real tournament progression and cap increment', async () => {
    const intl = makeIntlLiveScenario('R6-P1-03-INTL');
    const qfId = intl.activeLiveMatch!.fixtureId;
    const initialCaps = intl.player.nationalTeamCaps;

    // 1. External import rejects played=true mismatch against unplayed pendingInternationalTournament match
    const badImport = makeMutatedExport(intl, (s) => {
      ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).played = true;
    });
    expect(() => importSaveFromJson(JSON.stringify(badImport))).toThrow();

    // 2. Storage load reconciles embedded fixture.played back to false -> settlement records match & increments caps!
    const dirty = deepClone(intl);
    dirty.saveId = trackSaveId('r6_p1_03_intl_dirty');
    dirty.activeLiveMatch!.fixture.played = true;
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.activeLiveMatch?.fixture.played).toBe(false);
    renderAllFourViews(loaded!);

    const { state: skipped } = skipRestOfLiveMatch(loaded!);
    expect(skipped.activeLiveMatch?.finished).toBe(true);
    const { state: settled } = finalizeCompletedLiveMatch(skipped);

    const settledMatch = (
      settled.pendingInternationalTournament ?? settled.world.internationalTournament
    )?.matches?.find((m) => m.id === qfId);
    expect(settledMatch?.played).toBe(true);
    expect(settled.player.nationalTeamCaps).toBe(initialCaps + 1);
    expect(settled.activeLiveMatch?.fixtureId).not.toBe(qfId);
  });

  // ============================================================================
  // Wave 9D-0 Round 7 Codex L4 Closure Regressions (R7-P1-01..R7-P1-03 & P2)
  // ============================================================================

  it('R7-P1-01: international live checkpoint pointing to unrelated AI-vs-AI knockout match is rejected on import & discarded safely on load', async () => {
    const intl = makeIntlLiveScenario('R7-P1-01-AI');
    const tour = intl.pendingInternationalTournament!;
    const playerMatchId = intl.activeLiveMatch!.fixtureId;
    const aiMatch = tour.matches!.find((m) => m.id !== playerMatchId)!;

    const badImport = makeMutatedExport(intl, (s) => {
      const live = s.activeLiveMatch as Record<string, unknown>;
      live.fixtureId = aiMatch.id;
      const fx = live.fixture as Record<string, unknown>;
      fx.id = aiMatch.id;
      fx.homeClubId = aiMatch.homeCountryCode;
      fx.awayClubId = aiMatch.awayCountryCode;
    });
    expect(() => importSaveFromJson(JSON.stringify(badImport))).toThrow();

    const dirty = deepClone(intl);
    dirty.saveId = trackSaveId('r7_p1_01_ai_dirty');
    dirty.activeLiveMatch!.fixtureId = aiMatch.id;
    dirty.activeLiveMatch!.fixture.id = aiMatch.id;
    dirty.activeLiveMatch!.fixture.homeClubId = aiMatch.homeCountryCode;
    dirty.activeLiveMatch!.fixture.awayClubId = aiMatch.awayCountryCode;
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.activeLiveMatch).toBeNull();
    renderAllFourViews(loaded!);
  });

  it('R7-P1-02: null/malformed entries in pendingInternationalTournament.matches rejected on import, filtered on load, and settlement completes cleanly', async () => {
    const intl = makeIntlLiveScenario('R7-P1-02-NULLMATCH');
    // Ensure player is fit & started from 0' under #42 so cap increment genuinely verifies settlement
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    const qfId = intl.activeLiveMatch!.fixtureId;
    const initialCaps = intl.player.nationalTeamCaps;

    const badImport = makeMutatedExport(intl, (s) => {
      const t = s.pendingInternationalTournament as Record<string, unknown>;
      (t.matches as unknown[]).unshift(null);
    });
    expect(() => importSaveFromJson(JSON.stringify(badImport))).toThrow();

    const dirty = deepClone(intl);
    dirty.saveId = trackSaveId('r7_p1_02_nullmatch_dirty');
    (dirty.pendingInternationalTournament!.matches as unknown[]).unshift(null);
    (dirty.world.internationalTournament!.matches as unknown[]).unshift({ id: 123 });
    await saveGameSlot(dirty);
    const loaded = await loadGameSlot(dirty.saveId);
    expect(loaded?.pendingInternationalTournament?.matches?.every((m) => m && typeof m.id === 'string')).toBe(true);
    expect(loaded?.activeLiveMatch?.fixtureId).toBe(qfId);
    renderAllFourViews(loaded!);

    const { state: skipped } = skipRestOfLiveMatch(loaded!);
    const { state: settled } = finalizeCompletedLiveMatch(skipped);
    expect(settled.player.nationalTeamCaps).toBe(initialCaps + 1);
  });

  it('R7-P1-03 & P2: malformed authoritative tournament country code ({ toString: "bad" }) and object activeLiveMatch.fixtureId rejected on import & safely discarded on load', async () => {
    const intl = makeIntlLiveScenario('R7-P1-03-BADTEAM');
    const qfId = intl.activeLiveMatch!.fixtureId;

    // 1. Malformed opponent country code on authoritative tournament match
    const badTeamImport = makeMutatedExport(intl, (s) => {
      const t = s.pendingInternationalTournament as Record<string, unknown>;
      const m = (t.matches as Record<string, unknown>[]).find((x) => x.id === qfId)!;
      const isHome = ((s.activeLiveMatch as Record<string, unknown>).fixture as Record<string, unknown>).isHome;
      m[isHome ? 'awayCountryCode' : 'homeCountryCode'] = { toString: 'bad' };
    });
    expect(() => importSaveFromJson(JSON.stringify(badTeamImport))).toThrow();

    const dirtyTeam = deepClone(intl);
    dirtyTeam.saveId = trackSaveId('r7_p1_03_badteam_dirty');
    const targetMatch = dirtyTeam.pendingInternationalTournament!.matches!.find((x) => x.id === qfId)!;
    const oppKey = dirtyTeam.activeLiveMatch!.fixture.isHome ? 'awayCountryCode' : 'homeCountryCode';
    (targetMatch as unknown as Record<string, unknown>)[oppKey] = { toString: 'bad' };
    await saveGameSlot(dirtyTeam);
    const loadedTeam = await loadGameSlot(dirtyTeam.saveId);
    // Corrupted authoritative match is filtered out & unrecoverable live checkpoint is discarded cleanly
    expect(loadedTeam?.activeLiveMatch).toBeNull();
    renderAllFourViews(loadedTeam!);

    // 2. P2: Object-valued activeLiveMatch.fixtureId rejected on import AND discarded on load
    const badObjIdImport = makeMutatedExport(intl, (s) => {
      (s.activeLiveMatch as Record<string, unknown>).fixtureId = {};
    });
    expect(() => importSaveFromJson(JSON.stringify(badObjIdImport))).toThrow();

    const dirtyObjId = deepClone(intl);
    dirtyObjId.saveId = trackSaveId('r7_p2_objid_dirty');
    (dirtyObjId.activeLiveMatch as unknown as Record<string, unknown>).fixtureId = {};
    await saveGameSlot(dirtyObjId);
    const loadedObjId = await loadGameSlot(dirtyObjId.saveId);
    expect(loadedObjId?.activeLiveMatch).toBeNull();
    renderAllFourViews(loadedObjId!);
  });

  // ============================================================================
  // Wave 9D-0 Round 8 Codex L4 Closure Regressions (R8-P1-01, R8-P1-02 & R8-P2)
  // ============================================================================

  it('R8-P1-01 & R8-P1-02: malformed parent tournamentId / mismatched currentStage rejected on import, recovered cleanly on load with valid fixture & full semifinal progression', async () => {
    const intl = makeIntlLiveScenario('R8-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    // Give player's country a commanding 3-0 lead at 88' so QF win deterministically advances into SF
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }
    const expectedTournamentId = intl.pendingInternationalTournament!.tournamentId!;
    const initialCaps = intl.player.nationalTeamCaps;

    // 1. R8-P1-01: Object-valued parent tournamentId rejected on import, recovered on load, settles into SF
    const badIdImport = makeMutatedExport(intl, (s) => {
      (s.pendingInternationalTournament as Record<string, unknown>).tournamentId = { toString: 'bad' };
    });
    expect(() => importSaveFromJson(JSON.stringify(badIdImport))).toThrow();

    const dirtyId = deepClone(intl);
    dirtyId.saveId = trackSaveId('r8_p1_01_dirty');
    (dirtyId.pendingInternationalTournament as unknown as Record<string, unknown>).tournamentId = {
      toString: 'bad',
    };
    await saveGameSlot(dirtyId);
    const loadedId = await loadGameSlot(dirtyId.saveId);
    expect(loadedId?.activeLiveMatch).not.toBeNull();
    expect(isValidFixtureRecord(loadedId?.activeLiveMatch?.fixture)).toBe(true);
    expect(loadedId?.pendingInternationalTournament?.tournamentId).toBe(expectedTournamentId);
    renderAllFourViews(loadedId!);
    const { state: settledId } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(loadedId!).state);
    expect(settledId.player.nationalTeamCaps).toBe(initialCaps + 1);
    const tourAfterId =
      settledId.pendingInternationalTournament ?? settledId.world.internationalTournament;
    expect(tourAfterId?.currentStage).toBe('sf');
    expect(tourAfterId?.matches?.filter((m) => m.stage === 'sf').length).toBe(2);
    expect(tourAfterId?.championCountryCode).toBeNull();

    // 2. R8-P1-02: Contradictory parent currentStage='final' on QF checkpoint rejected on import, unambiguously recovered on load to 'qf' & advances to 'sf'
    const badStageImport = makeMutatedExport(intl, (s) => {
      (s.pendingInternationalTournament as Record<string, unknown>).currentStage = 'final';
    });
    expect(() => importSaveFromJson(JSON.stringify(badStageImport))).toThrow();

    const dirtyStage = deepClone(intl);
    dirtyStage.saveId = trackSaveId('r8_p1_02_dirty');
    dirtyStage.pendingInternationalTournament!.currentStage = 'final';
    await saveGameSlot(dirtyStage);
    const loadedStage = await loadGameSlot(dirtyStage.saveId);
    expect(loadedStage?.activeLiveMatch).not.toBeNull();
    expect(loadedStage?.pendingInternationalTournament?.currentStage).toBe('qf');
    renderAllFourViews(loadedStage!);
    const { state: settledStage } = finalizeCompletedLiveMatch(
      skipRestOfLiveMatch(loadedStage!).state,
    );
    expect(settledStage.player.nationalTeamCaps).toBe(initialCaps + 1);
    const tourAfterStage =
      settledStage.pendingInternationalTournament ?? settledStage.world.internationalTournament;
    expect(tourAfterStage?.currentStage).toBe('sf');
    expect(tourAfterStage?.matches?.filter((m) => m.stage === 'sf').length).toBe(2);
    expect(tourAfterStage?.championCountryCode).toBeNull();

    // 3. R8-P2-01 & R8-P2-02: Object activeFixtureId & already-played authoritative match rejected on import
    const badActiveIdImport = makeMutatedExport(intl, (s) => {
      (s.pendingInternationalTournament as Record<string, unknown>).activeFixtureId = {};
    });
    expect(() => importSaveFromJson(JSON.stringify(badActiveIdImport))).toThrow();

    const playedAuthImport = makeMutatedExport(intl, (s) => {
      const m = ((s.pendingInternationalTournament as Record<string, unknown>).matches as Record<
        string,
        unknown
      >[]).find((x) => x.id === intl.activeLiveMatch!.fixtureId)!;
      m.played = true;
    });
    expect(() => importSaveFromJson(JSON.stringify(playedAuthImport))).toThrow();
  });

  // ============================================================================
  // Wave 9D-0 Round 9 Codex L4 Closure Regressions (R9-P1-01..R9-P1-03)
  // ============================================================================

  it('R9-P1-01, R9-P1-02 & R9-P1-03: stale later-stage matches, calledUp=false, and mixed sibling tournament namespaces rejected on import, recovered safely on load, and pass export->reimport round-trip', async () => {
    const intl = makeIntlLiveScenario('R9-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    const qfId = intl.activeLiveMatch!.fixtureId;
    const otherMatch = intl.pendingInternationalTournament!.matches!.find((m) => m.id !== qfId)!;

    // 1. R9-P1-01: Stale later-stage ('sf') match present while parent currentStage='qf' & QF live
    const staleSfImport = makeMutatedExport(intl, (s) => {
      const t = s.pendingInternationalTournament as Record<string, unknown>;
      (t.matches as unknown[]).push({ ...otherMatch, id: 'stale_sf_0', stage: 'sf' });
    });
    expect(() => importSaveFromJson(JSON.stringify(staleSfImport))).toThrow();

    const dirtyLater = deepClone(intl);
    dirtyLater.saveId = trackSaveId('r9_p1_01_later');
    dirtyLater.pendingInternationalTournament!.matches!.push({
      ...otherMatch,
      id: 'stale_sf_0',
      stage: 'sf',
    });
    await saveGameSlot(dirtyLater);
    const loadedLater = await loadGameSlot(dirtyLater.saveId);
    expect(loadedLater?.activeLiveMatch).toBeNull();
    // Normalized state satisfies its own import validator on export -> reimport!
    expect(() => importSaveFromJson(exportSaveToJson(loadedLater!))).not.toThrow();
    renderAllFourViews(loadedLater!);

    // 2. R9-P1-02: calledUp === false with active international live checkpoint
    const uncalledImport = makeMutatedExport(intl, (s) => {
      (s.pendingInternationalTournament as Record<string, unknown>).calledUp = false;
    });
    expect(() => importSaveFromJson(JSON.stringify(uncalledImport))).toThrow();

    const dirtyUncalled = deepClone(intl);
    dirtyUncalled.saveId = trackSaveId('r9_p1_02_uncalled');
    dirtyUncalled.pendingInternationalTournament!.calledUp = false;
    await saveGameSlot(dirtyUncalled);
    const loadedUncalled = await loadGameSlot(dirtyUncalled.saveId);
    expect(loadedUncalled?.activeLiveMatch).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedUncalled!))).not.toThrow();
    renderAllFourViews(loadedUncalled!);

    // 3. R9-P1-03: Mixed sibling tournament namespaces when parent tournamentId is omitted
    const mixedNsImport = makeMutatedExport(intl, (s) => {
      const t = s.pendingInternationalTournament as Record<string, unknown>;
      delete t.tournamentId;
      const other = (t.matches as Record<string, unknown>[]).find((m) => m.id !== qfId)!;
      other.tournamentId = 'different_tournament_ns';
    });
    expect(() => importSaveFromJson(JSON.stringify(mixedNsImport))).toThrow();

    const dirtyMixed = deepClone(intl);
    dirtyMixed.saveId = trackSaveId('r9_p1_03_mixed');
    delete dirtyMixed.pendingInternationalTournament!.tournamentId;
    dirtyMixed.pendingInternationalTournament!.matches!.find((m) => m.id !== qfId)!.tournamentId =
      'different_tournament_ns';
    await saveGameSlot(dirtyMixed);
    const loadedMixed = await loadGameSlot(dirtyMixed.saveId);
    expect(loadedMixed?.activeLiveMatch).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedMixed!))).not.toThrow();
    renderAllFourViews(loadedMixed!);
  });

  // ============================================================================
  // Wave 9D-0 Round 10 Codex L4 Closure Regressions (R10-P1-01 & R10-P1-02)
  // ============================================================================

  it('R10-P1-01 & R10-P1-02: diverged world SF snapshot, stale SF in world/both/no-live-checkpoint, and omitted currentStage with stale SF all preserve bracket integrity & export->reimport round-trip', async () => {
    const intl = makeIntlLiveScenario('R10-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;

    // 1. R10-P1-01a: Independent world snapshot legitimately advanced to SF while pending is live QF
    const diverged = deepClone(intl);
    advanceInternationalTournamentRound(
      diverged.world.internationalTournament!,
      diverged.player.nationality,
      5,
      new SeededRNG('R10_WORLD_SF'),
    );
    expect(diverged.world.internationalTournament?.currentStage).toBe('sf');
    const importedDiverged = importSaveFromJson(exportSaveToJson(diverged));
    expect(importedDiverged.world.internationalTournament?.currentStage).toBe('sf');
    // Re-importing the exported normalized state MUST succeed!
    expect(() => importSaveFromJson(exportSaveToJson(importedDiverged))).not.toThrow();

    const qfId = intl.activeLiveMatch!.fixtureId;
    const otherMatch = intl.pendingInternationalTournament!.matches!.find((m) => m.id !== qfId)!;
    const staleSf = { ...otherMatch, id: 'stale_sf_r10', stage: 'sf' as const };

    // 2. R10-P1-01b: Stale SF in world only, both copies, and pending without live checkpoint
    for (const variant of ['world_only', 'both', 'no_live_pending'] as const) {
      const s = deepClone(intl);
      if (variant === 'world_only') {
        s.world.internationalTournament!.matches!.push(deepClone(staleSf));
      } else if (variant === 'both') {
        s.world.internationalTournament!.matches!.push(deepClone(staleSf));
        s.pendingInternationalTournament!.matches!.push(deepClone(staleSf));
      } else {
        s.activeLiveMatch = null;
        s.pendingInternationalTournament!.matches!.push(deepClone(staleSf));
      }
      // Import rejects contradictory stale SF
      expect(() => importSaveFromJson(exportSaveToJson(s)), variant).toThrow();
      // Storage load strips contradictory SF & survives export -> reimport cleanly!
      s.saveId = trackSaveId(`r10_p1_01_${variant}`);
      await saveGameSlot(s);
      const loaded = await loadGameSlot(s.saveId);
      expect(() => importSaveFromJson(exportSaveToJson(loaded!)), `${variant} roundtrip`).not.toThrow();
      expect(loaded?.world.internationalTournament?.matches?.some((m) => m.id === 'stale_sf_r10')).toBe(false);
      expect(loaded?.pendingInternationalTournament?.matches?.some((m) => m.id === 'stale_sf_r10')).toBe(false);
    }

    // 3. R10-P1-02: Omitted currentStage with injected stale SF rejected on import, cleaned on load, and subsequent QF advancement generates 2 legitimate SF matches!
    const omitted = deepClone(intl);
    delete omitted.pendingInternationalTournament!.currentStage;
    omitted.pendingInternationalTournament!.matches!.push(deepClone(staleSf));
    expect(() => importSaveFromJson(exportSaveToJson(omitted))).toThrow();

    omitted.saveId = trackSaveId('r10_p1_02_omitted_stage');
    await saveGameSlot(omitted);
    const loadedOmitted = await loadGameSlot(omitted.saveId);
    expect(loadedOmitted?.activeLiveMatch).toBeNull();
    expect(loadedOmitted?.pendingInternationalTournament?.matches?.some((m) => m.id === 'stale_sf_r10')).toBe(false);
    expect(() => importSaveFromJson(exportSaveToJson(loadedOmitted!))).not.toThrow();

    // Advance QF via real engine -> generates 2 legitimate SF fixtures (NOT the injected stale fixture!)
    const tourAfter = loadedOmitted!.pendingInternationalTournament!;
    tourAfter.currentStage = 'qf';
    advanceInternationalTournamentRound(
      tourAfter,
      loadedOmitted!.player.nationality,
      5,
      new SeededRNG('R10_ADVANCE_SF'),
    );
    const sfMatches = tourAfter.matches!.filter((m) => m.stage === 'sf');
    expect(sfMatches.length).toBe(2);
    expect(sfMatches.some((m) => m.id === 'stale_sf_r10')).toBe(false);
  });

  // ============================================================================
  // Wave 9D-0 Round 11 Codex L4 Closure Regressions (R11-P1-01 & R11-P1-02)
  // ============================================================================

  it('R11-P1-01 & R11-P1-02: declared stage/completed ahead of unplayed QF and bracket pruning of SF live checkpoint are rejected on import, idempotent on load (N(N(s))===N(s)), and advance to a legitimate champion', async () => {
    const intl = makeIntlLiveScenario('R11-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    // 1. R11-P1-01: Four unplayed QFs without live checkpoint + declared currentStage='sf' or completed=true
    for (const badMode of ['stage_sf', 'completed_true'] as const) {
      const broken = deepClone(intl);
      broken.activeLiveMatch = null;
      if (badMode === 'stage_sf') {
        broken.pendingInternationalTournament!.currentStage = 'sf';
      } else {
        broken.pendingInternationalTournament!.completed = true;
        broken.pendingInternationalTournament!.currentStage = 'completed';
      }
      expect(() => importSaveFromJson(exportSaveToJson(broken)), badMode).toThrow();

      broken.saveId = trackSaveId(`r11_p1_01_${badMode}`);
      await saveGameSlot(broken);
      const loaded = await loadGameSlot(broken.saveId);
      expect(loaded?.pendingInternationalTournament?.currentStage).toBe('qf');
      expect(loaded?.pendingInternationalTournament?.completed).not.toBe(true);
      // Idempotence & round-trip
      expect(normalizeLoadedGameState(deepClone(loaded!))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded!))).not.toThrow();

      // Advance QF -> SF -> Final -> Completed produces a real champion & plays all QFs!
      const tour = deepClone(loaded!.pendingInternationalTournament!);
      const rng = new SeededRNG(`R11_CHAMP_${badMode}`);
      advanceInternationalTournamentRound(tour, loaded!.player.nationality, 5, rng);
      advanceInternationalTournamentRound(tour, loaded!.player.nationality, 5, rng);
      advanceInternationalTournamentRound(tour, loaded!.player.nationality, 5, rng);
      expect(tour.completed).toBe(true);
      expect(tour.championCountryCode).toBeTruthy();
      expect(tour.matches?.filter((m) => m.stage === 'qf').every((m) => m.played)).toBe(true);
    }

    // 2. R11-P1-02: Legitimate SF live checkpoint where an earlier QF is reverted to unplayed
    const { state: afterQf } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(deepClone(intl)).state);
    expect(afterQf.activeLiveMatch).not.toBeNull();
    expect(afterQf.pendingInternationalTournament?.currentStage).toBe('sf');

    const reverted = deepClone(afterQf);
    const firstQf = reverted.pendingInternationalTournament!.matches!.find((m) => m.stage === 'qf')!;
    firstQf.played = false;
    delete firstQf.winnerCountryCode;
    // Import rejects inconsistent bracket
    expect(() => importSaveFromJson(exportSaveToJson(reverted))).toThrow();

    // First normalization pass removes dangling SF checkpoint, clears stale activeFixtureId, restores currentStage='qf', AND is 100% idempotent!
    reverted.saveId = trackSaveId('r11_p1_02_reverted');
    await saveGameSlot(reverted);
    const loadedRev = await loadGameSlot(reverted.saveId);
    expect(loadedRev?.activeLiveMatch).toBeNull();
    expect(loadedRev?.pendingInternationalTournament?.currentStage).toBe('qf');
    expect(loadedRev?.pendingInternationalTournament?.activeFixtureId).toBeNull();
    expect(
      loadedRev?.pendingInternationalTournament?.matches?.some((m) => m.stage === 'sf'),
    ).toBe(false);
    // Strict idempotence N(N(s)) === N(s) and semantic export->reimport parity!
    const normTwice = normalizeLoadedGameState(deepClone(loadedRev!));
    expect(normTwice).toEqual(loadedRev);
    const roundTripped = importSaveFromJson(exportSaveToJson(loadedRev!));
    expect(roundTripped.activeLiveMatch).toBeNull();
    expect(roundTripped.pendingInternationalTournament?.currentStage).toBe('qf');
    expect(roundTripped.pendingInternationalTournament?.activeFixtureId).toBeNull();
  });

  // ============================================================================
  // Wave 9D-0 Round 12 Codex L4 Closure Regressions (R12-P1-01, R12-P1-02 & P2)
  // ============================================================================

  it('R12-P1-01, R12-P1-02 & P2: independent world QF + pending SF snapshot round-trips cleanly, missing SF bracket recovers to full champion progression, and stale activeFixtureId/championCountryCode are rejected/cleared', async () => {
    const intl = makeIntlLiveScenario('R12-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    // 1. R12-P1-01: World snapshot at QF (4 unplayed QFs) while pending has advanced to SF live checkpoint
    const worldQfSnapshot = deepClone(intl.world.internationalTournament!);
    const { state: atSf } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(deepClone(intl)).state);
    expect(atSf.activeLiveMatch).not.toBeNull();
    expect(atSf.pendingInternationalTournament?.currentStage).toBe('sf');
    atSf.world.internationalTournament = worldQfSnapshot;

    const firstImport = importSaveFromJson(exportSaveToJson(atSf));
    expect(firstImport.world.internationalTournament?.currentStage).toBe('qf');
    expect(firstImport.pendingInternationalTournament?.currentStage).toBe('sf');
    expect(firstImport.activeLiveMatch).not.toBeNull();
    // Re-importing exported normalized state MUST succeed!
    const secondImport = importSaveFromJson(exportSaveToJson(firstImport));
    expect(secondImport.world.internationalTournament?.currentStage).toBe('qf');
    expect(secondImport.pendingInternationalTournament?.currentStage).toBe('sf');
    expect(secondImport.activeLiveMatch?.fixtureId).toBe(firstImport.activeLiveMatch?.fixtureId);

    // 2. R12-P1-02: All 4 QFs played, currentStage='sf', SF fixtures missing, activeFixtureId=null
    const missingSf = deepClone(atSf);
    missingSf.activeLiveMatch = null;
    missingSf.pendingInternationalTournament!.matches =
      missingSf.pendingInternationalTournament!.matches!.filter((m) => m.stage === 'qf');
    missingSf.pendingInternationalTournament!.currentStage = 'sf';
    missingSf.pendingInternationalTournament!.activeFixtureId = null;
    expect(() => importSaveFromJson(exportSaveToJson(missingSf))).toThrow();

    missingSf.saveId = trackSaveId('r12_p1_02_missing_sf');
    await saveGameSlot(missingSf);
    const loadedMissingSf = await loadGameSlot(missingSf.saveId);
    expect(loadedMissingSf?.pendingInternationalTournament?.currentStage).toBe('qf');
    expect(() => importSaveFromJson(exportSaveToJson(loadedMissingSf!))).not.toThrow();

    const finished = finishInternationalTournamentFast(
      deepClone(loadedMissingSf!.pendingInternationalTournament!),
      deepClone(loadedMissingSf!.player),
      new SeededRNG('R12_FAST_FINISH'),
    );
    expect(finished.completed).toBe(true);
    expect(finished.championCountryCode).toBeTruthy();
    expect(finished.matches?.filter((m) => m.stage === 'qf').length).toBe(4);
    expect(finished.matches?.filter((m) => m.stage === 'sf').length).toBe(2);
    expect(finished.matches?.filter((m) => m.stage === 'final').length).toBe(1);

    // 3. R12-P2-01 & R12-P2-02: Non-null activeFixtureId without matches & stale championCountryCode on unfinished tournament
    const noMatchesActive = deepClone(intl);
    noMatchesActive.activeLiveMatch = null;
    delete noMatchesActive.pendingInternationalTournament!.matches;
    noMatchesActive.pendingInternationalTournament!.activeFixtureId = 'dangling_id';
    expect(() => importSaveFromJson(exportSaveToJson(noMatchesActive))).toThrow();
    noMatchesActive.saveId = trackSaveId('r12_p2_01_nomatches');
    await saveGameSlot(noMatchesActive);
    const loadedNoMatches = await loadGameSlot(noMatchesActive.saveId);
    expect(loadedNoMatches?.pendingInternationalTournament?.activeFixtureId).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedNoMatches!))).not.toThrow();

    const staleChamp = deepClone(intl);
    staleChamp.activeLiveMatch = null;
    staleChamp.pendingInternationalTournament!.completed = false;
    staleChamp.pendingInternationalTournament!.championCountryCode = 'BRA';
    expect(() => importSaveFromJson(exportSaveToJson(staleChamp))).toThrow();
    staleChamp.saveId = trackSaveId('r12_p2_02_stalechamp');
    await saveGameSlot(staleChamp);
    const loadedStaleChamp = await loadGameSlot(staleChamp.saveId);
    expect(loadedStaleChamp?.pendingInternationalTournament?.championCountryCode).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedStaleChamp!))).not.toThrow();
  });

  // ============================================================================
  // Wave 9D-0 Round 13 Codex L4 Closure Regressions (R13-P1-01 & R13-P1-02)
  // ============================================================================

  it('R13-P1-01 & R13-P1-02: incomplete SF bracket cardinality and contradictory tournament champion vs final result are rejected on import, repaired on load, and progress/round-trip cleanly', async () => {
    const intl = makeIntlLiveScenario('R13-P1-INTL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    // 1. R13-P1-01: Advance to SF (4 QFs + 2 SFs), then delete 1 of the 2 SF fixtures
    const { state: atSf } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(deepClone(intl)).state);
    const partialSf = deepClone(atSf);
    partialSf.activeLiveMatch = null;
    const sfMatches = partialSf.pendingInternationalTournament!.matches!.filter(
      (m) => m.stage === 'sf',
    );
    expect(sfMatches.length).toBe(2);
    // Remove 1 SF match so only 1 survives
    partialSf.pendingInternationalTournament!.matches =
      partialSf.pendingInternationalTournament!.matches!.filter((m) => m.id !== sfMatches[1].id);
    partialSf.pendingInternationalTournament!.activeFixtureId = null;

    // Import MUST reject incomplete SF round cardinality
    expect(() => importSaveFromJson(exportSaveToJson(partialSf))).toThrow();

    // Load rolls back incomplete SF round to complete QF, passes export->reimport, and finishes with 4 QF / 2 SF / 1 Final / real champion!
    partialSf.saveId = trackSaveId('r13_p1_01_partial_sf');
    await saveGameSlot(partialSf);
    const loadedPartial = await loadGameSlot(partialSf.saveId);
    expect(loadedPartial?.pendingInternationalTournament?.currentStage).toBe('qf');
    expect(loadedPartial?.pendingInternationalTournament?.matches?.length).toBe(4);
    expect(() => importSaveFromJson(exportSaveToJson(loadedPartial!))).not.toThrow();

    const completed = finishInternationalTournamentFast(
      deepClone(loadedPartial!.pendingInternationalTournament!),
      deepClone(loadedPartial!.player),
      new SeededRNG('R13_FINISH_PARTIAL'),
    );
    expect(completed.completed).toBe(true);
    expect(completed.championCountryCode).toBeTruthy();
    expect(completed.matches?.filter((m) => m.stage === 'qf').length).toBe(4);
    expect(completed.matches?.filter((m) => m.stage === 'sf').length).toBe(2);
    expect(completed.matches?.filter((m) => m.stage === 'final').length).toBe(1);
    const finalExported = deepClone(loadedPartial!);
    finalExported.pendingInternationalTournament = completed;
    finalExported.world.internationalTournament = deepClone(completed);
    expect(() => importSaveFromJson(exportSaveToJson(finalExported))).not.toThrow();

    // 2. R13-P1-02: Completed tournament with forged championCountryCode contradicting authoritative final winner
    const forged = deepClone(finalExported);
    const finalMatch = forged.world.internationalTournament!.matches!.find(
      (m) => m.stage === 'final',
    )!;
    const realWinner = finalMatch.winnerCountryCode!;
    const forgedChamp =
      realWinner === finalMatch.homeCountryCode
        ? finalMatch.awayCountryCode
        : finalMatch.homeCountryCode;
    forged.world.internationalTournament!.championCountryCode = forgedChamp;
    forged.pendingInternationalTournament!.championCountryCode = forgedChamp;

    // Import MUST reject contradictory champion
    expect(() => importSaveFromJson(exportSaveToJson(forged))).toThrow();

    // Also reject tampered final.winnerCountryCode contradicting scoreline (e.g., 3-0 with away listed as winner)
    const forgedScore = deepClone(finalExported);
    const fMatch = forgedScore.world.internationalTournament!.matches!.find(
      (m) => m.stage === 'final',
    )!;
    fMatch.homeScore = 3;
    fMatch.awayScore = 0;
    fMatch.winnerCountryCode = fMatch.awayCountryCode;
    forgedScore.world.internationalTournament!.championCountryCode = fMatch.awayCountryCode;
    expect(() => importSaveFromJson(exportSaveToJson(forgedScore))).toThrow();

    // Storage load repairs forged champion back to authoritative final winner before any season-end trophy grant!
    forged.saveId = trackSaveId('r13_p1_02_forged_champ');
    await saveGameSlot(forged);
    const loadedForged = await loadGameSlot(forged.saveId);
    expect(loadedForged?.world.internationalTournament?.championCountryCode).toBe(realWinner);
    expect(loadedForged?.pendingInternationalTournament?.championCountryCode).toBe(realWinner);
    expect(() => importSaveFromJson(exportSaveToJson(loadedForged!))).not.toThrow();
    expect(normalizeLoadedGameState(deepClone(loadedForged!))).toEqual(loadedForged);
  });

  // ============================================================================
  // Wave 9D-0 Round 14 Codex L4 Closure Regressions (R14-P1-01..R14-P1-03)
  // ============================================================================

  it('R14-P1-01: ALL SIX engine-generated international competitions (World Cup 8, Euro 8, Copa 4, AFCON 4, Asian Cup 4, Gold Cup 2) survive active & completed import, load, and export->reimport', async () => {
    const scenarios: Array<{ label: string; nationality: string; year: number; expectedType: string; expectedFinalMatches: number }> = [
      { label: 'world_cup', nationality: 'ENG', year: 2026, expectedType: 'world_cup', expectedFinalMatches: 7 },
      { label: 'euro', nationality: 'ENG', year: 2028, expectedType: 'euro', expectedFinalMatches: 7 },
      { label: 'copa_america', nationality: 'BRA', year: 2028, expectedType: 'copa_america', expectedFinalMatches: 3 },
      { label: 'gold_cup', nationality: 'USA', year: 2028, expectedType: 'gold_cup', expectedFinalMatches: 1 },
      { label: 'afcon', nationality: 'MAR', year: 2027, expectedType: 'afcon', expectedFinalMatches: 3 },
      { label: 'asian_cup', nationality: 'JPN', year: 2027, expectedType: 'asian_cup', expectedFinalMatches: 3 },
    ];

    for (const sc of scenarios) {
      const base = makeBaseScenario(`R14-COMP-${sc.label}`);
      base.player.nationality = sc.nationality;
      base.player.ovr = 88;
      base.player.reputation = 82;
      base.player.medical.activeInjury = null;
      const activeTour = createInternationalTournament({
        year: sc.year,
        season: base.season,
        player: base.player,
        rng: new SeededRNG(`R14_TOUR_${sc.label}`),
      });
      expect(activeTour, sc.label).not.toBeNull();
      expect(activeTour!.type).toBe(sc.expectedType);

      // 1. Active tournament round-trip
      const activeState = deepClone(base);
      activeState.world.internationalTournament = deepClone(activeTour!);
      activeState.pendingInternationalTournament = deepClone(activeTour!);
      const impActive = importSaveFromJson(exportSaveToJson(activeState));
      expect(impActive.world.internationalTournament?.matches?.length, `${sc.label} active`).toBe(
        activeTour!.matches!.length,
      );
      expect(() => importSaveFromJson(exportSaveToJson(impActive)), `${sc.label} active rt`).not.toThrow();

      // 2. Completed tournament round-trip (via finishInternationalTournamentFast)
      const finishedTour = finishInternationalTournamentFast(
        deepClone(activeTour!),
        deepClone(base.player),
        new SeededRNG(`R14_FINISH_${sc.label}`),
      );
      expect(finishedTour.completed).toBe(true);
      expect(finishedTour.matches?.length).toBe(sc.expectedFinalMatches);
      const doneState = deepClone(base);
      doneState.world.internationalTournament = deepClone(finishedTour);
      doneState.pendingInternationalTournament = null;
      const impDone = importSaveFromJson(exportSaveToJson(doneState));
      expect(impDone.world.internationalTournament?.completed).toBe(true);
      expect(impDone.world.internationalTournament?.championCountryCode).toBe(
        finishedTour.championCountryCode,
      );
      expect(impDone.world.internationalTournament?.matches?.length).toBe(sc.expectedFinalMatches);
      expect(() => importSaveFromJson(exportSaveToJson(impDone)), `${sc.label} done rt`).not.toThrow();
    }
  });

  it('R14-P1-01b, R14-P1-02 & R14-P1-03: non-contiguous 4QF+0SF+1Final gap, partial/missing played scores, empty completed matches[], and eliminated team in final are rejected on import & safely recovered on load', async () => {
    const intl = makeIntlLiveScenario('R14-P1-INTEGRITY');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    const finished = finishInternationalTournamentFast(
      deepClone(intl.pendingInternationalTournament!),
      deepClone(intl.player),
      new SeededRNG('R14_FIN_FULL'),
    );
    const doneBase = deepClone(intl);
    doneBase.activeLiveMatch = null;
    doneBase.world.internationalTournament = deepClone(finished);
    doneBase.pendingInternationalTournament = null;

    // 1. Non-contiguous gap: 4 QF + 0 SF + 1 Final (currentStage='final', completed=false)
    const gapState = deepClone(doneBase);
    gapState.world.internationalTournament!.matches =
      gapState.world.internationalTournament!.matches!.filter((m) => m.stage !== 'sf');
    gapState.world.internationalTournament!.currentStage = 'final';
    gapState.world.internationalTournament!.completed = false;
    gapState.world.internationalTournament!.championCountryCode = null;
    expect(() => importSaveFromJson(exportSaveToJson(gapState))).toThrow();
    gapState.saveId = trackSaveId('r14_gap');
    await saveGameSlot(gapState);
    const loadedGap = await loadGameSlot(gapState.saveId);
    expect(loadedGap?.world.internationalTournament?.matches?.length).toBe(4);
    expect(loadedGap?.world.internationalTournament?.currentStage).toBe('qf');
    expect(() => importSaveFromJson(exportSaveToJson(loadedGap!))).not.toThrow();

    // 2. R14-P1-02a: Played final missing homeScore (partial score pair) -> rejected on import, reverted on load!
    const partialScore = deepClone(doneBase);
    const finalM = partialScore.world.internationalTournament!.matches!.find((m) => m.stage === 'final')!;
    delete finalM.homeScore;
    finalM.awayScore = 3;
    finalM.winnerCountryCode = finalM.homeCountryCode;
    partialScore.world.internationalTournament!.championCountryCode = finalM.homeCountryCode;
    expect(() => importSaveFromJson(exportSaveToJson(partialScore))).toThrow();
    partialScore.saveId = trackSaveId('r14_partial_score');
    await saveGameSlot(partialScore);
    const loadedPartialScore = await loadGameSlot(partialScore.saveId);
    expect(loadedPartialScore?.world.internationalTournament?.completed).toBe(false);
    expect(loadedPartialScore?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedPartialScore!))).not.toThrow();

    // 3. R14-P1-02b: Completed modern bracket with matches: [] and populated champion -> rejected on import, cleared on load!
    const emptyBracket = deepClone(doneBase);
    emptyBracket.world.internationalTournament!.matches = [];
    expect(() => importSaveFromJson(exportSaveToJson(emptyBracket))).toThrow();
    emptyBracket.saveId = trackSaveId('r14_empty_bracket');
    await saveGameSlot(emptyBracket);
    const loadedEmpty = await loadGameSlot(emptyBracket.saveId);
    expect(loadedEmpty?.world.internationalTournament?.completed).toBe(false);
    expect(loadedEmpty?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedEmpty!))).not.toThrow();

    // 4. R14-P1-03: Eliminated semifinal loser injected into Final & awarded champion -> rejected on import, invalid final truncated on load!
    const badFinal = deepClone(doneBase);
    const sf0 = badFinal.world.internationalTournament!.matches!.find((m) => m.stage === 'sf')!;
    const sf0Loser =
      sf0.winnerCountryCode === sf0.homeCountryCode ? sf0.awayCountryCode : sf0.homeCountryCode;
    const fin = badFinal.world.internationalTournament!.matches!.find((m) => m.stage === 'final')!;
    fin.homeCountryCode = sf0Loser;
    fin.homeScore = 2;
    fin.awayScore = 0;
    fin.winnerCountryCode = sf0Loser;
    badFinal.world.internationalTournament!.championCountryCode = sf0Loser;
    expect(() => importSaveFromJson(exportSaveToJson(badFinal))).toThrow();

    badFinal.saveId = trackSaveId('r14_elim_final');
    await saveGameSlot(badFinal);
    const loadedBadFinal = await loadGameSlot(badFinal.saveId);
    expect(loadedBadFinal?.world.internationalTournament?.matches?.some((m) => m.stage === 'final')).toBe(false);
    expect(loadedBadFinal?.world.internationalTournament?.currentStage).toBe('sf');
    expect(loadedBadFinal?.world.internationalTournament?.completed).toBe(false);
    expect(loadedBadFinal?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedBadFinal!))).not.toThrow();
    expect(normalizeLoadedGameState(deepClone(loadedBadFinal!))).toEqual(loadedBadFinal);
  });

  // ============================================================================
  // Wave 9D-0 Round 15 Codex L4 Closure Regressions (R15-P1-01 & R15-P1-02)
  // ============================================================================

  it('R15-P1-01 & R15-P1-02: truncated/nulled roster, World Cup downgrade to final-only, foreign roster/champion, and self-match are rejected on import, safely recovered & idempotent on load, and round-trip cleanly', async () => {
    const intl = makeIntlLiveScenario('R15-P1-ROSTER');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    const finished = finishInternationalTournamentFast(
      deepClone(intl.pendingInternationalTournament!),
      deepClone(intl.player),
      new SeededRNG('R15_WC_DONE'),
    );
    const doneBase = deepClone(intl);
    doneBase.activeLiveMatch = null;
    doneBase.world.internationalTournament = deepClone(finished);
    doneBase.pendingInternationalTournament = null;

    // 1. R15-P1-01: teams.pop() & teams[2] = null rejected on import, recovered cleanly to 8 unique teams on load, idempotent & reimportable!
    for (const mode of ['pop', 'null_entry'] as const) {
      const s = deepClone(doneBase);
      if (mode === 'pop') {
        s.world.internationalTournament!.teams!.pop();
      } else {
        (s.world.internationalTournament!.teams as unknown[])[2] = null;
      }
      expect(() => importSaveFromJson(exportSaveToJson(s)), mode).toThrow();
      s.saveId = trackSaveId(`r15_p1_01_${mode}`);
      await saveGameSlot(s);
      const loaded = await loadGameSlot(s.saveId);
      expect(loaded?.world.internationalTournament?.teams?.length).toBe(8);
      expect(new Set(loaded?.world.internationalTournament?.teams).size).toBe(8);
      expect(normalizeLoadedGameState(deepClone(loaded!))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded!)), `${mode} rt`).not.toThrow();
    }

    // 2. R15-P1-02A: World Cup downgraded to final-only via 2-team roster
    const downgraded = deepClone(doneBase);
    const finOnly = downgraded.world.internationalTournament!.matches!.slice(-1);
    downgraded.world.internationalTournament!.matches = finOnly;
    downgraded.world.internationalTournament!.teams = [
      finOnly[0].homeCountryCode,
      finOnly[0].awayCountryCode,
    ];
    expect(() => importSaveFromJson(exportSaveToJson(downgraded))).toThrow();
    downgraded.saveId = trackSaveId('r15_p1_02_downgrade');
    await saveGameSlot(downgraded);
    const loadedDowngraded = await loadGameSlot(downgraded.saveId);
    expect(loadedDowngraded?.world.internationalTournament?.completed).toBe(false);
    expect(loadedDowngraded?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(loadedDowngraded?.world.internationalTournament?.matches?.length).toBe(0);
    expect(normalizeLoadedGameState(deepClone(loadedDowngraded!))).toEqual(loadedDowngraded);
    expect(() => importSaveFromJson(exportSaveToJson(loadedDowngraded!))).not.toThrow();

    // 3. R15-P1-02B: Foreign roster ['XXX', 'YYY'] + absent champion 'ZZZ'
    const foreign = deepClone(doneBase);
    const f2 = deepClone(foreign.world.internationalTournament!.matches!.at(-1)!);
    f2.homeScore = 0;
    f2.awayScore = 3;
    f2.awayCountryCode = 'ZZZ';
    f2.winnerCountryCode = 'ZZZ';
    foreign.world.internationalTournament!.teams = ['XXX', 'YYY'];
    foreign.world.internationalTournament!.matches = [f2];
    foreign.world.internationalTournament!.championCountryCode = 'ZZZ';
    expect(() => importSaveFromJson(exportSaveToJson(foreign))).toThrow();
    foreign.saveId = trackSaveId('r15_p1_02_foreign');
    await saveGameSlot(foreign);
    const loadedForeign = await loadGameSlot(foreign.saveId);
    expect(loadedForeign?.world.internationalTournament?.completed).toBe(false);
    expect(loadedForeign?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(normalizeLoadedGameState(deepClone(loadedForeign!))).toEqual(loadedForeign);
    expect(() => importSaveFromJson(exportSaveToJson(loadedForeign!))).not.toThrow();

    // 4. R15-P1-02C: Self-match in opening round (ENG vs ENG) rejected on import & cleared on load
    const selfMatch = deepClone(doneBase);
    const qf0 = selfMatch.world.internationalTournament!.matches!.find((m) => m.stage === 'qf')!;
    qf0.awayCountryCode = qf0.homeCountryCode;
    qf0.homeScore = 2;
    qf0.awayScore = 1;
    qf0.winnerCountryCode = qf0.homeCountryCode;
    expect(() => importSaveFromJson(exportSaveToJson(selfMatch))).toThrow();
    selfMatch.saveId = trackSaveId('r15_p1_02_selfmatch');
    await saveGameSlot(selfMatch);
    const loadedSelf = await loadGameSlot(selfMatch.saveId);
    expect(loadedSelf?.world.internationalTournament?.completed).toBe(false);
    expect(loadedSelf?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(normalizeLoadedGameState(deepClone(loadedSelf!))).toEqual(loadedSelf);
    expect(() => importSaveFromJson(exportSaveToJson(loadedSelf!))).not.toThrow();
  });

  // ============================================================================
  // Wave 9D-0 Round 16 Codex L4 Closure Regressions (R16-P1-01..R16-P1-03)
  // ============================================================================

  it('R16-P1-01, R16-P1-02 & R16-P1-03: ineligible country ZZZ / wrong confederation, deleted matches with champion, and non-object tournament containers are rejected on import, cleanly recovered on load, and round-trip cleanly', async () => {
    const intl = makeIntlLiveScenario('R16-P1-FINAL');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    const finished = finishInternationalTournamentFast(
      deepClone(intl.pendingInternationalTournament!),
      deepClone(intl.player),
      new SeededRNG('R16_WC_DONE'),
    );
    const doneBase = deepClone(intl);
    doneBase.activeLiveMatch = null;
    doneBase.world.internationalTournament = deepClone(finished);
    doneBase.pendingInternationalTournament = null;

    // 1. R16-P1-01a: Replacing champion country consistently with nonexistent 'ZZZ' across roster/matches/champion
    const zzzState = deepClone(doneBase);
    const realChamp = finished.championCountryCode!;
    const zTour = zzzState.world.internationalTournament!;
    zTour.teams = zTour.teams!.map((c) => (c === realChamp ? 'ZZZ' : c));
    for (const m of zTour.matches!) {
      if (m.homeCountryCode === realChamp) m.homeCountryCode = 'ZZZ';
      if (m.awayCountryCode === realChamp) m.awayCountryCode = 'ZZZ';
      if (m.winnerCountryCode === realChamp) m.winnerCountryCode = 'ZZZ';
    }
    zTour.championCountryCode = 'ZZZ';
    expect(() => importSaveFromJson(exportSaveToJson(zzzState))).toThrow();
    zzzState.saveId = trackSaveId('r16_p1_01_zzz');
    await saveGameSlot(zzzState);
    const loadedZzz = await loadGameSlot(zzzState.saveId);
    expect(loadedZzz?.world.internationalTournament?.completed).toBe(false);
    expect(loadedZzz?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(loadedZzz?.world.internationalTournament?.teams).toBeUndefined();
    expect(() => importSaveFromJson(exportSaveToJson(loadedZzz!))).not.toThrow();

    // 2. R16-P1-01b: Wrong confederation team (BRA in Euro!) rejected on import & cleared on load
    const euroBase = makeBaseScenario('R16-EURO-CONF');
    euroBase.player.nationality = 'ENG';
    euroBase.player.ovr = 88;
    const euroTour = createInternationalTournament({
      year: 2028,
      season: euroBase.season,
      player: euroBase.player,
      rng: new SeededRNG('R16_EURO_2028'),
    })!;
    const badConf = deepClone(euroBase);
    const badEuro = deepClone(euroTour);
    const swapOut = badEuro.teams![0];
    badEuro.teams = badEuro.teams!.map((c) => (c === swapOut ? 'BRA' : c));
    for (const m of badEuro.matches!) {
      if (m.homeCountryCode === swapOut) m.homeCountryCode = 'BRA';
      if (m.awayCountryCode === swapOut) m.awayCountryCode = 'BRA';
    }
    badConf.world.internationalTournament = badEuro;
    expect(() => importSaveFromJson(exportSaveToJson(badConf))).toThrow();

    // 3. R16-P1-02: Modern completed tournament with `delete tournament.matches` + forged champion 'ZZZ' (or valid non-roster nation)
    const deletedMatches = deepClone(doneBase);
    delete deletedMatches.world.internationalTournament!.matches;
    deletedMatches.world.internationalTournament!.championCountryCode = 'ZZZ';
    expect(() => importSaveFromJson(exportSaveToJson(deletedMatches))).toThrow();
    deletedMatches.saveId = trackSaveId('r16_p1_02_del_matches');
    await saveGameSlot(deletedMatches);
    const loadedDelMatches = await loadGameSlot(deletedMatches.saveId);
    expect(loadedDelMatches?.world.internationalTournament?.completed).toBe(false);
    expect(loadedDelMatches?.world.internationalTournament?.championCountryCode).toBeNull();
    expect(() => importSaveFromJson(exportSaveToJson(loadedDelMatches!))).not.toThrow();

    // 4. R16-P1-03: Malformed non-object tournament containers ('bad' / [] / true) on BOTH world & pending
    for (const badVal of ['bad', [], true] as unknown[]) {
      for (const field of ['pending', 'world'] as const) {
        const s = deepClone(doneBase);
        if (field === 'pending') {
          (s as unknown as Record<string, unknown>).pendingInternationalTournament = badVal;
        } else {
          (s.world as unknown as Record<string, unknown>).internationalTournament = badVal;
        }
        expect(() => importSaveFromJson(exportSaveToJson(s)), `${field}:${String(badVal)}`).toThrow();
        s.saveId = trackSaveId(`r16_p1_03_${field}_${typeof badVal}`);
        await saveGameSlot(s);
        const loaded = await loadGameSlot(s.saveId);
        if (field === 'pending') {
          expect(loaded?.pendingInternationalTournament).toBeNull();
        } else {
          expect(loaded?.world.internationalTournament).toBeNull();
        }
        expect(() => importSaveFromJson(exportSaveToJson(loaded!))).not.toThrow();
        expect(() => advanceOneWeek(loaded!)).not.toThrow();
      }
    }
  });

  // ============================================================================
  // Wave 9D-0 Round 17 Codex L4 Closure Regressions (R17-P1-01 & R17-P2-01)
  // ============================================================================

  it('R17-P1-01 & R17-P2-01: duplicate knockout match IDs (same-stage & cross-stage) and unplayed matches with fabricated winnerCountryCode are rejected on import, cleared/cleaned on load, idempotent & round-trip cleanly', async () => {
    const intl = makeIntlLiveScenario('R17-P1-DUPID');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    // 1. R17-P1-01a: Same-stage duplicate match ID in pending & world (with active live match)
    for (const target of ['pending', 'world'] as const) {
      const dupSame = deepClone(intl);
      const t =
        target === 'pending'
          ? dupSame.pendingInternationalTournament!
          : dupSame.world.internationalTournament!;
      const dupId = t.matches![0].id;
      t.matches![1].id = dupId;
      expect(() => importSaveFromJson(exportSaveToJson(dupSame)), `same:${target}`).toThrow();

      dupSame.saveId = trackSaveId(`r17_p1_01_same_${target}`);
      await saveGameSlot(dupSame);
      const loaded = await loadGameSlot(dupSame.saveId);
      const loadedTour =
        target === 'pending'
          ? loaded?.pendingInternationalTournament
          : loaded?.world.internationalTournament;
      expect(loadedTour?.matches?.length).toBe(0);
      if (target === 'pending') {
        expect(loaded?.activeLiveMatch).toBeNull();
      }
      expect(normalizeLoadedGameState(deepClone(loaded!))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded!))).not.toThrow();
    }

    // 2. R17-P1-01b: Cross-stage duplicate match ID (SF match shares ID with QF match)
    const { state: atSf } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(deepClone(intl)).state);
    const dupCross = deepClone(atSf);
    const qf0Id = dupCross.pendingInternationalTournament!.matches!.find((m) => m.stage === 'qf')!.id;
    const sf0 = dupCross.pendingInternationalTournament!.matches!.find((m) => m.stage === 'sf')!;
    sf0.id = qf0Id;
    if (dupCross.activeLiveMatch) {
      dupCross.activeLiveMatch.fixtureId = qf0Id;
      dupCross.activeLiveMatch.fixture.id = qf0Id;
    }
    expect(() => importSaveFromJson(exportSaveToJson(dupCross))).toThrow();
    dupCross.saveId = trackSaveId('r17_p1_01_cross');
    await saveGameSlot(dupCross);
    const loadedCross = await loadGameSlot(dupCross.saveId);
    expect(loadedCross?.pendingInternationalTournament?.matches?.length).toBe(0);
    expect(loadedCross?.activeLiveMatch).toBeNull();
    expect(normalizeLoadedGameState(deepClone(loadedCross!))).toEqual(loadedCross);
    expect(() => importSaveFromJson(exportSaveToJson(loadedCross!))).not.toThrow();

    // 3. R17-P2-01: Unplayed match carrying fabricated winnerCountryCode: 'ZZZ' (or scores)
    const unplayedWinner = deepClone(intl);
    const m0 = unplayedWinner.pendingInternationalTournament!.matches![0];
    expect(m0.played).toBe(false);
    m0.winnerCountryCode = 'ZZZ';
    expect(() => importSaveFromJson(exportSaveToJson(unplayedWinner))).toThrow();
    unplayedWinner.saveId = trackSaveId('r17_p2_01_unplayed_winner');
    await saveGameSlot(unplayedWinner);
    const loadedUnplayed = await loadGameSlot(unplayedWinner.saveId);
    expect(loadedUnplayed?.pendingInternationalTournament?.matches?.[0].winnerCountryCode).toBeUndefined();
    expect(normalizeLoadedGameState(deepClone(loadedUnplayed!))).toEqual(loadedUnplayed);
    expect(() => importSaveFromJson(exportSaveToJson(loadedUnplayed!))).not.toThrow();
  });

  // ============================================================================
  // Wave 9D-0 Round 18 Codex L4 Closure Regressions (R18-P1-01, R18-P1-02 & P2)
  // ============================================================================

  it('R18-P1-01, R18-P1-02 & R18-P2-01: forward QF->SF/Final ID collision, club-vs-intl fixture ID hijacking, and played-to-unplayed extraTime rollback are rejected on import, cleanly recovered & idempotent on load', async () => {
    const intl = makeIntlLiveScenario('R18-P1-CANON');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    const tId = intl.pendingInternationalTournament!.tournamentId!;

    // 1. R18-P1-01: Forward QF->SF, QF->Final, and SF->Final match ID collisions
    for (const [label, forgedId] of [
      ['qf_to_sf', `${tId}_sf_0`],
      ['qf_to_final', `${tId}_final_0`],
    ] as const) {
      const s = deepClone(intl);
      const otherQf = s.pendingInternationalTournament!.matches!.find(
        (m) => m.id !== s.activeLiveMatch!.fixtureId,
      )!;
      otherQf.id = forgedId;
      expect(() => importSaveFromJson(exportSaveToJson(s)), label).toThrow();
      s.saveId = trackSaveId(`r18_p1_01_${label}`);
      await saveGameSlot(s);
      const loaded = await loadGameSlot(s.saveId);
      expect(loaded?.pendingInternationalTournament?.matches?.length).toBe(0);
      expect(loaded?.activeLiveMatch).toBeNull();
      expect(normalizeLoadedGameState(deepClone(loaded!))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded!))).not.toThrow();
    }

    // Also test SF -> Final collision
    const { state: atSf } = finalizeCompletedLiveMatch(skipRestOfLiveMatch(deepClone(intl)).state);
    const sfToFinal = deepClone(atSf);
    const sfOther = sfToFinal.pendingInternationalTournament!.matches!.find(
      (m) => m.stage === 'sf' && m.id !== sfToFinal.activeLiveMatch?.fixtureId,
    )!;
    sfOther.id = `${tId}_final_0`;
    expect(() => importSaveFromJson(exportSaveToJson(sfToFinal))).toThrow();
    sfToFinal.saveId = trackSaveId('r18_p1_01_sf_to_final');
    await saveGameSlot(sfToFinal);
    const loadedSfCol = await loadGameSlot(sfToFinal.saveId);
    expect(loadedSfCol?.pendingInternationalTournament?.matches?.every((m) => m.stage === 'qf')).toBe(true);
    expect(loadedSfCol?.activeLiveMatch).toBeNull();
    expect(normalizeLoadedGameState(deepClone(loadedSfCol!))).toEqual(loadedSfCol);
    expect(() => importSaveFromJson(exportSaveToJson(loadedSfCol!))).not.toThrow();

    // 2. R18-P1-02: Club fixture sharing ID with active international match & live checkpoint
    const unplayedClubFx = intl.fixtures.find((f) => !f.played)!;
    const hijack = deepClone(intl);
    const qfLiveId = hijack.activeLiveMatch!.fixtureId;
    const targetIntlMatch = hijack.pendingInternationalTournament!.matches!.find(
      (m) => m.id === qfLiveId,
    )!;
    // Assign unplayed club fixture ID to the international match and live checkpoint
    targetIntlMatch.id = unplayedClubFx.id;
    hijack.pendingInternationalTournament!.activeFixtureId = unplayedClubFx.id;
    hijack.activeLiveMatch!.fixtureId = unplayedClubFx.id;
    hijack.activeLiveMatch!.fixture.id = unplayedClubFx.id;
    expect(() => importSaveFromJson(exportSaveToJson(hijack))).toThrow();

    hijack.saveId = trackSaveId('r18_p1_02_hijack');
    await saveGameSlot(hijack);
    const loadedHijack = await loadGameSlot(hijack.saveId);
    // Ambiguous checkpoint MUST be discarded so club fixture is NEVER settled by international checkpoint!
    expect(loadedHijack?.activeLiveMatch).toBeNull();
    expect(loadedHijack?.fixtures.find((f) => f.id === unplayedClubFx.id)?.played).toBe(false);
    expect(() => importSaveFromJson(exportSaveToJson(loadedHijack!))).not.toThrow();

    // 3. R18-P2-01: Malformed played match with extraTime=true & missing score clears extraTime on pass 1!
    for (const target of ['pending', 'world'] as const) {
      const badEt = deepClone(intl);
      badEt.activeLiveMatch = null;
      const tour =
        target === 'pending'
          ? badEt.pendingInternationalTournament!
          : badEt.world.internationalTournament!;
      const m0 = tour.matches![0];
      m0.played = true;
      m0.extraTime = true;
      delete m0.homeScore;
      delete m0.awayScore;
      m0.winnerCountryCode = m0.homeCountryCode;
      expect(() => importSaveFromJson(exportSaveToJson(badEt)), `et:${target}`).toThrow();

      badEt.saveId = trackSaveId(`r18_p2_01_${target}`);
      await saveGameSlot(badEt);
      const loadedEt = await loadGameSlot(badEt.saveId);
      const loadedM0 =
        target === 'pending'
          ? loadedEt?.pendingInternationalTournament?.matches?.[0]
          : loadedEt?.world.internationalTournament?.matches?.[0];
      expect(loadedM0?.played).toBe(false);
      expect(loadedM0?.extraTime).toBeUndefined();
      expect(normalizeLoadedGameState(deepClone(loadedEt!))).toEqual(loadedEt);
      expect(() => importSaveFromJson(exportSaveToJson(loadedEt!))).not.toThrow();
    }
  });

  // ============================================================================
  // Wave 9D-0 Round 19 Codex L4 Closure Regressions (R19-P1-01 & R19-P1-02)
  // ============================================================================

  it('R19-P1-01 & R19-P1-02: club fixture colliding with reserved unmaterialized SF/Final IDs or reverse-direction QF ID (with/without live checkpoint, pending & world) is rejected on import, cleanly repaired & idempotent on load, and advances QF->SF->Final without touching club fixtures', async () => {
    const intl = makeIntlLiveScenario('R19-P1-NS');
    intl.player.medical.activeInjury = null;
    if (intl.player.discipline) {
      intl.player.discipline.suspensionsByBucket.international = 0;
    }
    intl.activeLiveMatch!.enteredAt = 0;
    intl.activeLiveMatch!.exitedAt = 90;
    intl.activeLiveMatch!.startedAsSub = false;
    if (intl.activeLiveMatch!.fixture.isHome) {
      intl.activeLiveMatch!.homeScore = 3;
      intl.activeLiveMatch!.awayScore = 0;
    } else {
      intl.activeLiveMatch!.homeScore = 0;
      intl.activeLiveMatch!.awayScore = 3;
    }

    const tId = intl.pendingInternationalTournament!.tournamentId!;
    const qfLiveId = intl.activeLiveMatch!.fixtureId;
    const unplayedClubIdx = intl.fixtures.findIndex((f) => !f.played);
    expect(unplayedClubIdx).toBeGreaterThanOrEqual(0);

    // 1. R19-P1-01: Club fixture colliding with reserved unmaterialized SF_0, SF_1, and Final_0 IDs
    for (const reservedSlot of [`${tId}_sf_0`, `${tId}_sf_1`, `${tId}_final_0`]) {
      for (const withLive of [true, false]) {
        const s = deepClone(intl);
        if (!withLive) s.activeLiveMatch = null;
        s.fixtures[unplayedClubIdx].id = reservedSlot;
        expect(() => importSaveFromJson(exportSaveToJson(s)), `${reservedSlot}:${withLive}`).toThrow();

        s.saveId = trackSaveId(`r19_p1_01_${reservedSlot}_${withLive}`);
        await saveGameSlot(s);
        const loaded = await loadGameSlot(s.saveId);
        // Club fixture was re-keyed out of intl_ namespace; strict idempotence & export->reimport pass!
        expect(loaded?.fixtures[unplayedClubIdx].id).not.toBe(reservedSlot);
        expect(loaded?.fixtures[unplayedClubIdx].played).toBe(false);
        expect(normalizeLoadedGameState(deepClone(loaded!))).toEqual(loaded);
        expect(() => importSaveFromJson(exportSaveToJson(loaded!))).not.toThrow();

        // Full QF -> SF -> Final progression succeeds AND leaves the unrelated club fixture untouched!
        const finished = finishInternationalTournamentFast(
          deepClone(loaded!.pendingInternationalTournament!),
          deepClone(loaded!.player),
          new SeededRNG(`R19_ADV_${reservedSlot}`),
        );
        expect(finished.completed).toBe(true);
        expect(finished.championCountryCode).toBeTruthy();
        expect(finished.matches?.filter((m) => m.stage === 'sf').length).toBe(2);
        expect(finished.matches?.filter((m) => m.stage === 'final').length).toBe(1);
        expect(loaded?.fixtures[unplayedClubIdx].played).toBe(false);
      }
    }

    // 2. R19-P1-02: Reverse-direction collision where club fixture takes canonical live QF ID (both pending & world, with & without live checkpoint)
    for (const withLive of [true, false]) {
      const rev = deepClone(intl);
      if (!withLive) rev.activeLiveMatch = null;
      rev.fixtures[unplayedClubIdx].id = qfLiveId;
      expect(() => importSaveFromJson(exportSaveToJson(rev)), `rev:${withLive}`).toThrow();

      rev.saveId = trackSaveId(`r19_p1_02_rev_${withLive}`);
      await saveGameSlot(rev);
      const loadedRev = await loadGameSlot(rev.saveId);
      // Ambiguous live checkpoint cleared, colliding club fixture re-keyed, tournament intact & reimportable!
      expect(loadedRev?.activeLiveMatch).toBeNull();
      expect(loadedRev?.fixtures[unplayedClubIdx].id).not.toBe(qfLiveId);
      expect(loadedRev?.fixtures[unplayedClubIdx].played).toBe(false);
      expect(loadedRev?.pendingInternationalTournament?.matches?.length).toBe(4);
      expect(loadedRev?.world.internationalTournament?.matches?.length).toBe(4);
      expect(normalizeLoadedGameState(deepClone(loadedRev!))).toEqual(loadedRev);
      expect(() => importSaveFromJson(exportSaveToJson(loadedRev!))).not.toThrow();
    }

    // 3. Preemptive self-audit: intl_ prefix rejected on import even when both tournaments are null,
    // and legacy live checkpoint with empty fixtureId + colliding fixture.id is cleared cleanly on load
    const noTour = makeBaseScenario('R19-NOTOUR');
    noTour.pendingInternationalTournament = null;
    noTour.world.internationalTournament = null;
    noTour.fixtures[0].id = 'intl_world_cup_2026_qf_0';
    expect(() => importSaveFromJson(exportSaveToJson(noTour))).toThrow();

    const legacyRev = deepClone(intl);
    legacyRev.fixtures[unplayedClubIdx].id = qfLiveId;
    legacyRev.activeLiveMatch!.fixtureId = '';
    legacyRev.activeLiveMatch!.fixture.id = qfLiveId;
    legacyRev.saveId = trackSaveId('r19_legacy_empty_live_id');
    await saveGameSlot(legacyRev);
    const loadedLegacyRev = await loadGameSlot(legacyRev.saveId);
    expect(loadedLegacyRev?.activeLiveMatch).toBeNull();
    expect(loadedLegacyRev?.fixtures[unplayedClubIdx].id).not.toBe(qfLiveId);
    expect(normalizeLoadedGameState(deepClone(loadedLegacyRev!))).toEqual(loadedLegacyRev);
    expect(() => importSaveFromJson(exportSaveToJson(loadedLegacyRev!))).not.toThrow();
  });

  it('R20-P1-01, R20-P1-02 & R20-P2-01: stale weekContext settlement locks & forged club competitionType are blocked on import, repaired on load, and full controller QF->SF->Final matches clean control', async () => {
    // 1. R20-P1-01 + R20-P2-01: Full-state controller progression through QF -> SF -> Final
    // when a played/unplayed club fixture collided with sf_0 AND weekContext.completedFixtureIds held a stale sf_0 lock
    const control = makeIntlLiveScenario('R20-CTRL');
    control.week = 52;
    control.weekContext = {
      season: control.season,
      week: 52,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    };
    control.autoStop.stopOnKeyMatch = true;
    control.player.medical.activeInjury = null;
    if (control.player.discipline) {
      control.player.discipline.suspensionsByBucket.international = 0;
    }

    const tId = control.pendingInternationalTournament!.tournamentId!;
    const sf0Id = `${tId}_sf_0`;
    const final0Id = `${tId}_final_0`;

    // Helper: drive one full live international match win via real controller finalizeCompletedLiveMatch
    const playAndWinLiveIntl = (state: GameState, seed: string): GameState => {
      const live = state.activeLiveMatch;
      expect(live).not.toBeNull();
      live!.playerStats.minutes = 90;
      live!.playerStats.started = true;
      live!.selectionStatus = 'starter';
      live!.enteredAt = 0;
      live!.startedAsSub = false;
      live!.exitedAt = 90;
      live!.homeScore = live!.fixture.isHome ? 4 : 0;
      live!.awayScore = live!.fixture.isHome ? 0 : 4;
      live!.minute = 90;
      live!.finished = true;
      live!.pendingMoment = null;
      live!.pendingPreMatchDilemma = null;
      live!.finalResult = buildMatchResultFromLiveState(live!, state.player, new SeededRNG(seed));
      return finalizeCompletedLiveMatch(state).state;
    };

    // Case A: Re-keyed club fixture + stale sf_0 & final_0 locks in weekContext.completedFixtureIds
    const dirtyLock = deepClone(control);
    const origClubId = dirtyLock.fixtures[0].id;
    dirtyLock.fixtures[0].played = true;
    dirtyLock.fixtures[0].id = sf0Id;
    dirtyLock.weekContext!.completedFixtureIds = [sf0Id, final0Id];
    expect(() => importSaveFromJson(exportSaveToJson(dirtyLock))).toThrow();

    dirtyLock.saveId = trackSaveId('r20_p1_01_stale_lock');
    await saveGameSlot(dirtyLock);
    let repaired = (await loadGameSlot(dirtyLock.saveId))!;
    expect(repaired.fixtures[0].id).not.toBe(sf0Id);
    expect(repaired.weekContext?.completedFixtureIds).not.toContain(sf0Id);
    expect(repaired.weekContext?.completedFixtureIds).not.toContain(final0Id);
    // Played club fixture migrated its legitimate completed lock to the new re-keyed ID
    expect(repaired.weekContext?.completedFixtureIds).toContain(repaired.fixtures[0].id);
    expect(normalizeLoadedGameState(deepClone(repaired))).toEqual(repaired);
    expect(() => importSaveFromJson(exportSaveToJson(repaired))).not.toThrow();

    // Case B: Stale sf_0 lock WITHOUT colliding club fixture -> also rejected on import & stripped on load
    const standaloneLock = deepClone(control);
    standaloneLock.weekContext!.completedFixtureIds = [sf0Id];
    expect(() => importSaveFromJson(exportSaveToJson(standaloneLock))).toThrow();
    standaloneLock.saveId = trackSaveId('r20_p1_01_standalone');
    await saveGameSlot(standaloneLock);
    const loadedStandalone = (await loadGameSlot(standaloneLock.saveId))!;
    expect(loadedStandalone.weekContext?.completedFixtureIds).not.toContain(sf0Id);
    expect(normalizeLoadedGameState(deepClone(loadedStandalone))).toEqual(loadedStandalone);
    expect(() => importSaveFromJson(exportSaveToJson(loadedStandalone))).not.toThrow();

    // Full-state controller QF -> SF -> Final progression comparison against clean control (R20-P2-01)
    let clean = normalizeLoadedGameState(deepClone(control));
    clean.fixtures[0].played = true;
    const repairedId = repaired.fixtures[0].id;
    const baseCaps = repaired.player.nationalTeamCaps;

    // QF win -> SF opens cleanly, QF id legitimately preserved in completedFixtureIds after export->reimport!
    // R21-P2-01: Continue BOTH SF and Final directly from the reimported states!
    repaired = importSaveFromJson(exportSaveToJson(playAndWinLiveIntl(repaired, 'R20-QF')));
    clean = playAndWinLiveIntl(clean, 'R20-QF');
    expect(repaired.player.nationalTeamCaps).toBe(baseCaps + 1);
    expect(repaired.pendingInternationalTournament?.currentStage).toBe('sf');
    expect(repaired.weekContext?.completedFixtureIds).toContain(control.activeLiveMatch!.fixtureId);

    // SF win -> Final opens cleanly (no infinite SF reopen loop!), continue from reimported state!
    repaired = importSaveFromJson(exportSaveToJson(playAndWinLiveIntl(repaired, 'R20-SF')));
    clean = playAndWinLiveIntl(clean, 'R20-SF');
    expect(repaired.player.nationalTeamCaps).toBe(baseCaps + 2);
    expect(repaired.pendingInternationalTournament?.currentStage).toBe('final');

    // Final win -> Tournament completed with champion, caps +3, and club fixtures identical to clean control
    repaired = importSaveFromJson(exportSaveToJson(playAndWinLiveIntl(repaired, 'R20-FINAL')));
    clean = playAndWinLiveIntl(clean, 'R20-FINAL');
    expect(repaired.player.nationalTeamCaps).toBe(baseCaps + 3);
    expect(repaired.world.internationalTournament?.completed).toBe(true);
    expect(repaired.world.internationalTournament?.championCountryCode).toBeTruthy();

    const repairedFixturesNorm = deepClone(repaired.fixtures);
    const rekeyedEntry = repairedFixturesNorm.find((f) => f.id === repairedId);
    expect(rekeyedEntry).toBeDefined();
    rekeyedEntry!.id = origClubId;
    expect(repairedFixturesNorm).toEqual(clean.fixtures);

    // 2. R20-P1-02: Forged club fixture competitionType ('world_cup' / 'continental_cup' / bogus)
    // or matchContext.scope === 'international' inside fixtures[] is rejected on import & filtered on load
    for (const forgedType of ['world_cup', 'continental_cup', 'unknown_cup'] as const) {
      const clubLive = makeClubLiveScenario(`R20-COMP-${forgedType}`);
      const targetId = clubLive.activeLiveMatch!.fixtureId;
      const fxIdx = clubLive.fixtures.findIndex((f) => f.id === targetId);
      expect(fxIdx).toBeGreaterThanOrEqual(0);
      (clubLive.fixtures[fxIdx] as unknown as Record<string, unknown>).competitionType = forgedType;
      (clubLive.activeLiveMatch!.fixture as unknown as Record<string, unknown>).competitionType = forgedType;

      expect(() => importSaveFromJson(exportSaveToJson(clubLive)), `forged:${forgedType}`).toThrow();

      clubLive.saveId = trackSaveId(`r20_p1_02_${forgedType}`);
      await saveGameSlot(clubLive);
      const loadedForged = (await loadGameSlot(clubLive.saveId))!;
      expect(loadedForged.fixtures.some((f) => f.id === targetId)).toBe(false);
      expect(loadedForged.activeLiveMatch).toBeNull();
      expect(normalizeLoadedGameState(deepClone(loadedForged))).toEqual(loadedForged);
      expect(() => importSaveFromJson(exportSaveToJson(loadedForged))).not.toThrow();
    }

    // Also verify forged matchContext.scope === 'international' on a club fixture & club live checkpoint
    const forgedCtx = makeClubLiveScenario('R20-CTX');
    const ctxTargetId = forgedCtx.activeLiveMatch!.fixtureId;
    const ctxIdx = forgedCtx.fixtures.findIndex((f) => f.id === ctxTargetId);
    forgedCtx.fixtures[ctxIdx].matchContext = {
      scope: 'international',
      countryCode: 'ENG',
      tournamentId: 'intl_world_cup_2026',
    };
    expect(() => importSaveFromJson(exportSaveToJson(forgedCtx))).toThrow();

    // And verify club live checkpoint smuggling world_cup while fixtures[] stays 'league'
    const smuggledLive = makeClubLiveScenario('R20-SMUGGLE');
    smuggledLive.activeLiveMatch!.fixture.competitionType = 'world_cup';
    expect(() => importSaveFromJson(exportSaveToJson(smuggledLive))).toThrow();
    smuggledLive.saveId = trackSaveId('r20_p1_02_smuggle');
    await saveGameSlot(smuggledLive);
    const loadedSmuggled = (await loadGameSlot(smuggledLive.saveId))!;
    expect(loadedSmuggled.activeLiveMatch).toBeNull();
    expect(normalizeLoadedGameState(deepClone(loadedSmuggled))).toEqual(loadedSmuggled);
    expect(() => importSaveFromJson(exportSaveToJson(loadedSmuggled))).not.toThrow();
  });

  it('R21-P1-01, R21-P1-02 & R21-P1-03: pending tournament precedence over ahead world snapshot, duplicate club fixture IDs, and malformed WeekContext accounting', async () => {
    // Helper: win live international match through real controller
    const winLiveIntl = (state: GameState, seed: string): GameState => {
      const live = state.activeLiveMatch!;
      live.playerStats.minutes = 90;
      live.playerStats.started = true;
      live.selectionStatus = 'starter';
      live.enteredAt = 0;
      live.startedAsSub = false;
      live.exitedAt = 90;
      live.homeScore = live.fixture.isHome ? 4 : 0;
      live.awayScore = live.fixture.isHome ? 0 : 4;
      live.minute = 90;
      live.finished = true;
      live.pendingMoment = null;
      live.pendingPreMatchDilemma = null;
      live.finalResult = buildMatchResultFromLiveState(live, state.player, new SeededRNG(seed));
      return finalizeCompletedLiveMatch(state).state;
    };

    // 1. R21-P1-01: World snapshot ahead (completed through SF) while pending is still at QF;
    // a stale SF lock in weekContext.completedFixtureIds MUST be rejected on import & stripped on load!
    const baseQf = makeIntlLiveScenario('R21-P1-01');
    baseQf.week = 52;
    baseQf.weekContext = {
      season: baseQf.season,
      week: 52,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    };
    baseQf.autoStop.stopOnKeyMatch = true;
    baseQf.player.medical.activeInjury = null;
    if (baseQf.player.discipline) {
      baseQf.player.discipline.suspensionsByBucket.international = 0;
    }

    // Build an ahead world snapshot (QF + SF both played)
    const aheadAfterQf = winLiveIntl(deepClone(baseQf), 'R21-AHEAD-QF');
    const sfPlayerMatchId = aheadAfterQf.activeLiveMatch!.fixtureId;
    const aheadAfterSf = winLiveIntl(deepClone(aheadAfterQf), 'R21-AHEAD-SF');

    const crossSnap = deepClone(baseQf);
    crossSnap.world.internationalTournament = deepClone(aheadAfterSf.pendingInternationalTournament!);
    crossSnap.weekContext!.completedFixtureIds = [sfPlayerMatchId];

    expect(() => importSaveFromJson(exportSaveToJson(crossSnap))).toThrow();
    crossSnap.saveId = trackSaveId('r21_p1_01_ahead_world');
    await saveGameSlot(crossSnap);
    let loadedCross = (await loadGameSlot(crossSnap.saveId))!;
    expect(loadedCross.weekContext?.completedFixtureIds).not.toContain(sfPlayerMatchId);
    expect(normalizeLoadedGameState(deepClone(loadedCross))).toEqual(loadedCross);
    expect(() => importSaveFromJson(exportSaveToJson(loadedCross))).not.toThrow();

    // Full progression through QF -> SF -> Final from reimported state increments caps cleanly (+3)
    const startCaps = loadedCross.player.nationalTeamCaps;
    loadedCross = importSaveFromJson(exportSaveToJson(winLiveIntl(loadedCross, 'R21-QF')));
    expect(loadedCross.player.nationalTeamCaps).toBe(startCaps + 1);
    loadedCross = importSaveFromJson(exportSaveToJson(winLiveIntl(loadedCross, 'R21-SF')));
    expect(loadedCross.player.nationalTeamCaps).toBe(startCaps + 2);
    loadedCross = importSaveFromJson(exportSaveToJson(winLiveIntl(loadedCross, 'R21-FIN')));
    expect(loadedCross.player.nationalTeamCaps).toBe(startCaps + 3);

    // 2. R21-P1-02: Duplicate club fixture IDs (different opponent inserted before live fixture)
    const dupClub = makeClubLiveScenario('R21-P1-02');
    const liveId = dupClub.activeLiveMatch!.fixtureId;
    const origIdx = dupClub.fixtures.findIndex((f) => f.id === liveId);
    expect(origIdx).toBeGreaterThanOrEqual(0);
    const otherFixture = deepClone(dupClub.fixtures.find((f) => f.id !== liveId)!);
    otherFixture.id = liveId;
    otherFixture.played = false;
    dupClub.fixtures.unshift(otherFixture);

    expect(() => importSaveFromJson(exportSaveToJson(dupClub))).toThrow();
    dupClub.saveId = trackSaveId('r21_p1_02_dup_club');
    await saveGameSlot(dupClub);
    const loadedDup = (await loadGameSlot(dupClub.saveId))!;
    expect(loadedDup.activeLiveMatch).toBeNull();
    const idsAfter = loadedDup.fixtures.map((f) => f.id);
    expect(new Set(idsAfter).size).toBe(idsAfter.length);
    expect(normalizeLoadedGameState(deepClone(loadedDup))).toEqual(loadedDup);
    expect(() => importSaveFromJson(exportSaveToJson(loadedDup))).not.toThrow();

    // 3. R21-P1-03: Malformed WeekContext accounting (missing matchLoad & { toString: null }) & schedulerBudget
    for (const [label, mutator] of [
      ['missing_matchLoad', (wc: Record<string, unknown>) => { delete wc.matchLoad; }],
      ['object_matchLoad', (wc: Record<string, unknown>) => { wc.matchLoad = { toString: null }; }],
      ['nan_matchMinutes', (wc: Record<string, unknown>) => { wc.matchMinutes = Number.NaN; }],
      ['bad_trainingSettled', (wc: Record<string, unknown>) => { wc.trainingSettled = 'yes'; }],
    ] as const) {
      const badWc = deepClone(baseQf);
      mutator(badWc.weekContext as unknown as Record<string, unknown>);
      expect(() => importSaveFromJson(exportSaveToJson(badWc)), label).toThrow();

      badWc.saveId = trackSaveId(`r21_p1_03_${label}`);
      await saveGameSlot(badWc);
      const loadedWc = (await loadGameSlot(badWc.saveId))!;
      expect(Number.isFinite(loadedWc.weekContext?.matchLoad)).toBe(true);
      expect(Number.isFinite(loadedWc.weekContext?.matchMinutes)).toBe(true);
      expect(Number.isFinite(loadedWc.weekContext?.injectionExposure)).toBe(true);
      expect(typeof loadedWc.weekContext?.trainingSettled).toBe('boolean');
      expect(normalizeLoadedGameState(deepClone(loadedWc))).toEqual(loadedWc);
      expect(() => importSaveFromJson(exportSaveToJson(loadedWc))).not.toThrow();

      // Real controller settlement succeeds with finite matchLoad & no TypeError!
      const settled = winLiveIntl(loadedWc, `R21-WC-${label}`);
      expect(Number.isFinite(settled.weekContext?.matchLoad)).toBe(true);
      expect(settled.weekContext!.matchLoad).toBeGreaterThanOrEqual(0);
    }

    // Companion schedulerBudget guard
    const badSb = deepClone(baseQf);
    (badSb.schedulerBudget as unknown as Record<string, unknown>).aTierStopsUsed = { toString: null };
    expect(() => importSaveFromJson(exportSaveToJson(badSb))).toThrow();
    badSb.saveId = trackSaveId('r21_p1_03_sb');
    await saveGameSlot(badSb);
    const loadedSb = (await loadGameSlot(badSb.saveId))!;
    expect(loadedSb.schedulerBudget?.aTierStopsUsed).toBe(0);
    expect(normalizeLoadedGameState(deepClone(loadedSb))).toEqual(loadedSb);
    expect(() => importSaveFromJson(exportSaveToJson(loadedSb))).not.toThrow();
  });

  it('R22-P1-01 & R22-P2-01: pre-filter duplicate fixture ambiguity, mismatched club live opponent, and integer calendar validation', async () => {
    // 1. R22-P1-01 Vector A: Pre-filter duplicate ID where original live fixture is corrupted (missing importance)
    // and another unplayed opponent fixture shares its ID -> MUST discard live checkpoint on load (never settle wrong opponent!)
    const baseClub = makeClubLiveScenario('R22-PREFILTER');
    const liveId = baseClub.activeLiveMatch!.fixtureId;
    const origIdx = baseClub.fixtures.findIndex((f) => f.id === liveId);
    const otherIdx = baseClub.fixtures.findIndex(
      (f) => f.id !== liveId && !f.played && f.opponentName !== baseClub.fixtures[origIdx].opponentName,
    );
    expect(origIdx).toBeGreaterThanOrEqual(0);
    expect(otherIdx).toBeGreaterThanOrEqual(0);

    const preFilterCorrupt = deepClone(baseClub);
    preFilterCorrupt.fixtures[otherIdx].id = liveId;
    delete (preFilterCorrupt.fixtures[origIdx] as unknown as Record<string, unknown>).importance;
    expect(() => importSaveFromJson(exportSaveToJson(preFilterCorrupt))).toThrow();

    preFilterCorrupt.saveId = trackSaveId('r22_p1_01_prefilter');
    await saveGameSlot(preFilterCorrupt);
    const loadedPre = (await loadGameSlot(preFilterCorrupt.saveId))!;
    expect(loadedPre.activeLiveMatch).toBeNull();
    // Unrelated opponent fixture remains unplayed!
    expect(loadedPre.fixtures.find((f) => f.id === liveId)?.played).toBe(false);
    expect(normalizeLoadedGameState(deepClone(loadedPre))).toEqual(loadedPre);
    expect(() => importSaveFromJson(exportSaveToJson(loadedPre))).not.toThrow();

    // 2. R22-P1-01 Vector B: Unique remaining fixture ID with contradictory embedded opponent (home/away mismatch)
    // MUST be rejected on import AND discarded on load!
    const mismatchedClub = deepClone(baseClub);
    const wrongOppFixture = deepClone(baseClub.fixtures[otherIdx]);
    wrongOppFixture.id = liveId;
    wrongOppFixture.played = false;
    mismatchedClub.fixtures[origIdx] = wrongOppFixture;
    mismatchedClub.fixtures.splice(otherIdx, 1);

    expect(() => importSaveFromJson(exportSaveToJson(mismatchedClub))).toThrow();
    mismatchedClub.saveId = trackSaveId('r22_p1_01_mismatch');
    await saveGameSlot(mismatchedClub);
    const loadedMismatch = (await loadGameSlot(mismatchedClub.saveId))!;
    expect(loadedMismatch.activeLiveMatch).toBeNull();
    expect(loadedMismatch.fixtures.find((f) => f.id === liveId)?.played).toBe(false);
    expect(normalizeLoadedGameState(deepClone(loadedMismatch))).toEqual(loadedMismatch);
    expect(() => importSaveFromJson(exportSaveToJson(loadedMismatch))).not.toThrow();

    // 3. R22-P2-01: Integer calendar bounds on WeekContext & SchedulerBudget
    const calCases: Array<[string, (s: GameState) => void]> = [
      ['wc_neg_season', (s) => { s.weekContext!.season = -1; }],
      ['wc_frac_season', (s) => { s.weekContext!.season = 2025.5; }],
      ['wc_frac_week', (s) => { s.weekContext!.week = 6.5; }],
      ['wc_zero_week', (s) => { s.weekContext!.week = 0; }],
      ['sb_neg_season', (s) => { s.schedulerBudget!.season = -1; }],
      ['sb_frac_season', (s) => { s.schedulerBudget!.season = 2025.25; }],
      ['sb_frac_stops', (s) => { s.schedulerBudget!.aTierStopsUsed = 1.5; }],
    ];
    for (const [label, mutate] of calCases) {
      const s = makeBaseScenario(`R22-CAL-${label}`);
      mutate(s);
      expect(() => importSaveFromJson(exportSaveToJson(s)), label).toThrow();
      s.saveId = trackSaveId(`r22_p2_01_${label}`);
      await saveGameSlot(s);
      const loaded = (await loadGameSlot(s.saveId))!;
      expect(Number.isInteger(loaded.weekContext?.season)).toBe(true);
      expect(loaded.weekContext!.season).toBeGreaterThanOrEqual(1950);
      expect(Number.isInteger(loaded.weekContext?.week)).toBe(true);
      expect(loaded.weekContext!.week).toBeGreaterThanOrEqual(1);
      expect(loaded.weekContext!.week).toBeLessThanOrEqual(52);
      expect(Number.isInteger(loaded.schedulerBudget?.season)).toBe(true);
      expect(loaded.schedulerBudget!.season).toBeGreaterThanOrEqual(1950);
      expect(Number.isInteger(loaded.schedulerBudget?.aTierStopsUsed)).toBe(true);
      expect(normalizeLoadedGameState(deepClone(loaded))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded))).not.toThrow();
    }
  });

  it('R23-P1-01 & R23-P2-01: root calendar validation/repair & bounded scheduler historical markers survive advancement and reimport', async () => {
    // 1. R23-P1-01: Fractional root week (6.5) & simultaneous root + nested corruption
    const base = makeBaseScenario('R23-ROOT-CAL');
    base.autoStop.stopOnKeyMatch = false;
    base.autoStop.stopOnStoryEvent = false;
    base.autoStop.stopOnHighAcwrOrInjury = false;
    base.autoStop.stopOnTransferOrContract = false;

    const fracRoot = deepClone(base);
    fracRoot.week = 6.5;
    expect(() => importSaveFromJson(exportSaveToJson(fracRoot))).toThrow();

    // Simultaneous root + nested invalid calendar corruption -> load establishes authoritative integer calendar
    const bothBad = deepClone(base);
    bothBad.season = -1;
    bothBad.week = 6.5;
    bothBad.weekContext!.season = -5;
    bothBad.weekContext!.week = 99.5;
    bothBad.schedulerBudget!.season = 0;
    expect(() => importSaveFromJson(exportSaveToJson(bothBad))).toThrow();

    bothBad.saveId = trackSaveId('r23_p1_01_both_bad');
    await saveGameSlot(bothBad);
    const loadedBoth = (await loadGameSlot(bothBad.saveId))!;
    expect(Number.isInteger(loadedBoth.season)).toBe(true);
    expect(loadedBoth.season).toBeGreaterThanOrEqual(1950);
    expect(loadedBoth.season).toBeLessThanOrEqual(2200);
    expect(Number.isInteger(loadedBoth.week)).toBe(true);
    expect(loadedBoth.week).toBe(6);
    expect(loadedBoth.weekContext?.season).toBe(loadedBoth.season);
    expect(loadedBoth.weekContext?.week).toBe(6);
    expect(loadedBoth.schedulerBudget?.season).toBe(loadedBoth.season);
    expect(normalizeLoadedGameState(deepClone(loadedBoth))).toEqual(loadedBoth);
    expect(() => importSaveFromJson(exportSaveToJson(loadedBoth))).not.toThrow();

    // Advance 4 weeks on repaired fractional-root save -> integer weeks, no skipped unplayed fixtures, reimportable!
    const fracLoad = deepClone(base);
    fracLoad.week = fracLoad.week + 0.5;
    fracLoad.weekContext!.week = fracLoad.week;
    fracLoad.saveId = trackSaveId('r23_p1_01_adv');
    await saveGameSlot(fracLoad);
    let cur = (await loadGameSlot(fracLoad.saveId))!;
    expect(Number.isInteger(cur.week)).toBe(true);
    for (let step = 0; step < 4; step += 1) {
      const res = advanceOneWeek(cur);
      cur = res.state;
      expect(Number.isInteger(cur.week)).toBe(true);
      expect(cur.week).toBeGreaterThanOrEqual(1);
      expect(cur.week).toBeLessThanOrEqual(52);
      // Every past fixture strictly before current week was played (none skipped due to .5 week!)
      const skipped = cur.fixtures.filter(
        (f) => f.season === cur.season && f.week < cur.week && !f.played,
      );
      expect(skipped).toEqual([]);
      // Re-export & re-import succeeds after every step!
      cur = importSaveFromJson(exportSaveToJson(cur));
    }

    // 2. R23-P2-01: Scheduler historical markers reject impossible values (9999 / 0 / -2) while preserving sentinels (-99 / -1)
    const validSentinels = deepClone(base);
    validSentinels.schedulerBudget!.lastATierStopWeek = -99;
    validSentinels.schedulerBudget!.lastHighAcwrAlertWeek = -99;
    validSentinels.schedulerBudget!.lastContractAlertSeason = -1;
    expect(() => importSaveFromJson(exportSaveToJson(validSentinels))).not.toThrow();

    const markerCases: Array<[string, (s: GameState) => void]> = [
      ['atier_9999', (s) => { s.schedulerBudget!.lastATierStopWeek = 9999; }],
      ['atier_0', (s) => { s.schedulerBudget!.lastATierStopWeek = 0; }],
      ['acwr_9999', (s) => { s.schedulerBudget!.lastHighAcwrAlertWeek = 9999; }],
      ['acwr_neg2', (s) => { s.schedulerBudget!.lastHighAcwrAlertWeek = -2; }],
      ['contract_9999', (s) => { s.schedulerBudget!.lastContractAlertSeason = 9999; }],
      ['contract_0', (s) => { s.schedulerBudget!.lastContractAlertSeason = 0; }],
    ];
    for (const [label, mutate] of markerCases) {
      const m = deepClone(base);
      mutate(m);
      expect(() => importSaveFromJson(exportSaveToJson(m)), label).toThrow();
      m.saveId = trackSaveId(`r23_p2_01_${label}`);
      await saveGameSlot(m);
      const loadedM = (await loadGameSlot(m.saveId))!;
      expect(
        loadedM.schedulerBudget!.lastATierStopWeek === -99 ||
          (loadedM.schedulerBudget!.lastATierStopWeek >= 1 &&
            loadedM.schedulerBudget!.lastATierStopWeek <= 52),
      ).toBe(true);
      expect(
        loadedM.schedulerBudget!.lastHighAcwrAlertWeek === -99 ||
          (loadedM.schedulerBudget!.lastHighAcwrAlertWeek >= 1 &&
            loadedM.schedulerBudget!.lastHighAcwrAlertWeek <= 52),
      ).toBe(true);
      expect(
        loadedM.schedulerBudget!.lastContractAlertSeason === -1 ||
          (loadedM.schedulerBudget!.lastContractAlertSeason >= 1950 &&
            loadedM.schedulerBudget!.lastContractAlertSeason <= 2200),
      ).toBe(true);
      expect(normalizeLoadedGameState(deepClone(loadedM))).toEqual(loadedM);
      expect(() => importSaveFromJson(exportSaveToJson(loadedM))).not.toThrow();
    }
  });

  it('R24-P1-01 & R24-P2-01: conflicting weekContext (week 7) never overrides floored fractional root (6.5) & high-season rollover (2200->2201) round-trips cleanly', async () => {
    // 1. R24-P1-01: Real mid-career playtest save (2029 W6 with unplayed Real Madrid vs Barcelona)
    // Root week = 6.5, conflicting valid weekContext.week = 7 -> MUST recover week 6, reconcile
    // weekContext cleanly without carrying week-7 data, and leave 0 skipped fixtures across 4 advances!
    const midSavePath = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
    const midRaw = readFileSync(midSavePath, 'utf-8');
    const mid = importSaveFromJson(midRaw);
    expect(mid.week).toBe(6);
    const w6Fixture = mid.fixtures.find((f) => f.season === mid.season && f.week === 6 && !f.played);
    expect(w6Fixture).toBeDefined();

    const conflict = deepClone(mid);
    conflict.autoStop.stopOnKeyMatch = false;
    conflict.autoStop.stopOnStoryEvent = false;
    conflict.autoStop.stopOnHighAcwrOrInjury = false;
    conflict.autoStop.stopOnTransferOrContract = false;
    conflict.week = 6.5;
    conflict.weekContext = {
      season: conflict.season,
      week: 7,
      completedFixtureIds: ['fx_stale_other_week'],
      matchLoad: 42,
      matchMinutes: 90,
      injectionExposure: 1,
      trainingSettled: true,
    };
    expect(() => importSaveFromJson(exportSaveToJson(conflict))).toThrow();

    conflict.saveId = trackSaveId('r24_p1_01_conflict_wc');
    await saveGameSlot(conflict);
    let cur = (await loadGameSlot(conflict.saveId))!;
    expect(cur.week).toBe(6);
    expect(cur.weekContext?.week).toBe(6);
    expect(cur.weekContext?.completedFixtureIds).toEqual([]);
    expect(cur.weekContext?.matchLoad).toBe(0);
    expect(cur.weekContext?.trainingSettled).toBe(false);
    expect(normalizeLoadedGameState(deepClone(cur))).toEqual(cur);
    cur = importSaveFromJson(exportSaveToJson(cur));

    for (let step = 0; step < 4; step += 1) {
      cur = advanceOneWeek(cur).state;
      const skipped = cur.fixtures.filter(
        (f) => f.season === cur.season && f.week < cur.week && !f.played,
      );
      expect(skipped).toEqual([]);
      cur = importSaveFromJson(exportSaveToJson(cur));
    }
    expect(cur.fixtures.find((f) => f.id === w6Fixture!.id)?.played).toBe(true);

    // 2. R24-P2-01: High-season rollover (2200 W52 -> season_end -> acknowledgeSeasonSummary -> 2201) round-trips cleanly!
    const highSeason = makeBaseScenario('R24-SEASON-2200');
    highSeason.season = 2200;
    highSeason.week = 52;
    highSeason.fixtures = highSeason.fixtures.map((f) => ({
      ...f,
      season: 2200,
      played: true,
    }));
    highSeason.weekContext = {
      season: 2200,
      week: 52,
      completedFixtureIds: [],
      matchLoad: 0,
      matchMinutes: 0,
      injectionExposure: 0,
      trainingSettled: false,
    };
    highSeason.schedulerBudget = {
      season: 2200,
      aTierStopsUsed: 0,
      aTierBudgetMax: 7,
      lastATierStopWeek: -99,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    };
    highSeason.pendingInternationalTournament = null;
    highSeason.world.internationalTournament = null;

    const imported2200 = importSaveFromJson(exportSaveToJson(highSeason));
    const endRes = advanceOneWeek(imported2200);
    expect(endRes.stopReason).toBe('season_end');
    const summaryImported = importSaveFromJson(exportSaveToJson(endRes.state));
    const rolledOver = acknowledgeSeasonSummary(summaryImported);
    expect(rolledOver.season).toBe(2201);
    const reimported2201 = importSaveFromJson(exportSaveToJson(rolledOver));
    expect(reimported2201.season).toBe(2201);
  });

  it('R25-P1-01: fractional nested weekContext (7.5 / 2029.5) resets stale matchLoad & trainingSettled so ACWR and training settlement match clean control', async () => {
    const midSavePath = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
    const clean = importSaveFromJson(readFileSync(midSavePath, 'utf-8'));
    clean.autoStop.stopOnKeyMatch = false;
    clean.autoStop.stopOnStoryEvent = false;
    clean.autoStop.stopOnHighAcwrOrInjury = false;
    clean.autoStop.stopOnTransferOrContract = false;
    const cleanNext = advanceOneWeek(deepClone(clean)).state;

    for (const [label, patch] of [
      ['frac_week_7_5', { week: 7.5 }],
      ['frac_season_2029_5', { season: 2029.5 }],
      ['missing_week', { week: undefined }],
    ] as const) {
      const dirty = deepClone(clean);
      dirty.weekContext = {
        season: ('season' in patch ? patch.season : dirty.season) as number,
        week: ('week' in patch ? patch.week : dirty.week) as number,
        completedFixtureIds: ['fx_stale_frac_week'],
        matchLoad: 42,
        matchMinutes: 90,
        injectionExposure: 1,
        trainingSettled: true,
      };
      expect(() => importSaveFromJson(exportSaveToJson(dirty)), label).toThrow();

      dirty.saveId = trackSaveId(`r25_p1_01_${label}`);
      await saveGameSlot(dirty);
      const loaded = (await loadGameSlot(dirty.saveId))!;
      expect(loaded.week).toBe(clean.week);
      expect(loaded.weekContext?.season).toBe(clean.season);
      expect(loaded.weekContext?.week).toBe(clean.week);
      expect(loaded.weekContext?.matchLoad).toBe(0);
      expect(loaded.weekContext?.matchMinutes).toBe(0);
      expect(loaded.weekContext?.injectionExposure).toBe(0);
      expect(loaded.weekContext?.trainingSettled).toBe(false);
      expect(loaded.weekContext?.completedFixtureIds).toEqual([]);
      expect(normalizeLoadedGameState(deepClone(loaded))).toEqual(loaded);
      expect(() => importSaveFromJson(exportSaveToJson(loaded))).not.toThrow();

      // Advance one week -> acute load, ACWR & training settlement match clean control bit-for-bit!
      const next = advanceOneWeek(loaded).state;
      expect(next.player.medical.acuteLoad7d).toBe(cleanNext.player.medical.acuteLoad7d);
      expect(next.player.medical.acwr).toBe(cleanNext.player.medical.acwr);
      expect(next.player.attributes).toEqual(cleanNext.player.attributes);
    }
  });

  it('R26-P1-01: mismatched schedulerBudget.season performs complete reset (lastContractAlertSeason=-1, aTierBudgetMax=7) preserving W28 contract_warning & Balanced story pauses', async () => {
    const midSavePath = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
    const mid = importSaveFromJson(readFileSync(midSavePath, 'utf-8'));

    // 1. Behavioral test A: W27 -> W28 expiring contract warning MUST NOT be suppressed by stale lastContractAlertSeason
    const makeExpiringW27 = (): GameState => {
      const s = deepClone(mid);
      s.week = 27;
      s.weekContext = {
        season: s.season,
        week: 27,
        completedFixtureIds: [],
        matchLoad: 0,
        matchMinutes: 0,
        injectionExposure: 0,
        trainingSettled: false,
      };
      s.player.contract.endSeason = s.season;
      s.player.preSignedContract = null;
      s.player.reputation = 15;
      s.player.ovr = 50;
      s.player.currentSeasonStats.appearances = 0;
      s.pendingOffers = [];
      s.negotiationCooldowns = Object.fromEntries(
        Object.keys(s.world.clubs).map((id) => [id, s.season * 100 + 52]),
      );
      s.pendingEvent = null;
      s.activeLiveMatch = null;
      s.fixtures = s.fixtures.map((f) => (f.week <= 28 ? { ...f, played: true } : f));
      s.autoStop = {
        ...s.autoStop,
        preset: 'balanced',
        stopOnKeyMatch: false,
        stopOnHighAcwrOrInjury: false,
        stopOnStoryEvent: false,
        stopOnTransferOrContract: true,
        stopOnTransferWindow: false,
        stopOnMonthEnd: false,
      };
      return s;
    };

    const cleanW27 = makeExpiringW27();
    cleanW27.schedulerBudget = {
      season: cleanW27.season,
      aTierStopsUsed: 0,
      aTierBudgetMax: 7,
      lastATierStopWeek: -99,
      keyMatchesPausedUsed: 0,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    };
    const cleanW28Res = advanceOneWeek(cleanW27);
    expect(cleanW28Res.stopReason).toBe('contract_warning');

    const dirtyW27 = makeExpiringW27();
    dirtyW27.schedulerBudget = {
      season: dirtyW27.season - 1, // mismatched prior season (2028 vs 2029)
      aTierStopsUsed: 5,
      aTierBudgetMax: 7,
      lastATierStopWeek: 26,
      keyMatchesPausedUsed: 4,
      lastHighAcwrAlertWeek: 26,
      lastContractAlertSeason: dirtyW27.season, // stale marker matching current season
    };
    // Both import & load normalize cleanly and reset lastContractAlertSeason to -1
    const importedW27 = importSaveFromJson(exportSaveToJson(dirtyW27));
    expect(importedW27.schedulerBudget?.season).toBe(dirtyW27.season);
    expect(importedW27.schedulerBudget?.lastContractAlertSeason).toBe(-1);
    expect(importedW27.schedulerBudget?.aTierBudgetMax).toBe(7);
    expect(advanceOneWeek(importedW27).stopReason).toBe('contract_warning');

    dirtyW27.saveId = trackSaveId('r26_p1_01_w27');
    await saveGameSlot(dirtyW27);
    const loadedW27 = (await loadGameSlot(dirtyW27.saveId))!;
    expect(loadedW27.schedulerBudget?.lastContractAlertSeason).toBe(-1);
    expect(advanceOneWeek(loadedW27).stopReason).toBe('contract_warning');

    // 2. Behavioral test B: aTierBudgetMax=0 rejected on import & reset to 7 on mismatched-season load,
    // preserving Balanced A-tier story pauses!
    const makeStoryRun = (): GameState => {
      const s = deepClone(mid);
      s.autoStop = {
        ...s.autoStop,
        preset: 'balanced',
        stopOnKeyMatch: false,
        stopOnHighAcwrOrInjury: false,
        stopOnTransferOrContract: false,
        stopOnStoryEvent: true,
        stopOnTransferWindow: false,
        stopOnMonthEnd: false,
      };
      return s;
    };
    const findFirstStoryPause = (
      start: GameState,
    ): { week: number; eventId: string; aTierDelta: number } | null => {
      let cur = deepClone(start);
      const initialATier = cur.schedulerBudget?.aTierStopsUsed ?? 0;
      for (let i = 0; i < 30; i += 1) {
        const r = advanceOneWeek(cur);
        cur = r.state;
        if (r.stopReason === 'story_event') {
          return {
            week: cur.week,
            eventId: cur.pendingEvent?.id ?? '',
            aTierDelta: (cur.schedulerBudget?.aTierStopsUsed ?? 0) - initialATier,
          };
        }
        if (r.stopReason === 'season_end') break;
      }
      return null;
    };
    const cleanStory = makeStoryRun();
    const cleanPause = findFirstStoryPause(cleanStory);
    expect(cleanPause).not.toBeNull();
    expect(cleanPause!.aTierDelta).toBe(1);

    const dirtyStory = makeStoryRun();
    dirtyStory.schedulerBudget = {
      season: dirtyStory.season - 1,
      aTierStopsUsed: 0,
      aTierBudgetMax: 0,
      lastATierStopWeek: -99,
      lastHighAcwrAlertWeek: -99,
      lastContractAlertSeason: -1,
    };
    expect(() => importSaveFromJson(exportSaveToJson(dirtyStory))).toThrow();

    dirtyStory.saveId = trackSaveId('r26_p1_01_story');
    await saveGameSlot(dirtyStory);
    const loadedStory = (await loadGameSlot(dirtyStory.saveId))!;
    expect(loadedStory.schedulerBudget?.season).toBe(dirtyStory.season);
    expect(loadedStory.schedulerBudget?.aTierBudgetMax).toBe(7);
    expect(normalizeLoadedGameState(deepClone(loadedStory))).toEqual(loadedStory);
    expect(() => importSaveFromJson(exportSaveToJson(loadedStory))).not.toThrow();
    const loadedPause = findFirstStoryPause(loadedStory);
    expect(loadedPause).toEqual(cleanPause);
  });

  it('R27-P1-01 & R27-P2-01: future-dated same-season scheduler cooldowns (lastATierStopWeek & lastHighAcwrAlertWeek) are rejected on import, repaired on load, and preserve A-tier pauses & high-ACWR alerts', async () => {
    const midSavePath = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
    const mid = importSaveFromJson(readFileSync(midSavePath, 'utf-8'));

    // 1. Valid historical same-season markers (<= state.week) & sentinels (-99) & mismatched-season markers remain accepted
    const validHist = deepClone(mid);
    const expectedHistATier = Math.max(1, validHist.week - 1);
    const expectedHistAcwr = validHist.week;
    validHist.schedulerBudget!.lastATierStopWeek = expectedHistATier;
    validHist.schedulerBudget!.lastHighAcwrAlertWeek = expectedHistAcwr;
    const importedValidHist = importSaveFromJson(exportSaveToJson(validHist));
    expect(importedValidHist.schedulerBudget?.lastATierStopWeek).toBe(expectedHistATier);
    expect(importedValidHist.schedulerBudget?.lastHighAcwrAlertWeek).toBe(expectedHistAcwr);

    const validMismatched = deepClone(mid);
    validMismatched.schedulerBudget!.season = validMismatched.season - 1;
    validMismatched.schedulerBudget!.lastATierStopWeek = 50;
    validMismatched.schedulerBudget!.lastHighAcwrAlertWeek = 50;
    const importedMismatched = importSaveFromJson(exportSaveToJson(validMismatched));
    expect(importedMismatched.schedulerBudget?.season).toBe(validMismatched.season);
    expect(importedMismatched.schedulerBudget?.lastATierStopWeek).toBe(-99);
    expect(importedMismatched.schedulerBudget?.lastHighAcwrAlertWeek).toBe(-99);

    // 2. Behavioral test A: future lastATierStopWeek = 52 on W6 MUST be rejected on import,
    // repaired to -99 on load, and reproduce the exact clean A-tier story pause (week, eventId, aTierStopsUsed+1)!
    const makeStoryBase = (): GameState => {
      const s = deepClone(mid);
      s.autoStop = {
        ...s.autoStop,
        preset: 'balanced',
        stopOnKeyMatch: false,
        stopOnHighAcwrOrInjury: false,
        stopOnTransferOrContract: false,
        stopOnStoryEvent: true,
        stopOnTransferWindow: false,
        stopOnMonthEnd: false,
      };
      return s;
    };
    const runUntilATierStory = (start: GameState) => {
      let cur = deepClone(start);
      const beforeStops = cur.schedulerBudget?.aTierStopsUsed ?? 0;
      for (let i = 0; i < 30; i += 1) {
        const r = advanceOneWeek(cur);
        cur = r.state;
        if (r.stopReason === 'story_event') {
          return {
            week: cur.week,
            eventId: cur.pendingEvent?.id ?? '',
            aTierDelta: (cur.schedulerBudget?.aTierStopsUsed ?? 0) - beforeStops,
          };
        }
        if (r.stopReason === 'season_end') break;
      }
      return null;
    };

    const cleanStoryRes = runUntilATierStory(makeStoryBase());
    expect(cleanStoryRes).not.toBeNull();
    expect(cleanStoryRes!.aTierDelta).toBe(1);

    const futureStory = makeStoryBase();
    futureStory.schedulerBudget!.lastATierStopWeek = 52;
    expect(() => importSaveFromJson(exportSaveToJson(futureStory))).toThrow();

    futureStory.saveId = trackSaveId('r27_p1_01_future_atier');
    await saveGameSlot(futureStory);
    const loadedFutureStory = (await loadGameSlot(futureStory.saveId))!;
    expect(loadedFutureStory.schedulerBudget?.lastATierStopWeek).toBe(-99);
    expect(normalizeLoadedGameState(deepClone(loadedFutureStory))).toEqual(loadedFutureStory);
    expect(() => importSaveFromJson(exportSaveToJson(loadedFutureStory))).not.toThrow();
    expect(runUntilATierStory(loadedFutureStory)).toEqual(cleanStoryRes);

    // 3. Behavioral test B: future lastHighAcwrAlertWeek = 52 on W6 MUST be rejected on import,
    // repaired to -99 on load, and preserve non-escalated high_acwr medical alert identically to clean control!
    const makeHighAcwrBase = (): GameState => {
      const s = deepClone(mid);
      s.autoStop = {
        ...s.autoStop,
        preset: 'balanced',
        stopOnKeyMatch: false,
        stopOnStoryEvent: false,
        stopOnTransferOrContract: false,
        stopOnHighAcwrOrInjury: true,
        stopOnTransferWindow: false,
        stopOnMonthEnd: false,
      };
      s.player.medical.activeInjury = null;
      s.player.medical.condition = 95;
      s.player.medical.weeklyLoadHistory = [20, 20, 20, 20];
      s.player.medical.chronicLoad28d = 20;
      s.player.medical.acuteLoad7d = 20;
      s.player.medical.acwr = 1.0;
      s.fixtures = s.fixtures.map((f) => (f.week <= s.week + 1 ? { ...f, played: true } : f));
      s.schedulerBudget!.lastHighAcwrAlertWeek = -99;
      return s;
    };

    const cleanAcwrRes = advanceOneWeek(makeHighAcwrBase());
    expect(cleanAcwrRes.stopReason).toBe('high_acwr');
    expect(cleanAcwrRes.state.player.medical.acwr).toBeGreaterThanOrEqual(1.45);
    expect(cleanAcwrRes.state.player.medical.acwr).toBeLessThan(1.65);

    const futureAcwr = makeHighAcwrBase();
    futureAcwr.schedulerBudget!.lastHighAcwrAlertWeek = 52;
    expect(() => importSaveFromJson(exportSaveToJson(futureAcwr))).toThrow();

    futureAcwr.saveId = trackSaveId('r27_p1_01_future_acwr');
    await saveGameSlot(futureAcwr);
    const loadedFutureAcwr = (await loadGameSlot(futureAcwr.saveId))!;
    expect(loadedFutureAcwr.schedulerBudget?.lastHighAcwrAlertWeek).toBe(-99);
    expect(normalizeLoadedGameState(deepClone(loadedFutureAcwr))).toEqual(loadedFutureAcwr);
    expect(() => importSaveFromJson(exportSaveToJson(loadedFutureAcwr))).not.toThrow();
    const repairedAcwrRes = advanceOneWeek(loadedFutureAcwr);
    expect(repairedAcwrRes.stopReason).toBe('high_acwr');
    expect(repairedAcwrRes.state.player.medical.acwr).toBe(cleanAcwrRes.state.player.medical.acwr);
    expect(repairedAcwrRes.state.schedulerBudget?.lastHighAcwrAlertWeek).toBe(
      cleanAcwrRes.state.schedulerBudget?.lastHighAcwrAlertWeek,
    );
  });
});
