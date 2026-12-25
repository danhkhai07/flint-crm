// Made by "make types" from the Go code. Do not edit.

/** A number as a form sends it: typed text, a number or nothing. */
export type NumberInput = number | string | null;

export type AuthMode = 'open' | 'password' | 'own' | 'host' | 'demo';

export type DocumentType = 'receipt' | 'issue' | 'transfer' | 'count' | 'supplier_return';

export type Status = 'draft' | 'completed' | 'cancelled';

export type Stage = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'confirmed' | 'partial' | 'delivered' | 'cancelled';

export type Payment = 'paid' | 'partial' | 'unpaid';

export type DeliveryStatus = 'pending' | 'handed' | 'shipping' | 'delivered' | 'failed' | 'returned' | 'cancelled';

export type CrmStatus = 'open' | 'won' | 'lost';

export type Kind = 'call' | 'message' | 'meeting' | 'email' | 'other' | 'note';

export type Segment = 'lead' | 'buying' | 'sleeping';

export interface App {
  modules: string[];
  accounts: boolean;
  brand: Brand;
  labels: Labels;
  currency: Currency;
  quantityDecimals: number;
  utcOffsetMinutes: number;
  units: string[];
  numbering: Record<string, string>;
  issueReasons: Option[];
  paymentMethods: string[];
  itemFields: Option[];
  allowNegativeStock: boolean;
  company: Company;
  layout: string;
  customerGroups: Group[];
  walkInCustomer: string;
  categoryIcons: Record<string, string>;
  salespeople: string[];
  channels: string[];
  returnReasons: string[];
  failedDeliveryReason: string;
  carriers: string[];
  priceRounding: number;
  taxRates: number[];
  defaultTaxRate: number;
  defaultTermDays: number;
  quoteValidDays: number;
  quoteTerms: string;
  creditLimit: string;
  showProfit: boolean;
  warehousePages: boolean;
  saleIssueReason: string;
  transferMethod: string;
  transfer: Transfer;
  shifts: string;
  salesPages: boolean;
  pos: boolean;
  pipeline: ConfigStage[];
  sources: string[];
  lostReasons: string[];
  outcomes: string[];
  tags: string[];
  sleepDays: number;
  carePlans: CarePlan[];
  templates: Template[];
  intake: Intake;
  vehicleTypes: VehicleType[];
  makes: Make[];
  bays: string[];
  technicians: string[];
  advisers: string[];
  commission: number;
  origins: string[];
  repairIssueReason: string;
  remindDays: number;
  openFrom: number;
  openTo: number;
  deliverTerms: string;
  booking: Booking;
  demo: DemoFlags;
  roles: Option[];
  auth: Auth;
  user: Person | null;
  backups: boolean;
  staff: string[];
  people: Carer[];
  seesAll: boolean;
  version: string;
}

export interface IDReply {
  id: string;
}

export interface DoneReply {
  ok: boolean;
}

export interface ErrorReply {
  error: string;
  need?: string;
  twin?: string;
}

export interface WarehouseInput {
  code?: string;
  name: string;
  address?: string;
  active?: boolean;
}

export interface WarehouseView {
  id: string;
  code: string;
  name: string;
  address: string;
  active: boolean;
  stock_value: number;
  sku_count: number;
}

export interface ItemInput {
  code?: string;
  name: string;
  unit: string;
  category?: string;
  barcode?: string;
  cost?: NumberInput;
  price?: NumberInput;
  min_stock?: NumberInput;
  fields?: Record<string, unknown>;
  note?: string;
  active?: boolean;
}

export interface PictureInput {
  data: string;
}

export interface ItemView {
  id: string;
  code: string;
  name: string;
  unit: string;
  barcode: string;
  cost: number;
  price: number;
  min_stock: number;
  fields: Record<string, string>;
  note: string;
  active: boolean;
  category: string | null;
  on_hand: number;
  image?: string;
}

export interface ItemDetail {
  id: string;
  code: string;
  name: string;
  unit: string;
  barcode: string;
  cost: number;
  price: number;
  min_stock: number;
  fields: Record<string, string>;
  note: string;
  active: boolean;
  category: string | null;
  on_hand: number;
  image?: string;
  balances: Balance[];
  ledger: LedgerEntry[];
}

export interface StockRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  cost: number;
  price: number;
  min_stock: number;
  category: string | null;
  qty: number;
  value: number;
  low: boolean;
  per_warehouse: Record<string, number>;
  image?: string;
}

export interface DocumentInput {
  type?: DocumentType;
  warehouse_id: string;
  to_warehouse_id?: string;
  supplier_id?: string;
  reason?: string;
  note?: string;
  ref?: string;
  occurred_at?: string;
  discount?: NumberInput;
  paid?: NumberInput;
  lines: LineInput[];
  complete?: boolean;
}

export interface DocumentRow {
  id: string;
  type: DocumentType;
  number: string;
  status: Status;
  reason: string;
  note: string;
  ref: string;
  occurred_at: string;
  total: number;
  paid: number;
  warehouse_name: string;
  to_warehouse_name: string | null;
  supplier_name: string | null;
  line_count: number;
  total_qty: number;
}

export interface DocumentView {
  id: string;
  type: DocumentType;
  number: string;
  status: Status;
  warehouse_id: string;
  to_warehouse_id: string | null;
  supplier_id: string | null;
  reason: string;
  note: string;
  ref: string;
  occurred_at: string;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  warehouse_name: string;
  to_warehouse_name: string | null;
  supplier_name: string | null;
  supplier_code: string | null;
  lines: DocumentLine[];
}

export interface Overview {
  stock_value: number;
  stock_qty: number;
  sku_total: number;
  sku_low: number;
  sku_out: number;
  payable: number;
  drafts: number;
  flows: Flow[];
  top: TopItem[];
  low: StockRow[];
  recent: DocumentRow[];
  warehouses: WarehouseView[];
}

export interface SupplierInput {
  code?: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  tax_code?: string;
  address?: string;
  note?: string;
  opening_payable?: NumberInput;
  active?: boolean;
}

export interface SupplierView {
  id: string;
  code: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  tax_code: string;
  address: string;
  note: string;
  opening_payable: number;
  active: boolean;
  created_at: string;
  payable: number;
  purchased: number;
  last_activity: string | null;
}

export interface SupplierDetail {
  id: string;
  code: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  tax_code: string;
  address: string;
  note: string;
  opening_payable: number;
  active: boolean;
  created_at: string;
  payable: number;
  purchased: number;
  last_activity: string | null;
  documents: DocumentRow[];
  payments: PaymentView[];
}

export interface PaymentInput {
  amount: NumberInput;
  method?: string;
  note?: string;
}

export interface PaymentView {
  id: string;
  supplier_id: string;
  document_id: string | null;
  amount: number;
  method: string;
  note: string;
  occurred_at: string;
  cancelled: boolean;
  number: string | null;
}

export interface CustomerInput {
  code?: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  tax_code?: string;
  address?: string;
  group_id?: string;
  note?: string;
  opening_receivable?: NumberInput;
  credit_limit?: NumberInput;
  term_days?: NumberInput;
  active?: boolean;
}

export interface CustomerRow {
  id: string;
  code: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  tax_code: string;
  address: string;
  group_id: string;
  note: string;
  opening_receivable: number;
  credit_limit: number;
  term_days: number;
  active: boolean;
  created_at: string;
  group: string;
  receivable: number;
  credit: number;
  deposits: number;
  aging: Aging;
  overdue: number;
  late_days: number;
  billed: number;
  order_count: number;
  last_activity: string | null;
}

export interface CustomerDetail {
  id: string;
  code: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  tax_code: string;
  address: string;
  group_id: string;
  note: string;
  opening_receivable: number;
  credit_limit: number;
  term_days: number;
  active: boolean;
  created_at: string;
  group: string;
  receivable: number;
  credit: number;
  deposits: number;
  aging: Aging;
  overdue: number;
  late_days: number;
  billed: number;
  order_count: number;
  last_activity: string | null;
  orders: DocRow[];
  quotes: DocRow[];
  receipts: ReceiptRow[];
  statement: Movement[];
}

export interface DocInput {
  customer_id: string;
  warehouse_id: string;
  salesperson?: string;
  channel?: string;
  address?: string;
  note?: string;
  occurred_at?: string;
  valid_until?: string;
  expected_at?: string;
  term_days?: NumberInput;
  discount?: NumberInput;
  tax_rate?: NumberInput;
  fee?: NumberInput;
  book_id?: string;
  rev?: NumberInput;
  lines: SalesLineInput[];
  action?: string;
  delivered_at?: string;
  pay?: Pay[];
  ship?: DeliveryInput;
}

export interface DocList {
  stages: Record<string, number>;
  count: number;
  total: number;
  outstanding: number;
  rows: DocRow[];
}

export interface DocView {
  id: string;
  kind: string;
  number: string;
  status: string;
  customer_id: string;
  warehouse_id: string | null;
  quote_id: string | null;
  salesperson: string;
  channel: string;
  address: string;
  note: string;
  occurred_at: string;
  valid_until: string;
  expected_at: string;
  term_days: number;
  subtotal: number;
  discount: number;
  tax_rate: number;
  tax: number;
  fee: number;
  total: number;
  reason: string;
  created_at: string;
  closed_at: string | null;
  picking: string;
  book_id: string;
  rev: number;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  warehouse_name: string | null;
  stage: Stage;
  payment?: Payment;
  late_days: number;
  returned?: string;
  billed: number;
  paid: number;
  outstanding: number;
  due: string;
  remaining: number;
  revenue: number;
  cost: number;
  returned_total: number;
  net: number;
  goods: Picture[];
  line_count: number;
  customer: CustomerRow;
  lines: DocLine[];
  deliveries?: DeliveryView[];
  receipts?: Receipt[];
  returns?: ReturnRef[];
  shipments?: Shipment[];
  quote: DocRef | null;
  orders?: DocRef[];
}

export interface DeliverInput {
  warehouse_id?: string;
  occurred_at?: string;
  note?: string;
  lines?: QtyInput[];
}

export interface ReasonInput {
  reason?: string;
}

export interface PickInput {
  state: string;
}

export interface ReturnInput {
  order_id: string;
  warehouse_id?: string;
  reason: string;
  note?: string;
  deduction?: NumberInput;
  deduction_note?: string;
  salesperson?: string;
  occurred_at?: string;
  lines: QtyInput[];
  refund?: RefundInput;
}

export interface ReturnList {
  count: number;
  total: number;
  pending: number;
  rows: ReturnRow[];
}

export interface ReturnView {
  id: string;
  number: string;
  order_id: string;
  warehouse_id: string;
  reason: string;
  note: string;
  goods: number;
  tax: number;
  deduction: number;
  deduction_note: string;
  total: number;
  debt_offset: number;
  salesperson: string;
  occurred_at: string;
  cancelled: boolean;
  created_at: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  warehouse_name: string;
  refunded: number;
  qty: number;
  pending: number;
  lines: ReturnLineView[];
  receipts: Receipt[];
}

export interface ReceiptInput {
  kind?: string;
  customer_id: string;
  order_id?: string;
  return_id?: string;
  amount: NumberInput;
  method?: string;
  note?: string;
  occurred_at?: string;
}

export interface ReceiptList {
  count: number;
  collected: number;
  refunded: number;
  rows: ReceiptRow[];
}

export interface Sellable {
  id: string;
  code: string;
  name: string;
  unit: string;
  cost: number;
  price: number;
  min_stock: number;
  category: string | null;
  qty: number;
  value: number;
  low: boolean;
  per_warehouse: Record<string, number>;
  barcode: string;
  image: string;
  sold: number;
  reserved: number;
  available: number;
}

export interface SalesItemDetail {
  id: string;
  code: string;
  name: string;
  unit: string;
  barcode: string;
  cost: number;
  price: number;
  min_stock: number;
  fields: Record<string, string>;
  note: string;
  active: boolean;
  category: string | null;
  on_hand: number;
  image?: string;
  balances: unknown;
  ledger: SalesLedgerEntry[];
}

export interface SalesDocumentView {
  id: string;
  type: DocumentType;
  number: string;
  status: Status;
  warehouse_id: string;
  to_warehouse_id: string | null;
  supplier_id: string | null;
  reason: string;
  note: string;
  ref: string;
  occurred_at: string;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  warehouse_name: string;
  to_warehouse_name: string | null;
  supplier_name: string | null;
  supplier_code: string | null;
  lines: DocumentLine[];
  order: DocRef | null;
}

export interface SalesOverview {
  unused: boolean;
  has_items: boolean;
  revenue: number;
  profit: number;
  revenue_before: number;
  collected: number;
  receivable: number;
  overdue: number;
  to_deliver: DocRow[];
  shipping: Shipment[];
  open_quotes: number;
  open_quotes_value: number;
  flows: DayFlow[];
  late: LateCustomer[];
  top_customers: TopCustomer[];
  top_items: SalesTopItem[];
  recent: DocRow[];
  today: string;
}

export interface DeliveryInput {
  order_id?: string;
  recipient: string;
  phone: string;
  address: string;
  carrier?: string;
  tracking?: string;
  packages?: NumberInput;
  cost?: NumberInput;
  cod?: NumberInput;
  note?: string;
  occurred_at?: string;
}

export interface Shipment {
  id: string;
  number: string;
  order_id: string;
  document_id: string | null;
  status: DeliveryStatus;
  recipient: string;
  phone: string;
  address: string;
  carrier: string;
  tracking: string;
  packages: number;
  cost: number;
  cod: number;
  note: string;
  receipt_id: string | null;
  return_id: string | null;
  history: Step[];
  occurred_at: string;
  created_at: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  document_number: string | null;
  receipt_number: string | null;
  cod_received: number | null;
  return_number: string | null;
  next: DeliveryStatus[];
  cod_pending: number;
}

export interface ShipmentList {
  states: Record<string, number>;
  count: number;
  cod_pending: number;
  cost: number;
  rows: Shipment[];
}

export interface StatusInput {
  status: DeliveryStatus;
  note?: string;
  occurred_at?: string;
}

export interface CODInput {
  method?: string;
  occurred_at?: string;
}

export interface BookInput {
  name: string;
  percent?: NumberInput;
  groups?: string[];
  customers?: string[];
  starts?: string;
  ends?: string;
  active?: boolean;
  prices?: Record<string, NumberInput>;
}

export interface Book {
  id: string;
  name: string;
  percent: number;
  groups: string[];
  customers: string[];
  starts: string;
  ends: string;
  active: boolean;
  created_at: string;
  running: boolean;
  prices: Record<string, number>;
}

export interface ShiftsView {
  id: string;
  number: string;
  user_id: string;
  user_name: string;
  opened_at: string;
  opening_cash: number;
  closed_at: string | null;
  counted_cash: number | null;
  expected_cash: number | null;
  note: string;
  methods: MethodSum[];
  collected: number;
  refunded: number;
  count: number;
  cash_in: number;
  cash_out: number;
  moves: Move[];
  expected: number;
}

export interface Me {
  user: Person | null;
  shift: ShiftsView | null;
}

export interface OpenInput {
  opening_cash?: NumberInput;
}

export interface MoveInput {
  kind: string;
  amount: NumberInput;
  reason: string;
}

export interface CloseInput {
  counted_cash: NumberInput;
  note?: string;
}

export interface ImportingInput {
  rows: Record<string, unknown>[];
  warehouse_id?: string;
  dry?: boolean;
  skip_errors?: boolean;
}

export interface ImportingResult {
  created: number;
  updated: number;
  stocked: number;
  kept_stock: number;
  errors: RowError[];
  warehouse?: string;
}

export interface UserInput {
  username?: string;
  name?: string;
  role?: string;
  active?: boolean;
  password?: string;
}

export interface UsersView {
  roles: Role[];
  permissions: Option[];
  users: AccessUser[];
}

export interface RolesInput {
  roles: RoleInput[];
}

export interface AuditView {
  rows: AccessEntry[];
  count: number;
  users: string[];
}

export interface SetupInput {
  code: string;
  shop: string;
  name: string;
  username: string;
  password: string;
}

export interface CrmCustomerInput {
  name?: string;
  contact?: string;
  phone?: string;
  email?: string;
  tax_code?: string;
  address?: string;
  note?: string;
  group_id?: string;
  active?: boolean;
  owner_id?: string;
  source?: string;
  tags?: string[];
  birthday?: string;
  contacts?: ContactInput[];
  same_phone?: boolean;
}

export interface CustomerList {
  segments: Record<string, number>;
  count: number;
  open_amount: number;
  bought: number;
  rows: CrmCustomerRow[];
}

export interface CrmCustomerDetail {
  id: string;
  code: string;
  name: string;
  phone: string;
  contact: string;
  address: string;
  email: string;
  group_id: string;
  group: string;
  active: boolean;
  created_at: string;
  owner_id: string;
  owner: string;
  source: string;
  tags: string[];
  birthday: string;
  segment: Segment;
  last_order: string;
  order_count: number;
  bought: number;
  receivable: number;
  overdue: number;
  last_contact: string;
  open_amount: number;
  open_deals: number;
  next: NextTask | null;
  tax_code: string;
  note: string;
  contacts: Contact[];
  deals: DealRow[];
  tasks: TaskRow[];
  timeline: Moment[];
}

export interface DealInput {
  customer_id?: string;
  customer?: CrmCustomerInput;
  title?: string;
  owner_id?: string;
  amount?: NumberInput;
  source?: string;
  expected_day?: string;
  note?: string;
  stage?: string;
  next?: TaskInput;
  rev?: NumberInput;
}

export interface CrmMoveInput {
  stage: string;
  amount?: NumberInput;
  lost_reason?: string;
  note?: string;
  rev?: NumberInput;
}

export interface DealList {
  columns: StageSum[];
  count: number;
  amount: number;
  weighted: number;
  rows: DealRow[];
}

export interface DealView {
  id: string;
  number: string;
  title: string;
  customer_id: string;
  stage: string;
  status: CrmStatus;
  owner_id: string;
  amount: number;
  source: string;
  expected_day: string;
  note: string;
  lost_reason: string;
  via: string;
  stage_at: string;
  created_at: string;
  closed_at: string | null;
  rev: number;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  owner: string;
  days: number;
  last_contact: string;
  chance: number;
  next: NextTask | null;
  fresh: boolean;
  late: boolean;
  idle: boolean;
  stuck: boolean;
  overdue_close: boolean;
  docs: DealPaper[];
  tasks: TaskRow[];
  timeline: Moment[];
  customer: CrmCustomerRow;
}

export interface OpenDeal {
  id: string;
  title: string;
  amount: number;
  stage: string;
}

export interface TaskInput {
  customer_id?: string;
  deal_id?: string;
  kind?: Kind;
  title?: string;
  note?: string;
  owner_id?: string;
  in_minutes?: NumberInput;
  day?: string;
  time?: string;
  repeat_days?: NumberInput;
}

export interface DoneInput {
  outcome?: string;
  body?: string;
  stage?: string;
  next?: TaskInput;
}

export interface TaskList {
  counts?: TaskCounts;
  count: number;
  today: string;
  rows: TaskRow[];
}

export interface NoteInput {
  customer_id?: string;
  deal_id?: string;
  kind?: Kind;
  outcome?: string;
  body?: string;
  at?: string;
  stage?: string;
  next?: TaskInput;
}

export interface PlanInput {
  plan: string;
}

export interface AssignInput {
  ids: string[];
  owner_id?: string;
}

export interface MergeInput {
  keep: string;
  drop: string;
}

export interface IntakeInput {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  title?: string;
  need?: string;
  source?: string;
  amount?: number;
  external_id?: string;
}

export interface IntakeReply {
  id: string;
  repeated: boolean;
}

export interface IntakeKey {
  key: string;
}

export interface CountReply {
  count: number;
}

export interface Duplicates {
  by: string;
  rows: CrmCustomerRow[];
}

export interface Today {
  today: string;
  unused: boolean;
  tasks: TaskRow[];
  soon: TaskRow[];
  done: number;
  fresh: DealRow[];
  fresh_count: number;
  idle: DealRow[];
  idle_count: number;
  stuck: DealRow[];
  stuck_count: number;
  pipeline: StageSum[];
  open_count: number;
  open_amount: number;
  weighted: number;
  won_count: number;
  won_amount: number;
  won_before: number;
  closing: DealRow[];
  birthdays: Birthday[];
  sleeping: number;
  unowned: number;
}

export interface Badge {
  late: number;
  today: number;
  ring: Ring[];
}

export interface Report {
  from: string;
  to: string;
  created: number;
  created_amount: number;
  won: number;
  won_amount: number;
  lost: number;
  lost_amount: number;
  rate: number | null;
  cycle: number | null;
  first_minutes: number | null;
  waiting: number;
  contacts: number;
  funnel: StageSum[];
  owners: OwnerLine[];
  sources: SourceLine[];
  reasons: ReasonLine[];
  months: MonthLine[];
  coming: ComingMonth[];
  no_day: number;
}

export interface DealLink {
  deal_id?: string;
}

export interface BackupCopy {
  name: string;
  size: number;
  at: string;
}

export interface Brand {
  name: string;
  tagline: string;
  accent: string;
  logo: string;
}

export interface Labels {
  item: string;
  itemShort: string;
  warehouse: string;
  supplier: string;
  customer: string;
  quote: string;
  order: string;
  invoice: string;
  return: string;
  shipment: string;
  priceBook: string;
  fee: string;
  deal: string;
  task: string;
  job: string;
}

export interface Currency {
  code: string;
  symbol: string;
  decimals: number;
}

export interface Option {
  id: string;
  label: string;
}

export interface Company {
  name: string;
  address: string;
  phone: string;
  taxCode: string;
  bank: string;
}

export interface Group {
  id: string;
  label: string;
  discount: number;
}

export interface Transfer {
  bin: string;
  account: string;
  name: string;
}

export interface ConfigStage {
  id: string;
  label: string;
  chance: number;
  days: number;
  auto: string;
}

export interface CarePlan {
  id: string;
  label: string;
  when: string;
  steps: CareStep[];
}

export interface Template {
  id: string;
  label: string;
  body: string;
}

export interface Intake {
  assign: string;
  callMinutes: number;
  source: string;
}

export interface VehicleType {
  id: string;
  label: string;
  next_km: number;
  next_months: number;
}

export interface Make {
  type: string;
  name: string;
  models: string[];
}

export interface Booking {
  on: boolean;
  days: number;
  notice: number;
  atOnce: number;
  closed: number[];
  note: string;
}

export interface DemoFlags {
  enabled: boolean;
  local: boolean;
}

export interface Auth {
  mode: AuthMode;
  signedIn: boolean;
  setup: boolean;
}

export interface Person {
  id: string;
  name: string;
  username: string;
  role: string;
  can: string[];
  maxDiscount: number;
}

export interface Carer {
  id: string;
  name: string;
  role: string;
}

export interface Balance {
  warehouse_id: string;
  name: string;
  qty: number;
}

export interface LedgerEntry {
  id: number;
  item_id: string;
  warehouse_id: string;
  document_id: string | null;
  delta: number;
  balance_after: number;
  unit_cost: number;
  occurred_at: string;
  reversal: boolean;
  number: string | null;
  type: DocumentType | null;
  reason: string | null;
  warehouse_name: string;
}

export interface LineInput {
  item_id: string;
  qty?: NumberInput;
  unit_cost?: NumberInput;
  actual_qty?: NumberInput;
}

export interface DocumentLine {
  id: number;
  document_id: string;
  item_id: string;
  qty: number;
  unit_cost: number;
  book_qty: number | null;
  actual_qty: number | null;
  code: string;
  name: string;
  unit: string;
  current_cost: number;
  stock: number;
  image?: string;
}

export interface Flow {
  day: string;
  in_value: number;
  out_value: number;
}

export interface TopItem {
  code: string;
  name: string;
  unit: string;
  qty: number;
}

export interface Aging {
  opening: number;
  current: number;
  d30: number;
  d60: number;
  over: number;
}

export interface DocRow {
  id: string;
  kind: string;
  number: string;
  status: string;
  customer_id: string;
  warehouse_id: string | null;
  quote_id: string | null;
  salesperson: string;
  channel: string;
  address: string;
  note: string;
  occurred_at: string;
  valid_until: string;
  expected_at: string;
  term_days: number;
  subtotal: number;
  discount: number;
  tax_rate: number;
  tax: number;
  fee: number;
  total: number;
  reason: string;
  created_at: string;
  closed_at: string | null;
  picking: string;
  book_id: string;
  rev: number;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  warehouse_name: string | null;
  stage: Stage;
  payment?: Payment;
  late_days: number;
  returned?: string;
  billed: number;
  paid: number;
  outstanding: number;
  due: string;
  remaining: number;
  revenue: number;
  cost: number;
  returned_total: number;
  net: number;
  goods: Picture[];
  line_count: number;
}

export interface ReceiptRow {
  id: string;
  number: string;
  kind: string;
  customer_id: string;
  order_id: string | null;
  return_id: string | null;
  shift_id: string | null;
  amount: number;
  method: string;
  note: string;
  occurred_at: string;
  cancelled: boolean;
  created_at: string;
  customer_name: string;
  customer_code: string;
  customer_address: string;
  customer_phone: string;
  order_number: string | null;
  return_number: string | null;
}

export interface Movement {
  at: string;
  number: string;
  kind: string;
  id?: string;
  order_id?: string;
  order_number: string | null;
  note?: string;
  amount: number;
  balance: number;
}

export interface SalesLineInput {
  item_id: string;
  qty: NumberInput;
  unit_price: NumberInput;
  discount_pct?: NumberInput;
  note?: string;
}

export interface Pay {
  amount: NumberInput;
  method?: string;
  note?: string;
}

export interface Picture {
  name: string;
  image: string;
}

export interface DocLine {
  id: number;
  doc_id: string;
  item_id: string;
  qty: number;
  unit_price: number;
  discount_pct: number;
  amount: number;
  note: string;
  code: string;
  name: string;
  unit: string;
  cost: number;
  stock: number;
  image: string;
  returned: number;
  returnable: number;
  return_value: number;
  delivered: number;
  left: number;
  available: number;
}

export interface DeliveryView {
  id: string;
  number: string;
  occurred_at: string;
  warehouse_id: string;
  qty: number;
  amount: number;
  revenue: number;
  cost: number;
  warehouse_name: string;
}

export interface Receipt {
  id: string;
  number: string;
  kind: string;
  customer_id: string;
  order_id: string | null;
  return_id: string | null;
  shift_id: string | null;
  amount: number;
  method: string;
  note: string;
  occurred_at: string;
  cancelled: boolean;
  created_at: string;
}

export interface ReturnRef {
  id: string;
  number: string;
  occurred_at: string;
  total: number;
  reason: string;
}

export interface DocRef {
  id: string;
  number: string;
  status?: string;
}

export interface QtyInput {
  item_id: string;
  qty: NumberInput;
}

export interface RefundInput {
  method?: string;
}

export interface ReturnRow {
  id: string;
  number: string;
  order_id: string;
  warehouse_id: string;
  reason: string;
  note: string;
  goods: number;
  tax: number;
  deduction: number;
  deduction_note: string;
  total: number;
  debt_offset: number;
  salesperson: string;
  occurred_at: string;
  cancelled: boolean;
  created_at: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  warehouse_name: string;
  refunded: number;
  qty: number;
  pending: number;
  items: Picture[];
  line_count: number;
}

export interface ReturnLineView {
  id: number;
  return_id: string;
  item_id: string;
  qty: number;
  amount: number;
  unit_cost: number;
  code: string;
  name: string;
  unit: string;
  image: string;
}

export interface SalesLedgerEntry {
  id: number;
  item_id: string;
  warehouse_id: string;
  document_id: string | null;
  delta: number;
  balance_after: number;
  unit_cost: number;
  occurred_at: string;
  reversal: boolean;
  reason: string | null;
  warehouse_name: string;
  number: string | null;
  type: string | null;
  return_id?: string;
}

export interface DayFlow {
  day: string;
  revenue: number;
  collected: number;
}

export interface LateCustomer {
  id: string;
  name: string;
  overdue: number;
  late_days: number;
}

export interface TopCustomer {
  id: string;
  name: string;
  revenue: number;
}

export interface SalesTopItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  qty: number;
  image: string;
}

export interface Step {
  at: string;
  status: DeliveryStatus;
  note?: string;
}

export interface MethodSum {
  method: string;
  amount: number;
}

export interface Move {
  id: number;
  shift_id: string;
  kind: string;
  amount: number;
  reason: string;
  method: string;
  at: string;
}

export interface RowError {
  row: number;
  message: string;
}

export interface Role {
  id: string;
  label: string;
  can: string[];
  maxDiscount: number;
}

export interface AccessUser {
  id: string;
  username: string;
  name: string;
  role: string;
  active: boolean;
  created_at: string;
  last_login: string | null;
}

export interface RoleInput {
  id: string;
  label: string;
  can: string[];
  maxDiscount: NumberInput;
}

export interface AccessEntry {
  id: number;
  at: string;
  user_id: string;
  user_name: string;
  action: string;
  event: string;
  target: string;
  detail: string;
  approved_by: string;
}

export interface ContactInput {
  name: string;
  role?: string;
  phone?: string;
}

export interface CrmCustomerRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  contact: string;
  address: string;
  email: string;
  group_id: string;
  group: string;
  active: boolean;
  created_at: string;
  owner_id: string;
  owner: string;
  source: string;
  tags: string[];
  birthday: string;
  segment: Segment;
  last_order: string;
  order_count: number;
  bought: number;
  receivable: number;
  overdue: number;
  last_contact: string;
  open_amount: number;
  open_deals: number;
  next: NextTask | null;
}

export interface NextTask {
  id: string;
  title: string;
  kind: Kind;
  due_at: string;
  all_day: boolean;
  late: boolean;
}

export interface Contact {
  id: number;
  name: string;
  role: string;
  phone: string;
}

export interface DealRow {
  id: string;
  number: string;
  title: string;
  customer_id: string;
  stage: string;
  status: CrmStatus;
  owner_id: string;
  amount: number;
  source: string;
  expected_day: string;
  note: string;
  lost_reason: string;
  via: string;
  stage_at: string;
  created_at: string;
  closed_at: string | null;
  rev: number;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  owner: string;
  days: number;
  last_contact: string;
  chance: number;
  next: NextTask | null;
  fresh: boolean;
  late: boolean;
  idle: boolean;
  stuck: boolean;
  overdue_close: boolean;
}

export interface TaskRow {
  id: string;
  customer_id: string;
  deal_id: string | null;
  kind: Kind;
  title: string;
  note: string;
  owner_id: string;
  due_at: string;
  all_day: boolean;
  repeat_days: number;
  plan: string;
  done_at: string | null;
  note_id: string | null;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  deal_title: string | null;
  deal_amount: number | null;
  deal_stage: string | null;
  deal_status: CrmStatus | null;
  outcome: string | null;
  result: string | null;
  owner: string;
  day: string;
  late: boolean;
}

export interface Moment {
  key: string;
  type: string;
  at: string;
  id?: string;
  kind?: string;
  outcome?: string;
  body?: string;
  user?: string;
  user_id?: string;
  deal?: string;
  title?: string;
  from?: string;
  to?: string;
  number?: string;
  amount?: number;
  status?: string;
}

export interface StageSum {
  id: string;
  label: string;
  count: number;
  amount: number;
}

export interface DealPaper {
  id: string;
  kind: string;
  number: string;
  status: string;
  total: number;
  occurred_at: string;
}

export interface TaskCounts {
  late: number;
  today: number;
  later: number;
  open: number;
  done: number;
}

export interface Birthday {
  id: string;
  name: string;
  phone: string;
  in_days: number;
}

export interface Ring {
  id: string;
  title: string;
  customer_name: string;
  customer_phone: string;
}

export interface OwnerLine {
  id: string;
  name: string;
  created: number;
  won: number;
  lost: number;
  won_amount: number;
  open: number;
  open_amount: number;
  calls: number;
  contacts: number;
  done: number;
  late: number;
}

export interface SourceLine {
  source: string;
  created: number;
  won: number;
  lost: number;
  won_amount: number;
  open: number;
  open_amount: number;
}

export interface ReasonLine {
  reason: string;
  count: number;
  amount: number;
}

export interface MonthLine {
  month: string;
  count: number;
  amount: number;
}

export interface ComingMonth {
  month: string;
  count: number;
  amount: number;
  weighted: number;
}

export interface CareStep {
  days: number;
  kind: string;
  title: string;
}
