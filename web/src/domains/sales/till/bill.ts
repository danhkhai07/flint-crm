// One open tab at the till, its totals and the per-browser settings.
import { lineAmount } from '../../pricing/price';
import { uid } from '../../../shared/api';
import type { App, DocView } from '../../../shared/types.gen';

/** A line of an open bill. `fixed`: the price was typed by hand or comes from a saved order, so it stays. */
export interface BillLine { item_id: string; qty: number | string; unit_price: number; discount_pct: number | string; note?: string; fixed?: boolean }
export interface Ship { recipient: string; phone: string; address: string; carrier: string; cod: boolean; packages: number; cost: number; tracking: string; note: string }
/** The saved order a tab works on. A tab for returned goods only knows its id and number. */
export interface BillOrder { id: string; number: string; paid?: number; occurred_at?: string; channel?: string; address?: string; term_days?: number; warehouse_id?: string | null; salesperson?: string; status?: string; rev?: number }
export type BillType = 'sale' | 'order' | 'return';
export interface Bill {
  key: string; req: string; type: BillType; n: number; customer_id: string; book: string; lines: BillLine[]; discount: number; unit: string; tax: number | null; fee: number; note: string;
  ship: Ship | null; expected_at: string; order: BillOrder | null; method: string; given: number | null; split: Record<string, number> | null; open: string[];
  wh?: string; back?: Record<string, number | string>; reason?: string; deduction?: number; deduction_note?: string; refund?: string;
}
export type Change = (bill: Bill) => Partial<Bill>;
export interface Settings { autoPrint: boolean; multiPick: boolean; newestFirst: boolean; cards: boolean; stock: boolean }
interface Saved { bills: Bill[]; current?: string; wh?: string; staff?: string; settings: Partial<Settings> }

export const TYPES: Record<BillType, string> = { sale: 'Phiếu', order: 'Đặt trước', return: 'Trả hàng' };
export const MAX_BILLS = 8;
export const DEFAULTS: Settings = { autoPrint: false, multiPick: false, newestFirst: false, cards: true, stock: true };

export const blank = (bills: Bill[], type: BillType = 'sale', more: Partial<Bill> = {}): Bill => ({ key: uid(), req: uid(), type, n: Math.max(0, ...bills.filter((b) => b.type === type).map((b) => b.n)) + 1,
  customer_id: '', book: 'auto', lines: [], discount: 0, unit: 'đ', tax: null, fee: 0, note: '', ship: null, expected_at: '', order: null, method: '', given: null, split: null, open: [], ...more });
export const billName = (b: Bill) => b.order ? `${b.type === 'return' ? 'Trả ' : ''}${b.order.number}` : `${TYPES[b.type]} ${b.n}`;

export function totals(bill: Bill, lines: BillLine[], config: App) {
  const subtotal = lines.reduce((s, l) => s + lineAmount(l), 0);
  const discount = bill.unit === '%' ? Math.round(subtotal * Math.min(100, bill.discount) / 100) : Math.min(bill.discount, subtotal);
  const rate = bill.tax ?? config.defaultTaxRate; const tax = Math.round((subtotal - discount) * rate / 100);
  const total = subtotal - discount + tax + bill.fee;
  return { subtotal, discount, rate, tax, total, due: Math.max(0, total - (bill.order?.paid ?? 0)), count: lines.reduce((s, l) => s + (Number(l.qty) || 0), 0) };
}

// A stored order becomes a tab: the till keeps its prices and finishes the same document.
export const fromOrder = (d: DocView): Partial<Bill> => ({ type: 'sale', order: { id: d.id, number: d.number, paid: d.paid, occurred_at: d.occurred_at, channel: d.channel, address: d.address, term_days: d.term_days, warehouse_id: d.warehouse_id, salesperson: d.salesperson, status: d.status, rev: d.rev },
  customer_id: d.customer_id, book: d.book_id || 'none', discount: d.discount, unit: 'đ', tax: d.tax_rate, fee: d.fee, note: d.note, expected_at: d.expected_at,
  lines: d.lines.map(({ item_id, qty, unit_price, discount_pct, note }) => ({ item_id, qty, unit_price, discount_pct, note, fixed: true })) });

// Bills left open in the browser may come from an older release: missing or odd fields fall back to a blank bill's, unusable ones are dropped.
const SHIP: Ship = { recipient: '', phone: '', address: '', carrier: '', cod: false, packages: 1, cost: 0, tracking: '', note: '' };
type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const fill = <T extends object>(base: T, v: Loose): T => { const out: Loose = { ...base, ...v }; for (const [k, d] of Object.entries(base)) if (d !== null && (typeof out[k] !== typeof d || out[k] === null || Array.isArray(out[k]) !== Array.isArray(d))) out[k] = d; return out as T; };
export function revive(saved: unknown): Saved {
  const bills: Bill[] = []; const old = isObject(saved) ? saved : {};
  for (const b of Array.isArray(old.bills) ? old.bills as unknown[] : []) {
    if (!isObject(b) || typeof b.type !== 'string' || !(b.type in TYPES) || (b.type === 'return' && !b.order)) continue;
    const bill = fill(blank(bills, b.type as BillType), b);
    bill.lines = bill.lines.filter((l) => isObject(l) && Boolean(l.item_id)).map((l) => ({ ...l, qty: l.qty ?? 1 }));
    bill.ship = isObject(bill.ship) ? fill(SHIP, bill.ship) : null; bill.order = isObject(bill.order) ? bill.order : null; bill.split = isObject(bill.split) ? bill.split : null;
    bills.push(bill);
  }
  return { ...old, bills, settings: isObject(old.settings) ? old.settings : {} };
}

const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; } };
const write = (key: string, value: Saved) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ } };
export const store = (config: App) => ({ load: () => revive(read('flint-pos:v3:' + config.brand.name)), save: (v: Saved) => write('flint-pos:v3:' + config.brand.name, v) });
