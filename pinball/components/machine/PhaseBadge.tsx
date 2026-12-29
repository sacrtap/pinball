'use client';

import { PHASE_LABEL, type PhaseEstimate } from '@/lib/predict/phase';
import { PHASE_MIN_SAMPLE } from '@/lib/rules';

/** 机台阶段估计徽章：仅展示统计估计，不声称机台内部状态或未来结果 */
export function PhaseBadge({ estimate }: { estimate: PhaseEstimate }) {
  const { phase, confidence, sampleN, baseline, hitRate, windowN } = estimate;
  const tone =
    phase === 'payout'
      ? 'border-[var(--success)]/40 text-[var(--success)]'
      : phase === 'swallow'
        ? 'border-[var(--error)]/40 text-[var(--error)]'
        : 'border-[var(--border)] text-[var(--muted)]';

  return (
    <section aria-label="机台阶段估计" className={`rounded-xl border px-3 py-2 text-xs ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">当前阶段：{PHASE_LABEL[phase]}</span>
        {phase !== 'insufficient' && (
          <span className="tabular-nums text-[var(--muted)]">
            置信度 {(confidence * 100).toFixed(0)}%
          </span>
        )}
      </div>
      {phase === 'insufficient' ? (
        <p className="mt-0.5 text-[var(--muted)]">
          样本不足（{sampleN}/{PHASE_MIN_SAMPLE} 局），继续录入后估计
        </p>
      ) : (
        <p className="mt-0.5 tabular-nums text-[var(--muted)]">
          最近 {sampleN} 局命中率 {(hitRate * 100).toFixed(1)}% · 基准每局中奖率 {(baseline * 100).toFixed(1)}%
        </p>
      )}
      <p className="mt-0.5 text-[10px] text-[var(--muted)]">
        基于最近 {windowN} 局统计估计，不代表机台内部状态或未来结果
      </p>
    </section>
  );
}
