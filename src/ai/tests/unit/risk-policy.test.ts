import { describe, it, expect, vi, beforeEach } from "vitest";
import { evaluateTransferRisk } from "../../../services/risk-policy.service.js";
import { prisma } from "../../../config/db.js";
import { redis } from "../../../config/redis.js";

vi.mock("../../../config/db.js", () => ({
    prisma: {
        wallet: {
            findUnique: vi.fn(),
        },
        ledgerEntry: {
            count: vi.fn(),
            aggregate: vi.fn(),
        },
    },
}));

vi.mock("../../../config/redis.js", () => ({
    redis: {
        get: vi.fn(),
    },
}));

describe("🛡️ Day 23: Multi-Factor Risk Policy Engine (RAY)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("should ALLOW low-risk transfer to known beneficiary with normal amount", async () => {
        (redis.get as any).mockResolvedValue("1");
        (prisma.wallet.findUnique as any).mockResolvedValue({ id: "wallet-bob" });
        (prisma.ledgerEntry.count as any).mockResolvedValue(5);
        (prisma.ledgerEntry.aggregate as any).mockResolvedValue({
            _avg: { amount: 1000 },
        });

        const result = await evaluateTransferRisk({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 1200,
        });

        expect(result.score).toBe(0);
        expect(result.action).toBe("ALLOW");
        expect(result.reasons).toEqual([]);
        expect(result.factors.isNewBeneficiary).toBe(false);
    });

    it("should SUSPEND when high velocity (+25) combines with new beneficiary (+25)", async () => {
        (redis.get as any).mockResolvedValue("3");
        (prisma.wallet.findUnique as any).mockResolvedValue({ id: "wallet-charlie" });
        (prisma.ledgerEntry.count as any).mockResolvedValue(0);
        (prisma.ledgerEntry.aggregate as any).mockResolvedValue({
            _avg: { amount: 500 },
        });

        const result = await evaluateTransferRisk({
            senderUserId: "user-alice",
            recipientUserId: "user-charlie",
            amount: 500,
        });

        expect(result.score).toBe(50);
        expect(result.action).toBe("SUSPEND");
        expect(result.reasons).toContain("HIGH_VELOCITY_TRANSFERS");
        expect(result.reasons).toContain("NEW_BENEFICIARY");
    });

    it("should SUSPEND on new beneficiary (+25) + 3x amount anomaly (+30)", async () => {
        (redis.get as any).mockResolvedValue("0");
        (prisma.wallet.findUnique as any).mockResolvedValue(null);
        (prisma.ledgerEntry.aggregate as any).mockResolvedValue({
            _avg: { amount: 1000 },
        });

        const result = await evaluateTransferRisk({
            senderUserId: "user-alice",
            recipientUserId: "user-unknown",
            amount: 5000,
        });

        expect(result.score).toBe(55);
        expect(result.action).toBe("SUSPEND");
        expect(result.reasons).toContain("NEW_BENEFICIARY");
        expect(result.reasons).toContain("AMOUNT_ANOMALY_3X");
        expect(result.factors.amountDeviationRatio).toBe(5);
    });
});
