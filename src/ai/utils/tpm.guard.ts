import { redis } from "../../config/redis.js";
import { BaseMessage } from "@langchain/core/messages";

// Groq free-tier limit is ~8000 tokens PER MINUTE per organization - shared
// across ALL users. This guard keeps a sliding-window estimate of consumed
// TPM and rejects new model calls before they would blow the provider quota.
const TPM_LIMIT = 7500; // headroom below the 8000 hard cap
const WINDOW_MS = 60_000;
const REDIS_KEY = "tpm:org:window";

export function estimateTextTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
}

export function estimateMessagesTokens(messages: BaseMessage[]): number {
    let total = 0;
    for (const m of messages) {
        const c: any = m.content;
        total += estimateTextTokens(typeof c === "string" ? c : JSON.stringify(c ?? ""));
        total += 4; // per-message overhead
    }
    return total;
}

// ZSET member format: "<timestamp>:<tokens>:<rand>" ; score = timestamp (ms)
const parseMemberTokens = (member: string): number => {
    const parts = member.split(":");
    return Number(parts[1]) || 0;
};

export interface TpmCheck {
    allowed: boolean;
    usedTokens: number;
    retryAfterSeconds?: number;
}

// Prunes a message list to fit within maxTokens, always preserving the
// leading SystemMessage and the most recent messages.
export function pruneToTokenBudget<T extends BaseMessage>(messages: T[], maxTokens: number): T[] {
    const system = messages.find((m) => m._getType() === "system");
    const rest = messages.filter((m) => m !== system);

    const systemCost = system ? estimateTextTokens(String(system.content)) + 4 : 0;
    const budgetForRest = maxTokens - systemCost;
    if (estimateMessagesTokens(rest) <= budgetForRest) {
        return messages;
    }

    // Drop oldest non-system messages until under budget
    const kept: BaseMessage[] = [...rest];
    while (kept.length > 1 && estimateMessagesTokens(kept) > budgetForRest) {
        kept.shift();
    }
    const result: T[] = [];
    if (system) result.push(system as T);
    for (const m of kept) result.push(m as T);
    return result;
}

export async function checkTpmBudget(estimatedInputTokens: number, estimatedOutputTokens = 800): Promise<TpmCheck> {
    const now = Date.now();
    const clearBefore = now - WINDOW_MS;

    const pipeline = redis.multi();
    pipeline.zremrangebyscore(REDIS_KEY, 0, clearBefore);
    pipeline.zrange(REDIS_KEY, "0", "-1");
    const results = await pipeline.exec();

    const members = (results?.[1]?.[1] ?? []) as string[];
    let used = 0;
    let oldestTs = now;
    for (const member of members) {
        used += parseMemberTokens(member);
        const ts = Number(member.split(":")[0]);
        if (ts < oldestTs) oldestTs = ts;
    }

    const projected = used + estimatedInputTokens + estimatedOutputTokens;
    if (projected > TPM_LIMIT) {
        const retryAfterSeconds = Math.max(1, Math.ceil((oldestTs + WINDOW_MS - now) / 1000));
        return { allowed: false, usedTokens: used, retryAfterSeconds };
    }
    return { allowed: true, usedTokens: used };
}

export async function recordTpmUsage(tokens: number): Promise<void> {
    if (tokens <= 0) return;
    try {
        const now = Date.now();
        await redis.multi()
            .zadd(REDIS_KEY, now, `${now}:${tokens}:${Math.random()}`)
            .zremrangebyscore(REDIS_KEY, 0, now - WINDOW_MS * 2)
            .expire(REDIS_KEY, 120)
            .exec();
    } catch {
        // TPM tracking is best-effort
    }
}
