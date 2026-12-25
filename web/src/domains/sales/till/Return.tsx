import { useState } from 'react';
import { message, useApi } from '../../../shared/api';
import { fmtDate, fmtMoney, fmtQty } from '../../../shared/format';
import { MoneyInput, Photo } from '../../../kit/ui';
import { Stepper } from './Lines';
import type { App, ReturnView, WarehouseView } from '../../../shared/types.gen';
import type { Bill, Change } from './bill';
import type { ReactNode, RefObject } from 'react';
import { order as orderQuery, saveReturn } from '../api';

// The whole screen of a return tab: lines of the original order on the left, money on the right.
interface ReturnProps { bill: Bill; from: string; patch: (change: Change) => void; config: App; warehouse: WarehouseView | undefined; staff: string; payRef: RefObject<(() => void) | null>; onDone: (paper: ReturnView) => void; aside: ReactNode }
// `from`: the order the goods were bought with
export default function ReturnPane({ bill, from, patch, config, warehouse, staff, payRef, onDone, aside }: ReturnProps) {
  const { data: order, error: missing } = useApi(orderQuery(from)); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const back = bill.back ?? {}; const set = <K extends keyof Bill>(k: K, v: Bill[K]) => patch(() => ({ [k]: v })); const setQty = (id: string, v: number | string) => patch((b) => ({ back: { ...b.back, [id]: v } }));
  const lines = order?.lines.filter((l) => l.delivered > 0) ?? []; const chosen = lines.filter((l) => Number(back[l.item_id]) > 0);
  const goods = Math.round(chosen.reduce((s, l) => s + Number(back[l.item_id]) * l.return_value, 0)); const deduction = Math.min(bill.deduction ?? 0, goods); const total = goods - deduction;
  const offset = Math.min(total, order?.remaining ?? 0); const refund = total - offset; const reason = bill.reason ?? '';
  const over = lines.some((l) => Number(back[l.item_id]) > l.returnable); const ready = Boolean(!busy && chosen.length > 0 && !over && reason.trim() && (!deduction || bill.deduction_note?.trim()));
  async function submit() {
    if (!ready || !order || !warehouse) return; setBusy(true); setError('');
    try {
      onDone(await saveReturn({ order_id: order.id, warehouse_id: warehouse.id, reason, note: bill.note, salesperson: staff, deduction, deduction_note: bill.deduction_note ?? '',
        lines: chosen.map((l) => ({ item_id: l.item_id, qty: Number(back[l.item_id]) })), ...(refund > 0 && bill.refund !== 'later' && { refund: { method: bill.refund ?? config.paymentMethods[0] } }) }));
    } catch (e) { setError(message(e)); setBusy(false); }
  }
  payRef.current = submit;
  const everything = () => patch(() => ({ back: Object.fromEntries(lines.map((l) => [l.item_id, l.returnable])) }));
  return <><section className="pos-main" aria-label="Hàng khách trả"><div className="bill-sheet return-sheet">
    {missing && <p className="form-error">{missing}</p>}
    {order && <div className="return-head"><div><h2>Trả hàng từ {order.number}</h2><p className="muted">{order.customer.name} · mua ngày {fmtDate(order.occurred_at)} · {fmtMoney(order.total)}</p></div><button className="button" onClick={everything} disabled={!lines.some((l) => l.returnable > 0)}>Trả tất cả</button></div>}
    {!order && !missing && <p className="muted return-head">Đang tải đơn…</p>}
    <div className="cart-table return">{lines.map((l) => <div key={l.id} className="cart-row">
      <div className="cart-item"><Photo item={l} config={config} /><div><b>{l.name}</b><small>{l.code} · đã mua {fmtQty(l.delivered)} {l.unit}{l.returned > 0 && `, đã trả ${fmtQty(l.returned)}`}</small></div></div>
      {l.returnable > 0 ? <Stepper value={back[l.item_id] ?? 0} max={l.returnable} label={l.name} invalid={Number(back[l.item_id]) > l.returnable} onChange={(v) => setQty(l.item_id, v)} /> : <span className="muted">Đã trả hết</span>}
      <b className="num">{fmtMoney(Math.round((Number(back[l.item_id]) || 0) * l.return_value))}</b></div>)}</div>
    {lines.length > 0 && <p className="muted small return-hint">Giá trị trả đã tính cả giảm giá và VAT của đơn, không gồm phí giao hàng.</p>}
  </div></section>
  <aside className="pos-cart" aria-label="Hoàn tiền trả hàng">{aside}
    <div className="side-form">
      <div><span className="side-label">Lý do trả</span><div className="pills">{config.returnReasons.map((r) => <button type="button" key={r} aria-pressed={reason === r} onClick={() => set('reason', r)}>{r}</button>)}</div>
        <input value={config.returnReasons.includes(reason) ? '' : reason} placeholder="Lý do khác" aria-label="Lý do khác" maxLength={300} onChange={(e) => set('reason', e.target.value)} /></div>
      <label><span className="side-label">Khấu trừ</span><MoneyInput placeholder="0" value={bill.deduction ?? 0} onChange={(v) => set('deduction', v)} /></label>
      {(bill.deduction ?? 0) > 0 && <label><span className="side-label">Lý do khấu trừ</span><input value={bill.deduction_note ?? ''} maxLength={300} placeholder="Ví dụ: móp hộp, thiếu phụ kiện" onChange={(e) => set('deduction_note', e.target.value)} /></label>}
      {refund > 0 && <div><span className="side-label">Hoàn tiền cho khách</span><div className="pills">{[...config.paymentMethods.map((m) => [m, m] as const), ['later', 'Hoàn sau'] as const].map(([k, l]) => <button type="button" key={k} aria-pressed={(bill.refund ?? config.paymentMethods[0]) === k} onClick={() => set('refund', k)}>{l}</button>)}</div></div>}
    </div>
    <footer className="cart-foot">
      <div><span>Giá trị hàng trả</span><span>{fmtMoney(goods)}</span></div>{deduction > 0 && <div><span>Khấu trừ</span><span>−{fmtMoney(deduction)}</span></div>}
      {offset > 0 && <div><span>Trừ vào nợ của đơn</span><span>{fmtMoney(offset)}</span></div>}
      <div><span>Hàng nhập lại</span><span>{warehouse?.name}</span></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="pos-cta split" disabled={!ready} onClick={submit}><span>{refund > 0 && bill.refund === 'later' ? 'Nhận trả, hoàn sau' : refund > 0 ? 'Trả hàng, hoàn tiền' : 'Nhận trả hàng'} <kbd>F9</kbd></span><strong>{fmtMoney(refund)}</strong></button>
    </footer></aside></>;
}
