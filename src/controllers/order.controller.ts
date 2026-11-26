import { Request, Response, NextFunction } from "express";
import { orderQueue } from "../config/queue.js";
import { reserveBalanceAtomic } from "../scripts/wallet.lua.js";
import { BadRequestError } from "../errors/app-errors.js";
import { randomUUID } from "crypto";

export const placeOrder = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { symbol, type, side, quantity, price } = req.body;
        const userId = req.user!.id;

        // Only BUY LIMIT orders lock fiat. MARKET orders are rejected by the
        // validator and SELL orders have no fiat leg to reserve.
        if (side === "BUY") {
            const totalCost = quantity * price;
            const balanceReserved = await reserveBalanceAtomic(userId, totalCost);

            if (!balanceReserved) {
                throw new BadRequestError("Insufficient wallet balance");
            }
        }

        const orderData = {
            clientOrderId: randomUUID(),
            userId,
            symbol,
            type,
            side,
            quantity,
            price,
        };

        // Queue for background processing: the worker persists the order,
        // locks DB funds, and runs the matcher inside a transaction.
        const job = await orderQueue.add("process-order", orderData);

        return res.status(202).json({
            success: true,
            message: "Order placed successfully and is being processed",
            data: {
                jobId: job.id,
                status: "PENDING"
            }
        });
    } catch (error) {
        next(error);
    }
};
