import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { prisma } from '@/lib/db/prisma';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { cleanDatabase } from './helpers/db';

/**
 * DELETE /api/sessions/[id]：删除整场对局。
 * - 逐局回滚机台级 L1/L3 统计，删除 Session（Round 级联）
 * - 跨租户删除被 RLS 拦截（SESSION_NOT_FOUND，数据不变）
 * 认证以 mock 的 getCurrentTenantId 提供（只验证删除与回滚，不验鉴权）。
 */

const state = vi.hoisted(() => ({ tenantId: '' }));

vi.mock('@/lib/auth/session', () => ({
  getCurrentTenantId: async () => state.tenantId,
  getCurrentUserId: async () => null,
}));

import { POST } from '@/app/api/rounds/route';
import { DELETE } from '@/app/api/sessions/[id]/route';

describe('DELETE /api/sessions/[id] 删除整场对局', () => {
  let tenantId: string;
  let machineId: string;
  let sessionId: string;

  beforeAll(async () => {
    await cleanDatabase();
    const tenant = await prisma.tenant.create({ data: { name: '删除对局测试租户' } });
    tenantId = tenant.id;
    state.tenantId = tenantId;
    const machine = await withTenant(tenantId, (tx) =>
      repo.createMachine(tx, { tenantId, code: 'SD-1' }),
    );
    machineId = machine.id;
    const session = await withTenant(tenantId, (tx) =>
      repo.createSession(tx, { tenantId, machineId }),
    );
    sessionId = session.id;
  });

  beforeEach(() => {
    state.tenantId = tenantId;
  });

  async function postRound(over: Record<string, unknown> = {}) {
    const res = await POST(
      new Request('http://localhost/api/rounds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          machineId,
          multiplier: 4,
          litHoles: [1, 2, 3, 4],
          baseBet: 5,
          extraBet: 0,
          power: 'mid',
          landHole: 2,
          clientRequestId: crypto.randomUUID(),
          ...over,
        }),
      }),
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { round: { id: string } };
    return json.round.id;
  }

  function del(id: string) {
    return DELETE(new Request(`http://localhost/api/sessions/${id}`, { method: 'DELETE' }), {
      params: Promise.resolve({ id }),
    });
  }

  it('删除后 Session/Round 消失，机台 posterior/bandit 计数回滚，写审计', async () => {
    await postRound({ power: 'mid', landHole: 2 });
    await postRound({ power: 'mid', landHole: 2 });

    // 删除前：posterior/bandit 已有计数
    const before = await withTenant(tenantId, async (tx) => ({
      posterior: await tx.posterior.findMany({ where: { machineId } }),
      arms: await tx.banditArm.findMany({ where: { machineId } }),
    }));
    expect(before.posterior.reduce((s, p) => s + p.counts.reduce((a, b) => a + b, 0), 0)).toBe(2);
    expect(before.arms.reduce((s, a) => s + a.alpha + a.beta, 0)).toBe(2);

    const res = await del(sessionId);
    expect(res.status).toBe(204);

    const after = await withTenant(tenantId, async (tx) => ({
      session: await repo.getSession(tx, sessionId),
      rounds: await tx.round.count({ where: { sessionId } }),
      posterior: await tx.posterior.findMany({ where: { machineId } }),
      arms: await tx.banditArm.findMany({ where: { machineId } }),
      audit: await tx.auditLog.findFirst({
        where: { tenantId, action: 'session-delete' },
      }),
    }));
    expect(after.session).toBeNull();
    expect(after.rounds).toBe(0);
    expect(after.posterior.reduce((s, p) => s + p.counts.reduce((a, b) => a + b, 0), 0)).toBe(0);
    expect(after.arms.reduce((s, a) => s + a.alpha + a.beta, 0)).toBe(0);
    expect(after.audit).not.toBeNull();
  });

  it('跨租户删除被拒（SESSION_NOT_FOUND），数据不变', async () => {
    const other = await prisma.tenant.create({ data: { name: '另一租户' } });
    const otherSession = await withTenant(tenantId, (tx) =>
      repo.createSession(tx, { tenantId, machineId }),
    );
    state.tenantId = other.id;

    await expect(del(otherSession.id)).rejects.toThrow('SESSION_NOT_FOUND');

    state.tenantId = tenantId;
    const still = await withTenant(tenantId, (tx) => repo.getSession(tx, otherSession.id));
    expect(still).not.toBeNull();
  });
});
