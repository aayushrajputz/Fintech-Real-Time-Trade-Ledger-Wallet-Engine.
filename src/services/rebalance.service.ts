export type RebalanceStage = "SIMULATE" | "PAPER" | "LIVE_GUARDED";

export interface AssetHolding {
    asset: string;
    quantity: number;
    priceInr: number;
}

export interface RebalanceAction {
    asset: string;
    side: "BUY" | "SELL";
    quantity: number;
    estimatedValueInr: number;
    currentWeight: number;
    targetWeight: number;
}

export interface RebalancePlan {
    stage: RebalanceStage;
    totalPortfolioValueInr: number;
    actions: RebalanceAction[];
}

export function generateRebalancePlan(holdings: AssetHolding[], targetWeights: Record<string, number>, minDriftThreshold = 0.02): RebalancePlan {
    const totalPortfolioValueInr = holdings.reduce(
        (sum, h) => sum + h.quantity * h.priceInr, 0
    );

    if (totalPortfolioValueInr <= 0) {
        return { stage: "SIMULATE", totalPortfolioValueInr: 0, actions: [] }
    }
    const actions: RebalanceAction[] = []

    for (const h of holdings) {
        const currentValue = h.quantity * h.priceInr;
        const currentWeight = currentValue / totalPortfolioValueInr;
        const targetWeight = targetWeights[h.asset] ?? 0;
        const drift = currentWeight - targetWeight;

        if (Math.abs(drift) >= minDriftThreshold && h.priceInr > 0) {
            const diffValue = Math.abs(drift) * totalPortfolioValueInr;
            actions.push({
                asset: h.asset,
                side: drift > 0 ? "SELL" : "BUY",
                quantity: Number((diffValue / h.priceInr).toFixed(6)),
                estimatedValueInr: Number(diffValue.toFixed(2)),
                currentWeight: Number(currentWeight.toFixed(4)),
                targetWeight,
            });
        }
    }

    return {
        stage: "SIMULATE",
        totalPortfolioValueInr: Number(totalPortfolioValueInr.toFixed(2)),
        actions,
    };
}

export interface ExecutionOptions {
    stage: RebalanceStage;
    maxTradeValueInr?: number;
    userConfirmed?: boolean;
}

export function executeRebalancePlan(
    plan: RebalancePlan,
    options: ExecutionOptions
) {
    if (options.stage === "SIMULATE") {
        return { executed: false, stage: "SIMULATE", plan };
    }

    if (options.stage === "PAPER") {
        const simulatedFills = plan.actions.map((a) => ({
            ...a,
            status: "PAPER_FILLED",
            feeInr: Number((a.estimatedValueInr * 0.001).toFixed(2)), // 0.1% fee
        }));
        return { executed: true, stage: "PAPER", fills: simulatedFills };
    }

    if (!options.userConfirmed) {
        throw new Error("LIVE_GUARDED rebalance requires explicit user confirmation");
    }

    const maxCap = options.maxTradeValueInr ?? 50000;
    const cappedActions = plan.actions.filter((a) => a.estimatedValueInr <= maxCap);

    return {
        executed: true,
        stage: "LIVE_GUARDED",
        executedCount: cappedActions.length,
        skippedCount: plan.actions.length - cappedActions.length,
        actions: cappedActions,
    };
}
