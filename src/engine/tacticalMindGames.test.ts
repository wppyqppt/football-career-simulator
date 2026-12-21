import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Rebind Zustand v5 server snapshot to live store state for React 19 SSR assertions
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
import { StealthTableView } from '../components/common/StealthTableView';
import { useGameStore } from '../store/useGameStore';
import { COUNTRIES_MAP } from '../data/countries';
import { probabilityToQualitativeOdds } from './constants';
import { SeededRNG } from './prng';
import { createGameStateFromDraft, createInitialCreationDraft } from './scoutAndCreation';
import {
  LATE_FATIGUE_REOPEN_MINUTE,
  MAX_MIND_GAME_COUNTER,
  MAX_TACTICAL_MEMORY_ENTRIES,
  TACTICAL_PATTERN_IDS,
  buildCounterFeintChoice,
  buildMindGameContextClue,
  buildMindGameDebriefSentence,
  classifyChoicePattern,
  createEmptyTacticalMemory,
  evaluateMindGameModifier,
  getMindGameHudSummary,
  isCounterPattern,
  updateTacticalMemoryAfterChoice,
} from './tacticalMindGames';
import {
  composeTacticalDebrief,
  finishLiveMatchImmediately,
  initLiveMatch,
  resolveKeyMomentChoice,
  stepLiveMatch,
  type LiveMatchParams,
} from './matchEngine';
import {
  TACTICAL_PATTERN_SET,
  isValidKeyMomentChoice,
  isValidKeyMomentPrompt,
  isValidMatchTacticalMemory,
  sanitizePersistedFieldsOnLoad,
  validateSavePayloadForImport,
} from '../storage/saveSchema';
import { exportSaveToJson, importSaveFromJson } from '../storage/saveDb';
import type {
  CoreAttributes,
  GameState,
  KeyMomentChoice,
  LiveMatchState,
  MatchTacticalMemory,
  Position,
  PositionGroup,
  TacticalPatternId,
} from './types';

const SAMPLE_ATTRS: CoreAttributes = {
  pace: 82,
  shooting: 84,
  passing: 80,
  dribbling: 83,
  defending: 78,
  physical: 79,
};

const SAMPLE_PLAYER_MINI = {
  mental: {
    composure: 82,
    workRate: 80,
    determination: 81,
    ambition: 76,
    loyalty: 72,
    leadership: 74,
    professionalism: 84,
    temperament: 75,
  },
  preferredFoot: 'right' as const,
};

function makeChoiceStub(
  c: Omit<KeyMomentChoice, 'oddsLabel' | 'internalSuccessProb'>,
  baseProb: number,
): KeyMomentChoice {
  const clamped = Math.max(0.12, Math.min(0.92, baseProb));
  return {
    ...c,
    internalSuccessProb: clamped,
    oddsLabel: probabilityToQualitativeOdds(clamped),
  };
}

function assertFogOfWarSafe(text: string | undefined | null, label: string): void {
  if (!text) return;
  expect(text, `${label} must not contain %`).not.toContain('%');
  expect(text, `${label} must not contain probability decimals`).not.toMatch(/\b0\.\d+\b/);
  expect(text, `${label} must not leak internalSuccessProb`).not.toContain('internalSuccessProb');
  expect(text, `${label} must not leak hidden.pa`).not.toContain('hidden.pa');
  expect(text, `${label} must not contain NaN or undefined`).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]/);
}

function makeFreshGame(seed: string, position: Position = 'ST'): GameState {
  const draft = createInitialCreationDraft('modern', 2025, seed);
  draft.name = '林致远';
  draft.nationality = 'ENG';
  draft.position = position;
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  const state = createGameStateFromDraft(draft, clubId);
  // Make player a healthy locked-in starter so live matches reliably trigger key moments
  state.player.ovr = 86;
  state.player.medical.condition = 96;
  state.player.medical.activeInjury = null;
  state.player.contract.squadStatus = 'key_player';
  return state;
}

function makeLiveParams(state: GameState, seed: string): LiveMatchParams {
  const club = state.world.clubs[state.player.clubId];
  const fixture = state.fixtures.find((f) => !f.played) ?? state.fixtures[0];
  const oppId = fixture.isHome ? fixture.awayClubId : fixture.homeClubId;
  const opponent = state.world.clubs[oppId];
  const manager =
    Object.values(state.world.managers).find((m) => m.currentClubId === club.id) ??
    Object.values(state.world.managers)[0];
  const opponentManager =
    Object.values(state.world.managers).find((m) => m.currentClubId === opponent.id) ?? null;
  // Ensure fixture is a key match with 3-4 key moments
  const keyFixture = {
    ...fixture,
    isKeyMatch: true,
    importance: 1 as const,
    keyMatchReason: '联赛焦点大战',
  };
  return {
    player: structuredClone(state.player),
    club,
    opponent,
    manager,
    opponentManager,
    fixture: keyFixture,
    rng: new SeededRNG(seed),
  };
}

function stripHtmlToText(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

describe('Wave 11 Invariants (#101–#104): Tactical Mind Games (球场上的心理战)', () => {
  it('#102 classifies patterns across all 4 position groups (ATT/MID/DEF/GK) and builds symmetric counter-feints', () => {
    // Direct choice ID classification
    expect(classifyChoicePattern('curled_finesse', '终结', 'ATT')).toBe('direct_finish');
    expect(classifyChoicePattern('square_assist', '团队', 'ATT')).toBe('playmake_link');
    expect(classifyChoicePattern('round_keeper', '灵动', 'ATT')).toBe('dribble_feint');
    expect(classifyChoicePattern('edge_shot', '重炮', 'MID')).toBe('direct_finish');
    expect(classifyChoicePattern('killer_through', '大师', 'MID')).toBe('playmake_link');
    expect(classifyChoicePattern('beat_press', '灵动', 'MID')).toBe('dribble_feint');
    expect(classifyChoicePattern('sliding_tackle', '铁血', 'DEF')).toBe('aggressive_duel');
    expect(classifyChoicePattern('jockey_contain', '稳健', 'DEF')).toBe('composed_read');
    expect(classifyChoicePattern('rush_out', '激进', 'GK')).toBe('aggressive_duel');
    expect(classifyChoicePattern('hold_line', '稳健', 'GK')).toBe('composed_read');

    // Fallback styleTag classification for unknown choice IDs
    expect(classifyChoicePattern('custom_gk_charge', '激进出击', 'GK')).toBe('aggressive_duel');
    expect(classifyChoicePattern('custom_def_hold', '冷静站位', 'DEF')).toBe('composed_read');
    expect(classifyChoicePattern('custom_mid_pass', '大师组织', 'MID')).toBe('playmake_link');
    expect(classifyChoicePattern('custom_att_skill', '个人爆点', 'ATT')).toBe('dribble_feint');
    expect(classifyChoicePattern('custom_att_shot', '暴力远射', 'ATT')).toBe('direct_finish');

    // No counter-feint generated when opponent has not adapted yet
    const emptyMem = createEmptyTacticalMemory();
    expect(
      buildCounterFeintChoice({
        memory: emptyMem,
        posGroup: 'ATT',
        position: 'ST',
        attr: SAMPLE_ATTRS,
        player: SAMPLE_PLAYER_MINI,
        oppDefNorm: 0.02,
        oppAttNorm: 0.02,
        makeChoice: makeChoiceStub,
      }),
    ).toBeNull();

    // 4-position symmetric counter-feint generation matrix
    const cases: Array<{
      posGroup: PositionGroup;
      position: Position;
      anticipated: TacticalPatternId;
      expectedId: string;
    }> = [
      { posGroup: 'ATT', position: 'ST', anticipated: 'direct_finish', expectedId: 'feint_cutback' },
      { posGroup: 'ATT', position: 'LW', anticipated: 'dribble_feint', expectedId: 'feint_first_time' },
      { posGroup: 'ATT', position: 'RW', anticipated: 'playmake_link', expectedId: 'feint_solo_burst' },
      { posGroup: 'MID', position: 'CAM', anticipated: 'playmake_link', expectedId: 'feint_disguised_shot' },
      { posGroup: 'MID', position: 'CM', anticipated: 'direct_finish', expectedId: 'feint_no_look_pass' },
      { posGroup: 'MID', position: 'CDM', anticipated: 'aggressive_duel', expectedId: 'feint_bait_channel' },
      { posGroup: 'DEF', position: 'CB', anticipated: 'aggressive_duel', expectedId: 'feint_bait_channel' },
      { posGroup: 'DEF', position: 'RB', anticipated: 'composed_read', expectedId: 'feint_snap_intercept' },
      { posGroup: 'GK', position: 'GK', anticipated: 'aggressive_duel', expectedId: 'feint_bluff_rush' },
      { posGroup: 'GK', position: 'GK', anticipated: 'composed_read', expectedId: 'feint_sudden_smother' },
    ];

    for (const tc of cases) {
      const mem: MatchTacticalMemory = {
        recentPatterns: [
          { minute: 22, pattern: tc.anticipated, choiceId: 'seed_choice', succeeded: true },
        ],
        anticipatedPattern: tc.anticipated,
        adaptationLevel: 1,
        feintsSucceeded: 0,
        timesReadByOpponent: 0,
      };
      const choice = buildCounterFeintChoice({
        memory: mem,
        posGroup: tc.posGroup,
        position: tc.position,
        attr: SAMPLE_ATTRS,
        player: SAMPLE_PLAYER_MINI,
        oppDefNorm: 0.01,
        oppAttNorm: 0.01,
        makeChoice: makeChoiceStub,
      });
      expect(choice, `Expected counter-feint for ${tc.posGroup}/${tc.position}/${tc.anticipated}`).not.toBeNull();
      expect(choice!.id).toBe(tc.expectedId);
      expect(choice!.isCounterFeint).toBe(true);
      const patternOfFeint = classifyChoicePattern(choice!.id, choice!.styleTag, tc.posGroup);
      expect(isCounterPattern(tc.anticipated, patternOfFeint)).toBe(true);
    }
  });

  it('#101 & #102 executes full multi-turn adaptation -> punishment -> counter-feint reset lifecycle with bounded memory', () => {
    let mem = createEmptyTacticalMemory();
    expect(mem.adaptationLevel).toBe(0);
    expect(mem.anticipatedPattern).toBeNull();
    expect(getMindGameHudSummary(mem, 15)).toBeNull();

    // Turn 1: initial habit -> adaptationLevel = 1
    mem = updateTacticalMemoryAfterChoice(mem, {
      minute: 18,
      choiceId: 'curled_finesse',
      styleTag: '兜射',
      posGroup: 'ATT',
      succeeded: true,
      isCounterFeint: false,
      opponentName: '北伦敦联',
    });
    expect(mem.adaptationLevel).toBe(1);
    expect(mem.anticipatedPattern).toBe('direct_finish');
    expect(mem.recentPatterns).toHaveLength(1);
    expect(mem.timesReadByOpponent).toBe(0);
    expect(mem.feintsSucceeded).toBe(0);

    // Repeating same pattern before Turn 2 incurs moderate prediction penalty
    const evalLevel1Repeat = evaluateMindGameModifier(mem, 'direct_finish', 42, false);
    expect(evalLevel1Repeat.probDelta).toBeLessThan(0);
    expect(evalLevel1Repeat.isPredicted).toBe(true);
    expect(evalLevel1Repeat.mindGameTag).toBe('对手已有防备');
    expect(evalLevel1Repeat.mindGameTone).toBe('amber');

    // Turn 2: repeat direct_finish and fail -> read by opponent, escalates to adaptationLevel = 2
    mem = updateTacticalMemoryAfterChoice(mem, {
      minute: 42,
      choiceId: 'power_near_post',
      styleTag: '爆射',
      posGroup: 'ATT',
      succeeded: false,
      isCounterFeint: false,
      opponentName: '北伦敦联',
    });
    expect(mem.adaptationLevel).toBe(2);
    expect(mem.anticipatedPattern).toBe('direct_finish');
    expect(mem.timesReadByOpponent).toBe(1);
    expect(mem.recentPatterns).toHaveLength(2);

    // Repeating again at level 2 incurs steeper penalty, while explicit counter-feint grants strong bonus
    const evalLevel2Repeat = evaluateMindGameModifier(mem, 'direct_finish', 63, false);
    expect(evalLevel2Repeat.probDelta).toBeLessThan(evalLevel1Repeat.probDelta);
    expect(evalLevel2Repeat.mindGameTag).toBe('对手重点布防');
    expect(evalLevel2Repeat.mindGameTone).toBe('crimson');

    const evalLevel2Feint = evaluateMindGameModifier(mem, 'dribble_feint', 63, true);
    expect(evalLevel2Feint.probDelta).toBeGreaterThan(0);
    expect(evalLevel2Feint.isCounterFeint).toBe(true);
    expect(evalLevel2Feint.mindGameTag).toBe('假动作破局');
    expect(evalLevel2Feint.mindGameTone).toBe('emerald');

    // Turn 3: succeed with counter-feint -> feintsSucceeded += 1, adaptationLevel resets to 0
    mem = updateTacticalMemoryAfterChoice(mem, {
      minute: 63,
      choiceId: 'feint_cutback',
      styleTag: '假动作破局',
      posGroup: 'ATT',
      succeeded: true,
      isCounterFeint: true,
      opponentName: '北伦敦联',
    });
    expect(mem.feintsSucceeded).toBe(1);
    expect(mem.adaptationLevel).toBe(0);
    expect(mem.anticipatedPattern).toBeNull();
    expect(mem.recentPatterns).toHaveLength(3);
    expect(mem.recentPatterns[2].wasCounterFeint).toBe(true);

    // HUD summary after breaking opponent adaptation shows emerald status + both counters
    const postBreakHud = getMindGameHudSummary(mem, 65);
    expect(postBreakHud).not.toBeNull();
    expect(postBreakHud!.headline).toBe('已打乱对手布防');
    expect(postBreakHud!.tone).toBe('emerald');
    expect(postBreakHud!.feintsSucceeded).toBe(1);
    expect(postBreakHud!.timesReadByOpponent).toBe(1);

    // Invariant #101: bounded memory length <= 8 and counter caps <= 8
    let stressMem = createEmptyTacticalMemory();
    for (let i = 0; i < 15; i += 1) {
      stressMem = updateTacticalMemoryAfterChoice(stressMem, {
        minute: 10 + i * 5,
        choiceId: 'curled_finesse',
        styleTag: '兜射',
        posGroup: 'ATT',
        succeeded: false,
        isCounterFeint: false,
      });
    }
    expect(stressMem.recentPatterns.length).toBeLessThanOrEqual(MAX_TACTICAL_MEMORY_ENTRIES);
    expect(stressMem.timesReadByOpponent).toBeLessThanOrEqual(MAX_MIND_GAME_COUNTER);
  });

  it('#102 late-match fatigue window (minute >= 78) mitigates prediction penalty and surfaces qualitative reopening cues', () => {
    const lockedMem: MatchTacticalMemory = {
      recentPatterns: [
        { minute: 20, pattern: 'direct_finish', choiceId: 'curled_finesse', succeeded: true },
        { minute: 52, pattern: 'direct_finish', choiceId: 'power_near_post', succeeded: false },
      ],
      anticipatedPattern: 'direct_finish',
      adaptationLevel: 2,
      feintsSucceeded: 0,
      timesReadByOpponent: 1,
    };

    const beforeWindow = evaluateMindGameModifier(
      lockedMem,
      'direct_finish',
      LATE_FATIGUE_REOPEN_MINUTE - 1,
      false,
    );
    const atWindow = evaluateMindGameModifier(
      lockedMem,
      'direct_finish',
      LATE_FATIGUE_REOPEN_MINUTE,
      false,
    );
    const lateMatch = evaluateMindGameModifier(lockedMem, 'direct_finish', 88, false);

    expect(beforeWindow.lateWindowReopened).toBe(false);
    expect(beforeWindow.mindGameTag).toBe('对手重点布防');
    expect(atWindow.lateWindowReopened).toBe(true);
    expect(atWindow.mindGameTag).toBe('尾声防线松动');
    expect(atWindow.mindGameTone).toBe('sky');
    expect(Math.abs(atWindow.probDelta)).toBeLessThan(Math.abs(beforeWindow.probDelta));
    expect(lateMatch.probDelta).toBe(atWindow.probDelta);

    const lateClue = buildMindGameContextClue(lockedMem, 82, '蓝月城');
    expect(lateClue).not.toBeNull();
    expect(lateClue!.tag).toBe('体能松动窗口');
    expect(lateClue!.tone).toBe('sky');
    expect(lateClue!.text).toContain('蓝月城');

    const lateHud = getMindGameHudSummary(lockedMem, 82);
    expect(lateHud).not.toBeNull();
    expect(lateHud!.headline).toContain('防线松动');
    expect(lateHud!.tone).toBe('sky');
  });

  it('#102 enforces strict Fog of War (zero %, zero 0.x decimals, zero internalSuccessProb) across all mind-game outputs', () => {
    for (const pattern of TACTICAL_PATTERN_IDS) {
      for (const level of [0, 1, 2] as const) {
        const mem: MatchTacticalMemory = {
          recentPatterns:
            level === 0
              ? []
              : [
                  { minute: 20, pattern, choiceId: 'c1', succeeded: true },
                  { minute: 45, pattern, choiceId: 'c2', succeeded: false },
                ],
          anticipatedPattern: level === 0 ? null : pattern,
          adaptationLevel: level,
          feintsSucceeded: level === 0 ? 1 : 0,
          timesReadByOpponent: level === 2 ? 1 : 0,
          lastMindGameNote: `45' 对手开始留意你的动作倾向`,
        };

        for (const minute of [30, 82]) {
          for (const candidate of TACTICAL_PATTERN_IDS) {
            for (const explicitFeint of [false, true]) {
              const ev = evaluateMindGameModifier(mem, candidate, minute, explicitFeint);
              assertFogOfWarSafe(ev.mindGameTag, `mindGameTag(${pattern},L${level},${minute})`);
            }
          }

          const clue = buildMindGameContextClue(mem, minute, '皇马');
          assertFogOfWarSafe(clue?.tag, `clue.tag(${pattern},L${level},${minute})`);
          assertFogOfWarSafe(clue?.text, `clue.text(${pattern},L${level},${minute})`);

          const hud = getMindGameHudSummary(mem, minute);
          assertFogOfWarSafe(hud?.headline, `hud.headline(${pattern},L${level},${minute})`);
          assertFogOfWarSafe(hud?.detail, `hud.detail(${pattern},L${level},${minute})`);
        }

        const updated = updateTacticalMemoryAfterChoice(mem, {
          minute: 60,
          choiceId: 'curled_finesse',
          styleTag: '兜射',
          posGroup: 'ATT',
          succeeded: true,
          isCounterFeint: level > 0,
          opponentName: '皇马',
        });
        assertFogOfWarSafe(updated.lastMindGameNote, `lastMindGameNote(${pattern},L${level})`);

        const debrief = buildMindGameDebriefSentence(
          {
            ...mem,
            recentPatterns: [
              { minute: 15, pattern, choiceId: 'c1', succeeded: true },
              { minute: 50, pattern, choiceId: 'c2', succeeded: false },
            ],
            feintsSucceeded: level,
            timesReadByOpponent: 2 - level,
          },
          '皇马',
        );
        assertFogOfWarSafe(debrief, `debrief(${pattern},L${level})`);
      }

      // Check counter-feint text for all 4 position groups
      const memForFeint: MatchTacticalMemory = {
        recentPatterns: [{ minute: 20, pattern, choiceId: 'c1', succeeded: true }],
        anticipatedPattern: pattern,
        adaptationLevel: 2,
        feintsSucceeded: 0,
        timesReadByOpponent: 1,
      };
      for (const [posGroup, position] of [
        ['ATT', 'ST'],
        ['MID', 'CM'],
        ['DEF', 'CB'],
        ['GK', 'GK'],
      ] as const) {
        const ch = buildCounterFeintChoice({
          memory: memForFeint,
          posGroup,
          position,
          attr: SAMPLE_ATTRS,
          player: SAMPLE_PLAYER_MINI,
          oppDefNorm: 0,
          oppAttNorm: 0,
          makeChoice: makeChoiceStub,
        });
        expect(ch).not.toBeNull();
        assertFogOfWarSafe(ch!.label, `feint.label(${posGroup},${pattern})`);
        assertFogOfWarSafe(ch!.description, `feint.desc(${posGroup},${pattern})`);
        assertFogOfWarSafe(ch!.styleTag, `feint.style(${posGroup},${pattern})`);
        assertFogOfWarSafe(ch!.statHint, `feint.hint(${posGroup},${pattern})`);
        assertFogOfWarSafe(ch!.onSuccess.commentary, `feint.ok(${posGroup},${pattern})`);
        assertFogOfWarSafe(ch!.onFailure.commentary, `feint.fail(${posGroup},${pattern})`);
      }
    }
  });

  it('#101, #102 & #103 matchEngine integration: live loop writes tacticalMemory, dual-seed 100% deterministic, fast-finish clean & 0-min debrief honest', () => {
    const runFullInteractiveLiveMatch = (seed: string) => {
      const state = makeFreshGame(seed, 'ST');
      const params = makeLiveParams(state, `${seed}_LIVE`);
      const live = initLiveMatch(params);
      let resolvedNonInstMoments = 0;
      let sawMindGameTagOrClue = false;
      let guard = 0;
      while (!live.finished && guard < 150) {
        guard += 1;
        if (live.pendingMoment) {
          const prompt = live.pendingMoment;
          const isRegularMoment =
            !prompt.id.startsWith('inst_') && !prompt.id.startsWith('final_pen_');
          if (isRegularMoment) {
            if (
              prompt.choices.some((c) => Boolean(c.mindGameTag)) ||
              (prompt.contextClues ?? []).some((cl) => cl.id.startsWith('mind_game_'))
            ) {
              sawMindGameTagOrClue = true;
            }
            // Prefer counter-feint on 3rd+ moment if present, otherwise pick first choice to establish habit
            const picked =
              resolvedNonInstMoments >= 1
                ? prompt.choices.find((c) => c.isCounterFeint) ?? prompt.choices[0]
                : prompt.choices[0];
            resolveKeyMomentChoice(live, picked.id, params.player, params.rng);
            resolvedNonInstMoments += 1;
          } else {
            resolveKeyMomentChoice(live, prompt.choices[0].id, params.player, params.rng);
          }
        } else {
          stepLiveMatch(live, params);
        }
      }
      return { live, resolvedNonInstMoments, sawMindGameTagOrClue };
    };

    const runA = runFullInteractiveLiveMatch('WAVE11-DET-SEED-01');
    const runB = runFullInteractiveLiveMatch('WAVE11-DET-SEED-01');

    expect(runA.live.finished).toBe(true);
    expect(runA.resolvedNonInstMoments).toBeGreaterThanOrEqual(2);
    expect(runA.live.tacticalMemory).toBeDefined();
    expect(runA.live.tacticalMemory!.recentPatterns.length).toBeGreaterThanOrEqual(2);
    expect(runA.live.tacticalMemory!.recentPatterns.length).toBeLessThanOrEqual(
      MAX_TACTICAL_MEMORY_ENTRIES,
    );
    expect(runA.sawMindGameTagOrClue).toBe(true);

    // 100% deterministic reproduction with identical seed
    expect(runA.live.homeScore).toBe(runB.live.homeScore);
    expect(runA.live.awayScore).toBe(runB.live.awayScore);
    expect(runA.live.tacticalMemory).toEqual(runB.live.tacticalMemory);
    expect(runA.live.playerStats).toEqual(runB.live.playerStats);
    expect(runA.live.tacticalDebrief).toBe(runB.live.tacticalDebrief);

    // finishLiveMatchImmediately executes cleanly and deterministically
    const fastStateA = makeFreshGame('WAVE11-FAST-01', 'CM');
    const fastParamsA = makeLiveParams(fastStateA, 'WAVE11-FAST-LIVE-01');
    const fastLiveA = initLiveMatch(fastParamsA);
    const fastResA = finishLiveMatchImmediately(fastLiveA, fastParamsA, 'balanced');

    const fastStateB = makeFreshGame('WAVE11-FAST-01', 'CM');
    const fastParamsB = makeLiveParams(fastStateB, 'WAVE11-FAST-LIVE-01');
    const fastLiveB = initLiveMatch(fastParamsB);
    const fastResB = finishLiveMatchImmediately(fastLiveB, fastParamsB, 'balanced');

    expect(fastLiveA.finished).toBe(true);
    expect(fastResA).toEqual(fastResB);
    expect(fastLiveA.tacticalMemory).toEqual(fastLiveB.tacticalMemory);

    // Invariant #86 & #102: 0-minute absence NEVER leaks mind-game debrief even if tacticalMemory is non-empty
    const fixture = fastParamsA.fixture;
    const fakeRichMemory: MatchTacticalMemory = {
      recentPatterns: [
        { minute: 20, pattern: 'direct_finish', choiceId: 'curled_finesse', succeeded: true },
        { minute: 55, pattern: 'dribble_feint', choiceId: 'feint_cutback', succeeded: true, wasCounterFeint: true },
      ],
      anticipatedPattern: null,
      adaptationLevel: 0,
      feintsSucceeded: 2,
      timesReadByOpponent: 0,
    };
    const absentStatuses = ['suspended', 'not_selected', 'injured_out', 'bench'] as const;
    for (const status of absentStatuses) {
      const debrief = composeTacticalDebrief({
        fixture,
        homeGoals: 2,
        awayGoals: 1,
        playerStats: {
          minutes: 0,
          started: false,
          goals: 0,
          assists: 0,
          xg: 0,
          xa: 0,
          keyPasses: 0,
          dribbles: 0,
          tackles: 0,
          saves: 0,
          yellowCards: 0,
          redCard: false,
          rating: 6.0,
          fatigueCost: 0,
          playedWithInjection: false,
        },
        player: fastStateA.player,
        selectionStatus: status,
        tacticalMemory: fakeRichMemory,
      });
      expect(debrief, `0-min (${status}) must not leak mind-game debrief`).not.toContain('心理博弈');
      expect(debrief, `0-min (${status}) must not mention 假动作变招`).not.toContain('假动作变招');
      expect(debrief, `0-min (${status}) must not mention 针对布防`).not.toContain('针对布防');
      assertFogOfWarSafe(debrief, `0-min debrief (${status})`);
    }
  });

  it('#104 saveSchema validates valid tacticalMemory round-trips, rejects malformed payloads, sanitizes corrupt loads, and stays legacy-compatible', () => {
    expect(TACTICAL_PATTERN_SET.size).toBe(5);
    const state = makeFreshGame('WAVE11-SCHEMA-01', 'ST');
    const params = makeLiveParams(state, 'WAVE11-SCHEMA-LIVE');
    const live = initLiveMatch(params);

    // Advance until first pendingMoment so we have a real, schema-valid live prompt
    let guard = 0;
    while (!live.pendingMoment && !live.finished && guard < 80) {
      guard += 1;
      stepLiveMatch(live, params);
    }
    expect(live.pendingMoment).not.toBeNull();

    const validMemory: MatchTacticalMemory = {
      recentPatterns: [
        { minute: 19, pattern: 'direct_finish', choiceId: 'curled_finesse', succeeded: true },
        { minute: 41, pattern: 'direct_finish', choiceId: 'power_near_post', succeeded: false },
      ],
      anticipatedPattern: 'direct_finish',
      adaptationLevel: 2,
      feintsSucceeded: 0,
      timesReadByOpponent: 1,
      lastMindGameNote: `41' 对手提前看穿了你的「个人终结」习惯`,
    };
    expect(isValidMatchTacticalMemory(validMemory)).toBe(true);

    // Attach valid tacticalMemory + mindGame choice tags
    live.tacticalMemory = structuredClone(validMemory);
    live.pendingMoment!.choices[0] = {
      ...live.pendingMoment!.choices[0],
      mindGameTag: '对手重点布防',
      mindGameTone: 'crimson',
      isCounterFeint: false,
    };
    expect(isValidKeyMomentChoice(live.pendingMoment!.choices[0])).toBe(true);
    state.activeLiveMatch = live;

    // 1. Valid export -> import round-trip preserves tacticalMemory & choice tags
    const exportedJson = exportSaveToJson(state);
    const imported = importSaveFromJson(exportedJson);
    expect(imported.activeLiveMatch?.tacticalMemory).toEqual(validMemory);
    expect(imported.activeLiveMatch?.pendingMoment?.choices[0].mindGameTag).toBe('对手重点布防');
    expect(imported.activeLiveMatch?.pendingMoment?.choices[0].mindGameTone).toBe('crimson');

    // 2. Malformed tacticalMemory variants rejected by validateSavePayloadForImport AND safely stripped by sanitizePersistedFieldsOnLoad
    const malformedMemories: Array<{ label: string; value: unknown }> = [
      {
        label: 'invalid pattern enum',
        value: {
          ...validMemory,
          recentPatterns: [
            { minute: 20, pattern: 'invalid_pattern', choiceId: 'c1', succeeded: true },
          ],
        },
      },
      {
        label: 'adaptationLevel 2 with null anticipatedPattern',
        value: {
          ...validMemory,
          adaptationLevel: 2,
          anticipatedPattern: null,
        },
      },
      {
        label: 'adaptationLevel 0 with non-null anticipatedPattern',
        value: {
          ...validMemory,
          adaptationLevel: 0,
          anticipatedPattern: 'direct_finish',
        },
      },
      {
        label: 'recentPatterns exceeding 8 entries',
        value: {
          ...validMemory,
          recentPatterns: Array.from({ length: 9 }, (_, i) => ({
            minute: 10 + i * 5,
            pattern: 'direct_finish',
            choiceId: `c_${i}`,
            succeeded: true,
          })),
        },
      },
      {
        label: 'feintsSucceeded exceeding max counter (9)',
        value: {
          ...validMemory,
          feintsSucceeded: 9,
        },
      },
    ];

    for (const bad of malformedMemories) {
      expect(isValidMatchTacticalMemory(bad.value), bad.label).toBe(false);

      const candidate = structuredClone(state) as unknown as Record<string, unknown>;
      (candidate.activeLiveMatch as Record<string, unknown>).tacticalMemory = bad.value;
      expect(
        () => validateSavePayloadForImport(candidate),
        `validateSavePayloadForImport must reject: ${bad.label}`,
      ).toThrow(/tacticalMemory/);

      const loadedCopy = structuredClone(state);
      (loadedCopy.activeLiveMatch as unknown as Record<string, unknown>).tacticalMemory = bad.value;
      expect(() => sanitizePersistedFieldsOnLoad(loadedCopy), bad.label).not.toThrow();
      expect(
        loadedCopy.activeLiveMatch?.tacticalMemory,
        `sanitizePersistedFieldsOnLoad must strip corrupt tacticalMemory: ${bad.label}`,
      ).toBeUndefined();
    }

    // Malformed choice mindGameTag containing '%' is rejected
    const percentTagChoice = {
      ...live.pendingMoment!.choices[0],
      mindGameTag: '胜率85%',
    };
    expect(isValidKeyMomentChoice(percentTagChoice)).toBe(false);

    // 3. Legacy save without tacticalMemory or choice mindGame fields remains 100% compatible
    const legacyState = structuredClone(state);
    delete legacyState.activeLiveMatch!.tacticalMemory;
    for (const ch of legacyState.activeLiveMatch!.pendingMoment!.choices) {
      delete ch.mindGameTag;
      delete ch.mindGameTone;
      delete ch.isCounterFeint;
    }
    expect(() =>
      validateSavePayloadForImport(legacyState as unknown as Record<string, unknown>),
    ).not.toThrow();
    const legacyRoundTrip = importSaveFromJson(exportSaveToJson(legacyState));
    expect(legacyRoundTrip.activeLiveMatch?.tacticalMemory).toBeUndefined();
    expect(legacyRoundTrip.activeLiveMatch?.pendingMoment?.choices.length).toBeGreaterThan(0);
  });

  it('#102 dual-mode UI SSR renders mind-game telemetry & choice tags cleanly in ScheduleMatchTab & StealthTableView with zero % leaks', () => {
    const state = makeFreshGame('WAVE11-SSR-01', 'ST');
    const params = makeLiveParams(state, 'WAVE11-SSR-LIVE');
    const live: LiveMatchState = initLiveMatch(params);

    live.minute = 64;
    live.pendingPreMatchDilemma = null;
    live.tacticalMemory = {
      recentPatterns: [
        { minute: 22, pattern: 'direct_finish', choiceId: 'curled_finesse', succeeded: true },
        { minute: 48, pattern: 'direct_finish', choiceId: 'power_near_post', succeeded: false },
      ],
      anticipatedPattern: 'direct_finish',
      adaptationLevel: 2,
      feintsSucceeded: 1,
      timesReadByOpponent: 1,
      lastMindGameNote: `48' 对手提前看穿了你的「个人终结」习惯`,
    };
    live.pendingMoment = {
      id: 'moment_64_ssr',
      minute: 64,
      title: '禁区弧顶一锤定音',
      situation: '队友横传找到禁区前沿的你，对手中卫正迅速扑上封堵你的射门角度。',
      contextClues: [
        {
          id: 'mind_game_locked_direct_finish',
          tag: '对手重点布防',
          text: '对手中卫与门将已重点锁死你的常规射门线路，假射真扣更容易惩罚对手过度前扑。',
          tone: 'crimson',
        },
      ],
      choices: [
        {
          id: 'feint_cutback',
          label: '【心理反制】假射真扣·反向撕裂',
          description: '故意拉大摆腿动作骗对方中卫飞身封堵，突然扣球变向晃开空门！',
          oddsLabel: probabilityToQualitativeOdds(0.78),
          internalSuccessProb: 0.78,
          styleTag: '假动作破局',
          statHint: '盘带 + 冷静',
          mindGameTag: '假动作破局',
          mindGameTone: 'emerald',
          isCounterFeint: true,
          onSuccess: {
            goal: true,
            ratingDelta: 1.0,
            trustDelta: 5,
            moraleDelta: 6,
            commentary: '扣球破门！',
          },
          onFailure: {
            ratingDelta: -0.3,
            trustDelta: -1,
            moraleDelta: -2,
            commentary: '门将出击化解。',
          },
        },
        {
          id: 'curled_finesse',
          label: '兜射远角',
          description: '坚持惯用路线尝试强行起脚兜射。',
          oddsLabel: probabilityToQualitativeOdds(0.34),
          internalSuccessProb: 0.34,
          styleTag: '个人终结',
          statHint: '射门',
          mindGameTag: '对手重点布防',
          mindGameTone: 'crimson',
          onSuccess: {
            goal: true,
            ratingDelta: 0.9,
            trustDelta: 4,
            moraleDelta: 5,
            commentary: '强行兜射得手！',
          },
          onFailure: {
            ratingDelta: -0.4,
            trustDelta: -2,
            moraleDelta: -3,
            commentary: '射门被提前封堵。',
          },
        },
        {
          id: 'power_near_post',
          label: '爆射近角',
          description: '尝试用力量压制近角门将。',
          oddsLabel: probabilityToQualitativeOdds(0.46),
          internalSuccessProb: 0.46,
          styleTag: '个人终结',
          statHint: '射门 + 力量',
          mindGameTag: '对手已有防备',
          mindGameTone: 'amber',
          onSuccess: {
            goal: true,
            ratingDelta: 0.85,
            trustDelta: 4,
            moraleDelta: 5,
            commentary: '近角爆射破网！',
          },
          onFailure: {
            ratingDelta: -0.35,
            trustDelta: -1,
            moraleDelta: -2,
            commentary: '近角被门将封出。',
          },
        },
        {
          id: 'square_assist',
          label: '顺势分球给边路插上队友',
          description: '利用对方收缩防线将球分到弱侧空当。',
          oddsLabel: probabilityToQualitativeOdds(0.64),
          internalSuccessProb: 0.64,
          styleTag: '团队串联',
          statHint: '传球',
          mindGameTag: '尾声防线松动',
          mindGameTone: 'sky',
          onSuccess: {
            assist: true,
            ratingDelta: 0.8,
            trustDelta: 4,
            moraleDelta: 4,
            commentary: '妙传助攻！',
          },
          onFailure: {
            ratingDelta: -0.2,
            trustDelta: -1,
            moraleDelta: -1,
            commentary: '传球被破坏。',
          },
        },
      ],
    };
    state.activeLiveMatch = live;

    // 1. Broadcast Midnight Stadium Mode (ScheduleMatchTab)
    useGameStore.setState({
      game: state,
      lastAdvanceNotice: null,
      lastHallOfFameEntry: null,
      lastSaveError: null,
    });
    const broadcastHtml = renderToStaticMarkup(React.createElement(ScheduleMatchTab));
    expect(broadcastHtml).toContain('data-testid="mind-game-status"');
    expect(broadcastHtml).toContain('重点盯防 · 个人终结');
    expect(broadcastHtml).toContain('反制破局 1 次');
    expect(broadcastHtml).toContain('被识破 1 次');
    expect(broadcastHtml).toContain('假动作破局');
    expect(broadcastHtml).toContain('对手重点布防');
    expect(broadcastHtml).toContain('对手已有防备');
    expect(broadcastHtml).toContain('尾声防线松动');

    const broadcastText = stripHtmlToText(broadcastHtml);
    assertFogOfWarSafe(broadcastText, 'ScheduleMatchTab SSR text');
    expect(broadcastHtml).not.toContain('internalSuccessProb');
    expect(broadcastHtml).not.toContain('0.78');
    expect(broadcastHtml).not.toContain('0.34');

    // 2. Spreadsheet Stealth Mode (StealthTableView)
    const club = state.world.clubs[state.player.clubId];
    const league = club ? state.world.leagues[club.leagueId] : undefined;
    const country = COUNTRIES_MAP[state.player.nationality];
    const stealthHtml = renderToStaticMarkup(
      React.createElement(StealthTableView, {
        game: state,
        season: state.season,
        week: state.week,
        playerName: state.player.name,
        nationalityLabel: country?.name ?? state.player.nationality,
        position: state.player.position,
        age: state.player.age,
        ovr: state.player.ovr,
        morale: state.player.morale,
        reputation: state.player.reputation,
        marketValue: state.player.marketValue,
        clubName: club?.name ?? state.player.clubId,
        leagueName: league?.name ?? '',
        potentialLabel: state.player.scoutReport.perceivedPotentialLabel,
        scoutAccuracy: state.player.scoutReport.accuracyLevel,
        medical: state.player.medical,
        trainingFocus: state.player.trainingFocus,
        trainingIntensity: state.player.trainingIntensity,
        contract: state.player.contract,
        isFreeAgent: false,
        financeBalance: state.player.finance.balance,
        weeklyExpense: state.player.finance.weeklyExpense,
        pendingOffersCount: state.pendingOffers.length,
        activeLiveMatch: state.activeLiveMatch,
        upcomingFixtures: state.fixtures.filter((f) => !f.played).slice(0, 5),
        recentNews: state.news.slice(-5),
        seasonStatsSummary: {
          appearances: state.player.currentSeasonStats.appearances,
          starts: state.player.currentSeasonStats.starts,
          goals: state.player.currentSeasonStats.goals,
          assists: state.player.currentSeasonStats.assists,
          avgRating: state.player.currentSeasonStats.avgRating,
        },
        onMakeLiveMatchChoice: () => {},
      }),
    );

    expect(stealthHtml).toContain('data-testid="stealth-mind-game-status"');
    expect(stealthHtml).toContain('心理博弈：重点盯防 · 个人终结');
    expect(stealthHtml).toContain('反制破局 1 次');
    expect(stealthHtml).toContain('被识破 1 次');
    expect(stealthHtml).toContain('[假动作破局]');
    expect(stealthHtml).toContain('[对手重点布防]');
    expect(stealthHtml).toContain('[对手已有防备]');
    expect(stealthHtml).toContain('[尾声防线松动]');
    // Stealth flat table invariants: zero blur, zero glow, zero animation
    expect(stealthHtml).not.toContain('backdrop-blur');
    expect(stealthHtml).not.toContain('animate-');

    const stealthText = stripHtmlToText(stealthHtml);
    expect(stealthText).not.toContain('%');
    const stealthLiveSectionMatch = stealthHtml.match(
      /<section[^>]*>[\s\S]*?data-testid="stealth-mind-game-status"[\s\S]*?<\/section>/,
    );
    expect(stealthLiveSectionMatch).not.toBeNull();
    assertFogOfWarSafe(stripHtmlToText(stealthLiveSectionMatch![0]), 'StealthTableView live match section');
    expect(stealthHtml).not.toContain('internalSuccessProb');
    expect(stealthHtml).not.toContain('0.78');
    expect(stealthHtml).not.toContain('0.34');
    expect(stealthHtml).not.toContain('0.46');
    expect(stealthHtml).not.toContain('0.64');
  });
});

// ============================================================================
// 8. Codex L4 Closure Regressions (P1-01..P1-04 & P2-01..P2-04)
// ============================================================================

describe('Wave 11 — Codex L4 Closure Regressions (P1-01..P1-04 & P2-01..P2-04)', () => {
  it('P1-01: rejects forged fog-of-war tags/notes on import and never echoes raw persisted note in HUD', () => {
    const baseChoice = {
      id: 'curled_finesse',
      label: '兜射远角',
      description: '推射远角',
      oddsLabel: '五五开' as const,
      internalSuccessProb: 0.55,
      styleTag: '优雅杀手',
      statHint: '射门',
      onSuccess: {
        goal: true,
        ratingDelta: 0.9,
        trustDelta: 4,
        moraleDelta: 5,
        commentary: '球进了！',
      },
      onFailure: {
        ratingDelta: -0.3,
        trustDelta: -1,
        moraleDelta: -2,
        commentary: '偏出立柱。',
      },
    };

    // Forged tag attempting to leak internalSuccessProb or wrong tone pairing is rejected
    expect(
      isValidKeyMomentChoice({
        ...baseChoice,
        mindGameTag: 'internalSuccessProb=0.85',
        mindGameTone: 'emerald',
      }),
    ).toBe(false);
    expect(
      isValidKeyMomentChoice({
        ...baseChoice,
        mindGameTag: '对手重点布防',
        mindGameTone: 'emerald', // wrong paired tone (must be crimson)
      }),
    ).toBe(false);
    expect(
      isValidKeyMomentChoice({
        ...baseChoice,
        mindGameTag: '对手重点布防', // missing paired tone
      }),
    ).toBe(false);
    expect(
      isValidKeyMomentChoice({
        ...baseChoice,
        isCounterFeint: true, // non-feint_* choice cannot forge isCounterFeint
      }),
    ).toBe(false);
    expect(
      isValidKeyMomentChoice({
        ...baseChoice,
        internalSuccessProb: 1.5, // out-of-range probability rejected
      }),
    ).toBe(false);

    // Polluted lastMindGameNote is rejected by Schema AND ignored by getMindGameHudSummary
    const pollutedMem: MatchTacticalMemory = {
      recentPatterns: [],
      anticipatedPattern: null,
      adaptationLevel: 0,
      feintsSucceeded: 1,
      timesReadByOpponent: 0,
      lastMindGameNote: '85% internalSuccessProb=0.85',
    };
    expect(isValidMatchTacticalMemory(pollutedMem)).toBe(false);

    const hud = getMindGameHudSummary(pollutedMem, 60);
    expect(hud).not.toBeNull();
    expect(hud!.detail).not.toContain('85%');
    expect(hud!.detail).not.toContain('internalSuccessProb');
    expect(hud!.detail).not.toContain('0.85');
  });

  it('P1-02: load sanitization strips malformed optional mind-game badge while preserving live match checkpoint', () => {
    const state = makeFreshGame('W11-P102-LOAD', 'ST');
    const params = makeLiveParams(state, 'W11-P102-MATCH');
    const live = initLiveMatch(params);
    // Advance until a real pendingMoment appears
    let guard = 0;
    while (!live.pendingMoment && !live.finished && guard < 40) {
      guard += 1;
      stepLiveMatch(live, params);
    }
    expect(live.pendingMoment).not.toBeNull();
    const pollutedSave = JSON.parse(JSON.stringify(state)) as GameState;
    pollutedSave.activeLiveMatch = JSON.parse(JSON.stringify(live));
    // Inject malformed optional badge onto choice[0]
    (pollutedSave.activeLiveMatch!.pendingMoment!.choices[0] as unknown as Record<string, unknown>).mindGameTag =
      '胜率85%';
    (pollutedSave.activeLiveMatch!.pendingMoment!.choices[0] as unknown as Record<string, unknown>).mindGameTone =
      'emerald';

    // Strict import rejects it
    expect(() =>
      validateSavePayloadForImport(pollutedSave as unknown as Record<string, unknown>),
    ).toThrow();

    // Load sanitization strips ONLY the corrupted decorative badge and preserves the live checkpoint!
    sanitizePersistedFieldsOnLoad(pollutedSave);
    expect(pollutedSave.activeLiveMatch).not.toBeNull();
    expect(pollutedSave.activeLiveMatch!.fixtureId).toBe(live.fixtureId);
    expect(pollutedSave.activeLiveMatch!.pendingMoment).not.toBeNull();
    expect(pollutedSave.activeLiveMatch!.pendingMoment!.choices[0].mindGameTag).toBeUndefined();
    expect(pollutedSave.activeLiveMatch!.pendingMoment!.choices[0].mindGameTone).toBeUndefined();
    expect(isValidKeyMomentPrompt(pollutedSave.activeLiveMatch!.pendingMoment)).toBe(true);
  });

  it('P1-03: separates regular pattern counter from explicit counter-feint in modifier and settlement', () => {
    const mem: MatchTacticalMemory = {
      recentPatterns: [
        { minute: 20, pattern: 'direct_finish', choiceId: 'curled_finesse', succeeded: true },
      ],
      anticipatedPattern: 'direct_finish',
      adaptationLevel: 1,
      feintsSucceeded: 0,
      timesReadByOpponent: 0,
    };

    const regularSwitch = evaluateMindGameModifier(mem, 'playmake_link', 48, false);
    expect(regularSwitch.isCounterFeint).toBe(false);
    expect(regularSwitch.isPatternCounter).toBe(true);
    expect(regularSwitch.probDelta).toBeGreaterThan(0);

    // Succeeding on regular square_assist must NOT increment feintsSucceeded
    const afterRegular = updateTacticalMemoryAfterChoice(mem, {
      minute: 48,
      choiceId: 'square_assist',
      styleTag: '团队至上',
      posGroup: 'ATT',
      succeeded: true,
      isCounterFeint: false,
      opponentName: '对手',
    });
    expect(afterRegular.feintsSucceeded).toBe(0);
    expect(afterRegular.anticipatedPattern).toBe('playmake_link');

    // Succeeding on explicit feint_cutback DOES increment feintsSucceeded & resets adaptationLevel
    const afterExplicit = updateTacticalMemoryAfterChoice(mem, {
      minute: 48,
      choiceId: 'feint_cutback',
      styleTag: '假动作破局',
      posGroup: 'ATT',
      succeeded: true,
      isCounterFeint: true,
      opponentName: '对手',
    });
    expect(afterExplicit.feintsSucceeded).toBe(1);
    expect(afterExplicit.adaptationLevel).toBe(0);
    expect(afterExplicit.anticipatedPattern).toBeNull();
  });

  it('P1-04: maps all canonical matchEngine signature choice IDs accurately regardless of position', () => {
    expect(classifyChoicePattern('sig_sweeper_keeper', '门卫出击', 'GK')).toBe('aggressive_duel');
    expect(classifyChoicePattern('sig_shot_stopper', '门线神扑', 'GK')).toBe('composed_read');
    expect(classifyChoicePattern('sig_killer_pass', '大师直塞', 'DEF')).toBe('playmake_link');
    expect(classifyChoicePattern('sig_killer_pass', '大师直塞', 'MID')).toBe('playmake_link');
    expect(classifyChoicePattern('sig_clinical_chip', '轻巧挑射', 'ATT')).toBe('direct_finish');
    expect(classifyChoicePattern('sig_knuckle_freekick', '落叶重炮', 'MID')).toBe('direct_finish');
    expect(classifyChoicePattern('sig_clutch_takeover', '大场面先生', 'ATT')).toBe('dribble_feint');
    expect(classifyChoicePattern('sig_relentless_press', '铁血逼抢', 'DEF')).toBe('aggressive_duel');
    expect(classifyChoicePattern('sig_speed_overtake', '闪电爆点', 'DEF')).toBe('dribble_feint');
    expect(classifyChoicePattern('sig_b2b_rocket', '全能B2B', 'MID')).toBe('direct_finish');
  });

  it('P2-01..P2-04: non-km_ prompts ignore tacticalMemory, NaN/malformed inputs normalize safely, and Object.create prototypes are rejected', () => {
    // P2-03: NaN minute and out-of-range counters still produce Schema-valid memory
    const normalized = updateTacticalMemoryAfterChoice(
      {
        recentPatterns: [],
        anticipatedPattern: null,
        adaptationLevel: 0,
        feintsSucceeded: 99,
        timesReadByOpponent: -5,
      },
      {
        minute: Number.NaN,
        choiceId: 'curled_finesse',
        styleTag: '优雅杀手',
        posGroup: 'ATT',
        succeeded: true,
        isCounterFeint: false,
        opponentName: '对手',
      },
    );
    expect(isValidMatchTacticalMemory(normalized)).toBe(true);
    expect(normalized.recentPatterns[0].minute).toBe(0);
    expect(normalized.feintsSucceeded).toBeLessThanOrEqual(8);
    expect(normalized.timesReadByOpponent).toBeGreaterThanOrEqual(0);

    // P2-04: Object.create(validMemory) must be rejected (own-property check)
    const inherited = Object.create(normalized);
    expect(isValidMatchTacticalMemory(inherited)).toBe(false);

    // P2-01: custom non-km_ prompt does NOT write tacticalMemory
    const state = makeFreshGame('W11-P201-CUSTOM', 'ST');
    const params = makeLiveParams(state, 'W11-P201-MATCH');
    const live = initLiveMatch(params);
    live.pendingMoment = {
      id: 'custom_non_km_1',
      minute: 40,
      title: '自定义提示',
      situation: '非 km_ 提示不应写入战术记忆',
      choices: [
        {
          id: 'curled_finesse',
          label: '兜射远角',
          description: '推射远角',
          oddsLabel: '五五开',
          internalSuccessProb: 0.6,
          styleTag: '优雅杀手',
          statHint: '射门',
          onSuccess: {
            goal: true,
            ratingDelta: 0.8,
            trustDelta: 3,
            moraleDelta: 4,
            commentary: '进球！',
          },
          onFailure: {
            ratingDelta: -0.2,
            trustDelta: -1,
            moraleDelta: -1,
            commentary: '偏出。',
          },
        },
      ],
    };
    resolveKeyMomentChoice(live, 'curled_finesse', state.player, params.rng);
    expect(live.tacticalMemory).toBeUndefined();
  });
});
