package app

import (
	"encoding/json"
	"strings"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/kernel"
	sales "flintsoftware.vn/flint-crm/internal/sales/app"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

// What the API takes and gives. cmd/gentypes turns these into TypeScript. In what is sent, a field that is left out
// stays as it is.

type CustomerInput struct {
	Name      *string         `json:"name,omitempty"`
	Contact   *string         `json:"contact,omitempty"`
	Phone     *string         `json:"phone,omitempty"`
	Email     *string         `json:"email,omitempty"`
	TaxCode   *string         `json:"tax_code,omitempty"`
	Address   *string         `json:"address,omitempty"`
	Note      *string         `json:"note,omitempty"`
	GroupID   *string         `json:"group_id,omitempty"`
	Active    *bool           `json:"active,omitempty"`
	OwnerID   *string         `json:"owner_id,omitempty"`
	Source    *string         `json:"source,omitempty"`
	Tags      *[]string       `json:"tags,omitempty"`
	Birthday  *string         `json:"birthday,omitempty"`
	Contacts  *[]ContactInput `json:"contacts,omitempty"`
	SamePhone bool            `json:"same_phone,omitempty"` // yes, this is another customer with the same number
}
type ContactInput struct {
	Name  string `json:"name"`
	Role  string `json:"role,omitempty"`
	Phone string `json:"phone,omitempty"`
}
type DealInput struct {
	CustomerID  *string        `json:"customer_id,omitempty"`
	Customer    *CustomerInput `json:"customer,omitempty"` // someone new
	Title       string         `json:"title,omitempty"`
	OwnerID     *string        `json:"owner_id,omitempty"`
	Amount      *kernel.Num    `json:"amount,omitempty"`
	Source      *string        `json:"source,omitempty"`
	ExpectedDay *string        `json:"expected_day,omitempty"`
	Note        *string        `json:"note,omitempty"`
	Stage       string         `json:"stage,omitempty"`
	Next        *TaskInput     `json:"next,omitempty"`
	Rev         kernel.Num     `json:"rev,omitempty"` // the version the person was looking at
	via         string
}
type MoveInput struct {
	Stage      string      `json:"stage"` // a step, won or lost
	Amount     *kernel.Num `json:"amount,omitempty"`
	LostReason string      `json:"lost_reason,omitempty"`
	Note       string      `json:"note,omitempty"`
	Rev        kernel.Num  `json:"rev,omitempty"`
}

// TaskInput says when with in_minutes, or with day and perhaps time.
type TaskInput struct {
	CustomerID *string     `json:"customer_id,omitempty"`
	DealID     *string     `json:"deal_id,omitempty"`
	Kind       domain.Kind `json:"kind,omitempty"`
	Title      *string     `json:"title,omitempty"`
	Note       *string     `json:"note,omitempty"`
	OwnerID    *string     `json:"owner_id,omitempty"`
	InMinutes  *kernel.Num `json:"in_minutes,omitempty"`
	Day        *string     `json:"day,omitempty"`
	Time       string      `json:"time,omitempty"`
	RepeatDays *kernel.Num `json:"repeat_days,omitempty"`
}
type DoneInput struct {
	Outcome string     `json:"outcome,omitempty"`
	Body    string     `json:"body,omitempty"`
	Stage   string     `json:"stage,omitempty"` // the deal goes on to this step
	Next    *TaskInput `json:"next,omitempty"`
}
type NoteInput struct {
	CustomerID string      `json:"customer_id,omitempty"`
	DealID     string      `json:"deal_id,omitempty"`
	Kind       domain.Kind `json:"kind,omitempty"`
	Outcome    string      `json:"outcome,omitempty"`
	Body       string      `json:"body,omitempty"`
	At         string      `json:"at,omitempty"`
	Stage      string      `json:"stage,omitempty"`
	Next       *TaskInput  `json:"next,omitempty"`
}
type PlanInput struct {
	Plan string `json:"plan"`
}
type AssignInput struct {
	IDs     []string `json:"ids"`
	OwnerID string   `json:"owner_id,omitempty"` // empty: nobody
}
type MergeInput struct {
	Keep string `json:"keep"`
	Drop string `json:"drop"`
}

// IntakeInput is a new customer sent by a web form, an ad or a sheet. Such programs are not strict about types.
type IntakeInput struct {
	Name       string  `json:"name,omitempty"`
	Phone      string  `json:"phone,omitempty"`
	Email      string  `json:"email,omitempty"`
	Address    string  `json:"address,omitempty"`
	Title      string  `json:"title,omitempty"`
	Need       string  `json:"need,omitempty"`
	Source     string  `json:"source,omitempty"`
	Amount     float64 `json:"amount,omitempty"`
	ExternalID string  `json:"external_id,omitempty"` // the sender's own number: the same one twice counts once
}

func (in *IntakeInput) UnmarshalJSON(raw []byte) error {
	var sent map[string]json.RawMessage
	if err := json.Unmarshal(raw, &sent); err != nil {
		return err
	}
	for key, f := range map[string]struct {
		into *string
		max  int
	}{"name": {&in.Name, 200}, "phone": {&in.Phone, 60}, "email": {&in.Email, 160}, "address": {&in.Address, 300}, "title": {&in.Title, 160}, "need": {&in.Need, 1500}, "source": {&in.Source, 60}, "external_id": {&in.ExternalID, 200}} {
		text := string(sent[key])
		if text == "null" || strings.HasPrefix(text, `"`) && json.Unmarshal(sent[key], &text) != nil {
			text = ""
		}
		*f.into = kernel.Clip(text, f.max)
	}
	var amount kernel.Num
	if len(sent["amount"]) > 0 && json.Unmarshal(sent["amount"], &amount) == nil {
		in.Amount = max(0, min(1e13, amount.Float()))
	}
	return nil
}

// ---------- replies ----------

type NextTask struct {
	ID     string      `json:"id"`
	Title  string      `json:"title"`
	Kind   domain.Kind `json:"kind"`
	DueAt  string      `json:"due_at"`
	AllDay bool        `json:"all_day"`
	Late   bool        `json:"late"`
}
type CustomerRow struct {
	ID          string         `json:"id"`
	Code        string         `json:"code"`
	Name        string         `json:"name"`
	Phone       string         `json:"phone"`
	Contact     string         `json:"contact"`
	Address     string         `json:"address"`
	Email       string         `json:"email"`
	GroupID     string         `json:"group_id"`
	Group       string         `json:"group"`
	Active      bool           `json:"active"`
	CreatedAt   string         `json:"created_at"`
	OwnerID     string         `json:"owner_id"`
	Owner       string         `json:"owner"`
	Source      string         `json:"source"`
	Tags        []string       `json:"tags"`
	Birthday    string         `json:"birthday"`
	Segment     domain.Segment `json:"segment"`
	LastOrder   string         `json:"last_order"`
	OrderCount  int            `json:"order_count"`
	Bought      int64          `json:"bought"`
	Receivable  int64          `json:"receivable"`
	Overdue     int64          `json:"overdue"`
	LastContact string         `json:"last_contact"`
	OpenAmount  int64          `json:"open_amount"`
	OpenDeals   int            `json:"open_deals"`
	Next        *NextTask      `json:"next"`
}
type CustomerList struct {
	Segments   map[string]int `json:"segments"` // how many are in each, and in all
	Count      int            `json:"count"`
	OpenAmount int64          `json:"open_amount"`
	Bought     int64          `json:"bought"`
	Rows       []CustomerRow  `json:"rows"`
}
type CustomerDetail struct {
	CustomerRow
	TaxCode  string           `json:"tax_code"`
	Note     string           `json:"note"`
	Contacts []domain.Contact `json:"contacts"`
	Deals    []DealRow        `json:"deals"`
	Tasks    []TaskRow        `json:"tasks"`
	Timeline []Moment         `json:"timeline"`
}

// Moment is one thing that happened with a customer: a contact, a step of a deal, a paper or money.
type Moment struct {
	Key     string `json:"key"`
	Type    string `json:"type"` // note, stage, quote, order or receipt
	At      string `json:"at"`
	ID      string `json:"id,omitempty"`
	Kind    string `json:"kind,omitempty"`
	Outcome string `json:"outcome,omitempty"`
	Body    string `json:"body,omitempty"`
	User    string `json:"user,omitempty"`
	UserID  string `json:"user_id,omitempty"`
	Deal    string `json:"deal,omitempty"`
	Title   string `json:"title,omitempty"`
	From    string `json:"from,omitempty"`
	To      string `json:"to,omitempty"`
	Number  string `json:"number,omitempty"`
	Amount  int64  `json:"amount,omitempty"`
	Status  string `json:"status,omitempty"`
}

// DealRow is a deal in a list, with everything a card shows.
type DealRow struct {
	domain.Deal
	CustomerName  string    `json:"customer_name"`
	CustomerCode  string    `json:"customer_code"`
	CustomerPhone string    `json:"customer_phone"`
	Owner         string    `json:"owner"`
	Days          int       `json:"days"` // in this step
	LastContact   string    `json:"last_contact"`
	Chance        float64   `json:"chance"`
	Next          *NextTask `json:"next"`
	Fresh         bool      `json:"fresh"` // nobody has been in touch yet
	Late          bool      `json:"late"`
	Idle          bool      `json:"idle"` // no next step planned
	Stuck         bool      `json:"stuck"`
	OverdueClose  bool      `json:"overdue_close"`
}
type DealList struct {
	Columns  []StageSum `json:"columns"`
	Count    int        `json:"count"`
	Amount   int64      `json:"amount"`
	Weighted int64      `json:"weighted"`
	Rows     []DealRow  `json:"rows"`
}
type StageSum struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Count  int    `json:"count"`
	Amount int64  `json:"amount"`
}
type DealPaper struct {
	ID         string         `json:"id"`
	Kind       selling.Kind   `json:"kind"`
	Number     string         `json:"number"`
	Status     selling.Status `json:"status"`
	Total      int64          `json:"total"`
	OccurredAt string         `json:"occurred_at"`
}
type DealView struct {
	DealRow
	Docs     []DealPaper `json:"docs"`
	Tasks    []TaskRow   `json:"tasks"`
	Timeline []Moment    `json:"timeline"`
	Customer CustomerRow `json:"customer"`
}
type OpenDeal struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Amount int64  `json:"amount"`
	Stage  string `json:"stage"`
}

type TaskRow struct {
	domain.Task
	CustomerName  string         `json:"customer_name"`
	CustomerPhone string         `json:"customer_phone"`
	DealTitle     *string        `json:"deal_title"`
	DealAmount    *int64         `json:"deal_amount"`
	DealStage     *string        `json:"deal_stage"`
	DealStatus    *domain.Status `json:"deal_status"`
	Outcome       *string        `json:"outcome"`
	Result        *string        `json:"result"`
	Owner         string         `json:"owner"`
	Day           string         `json:"day"`
	Late          bool           `json:"late"`
}
type TaskList struct {
	Counts *TaskCounts `json:"counts,omitempty"` // not for the calendar
	Count  int         `json:"count"`
	Today  string      `json:"today"`
	Rows   []TaskRow   `json:"rows"`
}
type TaskCounts struct {
	Late  int `json:"late"`
	Today int `json:"today"`
	Later int `json:"later"`
	Open  int `json:"open"`
	Done  int `json:"done"`
}
type Duplicates struct {
	By   string        `json:"by"` // phone or email
	Rows []CustomerRow `json:"rows"`
}

// Today is the day of one salesperson, or of the whole team.
type Today struct {
	Today         string     `json:"today"`
	Unused        bool       `json:"unused"`
	Tasks         []TaskRow  `json:"tasks"`
	Soon          []TaskRow  `json:"soon"`
	Done          int        `json:"done"`
	Fresh         []DealRow  `json:"fresh"`
	FreshCount    int        `json:"fresh_count"`
	Idle          []DealRow  `json:"idle"`
	IdleCount     int        `json:"idle_count"`
	Stuck         []DealRow  `json:"stuck"`
	StuckCount    int        `json:"stuck_count"`
	Pipeline      []StageSum `json:"pipeline"`
	OpenCount     int        `json:"open_count"`
	OpenAmount    int64      `json:"open_amount"`
	Weighted      int64      `json:"weighted"`
	WonCount      int        `json:"won_count"`
	WonAmount     int64      `json:"won_amount"`
	WonBefore     int64      `json:"won_before"` // in the whole month before
	Closing       []DealRow  `json:"closing"`
	Birthdays     []Birthday `json:"birthdays"`
	SleepingCount int        `json:"sleeping"`
	Unowned       int        `json:"unowned"`
}
type Birthday struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Phone  string `json:"phone"`
	InDays int    `json:"in_days"`
}

// Badge is small and asked often: the number on the menu and the reminders that pop up.
type Badge struct {
	Late  int    `json:"late"`
	Today int    `json:"today"`
	Ring  []Ring `json:"ring"`
}
type Ring struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	CustomerName  string `json:"customer_name"`
	CustomerPhone string `json:"customer_phone"`
}

type Report struct {
	From          string        `json:"from"`
	To            string        `json:"to"`
	Created       int           `json:"created"`
	CreatedAmount int64         `json:"created_amount"`
	Won           int           `json:"won"`
	WonAmount     int64         `json:"won_amount"`
	Lost          int           `json:"lost"`
	LostAmount    int64         `json:"lost_amount"`
	Rate          *int64        `json:"rate"`          // won out of closed, in percent
	Cycle         *int64        `json:"cycle"`         // days from the first contact to a sale
	FirstMinutes  *int64        `json:"first_minutes"` // until somebody got in touch: half were faster
	Waiting       int           `json:"waiting"`
	Contacts      int           `json:"contacts"`
	Funnel        []StageSum    `json:"funnel"`
	Owners        []OwnerLine   `json:"owners"`
	Sources       []SourceLine  `json:"sources"`
	Reasons       []ReasonLine  `json:"reasons"`
	Months        []MonthLine   `json:"months"`
	Coming        []ComingMonth `json:"coming"`
	NoDay         int           `json:"no_day"`
}
type Tally struct {
	Created    int   `json:"created"`
	Won        int   `json:"won"`
	Lost       int   `json:"lost"`
	WonAmount  int64 `json:"won_amount"`
	Open       int   `json:"open"`
	OpenAmount int64 `json:"open_amount"`
}
type OwnerLine struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Tally
	Calls    int `json:"calls"`
	Contacts int `json:"contacts"`
	Done     int `json:"done"`
	Late     int `json:"late"`
}
type SourceLine struct {
	Source string `json:"source"`
	Tally
}
type ReasonLine struct {
	Reason string `json:"reason"`
	Count  int    `json:"count"`
	Amount int64  `json:"amount"`
}
type MonthLine struct {
	Month  string `json:"month"`
	Count  int    `json:"count"`
	Amount int64  `json:"amount"`
}
type ComingMonth struct {
	MonthLine
	Weighted int64 `json:"weighted"`
}

type IntakeKey struct {
	Key string `json:"key"`
}
type IntakeReply struct {
	ID       string `json:"id"`
	Repeated bool   `json:"repeated"`
}
type CountReply struct {
	Count int `json:"count"`
}

// DealLink goes with a quote or an order to say which deal it is for. Left out, the link stays; empty, it is removed.
type DealLink struct {
	DealID *string `json:"deal_id,omitempty"`
}

// PaperView is a quote or an order with the deal it belongs to.
type PaperView struct {
	*sales.DocView
	DealID    string `json:"deal_id"`
	DealTitle string `json:"deal_title"`
}
