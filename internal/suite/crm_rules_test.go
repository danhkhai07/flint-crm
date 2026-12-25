package suite

import (
	"strings"
	"testing"
)

func TestMergedCustomerKeepsPricesDebtAndLimit(t *testing.T) {
	s := caring(t)
	a := s.ok("chu", "POST", "/api/customers", M{"name": "Mai", "opening_receivable": 30000, "credit_limit": 100, "group_id": "dealer"})["id"].(string)
	b := s.ok("chu", "POST", "/api/customers", M{"name": "Mai 2", "opening_receivable": 20000, "credit_limit": 500})["id"].(string)
	book := s.ok("chu", "POST", "/api/price-books", M{"name": "Riêng", "percent": -50, "customers": L{b}})["id"]
	s.ok("chu", "POST", "/api/receipts", M{"customer_id": b, "amount": 5000})
	s.ok("chu", "POST", "/api/crm/merge", M{"keep": a, "drop": b})
	c := s.ok("chu", "GET", "/api/customers/"+a, nil)
	s.same("receivable", c["receivable"], 45000)
	s.same("limit", c["credit_limit"], 500)
	s.same("group", c["group_id"], "dealer")
	for _, x := range s.list("chu", "/api/price-books") {
		if x.(M)["id"] == book {
			s.same("price book", x.(M)["customers"], L{a})
		}
	}
	s.no(404, "", "chu", "GET", "/api/customers/"+b, nil)
}

// What a salesperson may not open, they may not reach in another way.
func TestNoWayAroundTheFence(t *testing.T) {
	s := caring(t)
	other := s.deal("binh", M{"customer": M{"name": "Khách Bí Mật", "phone": "0912000111"}})
	mine := s.deal("an", nil)
	cid := other["customer_id"].(string)
	o := s.ok("chu", "POST", "/api/orders", s.paper(cid, M{"action": "deliver", "pay": M{"amount": 100000}}))
	task := s.ok("binh", "POST", "/api/crm/tasks", M{"customer_id": cid, "in_minutes": 5})
	note := s.ok("binh", "POST", "/api/crm/notes", M{"customer_id": cid, "body": "bí mật"})
	myQuote := s.ok("an", "POST", "/api/quotes", s.paper(mine["customer_id"], nil))
	id := func(m M) string { return m["id"].(string) }
	for _, x := range []struct {
		method, path string
		body         M
	}{
		{"GET", "/api/crm/open-deals/" + cid, nil},
		{"PUT", "/api/crm/tasks/" + id(task), M{"title": "x"}},
		{"POST", "/api/crm/tasks/" + id(task) + "/done", M{}},
		{"DELETE", "/api/crm/tasks/" + id(task), M{}},
		{"DELETE", "/api/crm/notes/" + id(note), M{}},
		{"POST", "/api/crm/notes", M{"customer_id": cid, "body": "x"}},
		{"POST", "/api/crm/deals", M{"customer_id": cid, "title": "x"}},
		{"POST", "/api/crm/customers/" + cid + "/claim", M{}},
		{"POST", "/api/crm/customers/" + cid + "/plan", M{"plan": "x"}},
		{"PUT", "/api/quotes/" + id(myQuote), s.paper(cid, nil)},
		{"POST", "/api/receipts", M{"customer_id": cid, "amount": 5}},
		{"POST", "/api/orders/" + id(o) + "/confirm", M{}},
		{"POST", "/api/shipments", M{"order_id": o["id"], "recipient": "x", "phone": "1", "address": "x"}},
	} {
		s.no(404, "", "an", x.method, x.path, x.body)
	}
	for _, p := range []string{"/api/customers", "/api/orders", "/api/quotes", "/api/receipts", "/api/shipments", "/api/returns", "/api/crm/customers", "/api/crm/deals?state=all", "/api/crm/tasks", "/api/crm/today", "/api/crm/reports", "/api/items/" + s.A, "/api/sales/stock", "/api/price-books"} {
		status, seen := s.ask("an", "GET", p, nil)
		if status == 200 {
			s.hides(p, seen, "Khách Bí Mật", cid)
		}
	}
}

func TestSellerCannotGiveMoreTimeToPay(t *testing.T) {
	s := caring(t)
	d := s.deal("an", nil)
	s.no(403, `"need":"customers"`, "an", "PUT", "/api/customers/"+d["customer_id"].(string), M{"name": "x", "term_days": 90})
}

func TestCancelledOrderDoesNotWinTheDeal(t *testing.T) {
	s := caring(t)
	d := s.deal("an", nil)
	page := "/api/crm/deals/" + d["id"].(string)
	won := func(want string, amount int) {
		t.Helper()
		s.same("deal", s.ok("an", "GET", page, nil)["status"], want)
		s.same("month", s.ok("chu", "GET", "/api/crm/today", nil)["won_amount"], amount)
	}
	o := "/api/orders/" + s.ok("chu", "POST", "/api/orders", s.paper(d["customer_id"], M{"deal_id": d["id"], "action": "confirm"}))["id"].(string)
	won("won", 200000)
	s.ok("chu", "POST", o+"/reopen", M{})
	won("open", 0)
	s.ok("chu", "POST", o+"/confirm", M{})
	won("won", 200000)
	s.ok("chu", "POST", o+"/cancel", M{"reason": "x"})
	won("open", 0)
}

func (s *salesShop) hides(where string, seen any, words ...string) {
	s.Helper()
	for _, w := range words {
		if text := marshal(s.T, seen); strings.Contains(text, w) {
			s.Errorf("%s tells about %s: %.900s", where, w, text)
		}
	}
}

func TestReceiptPaysOnlyWithTheRightInTheCRM(t *testing.T) {
	s := staffed(t, openProduct(t, "crm", memory(t), M{"modules": L{"crm", "banhang"}}, nil), [][2]string{{"chu", "owner"}, {"kho", "stock"}})
	supplier := s.list("chu", "/api/suppliers")[0].(M)["id"]
	other := s.ok("chu", "POST", "/api/suppliers", M{"name": "Nguồn khác"})["id"]
	body := func(paid any, from any, complete bool) M {
		return M{"type": "receipt", "warehouse_id": s.wh, "supplier_id": from, "paid": paid, "complete": complete, "lines": L{M{"item_id": s.A, "qty": 1, "unit_cost": 5000}}}
	}
	s.no(403, "", "kho", "POST", "/api/documents", body(5000, supplier, true))
	s.no(403, "", "kho", "POST", "/api/documents", body("5000", supplier, false))
	s.ok("kho", "POST", "/api/documents", body(0, supplier, true))
	page := "/api/documents/" + s.ok("chu", "POST", "/api/documents", body(3000, supplier, false))["id"].(string)
	s.no(403, "", "kho", "PUT", page, body(4000, supplier, false))
	s.no(403, "", "kho", "PUT", page, body(3000, other, false))
	s.ok("kho", "PUT", page, body(3000, supplier, true))
	s.same("paid", s.ok("chu", "GET", page, nil)["paid"], 3000)
}
