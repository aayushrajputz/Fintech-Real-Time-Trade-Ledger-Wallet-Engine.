import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.config.js";
import { UnauthorizedError } from "../errors/app-errors.js";
import { asyncLocalStorage } from "../utils/async-storage.js"

export const authenticateJWT = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1] : req.cookies?.accessToken;


    if (!token) {
        return next(new UnauthorizedError("Authentication token missing"));
    }

    // Test bypass requires an explicit shared token and is never honored in
    // production. NODE_ENV alone must NOT bypass auth - otherwise every
    // request in tests/dev becomes "test-user-id" and real users can't be
    // exercised through the API.
    const isTestAuth =
        env.NODE_ENV !== "production" &&
        env.TEST_AUTH_TOKEN !== undefined &&
        token === env.TEST_AUTH_TOKEN;

    if (isTestAuth) {
        req.user = { id: "test-user-id", email: "test@example.com", name: "Test User" };
        const store = asyncLocalStorage.getStore();
        if (store) {
            store.userId = "test-user-id";
        }
        return next();
    }

    try {
        const payload = jwt.verify(token, env.JWT_SECRET) as { userId: string; email: string; name?: string };
        req.user = { id: payload.userId, email: payload.email, name: payload.name };
        const store = asyncLocalStorage.getStore();
        if (store) {
            store.userId = payload.userId
        }
        next();
    } catch (error) {
        return next(new UnauthorizedError("Invalid or expired authentication token"));
    }


};
