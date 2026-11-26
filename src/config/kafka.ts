import { Kafka, logLevel } from "kafkajs";
import { env } from "./env.config.js";


export const kafka = new Kafka({
    clientId: "fintech-order-engine",
    brokers: env.KAFKA_BROKERS.split(",").map((b) => b.trim()),
    logLevel: logLevel.ERROR,
})

export const producer = kafka.producer();
export const consumer = kafka.consumer({ groupId: "order-matching-group" })
