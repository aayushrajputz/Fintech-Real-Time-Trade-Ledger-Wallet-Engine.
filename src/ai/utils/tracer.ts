import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { Serialized } from "@langchain/core/load/serializable";
import { LLMResult } from "@langchain/core/outputs";
import { randomUUID } from "crypto";
import client from "prom-client";



export interface SpanRecord {
    name: string,
    startTime: number,
    endTime?: number,
    durationMs?: number
    attributes: Record<string, any>
}
export const aiLatencyHistogram = new client.Histogram({
    name: "finflow_ai_span_duration_seconds",
    help: "Duration of AI agent spans and tool executions in seconds",
    labelNames: ["span_name", "type"],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
});
export const aiTokensCounter = new client.Counter({
    name: "finflow_ai_tokens_total",
    help: "Total tokens consumed by LLM calls",
    labelNames: ["type"]
});

export class FinflowAiTracer extends BaseCallbackHandler {
    name = "FinFlowAiTracer";
    private traceId: string;
    private userId: string;
    private spans: Map<string, SpanRecord> = new Map();

    constructor(traceId: string, userId: string) {
        super();
        this.traceId = traceId,
            this.userId = userId
    }

    async handleChainStart(chain: Serialized, inputs: Record<string, any>, runId: string) {
        const nodeName = chain.id?.[chain.id.length - 1] ?? "graph_node"

        this.spans.set(runId, {
            name: nodeName,
            startTime: performance.now(),
            attributes: { input: Object.keys(inputs) }
        });
    }

    async handleChainEnd(outputs: Record<string, any>, runId: string) {
        const span = this.spans.get(runId);
        if (span) {
            span.endTime = performance.now();
            span.durationMs = Math.round(span.endTime - span.startTime);
            console.log(`trace ${this.traceId.slice(0, 8)} node ${span.name} completed in ${span.durationMs}`);

        }
    }

    async handleToolStart(tool: Serialized, input: string, runId: string) {
        const toolName = tool.id?.[tool.id.length - 1] ?? "tool";
        this.spans.set(runId, {
            name: `tool : ${toolName}`,
            startTime: performance.now(),
            attributes: { input }
        })
        console.log(`trace ${this.traceId.slice(0, 8)}${toolName}`);
    }

    async handleToolEnd(outputs: string, runId: string) {
        const span = this.spans.get(runId);
        if (span) {
            span.endTime = performance.now()
            span.durationMs = Math.round(span.endTime - span.startTime)
            console.log(`tarace ${this.traceId.slice(0, 8)} tool_end ${span?.name} finished ${span?.durationMs}`);

        }
    }
    async handleLLMEnd(outputs: LLMResult, runId: string) {
        const tokenUsage = outputs.llmOutput?.tokenUsage;
        const totalTokens = tokenUsage?.totalTokens ?? 0;
        const promptTokens = tokenUsage?.promptTokens ?? 0;
        const completionTokens = tokenUsage?.completionTokens ?? 0
        console.log(` TRACE ${this.traceId.slice(0, 8)} LLM_USAGE Total: ${totalTokens} (Prompt: ${promptTokens}, Completion: ${completionTokens})`)
    }

    getSummary() {
        const completedSpans = Array.from(this.spans.values()).filter(s => s.durationMs !== undefined);
        const totalDuration = completedSpans.reduce((acc, curr) => acc + (curr.durationMs || 0), 0);
        return {
            traceId: this.traceId,
            userId: this.userId,
            totalSpans: completedSpans.length,
            totalDurationMs: totalDuration,
            spans: completedSpans.map(s => ({
                name: s.name,
                durationMs: s.durationMs,
            }))
        };
    }
}

export function createTracer(userId: string, customTraceId?: string): FinflowAiTracer {
    const traceId = customTraceId || `trace${randomUUID()}`;
    return new FinflowAiTracer(traceId, userId)
}



