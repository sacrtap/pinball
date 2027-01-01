import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth/config';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import {
  calibration,
  backtest,
  regretCurve,
  chiSquareUniform,
  logLikelihoodRolling,
  landHoleByPower,
  powerMultiplierMatrix,
  pnlTrend,
  type RoundLike,
} from '@/lib/predict/evaluate';
import { StatsCharts } from './StatsCharts';
import { StatsFilter } from '@/components/stats/StatsFilter';

export const dynamic = 'force-dynamic';

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ machineId?: string; sessionId?: string }>;
}) {
  const session = await auth();
  if (!session?.tenantId) redirect('/login');
  const params = await searchParams;

  const { rounds, machines, sessions, machineId, sessionId } = await withTenant(
    session.tenantId,
    async (tx) => {
      const machines = await repo.listMachines(tx);
      // 归属校验：只接受本租户机台/Session 列表里存在的 ID，非法或越权参数静默回退上一级
      const machineId = machines.find((m) => m.id === params.machineId)?.id ?? null;
      const sessions = machineId ? await repo.listSessions(tx, machineId) : [];
      const sessionId = sessions.find((s) => s.id === params.sessionId)?.id ?? null;
      const rounds = await repo.listRoundsForStats(tx, {
        machineId: machineId ?? undefined,
        sessionId: sessionId ?? undefined,
      });
      return { rounds, machines, sessions, machineId, sessionId };
    },
  );

  const typed: RoundLike[] = rounds.map((r) => ({
    power: r.power as RoundLike['power'],
    multiplier: r.multiplier,
    hit: r.hit,
    totalBet: r.totalBet,
    reward: r.reward,
    litHoles: r.litHoles,
    landHole: r.landHole,
    recommendedPower: (r.recommendedPower as RoundLike['power'] | null) ?? null,
    predictedHitProb: r.predictedHitProb,
  }));

  const data = {
    totalRounds: typed.length,
    totalBet: typed.reduce((s, r) => s + r.totalBet, 0),
    totalWin: typed.reduce((s, r) => s + r.reward, 0),
    hitRate: typed.length === 0 ? 0 : typed.filter((r) => r.hit).length / typed.length,
    calibration: calibration(typed),
    backtest: backtest(typed),
    regret: regretCurve(typed),
    chiSquare: chiSquareUniform(
      typed.map((r) => r.landHole),
      12,
    ),
    logLikelihood: logLikelihoodRolling(typed, null),
    matrix: powerMultiplierMatrix(typed),
    landDist: Array.from({ length: 12 }, (_, i) => typed.filter((r) => r.landHole === i + 1).length),
    /** 发力 × 洞位落点计数矩阵（3 档 × 12 洞，固定顺序，缺失补 0） */
    landHoleByPower: landHoleByPower(typed, 12),
    pnlTrend: pnlTrend(typed),
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 space-y-4">
      <h1 className="text-lg font-bold">复盘统计</h1>
      <StatsFilter
        machines={machines.map((m) => ({
          id: m.id,
          label: `${m.name || m.code}${m.venue ? ` · ${m.venue}` : ''}`,
        }))}
        sessions={sessions.map((s) => ({
          id: s.id,
          label: `${new Date(s.startedAt).toLocaleString('zh-CN')} · ${s.roundCount} 局 · ${
            s.status === 'active' ? '进行中' : '已关闭'
          }`,
        }))}
        machineId={machineId}
        sessionId={sessionId}
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
        <Kpi label="总局数" value={data.totalRounds} />
        <Kpi label="总投入" value={data.totalBet} />
        <Kpi label="总中奖" value={data.totalWin} />
        <Kpi label="净盈亏" value={data.totalWin - data.totalBet} accent />
      </div>
      <StatsCharts data={data} />
    </main>
  );
}

function Kpi({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-[var(--border)] p-2">
      <div className="text-[var(--muted)]">{label}</div>
      <div className={`font-bold tabular-nums ${accent ? (value >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]') : ''}`}>
        {value}
      </div>
    </div>
  );
}
