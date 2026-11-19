BEGIN;
-- AlterTable
ALTER TABLE "telemetry_events" ADD COLUMN     "duration_ms" INTEGER,
ADD COLUMN     "event_digest" VARCHAR(64),
ADD COLUMN     "event_id" VARCHAR(100),
ADD COLUMN     "event_key" VARCHAR(140);

-- Preserve all HU-012 rows, even indistinguishable historical deliveries.
UPDATE "telemetry_events" SET "event_key" = 'legacy:' || "id"::text;
ALTER TABLE "telemetry_events" ALTER COLUMN "event_key" SET NOT NULL;

-- CreateTable
CREATE TABLE "audit_evidence" (
    "telemetry_id" UUID NOT NULL,
    "audit_id" VARCHAR(100) NOT NULL,
    "execution_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "node_id" VARCHAR(50) NOT NULL,
    "source_node_id" VARCHAR(50) NOT NULL,
    "target_id" VARCHAR(100) NOT NULL,
    "protocol" VARCHAR(50) NOT NULL,
    "port" INTEGER,
    "vector" "TestVector" NOT NULL,
    "expected_result" "ExpectedResult" NOT NULL,
    "execution_created_at" TIMESTAMPTZ(6) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "duration_ms" INTEGER,

    CONSTRAINT "audit_evidence_pkey" PRIMARY KEY ("telemetry_id")
);

-- CreateIndex
CREATE INDEX "idx_audit_evidence_audit_time" ON "audit_evidence"("audit_id", "execution_created_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_telemetry_execution_event" ON "telemetry_events"("execution_id", "event_key");

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_telemetry_id_fkey" FOREIGN KEY ("telemetry_id") REFERENCES "telemetry_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "test_executions"("execution_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Abort rather than silently omit an inconsistent historical observation.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM telemetry_events t
    JOIN test_executions e ON e.execution_id = t.execution_id
    JOIN test_cases c ON c.id = e.test_case_id
    WHERE t.audit_id <> c.audit_id OR t.source_node_id <> e.node_id
      OR t.source_node_id <> c.source_node_id OR t.target_id <> c.target_id OR t.vector <> c.vector
  ) THEN RAISE EXCEPTION 'HU013_INCONSISTENT_LEGACY_TELEMETRY'; END IF;
END $$;

-- HU-007 cases have no update API; snapshot their existing definition for prior events.
INSERT INTO audit_evidence (telemetry_id, audit_id, execution_id, test_case_id, node_id,
  source_node_id, target_id, protocol, port, vector, expected_result, execution_created_at, sent_at, duration_ms)
SELECT t.id, t.audit_id, e.execution_id, c.id, e.node_id, t.source_node_id, t.target_id,
  c.protocol, c.port, t.vector, c.expected_result, e.created_at, e.sent_at, NULL
FROM telemetry_events t JOIN test_executions e ON e.execution_id = t.execution_id
JOIN test_cases c ON c.id = e.test_case_id;

ALTER TABLE audit_evidence ADD CONSTRAINT ck_audit_evidence_duration CHECK (duration_ms IS NULL OR duration_ms >= 0);
ALTER TABLE telemetry_events ADD CONSTRAINT ck_telemetry_duration CHECK (duration_ms IS NULL OR duration_ms >= 0);

-- The observation and its snapshot form one immutable evidence record.
CREATE FUNCTION prevent_audit_evidence_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'AUDIT_EVIDENCE_IMMUTABLE' USING ERRCODE = '23514'; END $$;
CREATE TRIGGER audit_evidence_immutable BEFORE UPDATE OR DELETE ON audit_evidence
FOR EACH ROW EXECUTE FUNCTION prevent_audit_evidence_mutation();
CREATE TRIGGER telemetry_evidence_immutable BEFORE UPDATE OR DELETE ON telemetry_events
FOR EACH ROW EXECUTE FUNCTION prevent_audit_evidence_mutation();

COMMIT;
