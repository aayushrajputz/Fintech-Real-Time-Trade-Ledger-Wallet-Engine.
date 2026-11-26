import { Router } from "express";
import { authenticateJWT } from "../middlewares/auth.middleware.js";
import * as WalletController from "../controllers/wallet.controller.js"
import { idempotencyMiddleware } from "../middlewares/idempotency.middleware.js";
import { validateRequest } from "../middlewares/validate.middleware.js";
import { depositSchema, withdrawSchema, transferSchema, airdropSchema } from "../validators/wallet.validator.js";
import { rateLimiter } from "../middlewares/rate-limiter.middleware.js";
import { env } from "../config/env.config.js";
import { ForbiddenError } from "../errors/app-errors.js";

const router = Router()

// Sandbox faucet: hard-blocked in production, rate-limited elsewhere
const faucetGuard = (_req: any, _res: any, next: any) => {
    if (env.NODE_ENV === "production") {
        return next(new ForbiddenError("Faucet is disabled in production"));
    }
    next();
}

router.post("/create", authenticateJWT, WalletController.createWallet)

router.post("/deposit", authenticateJWT, idempotencyMiddleware, validateRequest(depositSchema), WalletController.deposit)

router.post("/withdraw", authenticateJWT, idempotencyMiddleware, validateRequest(withdrawSchema), WalletController.withdraw)

router.post("/transfer", authenticateJWT, idempotencyMiddleware, validateRequest(transferSchema), WalletController.transfer)

router.post("/airdrop", authenticateJWT, faucetGuard, rateLimiter(10, 3600), validateRequest(airdropSchema), WalletController.airdrop)

router.get("/history", authenticateJWT, WalletController.getHistory)



export default router  
