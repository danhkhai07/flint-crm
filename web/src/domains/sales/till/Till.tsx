import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bookFor, bookPrice, lineAmount, linePrice } from '../../pricing/price';
import { uid, useApi, message, read } from '../../../shared/api';
import { fmtMoney, fmtQty } from '../../../shared/format';
import { navigate, replaceUrl } from '../../../shared/router';
import { Combo, MoneyInput } from '../../../kit/ui';
import { Icon } from '../../../kit/icons';
import { calm, fly, Rolling, Thumb } from '../../../kit/motion';
import { PickSlip, ReturnSlip, usePrint, Till as TillSlip } from '../print';
import { CustomerForm } from '../Customers';
import { blank, billName, totals, fromOrder, store, DEFAULTS, MAX_BILLS } from './bill';
import { GoodsSearch, QuickPick } from './Goods';
import Lines from './Lines';
import { Pay, payState, Done } from './Pay';
import ReturnPane from './Return';
import { MyShift } from '../../shifts/Shifts';
import { Burger, Recent, Options, Shortcuts } from './Burger';
import type { PageProps } from '../../../kit/ui';
import type { App, Book, CustomerRow, DocRow, DocView, ReturnView, Sellable } from '../../../shared/types.gen';
import { warehouses as warehouseList } from '../../inventory/api';
import { books as bookList } from '../../pricing/api';
import { customers as customerList, order, saveDoc, sellable } from '../api';
import type { Bill as PrintedBill, Cash } from '../print';
import type { Bill, BillLine, BillType, Change, Settings, Ship } from './bill';
import type { DoneProps, PayKind } from './Pay';

function useNarrow() {
  const q = useMemo(() => window.matchMedia('(max-width: 820px)'), []); const [on, setOn] = useState(q.matches);
  useEffect(() => { const f = () => setOn(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return on;
}

function ShipForm({ ship, onChange, config, onClose }: { ship: Ship; onChange: (ship: Ship) => void; config: App; onClose: () => void }) {
  const set = <K extends keyof Ship>(k: K, v: Ship[K]) => onChange({ ...ship, [k]: v }); const [more, setMore] = useState(Boolean(ship.tracking || ship.cost || ship.note));
  return <section className="panel-box" aria-label="Thông tin giao hàng"><header><b>Giao hàng</b><button type="button" className="icon-btn" aria-label="Bỏ giao hàng" onClick={onClose}><Icon name="close" size={16} /></button></header>
    <div className="pair"><input value={ship.recipient} placeholder="Người nhận" aria-label="Người nhận" maxLength={120} onChange={(e) => set('recipient', e.target.value)} />
      <input value={ship.phone} placeholder="Điện thoại" aria-label="Điện thoại" inputMode="tel" maxLength={60} onChange={(e) => set('phone', e.target.value)} /></div>
    <input value={ship.address} placeholder="Địa chỉ giao" aria-label="Địa chỉ giao" maxLength={300} onChange={(e) => set('address', e.target.value)} />
    <div className="pair"><select aria-label="Đơn vị giao" value={ship.carrier} onChange={(e) => set('carrier', e.target.value)}><option value="">Đơn vị giao</option>{config.carriers.map((c) => <option key={c}>{c}</option>)}</select>
      <label className="check"><input type="checkbox" checked={ship.cod} onChange={(e) => set('cod', e.target.checked)} />Thu hộ</label></div>
    {more ? <><div className="pair"><input value={ship.tracking} placeholder="Mã vận đơn" aria-label="Mã vận đơn" maxLength={60} onChange={(e) => set('tracking', e.target.value)} /><MoneyInput placeholder="Phí trả đơn vị giao" aria-label="Phí trả đơn vị giao" value={ship.cost} onChange={(v) => set('cost', v)} /></div>
      <input value={ship.note} placeholder="Ghi chú giao hàng" aria-label="Ghi chú giao hàng" maxLength={300} onChange={(e) => set('note', e.target.value)} /></> : <button type="button" className="quiet" onClick={() => setMore(true)}>Mã vận đơn, phí, ghi chú</button>}
  </section>;
}

export default function TillPage({ config, toast }: PageProps) {
  const disk = useMemo(() => store(config), []); const saved = useMemo(disk.load, []);
  const [bills, setBills] = useState<Bill[]>(saved.bills.length ? saved.bills : [blank([])]); const [current, setCurrent] = useState(saved.current ?? '');
  const [wh, setWh] = useState(saved.wh ?? ''); const [cashier, setCashier] = useState(saved.staff ?? (config.user && config.salespeople.includes(config.user.name) ? config.user.name : '')); const [settings, setSettings] = useState<Settings>({ ...DEFAULTS, ...saved.settings });
  const [step, setStep] = useState('cart'); const [done, setDone] = useState<DoneProps | null>(null); const [dialog, setDialog] = useState(''); const [cartOpen, setCartOpen] = useState(false); const [busy, setBusy] = useState(false); const [fail, setFail] = useState('');
  const [slip, print] = usePrint(); const search = useRef<HTMLInputElement>(null); const returnNow = useRef<(() => void) | null>(null); const narrow = useNarrow();
  const { data: warehouses } = useApi(warehouseList); const { data: customers, reload: reloadCustomers } = useApi(customerList); const { data: books } = useApi(bookList);
  const bill = bills.find((b) => b.key === current) ?? bills[0]!; // there is always one bill open
  const active = (warehouses ?? []).filter((w) => w.active); const warehouse = active.find((w) => w.id === (bill.wh || wh)) ?? active[0];
  const { data: stock, reload: reloadStock, error } = useApi(warehouse ? sellable(warehouse.id) : null);
  useEffect(() => disk.save({ bills, current, wh, staff: cashier, settings }), [bills, current, wh, cashier, settings]);
  useEffect(() => { document.querySelector('.bill-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [bill.key, bills.length]);
  const staff = bill.order?.salesperson ?? cashier; const setStaff = (v: string) => bill.order?.salesperson !== undefined ? patch((b) => ({ order: b.order && { ...b.order, salesperson: v } })) : setCashier(v); // an existing order keeps its own seller

  const items = useMemo(() => new Map((stock ?? []).map((i) => [i.id, i])), [stock]);
  const lines = bill.lines.filter((l) => !stock || items.has(l.item_id)).map((l) => ({ ...l, item: items.get(l.item_id) }));
  const picked = new Map(lines.map((l) => [l.item_id, Number(l.qty) || 0]));
  const walkIn = customers?.find((c) => c.code === config.walkInCustomer); const customer = customers?.find((c) => c.id === bill.customer_id);
  const autoBook = bookFor(books, customer); const book = bill.book === 'auto' ? autoBook : books?.find((b) => b.id === bill.book);
  const isReturn = bill.type === 'return'; const isOrder = bill.type === 'order';
  const sum = totals(bill, lines, config); const checkStock = !isOrder && !config.allowNegativeStock;
  const short = checkStock && lines.some((l) => l.item !== undefined && Number(l.qty) > l.item.qty);
  const noAddress = bill.ship && !(bill.ship.recipient.trim() && bill.ship.phone.trim() && bill.ship.address.trim());
  const ready = lines.length > 0 && !short && !noAddress && lines.every((l) => Number(l.qty) > 0) && Boolean(customer ?? walkIn);
  const isWalkIn = !customer || customer.id === walkIn?.id; const kind: PayKind = isOrder ? 'order' : bill.ship?.cod ? 'cod' : 'sale'; const pay = payState(bill, sum.due, kind, customer, isWalkIn, config);
  const patch = (fn: Change) => setBills((all) => all.map((b) => b.key === bill.key ? { ...b, ...fn(b) } : b));
  const setLine = (id: string, change: Partial<BillLine>) => patch((b) => ({ lines: b.lines.map((l) => l.item_id === id ? { ...l, ...change } : l) }));
  const remove = (id: string) => patch((b) => ({ lines: b.lines.filter((l) => l.item_id !== id) }));
  const canPick = (i: Sellable) => !isReturn && (i.qty > 0 || !checkStock); const priceOf = (i: Sellable) => bookPrice(i, book, config.priceRounding);
  const flight = useRef<{ id: string; from?: DOMRect; src?: string } | null>(null);
  useLayoutEffect(() => { // the picked picture travels to its row, on a phone to the bar with the total
    const f = flight.current; flight.current = null; if (!f) return;
    const row = document.querySelector<HTMLElement>(`.bill-line[data-key="${f.id}"]`); const sheet = row?.closest('.bill-sheet');
    if (narrow) { fly(f.from, document.querySelector('.pos-bar strong'), f.src); return; }
    if (row && sheet) { const low = row.offsetTop + row.offsetHeight - sheet.clientHeight; if (row.offsetTop < sheet.scrollTop || low > sheet.scrollTop) sheet.scrollTop = Math.max(0, low + 8); }
    fly(f.from, row?.querySelector('.photo'), f.src); row?.animate([{ backgroundColor: 'var(--tint)' }, { backgroundColor: 'transparent' }], { duration: calm() ? 500 : 900, easing: 'ease-out' });
  }, [bills]);
  function add(item: Sellable, el?: Element | null) {
    const img = el?.querySelector<HTMLImageElement>('img.photo'); flight.current = { id: item.id, from: img?.getBoundingClientRect(), src: img?.currentSrc };
    if (step !== 'cart') { setStep('cart'); setDone(null); }
    patch((b) => ({ lines: b.lines.some((l) => l.item_id === item.id) ? b.lines.map((l) => l.item_id === item.id ? { ...l, qty: (Number(l.qty) || 0) + 1 } : l)
      : [...b.lines, { item_id: item.id, qty: 1, note: '', ...linePrice(item, book, customer, config) }] }));
  }
  // Prices follow the customer and the price book; a price typed by hand stays.
  const reprice = (list: BillLine[], b: Book | undefined, c: CustomerRow | undefined) => list.map((l) => { const item = items.get(l.item_id); return l.fixed || !item ? l : { ...l, ...linePrice(item, b, c, config) }; });
  const shipTo = (c: CustomerRow | undefined, old?: Ship): Ship => ({ carrier: '', tracking: '', packages: 1, cost: 0, note: '', cod: true, ...old, recipient: c?.contact || (c?.id === walkIn?.id ? '' : c?.name) || '', phone: c?.phone ?? '', address: c?.address ?? '' });
  function setCustomer(id: string, list = customers) {
    const c = list?.find((x) => x.id === id);
    patch((b) => ({ customer_id: id, lines: reprice(b.lines, b.book === 'auto' ? bookFor(books, c) : book, c), ...(b.ship && { ship: shipTo(c, b.ship) }) }));
  }
  const setBook = (id: string) => patch((b) => ({ book: id, lines: reprice(b.lines, id === 'auto' ? autoBook : books?.find((x) => x.id === id), customer) }));
  // the less used parts of a sale stay out of sight until they are asked for
  const shown = (k: string) => bill.open.includes(k); const show = (k: string) => patch((b) => ({ open: [...b.open, k] }));
  const deliver = () => patch((b) => ({ type: 'sale', ship: shipTo(customer), given: null, open: [...b.open, 'fee'] }));
  const preorder = (on: boolean) => patch(() => ({ type: on ? 'order' : 'sale', n: blank(bills, on ? 'order' : 'sale').n, ship: null, given: null, split: null, method: '' }));

  const open = (key: string) => { setCurrent(key); setStep('cart'); setDone(null); setFail(''); };
  function addBill(type: BillType, more?: Partial<Bill>) {
    if (bills.length >= MAX_BILLS) { toast(`Tối đa ${MAX_BILLS} phiếu cùng lúc, đóng bớt trước đã.`, 'error'); return; }
    const [only] = bills; const spare = Boolean(bills.length === 1 && only?.type === 'sale' && !only.lines.length && !only.customer_id && more); // an untouched tab gives way
    const b = blank(spare ? [] : bills, type, more); setBills(spare ? [b] : [...bills, b]); open(b.key); setDialog('');
  }
  function openOrder(d: DocView) {
    const there = bills.find((b) => b.type !== 'return' && b.order?.id === d.id); if (there) { open(there.key); setDialog(''); return; }
    if (d.deliveries?.length || !['draft', 'confirmed'].includes(d.status)) { toast('Đơn đã xuất kho một phần, xử lý tiếp ở trang quản lý.', 'error'); return; }
    addBill('sale', { ...fromOrder(d), wh: d.warehouse_id ?? '' }); // the tab keeps the order's warehouse, other tabs stay on the till's own
  }
  function openReturn(d: DocRow | DocView) {
    const there = bills.find((b) => b.type === 'return' && b.order?.id === d.id); if (there) { open(there.key); setDialog(''); return; }
    addBill('return', { order: { id: d.id, number: d.number }, wh: d.warehouse_id ?? '', back: {} });
  }
  function closeBill(key: string) { const rest = bills.filter((b) => b.key !== key); const list = rest.length ? rest : [blank([])]; setBills(list); if (key === bill.key) open(list.at(-1)!.key); }
  const askClose = (b: Bill) => { if (!(b.lines.length || Object.values(b.back ?? {}).some(Number)) || window.confirm(`Đóng ${billName(b)}? ${b.order ? 'Chứng từ gốc vẫn giữ nguyên.' : 'Hàng đã chọn sẽ mất.'}`)) closeBill(b.key); };
  useEffect(() => { // links from the management pages
    const query = new URLSearchParams(window.location.search); const [kind, id] = [...query].find(([k]) => ['order', 'return'].includes(k)) ?? [];
    if (!id) return; replaceUrl('/pos');
    read(order(id)).then(kind === 'order' ? openOrder : openReturn).catch((e: unknown) => toast(message(e), 'error'));
  }, []);

  const clearBill = () => patch(() => ({ lines: [], back: {}, discount: 0, customer_id: '', note: '', ship: null, given: null, method: '', split: null, open: [], req: uid(), order: isReturn ? bill.order : null })); // a reload must not offer the same bill again
  async function submit() {
    if (!ready || pay.blocked || busy) return; setBusy(true); setFail('');
    try { await finish({ amount: pay.amount, list: pay.list }, { given: pay.cash && !pay.debt ? pay.given : 0, change: pay.change }); } catch (e) { setFail(message(e)); setCartOpen(true); } finally { setBusy(false); }
  }
  async function finish(payment: { amount: number; list: { method: string; amount: number; note?: string }[] }, cash: Cash) {
    const who = customer ?? walkIn; if (!who || !warehouse) return; const at = new Date().toISOString(); const o = bill.order;
    const doc = await saveDoc('order', o?.id, { action: isOrder ? 'confirm' : 'deliver', customer_id: who.id, warehouse_id: warehouse.id, salesperson: staff, book_id: book?.id ?? '', note: bill.note,
      channel: o ? o.channel : config.channels[0] ?? '', address: bill.ship?.address ?? o?.address ?? who.address, ...(o && { occurred_at: o.occurred_at, term_days: o.term_days }), delivered_at: at, expected_at: bill.expected_at,
      discount: sum.discount, tax_rate: sum.rate, fee: bill.fee, lines: lines.map(({ item_id, qty, unit_price, discount_pct, note }) => ({ item_id, qty, unit_price, discount_pct: Number(discount_pct) || 0, note: note ?? '' })),
      ...(payment.amount > 0 && { pay: payment.list }), ...(o && { rev: o.rev }), ...(bill.ship && { ship: { ...bill.ship, packages: Number(bill.ship.packages) || 1, cod: bill.ship.cod ? sum.due - payment.amount : 0 } }) }, bill.req);
    if (doc.total !== sum.total) toast(`Phiếu này đã được lưu trước đó thành ${doc.number}. Kiểm tra lại trước khi bán tiếp.`, 'error');
    const ship = doc.shipments?.[0]; const paper = <TillSlip doc={doc} cash={o?.paid ? null : cash} config={config} />;
    setDone({ title: isOrder ? `Đã đặt hàng ${doc.number}` : ship ? `Đã tạo vận đơn ${ship.number}` : `Đã bán ${doc.number}`,
      big: cash.change > 0 ? ['Tiền thối', cash.change] : ship?.cod_pending ? ['Thu hộ khi giao', ship.cod_pending] : doc.remaining > 0 ? [isOrder ? 'Còn phải trả' : 'Khách còn nợ', doc.remaining] : ['Đã thu', doc.paid],
      buttons: [[isOrder ? 'In phiếu đặt hàng' : 'In hóa đơn', () => print(paper)], ...(isOrder || ship ? [['In phiếu nhặt hàng', () => print(<PickSlip doc={doc} config={config} />)]] satisfies DoneProps['buttons'] : [])] });
    setStep('done'); clearBill(); reloadStock(); reloadCustomers(); if (settings.autoPrint) print(paper);
  }
  function returned(r: ReturnView) {
    const paper = <ReturnSlip doc={r} config={config} />;
    setDone({ title: `Đã nhận trả hàng ${r.number}`, big: r.pending > 0 ? ['Còn phải hoàn khách', r.pending] : r.refunded > 0 ? ['Đã hoàn khách', r.refunded] : ['Đã trừ vào nợ', r.total], buttons: [['In phiếu trả hàng', () => print(paper)]] });
    setStep('done'); clearBill(); reloadStock(); reloadCustomers(); if (settings.autoPrint) print(paper);
  }
  function next() { closeBill(bill.key); setCartOpen(false); setTimeout(() => search.current?.focus()); }
  const draftDoc = (): PrintedBill => ({ number: billName(bill), occurred_at: new Date().toISOString(), customer: customer ?? walkIn, salesperson: staff, warehouse_name: warehouse?.name, note: bill.note, ...sum, tax_rate: sum.rate, fee: bill.fee, paid: 0,
    lines: lines.map((l) => ({ ...l, code: l.item?.code, name: l.item?.name ?? '', unit: l.item?.unit, amount: lineAmount(l) })) });

  const keys = useRef<Record<string, () => void>>({}); keys.current = { F3: () => { search.current?.focus(); search.current?.click(); search.current?.select(); }, F4: () => { setCartOpen(true); const focus = () => document.getElementById('pos-customer')?.focus(); focus(); if (document.activeElement?.id !== 'pos-customer') setTimeout(focus, 30); }, F6: () => addBill('sale'),
    F9: () => { if (step !== 'cart' || (narrow && !cartOpen)) { if (step === 'cart') setCartOpen(true); return; } if (isReturn) returnNow.current?.(); else submit(); }, F8: () => { setCartOpen(true); setTimeout(() => document.getElementById('pos-given')?.focus()); } };
  useEffect(() => {
    const on = (e: KeyboardEvent) => { const act = keys.current[e.key]; if (act && !document.body.classList.contains('modal-open')) { e.preventDefault(); act(); } };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  }, []);

  const hasLines = lines.length > 0; const extra = (k: string, label: string, icon: string, onClick = () => show(k)) => <button key={k} type="button" onClick={onClick}><Icon name={icon} />{label}</button>;
  const chipName = (b: Bill) => { const c = customers?.find((x) => x.id === b.customer_id); return b.order || !c || c.id === walkIn?.id ? billName(b) : c.name; };
  const chosenWh = active.length > 1 && <label className="burger-row"><Icon name="box" /><span>{config.labels.warehouse}</span><select aria-label={config.labels.warehouse} value={warehouse?.id} onChange={(e) => bill.order ? patch(() => ({ wh: e.target.value })) : setWh(e.target.value)}>{active.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>;
  const chosenStaff = <label className="burger-row"><Icon name="person" /><span>Nhân viên</span><select aria-label="Nhân viên bán" value={staff} onChange={(e) => setStaff(e.target.value)}><option value="">Chưa chọn</option>{config.salespeople.map((x) => <option key={x}>{x}</option>)}</select></label>;
  const closeSide = <button className="icon-btn only-small" aria-label="Đóng giỏ hàng" onClick={() => setCartOpen(false)}><Icon name="close" /></button>;

  return <div className={'pos' + (cartOpen ? ' cart-open' : '')}>
    <GoodsSearch inputRef={search} items={stock} canPick={canPick} priceOf={priceOf} onAdd={add} multi={settings.multiPick} off={isReturn} config={config} toast={toast} />
    <header className="pos-top">
      <div className="bill-tabs" role="tablist" aria-label="Phiếu đang mở">{bills.map((b) => <span key={b.key} className={'bill-tab ' + b.type + (b.key === bill.key ? ' on' : '')}><button role="tab" aria-selected={b.key === bill.key} onClick={() => open(b.key)}>{chipName(b)}</button>
        {(bills.length > 1 || b.order) && <button aria-label={`Đóng ${chipName(b)}`} onClick={() => askClose(b)}><Icon name="close" size={13} /></button>}</span>)}<Thumb of=".bill-tab.on" /></div>
      <button className="icon-btn new-bill" aria-label="Mở phiếu mới" title="Mở phiếu mới (F6)" disabled={bills.length >= MAX_BILLS} onClick={() => addBill('sale')}><Icon name="plus" size={18} /></button>
      <Burger choices={<>{chosenWh}{chosenStaff}</>} groups={[
        [{ icon: 'order', label: 'Chứng từ gần đây', onClick: () => setDialog('invoice') }, { icon: 'undo', label: 'Khách trả hàng', onClick: () => setDialog('pick-return') }, config.shifts !== 'off' && { icon: 'money', label: 'Ca làm việc', onClick: () => setDialog('shift') },
          { icon: 'print', label: 'In phiếu tạm tính', onClick: () => print(<TillSlip draft doc={draftDoc()} config={config} />), off: !hasLines }, { icon: 'box', label: 'In phiếu nhặt hàng', onClick: () => print(<PickSlip doc={draftDoc()} config={config} />), off: !hasLines }],
        [{ icon: 'sliders', label: 'Tùy chọn', onClick: () => setDialog('options') }, { icon: 'keyboard', label: 'Phím tắt', onClick: () => setDialog('keys') }, { icon: 'home', label: 'Về quản lý', onClick: () => navigate('/') }]]} />
    </header>

    {isReturn && bill.order && step === 'cart' ? <ReturnPane key={bill.key} bill={bill} from={bill.order.id} patch={patch} config={config} warehouse={warehouse} staff={staff} payRef={returnNow} onDone={returned} aside={<header className="panel-head"><h2>Hoàn tiền</h2>{closeSide}</header>} />
      : <><section className="pos-main" aria-label="Hàng khách mua">
        {error && <p className="form-error">{error}</p>}
        <div className="bill-sheet">{!isReturn && <Lines lines={lines} noGoods={stock?.length === 0} config={config} settings={settings} onSet={setLine} onRemove={remove} checkStock={checkStock} />}</div>
        {settings.cards && !isReturn && <QuickPick items={stock} picked={picked} canPick={canPick} priceOf={priceOf} onAdd={add} showStock={settings.stock} config={config} />}
      </section>
      <aside className="pos-cart" aria-label="Thanh toán">
        {step === 'done' && done ? <Done {...done} onNext={next} /> : <>
          {(bill.order || isOrder || narrow) && <header className="panel-head"><h2>{bill.order ? 'Đơn ' + bill.order.number : isOrder ? 'Đặt trước' : 'Thanh toán'}</h2>{isOrder && !bill.order && <button type="button" className="quiet" onClick={() => preorder(false)}>Bán ngay</button>}{closeSide}</header>}
          <div className="panel-body">
            <div className="who"><Icon name="person" /><Combo id="pos-customer" label={config.labels.customer} value={bill.customer_id} placeholder={walkIn?.name ?? 'Chọn khách'} onPick={setCustomer}
              options={[...(walkIn ? [{ id: '', label: walkIn.name, sub: '' }] : []), ...(customers ?? []).filter((c) => c.active && c.id !== walkIn?.id).map((c) => ({ id: c.id, label: c.name, sub: c.phone }))]} />
              <button className="icon-btn" aria-label="Thêm khách hàng" onClick={() => setDialog('customer')}><Icon name="plus" size={18} /></button>
              {!isWalkIn && (book || customer.receivable > 0) && <p>{book?.name}{customer.receivable > 0 && <span className={customer.overdue ? 'text-danger' : ''}>Đang nợ {fmtMoney(customer.receivable)}</span>}</p>}</div>
            {bill.ship && <ShipForm ship={bill.ship} config={config} onChange={(ship) => patch(() => ({ ship }))} onClose={() => patch(() => ({ ship: null, fee: bill.order ? bill.fee : 0, given: null, open: bill.open.filter((k) => k !== 'fee') }))} />}
            <div className="sums">
              {(bill.discount > 0 || shown('discount')) && <div><label htmlFor="pos-discount">Giảm giá</label><span className="with-unit"><MoneyInput id="pos-discount" autoFocus={!bill.discount} placeholder="0" value={bill.discount} onChange={(v) => patch((b) => ({ discount: b.unit === '%' ? Math.min(100, v) : v }))} />
                <button type="button" aria-label={`Đổi sang giảm theo ${bill.unit === '%' ? 'số tiền' : 'phần trăm'}`} onClick={() => patch((b) => ({ unit: b.unit === '%' ? 'đ' : '%', discount: 0 }))}>{bill.unit === '%' ? '%' : config.currency.symbol}</button></span></div>}
              {(bill.fee > 0 || shown('fee')) && <div><label htmlFor="pos-fee">{config.labels.fee}</label><MoneyInput id="pos-fee" placeholder="0" value={bill.fee} onChange={(v) => patch(() => ({ fee: v }))} /></div>}
              {(sum.rate > 0 || (shown('more') && config.taxRates.length > 1)) && <div><label>VAT <select className="tax" aria-label="Thuế suất VAT" value={sum.rate} onChange={(e) => patch(() => ({ tax: Number(e.target.value) }))}>{config.taxRates.map((x) => <option key={x} value={x}>{x}%</option>)}</select></label><span>{fmtMoney(sum.tax)}</span></div>}
              {shown('more') && books && books.length > 0 && <div><label htmlFor="pos-book">{config.labels.priceBook}</label><select id="pos-book" aria-label="Bảng giá" value={bill.book} onChange={(e) => setBook(e.target.value)}><option value="auto">{autoBook ? autoBook.name : 'Giá bán chung'}</option>{autoBook && <option value="none">Giá bán chung</option>}{books.filter((b) => b.running && b.id !== autoBook?.id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
              {isOrder && <div><label htmlFor="pos-expected">Hẹn giao</label><input id="pos-expected" type="date" value={bill.expected_at} onChange={(e) => patch(() => ({ expected_at: e.target.value }))} /></div>}
              {(bill.order?.paid ?? 0) > 0 && <div><span>Đã trả trước</span><span>−{fmtMoney(bill.order?.paid)}</span></div>}
              {(bill.note || shown('note')) && <input value={bill.note} autoFocus={!bill.note} maxLength={1000} placeholder="Ghi chú đơn hàng" aria-label="Ghi chú đơn hàng" onChange={(e) => patch(() => ({ note: e.target.value }))} />}
            </div>
            <div className="extras acts">{!bill.discount && !shown('discount') && extra('discount', 'Giảm giá', 'tag')}{!bill.ship && !isOrder && extra('ship', 'Giao hàng', 'truck', deliver)}{!isOrder && !bill.order && !bill.ship && extra('order', 'Đặt trước', 'clock', () => preorder(true))}
              {!bill.note && !shown('note') && extra('note', 'Ghi chú', 'note')}{!shown('more') && (config.taxRates.length > 1 || (books?.length ?? 0) > 0) && extra('more', 'Khác', 'sliders')}</div>
          </div>
          <footer className="panel-foot">
            <div className="grand"><span>{fmtQty(sum.count)} món</span><strong><Rolling value={sum.due} format={fmtMoney} /></strong></div>
            {hasLines && <Pay pay={pay} due={sum.due} kind={kind} config={config} isWalkIn={isWalkIn} customer={customer} onChange={(v) => patch(() => v)} />}
            {noAddress && hasLines && <p className="notice">Nhập người nhận, điện thoại và địa chỉ giao.</p>}
            {fail && <p className="form-error" role="alert">{fail}</p>}
            <button className={'pos-cta' + (busy ? ' busy' : '')} disabled={!ready || pay.blocked || busy} onClick={submit}>{busy ? 'Đang lưu…' : isOrder ? 'Lưu đơn đặt trước' : bill.ship ? 'Giao hàng' : 'Thanh toán'}<kbd>F9</kbd></button>
          </footer></>}
      </aside></>}
    <button className="pos-bar" disabled={!hasLines && !isReturn} onClick={() => setCartOpen(true)}><span>{isReturn ? 'Hoàn tiền' : `Thanh toán · ${fmtQty(sum.count)} món`}</span>{!isReturn && <strong><Rolling value={sum.due} format={fmtMoney} /></strong>}</button>

    {dialog === 'customer' && <CustomerForm config={config} onClose={() => setDialog('')} onSaved={async (id) => { setDialog(''); const list = await read(customerList); reloadCustomers(); setCustomer(id, list); }} />}
    {['invoice', 'pick-return'].includes(dialog) && <Recent returning={dialog === 'pick-return'} onClose={() => setDialog('')} onReturn={openReturn} onProcess={openOrder} onPrint={(d) => print(<TillSlip doc={d} config={config} />)} />}
    {dialog === 'shift' && <MyShift config={config} toast={toast} onClose={() => setDialog('')} />}
    {dialog === 'options' && <Options settings={settings} onChange={setSettings} onClose={() => setDialog('')} />}
    {dialog === 'keys' && <Shortcuts onClose={() => setDialog('')} />}
    {slip}
  </div>;
}
