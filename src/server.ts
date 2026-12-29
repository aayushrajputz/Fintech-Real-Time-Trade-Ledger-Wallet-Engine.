import app from "./app.js"
import { env } from "./config/env.config.js"
import "./workers/order.worker.js";
import { startCheckpointPruner } from "./workers/checkpoint.pruner.js";
import { connectKafkaProducer } from "./services/kafka.service.js";
import { runKafkaConsumer } from "./services/kafka.consumer.js";
import { runAnalyticsConsumer } from "./services/analytics.consumer.js";
import { initWebSocketServer } from "./services/ws-notification.service.js";
import { runTradeSettlementConsumer } from "./services/kafka.consumer.js";


connectKafkaProducer()
runKafkaConsumer();
runAnalyticsConsumer();
startCheckpointPruner();
const server = app.listen(env.PORT, () => {
    console.log(`Server running on port ${env.PORT}`);
});


runTradeSettlementConsumer()

initWebSocketServer(server);

