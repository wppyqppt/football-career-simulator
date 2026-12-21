import { test, expect, type Page } from '@playwright/test';
import {
  buildFreshCareerJson,
  buildLegacyV1SaveJson,
} from './fixtures/stateFixtures';

async function importJsonFromTitle(
  page: Page,
  json: string,
  options?: { asCopy?: boolean; viaTextarea?: boolean },
): Promise<void> {
  await page.getByRole('button', { name: /导入.*存档|导入 JSON/i }).first().click();
  const dialog = page.getByRole('dialog', { name: /导入 JSON 存档/i });
  await expect(dialog).toBeVisible();
  if (options?.asCopy !== undefined) {
    const checkbox = dialog.getByRole('checkbox');
    const checked = await checkbox.isChecked();
    if (checked !== options.asCopy) {
      await checkbox.click();
    }
  }
  if (options?.viaTextarea) {
    await dialog.locator('textarea').fill(json);
    await dialog.getByRole('button', { name: '解析并载入存档' }).click();
  } else {
    await page.locator('input[type="file"][accept*=".json"]').first().setInputFiles({
      name: 'pitchside_e2e_save.json',
      mimeType: 'application/json',
      buffer: Buffer.from(json, 'utf-8'),
    });
  }
}

async function openSaveModal(page: Page) {
  await page.getByRole('button', { name: /打开存档与数据中心|存档异常，打开存档管理/i }).first().click();
  const dialog = page.getByRole('dialog', { name: '存档与世界数据包管理' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function readStoredSaveFromIndexedDb(page: Page, saveId: string): Promise<{
  retired: number;
  week: number;
  storageVersion?: number;
  playerName?: string;
} | null> {
  return page.evaluate(async (id) => {
    return new Promise((resolve, reject) => {
      const req = window.indexedDB.open('pitchside_football_career_db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('saves')) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction('saves', 'readonly');
        const getReq = tx.objectStore('saves').get(id);
        getReq.onerror = () => {
          db.close();
          reject(getReq.error);
        };
        getReq.onsuccess = () => {
          const rec = getReq.result;
          db.close();
          if (!rec) {
            resolve(null);
          } else {
            resolve({
              retired: rec.retired,
              week: rec.state?.week,
              storageVersion: rec.storageVersion,
              playerName: rec.state?.player?.name,
            });
          }
        };
      };
    });
  }, saveId);
}

async function countHofInIndexedDb(page: Page, seed: string): Promise<number> {
  return page.evaluate(async (targetSeed) => {
    return new Promise((resolve, reject) => {
      const req = window.indexedDB.open('pitchside_football_career_db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('hallOfFame')) {
          db.close();
          resolve(0);
          return;
        }
        const tx = db.transaction('hallOfFame', 'readonly');
        const getAll = tx.objectStore('hallOfFame').getAll();
        getAll.onerror = () => {
          db.close();
          reject(getAll.error);
        };
        getAll.onsuccess = () => {
          const rows = (getAll.result as Array<{ seed?: string }>) ?? [];
          db.close();
          resolve(rows.filter((r) => r.seed === targetSeed).length);
        };
      };
    });
  }, seed);
}

async function listSavesInIndexedDb(
  page: Page,
): Promise<Array<{ saveId: string; retired: number; playerName?: string }>> {
  return page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const req = window.indexedDB.open('pitchside_football_career_db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('saves')) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction('saves', 'readonly');
        const getAll = tx.objectStore('saves').getAll();
        getAll.onerror = () => {
          db.close();
          reject(getAll.error);
        };
        getAll.onsuccess = () => {
          const rows =
            (getAll.result as Array<{
              saveId: string;
              retired: number;
              state?: { player?: { name?: string } };
            }>) ?? [];
          db.close();
          resolve(
            rows.map((r) => ({
              saveId: r.saveId,
              retired: r.retired,
              playerName: r.state?.player?.name,
            })),
          );
        };
      };
    });
  });
}

test.describe('P0-B Real-Browser IndexedDB Faults & Multi-Tab Concurrency (#62b, #69–#72)', () => {
  test('1a. IndexedDB === null degrades honestly to memory mode without faking persistence', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        configurable: true,
        get: () => null,
      });
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    // Must NEVER freeze on "正在载入本地数据库..."
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('内存暂存模式');

    // Import career and verify manual save warns honestly instead of green success
    const { json } = buildFreshCareerJson('E2E-NO-IDB');
    await importJsonFromTitle(page, json, { asCopy: true });
    await expect(page.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    const modal = await openSaveModal(page);
    await expect(modal).toContainText('非持久化内存暂存模式');
    await modal.getByRole('button', { name: '立即保存当前进度' }).click();
    await expect(page.locator('body')).not.toContainText('进度已安全保存至本地数据库');
    await expect(modal).toContainText('本地存档写入异常');

    // Verify JSON backup download still works in memory-only fallback
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      modal.getByRole('button', { name: /一键导出 JSON 备份|立即导出 JSON 备份/ }).first().click(),
    ]);
    expect(download.suggestedFilename()).toContain('pitchside_backup_');
    expect(errors).toEqual([]);
    await context.close();
  });

  test('1b. IndexedDB SecurityError on open degrades gracefully instead of hanging splash screen', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        configurable: true,
        value: {
          open: () => {
            throw new DOMException('Blocked by private browsing policy', 'SecurityError');
          },
        },
      });
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('内存暂存模式');
    expect(errors).toEqual([]);
    await context.close();
  });

  test('2. QuotaExceededError preserves last valid IndexedDB save and supports JSON export retry', async ({
    page,
  }) => {
    const { state, json } = buildFreshCareerJson('E2E-QUOTA-01');
    await page.goto('/');
    await importJsonFromTitle(page, json, { asCopy: false });
    await expect(page.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    // Verify initial valid state is durably stored in real IndexedDB
    const initialStored = await readStoredSaveFromIndexedDb(page, state.saveId);
    expect(initialStored).not.toBeNull();
    expect(initialStored!.week).toBe(state.week);

    // Inject real QuotaExceededError on IDBObjectStore.prototype.put
    await page.evaluate(() => {
      const proto = IDBObjectStore.prototype as IDBObjectStore & {
        __origPut?: IDBObjectStore['put'];
      };
      proto.__origPut = proto.put;
      proto.put = function () {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });

    // Trigger training update + manual save
    await page.getByRole('button', { name: '推进 1 周' }).first().click();
    const modal = await openSaveModal(page);
    await modal.getByRole('button', { name: '立即保存当前进度' }).click();

    await expect(modal).toContainText('QuotaExceededError');
    await expect(modal).toContainText('立即导出 JSON 备份');

    // Verify JSON backup download works during quota failure
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      modal.getByRole('button', { name: '立即导出 JSON 备份' }).click(),
    ]);
    expect(download.suggestedFilename()).toContain('pitchside_backup_');

    // Restore IDB put and reload page -> original valid save in IndexedDB MUST be intact!
    await page.reload();
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    const afterReload = await readStoredSaveFromIndexedDb(page, state.saveId);
    expect(afterReload).not.toBeNull();
    expect(afterReload!.week).toBe(state.week);
    expect(afterReload!.playerName).toBe('林致远');
  });

  test('3. Mid-write forced reload never corrupts IndexedDB save slot', async ({ page }) => {
    const { state, json } = buildFreshCareerJson('E2E-MID-RELOAD');
    await page.goto('/');
    await importJsonFromTitle(page, json, { asCopy: false });

    // Trigger rapid advance + immediate forced reload inside the 350ms autosave debounce/write window
    await page.getByRole('button', { name: '推进 1 周' }).first().click();
    await page.waitForTimeout(100);
    await page.reload();

    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    const stored = await readStoredSaveFromIndexedDb(page, state.saveId);
    expect(stored).not.toBeNull();
    expect(stored!.playerName).toBe('林致远');
    expect(stored!.week).toBeGreaterThanOrEqual(state.week);

    // Must cleanly load the save slot from StartScreen
    await page.getByRole('button', { name: '读取' }).first().click();
    await expect(page.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();
  });

  test('4a. Dual-tab concurrent retirement: stale Tab A cannot overwrite retired Tab B save', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    const { state, json } = buildFreshCareerJson('E2E-DUAL-RETIRE');
    await tabA.goto('/');
    await importJsonFromTitle(tabA, json, { asCopy: false });
    await expect(tabA.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    // Tab B opens the EXACT SAME saveId
    await tabB.goto('/');
    await tabB.getByRole('button', { name: '读取' }).first().click();
    await expect(tabB.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    // Tab B navigates to Career Archive and retires permanently
    await tabB.getByRole('button', { name: /生涯档案|档案/ }).first().click();
    await tabB.getByRole('button', { name: '主动宣布退役' }).click();
    await tabB.getByRole('button', { name: '确认正式挂靴' }).click();
    await expect(tabB.getByText('绿茵谢幕专刊')).toBeVisible();

    // Confirm IndexedDB has retired = 1 and 1 HoF entry
    await expect
      .poll(async () => (await readStoredSaveFromIndexedDb(tabB, state.saveId))?.retired)
      .toBe(1);
    expect(await countHofInIndexedDb(tabB, 'E2E-DUAL-RETIRE')).toBe(1);

    // Tab A (stale non-retired tab!) tries to advance & save over the same saveId
    const modalA = await openSaveModal(tabA);
    await modalA.getByRole('button', { name: '立即保存当前进度' }).click();
    await expect(modalA).toContainText(/退役锁定|永久退役|另一标签页/);

    // Verify IndexedDB STILL holds retired = 1 and exactly 1 HoF entry
    const finalRecord = await readStoredSaveFromIndexedDb(tabB, state.saveId);
    expect(finalRecord?.retired).toBe(1);
    expect(await countHofInIndexedDb(tabB, 'E2E-DUAL-RETIRE')).toBe(1);

    await context.close();
  });

  test('4b. Dual-tab concurrent active play: stale Tab A cannot roll back Tab B progress', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    const { state, json } = buildFreshCareerJson('E2E-DUAL-ACTIVE');
    await tabA.goto('/');
    await importJsonFromTitle(tabA, json, { asCopy: false });
    await expect(tabA.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    // Tab B opens the exact same save
    await tabB.goto('/');
    await tabB.getByRole('button', { name: '读取' }).first().click();
    await expect(tabB.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    // Tab B advances 1 week and saves durably
    await tabB.getByRole('button', { name: '推进 1 周' }).first().click();
    const modalB = await openSaveModal(tabB);
    await modalB.getByRole('button', { name: '立即保存当前进度' }).click();
    await tabB.keyboard.press('Escape');

    const storedAfterB = await readStoredSaveFromIndexedDb(tabB, state.saveId);
    expect(storedAfterB).not.toBeNull();
    expect(storedAfterB!.week).toBeGreaterThan(state.week);

    // Stale Tab A (still on W1!) attempts manual save -> MUST be rejected by optimistic version guard
    const modalA = await openSaveModal(tabA);
    await modalA.getByRole('button', { name: '立即保存当前进度' }).click();
    await expect(modalA).toContainText('另一标签页');

    // IndexedDB MUST still hold Tab B's advanced week (zero rollback!)
    const storedAfterA = await readStoredSaveFromIndexedDb(tabB, state.saveId);
    expect(storedAfterA!.week).toBe(storedAfterB!.week);

    await context.close();
  });

  test('5. Retired save stays immutable after closing & reopening page; asCopy: true works', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page1 = await context.newPage();

    const { state, json: activeBackupJson } = buildFreshCareerJson('E2E-RETIRE-REOPEN');
    await page1.goto('/');
    await importJsonFromTitle(page1, activeBackupJson, { asCopy: false });

    // Retire in page 1
    await page1.getByRole('button', { name: /生涯档案|档案/ }).first().click();
    await page1.getByRole('button', { name: '主动宣布退役' }).click();
    await page1.getByRole('button', { name: '确认正式挂靴' }).click();
    await expect(page1.getByText('绿茵谢幕专刊')).toBeVisible();
    await expect
      .poll(async () => (await readStoredSaveFromIndexedDb(page1, state.saveId))?.retired)
      .toBe(1);

    // Close page 1 completely and open fresh page 2 (fresh JS runtime & coordinator)
    await page1.close();
    const page2 = await context.newPage();
    await page2.goto('/');

    // Try overwriting retired saveId (asCopy: false) -> MUST be rejected
    await importJsonFromTitle(page2, activeBackupJson, { asCopy: false });
    const importDialog = page2.getByRole('dialog', { name: /导入 JSON 存档/i });
    await expect(importDialog).toContainText('已永久退役');
    expect((await readStoredSaveFromIndexedDb(page2, state.saveId))?.retired).toBe(1);

    // Now check "作为新存档副本导入" (asCopy: true) -> MUST succeed as independent slot!
    await importDialog.getByRole('checkbox').check();
    await page2.locator('input[type="file"][accept*=".json"]').first().setInputFiles({
      name: 'pitchside_e2e_copy.json',
      mimeType: 'application/json',
      buffer: Buffer.from(activeBackupJson, 'utf-8'),
    });
    await expect(page2.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();
    // Original retired slot STILL untouched in IndexedDB
    expect((await readStoredSaveFromIndexedDb(page2, state.saveId))?.retired).toBe(1);

    await context.close();
  });

  test('6. Rejects corrupted JSON & share report; migrates schemaVersion 1 legacy save cleanly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    // 1. Corrupted JSON rejected safely
    await importJsonFromTitle(page, '{broken_json_payload', { viaTextarea: true });
    const dialog = page.getByRole('dialog', { name: /导入 JSON 存档/i });
    await expect(dialog).toContainText('JSON 格式无效');

    // 2. Career share report rejected safely
    await dialog.locator('textarea').fill(
      JSON.stringify({ format: 'pitchside-career-share', schemaVersion: 1, player: {} }),
    );
    await dialog.getByRole('button', { name: '解析并载入存档' }).click();
    await expect(dialog).toContainText('生涯分享战报');

    // 3. schemaVersion: 1 legacy save migrates cleanly & can advance week
    const legacyV1Json = buildLegacyV1SaveJson('E2E-LEGACY-MIGRATE');
    await page.locator('input[type="file"][accept*=".json"]').first().setInputFiles({
      name: 'legacy_v1_save.json',
      mimeType: 'application/json',
      buffer: Buffer.from(legacyV1Json, 'utf-8'),
    });
    await expect(page.getByRole('heading', { name: '林致远', exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: '推进 1 周' }).first().click();
    await page.waitForTimeout(450);
    expect(errors).toEqual([]);
  });

  test('7a. Run 2 challenge on persistent IndexedDB creates zero slots before confirm and keeps retired save immutable', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const { state, json: activeBackupJson } = buildFreshCareerJson('E2E-RUN2-IDB-01');
    await page.goto('/');
    await importJsonFromTitle(page, activeBackupJson, { asCopy: false });

    // Retire save in Career Archive
    await page.getByRole('button', { name: /生涯档案|档案/ }).first().click();
    await page.getByRole('button', { name: '主动宣布退役' }).click();
    await page.getByRole('button', { name: '确认正式挂靴' }).click();
    await expect(page.locator('section[aria-label="退役生涯博物馆"]')).toBeVisible();
    await expect
      .poll(async () => (await readStoredSaveFromIndexedDb(page, state.saveId))?.retired)
      .toBe(1);

    const savesBeforeRun2 = await listSavesInIndexedDb(page);
    expect(savesBeforeRun2.some((s) => s.saveId === state.saveId && s.retired === 1)).toBe(true);

    // Click Run 2 hook -> enters CreationWizard WITHOUT creating any new IndexedDB slot
    await page.locator('[data-testid="run2-hook-btn"]').first().click();
    await expect(page.locator('section[aria-label="二周目挑战指引"]')).toBeVisible();
    const savesDuringWizard = await listSavesInIndexedDb(page);
    expect(savesDuringWizard).toHaveLength(savesBeforeRun2.length);

    // Complete 4-step CreationWizard to confirm the new Run 2 career
    await page.getByRole('button', { name: '下一步' }).click();
    await page.getByRole('button', { name: '下一步' }).click();
    await page.getByRole('button', { name: '前往球探报告' }).click();
    await page.getByRole('button', { name: '拆封球探档案', exact: true }).click();
    await page.getByRole('button', { name: /签约启程/i }).first().click();

    await expect(page.getByRole('button', { name: /智能推进/ }).first()).toBeVisible();
    await expect
      .poll(async () => (await listSavesInIndexedDb(page)).length)
      .toBe(savesBeforeRun2.length + 1);

    const savesAfterConfirm = await listSavesInIndexedDb(page);
    const origRecord = savesAfterConfirm.find((s) => s.saveId === state.saveId);
    const newRecord = savesAfterConfirm.find((s) => s.saveId !== state.saveId);
    expect(origRecord?.retired).toBe(1);
    expect(newRecord).toBeTruthy();
    expect(newRecord?.retired).toBe(0);

    // Return to title and verify both saves appear independently & retired save stays immutable
    await page.getByRole('button', { name: '返回标题页' }).click();
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    await expect(page.getByText('已退役').first()).toBeVisible();
    expect(await page.getByRole('button', { name: '读取', exact: true }).count()).toBeGreaterThanOrEqual(2);

    // Attempt overwriting original retired saveId (asCopy: false) -> rejected
    await importJsonFromTitle(page, activeBackupJson, { asCopy: false });
    await expect(page.getByRole('dialog', { name: /导入 JSON 存档/i })).toContainText(/已永久退役|退役锁定/);
    expect((await readStoredSaveFromIndexedDb(page, state.saveId))?.retired).toBe(1);

    expect(errors).toEqual([]);
  });

  test('7b. Run 2 challenge in memory mode (indexedDB === null) is blocked by #29/#30 exit guard', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        configurable: true,
        get: () => null,
      });
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('内存暂存模式');

    const { json } = buildFreshCareerJson('E2E-RUN2-NO-IDB');
    await importJsonFromTitle(page, json, { asCopy: true });
    await page.getByRole('button', { name: /生涯档案|档案/ }).first().click();
    await page.getByRole('button', { name: '主动宣布退役' }).click();
    await page.getByRole('button', { name: '确认正式挂靴' }).click();
    const museum = page.locator('section[aria-label="退役生涯博物馆"]');
    await expect(museum).toBeVisible();

    // Clicking Run 2 hook in memory-only mode MUST be intercepted to protect the retired save
    await museum.locator('[data-testid="run2-hook-btn"]').first().click();
    await expect(page.locator('section[aria-label="二周目挑战指引"]')).toHaveCount(0);
    await expect(museum).toBeVisible();
    await expect(page.locator('body')).toContainText(/已保留当前游戏状态|不支持本地数据库持久化/);

    expect(errors).toEqual([]);
    await context.close();
  });
});
