package domain

import "strings"

// Kind is a way of getting in touch. A follow-up can also be something else, a note can also be just a note.
type Kind string

const (
	Call    Kind = "call"
	Message Kind = "message"
	Meeting Kind = "meeting"
	Email   Kind = "email"
	Other   Kind = "other"
	Plain   Kind = "note"
)

var (
	Kinds     = []Kind{Call, Message, Meeting, Email, Other, Plain}
	TaskKinds = []Kind{Call, Message, Meeting, Email, Other}
	NoteKinds = []Kind{Plain, Call, Message, Meeting, Email}
	// TaskTitles are for follow-ups that nobody gave a name.
	TaskTitles = map[Kind]string{Call: "Gọi lại", Message: "Nhắn tin", Meeting: "Gặp khách", Email: "Gửi email", Other: "Chăm sóc"}
)

// Noted is the kind of note that finishing a follow-up leaves behind.
func (k Kind) Noted() Kind {
	if k == Other {
		return Plain
	}
	return k
}

// Task is a follow-up (việc hẹn). One without an hour is due at the end of its day.
type Task struct {
	ID         string  `json:"id"`
	CustomerID string  `json:"customer_id"`
	DealID     *string `json:"deal_id"`
	Kind       Kind    `json:"kind"`
	Title      string  `json:"title"`
	Note       string  `json:"note"`
	OwnerID    string  `json:"owner_id"`
	DueAt      string  `json:"due_at"`
	AllDay     bool    `json:"all_day"`
	RepeatDays int     `json:"repeat_days"`
	Plan       string  `json:"plan"` // the care plan it is part of
	DoneAt     *string `json:"done_at"`
	NoteID     *string `json:"note_id"` // what came of it
	CreatedAt  string  `json:"created_at"`
}

// Note is something that happened with a customer.
type Note struct {
	ID         string  `json:"id"`
	CustomerID string  `json:"customer_id"`
	DealID     *string `json:"deal_id"`
	Kind       Kind    `json:"kind"`
	Outcome    string  `json:"outcome"`
	Body       string  `json:"body"`
	UserID     string  `json:"user_id"`
	UserName   string  `json:"user_name"`
	At         string  `json:"at"`
}

// Profile is what looking after a customer adds to what the shop already knows.
type Profile struct {
	CustomerID string   `json:"customer_id"`
	OwnerID    string   `json:"owner_id"`
	Source     string   `json:"source"`
	Tags       []string `json:"tags"`
	Birthday   string   `json:"birthday"`
}

// Contact is one more person at a customer.
type Contact struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Role  string `json:"role"`
	Phone string `json:"phone"`
}

// Segment is where a customer stands with the shop.
type Segment string

const (
	Lead     Segment = "lead" // has not bought yet
	Buying   Segment = "buying"
	Sleeping Segment = "sleeping"
)

var Segments = []Segment{Lead, Buying, Sleeping}

func SegmentOf(lastOrder string, daysSince int, sleepAfter float64) Segment {
	switch {
	case lastOrder == "":
		return Lead
	case float64(daysSince) > sleepAfter:
		return Sleeping
	}
	return Buying
}

// PhoneKey makes 0912 000 111, +84 912.000.111 and 84912000111 one number.
func PhoneKey(typed string) string {
	digits := strings.Map(func(r rune) rune {
		if r < '0' || r > '9' {
			return -1
		}
		return r
	}, typed)
	if len(digits) >= 11 && strings.HasPrefix(digits, "84") {
		return "0" + digits[2:]
	}
	return digits
}

// MinPhone is how many digits it takes before two numbers can be called the same.
const MinPhone = 8
