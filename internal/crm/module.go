// Package crm is the domain of looking after customers (chăm sóc khách): opportunities, follow-ups, contact history
// and new customers from outside. It is built on the sales module.
package crm

import (
	"context"
	"net/url"
	"strconv"

	"flintsoftware.vn/flint-crm/internal/crm/app"
	"flintsoftware.vn/flint-crm/internal/crm/domain"
	"flintsoftware.vn/flint-crm/internal/crm/sqlite"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/platform/numbering"
	"flintsoftware.vn/flint-crm/internal/platform/router"
	sales "flintsoftware.vn/flint-crm/internal/sales/app"
	selling "flintsoftware.vn/flint-crm/internal/sales/domain"
)

const Name = "crm"

var (
	Migrations = sqlite.Migrations
	Tables     = sqlite.Tables
)

func New(db *database.DB, cfg *config.Live, numbers numbering.Numbering, shop app.Sales, prices app.Prices, people app.People, asker func(context.Context) app.Viewer) *app.Service {
	return &app.Service{Store: sqlite.Store{DB: db, Numbers: numbers}, People: people, Sales: shop, Prices: prices, Config: cfg, Asker: asker}
}

func page(q url.Values) app.Page {
	offset, _ := strconv.Atoi(q.Get("offset"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	return app.Page{Offset: offset, Limit: limit, All: q.Get("all") != ""}
}
func customerFilter(q url.Values) app.CustomerFilter {
	return app.CustomerFilter{Query: q.Get("q"), Owner: q.Get("owner"), Source: q.Get("source"), Group: q.Get("group"), Tag: q.Get("tag"), Segment: q.Get("segment"), Care: q.Get("care"), Page: page(q)}
}
func dealFilter(q url.Values) app.DealListFilter {
	return app.DealListFilter{State: q.Get("state"), Query: q.Get("q"), Owner: q.Get("owner"), Source: q.Get("source"), Stage: q.Get("stage"), From: q.Get("from"), To: q.Get("to"), Need: q.Get("need"), Page: page(q)}
}

// Routes must come before those of sales, because the CRM adds to its quotes and orders.
func Routes(r *router.Router, s *app.Service, shop *sales.Service) {
	get := func(path string, do func(ctx context.Context, q *router.Request) (any, error)) {
		r.Handle("GET "+path, func(ctx context.Context, q *router.Request) (router.Response, error) { return router.OK(do(ctx, q)) })
	}
	file := func(path, name string, do func(ctx context.Context, q url.Values) (string, error)) {
		r.Handle("GET "+path, func(ctx context.Context, q *router.Request) (router.Response, error) {
			csv, err := do(ctx, q.Query)
			return router.Response{Status: 200, Body: csv, Type: "text/csv; charset=utf-8", Filename: name}, err
		})
	}
	get("/api/crm/today", func(ctx context.Context, q *router.Request) (any, error) { return s.Today(ctx, q.Query.Get("owner")) })
	get("/api/crm/badge", func(ctx context.Context, _ *router.Request) (any, error) { return s.Badge(ctx) })
	get("/api/crm/people", func(ctx context.Context, _ *router.Request) (any, error) { return s.People.Carers(ctx) })
	get("/api/crm/reports", func(ctx context.Context, q *router.Request) (any, error) {
		return s.Report(ctx, q.Query.Get("from"), q.Query.Get("to"), q.Query.Get("owner"))
	})

	get("/api/crm/customers", func(ctx context.Context, q *router.Request) (any, error) {
		return s.Customers(ctx, customerFilter(q.Query))
	})
	get("/api/crm/customers/{id}", func(ctx context.Context, q *router.Request) (any, error) { return s.CustomerDetail(ctx, q.Param("id")) })
	get("/api/crm/duplicates", func(ctx context.Context, _ *router.Request) (any, error) { return s.Duplicates(ctx) })
	file("/api/crm/customers.csv", "customers.csv", func(ctx context.Context, q url.Values) (string, error) { return s.CustomersCSV(ctx, customerFilter(q)) })
	router.Save(r, "/api/crm/customers", s.SaveCustomer)
	r.Handle("POST /api/crm/customers/{id}/claim", func(ctx context.Context, q *router.Request) (router.Response, error) {
		return router.OK(router.IDReply{ID: q.Param("id")}, s.Claim(ctx, q.Param("id")))
	})
	r.Handle("POST /api/crm/customers/{id}/plan", post(200, func(ctx context.Context, id string, in app.PlanInput) (any, error) {
		n, err := s.Plan(ctx, id, in)
		return app.CountReply{Count: n}, err
	}))
	r.Handle("POST /api/crm/assign", post(200, func(ctx context.Context, _ string, in app.AssignInput) (any, error) {
		n, err := s.Assign(ctx, in)
		return app.CountReply{Count: n}, err
	}))
	r.Handle("POST /api/crm/merge", post(200, func(ctx context.Context, _ string, in app.MergeInput) (any, error) {
		id, err := s.Merge(ctx, in)
		return router.IDReply{ID: id}, err
	}))

	get("/api/crm/deals", func(ctx context.Context, q *router.Request) (any, error) { return s.DealList(ctx, dealFilter(q.Query)) })
	get("/api/crm/deals/{id}", func(ctx context.Context, q *router.Request) (any, error) { return s.DealView(ctx, q.Param("id")) })
	get("/api/crm/open-deals/{id}", func(ctx context.Context, q *router.Request) (any, error) { return s.OpenDeals(ctx, q.Param("id")) })
	file("/api/crm/deals.csv", "deals.csv", func(ctx context.Context, q url.Values) (string, error) { return s.DealsCSV(ctx, dealFilter(q)) })
	r.Handle("POST /api/crm/deals", router.Create(func(ctx context.Context, in app.DealInput) (string, error) { return s.SaveDeal(ctx, "", in) }, s.DealView))
	r.Handle("PUT /api/crm/deals/{id}", router.Change(func(ctx context.Context, id string, in app.DealInput) error {
		_, err := s.SaveDeal(ctx, id, in)
		return err
	}, s.DealView))
	r.Handle("POST /api/crm/deals/{id}/move", router.Change(s.MoveDeal, s.DealView))
	remove(r, "/api/crm/deals/{id}", s.DeleteDeal)

	get("/api/crm/tasks", func(ctx context.Context, q *router.Request) (any, error) {
		v := q.Query
		return s.TaskList(ctx, app.TaskListFilter{State: v.Get("state"), From: v.Get("from"), To: v.Get("to"), Query: v.Get("q"), Owner: v.Get("owner"), Kind: domain.Kind(v.Get("kind")), Page: page(v)})
	})
	r.Handle("POST /api/crm/tasks", router.Create(func(ctx context.Context, in app.TaskInput) (string, error) { return s.SaveTask(ctx, "", in) }, s.Task))
	r.Handle("PUT /api/crm/tasks/{id}", router.Change(func(ctx context.Context, id string, in app.TaskInput) error {
		_, err := s.SaveTask(ctx, id, in)
		return err
	}, s.Task))
	r.Handle("POST /api/crm/tasks/{id}/done", post(200, func(ctx context.Context, id string, in app.DoneInput) (any, error) {
		return router.IDReply{ID: id}, s.FinishTask(ctx, id, in)
	}))
	r.Handle("POST /api/crm/tasks/{id}/reopen", router.Change(func(ctx context.Context, id string, _ struct{}) error { return s.ReopenTask(ctx, id) }, s.Task))
	remove(r, "/api/crm/tasks/{id}", s.DeleteTask)
	r.Handle("POST /api/crm/notes", post(201, func(ctx context.Context, _ string, in app.NoteInput) (any, error) {
		id, err := s.WriteNote(ctx, in)
		return router.IDReply{ID: id}, err
	}))
	remove(r, "/api/crm/notes/{id}", s.DeleteNote)
	r.Handle("POST /api/crm/intake", post(201, func(ctx context.Context, _ string, in app.IntakeInput) (any, error) { return s.Receive(ctx, in) }))

	for path, kind := range map[string]selling.Kind{"/api/quotes/{id}": selling.Quote, "/api/orders/{id}": selling.Order} {
		get(path, func(ctx context.Context, q *router.Request) (any, error) {
			paper, err := shop.DocView(ctx, kind, q.Param("id"))
			if err != nil {
				return nil, err
			}
			out := app.PaperView{DocView: paper}
			out.DealID, out.DealTitle, err = s.DealOf(ctx, paper.ID)
			return out, err
		})
	}
}

func post[In any](status int, do func(ctx context.Context, id string, in In) (any, error)) router.Handler {
	return func(ctx context.Context, q *router.Request) (router.Response, error) {
		var in In
		if err := q.Decode(&in); err != nil {
			return router.Response{}, err
		}
		out, err := do(ctx, q.Param("id"), in)
		return router.Response{Status: status, Body: out}, err
	}
}
func remove(r *router.Router, path string, do func(ctx context.Context, id string) error) {
	r.Handle("DELETE "+path, func(ctx context.Context, q *router.Request) (router.Response, error) {
		return router.OK(router.Done, do(ctx, q.Param("id")))
	})
}

var Types = []any{app.CustomerInput{}, app.CustomerList{}, app.CustomerDetail{}, app.DealInput{}, app.MoveInput{}, app.DealList{}, app.DealView{}, app.OpenDeal{}, app.TaskInput{}, app.DoneInput{}, app.TaskList{},
	app.NoteInput{}, app.PlanInput{}, app.AssignInput{}, app.MergeInput{}, app.IntakeInput{}, app.IntakeReply{}, app.IntakeKey{}, app.CountReply{}, app.Duplicates{}, app.Today{}, app.Badge{}, app.Report{}, app.DealLink{}}
var Unions = []any{domain.Statuses, domain.Kinds, domain.Segments}
