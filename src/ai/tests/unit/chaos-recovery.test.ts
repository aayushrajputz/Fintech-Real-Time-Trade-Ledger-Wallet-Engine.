import { describe, it, expect, vi, beforeEach } from "vitest";
import { executeGuardedTransfer } from "../../tools/transfer.tool.js";
import { evaluateTransferRisk } from "../../../services/risk-policy.service.js";
import { sanitizeDbError } from "../../utils/security-guardrails.js";
import { prisma } from "../../../config/db.js";
import { redis } from "../../../config/redis.js";

vi.mock("../../../config/db.js", () => ({
    prisma: {
        wallet: { findUnique: vi.fn() },
        ledgerEntry: { count: vi.fn(), aggregate: vi.fn() },
    },
}));

vi.mock("../../../config/redis.js", () => ({
    redis: {
        get: vi.fn(),
        incr: vi.fn(),
        expire: vi.fn(),
        set: vi.fn(),
        getdel: vi.fn(),
    },
}));

describe("🌪️ Day 28: Chaos & Failure Recovery Testing", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("should NOT increment velocity counter if ledger transfer fails (DB outage)", async () => {
        (redis.get as any).mockResolvedValue("0");
        (prisma.wallet.findUnique as any).mockResolvedValue({ id: "wallet-bob" });
        (prisma.ledgerEntry.count as any).mockResolvedValue(3);
        (prisma.ledgerEntry.aggregate as any).mockResolvedValue({ _avg: { amount: 1000 } });

        const failingLedgerTx = vi.fn().mockRejectedValue(
            new Error("P1001: Can't reach database server at localhost:5432")
        );

        await expect(
            executeGuardedTransfer("user-alice", "user-bob", 500, failingLedgerTx)
        ).rejects.toThrow("P1001");

        expect(redis.incr).not.toHaveBeenCalled();
    });

    it("should gracefully degrade to DB checks when Redis times out", async () => {
        (redis.get as any).mockRejectedValue(new Error("ETIMEDOUT: Redis connection timed out"));
        (prisma.wallet.findUnique as any).mockResolvedValue({ id: "wallet-bob" });
        (prisma.ledgerEntry.count as any).mockResolvedValue(2);
        (prisma.ledgerEntry.aggregate as any).mockResolvedValue({ _avg: { amount: 1000 } });

        const risk = await evaluateTransferRisk({
            senderUserId: "user-alice",
            recipientUserId: "user-bob",
            amount: 1000,
        });

        expect(risk.action).toBe("ALLOW");
        expect(risk.factors.velocityCount1h).toBe(0);
    });

    it("should sanitize raw DB outage errors before returning to LLM", () => {
        const dbOutage = new Error("connect ECONNREFUSED 127.0.0.1:5432");
        const safeMsg = sanitizeDbError(dbOutage);

        expect(safeMsg).toBe("Database operation failed. Please verify your inputs and try again.");
        expect(safeMsg).not.toContain("5432");
    });
});
