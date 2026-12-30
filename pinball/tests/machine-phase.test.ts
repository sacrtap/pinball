import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/prisma';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { estimatePhase, estimateWinRateSeries } from '@/lib/predict/phase';
import { PHASE_WINDOW } from '@/lib/rules';
import { cleanDatabase } from './helpers/db';

describe('机台阶段查询与隔离', () => {
  let tenantA: string;
  let tenantB: string;
  let machineA: string;

  beforeAll(async () => {
    await cleanDatabase();
    const [a, b] = await Promise.all([
      prisma.tenant.create({ data: { name: '阶段租户A' } }),
      prisma.tenant.create({ data: { name: '阶段租户B' } }),
    ]);
    tenantA = a.id;
    tenantB = b.id;
    const m = await withTenant(tenantA, (tx) =>
      repo.createMachine(tx, { tenantId: tenantA, code: 'PHASE-A', winProbability: 30 }),
    );
    machineA = m.id;
    const s = await withTenant(tenantA, (tx) =>
      repo.createSession(tx, { tenantId: tenantA, machineId: machineA }),
    );
    for (let i = 1; i <= 12; i += 1) {
      await withTenant(tenantA, (tx) =>
        repo.createRound(tx, {
          tenantId: tenantA,
          sessionId: s.id,
          machineId: machineA,
          seq: i,
          multiplier: 2,
          litHoles: [1, 2, 3],
          baseBet: 5,
          extraBet: 0,
          totalBet: 5,
          power: 'mid',
          landHole: i <= 10 ? 1 : 12,
          hit: i <= 10,
          reward: i <= 10 ? 10 : 0,
          cardIssued: 0,
          clientRequestId: `phase-${i}`,
        }),
      );
    }
  });

  it('最近窗口按时间倒序返回并用于阶段估计', async () => {
    const rounds = await withTenant(tenantA, (tx) =>
      repo.listRecentRoundsForPhase(tx, machineA, PHASE_WINDOW),
    );
    expect(rounds).toHaveLength(12);
    expect(rounds[0].hit).toBe(false);
    const phase = estimatePhase(rounds, 30);
    expect(phase.sampleN).toBe(12);
    expect(phase.hitRate).toBeCloseTo(10 / 12, 6);
    expect(phase.phase).toBe('payout');
    expect(phase.winRateNow).toBeGreaterThan(0.3);
  });

  it('跨租户查询不到他租户机台的局', async () => {
    const rounds = await withTenant(tenantB, (tx) =>
      repo.listRecentRoundsForPhase(tx, machineA, PHASE_WINDOW),
    );
    expect(rounds).toHaveLength(0);
  });

  it('逐局中奖率序列按时间正序返回全部局', async () => {
    const rounds = await withTenant(tenantA, (tx) =>
      repo.listRoundsForPhaseSeries(tx, machineA),
    );
    expect(rounds).toHaveLength(12);
    expect(rounds[0].hit).toBe(true);
    expect(rounds[11].hit).toBe(false);
    const series = estimateWinRateSeries(rounds, 30);
    expect(series).toHaveLength(13);
    expect(series[0].round).toBe(0);
    expect(series[12].winRate).toBeCloseTo(
      estimatePhase([...rounds].reverse(), 30).winRateNow,
      10,
    );
  });
});
