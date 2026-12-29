# 实施计划：机台可选整机单局中奖率

1. 在 PRD / design / implement 审核通过后，从 `main` 创建 `feat/machine-win-probability` 分支，并登记 Trellis branch 元数据。
2. 为 `Machine` 增加 nullable Float 字段，并创建 Prisma SQL migration；旧机台值为 null。
3. 扩展 MachineSchema 的创建与 PATCH 校验及 repo 创建/更新类型。
4. 在新建机台表单加入可选的百分比输入，空值提交 null。
5. 在机台详情页显示非空配置，使用明确的“机台配置中奖率”标签。
6. 更新产品 PRD 和技术方案中的机台配置 / 字段定义。
7. 更新或补充受影响的最小验证，覆盖省略、0、100、越界、保存后读回。
8. 运行 `pnpm lint`、`pnpm typecheck` 和覆盖改动行为的定向检查；实际核验详情页显示。

## 回滚点

本功能仅添加 nullable 列；回滚应用代码后旧版本忽略该列。无需数据回填。