import { NextResponse } from 'next/server';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { getCurrentTenantId } from '@/lib/auth/session';
import { revertPosterior } from '@/lib/predict/posterior';
import { revertBanditArm } from '@/lib/predict/bandit';
import { logAudit } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/sessions/[id]：详情含 rounds */
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const tenantId = await getCurrentTenantId();
  const result = await withTenant(tenantId, async (tx) => {
    const session = await repo.getSession(tx, id);
    if (!session) return null;
    const rounds = await repo.listRounds(tx, id);
    return { session, rounds };
  });
  if (!result) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  return NextResponse.json(result);
}

/** PATCH /api/sessions/[id]：关闭 Session */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const tenantId = await getCurrentTenantId();
  const body = await request.json().catch(() => {});
  if (body?.status !== 'closed') {
    return NextResponse.json({ error: 'UNSUPPORTED' }, { status: 400 });
  }
  const session = await withTenant(tenantId, (tx) => repo.closeSession(tx, id));
  return NextResponse.json({ session });
}

/** DELETE /api/sessions/[id]：删除整场对局。逐局回滚 L1/L3 统计后删除（Round 级联删除）。 */
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const tenantId = await getCurrentTenantId();
  await withTenant(tenantId, async (tx) => {
    const session = await repo.getSession(tx, id);
    if (!session) throw new Error('SESSION_NOT_FOUND');
    const rounds = await repo.listRounds(tx, id);
    for (const r of rounds) {
      await revertPosterior(tx, session.machineId, tenantId, r.power as never, r.landHole);
      await revertBanditArm(tx, session.machineId, tenantId, r.power as never, r.hit);
    }
    await logAudit(tx, tenantId, null, 'session-delete', { sessionId: id, roundCount: rounds.length });
    await repo.deleteSession(tx, id);
  });
  return new NextResponse(null, { status: 204 });
}
