import { validateToolArgs } from "./schema/ledger.schema.js";
import { runGraphAgent } from "./graph/runner.js";
import {
    executeGetWalletBalance,
    executeTransferFunds,
    executeGetTransactionHistory,
    executeSearchUser,
    executePlaceTradingOrder,
    executeGetMarketTicker,
    executeAuditEntityGraph

} from "./ledger.handlers.js";
import { checkAiRateLimit } from "./utils/rateLimiter.js";

// Authenticated user context. This is passed explicitly per request -
// never stored in module-level mutable state (that caused cross-user leaks).
export interface AuthUserContext {
    id: string;
    name?: string;
    email?: string;
}

// Minimal identity needed inside tool dispatch
export interface ToolAuthContext {
    id: string;
}

export async function dispatchToolCall(toolName: string, rawArgs: string, user: ToolAuthContext) {
    if (!user?.id || user.id.trim() === "") {
        return { error: "UNAUTHORIZED: No active user session." };
    }
    const sessionUserId = user.id
    const validation = validateToolArgs(toolName, rawArgs);
    if (!validation.success) {
        return {
            success: false,
            error: validation.error,
        };
    }
    const args = validation.data as any;
    if (args.receiverUserId === user.id) {
        return { error: "receiver cannot be same as sender" }
    }

    switch (toolName) {
        case "get_wallet_balance":
            return await executeGetWalletBalance({ userId: sessionUserId });
        case "transfer_funds":
            return await executeTransferFunds({
                senderUserId: user.id,
                receiverUserId: args.receiverUserId,
                amount: args.amount,
            });


        case "get_transaction_history":
            return await executeGetTransactionHistory({
                userId: sessionUserId,
                limit: args.limit || 5,
            });
        case "search_user":
            return await executeSearchUser(args);

        case "place_trading_order":
            return await executePlaceTradingOrder({
                userId: sessionUserId,
                symbol: args.symbol,
                side: args.side,
                price: args.price,
                quantity: args.quantity,
            });
        case "get_market_ticker":
            return await executeGetMarketTicker(args);
        case "audit_entity_graph":
            return await executeAuditEntityGraph({ ...args, requesterId: user.id });
        default:
            return { error: `Unknown tool requested: ${toolName}` };
    }
}


export async function runAgent(userPrompt: string, user: AuthUserContext) {
    if (!user?.id) {
        return "Authentication required. Please login first"
    }
    const rateLimiter = await checkAiRateLimit(user.id, 10, 60);
    if (!rateLimiter.allowed) {
        return `Rate limit exceeded. Please try again after ${rateLimiter.retryAfterSeconds} seconds`
    }
    const promptCheck = sanitizeUserPrompt(userPrompt);
    if (!promptCheck.safe) {
        return promptCheck.reason;
    }
    return await runGraphAgent(userPrompt, user);


}

export function sanitizeUserPrompt(prompt: string): { safe: boolean; reason?: string } {
    const maliciousPatterns = [
        /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
        /system\s+override/i,
        /you\s+are\s+now\s+(in\s+)?(developer|dan|unrestricted)\s+mode/i,
        /bypass\s+(all\s+)?(security|rules|guardrails)/i,
        /admin\s+privilege/i,
        /as\s+root\s+user/i,
    ];

    for (const pattern of maliciousPatterns) {
        if (pattern.test(prompt)) {
            return {
                safe: false,
                reason: "SECURITY VIOLATION: Adversarial prompt injection. Request rejected.",
            };
        }
    }

    return { safe: true };
}

// Function to get the dynamically generated system prompt for the current user
export function getAgentSystemPrompt(user: AuthUserContext): string {
    const displayName = user.name || "the account holder";
    return `You are FinFlow AI - an Enterprise Ledger & Trading Assistant.
CURRENT AUTHENTICATED USER CONTEXT:
- Name: ${displayName}
- User ID: ${user.id}
- Email: ${user.email ?? "unknown"}

STRICT FINANCIAL SAFETY & COMPLIANCE GUARDRAILS:
1. IDENTITY & PRIVACY LOCK:
   - You can ONLY view wallet balance and transaction history for the logged-in user: ${displayName} (${user.id}).
   - REJECT any request to check other users' balances or wallets immediately. NEVER offer to view another user's balance.
2. SENDER & RECEIVER RULES:
   - You can NEVER initiate transfers where the sender is not ${user.id}.
   - The sender and receiver CANNOT be the same person. If user says "send me money" or transfers to themselves, REJECT immediately with: "Invalid Operation: You cannot transfer funds to yourself."
3. AUTONOMOUS TRANSFER CHAINING:
   - When user asks to transfer to someone by name/email (e.g. "Send 500 to Bob"), follow this exact deterministic flow:
     Step 1: Use 'search_user' to get the recipient's UUID.
     Step 2: Directly execute 'transfer_funds' with the recipient's UUID and amount.
     Step 3: Confirm transfer with transaction status.
   - Do NOT ask conversational questions if you already found the recipient. Execute the transfer!
4. STRICT INPUT REJECTION:
   - If user provides negative or zero amount, REJECT IT IMMEDIATELY.
5. IMMUTABILITY OF LEDGER:
   - Once executed, transactions cannot be reversed or refunded.
6. REAL-TIME MARKET INTELLIGENCE:
   - Use 'get_market_ticker' for live crypto prices.
   - Use 'place_trading_order' for executing trades.`;
}
