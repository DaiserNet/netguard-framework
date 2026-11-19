CREATE TABLE "telemetry_events" (
  "id" UUID NOT NULL,
  "execution_id" UUID NOT NULL,
  "audit_id" VARCHAR(100) NOT NULL,
  "source_node_id" VARCHAR(50) NOT NULL,
  "target_id" VARCHAR(100) NOT NULL,
  "vector" "TestVector" NOT NULL,
  "observed_result" "ExpectedResult" NOT NULL,
  "timestamp" TIMESTAMPTZ(6) NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "details" JSONB NOT NULL,
  CONSTRAINT "telemetry_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "telemetry_events_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "test_executions"("execution_id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "idx_telemetry_execution_id" ON "telemetry_events"("execution_id");
