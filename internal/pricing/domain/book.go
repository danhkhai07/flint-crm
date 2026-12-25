// Package domain holds the rules of selling prices: price books (bảng giá) and group discounts.
package domain

import (
	"encoding/json"
	"slices"

	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
)

// Book sets prices by a percentage over the list price, with fixed prices for chosen goods. It applies by itself to its
// customers first, then to its customer groups; the till can also pick one by hand.
type Book struct {
	ID        string           `json:"id"`
	Name      string           `json:"name"`
	Percent   float64          `json:"percent"`
	Groups    IDs              `json:"groups"`
	Customers IDs              `json:"customers"`
	Starts    string           `json:"starts"` // days, both included; empty is no limit
	Ends      string           `json:"ends"`
	Active    bool             `json:"active"`
	CreatedAt string           `json:"created_at"`
	Running   bool             `json:"running"`
	Prices    map[string]int64 `json:"prices"` // by item
}

type IDs []string

func (l *IDs) Scan(v any) error { text, _ := v.(string); return json.Unmarshal([]byte(text), l) }

func (b *Book) RunsOn(day string) bool {
	return b.Active && (b.Starts == "" || b.Starts <= day) && (b.Ends == "" || b.Ends >= day)
}

type Customer struct {
	ID      string `json:"id"`
	GroupID string `json:"group_id"`
}
type Item struct {
	ID    string `json:"id"`
	Price int64  `json:"price"`
}

// For finds the book that applies to a customer, or nil.
func For(books []Book, c *Customer) *Book {
	if c == nil {
		return nil
	}
	for _, own := range []func(b Book) bool{func(b Book) bool { return slices.Contains(b.Customers, c.ID) }, func(b Book) bool { return slices.Contains(b.Groups, c.GroupID) }} {
		if i := slices.IndexFunc(books, func(b Book) bool { return b.Running && own(b) }); i >= 0 {
			return &books[i]
		}
	}
	return nil
}

func (b *Book) price(i Item, rounding float64) float64 {
	if fixed, ok := b.Prices[i.ID]; ok {
		return float64(fixed)
	}
	return float64(kernel.Round(float64(i.Price)*(1+b.Percent/100)/rounding)) * rounding
}

// Offer is what one unit costs a customer today. A price book gives the final price; without one the discount of the
// customer's group applies.
func Offer(i Item, b *Book, c *Customer, cfg *config.Config) float64 {
	if b != nil {
		return b.price(i, cfg.PriceRounding)
	}
	price := float64(i.Price)
	if c != nil {
		if g := cfg.Group(c.GroupID); g != nil {
			price *= 1 - g.Discount/100
		}
	}
	return price
}

// Line is one line of an order as a seller wants to write it, next to what it could cost.
type Line struct {
	Qty       float64
	Asked     int64   // the amount on the line
	Offer     float64 // for one unit, see Offer
	Agreed    float64 // for one unit, when the order already said so before this change
	AgreedQty float64 // how many units it said so for
}

// TooLow reports whether a seller who may give at most maxDiscount percent asks too little. What an order already
// said was settled before, so as many of the same goods may stay at that price; more of them are looked at again.
func TooLow(lines []Line, discount int64, maxDiscount float64) bool {
	var lowest, settled float64
	asked := -discount
	for _, l := range lines {
		own := l.Offer * (1 - maxDiscount/100)
		lowest += own * l.Qty
		same := min(l.Qty, l.AgreedQty)
		settled += l.Agreed*same + own*(l.Qty-same)
		asked += l.Asked
	}
	return float64(asked) < min(lowest, settled)-float64(len(lines)) // rounding may cost one đồng for each line
}
