import { describe, it, expect } from 'vitest';
import { planBet, BASE_BET, MAX_EXTRA_BET, PHASE_BET_FACTOR } from '@/lib/rules';

/**
 * 目标拆解注码 planBet：
 * 负期望/置信不足/已达标 → 保底；正期望按剩余目标连续反解并 clamp [5,60]。
 */
describe('planBet 目标拆解注码', () => {
  const base = { hitProb: 0.6, multiplier: 2, profitTarget: 200, netSoFar: 0 };

  it('负期望 → 保底基础投入', () => {
    expect(planBet({ ...base, hitProb: 0.3, multiplier: 2 })).toBe(BASE_BET);
    expect(planBet({ ...base, hitProb: 0.1, multiplier: 10 })).toBe(BASE_BET);
  });

  it('盈亏平衡（edge=0）→ 保底', () => {
    expect(planBet({ ...base, hitProb: 0.5, multiplier: 2 })).toBe(BASE_BET);
    expect(planBet({ ...base, hitProb: 0.25, multiplier: 4 })).toBe(BASE_BET);
  });

  it('已达标（剩余目标≤0）→ 保底', () => {
    expect(planBet({ ...base, netSoFar: 200 })).toBe(BASE_BET);
    expect(planBet({ ...base, netSoFar: 300 })).toBe(BASE_BET);
  });

  it('置信不足（posProb<0.6）→ 保底；缺省 posProb 退化为 edge 符号', () => {
    expect(planBet({ ...base, posProb: 0.5 })).toBe(BASE_BET);
    expect(planBet({ ...base, posProb: 0.6 })).toBeGreaterThan(BASE_BET);
    expect(planBet(base)).toBeGreaterThan(BASE_BET);
  });

  it('正期望按剩余目标/局数反解：edge=0.2、目标200、20局 → 50', () => {
    expect(planBet(base)).toBe(50);
  });

  it('阶段系数与降级调制', () => {
    expect(planBet({ ...base, phaseFactor: PHASE_BET_FACTOR.swallow })).toBe(20);
    expect(planBet({ ...base, degraded: true })).toBe(25);
    expect(planBet({ ...base, phaseFactor: PHASE_BET_FACTOR.swallow, degraded: true })).toBe(10);
  });

  it('剩余局数越少注码越大（计划追赶）', () => {
    expect(planBet({ ...base, horizon: 10 })).toBe(60);
  });

  it('clamp 上限 60 / 下限 5', () => {
    expect(planBet({ ...base, profitTarget: 2000 })).toBe(BASE_BET + MAX_EXTRA_BET);
    expect(planBet({ ...base, netSoFar: 199 })).toBe(BASE_BET);
  });

  it('返回值恒在 [BASE_BET, BASE_BET+MAX_EXTRA_BET]', () => {
    for (const p of [0, 0.3, 0.5, 0.6, 0.9, 1]) {
      for (const m of [2, 4, 6, 8, 10]) {
        for (const net of [-100, 0, 150, 250]) {
          const v = planBet({ hitProb: p, multiplier: m, profitTarget: 200, netSoFar: net });
          expect(v).toBeGreaterThanOrEqual(BASE_BET);
          expect(v).toBeLessThanOrEqual(BASE_BET + MAX_EXTRA_BET);
        }
      }
    }
  });
});
