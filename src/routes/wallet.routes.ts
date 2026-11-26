import { Router } from "express";
import { authenticateJWT } from "../middlewares/auth.middleware.js";
import * as WalletController from "../controllers/wallet.controller.js"
import { idempotencyMiddleware } from "../middlewares/idempotency.middleware.js";
import { validateRequest } from "../middlewares/validate.middleware.js";
import { depositSchema, withdrawSchema, transferSchema } from "../validators/wallet.validator.js";

const router = Router()

router.post("/create", authenticateJWT, WalletController.createWallet)

router.post("/deposit", authenticateJWT, idempotencyMiddleware, validateRequest(depositSchema), WalletController.deposit)

router.post("/withdraw", authenticateJWT, idempotencyMiddleware, validateRequest(withdrawSchema), WalletController.withdraw)

router.post("/transfer", authenticateJWT, idempotencyMiddleware, validateRequest(transferSchema), WalletController.transfer)

router.get("/history", authenticateJWT, WalletController.getHistory)



export default router  
