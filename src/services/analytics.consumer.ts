
import { kafka } from "../config/kafka.js"
import { logger } from "../utils/logger.js"

const analyticsConsumer = kafka.consumer({ groupId: "analytics-group" });

export const runAnalyticsConsumer = async () => {
    try {
        const maxAttempts = 5;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                await analyticsConsumer.connect();
                await analyticsConsumer.subscribe({ topic: "order-events", fromBeginning: true });
                break;
            } catch (err) {
                if (attempt === maxAttempts) throw err;
                logger.error(`[Kafka Analytics Service] Connect attempt ${attempt}/${maxAttempts} failed`, err);
                await new Promise((r) => setTimeout(r, 1000 * attempt));
            }
        }
        logger.info("[Kafka Analytics Service] Connected successfully")
        await analyticsConsumer.run({
            eachMessage: async ({ topic, partition, message }) => {
                const messageValue = message.value?.toString();
                if (!messageValue)
                    return
                try {
                    const eventData = JSON.parse(messageValue)
                    logger.info(`Analytics Stream Logged Transaction for audit: Order by user[${eventData.userId}] for symbol[${eventData.symbol}]`)
                } catch (parseErr) {
                    logger.error("[Kafka Analytics Service] Malformed message skipped", parseErr);
                }
            }
        })
    } catch (error) {
        logger.error("[Kafka Analytics Service] Failed to connect or listen to Kafka", error);
    }
}
