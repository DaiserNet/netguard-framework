CREATE TYPE "ExecutionStatus" AS ENUM ('PENDING', 'SENT', 'RECEIVED', 'RUNNING', 'COMPLETED', 'ERROR');

CREATE TABLE "test_executions" (
    "execution_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "node_id" VARCHAR(50) NOT NULL,
    "status" "ExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "error_code" VARCHAR(100),
    CONSTRAINT "test_executions_pkey" PRIMARY KEY ("execution_id"),
    CONSTRAINT "test_executions_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "test_executions_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "idx_test_executions_test_case_id" ON "test_executions"("test_case_id");
CREATE INDEX "idx_test_executions_node_status" ON "test_executions"("node_id", "status");
