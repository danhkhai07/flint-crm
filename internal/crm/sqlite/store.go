package sqlite

import (
	"context"
	"encoding/json"
	"strings"

	"flintsoftware.vn/flint-crm/internal/crm/app"
	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/platform/numbering"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

type Store struct {
	*database.DB
	Numbers numbering.Numbering
}

func list(ids []string) string {
	raw, _ := json.Marshal(append([]string{}, ids...))
	return string(raw)
}

func (s Store) NextNumber(ctx context.Context) (string, error) {
	return s.Numbers.Next(ctx, numbering.Series{Key: "deal", Table: "crm_deals", Column: "number", Width: 6})
}

func (s Store) exec(ctx context.Context, query string, args ...any) error {
	_, err := s.Exec(ctx, query, args...)
	return err
}

// where collects conditions with their values.
type where struct {
	parts []string
	args  []any
}

func (w *where) add(condition string, args ...any) {
	w.parts, w.args = append(w.parts, condition), append(w.args, args...)
}

// maybe adds a condition when there is something to compare with.
func (w *where) maybe(condition, value string) {
	if value != "" {
		w.add(condition, value)
	}
}

// within keeps to the customers that a person may see; the query calls them c.
func (w *where) within(s app.Scope) *where {
	if !s.Everyone {
		w.add(`(coalesce((SELECT owner_id FROM crm_profiles p WHERE p.customer_id=c.id),'') IN ('', ?)
			OR EXISTS (SELECT 1 FROM crm_deals x WHERE x.customer_id=c.id AND x.owner_id=?)
			OR EXISTS (SELECT 1 FROM crm_tasks x WHERE x.customer_id=c.id AND x.owner_id=? AND x.done_at IS NULL))`, s.Person, s.Person, s.Person)
	}
	return w
}
func (w *where) String() string {
	if len(w.parts) == 0 {
		return ""
	}
	return " WHERE " + strings.Join(w.parts, " AND ")
}

// byKey reads rows of two columns, named key and value.
func byKey[V any](ctx context.Context, s Store, query string, args ...any) (map[string]V, error) {
	rows, err := database.All[struct {
		Key   string `json:"key"`
		Value V      `json:"value"`
	}](ctx, s.DB, query, args...)
	out := make(map[string]V, len(rows))
	for _, r := range rows {
		out[r.Key] = r.Value
	}
	return out, err
}

// ---------- customers ----------

const customerColumns = "c.id,c.code,c.name,c.contact,c.phone,c.email,c.tax_code,c.address,c.group_id,c.note,c.opening_receivable,c.credit_limit,c.term_days,c.active,c.created_at"

func (s Store) Visible(ctx context.Context, scope app.Scope) ([]string, error) {
	w := (&where{}).within(scope)
	return database.All[string](ctx, s.DB, "SELECT c.id FROM customers c"+w.String(), w.args...)
}
func (s Store) CustomerIn(ctx context.Context, id string, scope app.Scope) (*selling.Customer, error) {
	w := &where{}
	w.add("c.id=?", id)
	w.within(scope)
	return database.One[selling.Customer](ctx, s.DB, "SELECT "+customerColumns+" FROM customers c"+w.String(), w.args...)
}
func (s Store) CustomersIn(ctx context.Context, ids []string, scope app.Scope) ([]selling.Customer, error) {
	w := (&where{}).within(scope)
	if ids != nil {
		w.add("c.id IN (SELECT value FROM json_each(?))", list(ids))
	}
	return database.All[selling.Customer](ctx, s.DB, "SELECT "+customerColumns+" FROM customers c"+w.String()+" ORDER BY c.created_at DESC, c.code DESC", w.args...)
}

const plainPhone = "replace(replace(replace(replace(replace(c.phone,' ',''),'.',''),'-',''),'+84','0'),'(+84)','0')"

func (s Store) ByPhone(ctx context.Context, key, exceptID string) (*selling.Customer, error) {
	return database.One[selling.Customer](ctx, s.DB, "SELECT "+customerColumns+" FROM customers c WHERE c.id<>? AND "+plainPhone+" IN (?,?)", exceptID, key, "84"+key[1:])
}
func (s Store) ByEmail(ctx context.Context, email string) (*selling.Customer, error) {
	return database.One[selling.Customer](ctx, s.DB, "SELECT "+customerColumns+" FROM customers c WHERE c.email=? COLLATE NOCASE", email)
}

func (s Store) Profiles(ctx context.Context, ids []string) (map[string]domain.Profile, error) {
	w := &where{}
	if ids != nil {
		w.add("customer_id IN (SELECT value FROM json_each(?))", list(ids))
	}
	rows, err := database.All[struct {
		domain.Profile
		Tags string `json:"tags"`
	}](ctx, s.DB, "SELECT customer_id,owner_id,source,tags,birthday FROM crm_profiles"+w.String(), w.args...)
	out := make(map[string]domain.Profile, len(rows))
	for _, r := range rows {
		if err := json.Unmarshal([]byte(r.Tags), &r.Profile.Tags); err != nil {
			return nil, err
		}
		out[r.CustomerID] = r.Profile
	}
	return out, err
}
func (s Store) SaveProfile(ctx context.Context, p domain.Profile) error {
	return s.exec(ctx, `INSERT INTO crm_profiles(customer_id,owner_id,source,tags,birthday) VALUES (?,?,?,?,?)
		ON CONFLICT(customer_id) DO UPDATE SET owner_id=excluded.owner_id, source=excluded.source, tags=excluded.tags, birthday=excluded.birthday`, p.CustomerID, p.OwnerID, p.Source, list(p.Tags), p.Birthday)
}

func (s Store) Contacts(ctx context.Context, customerID string) ([]domain.Contact, error) {
	return database.All[domain.Contact](ctx, s.DB, "SELECT id,name,role,phone FROM crm_contacts WHERE customer_id=? ORDER BY id", customerID)
}
func (s Store) AddContact(ctx context.Context, customerID string, c domain.Contact) error {
	return s.exec(ctx, "INSERT INTO crm_contacts(customer_id,name,role,phone) VALUES (?,?,?,?)", customerID, c.Name, c.Role, c.Phone)
}
func (s Store) ClearContacts(ctx context.Context, customerID string) error {
	return s.exec(ctx, "DELETE FROM crm_contacts WHERE customer_id=?", customerID)
}

func (s Store) MoveCustomer(ctx context.Context, from, to string) error {
	for _, table := range []string{"crm_deals", "crm_tasks", "crm_notes", "crm_contacts"} {
		if err := s.exec(ctx, "UPDATE "+table+" SET customer_id=? WHERE customer_id=?", to, from); err != nil {
			return err
		}
	}
	return nil
}

func (s Store) HandOver(ctx context.Context, customerID, from, to string) error {
	if err := s.exec(ctx, "UPDATE crm_deals SET owner_id=? WHERE customer_id=? AND status='open' AND owner_id IN ('',?)", to, customerID, from); err != nil {
		return err
	}
	return s.exec(ctx, "UPDATE crm_tasks SET owner_id=? WHERE customer_id=? AND done_at IS NULL AND owner_id IN ('',?)", to, customerID, from)
}

// ---------- opportunities ----------

const dealColumns = "d.id,d.number,d.title,d.customer_id,d.stage,d.status,d.owner_id,d.amount,d.source,d.expected_day,d.note,d.lost_reason,d.via,d.stage_at,d.created_at,d.closed_at,d.rev"

func (s Store) Deals(ctx context.Context, f app.DealFilter, scope app.Scope) ([]app.DealRow, error) {
	w := &where{}
	w.maybe("d.id=?", f.ID)
	w.maybe("d.customer_id=?", f.Customer)
	w.maybe("d.status=?", string(f.Status))
	if f.Closed {
		w.add("d.status<>'open'")
	}
	switch {
	case f.Owner != nil && f.OrNobody:
		w.add("d.owner_id IN (?,'')", *f.Owner)
	case f.Owner != nil:
		w.add("d.owner_id=?", *f.Owner)
	}
	w.maybe("d.source=?", f.Source)
	w.maybe("d.stage=?", f.Stage)
	w.maybe("d.created_at>=?", f.CreatedFrom)
	w.maybe("d.created_at<?", f.CreatedTo)
	w.maybe("d.closed_at>=?", f.ClosedFrom)
	w.maybe("d.closed_at<?", f.ClosedTo)
	w.within(scope)
	return database.All[app.DealRow](ctx, s.DB, "SELECT "+dealColumns+`,c.name AS customer_name,c.code AS customer_code,c.phone AS customer_phone
		FROM crm_deals d JOIN customers c ON c.id=d.customer_id`+w.String()+" ORDER BY d.stage_at DESC, d.number DESC", w.args...)
}

func (s Store) SaveDeal(ctx context.Context, d domain.Deal, isNew bool) error {
	args := []any{d.Title, d.CustomerID, d.Stage, d.Status, d.OwnerID, d.Amount, d.Source, d.ExpectedDay, d.Note, d.LostReason, d.StageAt, d.ClosedAt, d.Rev, d.ID}
	if isNew {
		return s.exec(ctx, "INSERT INTO crm_deals(title,customer_id,stage,status,owner_id,amount,source,expected_day,note,lost_reason,stage_at,closed_at,rev,id,number,via,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
			append(args, d.Number, d.Via, d.CreatedAt)...)
	}
	return s.exec(ctx, "UPDATE crm_deals SET title=?,customer_id=?,stage=?,status=?,owner_id=?,amount=?,source=?,expected_day=?,note=?,lost_reason=?,stage_at=?,closed_at=?,rev=? WHERE id=?", args...)
}
func (s Store) DeleteDeal(ctx context.Context, id string) error {
	if err := s.exec(ctx, "UPDATE crm_intake SET deal_id=NULL WHERE deal_id=?", id); err != nil {
		return err
	}
	return s.exec(ctx, "DELETE FROM crm_deals WHERE id=?", id)
}
func (s Store) LastMove(ctx context.Context, dealID string) (*domain.StageMove, error) {
	return database.One[domain.StageMove](ctx, s.DB, "SELECT deal_id,from_stage,to_stage,note,user_id,user_name,at FROM crm_stage_log WHERE deal_id=? ORDER BY id DESC LIMIT 1", dealID)
}
func (s Store) LogMove(ctx context.Context, m domain.StageMove) error {
	return s.exec(ctx, "INSERT INTO crm_stage_log(deal_id,from_stage,to_stage,note,user_id,user_name,at) VALUES (?,?,?,?,?,?,?)", m.DealID, m.From, m.To, m.Note, m.UserID, m.UserName, m.At)
}
func (s Store) DropPlanned(ctx context.Context, dealID string, repeatingToo bool) error {
	return s.exec(ctx, "DELETE FROM crm_tasks WHERE deal_id=? AND done_at IS NULL AND (repeat_days=0 OR ?)", dealID, repeatingToo)
}
func (s Store) FollowDeal(ctx context.Context, dealID, customerID string) error {
	if err := s.exec(ctx, "UPDATE crm_tasks SET customer_id=? WHERE deal_id=?", customerID, dealID); err != nil {
		return err
	}
	return s.exec(ctx, "UPDATE crm_notes SET customer_id=? WHERE deal_id=?", customerID, dealID)
}
func (s Store) StageInUse(ctx context.Context, stages []string) (string, error) {
	stage, err := database.One[string](ctx, s.DB, "SELECT stage FROM crm_deals WHERE status='open' AND stage NOT IN (SELECT value FROM json_each(?))", list(stages))
	if stage == nil {
		return "", err
	}
	return *stage, nil
}
func (s Store) AnyWork(ctx context.Context) (bool, error) {
	return database.Exists(ctx, s.DB, "SELECT 1 FROM crm_deals UNION ALL SELECT 1 FROM crm_tasks")
}

func (s Store) Paper(ctx context.Context, id string) (*app.Paper, error) {
	return database.One[app.Paper](ctx, s.DB, "SELECT id,kind,number,status,total,customer_id,quote_id FROM sales_docs WHERE id=?", id)
}
func (s Store) DealOfPaper(ctx context.Context, paperID string) (string, error) {
	id, err := database.One[string](ctx, s.DB, "SELECT deal_id FROM crm_deal_docs WHERE doc_id=?", paperID)
	if id == nil {
		return "", err
	}
	return *id, nil
}
func (s Store) LinkPaper(ctx context.Context, paperID, dealID string) error {
	if dealID == "" {
		return s.exec(ctx, "DELETE FROM crm_deal_docs WHERE doc_id=?", paperID)
	}
	return s.exec(ctx, "INSERT INTO crm_deal_docs(doc_id,deal_id) VALUES (?,?) ON CONFLICT(doc_id) DO UPDATE SET deal_id=excluded.deal_id", paperID, dealID)
}
func (s Store) WithPapers(ctx context.Context) (map[string]bool, error) {
	return byKey[bool](ctx, s, "SELECT DISTINCT deal_id AS key, 1 AS value FROM crm_deal_docs")
}
func (s Store) PapersOf(ctx context.Context, dealID string) ([]app.DealPaper, error) {
	return database.All[app.DealPaper](ctx, s.DB, "SELECT s.id,s.kind,s.number,s.status,s.total,s.occurred_at FROM crm_deal_docs x JOIN sales_docs s ON s.id=x.doc_id WHERE x.deal_id=? ORDER BY s.occurred_at DESC", dealID)
}

// ---------- follow-ups ----------

const taskColumns = "t.id,t.customer_id,t.deal_id,t.kind,t.title,t.note,t.owner_id,t.due_at,t.all_day,t.repeat_days,t.plan,t.done_at,t.note_id,t.created_at"

func tasks(f app.TaskFilter, scope app.Scope) *where {
	w := &where{}
	w.maybe("t.id=?", f.ID)
	w.maybe("t.customer_id=?", f.Customer)
	w.maybe("t.deal_id=?", f.Deal)
	w.maybe("t.kind=?", string(f.Kind))
	if f.Owner != nil {
		w.add("t.owner_id=?", *f.Owner)
	}
	if f.Open {
		w.add("t.done_at IS NULL")
	}
	if f.Done {
		w.add("t.done_at IS NOT NULL")
	}
	w.maybe("t.due_at>=?", f.DueFrom)
	w.maybe("t.due_at<?", f.DueTo)
	w.maybe("t.done_at>=?", f.DoneFrom)
	w.maybe("t.done_at<?", f.DoneTo)
	if f.Untold {
		w.add("t.told_at IS NULL AND t.all_day=0")
	}
	return w.within(scope)
}

func (s Store) Tasks(ctx context.Context, f app.TaskFilter, scope app.Scope) ([]app.TaskRow, error) {
	w, order := tasks(f, scope), "t.due_at, t.created_at"
	if f.Done {
		order = "t.done_at DESC"
	}
	return database.All[app.TaskRow](ctx, s.DB, "SELECT "+taskColumns+`,c.name AS customer_name,c.phone AS customer_phone,d.title AS deal_title,d.amount AS deal_amount,d.stage AS deal_stage,d.status AS deal_status,n.outcome,n.body AS result
		FROM crm_tasks t JOIN customers c ON c.id=t.customer_id LEFT JOIN crm_deals d ON d.id=t.deal_id LEFT JOIN crm_notes n ON n.id=t.note_id`+w.String()+" ORDER BY "+order, w.args...)
}
func (s Store) CountTasks(ctx context.Context, f app.TaskFilter, scope app.Scope) (int, error) {
	w := tasks(f, scope)
	n, err := database.One[int](ctx, s.DB, "SELECT count(*) FROM crm_tasks t JOIN customers c ON c.id=t.customer_id"+w.String(), w.args...)
	if err != nil {
		return 0, err
	}
	return *n, nil
}

func (s Store) NextTasks(ctx context.Context, of string) (map[string]domain.Task, error) {
	rows, err := database.All[domain.Task](ctx, s.DB, "SELECT "+taskColumns+" FROM crm_tasks t WHERE t.done_at IS NULL AND t."+of+" IS NOT NULL ORDER BY t.due_at, t.id")
	out := make(map[string]domain.Task, len(rows))
	for _, t := range rows {
		key := t.CustomerID
		if of == "deal_id" {
			key = *t.DealID
		}
		if _, ok := out[key]; !ok {
			out[key] = t
		}
	}
	return out, err
}

func (s Store) SaveTask(ctx context.Context, t domain.Task, isNew bool) error {
	args := []any{t.CustomerID, t.DealID, t.Kind, t.Title, t.Note, t.OwnerID, t.DueAt, t.AllDay, t.RepeatDays, t.ID}
	if isNew {
		return s.exec(ctx, "INSERT INTO crm_tasks(customer_id,deal_id,kind,title,note,owner_id,due_at,all_day,repeat_days,id,plan,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", append(args, t.Plan, t.CreatedAt)...)
	}
	return s.exec(ctx, "UPDATE crm_tasks SET customer_id=?,deal_id=?,kind=?,title=?,note=?,owner_id=?,due_at=?,all_day=?,repeat_days=?,told_at=NULL WHERE id=?", args...)
}
func (s Store) FinishTask(ctx context.Context, id string, at, noteID *string) error {
	return s.exec(ctx, "UPDATE crm_tasks SET done_at=?, note_id=? WHERE id=?", at, noteID, id)
}
func (s Store) DeleteTask(ctx context.Context, id string) error {
	return s.exec(ctx, "DELETE FROM crm_tasks WHERE id=?", id)
}
func (s Store) MarkTold(ctx context.Context, ids []string, at string) error {
	return s.exec(ctx, "UPDATE crm_tasks SET told_at=? WHERE id IN (SELECT value FROM json_each(?))", at, list(ids))
}
func (s Store) PlanRuns(ctx context.Context, customerID, plan string) (bool, error) {
	return database.Exists(ctx, s.DB, "SELECT 1 FROM crm_tasks WHERE customer_id=? AND plan=? AND done_at IS NULL", customerID, plan)
}

// ---------- contact history ----------

const noteColumns = "n.id,n.customer_id,n.deal_id,n.kind,n.outcome,n.body,n.user_id,n.user_name,n.at"

func (s Store) Note(ctx context.Context, id string) (*domain.Note, error) {
	return database.One[domain.Note](ctx, s.DB, "SELECT "+noteColumns+" FROM crm_notes n WHERE n.id=?", id)
}
func (s Store) AddNote(ctx context.Context, n domain.Note) error {
	return s.exec(ctx, "INSERT INTO crm_notes(id,customer_id,deal_id,kind,outcome,body,user_id,user_name,at) VALUES (?,?,?,?,?,?,?,?,?)", n.ID, n.CustomerID, n.DealID, n.Kind, n.Outcome, n.Body, n.UserID, n.UserName, n.At)
}
func (s Store) DeleteNote(ctx context.Context, id string) error {
	if err := s.exec(ctx, "UPDATE crm_tasks SET note_id=NULL WHERE note_id=?", id); err != nil {
		return err
	}
	return s.exec(ctx, "DELETE FROM crm_notes WHERE id=?", id)
}
func (s Store) Touched(ctx context.Context, by, what string) (map[string]string, error) {
	pick := "max(at)"
	if what == "first" {
		pick = "min(at)"
	}
	return byKey[string](ctx, s, "SELECT "+by+" AS key, "+pick+" AS value FROM crm_notes WHERE "+by+" IS NOT NULL AND user_id<>'' GROUP BY "+by)
}
func (s Store) ContactsMade(ctx context.Context, from, to, person string, scope app.Scope) ([]app.ContactCount, error) {
	w := &where{}
	w.add("n.at>=? AND n.at<?", from, to)
	w.maybe("n.user_id=?", person)
	w.within(scope)
	return database.All[app.ContactCount](ctx, s.DB, "SELECT n.user_id,n.user_name,n.kind,count(*) AS n FROM crm_notes n JOIN customers c ON c.id=n.customer_id"+w.String()+" GROUP BY n.user_id, n.kind", w.args...)
}

// ---------- figures ----------

func (s Store) Purchases(ctx context.Context) (map[string]app.Purchases, error) {
	return s.purchases(ctx, "SELECT customer_id, max(occurred_at) AS at, count(*) AS n FROM sales_docs WHERE kind='order' AND status='confirmed' GROUP BY customer_id")
}
func (s Store) Wins(ctx context.Context) (map[string]app.Purchases, error) {
	return s.purchases(ctx, "SELECT customer_id, max(closed_at) AS at, count(*) AS n, sum(amount) AS amount FROM crm_deals WHERE status='won' GROUP BY customer_id")
}
func (s Store) purchases(ctx context.Context, query string) (map[string]app.Purchases, error) {
	rows, err := database.All[app.Purchases](ctx, s.DB, query)
	out := make(map[string]app.Purchases, len(rows))
	for _, r := range rows {
		out[r.CustomerID] = r
	}
	return out, err
}
func (s Store) OpenAmounts(ctx context.Context) (map[string]app.OpenDeals, error) {
	rows, err := database.All[app.OpenDeals](ctx, s.DB, "SELECT customer_id, sum(amount) AS amount, count(*) AS n FROM crm_deals WHERE status='open' GROUP BY customer_id")
	out := make(map[string]app.OpenDeals, len(rows))
	for _, r := range rows {
		out[r.CustomerID] = r
	}
	return out, err
}
func (s Store) Reached(ctx context.Context, from, to string) ([]domain.StageMove, error) {
	return database.All[domain.StageMove](ctx, s.DB, "SELECT l.deal_id,l.to_stage FROM crm_stage_log l JOIN crm_deals d ON d.id=l.deal_id WHERE d.created_at>=? AND d.created_at<?", from, to)
}

func (s Store) Timeline(ctx context.Context, customerID, dealID string) (*app.History, error) {
	h, args := &app.History{}, []any{customerID}
	ofNote, ofMove, ofPaper, orders := "", "", "", ""
	if dealID != "" {
		args = append(args, dealID)
		ofNote, ofMove, ofPaper, orders = " AND n.deal_id=?", " AND d.id=?", " AND s.id IN (SELECT doc_id FROM crm_deal_docs WHERE deal_id=?)", " JOIN sales_docs s ON s.id=r.order_id"
	}
	var err error
	if h.Notes, err = all(ctx, s, h.Notes, "SELECT "+noteColumns+",d.title AS deal_title FROM crm_notes n LEFT JOIN crm_deals d ON d.id=n.deal_id WHERE n.customer_id=?"+ofNote, args); err != nil {
		return nil, err
	}
	if h.Moves, err = all(ctx, s, h.Moves, "SELECT l.id,l.deal_id,l.from_stage,l.to_stage,l.note,l.user_id,l.user_name,l.at,d.title FROM crm_stage_log l JOIN crm_deals d ON d.id=l.deal_id WHERE d.customer_id=?"+ofMove, args); err != nil {
		return nil, err
	}
	if h.Papers, err = all(ctx, s, h.Papers, "SELECT s.id,s.kind,s.number,s.status,s.total,s.occurred_at,s.salesperson FROM sales_docs s WHERE s.customer_id=?"+ofPaper, args); err != nil {
		return nil, err
	}
	h.Money, err = all(ctx, s, h.Money, "SELECT r.id,r.kind,r.number,r.amount,r.method,r.occurred_at FROM receipts r"+orders+" WHERE r.cancelled=0 AND r.customer_id=?"+ofPaper, args)
	return h, err
}

// all reads rows of the same type as the list it is given.
func all[T any](ctx context.Context, s Store, _ []T, query string, args []any) ([]T, error) {
	return database.All[T](ctx, s.DB, query, args...)
}

// ---------- from outside ----------

func (s Store) Received(ctx context.Context, externalID string) (string, bool, error) {
	id, err := database.One[string](ctx, s.DB, "SELECT coalesce(deal_id,'') FROM crm_intake WHERE external_id=?", externalID)
	if id == nil {
		return "", false, err
	}
	return *id, true, nil
}
func (s Store) Receive(ctx context.Context, externalID, dealID, at string) error {
	return s.exec(ctx, "INSERT INTO crm_intake(external_id,deal_id,at) VALUES (?,?,?)", externalID, dealID, at)
}
func (s Store) LastTurns(ctx context.Context) (map[string]string, error) {
	return byKey[string](ctx, s, "SELECT owner_id AS key, max(created_at) AS value FROM crm_deals WHERE via=? GROUP BY owner_id", domain.Intake)
}
