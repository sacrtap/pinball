import {
  HOLE_COUNT,
  PHASE_DECAY_HALF_LIFE,
  PHASE_DELTA,
  PHASE_HISTORY_WINDOW,
  PHASE_LOGIT_K,
  PHASE_MIN_SAMPLE,
  PHASE_PRIOR_STRENGTH,
  PHASE_REFERENCE_LIT,
  PHASE_SCORE_THRESHOLD,
  PHASE_W_GAP,
  PHASE_W_HIT,
  PHASE_W_RETURN,
  PHASE_WINDOW,
} from '@/lib/rules';

/**
 * 机台阶段统计估计（纯函数）：
 * - 动态本局中奖率：以初始每局中奖率为先验，对历史命中做指数衰减 Beta-Binomial 更新。
 * - 阶段：结合最近 PHASE_WINDOW 局条件化命中率、中奖间隔、回报率（中奖珠数）融合判定
 *   吐分期 / 吃分期 / 平衡期。仅作统计估计，不代表机台内部状态或未来结果。
 */

export type MachinePhase = 'payout' | 'swallow' | 'oscillation' | 'insufficient';

export const PHASE_LABEL: Record<MachinePhase, string> = {
  payout: '吐分期',
  swallow: '吃分期',
  oscillation: '平衡期',
  insufficient: '样本不足',
};

export interface PhaseRound {
  hit: boolean;
  litHoles: number[];
  reward?: number | null;
  totalBet?: number | null;
  power?: string | null;
  multiplier?: number | null;
}

export interface PowerStat {
  power: string;
  n: number;
  hits: number;
  hitRate: number;
  returnRate: number;
}

export interface PhaseEstimate {
  phase: MachinePhase;
  /** 判定方向的置信度（0–1）；样本不足为 0 */
  confidence: number;
  /** 窗口内实际样本数 */
  sampleN: number;
  windowN: number;
  /** 条件化后的窗口基准每局中奖率（0–1） */
  baseline: number;
  baselineSource: 'configured' | 'uniform';
  /** 窗口命中率（0–1） */
  hitRate: number;
  /** 窗口回报率 Σreward / ΣtotalBet */
  returnRate: number;
  payoutProb: number;
  swallowProb: number;
  /** 动态本局中奖率（0–1，指数衰减 Beta-Binomial 后验均值） */
  winRateNow: number;
  /** 初始每局中奖率基准（0–1） */
  winRateInitial: number;
  winRateDelta: number;
  /** 动态中奖率的衰减有效样本量 */
  winRateEffectiveN: number;
  /** 当前连续未中奖局数 */
  gap: number;
  /** 窗口内平均中奖间隔（局）；命中不足两次为 null */
  avgGap: number | null;
  /** 理论期望回报率（按条件化命中概率与倍率） */
  returnExpectation: number;
  signals: { hit: number; gap: number; return: number };
  powerStats: PowerStat[];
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
export function betaCdf(x: number, a: number, b: number): number {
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

function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}

/** 指数衰减 Beta-Binomial 后验均值（history 约定最新在前） */
function dynamicWinRate(history: PhaseRound[], p0: number): { winRate: number; effectiveN: number } {
  const lambda = Math.pow(0.5, 1 / PHASE_DECAY_HALF_LIFE);
  let weightedHits = 0;
  let weightedMisses = 0;
  let effectiveN = 0;
  for (let t = 0; t < history.length; t += 1) {
    const w = Math.pow(lambda, t);
    effectiveN += w;
    if (history[t].hit) weightedHits += w;
    else weightedMisses += w;
  }
  const alphaDyn = Math.max(PHASE_PRIOR_STRENGTH * p0 + weightedHits, 1e-6);
  const betaDyn = Math.max(PHASE_PRIOR_STRENGTH * (1 - p0) + weightedMisses, 1e-6);
  return { winRate: alphaDyn / (alphaDyn + betaDyn), effectiveN };
}

/**
 * 估计当前阶段。rounds 约定按时间倒序（最新在前）；阶段取最近 PHASE_WINDOW 局，
 * 动态中奖率与连败取最近 PHASE_HISTORY_WINDOW 局。
 * winProbability 为机台配置的每局中奖率（百分数 0–100，null 表示未配置）。
 */
export function estimatePhase(
  rounds: PhaseRound[],
  winProbability?: number | null,
): PhaseEstimate {
  const window = rounds.slice(0, PHASE_WINDOW);
  const history = rounds.slice(0, PHASE_HISTORY_WINDOW);
  const n = window.length;
  const hits = window.filter((r) => r.hit).length;
  const hitRate = n === 0 ? 0 : hits / n;
  const totalBet = window.reduce((s, r) => s + (r.totalBet ?? 0), 0);
  const totalReward = window.reduce((s, r) => s + (r.reward ?? 0), 0);
  const returnRate = totalBet === 0 ? 0 : totalReward / totalBet;

  const configured = typeof winProbability === 'number' && Number.isFinite(winProbability);
  const uniformMean =
    n === 0 ? 0 : window.reduce((s, r) => s + r.litHoles.length / HOLE_COUNT, 0) / n;
  const p0 = configured ? clamp(winProbability! / 100, 0, 1) : uniformMean;
  const baselineSource: PhaseEstimate['baselineSource'] = configured ? 'configured' : 'uniform';

  // 动态本局中奖率：指数衰减 Beta-Binomial 后验均值（先验 κ·p0）
  const { winRate: winRateNow, effectiveN } = dynamicWinRate(history, p0);

  // 条件化基准：按每局亮灯数调整期望命中概率（倍率 → 亮灯数 → 命中难度）
  const condP = (r: PhaseRound): number => {
    const lit = r.litHoles.length;
    const p = configured ? p0 * (lit / PHASE_REFERENCE_LIT) : lit / HOLE_COUNT;
    return clamp(p, 0, 1);
  };
  const baseline = n === 0 ? p0 : window.reduce((s, r) => s + condP(r), 0) / n;

  // 当前连续未中奖局数（可跨出窗口）
  let gap = 0;
  for (const r of history) {
    if (r.hit) break;
    gap += 1;
  }

  // 窗口内平均中奖间隔（相邻命中局的序号差，含命中局）
  const hitIdx = window.map((r, i) => (r.hit ? i : -1)).filter((i) => i >= 0);
  const avgGap =
    hitIdx.length >= 2
      ? hitIdx.slice(1).reduce((s, idx, k) => s + (idx - hitIdx[k]), 0) / (hitIdx.length - 1)
      : null;

  // 理论期望回报率：Σ(p_i · multiplier_i · totalBet_i) / ΣtotalBet
  const returnExpectation =
    totalBet === 0
      ? 0
      : window.reduce((s, r) => s + condP(r) * (r.multiplier ?? 2) * (r.totalBet ?? 0), 0) /
        totalBet;

  // 按力度分组统计（诊断展示，不进入 score）
  const powerMap = new Map<string, { n: number; hits: number; bet: number; reward: number }>();
  for (const r of window) {
    if (!r.power) continue;
    const e = powerMap.get(r.power) ?? { n: 0, hits: 0, bet: 0, reward: 0 };
    e.n += 1;
    if (r.hit) e.hits += 1;
    e.bet += r.totalBet ?? 0;
    e.reward += r.reward ?? 0;
    powerMap.set(r.power, e);
  }
  const powerStats: PowerStat[] = [...powerMap.entries()].map(([power, e]) => ({
    power,
    n: e.n,
    hits: e.hits,
    hitRate: e.hits / e.n,
    returnRate: e.bet === 0 ? 0 : e.reward / e.bet,
  }));

  const winRateInitial = p0;
  const winRateDelta = winRateNow - p0;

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
      winRateNow,
      winRateInitial,
      winRateDelta,
      winRateEffectiveN: effectiveN,
      gap,
      avgGap,
      returnExpectation,
      signals: { hit: 0, gap: 0, return: 0 },
      powerStats,
    };
  }

  // 信号 1：条件化命中率（Beta-Binomial 后验偏离）
  const kappa = PHASE_PRIOR_STRENGTH;
  const a = Math.max(kappa * baseline + hits, 1e-6);
  const b = Math.max(kappa * (1 - baseline) + (n - hits), 1e-6);
  const upper = baseline + PHASE_DELTA;
  const lower = baseline - PHASE_DELTA;
  const pHigh = upper >= 1 ? 0 : 1 - betaCdf(upper, a, b);
  const pLow = lower <= 0 ? 0 : betaCdf(lower, a, b);
  const sHit = clamp(pHigh, 0, 1) - clamp(pLow, 0, 1);

  // 信号 2：中奖间隔（当前连败在基准下的尾部概率，越小越像吃分）
  const pTail = Math.pow(1 - baseline, gap);
  const sGap = -clamp(Math.log(Math.max(pTail, 1e-12)) / Math.log(0.05), 0, 1);

  // 信号 3：回报率 / 中奖珠数（相对理论期望的偏离）
  const sReturn =
    returnExpectation <= 1e-9
      ? 0
      : clamp((returnRate - returnExpectation) / returnExpectation, -1, 1);

  const score = PHASE_W_HIT * sHit + PHASE_W_GAP * sGap + PHASE_W_RETURN * sReturn;
  const payoutProb = 1 / (1 + Math.exp(-PHASE_LOGIT_K * score));
  const swallowProb = 1 / (1 + Math.exp(PHASE_LOGIT_K * score));

  let phase: MachinePhase = 'oscillation';
  if (score > PHASE_SCORE_THRESHOLD) phase = 'payout';
  else if (score < -PHASE_SCORE_THRESHOLD) phase = 'swallow';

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
    winRateNow,
    winRateInitial,
    winRateDelta,
    winRateEffectiveN: effectiveN,
    gap,
    avgGap,
    returnExpectation,
    signals: { hit: sHit, gap: sGap, return: sReturn },
    powerStats,
  };
}

export interface WinRatePoint {
  /** 0 = 初始值，1..N = 第 N 局录入后 */
  round: number;
  /** 实时本局中奖率（0–1） */
  winRate: number;
}

/**
 * 逐局实时中奖率序列（用于变化曲线）。
 * rounds 约定按时间正序（旧→新）；返回包含 round=0 初始值，之后每局一个点。
 * 每个点的计算口径与 estimatePhase 的 winRateNow 一致。
 */
export function estimateWinRateSeries(
  rounds: PhaseRound[],
  winProbability?: number | null,
): WinRatePoint[] {
  const configured = typeof winProbability === 'number' && Number.isFinite(winProbability);
  const base = configured ? clamp(winProbability! / 100, 0, 1) : 0;
  const points: WinRatePoint[] = [{ round: 0, winRate: base }];
  for (let i = 0; i < rounds.length; i += 1) {
    const window = rounds.slice(Math.max(0, i + 1 - PHASE_WINDOW), i + 1);
    const p0 = configured
      ? base
      : window.reduce((s, r) => s + r.litHoles.length / HOLE_COUNT, 0) / window.length;
    const history = rounds.slice(Math.max(0, i + 1 - PHASE_HISTORY_WINDOW), i + 1).reverse();
    points.push({ round: i + 1, winRate: dynamicWinRate(history, p0).winRate });
  }
  return points;
}
