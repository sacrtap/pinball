import {
  HOLE_COUNT,
  PHASE_CONFIDENCE_THRESHOLD,
  PHASE_DELTA,
  PHASE_MIN_SAMPLE,
  PHASE_PRIOR_STRENGTH,
  PHASE_WINDOW,
} from '@/lib/rules';

/**
 * 机台阶段统计估计（纯函数）：
 * 以最近 PHASE_WINDOW 局命中率对比基准每局中奖率（机台配置每局中奖率 / 均匀盘面理论命中率），
 * 用 Beta-Binomial 后验判定吐珠 / 吞珠 / 震荡。仅作统计估计，不代表机台内部状态或未来结果。
 */

export type MachinePhase = 'payout' | 'swallow' | 'oscillation' | 'insufficient';

export const PHASE_LABEL: Record<MachinePhase, string> = {
  payout: '吐珠期',
  swallow: '吞珠期',
  oscillation: '震荡期',
  insufficient: '样本不足',
};

export interface PhaseRound {
  hit: boolean;
  litHoles: number[];
  reward?: number | null;
  totalBet?: number | null;
}

export interface PhaseEstimate {
  phase: MachinePhase;
  /** 判定方向的置信度（0–1）；样本不足为 0 */
  confidence: number;
  /** 窗口内实际样本数 */
  sampleN: number;
  windowN: number;
  /** 基准命中概率（0–1） */
  baseline: number;
  baselineSource: 'configured' | 'uniform';
  /** 窗口命中率（0–1） */
  hitRate: number;
  /** 窗口回报率 Σreward / ΣtotalBet */
  returnRate: number;
  payoutProb: number;
  swallowProb: number;
}

/** Lanczos 近似 logΓ(x) */
function logGamma(x: number): number {
  const cof = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j += 1) ser += cof[j] / (x + j + 1);
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** 不完全 Beta 连分数（Numerical Recipes betacf） */
function betaContinuedFraction(x: number, a: number, b: number): number {
  const MAX_IT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_IT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** 正则化不完全 Beta I_x(a, b)，即 Beta(a, b) 的 CDF */
function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (bt * betaContinuedFraction(1 - x, b, a)) / b;
}

/**
 * 估计当前阶段。rounds 约定按时间倒序（最新在前）；只取最近 PHASE_WINDOW 局。
 * winProbability 为机台配置的每局中奖率（百分数 0–100，null 表示未配置）。
 */
export function estimatePhase(
  rounds: PhaseRound[],
  winProbability?: number | null,
): PhaseEstimate {
  const window = rounds.slice(0, PHASE_WINDOW);
  const n = window.length;
  const hits = window.filter((r) => r.hit).length;
  const hitRate = n === 0 ? 0 : hits / n;
  const totalBet = window.reduce((s, r) => s + (r.totalBet ?? 0), 0);
  const totalReward = window.reduce((s, r) => s + (r.reward ?? 0), 0);
  const returnRate = totalBet === 0 ? 0 : totalReward / totalBet;

  const configured = typeof winProbability === 'number' && Number.isFinite(winProbability);
  const uniformMean =
    n === 0 ? 0 : window.reduce((s, r) => s + r.litHoles.length / HOLE_COUNT, 0) / n;
  const baseline = configured
    ? Math.min(1, Math.max(0, winProbability / 100))
    : uniformMean;
  const baselineSource: PhaseEstimate['baselineSource'] = configured ? 'configured' : 'uniform';

  if (n < PHASE_MIN_SAMPLE) {
    return {
      phase: 'insufficient',
      confidence: 0,
      sampleN: n,
      windowN: PHASE_WINDOW,
      baseline,
      baselineSource,
      hitRate,
      returnRate,
      payoutProb: 0,
      swallowProb: 0,
    };
  }

  const kappa = PHASE_PRIOR_STRENGTH;
  // a/b 下限避免 p0=0 或 1 时出现退化 Beta(0, ·)
  const a = Math.max(kappa * baseline + hits, 1e-6);
  const b = Math.max(kappa * (1 - baseline) + (n - hits), 1e-6);
  const upper = baseline + PHASE_DELTA;
  const lower = baseline - PHASE_DELTA;
  const payoutProb = upper >= 1 ? 0 : 1 - betaCdf(upper, a, b);
  const swallowProb = lower <= 0 ? 0 : betaCdf(lower, a, b);

  let phase: MachinePhase = 'oscillation';
  if (payoutProb >= PHASE_CONFIDENCE_THRESHOLD) phase = 'payout';
  else if (swallowProb >= PHASE_CONFIDENCE_THRESHOLD) phase = 'swallow';

  const confidence =
    phase === 'payout'
      ? payoutProb
      : phase === 'swallow'
        ? swallowProb
        : Math.max(payoutProb, swallowProb);

  return {
    phase,
    confidence,
    sampleN: n,
    windowN: PHASE_WINDOW,
    baseline,
    baselineSource,
    hitRate,
    returnRate,
    payoutProb,
    swallowProb,
  };
}
