// Package app holds the use cases of price books and the check that nobody sells below what they may.
package app

import (
	"context"
	"slices"

	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/pricing/domain"
	sales "flintsoftware.vn/flint-crm/internal/sales/app"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

type Store interface {
	Tx(ctx context.Context, fn func(ctx context.Context) error) error
	Books(ctx context.Context) ([]domain.Book, error)
	SaveBook(ctx context.Context, b domain.Book, isNew, withPrices bool) error
	DeleteBook(ctx context.Context, id string) error
	KnownItems(ctx context.Context, ids []string) (map[string]domain.Item, error)
	KnownCustomers(ctx context.Context, ids []string) ([]domain.Customer, error)
}

type Service struct {
	Store
	Config *config.Live
}

type BookInput struct {
	Name      string                `json:"name"`
	Percent   kernel.Num            `json:"percent,omitempty"`
	Groups    []string              `json:"groups,omitempty"`
	Customers []string              `json:"customers,omitempty"`
	Starts    string                `json:"starts,omitempty"`
	Ends      string                `json:"ends,omitempty"`
	Active    *bool                 `json:"active,omitempty"`
	Prices    map[string]kernel.Num `json:"prices,omitempty"` // left out: they stay as they are
}

func (s *Service) List(ctx context.Context) ([]domain.Book, error) {
	books, err := s.Books(ctx)
	today := s.Config.Get().Clock().Today()
	for i := range books {
		books[i].Running = books[i].RunsOn(today)
	}
	return books, err
}

func (s *Service) Save(ctx context.Context, id string, in BookInput) (string, error) {
	err := s.Tx(ctx, func(ctx context.Context) error {
		cfg, isNew := s.Config.Get(), id == ""
		if !isNew {
			books, err := s.Books(ctx)
			if err != nil {
				return err
			}
			if !slices.ContainsFunc(books, func(b domain.Book) bool { return b.ID == id }) {
				return kernel.NotFound("")
			}
		}
		var ok bool
		b := domain.Book{ID: id, Starts: kernel.DayOr(in.Starts), Ends: kernel.DayOr(in.Ends), Active: in.Active == nil || *in.Active, CreatedAt: kernel.Now(), Groups: domain.IDs{}, Customers: domain.IDs{}, Prices: map[string]int64{}}
		if b.Percent, ok = in.Percent.Within(-100, 1000); !ok {
			return kernel.Invalid("Tỷ lệ tăng giảm không hợp lệ.")
		}
		for _, g := range in.Groups {
			if cfg.Group(g) != nil {
				b.Groups = append(b.Groups, g)
			}
		}
		customers, err := s.KnownCustomers(ctx, in.Customers)
		if err != nil {
			return err
		}
		for _, c := range customers {
			b.Customers = append(b.Customers, c.ID)
		}
		if b.Starts != "" && b.Ends != "" && b.Ends < b.Starts {
			return kernel.Invalid("Ngày kết thúc phải sau ngày bắt đầu.")
		}
		if b.Name, err = kernel.RequiredText(in.Name, "tên bảng giá", 120); err != nil {
			return err
		}
		ids := []string{}
		for item := range in.Prices {
			ids = append(ids, item)
		}
		known, err := s.KnownItems(ctx, ids)
		if err != nil {
			return err
		}
		for item, price := range in.Prices {
			if _, ok := known[item]; !ok || !price.Filled() {
				continue
			}
			if b.Prices[item], err = price.Money("Giá bán"); err != nil {
				return err
			}
		}
		if isNew {
			id = kernel.NewID()
			b.ID = id
		}
		return s.SaveBook(ctx, b, isNew, in.Prices != nil)
	})
	return id, err
}

// ReplaceCustomer is for when two entries of one customer become one.
func (s *Service) ReplaceCustomer(ctx context.Context, from, to string) error {
	books, err := s.Books(ctx)
	if err != nil {
		return err
	}
	for _, b := range books {
		if !slices.Contains(b.Customers, from) {
			continue
		}
		left := domain.IDs{}
		for _, id := range b.Customers {
			if id == from {
				id = to
			}
			if !slices.Contains(left, id) {
				left = append(left, id)
			}
		}
		b.Customers = left
		if err := s.SaveBook(ctx, b, false, false); err != nil {
			return err
		}
	}
	return nil
}

// TooLow checks a quote or an order against today's prices for this customer. current is the document before the change.
func (s *Service) TooLow(ctx context.Context, in sales.DocInput, current *selling.Doc, maxDiscount float64) (bool, error) {
	ids := make([]string, len(in.Lines))
	for i, l := range in.Lines {
		ids[i] = l.ItemID
	}
	items, err := s.KnownItems(ctx, ids)
	if err != nil {
		return false, err
	}
	customers, err := s.KnownCustomers(ctx, []string{in.CustomerID})
	if err != nil {
		return false, err
	}
	var customer *domain.Customer
	if len(customers) > 0 {
		customer = &customers[0]
	}
	books, err := s.List(ctx)
	if err != nil {
		return false, err
	}
	book, cfg, agreed := domain.For(books, customer), s.Config.Get(), map[string]struct{ qty, worth float64 }{}
	if current != nil {
		share := 1.0 // a discount on the whole order counts for each of its goods
		if current.Subtotal > 0 {
			share = 1 - float64(current.Discount)/float64(current.Subtotal)
		}
		for _, l := range current.Lines {
			a := agreed[l.ItemID]
			a.qty, a.worth = a.qty+l.Qty, a.worth+l.Qty*float64(l.UnitPrice)*(1-l.DiscountPct/100)*share
			agreed[l.ItemID] = a
		}
	}
	lines := []domain.Line{}
	for _, l := range in.Lines {
		item, ok := items[l.ItemID]
		if !ok {
			return false, nil // saving gives the proper message
		}
		qty := l.Qty.Float()
		_, qtyOK := l.Qty.Within(0, 1e9)
		_, priceOK := l.UnitPrice.Within(0, 1e13)
		_, discountOK := l.DiscountPct.Within(0, 100)
		if !qtyOK || !priceOK || !discountOK { // saving refuses these
			return false, nil
		}
		line := domain.Line{Qty: qty, Asked: kernel.Round(qty * l.UnitPrice.Float() * (1 - l.DiscountPct.Float()/100)), Offer: domain.Offer(item, book, customer, cfg)}
		if a := agreed[l.ItemID]; a.qty > 0 {
			line.Agreed, line.AgreedQty = a.worth/a.qty, min(qty, a.qty)
			agreed[l.ItemID] = struct{ qty, worth float64 }{a.qty - line.AgreedQty, line.Agreed * (a.qty - line.AgreedQty)}
		}
		lines = append(lines, line)
	}
	return domain.TooLow(lines, kernel.Round(min(1e13, in.Discount.Float())), maxDiscount), nil
}
