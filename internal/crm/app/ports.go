package app

import (
	"context"

	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	sales "flintsoftware.vn/flint-crm/internal/sales/app"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

// Viewer is who is asking.
type Viewer struct {
	ID, Name string
	All      bool // may look after everyone's customers and hand them out
	Regroup  bool // may put customers in another price group
	trusted  bool // the program goes on with something that was allowed when it began
}

// Scope limits a question to the customers of one person: their own, those nobody looks after, and those where a deal
// or a follow-up is theirs.
type Scope struct {
	Everyone bool
	Person   string
}

func (v Viewer) scope() Scope { return Scope{Everyone: v.All || v.trusted, Person: v.ID} }

// People knows the staff.
type People interface {
	Names(ctx context.Context) (map[string]string, error) // also of people who have left
	Carers(ctx context.Context) ([]config.Carer, error)   // who can look after customers now
}

// Sales is the shop next door. Customers, quotes, orders and money are kept there.
type Sales interface {
	SaveCustomer(ctx context.Context, id string, in sales.CustomerInput) (string, error)
	MergeCustomers(ctx context.Context, keep sales.CustomerInput, keepID, dropID string) error
	Accounts(ctx context.Context) (map[string]selling.Account, error)
}

// Prices keeps lists of customers with prices of their own.
type Prices interface {
	ReplaceCustomer(ctx context.Context, from, to string) error
}

type Store interface {
	Tx(ctx context.Context, fn func(ctx context.Context) error) error
	NextNumber(ctx context.Context) (string, error)

	// Customers as the shop knows them.
	Visible(ctx context.Context, s Scope) ([]string, error)
	CustomerIn(ctx context.Context, id string, s Scope) (*selling.Customer, error)
	CustomersIn(ctx context.Context, ids []string, s Scope) ([]selling.Customer, error) // newest first; all when the list is nil
	ByPhone(ctx context.Context, key, exceptID string) (*selling.Customer, error)
	ByEmail(ctx context.Context, email string) (*selling.Customer, error)

	Profiles(ctx context.Context, ids []string) (map[string]domain.Profile, error) // all when the list is nil
	SaveProfile(ctx context.Context, p domain.Profile) error
	Contacts(ctx context.Context, customerID string) ([]domain.Contact, error)
	AddContact(ctx context.Context, customerID string, c domain.Contact) error
	ClearContacts(ctx context.Context, customerID string) error
	MoveCustomer(ctx context.Context, from, to string) error
	HandOver(ctx context.Context, customerID, from, to string) error // open deals and follow-ups of from or of nobody

	Deals(ctx context.Context, f DealFilter, s Scope) ([]DealRow, error) // newest step first, with the figures left empty
	SaveDeal(ctx context.Context, d domain.Deal, isNew bool) error
	DeleteDeal(ctx context.Context, id string) error
	LogMove(ctx context.Context, m domain.StageMove) error
	LastMove(ctx context.Context, dealID string) (*domain.StageMove, error)
	DropPlanned(ctx context.Context, dealID string, repeatingToo bool) error // follow-ups that are still open
	FollowDeal(ctx context.Context, dealID, customerID string) error         // its follow-ups and notes go to another customer
	StageInUse(ctx context.Context, stages []string) (string, error)         // a step with open deals that is not in the list
	AnyWork(ctx context.Context) (bool, error)

	Paper(ctx context.Context, id string) (*Paper, error) // a quote or an order
	DealOfPaper(ctx context.Context, paperID string) (string, error)
	LinkPaper(ctx context.Context, paperID, dealID string) error // an empty deal takes the link away
	WithPapers(ctx context.Context) (map[string]bool, error)     // the deals that have a quote or an order
	PapersOf(ctx context.Context, dealID string) ([]DealPaper, error)

	Tasks(ctx context.Context, f TaskFilter, s Scope) ([]TaskRow, error)
	CountTasks(ctx context.Context, f TaskFilter, s Scope) (int, error)
	NextTasks(ctx context.Context, of string) (map[string]domain.Task, error) // the first open one by customer_id or deal_id
	SaveTask(ctx context.Context, t domain.Task, isNew bool) error            // it may ring again
	FinishTask(ctx context.Context, id string, at, noteID *string) error
	DeleteTask(ctx context.Context, id string) error
	MarkTold(ctx context.Context, ids []string, at string) error
	PlanRuns(ctx context.Context, customerID, plan string) (bool, error)

	Note(ctx context.Context, id string) (*domain.Note, error)
	AddNote(ctx context.Context, n domain.Note) error
	DeleteNote(ctx context.Context, id string) error
	Touched(ctx context.Context, by, what string) (map[string]string, error) // "last" or "first" note of a person by customer_id or deal_id
	ContactsMade(ctx context.Context, from, to, person string, s Scope) ([]ContactCount, error)

	Purchases(ctx context.Context) (map[string]Purchases, error) // by their orders
	Wins(ctx context.Context) (map[string]Purchases, error)      // by the deals that were won, for a shop without orders
	OpenAmounts(ctx context.Context) (map[string]OpenDeals, error)
	Reached(ctx context.Context, from, to string) ([]domain.StageMove, error) // the moves of the deals made in this time
	Timeline(ctx context.Context, customerID, dealID string) (*History, error)

	Received(ctx context.Context, externalID string) (dealID string, known bool, err error)
	Receive(ctx context.Context, externalID, dealID, at string) error
	LastTurns(ctx context.Context) (map[string]string, error) // when each person last got a deal from outside
}

type DealFilter struct {
	ID, Customer, Source, Stage string
	Status                      domain.Status
	Closed                      bool
	Owner                       *string // empty is nobody
	OrNobody                    bool    // those of the owner and those of nobody
	CreatedFrom, CreatedTo      string  // from is included, to is not
	ClosedFrom, ClosedTo        string
}
type TaskFilter struct {
	ID, Customer, Deal string
	Kind               domain.Kind
	Owner              *string
	Open, Done         bool
	DueFrom, DueTo     string
	DoneFrom, DoneTo   string
	Untold             bool // has an hour and has not rung yet
}
type ContactCount struct {
	UserID   string      `json:"user_id"`
	UserName string      `json:"user_name"`
	Kind     domain.Kind `json:"kind"`
	N        int         `json:"n"`
}
type Purchases struct {
	CustomerID string `json:"customer_id"`
	Last       string `json:"at"`
	N          int    `json:"n"`
	Amount     int64  `json:"amount"` // of deals only; what orders come to is in the accounts
}
type OpenDeals struct {
	CustomerID string `json:"customer_id"`
	Amount     int64  `json:"amount"`
	N          int    `json:"n"`
}

// Paper is what a deal needs to know about a quote or an order.
type Paper struct {
	ID         string         `json:"id"`
	Kind       selling.Kind   `json:"kind"`
	Number     string         `json:"number"`
	Status     selling.Status `json:"status"`
	Total      int64          `json:"total"`
	CustomerID string         `json:"customer_id"`
	QuoteID    *string        `json:"quote_id"`
}

// History is everything stored about a customer or a deal, not yet put in order.
type History struct {
	Notes []struct {
		domain.Note
		Deal *string `json:"deal_title"`
	}
	Moves []struct {
		ID int64 `json:"id"`
		domain.StageMove
		Deal string `json:"title"`
	}
	Papers []struct {
		DealPaper
		Salesperson string `json:"salesperson"`
	}
	Money []struct {
		ID         string `json:"id"`
		Kind       string `json:"kind"`
		Number     string `json:"number"`
		Amount     int64  `json:"amount"`
		Method     string `json:"method"`
		OccurredAt string `json:"occurred_at"`
	}
}
