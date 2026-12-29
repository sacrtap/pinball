# 实施计划：动态中奖率与阶段预测及发力页布局

## 前置

- 当前分支 `fix/win-rate-definition-copy` 已有上一轮确认的「每局中奖率」定义文案修正（未提交）；先提交该文案提交，再切任务分支 `feat/machine-phase-dynamic` 并登记任务分支。

## 步骤

1. **算法层**
   - `lib/rules.ts`：新增 `PHASE_HISTORY_WINDOW`、`PHASE_DECAY_HALF_LIFE`、`PHASE_W_HIT/GAP/RETURN`、`PHASE_LOGIT_K`、`PHASE_SCORE_THRESHOLD`。
   - `lib/predict/phase.ts`：扩展 `PhaseRound`（power/multiplier）；实现动态中奖率、条件化基准、三信号融合、力度分组统计；`PHASE_LABEL` 改为吐分期/吃分期/平衡期/样本不足。
   - `tests/phase.test.ts`：更新旧用例并新增吃分/吐分/平衡、长连败、低回报、高倍少灯不误判、动态中奖率升降、未配置、边界。
2. **数据层**
   - `lib/db/repo.ts`：`listRecentRoundsForPhase` select 增加 `power/multiplier`（窗口由调用方传 200）。
   - 调用点：`app/(app)/session/[id]/play/page.tsx`、`app/(app)/machine/[id]/page.tsx`、`app/api/machines/[id]/phase/route.ts` 改传 `PHASE_HISTORY_WINDOW`。
   - `tests/machine-phase.test.ts` 适配。
3. **UI 层**
   - `components/machine/PhaseBadge.tsx`：升级状态条（阶段+置信度+本局中奖率+副行摘要+`<details>` 分项/力度统计）。
   - `components/entry/RecommendCard.tsx`：12 通道热力条改为 `<details>` 默认折叠。
   - `components/entry/ExtraBetStepper.tsx`：增加「用建议」快捷应用（传入建议总珠数）与键盘折叠（默认收起，点开修改）。
   - `components/entry/EntryWizard.tsx`：step1 布局调整（状态条/推荐卡/加注/发力按钮顺序与间距）。
   - `app/(app)/machine/[id]/page.tsx`：详情页展示本局中奖率/摘要。
4. **验证**
   - `pnpm lint`、`pnpm typecheck`、`pnpm test`（全量 Vitest）。
   - E2E：`pnpm playwright test`（entry-flow、account-and-perf），更新涉及阶段/文案的断言。
   - 移动端 390×844 视觉检查：step1 关键信息与发力按钮可见、折叠交互正常。
5. **文档**
   - `docs/spec/PRD-弹珠机预测系统.md` F3.6 更新为动态中奖率 + 三信号融合 + 吃分/平衡/吐分；TECH-PLAN 同步阶段说明。

## 回滚点

- 算法与 UI 分两次提交：若算法回归可单独回滚 `lib/predict/phase.ts` + `lib/rules.ts`；UI 改动独立可回滚。无数据库迁移。

## 验收命令

```bash
cd pinball
pnpm lint && pnpm typecheck && pnpm test
pnpm playwright test tests/e2e/entry-flow.spec.ts tests/e2e/account-and-perf.spec.ts
```
