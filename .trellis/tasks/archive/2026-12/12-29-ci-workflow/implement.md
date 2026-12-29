# 实施计划：GitHub Actions CI

1. 修改 `pinball/prisma/sql/01-app-role.sql`：增加 `GRANT CREATE ON SCHEMA public TO pinball_app`；`GlobalPrior` 授权改为存在性检查。
2. 新增 `.github/workflows/ci.yml`（见 design.md）。
3. 本地验证：
   - 用临时空库执行角色脚本（验证空库安全、幂等）后删除临时库。
   - 校验 workflow YAML 可解析。
   - 运行 `eslint`、`tsc --noEmit`、`vitest`、`next build`。
4. 提交并推送到当前分支，观察 GitHub Actions 实际运行结果。

## 回滚点

删除 workflow 文件并还原角色脚本即可。
