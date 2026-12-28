import crypto from "crypto";
import { Request, Response } from "express";
import { prisma } from "../config/db.js";
import { redis } from "../config/redis.js";

export function verifyRazorpaySignature(
    rawBody: string,
    signature: string,
    secret: string
): boolean {
    const expected = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");

    if (signature.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
export async function handleRazorpayWebhook(req: Request, res: Response) {
    const signature = req.headers["x-razorpay-signature"] as string | undefined;
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!secret) {
        return res.status(500).json({ success: false, message: "RAZORPAY_WEBHOOK_SECRET is not configured" });
    }

    if (!signature || !verifyRazorpaySignature(JSON.stringify(req.body), signature, secret)) {
        return res.status(401).json({ success: false, message: "Invalid Razorpay signature" });
    }

    const event = req.body;
    if (event.event !== "payment.captured") {
        return res.status(200).json({ success: true, ignored: true });
    }

    const payment = event.payload?.payment?.entity;
    const paymentId = payment?.id as string | undefined;
    const userId = payment?.notes?.userId as string | undefined;
    const amountInr = payment?.amount ? Number(payment.amount) / 100 : 0;

    if (!paymentId || !userId || amountInr <= 0) {
        return res.status(400).json({ success: false, message: "Invalid payment payload" });
    }


    const acquired = await redis.set(`webhook:rzp:${paymentId}`, "1", "EX", 86400, "NX");
    if (!acquired) {
        return res.status(200).json({ success: true, duplicate: true });
    }

    await prisma.$transaction(async (tx) => {
        const wallet = await tx.wallet.update({
            where: { userId },
            data: { balance: { increment: amountInr } },
        });

        await tx.ledgerEntry.create({
            data: {
                walletId: wallet.id,
                amount: amountInr,
                type: "CREDIT",
                description: `Razorpay deposit (${paymentId})`,
                balance: wallet.balance,
            },
        });

        await redis.hset(`wallet:${userId}`, "balance", Number(wallet.balance).toString());
    });

    return res.status(200).json({ success: true, creditedInr: amountInr, paymentId });
}