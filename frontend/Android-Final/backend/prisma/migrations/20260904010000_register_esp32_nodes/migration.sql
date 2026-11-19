-- CreateTable
CREATE TABLE "esp32_nodes" (
    "node_id" VARCHAR(50) NOT NULL,
    "firmware_version" VARCHAR(50) NOT NULL,
    "ip" INET NOT NULL,
    "logical_segment" VARCHAR(100) NOT NULL,
    "registered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "esp32_nodes_pkey" PRIMARY KEY ("node_id")
);
