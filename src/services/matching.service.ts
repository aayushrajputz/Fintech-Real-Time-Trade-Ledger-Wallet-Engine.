import { prisma } from "../config/db.js"
import { redis } from "../config/redis.js";

const syncWalletsToRedis = async (userIds: string[]) => {
    await Promise.all(userIds.map(async (uid) => {
        try {
            const wallet = await prisma.wallet.findUnique({ where: { userId: uid } });
            if (wallet) {
                await redis.hset(`wallet:${uid}`, "balance", Number(wallet.balance).toString());
                await redis.hset(`wallet:${uid}`, "locked", Number(wallet.locked).toString());
            }
        } catch {
            // Cache sync is best-effort; Postgres remains authoritative
        }
    }));
};

const MAX_FILLS_PER_MATCH = 50;
const QTY_PRECISION = 8;

const roundQty = (n: number) => Number(n.toFixed(QTY_PRECISION));

export interface MatchingStrategy {
    match(newOrder: any): Promise<any>
}

export class PriceTimePriorityMatching implements MatchingStrategy {
    async match(newOrder: any): Promise<any> {

        const newPrice = Number(newOrder.price);
        // MARKET orders (price 0) and invalid prices can never cross the spread
        if (!Number.isFinite(newPrice) || newPrice <= 0) {
            return null;
        }

        const isNewBuy = newOrder.side === "BUY";
        const oppositeSide = isNewBuy ? "SELL" : "BUY";

        // Price-time priority: best price first, then oldest order first.
        // Same-price ordering falls back to insertion order via createdAt.
        const candidates = await prisma.order.findMany({
            where: {
                side: oppositeSide,
                symbol: newOrder.symbol,
                status: "PENDING",
                userId: { not: newOrder.userId }, // never self-match
                price: isNewBuy
                    ? { lte: newPrice }
                    : { gte: newPrice }
            },
            orderBy: isNewBuy
                ? [{ price: "asc" }, { createdAt: "asc" }]
                : [{ price: "desc" }, { createdAt: "asc" }],
            take: MAX_FILLS_PER_MATCH
        });

        if (candidates.length === 0) {
            return null;
        }

        // Every wallet that could be touched by a fill in this batch
        const involvedUserIds = [...new Set<string>([
            newOrder.userId,
            ...candidates.map((c: any) => c.userId),
        ])].sort();

        const result = await prisma.$transaction(async (tx) => {
            // Lock every wallet that may be touched, in deterministic order
            // to avoid deadlocks between concurrent matches.

            const walletIdByUserId = new Map<string, string>();
            for (const uid of involvedUserIds) {
                const rows = await tx.$queryRaw<any[]>`
                    SELECT id, "userId" FROM "Wallet" WHERE "userId" = ${uid} FOR UPDATE
                `;
                if (rows[0]) walletIdByUserId.set(uid, rows[0].id);
            }

            let remainingQty = roundQty(Number(newOrder.quantity));
            const executedTrades: any[] = [];

            for (const candidate of candidates) {
                if (remainingQty <= 0) break;

                // Lock the candidate order row and re-verify it is still
                // PENDING inside this transaction (TOCTOU guard).
                const lockedRows = await tx.$queryRaw<any[]>`
                    SELECT id, quantity, "userId", price FROM "Order"
                    WHERE id = ${candidate.id} AND status = 'PENDING'
                    FOR UPDATE
                `;
                if (lockedRows.length === 0) continue;

                const availableQty = roundQty(Number(lockedRows[0].quantity));
                const fillQty = roundQty(Math.min(remainingQty, availableQty));
                if (fillQty <= 0) continue;

                const candidateUserId = lockedRows[0].userId;
                const tradePrice = Number(lockedRows[0].price);
                const tradeCost = roundQty(tradePrice * fillQty);

                const buyIsNew = isNewBuy;
                const buyUserId = buyIsNew ? newOrder.userId : candidateUserId;
                const sellUserId = buyIsNew ? candidateUserId : newOrder.userId;
                const buyPrice = buyIsNew ? newPrice : tradePrice;
                const buyWalletId = walletIdByUserId.get(buyUserId);
                const sellWalletId = walletIdByUserId.get(sellUserId);
                if (!buyWalletId || !sellWalletId) continue;

                // 1. Persist the trade
                const trade = await tx.trade.create({
                    data: {
                        buyOrderId: buyIsNew ? newOrder.id : candidate.id,
                        sellOrderId: buyIsNew ? candidate.id : newOrder.id,
                        price: tradePrice,
                        quantity: fillQty,
                    }
                });
                executedTrades.push(trade);

                // 2. Settle the resting order's remaining quantity
                const candidateRemaining = roundQty(availableQty - fillQty);
                await tx.order.update({
                    where: { id: candidate.id },
                    data: candidateRemaining > 0
                        ? { quantity: candidateRemaining }
                        : { quantity: 0, status: "FILLED" }
                });

                // 3. Buyer: release locked funds at limit price, refund the
                //    difference between limit and execution price.
                const lockedRelease = roundQty(buyPrice * fillQty);
                const priceImprovement = roundQty((buyPrice - tradePrice) * fillQty);
                const buyWallet = await tx.wallet.update({
                    where: { id: buyWalletId },
                    data: {
                        locked: { decrement: lockedRelease },
                        balance: { increment: priceImprovement }
                    }
                });

                // 4. Seller: credit proceeds
                const sellWallet = await tx.wallet.update({
                    where: { id: sellWalletId },
                    data: {
                        balance: { increment: tradeCost }
                    }
                });

                // 4b. Asset settlement: BUY fill credits base asset to buyer,
                //     SELL fill releases the locked asset held at placement.
                const baseAsset = String(newOrder.symbol).split(/[_/]/)[0].toUpperCase();
                const buyUserRow = await tx.$queryRaw<any[]>`
                    SELECT id FROM "AssetBalance" WHERE "userId" = ${buyUserId} AND asset = ${baseAsset} FOR UPDATE
                `;
                if (buyUserRow.length > 0) {
                    await tx.assetBalance.update({
                        where: { id: buyUserRow[0].id },
                        data: { balance: { increment: fillQty } }
                    });
                } else {
                    await tx.assetBalance.create({
                        data: { userId: buyUserId, asset: baseAsset, balance: fillQty }
                    });
                }
                await tx.$executeRaw`
                    UPDATE "AssetBalance" SET locked = locked - ${fillQty}, "updatedAt" = NOW()
                    WHERE "userId" = ${sellUserId} AND asset = ${baseAsset} AND locked >= ${fillQty}
                `;
                await tx.ledgerEntry.create({
                    data: {
                        walletId: buyWalletId,
                        counterpartyWalletId: sellWalletId,
                        asset: baseAsset,
                        assetAmount: fillQty,
                        amount: tradeCost,
                        type: "DEBIT",
                        description: `Trade Executed: Bought ${fillQty} ${baseAsset} for ${tradeCost}`,
                        balance: buyWallet.balance
                    }
                });

                // 5. Ledger audit trail with counterparty links
                await tx.ledgerEntry.create({
                    data: {
                        walletId: buyWalletId,
                        counterpartyWalletId: sellWalletId,
                        amount: tradeCost,
                        type: "DEBIT",
                        description: `Trade Executed: Bought ${newOrder.symbol}`,
                        balance: buyWallet.balance
                    }
                });
                await tx.ledgerEntry.create({
                    data: {
                        walletId: sellWalletId,
                        counterpartyWalletId: buyWalletId,
                        amount: tradeCost,
                        type: "CREDIT",
                        description: `Trade Executed: Sold ${newOrder.symbol}`,
                        balance: sellWallet.balance
                    }
                });

                remainingQty = roundQty(remainingQty - fillQty);
            }

            // 6. Update the incoming order's remaining quantity / status
            if (executedTrades.length > 0) {
                await tx.order.update({
                    where: { id: newOrder.id },
                    data: remainingQty > 0
                        ? { quantity: remainingQty }
                        : { quantity: 0, status: "FILLED" }
                });
            }

            return executedTrades.length > 0 ? executedTrades : null;
        })

        // Fills moved balance/locked for every involved wallet - refresh the
        // Redis cache so the Lua pre-check stays consistent with Postgres.
        if (result) {
            await syncWalletsToRedis(involvedUserIds);
        }
        return result;
    }
}
export const matchOrder = async (newOrder: any) => {
    const strategy: MatchingStrategy = new PriceTimePriorityMatching();
    return await strategy.match(newOrder);
};
