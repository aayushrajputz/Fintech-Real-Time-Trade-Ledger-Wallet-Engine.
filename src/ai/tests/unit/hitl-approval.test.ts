import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    createApprovalChallenge,
    verifyAndConsumeApproval,
} from "../../../services/hitl-approval.service.js";
import { redis } from "../../../config/redis.js";

const mockStore = vi.hoisted(() => new Map<string, string>());

vi.mock("../../../config/redis.js", () => ({
    redis: {
        set: vi.fn(async (key: string, val: string) => {
            mockStore.set(key, val);
            return "OK";
        }),
        getdel: vi.fn(async (key: string) => {
            const val = mockStore.get(key) ?? null;
            mockStore.delete(key);
            return val;
        }),
    },
}));

describe("🔐 Day 24: Async 2FA & HITL Security Audit", () => {
    beforeEach(() => {
        mockStore.clear();
        vi.clearAllMocks();
    });

    it("should create a signed challenge and allow single-use consumption by owner", async () => {
        const { approvalToken, expiresInSeconds } = await createApprovalChallenge({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 5000,
        });

        expect(expiresInSeconds).toBe(300);
        expect(approvalToken).toContain(".");

        const payload = await verifyAndConsumeApproval(approvalToken, "user-alice");
        expect(payload.senderUserId).toBe("user-alice");
        expect(payload.recipientUserId).toBe("user-bob");
        expect(payload.amount).toBe(5000);
    });

    it("should block REPLAY ATTACK on second use of the same token", async () => {
        const { approvalToken } = await createApprovalChallenge({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 5000,
        });

        await verifyAndConsumeApproval(approvalToken, "user-alice");

        await expect(
            verifyAndConsumeApproval(approvalToken, "user-alice")
        ).rejects.toThrow("Approval token expired or already used");
    });

    it("should reject forged or tampered HMAC signature", async () => {
        const { approvalToken } = await createApprovalChallenge({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 5000,
        });

        const [tokenId] = approvalToken.split(".");
        const forgedToken = `${tokenId}.${"a".repeat(64)}`;

        await expect(
            verifyAndConsumeApproval(forgedToken, "user-alice")
        ).rejects.toThrow("Invalid approval token signature");
    });

    it("should block cross-user IDOR approval bypass", async () => {
        const { approvalToken } = await createApprovalChallenge({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 5000,
        });

        await expect(
            verifyAndConsumeApproval(approvalToken, "user-attacker")
        ).rejects.toThrow("Forbidden: approval token belongs to another user");
    });
});
