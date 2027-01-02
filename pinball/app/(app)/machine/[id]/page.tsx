import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth/config';
import { withTenant } from '@/lib/db/tenant';
import * as repo from '@/lib/db/repo';
import { estimatePhase, estimateWinRateSeries } from '@/lib/predict/phase';
import { phaseLabels, phaseDurationStats } from '@/lib/predict/forecast';
import { PHASE_HISTORY_WINDOW } from '@/lib/rules';
import { formatExpectedHits } from '@/lib/labels';
import { NewSessionButton } from '@/components/session/NewSessionButton';
import { WinRateTrend } from '@/components/machine/WinRateTrend';
import { MachineTargetEdit } from '@/components/machine/MachineTargetEdit';
import { PhaseDurationCard } from '@/components/machine/PhaseDurationCard';
import { SessionDeleteButton } from '@/components/session/SessionDeleteButton';
import { BackButton } from '@/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function MachineDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.tenantId) redirect('/login');

  const data = await withTenant(session.tenantId, async (tx) => {
    const machine = await repo.getMachine(tx, id);
    if (!machine) return null;
    const sessions = await repo.listSessions(tx, id);
    const rounds = await repo.listRoundsForPhaseSeries(tx, id);
    return { machine, sessions, rounds };
  });
  if (!data) notFound();

  const totalRounds = data.sessions.reduce((s, x) => s + x.roundCount, 0);
  const phase = estimatePhase(
    data.rounds.slice(-PHASE_HISTORY_WINDOW).reverse(),
    data.machine.winProbability,
  );
  const winRateSeries = estimateWinRateSeries(data.rounds, data.machine.winProbability);
  const durationStats = phaseDurationStats(phaseLabels(data.rounds, data.machine.winProbability));

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-5 space-y-4">
      <header className="space-y-1">
        <BackButton href="/" />
        <h1 className="text-xl font-bold">{data.machine.name || data.machine.code}</h1>
        <p className="text-sm text-[var(--muted)]">
          {data.machine.venue ? `${data.machine.venue} · ` : ''}
          {data.machine.holeCount} 洞 · 累计 {totalRounds} 局
        </p>
        {data.machine.winProbability !== null && (
          <p className="text-sm text-[var(--muted)]">
            每局中奖率 {data.machine.winProbability}%（每 10 局约中{' '}
            {formatExpectedHits(data.machine.winProbability)} 局）
          </p>
        )}
        <MachineTargetEdit machineId={data.machine.id} profitTarget={data.machine.profitTarget} />
      </header>

      <NewSessionButton machineId={data.machine.id} />

      <section
        aria-label="实时中奖率变化"
        className="space-y-2 rounded-xl border border-[var(--border)] p-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-[var(--muted)]">实时中奖率变化</h2>
          <span className="text-xs text-[var(--muted)] tabular-nums">
            当前 <span className="font-bold text-[var(--fg)]">{(phase.winRateNow * 100).toFixed(1)}%</span>
          </span>
        </div>
        <WinRateTrend points={winRateSeries} />
        <p className="text-[10px] text-[var(--muted)]">
          实时中奖率基于最近 {phase.windowN} 局统计估计，不代表机台内部状态或未来结果
        </p>
      </section>

      <PhaseDurationCard stats={durationStats} />

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-[var(--muted)]">对局记录</h2>
        {data.sessions.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">还没有对局。</p>
        ) : (
          <ul className="space-y-2">
            {data.sessions.map((s) => (
              <li key={s.id} className="rounded-xl border border-[var(--border)] p-3">
                <div className="flex items-center justify-between">
                  <a href={`/session/${s.id}/play`} className="font-medium">
                    {new Date(s.startedAt).toLocaleString('zh-CN')}
                  </a>
                  <span className="text-xs text-[var(--muted)]">{s.status === 'active' ? '进行中' : '已关闭'}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {s.roundCount} 局 · 投入 {s.totalBet} · 中奖 {s.totalWin} · 卡片 {s.cards}
                </p>
                <div className="mt-2 flex justify-end">
                  <SessionDeleteButton sessionId={s.id} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
