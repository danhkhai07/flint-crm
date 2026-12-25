import { createContext, useContext, useEffect, useState, type ComponentType } from 'react';
import { SHIP } from '../delivery/labels';
import { bookFor, linePrice, lineAmount } from '../pricing/price';
import { ORDER_STAGES, PAYMENT, PICKING, TONES, stageName } from './labels';
import { useApi, message, read, download } from '../../shared/api';
import { fmtDateTime, fmtDay, fmtMoney, fmtQty, qtyStep, toLocalInput } from '../../shared/format';
import { navigate, useLocation } from '../../shared/router';
import { can } from '../../shared/session';
import { Link } from '../../shared/router';
import { PageHead, Modal, Field, Empty, MoneyInput, Combo, Menu, Photo } from '../../kit/ui';
import { Icon } from '../../kit/icons';
import { List, Lead, Goods, State, Money, Line, Info, byDay, under, more } from '../../kit/list';
import { PrintDoc, PickSlip, Till, usePrint } from './print';
import { ShipmentForm } from '../delivery/Shipments';
import { ReceiptForm } from './Receipts';
import { CustomerForm } from './Customers';
import type { DateRange, Choice, FilterField } from '../../kit/filters';
import { dateRange, ymd } from '../../kit/filters';
import { ItemPicker } from '../inventory/kit/ItemPicker';
import type { App, Book, CustomerRow, DocLine, DocRow, DocView } from '../../shared/types.gen';
import type { PageProps, Tab } from '../../kit/ui';
import type { Fact } from '../../kit/list';
import type { FormEvent } from 'react';
import { actOn, customers as customerList, deleteDoc, deliver, doc as docView, docs, ordersCsv, saveDoc, sellable } from './api';
import type { DocAction } from './api';
import type { DocKind } from './labels';
import { stock as stockOf, warehouses as warehouseList } from '../inventory/api';
import { books as bookList } from '../pricing/api';

const BASE: Record<DocKind, string> = { order: '/don-hang', quote: '/bao-gia' };

/** What another domain keeps with a quote or an order, such as the deal it belongs to. The product supplies it, so that selling does not know the other domain. */
export interface PaperLink {
  /** What goes along with a new paper. The address names it only together with the customer it is for. */
  start: (address: URLSearchParams | null) => Record<string, string>;
  /** What a saved paper carries. */
  of: (doc: DocView) => Record<string, string>;
  Shown: ComponentType<{ doc: DocView; config: App }>;
  Field: ComponentType<{ doc: DocView | null; customerId: string; value: Record<string, string>; onChange: (value: Record<string, string>) => void; config: App }>;
  /** Who sells, when nobody was chosen yet. */
  seller: (config: App) => string;
}
export const PaperLinks = createContext<PaperLink | null>(null);

type Delivering = DocLine & { now: number | string };
interface Sub { config: App; onClose: () => void; onDone: () => void }
function DeliverForm({ order, config, onClose, onDone }: { order: DocView } & Sub) {
  const { data: warehouses } = useApi(warehouseList);
  const [wh, setWh] = useState(order.warehouse_id ?? '');
  const { data: stock } = useApi(stockOf({ warehouse: wh }));
  const [lines, setLines] = useState(order.lines.filter((l) => l.left > 0).map((l): Delivering => ({ ...l, now: l.left })));
  const [note, setNote] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const inStock = (l: Delivering) => stock?.find((s) => s.id === l.item_id)?.qty ?? 0;
  const short = stock !== null && lines.some((l) => Number(l.now) > inStock(l));
  async function save() {
    setBusy(true); setError('');
    try { await deliver(order.id, { warehouse_id: wh, note, lines: lines.map((l) => ({ item_id: l.item_id, qty: Number(l.now) || 0 })) }); onDone(); }
    catch (e) { setError(message(e)); setBusy(false); }
  }
  return <Modal wide title={`Xuất kho cho ${order.number}`} onClose={onClose}
    footer={<><button className="button" onClick={onClose}>Bỏ qua</button><button className="button primary" disabled={busy || short} onClick={save}>Xuất kho</button></>}>
    <div className="form-grid">
      <Field label={'Xuất từ ' + config.labels.warehouse.toLowerCase()}><select value={wh} onChange={(e) => setWh(e.target.value)}>{warehouses?.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
      <Field label="Ghi chú phiếu xuất"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Người giao, biển số xe…" /></Field>
    </div>
    <div className="table-wrap" style={{ marginTop: 14 }}><table className="table lines fold"><thead><tr><th>Hàng</th><th className="num">Còn phải giao</th><th className="num">Tồn kho</th><th className="num">Giao lần này</th></tr></thead>
      <tbody>{lines.map((l, i) => { const over = stock && Number(l.now) > inStock(l); return <tr key={l.id}><td className="at-main"><div className="cell-item"><Photo item={l} config={config} /><div><b>{l.name}</b><small>{l.code} · {l.unit}</small></div></div></td><td className="num at-price" data-label="Còn phải giao">{fmtQty(l.left)}</td>
        <td className={'num at-sum ' + (over ? 'text-danger' : 'muted')} data-label="Tồn kho">{fmtQty(inStock(l))}</td>
        <td className="num at-qty" data-label="Giao lần này"><input type="number" className={'num-input' + (over || Number(l.now) > l.left ? ' invalid' : '')} min="0" max={l.left} step={qtyStep()} value={l.now} aria-label={'Giao ' + l.code}
          onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, now: e.target.value } : x))} /></td></tr>; })}</tbody></table></div>
    {short && <p className="notice">Không đủ tồn ở kho này. <button type="button" className="linkish" onClick={() => setLines(lines.map((l) => ({ ...l, now: Math.max(0, Math.min(l.left, inStock(l))) })))}>Chỉ giao phần có sẵn</button></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </Modal>;
}

function CancelForm({ doc, onClose, onDone }: { doc: DocView } & Omit<Sub, 'config'>) {
  const [reason, setReason] = useState(''); const [error, setError] = useState('');
  async function save(e: FormEvent) { e.preventDefault(); try { await actOn('order', doc.id, 'cancel', { reason }); onDone(); } catch (x) { setError(message(x)); } }
  return <Modal title={`Hủy ${doc.number}?`} onClose={onClose} footer={<><button className="button" onClick={onClose}>Không hủy</button><button className="button danger" form="cancel-form">Hủy đơn</button></>}>
    <form id="cancel-form" onSubmit={save}>
      <p className="muted" style={{ marginBottom: 12 }}>{doc.deliveries && doc.deliveries.length > 0 && 'Hàng đã xuất sẽ được hoàn về kho. '}{doc.paid > 0 && 'Tiền đã thu được giữ lại thành tiền khách trả trước, có thể trừ vào đơn khác hoặc hoàn lại. '}Đơn đã hủy không mở lại được.</p>
      <Field label="Lý do hủy"><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form></Modal>;
}

interface Event { key: string; at: string; icon: string; to: string; title: string; sub: string; value: string; good?: boolean }
export function SalesDetail({ kind, id, config, onClose, onChanged, toast }: PageProps & { kind: DocKind; id: string; onClose: () => void; onChanged: () => void }) {
  const { data: d, error, reload } = useApi(docView(kind, id));
  const [sub, setSub] = useState<'ship' | 'deliver' | 'pay' | 'cancel' | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [slip, print] = usePrint();
  const label = config.labels[kind]; const isOrder = kind === 'order'; const link = useContext(PaperLinks); const shop = config.salesPages;
  const done = (text: string) => { setSub(null); reload(); onChanged(); toast(text); };
  async function act(action: 'delete' | DocAction, text = '', ask = '', body = {}) {
    if (ask && !window.confirm(ask)) return;
    setBusy(true); setErr('');
    try {
      if (action === 'delete') { await deleteDoc(kind, id); onChanged(); onClose(); toast(text); return; }
      const out = await actOn(kind, id, action, body);
      if (action === 'convert') { toast(`Đã tạo ${out.number} từ báo giá. Kiểm tra lại rồi xác nhận.`); navigate(`${BASE.order}/${out.id}/sua`); return; }
      done(text);
    } catch (e) { setErr(message(e)); } finally { setBusy(false); }
  }
  if (!d) return <Modal sheet title={error || 'Đang tải…'} onClose={onClose} />;
  const editable = d.status === 'draft' || (kind === 'quote' && d.status === 'sent'); const open = isOrder && d.status === 'confirmed';
  const agree = kind === 'quote' && !shop && editable; const convertible = kind === 'quote' && shop && (editable || (d.status === 'accepted' && (d.orders ?? []).every((o) => o.status === 'cancelled')));
  const { deliveries = [], receipts = [], returns = [], shipments = [] } = d;
  const more: Parameters<typeof Menu>[0]['items'] = [
    { label: `In ${label.toLowerCase()}`, onClick: () => window.print() },
    isOrder && d.stage !== 'cancelled' && { label: 'In hóa đơn 80 mm', onClick: () => print(<Till doc={d} config={config} />) },
    open && d.stage !== 'delivered' && { label: 'In phiếu nhặt hàng', onClick: () => { print(<PickSlip doc={d} config={config} />); if (!d.picking) act('pick', 'Đơn đang được nhặt hàng.', '', { state: 'picking' }); } },
    open && d.stage !== 'delivered' && d.picking !== 'picked' && { label: 'Đánh dấu đã nhặt đủ', onClick: () => act('pick', 'Đã nhặt đủ hàng.', '', { state: 'picked' }) },
    isOrder && ['draft', 'confirmed'].includes(d.stage) && { label: 'Xử lý ở trang bán hàng', onClick: () => navigate('/pos?order=' + d.id) },
    open && deliveries.length > shipments.filter((h) => h.status !== 'cancelled').length && { label: 'Tạo vận đơn', onClick: () => setSub('ship') },
    open && deliveries.length > 0 && d.lines.some((l) => l.returnable > 0) && { label: 'Khách trả hàng', onClick: () => navigate('/pos?return=' + d.id) },
    editable && { label: 'Sửa', onClick: () => navigate(`${BASE[kind]}/${d.id}/sua`) },
    kind === 'quote' && d.status === 'draft' && { label: 'Đánh dấu đã gửi', onClick: () => act('send', 'Đã đánh dấu đã gửi khách.') },
    kind === 'quote' && ['sent', 'expired'].includes(d.stage) && { label: 'Khách từ chối', danger: true, onClick: () => act('reject', 'Đã ghi nhận khách từ chối.') },
    kind === 'quote' && !shop && ['accepted', 'rejected'].includes(d.status) && { label: 'Mở lại báo giá', onClick: () => act('reopen', 'Đã mở lại báo giá.') },
    open && !deliveries.length && { label: 'Mở lại để sửa', onClick: () => act('reopen', 'Đã mở lại đơn để sửa.') },
    open && { label: 'Hủy đơn', danger: true, onClick: () => setSub('cancel') },
    d.status === 'draft' && { label: 'Xóa bản nháp', danger: true, onClick: () => act('delete', 'Đã xóa bản nháp.', 'Xóa bản nháp này?') },
  ];
  const history: Event[] = isOrder ? [
    ...deliveries.map((x) => ({ key: x.id, at: x.occurred_at, icon: 'truck', to: '/xuat-kho?open=' + x.id, title: `Xuất kho ${x.number}`, sub: x.warehouse_name, value: fmtMoney(x.amount) })),
    ...receipts.map((x) => ({ key: x.id, at: x.occurred_at, icon: 'money', to: '/thu-tien?open=' + x.id, title: `Thu tiền ${x.number}`, sub: [x.method, x.note].filter(Boolean).join(' · '), value: '+' + fmtMoney(x.amount), good: true })),
    ...returns.map((x) => ({ key: x.id, at: x.occurred_at, icon: 'undo', to: '/tra-hang?open=' + x.id, title: `Khách trả hàng ${x.number}`, sub: x.reason, value: '−' + fmtMoney(x.total) })),
    ...shipments.map((x) => ({ key: x.id, at: x.occurred_at, icon: 'truck', to: '/giao-hang?open=' + x.id, title: `Vận đơn ${x.number}`, sub: [SHIP[x.status], x.carrier].filter(Boolean).join(' · '), value: x.cod ? fmtMoney(x.cod) : '' })),
  ].sort((a, b) => b.at.localeCompare(a.at)) : [];
  const general = isOrder ? d.paid - receipts.reduce((s, x) => s + x.amount, 0) : 0;
  const facts = ([['Điện thoại', d.customer.phone], [shop ? 'Địa chỉ giao' : 'Địa chỉ', d.address], ['Hiệu lực đến', fmtDay(d.valid_until)], ['Hạn thanh toán', d.outstanding > 0 && fmtDay(d.due)], ['Nhân viên', [d.salesperson, shop && d.channel].filter(Boolean).join(' · ')], ['Ghi chú', d.note],
    ['Lý do hủy', d.reason], ['Từ báo giá', d.quote && <Link to={'/bao-gia?open=' + d.quote.id}>{d.quote.number}</Link>], ['Thành đơn', shop && d.orders?.length ? d.orders.map((o) => <Link key={o.id} to={'/don-hang?open=' + o.id}>{o.number} </Link>) : '']] satisfies Fact[]).filter(([, v]) => v);
  return <><Modal sheet title={`${label} ${d.number}`} sub={<p className="muted small">{fmtDateTime(d.occurred_at)}</p>} onClose={onClose} footer={<>
    <Menu items={more} />
    {open && d.remaining > 0 && <button className={'button' + (d.stage === 'delivered' ? ' primary' : '')} onClick={() => setSub('pay')}>Thu tiền</button>}
    {open && d.stage !== 'delivered' && <button className="button primary" onClick={() => setSub('deliver')}>Xuất kho</button>}
    {isOrder && d.status === 'draft' && <button className="button primary" disabled={busy} onClick={() => act('confirm', 'Đã xác nhận đơn, hàng được giữ cho khách.')}>Xác nhận đơn</button>}
    {agree && <button className="button primary" disabled={busy} onClick={() => act('accept', 'Khách đã đồng ý, đã tính vào doanh số chốt.')}>Khách đồng ý</button>}
    {convertible && <button className="button primary" disabled={busy} onClick={() => act('convert')}>Chuyển thành đơn</button>}
  </>}>
    <div className="no-print">
      <div className="sheet-hero"><div><Link to={'/khach-hang?open=' + d.customer_id}>{d.customer.name}</Link><strong>{fmtMoney(d.total)}<small> {config.currency.symbol}</small></strong></div>{!open && <State tone={TONES[d.stage]}>{stageName(kind, d.stage, shop)}</State>}</div>
      {link && <link.Shown doc={d} config={config} />}
      {open && <ol className="progress">
        <li className="done"><b>Đã xác nhận</b>{d.expected_at ? 'Hẹn giao ' + fmtDay(d.expected_at) : 'Chưa hẹn ngày'}</li>
        <li className={d.stage === 'delivered' ? 'done' : d.stage === 'partial' ? 'now' : ''}><b>{ORDER_STAGES[d.stage]}</b>{deliveries.length ? `${deliveries.length} đợt giao` : PICKING[d.picking] ?? d.warehouse_name}</li>
        <li className={d.payment === 'paid' ? 'done' : d.paid ? 'now' : ''}><b>{PAYMENT[d.payment ?? 'unpaid']}</b>{d.payment === 'paid' ? fmtMoney(d.paid) : d.late_days > 0 ? <span className="text-danger">Trễ {d.late_days} ngày</span> : 'Còn ' + fmtMoney(d.remaining)}</li>
      </ol>}
      {err && <p className="form-error" role="alert">{err}</p>}
      <ul className="line-list">{d.lines.map((l) => <Line key={l.id} item={l} config={config} plain={!shop} note={l.note} sub={<>{fmtQty(l.qty)} {l.unit} × {fmtMoney(l.unit_price)}{l.discount_pct ? ` −${fmtQty(l.discount_pct)}%` : ''}
        {open && l.delivered > 0 && l.left > 0 && <> · đã giao {fmtQty(l.delivered)}</>}{l.returned > 0 && <> · đã trả {fmtQty(l.returned)}</>}{open && l.left > l.stock && <span className="text-danger"> · thiếu {fmtQty(l.left - Math.max(0, l.stock))}</span>}</>}>{fmtMoney(l.amount)}</Line>)}</ul>
      <dl className="totals">
        {d.total !== d.subtotal && <div><dt>{shop ? 'Tiền hàng' : 'Cộng'}</dt><dd>{fmtMoney(d.subtotal)}</dd></div>}
        {d.discount > 0 && <div><dt>Giảm giá</dt><dd>−{fmtMoney(d.discount)}</dd></div>}
        {d.tax_rate > 0 && <div><dt>VAT {d.tax_rate}%</dt><dd>{fmtMoney(d.tax)}</dd></div>}
        {d.fee > 0 && <div><dt>{config.labels.fee}</dt><dd>{fmtMoney(d.fee)}</dd></div>}
        <div className="strong"><dt>Tổng cộng</dt><dd>{fmtMoney(d.total)}</dd></div>
        {isOrder && d.returned_total > 0 && <div><dt>Khách trả hàng</dt><dd>−{fmtMoney(d.returned_total)}</dd></div>}
        {isOrder && (d.paid > 0 || d.returned_total > 0) && d.remaining > 0 && <div><dt>Còn phải thu</dt><dd>{fmtMoney(d.remaining)}</dd></div>}
        {isOrder && config.showProfit && deliveries.length > 0 && <div className="muted"><dt>Lãi gộp phần đã giao</dt><dd>{fmtMoney(d.revenue - d.cost)}</dd></div>}
      </dl>
      {(history.length > 0 || general > 0) && <><h3>Lịch sử</h3><ul className="history">{history.map((h) => <li key={h.key}><Icon name={h.icon} /><div><Link to={h.to}>{h.title}</Link><small>{fmtDateTime(h.at)}{h.sub && ' · ' + h.sub}</small></div><span className={'num' + (h.good ? ' text-green' : '')}>{h.value}</span></li>)}
        {general > 0 && <li><Icon name="money" /><div>Trừ từ tiền khách trả chung</div><span className="num text-green">+{fmtMoney(general)}</span></li>}</ul></>}
      {facts.length > 0 && <><h3>Thông tin</h3><Info rows={facts} /></>}
    </div>
    <PrintDoc doc={d} kind={kind} config={config} />
  </Modal>{slip}
  {sub === 'ship' && <ShipmentForm order={d} config={config} onClose={() => setSub(null)} onSaved={(h) => done(`Đã tạo vận đơn ${h.number}.`)} />}
  {sub === 'deliver' && <DeliverForm order={d} config={config} onClose={() => setSub(null)} onDone={() => done('Đã xuất kho, tồn kho và công nợ đã cập nhật.')} />}
  {sub === 'pay' && <ReceiptForm config={config} customerId={d.customer_id} order={d} onClose={() => setSub(null)} onSaved={(r) => done(`Đã lưu ${r.number}.`)} />}
  {sub === 'cancel' && <CancelForm doc={d} onClose={() => setSub(null)} onDone={() => done('Đã hủy đơn.')} />}</>;
}

const TABS: Record<DocKind, Tab[]> = { order: [['', 'Tất cả'], ['open', 'Cần giao'], ['delivered', 'Đã giao'], ['returned', 'Có trả hàng'], ['draft', 'Nháp'], ['cancelled', 'Đã hủy']],
  quote: [['', 'Tất cả'], ['draft', 'Nháp'], ['sent', 'Đã gửi'], ['accepted', 'Đã thành đơn'], ['expired', 'Hết hạn'], ['rejected', 'Từ chối']] };

/** What a paper is worth after returns; quotes have none. */
const netOf = (d: DocRow) => d.kind === 'order' ? d.net : d.total;
export function SalesList({ kind, config, toast }: PageProps & { kind: DocKind }) {
  const query = new URLSearchParams(useLocation().split('?')[1]); const openId = query.get('open'); const initial = query.get('stage') ?? '';
  const isOrder = kind === 'order'; const label = config.labels[kind]; const shop = config.salesPages;
  const [q, setQ] = useState(''); const [stage, setStage] = useState(initial); const [f, setF] = useState({ time: null as DateRange | null, payment: '', customer: '', salesperson: '', channel: '', warehouse: '' });
  const [open, setOpen] = useState(openId);
  useEffect(() => setOpen(openId), [openId]);
  useEffect(() => { if (initial) setStage(initial); }, [initial]);
  const { data: customers } = useApi(customerList); const { data: warehouses } = useApi(warehouseList);
  const [from, to] = dateRange(f.time);
  const params = { ...f, time: '', stage, q, from, to };
  const [limit, setLimit] = useState(100); useEffect(() => setLimit(100), [JSON.stringify(params)]);
  const { data, error, reload } = useApi(docs(kind, { ...params, limit }));
  const n: Record<string, number> = data?.stages ?? {}; const counts: Record<string, number | undefined> = { '': n.all, open: (n.confirmed ?? 0) + (n.partial ?? 0) };
  const fields: FilterField<typeof f>[] = [
    { key: 'time', label: 'Thời gian', type: 'daterange' },
    ...(isOrder ? [{ key: 'payment' as const, label: 'Thanh toán', type: 'segmented' as const, options: [...Object.entries(PAYMENT), ['late', 'Nợ quá hạn']] as Choice[] }] : []),
    { key: 'customer', label: config.labels.customer, type: 'select', options: (customers ?? []).map((c) => [c.id, c.name]) },
    { key: 'salesperson', label: 'Nhân viên bán', type: 'select', options: config.salespeople.map((s) => [s, s]) },
    ...(shop ? [{ key: 'channel' as const, label: 'Kênh bán', type: 'select' as const, options: config.channels.map((s): Choice => [s, s]) }] : []),
    ...(isOrder && warehouses && warehouses.length > 1 ? [{ key: 'warehouse' as const, label: config.labels.warehouse, type: 'select' as const, options: warehouses.map((w): Choice => [w.id, w.name]) }] : []),
  ];
  return <>
    <PageHead title={label}>
      {isOrder && can('reports') && <button className="button" onClick={() => void download(ordersCsv(params), 'don-hang.csv').catch((e: unknown) => toast(message(e), 'error'))}>Xuất Excel</button>}
      {can('sell') && <Link className="button primary" to={BASE[kind] + '/moi'}>Tạo {label.toLowerCase()}</Link>}</PageHead>
    <List name={isOrder ? 'l-order' : 'l-quote'} rows={data?.rows} error={error} onOpen={(d) => setOpen(d.id)} count={data?.count} onMore={() => setLimit(limit + 200)}
      tabs={{ label: 'Trạng thái', value: stage, onChange: setStage, tabs: TABS[kind].map(([k, l]) => [k, k === 'accepted' ? stageName(kind, k, shop) ?? l : l, data ? counts[k] ?? n[k] ?? 0 : undefined]) }}
      search={{ q, onQ: setQ, placeholder: 'Tìm số, khách, SĐT, ghi chú', values: f, onChange: setF, fields }}
      group={byDay((list: DocRow[]) => { const live = list.filter((d) => !['draft', 'cancelled', 'rejected'].includes(d.stage)); return live.length ? fmtMoney(live.reduce((s, d) => s + netOf(d), 0)) : ''; }, more(data))}
      columns={[
        { key: 'who', title: config.labels.customer, at: 'main', cell: (d) => <Lead title={d.customer_name} sub={under(d.number, d.note)} /> },
        { key: 'goods', title: config.labels.item, at: 'sub', width: '30%', cell: (d) => <Goods goods={d.goods} count={d.line_count} /> },
        { key: 'state', title: 'Trạng thái', at: 'side', cell: (d) => <><State tone={['cancelled', 'rejected'].includes(d.stage) ? 'gray' : TONES[d.stage]}>{stageName(kind, d.stage, shop)}</State>{d.returned ? <small>{d.returned === 'all' ? 'Khách trả lại hết' : 'Có trả hàng'}</small> : ['confirmed', 'partial'].includes(d.stage) && d.picking ? <small>{PICKING[d.picking]}</small> : null}</> },
        isOrder ? { key: 'due', title: 'Còn phải thu', num: true, at: 'more', cell: (d) => ['draft', 'cancelled'].includes(d.stage) ? null : d.remaining > 0 ? <Money value={d.remaining} quiet tone={d.late_days > 0 ? 'text-danger' : ''} sub={d.late_days > 0 && `trễ ${d.late_days} ngày`} /> : <span className="muted">Đã thu đủ</span> }
          : { key: 'until', title: 'Hiệu lực đến', num: true, at: 'more', cell: (d) => <span className={d.stage === 'sent' ? '' : 'muted'}>{fmtDay(d.valid_until)}</span> },
        { key: 'total', title: 'Tổng tiền', num: true, at: 'end', cell: (d) => { const net = netOf(d); return <Money value={net} tone={['cancelled', 'rejected'].includes(d.stage) ? 'struck' : ''} sub={net !== d.total && `từ ${fmtMoney(d.total)}`} />; } },
      ]}
      foot={data && [`${data.count.toLocaleString('vi-VN')} ${label.toLowerCase()}`, isOrder && data.outstanding > 0 && ['Khách còn nợ', fmtMoney(data.outstanding)], ['Tổng', fmtMoney(data.total)]]}
      none={{ icon: 'order', title: `Chưa có ${label.toLowerCase()} nào`, note: isOrder ? 'Đơn bán tại quầy và đơn tạo ở đây đều nằm trong trang này.' : shop ? 'Lập báo giá, gửi khách, rồi chuyển thành đơn khi khách đồng ý.' : 'Lập báo giá, gửi khách, rồi bấm Khách đồng ý khi chốt được.', action: can('sell') && <Link className="button primary" to={BASE[kind] + '/moi'}>Tạo {label.toLowerCase()}</Link> }} />
    {open && <SalesDetail key={open} kind={kind} id={open} config={config} toast={toast} onChanged={reload} onClose={() => { setOpen(null); if (openId) navigate(BASE[kind]); }} />}
  </>;
}

// The note of a line stays out of the way until someone needs it.
function LineNote({ value, label, onChange }: { value: string | undefined; label: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  return value || open ? <input className="line-note" value={value ?? ''} placeholder="Ghi chú cho dòng này" aria-label={label} maxLength={300} autoFocus={open} onChange={(e) => { setOpen(true); onChange(e.target.value); }} onBlur={() => setOpen(false)} />
    : <button type="button" className="add-note" aria-label={label} onClick={() => setOpen(true)}><Icon name="note" size={14} />Ghi chú</button>;
}

interface FormLine { id?: number; item_id: string; code: string; name: string; unit: string; image: string; category?: string | null; qty: number | string; unit_price: number; discount_pct: number | string; note: string; fixed?: boolean }
interface FormDoc {
  number?: string; status?: string; rev?: number; customer_id: string; address: string; book_id: string; term_days: number | string; warehouse_id: string; salesperson: string; channel: string; note: string;
  discount: number; tax_rate: number; fee: number; expected_at: string; valid_until: string; occurred_at: string; lines: FormLine[]; link?: Record<string, string>;
}
const NONE: Book[] = [];
export function SalesForm({ kind, id, config, toast }: PageProps & { kind: DocKind; id?: string }) {
  const isOrder = kind === 'order'; const label = config.labels[kind]; const link = useContext(PaperLinks); const shop = config.salesPages; // the CRM alone keeps no stock, debts or price books
  const { data: warehouses } = useApi(warehouseList); const { data: customers, reload: reloadCustomers } = useApi(customerList);
  const { data: kept } = useApi(shop ? bookList : null); const books = shop ? kept : NONE;
  const { data: existing, error: loadError } = useApi(id ? docView(kind, id) : null);
  const [doc, setDoc] = useState<FormDoc | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [adding, setAdding] = useState(false); const [shown, setShown] = useState<string[]>([]);
  const [pay, setPay] = useState({ amount: 0, method: config.paymentMethods[0] ?? '' });
  const { data: stock } = useApi(doc?.warehouse_id ? sellable(doc.warehouse_id) : null);
  useEffect(() => {
    if (doc) return;
    if (id && existing) setDoc({ ...existing, warehouse_id: existing.warehouse_id ?? '', occurred_at: toLocalInput(existing.occurred_at), link: link?.of(existing) });
    if (!id && warehouses && customers && books) {
      const address = new URLSearchParams(window.location.search); const c = customers.find((x) => x.id === address.get('customer'));
      setDoc({ customer_id: c?.id ?? '', address: c?.address ?? '', book_id: bookFor(books, c)?.id ?? '', term_days: c?.term_days ?? config.defaultTermDays, warehouse_id: warehouses.find((w) => w.active)?.id ?? '', salesperson: link?.seller(config) ?? '', link: link?.start(c ? address : null), channel: shop ? config.channels[0] ?? '' : '', note: '',
        discount: 0, tax_rate: config.defaultTaxRate, fee: 0, expected_at: '', valid_until: ymd(new Date(Date.now() + config.quoteValidDays * 864e5)), occurred_at: toLocalInput(), lines: [] });
    }
  }, [existing, warehouses, customers, books]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'F3') { e.preventDefault(); document.getElementById('item-picker')?.focus(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (loadError) return <p className="form-error">{loadError}</p>;
  if (!doc) return <p className="muted" data-wait>Đang tải…</p>;
  if (id && !(doc.status === 'draft' || (!isOrder && doc.status === 'sent'))) return <p className="form-error">{label} này đã chốt, không sửa được. <Link to={`${BASE[kind]}?open=${id}`}>Xem {doc.number}</Link></p>;
  const change = (fn: (d: FormDoc) => Partial<FormDoc>) => setDoc((d) => d && { ...d, ...fn(d) });
  const set = <K extends keyof FormDoc>(k: K, v: FormDoc[K]) => change(() => ({ [k]: v }));
  const setLine = <K extends keyof FormLine>(i: number, k: K, v: FormLine[K]) => change((d) => ({ lines: d.lines.map((l, j) => j === i ? { ...l, [k]: v, ...(k !== 'qty' && k !== 'note' && { fixed: true }) } : l) }));
  const customer = customers?.find((c) => c.id === doc.customer_id);
  function pickCustomer(cid: string, list = customers) {
    const c = list?.find((x) => x.id === cid); if (!c) return; const next = bookFor(books, c);
    change((d) => ({ customer_id: cid, ...(cid !== d.customer_id && { link: link?.start(null) }), address: !d.address || d.address === customer?.address ? c.address : d.address, term_days: c.term_days, book_id: next?.id ?? '', lines: reprice(d.lines, next, c) }));
  }
  // prices follow the customer and the price book, but a price typed by hand stays
  function reprice(lines: FormLine[], b: Book | undefined, c: CustomerRow | undefined) { return lines.map((l) => { const item = stock?.find((s) => s.id === l.item_id); return l.fixed || l.id || !item ? l : { ...l, ...linePrice(item, b, c, config) }; }); }
  const book = books?.find((b) => b.id === doc.book_id);
  const subtotal = doc.lines.reduce((s, l) => s + lineAmount(l), 0); const discount = Math.min(doc.discount, subtotal);
  const tax = Math.round((subtotal - discount) * doc.tax_rate / 100); const total = subtotal - discount + tax + doc.fee;
  const available = (l: FormLine) => stock?.find((s) => s.id === l.item_id)?.available ?? 0; const onHand = (l: FormLine) => stock?.find((s) => s.id === l.item_id)?.qty ?? 0;
  const short = isOrder && stock !== null && doc.lines.some((l) => Number(l.qty) > onHand(l));
  const debtAfter = (customer?.receivable ?? 0) + total - pay.amount; const overLimit = isOrder && customer !== undefined && customer.credit_limit > 0 && config.creditLimit !== 'off' && debtAfter > customer.credit_limit;

  async function save(action: 'draft' | 'send' | 'confirm' | 'deliver') {
    if (!doc) return; setBusy(true); setError('');
    try {
      const { customer_id, address, term_days, warehouse_id, salesperson, channel, note, tax_rate, fee, expected_at, valid_until, occurred_at, book_id } = doc;
      const out = await saveDoc(kind, id, { customer_id, address, term_days, warehouse_id, salesperson, channel, note, tax_rate, fee, expected_at, valid_until, discount, action, book_id, ...doc.link, ...(id && { rev: doc.rev }),
        occurred_at: new Date(occurred_at).toISOString(), ...(isOrder && action !== 'draft' && pay.amount > 0 && { pay: [pay] }),
        lines: doc.lines.map(({ item_id, qty, unit_price, discount_pct, note }) => ({ item_id, qty, unit_price, discount_pct: Number(discount_pct) || 0, note })) });
      toast({ draft: `Đã lưu nháp ${out.number}.`, send: `Đã lưu ${out.number}, trạng thái đã gửi.`, confirm: `${out.number} đã xác nhận, hàng được giữ cho khách.`, deliver: `${out.number} đã xuất kho, tồn kho và công nợ đã cập nhật.` }[action]);
      navigate(`${BASE[kind]}?open=${out.id}`);
    } catch (e) { setError(message(e)); setBusy(false); }
  }
  const ready = !busy && doc.lines.length > 0 && doc.customer_id !== '';
  return <>
    <PageHead title={(id ? 'Sửa ' : 'Tạo ') + label.toLowerCase() + (doc.number ? ' ' + doc.number : '')}><Link className="button" to={BASE[kind] + (id ? '?open=' + id : '')}>Quay lại</Link></PageHead>
    <div className="doc-form">
      <div className="form-main">
        <section className="card lines-card">
          <ItemPicker sale plain={!shop} hint={shop ? undefined : `Tìm ${config.labels.item.toLowerCase()} để thêm`} warehouseId={doc.warehouse_id} exclude={doc.lines.map((l) => l.item_id)} onPick={(item) => change((d) => ({ lines: [...d.lines, {
            item_id: item.id, code: item.code, name: item.name, unit: item.unit, qty: 1, note: '', ...linePrice(item, book, customer, config), image: item.image ?? '', category: item.category }] }))} />
          {doc.lines.length ? <div className="table-wrap"><table className="table lines fold sale-lines">
            <thead><tr><th>{shop ? 'Hàng' : 'Tên'}</th><th className="num">Số lượng</th><th className="num">Đơn giá</th><th className="num">CK %</th><th className="num">Thành tiền</th><th /></tr></thead>
            <tbody>{doc.lines.map((l, i) => { const over = shop && stock && Number(l.qty) > available(l); return <tr key={l.item_id}><td className="line-name at-main"><div className="cell-item">{shop && <Photo item={l} config={config} />}<div><b>{l.name}</b>
              <small className={over ? 'text-danger' : ''} title={shop && stock ? `Tồn ${fmtQty(onHand(l))}, đã giữ cho đơn khác ${fmtQty(onHand(l) - available(l))}` : ''}>{shop ? <>{l.code} · {over ? 'chỉ còn' : 'còn'} {fmtQty(available(l))} {l.unit}</> : l.unit}</small><LineNote value={l.note} label={'Ghi chú ' + l.code} onChange={(v) => setLine(i, 'note', v)} /></div></div></td>
              <td className="num at-qty" data-label="Số lượng"><input className={'num-input' + (over ? ' invalid' : '')} type="number" min="0" step={qtyStep()} value={l.qty} aria-label={'Số lượng ' + l.code} onChange={(e) => setLine(i, 'qty', e.target.value)} /></td>
              <td className="num at-price" data-label="Đơn giá"><MoneyInput className="num-input wide" value={l.unit_price} aria-label={'Đơn giá ' + l.code} onChange={(v) => setLine(i, 'unit_price', v)} /></td>
              <td className="num at-pct" data-label="CK %"><input className="num-input pct" type="number" min="0" max="100" step="0.5" value={l.discount_pct} aria-label={'Chiết khấu ' + l.code} onChange={(e) => setLine(i, 'discount_pct', e.target.value)} /></td>
              <td className="num at-sum" data-label="Thành tiền"><b>{fmtMoney(lineAmount(l))}</b></td><td className="at-end"><button className="icon-btn" aria-label={'Bỏ ' + l.code} onClick={() => change((d) => ({ lines: d.lines.filter((_, j) => j !== i) }))}><Icon name="close" size={16} /></button></td></tr>; })}</tbody></table></div>
            : <Empty>Tìm và chọn {config.labels.itemShort} ở ô phía trên.</Empty>}
          {short && <p className="notice">Kho đang chọn không đủ hàng. Bạn vẫn xác nhận đơn được, rồi xuất từng phần khi có hàng.</p>}
        </section>
        <details className="card more-fields" open={Boolean(id)}><summary>{shop ? 'Giao hàng và thông tin khác' : 'Thông tin khác'}</summary>
          <div className="fields-3">
            <Field label={shop ? 'Địa chỉ giao' : 'Địa chỉ'} wide><input value={doc.address} onChange={(e) => set('address', e.target.value)} maxLength={300} /></Field>
            {shop && <Field label={config.labels.warehouse}><select value={doc.warehouse_id} onChange={(e) => set('warehouse_id', e.target.value)}>{warehouses?.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>}
            {isOrder ? <Field label="Hẹn giao"><input type="date" value={doc.expected_at} onChange={(e) => set('expected_at', e.target.value)} /></Field> : <Field label="Hiệu lực đến"><input type="date" value={doc.valid_until} onChange={(e) => set('valid_until', e.target.value)} /></Field>}
            <Field label="Ngày lập"><input type="datetime-local" value={doc.occurred_at} onChange={(e) => set('occurred_at', e.target.value)} /></Field>
            <Field label="Nhân viên bán"><select value={doc.salesperson} onChange={(e) => set('salesperson', e.target.value)}><option value="">Chưa chọn</option>{config.salespeople.map((s) => <option key={s}>{s}</option>)}</select></Field>
            {shop && <Field label="Kênh bán"><select value={doc.channel} onChange={(e) => set('channel', e.target.value)}><option value="">Chưa chọn</option>{config.channels.map((s) => <option key={s}>{s}</option>)}</select></Field>}
            {books && books.length > 0 && <Field label={config.labels.priceBook}><select value={doc.book_id ?? ''} onChange={(e) => { const b = books.find((x) => x.id === e.target.value); change((d) => ({ book_id: e.target.value, lines: reprice(d.lines, b, customer) })); }}><option value="">Giá bán chung</option>{books.filter((b) => b.running || b.id === doc.book_id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
            {isOrder && <Field label="Số ngày được nợ"><input type="number" min="0" value={doc.term_days} onChange={(e) => set('term_days', e.target.value)} /></Field>}
            <Field label="Ghi chú" wide><input value={doc.note} onChange={(e) => set('note', e.target.value)} maxLength={1000} /></Field>
          </div></details>
      </div>
      <aside className="card side">
        <section className="customer-card">
          <div className="field"><span>{config.labels.customer}</span><div className="with-add">
            <Combo label={config.labels.customer} value={doc.customer_id} placeholder="Tìm theo tên, SĐT" onPick={(v) => pickCustomer(v)} options={(customers ?? []).filter((c) => (c.active && (shop || c.code !== config.walkInCustomer)) || c.id === doc.customer_id).map((c) => ({ id: c.id, label: c.name, sub: [c.phone, c.group].filter(Boolean).join(' · ') }))} />
            <button type="button" className="button" aria-label={'Thêm ' + config.labels.customer.toLowerCase()} onClick={() => setAdding(true)}><Icon name="plus" size={18} /></button></div></div>
          {customer && <p className="customer-line">{[customer.group, shop && (customer.term_days ? `được nợ ${customer.term_days} ngày` : 'trả ngay')].filter(Boolean).join(', ')}
            {shop && customer.receivable !== 0 && <> · {customer.receivable < 0 ? 'trả trước' : 'đang nợ'} <b>{fmtMoney(Math.abs(customer.receivable))}</b></>}{shop && customer.overdue > 0 && <span className="text-danger"> · quá hạn {fmtMoney(customer.overdue)}</span>}</p>}
          {link && <link.Field doc={existing} customerId={doc.customer_id} value={doc.link ?? {}} onChange={(v) => set('link', v)} config={config} />}
        </section>
        <dl className="totals">
          <div><dt>{shop ? 'Tiền hàng' : 'Cộng'}</dt><dd>{fmtMoney(subtotal)}</dd></div>
          {(doc.discount > 0 || shown.includes('discount')) && <div><dt>Giảm giá</dt><dd><MoneyInput className="total-input" placeholder="0" aria-label="Giảm giá" value={doc.discount} onChange={(v) => set('discount', v)} /></dd></div>}
          {(doc.fee > 0 || shown.includes('fee')) && <div><dt>{config.labels.fee}</dt><dd><MoneyInput className="total-input" placeholder="0" aria-label={config.labels.fee} value={doc.fee} onChange={(v) => set('fee', v)} /></dd></div>}
          {config.taxRates.length > 1 && (doc.tax_rate > 0 || shown.includes('tax')) && <div><dt>VAT <select className="tax" aria-label="Thuế suất VAT" value={doc.tax_rate} onChange={(e) => set('tax_rate', Number(e.target.value))}>{config.taxRates.map((r) => <option key={r} value={r}>{r}%</option>)}</select></dt><dd>{fmtMoney(tax)}</dd></div>}
          <div className="extras">{([['discount', 'Giảm giá', doc.discount], ['fee', config.labels.fee, doc.fee], config.taxRates.length > 1 && ['tax', 'VAT', doc.tax_rate]] satisfies ([string, string, number] | false)[]).filter((x) => x !== false).filter((x) => !x[2] && !shown.includes(x[0])).map(([k, l]) => <button key={k} type="button" className="quiet" onClick={() => setShown([...shown, k])}>{l}</button>)}</div>
          <div className="grand"><dt>Tổng cộng</dt><dd>{fmtMoney(total)}</dd></div>
        </dl>
        {isOrder && <div className="pair"><Field label="Khách trả ngay" hint={total > 0 && pay.amount !== total && <button type="button" className="fill" onClick={() => setPay({ ...pay, amount: total })}>Trả đủ</button>}><MoneyInput placeholder="0" value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v })} /></Field>
          <Field label="Hình thức"><select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{config.paymentMethods.map((m) => <option key={m}>{m}</option>)}</select></Field></div>}
        {overLimit && <p className="notice">Sau đơn này khách nợ {fmtMoney(debtAfter)}, vượt hạn mức {fmtMoney(customer?.credit_limit)}.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {isOrder ? <div className="side-actions">
          <button className="button primary full" disabled={!ready || short} onClick={() => save('deliver')}>Xác nhận và xuất kho</button>
          <button className="button" disabled={!ready || pay.amount > 0} title={pay.amount > 0 ? 'Đơn nháp chưa thu tiền được' : ''} onClick={() => save('draft')}>Lưu nháp</button>
          <button className="button" disabled={!ready} onClick={() => save('confirm')}>Xác nhận đơn</button></div>
          : <div className="side-actions"><button className="button primary full" disabled={!ready} onClick={() => save('send')}>Lưu, đánh dấu đã gửi</button><button className="button full" disabled={!ready} onClick={() => save('draft')}>Lưu</button></div>}
      </aside>
    </div>
    {adding && <CustomerForm config={config} onClose={() => setAdding(false)} onSaved={async (cid) => { setAdding(false); const list = await read(customerList); reloadCustomers(); pickCustomer(cid, list); toast('Đã thêm khách.'); }} />}
  </>;
}
