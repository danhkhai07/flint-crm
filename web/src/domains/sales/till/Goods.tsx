import { useEffect, useRef, useState } from 'react';
import { fmtMoney, fmtQty, normalize } from '../../../shared/format';
import { Drop, Photo } from '../../../kit/ui';
import { Icon } from '../../../kit/icons';
import { Thumb } from '../../../kit/motion';
import type { App, Sellable } from '../../../shared/types.gen';
import type { Toast } from '../../../kit/ui';
import type { RefObject } from 'react';

interface GoodsProps { items: Sellable[] | null; picked: Map<string, number>; canPick: (item: Sellable) => boolean; priceOf: (item: Sellable) => number; onAdd: (item: Sellable, el?: Element | null) => void; config: App }
const match = (items: Sellable[], q: string) => { const words = normalize(q.trim()).split(/\s+/).filter(Boolean); return items.filter((i) => { const text = normalize(`${i.code} ${i.name} ${i.barcode} ${i.category ?? ''}`); return words.every((w) => text.includes(w)); }); };

// Search box with a result list. A scanner types the code and sends Enter.
export function GoodsSearch({ inputRef, items, canPick, priceOf, onAdd, multi, off, config, toast }: Omit<GoodsProps, 'picked'> & { inputRef: RefObject<HTMLInputElement | null>; multi: boolean; off: boolean; toast: Toast }) {
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [active, setActive] = useState(0); const box = useRef<HTMLDivElement>(null);
  const list = items ? match(items, q).slice(0, 40) : [];
  useEffect(() => { if (!open) return undefined; const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close); }, [open]);
  useEffect(() => { if (open) box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, open]);
  function pick(item: Sellable, el?: Element) {
    if (!canPick(item)) { toast(`${item.name} đã hết hàng ở kho này.`, 'error'); return; }
    onAdd(item, el ?? box.current?.querySelector('[aria-selected="true"]')); if (!multi) { setQ(''); setOpen(false); setActive(0); } inputRef.current?.focus();
  }
  function onEnter() {
    const k = q.trim().toLowerCase(); const chosen = list[active]; const exact = k ? items?.find((i) => i.barcode.toLowerCase() === k || i.code.toLowerCase() === k) : undefined;
    if (exact) { pick(exact); setQ(''); if (!multi) setOpen(false); } else if (open && chosen) pick(chosen); else if (k) toast(`Không tìm thấy "${q.trim()}".`, 'error');
  }
  return <div className="pos-search" ref={box}><Icon name="search" />
    <input ref={inputRef} type="search" autoFocus value={q} disabled={off} placeholder={off ? 'Đang nhận hàng khách trả' : 'Tìm hàng hoặc quét mã vạch'} aria-label="Tìm hàng hoặc quét mã vạch" role="combobox" aria-expanded={open} aria-controls="goods-list"
      onClick={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (open) setActive((a) => Math.min(a + 1, list.length - 1)); else setOpen(true); }
        if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        if (e.key === 'Enter') { e.preventDefault(); onEnter(); }
        if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setQ(''); }
        if (e.key === 'Tab') setOpen(false);
      }} /><kbd>F3</kbd>
    {open && items && <Drop as="ul" className="goods-list" id="goods-list" role="listbox" aria-label="Kết quả tìm hàng">{list.map((i, n) => { const free = canPick(i); return <li key={i.id} role="option" aria-selected={n === active} aria-disabled={!free} onMouseEnter={() => setActive(n)} onMouseDown={(e) => { e.preventDefault(); pick(i, e.currentTarget); }}>
      <Photo item={i} config={config} /><div><b>{i.name}</b><small>{i.code}{i.reserved > 0 && ` · giữ cho đơn khác ${fmtQty(i.reserved)}`}</small></div>
      <div className="num"><b>{fmtMoney(priceOf(i))}</b><small className={i.qty <= 0 ? 'text-danger' : i.low ? 'text-warn' : ''}>{i.qty <= 0 ? 'Hết hàng' : `Tồn ${fmtQty(i.qty)} ${i.unit}`}</small></div></li>; })}
      {!list.length && <li className="none">Không có {config.labels.itemShort} khớp với "{q.trim()}".</li>}</Drop>}
  </div>;
}

// Picture cards, one tap adds one.
export function QuickPick({ items, picked, canPick, priceOf, onAdd, showStock, config }: GoodsProps & { showStock: boolean }) {
  const [category, setCategory] = useState('');
  const categories = [...new Set((items ?? []).flatMap((i) => i.category || []))];
  const list = (items ?? []).filter((i) => !category || i.category === category).sort((a, b) => b.sold - a.sold).slice(0, 60); // best sellers first; the rest is one search away
  return <section className="quick-pick" aria-label="Chọn nhanh hàng hóa">
    <div className="pos-cats">{['', ...categories].map((c) => <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>{c && <Icon name={config.categoryIcons[c] ?? 'box'} size={16} />}{c || 'Tất cả'}</button>)}<Thumb /></div>
    <div className="tiles" key={category}>{list.map((i) => { const n = picked.get(i.id) ?? 0; return <button key={i.id} className={'tile' + (n ? ' picked' : '')} disabled={!canPick(i)} title={i.name} onClick={(e) => onAdd(i, e.currentTarget)}>
      <span className="tile-photo"><Photo item={i} config={config} />{n > 0 && <b className="tile-qty" key={n}>{fmtQty(n)}</b>}{i.qty <= 0 && <em>Hết hàng</em>}</span>
      <span className="tile-name">{i.name}</span>
      <span className="tile-foot"><b>{fmtMoney(priceOf(i))}</b>{showStock && i.low && i.qty > 0 && <small className="text-warn">còn {fmtQty(i.qty)}</small>}</span></button>; })}</div>
  </section>;
}
