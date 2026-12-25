// Package app holds the use cases of looking after customers. It works on the customers, quotes and orders of the
// sales module and only adds what that module does not know.
package app

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	sales "flintsoftware.vn/flint-crm/internal/sales/app"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

type Service struct {
	Store
	People People
	Sales  Sales
	Prices Prices
	Config *config.Live
	Asker  func(ctx context.Context) Viewer
}

type viewerKey struct{}

// As carries on as somebody else.
func As(ctx context.Context, v Viewer) context.Context {
	return context.WithValue(ctx, viewerKey{}, v)
}

func (s *Service) viewer(ctx context.Context) Viewer {
	if v, ok := ctx.Value(viewerKey{}).(Viewer); ok {
		return v
	}
	return s.Asker(ctx)
}
func (s *Service) scope(ctx context.Context) Scope { return s.viewer(ctx).scope() }

// trusting lets the steps that follow from an allowed one reach the customer, also when that first step took the
// customer out of the person's sight. Their name stays on what is written.
func (s *Service) trusting(ctx context.Context) context.Context {
	v := s.viewer(ctx)
	v.trusted = true
	return As(ctx, v)
}

// robot is the name on what happens by itself.
var robot = Viewer{Name: "Tự động", All: true, Regroup: true}

func (s *Service) clock() kernel.Clock { return s.Config.Get().Clock() }

func notFound[T any](v *T, err error) (*T, error) {
	if err == nil && v == nil {
		err = kernel.NotFound("")
	}
	return v, err
}

func day(value, message string) error {
	if value != "" && kernel.DayOr(value) == "" {
		return kernel.Invalid("%s", message)
	}
	return nil
}

// listed keeps a value that is in the list, or that was there before the list changed.
func listed(value string, list []string, before string) string {
	if value == before || slices.Contains(list, value) {
		return value
	}
	return ""
}

// ---------- who looks after whom ----------

func isCarer(list []config.Carer, id string) bool {
	return slices.ContainsFunc(list, func(c config.Carer) bool { return c.ID == id })
}

// me is the person who is asking when they look after customers, otherwise nobody.
func (s *Service) me(ctx context.Context) (string, error) {
	list, err := s.People.Carers(ctx)
	if id := s.viewer(ctx).ID; isCarer(list, id) {
		return id, err
	}
	return "", err
}

// owner reads who should look after something. Without a wish it is the one already chosen.
func (s *Service) owner(ctx context.Context, wanted *string, otherwise string) (string, error) {
	if wanted == nil {
		return otherwise, nil
	}
	if *wanted != "" {
		list, err := s.People.Carers(ctx)
		if err != nil {
			return "", err
		}
		if !isCarer(list, *wanted) {
			return "", kernel.Invalid("Nhân viên này không làm chăm sóc khách.")
		}
	}
	if v := s.viewer(ctx); !v.All && *wanted != v.ID && *wanted != otherwise {
		return "", kernel.Refuse(kernel.KindForbidden, "Bạn chỉ nhận khách cho mình được, giao cho người khác cần quản lý.")
	}
	return *wanted, nil
}

// Sees tells which customers the person may see, or nil when that is everyone.
func (s *Service) Sees(ctx context.Context) (func(customerID string) bool, error) {
	scope := s.scope(ctx)
	if scope.Everyone {
		return nil, nil
	}
	ids, err := s.Visible(ctx, scope)
	mine := make(map[string]bool, len(ids))
	for _, id := range ids {
		mine[id] = true
	}
	return func(id string) bool { return mine[id] }, err
}

func (s *Service) customer(ctx context.Context, id string) (*selling.Customer, error) {
	return notFound(s.CustomerIn(ctx, id, s.scope(ctx)))
}

func (s *Service) profile(ctx context.Context, id string) (domain.Profile, error) {
	all, err := s.Profiles(ctx, []string{id})
	p, ok := all[id]
	if !ok {
		p = domain.Profile{CustomerID: id, Tags: []string{}}
	}
	return p, err
}

func (s *Service) isWalkIn(c *selling.Customer) bool {
	return c.Code == s.Config.Get().WalkInCustomer && c.Code != ""
}

// ---------- customers ----------

func tags(typed []string) ([]string, error) {
	if len(typed) > 20 {
		return nil, kernel.Invalid("Tối đa 20 nhãn.")
	}
	out := []string{}
	for _, t := range typed {
		if t = kernel.Clip(t, 40); t != "" && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	return out, nil
}

// twin refuses a phone number that somebody already has. It says who looks after that customer, but not more.
func (s *Service) twin(ctx context.Context, phone, exceptID string) error {
	key := domain.PhoneKey(phone)
	if len(key) < domain.MinPhone {
		return nil
	}
	twin, err := s.ByPhone(ctx, key, exceptID)
	if twin == nil || err != nil {
		return err
	}
	p, err := s.profile(ctx, twin.ID)
	if err != nil {
		return err
	}
	names, err := s.People.Names(ctx)
	if err != nil {
		return err
	}
	sees, err := s.Sees(ctx)
	if err != nil {
		return err
	}
	refusal := &kernel.Error{Kind: kernel.KindConflict, Message: "Số này đã có trong danh sách: " + twin.Name}
	if who := names[p.OwnerID]; who != "" {
		refusal.Message += ", " + who + " đang phụ trách"
	}
	refusal.Message += "."
	if sees == nil || sees(twin.ID) {
		refusal.Twin = twin.ID
	}
	return refusal
}

// SaveCustomer writes down who a customer is. It never touches limits, terms or debt.
func (s *Service) SaveCustomer(ctx context.Context, id string, in CustomerInput) (string, error) {
	err := s.Tx(ctx, func(ctx context.Context) error {
		cfg, old, isNew := s.Config.Get(), &selling.Customer{Active: true}, id == ""
		if !isNew {
			var err error
			if old, err = s.customer(ctx, id); err != nil {
				return err
			}
		} else {
			old.GroupID = cfg.CustomerGroups[0].ID
		}
		if in.Phone != nil {
			phone, err := kernel.Text(*in.Phone, "Điện thoại", 60)
			if err != nil {
				return err
			}
			if phone != "" && !in.SamePhone && domain.PhoneKey(phone) != domain.PhoneKey(old.Phone) {
				if err := s.twin(ctx, phone, id); err != nil {
					return err
				}
			}
		}
		if in.GroupID != nil && *in.GroupID != old.GroupID && !s.viewer(ctx).Regroup {
			return kernel.Refuse(kernel.KindForbidden, "Đổi nhóm khách cần người có quyền sửa nhóm và hạn mức.")
		}
		if in.Birthday != nil {
			if err := day(*in.Birthday, "Ngày sinh không hợp lệ."); err != nil {
				return err
			}
		}
		next := sales.InputOf(*old)
		for into, typed := range map[*string]*string{&next.Name: in.Name, &next.Contact: in.Contact, &next.Phone: in.Phone, &next.Email: in.Email, &next.TaxCode: in.TaxCode, &next.Address: in.Address, &next.Note: in.Note, &next.GroupID: in.GroupID} {
			if typed != nil {
				*into = *typed
			}
		}
		if in.Active != nil && !isNew {
			next.Active = in.Active
		}
		var err error
		if id, err = s.Sales.SaveCustomer(ctx, id, next); err != nil {
			return err
		}
		if err := s.saveProfile(ctx, id, isNew, in); err != nil || in.Contacts == nil {
			return err
		}
		return s.saveContacts(ctx, id, *in.Contacts)
	})
	return id, err
}

func (s *Service) saveProfile(ctx context.Context, id string, isNew bool, in CustomerInput) error {
	p, err := s.profile(ctx, id)
	if err != nil {
		return err
	}
	before := p.OwnerID
	if isNew {
		if before, err = s.me(ctx); err != nil {
			return err
		}
	}
	if p.OwnerID, err = s.owner(ctx, in.OwnerID, before); err != nil {
		return err
	}
	if in.Birthday != nil {
		p.Birthday = *in.Birthday
	}
	if in.Source != nil {
		p.Source = listed(*in.Source, s.Config.Get().Sources, p.Source)
	}
	if in.Tags != nil {
		if p.Tags, err = tags(*in.Tags); err != nil {
			return err
		}
	}
	return s.SaveProfile(ctx, p)
}

func (s *Service) saveContacts(ctx context.Context, customerID string, list []ContactInput) error {
	if len(list) > 30 {
		return kernel.Invalid("Tối đa 30 người liên hệ.")
	}
	if err := s.ClearContacts(ctx, customerID); err != nil {
		return err
	}
	for _, c := range list {
		var f kernel.Fields
		contact := domain.Contact{Name: f.Text(c.Name, "Tên người liên hệ", 120)}
		if f.Err == nil && contact.Name == "" {
			continue
		}
		contact.Role, contact.Phone = f.Text(c.Role, "Chức vụ", 80), f.Text(c.Phone, "Điện thoại", 60)
		if f.Err != nil {
			return f.Err
		}
		if err := s.AddContact(ctx, customerID, contact); err != nil {
			return err
		}
	}
	return nil
}

// AddToProfile is for lists from Excel: only what they mention changes, and tags are added to those already there.
func (s *Service) AddToProfile(ctx context.Context, id, owner, source string, more []string) error {
	p, err := s.profile(ctx, id)
	if err != nil {
		return err
	}
	p.OwnerID, p.Source = cmp.Or(owner, p.OwnerID), cmp.Or(source, p.Source)
	all := append(slices.Clone(p.Tags), more...)
	if p.Tags, err = tags(unique(all, 20)); err != nil {
		return err
	}
	return s.SaveProfile(ctx, p)
}

func unique(list []string, most int) []string {
	out := []string{}
	for _, v := range list {
		if !slices.Contains(out, v) && len(out) < most {
			out = append(out, v)
		}
	}
	return out
}

// Merge joins two entries of the same person. Papers, money and history move to the one that stays.
func (s *Service) Merge(ctx context.Context, in MergeInput) (string, error) {
	return in.Keep, s.Tx(ctx, func(ctx context.Context) error {
		if in.Keep == in.Drop {
			return kernel.Invalid("Chọn hai khách khác nhau.")
		}
		keep, err := s.customer(ctx, in.Keep)
		if err != nil {
			return err
		}
		drop, err := s.customer(ctx, in.Drop)
		if err != nil {
			return err
		}
		if s.isWalkIn(keep) || s.isWalkIn(drop) {
			return kernel.Invalid("Không gộp được khách lẻ dùng chung.")
		}
		a, err := s.profile(ctx, keep.ID)
		if err != nil {
			return err
		}
		b, err := s.profile(ctx, drop.ID)
		if err != nil {
			return err
		}
		if err := s.MoveCustomer(ctx, drop.ID, keep.ID); err != nil {
			return err
		}
		if err := s.Prices.ReplaceCustomer(ctx, drop.ID, keep.ID); err != nil {
			return err
		}
		if drop.Contact != "" && drop.Contact != keep.Contact {
			if err := s.AddContact(ctx, keep.ID, domain.Contact{Name: drop.Contact, Phone: drop.Phone}); err != nil {
				return err
			}
		}
		one := *keep
		one.Active = keep.Active || drop.Active
		one.OpeningReceivable, one.CreditLimit = keep.OpeningReceivable+drop.OpeningReceivable, max(keep.CreditLimit, drop.CreditLimit)
		one.Note = kernel.Clip(strings.Trim(keep.Note+"\n"+drop.Note, "\n"), 1000)
		for into, other := range map[*string]string{&one.Contact: drop.Contact, &one.Phone: drop.Phone, &one.Email: drop.Email, &one.TaxCode: drop.TaxCode, &one.Address: drop.Address} {
			*into = cmp.Or(*into, other)
		}
		if err := s.Sales.MergeCustomers(ctx, sales.InputOf(one), keep.ID, drop.ID); err != nil {
			return err
		}
		a.OwnerID, a.Source, a.Birthday = cmp.Or(a.OwnerID, b.OwnerID), cmp.Or(a.Source, b.Source), cmp.Or(a.Birthday, b.Birthday)
		a.Tags = unique(append(slices.Clone(a.Tags), b.Tags...), 20)
		if err := s.SaveProfile(ctx, a); err != nil {
			return err
		}
		said := "Gộp từ " + drop.Code + " " + drop.Name
		if drop.Phone != "" && drop.Phone != keep.Phone {
			said += ", " + drop.Phone
		}
		_, err = s.WriteNote(ctx, NoteInput{CustomerID: keep.ID, Body: said})
		return err
	})
}

// Assign gives customers to somebody, or to nobody. Their open work follows, except what belongs to a third person.
func (s *Service) Assign(ctx context.Context, in AssignInput) (int, error) {
	return len(in.IDs), s.Tx(ctx, func(ctx context.Context) error {
		if len(in.IDs) == 0 || len(in.IDs) > 2000 {
			return kernel.Invalid("Chọn khách cần giao.")
		}
		owner, err := s.owner(ctx, &in.OwnerID, "")
		if err != nil {
			return err
		}
		for _, id := range in.IDs {
			if _, err := s.customer(ctx, id); err != nil {
				return err
			}
			if err := s.give(ctx, id, owner); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Service) give(ctx context.Context, customerID, owner string) error {
	p, err := s.profile(ctx, customerID)
	if err != nil {
		return err
	}
	before := p.OwnerID
	p.OwnerID = owner
	if err := s.SaveProfile(ctx, p); err != nil {
		return err
	}
	return s.HandOver(ctx, customerID, before, owner)
}

// Claim is for a salesperson who takes a customer that nobody looks after.
func (s *Service) Claim(ctx context.Context, id string) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		if _, err := s.customer(ctx, id); err != nil {
			return err
		}
		p, err := s.profile(ctx, id)
		if err != nil {
			return err
		}
		me, err := s.me(ctx)
		if err != nil {
			return err
		}
		if me == "" {
			return kernel.Refuse(kernel.KindForbidden, "Tài khoản này không làm chăm sóc khách.")
		}
		if p.OwnerID != "" && p.OwnerID != me {
			names, err := s.People.Names(ctx)
			if err != nil {
				return err
			}
			return kernel.Invalid("%s đã nhận khách này.", cmp.Or(names[p.OwnerID], "Người khác"))
		}
		p.OwnerID = me
		if err := s.SaveProfile(ctx, p); err != nil {
			return err
		}
		return s.HandOver(ctx, id, "", me)
	})
}

// ---------- opportunities ----------

func (s *Service) deal(ctx context.Context, id string) (*DealRow, error) {
	rows, err := s.Deals(ctx, DealFilter{ID: id}, s.scope(ctx))
	if err == nil && len(rows) == 0 {
		err = kernel.NotFound("")
	}
	if err != nil {
		return nil, err
	}
	return &rows[0], nil
}

func value(n *kernel.Num, before int64) (int64, error) {
	if n == nil {
		return before, nil
	}
	return n.Money("Giá trị")
}

func (s *Service) SaveDeal(ctx context.Context, id string, in DealInput) (string, error) {
	err := s.Tx(ctx, func(ctx context.Context) error {
		if id == "" {
			made, err := s.newDeal(ctx, in)
			id = made
			return err
		}
		return s.changeDeal(ctx, id, in)
	})
	return id, err
}

// fill puts what was typed in a deal, for a customer that is known by now.
func (s *Service) fill(ctx context.Context, d *domain.Deal, customerID string, in DealInput) (domain.Profile, error) {
	cfg := s.Config.Get()
	none := domain.Profile{}
	if customerID == "" {
		return none, kernel.Invalid("Chọn %s.", strings.ToLower(cfg.Labels.Customer))
	}
	c, err := s.customer(ctx, customerID)
	if err != nil {
		return none, err
	}
	if s.isWalkIn(c) {
		return none, kernel.Invalid("Khách lẻ dùng chung không lập cơ hội được.")
	}
	if d.ID != "" && d.CustomerID != c.ID {
		papers, err := s.PapersOf(ctx, d.ID)
		if err != nil {
			return none, err
		}
		if len(papers) > 0 {
			return none, kernel.Invalid("Cơ hội đã có báo giá hoặc đơn, không đổi khách được.")
		}
	}
	d.CustomerID = c.ID
	title, err := kernel.Text(in.Title, "Tên cơ hội", 160)
	if err != nil {
		return none, err
	}
	d.Title = cmp.Or(title, d.Title, "Nhu cầu của "+c.Name)
	if in.ExpectedDay != nil {
		if err := day(*in.ExpectedDay, "Ngày dự kiến chốt không hợp lệ."); err != nil {
			return none, err
		}
		d.ExpectedDay = *in.ExpectedDay
	}
	p, err := s.profile(ctx, c.ID)
	if err != nil {
		return none, err
	}
	if d.ID == "" { // follows the customer
		d.Source = p.Source
		if d.OwnerID, err = s.me(ctx); err != nil {
			return none, err
		}
		if s.viewer(ctx).All && p.OwnerID != "" {
			d.OwnerID = p.OwnerID
		}
	}
	if d.OwnerID, err = s.owner(ctx, in.OwnerID, d.OwnerID); err != nil {
		return none, err
	}
	if in.Source != nil {
		before := d.Source
		if d.ID == "" {
			before = ""
		}
		d.Source = listed(*in.Source, cfg.Sources, before)
	}
	if d.Amount, err = value(in.Amount, d.Amount); err != nil {
		return none, err
	}
	if in.Note != nil {
		d.Note, err = kernel.Text(*in.Note, "Ghi chú", 2000)
	}
	return p, err
}

func (s *Service) newDeal(ctx context.Context, in DealInput) (string, error) {
	customerID := ""
	if in.CustomerID != nil {
		customerID = *in.CustomerID
	}
	if customerID == "" && in.Customer != nil {
		c := *in.Customer
		if c.OwnerID == nil {
			c.OwnerID = in.OwnerID
		}
		if c.Source == nil {
			c.Source = in.Source
		}
		var err error
		if customerID, err = s.SaveCustomer(ctx, "", c); err != nil {
			return "", err
		}
	}
	d := &domain.Deal{Status: domain.Open, Via: in.via, Rev: 1}
	p, err := s.fill(ctx, d, customerID, in)
	if err != nil {
		return "", err
	}
	cfg := s.Config.Get()
	d.Stage = cfg.Pipeline[0].ID
	if cfg.Step(in.Stage) != nil {
		d.Stage = in.Stage
	}
	d.ID, d.StageAt = kernel.NewID(), kernel.Now()
	d.CreatedAt = d.StageAt
	if d.Number, err = s.NextNumber(ctx); err != nil {
		return "", err
	}
	if err := s.Store.SaveDeal(ctx, *d, true); err != nil {
		return "", err
	}
	if p.OwnerID == "" && d.OwnerID != "" || p.Source == "" && d.Source != "" {
		p.OwnerID, p.Source = cmp.Or(p.OwnerID, d.OwnerID), cmp.Or(p.Source, d.Source)
		if err := s.SaveProfile(ctx, p); err != nil {
			return "", err
		}
	}
	if err := s.log(ctx, d.ID, "", d.Stage, "", d.CreatedAt); err != nil {
		return "", err
	}
	if in.Next != nil {
		next := *in.Next
		next.DealID, next.CustomerID = &d.ID, &d.CustomerID
		if _, err := s.SaveTask(ctx, "", next); err != nil {
			return "", err
		}
	}
	return d.ID, s.startPlans(ctx, "new", d.CustomerID, &d.ID, d.OwnerID, d.CreatedAt)
}

func (s *Service) changeDeal(ctx context.Context, id string, in DealInput) error {
	row, err := s.deal(ctx, id)
	if err != nil {
		return err
	}
	d := &row.Deal
	if err := d.Current(in.Rev, "sửa"); err != nil {
		return err
	}
	before, customerID := d.CustomerID, d.CustomerID
	if in.CustomerID != nil {
		customerID = *in.CustomerID
	}
	if _, err := s.fill(ctx, d, customerID, in); err != nil {
		return err
	}
	d.Rev++
	if err := s.Store.SaveDeal(ctx, *d, false); err != nil || d.CustomerID == before {
		return err
	}
	return s.FollowDeal(ctx, id, d.CustomerID)
}

func (s *Service) log(ctx context.Context, dealID, from, to, note, at string) error {
	v := s.viewer(ctx)
	return s.LogMove(ctx, domain.StageMove{DealID: dealID, From: from, To: to, Note: note, UserID: v.ID, UserName: v.Name, At: at})
}

// MoveDeal takes a deal to another step, wins it, loses it or opens it again.
func (s *Service) MoveDeal(ctx context.Context, id string, in MoveInput) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		row, err := s.deal(ctx, id)
		if err != nil {
			return err
		}
		d := &row.Deal
		if err := d.Current(in.Rev, "chuyển"); err != nil {
			return err
		}
		from := d.Place()
		if in.Stage == from {
			return nil
		}
		if !domain.Closes(in.Stage) && s.Config.Get().Step(in.Stage) == nil {
			return kernel.Invalid("Bước này không còn trong quy trình.")
		}
		var f kernel.Fields
		reason := ""
		if in.Stage == string(domain.Lost) {
			reason = f.Required(in.LostReason, "lý do không thành", 60)
		}
		note := f.Text(in.Note, "Ghi chú", 500)
		if f.Err != nil {
			return f.Err
		}
		if d.Amount, err = value(in.Amount, d.Amount); err != nil {
			return err
		}
		at := kernel.Now()
		d.Move(in.Stage, reason, at)
		if err := s.Store.SaveDeal(ctx, *d, false); err != nil {
			return err
		}
		if reason != "" && note != "" {
			reason += ". "
		}
		if err := s.log(ctx, id, from, in.Stage, reason+note, at); err != nil {
			return err
		}
		if d.Status != domain.Open { // what was planned to win it is no longer needed
			if err := s.DropPlanned(ctx, id, false); err != nil {
				return err
			}
		}
		if d.Status == domain.Won {
			return s.startPlans(ctx, "won", d.CustomerID, &id, d.OwnerID, at)
		}
		return nil
	})
}

// stepTo moves a deal on after a contact. Closing it is a decision of its own and has its own form.
func (s *Service) stepTo(ctx context.Context, dealID *string, stage string) error {
	if dealID == nil || s.Config.Get().Step(stage) == nil {
		return nil
	}
	d, err := s.deal(ctx, *dealID)
	if err != nil || d.Status != domain.Open {
		return err
	}
	return s.MoveDeal(ctx, *dealID, MoveInput{Stage: stage})
}

func (s *Service) DeleteDeal(ctx context.Context, id string) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		if _, err := s.deal(ctx, id); err != nil {
			return err
		}
		papers, err := s.PapersOf(ctx, id)
		if err != nil {
			return err
		}
		if len(papers) > 0 {
			return kernel.Invalid("Cơ hội đã có báo giá hoặc đơn, hãy chuyển sang Không thành thay vì xóa.")
		}
		if err := s.DropPlanned(ctx, id, true); err != nil {
			return err
		}
		return s.Store.DeleteDeal(ctx, id)
	})
}

// ---------- follow-ups ----------

var isHour = func(v string) bool { _, err := time.Parse("15:04", v); return err == nil && len(v) == 5 }

func (s *Service) due(in TaskInput, t *domain.Task) error {
	switch {
	case in.InMinutes != nil:
		n, ok := in.InMinutes.Within(0, 525600)
		if !ok {
			return kernel.Invalid("Thời gian hẹn không hợp lệ.")
		}
		t.DueAt, t.AllDay = kernel.Stamp(time.Now().Add(time.Duration(n*float64(time.Minute)))), false
	case in.Day != nil:
		if kernel.DayOr(*in.Day) == "" {
			return kernel.Invalid("Chọn ngày hẹn.")
		}
		if in.Time == "" {
			t.DueAt, t.AllDay = s.clock().End(*in.Day), true
			return nil
		}
		if !isHour(in.Time) {
			return kernel.Invalid("Giờ hẹn không hợp lệ.")
		}
		t.DueAt, t.AllDay = s.clock().At(*in.Day, in.Time+":00"), false
	case t.DueAt == "":
		return kernel.Invalid("Chọn ngày hẹn.")
	}
	return nil
}

func (s *Service) SaveTask(ctx context.Context, id string, in TaskInput) (string, error) {
	err := s.Tx(ctx, func(ctx context.Context) error {
		t := &domain.Task{Kind: domain.Call}
		if id != "" {
			old, err := s.Task(ctx, id)
			if err != nil {
				return err
			}
			if t = &old.Task; t.DoneAt != nil {
				return kernel.Invalid("Việc này đã xong.")
			}
		}
		if in.DealID != nil {
			if t.DealID = in.DealID; *in.DealID == "" {
				t.DealID = nil
			}
		}
		if in.CustomerID != nil {
			t.CustomerID = *in.CustomerID
		}
		dealOwner := ""
		if t.DealID != nil {
			d, err := s.deal(ctx, *t.DealID)
			if err != nil {
				return err
			}
			t.CustomerID, dealOwner = d.CustomerID, d.OwnerID
		}
		c, err := s.customer(ctx, t.CustomerID)
		if err != nil {
			return err
		}
		if s.isWalkIn(c) {
			return kernel.Invalid("Khách lẻ dùng chung không hẹn được.")
		}
		if t.Kind = cmp.Or(in.Kind, t.Kind); !slices.Contains(domain.TaskKinds, t.Kind) {
			return kernel.Invalid("Loại việc không hợp lệ.")
		}
		if err := s.due(in, t); err != nil {
			return err
		}
		if in.RepeatDays != nil {
			n := kernel.Round(in.RepeatDays.Float())
			if n < 0 || n > 3650 {
				return kernel.Invalid("Số ngày lặp lại không hợp lệ.")
			}
			t.RepeatDays = int(n)
		}
		if id == "" {
			p, err := s.profile(ctx, c.ID)
			if err != nil {
				return err
			}
			me, err := s.me(ctx)
			if err != nil {
				return err
			}
			t.OwnerID = cmp.Or(dealOwner, p.OwnerID, me)
		}
		if t.OwnerID, err = s.owner(ctx, in.OwnerID, t.OwnerID); err != nil {
			return err
		}
		title := ""
		if in.Title != nil {
			if title, err = kernel.Text(*in.Title, "Nội dung", 200); err != nil {
				return err
			}
		}
		t.Title = cmp.Or(title, t.Title, domain.TaskTitles[t.Kind])
		if in.Note != nil {
			if t.Note, err = kernel.Text(*in.Note, "Ghi chú", 1000); err != nil {
				return err
			}
		}
		if id != "" {
			return s.Store.SaveTask(ctx, *t, false)
		}
		id = kernel.NewID()
		t.ID, t.CreatedAt = id, kernel.Now()
		return s.Store.SaveTask(ctx, *t, true)
	})
	return id, err
}

// FinishTask writes down what came of a follow-up and, in the same step, when to come back.
func (s *Service) FinishTask(ctx context.Context, id string, in DoneInput) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		t, err := s.Task(ctx, id)
		if err != nil {
			return err
		}
		if t.DoneAt != nil {
			return kernel.Invalid("Việc này đã xong.")
		}
		note := NoteInput{CustomerID: t.CustomerID, Kind: t.Kind.Noted(), Outcome: in.Outcome, Body: in.Body}
		if t.DealID != nil {
			note.DealID = *t.DealID
		}
		if in.Outcome == "" {
			note.Body = cmp.Or(in.Body, t.Title)
		}
		noteID, err := s.WriteNote(ctx, note)
		if err != nil {
			return err
		}
		at := kernel.Now()
		if err := s.Store.FinishTask(ctx, id, &at, &noteID); err != nil {
			return err
		}
		ctx = s.trusting(ctx) // the follow-up may have been all that tied the person to this customer
		if err := s.stepTo(ctx, t.DealID, in.Stage); err != nil {
			return err
		}
		switch {
		case in.Next != nil:
			next, dealID, repeat := *in.Next, note.DealID, kernel.N(float64(t.RepeatDays))
			if next.Kind = cmp.Or(next.Kind, t.Kind); next.Title == nil {
				next.Title = &t.Title
			}
			next.CustomerID, next.DealID, next.RepeatDays = &t.CustomerID, &dealID, &repeat
			if v := s.viewer(ctx); next.OwnerID == nil && t.OwnerID != "" && (v.All || t.OwnerID == v.ID) {
				next.OwnerID = &t.OwnerID
			}
			_, err := s.SaveTask(ctx, "", next)
			return err
		case t.RepeatDays > 0:
			again, clock := t.Task, s.clock()
			day := kernel.AddDays(clock.Today(), t.RepeatDays)
			again.ID, again.CreatedAt, again.Note = kernel.NewID(), kernel.Now(), t.Note
			if again.DueAt = clock.End(day); !t.AllDay {
				again.DueAt = clock.At(day, clock.Hour(t.DueAt))
			}
			return s.Store.SaveTask(ctx, again, true)
		}
		return nil
	})
}

// ReopenTask takes back a follow-up that was ticked off by mistake, with its note.
func (s *Service) ReopenTask(ctx context.Context, id string) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		t, err := s.Task(ctx, id)
		if err != nil || t.DoneAt == nil {
			return err
		}
		if err := s.Store.FinishTask(ctx, id, nil, nil); err != nil || t.NoteID == nil {
			return err
		}
		return s.Store.DeleteNote(ctx, *t.NoteID)
	})
}

func (s *Service) DeleteTask(ctx context.Context, id string) error {
	if _, err := s.Task(ctx, id); err != nil {
		return err
	}
	return s.Store.DeleteTask(ctx, id)
}

// ---------- care plans ----------

func (s *Service) startPlan(ctx context.Context, p config.CarePlan, customerID string, dealID *string, owner, from string) (int, error) {
	runs, err := s.PlanRuns(ctx, customerID, p.ID)
	if runs || err != nil {
		return 0, err
	}
	clock := s.clock()
	start := clock.Day(from)
	for _, step := range p.Steps {
		t := domain.Task{ID: kernel.NewID(), CustomerID: customerID, DealID: dealID, Kind: domain.Kind(step.Kind), Title: step.Title, OwnerID: owner, DueAt: clock.End(start), AllDay: true, Plan: p.ID, CreatedAt: kernel.Now()}
		if step.Days > 0 {
			t.DueAt, t.AllDay = clock.At(kernel.AddDays(start, int(step.Days)), "09:00:00"), false
		}
		if err := s.Store.SaveTask(ctx, t, true); err != nil {
			return 0, err
		}
	}
	return len(p.Steps), nil
}

func (s *Service) startPlans(ctx context.Context, when, customerID string, dealID *string, owner, from string) error {
	for _, p := range s.Config.Get().CarePlans {
		if p.When == when {
			if _, err := s.startPlan(ctx, p, customerID, dealID, owner, from); err != nil {
				return err
			}
		}
	}
	return nil
}

// Plan starts a care plan by hand.
func (s *Service) Plan(ctx context.Context, customerID string, in PlanInput) (n int, err error) {
	err = s.Tx(ctx, func(ctx context.Context) error {
		c, err := s.customer(ctx, customerID)
		if err != nil {
			return err
		}
		plans := s.Config.Get().CarePlans
		i := slices.IndexFunc(plans, func(p config.CarePlan) bool { return p.ID == in.Plan })
		if i < 0 {
			return kernel.Invalid("Chọn lịch chăm sóc.")
		}
		p, err := s.profile(ctx, c.ID)
		if err != nil {
			return err
		}
		me, err := s.me(ctx)
		if err != nil {
			return err
		}
		if n, err = s.startPlan(ctx, plans[i], c.ID, nil, cmp.Or(p.OwnerID, me), kernel.Now()); err == nil && n == 0 {
			err = kernel.Invalid("Khách đang có lịch chăm sóc này rồi.")
		}
		return err
	})
	return n, err
}

// ---------- contact history ----------

func (s *Service) WriteNote(ctx context.Context, in NoteInput) (id string, err error) {
	err = s.Tx(ctx, func(ctx context.Context) error {
		v := s.viewer(ctx)
		n := domain.Note{ID: kernel.NewID(), CustomerID: in.CustomerID, Kind: cmp.Or(in.Kind, domain.Plain), UserID: v.ID, UserName: v.Name, At: kernel.Now()}
		id = n.ID
		if in.DealID != "" {
			d, err := s.deal(ctx, in.DealID)
			if err != nil {
				return err
			}
			n.DealID, n.CustomerID = &d.ID, d.CustomerID
		}
		if _, err := s.customer(ctx, n.CustomerID); err != nil {
			return err
		}
		if !slices.Contains(domain.NoteKinds, n.Kind) {
			return kernel.Invalid("Loại ghi chú không hợp lệ.")
		}
		var f kernel.Fields
		n.Outcome, n.Body = f.Text(in.Outcome, "Kết quả", 60), f.Text(in.Body, "Nội dung", 4000)
		if f.Err == nil && n.Outcome == "" && n.Body == "" {
			return kernel.Invalid("Ghi nội dung hoặc chọn kết quả.")
		}
		if f.Err != nil {
			return f.Err
		}
		if t, err := time.Parse(time.RFC3339, in.At); err == nil && t.Before(time.Now().Add(time.Minute)) {
			n.At = kernel.Stamp(t)
		}
		if err := s.AddNote(ctx, n); err != nil {
			return err
		}
		if err := s.stepTo(ctx, n.DealID, in.Stage); err != nil || in.Next == nil {
			return err
		}
		next, dealID := *in.Next, in.DealID
		next.CustomerID, next.DealID = &n.CustomerID, &dealID
		_, err := s.SaveTask(ctx, "", next)
		return err
	})
	return id, err
}

func (s *Service) DeleteNote(ctx context.Context, id string) error {
	return s.Tx(ctx, func(ctx context.Context) error {
		n, err := notFound(s.Note(ctx, id))
		if err != nil {
			return err
		}
		if _, err := s.customer(ctx, n.CustomerID); err != nil {
			return err
		}
		if v := s.viewer(ctx); n.UserID != v.ID && !v.All {
			return kernel.Refuse(kernel.KindForbidden, "Chỉ xóa được ghi chú của mình.")
		}
		return s.Store.DeleteNote(ctx, id)
	})
}

// ---------- quotes and orders of the sales module ----------

// AnswerTakenBack opens a deal again when the quote that won it is opened again. A deal won in another way stays won.
func (s *Service) AnswerTakenBack(ctx context.Context, quoteID string) error {
	p, err := s.Paper(ctx, quoteID)
	if p == nil || err != nil {
		return err
	}
	dealID, err := s.DealOfPaper(ctx, quoteID)
	if dealID == "" || err != nil {
		return err
	}
	last, err := s.LastMove(ctx, dealID)
	if last == nil || err != nil || last.To != string(domain.Won) || last.Note != p.Number {
		return err
	}
	v := s.viewer(ctx)
	v.All = true
	ctx = As(ctx, v)
	d, err := s.deal(ctx, dealID)
	if err != nil {
		return err
	}
	stage, cfg := d.Stage, s.Config.Get() // the step it was won from
	if cfg.Step(stage) == nil {
		stage = cfg.Pipeline[0].ID
	}
	return s.MoveDeal(ctx, dealID, MoveInput{Stage: stage, Note: p.Number})
}

// PaperSaved runs in the same transaction as the sale. It ties the paper to its deal, moves the deal along when a
// quote goes out, and wins it when the customer agrees to a quote or the order is confirmed. chosen is nil when nobody said which deal.
func (s *Service) PaperSaved(ctx context.Context, paperID string, chosen *string) error {
	p, err := s.Paper(ctx, paperID)
	if p == nil || err != nil {
		return err
	}
	linked, err := s.DealOfPaper(ctx, p.ID)
	if err != nil {
		return err
	}
	dealID := linked
	if chosen != nil {
		dealID = *chosen
	} else if linked == "" && p.QuoteID != nil {
		if dealID, err = s.DealOfPaper(ctx, *p.QuoteID); err != nil {
			return err
		}
	}
	agreed := p.Kind == selling.Quote && p.Status == selling.Accepted
	if linked == "" && dealID == "" && !agreed {
		return nil
	}
	v := s.viewer(ctx)
	v.All = true // whoever may write the paper may move its deal
	ctx = As(ctx, v)
	if dealID == "" && agreed { // sold without anybody writing down a deal; it counts all the same
		c, err := s.customer(ctx, p.CustomerID)
		if err != nil || s.isWalkIn(c) {
			return err
		}
		if dealID, err = s.newDeal(ctx, DealInput{CustomerID: &p.CustomerID, Title: s.Config.Get().Labels.Quote + " " + p.Number}); err != nil {
			return err
		}
	}
	var d *DealRow
	if dealID != "" {
		rows, err := s.Deals(ctx, DealFilter{ID: dealID}, s.scope(ctx))
		if err != nil {
			return err
		}
		if len(rows) > 0 {
			d = &rows[0]
		}
	}
	if dealID != linked {
		if dealID != "" && (d == nil || d.CustomerID != p.CustomerID) {
			return kernel.Invalid("Cơ hội không thuộc khách này.")
		}
		if err := s.LinkPaper(ctx, p.ID, dealID); err != nil {
			return err
		}
	}
	if d == nil || d.Status != domain.Open && !(agreed && d.Status == domain.Lost) { // a customer may come back
		return nil
	}
	total := kernel.N(float64(p.Total))
	switch {
	case p.Kind == selling.Quote && p.Status == selling.Sent:
		cfg := s.Config.Get()
		if i := slices.IndexFunc(cfg.Pipeline, func(s config.Stage) bool { return s.Auto == "quote" }); i > cfg.StepIndex(d.Stage) { // never back
			return s.MoveDeal(ctx, d.ID, MoveInput{Stage: cfg.Pipeline[i].ID, Amount: &total, Note: p.Number})
		}
		d.Amount = p.Total
		d.Rev++
		return s.Store.SaveDeal(ctx, d.Deal, false)
	case p.Kind == selling.Order && p.Status == selling.Confirmed, agreed:
		return s.MoveDeal(ctx, d.ID, MoveInput{Stage: string(domain.Won), Amount: &total, Note: p.Number})
	}
	return nil
}
