-- 机台盈利珠数目标：默认 200，应用层校验 1..2000（lib/schemas.ts）。
-- RLS 表加列不影响既有策略。
ALTER TABLE "Machine" ADD COLUMN "profitTarget" INTEGER NOT NULL DEFAULT 200;
