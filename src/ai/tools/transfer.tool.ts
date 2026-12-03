import { evaluateTransferRisk } from "../../services/risk-policy.service.js";
import { redis } from "../../config/redis.js";
import { createApprovalChallenge } from "../../services/hitl-approval.service.js";


export type GuardedTransferResult =
    | {
        status: "SUSPENDED_REQUIRES_2FA";
        score: number;
        reasons: string[];
        approvalToken: string;
        expiresInSeconds: number;
        message: string;
    }
    | {
        status: "COMPLETED";
        score: number;
        data: unknown;
    };

export async function executeGuardedTransfer(
    senderUserId: string,
    recipientUserId: string,
    amount: number,
    executeLedgerTransfer: () => Promise<unknown>
): Promise<GuardedTransferResult> {
    const risk = await evaluateTransferRisk({
        senderUserId,
        recipientUserId,
        amount,
    });

    if (risk.action === "SUSPEND") {
        const challenge = await createApprovalChallenge({
            senderUserId,
            recipientUserId,
            amount,
        });

        return {
            status: "SUSPENDED_REQUIRES_2FA",
            score: risk.score,
            reasons: risk.reasons,
            approvalToken: challenge.approvalToken,
            expiresInSeconds: challenge.expiresInSeconds,
            message: `Transfer of ${amount} suspended for 2FA approval (Risk Score: ${risk.score}/100).`,
        };
    }

    const result = await executeLedgerTransfer();

    const velocityKey = `risk:velocity:${senderUserId}`;
    const count = await redis.incr(velocityKey);
    if (count === 1) {
        await redis.expire(velocityKey, 3600);
    }

    return {
        status: "COMPLETED",
        score: risk.score,
        data: result,
    };
}