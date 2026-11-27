import { HumanMessage, SystemMessage } from "@langchain/core/messages"
import { multiAgentGraph } from "./multi_agent/graph.js"
import { getAgentSystemPrompt, AuthUserContext } from "../runner.js"
import type { Response } from "express";
import { createTracer } from "../utils/tracer.js";

export async function runGraphAgent(userPrompt: string, user: AuthUserContext) {
    if (!user?.id) return "Authentication required. Please login first.";

    const config = {
        configurable: {
            thread_id: `user_session_${user.id}`
        }
    };

    const currentState = await multiAgentGraph.getState(config);

    const messagesSend = [];

    if (!currentState.values || !currentState.values.messages || currentState.values.messages.length === 0) {
        messagesSend.push(new SystemMessage({ content: getAgentSystemPrompt(user) }));
    }

    messagesSend.push(new HumanMessage({ content: userPrompt }));

    const finalStage = await multiAgentGraph.invoke({
        messages: messagesSend,
        senderUserId: user.id,
        stepCount: 0,
    }, config);

    const lastMessage = finalStage.messages[finalStage.messages.length - 1];
    return lastMessage ? lastMessage.content : "No response generated.";
}

// ─────────────────────────────────────────────────────────────
// Day 20: Real-Time SSE Streaming
// Streams LangGraph execution events to client via Server-Sent Events.
// Tool execution statuses are emitted as separate SSE events so the
// client can render live progress.
// ─────────────────────────────────────────────────────────────
const TOOL_STATUS_MAP: Record<string, string> = {
    get_wallet_balance: " Fetching wallet balance...",
    audit_entity_graph: " Traversing Knowledge Graph & analyzing multi-hop risk paths...",
    transfer_funds: " Reserving funds & executing transfer...",
    get_transaction_history: " Loading transaction history...",
    search_user: " Searching user...",
    place_trading_order: " Placing trading order on exchange...",
    get_market_ticker: " Fetching live market data...",
};

export async function streamGraphAgent(
    userPrompt: string,
    user: AuthUserContext,
    res: Response,
    signal?: AbortSignal): Promise<void> {
    if (!user?.id) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: "Authentication required." })}\n\n`);
        res.end();
        return;
    }
    const tracer = createTracer(user.id)
    const config = {
        configurable: {
            thread_id: `user_session_${user.id}`
        },
        callbacks: [tracer],
        signal // AbortSignal LangGraph ko pass ho gaya!
    };

    const currentState = await multiAgentGraph.getState(config);
    const messagesSend = [];

    if (!currentState.values?.messages?.length) {
        messagesSend.push(new SystemMessage({ content: getAgentSystemPrompt(user) }));
    }
    messagesSend.push(new HumanMessage({ content: userPrompt }));

    // Emit SSE helper
    const emit = (event: string, data: object) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    emit("status", { message: " Agent thinking..." });

    try {
        const eventStream = multiAgentGraph.streamEvents(
            { messages: messagesSend, senderUserId: user.id, stepCount: 0 },
            { ...config, version: "v2" }
        );

        for await (const event of eventStream) {
            // Client disconnect hone par loop turant break karo
            if (signal?.aborted) break;

            const eventType = event.event;

            // 1. Live Token Streaming
            if (eventType === "on_chat_model_stream") {
                const chunkContent = event.data?.chunk?.content;
                if (typeof chunkContent === "string" && chunkContent.length > 0) {
                    // The supervisor uses structured output - its raw JSON
                    // decision blob must never leak into the user token stream.
                    const trimmed = chunkContent.trim();
                    const looksLikeDecisionJson = trimmed.startsWith("{") &&
                        (trimmed.includes('"next"') || trimmed.includes('"finalAnswer"'));
                    if (!looksLikeDecisionJson) {
                        emit("token", { token: chunkContent });
                    }
                }
            }

            // 2. Supervisor Routing Event
            else if (eventType === "on_chain_start" && event.name === "supervisor") {
                emit("status", { message: " Supervisor analyzing request..." });
            }

            // 3. Tool Execution Started
            else if (eventType === "on_tool_start") {
                const toolName = event.name;
                const statusText = TOOL_STATUS_MAP[toolName] ?? ` Running ${toolName}...`;
                emit("tool_status", { tool: toolName, status: "STARTING", message: statusText });
            }

            // 4. Tool Execution Ended
            else if (eventType === "on_tool_end") {
                const toolName = event.name;
                emit("tool_status", { tool: toolName, status: "COMPLETED", message: ` Completed ${toolName}` });
            }
        }

        const finalState = await multiAgentGraph.getState(config);
        const lastMsg = finalState.values?.messages?.at(-1);
        const finalContent = typeof lastMsg?.content === "string"
            ? lastMsg.content
            : JSON.stringify(lastMsg?.content ?? "");
        const summary = tracer.getSummary();
        console.log(`trace summary`, JSON.stringify(summary));
        emit("done", { message: "Agent Completed.", final: finalContent })

    } catch (err: any) {
        if (signal?.aborted) {
            emit("status", { message: " Execution aborted by client." });
        } else {
            emit("error", { message: err?.message ?? "Internal agent error." });
        }
    } finally {
        res.end();
    }
}
