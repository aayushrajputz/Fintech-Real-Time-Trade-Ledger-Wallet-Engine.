-- Sync migration: brings the database in line with prisma/schema.prisma.
-- Idempotent: safe to run on databases previously synced via `db push`.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum (Postgres has no CREATE TYPE IF NOT EXISTS)
DO $$ BEGIN
    CREATE TYPE "OrderType" AS ENUM ('LIMIT', 'MARKET');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    CREATE TYPE "OrderSide" AS ENUM ('BUY', 'SELL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'FILLED', 'CANCELLED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    CREATE TYPE "LedgerEntryType" AS ENUM ('CREDIT', 'DEBIT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AlterTable (IF NOT EXISTS for db-push-synced databases)
ALTER TABLE "Wallet" ADD COLUMN IF NOT EXISTS "locked" DECIMAL(20,4) NOT NULL DEFAULT 0.00;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quantity" DECIMAL(20,4) NOT NULL DEFAULT 0.00;
ALTER TABLE "LedgerEntry" ADD COLUMN IF NOT EXISTS "counterpartyWalletId" TEXT;

-- Convert text columns to enums (no-op if already enum)
ALTER TABLE "Order" ALTER COLUMN "type" TYPE "OrderType" USING "type"::"OrderType";
ALTER TABLE "Order" ALTER COLUMN "side" TYPE "OrderSide" USING "side"::"OrderSide";
ALTER TABLE "Order" ALTER COLUMN "status" TYPE "OrderStatus" USING "status"::"OrderStatus";
ALTER TABLE "LedgerEntry" ALTER COLUMN "type" TYPE "LedgerEntryType" USING "type"::"LedgerEntryType";

-- CreateTable: DocumentKnowledge (Prisma @@map("document_knowledge"))
CREATE TABLE IF NOT EXISTS "document_knowledge" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "userId" TEXT,
    "embedding" vector(1536),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_knowledge_pkey" PRIMARY KEY ("id")
);
