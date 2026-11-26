import app from "./app.js"
import { connectKafkaProducer } from "./services/kafka.service.js";
import { runKafkaConsumer } from "./services/kafka.consumer.js";
import { redis } from "./config/redis.js";

const PORT = 8001;

connectKafkaProducer();
runKafkaConsumer();

app.listen(PORT, () => {
    console.log(` Node Instance 2 running on port ${PORT}`);
});
