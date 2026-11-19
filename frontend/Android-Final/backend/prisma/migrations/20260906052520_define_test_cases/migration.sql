-- CreateEnum
CREATE TYPE "TestVector" AS ENUM ('CONNECTIVITY', 'RECONNAISSANCE', 'HID');

-- CreateEnum
CREATE TYPE "ExpectedResult" AS ENUM ('ALLOWED', 'BLOCKED', 'UNREACHABLE');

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

-- CreateIndex
CREATE INDEX "idx_test_cases_audit_id" ON "test_cases"("audit_id");

-- CreateIndex
CREATE INDEX "idx_test_cases_source_node_id" ON "test_cases"("source_node_id");

-- Port must be in valid range [1, 65535] when provided.
ALTER TABLE "test_cases"
  ADD CONSTRAINT "test_cases_port_range_check"
  CHECK ("port" IS NULL OR ("port" >= 1 AND "port" <= 65535));
