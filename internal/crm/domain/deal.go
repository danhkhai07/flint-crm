// Package domain holds the rules of looking after customers: opportunities on their way through the steps of a sale,
// follow-ups, and who takes care of whom. Whether a customer is new, buying or quiet, and what is late or stuck, is
// always worked out and never stored.
package domain

import "flintsoftware.vn/flint-crm/internal/kernel"

type Status string

const (
	Open Status = "open"
	Won  Status = "won"
	Lost Status = "lost"
)

var Statuses = []Status{Open, Won, Lost}

// Deal is an opportunity (cơ hội): something a customer may buy.
type Deal struct {
	ID          string  `json:"id"`
	Number      string  `json:"number"`
	Title       string  `json:"title"`
	CustomerID  string  `json:"customer_id"`
	Stage       string  `json:"stage"` // a step of the settings; a closed deal keeps the last one it was in
	Status      Status  `json:"status"`
	OwnerID     string  `json:"owner_id"`
	Amount      int64   `json:"amount"`
	Source      string  `json:"source"`
	ExpectedDay string  `json:"expected_day"`
	Note        string  `json:"note"`
	LostReason  string  `json:"lost_reason"`
	Via         string  `json:"via"` // intake when it came in by itself
	StageAt     string  `json:"stage_at"`
	CreatedAt   string  `json:"created_at"`
	ClosedAt    *string `json:"closed_at"`
	Rev         int     `json:"rev"`
}

// Intake marks what a web form or an ad sent.
const Intake = "intake"

// Place is where a deal stands: a step while it is open, otherwise won or lost.
func (d *Deal) Place() string {
	if d.Status == Open {
		return d.Stage
	}
	return string(d.Status)
}

// Current refuses to overwrite what a colleague has changed in the meantime. what says what they did.
func (d *Deal) Current(rev kernel.Num, what string) error {
	if rev.Filled() && int(rev.Float()) != d.Rev {
		return kernel.Refuse(kernel.KindConflict, "Cơ hội vừa được người khác %s. Tải lại rồi thử lại.", what)
	}
	return nil
}

// Closes reports whether a place ends a deal.
func Closes(place string) bool { return place == string(Won) || place == string(Lost) }

// Move takes the deal to a step, or closes it. It may also be opened again.
func (d *Deal) Move(to, lostReason, at string) {
	d.StageAt, d.LostReason, d.ClosedAt, d.Rev = at, lostReason, nil, d.Rev+1
	if Closes(to) {
		d.Status, d.ClosedAt = Status(to), &at
		return
	}
	d.Status, d.Stage = Open, to
}

// StageMove is one line in the history of a deal.
type StageMove struct {
	DealID   string `json:"deal_id"`
	From     string `json:"from_stage"`
	To       string `json:"to_stage"`
	Note     string `json:"note"`
	UserID   string `json:"user_id"`
	UserName string `json:"user_name"`
	At       string `json:"at"`
}
