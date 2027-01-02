import type { Machine, Round, Session } from '@prisma/client';
import type { PrismaTransaction } from '@/lib/db/tenant';

/**
 * 租户绑定仓储。所有函数第一参为 tx（来自 withTenant），
 * 不接裸 tenantId 查询；RLS 在数据库层二次强制隔离。
 */

// ---------------------------------------------------------------- Machine

export async function createMachine(
  tx: PrismaTransaction,
  data: { tenantId: string; code: string; name?: string | null; venue?: string | null; holeCount?: number; holeNumbering?: string; winProbability?: number | null; profitTarget?: number },
): Promise<Machine> {
  return tx.machine.create({ data });
}

export async function updateMachine(
  tx: PrismaTransaction,
  id: string,
  data: Partial<Pick<Machine, 'code' | 'name' | 'venue' | 'holeCount' | 'holeNumbering' | 'winProbability' | 'profitTarget'>>,
): Promise<Machine> {
  return tx.machine.update({ where: { id }, data });
}

export async function listMachines(tx: PrismaTransaction): Promise<Machine[]> {
  return tx.machine.findMany({ orderBy: { createdAt: 'desc' } });
}

export async function getMachine(tx: PrismaTransaction, id: string): Promise<Machine | null> {
  return tx.machine.findUnique({ where: { id } });
}

/** 删除机台（schema onDelete: Cascade 级联 Session/Round/Posterior/SimParams/BanditArm/McSimCache） */
export async function deleteMachine(tx: PrismaTransaction, id: string): Promise<Machine> {
  return tx.machine.delete({ where: { id } });
}

// ---------------------------------------------------------------- Session

export async function createSession(
  tx: PrismaTransaction,
  data: { tenantId: string; machineId: string },
): Promise<Session> {
  // 外键归属校验：RLS 的 USING 只保护本行，不校验 machineId 指向他租户的机台
  const machine = await tx.machine.findFirst({
    where: { id: data.machineId, tenantId: data.tenantId },
    select: { id: true },
  });
  if (!machine) throw new Error('MACHINE_NOT_IN_TENANT');
  return tx.session.create({ data: { ...data, status: 'active' } });
}

export async function listSessions(
  tx: PrismaTransaction,
  machineId?: string,
): Promise<Session[]> {
  return tx.session.findMany({
    where: machineId ? { machineId } : undefined,
    orderBy: { startedAt: 'desc' },
  });
}

export async function getSession(
  tx: PrismaTransaction,
  id: string,
): Promise<Session | null> {
  return tx.session.findUnique({ where: { id } });
}

export async function closeSession(tx: PrismaTransaction, id: string): Promise<Session> {
  return tx.session.update({
    where: { id },
    data: { status: 'closed', endedAt: new Date() },
  });
}

/** 删除整场对局（Round 按 onDelete: Cascade 级联删除；调用方负责先回滚机台级 L1/L3 统计） */
export async function deleteSession(tx: PrismaTransaction, id: string): Promise<Session> {
  return tx.session.delete({ where: { id } });
}

// ---------------------------------------------------------------- Round

/**
 * 单局创建。data 原样透传给 Prisma：recommendedPower / recommendMode /
 * predictedHitProb 由路由层填入（缺省 null），仓储不做语义解释。
 */
export async function createRound(
  tx: PrismaTransaction,
  data: Record<string, unknown>,
): Promise<Round> {
  // 外键归属校验：session/machine 必须同属本租户（RLS 不校验外键指向）
  const d = data as { tenantId: string; sessionId: string; machineId: string };
  const session = await tx.session.findFirst({
    where: { id: d.sessionId, tenantId: d.tenantId },
    select: { id: true },
  });
  if (!session) throw new Error('SESSION_NOT_IN_TENANT');
  const machine = await tx.machine.findFirst({
    where: { id: d.machineId, tenantId: d.tenantId },
    select: { id: true },
  });
  if (!machine) throw new Error('MACHINE_NOT_IN_TENANT');
  return tx.round.create({ data: data as never });
}

export async function getRound(tx: PrismaTransaction, id: string): Promise<Round | null> {
  return tx.round.findUnique({ where: { id } });
}

/** 幂等查询：命中 (tenantId, sessionId, clientRequestId) 唯一键 */
export async function findRoundByIdempotencyKey(
  tx: PrismaTransaction,
  tenantId: string,
  sessionId: string,
  clientRequestId: string,
): Promise<Round | null> {
  return tx.round.findUnique({
    where: { tenantId_sessionId_clientRequestId: { tenantId, sessionId, clientRequestId } },
  });
}

export async function listRounds(
  tx: PrismaTransaction,
  sessionId: string,
  opts: { take?: number; skip?: number } = {},
): Promise<Round[]> {
  return tx.round.findMany({
    where: { sessionId },
    orderBy: { seq: 'asc' },
    take: opts.take,
    skip: opts.skip,
  });
}

export async function listRoundsByMachine(
  tx: PrismaTransaction,
  machineId: string,
): Promise<Round[]> {
  return tx.round.findMany({
    where: { machineId },
    orderBy: { createdAt: 'asc' },
  });
}

export async function updateRound(
  tx: PrismaTransaction,
  id: string,
  data: Record<string, unknown>,
): Promise<Round> {
  return tx.round.update({ where: { id }, data: data as never });
}

export async function deleteRound(tx: PrismaTransaction, id: string): Promise<Round> {
  return tx.round.delete({ where: { id } });
}

export async function countRoundsBySession(
  tx: PrismaTransaction,
  sessionId: string,
): Promise<number> {
  return tx.round.count({ where: { sessionId } });
}

/** 最近 N 局（时间倒序），供阶段估计使用 */
export async function listRecentRoundsForPhase(
  tx: PrismaTransaction,
  machineId: string,
  take: number,
): Promise<
  {
    hit: boolean;
    litHoles: number[];
    reward: number;
    totalBet: number;
    power: string;
    multiplier: number;
  }[]
> {
  return tx.round.findMany({
    where: { machineId },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      hit: true,
      litHoles: true,
      reward: true,
      totalBet: true,
      power: true,
      multiplier: true,
    },
  });
}

/** 全部对局（时间正序），用于逐局实时中奖率曲线 */
export async function listRoundsForPhaseSeries(
  tx: PrismaTransaction,
  machineId: string,
): Promise<
  {
    hit: boolean;
    litHoles: number[];
    reward: number;
    totalBet: number;
    power: string;
    multiplier: number;
  }[]
> {
  return tx.round.findMany({
    where: { machineId },
    orderBy: [{ createdAt: 'asc' }, { seq: 'asc' }],
    select: {
      hit: true,
      litHoles: true,
      reward: true,
      totalBet: true,
      power: true,
      multiplier: true,
    },
  });
}

/** 复盘统计对局查询：可按机台/对局记录(Session)过滤；ID 须由调用方先校验归属 */
export async function listRoundsForStats(
  tx: PrismaTransaction,
  filter: { machineId?: string; sessionId?: string } = {},
): Promise<
  {
    power: string;
    multiplier: number;
    hit: boolean;
    totalBet: number;
    reward: number;
    litHoles: number[];
    landHole: number;
    recommendedPower: string | null;
    predictedHitProb: number | null;
  }[]
> {
  return tx.round.findMany({
    where: {
      ...(filter.machineId ? { machineId: filter.machineId } : {}),
      ...(filter.sessionId ? { sessionId: filter.sessionId } : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { seq: 'asc' }],
    select: {
      power: true,
      multiplier: true,
      hit: true,
      totalBet: true,
      reward: true,
      litHoles: true,
      landHole: true,
      recommendedPower: true,
      predictedHitProb: true,
    },
  });
}
