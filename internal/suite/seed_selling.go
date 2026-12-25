package suite

import (
	"context"
	"encoding/json"
	"fmt"

	parcels "flintsoftware.vn/flint-crm/internal/delivery/app"
	parcel "flintsoftware.vn/flint-crm/internal/delivery/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	prices "flintsoftware.vn/flint-crm/internal/pricing/app"
	"flintsoftware.vn/flint-crm/internal/sales/app"
	"flintsoftware.vn/flint-crm/internal/sales/domain"
)

// sellingSeed is the part of seed/demo.json about sales.
type sellingSeed struct {
	Customers []struct {
		app.CustomerInput
		Group             string     `json:"group"`
		TaxCode           string     `json:"taxCode"`
		TermDays          kernel.Num `json:"termDays"`
		CreditLimit       kernel.Num `json:"creditLimit"`
		OpeningReceivable kernel.Num `json:"openingReceivable"`
	} `json:"customers"`
	PriceBooks []prices.BookInput `json:"priceBooks"` // customers and prices by code
	Quotes     []seedDeal         `json:"quotes"`
	Orders     []struct {
		seedDeal
		Quote     string `json:"quote"`
		Draft     bool   `json:"draft"`
		Cancelled string `json:"cancelled"`
		Deliver   []struct {
			DaysAgo int   `json:"daysAgo"`
			Lines   lines `json:"lines"`
		} `json:"deliver"`
		Pay []struct {
			DaysAgo int `json:"daysAgo"`
			app.ReceiptInput
		} `json:"pay"`
	} `json:"orders"`
	Shipments []struct {
		parcel.Input
		Key     string               `json:"key"`
		Order   string               `json:"order"`
		DaysAgo int                  `json:"daysAgo"`
		Steps   [][3]json.RawMessage `json:"steps"` // days ago, status, note
	} `json:"shipments"`
	Returns []struct {
		app.ReturnInput
		Order         string `json:"order"`
		DaysAgo       int    `json:"daysAgo"`
		DeductionNote string `json:"deductionNote"`
		Lines         lines  `json:"lines"`
	} `json:"returns"`
	Receipts []struct {
		app.ReceiptInput
		Customer string `json:"customer"`
		DaysAgo  int    `json:"daysAgo"`
	} `json:"receipts"`
}
type seedDeal struct {
	app.DocInput
	Key          string     `json:"key"`
	Status       string     `json:"status"`
	DaysAgo      int        `json:"daysAgo"`
	Customer     string     `json:"customer"`
	Warehouse    string     `json:"warehouse"`
	TaxRate      kernel.Num `json:"taxRate"`
	ExpectedDays *int       `json:"expectedDays"`
	Lines        lines      `json:"lines"` // code, quantity, price
}

const (
	quoted = iota + 1
	ordered
	delivered
	shipped
	followed
	paid
	returned
)

func (data *seedData) sell(ctx context.Context, m *Selling, ids map[string]string, at func(daysAgo int) string) (events []happening, err error) {
	cfg := m.suite.Config.Get()
	discount, address := map[string]float64{}, map[string]string{}
	for _, c := range data.Customers {
		in := c.CustomerInput
		in.GroupID, in.TaxCode, in.TermDays, in.CreditLimit, in.OpeningReceivable = c.Group, c.TaxCode, c.TermDays, c.CreditLimit, c.OpeningReceivable
		if ids[c.Code], err = m.Sales.SaveCustomer(ctx, "", in); err != nil {
			return nil, err
		}
		address[c.Code] = c.Address
		if g := cfg.Group(c.Group); g != nil {
			discount[c.Code] = g.Discount
		}
	}
	for _, b := range data.PriceBooks {
		byItem := map[string]kernel.Num{}
		for code, price := range b.Prices {
			byItem[ids[code]] = price
		}
		b.Prices = byItem
		for i, code := range b.Customers {
			b.Customers[i] = ids[code]
		}
		if _, err := m.Pricing.Save(ctx, "", b); err != nil {
			return nil, err
		}
	}

	when := func(daysAgo, rank int, name string, do func() error) {
		events = append(events, happening{daysAgo, rank, func() error {
			if err := do(); err != nil {
				return fmt.Errorf("sample %s: %w", name, err)
			}
			return nil
		}})
	}
	deal := func(d seedDeal) (app.DocInput, error) {
		in := d.DocInput
		in.CustomerID, in.TaxRate, in.OccurredAt, in.Address = ids[d.Customer], d.TaxRate, at(d.DaysAgo), address[d.Customer]
		if d.Warehouse == "" {
			d.Warehouse = data.Warehouses[0].Code
		}
		in.WarehouseID = ids[d.Warehouse]
		if d.ExpectedDays != nil {
			in.ExpectedAt = kernel.AddDays(cfg.Clock().Today(), -*d.ExpectedDays)
		}
		err := d.Lines.each(ids, func(item string, qty, price kernel.Num) {
			in.Lines = append(in.Lines, app.LineInput{ItemID: item, Qty: qty, UnitPrice: price, DiscountPct: kernel.N(discount[d.Customer])})
		})
		return in, err
	}
	quantities := func(list lines) (out []app.QtyInput, err error) {
		err = list.each(ids, func(item string, qty, _ kernel.Num) { out = append(out, app.QtyInput{ItemID: item, Qty: qty}) })
		return out, err
	}

	for _, q := range data.Quotes {
		when(q.DaysAgo, quoted, "quote "+q.Key, func() error {
			in, err := deal(q)
			if err != nil {
				return err
			}
			if ids[q.Key], err = m.Sales.SaveQuote(ctx, "", in); err != nil {
				return err
			}
			switch domain.Status(q.Status) {
			case domain.Sent:
				return m.Sales.SendQuote(ctx, ids[q.Key])
			case domain.Accepted:
				return m.Sales.AcceptQuote(ctx, ids[q.Key])
			case domain.Rejected:
				return m.Sales.RejectQuote(ctx, ids[q.Key], "")
			}
			return nil
		})
	}
	for _, o := range data.Orders {
		when(o.DaysAgo, ordered, "order "+o.Key, func() error {
			in, err := deal(o.seedDeal)
			if err != nil {
				return err
			}
			id, err := m.Sales.SaveOrder(ctx, "", in)
			if err != nil {
				return err
			}
			ids[o.Key] = id
			if o.Quote != "" {
				if err := m.accept(ctx, ids[o.Quote], id); err != nil {
					return err
				}
			}
			if !o.Draft {
				if err := m.Sales.ConfirmOrder(ctx, id); err != nil {
					return err
				}
			}
			if o.Cancelled != "" {
				return m.Sales.CancelOrder(ctx, id, o.Cancelled)
			}
			return nil
		})
		for _, x := range o.Deliver {
			when(x.DaysAgo, delivered, "delivery of "+o.Key, func() error {
				list, err := quantities(x.Lines)
				if err != nil {
					return err
				}
				return m.Sales.DeliverOrder(ctx, ids[o.Key], app.DeliverInput{OccurredAt: at(x.DaysAgo), Lines: list})
			})
		}
		for _, p := range o.Pay {
			when(p.DaysAgo, paid, "payment for "+o.Key, func() error {
				in := p.ReceiptInput
				in.CustomerID, in.OrderID, in.OccurredAt = ids[o.Customer], ids[o.Key], at(p.DaysAgo)
				_, err := m.Sales.SaveReceipt(ctx, in)
				return err
			})
		}
	}
	for _, h := range data.Shipments {
		when(h.DaysAgo, shipped, "shipment "+h.Key, func() (err error) {
			in := h.Input
			in.OrderID, in.OccurredAt = ids[h.Order], at(h.DaysAgo)
			ids[h.Key], err = m.Delivery.Ship(ctx, in)
			return err
		})
		for _, step := range h.Steps {
			var daysAgo int
			var in parcels.StatusInput
			for i, v := range []any{&daysAgo, &in.Status, &in.Note} {
				if step[i] != nil {
					if err := json.Unmarshal(step[i], v); err != nil {
						return nil, err
					}
				}
			}
			in.OccurredAt = at(daysAgo)
			when(daysAgo, followed, "shipment "+h.Key, func() error { return m.Delivery.Move(ctx, ids[h.Key], in) })
		}
	}
	for _, r := range data.Returns {
		when(r.DaysAgo, returned, "return of "+r.Order, func() (err error) {
			in := r.ReturnInput
			in.OrderID, in.DeductionNote, in.OccurredAt = ids[r.Order], r.DeductionNote, at(r.DaysAgo)
			if in.Lines, err = quantities(r.Lines); err != nil {
				return err
			}
			_, err = m.Sales.SaveReturn(ctx, in)
			return err
		})
	}
	for _, r := range data.Receipts {
		when(r.DaysAgo, returned, "receipt of "+r.Customer, func() error {
			in := r.ReceiptInput
			in.CustomerID, in.OccurredAt = ids[r.Customer], at(r.DaysAgo)
			_, err := m.Sales.SaveReceipt(ctx, in)
			return err
		})
	}
	return events, nil
}

// accept ties an order to the quote it came from.
func (m *Selling) accept(ctx context.Context, quoteID, orderID string) error {
	quote, err := m.Sales.Doc(ctx, domain.Quote, quoteID)
	if err != nil {
		return err
	}
	order, err := m.Sales.Doc(ctx, domain.Order, orderID)
	if err != nil {
		return err
	}
	order.QuoteID = &quoteID
	if err := quote.Accept(kernel.Now()); err != nil {
		return err
	}
	if err := m.Sales.SaveDocStatus(ctx, quote); err != nil {
		return err
	}
	return m.Sales.SaveDocStatus(ctx, order)
}
