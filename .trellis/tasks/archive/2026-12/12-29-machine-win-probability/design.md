# 设计：机台可选整机单局中奖率

## 范围与边界

新增可选的机台资料字段，表达用户对机台“整机单局中奖率”的配置值，单位为百分数（0–100）。详情页仅标记并显示为配置概率。推荐算法继续按历史落点统计工作，不将该声明概率当作观测数据或先验。

## 数据流与契约

`MachineForm` 空值或百分数 → `POST /api/machines` JSON → `MachineSchema` 数值范围校验 → `repo.createMachine` → Prisma `Machine.winProbability` → 机台详情页展示。

- 字段：`winProbability Float?`，值域 0–100，空值表示未配置。
- 新建表单使用可空数字输入，限制 0–100；空字符串映射为 `null`。
- Zod 创建 schema 对字段设为 optional + nullable，并限制 0–100；其 partial 版本供现有 PATCH API 校验。
- 数据库通过新增 nullable Float 列迁移；不设置默认值，已有行保持 null。
- 仓储创建和更新允许该字段透传。
- 详情页仅在有值时显示“机台配置中奖率 X%”，避免把空值解释为 0%。

## 受影响文件

- `pinball/prisma/schema.prisma`：声明持久化字段。
- `pinball/prisma/migrations/<new>/migration.sql`：添加 nullable 列。
- `pinball/lib/schemas.ts`：校验输入范围。
- `pinball/lib/db/repo.ts`：扩展 create / update 的字段契约。
- `pinball/components/machine/MachineForm.tsx`：可选输入和提交。
- `pinball/app/(app)/machine/[id]/page.tsx`：详情展示。
- `docs/spec/PRD-弹珠机预测系统.md`：补充机台概率配置需求与数据字段。
- `docs/spec/TECH-PLAN-弹珠机预测系统.md`：补充模型字段和机台创建链路。
- `pinball/tests/`：若现有测试结构可直接覆盖，将补充最小的值域和持久化验证。

## 兼容性与风险

- 老记录和不带该字段的旧 API 请求继续有效；DB 列 nullable 且没有默认值。
- `MachineSchema.partial()` 用于 PATCH，加入字段后 PATCH 自动接受同一校验；没有编辑 UI 属于现有范围之外。
- 该字段与 `Round.predictedHitProb` 语义不同：前者是用户配置的整机概率（百分数），后者是模型预测概率（0–1）。标签需要明确区分。
- 不影响 RLS：字段附着于已有 Machine 业务表，访问继续经过 `withTenant`。

## 验收策略

通过项目 lint/typecheck；针对新增数值做范围校验与数据库读回验证。详情展示在实际页面上核验。