import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/prisma';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { cleanDatabase } from './helpers/db';

async function addRounds(
  tenantId: string,
  machineId: string,
  sessionId: string,
  count: number,
  prefix: string,
) {
  for (let i = 1; i <= count; i += 1) {
    await withTenant(tenantId, (tx) =>
      repo.createRound(tx, {
        tenantId,
        sessionId,
        machineId,
        seq: i,
        multiplier: 2,
        litHoles: [1, 2, 3],
        baseBet: 5,
        extraBet: 0,
        totalBet: 5,
        power: 'mid',
        landHole: 1,
        hit: true,
        reward: 10,
        cardIssued: 0,
        clientRequestId: `${prefix}-${i}`,
      }),
    );
  }
}

describe('复盘统计范围筛选', () => {
  let tenantA: string;
  let tenantB: string;
  let machineA1: string;
  let machineA2: string;
  let sessionA1: string;
  let sessionA2: string;
  let machineB: string;
  let sessionB: string;

  beforeAll(async () => {
    await cleanDatabase();
    const [a, b] = await Promise.all([
      prisma.tenant.create({ data: { name: '统计租户A' } }),
      prisma.tenant.create({ data: { name: '统计租户B' } }),
    ]);
    tenantA = a.id;
    tenantB = b.id;

    const mA1 = await withTenant(tenantA, (tx) =>
      repo.createMachine(tx, { tenantId: tenantA, code: 'STATS-A1' }),
    );
    machineA1 = mA1.id;
    const mA2 = await withTenant(tenantA, (tx) =>
      repo.createMachine(tx, { tenantId: tenantA, code: 'STATS-A2' }),
    );
    machineA2 = mA2.id;
    const sA1 = await withTenant(tenantA, (tx) =>
      repo.createSession(tx, { tenantId: tenantA, machineId: machineA1 }),
    );
    sessionA1 = sA1.id;
    const sA2 = await withTenant(tenantA, (tx) =>
      repo.createSession(tx, { tenantId: tenantA, machineId: machineA1 }),
    );
    sessionA2 = sA2.id;

    const mB = await withTenant(tenantB, (tx) =>
      repo.createMachine(tx, { tenantId: tenantB, code: 'STATS-B1' }),
    );
    machineB = mB.id;
    const sB = await withTenant(tenantB, (tx) =>
      repo.createSession(tx, { tenantId: tenantB, machineId: machineB }),
    );
    sessionB = sB.id;

    await addRounds(tenantA, machineA1, sessionA1, 3, 'a1s1');
    await addRounds(tenantA, machineA1, sessionA2, 2, 'a1s2');
    await addRounds(tenantA, machineA2, (await withTenant(tenantA, (tx) =>
      repo.createSession(tx, { tenantId: tenantA, machineId: machineA2 }),
    )).id, 2, 'a2s1');
    await addRounds(tenantB, machineB, sessionB, 2, 'bs1');
  });

  it('全部范围返回本租户全部机台对局', async () => {
    const rounds = await withTenant(tenantA, (tx) => repo.listRoundsForStats(tx));
    expect(rounds).toHaveLength(7);
    const bRounds = await withTenant(tenantB, (tx) => repo.listRoundsForStats(tx));
    expect(bRounds).toHaveLength(2);
  });

  it('按机台过滤仅返回该机台对局', async () => {
    const rounds = await withTenant(tenantA, (tx) =>
      repo.listRoundsForStats(tx, { machineId: machineA1 }),
    );
    expect(rounds).toHaveLength(5);
  });

  it('按对局记录过滤仅返回该 Session 对局', async () => {
    const rounds = await withTenant(tenantA, (tx) =>
      repo.listRoundsForStats(tx, { machineId: machineA1, sessionId: sessionA1 }),
    );
    expect(rounds).toHaveLength(3);
    expect(rounds.map((r) => r.hit)).toEqual([true, true, true]);
  });

  it('跨租户或不属于所选机台的 Session 查不到数据', async () => {
    const crossMachine = await withTenant(tenantB, (tx) =>
      repo.listRoundsForStats(tx, { machineId: machineA1 }),
    );
    expect(crossMachine).toHaveLength(0);
    const crossSession = await withTenant(tenantB, (tx) =>
      repo.listRoundsForStats(tx, { machineId: machineA1, sessionId: sessionA1 }),
    );
    expect(crossSession).toHaveLength(0);
    const mismatched = await withTenant(tenantA, (tx) =>
      repo.listRoundsForStats(tx, { machineId: machineA2, sessionId: sessionA1 }),
    );
    expect(mismatched).toHaveLength(0);
  });
});
