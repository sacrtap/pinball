import { z } from 'zod';
import { BASE_BET, HOLE_COUNT, MAX_EXTRA_BET, litHolesError } from '@/lib/rules';
import type { Multiplier } from '@/lib/types';

/** 机台 */
export const MachineSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().max(64).optional().nullable(),
  venue: z.string().max(128).optional().nullable(),
  holeCount: z.number().int().min(1).max(64).default(HOLE_COUNT),
  holeNumbering: z.enum(['ltr', 'rtl']).default('ltr'),
  winProbability: z.number().min(0).max(100).optional().nullable(),
  profitTarget: z.number().int().min(1).max(2000).default(200),
});

/** Session 创建 */
export const SessionSchema = z.object({
  machineId: z.string().uuid(),
});

/** 单局录入（字段级校验） */
const RoundFieldsSchema = z.object({
  sessionId: z.string().uuid(),
  machineId: z.string().uuid(),
  multiplier: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8), z.literal(10)]),
  litHoles: z.array(z.number().int().min(1).max(HOLE_COUNT)),
  baseBet: z.number().int().min(1),
  extraBet: z.number().int().min(0),
  power: z.enum(['low', 'mid', 'high']),
  landHole: z.number().int().min(1).max(HOLE_COUNT),
  clientRequestId: z.string().min(1).max(128),
  recommendedPower: z.enum(['low', 'mid', 'high']).optional().nullable(),
  recommendMode: z.enum(['thompson', 'prior']).optional().nullable(),
  /** 录入时点推荐臂亮灯联合命中概率（0-1，缺省表示无推荐） */
  predictedHitProb: z.number().min(0).max(1).optional().nullable(),
});

/** 跨字段校验：亮灯数=倍率映射（必须量）、亮灯不重复、投入上下限 */
export const RoundInputSchema = RoundFieldsSchema.superRefine((v, ctx) => {
  const litError = litHolesError(v.multiplier as Multiplier, v.litHoles);
  if (litError) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: litError, path: ['litHoles'] });
  }
  if (v.extraBet + v.baseBet < BASE_BET) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '总投入不得低于基础投入', path: ['extraBet'] });
  }
  if (v.extraBet + v.baseBet > BASE_BET + MAX_EXTRA_BET) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '总投入不得高于总珠数上限', path: ['extraBet'] });
  }
});

/** 编辑（partial；字段级 schema 上取 partial，跨字段校验在路由内单独执行） */
export const RoundPatchSchema = RoundFieldsSchema.partial().extend({
  roundId: z.string().uuid(),
});

/** 注册 */
export const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

/** OTP 验证 */
export const VerifyOtpSchema = z.object({
  email: z.string().email(),
  code: z.string().length(6),
});

export type MachineInput = z.infer<typeof MachineSchema>;
export type SessionInput = z.infer<typeof SessionSchema>;
export type RoundInput = z.infer<typeof RoundInputSchema>;
export type RoundPatch = z.infer<typeof RoundPatchSchema>;
