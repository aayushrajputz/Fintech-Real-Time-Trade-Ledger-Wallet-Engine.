import { prisma } from "../config/db.js";
import { redis } from "../config/redis.js";

export interface RiskEvaluationInput {
    senderUserId: string;
    recipientUserId: string;
    amount: number;
}

export interface RiskFactorDetails {
    velocityCount1h: number;
    isNewBeneficiary: boolean;
    historicalAverageAmount: number;
    amountDeviationRatio: number;
    graphCycleDetected?: boolean;
}

export interface RiskEvaluationResult {
    score: number;
    action: "ALLOW" | "SUSPEND";
    reasons: string[];
    factors: RiskFactorDetails;
}

export const RISK_SCORE_THRESHOLD = 40; // Score >= 40 means SUSPEND

export async function evaluateTransferRisk(
    input: RiskEvaluationInput
): Promise<RiskEvaluationResult> {
    let score = 0;
    const reasons: string[] = [];

    // 1. Velocity Check (1-hour window via Redis)
    let velocityCount1h = 0;
    try {
        const velocityKey = `risk:velocity:${input.senderUserId}`;
        const rawCount = await redis.get(velocityKey);
        velocityCount1h = rawCount ? parseInt(rawCount, 10) : 0;

        if (velocityCount1h >= 3) {
            score += 25;
            reasons.push("HIGH_VELOCITY_TRANSFERS");
        }
    } catch {
        // Best-effort Redis check; continue to DB checks if Redis is unavailable
    }

    // 2. Beneficiary Novelty Check (Prisma)
    const recipientWallet = await prisma.wallet.findUnique({
        where: { userId: input.recipientUserId },
        select: { id: true },
    });
    const priorTransfersToRecipient = recipientWallet
        ? await prisma.ledgerEntry.count({
            where: {
                wallet: { userId: input.senderUserId },
                counterpartyWalletId: recipientWallet.id,
                type: "DEBIT",
            },
        })
        : 0;
    const isNewBeneficiary = priorTransfersToRecipient === 0;
    if (isNewBeneficiary) {
        score += 25;
        reasons.push("NEW_BENEFICIARY");
    }

    // 3. Historical Amount Deviation (3x Average)
    const avgResult = await prisma.ledgerEntry.aggregate({
        where: {
            wallet: { userId: input.senderUserId },
            type: "DEBIT",
        },
        _avg: { amount: true },
    });
    const historicalAverageAmount = avgResult._avg?.amount
        ? Number(avgResult._avg.amount)
        : 0;
    const amountDeviationRatio =
        historicalAverageAmount > 0 ? input.amount / historicalAverageAmount : 0;

    if (historicalAverageAmount > 0 && amountDeviationRatio > 3) {
        score += 30;
        reasons.push("AMOUNT_ANOMALY_3X");
    }

    return {
        score,
        action: score >= RISK_SCORE_THRESHOLD ? "SUSPEND" : "ALLOW",
        reasons,
        factors: {
            velocityCount1h,
            isNewBeneficiary,
            historicalAverageAmount,
            amountDeviationRatio,
        },
    };
}
