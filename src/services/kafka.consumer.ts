import { consumer } from "../config/kafka.js";
import { logger } from "../utils/logger.js";
import { redis } from "../config/redis.js";
import { matchOrder } from "./matching.service.js";
import { prisma } from "../config/db.js";
import { kafka } from "../config/kafka.js";
import { notifyUser } from "./ws-notification.service.js";

const DEDUP_TTL_SECONDS = 86400;

const connectWithRetry = async <T>(fn: () => Promise<T>, attempts = 5): Promise<T> => {
    let lastErr: any;
    for (let i = 1; i <= attempts; i++) {
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            logger.error(`Kafka consumer connect attempt ${i}/${attempts} failed`, err);
            await new Promise((r) => setTimeout(r, 1000 * i));
        }
    }
    throw lastErr;
};

export const runKafkaConsumer = async () => {
    try {
        await connectWithRetry(async () => {
            await consumer.connect();
            await consumer.subscribe({
                topic: "order-events",
                fromBeginning: false
            });
        });
        logger.info("Connected to Kafka Consumer successfully");

        await consumer.run({
            eachMessage: async ({ topic, partition, message }) => {
                const messageValue = message.value?.toString();
                if (!messageValue) return;

                let dedupKey: string | null = null;
                try {
                    const eventData = JSON.parse(messageValue);
                    const orderId = eventData.orderId;

                    if (!orderId) {
                        logger.warn("[Kafka Stream] Order event missing orderId, skipping", {
                            key: message.key?.toString(),
                        });
                        return;
                    }

                    // Distributed idempotent deduplication (Redis SET NX EX 86400)
                    dedupKey = `order:consumed:${orderId}`;
                    const isNewMessage = await redis.set(dedupKey, "PROCESSING", "EX", DEDUP_TTL_SECONDS, "NX");

                    if (!isNewMessage) {
                        logger.warn(`[Kafka Idempotency] Duplicate delivery skipped for orderId: ${orderId}`);
                        return;
                    }

                    logger.info(`[Kafka Stream] Ingesting order event for matching: ${orderId}`, {
                        key: message.key?.toString(),
                        symbol: eventData.symbol,
                        side: eventData.side,
                        price: eventData.price,
                        quantity: eventData.quantity,
                        source: eventData.source || "AI_AGENT"
                    });

                    const dbOrder = await prisma.order.findUnique({ where: { id: orderId } });
                    if (dbOrder && dbOrder.status === "PENDING") {
                        await matchOrder(dbOrder);
                        await redis.set(dedupKey, "MATCHED", "EX", DEDUP_TTL_SECONDS);
                        logger.info(`[Kafka Stream] Order ${orderId} matched successfully`);
                    } else {
                        await redis.del(dedupKey);
                    }
                } catch (err: any) {
                    // Release the dedup marker and rethrow so KafkaJS does NOT
                    // commit the offset - the message will be redelivered.
                    if (dedupKey) {
                        await redis.del(dedupKey).catch(() => { });
                    }
                    logger.error(`[Kafka Stream Error] Failed processing order event:`, err);
                    throw err;
                }
            }
        });
    } catch (error) {
        logger.error("[Kafka Stream] Failed to Connect or Listen to Kafka", error);
    }
};
const tradeConsumer = kafka.consumer({ groupId: "node-trade-settlement-group" });

export const runTradeSettlementConsumer = async () => {
    await connectWithRetry(async () => {
        await tradeConsumer.connect();
        await tradeConsumer.subscribe({ topic: "trade-events", fromBeginning: false });
    });
    logger.info("Connected to Go Trade Settlement Consumer (trade-events)");

    await tradeConsumer.run({
        eachMessage: async ({ message }) => {
            const raw = message.value?.toString();
            if (!raw) return;

            const trade = JSON.parse(raw) as {
                buyOrderId: string;
                sellOrderId: string;
                symbol: string;
                price: number;
                quantity: number;
            };

            const dedupKey = `${trade.buyOrderId}:${trade.sellOrderId}`;

            try {
                const settled = await prisma.$transaction(async (tx) => {
                    await tx.settledTrade.create({
                        data: {
                            dedupKey,
                            buyOrderId: trade.buyOrderId,
                            sellOrderId: trade.sellOrderId,
                            symbol: trade.symbol,
                            price: trade.price,
                            quantity: trade.quantity,
                        },
                    });

                    const [buyOrder, sellOrder] = await Promise.all([
                        tx.order.update({ where: { id: trade.buyOrderId }, data: { status: "FILLED" } }),
                        tx.order.update({ where: { id: trade.sellOrderId }, data: { status: "FILLED" } }),
                    ]);

                    return { buyOrder, sellOrder };
                });

                notifyUser(settled.buyOrder.userId, "order:updated", { orderId: settled.buyOrder.id, status: "FILLED" });
                notifyUser(settled.sellOrder.userId, "order:updated", { orderId: settled.sellOrder.id, status: "FILLED" });
            } catch (err: any) {
                if (err?.code === "P2002") {
                    logger.info(`[Go Trade Settlement] Duplicate trade ${dedupKey} skipped`);
                    return;
                }
                throw err;
            }
        },
    });
};