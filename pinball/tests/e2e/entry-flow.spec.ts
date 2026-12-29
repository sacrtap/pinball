import { test, expect } from '@playwright/test';

/**
 * E2E 录入流（390×844）：
 * 建机台 → 建 Session → 录 3 局 → 校验 session 统计；
 * 断网录 2 局 → 恢复 → 自动同步不重复。
 * 账号经 /api/test/register 直建（跳过 OTP 邮件流；OTP 链路由单测覆盖）。
 */

const stamp = Date.now();
const email = `e2e-${stamp}@pinball.local`;
const password = 'e2e-password-123';

test.describe('录入流', () => {
  test('建机台 → 建 Session → 录 3 局统计正确', async ({ page, request }) => {
    // 建测试账号 + 登录
    const reg = await request.post('/api/test/register', { data: { email, password } });
    expect(reg.ok()).toBeTruthy();

    // 登录（凭据）
    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button:has-text("登录")');
    await expect(page).toHaveURL(/\/($|\?)/, { timeout: 15_000 });

    // 建机台
    await page.goto('/machine/new');
    await page.fill('input >> nth=0', `E2E-${stamp}`);
    await page.click('button:has-text("创建机台")');
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });

    // 进第一个机台 → 开始对局
    await page.click('text=E2E-');
    await page.click('button:has-text("开始新对局")');
    await expect(page).toHaveURL(/\/session\/.+\/play/, { timeout: 15_000 });

    // 录 3 局：所有录入控件同页可见，落点直接在概率通道图选择。
    for (let i = 0; i < 3; i += 1) {
      await expect(page.getByRole('heading', { name: '倍率与亮灯' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '发力建议与加注' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '12 通道概率与实际落点' })).toBeVisible();
      await expect(page.getByRole('button', { name: '确定' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '上一步' })).toHaveCount(0);
      await expect(page.getByText('本机概率暂不可用')).toBeVisible();
      await page.click('button:has-text("2×")');
      for (const hole of [1, 2, 3, 4, 5]) {
        await page.click(`button[aria-label="亮灯 ${hole} 号"]`);
      }
      await page.click('button:has-text("小力")');
      await page.click('button[aria-label^="通道 3 号"]');
      await expect(page.getByText('命中', { exact: true })).toBeVisible();
      await page.click('button:has-text("提交本局")');
      await expect(page.locator('button[aria-label="亮灯 1 号"]')).toBeVisible({ timeout: 10_000 });
    }

    // 校验累计：3 局（Stat 结构：label 文本节点的下一个兄弟 div）
    const stat = page.locator('div.text-\\[10px\\]', { hasText: '局数' }).first();
    await expect(stat.locator('+ div')).toHaveText('3');
  });

  test('断网录 2 局 → 恢复 → 自动同步不重复', async ({ page, context, request }) => {
    // 复用同一账号登录
    await request.post('/api/test/register', { data: { email, password } });
    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button:has-text("登录")');
    await expect(page).toHaveURL(/\/($|\?)/, { timeout: 15_000 });

    // 建机台（与首个 test 相同账号，本 context 独立；code 加后缀避免撞唯一约束）
    await page.goto('/machine/new');
    await page.fill('input >> nth=0', `E2E-${stamp}-B`);
    await page.click('button:has-text("创建机台")');
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });

    await page.click(`text=E2E-${stamp}-B`);
    await page.click('button:has-text("开始新对局")');
    await expect(page).toHaveURL(/\/session\/.+\/play/);

    // 断网
    await context.setOffline(true);
    for (let i = 0; i < 2; i += 1) {
      await page.click('button:has-text("2×")');
      for (const hole of [1, 2, 3, 4, 5]) {
        await page.click(`button[aria-label="亮灯 ${hole} 号"]`);
      }
      await page.click('button:has-text("小力")');
      await page.click('button[aria-label^="通道 3 号"]');
      await expect(page.getByText('命中', { exact: true })).toBeVisible();
      await page.click('button:has-text("提交本局")');
      await expect(page.locator('button[aria-label="亮灯 1 号"]')).toBeVisible({ timeout: 10_000 });
    }

    // 暂存提示
    await expect(page.locator('text=局已暂存，恢复网络后自动同步')).toBeVisible();

    // 恢复网络 → 自动同步
    await context.setOffline(false);
    await page.reload();
    await expect(page.locator('text=局已暂存，恢复网络后自动同步')).toBeHidden({ timeout: 15_000 });

    // 不重复：本 session 仅离线 2 局 → 同步后局数 = 2（若重复提交则为 4）
    const stat = page.locator('div.text-\\[10px\\]', { hasText: '局数' }).first();
    await expect(stat.locator('+ div')).toHaveText('2', { timeout: 15_000 });
  });

  test('单页录入保留亮灯上限、取消恢复和未选满录入', async ({ page, request }) => {
    const reg = await request.post('/api/test/register', { data: { email, password } });
    expect(reg.ok()).toBeTruthy();
    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button:has-text("登录")');
    await expect(page).toHaveURL(/\/($|\?)/, { timeout: 15_000 });

    await page.goto('/machine/new');
    await page.fill('input >> nth=0', `E2E-${stamp}-C`);
    await page.click('button:has-text("创建机台")');
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await page.click(`text=E2E-${stamp}-C`);
    await page.click('button:has-text("开始新对局")');
    await expect(page).toHaveURL(/\/session\/.+\/play/, { timeout: 15_000 });

    const { promise: firstRequest, resolve: firstStarted } = Promise.withResolvers<void>();
    const { promise: secondRequest, resolve: secondStarted } = Promise.withResolvers<void>();
    const { promise: holdFirst, resolve: releaseFirst } = Promise.withResolvers<void>();
    const { promise: firstResponse, resolve: firstFinished } = Promise.withResolvers<void>();
    await page.route('**/api/recommend', async (route) => {
      const body = route.request().postDataJSON() as { litHoles: number[] };
      const power = body.litHoles.length === 1 ? 'low' : 'mid';
      if (body.litHoles.length === 1) {
        firstStarted();
        await holdFirst;
      } else if (body.litHoles.length === 2) {
        secondStarted();
      }
      await route.fulfill({
        json: {
          thompsonPower: power,
          argmaxPower: power,
          bestArmProb: power === 'low' ? [0.7, 0.2, 0.1] : [0.2, 0.6, 0.2],
          degraded: false,
          channelProb: Array(12).fill(1 / 12),
          litHitProb: 0.2,
        },
      });
      if (body.litHoles.length === 1) firstFinished();
    });

    await page.click('button:has-text("2×")');
    await page.click('button[aria-label="亮灯 1 号"]');
    await firstRequest;
    await page.click('button[aria-label="亮灯 3 号"]');
    await secondRequest;
    await expect(page.getByRole('button', { name: /中力.*推荐/ })).toBeVisible();
    releaseFirst();
    await firstResponse;
    await expect(page.getByRole('button', { name: /中力.*推荐/ })).toBeVisible();
    for (const hole of [6, 11, 5]) {
      await page.click(`button[aria-label="亮灯 ${hole} 号"]`);
    }
    await expect(page.locator('button[aria-label^="亮灯 12 号"]')).toBeDisabled();
    await page.click('button[aria-label="亮灯 1 号"]');
    await expect(page.locator('button[aria-label^="亮灯 12 号"]')).toBeEnabled();
    await page.click('button:has-text("小力")');
    await page.click('button[aria-label^="通道 3 号"]');
    await expect(page.getByRole('region', { name: '本局结果' }).getByText('命中', { exact: true })).toBeVisible();
    await expect(page.getByText('本局投入 5 珠 · 奖励 10 珠')).toBeVisible();
  });
});
