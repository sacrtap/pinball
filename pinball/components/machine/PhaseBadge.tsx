'use client';

import { PHASE_LABEL, type PhaseEstimate } from '@/lib/predict/phase';
import { PHASE_MIN_SAMPLE } from '@/lib/rules';
import { POWER_LABEL } from '@/lib/labels';

/** 机台阶段状态条：阶段 + 动态本局中奖率 + 摘要；仅展示统计估计，不声称机台内部状态或未来结果 */
export function PhaseBadge({ estimate }: { estimate: PhaseEstimate }) {
  const {
    phase,
    confidence,
    sampleN,
    baseline,
    hitRate,
    windowN,
    winRateNow,
    winRateInitial,
    winRateDelta,
    gap,
    returnRate,
    powerStats,
  } = estimate;
  const tone =
    phase === 'payout'
      ? 'border-[var(--success)]/40 text-[var(--success)]'
      : phase === 'swallow'
        ? 'border-[var(--error)]/40 text-[var(--error)]'
        : 'border-[var(--border)] text-[var(--muted)]';

  return (
    <section aria-label="机台阶段估计" className={`rounded-xl border px-3 py-2 text-xs ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          当前阶段：{PHASE_LABEL[phase]}
          {phase !== 'insufficient' && (
            <span className="ml-1 font-normal text-[var(--muted)]">
              置信度 {(confidence * 100).toFixed(0)}%
            </span>
          )}
        </span>
        <span className="tabular-nums">
          <span className="text-[var(--muted)]">本局中奖率 </span>
          <span className="font-bold">{(winRateNow * 100).toFixed(1)}%</span>
        </span>
      </div>
      {phase === 'insufficient' ? (
        <p className="mt-0.5 text-[var(--muted)]">
          样本不足（{sampleN}/{PHASE_MIN_SAMPLE} 局），继续录入后估计
        </p>
      ) : (
        <p className="mt-0.5 tabular-nums text-[var(--muted)]">
          最近 {sampleN} 局命中率 {(hitRate * 100).toFixed(1)}% · 基准每局中奖率{' '}
          {(baseline * 100).toFixed(1)}% · 连败 {gap} 局 · 回报 {returnRate.toFixed(2)}x
        </p>
      )}
      <details className="mt-0.5">
        <summary className="cursor-pointer text-[10px] text-[var(--muted)]">
          初始每局中奖率 {(winRateInitial * 100).toFixed(1)}% → 当前{' '}
          {(winRateNow * 100).toFixed(1)}%（{winRateDelta >= 0 ? '+' : ''}
          {(winRateDelta * 100).toFixed(1)}%）· 按力度统计
        </summary>
        <div className="mt-1 space-y-0.5 text-[10px] text-[var(--muted)]">
          {powerStats.length > 0 ? (
            powerStats.map((s) => (
              <p key={s.power} className="tabular-nums">
                {POWER_LABEL[s.power] ?? s.power}：{s.n} 局 · 命中{' '}
                {(s.hitRate * 100).toFixed(0)}% · 回报 {s.returnRate.toFixed(2)}x
              </p>
            ))
          ) : (
            <p>暂无力度统计</p>
          )}
        </div>
      </details>
      <p className="mt-0.5 text-[10px] text-[var(--muted)]">
        基于最近 {windowN} 局统计估计，不代表机台内部状态或未来结果
      </p>
    </section>
  );
}
