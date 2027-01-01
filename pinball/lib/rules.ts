/**
 * 业务规则常量与纯函数 —— 全栈单一来源。
 * 严禁在组件/路由内重复字面量；规则变更只改此处。
 */

/** 物理洞口数（PRD §1.1：图像分析纠正为 12） */
export const HOLE_COUNT = 12;

/** 倍率池 */
export const MULTIPLIERS = [2, 4, 6, 8, 10] as const;

/** 倍率 → 亮灯通道数映射（2×:5 / 4×:4 / 6×:3 / 8×:2 / 10×:1） */
export const LIT_COUNT: Record<Multiplier, number> = {
  2: 5,
  4: 4,
  6: 3,
  8: 2,
  10: 1,
};

/** 默认投入（基础珠数） */
export const BASE_BET = 5;

/** 解锁推荐的样本门槛（局数） */
export const SAMPLE_THRESHOLD = 10;

/** 单局奖励达到该珠数出 1 张积分卡 */
export const CARD_THRESHOLD = 30;

/** 积分卡持有上限 */
export const CARD_MAX = 5;

/** 发力档位 */
export const POWER_LEVELS = ['low', 'mid', 'high'] as const;

/** 加注上限：本局总珠数上限 60（基础 5 + 加注 55） */
export const MAX_EXTRA_BET = 55;

/** L3 Thompson 采样的 degraded 判定阈值 */
export const DEGRADED_THRESHOLD = 0.55;

/** L3 采样次数 */
export const THOMPSON_SAMPLES = 2000;

/** L4 先验强度：α0 = 15 × P̄ */
export const PRIOR_STRENGTH = 15;

/** L2 蒙特卡洛模拟次数 */
export const MC_SIM_N = 10_000;

/** L2 触发重拟合的样本阈值 */
export const MC_REFIT_THRESHOLDS = [30, 50, 100] as const;

/** 阶段估计：滑动窗口最近局数 */
export const PHASE_WINDOW = 20;

/** 阶段估计：窗口最小样本（不足返回样本不足） */
export const PHASE_MIN_SAMPLE = 10;

/** 阶段估计：判定偏离基准的最小命中率差（10 个百分点） */
export const PHASE_DELTA = 0.1;

/** 阶段估计：吐珠/吞珠判定的后验置信阈值 */
export const PHASE_CONFIDENCE_THRESHOLD = 0.8;

/** 阶段估计：Beta-Binomial 弱先验强度 κ */
export const PHASE_PRIOR_STRENGTH = 10;

/** 阶段估计：动态中奖率与连败计算使用的历史窗口（局） */
export const PHASE_HISTORY_WINDOW = 200;

/** 阶段估计：动态中奖率指数衰减半衰期（局） */
export const PHASE_DECAY_HALF_LIFE = 20;

/** 阶段估计：配置中奖率对应的参考亮灯数（LIT_COUNT 均值 = (5+4+3+2+1)/5） */
export const PHASE_REFERENCE_LIT = 3;

/** 阶段估计：三信号融合权重（和 = 1） */
export const PHASE_W_HIT = 0.5;
export const PHASE_W_GAP = 0.2;
export const PHASE_W_RETURN = 0.3;

/** 阶段估计：分数 → 概率 logistic 斜率 */
export const PHASE_LOGIT_K = 4;

/** 阶段估计：阶段判定分数阈值（±） */
export const PHASE_SCORE_THRESHOLD = 0.3;

import type { Multiplier } from '@/lib/types';

/** 亮灯通道数 */
export function litCountFor(multiplier: Multiplier): number {
  return LIT_COUNT[multiplier];
}

/** 是否命中：落点在亮灯通道集合内 */
export function isHit(landHole: number, litHoles: number[]): boolean {
  return litHoles.includes(landHole);
}

/** 奖励 = 投入 × 倍率（未命中为 0） */
export function computeReward(totalBet: number, multiplier: Multiplier, hit: boolean): number {
  return hit ? totalBet * multiplier : 0;
}

/** 积分卡 = floor(reward / 30)，上限 5 */
export function computeCards(reward: number): number {
  return Math.min(CARD_MAX, Math.floor(reward / CARD_THRESHOLD));
}

/** 默认加注 */
export const DEFAULT_EXTRA_BET = 0;

/** 校验洞口编号合法（1..12） */
export function isValidHole(hole: number): boolean {
  return Number.isInteger(hole) && hole >= 1 && hole <= HOLE_COUNT;
}

/**
 * 建议总珠数：单局期望净收益 = 总珠数 × (θ̂ × 倍率 − 1)，对投入线性无凹性，
 * 故只需二选一——θ̂ × 倍率 > 1（正期望）顶格加注，否则保底基础投入。
 * θ̂ 为亮灯联合命中概率（统计估计，历史不构成未来保证）。
 */
export function suggestTotalBet(hitProb: number, multiplier: number): number {
  return hitProb * multiplier > 1 ? BASE_BET + MAX_EXTRA_BET : BASE_BET;
}

/** 盈利珠数目标默认值 / 上限（应用层校验 1..2000） */
export const PROFIT_TARGET_DEFAULT = 200;
export const PROFIT_TARGET_MAX = 2000;

/** 盈利计划默认推演局数 / 路径数 / 上限 */
export const PLAN_HORIZON = 20;
export const PLAN_PATHS = 1000;
export const PLAN_MAX_PATHS = 2000;
export const PLAN_MAX_HORIZON = 50;

/** planBet 正期望置信门槛：P(p×m>1) 低于此值保底 */
export const PLAN_MIN_POS_PROB = 0.6;

/** 阶段 → 注码调制系数（吐分敢加、吃分保守） */
export const PHASE_BET_FACTOR: Record<string, number> = {
  payout: 1,
  oscillation: 0.75,
  swallow: 0.4,
  insufficient: 0.5,
};

/** 阶段转移矩阵最小转移样本（不足退化为静态当前阶段） */
export const FORECAST_MIN_TRANSITIONS = 20;

/** 滚动阶段标签最多回看局数（控成本） */
export const FORECAST_LABEL_WINDOW = 500;

/**
 * 目标拆解注码：把盈利目标按剩余局数拆成每局计划盈利，反解所需投入，
 * 再乘阶段/置信调制并 clamp 到 [BASE_BET, BASE_BET+MAX_EXTRA_BET]。
 * 负期望、置信不足（posProb<门槛）或已达标 → 保底基础投入。
 * posProb 缺省时退化为 edge 符号判定。p̂ 为统计估计，历史不构成未来保证。
 */
export function planBet(input: {
  hitProb: number;
  multiplier: number;
  profitTarget: number;
  netSoFar: number;
  horizon?: number;
  phaseFactor?: number;
  posProb?: number;
  degraded?: boolean;
}): number {
  const edge = input.hitProb * input.multiplier - 1;
  const horizon = input.horizon ?? PLAN_HORIZON;
  const confident = input.posProb == null ? edge > 0 : input.posProb >= PLAN_MIN_POS_PROB;
  if (edge <= 0 || !confident) return BASE_BET;
  const remaining = Math.max(input.profitTarget - input.netSoFar, 0);
  if (remaining <= 0) return BASE_BET;
  const raw = ((remaining / horizon) / edge) * (input.phaseFactor ?? 1) * (input.degraded ? 0.5 : 1);
  return Math.max(BASE_BET, Math.min(BASE_BET + MAX_EXTRA_BET, Math.round(raw)));
}

/**
 * 亮灯通道数量校验：合法返回 null，否则返回中文错误消息。
 *
 * 数量是区间 `[1, LIT_COUNT[multiplier]]`：每个倍率至少 1 个、最多 N 个，
 * 未选满也合法（不必凑满）——上限不是「必须量」。录入 schema 与编辑接口共用。
 */
export function litHolesError(multiplier: Multiplier, litHoles: number[]): string | null {
  const max = litCountFor(multiplier);
  if (litHoles.length < 1) return '至少选择 1 个亮灯通道';
  if (litHoles.length > max) {
    return `倍率 ${multiplier} 最多 ${max} 个亮灯通道，收到 ${litHoles.length}`;
  }
  if (new Set(litHoles).size !== litHoles.length) return '亮灯通道不可重复';
  if (!litHoles.every(isValidHole)) return `亮灯通道须为 1..${HOLE_COUNT} 的整数`;
  return null;
}
