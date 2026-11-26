-- Asset ledger: crypto inventory balances + asset fields on ledger entries

CREATE TABLE "AssetBalance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "balance" DECIMAL(20,8) NOT NULL DEFAULT 0,
    "locked" DECIMAL(20,8) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetBalance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetBalance_userId_asset_key" ON "AssetBalance"("userId", "asset");

ALTER TABLE "LedgerEntry" ADD COLUMN IF NOT EXISTS "asset" TEXT;
ALTER TABLE "LedgerEntry" ADD COLUMN IF NOT EXISTS "assetAmount" DECIMAL(20,8);
