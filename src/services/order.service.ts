import { BadRequestError } from "../errors/app-errors.js";
import { matchOrder } from "./matching.service.js";
import { prisma } from "../config/db.js";
import { redis } from "../config/redis.js";

// Keep the Redis wallet cache consistent with Postgres after settlement so
// the Lua balance pre-check never drifts from the source of truth.
const syncWalletToRedis = async (userId: string) => {
    try {
        const wallet = await prisma.wallet.findUnique({ where: { userId } });
        if (wallet) {
            await redis.hset(`wallet:${userId}`, "balance", Number(wallet.balance).toString());
            await redis.hset(`wallet:${userId}`, "locked", Number(wallet.locked).toString());
        }
    } catch {
        // Cache sync is best-effort; Postgres remains authoritative
    }
};

export const placeOrder = async (
    userId: string,
    symbol: string,
    type: "LIMIT" | "MARKET",
    side: "BUY" | "SELL",
    quantity: number,
    price?: number
) => {
    const orderPrice = price || 0;
    const totalCost = quantity * orderPrice;

    const order = await prisma.$transaction(async (tx) => {

        let wallet: any = (await tx.$queryRaw`
            SELECT * FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE
        ` as any[])[0];

        if (!wallet) {
            throw new BadRequestError("Wallet not found");
        }

        // SELL orders must lock the crypto asset being sold - otherwise a
        // user could sell inventory they don't own.
        if (side === "SELL") {
            const asset = symbol.split(/[_/]/)[0].toUpperCase();
            const rows = await tx.$queryRaw<any[]>`
                INSERT INTO "AssetBalance" (id, "userId", asset, balance, locked, "updatedAt", "createdAt")
                VALUES (gen_random_uuid()::text, ${userId}, ${asset}, 0, 0, NOW(), NOW())
                ON CONFLICT ("userId", asset) DO NOTHING
                RETURNING id
            `;
            const lockedRows = await tx.$queryRaw<any[]>`
                SELECT balance, locked FROM "AssetBalance"
                WHERE "userId" = ${userId} AND asset = ${asset} FOR UPDATE
            `;
            const bal = lockedRows[0];
            if (!bal || Number(bal.balance) - Number(bal.locked) < quantity) {
                throw new BadRequestError(`Insufficient ${asset} balance to sell`);
            }
            await tx.assetBalance.update({
                where: { userId_asset: { userId, asset } },
                data: { locked: { increment: quantity } }
            });
        }

        // If BUY order, lock/block the required fiat balance
        if (side === "BUY" && type === "LIMIT") {
            if (Number(wallet.balance) < totalCost) {
                throw new BadRequestError("Insufficient available balance");
            }

            await tx.wallet.update({
                where: { userId },
                data: {
                    balance: { decrement: totalCost },
                    locked: { increment: totalCost }
                }
            });
        }

        const createdOrder = await tx.order.create({
            data: {
                userId,
                symbol,
                type,
                side,
                quantity,
                price: orderPrice,
                status: "PENDING"
            }
        });

        return createdOrder;
    });

    // Matching runs after commit. If it fails, compensate: mark the order
    // FAILED and release the locked BUY funds so they are not stranded.
    try {
        await matchOrder(order);
        // Re-sync involved wallets: fills move balance/locked in Postgres.
        await syncWalletToRedis(userId);
        const refreshed = await prisma.order.findUnique({ where: { id: order.id } });
        return refreshed ?? order;
    } catch (matchErr) {
        await prisma.$transaction(async (tx) => {
            await tx.order.update({
                where: { id: order.id },
                data: { status: "FAILED" }
            });
            if (side === "BUY" && type === "LIMIT") {
                await tx.wallet.update({
                    where: { userId },
                    data: {
                        locked: { decrement: totalCost },
                        balance: { increment: totalCost }
                    }
                });
            }
            if (side === "SELL") {
                const asset = symbol.split(/[_/]/)[0].toUpperCase();
                await tx.$executeRaw`
                    UPDATE "AssetBalance" SET locked = locked - ${quantity}, "updatedAt" = NOW()
                    WHERE "userId" = ${userId} AND asset = ${asset}
                `;
            }
        });
        return { ...order, status: "FAILED", matchError: (matchErr as Error).message };
    }

    return order;
}; 
