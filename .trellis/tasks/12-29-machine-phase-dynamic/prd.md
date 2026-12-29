# 动态中奖率与吃分/平衡/吐分阶段预测及发力与加注页布局优化

## Goal

1. 初始创建的「每局中奖率（%）」作为先验，随实际中奖结果实时更新为「本局中奖率」。
2. 结合中奖间隔、每局力度/倍率/中奖珠数，综合判定当前处于吃分期 / 平衡期 / 吐分期（统计估计，非机台内部状态）。
3. 阶段与本局中奖率在「发力与加注」环节展示，并按确认的布局方案 A 优化该页结构。

## Background

- 现有 `lib/predict/phase.ts` 仅用最近 20 局命中率对比静态配置 `winProbability` 的 Beta-Binomial 后验，无动态中奖率，未使用中奖间隔、回报率、倍率/力度条件化。
- `PhaseBadge` 仅显示阶段、置信度、最近命中率与基准；录入页 step1 顺序为 RecommendCard → ExtraBetStepper → PowerPicker，12 通道热力条与数字键盘占高度，移动端 390×844 下发力按钮易滚出视口。
- 合规红线：阶段与概率均为统计估计，不得声称预测机台内部状态或未来结果；不新增资金/下注语义。

## Requirements

### F1 动态「本局中奖率」

- 初始配置 `winProbability / 100` 为先验 p0；未配置时用均匀盘面理论命中率（亮灯数/12 的窗口均值）。
- 取该机台最近 200 局（时间倒序），指数衰减权重 `w_t = 0.5^(t/20)`（半衰期 20 局），κ=10：
  `α = κ·p0 + Σ w_t·hit_t`，`β = κ·(1−p0) + Σ w_t·(1−hit_t)`，`p_now = α/(α+β)`。
- 输出 `winRateNow`、`winRateInitial`、`winRateDelta`、`winRateEffectiveN`。
- 不新增持久化字段/表；每次读取时由历史实时计算，编辑/删除局后自动修正；录入一局后刷新即更新。

### F2 阶段判定（吃分期 / 平衡期 / 吐分期）

- **条件化基准**：按每局亮灯数条件化期望命中概率 `p_i`：
  - 配置 p0 时：`p_i = clip(p0 × litCount_i / 3, 0, 1)`（3 为 LIT_COUNT 均值参考亮灯数）
  - 未配置时：`p_i = litCount_i / 12`
  - 窗口基准 `baseline = mean(p_i)`。
- **三个信号（归一到 [-1,1]）**：
  - 命中率 `s_hit`：Beta-Binomial 后验（κ=10，δ=0.1）：`P(p > baseline+δ) − P(p < baseline−δ)`。
  - 中奖间隔 `s_gap`：当前连败局数 `gap`，`p_tail = (1−baseline)^gap`，`s_gap = −clamp(log(p_tail)/log(0.05), 0, 1)`。
  - 回报/中奖珠数 `s_return`：`R = Σreward/ΣtotalBet`，理论 `R_exp = Σ(p_i·multiplier_i·totalBet_i)/ΣtotalBet_i`，`s_return = clamp((R−R_exp)/R_exp, −1, 1)`。
- **融合**：`score = 0.5·s_hit + 0.2·s_gap + 0.3·s_return`；`payoutProb = sigmoid(4·score)`、`swallowProb = sigmoid(−4·score)`；`score > τ(0.3)` → 吐分期，`score < −τ` → 吃分期，否则平衡期；置信度取对应概率。
- 窗口最近 20 局，样本 <10 → 样本不足（本局中奖率仍展示）。
- 按力度（大/中/小）分组统计命中率与回报，作为诊断数据随结果返回；不强行加权，避免把用户选力度的行为误判为机器状态。
- 内部枚举保留 `payout | swallow | oscillation | insufficient`，UI 标签为「吐分期 / 吃分期 / 平衡期 / 样本不足」。

### F3 UI 与「发力与加注」布局（方案 A）

- **状态条**（原 PhaseBadge 升级，录入页顶部与详情页共用）：阶段徽章 + 置信度 + 本局中奖率；第二行最近命中率 / 基准 / 连败 / 回报率；可展开查看分项信号与按力度统计；保留「基于最近 N 局统计估计，不代表机台内部状态或未来结果」。
- **step1 结构**：状态条 → 推荐卡（档位/建议总珠数/命中/中奖保持置顶，12 通道热力条默认折叠可展开）→ 加注区（当前总珠数 + 「用建议」一键应用建议总珠数 + 数字键盘可折叠）→ 发力三档按钮常驻底部（推荐角标保留）。
- 机台详情页展示阶段、置信度、本局中奖率及摘要。
- 保留 `DisclaimerBanner` 与统计估计提示；不新增资金语义。

## Acceptance Criteria

- [ ] 动态中奖率：命中后 `winRateNow` 上升、未命中后下降；无历史时等于初始基准；未配置时用均匀理论值；衰减权重正确；单测覆盖。
- [ ] 阶段：吃分/平衡/吐分/样本不足均覆盖；长连败 + 低回报 → 吃分；高命中 + 高回报 → 吐分；高倍（少亮灯）不误判吃分；0%/100% 边界不退化。
- [ ] `listRecentRoundsForPhase` 扩展 `power/multiplier` 等字段与 200 局窗口，保持租户隔离；三个调用点（录入页、详情页、phase API）适配。
- [ ] 发力与加注页显示阶段、置信度、本局中奖率；热力条可折叠；「用建议」填入建议总珠数；发力按钮在移动端可见；390×844 验证通过。
- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test`、E2E（entry-flow、account-and-perf）通过；PRD/TECH-PLAN 同步。

## Out of Scope

- 不引入 HMM/机器学习模型，不持久化阶段状态。
- 不修改 L1–L4 推荐与落点概率算法。
- 不提供任何「预测下一局必中」承诺或资金/下注语义。
