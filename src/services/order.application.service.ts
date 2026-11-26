import { prisma } from "../config/db.js";
import { sendOrderEvent } from "./kafka.service.js";
import { OrderEventDTO, OrderPublishResult, OrderSide, OrderType } from "../types/order-event.dto.js";
import { BadRequestError } from "../errors/app-errors.js";

export interface CreateOrderRequest {
    userId: string;
    symbol: string;
    side: OrderSide;
    type: OrderType;
    price: number;
    quantity: number;
    idempotencyKey?: string;
    source?: "AI_AGENT" | "REST_API";
}

export class OrderApplicationService {
    public static readonly ORDER_EVENTS_TOPIC = "order-events";

    /**
     * Ingests an AI-generated order, validates balance, creates DB record,
     * and streams to Kafka topic 'order-events' with userId partition key.
     */
    static async publishOrderStream(req: CreateOrderRequest): Promise<OrderPublishResult> {
        const { userId, symbol, side, type, price, quantity } = req;

        // 1. Validation Guards
        if (quantity <= 0) {
            return { success: false, orderId: "", message: "Order rejected", error: "Quantity must be greater than 0" };
        }
        if (price <= 0) {
            return { success: false, orderId: "", message: "Order rejected", error: "Price must be greater than 0" };
        }

        const totalCost = quantity * price;
        const idempotencyKey = req.idempotencyKey || `order:${userId}:${symbol}:${side}:${quantity}:${Date.now()}`;

        let order: { id: string } | null = null;

        try {
            // 2. Database Atomic Order Creation + Balance Lock for BUY orders
            order = await prisma.$transaction(async (tx) => {
                if (side === "SELL") {
                    const asset = symbol.split(/[_/]/)[0].toUpperCase();
                    await tx.$executeRaw`
                        INSERT INTO "AssetBalance" (id, "userId", asset, balance, locked, "updatedAt", "createdAt")
                        VALUES (gen_random_uuid()::text, ${userId}, ${asset}, 0, 0, NOW(), NOW())
                        ON CONFLICT ("userId", asset) DO NOTHING
                    `;
                    const rows = await tx.$queryRaw<any[]>`
                        SELECT balance, locked FROM "AssetBalance"
                        WHERE "userId" = ${userId} AND asset = ${asset} FOR UPDATE
                    `;
                    const bal = rows[0];
                    if (!bal || Number(bal.balance) - Number(bal.locked) < quantity) {
                        throw new BadRequestError(`Insufficient ${asset} balance to sell`);
                    }
                    await tx.assetBalance.update({
                        where: { userId_asset: { userId, asset } },
                        data: { locked: { increment: quantity } }
                    });
                }
                if (side === "BUY") {
                    const wallets = await tx.$queryRaw<any[]>`
                        SELECT * FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE
                    `;
                    const wallet = wallets[0];
                    if (!wallet || Number(wallet.balance) < totalCost) {
                        throw new BadRequestError("Insufficient balance to place BUY order");
                    }

                    await tx.wallet.update({
                        where: { userId },
                        data: {
                            balance: { decrement: totalCost },
                            locked: { increment: totalCost }
                        }
                    });
                }

                return await tx.order.create({
                    data: {
                        userId,
                        symbol,
                        type,
                        side,
                        quantity,
                        price,
                        status: "PENDING"
                    }
                });
            });

            // 3. Construct Order Event Payload
            const eventPayload: OrderEventDTO = {
                orderId: order.id,
                userId,
                symbol,
                side,
                type,
                price,
                quantity,
                totalValue: totalCost,
                idempotencyKey,
                source: req.source || "AI_AGENT",
                timestamp: Date.now()
            };

            // 4. Stream to Kafka topic 'order-events'. If publishing fails,
            // compensate so funds are not stranded in `locked`.
            try {
                await sendOrderEvent(this.ORDER_EVENTS_TOPIC, eventPayload);
            } catch (publishErr) {
                await this.compensateFailedOrder(order.id, userId, symbol, side, type, quantity, totalCost);
                throw publishErr;
            }

            return {
                success: true,
                orderId: order.id,
                message: `Order #${order.id} (${side} ${quantity} ${symbol}) published to Kafka stream successfully.`,
                event: eventPayload
            };
        } catch (err: any) {
            return {
                success: false,
                orderId: order?.id ?? "",
                message: "Order submission failed",
                error: err.message || "Failed to process and stream order"
            };
        }
    }

    private static async compensateFailedOrder(
        orderId: string,
        userId: string,
        symbol: string,
        side: OrderSide,
        type: OrderType,
        quantity: number,
        totalCost: number
    ): Promise<void> {
        try {
            await prisma.$transaction(async (tx) => {
                await tx.order.update({
                    where: { id: orderId },
                    data: { status: "FAILED" }
                });
                if (side === "SELL") {
                    const asset = symbol.split(/[_/]/)[0].toUpperCase();
                    await tx.$executeRaw`
                        UPDATE "AssetBalance" SET locked = locked - ${quantity}, "updatedAt" = NOW()
                        WHERE "userId" = ${userId} AND asset = ${asset}
                    `;
                }
                if (side === "BUY" && totalCost > 0) {
                    await tx.wallet.update({
                        where: { userId },
                        data: {
                            locked: { decrement: totalCost },
                            balance: { increment: totalCost }
                        }
                    });
                }
            });
        } catch (compErr) {
            // Compensation failure is logged by the caller's catch; the order
            // remains PENDING and can be reconciled manually.
            console.error(`Failed to compensate order ${orderId}:`, compErr);
        }
    }
}
