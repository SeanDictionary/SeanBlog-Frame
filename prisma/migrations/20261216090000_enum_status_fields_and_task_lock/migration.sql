-- 类型枚举化：用 USING 从现有字符串转换，避免删列重建
CREATE TYPE "MaintenanceTaskTrigger" AS ENUM ('manual');
CREATE TYPE "MaintenanceTaskRunStatus" AS ENUM ('running', 'success', 'failed', 'interrupted');
CREATE TYPE "OperationActorType" AS ENUM ('admin', 'system', 'guest');

ALTER TABLE "MaintenanceTaskRun"
  ALTER COLUMN "trigger" SET DEFAULT 'manual',
  ALTER COLUMN "trigger" TYPE "MaintenanceTaskTrigger" USING "trigger"::"MaintenanceTaskTrigger",
  ALTER COLUMN "status" TYPE "MaintenanceTaskRunStatus" USING "status"::"MaintenanceTaskRunStatus";

ALTER TABLE "OperationLog"
  ALTER COLUMN "actorType" TYPE "OperationActorType" USING "actorType"::"OperationActorType";

-- 任务运行锁表
CREATE TABLE "MaintenanceTaskLock" (
    "taskKey" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaintenanceTaskLock_pkey" PRIMARY KEY ("taskKey")
);
