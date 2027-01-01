import { describe, it, expect } from 'vitest';
import {
  phaseLabels,
  phaseRuns,
  phaseDurationStats,
  transitionMatrix,
  categoricalDist,
  simulateForecast,
  FORECAST_PHASES,
} from '@/lib/predict/forecast';
import type { PhaseRound } from '@/lib/predict/phase';
import { mulberry32, hashSeed } from '@/lib/predict/bandit';
import { BASE_BET, MAX_EXTRA_BET, MULTIPLIERS, FORECAST_MIN_TRANSITIONS } from '@/lib/rules';

/** 合成历史：前 40 局高命中（吐分），后 40 局低命中（吃分），制造阶段转移 */
function syntheticRounds(): PhaseRound[] {
  const rng = mulberry32(hashSeed('forecast-test'));
  const rounds: PhaseRound[] = [];
  for (let i = 0; i < 80; i += 1) {
    const p = i < 40 ? 0.75 : 0.2;
    const hit = rng() < p;
    rounds.push({
      hit,
      litHoles: [1, 2, 3],
      multiplier: 6,
      power: 'mid',
      totalBet: 5,
      reward: hit ? 30 : 0,
    });
  }
  return rounds;
}

describe('phaseLabels / phaseRuns / phaseDurationStats', () => {
  it('标签长度 = min(历史局数, 回看上限)；前段样本不足为 insufficient', () => {
    const rounds = syntheticRounds();
    const labels = phaseLabels(rounds, null);
    expect(labels.length).toBe(rounds.length);
    expect(labels[0]).toBe('insufficient');
    expect(phaseLabels(rounds, null, 30).length).toBe(30);
  });

  it('连续同阶段切分为段（跳过 insufficient）', () => {
    const labels = ['insufficient', 'payout', 'payout', 'swallow', 'oscillation', 'oscillation', 'oscillation'] as const;
    const runs = phaseRuns([...labels]);
    expect(runs).toEqual([
      { phase: 'payout', start: 1, end: 2, length: 2 },
      { phase: 'swallow', start: 3, end: 3, length: 1 },
      { phase: 'oscillation', start: 4, end: 6, length: 3 },
    ]);
  });

  it('各阶段持续统计与当前阶段持续局数', () => {
    const labels = ['insufficient', 'payout', 'payout', 'swallow', 'oscillation', 'oscillation', 'oscillation'] as const;
    const stats = phaseDurationStats([...labels]);
    expect(stats.phases.payout).toEqual({ occurrences: 1, totalRounds: 2, avgLength: 2, maxLength: 2 });
    expect(stats.phases.swallow).toEqual({ occurrences: 1, totalRounds: 1, avgLength: 1, maxLength: 1 });
    expect(stats.phases.oscillation).toEqual({ occurrences: 1, totalRounds: 3, avgLength: 3, maxLength: 3 });
    expect(stats.currentPhase).toBe('oscillation');
    expect(stats.currentRunLength).toBe(3);
  });

  it('末尾为 insufficient 时当前持续局数为 0', () => {
    const stats = phaseDurationStats(['payout', 'payout', 'insufficient']);
    expect(stats.currentRunLength).toBe(0);
  });
});

describe('transitionMatrix', () => {
  it('样本不足返回 null', () => {
    expect(transitionMatrix(['insufficient', 'insufficient']).matrix).toBeNull();
    expect(transitionMatrix(['payout', 'swallow']).n).toBeLessThan(FORECAST_MIN_TRANSITIONS);
  });

  it('足量转移 → 3×3 行归一化矩阵', () => {
    const labels: ('payout' | 'swallow')[] = [];
    for (let i = 0; i < 40; i += 1) labels.push(i % 2 === 0 ? 'payout' : 'swallow');
    const { matrix, n } = transitionMatrix(labels);
    expect(n).toBe(39);
    expect(matrix).not.toBeNull();
    expect(matrix!.length).toBe(3);
    for (const row of matrix!) {
      expect(row.length).toBe(3);
      expect(row.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6);
    }
  });
});

describe('categoricalDist', () => {
  it('Laplace 平滑概率和为 1 且各项 > 0', () => {
    const probs = categoricalDist([2, 2, 4], MULTIPLIERS);
    expect(probs.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6);
    for (const p of probs) expect(p).toBeGreaterThan(0);
  });
});

describe('simulateForecast 蒙特卡洛预测', () => {
  const input = { rounds: syntheticRounds(), winProbability: null, profitTarget: 200, netSoFar: 0 };

  it('同 seed 严格可复现', () => {
    const a = simulateForecast({ ...input, seed: 's1' });
    const b = simulateForecast({ ...input, seed: 's1' });
    expect(a).toEqual(b);
  });

  it('horizon 决定预测局数', () => {
    const r = simulateForecast({ ...input, horizon: 5, seed: 's2' });
    expect(r.samplePath.length).toBe(5);
    expect(r.horizon).toBe(5);
  });

  it('空历史降级为静态推演，结构完整', () => {
    const r = simulateForecast({ rounds: [], profitTarget: 200, netSoFar: 0, seed: 's3' });
    expect(r.degraded).toBe(true);
    expect(r.sampleN).toBe(0);
    expect(r.samplePath.length).toBe(20);
  });

  it('足量历史不降级，单阶段路径合法且逐局变化', () => {
    const r = simulateForecast({ ...input, seed: 's4' });
    expect(r.degraded).toBe(false);
    expect(r.transitionN).toBeGreaterThanOrEqual(FORECAST_MIN_TRANSITIONS);
    expect(r.samplePath.length).toBe(r.horizon);
    let cum = r.netSoFar;
    for (const round of r.samplePath) {
      expect(FORECAST_PHASES).toContain(round.phase);
      expect(MULTIPLIERS).toContain(round.multiplier);
      expect(round.bet).toBeGreaterThanOrEqual(BASE_BET);
      expect(round.bet).toBeLessThanOrEqual(BASE_BET + MAX_EXTRA_BET);
      expect(round.hitProb).toBeGreaterThanOrEqual(0);
      expect(round.hitProb).toBeLessThanOrEqual(1);
      expect(round.net).toBe((round.hit ? round.bet * round.multiplier : 0) - round.bet);
      cum += round.net;
      expect(round.cumNet).toBe(cum);
    }
    // 代表性路径应逐局变化（倍率非恒定），而非固定值
    expect(new Set(r.samplePath.map((x) => x.multiplier)).size).toBeGreaterThan(1);
    expect(r.summary.p10).toBeLessThanOrEqual(r.summary.p50);
    expect(r.summary.p50).toBeLessThanOrEqual(r.summary.p90);
    expect(r.summary.reachProb).toBeGreaterThanOrEqual(0);
    expect(r.summary.reachProb).toBeLessThanOrEqual(1);
  });

  it('极高目标达标概率为 0', () => {
    const r = simulateForecast({ ...input, profitTarget: 1_000_000, seed: 's5' });
    expect(r.summary.reachProb).toBe(0);
    expect(r.summary.expectedRoundsToTarget).toBeNull();
  });
});
