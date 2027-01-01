'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TouchButton } from '@/components/ui/TouchButton';
import { Input } from '@/components/ui/Input';
import { formatExpectedHits } from '@/lib/labels';
import { HOLE_COUNT, PROFIT_TARGET_DEFAULT, PROFIT_TARGET_MAX } from '@/lib/rules';

export function MachineForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [venue, setVenue] = useState('');
  const [winProbability, setWinProbability] = useState('');
  const [profitTarget, setProfitTarget] = useState(String(PROFIT_TARGET_DEFAULT));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const expectedHits =
    winProbability !== '' && Number.isFinite(Number(winProbability))
      ? formatExpectedHits(Number(winProbability))
      : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await fetch('/api/machines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        name: name || null,
        venue: venue || null,
        holeCount: HOLE_COUNT,
        winProbability: winProbability === '' ? null : Number(winProbability),
        profitTarget: profitTarget === '' ? PROFIT_TARGET_DEFAULT : Number(profitTarget),
      }),
    });
    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error === 'INVALID_INPUT' ? '请检查机台编号、中奖率与盈利目标范围' : '创建失败');
      return;
    }
    router.push('/');
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="block space-y-1">
        <span className="text-sm text-[var(--muted)]">机台编号 *</span>
        <Input
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-[var(--muted)]">名称</span>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-[var(--muted)]">场所</span>
        <Input
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-[var(--muted)]">每局中奖率（%）</span>
        <Input
          type="number"
          min={0}
          max={100}
          step="any"
          inputMode="decimal"
          value={winProbability}
          onChange={(e) => setWinProbability(e.target.value)}
          aria-describedby="win-probability-help"
        />
        <span id="win-probability-help" className="text-xs text-[var(--muted)]">
          {expectedHits !== null
            ? `每 10 局预期中奖 ${expectedHits} 局；`
            : '按每局中奖概率填写，例如 30 表示每 10 局约中 3 局；'}
          可留空，仅作为机台配置资料，不影响推荐结果。
        </span>
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-[var(--muted)]">盈利珠数目标</span>
        <Input
          type="number"
          min={1}
          max={PROFIT_TARGET_MAX}
          step={1}
          inputMode="numeric"
          value={profitTarget}
          onChange={(e) => setProfitTarget(e.target.value)}
          aria-describedby="profit-target-help"
        />
        <span id="profit-target-help" className="text-xs text-[var(--muted)]">
          本次对局计划净盈利目标，用于注码规划，仅为统计计划不构成保证。留空按默认 {PROFIT_TARGET_DEFAULT} 珠。
        </span>
      </label>
      {error && <p className="text-sm text-[var(--error)]">{error}</p>}
      <TouchButton type="submit" block loading={loading}>
        {loading ? '创建中…' : '创建机台'}
      </TouchButton>
    </form>
  );
}
