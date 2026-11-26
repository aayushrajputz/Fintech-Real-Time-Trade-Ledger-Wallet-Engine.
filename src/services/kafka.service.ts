import { producer } from "../config/kafka.js"
import { logger } from "../utils/logger.js"

export const connectKafkaProducer = async () => {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            await producer.connect();
            logger.info("Kafka producer connected successfully")
            return;
        } catch (error) {
            logger.error(`Kafka producer connection failed (attempt ${attempt}/${maxAttempts})`, error)
            if (attempt === maxAttempts) return;
            await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
    }
}


export const sendOrderEvent = async (topic: string, eventData: any) => {
    await producer.send({
        topic,
        messages: [
            {
                key: eventData.userId || "order-key",
                value: JSON.stringify(eventData),
            }
        ]
    });
}
