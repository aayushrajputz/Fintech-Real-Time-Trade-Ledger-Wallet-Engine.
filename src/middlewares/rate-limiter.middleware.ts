import { Request, Response, NextFunction } from "express";
import { redis } from "../config/redis.js";
import { logger } from "../utils/logger.js";
import { env } from "../config/env.config.js";

export const rateLimiter = (maxRequests: number, windowSeconds: number) => {
    // Rate limits are a production concern; skip them under test so suites
    // don't trip 429s from shared Redis counters.
    if (env.NODE_ENV === "test") {
        return (_req: Request, _res: Response, next: NextFunction) => next();
    }
    return async (req: Request, res: Response, next: NextFunction): Promise<any> => {
        try {
            const ip = req.ip;
            const key = `rate-limit:${ip}:${req.method}:${req.originalUrl}`;
            const currentReq = await redis.incr(key)

            if (currentReq === 1) {
                await redis.expire(key, windowSeconds)
            }
            if (currentReq > maxRequests) {
                return res.status(429).json({
                    success: false,
                    error: "Too many requests. Please try again later."
                })
            }
            next();
        } catch (err) {
            // Fail open: a Redis outage should not take down the API,
            // but the failure is logged for observability.
            logger.error("Rate limiter backend error, allowing request", err);
            next();
        }
    }
}
