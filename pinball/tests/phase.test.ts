import { describe, expect, it } from 'vitest';
import { estimatePhase, estimateWinRateSeries, type PhaseRound } from '@/lib/predict/phase';
import { PHASE_WINDOW } from '@/lib/rules';

/** 构造最新在前的窗口：前 hits 条命中，每局亮灯 litCount 个 */
function makeRounds(
  n: number,
  hits: number,
  opts: { litCount?: number; multiplier?: number; power?: string } = {},
): PhaseRound[] {
  const { litCount = 3, multiplier = 2, power = 'mid' } = opts;
  return Array.from({ length: n }, (_, i) => ({
    hit: i < hits,
    litHoles: Array.from({ length: litCount }, (_, j) => j + 1),
    reward: i < hits ? 5 * multiplier : 0,
    totalBet: 5,
    power,
    multiplier,
  }));
}

describe('机台阶段统计估计', () => {
  it('配置中奖率 30% 且最近 20 局命中 15 局 → 吐分期', () => {
    const r = estimatePhase(makeRounds(20, 15), 30);
    expect(r.phase).toBe('payout');
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
    expect(r.sampleN).toBe(20);
    expect(r.baseline).toBeCloseTo(0.3, 6);
    expect(r.baselineSource).toBe('configured');
    expect(r.winRateNow).toBeGreaterThan(0.3);
    expect(r.winRateDelta).toBeCloseTo(r.winRateNow - 0.3, 6);
  });

  it('配置中奖率 50% 且最近 20 局仅命中 1 局 → 吃分期', () => {
    // 最新 19 局未中、最旧 1 局命中
    const r = estimatePhase([...makeRounds(19, 0), ...makeRounds(1, 1)], 50);
    expect(r.phase).toBe('swallow');
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
    expect(r.winRateNow).toBeLessThan(0.5);
    expect(r.gap).toBe(19);
    expect(r.signals.gap).toBeLessThan(0);
  });

  it('命中率接近基准 → 平衡期', () => {
    const r = estimatePhase(makeRounds(20, 6), 30);
    expect(r.phase).toBe('oscillation');
    expect(r.confidence).toBeLessThan(0.8);
  });

  it('窗口不足最小样本 → 样本不足', () => {
    const r = estimatePhase(makeRounds(5, 3), 30);
    expect(r.phase).toBe('insufficient');
    expect(r.confidence).toBe(0);
    expect(r.sampleN).toBe(5);
    expect(r.winRateNow).toBeGreaterThan(0.3);
  });

  it('未配置中奖率时以均匀盘面理论命中率（亮灯数/12）为基准', () => {
    const r = estimatePhase(makeRounds(20, 14, { litCount: 3 }), null);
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

  it('动态中奖率随最新结果实时升降', () => {
    const base = makeRounds(19, 10);
    const withHit = [makeRounds(1, 1)[0], ...base];
    const withMiss = [makeRounds(1, 0)[0], ...base];
    const hitRate = estimatePhase(withHit, 30).winRateNow;
    const missRate = estimatePhase(withMiss, 30).winRateNow;
    expect(hitRate).toBeGreaterThan(missRate);
    expect(estimatePhase([], 30).winRateNow).toBeCloseTo(0.3, 6);
  });

  it('逐局实时中奖率序列：初始值为配置中奖率，末点与 estimatePhase 一致', () => {
    const asc: PhaseRound[] = [
      { hit: false, litHoles: [1, 2, 3], reward: 0, totalBet: 5, power: 'mid', multiplier: 2 },
      { hit: true, litHoles: [1, 2, 3], reward: 10, totalBet: 5, power: 'mid', multiplier: 2 },
      { hit: true, litHoles: [1, 2, 3], reward: 10, totalBet: 5, power: 'mid', multiplier: 2 },
    ];
    const series = estimateWinRateSeries(asc, 30);
    expect(series).toHaveLength(4);
    expect(series[0]).toEqual({ round: 0, winRate: 0.3 });
    expect(series[1].winRate).toBeLessThan(0.3);
    expect(series[3].winRate).toBeGreaterThan(0.3);
    const desc = [...asc].reverse();
    expect(series[3].winRate).toBeCloseTo(estimatePhase(desc, 30).winRateNow, 10);
  });

  it('未配置中奖率时逐局序列与 estimatePhase 口径一致', () => {
    const asc: PhaseRound[] = makeRounds(12, 5, { litCount: 3 }).reverse();
    const series = estimateWinRateSeries(asc, null);
    expect(series[0].winRate).toBe(0);
    expect(series[series.length - 1].winRate).toBeCloseTo(
      estimatePhase([...asc].reverse(), null).winRateNow,
      10,
    );
  });

  it('旧局权重衰减：更早的未命中只轻微拉低本局中奖率', () => {
    const recentOnly = estimatePhase(makeRounds(20, 20), 30);
    const withOldMisses = estimatePhase([...makeRounds(20, 20), ...makeRounds(50, 0)], 30);
    expect(recentOnly.winRateNow).toBeGreaterThan(withOldMisses.winRateNow);
    expect(withOldMisses.winRateNow).toBeGreaterThan(0.4);
  });

  it('中奖间隔：同样命中率下长连败给出更负的间隔信号', () => {
    // 最新 12 局未中、更早 8 局命中（总 8/20）
    const longGap = estimatePhase([...makeRounds(12, 0), ...makeRounds(8, 8)], 40);
    // 最新 8 局命中、更早 12 局未中（总 8/20）
    const recentHits = estimatePhase(makeRounds(20, 8), 40);
    expect(longGap.gap).toBe(12);
    expect(recentHits.gap).toBe(0);
    expect(longGap.signals.gap).toBeLessThan(recentHits.signals.gap);
    expect(longGap.phase).not.toBe('payout');
  });

  it('倍率条件化：全高倍（1 灯）低命中率不误判吃分期', () => {
    // 10× 亮灯 1 个，20 局命中 2（10%）；配置 30% 按 1/3 亮灯比例条件化基准为 10%
    const r = estimatePhase(makeRounds(20, 2, { litCount: 1, multiplier: 10 }), 30);
    expect(r.baseline).toBeCloseTo(0.1, 6);
    expect(r.phase).toBe('oscillation');
  });

  it('回报/中奖珠数：命中集中在高倍局 → 回报信号为正；集中在低倍局 → 为负', () => {
    // 高倍局（10×，1 灯）10 局 + 低倍局（2×，5 灯）10 局，配置 30% → 条件化基准 0.3
    const highFirst = [
      ...makeRounds(10, 7, { litCount: 1, multiplier: 10 }),
      ...makeRounds(10, 0, { litCount: 5, multiplier: 2 }),
    ];
    const lowFirst = [
      ...makeRounds(10, 0, { litCount: 1, multiplier: 10 }),
      ...makeRounds(10, 6, { litCount: 5, multiplier: 2 }),
    ];
    const high = estimatePhase(highFirst, 30);
    const low = estimatePhase(lowFirst, 30);
    expect(high.signals.return).toBeGreaterThan(0.5);
    expect(low.signals.return).toBeLessThan(0);
  });

  it('按力度分组统计命中率与回报', () => {
    const r = estimatePhase(
      [...makeRounds(10, 8, { power: 'low' }), ...makeRounds(10, 2, { power: 'high' })],
      30,
    );
    const byPower = Object.fromEntries(r.powerStats.map((s) => [s.power, s]));
    expect(byPower.low.n).toBe(10);
    expect(byPower.low.hitRate).toBeCloseTo(0.8, 6);
    expect(byPower.high.n).toBe(10);
    expect(byPower.high.hitRate).toBeCloseTo(0.2, 6);
  });
});
