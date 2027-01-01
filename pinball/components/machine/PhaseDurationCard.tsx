'use client';

import { Card } from '@/components/ui/Card';
import { FORECAST_PHASES, type PhaseDurationStats } from '@/lib/predict/forecast';
import { PHASE_LABEL } from '@/lib/predict/phase';

const PHASE_TONE: Record<string, string> = {
  payout: 'text-[var(--success)]',
  swallow: 'text-[var(--error)]',
  oscillation: 'text-[var(--muted)]',
};

/** 各阶段持续统计（与预测共用滚动阶段标签口径）；统计估计，不代表机台内部状态 */
export function PhaseDurationCard({ stats }: { stats: PhaseDurationStats }) {
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 className="text-sm font-medium text-[var(--muted)]">阶段持续统计</h2>
        <span className="text-xs tabular-nums">
          当前阶段：<span className="font-bold">{PHASE_LABEL[stats.currentPhase]}</span> 已持续{' '}
          {stats.currentRunLength} 局
        </span>
      </div>
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-[10px] text-[var(--muted)]">
            <th className="py-1 text-left font-normal">阶段</th>
            <th className="py-1 text-right font-normal">出现次数</th>
            <th className="py-1 text-right font-normal">平均持续局数</th>
            <th className="py-1 text-right font-normal">最长持续局数</th>
            <th className="py-1 text-right font-normal">累计局数</th>
          </tr>
        </thead>
        <tbody>
          {FORECAST_PHASES.map((p) => {
            const d = stats.phases[p];
            return (
              <tr key={p} className="border-t border-[var(--border)]">
                <td className={`py-1 text-left ${PHASE_TONE[p]}`}>{PHASE_LABEL[p]}</td>
                <td className="py-1 text-right">{d.occurrences}</td>
                <td className="py-1 text-right">{d.avgLength.toFixed(1)}</td>
                <td className="py-1 text-right">{d.maxLength}</td>
                <td className="py-1 text-right">{d.totalRounds}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] text-[var(--muted)]">
        基于滚动阶段估计的统计划分，样本不足局不计入，不代表机台内部状态
      </p>
    </Card>
  );
}