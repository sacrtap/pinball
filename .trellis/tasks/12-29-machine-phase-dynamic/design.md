# 技术设计：动态中奖率与阶段估计

## 1. 边界与原则

- 算法全部为纯函数（`lib/predict/phase.ts`），不落库、不新增迁移；输入为最近 200 局历史 + 机台初始 `winProbability`。
- 阶段与中奖率仅为统计估计，UI 文案必须保留免责提示。
- 不修改 L1–L4 推荐算法；仅消费其已落库的 `Round` 字段。

## 2. 类型与接口（`lib/predict/phase.ts`）

```ts
export interface PhaseRound {
  hit: boolean;
  litHoles: number[];
  reward?: number | null;
  totalBet?: number | null;
  power?: string | null;
  multiplier?: number | null;
}

export interface PowerStat {
  power: string;
  n: number;
  hits: number;
  hitRate: number;
  returnRate: number;
}

export interface PhaseEstimate {
  phase: 'payout' | 'swallow' | 'oscillation' | 'insufficient';
  confidence: number;
  sampleN: number;
  windowN: number;
  baseline: number;            // 条件化窗口基准（有效每局中奖率）
  baselineSource: 'configured' | 'uniform';
  hitRate: number;
  returnRate: number;
  payoutProb: number;
  swallowProb: number;
  // 新增
  winRateNow: number;          // 动态本局中奖率（0–1）
  winRateInitial: number;      // 初始基准（0–1）
  winRateDelta: number;        // winRateNow − winRateInitial
  winRateEffectiveN: number;   // 衰减有效样本 Σw
  gap: number;                 // 当前连续未中奖局数
  avgGap: number | null;       // 窗口内平均中奖间隔（局）
  returnExpectation: number;   // 理论期望回报率
  signals: { hit: number; gap: number; return: number };
  powerStats: PowerStat[];
}
```

`estimatePhase(rounds, winProbability)` 签名不变（rounds 时间倒序，最新在前），内部使用：

- `HISTORY = rounds.slice(0, PHASE_HISTORY_WINDOW)`（200 局，用于动态中奖率与连败计算）
- `window = rounds.slice(0, PHASE_WINDOW)`（20 局，用于阶段判定）

## 3. 算法

### 3.1 初始基准 p0

- `configured`：`clip(winProbability/100, 0, 1)`
- `uniform`：窗口内 `litHoles.length / HOLE_COUNT` 的均值（无窗口时取历史均值，仍无则 0）

### 3.2 动态本局中奖率

- 对 `HISTORY` 逐局（t=0 最新）：`w_t = 0.5^(t / PHASE_DECAY_HALF_LIFE)`，`PHASE_DECAY_HALF_LIFE = 20`
- `α = κ_dyn·p0 + Σ w_t·hit_t`，`β = κ_dyn·(1−p0) + Σ w_t·(1−hit_t)`，`κ_dyn = PHASE_PRIOR_STRENGTH`（10）
- 边界保护：`α/β` 下限 `1e-6`（p0=0 或 1 不退化）
- `winRateNow = α/(α+β)`；`winRateEffectiveN = Σw_t`；`winRateInitial = p0`

### 3.3 条件化基准

- `PHASE_REFERENCE_LIT = 3`（LIT_COUNT 均值，配置中奖率对应的参考亮灯数）
- configured：`p_i = clip(p0 × litCount_i / PHASE_REFERENCE_LIT, 0, 1)`；uniform：`p_i = clip(litCount_i / HOLE_COUNT, 0, 1)`
- `baseline = mean(p_i)`；`baselineSource` 同 p0 来源

### 3.4 三信号

1. **hit**：`a = max(κ·baseline + hits, 1e-6)`，`b = max(κ·(1−baseline) + n−hits, 1e-6)`；`upper = baseline + PHASE_DELTA`，`lower = baseline − PHASE_DELTA`；`P_high = upper >= 1 ? 0 : 1 − betaCdf(upper, a, b)`，`P_low = lower <= 0 ? 0 : betaCdf(lower, a, b)`；`s_hit = P_high − P_low`。
2. **gap**：在 `HISTORY`（或窗口 + 更早历史）中从最新往前数连续 `hit=false` 的局数 `gap`；`p_tail = (1−baseline)^gap`（baseline=1 时 p_tail=0）；`s_gap = −clamp(log(max(p_tail, 1e-12))/log(0.05), 0, 1)`。`avgGap`：窗口内两次命中之间局数的均值（含命中局，无命中时 null）。
3. **return**：`R = Σreward/ΣtotalBet`（totalBet=0 时 0）；`R_exp = Σ(p_i·multiplier_i·totalBet_i)/ΣtotalBet_i`（multiplier 缺失按 2 计，`reward` 缺失按 0）；`s_return = clamp((R−R_exp)/max(R_exp,1e-6), −1, 1)`。

### 3.5 融合与判定

- `score = PHASE_W_HIT·s_hit + PHASE_W_GAP·s_gap + PHASE_W_RETURN·s_return`（0.5 / 0.2 / 0.3）
- `sigmoid(x) = 1/(1+e^(−x))`；`payoutProb = sigmoid(PHASE_LOGIT_K·score)`，`swallowProb = sigmoid(−PHASE_LOGIT_K·score)`（k=4）
- `score > PHASE_SCORE_THRESHOLD(0.3)` → payout；`score < −0.3` → swallow；否则 oscillation
- `confidence = payout ? payoutProb : swallow ? swallowProb : max(payoutProb, swallowProb)`（样本不足为 0）
- 样本不足（n < PHASE_MIN_SAMPLE=10）：phase=insufficient，confidence=0，仍返回 winRateNow 等字段。

### 3.6 力度分组统计

- 窗口内按 `power` 分组：`n`、`hits`、`hitRate = hits/n`、`returnRate = Σreward/ΣtotalBet`；无 power 的局不计入分组。仅作诊断展示，不进入 score。

## 4. 数据流

```
Round 历史（最近 200 局）
  ├─ repo.listRecentRoundsForPhase(tx, machineId, 200)  select 增加 power/multiplier
  ├─ play/page.tsx        → estimatePhase(rounds, machine.winProbability) → EntryWizard props
  ├─ machine/[id]/page.tsx → estimatePhase(...) → PhaseBadge
  └─ api/machines/[id]/phase → estimatePhase(...) → JSON
```

- `lib/rules.ts` 新增常量：`PHASE_HISTORY_WINDOW=200`、`PHASE_DECAY_HALF_LIFE=20`、`PHASE_W_HIT=0.5`、`PHASE_W_GAP=0.2`、`PHASE_W_RETURN=0.3`、`PHASE_LOGIT_K=4`、`PHASE_SCORE_THRESHOLD=0.3`。
- `lib/labels.ts` 新增 `formatExpectedHits`（已有，来自上轮文案修正）；阶段标签在 `phase.ts` 的 `PHASE_LABEL` 更新为「吐分期/吃分期/平衡期/样本不足」。

## 5. UI 设计（布局方案 A）

### 5.1 状态条（`PhaseBadge` 升级）

```
┌──────────────────────────────────────────┐
│ [吐分期 · 置信 82%]   本局中奖率 37.2%     │  ← 主行：阶段 + 置信度 + 动态中奖率
│ 最近20局命中率 45% · 连败 2 · 回报 1.10x   │  ← 副行（insufficient 时显示样本进度）
│ [展开分项信号与力度统计 ▾]                  │  ← 折叠区：s_hit/s_gap/s_return + 力度分组
│ 基于最近 20 局统计估计，不代表机台内部状态或未来结果 │
└──────────────────────────────────────────┘
```

- 颜色：吐分期 `success`、吃分期 `error`、平衡期 `muted`、样本不足 `muted` 虚线。
- 新增 props 均可从 `PhaseEstimate` 读取；`collapsible` 默认折叠（`<details>` 原生元素，零状态）。

### 5.2 录入页 step1（`EntryWizard`）

顺序：状态条（顶部保留）→ 推荐卡 → 加注区 → 发力按钮。

- 推荐卡：保留标题行（推荐档位/建议总珠数/命中/中奖/三档概率条）；12 通道热力条包进 `<details>` 默认折叠（摘要行显示「12 通道落点概率（档位） ▸」）。
- 加注区：`ExtraBetStepper` 增加「用建议」按钮（`suggestTotalBet(hitProb, multiplier)` → `onChange(total - BASE_BET)`）；数字键盘可折叠（默认显示当前总珠数 + 按钮，点「修改」展开键盘）。
- 发力按钮：`PowerPicker` 保持在 step1 最底部，三档大按钮常驻。

### 5.3 详情页（`machine/[id]`）

- 使用同一 `PhaseBadge`；阶段摘要 + 本局中奖率；机台配置每局中奖率保留。

## 6. 兼容性与回滚

- `PhaseEstimate` 仅新增字段，旧字段（phase/confidence/baseline/hitRate/returnRate/payoutProb/swallowProb）保留语义；内部枚举值不变。
- 数据库无迁移；repo select 增加字段对既有调用向后兼容。
- 回滚：还原 `lib/predict/phase.ts`、`lib/rules.ts`、UI 组件与 repo select 即可，无数据影响。
- 旧测试更新：`tests/phase.test.ts` 中阈值/置信度断言按新融合口径调整，保留四种阶段与边界覆盖；新增动态中奖率、间隔、回报、条件化倍率用例。
