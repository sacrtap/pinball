'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TouchButton } from '@/components/ui/TouchButton';

/** 对局记录列表项删除：二次确认 + busy 防重；失败保持确认态可重试，成功刷新服务端数据。 */
export function SessionDeleteButton({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  async function onDelete() {
    if (deleting) return;
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('DELETE_FAILED');
      router.refresh();
    } catch {
      setError('删除失败，请重试');
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-1">
          <span className="text-xs">确认删除？</span>
          <TouchButton
            variant="ghost"
            size="sm"
            onClick={() => setConfirming(false)}
            disabled={deleting}
          >
            取消
          </TouchButton>
          <TouchButton variant="danger" size="sm" onClick={onDelete} loading={deleting}>
            确认
          </TouchButton>
        </div>
        {error && <span className="text-xs text-[var(--error)]">{error}</span>}
      </div>
    );
  }

  return (
    <TouchButton variant="danger" size="sm" onClick={() => setConfirming(true)} aria-label="删除对局">
      删除
    </TouchButton>
  );
}
