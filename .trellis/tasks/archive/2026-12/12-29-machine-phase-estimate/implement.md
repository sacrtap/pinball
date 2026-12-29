# 实施计划：机台阶段统计估计

1. 从 `main` 创建 `feat/machine-phase-estimate` 分支，登记任务分支。
2. 在 `lib/rules.ts` 增加阶段常量；新增 `lib/predict/phase.ts` 纯函数（含 Beta CDF）。
3. 新增 `GET /api/machines/[id]/phase`（withTenant + 最近 20 局查询 + 机台 winProbability）。
4. 新增 `components/machine/PhaseBadge.tsx`，接入机台详情页与录入页（server 端查询后传 props）。
5. 更新 PRD / TECH-PLAN 中的阶段说明。
6. 补 `tests/phase.test.ts`（吐珠/吞珠/震荡/样本不足/未配置降级/0 与 100 边界）；数据库可用时补 API/隔离集成测试。
7. 运行 `eslint`、`tsc --noEmit`、定向 vitest；必要时跑 E2E。

## 回滚点

纯新增模块 + 只读展示，不改动既有表结构与推荐算法；回滚只需移除新文件与页面接入。
