'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

/** 子页面返回入口：固定回到逻辑上级（深链进入也能回到正确层级） */
export function BackButton({ href, label = '返回' }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex min-h-9 items-center gap-1 text-sm text-[var(--muted)] transition-transform active:scale-[0.98]"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {label}
    </Link>
  );
}
