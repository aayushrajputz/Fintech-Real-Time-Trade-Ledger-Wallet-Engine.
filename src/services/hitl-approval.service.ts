import crypto from "crypto"
import { redis } from "../config/redis.js"
import { env } from "../config/env.config.js"


export interface PendingTransferPayload {
    senderUserId: string,
    recipientUserId: string,
    amount: number,
    threadId?: string


}


const APPROVAL_TTL_SEC = 300;
function signTokenId(tokenId: string): string {
    return crypto
        .createHmac("sha256", env.JWT_SECRET)
        .update(tokenId)
        .digest("hex")
}

export async function createApprovalChallenge(payload: PendingTransferPayload) {
    const tokenId = crypto.randomBytes(24).toString("hex");
    const signature = signTokenId(tokenId)
    const approvalToken = `${tokenId}.${signature}`

    await redis.set(
        `hitl:approval:${tokenId}`,
        JSON.stringify(payload),
        "EX",
        APPROVAL_TTL_SEC

    )

    return {
        approvalToken,
        expiresInSeconds: APPROVAL_TTL_SEC
    }


}
export async function verifyAndConsumeApproval(
    approvalToken: string,
    requestingUserId: string
): Promise<PendingTransferPayload> {
    const parts = approvalToken.split(".");
    if (parts.length !== 2) {
        throw new Error("Malformed approval token");
    }

    const [tokenId, providedSig] = parts;
    const expectedSig = signTokenId(tokenId);

    // Constant-time comparison to prevent timing attacks
    const sigValid =
        providedSig.length === expectedSig.length &&
        crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig));

    if (!sigValid) {
        throw new Error("Invalid approval token signature");
    }

    // Atomic single-use read + delete (prevents replay attacks)
    const raw = await redis.getdel(`hitl:approval:${tokenId}`);
    if (!raw) {
        throw new Error("Approval token expired or already used");
    }

    const payload = JSON.parse(raw) as PendingTransferPayload;
    if (payload.senderUserId !== requestingUserId) {
        throw new Error("Forbidden: approval token belongs to another user");
    }

    return payload;
}