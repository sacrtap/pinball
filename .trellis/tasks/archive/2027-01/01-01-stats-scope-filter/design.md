# 技术设计：复盘统计范围筛选

## 数据流

```
/stats?machineId=&sessionId=
  → StatsPage（RSC）读取 searchParams
  → withTenant:
      listMachines(tx) → 校验 machineId 归属
      listSessions(tx, machineId) → 校验 sessionId 归属
      listRoundsForStats(tx, { machineId?, sessionId? })
  → 现有 evaluate 纯函数计算 StatsData
  → StatsFilter（client）展示当前范围 + StatsCharts
```

## 数据层（`lib/db/repo.ts`）

新增：

```ts
export async function listRoundsForStats(
  tx: PrismaTransaction,
  filter: { machineId?: string; sessionId?: string },
)
```

- `where` 按需拼 `machineId` / `sessionId`，排序 `createdAt asc, seq asc`。
- select 字段与现 stats 页完全一致（power/multiplier/hit/totalBet/reward/litHoles/landHole/recommendedPower/predictedHitProb/createdAt）。
- 仅接受已从本租户机台/Session 列表校验过的 ID，避免非法 UUID 进入 Prisma 查询。

## 页面（`app/(app)/stats/page.tsx`）

- 签名增加 `searchParams: Promise<{ machineId?: string; sessionId?: string }>`（Next 15 async searchParams）。
- 同事务内查机台列表、所选机台的 Session 列表、过滤后的 rounds。
- 归属校验失败静默回退上一级范围（全部 / 机台），并回传实际生效的 `machineId`/`sessionId` 给筛选器。
- 其余 KPI/StatsData 计算逻辑不变。

## 筛选 UI（`components/stats/StatsFilter.tsx`，`'use client'`）

- props：`machines`、`sessions`、`machineId`、`sessionId`（label 在服务端格式化后传入，避免时区/hydration 差异）。
- 两个原生 `<select>`（`min-h-12`）：
  - 机台：`全部机台` / 各机台；变更时清空 `sessionId` 并 `router.push`。
  - 对局记录：仅选定机台后显示；`该机台全部对局` / 各 Session；变更时保留 `machineId` 并带上 `sessionId`。
- 使用 `useTransition` 展示切换中状态，禁用重复切换。

## 测试

- 新增 `tests/stats-filter.test.ts`：全部 / 机台 / Session 三种过滤结果与排序；跨租户 machineId/sessionId 查不到数据。
- 页面级验证：390px 浏览器实测选择机台、对局记录后 KPI 变化、URL 更新、刷新保持、无效参数回退。
