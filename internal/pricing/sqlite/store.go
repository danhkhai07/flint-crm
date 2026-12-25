// Package sqlite stores price books in the tables of the JavaScript releases.
package sqlite

import (
	"context"
	"encoding/json"

	"flintsoftware.vn/flint-crm/internal/platform/database"
	"flintsoftware.vn/flint-crm/internal/pricing/domain"
)

var Migrations = []database.Migration{database.SQL(`
	CREATE TABLE IF NOT EXISTS price_books (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, percent REAL NOT NULL DEFAULT 0, groups TEXT NOT NULL DEFAULT '[]', customers TEXT NOT NULL DEFAULT '[]',
		starts TEXT NOT NULL DEFAULT '', ends TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
	CREATE TABLE IF NOT EXISTS price_book_items (
		book_id TEXT NOT NULL REFERENCES price_books(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
		price INTEGER NOT NULL, PRIMARY KEY (book_id, item_id));`)}

var Tables = []string{"price_book_items", "price_books"}

type Store struct{ *database.DB }

func list(ids []string) string {
	raw, _ := json.Marshal(append([]string{}, ids...))
	return string(raw)
}

func (s Store) Books(ctx context.Context) ([]domain.Book, error) {
	books, err := database.All[domain.Book](ctx, s.DB, "SELECT id,name,percent,groups,customers,starts,ends,active,created_at FROM price_books ORDER BY created_at, name")
	if err != nil {
		return nil, err
	}
	at := map[string]int{}
	for i := range books {
		books[i].Prices, at[books[i].ID] = map[string]int64{}, i
	}
	prices, err := database.All[struct {
		BookID string `json:"book_id"`
		ItemID string `json:"item_id"`
		Price  int64  `json:"price"`
	}](ctx, s.DB, "SELECT book_id,item_id,price FROM price_book_items")
	for _, p := range prices {
		books[at[p.BookID]].Prices[p.ItemID] = p.Price
	}
	return books, err
}

func (s Store) SaveBook(ctx context.Context, b domain.Book, isNew, withPrices bool) error {
	args := []any{b.Name, b.Percent, list(b.Groups), list(b.Customers), b.Starts, b.Ends, b.Active, b.ID}
	query := "UPDATE price_books SET name=?,percent=?,groups=?,customers=?,starts=?,ends=?,active=? WHERE id=?"
	if isNew {
		query, args = "INSERT INTO price_books(name,percent,groups,customers,starts,ends,active,id,created_at) VALUES (?,?,?,?,?,?,?,?,?)", append(args, b.CreatedAt)
	}
	if _, err := s.Exec(ctx, query, args...); err != nil || !withPrices {
		return err
	}
	if _, err := s.Exec(ctx, "DELETE FROM price_book_items WHERE book_id=?", b.ID); err != nil {
		return err
	}
	for item, price := range b.Prices {
		if _, err := s.Exec(ctx, "INSERT INTO price_book_items VALUES (?,?,?)", b.ID, item, price); err != nil {
			return err
		}
	}
	return nil
}
func (s Store) DeleteBook(ctx context.Context, id string) error {
	_, err := s.Exec(ctx, "DELETE FROM price_books WHERE id=?", id) // the prices go with it
	return err
}
func (s Store) KnownItems(ctx context.Context, ids []string) (map[string]domain.Item, error) {
	rows, err := database.All[domain.Item](ctx, s.DB, "SELECT id,price FROM items WHERE id IN (SELECT value FROM json_each(?))", list(ids))
	out := map[string]domain.Item{}
	for _, i := range rows {
		out[i.ID] = i
	}
	return out, err
}
func (s Store) KnownCustomers(ctx context.Context, ids []string) ([]domain.Customer, error) {
	return database.All[domain.Customer](ctx, s.DB, "SELECT id,group_id FROM customers WHERE id IN (SELECT value FROM json_each(?)) ORDER BY code", list(ids))
}
