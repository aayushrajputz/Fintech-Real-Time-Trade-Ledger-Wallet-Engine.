import { describe, it, expect, beforeEach } from "vitest";
import { createTracer, FinflowAiTracer, aiLatencyHistogram, aiTokensCounter } from "../utils/tracer.js";
import client from "prom-client";

describe("🛡️ Day 21: OpenTelemetry & AI Observability Tracer Suite", () => {
    let tracer: FinflowAiTracer;

    beforeEach(() => {
        tracer = createTracer("user-test-123", "trace-fixed-id");
    });

    it("should initialize with provided traceId and userId", () => {
        const summary = tracer.getSummary();
        expect(summary.traceId).toBe("trace-fixed-id");
        expect(summary.userId).toBe("user-test-123");
        expect(summary.totalSpans).toBe(0);
    });

    it("should track chain/node execution spans and calculate duration", async () => {
        await tracer.handleChainStart({ id: ["langgraph", "nodes", "supervisor"] } as any, { messages: [] }, "run-1");
        
        // Simulate 20ms latency
        await new Promise((res) => setTimeout(res, 20));

        await tracer.handleChainEnd({ next: "treasury" }, "run-1");

        const summary = tracer.getSummary();
        expect(summary.totalSpans).toBe(1);
        expect(summary.spans[0].name).toBe("supervisor");
        expect(summary.spans[0].durationMs).toBeGreaterThanOrEqual(15);
    });

    it("should track tool execution spans", async () => {
        await tracer.handleToolStart({ id: ["tool", "get_wallet_balance"] } as any, '{"userId":"123"}', "run-tool-1");
        await new Promise((res) => setTimeout(res, 15));
        await tracer.handleToolEnd('{"balance":5000}', "run-tool-1");

        const summary = tracer.getSummary();
        expect(summary.totalSpans).toBe(1);
        expect(summary.spans[0].name).toContain("get_wallet_balance");
        expect(summary.spans[0].durationMs).toBeGreaterThanOrEqual(10);
    });

    it("should handle missing start runId gracefully (Fail-Open guarantee)", async () => {
        // Calling handleToolEnd without handleToolStart should NOT throw
        await expect(tracer.handleToolEnd("output", "non-existent-run-id")).resolves.not.toThrow();
        expect(tracer.getSummary().totalSpans).toBe(0);
    });

    it("should extract token usage on LLM completion", async () => {
        const mockLLMResult: any = {
            generations: [],
            llmOutput: {
                tokenUsage: {
                    totalTokens: 150,
                    promptTokens: 100,
                    completionTokens: 50
                }
            }
        };

        await expect(tracer.handleLLMEnd(mockLLMResult, "run-llm-1")).resolves.not.toThrow();
    });
});
