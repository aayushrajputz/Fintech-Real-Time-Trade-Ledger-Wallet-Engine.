import * as argon2 from "argon2";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import { env } from "../config/env.config.js";
import { redis } from "../config/redis.js";
import * as userRepo from "../repositories/user.repository.js";
import { BadRequestError, UnauthorizedError } from "../errors/app-errors.js";
import { generateVpaFromEmail } from "./vpa.service.js";

const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

const signAccessToken = (user: { id: string; email: string; name?: string | null }) =>
    jwt.sign({ userId: user.id, email: user.email, name: user.name ?? undefined }, env.JWT_SECRET, {
        expiresIn: "15m"
    });

const signRefreshToken = (userId: string) =>
    jwt.sign({ userId, jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
        expiresIn: "7d"
    });

const isRefreshTokenRevoked = async (jti: string) =>
    (await redis.exists(`revoked:rt:${jti}`)) === 1;

export const revokeRefreshToken = async (refreshToken: string) => {
    try {
        const payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as { jti?: string };
        if (payload.jti) {
            await redis.set(`revoked:rt:${payload.jti}`, "1", "EX", REFRESH_TOKEN_TTL_SECONDS);
        }
    } catch {
        // Token already invalid/expired - nothing to revoke
    }
};

export const signUp = async (name: string, email: string, password: string) => {
    const existingUser = await userRepo.findByEmail(email);
    if (existingUser) {
        throw new BadRequestError("Email already exists")
    }
    const hashedPassword = await argon2.hash(password);
    const vpa = generateVpaFromEmail(email);

    const user = await userRepo.createUser({
        id: randomUUID(),
        name,
        email,
        password: hashedPassword,
        vpa,

    })

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user.id);

    return { user: { id: user.id, name: user.name, email: user.email }, accessToken, refreshToken }

}

export const login = async (email: string, password: string) => {
    const user = await userRepo.findByEmail(email);
    if (!user) {
        throw new UnauthorizedError("Invalid credentials")
    }
    const userVerify = await argon2.verify(user.password, password);
    if (!userVerify) {
        throw new UnauthorizedError("Invalid credentials")
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user.id);
    return {
        user: {
            id: user.id,
            name: user.name,
            email: user.email
        },
        accessToken,
        refreshToken
    }

}

export const refresh = async (refreshToken: string) => {
    let payload: { userId: string; jti?: string };

    try {
        payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as { userId: string; jti?: string };
    } catch (err) {
        throw new UnauthorizedError("Invalid or expired refresh token");
    }

    if (payload.jti && (await isRefreshTokenRevoked(payload.jti))) {
        throw new UnauthorizedError("Refresh token has been revoked");
    }

    const user = await userRepo.findById(payload.userId);
    if (!user) {
        throw new UnauthorizedError("User not found");
    }

    // Rotate: revoke the presented token and issue a fresh pair
    if (payload.jti) {
        await redis.set(`revoked:rt:${payload.jti}`, "1", "EX", REFRESH_TOKEN_TTL_SECONDS);
    }

    const accessToken = signAccessToken(user);
    const newRefreshToken = signRefreshToken(user.id);

    return {
        user: { id: user.id, name: user.name, email: user.email },
        accessToken,
        refreshToken: newRefreshToken,
    }
}
