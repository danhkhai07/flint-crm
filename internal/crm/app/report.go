package app

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
)

func between(from, to string) time.Duration {
	a, _ := time.Parse(time.RFC3339, from)
	b, _ := time.Parse(time.RFC3339, to)
	return b.Sub(a)
}

func tally(created, closed, open []DealRow) Tally {
	won := only(closed, func(d DealRow) bool { return d.Status == domain.Won })
	return Tally{Created: len(created), Won: len(won), Lost: len(closed) - len(won), WonAmount: sum(won, amount), Open: len(open), OpenAmount: sum(open, amount)}
}

// Report looks back on the days from and to, both included. Without them it is this month so far.
func (s *Service) Report(ctx context.Context, from, to, owner string) (*Report, error) {
	clock, viewer := s.clock(), s.viewer(ctx)
	today := clock.Today()
	from, to = cmp.Or(kernel.DayOr(from), today[:7]+"-01"), cmp.Or(kernel.DayOr(to), today)
	if from > to {
		return nil, kernel.Invalid("Khoảng thời gian không hợp lệ.")
	}
	if !viewer.All {
		owner = viewer.ID
	}
	var whose *string
	if owner != "" {
		whose = &owner
	}
	start, end := clock.Start(from), clock.Start(kernel.AddDays(to, 1))
	created, err := s.deals(ctx, DealFilter{Owner: whose, CreatedFrom: start, CreatedTo: end})
	if err != nil {
		return nil, err
	}
	closed, err := s.deals(ctx, DealFilter{Owner: whose, Closed: true, ClosedFrom: start, ClosedTo: end})
	if err != nil {
		return nil, err
	}
	open, err := s.deals(ctx, DealFilter{Owner: whose, Status: domain.Open})
	if err != nil {
		return nil, err
	}
	won := only(closed, func(d DealRow) bool { return d.Status == domain.Won })
	lost := only(closed, func(d DealRow) bool { return d.Status == domain.Lost })
	out := &Report{From: from, To: to, Created: len(created), CreatedAmount: sum(created, amount), Won: len(won), WonAmount: sum(won, amount), Lost: len(lost), LostAmount: sum(lost, amount),
		Waiting: len(only(created, func(d DealRow) bool { return d.Fresh })), NoDay: len(only(open, func(d DealRow) bool { return d.ExpectedDay == "" }))}
	round := func(v float64) *int64 { n := kernel.Round(v); return &n }
	if len(closed) > 0 {
		out.Rate = round(float64(len(won)) / float64(len(closed)) * 100)
	}
	if len(won) > 0 {
		days := 0.0
		for _, d := range won {
			days += between(d.CreatedAt, *d.ClosedAt).Hours() / 24
		}
		out.Cycle = round(days / float64(len(won)))
	}
	if out.FirstMinutes, err = s.firstMinutes(ctx, created); err != nil {
		return nil, err
	}
	if out.Funnel, err = s.funnel(ctx, created, start, end); err != nil {
		return nil, err
	}
	if out.Owners, err = s.ownerLines(ctx, owner, start, end, created, closed, open, &out.Contacts); err != nil {
		return nil, err
	}

	out.Sources = []SourceLine{}
	for _, source := range distinct(append(slices.Clone(created), closed...), func(d DealRow) string { return d.Source }) {
		own := func(d DealRow) bool { return d.Source == source }
		out.Sources = append(out.Sources, SourceLine{cmp.Or(source, "Không rõ"), tally(only(created, own), only(closed, own), nil)})
	}
	slices.SortStableFunc(out.Sources, func(a, b SourceLine) int { return cmp.Or(cmp.Compare(b.WonAmount, a.WonAmount), b.Created-a.Created) })

	out.Reasons = []ReasonLine{}
	for _, reason := range distinct(lost, func(d DealRow) string { return d.LostReason }) {
		own := only(lost, func(d DealRow) bool { return d.LostReason == reason })
		out.Reasons = append(out.Reasons, ReasonLine{reason, len(own), sum(own, amount)})
	}
	slices.SortStableFunc(out.Reasons, func(a, b ReasonLine) int { return cmp.Or(b.Count-a.Count, cmp.Compare(b.Amount, a.Amount)) })

	month := today[:7]
	past, err := s.deals(ctx, DealFilter{Owner: whose, Status: domain.Won, ClosedFrom: clock.Start(kernel.AddMonths(month, -5) + "-01")})
	if err != nil {
		return nil, err
	}
	for n := -5; n <= 0; n++ {
		m := kernel.AddMonths(month, n)
		own := only(past, func(d DealRow) bool { return strings.HasPrefix(clock.Day(*d.ClosedAt), m) })
		out.Months = append(out.Months, MonthLine{m, len(own), sum(own, amount)})
	}
	for n := range 3 {
		m := kernel.AddMonths(month, n)
		own := only(open, func(d DealRow) bool {
			return strings.HasPrefix(d.ExpectedDay, m) || n == 0 && d.ExpectedDay != "" && d.ExpectedDay[:7] < m // what is overdue is expected now
		})
		out.Coming = append(out.Coming, ComingMonth{MonthLine{m, len(own), sum(own, amount)}, weighted(own)})
	}
	return out, nil
}

func distinct(rows []DealRow, of func(DealRow) string) []string {
	out := []string{}
	for _, d := range rows {
		if v := of(d); !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

// firstMinutes is how long new customers waited before somebody got in touch: half of them waited less.
func (s *Service) firstMinutes(ctx context.Context, created []DealRow) (*int64, error) {
	first, err := s.Touched(ctx, "deal_id", "first")
	waits := []float64{}
	for _, d := range created {
		if at, ok := first[d.ID]; ok {
			waits = append(waits, max(0, between(d.CreatedAt, at).Minutes()))
		}
	}
	if len(waits) == 0 || err != nil {
		return nil, err
	}
	slices.Sort(waits)
	n := kernel.Round(waits[(len(waits)-1)/2])
	return &n, nil
}

// funnel counts how far new deals got, also when they were moved back or lost later.
func (s *Service) funnel(ctx context.Context, created []DealRow, start, end string) ([]StageSum, error) {
	cfg := s.Config.Get()
	moves, err := s.Reached(ctx, start, end)
	steps, reached := len(cfg.Pipeline), map[string]int{}
	for _, m := range moves {
		at := cfg.StepIndex(m.To)
		if m.To == string(domain.Won) {
			at = steps
		}
		reached[m.DealID] = max(reached[m.DealID], at)
	}
	out := []StageSum{}
	for i, step := range cfg.Pipeline {
		n := len(only(created, func(d DealRow) bool { return d.Status == domain.Won || min(steps-1, reached[d.ID]) >= i }))
		out = append(out, StageSum{ID: step.ID, Label: step.Label, Count: n})
	}
	return append(out, StageSum{ID: string(domain.Won), Label: s.Place(string(domain.Won)), Count: len(only(created, func(d DealRow) bool { return d.Status == domain.Won }))}), err
}

func (s *Service) ownerLines(ctx context.Context, owner, start, end string, created, closed, open []DealRow, contacts *int) ([]OwnerLine, error) {
	var whose *string
	if owner != "" {
		whose = &owner
	}
	notes, err := s.ContactsMade(ctx, start, end, owner, s.scope(ctx))
	if err != nil {
		return nil, err
	}
	done, err := s.tasks(ctx, TaskFilter{Owner: whose, Done: true, DoneFrom: start, DoneTo: end})
	if err != nil {
		return nil, err
	}
	late, err := s.tasks(ctx, TaskFilter{Owner: whose, Open: true, DueTo: kernel.Now()})
	if err != nil {
		return nil, err
	}
	names, err := s.People.Names(ctx)
	if err != nil {
		return nil, err
	}
	staff, err := s.People.Carers(ctx)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, p := range staff {
		if owner == "" || p.ID == owner {
			ids = append(ids, p.ID)
		}
	}
	for _, id := range distinct(slices.Concat(created, closed, open), func(d DealRow) string { return d.OwnerID }) {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	for _, n := range notes {
		*contacts += n.N
	}
	out := []OwnerLine{}
	for _, id := range ids {
		own := func(d DealRow) bool { return d.OwnerID == id }
		theirs := func(t TaskRow) bool { return t.OwnerID == id }
		line := OwnerLine{ID: id, Name: "Chưa giao", Tally: tally(only(created, own), only(closed, own), only(open, own)), Done: len(only(done, theirs)), Late: len(only(late, theirs))}
		if name, ok := names[id]; ok {
			line.Name = name
		}
		for _, n := range notes {
			if n.UserID == id {
				line.Contacts += n.N
				if n.Kind == domain.Call {
					line.Calls += n.N
				}
			}
		}
		if line.Created+line.Open+line.Won+line.Lost+line.Contacts+line.Done+line.Late > 0 {
			out = append(out, line)
		}
	}
	slices.SortStableFunc(out, func(a, b OwnerLine) int {
		return cmp.Or(cmp.Compare(b.WonAmount, a.WonAmount), cmp.Compare(b.OpenAmount, a.OpenAmount))
	})
	return out, nil
}
