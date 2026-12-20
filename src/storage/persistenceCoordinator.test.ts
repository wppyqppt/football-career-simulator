import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as saveDb from './saveDb';
import {
  createPersistenceCoordinator,
  getPersistenceSnapshot,
  resetPersistenceCoordinator,
} from './persistenceCoordinator';
import { useGameStore } from '../store/useGameStore';
import {
  composeMatchPressArticles,
  composeRetirementBiography,
} from '../data/mediaTemplates';
import { SeededRNG } from '../engine/prng';
import type {
  CareerMatchMemory,
  GameState,
  HallOfFameEntry,
  MatchFixture,
  MatchResult,
  SaveReceipt,
} from '../engine/types';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHofEntry(id: string, playerName: string, seed: string): HallOfFameEntry {
  return {
    id,
    playerName,
    nationality: 'ESP',
    position: 'ST',
    seed,
    startSeason: 2025,
    retireSeason: 2038,
    retireAge: 34,
    peakOvr: 89,
    totalAppearances: 420,
    totalGoals: 215,
    totalAssists: 80,
    nationalCaps: 68,
    nationalGoals: 32,
    trophiesCount: 6,
    ballonDors: 1,
    clubsPlayed: ['布莱顿', '皇马'],
    imprints: ['关键先生'],
    legacyScore: 1450,
    legacyTier: '顶级名宿',
    biography: '一段真实的职业生涯记录。',
    recordedAt: Date.now(),
  };
}

async function createActiveCareer(seed: string): Promise<GameState> {
  const store = useGameStore.getState();
  store.startCreationDraft('modern', 2025, seed);
  const clubId = useGameStore.getState().creationDraft!.generatedProfile!.academyOffers[0].clubId;
  await store.confirmCreateCareer(clubId);
  const game = useGameStore.getState().game;
  if (!game) throw new Error('Expected active career after confirmCreateCareer');
  return game;
}

describe('persistenceCoordinator & store durability invariants (#32–#35, #59)', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    resetPersistenceCoordinator();
    useGameStore.setState({
      game: null,
      creationDraft: null,
      activeTab: 'hub',
      toasts: [],
      lastAdvanceNotice: null,
      lastHallOfFameEntry: null,
      lastSuccessfulSaveAt: null,
      pendingSaveRevision: 0,
      persistedSaveRevision: 0,
      lastSaveError: null,
      storagePersistent: true,
    });
    await useGameStore.getState().hydrateStorage();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('32. missing IndexedDB returns memory receipt and NEVER advances persistedSaveRevision or lastSuccessfulSaveAt', async () => {
    // 1. Direct saveDb receipt honesty check in Node without IndexedDB
    const seedState = await createActiveCareer('PERSIST-MEM-DB-CHECK');
    const directReceipt = await saveDb.saveGameSlot(seedState);
    expect(directReceipt.kind).toBe('memory');
    if (directReceipt.kind === 'memory') {
      expect(typeof directReceipt.savedAt).toBe('number');
    }

    const hof = makeHofEntry('hof_mem_direct', seedState.player.name, seedState.seed);
    const retireReceipt = await saveDb.saveRetirementAtomically(seedState, hof);
    expect(retireReceipt.kind).toBe('memory');

    // 2. Pure coordinator (even without window stub!) NEVER promotes memory receipt to persistent
    const coord = createPersistenceCoordinator({
      saveGameSlot: async () => ({ kind: 'memory', savedAt: Date.now(), revision: 0 }),
      saveRetirementAtomically: async () => ({ kind: 'memory', savedAt: Date.now(), revision: 0 }),
    });
    const r1 = await coord.enqueueSave(seedState);
    expect(r1.kind).toBe('memory');
    let snap = coord.getPersistenceSnapshot(seedState.saveId);
    expect(snap.pendingRevision).toBe(1);
    expect(snap.memoryRevision).toBe(1);
    expect(snap.persistedRevision).toBe(0);
    expect(snap.lastPersistentSaveAt).toBeNull();
    expect(snap.lastMemorySaveAt).not.toBeNull();

    const r2 = await coord.enqueueRetirement(seedState, hof);
    expect(r2.kind).toBe('memory');
    snap = coord.getPersistenceSnapshot(seedState.saveId);
    expect(snap.pendingRevision).toBe(2);
    expect(snap.memoryRevision).toBe(2);
    expect(snap.persistedRevision).toBe(0);
    expect(snap.lastPersistentSaveAt).toBeNull();

    const strictCheck = await coord.flushAndVerifyDurability(seedState.saveId, 2, false);
    expect(strictCheck.ok).toBe(false);
    expect(strictCheck.reason).toBe('memory_only');

    // 3. Full store lifecycle with browser window stubbed & no IndexedDB:
    //    creation -> auto-save -> manual saveNow -> retireCareer
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    const idbSpy = vi.spyOn(saveDb, 'isPersistentStorageAvailable').mockReturnValue(false);
    useGameStore.setState({
      game: null,
      creationDraft: null,
      toasts: [],
      lastSuccessfulSaveAt: null,
      pendingSaveRevision: 0,
      persistedSaveRevision: 0,
      lastSaveError: null,
      storagePersistent: false,
    });

    // (a) Career creation
    const created = await createActiveCareer('PERSIST-NO-IDB-LIFECYCLE');
    let st = useGameStore.getState();
    expect(st.persistedSaveRevision).toBe(0);
    expect(st.lastSuccessfulSaveAt).toBeNull();
    expect(st.storagePersistent).toBe(false);
    expect(st.lastSaveError).toContain('不支持本地数据库持久化');
    expect(st.toasts.some((t) => t.tone === 'success')).toBe(false);

    // (b) Auto-save (350ms debounce)
    st.updateTrainingPlan('passing', 'high');
    await vi.advanceTimersByTimeAsync(450);
    st = useGameStore.getState();
    expect(st.pendingSaveRevision).toBeGreaterThanOrEqual(2);
    expect(st.persistedSaveRevision).toBe(0);
    expect(st.lastSuccessfulSaveAt).toBeNull();
    expect(st.storagePersistent).toBe(false);
    expect(st.lastSaveError).toContain('不支持本地数据库持久化');

    // (c) Manual saveNow
    useGameStore.setState({ toasts: [] });
    const manualOk = await st.saveNow();
    expect(manualOk).toBe(false);
    st = useGameStore.getState();
    expect(st.persistedSaveRevision).toBe(0);
    expect(st.lastSuccessfulSaveAt).toBeNull();
    expect(st.storagePersistent).toBe(false);
    expect(st.toasts.some((t) => t.tone === 'success')).toBe(false);
    expect(st.toasts.some((t) => t.tone === 'warning')).toBe(true);

    // (d) Retirement
    useGameStore.setState({ toasts: [] });
    const retiredHof = await st.retireCareer('无持久化环境测试退役');
    expect(retiredHof).not.toBeNull();
    st = useGameStore.getState();
    expect(st.persistedSaveRevision).toBe(0);
    expect(st.lastSuccessfulSaveAt).toBeNull();
    expect(st.storagePersistent).toBe(false);
    expect(st.toasts.some((t) => t.tone === 'success')).toBe(false);
    expect(st.toasts.some((t) => t.tone === 'warning')).toBe(true);

    // (e) guardCareerExit strictly blocks exit when only memory fallback exists in browser
    const exited = await st.returnToTitle();
    expect(exited).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(created.saveId);

    idbSpy.mockRestore();
    vi.useRealTimers();
    await saveDb.deleteSaveSlot(created.saveId);
    await saveDb.deleteSaveSlot(seedState.saveId);
  });

  it('33. returnToTitle, loadSave, importSaveJson, and confirmCreateCareer all preserve current game when write fails', async () => {
    const primary = await createActiveCareer('GUARD-EXIT-PRIMARY');
    const primarySaveId = primary.saveId;
    const primaryJson = useGameStore.getState().exportCurrentSaveJson()!;

    // Create a secondary saved slot to test loadSave switching safely
    const exitedFirst = await useGameStore.getState().returnToTitle();
    expect(exitedFirst).toBe(true);
    const secondary = await createActiveCareer('GUARD-EXIT-SECONDARY');
    const secondarySaveId = secondary.saveId;

    // Make dirty mutation on secondary and force persistent write failure
    useGameStore.getState().updateTrainingPlan('defending', 'high');
    useGameStore.setState({ toasts: [], lastSaveError: null });

    const failSpy = vi.spyOn(saveDb, 'saveGameSlot').mockResolvedValue({
      kind: 'failed',
      error: 'QuotaExceededError: disk full',
      revision: 0,
    });

    // 1. returnToTitle blocked
    expect(await useGameStore.getState().returnToTitle()).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(secondarySaveId);
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);

    // 2. loadSave blocked
    useGameStore.setState({ toasts: [] });
    expect(await useGameStore.getState().loadSave(primarySaveId)).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(secondarySaveId);
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);

    // 3. importSaveJson blocked
    useGameStore.setState({ toasts: [] });
    const importRes = await useGameStore.getState().importSaveJson(primaryJson, { asCopy: true });
    expect(importRes.ok).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(secondarySaveId);
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);

    // 4. confirmCreateCareer (when active game exists) blocked
    useGameStore.setState({ toasts: [] });
    const draftCopy = structuredClone(useGameStore.getState().game!);
    void draftCopy;
    const tempStore = useGameStore.getState();
    tempStore.startCreationDraft('modern', 2025, 'GUARD-EXIT-THIRD');
    const thirdDraft = useGameStore.getState().creationDraft!;
    const thirdClubId = thirdDraft.generatedProfile!.academyOffers[0].clubId;
    // Restore active secondary game alongside creationDraft to verify guardCareerExit blocks confirmCreateCareer
    useGameStore.setState({ game: secondary, creationDraft: thirdDraft });
    await useGameStore.getState().confirmCreateCareer(thirdClubId);
    expect(useGameStore.getState().game?.saveId).toBe(secondarySaveId);
    expect(useGameStore.getState().creationDraft).not.toBeNull();
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);

    // Recover storage -> returnToTitle now succeeds cleanly
    failSpy.mockRestore();
    expect(await useGameStore.getState().returnToTitle()).toBe(true);
    expect(useGameStore.getState().game).toBeNull();

    await saveDb.deleteSaveSlot(primarySaveId);
    await saveDb.deleteSaveSlot(secondarySaveId);
  });

  it('34. concurrent mutation race barrier ensures exit persists the final mutation or refuses exit', async () => {
    const game = await createActiveCareer('RACE-BARRIER-01');
    const saveId = game.saveId;

    const firstWriteDeferred = createDeferred<SaveReceipt>();
    const writtenFocuses: string[] = [];
    const realSave = saveDb.saveGameSlot;
    let callCount = 0;

    const spy = vi.spyOn(saveDb, 'saveGameSlot').mockImplementation(async (state) => {
      callCount += 1;
      writtenFocuses.push(state.player.trainingFocus);
      if (callCount === 1) {
        await firstWriteDeferred.promise;
        return realSave(state);
      }
      return realSave(state);
    });

    // Trigger mutation 1 and begin returnToTitle (blocks on firstWriteDeferred)
    useGameStore.getState().updateTrainingPlan('shooting', 'high');
    const exitPromise = useGameStore.getState().returnToTitle();

    // Wait a microtask so the first saveGameSlot call is actively in flight
    await Promise.resolve();
    expect(callCount).toBe(1);

    // Perform 3 consecutive mutations while the old save is still in flight!
    useGameStore.getState().updateTrainingPlan('passing', 'standard');
    useGameStore.getState().updateTrainingPlan('physical', 'light');
    useGameStore.getState().updateTrainingPlan('defending', 'high');

    // Release the first (now stale) write
    firstWriteDeferred.resolve({ kind: 'memory', savedAt: Date.now(), revision: 0 });

    const exited = await exitPromise;
    expect(exited).toBe(true);
    expect(useGameStore.getState().game).toBeNull();

    // The persisted snapshot MUST contain the FINAL mutation ('defending'), never stale 'shooting'!
    const loaded = await saveDb.loadGameSlot(saveId);
    expect(loaded).not.toBeNull();
    expect(loaded!.player.trainingFocus).toBe('defending');
    expect(loaded!.player.trainingIntensity).toBe('high');
    expect(writtenFocuses[writtenFocuses.length - 1]).toBe('defending');

    spy.mockRestore();

    // Verify continuous mutations past max retries refuse exit instead of dropping changes
    await useGameStore.getState().loadSave(saveId);
    useGameStore.getState().updateTrainingPlan('shooting', 'high');
    let loopCount = 0;
    const stormSpy = vi.spyOn(saveDb, 'saveGameSlot').mockImplementation(async (state) => {
      loopCount += 1;
      if (loopCount <= 5) {
        // Inject a fresh mutation every single time a write runs
        useGameStore.getState().updateTrainingPlan(
          loopCount % 2 === 0 ? 'shooting' : 'passing',
          'high',
        );
      }
      return realSave(state);
    });

    const stormExit = await useGameStore.getState().returnToTitle();
    expect(stormExit).toBe(false);
    expect(useGameStore.getState().game?.saveId).toBe(saveId);
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);

    stormSpy.mockRestore();
    await saveDb.deleteSaveSlot(saveId);
  });

  it('35. failed atomic retirement retains pendingRetirementHof and recovers to exactly 1 save + 1 HoF entry', async () => {
    const game = await createActiveCareer('RETIRE-ATOMIC-RETRY');
    const saveId = game.saveId;

    // Track persistent backing store simulated via spy so we test full persistent receipt semantics
    const fakeSaves = new Map<string, GameState>();
    const fakeHof = new Map<string, HallOfFameEntry>();
    let attempt = 0;

    const retireSpy = vi
      .spyOn(saveDb, 'saveRetirementAtomically')
      .mockImplementation(async (state, entry) => {
        attempt += 1;
        if (attempt === 1) {
          return { kind: 'failed', error: 'AbortError: transaction rolled back', revision: 0 };
        }
        fakeSaves.set(state.saveId, structuredClone(state));
        fakeHof.set(entry.id, structuredClone(entry));
        return { kind: 'persistent', savedAt: Date.now(), revision: 0 };
      });

    // 1. Initial retirement write fails atomically (neither fakeSaves nor fakeHof written)
    useGameStore.setState({ toasts: [], lastSaveError: null });
    const hofEntry = await useGameStore.getState().retireCareer('原子事务回滚测试');
    expect(hofEntry).not.toBeNull();
    expect(attempt).toBe(1);
    expect(fakeSaves.size).toBe(0);
    expect(fakeHof.size).toBe(0);
    expect(useGameStore.getState().lastSaveError).toContain('AbortError');
    expect(useGameStore.getState().toasts.some((t) => t.tone === 'danger')).toBe(true);
    expect(getPersistenceSnapshot(saveId).pendingRetirementHof?.id).toBe(hofEntry!.id);

    // 2. Recovery via saveNow() automatically re-runs saveRetirementAtomically
    useGameStore.setState({ toasts: [] });
    const recoveredOk = await useGameStore.getState().saveNow();
    expect(recoveredOk).toBe(true);
    expect(attempt).toBe(2);
    expect(fakeSaves.size).toBe(1);
    expect(fakeHof.size).toBe(1);
    expect(fakeSaves.get(saveId)?.player.retired).toBe(true);
    expect(fakeHof.has(hofEntry!.id)).toBe(true);
    expect(getPersistenceSnapshot(saveId).pendingRetirementHof).toBeNull();
    expect(getPersistenceSnapshot(saveId).persistedRevision).toBeGreaterThan(0);
    expect(useGameStore.getState().lastSaveError).toBeNull();

    // 3. Also test recovery path via returnToTitle() on a second career
    retireSpy.mockRestore();
    const game2 = await (async () => {
      await useGameStore.getState().returnToTitle();
      return createActiveCareer('RETIRE-ATOMIC-EXIT-RETRY');
    })();
    const saveId2 = game2.saveId;
    const realRetire = saveDb.saveRetirementAtomically;
    const exitRetireSpy = vi
      .spyOn(saveDb, 'saveRetirementAtomically')
      .mockRejectedValueOnce(new Error('InvalidStateError: transaction aborted'))
      .mockImplementation(async (s, e) => realRetire(s, e));

    const hof2 = await useGameStore.getState().retireCareer('退出自动重试退役事务');
    expect(hof2).not.toBeNull();
    expect(getPersistenceSnapshot(saveId2).pendingRetirementHof?.id).toBe(hof2!.id);
    // Before recovery, HoF entry should NOT be persisted in memory DB
    const hofBefore = await saveDb.listHallOfFame();
    expect(hofBefore.filter((h) => h.id === hof2!.id)).toHaveLength(0);

    // returnToTitle automatically retries the atomic retirement write!
    const exited = await useGameStore.getState().returnToTitle();
    expect(exited).toBe(true);
    expect(exitRetireSpy).toHaveBeenCalledTimes(2);

    const savedAfter = await saveDb.loadGameSlot(saveId2);
    const hofAfter = await saveDb.listHallOfFame();
    expect(savedAfter?.player.retired).toBe(true);
    expect(hofAfter.filter((h) => h.id === hof2!.id)).toHaveLength(1);

    exitRetireSpy.mockRestore();
    await saveDb.deleteSaveSlot(saveId);
    await saveDb.deleteSaveSlot(saveId2);
  });

  it('59. mediaTemplates integrates real careerMemories into match press and retirement biography with zero NaN/undefined', async () => {
    const state = structuredClone(await createActiveCareer('MEMORY-PRESS-01'));
    const memories: CareerMatchMemory[] = [
      {
        id: 'mem_pen_miss',
        fixtureId: 'fix_old_final',
        season: 2027,
        week: 49,
        competitionId: 'ucl',
        competitionName: '欧冠决赛',
        opponentId: 'rmd',
        opponentName: '皇家马德里',
        minute: 88,
        tag: 'penalty_miss',
        scoreline: '1-2',
        headline: '第88分钟罚失关键点球',
        importance: 5,
        consequenceIds: [],
      },
      {
        id: 'mem_final_win',
        fixtureId: 'fix_glory_final',
        season: 2030,
        week: 49,
        competitionId: 'ucl',
        competitionName: '欧冠决赛',
        opponentId: 'fcb',
        opponentName: '巴塞罗那',
        minute: 89,
        tag: 'final_winner',
        scoreline: '2-1',
        headline: '读秒绝杀捧起大耳朵杯',
        importance: 5,
        consequenceIds: [],
      },
      {
        id: 'mem_former_away',
        fixtureId: 'fix_old_club',
        season: 2029,
        week: 14,
        competitionId: 'epl',
        competitionName: '英超联赛',
        opponentId: 'ars',
        opponentName: '阿森纳',
        minute: 62,
        tag: 'former_club_away',
        scoreline: '1-1',
        headline: '重返故地遭遇漫天嘘声',
        importance: 4,
        consequenceIds: [],
      },
    ];
    state.player.careerMemories = memories;

    const reunionFixture: MatchFixture = {
      id: 'fix_reunion_now',
      season: 2031,
      week: 20,
      competitionId: 'epl',
      competitionType: 'league',
      competitionName: '英超联赛',
      roundName: '第20轮',
      homeClubId: 'ars',
      awayClubId: state.player.clubId,
      opponentName: '阿森纳',
      isHome: false,
      isDerby: false,
      isKeyMatch: true,
      importance: 4,
      played: true,
    };

    const winResult: MatchResult = {
      homeGoals: 1,
      awayGoals: 2,
      playerStats: {
        minutes: 90,
        started: true,
        goals: 1,
        assists: 0,
        xg: 0.72,
        xa: 0.25,
        keyPasses: 2,
        dribbles: 3,
        tackles: 1,
        saves: 0,
        yellowCards: 0,
        redCard: false,
        fatigueCost: 14,
        rating: 8.2,
        playedWithInjection: false,
      },
      manOfTheMatch: true,
      summaryLine: '客场全取三分。',
    };

    // Match press cites real former club grudge season & scoreline
    const grudgeArticles = composeMatchPressArticles(
      state,
      reunionFixture,
      winResult,
      new SeededRNG('PRESS-MEM-1'),
    );
    const combinedGrudge = grudgeArticles.map((a) => a.body).join('\n');
    expect(combinedGrudge).toContain('2029/30');
    expect(combinedGrudge).toContain('1-1');
    expect(combinedGrudge).toContain('阿森纳');
    expect(combinedGrudge).not.toContain('undefined');
    expect(combinedGrudge).not.toContain('NaN');

    // Penalty redemption press cites 2027/28 penalty miss against different opponent
    const redemptionFixture: MatchFixture = {
      ...reunionFixture,
      id: 'fix_redemption_now',
      homeClubId: 'mci',
      awayClubId: state.player.clubId,
      opponentName: '曼城',
    };
    const redemptionArticles = composeMatchPressArticles(
      state,
      redemptionFixture,
      winResult,
      new SeededRNG('PRESS-MEM-2'),
    );
    const combinedRedemption = redemptionArticles.map((a) => a.body).join('\n');
    expect(combinedRedemption).toContain('2027/28');
    expect(combinedRedemption).toContain('1-2');
    expect(combinedRedemption).toContain('救赎');
    expect(combinedRedemption).not.toContain('undefined');
    expect(combinedRedemption).not.toContain('NaN');

    // Retirement biography cites real greatestNight, biggestRegret, and extraMemory within 800..1200 chars
    state.season = 2036;
    const bioWithMem = composeRetirementBiography(state, new SeededRNG('BIO-MEM-1'));
    expect(bioWithMem).toContain('2030/31');
    expect(bioWithMem).toContain('2-1');
    expect(bioWithMem).toContain('2027/28');
    expect(bioWithMem).toContain('1-2');
    expect(bioWithMem).toContain('读秒绝杀捧起大耳朵杯');
    expect(bioWithMem).not.toContain('undefined');
    expect(bioWithMem).not.toContain('NaN');
    expect(bioWithMem.length).toBeGreaterThanOrEqual(800);
    expect(bioWithMem.length).toBeLessThanOrEqual(1200);

    // Empty memories produce clean biography without fabricating nonexistent memories
    state.player.careerMemories = [];
    const bioEmpty = composeRetirementBiography(state, new SeededRNG('BIO-MEM-EMPTY'));
    expect(bioEmpty).not.toContain('读秒绝杀捧起大耳朵杯');
    expect(bioEmpty).not.toContain('undefined');
    expect(bioEmpty).not.toContain('NaN');
    expect(bioEmpty.length).toBeGreaterThanOrEqual(800);
    expect(bioEmpty.length).toBeLessThanOrEqual(1200);

    await saveDb.deleteSaveSlot(state.saveId);
  });
});
