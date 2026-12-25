package suite

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	contact "flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/platform/database"
)

// crmSeed is the part "crm" of the sample data. Customers go by their code, people by the name they sign in with, and
// quotes and orders by their note.
type crmSeed struct {
	Customers []struct {
		Code       string      `json:"code"`
		Owner      string      `json:"owner"`
		Source     string      `json:"source"`
		Tags       []string    `json:"tags"`
		DaysAgo    *int        `json:"daysAgo"`
		BirthdayIn *int        `json:"birthdayIn"`
		Contacts   [][3]string `json:"contacts"` // name, role, phone
	} `json:"customers"`
	Deals []seedOpportunity `json:"deals"`
	Notes []row             `json:"notes"` // customer, then a note
	Tasks []row             `json:"tasks"` // customer, owner, then a follow-up
}
type seedOpportunity struct {
	Customer   string   `json:"customer"`
	Title      string   `json:"title"`
	Owner      string   `json:"owner"`
	Source     string   `json:"source"`
	Note       string   `json:"note"`
	Via        string   `json:"via"`
	Time       string   `json:"time"`
	Amount     int64    `json:"amount"`
	DaysAgo    int      `json:"daysAgo"`
	MinutesAgo int      `json:"minutesAgo"`
	CloseIn    *int     `json:"closeIn"`
	Path       []row    `json:"path"`  // days ago, step, reason
	Notes      []row    `json:"notes"` // days ago, hour, kind, outcome, text, who
	Tasks      []row    `json:"tasks"` // in days, hour or minutes from now, kind, title, repeat
	Docs       []string `json:"docs"`
}

// row is a short list of words and numbers. What is left out at the end is empty.
type row []json.RawMessage

func (r row) text(i int) (out string) {
	if i < len(r) {
		json.Unmarshal(r[i], &out)
	}
	return out
}
func (r row) number(i int) (out int) {
	if i < len(r) {
		json.Unmarshal(r[i], &out)
	}
	return out
}

// sample fills in the CRM once the shop has its customers and its people.
type sample struct {
	*CRM
	clock  kernel.Clock
	people map[string]config.Carer
}

func (s sample) who(username string) config.Carer {
	if p, ok := s.people[username]; ok {
		return p
	}
	return config.Carer{Name: "Hệ thống"}
}

func (s sample) ago(days int, hour string) string {
	return min(s.clock.At(kernel.AddDays(s.clock.Today(), -days), hour+":00"), kernel.Stamp(time.Now().Add(-time.Minute)))
}

func (s sample) customer(ctx context.Context, code string) (string, error) {
	id, err := database.One[string](ctx, s.suite.DB, "SELECT id FROM customers WHERE code=?", code)
	if err == nil && id == nil {
		err = fmt.Errorf("sample data: no customer %s", code)
	}
	if err != nil {
		return "", err
	}
	return *id, nil
}

func (s sample) note(ctx context.Context, r row, customerID string, dealID *string, owner string) error {
	who := s.who(cmp.Or(r.text(5), owner))
	return s.AddNote(ctx, contact.Note{ID: kernel.NewID(), CustomerID: customerID, DealID: dealID, Kind: contact.Kind(r.text(2)), Outcome: r.text(3), Body: r.text(4), UserID: who.ID, UserName: who.Name, At: s.ago(r.number(0), r.text(1))})
}

func (s sample) task(ctx context.Context, r row, customerID string, dealID *string, owner string) error {
	days, hour := r.number(0), r.text(1)
	day := kernel.AddDays(s.clock.Today(), days)
	t := contact.Task{ID: kernel.NewID(), CustomerID: customerID, DealID: dealID, Kind: contact.Kind(r.text(2)), Title: r.text(3), OwnerID: s.who(owner).ID, RepeatDays: r.number(4), CreatedAt: s.ago(max(0, 3-days), "09:30")}
	switch {
	case hour == "":
		t.DueAt, t.AllDay = s.clock.End(day), true
	case strings.ContainsRune("+-", rune(hour[0])):
		minutes, err := strconv.Atoi(hour)
		if err != nil {
			return err
		}
		t.DueAt = kernel.Stamp(time.Now().Add(time.Duration(minutes) * time.Minute))
	default:
		t.DueAt = s.clock.At(day, hour+":00")
	}
	return s.Store.SaveTask(ctx, t, true)
}

func (s sample) deal(ctx context.Context, x seedOpportunity) error {
	who := s.who(x.Owner)
	customerID, err := s.customer(ctx, x.Customer)
	if err != nil {
		return err
	}
	at := s.ago(x.DaysAgo, cmp.Or(x.Time, "08:40"))
	if x.MinutesAgo > 0 {
		at = kernel.Stamp(time.Now().Add(-time.Duration(x.MinutesAgo) * time.Minute))
	}
	d := contact.Deal{ID: kernel.NewID(), Title: x.Title, CustomerID: customerID, Stage: s.suite.Config.Get().Pipeline[0].ID, Status: contact.Open, OwnerID: who.ID, Amount: x.Amount, Source: x.Source, Note: x.Note, Via: x.Via, StageAt: at, CreatedAt: at, Rev: 1}
	if d.Number, err = s.NextNumber(ctx); err != nil {
		return err
	}
	if x.CloseIn != nil {
		d.ExpectedDay = kernel.AddDays(s.clock.Today(), *x.CloseIn)
	}
	moves := []contact.StageMove{{DealID: d.ID, To: d.Stage, UserID: who.ID, UserName: who.Name, At: at}}
	for _, step := range x.Path {
		when, from, to := s.ago(step.number(0), "15:20"), d.Place(), step.text(1)
		moves = append(moves, contact.StageMove{DealID: d.ID, From: from, To: to, Note: step.text(2), UserID: who.ID, UserName: who.Name, At: when})
		d.Move(to, "", when)
		if d.Status == contact.Lost {
			d.LostReason = step.text(2)
		}
	}
	d.Rev = 1
	if err := s.Store.SaveDeal(ctx, d, true); err != nil {
		return err
	}
	for _, m := range moves {
		if err := s.LogMove(ctx, m); err != nil {
			return err
		}
	}
	for _, n := range x.Notes {
		if err := s.note(ctx, n, customerID, &d.ID, x.Owner); err != nil {
			return err
		}
	}
	for _, t := range x.Tasks {
		if err := s.task(ctx, t, customerID, &d.ID, x.Owner); err != nil {
			return err
		}
	}
	for _, about := range x.Docs { // a quote, and the order that came of it
		ids, err := database.All[string](ctx, s.suite.DB, "SELECT id FROM sales_docs WHERE note=?1 OR quote_id=(SELECT id FROM sales_docs WHERE note=?1 LIMIT 1)", about)
		if err != nil {
			return err
		}
		for _, id := range ids {
			if err := s.LinkPaper(ctx, id, d.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

func (data *crmSeed) load(ctx context.Context, c *CRM) error {
	s := sample{CRM: c, clock: c.suite.Config.Get().Clock(), people: map[string]config.Carer{}}
	users, err := database.All[struct {
		config.Carer
		Username string `json:"username"`
	}](ctx, c.suite.DB, "SELECT id, name, role, username FROM users")
	if err != nil {
		return err
	}
	for _, u := range users {
		s.people[u.Username] = u.Carer
	}
	for _, x := range data.Customers {
		id, err := s.customer(ctx, x.Code)
		if err != nil {
			return err
		}
		if x.DaysAgo != nil {
			if _, err := c.suite.DB.Exec(ctx, "UPDATE customers SET created_at=? WHERE id=?", s.ago(*x.DaysAgo, "09:30"), id); err != nil {
				return err
			}
		}
		p := contact.Profile{CustomerID: id, OwnerID: s.who(x.Owner).ID, Source: x.Source, Tags: x.Tags}
		if p.Tags == nil {
			p.Tags = []string{}
		}
		if x.BirthdayIn != nil {
			p.Birthday = strings.Replace("1988"+kernel.AddDays(s.clock.Today(), *x.BirthdayIn)[4:], "02-29", "02-28", 1)
		}
		if err := s.SaveProfile(ctx, p); err != nil {
			return err
		}
		for _, person := range x.Contacts {
			if err := s.AddContact(ctx, id, contact.Contact{Name: person[0], Role: person[1], Phone: person[2]}); err != nil {
				return err
			}
		}
	}
	slices.SortStableFunc(data.Deals, func(a, b seedOpportunity) int { return b.DaysAgo - a.DaysAgo })
	for _, d := range data.Deals {
		if err := s.deal(ctx, d); err != nil {
			return err
		}
	}
	for _, n := range data.Notes {
		id, err := s.customer(ctx, n.text(0))
		if err == nil {
			err = s.note(ctx, n[1:], id, nil, "chu")
		}
		if err != nil {
			return err
		}
	}
	for _, t := range data.Tasks {
		id, err := s.customer(ctx, t.text(0))
		if err == nil {
			err = s.task(ctx, t[2:], id, nil, t.text(1))
		}
		if err != nil {
			return err
		}
	}
	return nil
}
