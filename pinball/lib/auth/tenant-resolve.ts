import { prisma } from '@/lib/db/prisma';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 用户是否属于指定租户；非法租户 ID 直接视为否，避免 Prisma uuid 解析报错 */
export async function isTenantMember(userId: string, tenantId: string): Promise<boolean> {
  if (!UUID_RE.test(tenantId)) return false;
  const membership = await prisma.membership.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
    select: { userId: true },
  });
  return membership !== null;
}

/**
 * 用户 → 默认租户解析（最早加入的租户）。
 * signIn/jwt 回调调用，写入 token.tenantId；不限制 owner，仅成员身份用户也能解析。
 */
export async function getTenantIdForUser(userId: string): Promise<string | null> {
  const membership = await prisma.membership.findFirst({
    where: { userId },
    orderBy: { tenant: { createdAt: 'asc' } },
    select: { tenantId: true },
  });
  return membership?.tenantId ?? null;
}
