package suite

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"flintsoftware.vn/flint-crm/internal/access"
	"flintsoftware.vn/flint-crm/internal/crm"
	care "flintsoftware.vn/flint-crm/internal/crm/app"
	contact "flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/platform/router"
	"flintsoftware.vn/flint-crm/internal/platform/session"
	"flintsoftware.vn/flint-crm/internal/platform/settings"
	"flintsoftware.vn/flint-crm/internal/platform/web"
	"flintsoftware.vn/flint-crm/internal/sales/app"
)

// CRM is the product for looking after customers (Flint CRM): sales with opportunities, follow-ups and customers who
// come in by themselves. A salesperson only meets their own customers, on the pages of the sales module too.
type CRM struct {
	*care.Service
	suite *Suite
	door  web.Door
}

func (s *Suite) addCRM(ctx context.Context) error {
	if err := s.migrate(ctx, part{crm.Name, crm.Migrations}); err != nil {
		return err
	}
	c := &CRM{suite: s, door: web.Door{PerMinute: 60, MaxBody: 32_000}}
	c.Service = crm.New(s.DB, s.Config, s.numbers, s.Selling.Sales, s.Selling.Pricing, staff{s}, func(ctx context.Context) care.Viewer {
		p := access.Asker(ctx)
		if p == nil {
			return care.Viewer{Name: "Hệ thống", All: true, Regroup: true}
		}
		return care.Viewer{ID: p.ID, Name: p.Name, All: access.May(p, "crm_all"), Regroup: access.May(p, "customers")}
	})
	s.CRM = c
	s.Selling.Sales.Sight, s.Selling.Delivery.Sight = c.sight, c.sight
	return nil
}

// staff tells the CRM who works here.
type staff struct{ *Suite }

func (s staff) Names(ctx context.Context) (map[string]string, error) {
	users, err := database.All[config.Carer](ctx, s.DB, "SELECT id, name, role FROM users")
	out := make(map[string]string, len(users))
	for _, u := range users {
		out[u.ID] = u.Name
	}
	return out, err
}
func (s staff) Carers(context.Context) ([]config.Carer, error) { return s.Config.Get().Carers, nil }

// scoped are the people who may only see their own customers.
func scoped(p *config.Person) bool {
	return p != nil && access.May(p, "crm") && !access.May(p, "crm_all")
}

// sight keeps the pages of the sales module to the customers a salesperson may see.
func (c *CRM) sight(ctx context.Context) (func(string) bool, error) {
	if !scoped(access.Asker(ctx)) {
		return nil, nil
	}
	return c.Sees(ctx)
}

func (c *CRM) routes(r *router.Router) {
	crm.Routes(r, c.Service, c.suite.Selling.Sales)
	r.Handle("GET /api/crm/intake-key", func(ctx context.Context, _ *router.Request) (router.Response, error) {
		key, err := c.intakeKey(ctx)
		return router.OK(care.IntakeKey{Key: key}, err)
	})
	r.Handle("POST /api/crm/intake-key", func(ctx context.Context, _ *router.Request) (router.Response, error) {
		key := session.Random(24)
		return router.OK(care.IntakeKey{Key: key}, c.suite.settings.Put(ctx, intakeKeySetting, key))
	})
}

// ---------- new customers from outside, and reminders ----------

const intakeKeySetting = "intakeKey" // not one of the definitions, so it is never sent to the screens

func (c *CRM) intakeKey(ctx context.Context) (key string, err error) {
	return key, c.suite.settings.Get(ctx, intakeKeySetting, &key)
}

// Knock answers web forms, ads and sheets on other sites. The key is all they have to show.
func (c *CRM) Knock(v *web.Visit) (router.Response, bool) {
	key := v.R.Header.Get("X-Intake-Key")
	if key == "" {
		key = v.Query.Get("key")
	}
	if v.Path != "/api/crm/intake" || key == "" && v.Method != http.MethodOptions {
		return router.Response{}, false
	}
	return c.door.Answer(v, "content-type, x-intake-key", func(ctx context.Context) (router.Response, error) {
		var in care.IntakeInput
		if err := v.Decode(&in); err != nil {
			return router.Response{}, err
		}
		out, err := c.Arrive(ctx, in, key)
		if err != nil {
			return router.Response{}, err
		}
		return router.Response{Status: 201, Body: struct {
			OK       bool `json:"ok"`
			Repeated bool `json:"repeated"`
		}{true, out.Repeated}}, nil
	}), true
}

// Arrive takes a customer from somebody who knows the key, and tells the other programs.
func (c *CRM) Arrive(ctx context.Context, in care.IntakeInput, key string) (*care.IntakeReply, error) {
	right, err := c.intakeKey(ctx)
	if err != nil {
		return nil, err
	}
	if right == "" || subtle.ConstantTimeCompare([]byte(right), []byte(key)) != 1 {
		return nil, kernel.Refuse(kernel.KindUnauthorized, "Mã nhận khách không đúng.")
	}
	out, err := c.Receive(ctx, in)
	if err != nil || out.ID == "" {
		return out, err
	}
	rows, err := c.Deals(ctx, care.DealFilter{ID: out.ID}, care.Scope{Everyone: true})
	if err == nil && len(rows) > 0 {
		c.tell("lead.received", rows[0].CustomerName, config.Option{Label: "Tự động"}, "/api/crm/intake", struct {
			care.DealRow
			Repeated bool `json:"repeated"`
		}{rows[0], out.Repeated})
	}
	return out, err
}

func (c *CRM) tell(kind, target string, user config.Option, path string, data any) {
	if raw, err := json.Marshal(data); err == nil && c.suite.Guard.Notify != nil {
		c.suite.Guard.Notify(access.Event{Type: kind, Target: target, User: user, Path: path, Data: raw})
	}
}

// Remind tells other programs about follow-ups that have just come due.
func (c *CRM) Remind(ctx context.Context) error {
	rows, err := c.TakeDue(ctx)
	for _, t := range rows {
		c.tell("task.due", t.Title, config.Option{ID: t.OwnerID, Label: t.Owner}, "/api/crm/tasks", t)
	}
	return err
}

// Reminders does so every minute, until ctx ends.
func (c *CRM) Reminders(ctx context.Context, failed func(error)) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := c.Remind(ctx); err != nil {
				failed(err)
			}
		}
	}
}

// ---------- lists from Excel ----------

func (c *CRM) importProfile(_ context.Context, cell func(string) string) (func(context.Context, string) error, error) {
	cfg, owner, source := c.suite.Config.Get(), "", ""
	if name := cell("owner"); name != "" {
		i := slices.IndexFunc(cfg.Carers, func(p config.Carer) bool { return strings.EqualFold(p.Name, name) })
		if i < 0 {
			return nil, kernel.Invalid("Không có nhân viên \"%s\" làm chăm sóc khách.", name)
		}
		owner = cfg.Carers[i].ID
	}
	if name := cell("source"); name != "" {
		i := slices.IndexFunc(cfg.Sources, func(s string) bool { return strings.EqualFold(s, name) })
		if i < 0 {
			return nil, kernel.Invalid("Chưa có nguồn khách \"%s\".", name)
		}
		source = cfg.Sources[i]
	}
	tags := []string{}
	for _, t := range strings.FieldsFunc(cell("tags"), func(r rune) bool { return r == ',' || r == ';' }) {
		if t = kernel.Clip(t, 40); t != "" {
			tags = append(tags, t)
		}
	}
	return func(ctx context.Context, id string) error {
		if owner == "" && source == "" && len(tags) == 0 {
			return nil
		}
		return c.AddToProfile(ctx, id, owner, source, tags)
	}, nil
}

// ---------- settings ----------

// keepSteps refuses to remove a step where deals are standing.
func (c *CRM) keepSteps(ctx context.Context, next *config.Config, changed []string) error {
	if !slices.Contains(changed, "pipeline") {
		return nil
	}
	ids := []string{}
	for _, step := range next.Pipeline {
		ids = append(ids, step.ID)
	}
	lost, err := c.StageInUse(ctx, ids)
	if err != nil || lost == "" {
		return err
	}
	if step := c.suite.Config.Get().Step(lost); step != nil {
		lost = step.Label
	}
	return kernel.Invalid("Bước \"%s\" đang có cơ hội thì chưa xóa được.", lost)
}

func readStep(s struct {
	ID     string     `json:"id"`
	Label  string     `json:"label"`
	Chance kernel.Num `json:"chance"`
	Days   kernel.Num `json:"days"`
	Auto   string     `json:"auto"`
}) (out config.Stage, ok bool) {
	chance, a := s.Chance.Within(0, 100)
	days, b := s.Days.Within(0, 365)
	out = config.Stage{ID: s.ID, Label: s.Label, Chance: chance, Days: days, Auto: s.Auto}
	return out, a && b && s.Chance.Filled() && (s.Auto == "" || s.Auto == "quote") && !contact.Closes(s.ID) && s.ID != string(contact.Open)
}

func readPlan(p struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	When  string `json:"when"`
	Steps []struct {
		Days  kernel.Num   `json:"days"`
		Kind  contact.Kind `json:"kind"`
		Title string       `json:"title"`
	} `json:"steps"`
}) (out config.CarePlan, ok bool) {
	out = config.CarePlan{ID: p.ID, Label: p.Label, When: p.When}
	if len(p.Steps) == 0 || len(p.Steps) > 20 || !slices.Contains([]string{"manual", "new", "won"}, p.When) {
		return out, false
	}
	for _, s := range p.Steps {
		days, ok := s.Days.Within(0, 730)
		title, err := kernel.RequiredText(s.Title, "title", 200)
		if !ok || !s.Days.Filled() || err != nil || !slices.Contains(contact.TaskKinds, s.Kind) {
			return out, false
		}
		out.Steps = append(out.Steps, config.CareStep{Days: days, Kind: string(s.Kind), Title: title})
	}
	return out, true
}

func readTemplate(t config.Template) (config.Template, bool) {
	body, err := kernel.RequiredText(t.Body, "body", 1500)
	t.Body = body
	return t, err == nil
}

var crmSettings = []settings.Definition{
	{Key: "pipeline", Name: "Các bước bán hàng", Check: settings.List(2, 12, 40, readStep, func(s *config.Stage) (*string, *string) { return &s.ID, &s.Label })},
	{Key: "sources", Name: "Nguồn khách", Check: settings.Words(1)},
	{Key: "lostReasons", Name: "Lý do không thành", Check: settings.Words(1)},
	{Key: "outcomes", Name: "Kết quả liên hệ", Check: settings.Words(1)},
	{Key: "tags", Name: "Nhãn khách", Check: settings.Words(0)},
	{Key: "sleepDays", Name: "Lâu chưa mua", Check: settings.Number(7, 1000)},
	{Key: "carePlans", Name: "Lịch chăm sóc", Check: settings.List(0, 20, 60, readPlan, func(p *config.CarePlan) (*string, *string) { return &p.ID, &p.Label })},
	{Key: "templates", Name: "Tin nhắn mẫu", Check: settings.List(0, 40, 60, readTemplate, func(t *config.Template) (*string, *string) { return &t.ID, &t.Label })},
	{Key: "intake", Name: "Nhận khách tự động", Check: settings.Shape(map[string]settings.Check{"assign": settings.OneOf("none", "rotate"), "callMinutes": settings.Number(0, 1440), "source": settings.Text(60)})},
}

// ---------- who may do what ----------

var crmRules = []access.Rule{
	{Route: "GET /api/crm/today /api/crm/badge /api/crm/people /api/crm/tasks /api/crm/deals /api/crm/customers /api/crm/reports", Can: "crm"},
	{Route: "GET /api/crm/deals.csv /api/crm/customers.csv", Can: "crm&reports"},
	{Route: "GET /api/crm/duplicates", Can: "crm&customers"},
	{Route: "GET /api/crm/intake-key", Can: "settings"},
	{Route: "GET /api/crm/deals/{id} /api/crm/customers/{id} /api/crm/open-deals/{id}", Can: "crm|sell"},

	{Route: "POST /api/crm/deals", Can: "crm", Label: "Tạo cơ hội", Event: "deal.created"},
	{Route: "PUT /api/crm/deals/{id}", Can: "crm", Label: "Sửa cơ hội", Event: "deal.updated"},
	{Route: "DELETE /api/crm/deals/{id}", Can: "crm", Label: "Xóa cơ hội", Event: "deal.deleted"},
	{Route: "POST /api/crm/deals/{id}/move", Can: "crm", Label: "Chuyển bước cơ hội", Event: "deal.moved"},
	{Route: "POST /api/crm/tasks", Can: "crm", Event: "task.created"},
	{Route: "PUT /api/crm/tasks/{id}", Can: "crm", Event: "task.updated"},
	{Route: "DELETE /api/crm/tasks/{id}", Can: "crm", Label: "Xóa việc hẹn", Event: "task.deleted"},
	{Route: "POST /api/crm/tasks/{id}/done", Can: "crm", Event: "task.done"},
	{Route: "POST /api/crm/tasks/{id}/reopen", Can: "crm", Event: "task.updated"},
	{Route: "POST /api/crm/notes", Can: "crm", Event: "note.created"},
	{Route: "DELETE /api/crm/notes/{id}", Can: "crm", Label: "Xóa ghi chú chăm sóc", Event: "note.deleted"},
	{Route: "POST /api/crm/customers", Can: "crm", Label: "Thêm khách", Event: "customer.created"},
	{Route: "PUT /api/crm/customers/{id}", Can: "crm", Label: "Sửa khách", Event: "customer.updated"},
	{Route: "POST /api/crm/customers/{id}/claim", Can: "crm", Label: "Nhận khách", Event: "customer.assigned"},
	{Route: "POST /api/crm/customers/{id}/plan", Can: "crm", Label: "Lên lịch chăm sóc", Event: "task.created"},
	{Route: "POST /api/crm/assign", Can: "crm&crm_all", Label: "Giao khách", Event: "customer.assigned"},
	{Route: "POST /api/crm/merge", Can: "crm&customers", Label: "Gộp khách trùng", Event: "customer.merged"},
	{Route: "POST /api/crm/intake-key", Can: "settings", Label: "Đổi mã nhận khách", Event: "settings.changed"},
	{Route: "POST /api/crm/intake", Can: "settings", Label: "Gửi thử khách mới", Event: "deal.created"},
}

// policy puts the CRM on top of what the sales module says.
func (c *CRM) policy(sell *access.Policy) *access.Policy {
	p := *sell
	p.Permissions = append([]config.Option{{ID: "crm", Label: "Cơ hội, việc hẹn, chăm sóc khách"}, {ID: "crm_all", Label: "Xem và giao khách của mọi nhân viên"}}, sell.Permissions...)
	p.Roles = slices.Insert(slices.Clone(sell.Roles), 2, config.Role{ID: "sales", Label: "Nhân viên kinh doanh", Can: []string{"crm", "sell"}, MaxDiscount: 5})
	if !c.suite.Config.Get().SalesPages { // without orders and stock nobody needs a right to them
		p.Permissions = slices.DeleteFunc(slices.Clone(p.Permissions), func(o config.Option) bool {
			return slices.Contains([]string{"credit", "refund", "cancel", "money", "stock", "cost"}, o.ID)
		})
		for id, label := range map[string]string{"sell": "Lập báo giá", "price": "Giảm giá quá mức cho phép trên báo giá", "customers": "Nhập, gộp và phân nhóm khách", "prices": "Sửa sản phẩm, dịch vụ và giá", "reports": "Xem báo cáo, xuất file"} {
			p.Permissions[slices.IndexFunc(p.Permissions, func(o config.Option) bool { return o.ID == id })].Label = label
		}
		p.Roles = slices.DeleteFunc(p.Roles, func(r config.Role) bool { return r.ID == "cashier" || r.ID == "stock" })
	}
	p.Roles[0].Can, p.Roles[1].Can = allBut(p.Permissions), allBut(p.Permissions, "settings", "users")
	p.Rules = slices.Concat(crmRules, sell.Rules)
	p.Targets = append([]access.Target{{Prefix: "crm/deals", Table: "crm_deals", Column: "title"}, {Prefix: "crm/customers", Table: "customers", Column: "name"}, {Prefix: "crm/tasks", Table: "crm_tasks", Column: "title"}}, sell.Targets...)
	p.Read = func(_ context.Context, person *config.Person, path string) error {
		if scoped(person) && slices.Contains([]string{"/api/sales/overview", "/api/debts.csv", "/api/orders.csv", "/api/audit", "/api/shifts"}, path) {
			return kernel.Refuse(kernel.KindForbidden, "Bạn chỉ xem được khách của mình.")
		}
		return nil
	}
	p.Check = func(ctx context.Context, a *access.Action) error {
		if err := c.fence(ctx, a); err != nil {
			return err
		}
		return sell.Check(ctx, a)
	}
	p.Settle = func(ctx context.Context, a *access.Action) error {
		if err := c.paper(ctx, a); err != nil {
			return err
		}
		return sell.Settle(ctx, a)
	}
	p.Detail = func(ctx context.Context, a *access.Action) (string, error) {
		if text, ok, err := c.detail(ctx, a); ok || err != nil {
			return text, err
		}
		return sell.Detail(ctx, a)
	}
	return &p
}

var customerOf = map[string]string{
	"quotes": "SELECT customer_id FROM sales_docs WHERE id=? AND kind='quote'", "orders": "SELECT customer_id FROM sales_docs WHERE id=? AND kind='order'",
	"customers": "SELECT id FROM customers WHERE id=?", "receipts": "SELECT customer_id FROM receipts WHERE id=?",
	"returns": "SELECT s.customer_id FROM sales_returns r JOIN sales_docs s ON s.id=r.order_id WHERE r.id=?", "shipments": "SELECT s.customer_id FROM shipments h JOIN sales_docs s ON s.id=h.order_id WHERE h.id=?",
}

// fence keeps a salesperson from changing papers of customers they may not see.
func (c *CRM) fence(ctx context.Context, a *access.Action) error {
	kind, _, _ := strings.Cut(strings.TrimPrefix(a.Path, "/api/"), "/")
	if customerOf[kind] == "" || !scoped(a.Person) {
		return nil
	}
	see, err := c.Sees(ctx)
	if err != nil {
		return err
	}
	var about struct {
		CustomerID string `json:"customer_id"`
		OrderID    string `json:"order_id"`
		ReturnID   string `json:"return_id"`
	}
	if err := a.Decode(&about); err != nil {
		return err
	}
	for _, x := range [][2]string{{kind, a.ID}, {"customers", about.CustomerID}, {"orders", about.OrderID}, {"returns", about.ReturnID}} {
		if x[1] == "" {
			continue
		}
		id, err := database.One[string](ctx, c.suite.DB, customerOf[x[0]], x[1])
		if err != nil {
			return err
		}
		if id == nil || !see(*id) {
			return kernel.NotFound("")
		}
	}
	return nil
}

// paper brings the deal in step with a quote or an order that was just written.
func (c *CRM) paper(ctx context.Context, a *access.Action) error {
	if !about(a, "quotes", "orders") || a.Method == "DELETE" {
		return nil
	}
	view, ok := a.Reply.Body.(*app.DocView)
	if !ok {
		return nil
	}
	var sent care.DealLink
	if !a.Step {
		if err := a.Decode(&sent); err != nil {
			return err
		}
	}
	// The sale that won the deal is off: a quote or an order that is opened again, or an order that is cancelled.
	if strings.HasSuffix(a.Path, "/reopen") || about(a, "orders") && strings.HasSuffix(a.Path, "/cancel") {
		if err := c.AnswerTakenBack(ctx, view.ID); err != nil {
			return err
		}
	}
	return c.PaperSaved(ctx, view.ID, sent.DealID)
}

func (c *CRM) detail(ctx context.Context, a *access.Action) (text string, ok bool, err error) {
	switch {
	case about(a, "crm/deals") && strings.HasSuffix(a.Path, "/move"):
		rows, err := c.Deals(ctx, care.DealFilter{ID: a.ID}, care.Scope{Everyone: true})
		if err != nil || len(rows) == 0 {
			return "", true, err
		}
		d := rows[0]
		text = c.Place(d.Place())
		if d.LostReason != "" {
			text += ", " + d.LostReason
		}
		return text, true, nil
	case a.Path == "/api/crm/assign":
		var in care.AssignInput
		a.Decode(&in)
		names, err := staff{c.suite}.Names(ctx)
		who := names[in.OwnerID]
		if who == "" {
			who = "chưa ai"
		}
		return fmt.Sprintf("%d khách, giao cho %s", len(in.IDs), who), true, err
	}
	return "", strings.HasPrefix(a.Path, "/api/crm/"), nil
}
