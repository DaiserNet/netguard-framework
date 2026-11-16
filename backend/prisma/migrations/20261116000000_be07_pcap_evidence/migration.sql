-- CreateTable
CREATE TABLE IF NOT EXISTS "pcap_evidences" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "node_id" VARCHAR(50) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "sha256_hash" VARCHAR(64) NOT NULL,
    "storage_path" VARCHAR(500) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL DEFAULT 'application/vnd.tcpdump.pcap',
    "status" VARCHAR(30) NOT NULL DEFAULT 'VERIFIED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pcap_evidences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pcap_evidence_execution_hash" ON "pcap_evidences"("execution_id", "sha256_hash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_pcap_evidences_execution_id" ON "pcap_evidences"("execution_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_pcap_evidences_node_id" ON "pcap_evidences"("node_id");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "pcap_evidences" ADD CONSTRAINT "pcap_evidences_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "test_executions"("execution_id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "pcap_evidences" ADD CONSTRAINT "pcap_evidences_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
