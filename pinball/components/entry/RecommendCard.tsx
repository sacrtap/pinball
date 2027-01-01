'use client';

import { BASE_BET, POWER_LEVELS } from '@/lib/rules';
import type { PowerLevel } from '@/lib/types';

const POWER_LABEL: Record<string, string> = { low: '小力', mid: '中力', high: '大力' };

export interface Recommendation {
  mode: 'thompson' | 'prior';
  degraded: boolean;
  message?: string;
  thompsonPower?: PowerLevel;
  argmaxPower?: PowerLevel;
  bestArmProb?: number[];
  litHitProb?: number;
  channelProb?: number[];
  prior?: { channelProb: number[] };
}

/** 当前上下文对应的发力推荐与概率摘要。通道图由 EntryWizard 统一呈现。 */
export function RecommendCard({ data, totalBet, multiplier, suggestedBet }: {
  data: Recommendation;
  totalBet: number;
  multiplier: number;
  /** 建议总珠数（EntryWizard 按盈利目标 planBet 计算）；缺省回退基础投入 */
  suggestedBet?: number | null;
}) {
  const hitProb = data.litHitProb ?? 0;
  // 「返还」展示中奖奖励（投入×倍率，整数珠数）——单局只有中奖/不中奖两种结果，
  // 奖励是离散值而非概率加权期望，避免小数让用户困惑。
  const reward = totalBet * multiplier;

  return (
    <section
      aria-label="发力推荐"
      className="space-y-1.5 rounded-2xl border border-[var(--accent)]/50 bg-[var(--surface)] p-2"
    >
      {/* 标题行：推荐标题 + 建议总珠数 + 推荐档位 + mode 同行，压缩高度 */}
      <div className="flex items-center justify-between">
        <div className="flex items-baseline gap-1.5">
          <h3 className="text-xs font-medium text-[var(--muted)]">发力推荐</h3>
          {/* 建议总珠数：盈利目标拆解注码 planBet（lib/rules.ts 单一来源），缺省保底 BASE_BET */}
          <span className="text-[10px] text-[var(--muted)]">建议</span>
          <span className="text-base font-bold tabular-nums text-[var(--fg)]">
            {suggestedBet ?? BASE_BET} 珠
          </span>
          {data.thompsonPower && (
            <span className="text-base font-bold text-[var(--accent)]">
              {POWER_LABEL[data.thompsonPower] ?? data.thompsonPower}
            </span>
          )}
          {data.thompsonPower && (
            <span className="text-[10px] text-[var(--muted)]">
              {data.thompsonPower === data.argmaxPower ? '高置信' : '加速学习'}
            </span>
          )}
        </div>
        <span className="text-[10px] text-[var(--muted)]">
          {data.mode === 'thompson' ? 'Thompson' : '先验'}
        </span>
      </div>

      {data.degraded && (
        <p className="rounded-lg border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-2 py-0.5 text-[11px]">
          {data.message ?? '各档无显著差异，正在探索'}
        </p>
      )}

      {/* 三档概率条 + 命中/中奖：紧凑布局 */}
      <div className="flex gap-2">
        <div className="flex-1 space-y-0.5">
          {POWER_LEVELS.map((p, i) => {
            const prob = data.bestArmProb?.[i] ?? 0;
            const best = p === data.thompsonPower;
            return (
              <div key={p} className="flex items-center gap-1 text-[11px]">
                <span className={`w-6 shrink-0 ${best ? 'text-[var(--fg)]' : 'text-[var(--muted)]'}`}>
                  {POWER_LABEL[p]}
                </span>
                <div className="h-1.5 flex-1 rounded-full bg-[var(--border)]">
                  <div
                    className={`h-1.5 rounded-full ${best ? 'bg-[var(--accent)]' : 'bg-[var(--muted)]/60'}`}
                    style={{ width: `${prob * 100}%` }}
                  />
                </div>
                <span className="w-7 shrink-0 text-right tabular-nums">
                  {(prob * 100).toFixed(0)}%
                </span>
              </div>
            );
          })}
        </div>

        <dl className="w-14 shrink-0 space-y-0.5 border-l border-[var(--border)] pl-1.5 text-center">
          <div>
            <dt className="text-[10px] text-[var(--muted)]">命中</dt>
            <dd className="text-xs font-bold tabular-nums">{(hitProb * 100).toFixed(1)}%</dd>
          </div>
          <div>
            <dt className="text-[10px] text-[var(--muted)]">中奖</dt>
            <dd className="text-xs font-bold tabular-nums">{reward}</dd>
          </div>
        </dl>
      </div>

    </section>
  );
}
