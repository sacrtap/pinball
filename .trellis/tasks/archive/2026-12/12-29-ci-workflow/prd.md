# GitHub Actions CI 配置

## Goal

为 pinball 仓库增加 GitHub Actions CI，在 push 到 main 与 PR 到 main 时自动执行 lint、typecheck、Vitest（真实 PostgreSQL）和 next build。

## Requirements

- 新增 `.github/workflows/ci.yml`，触发条件为 `push`（main）与 `pull_request`（main）。
- 使用 `postgres:16-alpine` 服务容器提供 `pinball_test` 库，并配置健康检查。
- 初始化顺序：执行 `prisma/sql/01-app-role.sql` 建角色/扩展 → 以 `pinball_app` 执行 `prisma migrate deploy` → 再次执行角色脚本授予新建表权限。
- 运行 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build`。
- 环境变量使用测试专用值（DATABASE_URL 指向 pinball_test、测试 AUTH_SECRET、EMAIL_MODE=console、ENABLE_TEST_ROUTES=true）。
- 角色脚本需支持空库执行（`GlobalPrior` 不存在时不报错），并授予 `pinball_app` 在 public schema 的 CREATE 权限。

## Acceptance Criteria

- [ ] workflow YAML 合法且结构完整。
- [ ] 角色脚本在空库可完整执行且幂等，迁移后重跑能完成表授权。
- [ ] 本地验证 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过。
- [ ] 推送到 PR 后 GitHub Actions 实际运行通过。

## Out of Scope

- 不加入 Playwright E2E（用户选择仅 lint + typecheck + vitest + build）。
- 不引入 Redis 服务容器（测试不依赖 REDIS_URL）。
