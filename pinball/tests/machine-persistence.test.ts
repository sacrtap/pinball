import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/prisma';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { cleanDatabase } from './helpers/db';

describe('机台中奖率持久化', () => {
  let tenantId: string;

  beforeAll(async () => {
    await cleanDatabase();
    const tenant = await prisma.tenant.create({ data: { name: '机台配置测试租户' } });
    tenantId = tenant.id;
  });

  it('持久化配置值并将未配置机台保留为空', async () => {
    const configured = await withTenant(tenantId, (tx) =>
      repo.createMachine(tx, { tenantId, code: 'M-1', winProbability: 37.5 }),
    );
    const unconfigured = await withTenant(tenantId, (tx) =>
      repo.createMachine(tx, { tenantId, code: 'M-2' }),
    );

    expect(configured.winProbability).toBe(37.5);
    expect(unconfigured.winProbability).toBeNull();
  });
});
