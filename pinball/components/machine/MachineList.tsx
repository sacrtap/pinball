'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { TouchButton } from '@/components/ui/TouchButton';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import type { Machine } from '@/lib/types';

export function MachineList({ initialMachines }: { initialMachines: Machine[] }) {
  const router = useRouter();
  const [machines, setMachines] = useState(initialMachines);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  async function doDelete(id: string) {
    // 防重：删除进行中忽略重复触发（双击「确认」只发一次 DELETE）
    if (deletingId) return;
    setDeletingId(id);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/machines/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('DELETE_FAILED');
      setMachines((prev) => prev.filter((m) => m.id !== id));
      setConfirmingId(null);
      router.refresh();
    } catch {
      // 失败保持确认态，允许重试；不清 confirmingId
      setDeleteError('删除失败，请重试');
    } finally {
      setDeletingId(null);
    }
  }

  function startEdit(m: Machine) {
    setEditingId(m.id);
    setEditValue(m.winProbability == null ? '' : String(m.winProbability));
    setEditError(null);
  }

  async function saveWinProbability(id: string) {
    if (savingId) return;
    const value = editValue.trim() === '' ? null : Number(editValue);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100)) {
      setEditError('请输入 0–100 之间的中奖率');
      return;
    }
    setSavingId(id);
    setEditError(null);
    try {
      const res = await fetch(`/api/machines/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ winProbability: value }),
      });
      if (!res.ok) throw new Error('PATCH_FAILED');
      const data = await res.json().catch(() => ({}));
      const next = data.machine as Machine | undefined;
      if (next) {
        setMachines((prev) =>
          prev.map((m) => (m.id === id ? { ...m, winProbability: next.winProbability } : m)),
        );
      }
      setEditingId(null);
      router.refresh();
    } catch {
      setEditError('保存失败，请重试');
    } finally {
      setSavingId(null);
    }
  }

  if (machines.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">
        还没有机台，点击「新建机台」开始建档。
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {machines.map((m) => (
        <Card key={m.id} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Link href={`/machine/${m.id}`} className="min-h-12 flex flex-1 flex-col justify-center">
              <span className="font-medium">{m.name || m.code}</span>
              <span className="text-xs text-[var(--muted)]">
                {m.venue ? `${m.venue} · ` : ''}
                {m.holeCount} 洞
                {m.winProbability != null ? ` · 中奖率 ${m.winProbability}%` : ''}
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-1">
              {confirmingId === m.id ? (
                <>
                  <span className="text-xs">确认删除？</span>
                  <TouchButton variant="ghost" size="sm" onClick={() => setConfirmingId(null)} disabled={deletingId !== null}>
                    取消
                  </TouchButton>
                  <TouchButton variant="danger" size="sm" onClick={() => doDelete(m.id)} loading={deletingId === m.id}>
                    确认
                  </TouchButton>
                </>
              ) : (
                <>
                  <TouchButton
                    variant="secondary"
                    size="sm"
                    onClick={() => startEdit(m)}
                    aria-label={`修改 ${m.code} 中奖率`}
                  >
                    修改
                  </TouchButton>
                  <TouchButton variant="danger" size="sm" onClick={() => setConfirmingId(m.id)} aria-label={`删除 ${m.code}`}>
                    删除
                  </TouchButton>
                </>
              )}
            </div>
          </div>
          {editingId === m.id && (
            <div className="space-y-1 border-t border-[var(--border)] pt-2">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">每局中奖率（%）</span>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  inputMode="decimal"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  aria-label={`${m.code} 每局中奖率`}
                  invalid={Boolean(editError)}
                />
              </label>
              <div className="flex items-center gap-2">
                <TouchButton size="sm" onClick={() => saveWinProbability(m.id)} loading={savingId === m.id}>
                  保存
                </TouchButton>
                <TouchButton variant="ghost" size="sm" onClick={() => setEditingId(null)} disabled={savingId !== null}>
                  取消
                </TouchButton>
              </div>
              <p className="text-[10px] text-[var(--muted)]">留空表示不设置；仅作为机台配置资料。</p>
              {editError && <p role="alert" className="text-xs text-[var(--error)]">{editError}</p>}
            </div>
          )}
          {deleteError && confirmingId === m.id && (
            <span role="alert" className="text-xs text-[var(--error)]">{deleteError}</span>
          )}
        </Card>
      ))}
    </ul>
  );
}
