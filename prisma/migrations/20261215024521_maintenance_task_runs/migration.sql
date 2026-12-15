-- AlterTable
ALTER TABLE "Article" ADD COLUMN     "excerptAuto" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MaintenanceTaskRun" (
    "id" TEXT NOT NULL,
    "taskKey" TEXT NOT NULL,
    "taskName" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "appVersion" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "summary" TEXT,
    "error" TEXT,
    "stats" JSONB,
    "logCount" INTEGER NOT NULL DEFAULT 0,
    "logs" JSONB NOT NULL,

    CONSTRAINT "MaintenanceTaskRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaintenanceTaskRun_taskKey_startedAt_idx" ON "MaintenanceTaskRun"("taskKey", "startedAt");

-- CreateIndex
CREATE INDEX "MaintenanceTaskRun_status_startedAt_idx" ON "MaintenanceTaskRun"("status", "startedAt");
