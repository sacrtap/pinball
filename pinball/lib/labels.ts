/** 展示用文案常量（中文标签单一来源） */

export const POWER_LABEL: Record<string, string> = {
  low: '小力',
  mid: '中力',
  high: '大力',
};

/** 每局中奖率（百分数 0–100）→ 每 10 局预期中奖局数展示（如 30 → "3"、37.5 → "3.75"） */
export function formatExpectedHits(winProbability: number): string {
  return (winProbability / 10).toFixed(2).replace(/\.?0+$/, '');
}
