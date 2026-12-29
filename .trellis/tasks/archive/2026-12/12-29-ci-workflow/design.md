# 设计：GitHub Actions CI

## 触发与运行环境

- `.github/workflows/ci.yml`：`on.push.branches=[main]` + `on.pull_request.branches=[main]`。
- 单 job `checks`，`ubuntu-latest`，`postgres:16-alpine` service，端口 5432，`POSTGRES_DB=pinball_test`。
- Node 24 + `pnpm/action-setup@v4`（version 10）+ `actions/setup-node@v4` pnpm 缓存（`pinball/pnpm-lock.yaml`）。

## 数据库初始化

1. `psql -U postgres -d pinball_test -f prisma/sql/01-app-role.sql`：建扩展、`pinball_app`/`pinball_agg` 角色、库/schema 授权。脚本需空库安全：`GlobalPrior` 授权用 `to_regclass` 判断存在后再执行。
2. `pnpm exec prisma migrate deploy`（DATABASE_URL 用 `pinball_app`）：建表与 RLS（含 FORCE）。
3. 再次执行 `01-app-role.sql`：授予新建表权限（pinball_agg 的 SELECT / GlobalPrior INSERT+UPDATE）。
4. `pinball_app` 需 `GRANT CREATE ON SCHEMA public`（PG15+ 默认撤销），已加入脚本。

## 检查步骤

`pnpm install --frozen-lockfile` → `pnpm lint` → `pnpm typecheck` → `pnpm test` → `pnpm build`。

环境变量（测试专用）：`DATABASE_URL`/`DIRECT_DATABASE_URL` 指向 `127.0.0.1:5432/pinball_test`，`AUTH_SECRET` 测试值，`NEXTAUTH_URL`/`AUTH_URL=http://localhost:8477`，`EMAIL_MODE=console`，`ENABLE_TEST_ROUTES=true`。

## 受影响文件

- `.github/workflows/ci.yml`（新增）
- `pinball/prisma/sql/01-app-role.sql`（空库安全 + CREATE 授权）
- `README.md`（如需补充 CI 说明）

## 风险与回滚

- 纯新增 workflow；本地开发无影响。若 CI 环境缺少依赖（如 Redis），按失败日志补充。
- 回滚：删除 `.github/workflows/ci.yml` 即可。
