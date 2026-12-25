package app

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strings"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

var isEmail = regexp.MustCompile(`^\S+@\S+\.\S+$`)

// nextInLine shares new customers out: whoever got one longest ago is next. Owners only take part when they are alone.
func (s *Service) nextInLine(ctx context.Context) (string, error) {
	list, err := s.People.Carers(ctx)
	if err != nil || s.Config.Get().Intake.Assign != "rotate" || len(list) == 0 {
		return "", err
	}
	if staff := only(list, func(c config.Carer) bool { return c.Role != "owner" }); len(staff) > 0 {
		list = staff
	}
	last, err := s.LastTurns(ctx)
	return slices.MinFunc(list, func(a, b config.Carer) int { return cmp.Compare(last[a.ID], last[b.ID]) }).ID, err
}

// Receive takes a new customer from a web form, an ad or a sheet. Somebody who is already known, or who writes again,
// is not entered twice.
func (s *Service) Receive(ctx context.Context, in IntakeInput) (out *IntakeReply, err error) {
	err = s.Tx(As(ctx, robot), func(ctx context.Context) error {
		cfg := s.Config.Get()
		if len(domain.PhoneKey(in.Phone)) < domain.MinPhone && !isEmail.MatchString(in.Email) {
			return kernel.Invalid("Cần số điện thoại hoặc email.")
		}
		if in.ExternalID != "" {
			dealID, known, err := s.Received(ctx, in.ExternalID)
			if known || err != nil {
				out = &IntakeReply{ID: dealID, Repeated: true}
				return err
			}
		}
		known, err := s.known(ctx, in)
		if err != nil {
			return err
		}
		open := []DealRow{}
		if known != nil {
			if open, err = s.Deals(ctx, DealFilter{Customer: known.ID, Status: domain.Open}, Scope{Everyone: true}); err != nil {
				return err
			}
			slices.SortStableFunc(open, func(a, b DealRow) int { return cmp.Compare(b.CreatedAt, a.CreatedAt) })
		}
		if out = (&IntakeReply{Repeated: len(open) > 0}); out.Repeated {
			out.ID = open[0].ID
			said := "Khách để lại thông tin lần nữa"
			if in.Need != "" {
				said += ": " + in.Need
			}
			if _, err := s.WriteNote(ctx, NoteInput{DealID: out.ID, Body: said}); err != nil {
				return err
			}
		} else if out.ID, err = s.welcome(ctx, cfg, known, in); err != nil {
			return err
		}
		if in.ExternalID == "" {
			return nil
		}
		return s.Store.Receive(ctx, in.ExternalID, out.ID, kernel.Now())
	})
	return out, err
}

func (s *Service) known(ctx context.Context, in IntakeInput) (*selling.Customer, error) {
	if key := domain.PhoneKey(in.Phone); len(key) >= domain.MinPhone {
		if c, err := s.ByPhone(ctx, key, ""); c != nil || err != nil {
			return c, err
		}
	}
	if in.Email == "" {
		return nil, nil
	}
	return s.ByEmail(ctx, in.Email)
}

func (s *Service) welcome(ctx context.Context, cfg *config.Config, known *selling.Customer, in IntakeInput) (string, error) {
	owner, source := "", listed(in.Source, cfg.Sources, "")
	source = cmp.Or(source, listed(cfg.Intake.Source, cfg.Sources, ""))
	line, _, _ := strings.Cut(in.Need, "\n")
	amount := kernel.N(in.Amount)
	d := DealInput{Title: cmp.Or(in.Title, kernel.Clip(line, 80)), Note: &in.Need, Source: &source, Amount: &amount, via: domain.Intake}
	if known != nil {
		p, err := s.profile(ctx, known.ID)
		if err != nil {
			return "", err
		}
		owner, d.CustomerID = p.OwnerID, &known.ID
	}
	if owner == "" {
		var err error
		if owner, err = s.nextInLine(ctx); err != nil {
			return "", err
		}
	}
	d.OwnerID = &owner
	if known == nil {
		name := cmp.Or(in.Name, in.Phone, in.Email)
		d.Customer = &CustomerInput{Name: &name, Phone: &in.Phone, Email: &in.Email, Address: &in.Address, SamePhone: true}
	}
	if minutes := cfg.Intake.CallMinutes; minutes > 0 {
		n := kernel.N(minutes)
		d.Next = &TaskInput{Kind: domain.Call, Title: new("Gọi khách mới"), InMinutes: &n}
	}
	return s.SaveDeal(ctx, "", d)
}
