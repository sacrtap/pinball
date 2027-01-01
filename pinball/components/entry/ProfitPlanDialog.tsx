'use client';

import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { TouchButton } from '@/components/ui/TouchButton';
import { PhaseBadge } from '@/components/machine/PhaseBadge';
import { FORECAST_PHASES, type ForecastResult } from '@/lib/predict/forecast';
import { PHASE_LABEL, type PhaseEstimate } from '@/lib/predict/phase';
import { POWER_LABEL } from '@/lib/labels';

/** GET /api/sessions/[id] 返回 rounds 中本弹框用到的字段 */
interface HistoryRound {
  id: string;
  seq: number;
  multiplier: number;
  power: string;
  totalBet: number;
  reward: number;
  hit: boolean;
}

const PHASE_BAR: Record<string, string> = {
  payout: 'bg-[var(--success)]',
  swallow: 'bg-[var(--error)]',
  oscillation: 'bg-[var(--muted)]',
};

const PHASE_TONE: Record<string, string> = {
  payout: 'text-[var(--success)]',
  swallow: 'text-[var(--error)]',
  oscillation: 'text-[var(--muted)]',
};

/**
 * 盈利计划底部弹层：本局历史 + 未来推演（按历史波动蒙特卡洛随机推演）。
 * 统计估计，不构成未来保证；不引入资金/兑现语义。
 */
export function ProfitPlanDialog({
  open,
  onClose,
  sessionId,
  machineId,
  profitTarget,
  netSoFar,
  phase,
}: {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  machineId: string;
  profitTarget: number;
  netSoFar: number;
  phase: PhaseEstimate;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryRound[] | null>(null);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      fetch(`/api/sessions/${sessionId}`).then((r) => {
        if (!r.ok) throw new Error('HISTORY_FAILED');
        return r.json();
      }),
      fetch('/api/forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineId, sessionId }),
      }).then((r) => {
        if (!r.ok) throw new Error('FORECAST_FAILED');
        return r.json();
      }),
    ])
      .then(([h, f]) => {
        if (cancelled) return;
        setHistory(h.rounds);
        setForecast(f);
      })
      .catch(() => {
        if (!cancelled) setError('加载失败，请重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, sessionId, machineId, retry]);

  if (!open) return null;

  const remaining = Math.max(profitTarget - netSoFar, 0);
  const progress = Math.min(1, Math.max(0, netSoFar / profitTarget));
  // 历史倒序展示；累计净盈亏按正序逐局累加（整数珠数，无浮点漂移）
  let cum = 0;
  const historyRows = (history ?? [])
    .map((r) => {
      const net = r.reward - r.totalBet;
      cum += net;
      return { ...r, net, cum };
    })
    .reverse();

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[var(--fg)]/40" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="盈利计划"
        className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-t-2xl border-t border-[var(--border)] bg-[var(--surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">盈利计划</h2>
          <TouchButton variant="ghost" size="sm" onClick={onClose} aria-label="关闭盈利计划">
            <X aria-hidden className="size-4" />
          </TouchButton>
        </div>

        {error ? (
          <div className="space-y-2 py-6 text-center">
            <p role="alert" className="text-sm text-[var(--error)]">{error}</p>
            <TouchButton variant="secondary" size="sm" onClick={() => setRetry((k) => k + 1)}>
              重试
            </TouchButton>
          </div>
        ) : loading || !history || !forecast ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--muted)]">
            <Loader2 aria-hidden className="size-4 animate-spin" /> 加载中…
          </div>
        ) : (
          <>
            <Card className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <div className="text-[10px] text-[var(--muted)]">盈利目标</div>
                  <div className="font-bold tabular-nums">{profitTarget}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)]">当前净盈亏</div>
                  <div className={`font-bold tabular-nums ${netSoFar >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]'}`}>
                    {netSoFar}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)]">剩余目标</div>
                  <div className="font-bold tabular-nums">{remaining}</div>
                </div>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--border)]">
                <div
                  className="h-1.5 rounded-full bg-[var(--accent)]"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <PhaseBadge estimate={phase} />
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {(['p10', 'p50', 'p90'] as const).map((k) => (
                  <div key={k}>
                    <div className="text-[10px] text-[var(--muted)]">{k.toUpperCase()} 累计净盈亏</div>
                    <div className="font-bold tabular-nums">{Math.round(forecast.summary[k])}</div>
                  </div>
                ))}
              </div>
              <p className="text-center text-xs tabular-nums text-[var(--muted)]">
                {forecast.horizon} 局后达标概率{' '}
                <span className="font-bold text-[var(--fg)]">
                  {(forecast.summary.reachProb * 100).toFixed(0)}%
                </span>{' '}
                · 期望达标局数{' '}
                <span className="font-bold text-[var(--fg)]">
                  {forecast.summary.expectedRoundsToTarget ?? '—'}
                </span>
              </p>
            </Card>

            {forecast.degraded && (
              <p className="rounded-lg border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-2 py-1 text-[11px]">
                样本不足，按当前阶段静态推演
              </p>
            )}

            <section aria-label="本局历史" className="space-y-1">
              <h3 className="text-sm font-medium">本局历史</h3>
              {historyRows.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">还没有录入记录。</p>
              ) : (
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="text-[10px] text-[var(--muted)]">
                      <th className="py-1 text-left font-normal">局序</th>
                      <th className="py-1 text-right font-normal">倍率</th>
                      <th className="py-1 text-right font-normal">发力</th>
                      <th className="py-1 text-right font-normal">投珠</th>
                      <th className="py-1 text-right font-normal">命中</th>
                      <th className="py-1 text-right font-normal">净盈亏</th>
                      <th className="py-1 text-right font-normal">累计</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRows.map((r) => (
                      <tr key={r.id} className="border-t border-[var(--border)]">
                        <td className="py-1 text-left">{r.seq}</td>
                        <td className="py-1 text-right">{r.multiplier}×</td>
                        <td className="py-1 text-right">{POWER_LABEL[r.power] ?? r.power}</td>
                        <td className="py-1 text-right">{r.totalBet}</td>
                        <td className={`py-1 text-right ${r.hit ? 'text-[var(--success)]' : 'text-[var(--muted)]'}`}>
                          {r.hit ? '中' : '未'}
                        </td>
                        <td className={`py-1 text-right ${r.net >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]'}`}>
                          {r.net}
                        </td>
                        <td className="py-1 text-right">{r.cum}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section aria-label={`未来 ${forecast.horizon} 局预测示例`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium">未来 {forecast.horizon} 局预测示例</h3>
                <span className="text-[10px] text-[var(--muted)]">单条典型情景</span>
              </div>
              <div className="flex flex-wrap gap-2 text-[10px] text-[var(--muted)]">
                {FORECAST_PHASES.map((p) => (
                  <span key={p} className="inline-flex items-center gap-1">
                    <span className={`size-2 rounded-full ${PHASE_BAR[p]}`} /> {PHASE_LABEL[p]}
                  </span>
                ))}
              </div>
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="text-[10px] text-[var(--muted)]">
                    <th className="py-1 text-left font-normal">局序</th>
                    <th className="py-1 text-left font-normal">阶段</th>
                    <th className="py-1 text-right font-normal">倍率</th>
                    <th className="py-1 text-right font-normal">中奖率</th>
                    <th className="py-1 text-right font-normal">建议投珠</th>
                    <th className="py-1 text-right font-normal">预测命中</th>
                    <th className="py-1 text-right font-normal">净盈亏</th>
                    <th className="py-1 text-right font-normal">累计</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.samplePath.map((r) => (
                    <tr key={r.round} className="border-t border-[var(--border)]">
                      <td className="py-1 text-left">{r.round}</td>
                      <td className={`py-1 text-left ${PHASE_TONE[r.phase]}`}>{PHASE_LABEL[r.phase]}</td>
                      <td className="py-1 text-right">{r.multiplier}×</td>
                      <td className="py-1 text-right">{(r.hitProb * 100).toFixed(0)}%</td>
                      <td className="py-1 text-right">{r.bet}</td>
                      <td className={`py-1 text-right ${r.hit ? 'text-[var(--success)]' : 'text-[var(--muted)]'}`}>
                        {r.hit ? '中' : '未'}
                      </td>
                      <td className={`py-1 text-right ${r.net >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]'}`}>
                        {r.net}
                      </td>
                      <td className="py-1 text-right">{r.cumNet}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-[var(--muted)]">
                单条典型情景（最终净盈亏接近中位的路径）；建议投珠按目标逐局拆解规划。逐局为随机模拟，非确定预言。
              </p>
            </section>

            <p className="text-[10px] text-[var(--muted)]">按历史波动随机推演·统计估计不构成未来保证</p>
          </>
        )}
      </div>
    </>
  );
}