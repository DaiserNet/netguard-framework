BEGIN;
CREATE TYPE "Evaluation" AS ENUM ('PASS', 'FAIL', 'ERROR');
ALTER TABLE "test_executions"
  ADD COLUMN "evaluation" "Evaluation",
  ADD COLUMN "evaluated_at" TIMESTAMPTZ(6),
  ADD COLUMN "evaluation_telemetry_id" UUID;
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_evaluation_telemetry_id_fkey"
  FOREIGN KEY ("evaluation_telemetry_id") REFERENCES "telemetry_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "test_executions" ADD CONSTRAINT "ck_execution_evaluation_timestamp"
  CHECK (("evaluation" IS NULL AND "evaluated_at" IS NULL AND "evaluation_telemetry_id" IS NULL)
    OR ("evaluation" IS NOT NULL AND "evaluated_at" IS NOT NULL
      AND ("evaluation" = 'ERROR' OR "evaluation_telemetry_id" IS NOT NULL)));
COMMIT;
