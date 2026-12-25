// Package sqlite stores the CRM in tables beside those of the sales module. They are the tables of the JavaScript
// releases, so a client's existing file opens as it is.
package sqlite

import "flintsoftware.vn/flint-crm/internal/platform/database"

var Migrations = []database.Migration{database.SQL(`
	CREATE TABLE IF NOT EXISTS crm_profiles (
		customer_id TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE, owner_id TEXT NOT NULL DEFAULT '',
		source TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', birthday TEXT NOT NULL DEFAULT '');
	CREATE INDEX IF NOT EXISTS crm_profiles_owner ON crm_profiles(owner_id);
	CREATE TABLE IF NOT EXISTS crm_contacts (
		id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
		name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '');
	CREATE INDEX IF NOT EXISTS crm_contacts_customer ON crm_contacts(customer_id);
	CREATE TABLE IF NOT EXISTS crm_deals (
		id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, title TEXT NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id),
		stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost')), owner_id TEXT NOT NULL DEFAULT '',
		amount INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '', expected_day TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
		lost_reason TEXT NOT NULL DEFAULT '', via TEXT NOT NULL DEFAULT '', stage_at TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT, rev INTEGER NOT NULL DEFAULT 1);
	CREATE INDEX IF NOT EXISTS crm_deals_status ON crm_deals(status, stage);
	CREATE INDEX IF NOT EXISTS crm_deals_customer ON crm_deals(customer_id);
	CREATE TABLE IF NOT EXISTS crm_stage_log (
		id INTEGER PRIMARY KEY AUTOINCREMENT, deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
		from_stage TEXT NOT NULL DEFAULT '', to_stage TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
	CREATE INDEX IF NOT EXISTS crm_stage_log_deal ON crm_stage_log(deal_id);
	CREATE TABLE IF NOT EXISTS crm_deal_docs (
		doc_id TEXT PRIMARY KEY REFERENCES sales_docs(id) ON DELETE CASCADE, deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE);
	CREATE INDEX IF NOT EXISTS crm_deal_docs_deal ON crm_deal_docs(deal_id);
	CREATE TABLE IF NOT EXISTS crm_tasks (
		id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), deal_id TEXT REFERENCES crm_deals(id) ON DELETE SET NULL,
		kind TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', owner_id TEXT NOT NULL DEFAULT '', due_at TEXT NOT NULL, all_day INTEGER NOT NULL DEFAULT 0,
		repeat_days INTEGER NOT NULL DEFAULT 0, plan TEXT NOT NULL DEFAULT '', done_at TEXT, note_id TEXT, told_at TEXT, created_at TEXT NOT NULL);
	CREATE INDEX IF NOT EXISTS crm_tasks_open ON crm_tasks(due_at) WHERE done_at IS NULL;
	CREATE INDEX IF NOT EXISTS crm_tasks_customer ON crm_tasks(customer_id);
	CREATE TABLE IF NOT EXISTS crm_notes (
		id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), deal_id TEXT REFERENCES crm_deals(id) ON DELETE SET NULL,
		kind TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
	CREATE INDEX IF NOT EXISTS crm_notes_customer ON crm_notes(customer_id, at DESC);
	CREATE TABLE IF NOT EXISTS crm_intake (external_id TEXT PRIMARY KEY, deal_id TEXT, at TEXT NOT NULL);`),
	database.SQL("CREATE INDEX IF NOT EXISTS crm_tasks_deal ON crm_tasks(deal_id); CREATE INDEX IF NOT EXISTS crm_notes_deal ON crm_notes(deal_id);")}

// Tables in the order they can be emptied for the demo.
var Tables = []string{"crm_intake", "crm_deal_docs", "crm_stage_log", "crm_tasks", "crm_notes", "crm_deals", "crm_contacts", "crm_profiles"}
