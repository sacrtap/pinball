import { test, expect, type Page, type APIRequestContext } from '@playwright/test';

/**
 * E2E 盈利计划（390×844）：
 * 录入页弹框展示本局历史 + 未来预测；机台页展示阶段持续统计与盈利目标。
 */

const stamp = Date.now();
const email = `e2e-plan-${stamp}@pinball.local`;
const password = 'e2e-password-123';

async function login(page: Page, request: APIRequestContext) {
  const reg = await request.post('/api/test/register', { data: { email, password } });
  expect(reg.ok()).toBeTruthy();
  await page.goto('/login');
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button:has-text("登录")');
  await expect(page).toHaveURL(/\/($|\?)/, { timeout: 15_000 });
}

async function createMachineAndSession(page: Page) {
  await page.goto('/machine/new');
  await page.fill('input >> nth=0', `PLAN-${stamp}`);
  await page.click('button:has-text("创建机台")');
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await page.click(`text=PLAN-${stamp}`);
  await page.click('button:has-text("开始新对局")');
  await expect(page).toHaveURL(/\/session\/.+\/play/, { timeout: 15_000 });
}

async function recordRound(page: Page, hit: boolean) {
  await page.click('button:has-text("2×")');
  for (const hole of [1, 2, 3, 4, 5]) {
    await page.click(`button[aria-label="亮灯 ${hole} 号"]`);
  }
  await page.click('button:has-text("小力")');
  await page.click(`button[aria-label^="通道 ${hit ? 3 : 8} 号"]`);
  await page.click('button:has-text("提交本局")');
  await expect(page.locator('button[aria-label="亮灯 1 号"]')).toBeVisible({ timeout: 10_000 });
}

test.describe('盈利计划', () => {
  test('录入页弹框：本局历史 + 未来预测 + 汇总', async ({ page, request }) => {
    await login(page, request);
    await createMachineAndSession(page);
    for (let i = 0; i < 3; i += 1) await recordRound(page, i < 2);

    await page.click('button:has-text("查看盈利计划")');
    await expect(page.getByText('本局历史')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/局预测/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('达标概率')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('按历史波动随机推演·统计估计不构成未来保证')).toBeVisible();

    await page.click('button[aria-label="关闭盈利计划"]');
    await expect(page.getByText('本局历史')).toHaveCount(0);
  });

  test('机台页：盈利目标 + 阶段持续统计', async ({ page, request }) => {
    await login(page, request);
    await page.goto('/machine/new');
    await page.fill('input >> nth=0', `PLAN2-${stamp}`);
    await page.click('button:has-text("创建机台")');
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await page.click(`text=PLAN2-${stamp}`);
    await expect(page.getByText('盈利目标 200 珠')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('最长持续')).toBeVisible();
  });
});
