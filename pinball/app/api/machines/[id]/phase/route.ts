import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth/config';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { estimatePhase, type PhaseRound } from '@/lib/predict/phase';
import { PHASE_HISTORY_WINDOW } from '@/lib/rules';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/machines/[id]/phase：基于最近 PHASE_HISTORY_WINDOW 局的阶段统计估计 */
export async function GET(_request: Request, ctx: Ctx) {
  const session = await auth();
  if (!session?.tenantId) return NextResponse.json({ error: '未认证' }, { status: 401 });

  const { id } = await ctx.params;
  const data = await withTenant(session.tenantId, async (tx) => {
    const machine = await repo.getMachine(tx, id);
    if (!machine) return null;
    const rounds = await repo.listRecentRoundsForPhase(tx, id, PHASE_HISTORY_WINDOW);
    return { machine, rounds };
  });
  if (!data) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });

  return NextResponse.json({
    phase: estimatePhase(data.rounds as PhaseRound[], data.machine.winProbability),
  });
}
