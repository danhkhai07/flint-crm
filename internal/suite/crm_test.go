package suite

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/platform/web"
)

// The CRM together with the sales module, asked as an owner (chu), a manager (ql), two salespeople (an, binh) and a
// cashier (tn).

func caring(t *testing.T) *salesShop {
	t.Helper()
	return staffed(t, openProduct(t, "crm", memory(t), M{"modules": L{"crm", "banhang"}}, nil), [][2]string{{"chu", "owner"}, {"ql", "manager"}, {"an", "sales"}, {"binh", "sales"}, {"tn", "cashier"}})
}

func (s *salesShop) deal(who string, over M) M {
	s.Helper()
	body := M{"customer": M{"name": "Khách của " + who}, "title": "Cần hàng", "amount": 5e6}
	for k, v := range over {
		body[k] = v
	}
	return s.ok(who, "POST", "/api/crm/deals", body)
}

func (s *salesShop) paper(customer any, over M) M {
	body := M{"customer_id": customer, "warehouse_id": s.wh, "lines": L{M{"item_id": s.A, "qty": 2, "unit_price": 100000}}}
	for k, v := range over {
		body[k] = v
	}
	return body
}

func TestDealsAreWonLostAndOpenedAgain(t *testing.T) {
	s := caring(t)
	d := s.deal("an", nil)
	move := "/api/crm/deals/" + d["id"].(string) + "/move"
	s.same("owner", d["owner_id"], s.ids["an"])
	s.ok("an", "POST", move, M{"stage": "talk", "rev": d["rev"]})
	s.no(409, "", "an", "POST", move, M{"stage": "deal", "rev": d["rev"]})
	s.no(400, "", "an", "POST", move, M{"stage": "lost"})
	s.ok("an", "POST", "/api/crm/tasks", M{"deal_id": d["id"], "in_minutes": 60})
	lost := s.ok("an", "POST", move, M{"stage": "lost", "lost_reason": "Giá cao"})
	s.same("follow-ups of a lost deal", len(lost["tasks"].(L)), 0)
	s.same("status", s.ok("an", "POST", move, M{"stage": "talk"})["status"], "open")
	won := s.ok("an", "POST", move, M{"stage": "won", "amount": 7e6})
	s.same("the care plan after a sale", len(won["tasks"].(L)), 3)
	s.ok("an", "POST", move, M{"stage": "deal"})
	s.same("a plan does not run twice", len(s.ok("an", "POST", move, M{"stage": "won"})["tasks"].(L)), 3)
}

func TestQuotesMoveDealsAndOrdersWinThem(t *testing.T) {
	s := caring(t)
	d := s.deal("an", nil)
	page := "/api/crm/deals/" + d["id"].(string)
	q := s.ok("an", "POST", "/api/quotes", s.paper(d["customer_id"], M{"deal_id": d["id"]}))
	s.same("a draft changes nothing", s.ok("an", "GET", page, nil)["stage"], "new")
	s.ok("an", "POST", "/api/quotes/"+q["id"].(string)+"/send", M{})
	sent := s.ok("an", "GET", page, nil)
	s.same("step", sent["stage"], "quote")
	s.same("amount", sent["amount"], 200000)
	o := s.ok("an", "POST", "/api/quotes/"+q["id"].(string)+"/convert", M{})
	s.ok("an", "POST", "/api/orders/"+o["id"].(string)+"/confirm", M{})
	s.same("status", s.ok("an", "GET", page, nil)["status"], "won")
	other := s.deal("an", nil)
	s.no(400, "", "an", "POST", "/api/quotes", s.paper(d["customer_id"], M{"deal_id": other["id"]}))
	s.same("the refused quote is not kept", s.ok("an", "GET", "/api/quotes", nil)["count"], 1)
}

// Without the sales module there are no orders: a quote that the customer agrees to is the sale.
func TestQuotesWinDealsInTheCRMAlone(t *testing.T) {
	s := staffed(t, openProduct(t, "crm", memory(t), nil, nil), [][2]string{{"chu", "owner"}, {"an", "sales"}, {"binh", "sales"}})
	for _, role := range s.ok("chu", "GET", "/api/users", nil)["roles"].(L) {
		if id := role.(M)["id"]; id == "cashier" || id == "stock" {
			t.Fatalf("a role for %s", id)
		}
	}
	s.no(403, "", "an", "POST", "/api/items", M{"name": "Tư vấn", "unit": "Lần", "price": 100000})
	d := s.deal("an", nil)
	page, person := "/api/crm/deals/"+d["id"].(string), "/api/crm/customers/"+d["customer_id"].(string)
	q := "/api/quotes/" + s.ok("an", "POST", "/api/quotes", s.paper(d["customer_id"], M{"deal_id": d["id"], "action": "send"}))["id"].(string)
	s.same("before the answer", s.ok("an", "GET", person, nil)["segment"], "lead")
	s.no(404, "", "binh", "POST", q+"/accept", M{})
	s.same("quote", s.ok("an", "POST", q+"/accept", M{})["status"], "accepted")
	s.no(400, "đã đồng ý", "an", "POST", q+"/accept", M{})
	won := s.ok("an", "GET", page, nil)
	s.same("status", won["status"], "won")
	s.same("amount", won["amount"], 200000)
	bought := s.ok("an", "GET", person, nil)
	s.same("bought", bought["bought"], 200000)
	s.same("segment", bought["segment"], "buying")
	s.same("month", s.ok("an", "GET", "/api/crm/today", nil)["won_amount"], 200000)

	s.same("opened again", s.ok("an", "POST", q+"/reopen", M{})["status"], "sent")
	s.no(400, "", "an", "POST", q+"/reopen", M{})
	s.same("its deal is open again", s.ok("an", "GET", page, nil)["status"], "open")
	s.same("nothing won this month", s.ok("an", "GET", "/api/crm/today", nil)["won_amount"], 0)
	s.ok("an", "POST", q+"/accept", M{})

	loose := "/api/quotes/" + s.ok("an", "POST", "/api/quotes", s.paper(d["customer_id"], nil))["id"].(string)
	s.ok("an", "POST", loose+"/accept", M{})
	s.same("a quote nobody made a deal for counts too", s.ok("an", "GET", "/api/crm/today", nil)["won_amount"], 400000)
	s.same("won deals", s.ok("an", "GET", person, nil)["order_count"], 2)
}

func TestSalespeopleMeetTheirOwnCustomers(t *testing.T) {
	s := caring(t)
	mine, other := s.deal("an", nil), s.deal("binh", M{"customer": M{"name": "Của Bình", "phone": "0912 000 111"}})
	order := s.ok("chu", "POST", "/api/orders", s.paper(other["customer_id"], M{"action": "deliver", "pay": M{"amount": 100000}}))
	quote := s.ok("chu", "POST", "/api/quotes", s.paper(other["customer_id"], nil))
	id := func(m M, key string) string { return m[key].(string) }
	for _, page := range []string{"/api/crm/deals/" + id(other, "id"), "/api/crm/customers/" + id(other, "customer_id"), "/api/customers/" + id(other, "customer_id"), "/api/quotes/" + id(quote, "id"), "/api/orders/" + id(order, "id")} {
		s.no(404, "", "an", "GET", page, M{})
	}
	s.no(404, "", "an", "POST", "/api/quotes/"+id(quote, "id")+"/convert", M{})
	s.no(404, "", "an", "POST", "/api/orders", s.paper(other["customer_id"], nil))
	s.no(404, "", "an", "PUT", "/api/customers/"+id(other, "customer_id"), M{"name": "x"})
	s.no(403, "", "an", "GET", "/api/orders.csv", M{})
	s.no(403, "", "tn", "GET", "/api/crm/today", M{})
	for _, page := range []string{"/api/quotes", "/api/orders", "/api/receipts"} {
		s.same(page, s.ok("an", "GET", page, nil)["count"], 0)
	}
	_, twin := s.ask("an", "POST", "/api/crm/customers", M{"name": "Trùng", "phone": "+84912000111"})
	if text, _ := twin.(M)["error"].(string); !strings.Contains(text, "binh đang phụ trách") {
		t.Fatalf("a twin must say who has the customer: %v", twin)
	}
	s.ok("ql", "POST", "/api/crm/assign", M{"ids": L{mine["customer_id"]}, "owner_id": s.ids["binh"]})
	s.no(404, "", "an", "GET", "/api/crm/deals/"+id(mine, "id"), M{})
}

// In the JavaScript releases this was refused: the finished follow-up was all that tied the person to the customer.
func TestNextDateAfterTheOnlyFollowUp(t *testing.T) {
	s := caring(t)
	c := s.ok("chu", "POST", "/api/crm/customers", M{"name": "Của chủ", "owner_id": s.ids["ql"]})
	f := s.ok("chu", "POST", "/api/crm/tasks", M{"customer_id": c["id"], "owner_id": s.ids["an"], "in_minutes": 5})
	s.ok("an", "POST", "/api/crm/tasks/"+f["id"].(string)+"/done", M{"outcome": "Hẹn gọi lại", "next": M{"in_minutes": 30}})
	s.same("follow-ups", s.ok("an", "GET", "/api/crm/tasks", nil)["count"], 1)
}

func TestTwoEntriesOfOneCustomer(t *testing.T) {
	s := caring(t)
	a := s.ok("chu", "POST", "/api/crm/customers", M{"name": "Mai", "phone": "0912000111", "tags": L{"VIP"}})["id"]
	b := s.ok("chu", "POST", "/api/crm/customers", M{"name": "Chị Mai", "phone": "0912 000 111", "same_phone": true, "email": "mai@x.vn"})["id"]
	s.same("twins", len(s.list("chu", "/api/crm/duplicates")), 1)
	for _, id := range []any{a, b} {
		s.ok("chu", "POST", "/api/orders", s.paper(id, M{"action": "deliver"}))
	}
	s.ok("chu", "POST", "/api/crm/merge", M{"keep": a, "drop": b})
	c := s.ok("chu", "GET", "/api/crm/customers/"+a.(string), nil)
	s.same("debt", c["receivable"], 400000)
	s.same("email", c["email"], "mai@x.vn")
	if broken, err := database.All[string](context.Background(), s.DB, "SELECT \"table\" FROM pragma_foreign_key_check"); err != nil || len(broken) > 0 {
		t.Fatal(broken, err)
	}
}

func TestStepsInUseStay(t *testing.T) {
	s := caring(t)
	s.deal("an", nil)
	steps := s.Config.Get().Pipeline
	s.no(400, "", "chu", "PUT", "/api/settings", M{"pipeline": steps[1:]})
	s.no(400, "", "chu", "PUT", "/api/settings", M{"pipeline": L{M{"id": "won", "label": "x", "chance": 1}, M{"id": "a", "label": "a", "chance": 1}}})
	s.ok("chu", "PUT", "/api/settings", M{"pipeline": append(L{M{"id": "new", "label": "Khách mới", "chance": 10, "days": 2, "auto": ""}}, M{"id": "talk", "label": "Trao đổi", "chance": 20, "days": 0})})
	s.same("label", s.Config.Get().Pipeline[0].Label, "Khách mới")
}

func TestCustomersFromOutside(t *testing.T) {
	s := caring(t)
	server := httptest.NewServer(&web.Server{Config: s.Config, Answer: s.Answer, Public: s.CRM.Knock})
	defer server.Close()
	send := func(method, target, key, body string) (int, string, http.Header) {
		r, _ := http.NewRequest(method, server.URL+target, strings.NewReader(body))
		r.Header.Set("Origin", "https://site.example")
		if key != "" {
			r.Header.Set("X-Intake-Key", key)
		}
		res, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		text, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(text), res.Header
	}
	expect := func(status int, text, method, target, key, body string) {
		t.Helper()
		if got, said, _ := send(method, target, key, body); got != status || !strings.Contains(said, text) {
			t.Fatalf("%s %s: %d %s", method, target, got, said)
		}
	}
	expect(401, "", "POST", "/api/crm/intake", "x", `{"phone":"0912000111"}`) // no key has been made yet
	s.no(403, "", "an", "GET", "/api/crm/intake-key", M{})
	key := s.ok("chu", "POST", "/api/crm/intake-key", M{})["key"].(string)
	expect(204, "", "OPTIONS", "/api/crm/intake", "", "")
	expect(405, "Chỉ nhận POST", "GET", "/api/crm/intake", key, "")
	expect(403, "", "POST", "/api/crm/intake", "", `{"phone":"0912000111"}`)
	expect(400, "", "POST", "/api/crm/intake", key, `{"name":"Không số"}`)
	expect(413, "", "POST", "/api/crm/intake", key, `{"name":"`+strings.Repeat("a", 40_000)+`"}`)
	expect(201, `"repeated":false`, "POST", "/api/crm/intake", key, `{"name":"Lan","phone":"0912000111","external_id":7,"need":"Cần 10 cái","source":"Facebook"}`)
	status, said, header := send("POST", "/api/crm/intake?key="+key, "", `{"phone":"0912 000 111","need":"Gọi em nhé"}`)
	if status != 201 || !strings.Contains(said, `"repeated":true`) || header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal(status, said, header)
	}
	s.same("one deal", s.ok("chu", "GET", "/api/crm/deals", nil)["count"], 1)
	if len(s.events) == 0 || s.events[len(s.events)-1].Type != "lead.received" {
		t.Fatal("other programs were not told")
	}
	for range 60 {
		send("POST", "/api/crm/intake", key, `{}`)
	}
	expect(429, "", "POST", "/api/crm/intake", key, `{"phone":"0912000222"}`)
	if me := s.ok("chu", "GET", "/api/me", nil); strings.Contains(strings.ToLower(marshal(t, me)), "intakekey") {
		t.Fatal("the key is sent to the screens")
	}
}

func TestRemindersAreToldOnce(t *testing.T) {
	s := caring(t)
	d := s.deal("an", nil)
	s.ok("an", "POST", "/api/crm/tasks", M{"deal_id": d["id"], "title": "Gọi ngay", "in_minutes": 0})
	time.Sleep(2 * time.Millisecond)
	told := len(s.events)
	for range 2 {
		if err := s.CRM.Remind(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	s.same("reminders", len(s.events)-told, 1)
	s.same("ringing", len(s.ok("an", "GET", "/api/crm/badge", nil)["ring"].(L)), 1)
}

func TestCRMDemo(t *testing.T) {
	seed, err := os.ReadFile("../../configs/crm/demo.json")
	if err != nil {
		t.Fatal(err)
	}
	app := openProduct(t, "crm", memory(t), nil, seed)
	s := &salesShop{T: t, Suite: app, ids: map[string]string{"owner": "demo-owner", "manager": "demo-manager", "sales": "demo-sales"}}
	look := func() (deals any) {
		for who := range s.ids {
			today := s.ok(who, "GET", "/api/crm/today", nil)
			if len(today["tasks"].(L)) == 0 || len(today["pipeline"].(L)) == 0 {
				t.Fatalf("an empty day for %s", who)
			}
			for _, d := range s.ok(who, "GET", "/api/crm/deals", nil)["rows"].(L) {
				s.ok(who, "GET", "/api/crm/deals/"+d.(M)["id"].(string), nil)
			}
			for _, page := range []string{"tasks", "customers", "reports", "badge"} {
				s.ok(who, "GET", "/api/crm/"+page, nil)
			}
		}
		return s.ok("owner", "GET", "/api/crm/deals?state=all", nil)["count"]
	}
	before := look()
	s.ok("owner", "POST", "/api/demo/reset", M{})
	s.same("deals after loading again", look(), before)
}
