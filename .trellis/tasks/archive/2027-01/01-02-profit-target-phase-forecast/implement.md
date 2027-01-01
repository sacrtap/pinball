# 实施顺序

1. 数据层：迁移 + schema.prisma + schemas.ts + repo（createMachine/updateMachine）+ prisma generate。
2. 算法层：rules.ts 常量 + planBet；phase.ts 导出 betaCdf；forecast.ts（phaseLabels/runs/durationStats/transitionMatrix/phaseHitRates/categoricalDist/simulateForecast）。
3. 预测接口：app/api/forecast/route.ts。
4. UI：MachineForm + machine/[id]（目标展示/编辑 + PhaseDurationCard）+ play 传 profitTarget + EntryWizard/RecommendCard + ProfitPlanDialog。
5. 测试：plan-bet.test.ts + forecast.test.ts；E2E 弹框/机台卡。

## 验证
- `pnpm lint && pnpm typecheck`
- `pnpm test tests/plan-bet.test.ts tests/forecast.test.ts tests/suggest-total-bet.test.ts`
- E2E：`pnpm playwright test tests/e2e/entry-flow.spec.ts`（涉及录入流）+ 新增弹框用例。
- 390px 浏览器实测弹框与机台卡。

## 契约要点
- planBet 纯函数，posProb 缺省退化为 edge 符号；phaseFactor 由调用方按 PHASE_BET_FACTOR 传入。
- forecast 同步计算（paths≤2000×horizon≤50），无需 worker。
- phaseLabels 与机台页持续统计共用，口径一致。
