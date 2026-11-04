-- Preserve the migrations and data already deployed from main.
ALTER TYPE "TestVector" ADD VALUE IF NOT EXISTS 'TLS_AUDIT';
