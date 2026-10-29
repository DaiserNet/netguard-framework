-- CreateEnum
CREATE TYPE "NodeStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'EXECUTING', 'ERROR');

-- CreateEnum
CREATE TYPE "TestVector" AS ENUM ('CONNECTIVITY', 'RECONNAISSANCE', 'TLS_AUDIT');

-- CreateEnum
CREATE TYPE "ExpectedResult" AS ENUM ('ALLOWED', 'BLOCKED', 'UNREACHABLE');

-- CreateEnum
CREATE TYPE "ExecutionStatus" AS ENUM ('PENDING', 'SENT', 'RECEIVED', 'RUNNING', 'COMPLETED', 'ERROR');

-- CreateEnum
CREATE TYPE "Evaluation" AS ENUM ('PASS', 'FAIL', 'ERROR');

-- CreateTable
CREATE TABLE "esp32_nodes" (
    "node_id" VARCHAR(50) NOT NULL,
    "firmware_version" VARCHAR(50) NOT NULL,
    "ip" INET NOT NULL,
    "logical_segment" VARCHAR(100) NOT NULL,
    "status" "NodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_activity_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error_reason" VARCHAR(255),
    "registered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "esp32_nodes_pkey" PRIMARY KEY ("node_id")
);

-- CreateTable
CREATE TABLE "network_segments" (
    "id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "cidr" VARCHAR(50),
    "type" VARCHAR(50),

    CONSTRAINT "network_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_assets" (
    "id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "ip" INET,
    "segment_id" VARCHAR(100) NOT NULL,

    CONSTRAINT "network_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topology_edges" (
    "id" UUID NOT NULL,
    "source_segment_id" VARCHAR(100),
    "source_asset_id" VARCHAR(100),
    "source_node_id" VARCHAR(50),
    "target_segment_id" VARCHAR(100),
    "target_asset_id" VARCHAR(100),
    "target_node_id" VARCHAR(50),
    "relation" VARCHAR(50) NOT NULL,

    CONSTRAINT "topology_edges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_cases" (
    "id" UUID NOT NULL,
    "audit_id" VARCHAR(100) NOT NULL,
    "source_node_id" VARCHAR(50) NOT NULL,
    "target_id" VARCHAR(100) NOT NULL,
    "protocol" VARCHAR(50) NOT NULL,
    "port" INTEGER,
    "vector" "TestVector" NOT NULL,
    "expected_result" "ExpectedResult" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_executions" (
    "execution_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "node_id" VARCHAR(50) NOT NULL,
    "status" "ExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "evaluation" "Evaluation",
    "evaluated_at" TIMESTAMPTZ(6),
    "evaluation_telemetry_id" UUID,
    "sent_at" TIMESTAMPTZ(6),
    "error_code" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "test_executions_pkey" PRIMARY KEY ("execution_id")
);

-- CreateTable
CREATE TABLE "telemetry_events" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "audit_id" VARCHAR(100) NOT NULL,
    "source_node_id" VARCHAR(50) NOT NULL,
    "target_id" VARCHAR(100) NOT NULL,
    "vector" "TestVector" NOT NULL,
    "observed_result" "ExpectedResult" NOT NULL,
    "event_key" VARCHAR(140) NOT NULL,
    "duration_ms" INTEGER,
    "timestamp" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" JSONB NOT NULL,

    CONSTRAINT "telemetry_events_pkey" PRIMARY KEY ("id")
);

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

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "username" VARCHAR(50) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_esp32_nodes_status_activity" ON "esp32_nodes"("status", "last_activity_at");

-- CreateIndex
CREATE UNIQUE INDEX "network_segments_name_key" ON "network_segments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "uq_network_asset_segment_name" ON "network_assets"("segment_id", "name");

-- CreateIndex
CREATE INDEX "idx_test_cases_audit_id" ON "test_cases"("audit_id");

-- CreateIndex
CREATE INDEX "idx_test_cases_source_node_id" ON "test_cases"("source_node_id");

-- CreateIndex
CREATE INDEX "idx_test_executions_evaluation_case" ON "test_executions"("evaluation", "test_case_id");

-- CreateIndex
CREATE INDEX "idx_test_executions_test_case_id" ON "test_executions"("test_case_id");

-- CreateIndex
CREATE INDEX "idx_test_executions_node_status" ON "test_executions"("node_id", "status");

-- CreateIndex
CREATE INDEX "idx_telemetry_execution_id" ON "telemetry_events"("execution_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_telemetry_execution_event" ON "telemetry_events"("execution_id", "event_key");

-- CreateIndex
CREATE INDEX "idx_audit_evidence_audit_time" ON "audit_evidence"("audit_id", "execution_created_at");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "idx_users_username" ON "users"("username");

-- AddForeignKey
ALTER TABLE "network_assets" ADD CONSTRAINT "network_assets_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_source_segment_id_fkey" FOREIGN KEY ("source_segment_id") REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "network_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_source_node_id_fkey" FOREIGN KEY ("source_node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_target_segment_id_fkey" FOREIGN KEY ("target_segment_id") REFERENCES "network_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_target_asset_id_fkey" FOREIGN KEY ("target_asset_id") REFERENCES "network_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topology_edges" ADD CONSTRAINT "topology_edges_target_node_id_fkey" FOREIGN KEY ("target_node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_evaluation_telemetry_id_fkey" FOREIGN KEY ("evaluation_telemetry_id") REFERENCES "telemetry_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "test_executions"("execution_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_telemetry_id_fkey" FOREIGN KEY ("telemetry_id") REFERENCES "telemetry_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "test_executions"("execution_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_evidence" ADD CONSTRAINT "audit_evidence_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "esp32_nodes"("node_id") ON DELETE RESTRICT ON UPDATE CASCADE;
