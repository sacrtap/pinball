import {
  FORECAST_LABEL_WINDOW,
  FORECAST_MIN_TRANSITIONS,
  HOLE_COUNT,
  LIT_COUNT,
  MULTIPLIERS,
  PHASE_BET_FACTOR,
  PHASE_HISTORY_WINDOW,
  PHASE_PRIOR_STRENGTH,
  PHASE_REFERENCE_LIT,
  PLAN_HORIZON,
  PLAN_PATHS,
  POWER_LEVELS,
  planBet,
} from '@/lib/rules';
import type { Multiplier, PowerLevel } from '@/lib/types';
import { mulberry32, hashSeed } from './bandit';
import { betaCdf, estimatePhase, type MachinePhase, type PhaseRound } from './phase';

/**
 * 盈利计划预测：基于历史波动的马尔可夫阶段转移 + 倍率/发力经验分布抽样的
 * 蒙特卡洛前向模拟。纯函数、可复现（同 seed）。统计估计，不构成未来保证。
 */

/** 参与转移/统计的三态（insufficient 不计入） */
export const FORECAST_PHASES = ['payout', 'swallow', 'oscillation'] as const;
export type ForecastPhase = (typeof FORECAST_PHASES)[number];

const PHASE_INDEX: Record<ForecastPhase, number> = { payout: 0, swallow: 1, oscillation: 2 };

function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}

function isForecastPhase(p: MachinePhase): p is ForecastPhase {
  return p === 'payout' || p === 'swallow' || p === 'oscillation';
}

/**
 * 滚动阶段标签序列（与机台页持续统计共用）。rounds 约定时间正序（旧→新）；
 * 每局用截至该局的最近 PHASE_HISTORY_WINDOW 局做 estimatePhase。最多回看 maxRounds 局控成本。
 */
export function phaseLabels(
  rounds: PhaseRound[],
  winProbability?: number | null,
  maxRounds = FORECAST_LABEL_WINDOW,
): MachinePhase[] {
  const arr = rounds.slice(Math.max(0, rounds.length - maxRounds));
  return arr.map((_, i) => {
    const from = Math.max(0, i + 1 - PHASE_HISTORY_WINDOW);
    const prefix = arr.slice(from, i + 1).reverse();
    return estimatePhase(prefix, winProbability).phase;
  });
}

export interface PhaseRun {
  phase: ForecastPhase;
  start: number;
  end: number;
  length: number;
}

/** 连续同阶段段（跳过 insufficient） */
export function phaseRuns(labels: MachinePhase[]): PhaseRun[] {
  const runs: PhaseRun[] = [];
  let i = 0;
  while (i < labels.length) {
    const phase = labels[i];
    if (!isForecastPhase(phase)) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < labels.length && labels[j] === phase) j += 1;
    runs.push({ phase, start: i, end: j - 1, length: j - i });
    i = j;
  }
  return runs;
}

export interface PhaseDuration {
  occurrences: number;
  totalRounds: number;
  avgLength: number;
  maxLength: number;
}

export interface PhaseDurationStats {
  phases: Record<ForecastPhase, PhaseDuration>;
  /** 当前（末尾）阶段已持续局数；末尾为 insufficient 时 0 */
  currentRunLength: number;
  currentPhase: MachinePhase;
}

/** 各阶段持续统计：出现次数 / 累计局数 / 平均持续 / 最长持续 */
export function phaseDurationStats(labels: MachinePhase[]): PhaseDurationStats {
  const runs = phaseRuns(labels);
  const phases = Object.fromEntries(
    FORECAST_PHASES.map((p) => {
      const rs = runs.filter((r) => r.phase === p);
      const totalRounds = rs.reduce((s, r) => s + r.length, 0);
      return [
        p,
        {
          occurrences: rs.length,
          totalRounds,
          avgLength: rs.length === 0 ? 0 : totalRounds / rs.length,
          maxLength: rs.reduce((s, r) => Math.max(s, r.length), 0),
        },
      ];
    }),
  ) as Record<ForecastPhase, PhaseDuration>;

  const currentPhase = labels.length ? labels[labels.length - 1] : 'insufficient';
  let currentRunLength = 0;
  if (isForecastPhase(currentPhase)) {
    for (let i = labels.length - 1; i >= 0 && labels[i] === currentPhase; i -= 1) currentRunLength += 1;
  }
  return { phases, currentRunLength, currentPhase };
}

/** 3×3 阶段转移矩阵（Laplace 平滑，行归一化）；转移样本不足返回 null */
export function transitionMatrix(labels: MachinePhase[]): { matrix: number[][] | null; n: number } {
  const counts = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let n = 0;
  for (let i = 0; i + 1 < labels.length; i += 1) {
    const a = labels[i];
    const b = labels[i + 1];
    if (isForecastPhase(a) && isForecastPhase(b)) {
      counts[PHASE_INDEX[a]][PHASE_INDEX[b]] += 1;
      n += 1;
    }
  }
  if (n < FORECAST_MIN_TRANSITIONS) return { matrix: null, n };
  const matrix = counts.map((row) => {
    const smoothed = row.map((c) => c + 1);
    const total = smoothed.reduce((s, x) => s + x, 0);
    return smoothed.map((x) => x / total);
  });
  return { matrix, n };
}

export interface PhaseHitRate {
  p: number;
  a: number;
  b: number;
}

/** 各阶段平滑 Beta 命中率（先验 toward 配置/经验 p0）。rounds 与 labels 对齐（同长度） */
export function phaseHitRates(
  rounds: PhaseRound[],
  labels: MachinePhase[],
  winProbability?: number | null,
): Record<ForecastPhase, PhaseHitRate> {
  const overallN = rounds.length;
  const overallHits = rounds.filter((r) => r.hit).length;
  const configured = typeof winProbability === 'number' && Number.isFinite(winProbability);
  const p0 = configured
    ? clamp(winProbability! / 100, 0, 1)
    : overallN === 0
      ? 1 / HOLE_COUNT
      : overallHits / overallN;
  const kappa = PHASE_PRIOR_STRENGTH;

  const acc = Object.fromEntries(FORECAST_PHASES.map((p) => [p, { n: 0, hits: 0 }])) as Record<
    ForecastPhase,
    { n: number; hits: number }
  >;
  for (let i = 0; i < labels.length && i < rounds.length; i += 1) {
    const phase = labels[i];
    if (!isForecastPhase(phase)) continue;
    acc[phase].n += 1;
    if (rounds[i].hit) acc[phase].hits += 1;
  }

  return Object.fromEntries(
    FORECAST_PHASES.map((p) => {
      const { n, hits } = acc[p];
      const a = Math.max(kappa * p0 + hits, 1e-6);
      const b = Math.max(kappa * (1 - p0) + (n - hits), 1e-6);
      return [p, { p: a / (a + b), a, b }];
    }),
  ) as Record<ForecastPhase, PhaseHitRate>;
}

/** 经验分类分布（Laplace 平滑），返回与 categories 对齐的概率 */
export function categoricalDist<T extends string | number>(values: T[], categories: readonly T[]): number[] {
  const counts = categories.map((c) => values.filter((v) => v === c).length + 1);
  const total = counts.reduce((s, x) => s + x, 0);
  return counts.map((x) => x / total);
}

/** 按概率抽样下标 */
function sampleIndex(probs: number[], rng: () => number): number {
  const u = rng();
  let acc = 0;
  for (let i = 0; i < probs.length; i += 1) {
    acc += probs[i];
    if (u < acc) return i;
  }
  return probs.length - 1;
}

/** nearest-rank 分位数 */
function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.ceil(q * sorted.length) - 1, 0, sorted.length - 1);
  return sorted[idx];
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((s, x) => s + x, 0) / values.length;
}

export interface ForecastRound {
  round: number;
  phaseProbs: Record<ForecastPhase, number>;
  hitProb: number;
  bet: number;
  expectedNet: number;
  cumP10: number;
  cumP50: number;
  cumP90: number;
}

export interface ForecastResult {
  horizon: number;
  paths: number;
  degraded: boolean;
  sampleN: number;
  transitionN: number;
  currentPhase: MachinePhase;
  profitTarget: number;
  netSoFar: number;
  phaseHitRates: Record<ForecastPhase, number>;
  multiplierDist: Record<number, number>;
  summary: {
    p10: number;
    p50: number;
    p90: number;
    reachProb: number;
    expectedRoundsToTarget: number | null;
  };
  rounds: ForecastRound[];
}

export interface ForecastInput {
  rounds: PhaseRound[];
  winProbability?: number | null;
  profitTarget: number;
  netSoFar: number;
  horizon?: number;
  paths?: number;
  seed?: string;
}

/** 蒙特卡洛前向模拟：阶段转移 + 倍率/发力抽样 + 逐局动态 planBet */
export function simulateForecast(input: ForecastInput): ForecastResult {
  const horizon = input.horizon ?? PLAN_HORIZON;
  const paths = input.paths ?? PLAN_PATHS;
  const labels = phaseLabels(input.rounds, input.winProbability);
  const arr = input.rounds.slice(input.rounds.length - labels.length);
  const { matrix, n: transitionN } = transitionMatrix(labels);
  const degraded = matrix === null;
  const rates = phaseHitRates(arr, labels, input.winProbability);

  const lastPhase = labels.length ? labels[labels.length - 1] : 'insufficient';
  const startPhase: ForecastPhase = isForecastPhase(lastPhase) ? lastPhase : 'oscillation';

  const multiplierDist = categoricalDist(
    arr.map((r) => (r.multiplier ?? 2) as Multiplier),
    MULTIPLIERS,
  );
  const powerDist = categoricalDist(
    arr.map((r) => (r.power ?? 'mid') as PowerLevel),
    POWER_LEVELS,
  );

  // 预计算 (阶段×倍率) 的中奖概率与正期望置信度，避免每步重复 betaCdf
  const pTable = FORECAST_PHASES.map((p) =>
    MULTIPLIERS.map((m) => clamp((rates[p].p * LIT_COUNT[m]) / PHASE_REFERENCE_LIT, 0, 1)),
  );
  const posTable = FORECAST_PHASES.map((p) =>
    MULTIPLIERS.map((m) => 1 - betaCdf(1 / m, rates[p].a, rates[p].b)),
  );

  const rng = mulberry32(hashSeed(input.seed ?? `forecast:${arr.length}:${input.profitTarget}:${horizon}`));

  const phaseCounts: number[][] = Array.from({ length: horizon }, () => [0, 0, 0]);
  const bets: number[][] = Array.from({ length: horizon }, () => new Array<number>(paths));
  const ps: number[][] = Array.from({ length: horizon }, () => new Array<number>(paths));
  const roundNets: number[][] = Array.from({ length: horizon }, () => new Array<number>(paths));
  const cumNets: number[][] = Array.from({ length: horizon }, () => new Array<number>(paths));
  const finalNet = new Array<number>(paths);
  const reachFirst = new Array<number>(paths).fill(-1);

  for (let path = 0; path < paths; path += 1) {
    let phaseIdx = PHASE_INDEX[startPhase];
    let net = input.netSoFar;
    for (let t = 0; t < horizon; t += 1) {
      if (matrix) phaseIdx = sampleIndex(matrix[phaseIdx], rng);
      const mIdx = sampleIndex(multiplierDist, rng);
      sampleIndex(powerDist, rng); // 发力按历史分布抽样（中奖概率为机台级口径，此处仅体现分布）
      const m = MULTIPLIERS[mIdx];
      const p = pTable[phaseIdx][mIdx];
      const bet = planBet({
        hitProb: p,
        multiplier: m,
        profitTarget: input.profitTarget,
        netSoFar: net,
        horizon: horizon - t,
        phaseFactor: PHASE_BET_FACTOR[FORECAST_PHASES[phaseIdx]],
        posProb: posTable[phaseIdx][mIdx],
        degraded,
      });
      const hit = rng() < p;
      const roundNet = (hit ? bet * m : 0) - bet;
      net += roundNet;
      phaseCounts[t][phaseIdx] += 1;
      bets[t][path] = bet;
      ps[t][path] = p;
      roundNets[t][path] = roundNet;
      cumNets[t][path] = net;
      if (reachFirst[path] < 0 && net >= input.profitTarget) reachFirst[path] = t + 1;
    }
    finalNet[path] = net;
  }

  const rounds: ForecastRound[] = Array.from({ length: horizon }, (_, t) => ({
    round: t + 1,
    phaseProbs: {
      payout: phaseCounts[t][0] / paths,
      swallow: phaseCounts[t][1] / paths,
      oscillation: phaseCounts[t][2] / paths,
    },
    hitProb: quantile(ps[t], 0.5),
    bet: quantile(bets[t], 0.5),
    expectedNet: mean(roundNets[t]),
    cumP10: quantile(cumNets[t], 0.1),
    cumP50: quantile(cumNets[t], 0.5),
    cumP90: quantile(cumNets[t], 0.9),
  }));

  const reached = reachFirst.filter((x) => x > 0);
  return {
    horizon,
    paths,
    degraded,
    sampleN: arr.length,
    transitionN,
    currentPhase: lastPhase,
    profitTarget: input.profitTarget,
    netSoFar: input.netSoFar,
    phaseHitRates: {
      payout: rates.payout.p,
      swallow: rates.swallow.p,
      oscillation: rates.oscillation.p,
    },
    multiplierDist: Object.fromEntries(MULTIPLIERS.map((m, i) => [m, multiplierDist[i]])),
    summary: {
      p10: quantile(finalNet, 0.1),
      p50: quantile(finalNet, 0.5),
      p90: quantile(finalNet, 0.9),
      reachProb: finalNet.filter((x) => x >= input.profitTarget).length / paths,
      expectedRoundsToTarget: reached.length === 0 ? null : mean(reached),
    },
    rounds,
  };
}
