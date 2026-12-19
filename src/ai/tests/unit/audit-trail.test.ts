import { describe, it, expect } from "vitest";
import {
    appendAuditLog,
    getAuditChain,
    verifyAuditChain,
} from "../../../services/audit-trail.service.js";

describe("🔐 Day 26: Cryptographic Hash-Chained Audit Trail", () => {
    it("should append linked audit entries and pass chain verification", () => {
        const e1 = appendAuditLog({
            userId: "user-alice",
            action: "AI_TRANSFER_EVALUATED",
            prompt: "Send 500 to Bob",
            toolName: "transfer_funds",
            payload: { recipient: "user-bob", amount: 500, riskScore: 0 },
        });

        const e2 = appendAuditLog({
            userId: "user-alice",
            action: "AI_TRANSFER_COMPLETED",
            toolName: "transfer_funds",
            payload: { recipient: "user-bob", amount: 500, status: "COMPLETED" },
        });

        expect(e1.prevHash).toBe("GENESIS");
        expect(e2.prevHash).toBe(e1.hash);

        const verification = verifyAuditChain(getAuditChain());
        expect(verification.valid).toBe(true);
        expect(verification.brokenAtIndex).toBeUndefined();
    });

    it("should detect tampering when payload is modified", () => {
        const chain = getAuditChain();
        const tamperedChain = chain.map((entry, idx) =>
            idx === 0
                ? { ...entry, payload: { ...entry.payload, amount: 999999 } }
                : entry
        );

        const verification = verifyAuditChain(tamperedChain);
        expect(verification.valid).toBe(false);
        expect(verification.brokenAtIndex).toBe(0);
    });

    it("should detect broken prevHash link", () => {
        const chain = getAuditChain();
        const brokenChain = chain.map((entry, idx) =>
            idx === 1 ? { ...entry, prevHash: "forged-hash" } : entry
        );

        const verification = verifyAuditChain(brokenChain);
        expect(verification.valid).toBe(false);
        expect(verification.brokenAtIndex).toBe(1);
    });
});
