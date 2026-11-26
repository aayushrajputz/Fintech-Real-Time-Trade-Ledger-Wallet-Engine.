import { AIMessage, BaseMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { AgentState } from "../state.js";
import { supervisorFastModel, treasuryAgentModel, tradingAgentModel, SupervisorDesion } from "./agents.js";
import { dispatchToolCall } from "../../runner.js";
import { checkTpmBudget, recordTpmUsage, estimateMessagesTokens, pruneToTokenBudget } from "../../utils/tpm.guard.js";

const MAX_TRANSCRIPT_TOKENS = 4000; // ~5k char budget per LLM call transcript

async function invokeWithTpmGuard(model: any, messages: BaseMessage[], label: string) {
    const pruned = pruneToTokenBudget(messages, MAX_TRANSCRIPT_TOKENS);
    const estIn = estimateMessagesTokens(pruned);
    const check = await checkTpmBudget(estIn);
    if (!check.allowed) {
        throw new Error(`AI_CAPACITY_BUSY: Org token budget exhausted. Retry in ~${check.retryAfterSeconds}s.`);
    }
    const response = await model.invoke(pruned);
    const used = response?.usage_metadata
        ? response.usage_metadata.input_tokens + response.usage_metadata.output_tokens
        : estIn + 500;
    await recordTpmUsage(used);
    return response;
}

export async function supervisorNode(state: AgentState) {
    const supervisorPrompt = new SystemMessage({
        content: `You are the FinFlow Executive AI Supervisor.
        
        You manage two specialized financial worker agents:
        1. 'treasury': Handles wallet balances, P2P transfers, user discovery, and transaction history.
        2. 'trading': Handles real-time crypto prices, Binance market tickers, and orderbook trade execution.
        RULES:
       - Evaluate the user's intent and conversation history.
        - If a task needs treasury action, return next: 'treasury'.
        - If a task needs market prices or trading, return next: 'trading'.
        - If the task is completed or is a conversational greeting/question, return next: 'FINISH' with a clear, professional 'finalAnswer'. `
    })

    const messageWithSupervisorPrompt = [supervisorPrompt, ...getPrunedMessages(state.messages)];
    // Supervisor is permanently FAST-tier: routing is classification, not
    // reasoning, and this keeps org TPM usage low on Groq's 8k/min cap.
    const decision: SupervisorDesion = await invokeWithTpmGuard(supervisorFastModel, messageWithSupervisorPrompt, "supervisor");
    console.log(`Decided -> '${decision.next}' (Reason: ${decision.reasoning})`);

    if (decision.next === "FINISH" && decision.finalAnswer) {
        return {
            messages: [new AIMessage({
                content: decision.finalAnswer,

            })],
            stepCount: 1,
            next: "FINISH"
        }
    }
    return {
        stepCount: 1,
        next: decision.next
    }

}

export async function treasuryWorkerNode(state: AgentState) {
    console.log(" [Treasury Worker]: Executing wallet & ledger intent...");
    const response = await invokeWithTpmGuard(treasuryAgentModel, getPrunedMessages(state.messages), "treasury");
    const newMessages: BaseMessage[] = [response];
    // Agar model ne tools maange hain, execute karo
    if (response.tool_calls && response.tool_calls.length > 0) {
        for (const tc of response.tool_calls) {
            console.log(` [Treasury Tool]: Executing ${tc.name}`);
            const rawArgs = JSON.stringify(tc.args);
            const result = await dispatchToolCall(tc.name, rawArgs, { id: state.senderUserId });
            newMessages.push(
                new ToolMessage({
                    tool_call_id: tc.id ?? "",
                    content: JSON.stringify(result),
                    name: tc.name,
                })
            );
        }
    }
    return {
        messages: newMessages,
        stepCount: 1,
    };
}
export async function tradingWorkerNode(state: AgentState) {
    console.log(" Trading Worker: Executing market & orderbook intent...");
    const response = await invokeWithTpmGuard(tradingAgentModel, getPrunedMessages(state.messages), "trading");
    const newMessages: BaseMessage[] = [response];
    if (response.tool_calls && response.tool_calls.length > 0) {
        for (const tc of response.tool_calls) {
            console.log(` Trading Tool: Executing ${tc.name}`);
            const rawArgs = JSON.stringify(tc.args);
            const result = await dispatchToolCall(tc.name, rawArgs, { id: state.senderUserId });
            newMessages.push(
                new ToolMessage({
                    tool_call_id: tc.id ?? "",
                    content: JSON.stringify(result),
                    name: tc.name,
                })
            );
        }
    }
    return {
        messages: newMessages,
        stepCount: 1,
    };
}
function getPrunedMessages(messages: BaseMessage[], maxCount = 10): BaseMessage[] {
    if (messages.length <= maxCount) return messages;
    return messages.slice(-maxCount);
}
