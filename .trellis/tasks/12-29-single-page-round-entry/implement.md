# 单页对局录入体验重构 — 实施与验证计划

## 实施顺序

1. **收敛单页数据与状态边界**
   - 移除 EntryStep/step 状态和仅用于步骤导航的更新逻辑。
   - 保留 multiplier、litHoles、extraBet、power、landHole、recommendation 的领域状态、清理语义与 reset 沿用倍率规则。
   - 保证推荐数据绑定当前 machineId + multiplier + litHoles；上下文改变时清空展示并防止旧异步响应回写。

2. **重组 EntryWizard 页面**
   - 按 design.md 的顺序常驻局况、倍率/亮灯、推荐/加注/发力、通道图、即时结果。
   - 删除三步进度条、下一步/上一步和选择发力自动前进。
   - 合并概率分布与实际落点选择，确保缺少本机概率时仍能点击记录落点；低样本全局中力先验不显示为本机概率。
   - 加入清晰的缺项状态、提交中防重和移动端固定提交栏；复用现有 submit/outbox/payload/reset 流程。

3. **调整 E2E**
   - 重写 `tests/e2e/entry-flow.spec.ts` 中对步骤导航的断言，验证页面区域同屏可见、无需步骤按钮完成录入、概率图选落点与修改落点、即时命中/未中、提交后连续录入。
   - 保留/改写倍率亮灯上限、未选满合法、达到上限禁用、取消恢复、离线恢复同步且不重复等覆盖。
   - 为推荐上下文切换加入可观测断言，确保亮灯/倍率变化期间不将旧推荐作为当前推荐。

4. **实机视口验收**
   - 在 390×844 视口检查整页层级、概率图可读性与通道触控、亮灯/落点多态、固定 CTA 安全区与底部内容可达性。
   - 检查 360px 与 430px 横向布局边界；图表不可缩成窄点击目标。

## 主要涉及位置

- `pinball/components/entry/EntryWizard.tsx`
- `pinball/components/entry/RecommendCard.tsx`
- `pinball/components/entry/HoleBoard.tsx` 或新增/合并后的交互通道图组件（只保留一个落点选择入口）
- `pinball/components/entry/PowerPicker.tsx`（如需保持选中而不触发导航）
- `pinball/lib/stores/entry-store.ts`
- `pinball/tests/e2e/entry-flow.spec.ts`

是否需要改 `recommend` API、`/api/rounds`、schema 或预测算法须先以现有契约为依据；当前计划不包含这些改动。

## 验证

在最后一次代码编辑之后执行：

1. `cd pinball && pnpm exec playwright test tests/e2e/entry-flow.spec.ts`：覆盖单页录入、连续录入、亮灯边界与离线同步。
2. `cd pinball && pnpm lint && pnpm typecheck`：覆盖结构/类型改动。
3. 按项目 UI 约束以实际 390×844 页面验收；用 360px 和 430px 检查布局边界，并观察 CTA 不遮挡。

若修改推荐请求映射或提交 payload，额外运行覆盖相关函数/调用链的既有测试；不运行全量测试套件，除非定向 E2E/静态门禁显示需要。

## 风险检查点

- 推荐响应竞态：测试先后快速改倍率/亮灯并验证当前推荐与当前选择一致。
- 不完整输入：倍率、亮灯、实际力度、落点任一缺失时 CTA 不可提交；推荐缺失不能被误当成必填。
- 12 通道可达性：每个通道可用鼠标/触摸键盘语义选中，亮灯和落点同时可辨。
- 提交连续性：在线提交、离线入队、恢复同步、reset 后沿用倍率、幂等 ID 行为保持原契约。
- 固定底栏：底部留白覆盖 safe-area，长页面末尾输入可滚动到按钮上方。

## 阶段边界

本文件仅规划。进入 Phase 2 前必须通过最终规划摘要评审；用户后续明确批准最新规划后才可 `task.py start` 并实现。