import crypto from "crypto";

export interface AuditLogInput {
    userId: string;
    action: string;
    prompt?: string;
    toolName?: string;
    payload: Record<string, unknown>;
}

export interface ImmutableAuditEntry extends AuditLogInput {
    id: string;
    timestamp: string;
    prevHash: string;
    hash: string;
}

export function computeAuditHash(
    prevHash: string,
    timestamp: string,
    input: AuditLogInput
): string {
    const raw = JSON.stringify({
        prevHash,
        timestamp,
        userId: input.userId,
        action: input.action,
        prompt: input.prompt ?? "",
        toolName: input.toolName ?? "",
        payload: input.payload,
    });

    return crypto.createHash("sha256").update(raw).digest("hex");
}

const auditChain: ImmutableAuditEntry[] = [];

export function appendAuditLog(input: AuditLogInput): ImmutableAuditEntry {
    const prevHash = auditChain.length > 0 ? auditChain[auditChain.length - 1].hash : "GENESIS";
    const timestamp = new Date().toISOString();
    const hash = computeAuditHash(prevHash, timestamp, input);

    const entry: ImmutableAuditEntry = {
        ...input,
        id: crypto.randomUUID(),
        timestamp,
        prevHash,
        hash,
    };

    auditChain.push(entry);
    return entry;
}

export function getAuditChain(): ImmutableAuditEntry[] {
    return [...auditChain];
}

export function verifyAuditChain(entries: ImmutableAuditEntry[]): {
    valid: boolean;
    brokenAtIndex?: number;
} {
    for (let i = 0; i < entries.length; i++) {
        const current = entries[i];
        const expectedPrevHash = i === 0 ? "GENESIS" : entries[i - 1].hash;

        if (current.prevHash !== expectedPrevHash) {
            return { valid: false, brokenAtIndex: i };
        }

        const recomputedHash = computeAuditHash(
            current.prevHash,
            current.timestamp,
            {
                userId: current.userId,
                action: current.action,
                prompt: current.prompt,
                toolName: current.toolName,
                payload: current.payload,
            }
        );

        if (current.hash !== recomputedHash) {
            return { valid: false, brokenAtIndex: i };
        }
    }

    return { valid: true };
}