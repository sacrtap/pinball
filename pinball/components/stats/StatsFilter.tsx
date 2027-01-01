'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';

export interface StatsFilterOption {
  id: string;
  label: string;
}

/** 复盘统计范围筛选：全部机台 → 某机台 → 该机台的某次对局记录，URL 驱动服务端重算 */
export function StatsFilter({
  machines,
  sessions,
  machineId,
  sessionId,
}: {
  machines: StatsFilterOption[];
  sessions: StatsFilterOption[];
  machineId: string | null;
  sessionId: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function navigate(nextMachineId: string | null, nextSessionId: string | null) {
    const params = new URLSearchParams();
    if (nextMachineId) params.set('machineId', nextMachineId);
    if (nextSessionId) params.set('sessionId', nextSessionId);
    const qs = params.toString();
    startTransition(() => router.push(qs ? `/stats?${qs}` : '/stats'));
  }

  const selectClass =
    'min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--fg)] disabled:opacity-50';

  return (
    <div className="grid gap-2 sm:grid-cols-2" aria-busy={pending || undefined}>
      <label className="block space-y-1">
        <span className="text-xs text-[var(--muted)]">机台范围</span>
        <select
          className={selectClass}
          value={machineId ?? ''}
          disabled={pending}
          onChange={(e) => navigate(e.target.value || null, null)}
        >
          <option value="">全部机台</option>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {machineId && sessions.length > 0 && (
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">对局记录范围</span>
          <select
            className={selectClass}
            value={sessionId ?? ''}
            disabled={pending}
            onChange={(e) => navigate(machineId, e.target.value || null)}
          >
            <option value="">该机台全部对局</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
