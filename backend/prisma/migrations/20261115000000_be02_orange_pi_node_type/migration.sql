-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "NodeType" AS ENUM ('ESP32', 'ORANGE_PI');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "esp32_nodes" ADD COLUMN IF NOT EXISTS "node_type" "NodeType" NOT NULL DEFAULT 'ESP32';
ALTER TABLE "esp32_nodes" ADD COLUMN IF NOT EXISTS "capabilities" TEXT[] NOT NULL DEFAULT ARRAY['CONNECTIVITY', 'TCP_CONNECT', 'LIMITED_RECON']::TEXT[];
ALTER TABLE "esp32_nodes" ADD COLUMN IF NOT EXISTS "architecture" VARCHAR(50);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_esp32_nodes_node_type" ON "esp32_nodes"("node_type");
