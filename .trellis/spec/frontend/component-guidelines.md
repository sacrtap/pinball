# Component Guidelines

> How components are built in this project.

---

## Overview

<!--
Document your project's component conventions here.

Questions to answer:
- What component patterns do you use?
- How are props defined?
- How do you handle composition?
- What accessibility standards apply?
-->

(To be filled by the team)

---

## Component Structure

<!-- Standard structure of a component file -->

(To be filled by the team)

---

## Props Conventions

<!-- How props should be defined and typed -->

(To be filled by the team)

---

## Styling Patterns

<!-- How styles are applied (CSS modules, styled-components, Tailwind, etc.) -->

(To be filled by the team)

---

## Accessibility

<!-- A11y requirements and patterns -->

(To be filled by the team)

---

## UI 基元契约（2026-10-28 起强制）

项目**不引入外部 UI 框架**（无 arco/shadcn/radix；Tailwind v4 + CSS 变量是唯一样式体系）。统一靠 `components/ui/` 基元层收敛，不靠口头约定。

### 基元清单与选型规则

| 需求 | 用什么 | 禁止 |
| --- | --- | --- |
| 按钮 | `TouchButton`（`variant` × `size` × `loading`） | 手写 `<button className="rounded-lg border …">` |
| 输入框 | `Input`（`invalid` 错误态） | 手写 `<input className="min-h-12 …">` |
| 卡片容器 | `Card` | 手写 `<div className="rounded-xl border …">` |
| 有自身布局的领域控件 | `styles.ts` 常量（`SELECTABLE_BASE`/`SELECTABLE_IDLE`/`SELECTABLE_ACTIVE`/`SELECTABLE_DISABLED`/`LINK_BUTTON`） | 复制 class 字面量 |

领域控件（倍率/发力选择、数字键盘、洞位板、`<a>` 链接按钮）**不并入 TouchButton**——它们自含选中态、布局、无障碍语义，并入会让基元膨胀成万能组件。正确做法是引用共享样式常量，保留各自布局。

### 异步交互必须防重

fetch 进行中一律 `loading`/`disabled` 或 `if (busy) return` 守卫。删除类操作失败时**保持确认态**允许重试，不静默吞错（`MachineList.doDelete` 曾无防重，双击「确认」连发两次 DELETE）。

### 扩展优先于新建

`TouchButton` 已有 6 个消费者时，正确动作是**给它加 `size`/`loading`**，而不是新建 `Button` 再迁移 6 处。动手前先 `grep` 消费者数量再决定扩展还是替换。

### 页面固定操作栏避让全局底部导航

应用内页面的 `BottomNav` 固定占用底部 `3.5rem`。页面级固定提交栏应将 `bottom` 设在导航上方，并计入 `safe-area-inset-bottom`；可滚动内容同时预留足够的底部 padding，使最后一项能滚到固定栏上方。不要只移动固定栏而不预留内容空间，否则末尾控件会被遮住。

验收时用移动端视口确认提交栏与导航矩形不重叠，且页面末尾控件可滚动到提交栏上方。

## Common Mistakes

<!-- Component-related mistakes your team has made -->

### 交互组件不得「静默拒绝」用户操作

**反例**（`HoleBoard` 曾有此缺陷，导致「有些通道无法选择」的线上反馈）：

```tsx
function onClick(hole: number) {
  if (has) { onChange(value.filter((h) => h !== hole)); return; }
  if (count !== undefined && value.length >= count) return; // ❌ 静默丢弃
  onChange([...value, hole]);
}
```

达到数量后按钮**仍渲染为可交互态**，用户点了却毫无反应。因为数量规则随参数变化（亮灯数由倍率决定：2×→5、4×→4、6×→3、8×→2、10×→1），故障表现为「有时无法选择」，极难复现和定位。

**契约**：先判定数量语义是**上限（max）**还是**必须量（exact）**，再决定满额时的行为；无论哪种，都不得让用户点了没反应。

1. **亮灯通道是上限，不是必须量**：2×→5、4×→4、6×→3、8×→2、10×→1 是该倍率下的**最大**可选数，`1..N` 个都合法，未选满也能点「确定」前进。不要把它实现成「必须凑满 N 个」。
2. **达到上限时必须显式禁用**：未选中的洞位设 `disabled` + 视觉降级（`cursor-not-allowed` + `opacity-40`），`aria-label` 追注原因（如 `（已选满，不可用）`），屏幕阅读器与测试选择器都能拿到。
3. **取消路径必须保留**：已选中的项始终可点，否则用户无法改选，被锁死在当前状态。
4. **附近要有文字解释**：在组件邻近的说明文字里写清规则（如「最多选 5 个…已选满，取消已选可更换」），不要只靠颜色或静默行为传达。
5. **数量规则从单一来源派生**：上限取 `litCountFor(multiplier)`，组件与 store 内不复制字面量。

若某个数量确实是**必须量**（恰好 N 个，不允许 N-1），那就不能「选满即禁用」——应改为选满后点未选项替换（FIFO），否则用户换灯必须多点一次取消。

**检测方法**：E2E 覆盖三条路径——未选满可前进、选满后未选项 `isDisabled()`、取消后恢复可选。仅测「能选满」测不出这类缺陷。

### 数值展示必须匹配业务语义：统计量与离散值不可混用标签

**反例**（`RecommendCard` 曾有此缺陷，用户反馈「返还怎么会有小数点」）：

```tsx
// ❌ 把概率加权期望（连续值）当「返还」展示
const expectedReturn = hitProb * totalBet * multiplier; // 0.65 × 5 × 2 = 6.5
<dd>{expectedReturn.toFixed(1)}</dd>  // 显示「返还 6.5」
```

弹珠机单局只有中奖/不中奖两种结果，奖励是离散值（`totalBet × multiplier` 或 0）。但「期望返还」是 `命中率 × 奖励` 的概率加权统计量，产生小数。用「返还」标签展示统计量，让用户误以为单局会返还 6.5 珠——实际要么中 10 珠要么 0 珠，不存在 6.5。

**契约**：UI 展示的每个数值，其**业务语义**和**数学性质**必须一致。

1. **离散业务量用整数**：中奖奖励、投入珠数、局数等计数型量，展示整数（`Math.round` 或天然整数运算）。
2. **统计量标注清楚**：命中率、期望值等概率型量，用百分比或保留小数，但**标签必须区分**（如「命中率」而非「命中」，「期望返还」而非「返还」）。
3. **不混用一词**：「返还」「命中」等词在同一个卡片内只能指代一种语义。统计量和业务量分列展示时，标签不可重叠。
4. **后端接口分层**：`RecommendResult` 含 `expectedReturn`（统计量）和 `litHitProb`（概率），但缺少 `reward`（离散奖励）。前端自行 `totalBet × multiplier` 计算离散值。新增展示需求时，优先确认接口是否已提供对应语义的字段，避免误用统计量替代。

```tsx
// ✓ 离散奖励用整数，统计量用百分比，标签区分
const reward = totalBet * multiplier;          // 整数
<dt>中奖</dt><dd>{reward}</dd>                 // 「中奖 10」
<dt>命中率</dt><dd>{(hitProb * 100).toFixed(1)}%</dd>  // 「命中率 65.0%」
```

**检测方法**：review 时对每个展示数值问「这个值的业务含义是什么？是计数还是概率？标签是否准确？」。若值为小数但业务语义是离散计数，必有问题。

### E2E 步骤断言必须锚定「控件」而非「标题文本」

**实例**（2026-10-28 修复，断裂源自 `afe0758`）：`EntryWizard` 的步骤指示原为
`{step + 1}/3 {STEP_TITLES[step]}`，后改为纯 `STEP_TITLES` 条（无序号前缀），
但 `entry-flow.spec.ts` 的 6 处断言仍写 `text=2/3 发力与加注` —— 全部失效。
该 E2E 从此处于**红色但无人发现**的状态，直到本轮跑全量 Playwright 才暴露。

**契约**：断言步骤/状态时，锚定**该步骤独有的控件**（如 step1 的数字键盘
`button[aria-label="清空"]`、step2 的落点板 `button[aria-label="落点 N 号洞"]`），
并同时断言**其他步骤的控件不存在**（`toHaveCount(0)`）。标题文案是展示层，
改版首当其冲；控件存在性是行为层，与步骤状态一一对应。

**配套规则**：改任何组件结构/文案后，跑一次**全量** E2E，不能只跑改动的那个
spec——同文件内的交叉断言就是靠全量运行才暴露的。

### Next15 流式过渡态：断言前必须等 DOM 收敛

**实例**（2026-10-28，连续两次踩中）：`/stats` 页 `loading.tsx` 与真实内容在 RSC
流式传输期间**短暂并存**——DOM 里同时有两个 `<main>`、两份同名文案（KPI 标签
「总局数」、空态文案「暂无数据，先录入几局吧。」都各自出现两次）。任何裸文本断言
（`getByText('总局数')`）都撞 Playwright strict mode violation：`resolved to 2 elements`。

**为什么换文案没用**：第一次失败后把断言从「总局数」换成「暂无数据…」，第二次照样
挂——两份组件树里**每个**文案都翻倍。这是结构问题，不是选词问题。

**契约**：有 `loading.tsx` 的页面，断言内容前先锚定 DOM 收敛：

```ts
await expect(page.locator('main')).toHaveCount(1);              // 唯一 main = 过渡态结束
await expect(page.locator('main[aria-busy="true"]')).toHaveCount(0);
await expect(page.getByText('暂无数据，先录入几局吧。')).toBeVisible();
```

**判据**：`expect(...).toBeVisible()` 报 `strict mode violation: resolved to 2 elements`
且两个元素文本相同 → 几乎必是流式过渡态双树，而非真的重复渲染。先等收敛，别换文案。

### 浮点重构必须对拍，且中间步骤要一致

**实例**（2026-10-28，`pnlTrend` O(n²)→O(n)）：旧实现
`slice(0, i+1).reduce((s, x) => s + x.reward - x.totalBet, 0)` 每步是
`(s + reward) - bet`；直觉写法 `acc += reward - bet` 每步变成
`acc + (reward - bet)` —— **IEEE754 下结果不同**（实测某点 `96.19` vs
`96.19000000000001`）。`tests/evaluate-pnl.test.ts` 的 1000 局对拍 + 0.1
累加敏感用例抓到了它。

**契约**：任何「等价重构」先写对拍测试（新实现 vs 旧实现字面复刻）再动手；
累加/累减混合表达式保持**逐步一致**，不要凭「数学上等价」重排运算顺序。
