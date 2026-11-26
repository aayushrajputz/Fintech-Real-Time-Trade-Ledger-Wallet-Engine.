package consumer

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"matching-engine/engine"
	"matching-engine/models"
	"os"

	"github.com/segmentio/kafka-go"
)

func kafkaBrokers() []string {
	if brokers := os.Getenv("KAFKA_BROKERS"); brokers != "" {
		return []string{brokers}
	}
	return []string{"localhost:9092"}
}

func StartKafkaConsumer(orderBook *engine.OrderBook) {
	reader := kafka.NewReader(kafka.ReaderConfig{
		Brokers:  kafkaBrokers(),
		Topic:    "order-events",
		GroupID:  "go-matching-group",
		MinBytes: 10 * 1024,
		MaxBytes: 10e6,
	})

	defer reader.Close()
	fmt.Println("High-Speed OrderBook Worker Listening on topic: order-events...")

	for {
		msg, err := reader.ReadMessage(context.Background())
		if err != nil {
			log.Printf(" Error reading Kafka message: %v", err)
			continue
		}

		// Process messages sequentially in the read loop: preserves ordering
		// (price-time priority) and bounds memory under burst load.
		var order models.Order
		if err := json.Unmarshal(msg.Value, &order); err != nil {
			log.Printf(" Error parsing order JSON: %v", err)
			continue
		}

		orderBook.AddOrder(order)
		orderBook.MatchOrders()
	}
}
