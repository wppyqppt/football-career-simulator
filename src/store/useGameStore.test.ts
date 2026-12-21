import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as saveDb from '../storage/saveDb';
import {
  defaultPersistenceCoordinator,
  getPersistenceSnapshot,
} from '../storage/persistenceCoordinator';
import { useGameStore } from './useGameStore';
import { AGENT_CATALOG } from '../data/rolesAndTraits';
import type { CustomWorldPack, GameState } from '../engine/types';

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
});
