import { defineConfig } from 'vitest/config';
import path from 'node:path';

// 测试会 TRUNCATE 全表，必须连独立测试库。Vite 会自动加载 .env（其 DATABASE_URL
// 指向开发库 pinball_dev），因此不能直接信任 process.env.DATABASE_URL：
// 仅接受库名含 test 的 URL（CI 与 README 的覆盖方式），否则回退本地 pinball_test。
const TEST_DB_DEFAULT =
  'postgresql://pinball_app:pinball_app_dev@127.0.0.1:5432/pinball_test?schema=public';
const candidate = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const databaseUrl =
  typeof candidate === 'string' && /\/[^/?]*test(\?|$)/i.test(candidate)
    ? candidate
    : TEST_DB_DEFAULT;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // 集成测试需真实 PostgreSQL（RLS / 事务），单测纯算法无需 DB
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // 集成测试共享同一 PostgreSQL 库且各自 TRUNCATE，必须串行
    fileParallelism: false,
    env: {
      DATABASE_URL: databaseUrl,
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
