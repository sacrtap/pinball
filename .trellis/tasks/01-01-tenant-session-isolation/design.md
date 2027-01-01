# 技术设计：会话租户授权校验

## 根因

RLS 只按 `app.current_tenant` 过滤，而 `app.current_tenant` 来自 JWT 的 `tenantId`。JWT 的 `tenantId` 可通过 NextAuth session update 由客户端写入，服务端未校验 membership；因此 RLS 信任了伪造的租户上下文。

## 修复点

### `lib/auth/tenant-resolve.ts`

- `isTenantMember(userId, tenantId)`：UUID 格式校验 + `membership.findUnique({ tenantId_userId })`。
- `getTenantIdForUser(userId)`：去掉 `role: 'owner'` 限制，按 `tenant.createdAt asc` 取最早租户（个人空间注册时最早创建，语义不变；仅成员身份用户也能解析到租户）。

### `lib/auth/config.ts`（jwt 回调）

```ts
if (trigger === 'update') {
  // 仅接受当前用户合法 membership 的租户
  if (typeof next === 'string' && (await isTenantMember(userId, next))) raw.tenantId = next;
  return token;
}
if (user?.id) {
  // 登录显式重置，避免沿用旧 token
  const tenantId = await getTenantIdForUser(userId);
  if (tenantId) raw.tenantId = tenantId; else delete raw.tenantId;
  return token;
}
// 普通请求：校验当前 tenantId 仍属于该用户，失效则回退默认租户
```

每次 `auth()` 多一次 membership 唯一键查询，成本可接受，同时覆盖“成员被移除后旧 token 仍有效”的情况。

### `app/api/tenants/[id]/members/route.ts`

- 路径参数 `tenantId` 先做 UUID 校验（非法 400）。
- GET：查询调用者在该租户的 membership，不存在返回 403，再返回成员列表。
- PATCH/DELETE 复用同一 UUID 校验。

## 测试

- `tests/tenant-isolation.test.ts`：`isTenantMember` 正反例与非法 UUID；`getTenantIdForUser` 对仅 member 身份用户的回退。
- 浏览器复现脚本：越权 session update / members 读取被阻断；正常团队创建与切换仍可用。
