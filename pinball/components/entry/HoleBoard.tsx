'use client';

import { HOLE_COUNT } from '@/lib/rules';
import { SELECTABLE_BASE, SELECTABLE_DISABLED, SELECTABLE_IDLE } from '@/components/ui/styles';

/**
 * 12 洞位板：亮灯上限选择，或同时展示预测概率、亮灯标记和实际落点。
 * onChange 直接上报用户本次点击的洞位，调用方不从数组顺序反推意图。
 */
export function HoleBoard({
  mode,
  value,
  onChange,
  maxSelect,
  probabilities,
  litHoles = [],
}: {
  mode: 'lit' | 'map';
  value: number[];
  onChange: (hole: number) => void;
  maxSelect?: number;
  probabilities?: number[];
  litHoles?: number[];
}) {
  const holes = Array.from({ length: HOLE_COUNT }, (_, i) => i + 1);
  const isMap = mode === 'map';
  const atLimit = !isMap && maxSelect !== undefined && value.length >= maxSelect;

  return (
    <div className={isMap ? 'grid grid-cols-6 gap-1' : 'grid grid-cols-4 gap-2'}>
      {holes.map((hole) => {
        const selected = value.includes(hole);
        const disabled = atLimit && !selected;
        const lit = isMap && litHoles.includes(hole);
        const probability = probabilities?.[hole - 1];
        return (
          <button
            key={hole}
            type="button"
            onClick={() => {
              if (!disabled) onChange(hole);
            }}
            disabled={disabled}
            aria-pressed={selected}
            aria-label={`${isMap ? '通道' : '亮灯'} ${hole} 号${probability == null ? '' : `，概率 ${(probability * 100).toFixed(1)}%`}${lit ? '，亮灯通道' : ''}${selected && isMap ? '，当前实际落点' : ''}${disabled ? '（已选满，不可用）' : ''}`}
            className={[
              'relative min-h-12 rounded-xl text-sm font-bold',
              SELECTABLE_BASE,
              disabled && SELECTABLE_DISABLED,
              selected
                ? isMap
                  ? 'border-2 border-[var(--warning)] bg-[var(--warning)]/15 text-[var(--fg)] ring-2 ring-[var(--warning)]'
                  : 'border-transparent bg-[var(--c1)] text-white'
                : `${SELECTABLE_IDLE} text-[var(--muted)]`,
            ].join(' ')}
          >
            <span className="block">{hole}</span>
            {probability != null && (
              <span className="block text-[10px] font-normal tabular-nums">{(probability * 100).toFixed(1)}%</span>
            )}
            {lit && <span className="absolute left-1 top-0.5 text-xs" aria-hidden="true">★</span>}
            {selected && isMap && <span className="absolute right-1 top-0.5 text-[10px]" aria-hidden="true">落点</span>}
          </button>
        );
      })}
    </div>
  );
}
