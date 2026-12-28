import { prisma } from "../config/db.js";
import { redis } from "../config/redis.js";

export function generateVpaFromEmail(email: string): string {
    const prefix = email
        .split("@")[0]
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 16);
    const suffix = Math.floor(100 + Math.random() * 900);
    return `${prefix || "user"}${suffix}@finflow`;
}

export async function resolveVpaToUser(vpa: string): Promise<{
    id: string;
    name: string;
    vpa: string | null;
} | null> {
    const normalized = vpa.trim().toLowerCase();
    const cacheKey = `vpa:${normalized}`;

    try {
        const cached = await redis.get(cacheKey);
        if (cached) {
            return JSON.parse(cached);
        }
    } catch {
        // Fallback to Postgres if Redis is unavailable
    }

    const user = await prisma.user.findUnique({
        where: { vpa: normalized },
        select: { id: true, name: true, vpa: true },
    });

    if (user) {
        try {
            await redis.set(cacheKey, JSON.stringify(user), "EX", 3600);
        } catch {
            // Best-effort cache population
        }
    }

    return user;
}
