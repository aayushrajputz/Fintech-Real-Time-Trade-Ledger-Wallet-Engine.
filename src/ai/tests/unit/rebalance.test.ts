import { describe, it, expect } from "vitest";
import {
    generateRebalancePlan,
    executeRebalancePlan,
} from "../../../services/rebalance.service.js";

describe("⚖️ Day 27: Staged Autonomous Rebalancing Agent", () => {
    const sampleHoldings = [
        { asset: "BTC", quantity: 0.014, priceInr: 5000000 }, // ₹70,000 (70%)
        { asset: "ETH", quantity: 0.15, priceInr: 200000 },   // ₹30,000 (30%)
    ];
    const targetWeights = { BTC: 0.5, ETH: 0.5 };

    it("Stage 1 (SIMULATE): should generate SELL BTC and BUY ETH plan", () => {
        const plan = generateRebalancePlan(sampleHoldings, targetWeights);

        expect(plan.stage).toBe("SIMULATE");
        expect(plan.totalPortfolioValueInr).toBe(100000);
        expect(plan.actions).toHaveLength(2);

        const btcAction = plan.actions.find((a) => a.asset === "BTC");
        const ethAction = plan.actions.find((a) => a.asset === "ETH");

        expect(btcAction?.side).toBe("SELL");
        expect(btcAction?.estimatedValueInr).toBe(20000);
        expect(ethAction?.side).toBe("BUY");
        expect(ethAction?.estimatedValueInr).toBe(20000);
    });

    it("Stage 2 (PAPER): should simulate fills with 0.1% fee", () => {
        const plan = generateRebalancePlan(sampleHoldings, targetWeights);
        const res = executeRebalancePlan(plan, { stage: "PAPER" }) as any;

        expect(res.executed).toBe(true);
        expect(res.stage).toBe("PAPER");
        expect(res.fills).toHaveLength(2);
        expect(res.fills[0].status).toBe("PAPER_FILLED");
        expect(res.fills[0].feeInr).toBe(20);
    });

    it("Stage 3 (LIVE_GUARDED): should block without confirmation and enforce maxTradeValueInr", () => {
        const plan = generateRebalancePlan(sampleHoldings, targetWeights);

        expect(() =>
            executeRebalancePlan(plan, { stage: "LIVE_GUARDED", userConfirmed: false })
        ).toThrow("LIVE_GUARDED rebalance requires explicit user confirmation");

        const res = executeRebalancePlan(plan, {
            stage: "LIVE_GUARDED",
            userConfirmed: true,
            maxTradeValueInr: 25000,
        }) as any;

        expect(res.executed).toBe(true);
        expect(res.executedCount).toBe(2);
        expect(res.skippedCount).toBe(0);
    });
});
