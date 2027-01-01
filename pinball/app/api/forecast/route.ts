import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth/config';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { simulateForecast } from '@/lib/predict/forecast';
import { PLAN_MAX_HORIZON, PLAN_MAX_PATHS } from '@/lib/rules';

export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  machineId: z.string().uuid(),
  sessionId: z.string().uuid().optional(),
  horizon: z.number().int().min(1).max(PLAN_MAX_HORIZON).optional(),
  paths: z.number().int().min(1).max(PLAN_MAX_PATHS).optional(),
});

/** POST /api/forecast：盈利计划蒙特卡洛预测（阶段转移 + 倍率/发力历史抽样） */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.tenantId) return NextResponse.json({ error: '未认证' }, { status: 401 });

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: '参数错误', issues: parsed.error.issues }, { status: 400 });
  }
  const { machineId, sessionId, horizon, paths } = parsed.data;

  const result = await withTenant(session.tenantId, async (tx) => {
    const machine = await repo.getMachine(tx, machineId);
    if (!machine) return null;
    const rounds = await repo.listRoundsForPhaseSeries(tx, machineId);
    let netSoFar = 0;
    if (sessionId) {
      const s = await repo.getSession(tx, sessionId);
      if (s && s.machineId === machineId) netSoFar = s.totalWin - s.totalBet;
    }
    return simulateForecast({
      rounds,
      winProbability: machine.winProbability,
      profitTarget: machine.profitTarget,
      netSoFar,
      horizon,
      paths,
      seed: `${machineId}:${sessionId ?? ''}`,
    });
  });

  if (!result) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  return NextResponse.json(result);
}
