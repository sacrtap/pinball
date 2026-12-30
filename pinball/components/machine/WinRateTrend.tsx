'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { WinRatePoint } from '@/lib/predict/phase';

/** 逐局实时中奖率变化曲线（round=0 为初始值） */
export function WinRateTrend({ points }: { points: WinRatePoint[] }) {
  if (points.length <= 1) {
    return <p className="text-sm text-[var(--muted)]">录入对局后展示实时中奖率变化曲线。</p>;
  }

  const data = points.map((p) => ({ round: p.round, rate: Number((p.winRate * 100).toFixed(1)) }));
  const axis = { stroke: 'var(--muted)', fontSize: 10 };

  return (
    <div className="h-40">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="round"
            tick={axis}
            tickFormatter={(v) => (Number(v) === 0 ? '初始' : String(v))}
          />
          <YAxis tick={axis} domain={['auto', 'auto']} tickFormatter={(v) => `${v}%`} width={40} />
          <Tooltip
            formatter={(value) => [`${Number(value).toFixed(1)}%`, '实时中奖率']}
            labelFormatter={(label) => (Number(label) === 0 ? '初始' : `第 ${label} 局`)}
          />
          <Line
            type="monotone"
            dataKey="rate"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={data.length <= 40 ? { r: 2 } : false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
