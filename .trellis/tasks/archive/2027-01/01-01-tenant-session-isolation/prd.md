# 修复跨租户越权与会话租户校验

## Goal

封堵跨租户数据读取/导出的越权路径，确保登录会话的 `tenantId` 始终来自当前用户真实所属租户。

## Background（已复现）

1. `lib/auth/config.ts` 的 `jwt` 回调在 `trigger === 'update'` 时直接信任客户端 `session.update({ tenantId })`，未校验成员关系。任意登录用户 POST `/api/auth/session` 传其他租户 ID 后，首页机台、`/api/machines`、`/api/export`、`/stats` 均可读取/导出对方租户数据。
2. 登录时若 `getTenantIdForUser` 返回 null，旧 JWT 的 `tenantId` 不会被清除，存在跨账号残留风险。
3. `GET /api/tenants/[id]/members` 未校验调用者是否属于该租户，任意登录用户可读取任意租户成员邮箱/角色。

## Requirements

- `jwt` 回调：
  - `trigger === 'update'` 仅在 `tenantId` 为当前用户合法 membership 时才更新，否则忽略。
  - 登录（`user?.id`）时显式覆盖/清除旧 `tenantId`。
  - 普通请求校验现有 `tenantId` 仍属于该用户，失效则回退默认租户或清除。
- `getTenantIdForUser` 默认返回用户最早加入的租户，不再限制 `role: 'owner'`；新增 `isTenantMember(userId, tenantId)`（非法 UUID 直接 false）。
- `GET /api/tenants/[id]/members` 要求调用者属于该租户，否则 403；非法租户 ID 返回 400。
- 正常租户切换（属于自己）与新建团队切换保持可用。

## Acceptance Criteria

- [ ] 复现脚本验证：新账号 B 无法通过 `session.update` 注入 A 的 tenantId，机台/导出/统计仍只有自己数据；`GET /api/tenants/<A>/members` 返回 403。
- [ ] B 正常创建团队并切换成功，数据隔离正确。
- [ ] 新增 Vitest 覆盖 `isTenantMember`、`getTenantIdForUser` 与非法 UUID。
- [ ] ESLint、`tsc --noEmit`、定向 Vitest 通过。

## Out of Scope

- 不修改 RLS policy 与数据库角色。
- 不实现邀请接受流程（`/invite/accept` 页面当前缺失，另行处理）。
