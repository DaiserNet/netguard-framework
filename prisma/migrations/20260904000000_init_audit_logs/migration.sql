-- CreateTable
CREATE TABLE "logs_auditoria" (
    "id_log" UUID NOT NULL,
    "timestamp_evento" TIMESTAMPTZ(6) NOT NULL,
    "id_nodo" VARCHAR(50) NOT NULL,
    "tipo_evento" VARCHAR(50) NOT NULL,
    "estado_contencion" BOOLEAN NOT NULL,
    "marca_agua_academica" VARCHAR(255) NOT NULL,
    "payload_detalles" JSONB NOT NULL DEFAULT '{}',
    "timestamp_recepcion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logs_auditoria_pkey" PRIMARY KEY ("id_log")
);

-- CreateIndex
CREATE INDEX "idx_logs_timestamp" ON "logs_auditoria"("timestamp_evento" DESC);

-- CreateIndex
CREATE INDEX "idx_logs_nodo" ON "logs_auditoria"("id_nodo");

-- CreateIndex
CREATE INDEX "idx_logs_tipo_evento" ON "logs_auditoria"("tipo_evento");

-- CreateIndex
CREATE INDEX "idx_logs_payload_gin" ON "logs_auditoria" USING GIN ("payload_detalles");

-- Prisma does not model CHECK constraints; preserve this in subsequent migrations.
-- The node supplies UUIDv7: never generate a replacement on MQTT redelivery.
ALTER TABLE "logs_auditoria"
  ADD CONSTRAINT "logs_auditoria_id_log_uuidv7_check"
  CHECK ("id_log"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
