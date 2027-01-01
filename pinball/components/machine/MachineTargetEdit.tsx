'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TouchButton } from '@/components/ui/TouchButton';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { PROFIT_TARGET_MAX } from '@/lib/rules';

/** 机台盈利珠数目标展示与修改（PATCH）；失败保持编辑态允许重试。统计计划口径，不构成保证。 */
export function MachineTargetEdit({
  machineId,
  profitTarget,
}: {
  machineId: string;
  profitTarget: number;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(profitTarget));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setValue(String(profitTarget));
    setError(null);
    setEditing(true);
  }

  async function save() {
    if (saving) return;
    const n = Number(value);
    if (value.trim() === '' || !Number.isInteger(n) || n < 1 || n > PROFIT_TARGET_MAX) {
      setError(`请输入 1–${PROFIT_TARGET_MAX} 的整数`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/machines/${machineId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profitTarget: n }),
      });
      if (!res.ok) throw new Error('PATCH_FAILED');
      setEditing(false);
      router.refresh();
    } catch {
      // 失败保持编辑态，允许重试
      setError('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-[var(--muted)]">
          盈利目标 <span className="font-bold tabular-nums text-[var(--fg)]">{profitTarget}</span> 珠
        </p>
        {!editing && (
          <TouchButton variant="secondary" size="sm" onClick={startEdit} aria-label="修改盈利目标">
            修改
          </TouchButton>
        )}
      </div>
      {editing && (
        <div className="space-y-1 border-t border-[var(--border)] pt-2">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">盈利珠数目标（1–{PROFIT_TARGET_MAX}）</span>
            <Input
              type="number"
              min={1}
              max={PROFIT_TARGET_MAX}
              step={1}
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-label="盈利珠数目标"
              invalid={Boolean(error)}
            />
          </label>
          <div className="flex items-center gap-2">
            <TouchButton size="sm" onClick={save} loading={saving}>
              保存
            </TouchButton>
            <TouchButton variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
              取消
            </TouchButton>
          </div>
          <p className="text-[10px] text-[var(--muted)]">
            本次对局计划净盈利目标，用于注码规划，仅为统计计划不构成保证。
          </p>
          {error && <p role="alert" className="text-xs text-[var(--error)]">{error}</p>}
        </div>
      )}
    </Card>
  );
}