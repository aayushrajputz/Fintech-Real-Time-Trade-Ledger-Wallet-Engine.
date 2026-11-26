import { z } from "zod";

const positiveAmount = z.number()
    .positive("Amount must be positive")
    .refine((v) => Number.isFinite(v), "Amount must be a finite number");

export const depositSchema = z.object({
    body: z.object({
        amount: positiveAmount,
    })
})

export const withdrawSchema = z.object({
    body: z.object({
        amount: positiveAmount,
    })
})

export const transferSchema = z.object({
    body: z.object({
        toUserId: z.string().min(1, "Recipient user ID is required"),
        amount: positiveAmount.max(1000000, "Transfer limit exceeded"),
    })
})

const FAUCET_ASSETS = ["BTC", "ETH", "SOL", "USDT", "USDC", "BNB"] as const;

export const airdropSchema = z.object({
    body: z.object({
        asset: z.enum(FAUCET_ASSETS, { message: "Unsupported asset" }),
        amount: z.number()
            .positive("Amount must be positive")
            .max(100, "Faucet amount too large")
            .refine((v) => Number.isFinite(v), "Amount must be finite"),
    })
})
