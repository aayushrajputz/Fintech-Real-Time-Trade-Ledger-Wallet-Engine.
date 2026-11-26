package engine

import (
	"fmt"
	"matching-engine/models"
	"matching-engine/producer"
	"sort"
)

// SymbolBook holds resting orders for a single trading pair.
// Price-time priority: orders are kept sorted by price, and stable
// sorting preserves insertion (time) order for equal prices.
type SymbolBook struct {
	Symbol     string
	BuyOrders  []models.Order // sorted desc by price
	SellOrders []models.Order // sorted asc by price
}

type OrderBook struct {
	books map[string]*SymbolBook
}

func NewOrderBook() *OrderBook {
	return &OrderBook{
		books: make(map[string]*SymbolBook),
	}
}

func (ob *OrderBook) bookFor(symbol string) *SymbolBook {
	book, ok := ob.books[symbol]
	if !ok {
		book = &SymbolBook{Symbol: symbol}
		ob.books[symbol] = book
	}
	return book
}

func (ob *OrderBook) AddOrder(order models.Order) {
	book := ob.bookFor(order.Symbol)
	if order.Side == "BUY" {
		book.BuyOrders = append(book.BuyOrders, order)
		sort.SliceStable(book.BuyOrders, func(i, j int) bool {
			return book.BuyOrders[i].Price > book.BuyOrders[j].Price
		})
	} else {
		book.SellOrders = append(book.SellOrders, order)
		sort.SliceStable(book.SellOrders, func(i, j int) bool {
			return book.SellOrders[i].Price < book.SellOrders[j].Price
		})
	}

	fmt.Printf("Added: %s\n", order)
}

// MatchOrders attempts to match the head of each symbol's book.
// Only orders on the SAME symbol can match, quantities are respected
// (partial fills supported), and trades execute at the maker's price.
func (ob *OrderBook) MatchOrders() {
	for _, book := range ob.books {
		ob.matchSymbolBook(book)
	}
}

func (ob *OrderBook) matchSymbolBook(book *SymbolBook) {
	for len(book.BuyOrders) > 0 && len(book.SellOrders) > 0 {
		buy := book.BuyOrders[0]
		sell := book.SellOrders[0]

		// Orders only cross when the buy price >= sell price
		if buy.Price < sell.Price {
			break
		}

		// Partial fill: execute min(buy remaining, sell remaining)
		fillQty := buy.Quantity
		if sell.Quantity < fillQty {
			fillQty = sell.Quantity
		}
		// Trade executes at the resting (maker) sell price
		tradePrice := sell.Price

		fmt.Printf(" TRADE MATCHED: BUY %.2f @ %.2f <-> SELL %.2f @ %.2f (fill %.2f)\n",
			buy.Quantity, buy.Price, sell.Quantity, sell.Price, fillQty)

		tradeEvent := producer.TradeEvent{
			BuyOrderID:  buy.ID,
			SellOrderID: sell.ID,
			Symbol:      book.Symbol,
			Price:       tradePrice,
			Quantity:    fillQty,
		}
		go producer.PublishTradeEvent(tradeEvent)

		buy.Quantity -= fillQty
		sell.Quantity -= fillQty

		if buy.Quantity <= 0 {
			book.BuyOrders = book.BuyOrders[1:]
		} else {
			book.BuyOrders[0] = buy
		}
		if sell.Quantity <= 0 {
			book.SellOrders = book.SellOrders[1:]
		} else {
			book.SellOrders[0] = sell
		}
	}
}
