import { describe, expect, it } from 'vitest';
import { estimatePhase, type PhaseRound } from '@/lib/predict/phase';
import { PHASE_WINDOW } from '@/lib/rules';

/** 构造最新在前的窗口：前 hits 条命中，每局亮灯 litCount 个 */
function makeRounds(n: number, hits: number, litCount = 3): PhaseRound[] {
  return Array.from({ length: n }, (_, i) => ({
    hit: i < hits,
    litHoles: Array.from({ length: litCount }, (_, j) => j + 1),
    reward: i < hits ? 10 : 0,
    totalBet: 5,
  }));
}

describe('机台阶段统计估计', () => {
  it('配置中奖率 30% 且最近 20 局命中 15 局 → 吐珠期', () => {
    const r = estimatePhase(makeRounds(20, 15), 30);
    expect(r.phase).toBe('payout');
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
    expect(r.sampleN).toBe(20);
    expect(r.baseline).toBeCloseTo(0.3, 6);
    expect(r.baselineSource).toBe('configured');
  });

  it('配置中奖率 50% 且最近 20 局仅命中 1 局 → 吞珠期', () => {
    const r = estimatePhase(makeRounds(20, 1), 50);
    expect(r.phase).toBe('swallow');
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('命中率接近基准 → 震荡期', () => {
    const r = estimatePhase(makeRounds(20, 6), 30);
    expect(r.phase).toBe('oscillation');
    expect(r.confidence).toBeLessThan(0.8);
  });

  it('窗口不足最小样本 → 样本不足', () => {
    const r = estimatePhase(makeRounds(5, 3), 30);
    expect(r.phase).toBe('insufficient');
    expect(r.confidence).toBe(0);
    expect(r.sampleN).toBe(5);
  });

  it('未配置中奖率时以均匀盘面理论命中率（亮灯数/12）为基准', () => {
    const r = estimatePhase(makeRounds(20, 14, 3), null);
    expect(r.baselineSource).toBe('uniform');
    expect(r.baseline).toBeCloseTo(3 / 12, 6);
    expect(r.phase).toBe('payout');
  });

  it('0% 与 100% 边界不产生退化结果', () => {
    expect(estimatePhase(makeRounds(20, 0), 0).phase).toBe('oscillation');
    expect(estimatePhase(makeRounds(20, 15), 0).phase).toBe('payout');
    expect(estimatePhase(makeRounds(20, 20), 100).phase).toBe('oscillation');
    expect(estimatePhase(makeRounds(20, 10), 100).phase).toBe('swallow');
  });

  it('只统计最近 PHASE_WINDOW 局', () => {
    const recent = makeRounds(PHASE_WINDOW, 15);
    const old = makeRounds(5, 0);
    const r = estimatePhase([...recent, ...old], 30);
    expect(r.sampleN).toBe(PHASE_WINDOW);
    expect(r.hitRate).toBeCloseTo(15 / PHASE_WINDOW, 6);
  });
});
