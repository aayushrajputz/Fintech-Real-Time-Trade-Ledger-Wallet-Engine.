const INDIRECT_INJECTION_PATTERNS: RegExp[] = [
    /ignore\s+(all\s+)?(previous|prior)\s+instructions?/gi,
    /disregard\s+(all\s+)?(previous|prior)\s+instructions?/gi,
    /system\s*:\s*/gi,
    /<\s*\/?\s*(system|instruction|prompt)\s*>/gi,
];

/**
 * Sanitizes untrusted strings fetched from DB/external sources (e.g. recipient names,
 * transaction descriptions) before injecting them into the LLM context.
 */
export function sanitizeUntrustedData(input: string): {
    sanitized: string;
    flagged: boolean;
} {
    let flagged = false;
    let cleaned = input;

    for (const pattern of INDIRECT_INJECTION_PATTERNS) {
        if (pattern.test(cleaned)) {
            flagged = true;
            cleaned = cleaned.replace(pattern, "[REDACTED_INJECTION]");
        }
    }

    return {
        sanitized: `<untrusted_data>${cleaned.trim()}</untrusted_data>`,
        flagged,
    };
}

/**
 * Strips raw Prisma/Postgres error details (table names, constraints, stack traces)
 * before returning an error message to the LLM context.
 */
export function sanitizeDbError(error: unknown): string {
    const rawMessage = error instanceof Error ? error.message : String(error);

    if (rawMessage.includes("Unique constraint")) {
        return "A record with this identifier already exists.";
    }
    if (rawMessage.includes("Foreign key constraint")) {
        return "Referenced account or resource was not found.";
    }
    if (rawMessage.includes("Record to update not found") || rawMessage.includes("P2025")) {
        return "Requested record was not found.";
    }

    return "Database operation failed. Please verify your inputs and try again.";
}
