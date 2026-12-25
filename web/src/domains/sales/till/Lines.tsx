import { useState } from 'react';
import { lineAmount } from '../../pricing/price';
import { fmtMoney, fmtQty, qtyStep } from '../../../shared/format';
import { can } from '../../../shared/session';
import { Link } from '../../../shared/router';
import { MoneyInput, Photo } from '../../../kit/ui';
import { Icon } from '../../../kit/icons';
import { useRows } from '../../../kit/motion';
import type { App, Sellable } from '../../../shared/types.gen';
import type { BillLine, Settings } from './bill';

export function Stepper({ value, onChange, onZero, max, label, invalid }: { value: number | string; onChange: (value: number | string) => void; onZero?: () => void; max?: number; label: string; invalid?: boolean }) {
  const n = Number(value) || 0;
  return <div className={'stepper' + (invalid ? ' invalid' : '')}><button type="button" aria-label={'Bớt ' + label} onClick={() => n > 1 ? onChange(n - 1) : onZero ? onZero() : onChange(0)}><Icon name="minus" size={16} /></button>
    <input type="number" min="0" max={max} step={qtyStep()} value={value} aria-label={'Số lượng ' + label} onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} />
    <button type="button" aria-label={'Thêm ' + label} disabled={max !== undefined && n >= max} onClick={() => onChange(max === undefined ? n + 1 : Math.min(max, n + 1))}><Icon name="plus" size={16} /></button></div>;
}

// A line shows only what is read at the counter. Price, discount and note open under the line when its price is tapped.
/** A line of the bill with the item it sells, once the stock is loaded. */
export interface SoldLine extends BillLine { item: Sellable | undefined }
export default function Lines({ lines, noGoods, settings, config, onSet, onRemove, checkStock }: { lines: SoldLine[]; noGoods: boolean; settings: Settings; config: App; onSet: (id: string, change: Partial<BillLine>) => void; onRemove: (id: string) => void; checkStock: boolean }) {
  const [editing, setEditing] = useState(''); const rows = useRows<HTMLUListElement>();
  if (noGoods) return <div className="cart-empty"><p>Cửa hàng chưa có {config.labels.itemShort} nào</p>{can('prices') && <small><Link to="/hang-hoa">Thêm hoặc nhập từ Excel</Link></small>}</div>;
  if (!lines.length) return <div className="cart-empty"><span><Icon name="cart" size={28} /></span><p>Chưa có hàng</p><small>Gõ tên, quét mã vạch hoặc bấm vào ảnh bên dưới</small></div>;
  return <ul className="bill-lines" ref={rows} aria-label="Hàng trong hóa đơn">
    {(settings.newestFirst ? [...lines].reverse() : lines).map((l) => {
      const i = l.item; const name = i?.name ?? '…'; const over = i !== undefined && Number(l.qty) > i.qty; const open = editing === l.item_id; const pct = Number(l.discount_pct) || 0;
      return <li key={l.item_id} data-key={l.item_id} className="bill-line">
        <Photo item={i} config={config} />
        <div className="line-text"><b>{name}</b>
          <button type="button" className="line-price" aria-expanded={open} aria-label={`Sửa giá ${name}`} onClick={() => setEditing(open ? '' : l.item_id)}>{fmtMoney(l.unit_price)}{pct > 0 && ` −${fmtQty(pct)}%`}{i && l.unit_price < i.price && <s>{fmtMoney(i.price)}</s>}</button>
          {over && <span className={checkStock ? 'text-danger' : 'text-warn'}>chỉ còn {fmtQty(i.qty)} {i.unit}</span>}{l.note && !open && <i>{l.note}</i>}</div>
        <Stepper value={l.qty} label={name} invalid={over && checkStock} onChange={(qty) => onSet(l.item_id, { qty })} onZero={() => onRemove(l.item_id)} />
        <strong className="num">{fmtMoney(lineAmount(l))}</strong>
        <button type="button" className="icon-btn line-x" aria-label={'Bỏ ' + name} onClick={() => onRemove(l.item_id)}><Icon name="close" size={16} /></button>
        {open && <div className="line-edit"><label>Đơn giá<MoneyInput autoFocus value={l.unit_price} aria-label={'Đơn giá ' + name} onFocus={(e) => e.target.select()} onChange={(v) => onSet(l.item_id, { unit_price: v, fixed: true })} /></label>
          <label>Giảm %<input type="number" min="0" max="100" step="0.5" value={l.discount_pct} aria-label={'Giảm giá % ' + name} onFocus={(e) => e.target.select()} onChange={(e) => onSet(l.item_id, { discount_pct: e.target.value, fixed: true })} /></label>
          <label className="wide">Ghi chú<input value={l.note ?? ''} maxLength={300} aria-label={'Ghi chú ' + name} onChange={(e) => onSet(l.item_id, { note: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && setEditing('')} /></label></div>}
      </li>; })}
  </ul>;
}
