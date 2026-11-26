import { prisma } from "../config/db.js";
import { redis } from "../config/redis.js";
import * as walletRepo from "../repositories/wallet.repository.js";
import * as walletService from "../services/wallet.service.js";
import { withExponentialBackOff } from "./utils/retry.js";
import { OrderApplicationService } from "../services/order.application.service.js";
import { WalletApplicationService } from "../services/wallet.application.service.js";
import { auditEntityGraph } from "./rag/graph.service.js";




export interface GetWalletBalanceArgs {
    userId: string
}

export async function executeGetWalletBalance(args: GetWalletBalanceArgs) {
    const walletKey = `wallet:${args.userId}`;

    // 1. Direct DB Query for 100% Accuracy (Source of Truth)
    try {
        const wallet = await walletRepo.findByUserId(args.userId);
        if (!wallet) {
            return {
                error: `Wallet not found for userId: ${args.userId}`,
            };
        }

        // 2. Sync / Correct the Redis Cache immediately
        await redis.hset(walletKey, "balance", wallet.balance.toString());
        await redis.hset(walletKey, "locked", wallet.locked.toString());

        return {
            userId: args.userId,
            balance: Number(wallet.balance),
            locked: Number(wallet.locked),
            source: "POSTGRESQL_SYNCED",
        };
    } catch (err: any) {
        // If DB is temporarily down, fallback to Redis Read
        const cachedBalance = await redis.hget(walletKey, "balance");
        const cachedLocked = await redis.hget(walletKey, "locked");

        if (cachedBalance !== null) {
            return {
                userId: args.userId,
                balance: parseFloat(cachedBalance),
                locked: parseFloat(cachedLocked || "0"),
                source: "REDIS_FALLBACK",
            };
        }

        return {
            error: `Failed to fetch wallet: ${err.message}`,
        };
    }
}



export interface TransferFundsArgs {
    senderUserId: string;
    receiverUserId: string;
    amount: number;
    customIdempotencyKey?: string;
}

export async function executeTransferFunds(args: TransferFundsArgs) {
    return await WalletApplicationService.executeSafeP2PTransfer({
        senderUserId: args.senderUserId,
        receiverUserId: args.receiverUserId,
        amount: Number(args.amount),
        customIdempotencyKey: args.customIdempotencyKey,
    });
}
export interface GetTransactionHistoryArgs {
    userId: string;
    limit?: number;
}

export async function executeGetTransactionHistory(args: GetTransactionHistoryArgs) {
    try {
        const limit = args.limit || 5;
        const history = await walletService.ledgerHistory(args.userId, limit);

        return {
            success: true,
            userId: args.userId,
            count: history.entries.length,
            transactions: history.entries.map((entry) => ({
                id: entry.id,
                type: entry.type,
                amount: Number(entry.amount),
                balanceAfter: Number(entry.balance),
                description: entry.description,
                date: entry.createdAt,
            })),
        };
    } catch (error: any) {
        return {
            success: false,
            error: error.message || "Failed to fetch transaction history",
        };
    }
}
export async function executeSearchUser(args: { query: string }) {
    try {
        const users = await prisma.user.findMany({
            where: {
                OR: [
                    { name: { contains: args.query, mode: "insensitive" } },
                    { email: { contains: args.query, mode: "insensitive" } },
                ],
            },
            select: {
                id: true,
                name: true,
                email: true,
            },
            take: 5,
        });
        if (users.length === 0) {
            return { found: false, message: `No user found matching '${args.query}'` };
        }
        return {
            found: true,
            users: users,
        };
    } catch (err: any) {
        return { found: false, error: err.message };
    }
}
export async function executePlaceTradingOrder(args: {
    userId: string;
    symbol: string;
    side: "BUY" | "SELL";
    price: number;
    quantity: number;
    idempotencyKey?: string;
}) {
    const result = await OrderApplicationService.publishOrderStream({
        userId: args.userId,
        symbol: args.symbol,
        side: args.side,
        type: "LIMIT",
        price: Number(args.price),
        quantity: Number(args.quantity),
        idempotencyKey: args.idempotencyKey,
        source: "AI_AGENT"

    })

    if (!result.success) {
        return {
            success: false,
            error: result.error || "failed to submit trading order to stream"
        }
    }

    return {
        success: true,
        message: result.message,
        orderId: result.orderId,
        symbol: args.symbol,
        side: args.side,
        price: args.price,
        quantity: args.quantity,
        status: "QUEUED_TO_KAFKA",
        event: result.event,
    }
}



const FETCH_TIMEOUT_MS = 5000;

// Fetches the live USD->INR rate via CoinGecko (tether quoted in INR is a
// close proxy for the fiat rate). Cached in Redis for 5 minutes.
const getUsdInrRate = async (): Promise<number> => {
    const cacheKey = "fx:usd_inr";
    const cached = await redis.get(cacheKey);
    if (cached) {
        const rate = parseFloat(cached);
        if (Number.isFinite(rate) && rate > 0) return rate;
    }

    const response = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr",
        { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
    );
    if (!response.ok) {
        throw new Error(`FX rate provider HTTP error: ${response.status}`);
    }
    const data: any = await response.json();
    const rate = data?.tether?.inr;
    if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error("FX rate provider returned invalid rate");
    }

    await redis.set(cacheKey, String(rate), "EX", 300);
    return rate;
};

export async function executeGetMarketTicker(args: { symbol: string }) {
    try {
        // 1. Clean Symbol format: e.g. "BTC/INR", "ETH", "sol" -> "BTC", "ETH", "SOL"
        const rawSymbol = args.symbol.toUpperCase().replace("/INR", "").replace("/USDT", "").trim();
        const redisKey = `ticker:${rawSymbol}INR`;

        // 2. Fast Path: Check Redis Ticker Cache
        const cachedPrice = await redis.get(redisKey);
        if (cachedPrice) {
            const lastPrice = parseFloat(cachedPrice);
            if (Number.isFinite(lastPrice)) {
                const usdInr = await getUsdInrRate().catch(() => null);
                return {
                    symbol: `${rawSymbol}/INR`,
                    lastPrice,
                    priceUSD: usdInr ? Math.round((lastPrice / usdInr) * 100) / 100 : undefined,
                    currency: "INR",
                    source: "REDIS_LIVE_CACHE",
                };
            }
        }
        const binancePair = `${rawSymbol}USDT`;

        let priceInUsd = 0;
        let source = "BINANCE_REALTIME";

        try {
            const response = await withExponentialBackOff(async () => {
                const res = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${binancePair}`, {
                    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
                });
                if (!res.ok) {
                    throw new Error(`Binance HTTP error: ${res.status}`);
                }
                return res;
            }, { maxRetries: 2, baseDelaysMs: 150 });

            const data: any = await response.json();
            priceInUsd = parseFloat(data.price);
            if (!Number.isFinite(priceInUsd) || priceInUsd <= 0) {
                throw new Error("Binance returned invalid price");
            }

        } catch (binanceErr: any) {
            console.warn(`Binance failed after retries. Switching to CoinGecko Fallback...`);

            source = "COINGECKO_FALLBACK";
            const coinMap: Record<string, string> = {
                BTC: "bitcoin",
                ETH: "ethereum",
                SOL: "solana",
                BNB: "binancecoin",
                XRP: "ripple",
                DOGE: "dogecoin",
                ADA: "cardano",
                AVAX: "avalanche-2",
                DOT: "polkadot",
                MATIC: "matic-network",
                POL: "polygon-ecosystem-token",
                NEAR: "near",
                SUI: "sui",
                LINK: "chainlink",
                SHIB: "shiba-inu",
                PEPE: "pepe",
                USDT: "tether",
                USDC: "usd-coin",
            };

            const coinId = coinMap[rawSymbol] || rawSymbol.toLowerCase();

            try {
                const cgResponse = await fetch(
                    `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coinId)}&vs_currencies=usd`,
                    { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
                );
                if (!cgResponse.ok) {
                    throw new Error(`CoinGecko HTTP error: ${cgResponse.status}`);
                }
                const cgData: any = await cgResponse.json();
                priceInUsd = cgData[coinId]?.usd;
            } catch (cgErr: any) {
                console.warn(`CoinGecko fallback failed: ${cgErr?.message}`);
            }

            if (!Number.isFinite(priceInUsd) || priceInUsd <= 0) {
                // Last resort: serve the last known good price if we have one,
                // otherwise report that pricing is unavailable - never invent one.
                const lkgPrice = await redis.get(`ticker:lkg:${rawSymbol}`);
                if (!lkgPrice) {
                    return {
                        symbol: `${rawSymbol}/INR`,
                        error: `Live price unavailable for ${rawSymbol}. Please try again later.`,
                        source: "PRICE_UNAVAILABLE",
                    };
                }
                const lkgUsd = await getUsdInrRate().catch(() => null);
                return {
                    symbol: `${rawSymbol}/INR`,
                    lastPrice: parseFloat(lkgPrice),
                    priceUSD: lkgUsd ? Math.round((parseFloat(lkgPrice) / lkgUsd) * 100) / 100 : undefined,
                    currency: "INR",
                    source: "REDIS_LAST_KNOWN_PRICE",
                    stale: true,
                };
            }
        }

        // Convert USD -> INR using the live FX rate
        const usdInr = await getUsdInrRate();
        const priceInInr = Math.round(priceInUsd * usdInr * 100) / 100;

        // Cache in Redis for 10 seconds TTL
        await redis.set(redisKey, priceInInr.toString(), "EX", 10);
        await redis.set(`ticker:lkg:${rawSymbol}`, priceInInr.toString(), "EX", 60 * 60);

        return {
            symbol: `${rawSymbol}/INR`,
            priceUSD: priceInUsd,
            lastPrice: priceInInr,
            currency: "INR",
            source: source,
            timestamp: new Date().toISOString(),
        }
    } catch (err: any) {
        return {
            error: `Live market fetch failed: ${err.message}`,
        };
    }
}

export async function executeAuditEntityGraph(args: { entityId: string; maxHops?: number; requesterId?: string }) {
    try {
        // Ownership guard: callers may only audit their own user ID or their
        // own wallet ID. Arbitrary entity audits are rejected.
        if (args.requesterId) {
            const requesterWallet = await prisma.wallet.findUnique({
                where: { userId: args.requesterId },
                select: { id: true }
            });
            const allowedIds = new Set([args.requesterId, requesterWallet?.id].filter(Boolean));
            if (!allowedIds.has(args.entityId)) {
                return {
                    success: false,
                    error: "Access denied: you can only audit your own user or wallet entity."
                };
            }
        }

        const report = await auditEntityGraph(args.entityId, args.maxHops ?? 2);
        return {
            success: true,
            targetEntity: report.targetEntityId,
            hasBlacklistedConnection: report.hasBlacklistedConnection,
            riskScore: report.highestRiskScore,
            summary: report.graphContextText,
            flaggedPaths: report.flaggedPaths
        };
    } catch (err: any) {
        return {
            success: false,
            error: `Graph traversal failed: ${err?.message}`
        };
    }
}
