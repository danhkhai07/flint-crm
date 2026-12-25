package suite

import (
	"context"
	"slices"
	"strings"

	"flintsoftware.vn/flint-crm/internal/access"
	"flintsoftware.vn/flint-crm/internal/crm"
	"flintsoftware.vn/flint-crm/internal/delivery"
	parcels "flintsoftware.vn/flint-crm/internal/delivery/app"
	"flintsoftware.vn/flint-crm/internal/importing"
	"flintsoftware.vn/flint-crm/internal/inventory/sqlite"
	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/platform/settings"
	"flintsoftware.vn/flint-crm/internal/pricing"
	prices "flintsoftware.vn/flint-crm/internal/pricing/app"
	"flintsoftware.vn/flint-crm/internal/sales"
	"flintsoftware.vn/flint-crm/internal/sales/app"
	"flintsoftware.vn/flint-crm/internal/sales/domain"
	"flintsoftware.vn/flint-crm/internal/shifts"
)

// Selling is the sales product (Flint Bán hàng): the warehouse with customers, orders, parcels, prices and a till,
// and an account for everyone.
type Selling struct {
	Sales    *app.Service
	Delivery *parcels.Service
	Pricing  *prices.Service
	Shifts   *shifts.Service
	suite    *Suite
}

func (s *Suite) addSelling(ctx context.Context, file []byte) (err error) {
	if err := s.migrate(ctx, part{sales.Name, sales.Migrations}, part{delivery.Name, delivery.Migrations}, part{pricing.Name, pricing.Migrations}, part{shifts.Name, shifts.Migrations}); err != nil {
		return err
	}
	m := &Selling{suite: s}
	s.Selling = m
	s.Inventory.Pictures = sqlite.Pictures{DB: s.DB, AsAddress: !s.Config.Get().Demo.Local}
	m.Sales = sales.New(s.DB, s.Config, s.bus, s.numbers, s.Inventory)
	m.Delivery = delivery.New(s.DB, s.Config, s.bus, s.numbers, m.Sales)
	m.Pricing = pricing.New(s.DB, s.Config)
	m.Shifts = &shifts.Service{DB: s.DB, Numbers: s.numbers, Config: s.Config}
	m.Sales.Shipping, m.Sales.Till = m.Delivery, m.Shifts
	s.tables = slices.Concat(shifts.Tables, delivery.Tables, pricing.Tables, sales.Tables, s.tables)

	policy, definitions := m.policy(), sellingSettings
	if s.Config.Get().Has("crm") {
		if err := s.addCRM(ctx); err != nil {
			return err
		}
		policy, definitions = s.CRM.policy(policy), slices.Concat(crmSettings, sellingSettings)
	}
	if err := s.addAccess(ctx, file, policy, definitions); err != nil {
		return err
	}
	s.settings.Guards = append(s.settings.Guards, m.keepGroups, m.Shifts.KeepCash)
	lists := &importing.Service{Stock: s.Inventory, Sales: m.Sales, Config: s.Config}
	if s.CRM != nil {
		s.settings.Guards, lists.Extra = append(s.settings.Guards, s.CRM.keepSteps), s.CRM.importProfile
		s.CRM.routes(s.Router)
		s.tables = append(slices.Clone(crm.Tables), s.tables...)
	}
	sales.Routes(s.Router, m.Sales)
	delivery.Routes(s.Router, m.Delivery)
	pricing.Routes(s.Router, m.Pricing)
	shifts.Routes(s.Router, m.Shifts)
	importing.Routes(s.Router, lists)
	return nil
}

// prepare adds the customer that people without a name are sold to.
func (m *Selling) prepare(ctx context.Context) error {
	cfg := m.suite.Config.Get()
	known, err := m.Sales.CustomerCodeTaken(ctx, cfg.WalkInCustomer, "")
	if err != nil || known {
		return err
	}
	_, err = m.Sales.SaveCustomer(ctx, "", app.CustomerInput{Code: cfg.WalkInCustomer, Name: "Khách lẻ", GroupID: cfg.CustomerGroups[0].ID})
	return err
}

func (m *Selling) keepGroups(ctx context.Context, next *config.Config, changed []string) error {
	if !slices.Contains(changed, "customerGroups") {
		return nil
	}
	ids := []string{}
	for _, g := range next.CustomerGroups {
		ids = append(ids, g.ID)
	}
	lost, err := m.Sales.CustomerLosesGroup(ctx, ids)
	if err == nil && lost != "" {
		err = kernel.Invalid("Nhóm đang có khách (%s) thì chưa xóa được.", lost)
	}
	return err
}

var sellingSettings = []settings.Definition{
	{Key: "customerGroups", Name: "Nhóm khách", Check: settings.Groups},
	{Key: "channels", Name: "Kênh bán", Check: settings.Words(0)},
	{Key: "carriers", Name: "Đơn vị giao", Check: settings.Words(0)},
	{Key: "returnReasons", Name: "Lý do trả hàng", Check: settings.Words(0)},
	{Key: "salespeople", Name: "Nhân viên bán", Check: settings.Words(0)},
	{Key: "quoteValidDays", Name: "Hạn báo giá", Check: settings.Number(1, 365)},
	{Key: "priceRounding", Name: "Làm tròn giá", Check: settings.Number(1, 1e6)},
	{Key: "creditLimit", Name: "Hạn mức nợ", Check: settings.OneOf("warn", "block", "off")},
	{Key: "showProfit", Name: "Hiện lãi gộp", Check: settings.Flag},
	{Key: "warehousePages", Name: "Trang kho", Check: settings.Flag},
	{Key: "layout", Name: "Vị trí menu", Check: settings.OneOf("side", "top")},
	{Key: "shifts", Name: "Ca thu ngân", Check: settings.OneOf("off", "optional", "required")},
}

var sellingPermissions = []config.Option{
	{ID: "sell", Label: "Bán hàng, lập đơn và báo giá"}, {ID: "credit", Label: "Bán ghi nợ"}, {ID: "price", Label: "Bán thấp hơn mức giảm tối đa"},
	{ID: "refund", Label: "Nhận trả hàng và hoàn tiền"}, {ID: "cancel", Label: "Hủy chứng từ"}, {ID: "money", Label: "Thu tiền và công nợ"},
	{ID: "customers", Label: "Sửa nhóm, hạn mức và nợ đầu kỳ của khách"}, {ID: "prices", Label: "Hàng hóa, giá bán, bảng giá"}, {ID: "stock", Label: "Nhập, chuyển, kiểm kho"},
	{ID: "cost", Label: "Xem giá vốn và lãi gộp"}, {ID: "reports", Label: "Xem tổng quan, xuất file"}, {ID: "settings", Label: "Cấu hình, nhật ký, sao lưu"}, {ID: "users", Label: "Quản lý tài khoản"},
}

var sellingRules = []access.Rule{
	{Route: "GET /api/price-books /api/sales/stock", Can: pages},
	{Route: "GET /api/sales/overview /api/orders.csv /api/debts.csv /api/shifts", Can: "reports"},
	{Route: "GET /api/customers /api/customers/{id} /api/receipts /api/receipts/{id}", Can: "sell|money|reports"},
	{Route: "GET /api/orders /api/orders/{id} /api/quotes /api/quotes/{id} /api/returns /api/returns/{id} /api/shipments /api/shipments/{id}", Can: "sell|money|stock|reports"},
	{Route: "GET /api/shift", Can: "sell|money"},

	{Route: "POST /api/quotes", Can: "sell", Label: "Tạo báo giá", Event: "quote.created"},
	{Route: "PUT /api/quotes/{id}", Can: "sell", Label: "Sửa báo giá", Event: "quote.updated"},
	{Route: "DELETE /api/quotes/{id}", Can: "sell", Label: "Xóa báo giá nháp", Event: "quote.deleted"},
	{Route: "POST /api/quotes/{id}/send", Can: "sell", Label: "Gửi báo giá", Event: "quote.sent"},
	{Route: "POST /api/quotes/{id}/accept", Can: "sell", Label: "Khách đồng ý báo giá", Event: "quote.accepted"},
	{Route: "POST /api/quotes/{id}/reopen", Can: "sell", Label: "Mở lại báo giá", Event: "quote.reopened"},
	{Route: "POST /api/quotes/{id}/reject", Can: "sell", Label: "Khách từ chối báo giá", Event: "quote.rejected"},
	{Route: "POST /api/quotes/{id}/convert", Can: "sell", Label: "Chuyển báo giá thành đơn", Event: "order.created"},
	{Route: "POST /api/orders", Can: "sell", Label: "Tạo đơn", Event: "order.created"},
	{Route: "PUT /api/orders/{id}", Can: "sell", Label: "Sửa đơn", Event: "order.updated"},
	{Route: "DELETE /api/orders/{id}", Can: "sell", Label: "Xóa đơn nháp", Event: "order.deleted"},
	{Route: "POST /api/orders/{id}/confirm", Can: "sell", Label: "Xác nhận đơn", Event: "order.confirmed"},
	{Route: "POST /api/orders/{id}/reopen", Can: "sell", Label: "Mở lại đơn", Event: "order.reopened"},
	{Route: "POST /api/orders/{id}/deliver", Can: "sell|stock", Label: "Xuất kho cho đơn", Event: "order.delivered"},
	{Route: "POST /api/orders/{id}/pick", Can: "sell|stock", Event: "order.picking"},
	{Route: "POST /api/orders/{id}/cancel", Can: "cancel", Label: "Hủy đơn", Event: "order.cancelled"},
	{Route: "POST /api/returns", Can: "refund", Label: "Nhận trả hàng", Event: "return.created"},
	{Route: "POST /api/returns/{id}/cancel", Can: "cancel", Label: "Hủy phiếu trả", Event: "return.cancelled"},
	{Route: "POST /api/receipts", Event: "receipt.created", Choose: func(a *access.Action) (can, label string) {
		var in app.ReceiptInput
		if a.Decode(&in); in.Kind == domain.Refund {
			return "refund", "Chi hoàn tiền"
		}
		return "money|sell", "Thu tiền"
	}},
	{Route: "POST /api/receipts/{id}/cancel", Can: "cancel", Label: "Hủy phiếu thu chi", Event: "receipt.cancelled"},
	{Route: "POST /api/shipments", Can: "sell|stock", Label: "Tạo vận đơn", Event: "shipment.created"},
	{Route: "PUT /api/shipments/{id}", Can: "sell|stock", Label: "Sửa vận đơn", Event: "shipment.updated"},
	{Route: "POST /api/shipments/{id}/status", Can: "sell|stock", Label: "Đổi trạng thái vận đơn", Event: "shipment.moved"},
	{Route: "POST /api/shipments/{id}/cod", Can: "sell|money", Label: "Nhận tiền thu hộ", Event: "shipment.paid"},
	{Route: "POST /api/customers", Can: "sell", Label: "Thêm khách", Event: "customer.created"},
	{Route: "PUT /api/customers/{id}", Can: "sell", Label: "Sửa khách", Event: "customer.updated"},
	{Route: "POST /api/price-books", Can: "prices", Label: "Thêm bảng giá", Event: "prices.changed"},
	{Route: "PUT /api/price-books/{id}", Can: "prices", Label: "Sửa bảng giá", Event: "prices.changed"},
	{Route: "DELETE /api/price-books/{id}", Can: "prices", Label: "Xóa bảng giá", Event: "prices.changed"},
	{Route: "POST /api/import/items", Can: "prices&stock", Label: "Nhập danh sách hàng", Event: "item.imported"},
	{Route: "POST /api/import/customers", Can: "customers", Label: "Nhập danh sách khách", Event: "customer.imported"},
	{Route: "POST /api/shift/open", Can: "sell|money", Label: "Mở ca", Event: "shift.opened"},
	{Route: "POST /api/shift/move", Can: "sell|money", Label: "Thu chi trong ca", Event: "shift.moved"},
	{Route: "POST /api/shift/close", Can: "sell|money", Label: "Chốt ca", Event: "shift.closed"},
}

func (m *Selling) policy() *access.Policy {
	return &access.Policy{
		Permissions: sellingPermissions,
		Roles: []config.Role{
			{ID: access.Owner, Label: "Chủ cửa hàng", Can: allBut(sellingPermissions), MaxDiscount: 100},
			{ID: "manager", Label: "Quản lý", Can: allBut(sellingPermissions, "settings", "users"), MaxDiscount: 100},
			{ID: "cashier", Label: "Thu ngân", Can: []string{"sell", "credit", "money"}, MaxDiscount: 5},
			{ID: "stock", Label: "Thủ kho", Can: []string{"stock", "cost"}},
		},
		Approval: map[string]string{"price": "Giá bán thấp hơn mức bạn được giảm", "credit": "Bán ghi nợ", "refund": "Trả hàng và hoàn tiền", "cancel": "Hủy chứng từ", "customers": "Sửa nhóm, hạn mức hoặc nợ đầu kỳ của khách"},
		Rules:    slices.Concat(sellingRules, warehouseRules, accountRules),
		Targets: slices.Concat([]access.Target{{Prefix: "orders", Table: "sales_docs", Column: "number"}, {Prefix: "quotes", Table: "sales_docs", Column: "number"}, {Prefix: "returns", Table: "sales_returns", Column: "number"},
			{Prefix: "receipts", Table: "receipts", Column: "number"}, {Prefix: "shipments", Table: "shipments", Column: "number"}, {Prefix: "customers", Table: "customers", Column: "name"}, {Prefix: "price-books", Table: "price_books", Column: "name"}}, warehouseTargets),
		Secret: secret, Check: m.check, Settle: m.settle, Detail: m.detail,
	}
}

// before is what check remembers for settle and detail.
type before struct {
	price    *int64
	customer *domain.Customer
	order    string // of a parcel
	owed     int64
}

// check asks for more rights when it depends on what is being written.
func (m *Selling) check(ctx context.Context, a *access.Action) (err error) {
	was := &before{}
	a.Before = was
	may := func(rule string) bool { return access.May(a.Person, rule) }
	saves := !a.Step && (a.Method == "POST" || a.Method == "PUT")

	if err := checkPaid(ctx, m.suite.DB, a); err != nil {
		return err
	}
	if about(a, "documents") && a.Step && strings.HasSuffix(a.Path, "/cancel") { // the goods of an order
		order, err := m.Sales.OrderOfIssue(ctx, a.ID)
		if err != nil {
			return err
		}
		if order != nil {
			if err := a.Demand(ctx, "cancel"); err != nil {
				return err
			}
		}
	}
	if about(a, "orders", "quotes") && saves && !may("price") {
		var in app.DocInput
		if err := a.Decode(&in); err != nil {
			return err
		}
		kind := domain.Order
		if about(a, "quotes") {
			kind = domain.Quote
		}
		var current *domain.Doc
		if a.ID != "" {
			if current, err = m.Sales.Doc(ctx, kind, a.ID); err != nil {
				return err
			}
		}
		low, err := m.Pricing.TooLow(ctx, in, current, a.Person.MaxDiscount)
		if err != nil {
			return err
		}
		if low {
			if err := a.Demand(ctx, "price"); err != nil {
				return err
			}
		}
	}
	if about(a, "customers") && saves {
		if err := m.checkCustomer(ctx, a, was); err != nil {
			return err
		}
	}
	if m.suite.Config.Get().Shifts == "required" && shifts.TakesMoney(a.Method, a.Path, a.Body) {
		open, err := m.Shifts.Current(ctx)
		if err != nil {
			return err
		}
		if open == nil {
			return &kernel.Error{Kind: kernel.KindConflict, Message: "Mở ca trước khi thu chi tiền.", Need: "shift"}
		}
	}
	if about(a, "items") && saves && a.ID != "" {
		if was.price, err = database.One[int64](ctx, m.suite.DB, "SELECT price FROM items WHERE id=?", a.ID); err != nil {
			return err
		}
	}
	if about(a, "shipments") && a.ID != "" && !strings.HasSuffix(a.Path, "/cod") {
		order, err := database.One[string](ctx, m.suite.DB, "SELECT order_id FROM shipments WHERE id=?", a.ID)
		if err != nil {
			return err
		}
		if order != nil {
			was.order = *order
			was.owed, err = m.owed(ctx, was.order)
		}
		return err
	}
	return nil
}

// checkCustomer lets sellers write down who a customer is, but not how much they may owe.
func (m *Selling) checkCustomer(ctx context.Context, a *access.Action, was *before) (err error) {
	old := &domain.Customer{}
	if a.ID != "" {
		if old, err = m.Sales.Customer(ctx, a.ID); old == nil || err != nil {
			return err
		}
		was.customer = old
	}
	if access.May(a.Person, "customers") {
		return nil
	}
	var in app.CustomerInput
	if err := a.Decode(&in); err != nil {
		return err
	}
	ordinary := []string{"", m.suite.Config.Get().CustomerGroups[0].ID}
	moved := in.GroupID != old.GroupID && !(slices.Contains(ordinary, in.GroupID) && slices.Contains(ordinary, old.GroupID))
	if moved || in.CreditLimit.Float() != float64(old.CreditLimit) || in.OpeningReceivable.Float() != float64(old.OpeningReceivable) || in.TermDays.Float() != float64(old.TermDays) {
		return a.Demand(ctx, "customers")
	}
	return nil
}

// owed is what the customer owes on an order, without the cash a carrier is still to collect.
func (m *Selling) owed(ctx context.Context, orderID string) (int64, error) {
	o, err := m.Sales.Standing(ctx, orderID)
	if o == nil || err != nil {
		return 0, err
	}
	held, err := m.Delivery.Held(ctx, []string{o.CustomerID})
	return max(0, o.Outstanding-held[orderID]), err
}

// settle knows what is owed only after the order has been written.
func (m *Selling) settle(ctx context.Context, a *access.Action) error {
	was := a.Before.(*before)
	order, limit := "", int64(0)
	switch {
	case about(a, "orders"):
		order = a.ID
	case was.order != "": // less cash on delivery means the customer owes it instead
		order, limit = was.order, was.owed
	}
	if order == "" || access.May(a.Person, "credit|stock") {
		return nil
	}
	owed, err := m.owed(ctx, order)
	if err == nil && owed > limit {
		err = a.Demand(ctx, "credit")
	}
	return err
}

func (m *Selling) detail(ctx context.Context, a *access.Action) (string, error) {
	text, err := m.describe(ctx, a)
	if err != nil || a.Method != "POST" || a.Step {
		return text, err
	}
	table, column := "", "total"
	switch {
	case about(a, "orders", "quotes"):
		table = "sales_docs"
	case about(a, "returns"):
		table = "sales_returns"
	case about(a, "receipts"):
		table, column = "receipts", "amount"
	default:
		return text, nil
	}
	total, err := database.One[int64](ctx, m.suite.DB, "SELECT "+column+" FROM "+table+" WHERE id=?", a.ID)
	if total == nil || *total == 0 || err != nil {
		return text, err
	}
	return kernel.FormatVN(float64(*total)), nil
}

func (m *Selling) describe(ctx context.Context, a *access.Action) (string, error) {
	was := a.Before.(*before)
	switch {
	case was.price != nil:
		now, err := database.One[int64](ctx, m.suite.DB, "SELECT price FROM items WHERE id=?", a.ID)
		if err != nil || *now == *was.price {
			return "", err
		}
		return change("Giá bán", *was.price, *now), nil
	case was.customer != nil:
		now, err := m.Sales.Customer(ctx, a.ID)
		if err != nil {
			return "", err
		}
		out, old := []string{}, was.customer
		for _, f := range []struct {
			label    string
			from, to int64
		}{{"Hạn mức", old.CreditLimit, now.CreditLimit}, {"Nợ đầu kỳ", old.OpeningReceivable, now.OpeningReceivable}, {"Số ngày nợ", int64(old.TermDays), int64(now.TermDays)}} {
			if f.from != f.to {
				out = append(out, change(f.label, f.from, f.to))
			}
		}
		if old.GroupID != now.GroupID {
			name := func(id string) string {
				if g := m.suite.Config.Get().Group(id); g != nil {
					return g.Label
				}
				return "trống"
			}
			out = append(out, "Nhóm "+name(old.GroupID)+" thành "+name(now.GroupID))
		}
		return strings.Join(out, ", "), nil
	case strings.HasSuffix(a.Path, "/cancel"), strings.HasSuffix(a.Path, "/reject"):
		var in app.ReasonInput
		a.Decode(&in)
		return kernel.Clip(in.Reason, 300), nil
	case a.Path == "/api/shift/close":
		var in shifts.CloseInput
		a.Decode(&in)
		return "Đếm được " + kernel.FormatVN(in.CountedCash.Float()), nil
	}
	return m.suite.describe(a), nil
}
