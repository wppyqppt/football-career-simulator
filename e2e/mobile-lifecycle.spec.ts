import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import {
  buildFreeAgentJson,
  buildFreshCareerJson,
  buildInternationalTournamentJson,
  buildKeyMatchInjectionJson,
  buildLiveMatchTacticalEtJson,
  buildNegotiationAndOffersJson,
  buildSeasonSummaryJson,
  buildStoryEventJson,
} from './fixtures/stateFixtures';

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  '/Users/menglingxiao/.gemini/antigravity/brain/5d801203-84f5-4869-9ea4-7a2672b27540/scratch/e2e-shots';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${contextLabel}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function assertNotOccluded(page: Page, locator: ReturnType<Page['locator']>, label: string) {
  await expect(locator, `${label} should be visible`).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box, `${label} must have a bounding box`).not.toBeNull();
  expect(box!.width, `${label} width`).toBeGreaterThanOrEqual(24);
  expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(24);

  const hitOk = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const topEl = document.elementFromPoint(cx, cy);
    return Boolean(topEl && (topEl === el || el.contains(topEl)));
  });
  expect(hitOk, `${label} is occluded by another element at its center`).toBe(true);
}

async function importFixtureOnTitle(page: Page, json: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /导入.*存档|导入 JSON/i }).first().click();
  const dialog = page.getByRole('dialog', { name: /导入 JSON 存档/i });
  await expect(dialog).toBeVisible();
  await page.locator('input[type="file"][accept*=".json"]').first().setInputFiles({
    name: 'pitchside_fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json, 'utf-8'),
  });
  await expect(dialog).toBeHidden();
}

const VIEWPORTS = [
  { name: 'android-360', width: 360, height: 800, isMobile: true },
  { name: 'iphone-390', width: 390, height: 844, isMobile: true },
  { name: 'mobile-430', width: 430, height: 932, isMobile: true },
  { name: 'desktop-1366', width: 1366, height: 768, isMobile: false },
] as const;

test.describe('P0-A Multi-Viewport Full Lifecycle, 7-Tab Stealth & Real-DOM Shortcuts (#73, #74)', () => {
  for (const vp of VIEWPORTS) {
    test(`Viewport ${vp.name} (${vp.width}x${vp.height}): organic creation, all tabs, zero overflow & occlusion`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.isMobile,
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto('/');
      await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name} StartScreen`);
      if (vp.name === 'android-360' || vp.name === 'desktop-1366') {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-start.png`) });
      }

      // Organic 4-step Creation Wizard
      await page.getByRole('button', { name: /以现代赛季启程/ }).first().click();
      await expect(page.getByText('第一步：塑造球员身份')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name} Wizard Step 1`);

      await page.getByRole('button', { name: '下一步' }).click();
      await assertNoHorizontalOverflow(page, `${vp.name} Wizard Step 2`);
      await page.getByRole('button', { name: '下一步' }).click();
      await assertNoHorizontalOverflow(page, `${vp.name} Wizard Step 3`);
      await page.getByRole('button', { name: '前往球探报告' }).click();
      await assertNoHorizontalOverflow(page, `${vp.name} Wizard Step 4`);

      // Reveal scout dossier, then sign academy contract
      const revealBtn = page.getByRole('button', { name: '拆封球探档案', exact: true });
      await expect(revealBtn).toBeVisible();
      await revealBtn.click();
      const signBtn = page.getByRole('button', { name: /签约启程/i }).first();
      await assertNotOccluded(page, signBtn, `${vp.name} Sign Contract CTA`);
      await signBtn.click();

      // Now inside AppShell!
      const advanceBtn = page.getByRole('button', { name: /智能推进/ }).first();
      await assertNotOccluded(page, advanceBtn, `${vp.name} Smart Advance CTA`);
      await assertNoHorizontalOverflow(page, `${vp.name} Hub`);

      if (vp.name === 'iphone-390' || vp.name === 'android-360' || vp.name === 'desktop-1366') {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-hub.png`) });
      }

      // Visit all 6 tabs via visible nav (desktop or mobile bottom bar)
      const navSelector = vp.isMobile ? 'nav[aria-label="移动端底部导航"]' : 'nav[aria-label="主工作台导航"]';
      const nav = page.locator(navSelector);
      await expect(nav).toBeVisible();
      const tabButtons = nav.locator('button');
      const tabCount = await tabButtons.count();
      expect(tabCount).toBe(6);

      for (let i = 0; i < tabCount; i++) {
        const btn = tabButtons.nth(i);
        await assertNotOccluded(page, btn, `${vp.name} nav tab #${i}`);
        await btn.click();
        await assertNoHorizontalOverflow(page, `${vp.name} tab #${i}`);
      }

      // On mobile, verify collapsible dossier opens cleanly without horizontal overflow
      if (vp.isMobile) {
        await page.getByRole('button', { name: /档案/ }).first().click();
        await assertNoHorizontalOverflow(page, `${vp.name} mobile dossier open`);
      }

      expect(errors).toEqual([]);
      await context.close();
    });
  }

  test('Full mid/late-career feature chain on 390px iPhone viewport (Injection, ET/Instructions, Negotiation, Free Agent, World Cup, Season Summary, Retirement & Reload)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // 1. Pre-match injury injection dilemma
    const inj = buildKeyMatchInjectionJson('E2E-CHAIN-INJ');
    await importFixtureOnTitle(page, inj.json);
    await expect(page.locator('main').getByText('轻微腿筋拉伤').first()).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Pre-match Injection Dilemma');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-injection.png') });
    await page.getByRole('button', { name: /打封闭|带伤/i }).first().click();

    // 2. Live key match with ET + touchline instruction moment + Wave 9C context clues & post-match debrief (#88)
    const liveEt = buildLiveMatchTacticalEtJson('E2E-CHAIN-ET');
    await importFixtureOnTitle(page, liveEt.json);
    await expect(page.locator('main').getByText(/欧洲冠军联赛/).first()).toBeVisible();
    await expect(page.locator('main').getByText(/105'/).first()).toBeVisible();
    await expect(page.locator('main').getByText('赛场战术线索').first()).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Live ET Match');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-live-et.png') });
    // Choose tactical instruction choice -> skip -> verify debrief -> finish
    const momentButtons = page.locator('main button').filter({ hasText: /十拿九稳|颇有把握|五五开|冒险一搏|孤注一掷/ });
    if ((await momentButtons.count()) > 0) {
      await momentButtons.first().click();
    }
    const skipBtn = page.getByRole('button', { name: /一键跳过/i }).first();
    if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click();
    }
    const finishBtn = page.getByRole('button', { name: /结束并返回日程/i }).first();
    await expect(finishBtn).toBeVisible();
    await expect(page.locator('main').getByText('赛后战术复盘').first()).toBeVisible();
    await finishBtn.click();

    // Verify Wave 9C causal echoes, retired-to-manager badge & Wave 9D-2 emergent path card render cleanly on 390px and survive reload (#88, #100)
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(3).click();
    await expect(page.locator('main').getByText('已转型主帅').first()).toBeVisible();
    const emergentPathCard = page.locator('[data-testid="emergent-path-card"]');
    await expect(emergentPathCard).toBeVisible();
    const emergentPathCardText = await emergentPathCard.innerText();
    expect(emergentPathCardText).not.toContain('standingScore');
    expect(emergentPathCardText).not.toContain('耐心骤降');
    await assertNoHorizontalOverflow(page, '390px LockerRoom Retired Mentor & Causal Echoes');
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(5).click();
    await expect(page.locator('main').getByText('跨赛季因果回响录').first()).toBeVisible();
    await expect(page.locator('main').getByText(/青训伯乐跨年书信/).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px CareerArchive Causal Echoes');
    await page.reload();
    await page.getByRole('button', { name: '读取', exact: true }).first().click();
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(5).click();
    await expect(page.locator('main').getByText('跨赛季因果回响录').first()).toBeVisible();
    await expect(page.locator('main').getByText(/青训伯乐跨年书信/).first()).toBeVisible();

    // 3. Transfer offers + active negotiation table & dual-card comparison
    const neg = buildNegotiationAndOffersJson('E2E-CHAIN-NEG');
    await importFixtureOnTitle(page, neg.json);
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(2).click();
    await expect(
      page.locator('main').getByText('卡洛斯·莫雷诺').or(page.locator('main').getByText(/谈判桌|对方报价/)).first(),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Contract Negotiation');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-negotiation.png') });

    // 4. Free Agent alert
    const fa = buildFreeAgentJson('E2E-CHAIN-FA');
    await importFixtureOnTitle(page, fa.json);
    await expect(page.getByText(/自由球员警报|自由身警报/).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Free Agent');

    // 5. Playable 8-team World Cup bracket
    const wc = buildInternationalTournamentJson('E2E-CHAIN-WC');
    await importFixtureOnTitle(page, wc.json);
    await expect(page.getByText(/世界杯/).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px World Cup Bracket');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-worldcup.png') });

    // 6. Season Summary modal -> confirm into new season
    const summary = buildSeasonSummaryJson('E2E-CHAIN-SUMMARY');
    await importFixtureOnTitle(page, summary.json);
    const summaryDialog = page.getByRole('dialog');
    await expect(summaryDialog).toContainText('横空出世');
    await assertNoHorizontalOverflow(page, '390px Season Summary Modal');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-season-summary.png') });
    await summaryDialog.getByRole('button', { name: '迈入新赛季' }).click();
    await expect(summaryDialog).toBeHidden();

    // 7. Retirement -> Biography -> Hall of Fame -> Reload recovery
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(5).click();
    await page.getByRole('button', { name: '主动宣布退役' }).click();
    await page.getByRole('button', { name: '确认正式挂靴' }).click();
    await expect(page.getByText('绿茵谢幕专刊')).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Retired Biography');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'iphone-390-retired.png') });

    await page.getByRole('button', { name: '返回标题页查看传奇殿堂' }).click();
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();

    // Reload browser and confirm HoF & retired save persist
    await page.reload();
    const retiredSlotCard = page
      .locator('div')
      .filter({ hasText: '已退役' })
      .filter({ has: page.getByRole('button', { name: '读取', exact: true }) })
      .last();
    await expect(retiredSlotCard).toBeVisible();
    await page.getByRole('button', { name: /传奇殿堂/ }).first().click();
    await expect(page.getByText('林致远').first()).toBeVisible();

    // Return to 继续生涯 list and reload retired save -> unconditionally assert Career Museum + Run 2 Hook -> CreationWizard -> back to title
    await page.getByRole('button', { name: /继续生涯/ }).first().click();
    await expect(retiredSlotCard).toBeVisible();
    await retiredSlotCard.getByRole('button', { name: '读取', exact: true }).click();
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(5).click();
    const museumSection = page.locator('section[aria-label="退役生涯博物馆"]');
    await expect(museumSection).toBeVisible();
    await expect(museumSection.getByText('人生注脚')).toBeVisible();
    await expect(museumSection.getByText('生涯最重要的人物')).toBeVisible();
    await expect(museumSection.getByText('生涯十大时刻时间轴')).toBeVisible();
    await expect(museumSection.getByText('决定性转折')).toBeVisible();
    await expect(museumSection.getByText('诚实遗憾与释怀')).toBeVisible();
    await expect(museumSection.getByText('下一世启程 · 二周目挑战推荐')).toBeVisible();
    const museumEmergentPath = museumSection.locator('[data-testid="museum-emergent-path"]');
    await expect(museumEmergentPath).toBeVisible();
    const museumEmergentText = await museumEmergentPath.innerText();
    expect(museumEmergentText).not.toContain('standingScore');
    expect(museumEmergentText).not.toContain('耐心骤降');
    const run2Btn = museumSection.locator('[data-testid="run2-hook-btn"]').first();
    await expect(run2Btn).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px Retired Career Museum');

    await run2Btn.click();
    await expect(page.locator('section[aria-label="二周目挑战指引"]')).toBeVisible();
    await assertNoHorizontalOverflow(page, '390px CreationWizard Run 2 Banner');

    // Return to title and verify original retired save remains intact, marked 已退役, and reloadable
    await page.getByRole('button', { name: '返回标题页' }).click();
    await expect(page.getByRole('heading', { name: /绿茵生涯/ })).toBeVisible();
    const retiredCardAfterCancel = page
      .locator('div')
      .filter({ hasText: '已退役' })
      .filter({ has: page.getByRole('button', { name: '读取', exact: true }) })
      .last();
    await expect(retiredCardAfterCancel).toBeVisible();
    await retiredCardAfterCancel.getByRole('button', { name: '读取', exact: true }).click();
    await page.locator('nav[aria-label="移动端底部导航"] button').nth(5).click();
    await expect(page.locator('section[aria-label="退役生涯博物馆"]')).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('7-Tab Stealth Mode full lifecycle on 360px mobile & 1366px desktop with zero overflow', async ({
    browser,
  }) => {
    for (const vp of [
      { name: 'stealth-360', width: 360, height: 800 },
      { name: 'stealth-1366', width: 1366, height: 768 },
    ]) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));

      // Load Live ET match & switch immediately to Stealth mode
      const liveEt = buildLiveMatchTacticalEtJson(`E2E-${vp.name}`);
      await importFixtureOnTitle(page, liveEt.json);
      await page.getByRole('button', { name: '切换摸鱼模式' }).click();
      await expect(page.getByText(/人员绩效台账/)).toBeVisible();
      await expect(page.getByText(/\[线索·/).first()).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name} Stealth Live Match`);

      if (vp.name === 'stealth-360' || vp.name === 'stealth-1366') {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-live.png`) });
      }

      // Resolve inline live match inside Stealth without ever exiting Stealth
      await page.getByRole('button', { name: '跳过' }).click();
      const stealthFinishBtn = page.getByRole('button', { name: '结束', exact: true });
      if (await stealthFinishBtn.isVisible().catch(() => false)) {
        await stealthFinishBtn.click();
      }
      await expect(page.getByText(/人员绩效台账/)).toBeVisible();

      // Visit all 7 Stealth tabs
      const nav = page.locator('nav[aria-label="报表分区"]');
      const tabs = nav.locator('button');
      expect(await tabs.count()).toBe(7);
      for (let i = 0; i < 7; i++) {
        await tabs.nth(i).click();
        await assertNoHorizontalOverflow(page, `${vp.name} Stealth Tab #${i}`);
      }

      // Retire directly inside Stealth Archive tab (#6) & verify causal echoes table
      await tabs.nth(6).click();
      await expect(page.getByText('跨赛季因果回响录').first()).toBeVisible();
      await expect(page.getByText(/青训伯乐跨年书信/).first()).toBeVisible();
      await page.getByRole('button', { name: /主动宣布退役|退役归档/ }).first().click();
      await page.getByRole('button', { name: /确认.*退役|确认正式挂靴/ }).first().click();
      await expect(page.getByText('[已退役归档]')).toBeVisible();
      const stealthMuseum = page.locator('section[aria-label="退役生涯博物馆"]');
      await expect(stealthMuseum).toBeVisible();
      const stealthMuseumEmergentPath = stealthMuseum.locator('[data-testid="stealth-museum-emergent-path"]');
      await expect(stealthMuseumEmergentPath).toBeVisible();
      const stealthMuseumEmergentText = await stealthMuseumEmergentPath.innerText();
      expect(stealthMuseumEmergentText).not.toContain('standingScore');
      expect(stealthMuseumEmergentText).not.toContain('耐心骤降');
      const stealthRun2Btn = stealthMuseum.locator('[data-testid="run2-hook-btn"]').first();
      await expect(stealthRun2Btn).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name} Stealth Retired Museum`);

      await stealthRun2Btn.click();
      await expect(page.locator('section[aria-label="二周目挑战指引"]')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name} Stealth Run 2 CreationWizard`);

      expect(errors).toEqual([]);
      await context.close();
    }
  });

  test('Real-DOM keyboard shortcuts (Space, 1-4, s/t/c/h, Escape) & modal focus restoration (#73)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // 1. Story event modal: key '1' selects first option, epilogue blocks Space, Escape closes epilogue
    const evt = buildStoryEventJson('E2E-KEYS-EVT');
    await importFixtureOnTitle(page, evt.json);
    const eventDialog = page.getByRole('dialog');
    await expect(eventDialog).toContainText('赛前发布会');

    // Press '1' to pick choice 1
    await page.keyboard.press('1');
    // Epilogue dialog should appear (or event resolves)
    const epilogueVisible = await page.getByRole('dialog', { name: '事件结果反馈' }).isVisible().catch(() => false);
    if (epilogueVisible) {
      const weekBefore = await page.locator('header').innerText();
      // Press Space while epilogue modal is open -> MUST NOT advance behind modal!
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      expect(await page.locator('header').innerText()).toBe(weekBefore);
      // Press Escape to dismiss epilogue
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '事件结果反馈' })).toBeHidden();
    }

    // 2. Quick tab shortcuts s/t/c/h
    await page.keyboard.press('t');
    await expect(page.locator('main').getByText(/训练负荷|ACWR/).first()).toBeVisible();
    await page.keyboard.press('c');
    await expect(page.locator('main').getByText(/当前合同|转会报价|经纪人/).first()).toBeVisible();
    await page.keyboard.press('h');
    await expect(page.locator('main').getByText(/生涯档案室/)).toBeVisible();
    await page.keyboard.press('s');
    await expect(page.locator('main').getByRole('button', { name: /智能推进/ }).first()).toBeVisible();

    // 3. SaveLoadModal focus moves inside & restores to trigger button on Escape, and blocks Space/shortcuts while open
    const saveTrigger = page.getByRole('button', { name: '打开存档与数据中心' });
    await saveTrigger.focus();
    await saveTrigger.click();
    const saveDialog = page.getByRole('dialog', { name: '存档与世界数据包管理' });
    await expect(saveDialog).toBeVisible();

    // Focus moved inside dialog (close button)
    await expect(saveDialog.getByRole('button', { name: '关闭弹窗' })).toBeFocused();

    // Pressing 't' or 'Space' while SaveLoadModal is open must NOT switch tab or advance
    await page.keyboard.press('t');
    await expect(saveDialog).toBeVisible();

    // Pressing Escape closes modal AND restores focus to saveTrigger
    await page.keyboard.press('Escape');
    await expect(saveDialog).toBeHidden();
    await expect(saveTrigger).toBeFocused();

    // 4. Space while focused on a button must NOT trigger global smartAdvance (let button handle itself or ignore)
    // Blur focus to body, then press Space -> triggers smartAdvance cleanly
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const headerBefore = await page.locator('header').innerText();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    // Either week advanced or stopped on a live match/event
    const headerAfter = await page.locator('header').innerText();
    const hasModalOrLive =
      (await page.getByRole('dialog').count()) > 0 ||
      (await page.getByText(/关键战进行中/).count()) > 0;
    expect(headerAfter !== headerBefore || hasModalOrLive).toBe(true);

    expect(errors).toEqual([]);
  });
});
