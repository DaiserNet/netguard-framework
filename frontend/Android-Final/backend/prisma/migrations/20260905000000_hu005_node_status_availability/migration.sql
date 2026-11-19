-- CreateEnum
CREATE TYPE "NodeStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'EXECUTING', 'ERROR');

-- AlterTable
ALTER TABLE "esp32_nodes" ADD COLUMN "status" "NodeStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "last_activity_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "error_reason" VARCHAR(255);

-- CreateIndex
CREATE INDEX "idx_esp32_nodes_status_activity" ON "esp32_nodes"("status", "last_activity_at");
