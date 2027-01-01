# 复盘统计范围筛选

## Goal

复盘统计页支持按「全部 / 某机台 / 某机台下的指定对局记录（Session）」选择统计范围，选择后重新计算 KPI 与全部图表。

## Background

- `/stats` 目前直接查询租户全部 `Round`，无任何筛选；`StatsCharts` 消费服务端算好的 `StatsData`。
- 项目术语中「对局记录」指机台详情页列出的 `Session`（一次游戏场次，包含多局 `Round`）。
- 统计计算均为纯函数，只需对输入 `RoundLike[]` 做过滤即可，无需改算法或图表组件。

## Requirements

- 筛选层级：全部（默认）→ 机台 → 该机台下的指定对局记录（Session）。
- 选择结果通过 URL 查询参数表达（`machineId`、`sessionId`），刷新/分享/返回后保持；服务端重新查询并计算全部 KPI 与图表。
- 机台选择器列出当前租户全部机台；对局记录选择器仅在选定机台后出现，列出该机台的 Session（时间 + 局数）。
- 参数校验：非本租户或无效的 `machineId` 回退到「全部」；不属于所选机台的 `sessionId` 回退到「该机台全部对局」。任何情况下不得读取其他租户数据。
- 空数据范围沿用现有空态提示；保留现有免责文案。

## Acceptance Criteria

- [ ] `/stats` 顶部提供机台与对局记录选择控件，切换后 URL 与统计结果同步变化。
- [ ] 选择某机台仅统计该机台对局；选择某对局记录仅统计该 Session 对局。
- [ ] 数据层过滤支持全部 / 机台 / Session 三种范围，并保持租户隔离（跨租户 ID 查不到数据）。
- [ ] `pnpm lint`、`pnpm typecheck`、定向 Vitest 通过；390px 页面验证筛选交互与刷新保持。

## Out of Scope

- 不修改 `lib/predict/evaluate.ts` 算法与图表组件。
- 不新增持久化字段/表、不新增 API 路由。
