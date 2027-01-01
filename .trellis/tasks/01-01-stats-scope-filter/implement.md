# 实施计划：复盘统计范围筛选

1. 建分支 `feat/stats-scope-filter`（从 main），登记任务分支。
2. `lib/db/repo.ts`：新增 `listRoundsForStats(tx, filter)`。
3. `components/stats/StatsFilter.tsx`：机台 / 对局记录选择器，URL 驱动。
4. `app/(app)/stats/page.tsx`：读取 searchParams，归属校验，查询过滤后的 rounds，渲染筛选器。
5. `tests/stats-filter.test.ts`：过滤语义 + 跨租户隔离。
6. 验证：ESLint、`tsc --noEmit`、定向 Vitest；启动 dev 用 Playwright 在 390px 下验证全部/机台/对局记录切换、刷新保持与无效参数回退。
