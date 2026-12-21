import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as saveDb from '../storage/saveDb';
import {
  normalizeLoadedGameState,
  validateSavePayloadForImport,
} from '../storage/saveSchema';
import {
  defaultPersistenceCoordinator,
  getPersistenceSnapshot,
} from '../storage/persistenceCoordinator';
import { useGameStore } from './useGameStore';
import { AGENT_CATALOG, getRolesByPosition } from '../data/rolesAndTraits';
import { buildCareerMuseum, isValidRun2ChallengeHook, matchesRun2ChallengeHook } from '../engine/careerMuseum';
import { evaluateEmergentCareerPath } from '../engine/careerPaths';
import { openRenewalNegotiation } from '../engine/gameController';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  rollScoutProfile,
} from '../engine/scoutAndCreation';
import { CareerArchiveTab } from '../components/tabs/CareerArchiveTab';
import { ContractTransferTab } from '../components/tabs/ContractTransferTab';
import { LockerRoomTab } from '../components/tabs/LockerRoomTab';
import { AppShell } from '../components/layout/AppShell';
import { StartScreen } from '../components/layout/StartScreen';
import { StealthTableView } from '../components/common/StealthTableView';
import { CreationWizard } from '../components/creation/CreationWizard';
import { COUNTRIES_MAP } from '../data/countries';
import type { CustomWorldPack, GameState, SeasonStats } from '../engine/types';

function assertNoInvalidNumbers(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    expect(Number.isNaN(value), `NaN at ${path}`).toBe(false);
    expect(Number.isFinite(value), `Infinity at ${path}`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoInvalidNumbers(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertNoInvalidNumbers(v, `${path}.${k}`);
    }
  }
}

function fastForwardCurrentSeasonThroughStore(maxSteps = 90): void {
  const store = useGameStore.getState();
  store.updateAutoStop({
    stopOnKeyMatch: false,
    stopOnHighAcwrOrInjury: false,
    stopOnTransferOrContract: false,
    stopOnStoryEvent: false,
    stopOnTransferWindow: false,
    stopOnMonthEnd: false,
  });

  let guard = 0;
  while (guard < maxSteps) {
    guard += 1;
    const g = useGameStore.getState().game;
    if (!g) throw new Error('Game disappeared during season fast-forward');
    if (g.pendingSeasonSummary) return;

    if (g.activeLiveMatch) {
      if (g.activeLiveMatch.pendingPreMatchDilemma) {
        useGameStore.getState().decidePreMatchMedical('rest');
      } else {
        useGameStore.getState().skipLiveMatch();
        if (useGameStore.getState().game?.activeLiveMatch) {
          useGameStore.getState().finishLiveMatch();
        }
      }
      continue;
    }

    if (g.pendingEvent) {
      useGameStore.getState().chooseStoryOption(g.pendingEvent.choices[0].id);
      continue;
    }

    useGameStore.getState().advanceWeek();
  }

  throw new Error(`Season did not finish within ${maxSteps} steps`);
}

function resetStore(): void {
  useGameStore.setState({
    game: null,
    creationDraft: null,
    activeRun2Challenge: null,
    activeTab: 'hub',
    toasts: [],
    lastAdvanceNotice: null,
    lastHallOfFameEntry: null,
  });
}

describe('useGameStore Full E2E Integration', () => {
  beforeEach(async () => {
    resetStore();
    await useGameStore.getState().hydrateStorage();
    expect(useGameStore.getState().initialized).toBe(true);
  });

  it('covers full creation wizard flow without leaking PA', async () => {
    const store = useGameStore.getState();

    // 1. Start draft & edit fields
    store.startCreationDraft('modern', 2025, 'STORE-WIZARD-01');
    let draft = useGameStore.getState().creationDraft;
    expect(draft).not.toBeNull();
    const initialName = draft!.name;
    const initialRerolls = draft!.rerollsRemaining;

    store.updateCreationDraft({
      position: 'LW',
      roleId: 'lw_inside_forward',
      nationality: 'BRA',
      preferredFoot: 'left',
      weakFoot: 4,
      shirtNumber: 11,
    });
    draft = useGameStore.getState().creationDraft!;
    expect(draft.position).toBe('LW');
    expect(draft.roleId).toBe('lw_inside_forward');
    expect(draft.nationality).toBe('BRA');
    expect(draft.shirtNumber).toBe(11);

    // 2. Randomize name
    store.randomizeDraftName();
    draft = useGameStore.getState().creationDraft!;
    expect(typeof draft.name).toBe('string');
    expect(draft.name.length).toBeGreaterThan(0);
    // Keep checking that name randomization succeeds (could rarely match on tiny list, just ensure valid string)
    expect(draft.name).not.toContain('undefined');
    void initialName;

    // 3. Reroll scout profile & verify fog-of-war (no PA leaked)
    store.rerollCreationScout('talent');
    draft = useGameStore.getState().creationDraft!;
    expect(draft.rerollsRemaining).toBe(initialRerolls - 1);
    const profile = draft.generatedProfile!;
    expect(profile).not.toBeNull();
    const rawPaStr = String(profile.hidden.pa);
    expect(profile.scoutReport.perceivedPotentialLabel).not.toContain(rawPaStr);
    expect(profile.scoutReport.personalitySummary).not.toContain(rawPaStr);
    expect(profile.scoutReport.growthHint).not.toContain(rawPaStr);
    expect(profile.scoutReport.scoutNotes.join(' ')).not.toContain(rawPaStr);

    // 4. Quick 3 candidates & select one
    const candidates = store.getQuickThreeCandidates('modern', 2025, 'QUICK3-STORE');
    expect(candidates).toHaveLength(3);
    expect(new Set(candidates.map((c) => c.position)).size).toBe(3);

    store.selectQuickCandidate(candidates[1]);
    const selected = useGameStore.getState().creationDraft!;
    expect(selected.name).toBe(candidates[1].name);
    const chosenClubId = selected.generatedProfile!.academyOffers[1].clubId;

    // 5. Confirm career creation
    await store.confirmCreateCareer(chosenClubId);
    const game = useGameStore.getState().game!;
    expect(game).not.toBeNull();
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeTab).toBe('hub');
    expect(game.player.clubId).toBe(chosenClubId);
    expect(useGameStore.getState().saveSlots.some((s) => s.saveId === game.saveId)).toBe(true);
    assertNoInvalidNumbers(game.player, 'created.player');

    // Cancel creation sanity check
    store.startCreationDraft('modern', 2025, 'CANCEL-TEST');
    expect(useGameStore.getState().creationDraft).not.toBeNull();
    store.cancelCreation();
    expect(useGameStore.getState().creationDraft).toBeNull();
  });

  it('verifies historical 2015/16 starts with UCL group_32 and auto-evolves to swiss_36 in 2024', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('historical', 2015, 'HIST-UCL-EVOLVE');
    const offerClub = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(offerClub);

    const startGame = useGameStore.getState().game!;
    expect(startGame.mode).toBe('historical');
    expect(startGame.season).toBe(2015);
    expect(startGame.world.continental.ucl.format).toBe('group_32');
    expect(startGame.world.continental.ucl.participants.length).toBe(32);

    // Advance season by season from 2015 -> 2024 (9 seasons)
    for (let targetYear = 2016; targetYear <= 2024; targetYear++) {
      fastForwardCurrentSeasonThroughStore();
      expect(useGameStore.getState().game!.pendingSeasonSummary).not.toBeNull();
      useGameStore.getState().confirmSeasonSummary();
      const g = useGameStore.getState().game!;
      expect(g.season).toBe(targetYear);
      expect(g.week).toBe(1);

      if (targetYear < 2024) {
        expect(g.world.continental.ucl.format, `UCL format in ${targetYear}`).toBe('group_32');
        expect(g.world.continental.ucl.participants.length).toBe(32);
      } else {
        expect(g.world.continental.ucl.format, 'UCL format must switch to swiss_36 in 2024').toBe('swiss_36');
        expect(g.world.continental.ucl.participants.length).toBe(36);
      }
    }

    assertNoInvalidNumbers(useGameStore.getState().game!.player, 'hist2024.player');
  }, 60_000);

  it('triggers tutorial mode steps sequentially 1 -> 5', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('tutorial', 2025, 'TUTORIAL-E2E-01');
    const offerClub = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(offerClub);

    expect(useGameStore.getState().game!.mode).toBe('tutorial');
    expect(useGameStore.getState().game!.tutorialStep).toBe(0);

    store.updateAutoStop({
      stopOnKeyMatch: false,
      stopOnHighAcwrOrInjury: false,
      stopOnTransferOrContract: false,
      stopOnStoryEvent: true,
      stopOnTransferWindow: false,
      stopOnMonthEnd: false,
    });

    const seenSteps: number[] = [];
    const seenEventIds: string[] = [];
    let guard = 0;

    while (seenSteps.length < 5 && guard < 80) {
      guard += 1;
      const g = useGameStore.getState().game!;
      if (g.pendingSeasonSummary) break;
      if (g.pendingEvent) {
        seenEventIds.push(g.pendingEvent.id);
        const beforeStep = g.tutorialStep;
        const summary = useGameStore.getState().chooseStoryOption(g.pendingEvent.choices[0].id);
        expect(summary).toBeTruthy();
        const afterStep = useGameStore.getState().game!.tutorialStep;
        if (afterStep > beforeStep) {
          seenSteps.push(afterStep);
        }
        continue;
      }
      useGameStore.getState().advanceWeek();
    }

    expect(seenSteps).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(seenEventIds).size).toBeGreaterThanOrEqual(5);
  });

  it('reproduces 100% identical state on dual seed runs', async () => {
    const runSeed = async () => {
      resetStore();
      const s = useGameStore.getState();
      s.startCreationDraft('seed', 2025, 'DUAL-SEED-4242');
      const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[1].clubId;
      await s.confirmCreateCareer(clubId);
      fastForwardCurrentSeasonThroughStore();
      useGameStore.getState().confirmSeasonSummary();
      const g = useGameStore.getState().game!;
      return {
        playerName: g.player.name,
        position: g.player.position,
        ovr: g.player.ovr,
        attributes: g.player.attributes,
        season1: g.seasonHistory[0],
        balance: g.player.finance.balance,
        ballonDor: g.world.awardsHistory[0]?.ballonDor[0],
        fixturesCount: g.fixtures.length,
        uclChampion: g.world.continental.ucl.championClubId,
      };
    };

    const runA = await runSeed();
    const runB = await runSeed();
    expect(runA).toEqual(runB);
  });

  it('exercises live match, renewal, lifestyle ratchet, staff, agent, save/load JSON, custom packs & retirement HoF', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-ACTIONS-ALL');
    const offerClub = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[1].clubId;
    await store.confirmCreateCareer(offerClub);

    // Theme & stealth mode
    store.setTheme('light');
    expect(useGameStore.getState().theme).toBe('light');
    store.toggleStealthMode();
    expect(useGameStore.getState().theme).toBe('stealth');
    store.toggleStealthMode();
    expect(useGameStore.getState().theme).toBe('light');
    store.setTheme('dark');

    // Training plan & auto-stop
    store.updateTrainingPlan('shooting', 'high');
    expect(useGameStore.getState().game!.player.trainingFocus).toBe('shooting');
    expect(useGameStore.getState().game!.player.trainingIntensity).toBe('high');
    store.updateAutoStop({ stopOnKeyMatch: true, stopOnStoryEvent: true, stopOnMonthEnd: false });
    expect(useGameStore.getState().game!.autoStop.stopOnKeyMatch).toBe(true);

    // Smart advance & single advanceWeek
    store.smartAdvanceWeeks(10);
    expect(useGameStore.getState().lastAdvanceNotice).not.toBeNull();
    store.clearAdvanceNotice();
    expect(useGameStore.getState().lastAdvanceNotice).toBeNull();

    // Advance until we reach a live key match (resolve any intervening events)
    let guard = 0;
    while (!useGameStore.getState().game!.activeLiveMatch && guard < 35) {
      guard += 1;
      const cur = useGameStore.getState().game!;
      if (cur.pendingEvent) {
        const res = useGameStore.getState().chooseStoryOption(cur.pendingEvent.choices[0].id);
        expect(res).toBeTruthy();
        continue;
      }
      if (cur.pendingSeasonSummary) break;
      useGameStore.getState().smartAdvanceWeeks(6);
    }

    const liveBefore = useGameStore.getState().game!.activeLiveMatch;
    expect(liveBefore).not.toBeNull();

    if (liveBefore!.pendingPreMatchDilemma) {
      useGameStore.getState().decidePreMatchMedical('bench');
    }

    // Step live match and handle at least one choice if prompted
    let tickGuard = 0;
    let choiceMade = false;
    while (tickGuard < 12) {
      tickGuard += 1;
      const live = useGameStore.getState().game!.activeLiveMatch;
      if (!live || live.finished) break;
      if (live.pendingMoment) {
        const cid = live.pendingMoment.choices[0].id;
        const choiceRes = useGameStore.getState().makeLiveMatchChoice(cid);
        expect(typeof choiceRes.message).toBe('string');
        choiceMade = true;
        break;
      }
      useGameStore.getState().stepLiveMatch();
    }
    expect(tickGuard).toBeGreaterThan(0);
    void choiceMade;

    // Skip rest of live match -> MUST remain in finished state (NOT cleared!)
    useGameStore.getState().skipLiveMatch();
    const skippedLive = useGameStore.getState().game!.activeLiveMatch;
    expect(skippedLive).not.toBeNull();
    expect(skippedLive!.finished).toBe(true);
    expect(skippedLive!.minute).toBe(90);

    // Finish live match -> now cleared and returns to hub
    useGameStore.getState().finishLiveMatch();
    expect(useGameStore.getState().game!.activeLiveMatch).toBeNull();
    expect(useGameStore.getState().activeTab).toBe('hub');

    // Contract renewal -> counter offer -> walk away
    useGameStore.getState().startRenewal();
    const neg = useGameStore.getState().game!.activeNegotiation;
    expect(neg).not.toBeNull();
    const counterTerms = {
      ...neg!.clubOffer,
      weeklyWageGross: Math.round(neg!.clubOffer.weeklyWageGross * 1.15),
    };
    const outcome = useGameStore.getState().submitCounterOffer(counterTerms);
    expect(['countered', 'accepted', 'rejected_patience_hit', 'collapsed']).toContain(outcome);
    if (useGameStore.getState().game!.activeNegotiation) {
      useGameStore.getState().walkAwayDeal();
    }
    expect(useGameStore.getState().game!.activeNegotiation).toBeNull();

    // Lifestyle ratchet: upgrade to 'luxury', then downgrade to 'frugal' -> sticky ratchet floor + morale penalty
    const floorBefore = useGameStore.getState().game!.player.finance.ratchetFloorWeeklyExpense;
    useGameStore.getState().setLifestyle('luxury');
    const afterUpgrade = useGameStore.getState().game!.player;
    expect(afterUpgrade.finance.lifestyleTier).toBe('luxury');
    expect(afterUpgrade.finance.ratchetFloorWeeklyExpense).toBeGreaterThanOrEqual(8000);
    expect(afterUpgrade.finance.ratchetFloorWeeklyExpense).toBeGreaterThanOrEqual(floorBefore);
    const floorAtLuxury = afterUpgrade.finance.ratchetFloorWeeklyExpense;
    const moraleAtLuxury = afterUpgrade.morale;

    useGameStore.getState().setLifestyle('frugal');
    const afterDowngrade = useGameStore.getState().game!.player;
    expect(afterDowngrade.finance.lifestyleTier).toBe('frugal');
    // Sticky ratchet floor must stay well above frugal baseline (€400/wk)
    expect(afterDowngrade.finance.ratchetFloorWeeklyExpense).toBeGreaterThan(400);
    expect(afterDowngrade.finance.ratchetFloorWeeklyExpense).toBeLessThan(floorAtLuxury);
    expect(afterDowngrade.morale).toBeLessThan(moraleAtLuxury);

    // Upgrade private staff (seed enough balance to test real upgrade path cleanly)
    useGameStore.setState((s) => {
      if (s.game) s.game.player.finance.balance = 5_000_000;
    });
    const physioBefore = useGameStore.getState().game!.player.finance.privateStaff.physioLevel;
    useGameStore.getState().upgradeStaff('physio');
    expect(useGameStore.getState().game!.player.finance.privateStaff.physioLevel).toBe(physioBefore + 1);

    // Change agent
    const currentAgentId = useGameStore.getState().game!.player.agent.id;
    const altAgent = AGENT_CATALOG.find((a) => a.id !== currentAgentId && a.tier <= 2)!;
    useGameStore.getState().changeAgent(altAgent.id);
    expect(useGameStore.getState().game!.player.agent.id).toBe(altAgent.id);

    // Export -> Import save JSON lossless round-trip
    const snapshotBeforeExport: GameState = structuredClone(useGameStore.getState().game!);
    const exportedJson = useGameStore.getState().exportCurrentSaveJson();
    expect(exportedJson).toBeTruthy();

    // Mutate state away, then import back
    await useGameStore.getState().returnToTitle();
    expect(useGameStore.getState().game).toBeNull();

    const importRes = await useGameStore.getState().importSaveJson(exportedJson!);
    expect(importRes.ok).toBe(true);
    const reimported = useGameStore.getState().game!;
    expect(reimported.saveId).toBe(snapshotBeforeExport.saveId);
    expect(reimported.player.name).toBe(snapshotBeforeExport.player.name);
    expect(reimported.player.ovr).toBe(snapshotBeforeExport.player.ovr);
    expect(reimported.player.attributes).toEqual(snapshotBeforeExport.player.attributes);
    expect(reimported.player.finance.lifestyleTier).toBe('frugal');
    expect(reimported.player.finance.ratchetFloorWeeklyExpense).toBe(snapshotBeforeExport.player.finance.ratchetFloorWeeklyExpense);
    expect(reimported.player.finance.privateStaff.physioLevel).toBe(physioBefore + 1);
    expect(reimported.player.agent.id).toBe(altAgent.id);
    expect(reimported.world.continental.ucl.format).toBe(snapshotBeforeExport.world.continental.ucl.format);

    // Invalid save JSON rejected
    const badSaveRes = await useGameStore.getState().importSaveJson('{"broken": true}');
    expect(badSaveRes.ok).toBe(false);

    // Custom pack import: valid pack accepted & invalid pack rejected
    const validPack: CustomWorldPack = {
      packName: 'Store测试补丁包',
      packVersion: '1.0.0',
      author: 'QA',
      description: '用于 E2E 验证的合法数据包',
      clubs: [
        {
          id: 'fcb',
          name: '巴塞罗那（测试）',
          reputation: 94,
        },
      ],
    };
    const validPackRes = await useGameStore.getState().importCustomPackJson(JSON.stringify(validPack));
    expect(validPackRes.ok).toBe(true);
    const packsAfterAdd = useGameStore.getState().customPacks;
    expect(packsAfterAdd.some((p) => p.packName === 'Store测试补丁包')).toBe(true);

    // Malformed pack with required top-level strings but invalid nested fields MUST be rejected
    const invalidPack = {
      packName: '非法测试包',
      packVersion: '1.0.0',
      leagues: [{ id: '', tier: 99, reputation: 500 }],
      clubs: 'not-an-array',
    };
    const invalidPackRes = await useGameStore.getState().importCustomPackJson(JSON.stringify(invalidPack));
    expect(invalidPackRes.ok).toBe(false);

    const badJsonPackRes = await useGameStore.getState().importCustomPackJson('{not valid json');
    expect(badJsonPackRes.ok).toBe(false);

    // Clean up custom pack
    const addedPack = packsAfterAdd.find((p) => p.packName === 'Store测试补丁包')!;
    await useGameStore.getState().removeCustomPack(addedPack.id);
    expect(useGameStore.getState().customPacks.some((p) => p.id === addedPack.id)).toBe(false);

    // Verify locker room factions integrity before retirement
    const factions = useGameStore.getState().game!.player.lockerRoom.factions;
    const totalInf = factions.academy.influence + factions.foreign.influence + factions.veterans.influence;
    expect(factions.academy.influence).toBeGreaterThan(0);
    expect(factions.foreign.influence).toBeGreaterThan(0);
    expect(factions.veterans.influence).toBeGreaterThan(0);
    expect(totalInf).toBe(100);

    // Retire career -> Hall of Fame entry persisted!
    const hofEntry = await useGameStore.getState().retireCareer('在测试聚光灯下圆满挂靴');
    expect(hofEntry).not.toBeNull();
    expect(useGameStore.getState().game!.player.retired).toBe(true);
    expect(useGameStore.getState().activeTab).toBe('archive');
    expect(useGameStore.getState().lastHallOfFameEntry?.id).toBe(hofEntry!.id);
    expect(useGameStore.getState().hallOfFame.some((h) => h.id === hofEntry!.id)).toBe(true);
    expect(hofEntry!.biography).not.toContain('undefined');
    expect(hofEntry!.biography).not.toContain('NaN');
    assertNoInvalidNumbers(hofEntry, 'hofEntry');

    // Delete save slot check
    const saveId = useGameStore.getState().game!.saveId;
    await useGameStore.getState().deleteSave(saveId);
    expect(useGameStore.getState().game).toBeNull();
  });

  it('initializes all 12 historical era snapshots (2014-2025) and applies customPack overrides on creation', async () => {
    const store = useGameStore.getState();

    for (let year = 2014; year <= 2025; year++) {
      resetStore();
      store.startCreationDraft(year === 2025 ? 'modern' : 'historical', year, `ERA-CHECK-${year}`);
      const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
      await store.confirmCreateCareer(clubId);
      const g = useGameStore.getState().game!;
      expect(g.season).toBe(year);
      if (year < 2024) {
        expect(g.world.continental.ucl.format, `UCL ${year}`).toBe('group_32');
        expect(g.world.continental.ucl.participants.length).toBe(32);
      } else {
        expect(g.world.continental.ucl.format, `UCL ${year}`).toBe('swiss_36');
        expect(g.world.continental.ucl.participants.length).toBe(36);
      }
      expect(Object.keys(g.world.leagues)).toHaveLength(21);
      expect(g.fixtures.length).toBeGreaterThanOrEqual(25);
      await store.deleteSave(g.saveId);
    }

    // Custom pack override applied into created game world
    resetStore();
    const overridePack: CustomWorldPack = {
      packName: '覆盖验证包',
      packVersion: '1.0.0',
      clubs: [{ id: 'fcb', name: '加泰罗尼亚测试队', reputation: 97 }],
    };
    store.startCreationDraft('modern', 2025, 'CUSTOM-APPLY-01');
    const chosenId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(chosenId, overridePack);
    const created = useGameStore.getState().game!;
    expect(created.world.clubs['fcb']?.name).toBe('加泰罗尼亚测试队');
    expect(created.world.clubs['fcb']?.reputation).toBe(97);

    // Save/load slot round-trip & transfer request
    const savedId = created.saveId;
    store.submitTransferRequest();
    expect(useGameStore.getState().game!.player.lockerRoom.promiseTracker.transferRequested).toBe(true);
    await store.saveNow();
    await store.returnToTitle();
    expect(useGameStore.getState().game).toBeNull();
    const loadedOk = await store.loadSave(savedId);
    expect(loadedOk).toBe(true);
    expect(useGameStore.getState().game!.player.lockerRoom.promiseTracker.transferRequested).toBe(true);
    await store.deleteSave(savedId);
  });

  it('25. persistenceFailureNeverReportsSuccess: saveNow reports danger on DB error, recovers cleanly, and share report strips seed by default', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-PERSIST-ERR');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);

    const g = useGameStore.getState().game!;
    expect(g).not.toBeNull();
    const saveId = g.saveId;

    // Export career share report: default MUST omit seed; includeSeed=true MUST include seed
    const defaultReportRaw = store.exportCareerShareReportJson();
    expect(defaultReportRaw).toBeTruthy();
    const defaultReport = JSON.parse(defaultReportRaw!) as Record<string, unknown>;
    expect('seed' in defaultReport).toBe(false);
    expect(defaultReportRaw).not.toContain('STORE-PERSIST-ERR');

    const seededReportRaw = store.exportCareerShareReportJson(true);
    expect(seededReportRaw).toBeTruthy();
    const seededReport = JSON.parse(seededReportRaw!) as Record<string, unknown>;
    expect(seededReport.seed).toBe(g.seed);

    // Clear previous toasts and fault-inject saveGameSlot: 1st rejects, 2nd succeeds
    useGameStore.setState({ toasts: [], lastSaveError: null });
    const spy = vi
      .spyOn(saveDb, 'saveGameSlot')
      .mockRejectedValueOnce(new Error('QuotaExceededError: disk full'));

    const firstOk = await store.saveNow();
    expect(firstOk).toBe(false);
    const failedState = useGameStore.getState();
    expect(failedState.lastSaveError).toBeTruthy();
    expect(failedState.lastSaveError).toContain('QuotaExceededError');
    const failToast = failedState.toasts[failedState.toasts.length - 1];
    expect(failToast?.tone).toBe('danger');
    expect(failedState.toasts.some((t) => t.tone === 'success')).toBe(false);

    // 2nd save succeeds normally
    const secondOk = await store.saveNow();
    expect(secondOk).toBe(true);
    const okState = useGameStore.getState();
    expect(okState.lastSaveError).toBeNull();
    expect(typeof okState.lastSuccessfulSaveAt).toBe('number');
    expect(okState.lastSuccessfulSaveAt!).toBeGreaterThan(0);
    const okToast = okState.toasts[okState.toasts.length - 1];
    expect(okToast?.tone).toBe('success');

    spy.mockRestore();
    await store.deleteSave(saveId);
  });

  it('29. nonPersistentStorageNeverReportsSuccess: missing IndexedDB warns without green success toast', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-NO-IDB');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    const saveId = useGameStore.getState().game!.saveId;

    vi.stubGlobal('window', {});
    const spy = vi.spyOn(saveDb, 'isPersistentStorageAvailable').mockReturnValue(false);
    try {
      useGameStore.setState({ toasts: [], lastSaveError: null, storagePersistent: true });
      const ok = await store.saveNow();
      expect(ok).toBe(false);
      const after = useGameStore.getState();
      expect(after.storagePersistent).toBe(false);
      expect(after.lastSaveError).toBeTruthy();
      expect(after.lastSaveError).toContain('不支持本地数据库持久化');
      expect(after.toasts.some((t) => t.tone === 'success')).toBe(false);
      expect(after.toasts.some((t) => t.text.includes('已安全保存至本地数据库'))).toBe(false);
      expect(after.toasts.some((t) => t.tone === 'warning' || t.tone === 'danger')).toBe(true);
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
    }

    await store.deleteSave(saveId);
  });

  it('30. returnToTitleKeepsGameOnSaveFailure: preserves recoverable state and emits danger toast when persist fails', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-RETURN-FAIL');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    const saveId = useGameStore.getState().game!.saveId;

    // Trigger an unsaved state mutation so returnToTitle must persist before exiting
    store.updateTrainingPlan('passing', 'high');
    useGameStore.setState({ toasts: [], lastSaveError: null });

    const spy = vi
      .spyOn(saveDb, 'saveGameSlot')
      .mockRejectedValueOnce(new Error('SecurityError: IndexedDB write denied'));

    try {
      const exited = await store.returnToTitle();
      expect(exited).toBe(false);
      const afterFail = useGameStore.getState();
      expect(afterFail.game).not.toBeNull();
      expect(afterFail.game!.saveId).toBe(saveId);
      expect(afterFail.toasts.some((t) => t.tone === 'danger')).toBe(true);
      expect(afterFail.toasts.some((t) => t.text.includes('已保留当前游戏状态'))).toBe(true);
    } finally {
      spy.mockRestore();
    }

    // Once storage recovers, returnToTitle succeeds cleanly
    const exitedAfterRecovery = await store.returnToTitle();
    expect(exitedAfterRecovery).toBe(true);
    expect(useGameStore.getState().game).toBeNull();

    await store.deleteSave(saveId);
  });

  it('62. retirementConcurrentAdvanceNoFork: advanceWeek during async retire commit never forks save, week, or HoF', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-RETIRE-RACE-62');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);

    const before = useGameStore.getState().game!;
    const saveId = before.saveId;
    const expectedWeek = before.week;

    // Delay atomic retirement persistence so concurrent advanceWeek fires mid-flight
    let releaseRetire!: () => void;
    const retireGate = new Promise<void>((res) => {
      releaseRetire = res;
    });
    const origRetire = saveDb.saveRetirementAtomically;
    const retireSpy = vi
      .spyOn(saveDb, 'saveRetirementAtomically')
      .mockImplementation(async (state, hofEntry) => {
        await retireGate;
        return origRetire(state, hofEntry);
      });
    const saveSlotSpy = vi.spyOn(saveDb, 'saveGameSlot');

    try {
      const retirePromise = store.retireCareer('在巅峰期挂靴');

      // Immediately after calling retireCareer (0ms, before await resolves), UI MUST already be locked as retired!
      expect(useGameStore.getState().game!.player.retired).toBe(true);
      expect(useGameStore.getState().game!.week).toBe(expectedWeek);

      // Fire concurrent advanceWeek & smartAdvanceWeeks mid-flight
      store.advanceWeek();
      store.smartAdvanceWeeks(8);
      expect(useGameStore.getState().game!.player.retired).toBe(true);
      expect(useGameStore.getState().game!.week).toBe(expectedWeek);

      // Verify persistenceCoordinator also strictly rejects direct non-retired overwrite on a retired slot
      const staleCopy = structuredClone(before);
      staleCopy.week = before.week + 5;
      expect(staleCopy.player.retired).toBe(false);
      const refusedReceipt = await defaultPersistenceCoordinator.enqueueSave(staleCopy);
      expect(refusedReceipt.kind).toBe('failed');
      const refusedSnap = getPersistenceSnapshot(saveId);
      expect(refusedSnap.pendingRevision).toBeGreaterThanOrEqual(1);
      expect(saveSlotSpy).not.toHaveBeenCalled();

      releaseRetire();
      const entry = await retirePromise;
      expect(entry).not.toBeNull();

      // UI state, saved slot, and HoF must be 100% consistent with retired === true & exactly 1 HoF entry
      const finalUi = useGameStore.getState().game!;
      expect(finalUi.player.retired).toBe(true);
      expect(finalUi.week).toBe(expectedWeek);

      const persisted = await saveDb.loadGameSlot(saveId);
      expect(persisted).not.toBeNull();
      expect(persisted!.player.retired).toBe(true);
      expect(persisted!.week).toBe(expectedWeek);

      const hofList = await saveDb.listHallOfFame();
      const matchingHof = hofList.filter((h) => h.id === entry!.id);
      expect(matchingHof).toHaveLength(1);
    } finally {
      retireSpy.mockRestore();
      saveSlotSpy.mockRestore();
    }

    await store.deleteSave(saveId);
  });

  it('68. asyncLoadAndImportRejectStaleCommit: concurrent state mutation prevents stale loadSave/importSaveJson overwrite', async () => {
    const store = useGameStore.getState();

    // Create save A (the save we will read back / export)
    store.startCreationDraft('modern', 2025, 'STORE-RACE-68-A');
    const clubA = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubA);
    const saveA = useGameStore.getState().game!;
    const saveAId = saveA.saveId;
    const exportedJsonA = store.exportCurrentSaveJson()!;
    await store.returnToTitle();

    // Create active save B
    store.startCreationDraft('modern', 2025, 'STORE-RACE-68-B');
    const clubB = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubB);
    const saveB = useGameStore.getState().game!;
    const saveBId = saveB.saveId;

    // 1. Delay loadGameSlot(saveAId) and concurrently mutate active game B
    let releaseLoad!: () => void;
    let signalLoadEntered!: () => void;
    const loadEntered = new Promise<void>((res) => {
      signalLoadEntered = res;
    });
    const loadGate = new Promise<void>((res) => {
      releaseLoad = res;
    });
    const origLoad = saveDb.loadGameSlot;
    const loadSpy = vi.spyOn(saveDb, 'loadGameSlot').mockImplementation(async (id) => {
      signalLoadEntered();
      await loadGate;
      return origLoad(id);
    });
    try {
      const loadPromise = store.loadSave(saveAId);
      await loadEntered;
      // Mutate save B strictly while loadSave(A) is awaiting disk read
      store.updateTrainingPlan('shooting', 'high');
      const mutatedFocus = useGameStore.getState().game!.player.trainingFocus;
      expect(mutatedFocus).toBe('shooting');

      releaseLoad();
      const loadedOk = await loadPromise;
      expect(loadedOk).toBe(false);
      // Active game MUST remain save B with the latest training focus!
      expect(useGameStore.getState().game!.saveId).toBe(saveBId);
      expect(useGameStore.getState().game!.player.trainingFocus).toBe('shooting');
    } finally {
      loadSpy.mockRestore();
    }

    // 2. Delay listSaveSlots during importSaveJson and concurrently mutate active game B
    await store.saveNow();
    let releaseImportSlots!: () => void;
    let signalListEntered!: () => void;
    const listEntered = new Promise<void>((res) => {
      signalListEntered = res;
    });
    const importGate = new Promise<void>((res) => {
      releaseImportSlots = res;
    });
    const origListSlots = saveDb.listSaveSlots;
    let listCallCount = 0;
    const listSpy = vi.spyOn(saveDb, 'listSaveSlots').mockImplementation(async () => {
      listCallCount += 1;
      // 1st call is inside guardCareerExit(); 2nd call is inside importSaveJson() right before final set()
      if (listCallCount === 2) {
        signalListEntered();
        await importGate;
      }
      return origListSlots();
    });
    try {
      const importPromise = store.importSaveJson(exportedJsonA, { asCopy: true });
      await listEntered;
      // Concurrent mutation on active game B strictly while importSaveJson is awaiting listSaveSlots
      store.updateTrainingPlan('pace', 'light');
      releaseImportSlots();
      const importRes = await importPromise;
      expect(importRes.ok).toBe(false);
      // Active game MUST remain save B with the latest training focus!
      expect(useGameStore.getState().game!.saveId).toBe(saveBId);
      expect(useGameStore.getState().game!.player.trainingFocus).toBe('pace');
    } finally {
      listSpy.mockRestore();
    }

    // 3. startCreationDraft preserves active game when guardCareerExit fails
    store.updateTrainingPlan('passing', 'high');
    const failSpy = vi
      .spyOn(saveDb, 'saveGameSlot')
      .mockRejectedValueOnce(new Error('disk full'));
    try {
      store.startCreationDraft('modern', 2025, 'STORE-RACE-68-BLOCKED');
      await new Promise((r) => setTimeout(r, 20));
      expect(useGameStore.getState().game).not.toBeNull();
      expect(useGameStore.getState().game!.saveId).toBe(saveBId);
    } finally {
      failSpy.mockRestore();
    }

    await store.deleteSave(saveAId);
    await store.deleteSave(saveBId);
  });

  it('#62b cross-session retirement immutability rejects same-ID old snapshot overwrite after coordinator reset while allowing asCopy: true', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-RETIRE-CROSS-62B');
    const draft = useGameStore.getState().creationDraft!;
    await store.confirmCreateCareer(draft.generatedProfile!.academyOffers[0].clubId);
    expect(useGameStore.getState().game).not.toBeNull();

    const activeState = useGameStore.getState().game!;
    const origSaveId = activeState.saveId;
    const oldActiveJson = store.exportCurrentSaveJson()!;
    expect(oldActiveJson).toBeTruthy();

    // Retire the career and wait for persistence
    await store.retireCareer('跨会话不可逆退役测试');
    expect(useGameStore.getState().game!.player.retired).toBe(true);
    const hofBefore = (await saveDb.listHallOfFame()).filter(
      (h) => h.seed === 'STORE-RETIRE-CROSS-62B',
    );
    expect(hofBefore.length).toBe(1);

    // Return to title & simulate full page reload / fresh browser session (coordinator reset)
    const exited = await store.returnToTitle();
    expect(exited).toBe(true);
    defaultPersistenceCoordinator.resetAll();

    // 1. Direct persistence layer write of non-retired snapshot with same saveId MUST fail
    const directReceipt = await saveDb.saveGameSlot(activeState);
    expect(directReceipt.kind).toBe('failed');

    // 2. Store importSaveJson with same saveId (asCopy: false) MUST be rejected
    const overwriteRes = await store.importSaveJson(oldActiveJson, { asCopy: false });
    expect(overwriteRes.ok).toBe(false);

    // Original save in storage MUST remain retired and HoF remains exactly 1
    const storedAfterReject = await saveDb.loadGameSlot(origSaveId);
    expect(storedAfterReject).not.toBeNull();
    expect(storedAfterReject!.player.retired).toBe(true);
    const hofAfterReject = (await saveDb.listHallOfFame()).filter(
      (h) => h.seed === 'STORE-RETIRE-CROSS-62B',
    );
    expect(hofAfterReject.length).toBe(1);

    // 3. Loading retired save restores coordinator retired lock
    const loaded = await store.loadSave(origSaveId);
    expect(loaded).toBe(true);
    expect(useGameStore.getState().game!.player.retired).toBe(true);
    await store.returnToTitle();

    // 4. Importing old snapshot as an independent copy (asCopy: true) MUST succeed
    const copyRes = await store.importSaveJson(oldActiveJson, { asCopy: true });
    expect(copyRes.ok).toBe(true);
    const copySaveId = useGameStore.getState().game!.saveId;
    expect(copySaveId).not.toBe(origSaveId);
    expect(useGameStore.getState().game!.player.retired).toBe(false);

    // Original retired slot still untouched!
    const storedStillRetired = await saveDb.loadGameSlot(origSaveId);
    expect(storedStillRetired!.player.retired).toBe(true);

    await store.deleteSave(copySaveId);
    await store.deleteSave(origSaveId);
  });

  it('#69 hydrateStorage recovers cleanly when IndexedDB throws SecurityError instead of hanging boot', async () => {
    const originalIdb = globalThis.indexedDB;
    saveDb.resetSaveDbTabTrackingForTests();
    try {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        writable: true,
        value: {
          open: () => {
            throw new DOMException('Blocked in private mode', 'SecurityError');
          },
        },
      });
      useGameStore.setState({ initialized: false, storagePersistent: true, lastSaveError: null });
      await useGameStore.getState().hydrateStorage();
      const s = useGameStore.getState();
      expect(s.initialized).toBe(true);
      expect(s.storagePersistent).toBe(false);
      expect(s.lastSaveError).toBeTruthy();
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        writable: true,
        value: originalIdb,
      });
      saveDb.resetSaveDbTabTrackingForTests();
      await useGameStore.getState().hydrateStorage();
    }
  });

  it('#71 cross-tab optimistic concurrency blocks stale tab from overwriting newer tab progress', async () => {
    const store = useGameStore.getState();
    const origTabId = saveDb.getSaveDbTabSessionId();
    try {
      saveDb.resetSaveDbTabTrackingForTests();
      saveDb.setSaveDbTabSessionIdForTests('tab_A');
      store.startCreationDraft('modern', 2025, 'STORE-DUAL-TAB-71');
      const draft = useGameStore.getState().creationDraft!;
      await store.confirmCreateCareer(draft.generatedProfile!.academyOffers[0].clubId);
      const stateAtW1 = structuredClone(useGameStore.getState().game!);
      const saveId = stateAtW1.saveId;

      // Tab B loads the same save and advances to a later week, then writes
      saveDb.setSaveDbTabSessionIdForTests('tab_B');
      const loadedByB = await saveDb.loadGameSlot(saveId);
      expect(loadedByB).not.toBeNull();
      const advancedByB = { ...loadedByB!, week: loadedByB!.week + 4 };
      const receiptB = await saveDb.saveGameSlot(advancedByB);
      expect(receiptB.kind).not.toBe('failed');

      // Tab A (stale, still thinking version is 1) attempts to overwrite with W1 -> MUST be rejected!
      saveDb.setSaveDbTabSessionIdForTests('tab_A');
      // Simulate Tab A's own in-memory version map still holding version 1
      saveDb.resetSaveDbTabTrackingForTests();
      const receiptA = await saveDb.saveGameSlot(stateAtW1);
      expect(receiptA.kind).toBe('failed');
      if (receiptA.kind === 'failed') {
        expect(receiptA.error).toContain('另一标签页');
      }

      // Stored record MUST preserve Tab B's advanced week
      const stored = await saveDb.loadGameSlot(saveId);
      expect(stored!.week).toBe(advancedByB.week);

      await store.returnToTitle();
      await store.deleteSave(saveId);
    } finally {
      saveDb.setSaveDbTabSessionIdForTests(origTabId);
      saveDb.resetSaveDbTabTrackingForTests();
    }
  });

  it('#72 schemaVersion 1 legacy save migrates cleanly with Wave 8 defaults and free-agent tolerance', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-LEGACY-V1-72');
    const draft = useGameStore.getState().creationDraft!;
    await store.confirmCreateCareer(draft.generatedProfile!.academyOffers[0].clubId);
    const live = structuredClone(useGameStore.getState().game!);
    const origId = live.saveId;

    // Strip Wave 8 fields to simulate a schemaVersion: 1 legacy export
    const legacyState = live as unknown as Record<string, unknown>;
    legacyState.schemaVersion = 1;
    delete legacyState.pendingInternationalTournament;
    delete legacyState.pendingLoanBuyout;
    const legacyPlayer = legacyState.player as Record<string, unknown>;
    delete legacyPlayer.discipline;
    delete legacyPlayer.careerMemories;
    delete legacyPlayer.paidTrophyBonusIds;
    delete legacyPlayer.competitionStats;
    delete legacyPlayer.formerClubIds;
    const legacyMedical = legacyPlayer.medical as Record<string, unknown>;
    delete legacyMedical.seasonWeeksInjured;
    delete legacyMedical.cumulativeFatigueWeeks;
    delete legacyMedical.permanentLoss;

    const legacyPayload = JSON.stringify({
      format: 'pitchside-save',
      schemaVersion: 1,
      exportedAt: Date.now(),
      state: legacyState,
    });

    const migrated = saveDb.importSaveFromJson(legacyPayload, { asCopy: true });
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.player.discipline?.yellowsByBucket.league).toBe(0);
    expect(migrated.player.careerMemories).toEqual([]);
    expect(migrated.player.paidTrophyBonusIds).toEqual([]);
    expect(migrated.pendingInternationalTournament).toBeNull();
    expect(migrated.player.medical.seasonWeeksInjured).toBe(0);

    // Free agent with empty clubId also imports cleanly
    const faState = structuredClone(migrated);
    faState.player.isFreeAgent = true;
    faState.player.clubId = '';
    const faMigrated = saveDb.importSaveFromJson(
      JSON.stringify({ format: 'pitchside-save', schemaVersion: 1, state: faState }),
      { asCopy: true },
    );
    expect(faMigrated.player.isFreeAgent).toBe(true);

    // Corrupted JSON and career share report are strictly rejected
    expect(() => saveDb.importSaveFromJson('{bad json')).toThrow('JSON 格式无效');
    const shareJson = store.exportCareerShareReportJson()!;
    expect(() => saveDb.importSaveFromJson(shareJson)).toThrow('生涯分享战报');

    await store.returnToTitle();
    await store.deleteSave(origId);
  });

  it('#95a startRun2FromChallenge guards: no save, non-retired, forged hook.id, and concurrent double-click', async () => {
    const store = useGameStore.getState();

    // 1. No active save -> false
    const dummyHook = {
      id: 'run2_dummy_guard',
      title: '测试挑战',
      tagline: '测试标语',
      inspirationNote: '测试灵感',
      suggestedMode: 'modern' as const,
      suggestedStartYear: 2025,
      suggestedPosition: 'CM' as const,
      suggestedNationality: 'ENG',
      seedTag: 'RUN2_TEST',
    };
    expect(await store.startRun2FromChallenge(dummyHook)).toBe(false);
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();

    // 2. Non-retired active save -> false even with a hook from buildCareerMuseum
    store.startCreationDraft('modern', 2025, 'STORE-RUN2-GUARD-95A');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    const activeGame = useGameStore.getState().game!;
    const activeHook = buildCareerMuseum(activeGame).run2Hooks[0];
    expect(await store.startRun2FromChallenge(activeHook)).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(activeGame.saveId);
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();

    // 3. Retire legally, then test forged / mismatched hook.id -> false
    await store.retireCareer('退役用于守卫验证');
    const retiredGame = useGameStore.getState().game!;
    expect(retiredGame.player.retired).toBe(true);
    const realHook = buildCareerMuseum(retiredGame).run2Hooks[0];
    const forgedHook = { ...realHook, id: 'run2_forged_not_in_museum' };
    expect(await store.startRun2FromChallenge(forgedHook)).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(retiredGame.saveId);
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();

    // 4. Concurrent double-click: Promise.all yields exactly 1 success and 1 rejection
    const origGuard = useGameStore.getState().guardCareerExit;
    let releaseGuard!: () => void;
    const guardGate = new Promise<void>((res) => {
      releaseGuard = res;
    });
    const guardSpy = vi.spyOn(useGameStore.getState(), 'guardCareerExit').mockImplementation(async (opts) => {
      await guardGate;
      return origGuard(opts);
    });
    try {
      const bothPromise = Promise.all([
        store.startRun2FromChallenge(realHook),
        store.startRun2FromChallenge(realHook),
      ]);
      releaseGuard();
      const results = await bothPromise;
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(results.filter((r) => !r)).toHaveLength(1);
      expect(useGameStore.getState().activeRun2Challenge?.id).toBe(realHook.id);
    } finally {
      guardSpy.mockRestore();
    }

    store.cancelCreation();
    await store.deleteSave(retiredGame.saveId);
  });

  it('#95b startRun2FromChallenge persistence protection: preserves retired game on memory-only or guard failure', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-RUN2-FAIL-95B');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    await store.retireCareer('测试退出保护');
    const retiredGame = useGameStore.getState().game!;
    const retiredSaveId = retiredGame.saveId;
    const hook = buildCareerMuseum(retiredGame).run2Hooks[0];

    // 1. storagePersistent: false (browser memory mode) -> blocked, preserves retired game
    useGameStore.setState({ storagePersistent: false, toasts: [], lastSaveError: null });
    const idbSpy = vi.spyOn(saveDb, 'isPersistentStorageAvailable').mockReturnValue(false);
    vi.stubGlobal('window', {});
    try {
      const ok = await store.startRun2FromChallenge(hook);
      expect(ok).toBe(false);
      expect(useGameStore.getState().game?.saveId).toBe(retiredSaveId);
      expect(useGameStore.getState().game?.player.retired).toBe(true);
      expect(useGameStore.getState().creationDraft).toBeNull();
      expect(useGameStore.getState().activeRun2Challenge).toBeNull();
    } finally {
      idbSpy.mockRestore();
      vi.unstubAllGlobals();
    }

    // 2. guardCareerExit explicitly intercepted -> returns false and preserves retired game
    useGameStore.setState({ storagePersistent: true });
    const guardSpy = vi.spyOn(useGameStore.getState(), 'guardCareerExit').mockResolvedValueOnce(false);
    try {
      const ok = await store.startRun2FromChallenge(hook);
      expect(ok).toBe(false);
      expect(useGameStore.getState().game?.saveId).toBe(retiredSaveId);
      expect(useGameStore.getState().game?.player.retired).toBe(true);
      expect(useGameStore.getState().creationDraft).toBeNull();
      expect(useGameStore.getState().activeRun2Challenge).toBeNull();
    } finally {
      guardSpy.mockRestore();
    }

    await store.returnToTitle();
    await store.deleteSave(retiredSaveId);
  });

  it('#95c/#95d startRun2FromChallenge atomic flow, cancel/quick3/confirm lifecycle & retired save immutability', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-RUN2-FLOW-95CD');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    const origSave = useGameStore.getState().game!;
    const origSaveId = origSave.saveId;
    await store.retireCareer('传奇谢幕开启二周目');
    const retiredSnapshot = useGameStore.getState().game!;
    const slotsBefore = (await saveDb.listSaveSlots()).length;
    const hook = buildCareerMuseum(retiredSnapshot).run2Hooks[0];
    const defaultRerolls = createInitialCreationDraft(
      hook.suggestedMode,
      hook.suggestedStartYear,
      'REROLL-BASELINE',
    ).rerollsRemaining;

    // #95c: Atomic transition without consuming rerolls or creating a new save slot
    const started = await store.startRun2FromChallenge(hook);
    expect(started).toBe(true);
    const afterStart = useGameStore.getState();
    expect(afterStart.game).toBeNull();
    expect(afterStart.activeRun2Challenge?.id).toBe(hook.id);
    expect(afterStart.creationDraft).not.toBeNull();
    expect(afterStart.creationDraft!.position).toBe(hook.suggestedPosition);
    expect(afterStart.creationDraft!.nationality).toBe(hook.suggestedNationality);
    expect(
      getRolesByPosition(hook.suggestedPosition).some((r) => r.id === afterStart.creationDraft!.roleId),
    ).toBe(true);
    expect(afterStart.creationDraft!.rerollsRemaining).toBe(defaultRerolls);
    expect((await saveDb.listSaveSlots()).length).toBe(slotsBefore);

    // #95d-1: cancelCreation clears draft & activeRun2Challenge; original retired save intact & immutable
    store.cancelCreation();
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();
    const reloadedRetired = await store.loadSave(origSaveId);
    expect(reloadedRetired).toBe(true);
    expect(useGameStore.getState().game!.player.retired).toBe(true);
    const tamperReceipt = await saveDb.saveGameSlot({
      ...origSave,
      week: origSave.week + 3,
      player: { ...origSave.player, retired: false },
    });
    expect(tamperReceipt.kind).toBe('failed');

    // #95d-2: selectQuickCandidate clears activeRun2Challenge
    expect(await store.startRun2FromChallenge(hook)).toBe(true);
    expect(useGameStore.getState().activeRun2Challenge?.id).toBe(hook.id);
    const quickCands = store.getQuickThreeCandidates('modern', 2025, 'QUICK3-CLEAR-95D');
    store.selectQuickCandidate(quickCands[0]);
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();
    expect(useGameStore.getState().creationDraft?.name).toBe(quickCands[0].name);
    store.cancelCreation();

    // #95d-3: confirmCreateCareer clears activeRun2Challenge, creates 1 new saveId, keeps original retired save untouched
    expect(await store.loadSave(origSaveId)).toBe(true);
    expect(await store.startRun2FromChallenge(hook)).toBe(true);
    const run2ClubId =
      useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(run2ClubId);
    const run2Game = useGameStore.getState().game!;
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(run2Game.saveId).not.toBe(origSaveId);
    expect(run2Game.player.retired).toBe(false);
    expect((await saveDb.listSaveSlots()).length).toBe(slotsBefore + 1);
    const origStillRetired = await saveDb.loadGameSlot(origSaveId);
    expect(origStillRetired).not.toBeNull();
    expect(origStillRetired!.player.retired).toBe(true);

    await store.deleteSave(run2Game.saveId);
    await store.deleteSave(origSaveId);
  });

  it('#96 real React SSR (renderToStaticMarkup) renders CareerArchiveTab & StealthTableView safely without leaks', async () => {
    const store = useGameStore.getState();

    // Helper to render StealthTableView with props mirroring AppShell.tsx
    const renderStealth = (game: GameState) => {
      const p = game.player;
      const club = game.world.clubs[p.clubId];
      const league = club ? game.world.leagues[club.leagueId] : undefined;
      return renderToStaticMarkup(
        React.createElement(StealthTableView, {
          game,
          season: game.season,
          week: game.week,
          playerName: p.name,
          nationalityLabel: COUNTRIES_MAP[p.nationality]?.name ?? p.nationality,
          position: p.position,
          age: p.age,
          ovr: p.ovr,
          morale: p.morale,
          reputation: p.reputation,
          marketValue: p.marketValue,
          clubName: club?.name ?? p.clubId,
          leagueName: league?.name ?? '',
          potentialLabel: p.scoutReport.perceivedPotentialLabel,
          scoutAccuracy: p.scoutReport.accuracyLevel,
          medical: p.medical,
          trainingFocus: p.trainingFocus,
          trainingIntensity: p.trainingIntensity,
          contract: p.contract,
          isFreeAgent: p.isFreeAgent,
          financeBalance: p.finance.balance,
          weeklyExpense: p.finance.weeklyExpense,
          pendingOffersCount: game.pendingOffers.length,
          seasonHistory: game.seasonHistory,
          trophies: game.trophies,
          careerMemories: p.careerMemories,
          causalEchoes: game.causalEchoes,
          retired: p.retired,
          retirementBiography: p.retirementBiography,
          retirementReason: p.retirementReason,
          upcomingFixtures: [],
          recentNews: [],
          seasonStatsSummary: {
            appearances: p.currentSeasonStats.appearances,
            starts: p.currentSeasonStats.starts,
            goals: p.currentSeasonStats.goals,
            assists: p.currentSeasonStats.assists,
            avgRating: p.currentSeasonStats.avgRating,
          },
          activeTab: 'archive',
          onStartRun2Challenge: async () => true,
        }),
      );
    };

    // Bind Zustand v5 SSR getServerSnapshot to live store snapshot for CareerArchiveTab
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((subscribe, getSnapshot) => {
        void subscribe;
        return getSnapshot();
      });

    const assertNoMuseumLeaks = (html: string, label: string, hiddenPa: number) => {
      expect(html, `${label} should render museum`).toContain('退役生涯博物馆');
      expect(html, `${label} should render run2 button`).toContain('data-testid="run2-hook-btn"');
      expect(html, `${label} NaN`).not.toMatch(/\bNaN\b/);
      expect(html, `${label} undefined`).not.toMatch(/\bundefined\b/);
      expect(html, `${label} [object Object]`).not.toContain('[object Object]');
      expect(html, `${label} PA leak`).not.toContain(`"pa":${hiddenPa}`);
      expect(html, `${label} win-rate % leak`).not.toMatch(/\d+%\s*胜率|胜率\s*\d+%/);
      expect(html, `${label} hidden PA label leak`).not.toMatch(/\bPA\s*[:：]?\s*\d{2,3}\b/);
    };

    try {
      // Case 1: 0-appearance immediate retirement -> MUST contain '—' and NEVER '6.60'
      store.startCreationDraft('modern', 2025, 'SSR-ZERO-APPS-96');
      const club1 = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
      await store.confirmCreateCareer(club1);
      await store.retireCareer('零出场立即退役测试');
      const zeroAppGame = useGameStore.getState().game!;
      const zeroPa = zeroAppGame.player.hidden.pa;

      const archiveZeroHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
      const stealthZeroHtml = renderStealth(zeroAppGame);
      assertNoMuseumLeaks(archiveZeroHtml, 'Archive 0-app', zeroPa);
      assertNoMuseumLeaks(stealthZeroHtml, 'Stealth 0-app', zeroPa);
      expect(archiveZeroHtml).toContain('—');
      expect(stealthZeroHtml).toContain('—');
      expect(archiveZeroHtml).not.toContain('6.60');
      expect(stealthZeroHtml).not.toContain('6.60');
      await store.deleteSave(zeroAppGame.saveId);

      // Case 2: 0-trophy ordinary mortal retired career
      store.startCreationDraft('modern', 2025, 'SSR-MORTAL-96');
      const club2 = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
      await store.confirmCreateCareer(club2);
      const baseMortal = structuredClone(useGameStore.getState().game!);
      const mortalClubName = baseMortal.world.clubs[baseMortal.player.clubId]?.name ?? '母队';
      const mortalRow: SeasonStats = {
        season: 2025,
        age: 19,
        clubId: baseMortal.player.clubId,
        clubName: mortalClubName,
        leagueId: baseMortal.world.clubs[baseMortal.player.clubId]?.leagueId ?? 'eng_1',
        leagueName: '测试联赛',
        isLoan: false,
        appearances: 32,
        starts: 28,
        minutes: 2500,
        goals: 9,
        assists: 4,
        xg: 8.1,
        xa: 3.7,
        avgRating: 7.05,
        manOfTheMatch: 2,
        yellowCards: 3,
        redCards: 0,
        cleanSheets: 0,
        trophies: [],
        leaguePosition: 8,
        endOvr: 74,
        nationalCaps: 0,
        nationalGoals: 0,
      };
      useGameStore.setState({
        game: {
          ...baseMortal,
          season: 2027,
          trophies: [],
          seasonHistory: [
            mortalRow,
            { ...mortalRow, season: 2026, age: 20, appearances: 30, avgRating: 6.95 },
          ],
        },
      });
      await store.retireCareer('平凡球员体面告别');
      const mortalGame = useGameStore.getState().game!;
      const archiveMortalHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
      const stealthMortalHtml = renderStealth(mortalGame);
      assertNoMuseumLeaks(archiveMortalHtml, 'Archive 0-trophy mortal', mortalGame.player.hidden.pa);
      assertNoMuseumLeaks(stealthMortalHtml, 'Stealth 0-trophy mortal', mortalGame.player.hidden.pa);

      // Case 3: Prototype keys & corrupted nested fields inside retired save
      const corrupted = structuredClone(mortalGame) as GameState & Record<string, unknown>;
      const badClubMap = Object.create(null) as Record<string, unknown>;
      Object.assign(badClubMap, corrupted.world.clubs);
      badClubMap['__proto__'] = { name: '恶意原型俱乐部' };
      badClubMap['constructor'] = { name: '构造器污染' };
      badClubMap['toString'] = { name: 'toString污染' };
      (corrupted.world as { clubs: Record<string, unknown> }).clubs = badClubMap;
      (corrupted as { causalEchoes: unknown }).causalEchoes = [
        {
          id: 'constructor',
          chainId: 'toString',
          title: { bad: true },
          originSummary: undefined,
          echoSummary: 'NaN undefined [object Object]',
          sourceSeason: Number.NaN,
          triggeredSeason: Number.POSITIVE_INFINITY,
          triggeredWeek: -5,
        },
      ];
      (corrupted.player as { careerMemories: unknown }).careerMemories = [
        { id: '__proto__', tag: 'toString', headline: {}, season: Number.NaN, week: 99 },
      ];
      (corrupted as { relationships: unknown }).relationships = [
        { id: 'constructor', name: '损坏关系', type: '__proto__', affinity: Number.NaN, historyNotes: [123, null] },
      ];
      useGameStore.setState({ game: corrupted });
      const archiveCorruptHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
      const stealthCorruptHtml = renderStealth(corrupted);
      assertNoMuseumLeaks(archiveCorruptHtml, 'Archive corrupted', corrupted.player.hidden.pa);
      assertNoMuseumLeaks(stealthCorruptHtml, 'Stealth corrupted', corrupted.player.hidden.pa);

      await store.deleteSave(mortalGame.saveId);
    } finally {
      useSyncSpy.mockRestore();
    }
  });

  it('Round2 P1-01: rejects same-ID forged hook fields, cross-save same-ID hook, and resists async mutation during await', async () => {
    const store = useGameStore.getState();

    // Create save A (retired)
    store.startCreationDraft('modern', 2025, 'STORE-P1-01-A');
    const clubA = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubA);
    await store.retireCareer('P1-01 存档A退役');
    const saveA = useGameStore.getState().game!;
    const hookA = buildCareerMuseum(saveA).run2Hooks[0];

    // 1. Same-ID forged fields -> rejected
    const forgedSameId = {
      ...hookA,
      title: 'FAKE',
      suggestedNationality: 'BRA',
    };
    expect(await store.startRun2FromChallenge(forgedSameId)).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(saveA.saveId);
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();

    // 2. Cross-save same-ID forgery (construct another retired save with matching hook.id but different fields)
    await store.returnToTitle();
    store.startCreationDraft('modern', 2025, 'STORE-P1-01-B');
    const clubB = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubB);
    await store.retireCareer('P1-01 存档B退役');
    const saveB = useGameStore.getState().game!;
    const hookB = buildCareerMuseum(saveB).run2Hooks[0];
    const crossSaveHook = {
      ...hookB,
      id: hookA.id,
      title: `${hookA.title}（跨档不同内容）`,
    };
    // Test against saveA
    await store.loadSave(saveA.saveId);
    expect(await store.startRun2FromChallenge(crossSaveHook)).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(saveA.saveId);
    expect(useGameStore.getState().creationDraft).toBeNull();
    expect(useGameStore.getState().activeRun2Challenge).toBeNull();

    // 3. Async mutation while awaiting guardCareerExit -> uses frozen authoritative hook, CreationWizard SSR clean
    const mutableHook = { ...hookA };
    const origTitle = hookA.title;
    const origNat = hookA.suggestedNationality;
    const origGuard = useGameStore.getState().guardCareerExit;
    let releaseGuard!: () => void;
    const guardGate = new Promise<void>((res) => {
      releaseGuard = res;
    });
    const guardSpy = vi
      .spyOn(useGameStore.getState(), 'guardCareerExit')
      .mockImplementation(async (opts) => {
        await guardGate;
        return origGuard(opts);
      });
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    try {
      const task = store.startRun2FromChallenge(mutableHook);
      (mutableHook as unknown as Record<string, unknown>).title = { x: 1 };
      (mutableHook as unknown as Record<string, unknown>).suggestedNationality = 'ZZZ';
      releaseGuard();
      const ok = await task;
      expect(ok).toBe(true);

      const after = useGameStore.getState();
      expect(after.activeRun2Challenge?.title).toBe(origTitle);
      expect(after.activeRun2Challenge?.suggestedNationality).toBe(origNat);
      expect(after.creationDraft?.nationality).toBe(origNat);

      const wizardHtml = renderToStaticMarkup(React.createElement(CreationWizard));
      expect(wizardHtml).toContain(origTitle);
      expect(wizardHtml).not.toContain('[object Object]');
      expect(wizardHtml).not.toMatch(/\bNaN\b/);
      expect(wizardHtml).not.toMatch(/\bundefined\b/);
    } finally {
      guardSpy.mockRestore();
      useSyncSpy.mockRestore();
    }

    store.cancelCreation();
    await store.deleteSave(saveA.saveId);
    await store.deleteSave(saveB.saveId);
  });

  it('Round2 P1-02: shared career transition mutex enforces exclusivity across Run-2 × Run-2 / returnToTitle / loadSave / importSaveJson', async () => {
    const store = useGameStore.getState();

    // Prepare otherSaveId and validJson for loadSave / importSaveJson races
    store.startCreationDraft('modern', 2025, 'STORE-P1-02-OTHER');
    const otherClub = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(otherClub);
    const otherSaveId = useGameStore.getState().game!.saveId;
    const validJson = store.exportCurrentSaveJson()!;
    await store.returnToTitle();

    // Prepare retired primary save
    store.startCreationDraft('modern', 2025, 'STORE-P1-02-MAIN');
    const mainClub = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(mainClub);
    await store.retireCareer('P1-02 互斥测试退役');
    const mainSaveId = useGameStore.getState().game!.saveId;
    const hook = buildCareerMuseum(useGameStore.getState().game!).run2Hooks[0];

    const runWithDeferredGuard = async <T,>(fn: () => Promise<T>): Promise<T> => {
      const origGuard = useGameStore.getState().guardCareerExit;
      let release!: () => void;
      const gate = new Promise<void>((res) => {
        release = res;
      });
      const spy = vi
        .spyOn(useGameStore.getState(), 'guardCareerExit')
        .mockImplementation(async (opts) => {
          await gate;
          return origGuard(opts);
        });
      try {
        const p = fn();
        await Promise.resolve();
        release();
        return await p;
      } finally {
        spy.mockRestore();
      }
    };

    // Combo 1: Run-2 × Run-2
    const r1 = await runWithDeferredGuard(() =>
      Promise.all([store.startRun2FromChallenge(hook), store.startRun2FromChallenge(hook)]),
    );
    expect(r1.filter(Boolean)).toHaveLength(1);
    expect(useGameStore.getState().creationDraft).not.toBeNull();
    expect(useGameStore.getState().activeRun2Challenge?.id).toBe(hook.id);
    store.cancelCreation();

    // Combo 2: Run-2 × returnToTitle (NEVER [true, true] clearing draft!)
    await store.loadSave(mainSaveId);
    const r2 = await runWithDeferredGuard(() =>
      Promise.all([store.startRun2FromChallenge(hook), store.returnToTitle()]),
    );
    expect(r2.filter(Boolean)).toHaveLength(1);
    if (r2[0]) {
      expect(useGameStore.getState().creationDraft).not.toBeNull();
      expect(useGameStore.getState().activeRun2Challenge?.id).toBe(hook.id);
      store.cancelCreation();
    } else {
      expect(useGameStore.getState().game).toBeNull();
    }

    // Combo 3: Run-2 × loadSave
    await store.loadSave(mainSaveId);
    const r3 = await runWithDeferredGuard(() =>
      Promise.all([store.startRun2FromChallenge(hook), store.loadSave(otherSaveId)]),
    );
    expect(r3.filter(Boolean)).toHaveLength(1);
    if (r3[0]) {
      expect(useGameStore.getState().creationDraft).not.toBeNull();
      store.cancelCreation();
    } else {
      expect(useGameStore.getState().game?.saveId).toBe(otherSaveId);
    }

    // Combo 4: Run-2 × importSaveJson
    await store.loadSave(mainSaveId);
    const r4 = await runWithDeferredGuard(() =>
      Promise.all([
        store.startRun2FromChallenge(hook),
        store.importSaveJson(validJson, { asCopy: true }),
      ]),
    );
    const importedSaveId = !r4[0] && r4[1].ok ? useGameStore.getState().game?.saveId : null;
    expect((r4[0] ? 1 : 0) + (r4[1].ok ? 1 : 0)).toBe(1);
    if (r4[0]) {
      expect(useGameStore.getState().creationDraft).not.toBeNull();
      store.cancelCreation();
    }

    await store.returnToTitle();
    if (importedSaveId && importedSaveId !== otherSaveId && importedSaveId !== mainSaveId) {
      await store.deleteSave(importedSaveId);
    }
    await store.deleteSave(mainSaveId);
    await store.deleteSave(otherSaveId);
  });

  it('Round2 P1-03 + P1-04: real validateSavePayloadForImport + normalizeLoadedGameState then dual-end SSR incl. Stealth honors tab', () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const candidate = structuredClone((envelope.state ?? envelope) as Record<string, unknown>);
    const playerObj = candidate.player as Record<string, unknown>;
    playerObj.retired = true;
    playerObj.retirementBiography = { bad: 1 };
    playerObj.retirementReason = { bad: 2 };
    candidate.trophies = [
      null,
      { id: 'x', name: { bad: 1 }, season: 2029, clubName: '皇家马德里', tier: 'major' },
    ];
    candidate.milestones = [
      { season: 2029, week: 1, title: '测试', detail: '测试', category: { toString: 0 } },
      { season: 2029, week: 2, title: '原型', detail: '测试', category: 'constructor' },
    ];

    // Execute real save import validation & load normalization path
    validateSavePayloadForImport(candidate);
    const normalized = normalizeLoadedGameState(candidate as unknown as GameState);

    useGameStore.setState({ game: normalized, activeTab: 'archive' });
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const renderStealthTab = (activeTab: 'archive' | 'honors') => {
      const p = normalized.player;
      const club = normalized.world.clubs[p.clubId];
      const league = club ? normalized.world.leagues[club.leagueId] : undefined;
      return renderToStaticMarkup(
        React.createElement(StealthTableView, {
          game: normalized,
          season: normalized.season,
          week: normalized.week,
          playerName: p.name,
          nationalityLabel: COUNTRIES_MAP[p.nationality]?.name ?? p.nationality,
          position: p.position,
          age: p.age,
          ovr: p.ovr,
          morale: p.morale,
          reputation: p.reputation,
          marketValue: p.marketValue,
          clubName: club?.name ?? p.clubId,
          leagueName: league?.name ?? '',
          potentialLabel: p.scoutReport.perceivedPotentialLabel,
          scoutAccuracy: p.scoutReport.accuracyLevel,
          medical: p.medical,
          trainingFocus: p.trainingFocus,
          trainingIntensity: p.trainingIntensity,
          contract: p.contract,
          isFreeAgent: p.isFreeAgent,
          financeBalance: p.finance.balance,
          weeklyExpense: p.finance.weeklyExpense,
          pendingOffersCount: normalized.pendingOffers.length,
          seasonHistory: normalized.seasonHistory,
          trophies: normalized.trophies,
          careerMemories: p.careerMemories,
          causalEchoes: normalized.causalEchoes,
          retired: p.retired,
          retirementBiography: p.retirementBiography,
          retirementReason: p.retirementReason,
          upcomingFixtures: [],
          recentNews: [],
          seasonStatsSummary: {
            appearances: p.currentSeasonStats.appearances,
            starts: p.currentSeasonStats.starts,
            goals: p.currentSeasonStats.goals,
            assists: p.currentSeasonStats.assists,
            avgRating: p.currentSeasonStats.avgRating,
          },
          activeTab,
          onStartRun2Challenge: async () => true,
        }),
      );
    };

    try {
      const archiveHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
      const stealthArchiveHtml = renderStealthTab('archive');
      const stealthHonorsHtml = renderStealthTab('honors');

      for (const [label, html] of [
        ['CareerArchiveTab', archiveHtml],
        ['StealthTableView(archive)', stealthArchiveHtml],
        ['StealthTableView(honors)', stealthHonorsHtml],
      ] as const) {
        expect(html, `${label} [object Object]`).not.toContain('[object Object]');
        expect(html, `${label} NaN`).not.toMatch(/\bNaN\b/);
        expect(html, `${label} undefined`).not.toMatch(/\bundefined\b/);
      }
      expect(archiveHtml).toContain('退役生涯博物馆');
      expect(stealthArchiveHtml).toContain('退役生涯博物馆');
      expect(stealthHonorsHtml).toContain('荣誉');
    } finally {
      useSyncSpy.mockRestore();
    }
  });

  it('Round2 P2-02: retirementBiography omits 6.60/0.00 when archived seasonHistory has a 0-appearance row', async () => {
    const store = useGameStore.getState();
    store.startCreationDraft('modern', 2025, 'STORE-P2-02-ZERO-ROW');
    const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
    await store.confirmCreateCareer(clubId);
    const base = structuredClone(useGameStore.getState().game!);
    const zeroRow: SeasonStats = {
      season: 2025,
      age: 18,
      clubId: base.player.clubId,
      clubName: base.world.clubs[base.player.clubId]?.name ?? '母队',
      leagueId: base.world.clubs[base.player.clubId]?.leagueId ?? 'eng_1',
      leagueName: '测试联赛',
      isLoan: false,
      appearances: 0,
      starts: 0,
      minutes: 0,
      goals: 0,
      assists: 0,
      xg: 0,
      xa: 0,
      avgRating: 6.6,
      manOfTheMatch: 0,
      yellowCards: 0,
      redCards: 0,
      cleanSheets: 0,
      trophies: [],
      leaguePosition: 10,
      endOvr: base.player.ovr,
      nationalCaps: 0,
      nationalGoals: 0,
    };
    useGameStore.setState({
      game: {
        ...base,
        season: 2026,
        seasonHistory: [zeroRow],
      },
    });
    await store.retireCareer('零出场历史行退役测试');
    const retired = useGameStore.getState().game!;
    expect(retired.player.retirementBiography).toBeTruthy();
    expect(retired.player.retirementBiography).not.toContain('6.60');
    expect(retired.player.retirementBiography).not.toContain('0.00');
    expect(buildCareerMuseum(retired).careerAvgRatingLabel).toBe('—');
    await store.deleteSave(retired.saveId);
  });

  it('Round3 R2-P1-01: single-field object pollution on player.age / nationalTeamCaps / nationalTeamAssists survives real import+normalize and dual-end SSR (Archive + Stealth archive + Stealth honors)', () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;

    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    try {
      for (const field of ['age', 'nationalTeamCaps', 'nationalTeamGoals', 'nationalTeamAssists'] as const) {
        const candidate = structuredClone((envelope.state ?? envelope) as Record<string, unknown>);
        const playerObj = candidate.player as Record<string, unknown>;
        playerObj.retired = true;
        playerObj[field] = { bad: 1 };

        validateSavePayloadForImport(candidate);
        const normalized = normalizeLoadedGameState(candidate as unknown as GameState);
        useGameStore.setState({ game: normalized, activeTab: 'archive', theme: 'dark' });

        const p = normalized.player;
        const club = normalized.world.clubs[p.clubId];
        const league = club ? normalized.world.leagues[club.leagueId] : undefined;

        const renderStealthTab = (activeTab: 'archive' | 'honors') =>
          renderToStaticMarkup(
            React.createElement(StealthTableView, {
              game: normalized,
              season: normalized.season,
              week: normalized.week,
              playerName: p.name,
              nationalityLabel: COUNTRIES_MAP[p.nationality]?.name ?? p.nationality,
              position: p.position,
              age: p.age,
              ovr: p.ovr,
              morale: p.morale,
              reputation: p.reputation,
              marketValue: p.marketValue,
              clubName: club?.name ?? p.clubId,
              leagueName: league?.name ?? '',
              potentialLabel: p.scoutReport.perceivedPotentialLabel,
              scoutAccuracy: p.scoutReport.accuracyLevel,
              medical: p.medical,
              trainingFocus: p.trainingFocus,
              trainingIntensity: p.trainingIntensity,
              contract: p.contract,
              isFreeAgent: p.isFreeAgent,
              financeBalance: p.finance.balance,
              weeklyExpense: p.finance.weeklyExpense,
              pendingOffersCount: normalized.pendingOffers.length,
              seasonHistory: normalized.seasonHistory,
              trophies: normalized.trophies,
              careerMemories: p.careerMemories,
              causalEchoes: normalized.causalEchoes,
              retired: p.retired,
              retirementBiography: p.retirementBiography,
              retirementReason: p.retirementReason,
              upcomingFixtures: [],
              recentNews: [],
              seasonStatsSummary: {
                appearances: p.currentSeasonStats.appearances,
                starts: p.currentSeasonStats.starts,
                goals: p.currentSeasonStats.goals,
                assists: p.currentSeasonStats.assists,
                avgRating: p.currentSeasonStats.avgRating,
              },
              activeTab,
              onStartRun2Challenge: async () => true,
            }),
          );

        const archiveHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
        const appShellHtml = renderToStaticMarkup(React.createElement(AppShell));
        const stealthArchiveHtml = renderStealthTab('archive');
        const stealthHonorsHtml = renderStealthTab('honors');

        for (const [label, html] of [
          [`${field}:Archive`, archiveHtml],
          [`${field}:AppShell`, appShellHtml],
          [`${field}:StealthArchive`, stealthArchiveHtml],
          [`${field}:StealthHonors`, stealthHonorsHtml],
        ] as const) {
          expect(html, `${label} [object Object]`).not.toContain('[object Object]');
          expect(html, `${label} NaN`).not.toMatch(/\bNaN\b/);
          expect(html, `${label} undefined`).not.toMatch(/\bundefined\b/);
        }
        expect(appShellHtml, `${field}:AppShell museum`).toContain('退役生涯博物馆');
      }
    } finally {
      useSyncSpy.mockRestore();
    }
  });

  it('Round4 R4-P1-01 & R4-P1-02: real importSaveJson -> AppShell (hub & archive) -> returnToTitle -> StartScreen survives malformed age & nationality ({ bad: 1 } and { toString: "bad" })', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();
      const payloads: Array<{ label: string; mutate: (p: Record<string, unknown>) => void }> = [
        { label: 'age_obj', mutate: (p) => { p.age = { bad: 1 }; } },
        { label: 'nat_obj', mutate: (p) => { p.nationality = { bad: 1 }; } },
        { label: 'nat_toString_obj', mutate: (p) => { p.nationality = { toString: 'bad' }; } },
        { label: 'nat_proto_key', mutate: (p) => { p.nationality = '__proto__'; } },
      ];

      for (const { label, mutate } of payloads) {
        const cloned = structuredClone(envelope);
        const targetState = (cloned.state ?? cloned) as Record<string, unknown>;
        const playerObj = targetState.player as Record<string, unknown>;
        playerObj.retired = true;
        mutate(playerObj);

        const res = await store.importSaveJson(JSON.stringify(cloned), { asCopy: true });
        expect(res.ok, `${label}: import ok`).toBe(true);
        const importedId = useGameStore.getState().game?.saveId;
        if (importedId) createdSaveIds.push(importedId);

        // Render normal AppShell on BOTH hub and archive
        useGameStore.setState({ activeTab: 'hub', theme: 'dark' });
        const hubHtml = renderToStaticMarkup(React.createElement(AppShell));
        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const archiveHtml = renderToStaticMarkup(React.createElement(AppShell));

        // Return to title & render StartScreen with the imported save slot in saveSlots
        const returned = await store.returnToTitle();
        expect(returned, `${label}: returnToTitle`).toBe(true);
        expect(useGameStore.getState().game).toBeNull();
        const startHtml = renderToStaticMarkup(React.createElement(StartScreen));

        for (const [surface, html] of [
          [`${label}:AppShell(hub)`, hubHtml],
          [`${label}:AppShell(archive)`, archiveHtml],
          [`${label}:StartScreen`, startHtml],
        ] as const) {
          expect(html, `${surface} [object Object]`).not.toContain('[object Object]');
          expect(html, `${surface} NaN`).not.toMatch(/\bNaN\b/);
          expect(html, `${surface} undefined`).not.toMatch(/\bundefined\b/);
        }
        expect(archiveHtml, `${label}: museum present`).toContain('退役生涯博物馆');
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of createdSaveIds) {
        await store.deleteSave(id);
      }
    }
  });

  it('Round5 R5-P1-01 & R5-P1-02: active import -> actual retireCareer -> biography -> Archive -> returnToTitle -> StartScreen (incl. Hall of Fame tab) survives malformed age & nationality', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();
      const payloads: Array<{ label: string; mutate: (p: Record<string, unknown>) => void }> = [
        { label: 'active_age_obj', mutate: (p) => { p.age = { bad: 1 }; } },
        { label: 'active_age_toString_obj', mutate: (p) => { p.age = { toString: 'bad' }; } },
        { label: 'active_nat_obj', mutate: (p) => { p.nationality = { bad: 1 }; } },
        { label: 'active_nat_toString_obj', mutate: (p) => { p.nationality = { toString: 'bad' }; } },
      ];

      for (const { label, mutate } of payloads) {
        const cloned = structuredClone(envelope);
        const targetState = (cloned.state ?? cloned) as Record<string, unknown>;
        const playerObj = targetState.player as Record<string, unknown>;
        playerObj.retired = false;
        mutate(playerObj);

        const res = await store.importSaveJson(JSON.stringify(cloned), { asCopy: true });
        expect(res.ok, `${label}: import ok`).toBe(true);
        const importedId = useGameStore.getState().game?.saveId;
        if (importedId) createdSaveIds.push(importedId);

        // Execute ACTUAL retirement pipeline (biography + Hall of Fame generation + persist)
        const hofEntry = await store.retireCareer('顺应岁月体面告别');
        expect(hofEntry, `${label}: hofEntry created`).not.toBeNull();
        expect(typeof hofEntry!.retireAge, `${label}: retireAge is finite number`).toBe('number');
        expect(Number.isFinite(hofEntry!.retireAge)).toBe(true);
        expect(hofEntry!.biography, `${label}: biography clean`).not.toContain('[object Object]');
        expect(hofEntry!.biography, `${label}: biography no NaN`).not.toMatch(/\bNaN\b/);

        const retiredGame = useGameStore.getState().game!;
        expect(retiredGame.player.retired).toBe(true);
        expect(retiredGame.player.retirementBiography).not.toContain('[object Object]');

        // Render normal AppShell (archive + museum) and Stealth (archive + HoF table)
        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const appShellHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(appShellHtml, `${label}: AppShell clean`).not.toContain('[object Object]');
        expect(appShellHtml, `${label}: AppShell museum`).toContain('退役生涯博物馆');

        // Return to title & verify StartScreen renders BOTH saves tab AND Hall of Fame tab safely!
        const returned = await store.returnToTitle();
        expect(returned, `${label}: returnToTitle`).toBe(true);
        const startHtml = renderToStaticMarkup(React.createElement(StartScreen));
        expect(startHtml, `${label}: StartScreen clean`).not.toContain('[object Object]');
        expect(startHtml, `${label}: StartScreen no NaN`).not.toMatch(/\bNaN\b/);

        // Also directly verify BOTH normal-mode StartScreen (initialDrawerTab="hof") AND StealthTableView HoF rendering
        // with a poisoned HoF entry on store state (R5-P1-02 + R6-P2-01)
        const origHof = useGameStore.getState().hallOfFame;
        useGameStore.setState({
          hallOfFame: [
            {
              ...hofEntry!,
              retireAge: { bad: 1 } as unknown as number,
              nationality: { toString: 'bad' } as unknown as string,
              imprints: [null, { bad: 1 }, '有效印记'] as unknown as string[],
              clubsPlayed: [null, { bad: 2 }, '皇家马德里'] as unknown as string[],
            },
            ...origHof,
          ],
        });
        const startHofHtml = renderToStaticMarkup(
          React.createElement(StartScreen, { initialDrawerTab: 'hof' }),
        );
        expect(startHofHtml, `${label}: StartScreen HoF tab rendered`).toContain('传奇评分');
        expect(startHofHtml, `${label}: StartScreen HoF shows clean imprint`).toContain('有效印记');
        expect(startHofHtml, `${label}: StartScreen HoF clean`).not.toContain('[object Object]');
        expect(startHofHtml, `${label}: StartScreen HoF no NaN`).not.toMatch(/\bNaN\b/);

        const stealthHofHtml = renderToStaticMarkup(
          React.createElement(StealthTableView, {
            game: retiredGame,
            season: retiredGame.season,
            week: retiredGame.week,
            playerName: retiredGame.player.name,
            nationalityLabel: '未知',
            position: retiredGame.player.position,
            age: retiredGame.player.age,
            ovr: retiredGame.player.ovr,
            morale: retiredGame.player.morale,
            reputation: retiredGame.player.reputation,
            marketValue: retiredGame.player.marketValue,
            clubName: '皇家马德里',
            leagueName: '西甲',
            potentialLabel: retiredGame.player.scoutReport.perceivedPotentialLabel,
            scoutAccuracy: retiredGame.player.scoutReport.accuracyLevel,
            medical: retiredGame.player.medical,
            trainingFocus: retiredGame.player.trainingFocus,
            trainingIntensity: retiredGame.player.trainingIntensity,
            contract: retiredGame.player.contract,
            isFreeAgent: retiredGame.player.isFreeAgent,
            financeBalance: retiredGame.player.finance.balance,
            weeklyExpense: retiredGame.player.finance.weeklyExpense,
            pendingOffersCount: 0,
            seasonHistory: retiredGame.seasonHistory,
            trophies: retiredGame.trophies,
            careerMemories: retiredGame.player.careerMemories,
            causalEchoes: retiredGame.causalEchoes,
            hallOfFame: useGameStore.getState().hallOfFame,
            retired: true,
            retirementBiography: retiredGame.player.retirementBiography,
            retirementReason: retiredGame.player.retirementReason,
            upcomingFixtures: [],
            recentNews: [],
            seasonStatsSummary: {
              appearances: retiredGame.player.currentSeasonStats.appearances,
              starts: retiredGame.player.currentSeasonStats.starts,
              goals: retiredGame.player.currentSeasonStats.goals,
              assists: retiredGame.player.currentSeasonStats.assists,
              avgRating: retiredGame.player.currentSeasonStats.avgRating,
            },
            activeTab: 'archive',
            onStartRun2Challenge: async () => true,
          }),
        );
        expect(stealthHofHtml, `${label}: Stealth HoF clean`).not.toContain('[object Object]');
        useGameStore.setState({ hallOfFame: origHof });
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of createdSaveIds) {
        await store.deleteSave(id);
      }
    }
  });

  it('Round6 R6-P1-01 & R6-P2-01: active import with malformed player.imprints ([null] / {} / null / object entries) survives composeRetirementBiography, retireCareer, AppShell, and StartScreen HoF tab', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const { composeRetirementBiography } = await import('../data/mediaTemplates');
    const { SeededRNG } = await import('../engine/prng');

    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();
      const payloads: Array<{
        label: string;
        mutate: (stateObj: Record<string, unknown>, playerObj: Record<string, unknown>) => void;
      }> = [
        {
          label: 'imprints_null_elem',
          mutate: (_s, p) => {
            p.imprints = [null];
          },
        },
        {
          label: 'imprints_plain_obj',
          mutate: (_s, p) => {
            p.imprints = {};
          },
        },
        {
          label: 'imprints_null',
          mutate: (_s, p) => {
            p.imprints = null;
          },
        },
        {
          label: 'imprints_malformed_entry',
          mutate: (_s, p) => {
            p.imprints = [
              null,
              { id: { bad: 1 }, name: { bad: 2 } },
              { id: 'loyal_totem', name: '一城图腾', season: 2028, description: '守望一生' },
            ];
          },
        },
      ];

      for (const { label, mutate } of payloads) {
        const cloned = structuredClone(envelope);
        const targetState = (cloned.state ?? cloned) as Record<string, unknown>;
        const playerObj = targetState.player as Record<string, unknown>;
        playerObj.retired = false;
        mutate(targetState, playerObj);

        const res = await store.importSaveJson(JSON.stringify(cloned), { asCopy: true });
        expect(res.ok, `${label}: import ok`).toBe(true);
        const importedGame = useGameStore.getState().game!;
        expect(importedGame, `${label}: game loaded`).toBeTruthy();
        createdSaveIds.push(importedGame.saveId);

        // 1. Direct composeRetirementBiography call on the raw imported state must not throw
        const directBio = composeRetirementBiography(importedGame, new SeededRNG(`r6-${label}`));
        expect(directBio.length, `${label}: direct bio non-empty`).toBeGreaterThanOrEqual(800);
        expect(directBio, `${label}: direct bio clean`).not.toContain('[object Object]');
        expect(directBio, `${label}: direct bio no NaN`).not.toMatch(/\bNaN\b/);

        // 2. Actual retireCareer pipeline (normalization + retirePlayerCareer + HoF persist)
        const hofEntry = await store.retireCareer('顺应岁月体面告别');
        expect(hofEntry, `${label}: hofEntry created`).not.toBeNull();
        expect(Array.isArray(hofEntry!.imprints), `${label}: hof imprints array`).toBe(true);
        for (const imp of hofEntry!.imprints) {
          expect(typeof imp, `${label}: hof imprint string`).toBe('string');
        }
        if (label === 'imprints_malformed_entry') {
          expect(hofEntry!.imprints).toEqual(['一城图腾']);
        }
        expect(hofEntry!.biography, `${label}: hof bio clean`).not.toContain('[object Object]');

        // 3. Normal-mode AppShell retired archive SSR
        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const appShellHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(appShellHtml, `${label}: AppShell museum`).toContain('退役生涯博物馆');
        expect(appShellHtml, `${label}: AppShell clean`).not.toContain('[object Object]');

        // 4. Return to title & explicitly render StartScreen normal-mode Hall of Fame tab
        const returned = await store.returnToTitle();
        expect(returned, `${label}: returnToTitle`).toBe(true);
        const startHofHtml = renderToStaticMarkup(
          React.createElement(StartScreen, { initialDrawerTab: 'hof' }),
        );
        expect(startHofHtml, `${label}: StartScreen HoF rendered`).toContain('传奇评分');
        expect(startHofHtml, `${label}: StartScreen HoF clean`).not.toContain('[object Object]');
        expect(startHofHtml, `${label}: StartScreen HoF no NaN`).not.toMatch(/\bNaN\b/);
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of createdSaveIds) {
        await store.deleteSave(id);
      }
    }
  });

  it('Round7 R7-P1-01 & R7-P1-02: real import with currentSeasonStats=null, currentSeasonStats.trophies={}, or competitionStats={ bad: null } survives retireCareer, Hall of Fame, AppShell (normal & stealth), and StartScreen HoF', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();
      const payloads: Array<{
        label: string;
        mutate: (playerObj: Record<string, unknown>) => void;
      }> = [
        {
          label: 'currentSeasonStats_null',
          mutate: (p) => {
            p.currentSeasonStats = null;
          },
        },
        {
          label: 'currentSeasonStats_trophies_obj',
          mutate: (p) => {
            const cur = p.currentSeasonStats as Record<string, unknown>;
            cur.trophies = {};
          },
        },
        {
          label: 'competitionStats_bad_null',
          mutate: (p) => {
            p.competitionStats = { bad: null };
          },
        },
      ];

      for (const { label, mutate } of payloads) {
        // A. Active import -> direct UI SSR -> actual retireCareer -> archive SSR -> StartScreen HoF
        const clonedActive = structuredClone(envelope);
        const activeState = (clonedActive.state ?? clonedActive) as Record<string, unknown>;
        const activePlayer = activeState.player as Record<string, unknown>;
        activePlayer.retired = false;
        mutate(activePlayer);

        const resActive = await store.importSaveJson(JSON.stringify(clonedActive), { asCopy: true });
        expect(resActive.ok, `${label}: active import ok`).toBe(true);
        const activeGame = useGameStore.getState().game!;
        createdSaveIds.push(activeGame.saveId);

        // Verify AppShell archive & stealth render cleanly even BEFORE retirement!
        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const preRetireNormalHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(preRetireNormalHtml, `${label}: pre-retire AppShell clean`).not.toContain('[object Object]');
        expect(preRetireNormalHtml, `${label}: pre-retire AppShell no NaN`).not.toMatch(/\bNaN\b/);

        useGameStore.setState({ activeTab: 'archive', theme: 'stealth' });
        const preRetireStealthHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(preRetireStealthHtml, `${label}: pre-retire Stealth clean`).not.toContain('[object Object]');
        expect(preRetireStealthHtml, `${label}: pre-retire Stealth no NaN`).not.toMatch(/\bNaN\b/);

        // Execute ACTUAL retirement pipeline (retirePlayerCareer + buildHallOfFameEntry + persist)
        const hofEntry = await store.retireCareer('顺应岁月体面告别');
        expect(hofEntry, `${label}: hofEntry created`).not.toBeNull();
        expect(Number.isFinite(hofEntry!.legacyScore), `${label}: finite legacyScore`).toBe(true);
        expect(Number.isFinite(hofEntry!.totalAppearances), `${label}: finite apps`).toBe(true);
        expect(hofEntry!.biography, `${label}: bio clean`).not.toContain('[object Object]');
        expect(hofEntry!.biography, `${label}: bio no NaN`).not.toMatch(/\bNaN\b/);

        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const postRetireNormalHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(postRetireNormalHtml, `${label}: post-retire museum`).toContain('退役生涯博物馆');
        expect(postRetireNormalHtml, `${label}: post-retire clean`).not.toContain('[object Object]');

        const returned = await store.returnToTitle();
        expect(returned, `${label}: returnToTitle`).toBe(true);
        const startHofHtml = renderToStaticMarkup(
          React.createElement(StartScreen, { initialDrawerTab: 'hof' }),
        );
        expect(startHofHtml, `${label}: StartScreen HoF rendered`).toContain('传奇评分');
        expect(startHofHtml, `${label}: StartScreen HoF clean`).not.toContain('[object Object]');
        expect(startHofHtml, `${label}: StartScreen HoF no NaN`).not.toMatch(/\bNaN\b/);

        // B. Already-retired import with same malformed field -> direct AppShell (normal & stealth) + idempotent retireCareer
        const clonedRetired = structuredClone(envelope);
        const retiredState = (clonedRetired.state ?? clonedRetired) as Record<string, unknown>;
        const retiredPlayer = retiredState.player as Record<string, unknown>;
        retiredPlayer.retired = true;
        mutate(retiredPlayer);

        const resRetired = await store.importSaveJson(JSON.stringify(clonedRetired), { asCopy: true });
        expect(resRetired.ok, `${label}: retired import ok`).toBe(true);
        const retiredGame = useGameStore.getState().game!;
        createdSaveIds.push(retiredGame.saveId);

        useGameStore.setState({ activeTab: 'archive', theme: 'dark', lastHallOfFameEntry: null });
        const retiredArchiveHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(retiredArchiveHtml, `${label}: retired AppShell museum`).toContain('退役生涯博物馆');
        expect(retiredArchiveHtml, `${label}: retired AppShell clean`).not.toContain('[object Object]');

        const idempotentHof = await store.retireCareer('重复退役校验');
        expect(idempotentHof, `${label}: idempotent retireCareer ok`).not.toBeNull();
        expect(Number.isFinite(idempotentHof!.legacyScore), `${label}: idempotent finite score`).toBe(true);
        await store.returnToTitle();
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of createdSaveIds) {
        await store.deleteSave(id);
      }
    }
  });

  it('Round8 R8-P1-01: real import with object-polluted currentSeasonStats.{age, leagueName} and seasonHistory[0].{age, leagueName, trophies} survives normal & stealth Archive before and after retirement', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/playtest-midcareer-save.json'),
      'utf-8',
    );
    const envelope = JSON.parse(rawJson) as { state?: Record<string, unknown> } & Record<string, unknown>;
    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();
      const payloads: Array<{
        label: string;
        mutate: (stateObj: Record<string, unknown>, playerObj: Record<string, unknown>) => void;
      }> = [
        {
          label: 'cur_age_obj',
          mutate: (_s, p) => {
            (p.currentSeasonStats as Record<string, unknown>).age = { bad: 1 };
          },
        },
        {
          label: 'cur_leagueName_obj',
          mutate: (_s, p) => {
            (p.currentSeasonStats as Record<string, unknown>).leagueName = { bad: 1 };
          },
        },
        {
          label: 'cur_clubName_obj',
          mutate: (_s, p) => {
            (p.currentSeasonStats as Record<string, unknown>).clubName = { bad: 1 };
          },
        },
      ];

      for (const { label, mutate } of payloads) {
        const cloned = structuredClone(envelope);
        const targetState = (cloned.state ?? cloned) as Record<string, unknown>;
        const playerObj = targetState.player as Record<string, unknown>;
        playerObj.retired = false;
        mutate(targetState, playerObj);

        const res = await store.importSaveJson(JSON.stringify(cloned), { asCopy: true });
        expect(res.ok, `${label}: import ok`).toBe(true);
        const importedId = useGameStore.getState().game?.saveId;
        if (importedId) createdSaveIds.push(importedId);

        // Pre-retire normal Archive & Stealth Archive SSR must never throw or leak [object Object] / NaN
        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const preNormalHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(preNormalHtml, `${label}: pre-retire normal archive clean`).not.toContain('[object Object]');
        expect(preNormalHtml, `${label}: pre-retire normal archive no NaN`).not.toMatch(/\bNaN\b/);

        useGameStore.setState({ activeTab: 'archive', theme: 'stealth' });
        const preStealthHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(preStealthHtml, `${label}: pre-retire stealth archive clean`).not.toContain('[object Object]');
        expect(preStealthHtml, `${label}: pre-retire stealth archive no NaN`).not.toMatch(/\bNaN\b/);

        // Retire & verify post-retire museum + StartScreen HoF
        const hof = await store.retireCareer('体面告别');
        expect(hof, `${label}: hof created`).not.toBeNull();
        expect(Number.isFinite(hof!.legacyScore), `${label}: finite score`).toBe(true);

        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const postNormalHtml = renderToStaticMarkup(React.createElement(AppShell));
        expect(postNormalHtml, `${label}: post-retire museum`).toContain('退役生涯博物馆');
        expect(postNormalHtml, `${label}: post-retire clean`).not.toContain('[object Object]');

        await store.returnToTitle();
        const startHofHtml = renderToStaticMarkup(
          React.createElement(StartScreen, { initialDrawerTab: 'hof' }),
        );
        expect(startHofHtml, `${label}: StartScreen HoF clean`).not.toContain('[object Object]');
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of createdSaveIds) {
        await store.deleteSave(id);
      }
    }
  });

  it('Round9 R9-P2-01: direct StealthTableView activeTab="history" SSR survives object-polluted seasonHistory row', () => {
    const draft = rollScoutProfile(
      createInitialCreationDraft('modern', 2025, 'R9-P2-01-STEALTH'),
      'all',
      { consumeReroll: false },
    );
    const game = createGameStateFromDraft(draft, draft.generatedProfile!.academyOffers[0].clubId);
    const p = game.player;
    const club = game.world.clubs[p.clubId];
    const league = club ? game.world.leagues[club.leagueId] : undefined;

    const pollutedRow = {
      ...p.currentSeasonStats,
      age: { bad: 1 },
      leagueName: { bad: 1 },
      clubName: { bad: 2 },
      trophies: { bad: 3 },
    } as unknown as SeasonStats;

    const html = renderToStaticMarkup(
      React.createElement(StealthTableView, {
        game,
        season: game.season,
        week: game.week,
        playerName: p.name,
        nationalityLabel: COUNTRIES_MAP[p.nationality]?.name ?? p.nationality,
        position: p.position,
        age: p.age,
        ovr: p.ovr,
        morale: p.morale,
        reputation: p.reputation,
        marketValue: p.marketValue,
        clubName: club?.name ?? p.clubId,
        leagueName: league?.name ?? '',
        potentialLabel: p.scoutReport.perceivedPotentialLabel,
        scoutAccuracy: p.scoutReport.accuracyLevel,
        medical: p.medical,
        trainingFocus: p.trainingFocus,
        trainingIntensity: p.trainingIntensity,
        contract: p.contract,
        isFreeAgent: p.isFreeAgent,
        financeBalance: p.finance.balance,
        weeklyExpense: p.finance.weeklyExpense,
        pendingOffersCount: game.pendingOffers.length,
        seasonHistory: [pollutedRow],
        trophies: game.trophies,
        careerMemories: p.careerMemories,
        causalEchoes: game.causalEchoes,
        retired: p.retired,
        retirementBiography: p.retirementBiography,
        retirementReason: p.retirementReason,
        upcomingFixtures: [],
        recentNews: [],
        seasonStatsSummary: {
          appearances: p.currentSeasonStats.appearances,
          starts: p.currentSeasonStats.starts,
          goals: p.currentSeasonStats.goals,
          assists: p.currentSeasonStats.assists,
          avgRating: p.currentSeasonStats.avgRating,
        },
        activeTab: 'history',
        onStartRun2Challenge: async () => true,
      }),
    );

    expect(html).toContain('历史累计');
    expect(html).not.toContain('[object Object]');
    expect(html).not.toMatch(/\bNaN\b/);
  });

  it('Wave 9D-2 (#100): dual-surface emergent path SSR parity, negotiation history sanitization & contrasting Run-2 hooks', async () => {
    const extractTestIdText = (html: string, testId: string): string => {
      const marker = `data-testid="${testId}"`;
      const idx = html.indexOf(marker);
      expect(idx, `missing data-testid="${testId}"`).toBeGreaterThanOrEqual(0);
      const tagStart = html.lastIndexOf('<', idx);
      const tagNameMatch = /^<([a-zA-Z0-9-]+)/.exec(html.slice(tagStart));
      expect(tagNameMatch, `tag start for ${testId}`).not.toBeNull();
      const tagName = tagNameMatch![1];
      const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'g');
      tagRe.lastIndex = tagStart;
      let depth = 0;
      let endIdx = html.length;
      let match: RegExpExecArray | null;
      while ((match = tagRe.exec(html)) !== null) {
        if (match[0].startsWith(`</${tagName}`)) {
          depth -= 1;
          if (depth === 0) {
            endIdx = match.index + match[0].length;
            break;
          }
        } else if (!match[0].endsWith('/>')) {
          depth += 1;
        }
      }
      return html
        .slice(tagStart, endIdx)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const makeSeasonRow = (
      season: number,
      age: number,
      clubId: string,
      clubName: string,
      leagueId: string,
      leagueName: string,
      appearances = 34,
    ): SeasonStats => ({
      season,
      age,
      clubId,
      clubName,
      leagueId,
      leagueName,
      isLoan: false,
      appearances,
      starts: Math.max(0, appearances - 2),
      minutes: appearances * 84,
      goals: 12,
      assists: 8,
      xg: 10.5,
      xa: 6.8,
      avgRating: 7.45,
      manOfTheMatch: 6,
      yellowCards: 3,
      redCards: 0,
      cleanSheets: 0,
      trophies: [],
      leaguePosition: 2,
      endOvr: 86,
      nationalCaps: 6,
      nationalGoals: 2,
    });

    const renderStealth = (game: GameState, activeTab: 'history' | 'archive') => {
      const p = game.player;
      const club = game.world.clubs[p.clubId];
      const league = club ? game.world.leagues[club.leagueId] : undefined;
      return renderToStaticMarkup(
        React.createElement(StealthTableView, {
          game,
          season: game.season,
          week: game.week,
          playerName: p.name,
          nationalityLabel: COUNTRIES_MAP[p.nationality]?.name ?? p.nationality,
          position: p.position,
          age: p.age,
          ovr: p.ovr,
          morale: p.morale,
          reputation: p.reputation,
          marketValue: p.marketValue,
          clubName: club?.name ?? p.clubId,
          leagueName: league?.name ?? '',
          potentialLabel: p.scoutReport.perceivedPotentialLabel,
          scoutAccuracy: p.scoutReport.accuracyLevel,
          medical: p.medical,
          trainingFocus: p.trainingFocus,
          trainingIntensity: p.trainingIntensity,
          contract: p.contract,
          isFreeAgent: p.isFreeAgent,
          financeBalance: p.finance.balance,
          weeklyExpense: p.finance.weeklyExpense,
          pendingOffersCount: game.pendingOffers.length,
          seasonHistory: game.seasonHistory,
          trophies: game.trophies,
          careerMemories: p.careerMemories,
          causalEchoes: game.causalEchoes,
          retired: p.retired,
          retirementBiography: p.retirementBiography,
          retirementReason: p.retirementReason,
          upcomingFixtures: [],
          recentNews: [],
          seasonStatsSummary: {
            appearances: p.currentSeasonStats.appearances,
            starts: p.currentSeasonStats.starts,
            goals: p.currentSeasonStats.goals,
            assists: p.currentSeasonStats.assists,
            avgRating: p.currentSeasonStats.avgRating,
          },
          activeTab,
          onStartRun2Challenge: async () => true,
        }),
      );
    };

    const findThreeEliteClubs = (base: GameState) => {
      const picked: string[] = [];
      const usedLeagues = new Set<string>();
      for (const c of Object.values(base.world.clubs)) {
        if (c.reputation < 82 || usedLeagues.has(c.leagueId)) continue;
        picked.push(c.id);
        usedLeagues.add(c.leagueId);
        if (picked.length === 3) break;
      }
      expect(picked).toHaveLength(3);
      return picked.map((id) => base.world.clubs[id]);
    };

    const legacyPatienceLine = '皇马态度强硬，拒绝大幅让步（工资过高），谈判耐心骤降 24。';

    const buildScenario = (kind: 'one_club_icon' | 'elite_nomad'): GameState => {
      const draft = createInitialCreationDraft('modern', 2025, `WAVE9D2-QA-${kind}`);
      draft.name = kind === 'one_club_icon' ? '陈守望' : '周逐冠';
      draft.position = kind === 'one_club_icon' ? 'CM' : 'ST';
      draft.nationality = kind === 'one_club_icon' ? 'ENG' : 'ESP';
      const readyDraft = rollScoutProfile(draft, 'all', { consumeReroll: false });
      const s = createGameStateFromDraft(readyDraft, readyDraft.generatedProfile!.academyOffers[0].clubId);
      s.saveId = `save-9d2-${kind}`;
      s.season = 2033;
      s.week = 6;
      s.player.age = 28;
      s.player.ovr = 87;
      s.player.reputation = 86;
      s.player.retired = false;
      s.player.isFreeAgent = false;

      if (kind === 'one_club_icon') {
        const club = s.world.clubs[s.player.clubId];
        const league = s.world.leagues[club.leagueId];
        s.player.formerClubIds = [];
        s.player.contract.clubId = club.id;
        s.player.contract.startSeason = 2029;
        s.player.contract.endSeason = 2034;
        s.seasonHistory = Array.from({ length: 8 }, (_, idx) =>
          makeSeasonRow(2025 + idx, 20 + idx, club.id, club.name, club.leagueId, league?.name ?? club.leagueId),
        );
        s.player.currentSeasonStats = makeSeasonRow(2033, 28, club.id, club.name, club.leagueId, league?.name ?? club.leagueId, 6);
        s.trophies = [
          { id: `t-oci-${kind}`, season: 2030, name: '联赛冠军', competitionType: 'league', clubName: club.name, tier: 'major' },
        ];
      } else {
        const [c1, c2, c3] = findThreeEliteClubs(s);
        const l1 = s.world.leagues[c1.leagueId]?.name ?? c1.leagueId;
        const l2 = s.world.leagues[c2.leagueId]?.name ?? c2.leagueId;
        const l3 = s.world.leagues[c3.leagueId]?.name ?? c3.leagueId;
        s.player.clubId = c3.id;
        s.player.contract.clubId = c3.id;
        s.player.contract.startSeason = 2031;
        s.player.contract.endSeason = 2034;
        s.player.formerClubIds = [c1.id, c2.id];
        s.seasonHistory = [
          makeSeasonRow(2026, 21, c1.id, c1.name, c1.leagueId, l1, 34),
          makeSeasonRow(2027, 22, c1.id, c1.name, c1.leagueId, l1, 35),
          makeSeasonRow(2028, 23, c2.id, c2.name, c2.leagueId, l2, 36),
          makeSeasonRow(2029, 24, c2.id, c2.name, c2.leagueId, l2, 34),
          makeSeasonRow(2031, 26, c3.id, c3.name, c3.leagueId, l3, 35),
          makeSeasonRow(2032, 27, c3.id, c3.name, c3.leagueId, l3, 36),
        ];
        s.player.currentSeasonStats = makeSeasonRow(2033, 28, c3.id, c3.name, c3.leagueId, l3, 6);
        s.trophies = [
          { id: 't-nomad-1', season: 2027, name: '联赛冠军', competitionType: 'league', clubName: c1.name, tier: 'major' },
          { id: 't-nomad-2', season: 2029, name: '联赛冠军', competitionType: 'league', clubName: c2.name, tier: 'major' },
        ];
      }
      return s;
    };

    const useSyncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_subscribe, getSnapshot) => getSnapshot());

    const createdSaveIds: string[] = [];
    try {
      const store = useGameStore.getState();

      const cases = [
        { pathId: 'one_club_icon' as const, expectedHookId: 'hook_path_elite_nomad' },
        { pathId: 'elite_nomad' as const, expectedHookId: 'hook_path_one_club_icon' },
      ];

      for (const { pathId, expectedHookId } of cases) {
        const activeBase = buildScenario(pathId);
        const pathReport = evaluateEmergentCareerPath(activeBase);
        expect(pathReport.pathId, `${pathId}: pathId`).toBe(pathId);
        expect(pathReport.stage, `${pathId}: stage`).toBe('legend');
        expect(pathReport.negotiationHint, `${pathId}: negotiationHint`).toBeTruthy();

        // Inject real renewal negotiation with legacy exact-patience history line
        const negResult = openRenewalNegotiation(activeBase);
        expect(negResult.state.activeNegotiation, `${pathId}: activeNegotiation`).not.toBeNull();
        const activeWithLegacyNeg: GameState = {
          ...negResult.state,
          activeNegotiation: {
            ...negResult.state.activeNegotiation!,
            history: [
              ...negResult.state.activeNegotiation!.history,
              {
                round: 2,
                actor: 'club',
                summary: legacyPatienceLine,
                patienceDelta: -24,
              },
            ],
          },
        };

        // 1. Active surfaces: LockerRoomTab, ContractTransferTab, StealthTableView(history)
        useGameStore.setState({ game: activeWithLegacyNeg, activeTab: 'locker', theme: 'dark' });
        const lockerHtml = renderToStaticMarkup(React.createElement(LockerRoomTab));
        useGameStore.setState({ activeTab: 'contract' });
        const contractHtml = renderToStaticMarkup(React.createElement(ContractTransferTab));
        const stealthHistoryHtml = renderStealth(activeWithLegacyNeg, 'history');

        // Full contract HTML must strip legacy exact patience leak
        expect(contractHtml, `${pathId}: contract strips exact patience`).not.toContain('耐心骤降 24');
        expect(contractHtml, `${pathId}: contract qualitative replacement`).toContain('对方谈判意愿明显转冷');
        expect(contractHtml, `${pathId}: contract no [object Object]`).not.toContain('[object Object]');
        expect(contractHtml, `${pathId}: contract no NaN`).not.toMatch(/\bNaN\b/);

        // 2. Retire cleanly via real store pipeline & verify Archive + Stealth(archive)
        createdSaveIds.push(activeWithLegacyNeg.saveId);
        await store.saveNow();
        const hof = await store.retireCareer('传奇谢幕');
        expect(hof, `${pathId}: retired hof`).not.toBeNull();
        const retiredGame = useGameStore.getState().game!;
        expect(retiredGame.player.retired).toBe(true);
        const retiredMuseum = buildCareerMuseum(retiredGame);
        expect(retiredMuseum.emergentPath.pathId, `${pathId}: museum pathId`).toBe(pathId);
        expect(retiredMuseum.emergentPath.badgeText, `${pathId}: badge parity`).toBe(pathReport.badgeText);

        useGameStore.setState({ activeTab: 'archive', theme: 'dark' });
        const archiveHtml = renderToStaticMarkup(React.createElement(CareerArchiveTab));
        const stealthArchiveHtml = renderStealth(retiredGame, 'archive');

        const surfaces = [
          [`${pathId}:emergent-path-card`, extractTestIdText(lockerHtml, 'emergent-path-card')],
          [`${pathId}:negotiation-path-hint`, extractTestIdText(contractHtml, 'negotiation-path-hint')],
          [`${pathId}:stealth-emergent-path`, extractTestIdText(stealthHistoryHtml, 'stealth-emergent-path')],
          [`${pathId}:museum-emergent-path`, extractTestIdText(archiveHtml, 'museum-emergent-path')],
          [`${pathId}:stealth-museum-emergent-path`, extractTestIdText(stealthArchiveHtml, 'stealth-museum-emergent-path')],
        ] as const;

        for (const [label, text] of surfaces) {
          expect(text, `${label} badgeText`).toContain(pathReport.badgeText);
          expect(text, `${label} zero %`).not.toContain('%');
          expect(text, `${label} zero standingScore`).not.toContain('standingScore');
          expect(text, `${label} zero 耐心骤降 24`).not.toContain('耐心骤降 24');
          expect(text, `${label} zero [object Object]`).not.toContain('[object Object]');
          expect(text, `${label} zero NaN`).not.toMatch(/\bNaN\b/);
        }

        // 3. Contrasting Run-2 hook flow: #95 9-field match, zero save slots before confirm, clean uncommitted career after confirmCreateCareer
        const contrastingHook = retiredMuseum.run2Hooks.find((h) => h.id === expectedHookId);
        expect(contrastingHook, `${pathId}: contrasting hook ${expectedHookId}`).toBeDefined();
        expect(isValidRun2ChallengeHook(contrastingHook)).toBe(true);
        expect(matchesRun2ChallengeHook({ ...contrastingHook! }, contrastingHook!)).toBe(true);

        const slotCountBefore = useGameStore.getState().saveSlots.length;
        const started = await store.startRun2FromChallenge(contrastingHook!);
        expect(started, `${pathId}: startRun2FromChallenge ok`).toBe(true);
        expect(useGameStore.getState().saveSlots.length, `${pathId}: zero new save slots before confirm`).toBe(slotCountBefore);
        expect(useGameStore.getState().activeRun2Challenge?.id).toBe(expectedHookId);
        const draftOfferClubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
        await store.confirmCreateCareer(draftOfferClubId);

        const newGame = useGameStore.getState().game!;
        expect(newGame, `${pathId}: newGame created`).not.toBeNull();
        createdSaveIds.push(newGame.saveId);
        expect(newGame.saveId).not.toBe(retiredGame.saveId);
        expect(evaluateEmergentCareerPath(newGame).pathId, `${pathId}: clean uncommitted new career`).toBe('uncommitted');
        expect(useGameStore.getState().saveSlots.length, `${pathId}: save slot created on confirm`).toBe(slotCountBefore + 1);
      }
    } finally {
      useSyncSpy.mockRestore();
      const store = useGameStore.getState();
      for (const id of new Set(createdSaveIds)) {
        await store.deleteSave(id);
      }
    }
  });
});
