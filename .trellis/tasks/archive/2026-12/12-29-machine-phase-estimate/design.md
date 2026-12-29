# 设计：机台阶段统计估计

## 算法与边界

- 纯函数 `lib/predict/phase.ts` 的 `estimatePhase(rounds, winProbability)`，输入 rounds 按时间倒序（最新在前），函数内取前 `PHASE_WINDOW=20` 条。
- 常量统一放 `lib/rules.ts`：`PHASE_WINDOW=20`、`PHASE_MIN_SAMPLE=10`、`PHASE_DELTA=0.10`、`PHASE_CONFIDENCE_THRESHOLD=0.80`、`PHASE_PRIOR_STRENGTH=10`。
- 基准 p0：`winProbability` 非空则取 `clamp(winProbability/100, 0, 1)`；否则窗口内 `litHoles.length / HOLE_COUNT` 均值。
- Beta 后验：`a = κ·p0 + hits`，`b = κ·(1−p0) + (n−hits)`（a/b 下限 1e-6 处理 0/1 边界）。
- 计算 Beta CDF（正则化不完全 Beta，Lanczos logGamma + 连分数）得到 `payoutProb = 1 − CDF(p0+δ)`、`swallowProb = CDF(p0−δ)`。
- 判定：`payoutProb ≥ 0.80` → payout；`swallowProb ≥ 0.80` → swallow；否则 oscillation；窗口不足 → insufficient。
- 置信度：payout 用 payoutProb，swallow 用 swallowProb，oscillation/insufficient 用 `max(payoutProb, swallowProb)`（样本不足为 0）。
- 回报率：`Σreward / ΣtotalBet`（窗口内，除零保护）。

## 数据流

`MachineForm` 配置 `winProbability` → DB `Machine.winProbability`；`Round` 历史 →
`GET /api/machines/[id]/phase`（withTenant：machine + 最近 20 局）→ `estimatePhase` → JSON
→ 机台详情页（server component 直接查询并计算）与录入页（server component 查询后传 props 给 EntryWizard）。

## 受影响文件

- `pinball/lib/rules.ts`：新增阶段常量。
- `pinball/lib/predict/phase.ts`：新纯函数与类型。
- `pinball/app/api/machines/[id]/phase/route.ts`：新 GET 路由。
- `pinball/components/machine/PhaseBadge.tsx`：阶段展示组件（client）。
- `pinball/app/(app)/machine/[id]/page.tsx`：详情页展示。
- `pinball/app/(app)/session/[id]/play/page.tsx`、`pinball/components/entry/EntryWizard.tsx`：录入页展示。
- `pinball/tests/phase.test.ts`：纯函数测试。
- `pinball/tests/machine-phase.test.ts`：持久化/隔离集成测试（若数据库可用）。
- `docs/spec/PRD-弹珠机预测系统.md`、`docs/spec/TECH-PLAN-弹珠机预测系统.md`：补充说明。

## 兼容性与合规

- 不新增数据库列/迁移；无配置机台自动降级。
- 阶段仅作统计估计展示，保留免责声明，不改变推荐算法，不引入资金语义。
