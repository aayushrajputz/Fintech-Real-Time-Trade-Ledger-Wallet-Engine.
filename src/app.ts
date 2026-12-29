import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { globalErrorHandler } from "./middlewares/error.middlewares.js";
import authRoutes from "./routes/auth.routes.js";
import walletRoutes from "./routes/wallet.routes.js";
import orderRoutes from "./routes/order.routes.js"
import ledgerRoutes from "./routes/ledger.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import "./config/redis.js";
import { correlationMiddleware } from "./middlewares/correlation.middleware.js";
import client from "prom-client";
import { metricsMiddleware } from "./middlewares/metrics.middleware.js"
import { env } from "./config/env.config.js";
import { handleRazorpayWebhook } from "./controllers/razorpay-webhook.controller.js";

const app = express();

app.set("trust proxy", 1);

app.use(metricsMiddleware);
app.use(correlationMiddleware);
app.use(express.json());
app.use(helmet());
app.use(cors({
    origin: env.CORS_ORIGIN ? env.CORS_ORIGIN.split(",").map((o) => o.trim()) : true,
}));
app.use(cookieParser());


app.get("/metrics", async (req, res) => {
    res.setHeader("Content-Type", client.register.contentType);
    const metrics = await client.register.metrics();
    res.send(metrics);
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/wallet", walletRoutes);
app.use("/api/v1/order", orderRoutes);
app.use("/api/v1/ledger", ledgerRoutes);
app.use("/api/v1/ai", aiRoutes);
app.post("/api/v1/webhook/razorpay", handleRazorpayWebhook);



app.use(globalErrorHandler);

export default app;
