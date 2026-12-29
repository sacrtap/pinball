import { describe, expect, it } from 'vitest';
import { MachineSchema } from '@/lib/schemas';

describe('机台中奖率配置校验', () => {
  it('允许省略、留空以及 0–100% 范围内的配置', () => {
    expect(MachineSchema.safeParse({ code: 'M-1' }).success).toBe(true);
    expect(MachineSchema.safeParse({ code: 'M-2', winProbability: null }).success).toBe(true);
    expect(MachineSchema.safeParse({ code: 'M-3', winProbability: 0 }).success).toBe(true);
    expect(MachineSchema.safeParse({ code: 'M-4', winProbability: 100 }).success).toBe(true);
  });

  it('拒绝超出范围或非数值的配置', () => {
    expect(MachineSchema.safeParse({ code: 'M-5', winProbability: -0.1 }).success).toBe(false);
    expect(MachineSchema.safeParse({ code: 'M-6', winProbability: 100.1 }).success).toBe(false);
    expect(MachineSchema.safeParse({ code: 'M-7', winProbability: '50' }).success).toBe(false);
  });
});
