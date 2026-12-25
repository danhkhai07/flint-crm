package app

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

// Page is a part of a long list.
type Page struct {
	Offset, Limit int
	All           bool
}

func cut[T any](rows []T, p Page, normal int) []T {
	if p.All {
		return rows
	}
	if p.Limit == 0 {
		p.Limit = normal
	}
	from := min(max(0, p.Offset), len(rows))
	return rows[from:min(from+max(0, min(2000, p.Limit)), len(rows))]
}
func first[T any](rows []T, n int) []T { return rows[:min(n, len(rows))] }

func only[T any](rows []T, keep func(T) bool) []T {
	out := []T{}
	for _, r := range rows {
		if keep(r) {
			out = append(out, r)
		}
	}
	return out
}
func sum[T any](rows []T, of func(T) int64) (n int64) {
	for _, r := range rows {
		n += of(r)
	}
	return n
}
func amount(d DealRow) int64 { return d.Amount }

// weighted counts each deal for as much as its chance is worth.
func weighted(rows []DealRow) int64 {
	n := 0.0
	for _, d := range rows {
		n += float64(d.Amount) * d.Chance / 100
	}
	return kernel.Round(n)
}

// finds looks for typed text, and for a phone number however it is written.
func finds(query, phone string, texts ...string) bool {
	key := domain.PhoneKey(query)
	return kernel.Matches(query, strings.Join(texts, " ")) || len(key) > 3 && strings.Contains(domain.PhoneKey(phone), key)
}

// wantsOwner reads a filter: "none" is nobody.
func wantsOwner(filter string) *string {
	switch filter {
	case "":
		return nil
	case "none":
		filter = ""
	}
	return &filter
}

func next(t domain.Task, ok bool, now string) *NextTask {
	if !ok {
		return nil
	}
	return &NextTask{ID: t.ID, Title: t.Title, Kind: t.Kind, DueAt: t.DueAt, AllDay: t.AllDay, Late: t.DueAt < now}
}

// ---------- customers ----------

// customers makes one row for each customer, with everything a list needs.
func (s *Service) customers(ctx context.Context, ids []string) ([]CustomerRow, error) {
	cfg, clock, now := s.Config.Get(), s.clock(), kernel.Now()
	list, err := s.CustomersIn(ctx, ids, s.scope(ctx))
	if err != nil {
		return nil, err
	}
	names, err := s.People.Names(ctx)
	if err != nil {
		return nil, err
	}
	accounts, err := s.Sales.Accounts(ctx)
	if err != nil {
		return nil, err
	}
	profiles, err := s.Profiles(ctx, ids)
	if err != nil {
		return nil, err
	}
	touched, err := s.Touched(ctx, "customer_id", "last")
	if err != nil {
		return nil, err
	}
	purchases := s.Purchases
	if !cfg.SalesPages {
		purchases = s.Wins
	}
	bought, err := purchases(ctx)
	if err != nil {
		return nil, err
	}
	open, err := s.OpenAmounts(ctx)
	if err != nil {
		return nil, err
	}
	tasks, err := s.NextTasks(ctx, "customer_id")
	out := make([]CustomerRow, 0, len(list))
	for _, c := range list {
		if s.isWalkIn(&c) {
			continue
		}
		p, last, money, deals := profiles[c.ID], bought[c.ID], accounts[c.ID], open[c.ID]
		t, planned := tasks[c.ID]
		if !cfg.SalesPages {
			money = selling.Account{Billed: last.Amount}
		}
		r := CustomerRow{ID: c.ID, Code: c.Code, Name: c.Name, Phone: c.Phone, Contact: c.Contact, Address: c.Address, Email: c.Email, GroupID: c.GroupID, Active: c.Active, CreatedAt: c.CreatedAt,
			OwnerID: p.OwnerID, Owner: names[p.OwnerID], Source: p.Source, Tags: p.Tags, Birthday: p.Birthday,
			Segment: domain.SegmentOf(last.Last, clock.Since(last.Last), cfg.SleepDays), LastOrder: last.Last, OrderCount: last.N, Bought: money.Billed, Receivable: money.Receivable, Overdue: money.Overdue,
			LastContact: touched[c.ID], OpenAmount: deals.Amount, OpenDeals: deals.N, Next: next(t, planned, now)}
		if g := cfg.Group(c.GroupID); g != nil {
			r.Group = g.Label
		}
		if r.Tags == nil {
			r.Tags = []string{}
		}
		out = append(out, r)
	}
	return out, err
}

type CustomerFilter struct {
	Query, Owner, Source, Group, Tag, Segment string
	Care                                      string // "none": no next step; a number: no contact for so many days
	Page
}

func (s *Service) Customers(ctx context.Context, f CustomerFilter) (*CustomerList, error) {
	rows, err := s.customers(ctx, nil)
	if err != nil {
		return nil, err
	}
	clock, query, owner := s.clock(), strings.TrimSpace(f.Query), wantsOwner(f.Owner)
	var days kernel.Num
	if f.Care != "" && f.Care != "none" {
		if days.UnmarshalJSON([]byte(`"`+f.Care+`"`)) != nil {
			days = kernel.Num{}
		}
	}
	rows = only(rows, func(c CustomerRow) bool {
		switch {
		case query != "" && !finds(query, c.Phone, c.Name, c.Code, c.Contact, c.Phone, c.Address, c.Email),
			owner != nil && c.OwnerID != *owner, f.Source != "" && c.Source != f.Source, f.Group != "" && c.GroupID != f.Group,
			f.Tag != "" && !slices.Contains(c.Tags, f.Tag), f.Care == "none" && c.Next != nil:
			return false
		}
		return !days.Filled() || c.LastContact == "" || float64(clock.Since(c.LastContact)) >= days.Float()
	})
	if query != "" { // names that begin with it come first
		near := func(c CustomerRow) int {
			if strings.Contains(" "+kernel.Fold(c.Name), " "+kernel.Fold(query)) {
				return 0
			}
			return 1
		}
		slices.SortStableFunc(rows, func(a, b CustomerRow) int { return near(a) - near(b) })
	}
	out := &CustomerList{Segments: map[string]int{"all": len(rows)}}
	for _, segment := range domain.Segments {
		out.Segments[string(segment)] = 0
	}
	for _, c := range rows {
		out.Segments[string(c.Segment)]++
	}
	if f.Segment != "" {
		rows = only(rows, func(c CustomerRow) bool { return string(c.Segment) == f.Segment })
	}
	out.Count, out.Rows = len(rows), cut(rows, f.Page, 100)
	out.OpenAmount, out.Bought = sum(rows, func(c CustomerRow) int64 { return c.OpenAmount }), sum(rows, func(c CustomerRow) int64 { return c.Bought })
	return out, nil
}

func (s *Service) CustomerDetail(ctx context.Context, id string) (*CustomerDetail, error) {
	c, err := s.customer(ctx, id)
	if err != nil {
		return nil, err
	}
	rows, err := s.customers(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	out := &CustomerDetail{CustomerRow: CustomerRow{ID: id, Name: c.Name, Tags: []string{}}, TaxCode: c.TaxCode, Note: c.Note}
	if len(rows) > 0 {
		out.CustomerRow = rows[0]
	}
	if out.Contacts, err = s.Contacts(ctx, id); err != nil {
		return nil, err
	}
	if out.Deals, err = s.deals(ctx, DealFilter{Customer: id}); err != nil {
		return nil, err
	}
	if out.Tasks, err = s.tasks(ctx, TaskFilter{Customer: id, Open: true}); err != nil {
		return nil, err
	}
	out.Timeline, err = s.timeline(ctx, id, "")
	return out, err
}

// Place names where a deal stands.
func (s *Service) Place(id string) string {
	switch id {
	case "":
		return ""
	case string(domain.Won):
		return "Thành công"
	case string(domain.Lost):
		return "Không thành"
	}
	if step := s.Config.Get().Step(id); step != nil {
		return step.Label
	}
	return id
}

// timeline is everything that happened with a customer, or with one deal, newest first.
func (s *Service) timeline(ctx context.Context, customerID, dealID string) ([]Moment, error) {
	h, err := s.Timeline(ctx, customerID, dealID)
	if err != nil {
		return nil, err
	}
	if !s.Config.Get().SalesPages { // nothing that leads to a page this shop does not have
		h.Money = nil
		for i := len(h.Papers) - 1; i >= 0; i-- {
			if h.Papers[i].Kind != selling.Quote {
				h.Papers = slices.Delete(h.Papers, i, i+1)
			}
		}
	}
	out := []Moment{}
	for _, n := range h.Notes {
		m := Moment{Key: n.ID, Type: "note", ID: n.ID, Kind: string(n.Kind), At: n.At, Outcome: n.Outcome, Body: n.Body, User: n.UserName, UserID: n.UserID}
		if n.Deal != nil {
			m.Deal = *n.Deal
		}
		out = append(out, m)
	}
	for _, l := range h.Moves {
		m := Moment{Key: "s" + kernel.FormatNumber(float64(l.ID)), Type: "stage", At: l.At, Title: "Tạo cơ hội", From: s.Place(l.From), To: l.To, Body: l.Note, User: l.UserName, Deal: l.Deal}
		if l.From != "" {
			m.Title = s.Place(l.To)
		}
		out = append(out, m)
	}
	for _, p := range h.Papers {
		out = append(out, Moment{Key: p.ID, Type: string(p.Kind), ID: p.ID, At: p.OccurredAt, Number: p.Number, Amount: p.Total, Status: string(p.Status), User: p.Salesperson})
	}
	for _, r := range h.Money {
		out = append(out, Moment{Key: r.ID, Type: "receipt", ID: r.ID, Kind: r.Kind, At: r.OccurredAt, Number: r.Number, Amount: r.Amount, Body: r.Method})
	}
	slices.SortStableFunc(out, func(a, b Moment) int { return cmp.Or(cmp.Compare(b.At, a.At), cmp.Compare(b.Key, a.Key)) })
	return out, nil
}

// Duplicates finds customers with the same phone or email.
func (s *Service) Duplicates(ctx context.Context) ([]Duplicates, error) {
	rows, err := s.customers(ctx, nil)
	if err != nil {
		return nil, err
	}
	groups, at := []Duplicates{}, map[string]int{}
	add := func(by, key string, c CustomerRow) {
		i, ok := at[by+key]
		if !ok {
			i = len(groups)
			at[by+key], groups = i, append(groups, Duplicates{By: by})
		}
		groups[i].Rows = append(groups[i].Rows, c)
	}
	for _, c := range rows {
		if key := domain.PhoneKey(c.Phone); len(key) >= domain.MinPhone {
			add("phone", key, c)
		}
		if c.Email != "" {
			add("email", strings.ToLower(c.Email), c)
		}
	}
	seen := map[string]bool{}
	return only(groups, func(g Duplicates) bool {
		ids := make([]string, len(g.Rows))
		for i, c := range g.Rows {
			ids[i] = c.ID
		}
		slices.Sort(ids)
		key := strings.Join(ids, ",")
		if len(ids) < 2 || seen[key] {
			return false
		}
		seen[key] = true
		return true
	}), nil
}

// ---------- opportunities ----------

// deals fills in the figures of the rows: how long they stand still, what comes next, what needs a look.
func (s *Service) deals(ctx context.Context, f DealFilter) ([]DealRow, error) {
	cfg, clock, now := s.Config.Get(), s.clock(), kernel.Now()
	today := clock.Today()
	rows, err := s.Deals(ctx, f, s.scope(ctx))
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	names, err := s.People.Names(ctx)
	if err != nil {
		return nil, err
	}
	tasks, err := s.NextTasks(ctx, "deal_id")
	if err != nil {
		return nil, err
	}
	touched, err := s.Touched(ctx, "deal_id", "last")
	if err != nil {
		return nil, err
	}
	quoted, err := s.WithPapers(ctx)
	for i := range rows {
		d := &rows[i]
		t, planned := tasks[d.ID]
		contact, wasTouched := touched[d.ID]
		d.Owner, d.Days, d.LastContact, d.Next = names[d.OwnerID], clock.Since(d.StageAt), contact, next(t, planned, now)
		if d.Status == domain.Won {
			d.Chance = 100
		}
		if d.Status != domain.Open {
			continue
		}
		if step := cfg.Step(d.Stage); step != nil {
			d.Chance, d.Stuck = step.Chance, step.Days > 0 && float64(d.Days) > step.Days
		}
		d.Fresh, d.Late, d.Idle, d.OverdueClose = !wasTouched && !quoted[d.ID], planned && t.DueAt < now, !planned, d.ExpectedDay != "" && d.ExpectedDay < today
	}
	return rows, err
}

type DealListFilter struct {
	State                string // a status or all; open when empty
	Query, Owner, Source string
	Stage, From, To      string
	Need                 string // fresh, late, idle, stuck or overdue_close
	Page
}

func (s *Service) DealList(ctx context.Context, f DealListFilter) (*DealList, error) {
	state := domain.Status(cmp.Or(f.State, string(domain.Open)))
	where := DealFilter{Owner: wantsOwner(f.Owner), Source: f.Source, Stage: f.Stage}
	if state != "all" {
		where.Status = state
	}
	if state == domain.Open || state == "all" {
		where.CreatedFrom, where.CreatedTo = f.From, f.To
	} else {
		where.ClosedFrom, where.ClosedTo = f.From, f.To
	}
	rows, err := s.deals(ctx, where)
	if err != nil {
		return nil, err
	}
	query := strings.TrimSpace(f.Query)
	rows = only(rows, func(d DealRow) bool {
		needs := map[string]bool{"": true, "fresh": d.Fresh, "late": d.Late, "idle": d.Idle, "stuck": d.Stuck, "overdue_close": d.OverdueClose}
		return needs[f.Need] && (query == "" || finds(query, d.CustomerPhone, d.Number, d.Title, d.CustomerName, d.CustomerCode, d.Note))
	})
	if state != domain.Open {
		when := func(d DealRow) string {
			if d.ClosedAt != nil {
				return *d.ClosedAt
			}
			return d.CreatedAt
		}
		slices.SortStableFunc(rows, func(a, b DealRow) int { return cmp.Compare(when(b), when(a)) })
	}
	return &DealList{Columns: s.columns(rows), Count: len(rows), Amount: sum(rows, amount), Weighted: weighted(rows), Rows: cut(rows, f.Page, 1000)}, nil
}

// columns adds up the open deals of each step.
func (s *Service) columns(rows []DealRow) []StageSum {
	out := []StageSum{}
	for _, step := range s.Config.Get().Pipeline {
		own := only(rows, func(d DealRow) bool { return d.Status == domain.Open && d.Stage == step.ID })
		out = append(out, StageSum{step.ID, step.Label, len(own), sum(own, amount)})
	}
	return out
}

func (s *Service) DealView(ctx context.Context, id string) (*DealView, error) {
	rows, err := s.deals(ctx, DealFilter{ID: id})
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, kernel.NotFound("")
	}
	out := &DealView{DealRow: rows[0]}
	if out.Docs, err = s.PapersOf(ctx, id); err != nil {
		return nil, err
	}
	if !s.Config.Get().SalesPages {
		out.Docs = only(out.Docs, func(p DealPaper) bool { return p.Kind == selling.Quote })
	}
	if out.Tasks, err = s.tasks(ctx, TaskFilter{Deal: id, Open: true}); err != nil {
		return nil, err
	}
	if out.Timeline, err = s.timeline(ctx, out.CustomerID, id); err != nil {
		return nil, err
	}
	customers, err := s.customers(ctx, []string{out.CustomerID})
	if out.Customer = (CustomerRow{ID: out.CustomerID, Name: out.CustomerName, Phone: out.CustomerPhone, Tags: []string{}}); len(customers) > 0 {
		out.Customer = customers[0]
	}
	return out, err
}

// OpenDeals are the ones a new quote can be for.
func (s *Service) OpenDeals(ctx context.Context, customerID string) ([]OpenDeal, error) {
	if _, err := s.customer(ctx, customerID); err != nil {
		return nil, err
	}
	rows, err := s.Deals(ctx, DealFilter{Customer: customerID, Status: domain.Open}, s.scope(ctx))
	out := []OpenDeal{}
	for _, d := range rows {
		out = append(out, OpenDeal{d.ID, d.Title, d.Amount, d.Stage})
	}
	return out, err
}

// DealOf is the deal a quote or an order is for.
func (s *Service) DealOf(ctx context.Context, paperID string) (id, title string, err error) {
	if id, err = s.DealOfPaper(ctx, paperID); id == "" || err != nil {
		return "", "", err
	}
	rows, err := s.Deals(ctx, DealFilter{ID: id}, Scope{Everyone: true})
	if len(rows) == 0 {
		return "", "", err
	}
	return id, rows[0].Title, err
}

// ---------- follow-ups ----------

func (s *Service) tasks(ctx context.Context, f TaskFilter) ([]TaskRow, error) {
	rows, err := s.Tasks(ctx, f, s.scope(ctx))
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	names, err := s.People.Names(ctx)
	clock, now := s.clock(), kernel.Now()
	for i := range rows {
		t := &rows[i]
		t.Owner, t.Day, t.Late = names[t.OwnerID], clock.Day(t.DueAt), t.DoneAt == nil && t.DueAt < now
	}
	return rows, err
}

// Task is one follow-up.
func (s *Service) Task(ctx context.Context, id string) (*TaskRow, error) {
	rows, err := s.tasks(ctx, TaskFilter{ID: id})
	if err == nil && len(rows) == 0 {
		err = kernel.NotFound("")
	}
	if err != nil {
		return nil, err
	}
	return &rows[0], nil
}

type TaskListFilter struct {
	State    string // late, today, later or done; everything open when empty
	From, To string // the calendar: everything on these days, done or not
	Query    string
	Owner    string
	Kind     domain.Kind
	Page
}

func (s *Service) TaskList(ctx context.Context, f TaskListFilter) (*TaskList, error) {
	clock, query := s.clock(), strings.TrimSpace(f.Query)
	where, out := TaskFilter{Owner: wantsOwner(f.Owner), Kind: f.Kind}, &TaskList{Today: clock.Today()}
	find := func(where TaskFilter) ([]TaskRow, error) {
		rows, err := s.tasks(ctx, where)
		if query == "" {
			return rows, err
		}
		return only(rows, func(t TaskRow) bool {
			deal := ""
			if t.DealTitle != nil {
				deal = *t.DealTitle
			}
			return finds(query, t.CustomerPhone, t.Title, t.CustomerName, deal, t.Note)
		}), err
	}
	if kernel.DayOr(f.From) != "" && kernel.DayOr(f.To) != "" {
		where.DueFrom, where.DueTo = clock.Start(f.From), clock.Start(f.To)
		rows, err := find(where)
		out.Rows, out.Count = rows, len(rows)
		return out, err
	}
	closed := where
	where.Open, closed.Done = true, true
	open, err := find(where)
	if err != nil {
		return nil, err
	}
	done, err := s.CountTasks(ctx, closed, s.scope(ctx))
	if err != nil {
		return nil, err
	}
	states := map[string]func(TaskRow) bool{
		"late":  func(t TaskRow) bool { return t.Late },
		"today": func(t TaskRow) bool { return t.Day == out.Today && !t.Late },
		"later": func(t TaskRow) bool { return t.Day > out.Today },
	}
	out.Counts = &TaskCounts{Late: len(only(open, states["late"])), Today: len(only(open, states["today"])), Later: len(only(open, states["later"])), Open: len(open), Done: done}
	rows := open
	if f.State == "done" {
		if rows, err = find(closed); err != nil {
			return nil, err
		}
	} else if keep := states[f.State]; keep != nil {
		rows = only(open, keep)
	}
	out.Count, out.Rows = len(rows), cut(rows, f.Page, 200)
	return out, nil
}

// ---------- the day of a salesperson ----------

func (s *Service) Today(ctx context.Context, owner string) (*Today, error) {
	clock, viewer := s.clock(), s.viewer(ctx)
	if !viewer.All {
		owner = viewer.ID
	}
	var whose *string
	if owner != "" {
		whose = &owner
	}
	day := clock.Today()
	tomorrow := clock.Start(kernel.AddDays(day, 1))
	out := &Today{Today: day, Birthdays: []Birthday{}}
	used, err := s.AnyWork(ctx)
	if err != nil {
		return nil, err
	}
	out.Unused = !used
	if out.Tasks, err = s.tasks(ctx, TaskFilter{Owner: whose, Open: true, DueTo: tomorrow}); err != nil {
		return nil, err
	}
	soon, err := s.tasks(ctx, TaskFilter{Owner: whose, Open: true, DueFrom: tomorrow, DueTo: clock.Start(kernel.AddDays(day, 3))})
	if err != nil {
		return nil, err
	}
	if out.Done, err = s.CountTasks(ctx, TaskFilter{Owner: whose, Done: true, DoneFrom: clock.Start(day)}, s.scope(ctx)); err != nil {
		return nil, err
	}
	open, err := s.deals(ctx, DealFilter{Status: domain.Open, Owner: whose, OrNobody: true})
	if err != nil {
		return nil, err
	}
	month := day[:7] + "-01"
	won, err := s.deals(ctx, DealFilter{Status: domain.Won, Owner: whose, ClosedFrom: clock.Start(month)})
	if err != nil {
		return nil, err
	}
	before, err := s.deals(ctx, DealFilter{Status: domain.Won, Owner: whose, ClosedFrom: clock.Start(kernel.AddDays(month, -1)[:7] + "-01"), ClosedTo: clock.Start(month)})
	if err != nil {
		return nil, err
	}
	customers, err := s.customers(ctx, nil)
	if err != nil {
		return nil, err
	}

	fresh := only(open, func(d DealRow) bool { return d.Fresh })
	slices.SortStableFunc(fresh, func(a, b DealRow) int { return cmp.Compare(a.CreatedAt, b.CreatedAt) })
	idle := only(open, func(d DealRow) bool { return d.Idle && !d.Fresh })
	stuck := only(open, func(d DealRow) bool { return d.Stuck })
	slices.SortStableFunc(stuck, func(a, b DealRow) int { return b.Days - a.Days })
	soonest := kernel.AddDays(day, 7)
	closing := only(open, func(d DealRow) bool { return d.ExpectedDay != "" && d.ExpectedDay <= soonest })
	slices.SortStableFunc(closing, func(a, b DealRow) int { return cmp.Compare(a.ExpectedDay, b.ExpectedDay) })
	out.Soon, out.Closing = first(soon, 6), first(closing, 6)
	out.Fresh, out.FreshCount, out.Idle, out.IdleCount, out.Stuck, out.StuckCount = first(fresh, 8), len(fresh), first(idle, 8), len(idle), first(stuck, 8), len(stuck)
	out.Pipeline, out.OpenCount, out.OpenAmount, out.Weighted = s.columns(open), len(open), sum(open, amount), weighted(open)
	out.WonCount, out.WonAmount, out.WonBefore = len(won), sum(won, amount), sum(before, amount)
	for _, c := range customers {
		if owner != "" && c.OwnerID != "" && c.OwnerID != owner {
			continue
		}
		if c.Segment == domain.Sleeping {
			out.SleepingCount++
		}
		if c.Segment == domain.Lead && c.OwnerID == "" {
			out.Unowned++
		}
		if c.Birthday == "" {
			continue
		}
		for n := range 8 {
			if kernel.AddDays(day, n)[5:] == c.Birthday[5:] {
				out.Birthdays = append(out.Birthdays, Birthday{c.ID, c.Name, c.Phone, n})
				break
			}
		}
	}
	slices.SortStableFunc(out.Birthdays, func(a, b Birthday) int { return a.InDays - b.InDays })
	out.Birthdays = first(out.Birthdays, 6)
	return out, nil
}

// ringFor is how long a reminder that nobody saw may still pop up.
const ringFor = 10 * time.Minute

func (s *Service) Badge(ctx context.Context) (*Badge, error) {
	clock, me, now := s.clock(), s.viewer(ctx).ID, time.Now()
	rows, err := s.tasks(ctx, TaskFilter{Owner: &me, Open: true, DueTo: clock.Start(kernel.AddDays(clock.Today(), 1))})
	out := &Badge{Today: len(rows), Ring: []Ring{}}
	for _, t := range rows {
		if t.Late {
			out.Late++
		}
		if !t.AllDay && t.DueAt <= kernel.Stamp(now) && t.DueAt > kernel.Stamp(now.Add(-ringFor)) {
			out.Ring = append(out.Ring, Ring{t.ID, t.Title, t.CustomerName, t.CustomerPhone})
		}
	}
	return out, err
}

// TakeDue returns the follow-ups that have just come due, each only once, to pass them on to other programs.
func (s *Service) TakeDue(ctx context.Context) (rows []TaskRow, err error) {
	err = s.Tx(As(ctx, robot), func(ctx context.Context) error {
		now := time.Now()
		if rows, err = s.tasks(ctx, TaskFilter{Open: true, Untold: true, DueFrom: kernel.Stamp(now.AddDate(0, 0, -1)), DueTo: kernel.Stamp(now.Add(time.Millisecond))}); err != nil || len(rows) == 0 {
			return err
		}
		ids := make([]string, len(rows))
		for i, t := range rows {
			ids[i] = t.ID
		}
		return s.MarkTold(ctx, ids, kernel.Stamp(now))
	})
	return rows, err
}

// ---------- files for Excel ----------

func (s *Service) DealsCSV(ctx context.Context, f DealListFilter) (string, error) {
	f.Page = Page{All: true}
	list, err := s.DealList(ctx, f)
	if err != nil {
		return "", err
	}
	clock := s.clock()
	lines := []string{kernel.CSVRow("Mã", "Cơ hội", "Khách", "SĐT", "Bước", "Giá trị", "Khả năng %", "Phụ trách", "Nguồn", "Ngày tạo", "Dự kiến chốt", "Ngày đóng", "Lý do không thành")}
	for _, d := range list.Rows {
		closed, step := "", ""
		if d.ClosedAt != nil {
			closed = clock.Day(*d.ClosedAt)
		}
		if place := d.Place(); domain.Closes(place) || s.Config.Get().Step(place) != nil {
			step = s.Place(place)
		}
		lines = append(lines, kernel.CSVRow(d.Number, d.Title, d.CustomerName, d.CustomerPhone, step, d.Amount, d.Chance, d.Owner, d.Source, clock.Day(d.CreatedAt), d.ExpectedDay, closed, d.LostReason))
	}
	return "\uFEFF" + strings.Join(lines, "\n"), nil
}

var segmentNames = map[domain.Segment]string{domain.Lead: "Tiềm năng", domain.Buying: "Đang mua", domain.Sleeping: "Lâu chưa mua"}

func (s *Service) CustomersCSV(ctx context.Context, f CustomerFilter) (string, error) {
	f.Page = Page{All: true}
	list, err := s.Customers(ctx, f)
	if err != nil {
		return "", err
	}
	clock := s.clock()
	lines := []string{kernel.CSVRow("Mã", "Khách", "SĐT", "Email", "Địa chỉ", "Tình trạng", "Phụ trách", "Nguồn", "Nhãn", "Liên hệ gần nhất", "Mua gần nhất", "Đã mua", "Cơ hội đang mở")}
	for _, c := range list.Rows {
		lines = append(lines, kernel.CSVRow(c.Code, c.Name, c.Phone, c.Email, c.Address, segmentNames[c.Segment], c.Owner, c.Source, strings.Join(c.Tags, ", "), clock.Day(c.LastContact), clock.Day(c.LastOrder), c.Bought, c.OpenAmount))
	}
	return "\uFEFF" + strings.Join(lines, "\n"), nil
}
