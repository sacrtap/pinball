import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/prisma';
import { getTenantIdForUser, isTenantMember } from '@/lib/auth/tenant-resolve';
import { cleanDatabase } from './helpers/db';

describe('会话租户归属校验', () => {
  let userId: string;
  let firstTenantId: string;
  let secondTenantId: string;
  let otherTenantId: string;

  beforeAll(async () => {
    await cleanDatabase();
    const user = await prisma.user.create({ data: { email: 'tenant-check@pinball.local' } });
    userId = user.id;
    const first = await prisma.tenant.create({ data: { name: '最早加入租户' } });
    firstTenantId = first.id;
    const second = await prisma.tenant.create({ data: { name: '后加入租户' } });
    secondTenantId = second.id;
    const other = await prisma.tenant.create({ data: { name: '无关租户' } });
    otherTenantId = other.id;
    // 仅 member 身份（无 owner），验证默认租户回退
    await prisma.membership.create({
      data: { tenantId: firstTenantId, userId, role: 'member' },
    });
    await prisma.membership.create({
      data: { tenantId: secondTenantId, userId, role: 'member' },
    });
  });

  it('仅成员身份用户仍能解析默认租户（最早加入）', async () => {
    expect(await getTenantIdForUser(userId)).toBe(firstTenantId);
  });

  it('isTenantMember 仅对所属租户返回 true', async () => {
    expect(await isTenantMember(userId, firstTenantId)).toBe(true);
    expect(await isTenantMember(userId, secondTenantId)).toBe(true);
    expect(await isTenantMember(userId, otherTenantId)).toBe(false);
  });

  it('非法租户 ID 视为非成员且不抛错', async () => {
    expect(await isTenantMember(userId, 'not-a-uuid')).toBe(false);
    expect(await isTenantMember(userId, '')).toBe(false);
  });
});
