import { prisma } from "../src/config/db.js";
import { redis } from "../src/config/redis.js";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env.config.js";

async function main() {
    console.log("Preparing benchmark user for k6 load test...");
    const email = "benchmark@finflow.internal";
    
    // Find or create test user
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
        user = await prisma.user.create({
            data: {
                id: "load-test-benchmark-user",
                email,
                name: "Load Test Runner",
                password: "dummy-password-hash",
            }
        });
        console.log(`Created benchmark user with ID: ${user.id}`);
    } else {
        console.log(`Found existing benchmark user with ID: ${user.id}`);
    }

    // Ensure wallet exists with 100,000,000 INR
    const wallet = await prisma.wallet.upsert({
        where: { userId: user.id },
        update: {
            balance: 100000000,
            locked: 0
        },
        create: {
            userId: user.id,
            balance: 100000000,
            locked: 0,
            currency: "INR"
        }
    });
    console.log(`Wallet funded with balance: ${wallet.balance}`);

    // Update Redis cache for wallet
    await redis.hset(`wallet:${user.id}`, "balance", Number(wallet.balance).toString());
    await redis.hset(`wallet:${user.id}`, "locked", "0");

    // Also fund AssetBalance for BTC so SELL orders won't fail
    await prisma.assetBalance.upsert({
        where: { userId_asset: { userId: user.id, asset: "BTC" } },
        update: {
            balance: 100000,
            locked: 0
        },
        create: {
            userId: user.id,
            asset: "BTC",
            balance: 100000,
            locked: 0
        }
    });
    console.log("Asset balance funded with 100,000 BTC.");

    // Generate JWT
    const token = jwt.sign(
        { userId: user.id, email: user.email, name: user.name },
        env.JWT_SECRET,
        { expiresIn: "7d" }
    );

    console.log("\n==========================================");
    console.log("BENCHMARK_JWT_TOKEN:");
    console.log(token);
    console.log("==========================================\n");

    await prisma.$disconnect();
    await redis.quit();
}

main().catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
});
