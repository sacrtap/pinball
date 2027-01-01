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

export interface ForecastSampleRound {
  round: number;
  /** 单一确定阶段（代表性路径抽样，源自历史转移矩阵） */
  phase: ForecastPhase;
  multiplier: number;
  power: string;
  hitProb: number;
  bet: number;
  hit: boolean;
  reward: number;
  net: number;
  cumNet: number;
  reached: boolean;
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
  samplePath: ForecastSampleRound[];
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

interface PathCtx {
  horizon: number;
  profitTarget: number;
  netSoFar: number;
  startPhaseIdx: number;
  matrix: number[][] | null;
  multiplierDist: number[];
  powerDist: number[];
  pTable: number[][];
  posTable: number[][];
}

/** 单条路径前向模拟；record=true 记录逐局明细。rng 消费顺序：[阶段转移]→倍率→发力→命中 */
function runPath(
  rng: () => number,
  ctx: PathCtx,
  record: boolean,
): { finalNet: number; firstReach: number; rounds: ForecastSampleRound[] } {
  let phaseIdx = ctx.startPhaseIdx;
  let net = ctx.netSoFar;
  let firstReach = -1;
  const rounds: ForecastSampleRound[] = [];
  for (let t = 0; t < ctx.horizon; t += 1) {
    if (ctx.matrix) phaseIdx = sampleIndex(ctx.matrix[phaseIdx], rng);
    const mIdx = sampleIndex(ctx.multiplierDist, rng);
    const powerIdx = sampleIndex(ctx.powerDist, rng);
    const m = MULTIPLIERS[mIdx];
    const phase = FORECAST_PHASES[phaseIdx];
    const p = ctx.pTable[phaseIdx][mIdx];
    // 建议投珠按「目标拆解」逐局规划：以剩余局数均摊目标反解投入，随阶段/倍率/剩余局数变化。
    // 推演展示用净盈亏独立累计（见下），注码规划不随已实现盈亏塌缩成恒定保底，避免整列固定值。
    const bet = planBet({
      hitProb: p,
      multiplier: m,
      profitTarget: ctx.profitTarget,
      netSoFar: 0,
      horizon: ctx.horizon - t,
      phaseFactor: PHASE_BET_FACTOR[phase],
      posProb: ctx.posTable[phaseIdx][mIdx],
      degraded: false,
    });
    const hit = rng() < p;
    const reward = hit ? bet * m : 0;
    const roundNet = reward - bet;
    net += roundNet;
    if (firstReach < 0 && net >= ctx.profitTarget) firstReach = t + 1;
    if (record) {
      rounds.push({
        round: t + 1,
        phase,
        multiplier: m,
        power: POWER_LEVELS[powerIdx],
        hitProb: p,
        bet,
        hit,
        reward,
        net: roundNet,
        cumNet: net,
        reached: net >= ctx.profitTarget,
      });
    }
  }
  return { finalNet: net, firstReach, rounds };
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

  const seedStr = input.seed ?? `forecast:${arr.length}:${input.profitTarget}:${horizon}`;
  const ctx: PathCtx = {
    horizon,
    profitTarget: input.profitTarget,
    netSoFar: input.netSoFar,
    startPhaseIdx: PHASE_INDEX[startPhase],
    matrix,
    multiplierDist,
    powerDist,
    pTable,
    posTable,
  };

  // 第一遍：N 条路径取最终净盈亏分布（概率汇总 + 挑选典型路径）
  const rng = mulberry32(hashSeed(seedStr));
  const finalNet = new Array<number>(paths);
  const reachFirst = new Array<number>(paths).fill(-1);
  for (let k = 0; k < paths; k += 1) {
    const r = runPath(rng, ctx, false);
    finalNet[k] = r.finalNet;
    reachFirst[k] = r.firstReach;
  }

  // 选最终净盈亏最接近中位数的路径作为「典型情景」，确定性重放取逐局明细
  const medianFinal = quantile(finalNet, 0.5);
  let repIndex = 0;
  let bestDist = Infinity;
  for (let k = 0; k < paths; k += 1) {
    const d = Math.abs(finalNet[k] - medianFinal);
    if (d < bestDist) {
      bestDist = d;
      repIndex = k;
    }
  }
  const replayRng = mulberry32(hashSeed(seedStr));
  let samplePath: ForecastSampleRound[] = [];
  for (let k = 0; k <= repIndex; k += 1) {
    const r = runPath(replayRng, ctx, k === repIndex);
    if (k === repIndex) samplePath = r.rounds;
  }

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
    samplePath,
  };
}
