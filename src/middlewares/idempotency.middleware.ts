import { Request, Response, NextFunction } from "express";
import { BadRequestError } from "../errors/app-errors.js";
import { redis } from "../config/redis.js";
import { logger } from "../utils/logger.js";

const PROCESSING_TTL_SECONDS = 300;
const RESULT_TTL_SECONDS = 86400;

export const idempotencyMiddleware = async (req: Request, res: Response, next: NextFunction) => {
    const idempotencyKey = req.headers["x-idempotency-key"] as string;

    if (!idempotencyKey) {
        return next(new BadRequestError("X-idempotency-key header is required"));
    }
    // Scope the key to the authenticated user and route so one user's
    // key can never replay another user's cached response.
    const cacheKey = `idempotency:${req.user?.id ?? "anon"}:${req.method}:${req.baseUrl}${req.path}:${idempotencyKey}`;
    const isAcquired = await redis.set(
        cacheKey,
        JSON.stringify({ status: "PROCESSING" }),
        "EX",
        PROCESSING_TTL_SECONDS,
        "NX"
    );
    if (!isAcquired) {
        const existing = await redis.get(cacheKey);
        if (existing) {
            const { status, body } = JSON.parse(existing);
            if (status === "PROCESSING") {
                return res.status(409).json({
                    success: false,
                    error: "Request is already being processed. Please wait."
                });
            }
            return res.status(status).json(body);
        }
        return res.status(409).json({
            success: false,
            error: "Duplicate request in progress"
        });
    }
    const originalJson = res.json;
    res.json = function (body: any) {
        const cacheWrite = res.statusCode >= 500
            ? redis.del(cacheKey)
            : redis.set(cacheKey, JSON.stringify({ status: res.statusCode, body }), "EX", RESULT_TTL_SECONDS);
        cacheWrite.catch((err) => logger.error("Idempotency cache write failed", err));
        return originalJson.call(res, body);
    } as any;
    next();
};
