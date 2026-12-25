import { useEffect, useRef, useState } from 'react';
import { SHIP, SHIP_TONES } from '../../delivery/labels';
import { ORDER_STAGES, TONES } from '../labels';
import { useApi, message, read } from '../../../shared/api';
import { fmtDateTime, fmtDay, fmtMoney } from '../../../shared/format';
import { navigate } from '../../../shared/router';
import { Badge, Drop, Empty, Modal, Search, Tabs } from '../../../kit/ui';
import { Icon } from '../../../kit/icons';
import { DEFAULTS } from './bill';
import type { DocRow, DocView, ReturnRow, Shipment } from '../../../shared/types.gen';
import type { Tab } from '../../../kit/ui';
import type { Settings } from './bill';
import type { ReactNode } from 'react';
import { docs, order, returns } from '../api';
import { shipments } from '../../delivery/api';

/** One entry of the menu, or a ready-made row such as a choice of warehouse. */
export interface BurgerItem { icon: string; label: string; onClick: () => void; off?: boolean }
export function Burger({ choices, groups }: { choices: ReactNode; groups: (BurgerItem | false)[][] }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); window.addEventListener('keydown', esc); return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  return <div className="burger" ref={ref}><button className="icon-btn" aria-label="Mở menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'close' : 'menu'} size={22} /></button>
    {open && <Drop className="burger-menu" role="menu"><div>{choices}</div>{groups.map((items, i) => <div key={i}>{items.filter((x) => x !== false).map(({ icon, label, onClick, off }) => <button key={label} role="menuitem" disabled={off} onClick={() => { setOpen(false); onClick(); }}><Icon name={icon} /><span>{label}</span></button>)}</div>)}</Drop>}</div>;
}

type RecentTab = 'invoice' | 'order' | 'shipment' | 'return';
const TABS: Tab<RecentTab>[] = [['invoice', 'Hóa đơn'], ['order', 'Đơn đặt hàng'], ['shipment', 'Vận đơn'], ['return', 'Phiếu trả']];
const PAGES: Record<RecentTab, string> = { invoice: '/don-hang?stage=delivered', order: '/don-hang?stage=open', shipment: '/giao-hang', return: '/tra-hang' };
interface Paper { id: string; number: string; at: string; who: string; about: string | null; state: ReactNode; amount: number; act: ReactNode }

// Recent documents without leaving the till
export function Recent({ returning, onClose, onReturn, onProcess, onPrint }: { returning: boolean; onClose: () => void; onReturn: (order: DocRow) => void; onProcess: (order: DocView) => void; onPrint: (order: DocView) => void }) {
  const [tab, setTab] = useState<RecentTab>('invoice'); const [q, setQ] = useState(''); const [error, setError] = useState('');
  const { data: orders } = useApi(tab === 'invoice' ? docs('order', { stage: 'delivered', q }) : tab === 'order' ? docs('order', { stage: 'open', q }) : null);
  const { data: sent } = useApi(tab === 'shipment' ? shipments({ q }) : null); const { data: back } = useApi(tab === 'return' ? returns({ q }) : null);
  const act = (id: string, fn: (order: DocView) => void) => async () => { setError(''); try { fn(await read(order(id))); } catch (e) { setError(message(e)); } };
  const go = (to: string, label = 'Xem') => <button className="button compact" onClick={() => navigate(to)}>{label}</button>;
  const invoice = (d: DocRow): Paper => ({ id: d.id, number: d.number, at: d.occurred_at, who: d.customer_name, amount: d.total, about: d.salesperson,
    state: d.returned ? <Badge tone="amber">{d.returned === 'all' ? 'Đã trả hết' : 'Có trả hàng'}</Badge> : d.remaining > 0 ? <Badge tone="red">Còn nợ</Badge> : <Badge tone="green">Đã thu đủ</Badge>,
    act: <>{!returning && <button className="button compact" onClick={act(d.id, onPrint)}>In lại</button>}<button className="button compact" disabled={d.returned === 'all'} onClick={() => onReturn(d)}>Trả hàng</button></> });
  const waiting = (d: DocRow): Paper => ({ id: d.id, number: d.number, at: d.occurred_at, who: d.customer_name, amount: d.total, about: d.expected_at ? 'Hẹn giao ' + fmtDay(d.expected_at) : d.warehouse_name,
    state: <Badge tone={TONES[d.stage]}>{ORDER_STAGES[d.stage]}</Badge>, act: d.stage === 'confirmed' ? <button className="button compact" onClick={act(d.id, onProcess)}>Xử lý đơn</button> : go('/don-hang?open=' + d.id, 'Xem đơn') });
  const parcel = (h: Shipment): Paper => ({ id: h.id, number: h.number, at: h.occurred_at, who: h.recipient, amount: h.cod, about: [h.carrier, h.tracking].filter(Boolean).join(' · ') || h.address,
    state: <Badge tone={SHIP_TONES[h.status]}>{SHIP[h.status]}</Badge>, act: go('/giao-hang?open=' + h.id) });
  const given = (r: ReturnRow): Paper => ({ id: r.id, number: r.number, at: r.occurred_at, who: r.customer_name, amount: r.total, about: `${r.order_number} · ${r.reason}`,
    state: <Badge tone={r.cancelled ? 'red' : r.pending ? 'amber' : 'green'}>{r.cancelled ? 'Đã hủy' : r.pending ? 'Chờ hoàn tiền' : 'Đã xong'}</Badge>, act: go('/tra-hang?open=' + r.id) });
  const rows = (tab === 'shipment' ? sent?.rows.map(parcel) : tab === 'return' ? back?.rows.map(given) : orders?.rows.map(tab === 'invoice' ? invoice : waiting))?.slice(0, 60);
  return <Modal wide title={returning ? 'Chọn hóa đơn khách trả hàng' : 'Chứng từ gần đây'} onClose={onClose} footer={<button className="button" onClick={() => navigate(PAGES[tab])}>Đi tới trang quản lý</button>}>
    {!returning && <Tabs label="Loại chứng từ" value={tab} onChange={(k) => { setTab(k); setQ(''); }} tabs={TABS} />}
    <Search value={q} onChange={setQ} placeholder={tab === 'shipment' ? 'Tìm số vận đơn, mã, người nhận' : 'Tìm số đơn, tên khách, SĐT'} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <ul className="recent">{rows?.map((d) => <li key={d.id}>
      <div><b>{d.number}</b><small>{fmtDateTime(d.at)}</small></div>
      <div>{d.who}<small>{d.about}</small></div>
      <div className="recent-state">{d.state}</div>
      <b className="num">{fmtMoney(d.amount)}{tab === 'shipment' && <small>thu hộ</small>}</b>
      <div className="recent-act">{d.act}</div></li>)}</ul>
    {rows && !rows.length && <Empty>Không có chứng từ phù hợp.</Empty>}
  </Modal>;
}

const OPTIONS: [keyof Settings, string][] = [['autoPrint', 'Tự in phiếu sau khi hoàn tất'], ['multiPick', 'Giữ danh sách tìm hàng mở để chọn nhiều món liền'], ['newestFirst', 'Món mới chọn nằm trên cùng'], ['cards', 'Hiện thẻ hàng có ảnh'], ['stock', 'Báo hàng sắp hết trên thẻ']];
export function Options({ settings, onChange, onClose }: { settings: Settings; onChange: (settings: Settings) => void; onClose: () => void }) {
  return <Modal title="Tùy chọn trang bán" onClose={onClose} footer={<><button className="button" onClick={() => onChange(DEFAULTS)}>Về mặc định</button><button className="button primary" onClick={onClose}>Xong</button></>}>
    <div className="option-list">{OPTIONS.map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={settings[k]} onChange={(e) => onChange({ ...settings, [k]: e.target.checked })} />{l}</label>)}</div>
    <p className="muted small">Lưu riêng cho máy này.</p></Modal>;
}

const SHORTCUTS = [['F3', 'Tìm hàng, quét mã vạch'], ['F4', 'Chọn khách hàng'], ['F6', 'Mở phiếu mới'], ['F8', 'Nhập tiền khách đưa'], ['F9', 'Hoàn tất thanh toán'], ['Enter', 'Thêm món đang chọn'], ['Esc', 'Đóng danh sách']];
export function Shortcuts({ onClose }: { onClose: () => void }) {
  return <Modal title="Phím tắt" onClose={onClose}><dl className="shortcuts">{SHORTCUTS.map(([k, l]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{l}</dd></div>)}</dl>
    <p className="muted small">Hóa đơn in khổ 80 mm. Chọn máy in mặc định trong hộp thoại in của trình duyệt.</p></Modal>;
}
