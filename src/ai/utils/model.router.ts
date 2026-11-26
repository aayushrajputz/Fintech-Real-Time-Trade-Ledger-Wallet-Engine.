export const MODEL_CONFIG = {
    FAST: "openai/gpt-oss-20b",
    HEAVY: "openai/gpt-oss-120b",
} as const;

export type ModelTier = keyof typeof MODEL_CONFIG;

const COMPLEX_KEYWORDS = [
    "rebalance", "portfolio", "slippage", "analyze", "audit",
    "advise", "strategy", "recommend", "research", "compare",
    "performance", "volatility", "forecast", "risk",
];

// Cheap heuristic: complex/analytical prompts get the HEAVY model,
// everything else (balances, transfers, prices, chit-chat) gets FAST.
export function routeModel(userPrompt: string): ModelTier {
    const lower = userPrompt.toLowerCase();
    return COMPLEX_KEYWORDS.some((k) => lower.includes(k)) ? "HEAVY" : "FAST";
}
