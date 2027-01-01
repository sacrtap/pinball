# 技术设计

## 数据层
- 迁移 `prisma/migrations/20270102000000_machine_profit_target/migration.sql`：
  `ALTER TABLE "Machine" ADD COLUMN "profitTarget" INTEGER NOT NULL DEFAULT 200;`（RLS 表加列不影响策略）。
- `schema.prisma` Machine：`profitTarget Int @default(200)`。
- `lib/schemas.ts` MachineSchema：`profitTarget: z.number().int().min(1).max(2000).default(200)`。
- `repo.createMachine` data 增 `profitTarget?: number`；`updateMachine` Pick 增 `'profitTarget'`（PATCH 经 MachineSchema.partial 自动支持）。

## 算法层 — lib/rules.ts（新增常量 + planBet，保留 suggestTotalBet）
```
PROFIT_TARGET_DEFAULT=200; PROFIT_TARGET_MAX=2000; PLAN_HORIZON=20;
PLAN_MIN_POS_PROB=0.6; PLAN_PATHS=1000; PLAN_MAX_PATHS=2000; PLAN_MAX_HORIZON=50;
PHASE_BET_FACTOR: Record<string,number> = { payout:1, oscillation:0.75, swallow:0.4, insufficient:0.5 };
FORECAST_MIN_TRANSITIONS=20; FORECAST_LABEL_WINDOW=500;

planBet(input:{ hitProb:number; multiplier:number; profitTarget:number; netSoFar:number;
  horizon?:number; phaseFactor?:number; posProb?:number; degraded?:boolean }):number
  edge=hitProb*multiplier-1; horizon=input.horizon??PLAN_HORIZON;
  confident = posProb==null ? edge>0 : posProb>=PLAN_MIN_POS_PROB;
  if edge<=0 || !confident return BASE_BET;
  remaining=max(profitTarget-netSoFar,0); if remaining<=0 return BASE_BET;
  raw=(remaining/horizon)/edge * (phaseFactor??1) * (degraded?0.5:1);
  return clamp(round(raw), BASE_BET, BASE_BET+MAX_EXTRA_BET);
```

## 算法层 — lib/predict/forecast.ts（新增）
复用 `phase.ts` 的 `estimatePhase`/`betaCdf`（**导出 betaCdf**）、`bandit.ts` 的 `mulberry32`/`hashSeed`。
- `phaseLabels(roundsAscending, winProbability, maxRounds=FORECAST_LABEL_WINDOW): MachinePhase[]`
  逐局 i：`estimatePhase(rounds.slice(max(0,i+1-200), i+1).reverse(), winProbability).phase`。
- `phaseRuns(labels): {phase,start,end,length}[]`（跳过 insufficient）；`phaseDurationStats(labels)` →
  `Record<payout|swallow|oscillation, {occurrences,totalRounds,avgLength,maxLength}>` + `currentRunLength`。
- `transitionMatrix(labels): number[][]|null`：3×3（序 payout/swallow/oscillation），相邻非 insufficient 转移计数 + Laplace α=1，行归一化；总转移 < FORECAST_MIN_TRANSITIONS → null。
- `phaseHitRates(rounds, labels, winProbability)` → 每阶段平滑 Beta 命中率 `{p, a, b}`（κ=PHASE_PRIOR_STRENGTH，先验 toward 配置/均匀 p0）。
- `categoricalDist(values, categories)` → 平滑概率数组 + 抽样。
- `simulateForecast(input): ForecastResult`：N 路径 × horizon；每局 sample 阶段(转移)/倍率/发力 → p=clamp(phaseP×LIT_COUNT[m]/PHASE_REFERENCE_LIT,0,1) → posProb=1−betaCdf(1/m,a_phase,b_phase) → bet=planBet(horizon=剩余局数) → hit=rng()<p → net+=hit?bet*m:0−bet。聚合每局阶段概率/中位 bet/中位 p/期望净盈亏/累计 P10/P50/P90；汇总 finalNet P10/P50/P90 + reachProb(net_final≥target) + expectedRoundsToTarget。

### ForecastResult（API 返回）
```
{ horizon, paths, degraded, sampleN, transitionN, currentPhase, profitTarget, netSoFar,
  phaseHitRates:{payout,swallow,oscillation}, multiplierDist:Record<number,number>,
  summary:{ p10,p50,p90, reachProb, expectedRoundsToTarget:number|null },
  rounds: Array<{ round, phaseProbs:{payout,swallow,oscillation}, hitProb, bet,
    expectedNet, cumP10, cumP50, cumP90 }> }
```

## 预测接口 — app/api/forecast/route.ts（新增，auth() 新风格）
POST `{ machineId:uuid, sessionId?:uuid, horizon?:int(1..50), paths?:int(1..2000) }`。
withTenant：getMachine(profitTarget/winProbability) + listRoundsForPhaseSeries(machineId) + getSession(sessionId) 取 netSoFar=totalWin−totalBet（无 session 则 0）。
currentPhase=estimatePhase(rounds.slice(-200).reverse(), winProbability).phase；同步 simulateForecast；返回 JSON。

## UI
- `MachineForm`：增 profitTarget 输入（默认 '200'，min1 max2000），提交带 profitTarget。
- `machine/[id]/page.tsx`：header 展示目标 + `MachineTargetEdit`（client，PATCH 改目标）；新增 `PhaseDurationCard`（client，收 phaseDurationStats 结果，server 用 phaseLabels/data.rounds 计算）。
- `play/page.tsx`：传 `profitTarget={machine.profitTarget}` 给 EntryWizard。
- `EntryWizard`：suggestedTotalBet 改 planBet；顶部统计条加目标进度（可点击开弹框）；加注区「查看盈利计划」按钮；`RecommendCard` 改收 `suggestedBet:number` prop（不再内部调 suggestTotalBet）。
- `components/entry/ProfitPlanDialog.tsx`（client）：props `{ open,onClose,sessionId,machineId,profitTarget,netSoFar,phase }`；open 时 fetch `/api/sessions/[id]`（历史 rounds）+ `/api/forecast`（预测）；汇总卡 + 本局历史列表 + 20 局预测列表 + 免责。复用 Card/TouchButton/PhaseBadge。

## 测试
- `tests/plan-bet.test.ts`：planBet 边界（负期望/置信不足/已达标保底；正期望连续 + clamp；阶段系数/降级）。
- `tests/forecast.test.ts`：phaseLabels/runs/durationStats/transitionMatrix 不变量；simulateForecast 可复现（同 seed）、降级、达标概率∈[0,1]、分位数单调。
- `tests/suggest-total-bet.test.ts` 保留（suggestTotalBet 未改）。
- E2E：录入页弹框开合 + 机台页阶段卡渲染。

## 降级与合规
- 转移样本 < 20 → 静态当前阶段，degraded=true；insufficient 局不计入转移/持续统计。
- 全程「统计估计不构成保证」；预测标注「按历史波动随机推演」；无资金/兑现语义。
