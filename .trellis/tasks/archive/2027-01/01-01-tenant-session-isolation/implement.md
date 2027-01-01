# 实施计划：修复跨租户越权

1. 建分支 `fix/tenant-session-isolation`（从 main），登记任务分支。
2. `lib/auth/tenant-resolve.ts`：新增 `isTenantMember`，调整 `getTenantIdForUser`。
3. `lib/auth/config.ts`：加固 `jwt` 回调（update 校验、登录重置、普通请求校验）。
4. `app/api/tenants/[id]/members/route.ts`：UUID 校验 + GET membership 校验。
5. `tests/tenant-isolation.test.ts`：membership 解析与校验测试。
6. 验证：ESLint、`tsc --noEmit`、定向 Vitest；启动 dev 重跑越权复现脚本并验证正常切换租户。
