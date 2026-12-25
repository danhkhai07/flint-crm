package suite

import (
	"slices"

	"flintsoftware.vn/flint-crm/internal/access"
	"flintsoftware.vn/flint-crm/internal/crm"
	"flintsoftware.vn/flint-crm/internal/delivery"
	"flintsoftware.vn/flint-crm/internal/importing"
	"flintsoftware.vn/flint-crm/internal/inventory"
	"flintsoftware.vn/flint-crm/internal/platform/config"
	"flintsoftware.vn/flint-crm/internal/platform/router"
	"flintsoftware.vn/flint-crm/internal/pricing"
	"flintsoftware.vn/flint-crm/internal/purchasing"
	"flintsoftware.vn/flint-crm/internal/sales"
	"flintsoftware.vn/flint-crm/internal/shifts"
)

// Types are the structs of the API that the web app gets as TypeScript, Unions the texts with a fixed set of values.
var Types = slices.Concat([]any{config.App{}, router.IDReply{}, router.DoneReply{}, router.ErrorReply{}},
	inventory.Types, purchasing.Types, sales.Types, delivery.Types, pricing.Types, shifts.Types, importing.Types, access.Types, crm.Types)
var Unions = slices.Concat([]any{config.AuthModes}, inventory.Unions, sales.Unions, delivery.Unions, crm.Unions)
