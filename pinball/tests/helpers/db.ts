import { prisma } from '@/lib/db/prisma';

/** 测试库清理：按外键序删除全部业务数据 */
export async function cleanDatabase() {
  // 安全闸：TRUNCATE 只能作用于测试库，防止误清开发库
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>(
    'SELECT current_database() AS current_database',
  );
  const dbName = rows[0]?.current_database ?? '';
  if (!/test/i.test(dbName)) {
    throw new Error(`cleanDatabase 拒绝在非测试库执行（当前库：${dbName}）`);
  }
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "Round", "Session", "Machine", "Posterior", "SimParams", "BanditArm", "McSimCache",
      "AuditLog", "Membership", "Invitation", "Tenant", "OtpCode", "VerificationToken",
      "Account", "AuthSession", "User", "GlobalPrior"
    RESTART IDENTITY CASCADE;
  `);
}

/** 直接建租户（测试 fixture，不走注册流） */
export async function seedTenant(name: string) {
  return prisma.tenant.create({ data: { name } });
}
