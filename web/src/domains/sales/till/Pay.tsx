import { useEffect, useMemo, useRef } from 'react';
import { fmtMoney } from '../../../shared/format';
import { MoneyInput } from '../../../kit/ui';
import { Icon } from '../../../kit/icons';
import { Rolling, Thumb } from '../../../kit/motion';
import { BANKS, qrPath, transferPayload } from '../transfer';
import type { App, CustomerRow } from '../../../shared/types.gen';
import type { Bill } from './bill';

// Likely notes a customer hands over: rounded up to common denominations.
const cashOptions = (total: number) => [...new Set([10e3, 50e3, 100e3, 200e3, 500e3].map((s) => Math.ceil(total / s) * s))].filter((v) => v > total).sort((a, b) => a - b).slice(0, 3);

// What the customer pays now. kind: sale (the rest becomes debt), cod (the rest is collected on delivery), order (deposit)
export type PayKind = 'sale' | 'cod' | 'order';
export type PayState = ReturnType<typeof payState>;
export function payState(bill: Bill, due: number, kind: PayKind, customer: CustomerRow | undefined, isWalkIn: boolean, config: App) {
  const cashMethod = config.paymentMethods[0] ?? ''; const method = bill.method || cashMethod; const cash = method === cashMethod; const split = bill.split;
  const debt = kind === 'sale' && method === 'debt' && !split; const code = 'TT' + bill.req.slice(0, 6).toUpperCase();
  const noncash = split ? config.paymentMethods.slice(1).reduce((s, m) => s + (split[m] ?? 0), 0) : 0;
  const given = split ? noncash + (split[cashMethod] ?? 0) : debt ? 0 : bill.given ?? (kind === 'sale' ? due : 0);
  const amount = Math.min(given, due); const owed = due - amount; const after = (customer?.receivable ?? 0) + owed;
  const parts: [method: string, amount: number][] = split ? [...config.paymentMethods.slice(1).map((m): [string, number] => [m, split[m] ?? 0]), [cashMethod, amount - noncash]] : [[debt ? cashMethod : method, amount]];
  const list = parts.filter(([, n]) => n > 0)
    .map(([m, n]) => ({ method: m, amount: n, ...(m === config.transferMethod && config.transfer.account && { note: 'CK ' + code }) }));
  return { list, picked: method, split, cash: cash || Boolean(split?.[cashMethod]), debt, given, amount, owed, code, tooMuch: noncash > due, change: cash || split ? Math.max(0, given - due) : 0, blocked: noncash > due || (kind === 'sale' && owed > 0 && isWalkIn),
    over: kind !== 'order' && owed > 0 && customer && customer.credit_limit > 0 && config.creditLimit !== 'off' && after > customer.credit_limit ? after : 0 };
}

function TransferCode({ config, amount, code }: { config: App; amount: number; code: string }) {
  const { bin, account, name } = config.transfer; const { size, d } = useMemo(() => qrPath(transferPayload({ bin, account, amount, content: code })), [bin, account, amount, code]);
  return <figure className="qr"><svg viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={`Mã QR chuyển khoản ${fmtMoney(amount)}`}><rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff" /><path d={d} fill="#000" /></svg>
    <figcaption><b>{BANKS.find(([b]) => b === bin)?.[1]}</b><span>{account}</span><span>{name}</span><span>Nội dung {code}</span></figcaption></figure>;
}

export function Pay({ pay, due, kind, config, isWalkIn, customer, onChange }: { pay: PayState; due: number; kind: PayKind; config: App; isWalkIn: boolean; customer: CustomerRow | undefined; onChange: (change: Partial<Bill>) => void }) {
  const { split } = pay; const methods = [...config.paymentMethods.map((m) => [m, m] as const), ...(kind === 'sale' && !isWalkIn ? [['debt', 'Ghi nợ'] as const] : [])];
  const transfer = pay.list.find((p) => p.method === config.transferMethod)?.amount ?? 0;
  return <div className="pay">
    {split ? <div className="split">{config.paymentMethods.map((m, i) => <div className="given" key={m}><label htmlFor={'pos-pay-' + i}>{m}</label><MoneyInput id={'pos-pay-' + i} autoFocus={i === 0} placeholder="0" value={split[m] ?? 0} onChange={(v) => onChange({ split: { ...split, [m]: v } })} />
      {pay.owed > 0 && !split[m] && <button type="button" className="quiet rest" onClick={() => onChange({ split: { ...split, [m]: pay.owed } })}>Phần còn lại {fmtMoney(pay.owed)}</button>}</div>)}</div>
      : <><div className="choice" role="group" aria-label="Hình thức thanh toán">{methods.map(([k, l]) => <button type="button" key={k} aria-pressed={pay.picked === k} onClick={() => onChange({ method: k, given: kind === 'sale' ? null : pay.given })}>{l}</button>)}<Thumb /></div>
        {!pay.debt && <div className="given"><label htmlFor="pos-given">{kind === 'order' ? 'Đặt cọc' : kind === 'cod' ? 'Trả trước' : pay.cash ? 'Khách đưa' : 'Đã nhận'}</label>
          <MoneyInput id="pos-given" placeholder={kind === 'sale' ? fmtMoney(due) : '0'} value={kind === 'sale' && pay.given === due ? 0 : pay.given} onFocus={(e) => { e.target.select(); }} onChange={(v) => onChange({ given: v || (kind === 'sale' ? null : 0) })} />
          {pay.cash && kind === 'sale' && <div className="given-chips">{cashOptions(due).map((v) => <button type="button" key={v} aria-pressed={pay.given === v} onClick={() => onChange({ given: v })}>{fmtMoney(v)}</button>)}</div>}
          {kind === 'order' && <div className="given-chips">{[.3, .5, 1].map((p) => <button type="button" key={p} onClick={() => onChange({ given: Math.round(due * p / 1000) * 1000 })}>{p === 1 ? 'Trả đủ' : `${p * 100}%`}</button>)}</div>}</div>}</>}
    {transfer > 0 && config.transfer.bin && config.transfer.account && <TransferCode config={config} amount={transfer} code={pay.code} />}
    {pay.change > 0 && !pay.tooMuch && <div className="pay-line"><span>Tiền thối</span><b><Rolling value={pay.change} format={fmtMoney} /></b></div>}
    {pay.owed > 0 && <div className={'pay-line' + (kind === 'sale' ? ' owed' : '')}><span>{{ sale: 'Ghi nợ', cod: 'Thu hộ khi giao', order: 'Còn phải trả' }[kind]}</span><b>{fmtMoney(pay.owed)}</b></div>}
    {pay.tooMuch ? <p className="notice">Chuyển khoản và quẹt thẻ đang nhiều hơn số phải trả.</p> : pay.blocked && <p className="notice">Chọn khách để ghi nợ phần còn thiếu.</p>}
    {pay.over > 0 && <p className="notice">Khách sẽ nợ {fmtMoney(pay.over)}, vượt hạn mức {fmtMoney(customer?.credit_limit)}.</p>}
    {config.paymentMethods.length > 1 && !pay.debt && <button type="button" className="quiet split-link" onClick={() => onChange({ split: pay.split ? null : {}, given: null, method: '' })}>{pay.split ? 'Trả một hình thức' : 'Trả bằng nhiều hình thức'}</button>}
  </div>;
}

// title, big = [label, amount], buttons = [[label, onClick]]
export interface DoneProps { title: string; big: [label: string, amount: number]; buttons: [label: string, onClick: () => void][] }
export function Done({ title, big, buttons, onNext }: DoneProps & { onNext: () => void }) {
  const next = useRef<HTMLButtonElement>(null); useEffect(() => { next.current?.focus(); }, []);
  return <div className="pos-done"><span className="done-mark"><Icon name="check" size={34} /></span><h2>{title}</h2>
    <p>{big[0]}</p><strong>{fmtMoney(big[1])}</strong>
    <div>{buttons.map(([label, onClick]) => <button key={label} className="button" onClick={onClick}>{label}</button>)}</div>
    <button className="pos-cta" ref={next} onClick={onNext}>Khách tiếp theo</button></div>;
}
