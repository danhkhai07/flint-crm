import { useEffect, useMemo, useState } from 'react';
import { DOC_TYPES, reasonLabels } from '../labels';
import { useApi, message, download } from '../../../shared/api';
import { fmtDateTime, fmtMoney, fmtQty, normalize, qtyStep } from '../../../shared/format';
import { useLocation } from '../../../shared/router';
import { can } from '../../../shared/session';
import { Link } from '../../../shared/router';
import { PageHead, Modal, Field, Empty, MoneyInput, Photo, useForm } from '../../../kit/ui';
import { List, Product, State, Money, Entry, Info } from '../../../kit/list';
import type { Fact } from '../../../kit/list';
import Import from '../../importing/Import';
import type { PageProps } from '../../../kit/ui';
import type { App, Balance, DocumentType, ItemView, SalesItemDetail, StockRow } from '../../../shared/types.gen';
import type { FormEvent } from 'react';
import { categories as categoryList, items, itemWithReturns, saveItem, saveItemPicture, stock, stockCsv, warehouses as warehouseList } from '../api';

// Shrinks a chosen photo in the browser, so the database only keeps a small picture.
async function shrink(file: File, size = 360) {
  const bitmap = await createImageBitmap(file).catch(() => { throw Error('Không đọc được ảnh này.'); });
  const side = Math.min(bitmap.width, bitmap.height); const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }); const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', .82);
}

export function ItemDetail({ id, config, onClose, onEdit }: { id: string; config: App; onClose: () => void; onEdit?: (item: SalesItemDetail) => void }) {
  const { data, error } = useApi(itemWithReturns(id));
  const reasons = reasonLabels(config); const balances = (data?.balances ?? []) as Balance[];
  return <Modal sheet title={data?.code ?? 'Đang tải…'} onClose={onClose}
    footer={onEdit && data && <button className="button primary" onClick={() => onEdit(data)}>Sửa thông tin</button>}>
    {error && <p className="form-error">{error}</p>}
    {data && <>
      <div className="item-hero"><Photo item={data} config={config} /><div><h3>{data.name}</h3><strong>{fmtMoney(data.price)}<small> {config.currency.symbol}/{data.unit}</small></strong>
        {!data.active ? <State>Ngừng bán</State> : data.on_hand <= 0 ? <State tone="red">Hết hàng</State> : data.on_hand <= data.min_stock ? <State tone="amber">Dưới mức {fmtQty(data.min_stock)}</State> : <State tone="green">Còn hàng</State>}</div></div>
      <dl className="stock-by">{balances.map((b) => <div key={b.warehouse_id}><dt>{b.name}</dt><dd>{fmtQty(b.qty)}</dd></div>)}<div className="all"><dt>Tổng tồn</dt><dd>{fmtQty(data.on_hand)} <small>{data.unit}</small></dd></div></dl>
      <Info rows={[['Nhóm', data.category], ['Giá vốn', can('cost') && fmtMoney(data.cost)], ['Định mức tồn', data.min_stock > 0 && fmtQty(data.min_stock)], ['Mã vạch', data.barcode], ...config.itemFields.map((f) => [f.label, data.fields[f.id] ?? ''] as Fact), ['Ghi chú', data.note]]} />
      <h3>Thẻ kho</h3>
      {data.ledger.length ? <ul className="history">{data.ledger.map((l) => { const paper = DOC_TYPES[l.type as DocumentType] as (typeof DOC_TYPES)[DocumentType] | undefined; const name = l.reversal ? 'Hủy phiếu' : l.return_id ? 'Khách trả hàng' : l.type === 'issue' ? reasons[l.reason ?? ''] : paper?.short;
        return <Entry key={l.id} icon={l.delta > 0 ? 'plus' : 'minus'} title={l.return_id ? <Link to={'/tra-hang?open=' + l.return_id}>{name} {l.number}</Link> : l.number && paper ? <Link to={paper.path + '?open=' + l.document_id}>{name} {l.number}</Link> : name ?? '—'}
          sub={[fmtDateTime(l.occurred_at), l.warehouse_name, can('cost') && 'vốn ' + fmtMoney(l.unit_cost)].filter(Boolean).join(' · ')} value={(l.delta > 0 ? '+' : '') + fmtQty(l.delta)} tone={l.delta > 0 ? 'text-green' : ''} note={'còn ' + fmtQty(l.balance_after)} />; })}</ul> : <Empty>Chưa có phát sinh.</Empty>}
    </>}
  </Modal>;
}

interface ItemFields { code: string; name: string; unit: string; category: string; barcode: string; cost: number; price: number; min_stock: number | string; note: string; fields: Record<string, string>; active: boolean; image?: string }
export function ItemForm({ item, config, onClose, onSaved }: { item: ItemView | SalesItemDetail | null; config: App; onClose: () => void; onSaved: () => void }) {
  const { data: categories } = useApi(categoryList);
  const { form, set, on } = useForm<ItemFields>(() => item ? { ...item, category: item.category ?? '' }
    : { code: '', name: '', unit: config.units[0] ?? '', category: '', barcode: '', cost: 0, price: 0, min_stock: 0, note: '', fields: {}, active: true });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { image = '', code, name, unit, category, barcode, cost, price, min_stock, note, fields, active } = form;
      const { id } = await saveItem(item?.id, { code, name, unit, category, barcode, cost, price, min_stock, note, fields, active });
      if (image !== (item?.image ?? '')) await saveItemPicture(id, image);
      onSaved();
    }
    catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  return <Modal title={item ? 'Sửa ' + config.labels.itemShort : 'Thêm ' + config.labels.item.toLowerCase()} onClose={onClose}
    footer={<><button className="button" onClick={onClose}>Bỏ qua</button><button className="button primary" form="item-form" disabled={busy}>Lưu</button></>}>
    <form id="item-form" className="form-grid" onSubmit={save}>
      <div className="wide image-field"><Photo item={form} config={config} /><div><label className="button">{form.image ? 'Đổi ảnh' : 'Chọn ảnh'}<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; try { set('image', await shrink(file)); setError(''); } catch (x) { setError(message(x)); } }} /></label>
        {form.image && <button type="button" className="linkish" onClick={() => set('image', '')}>Bỏ ảnh</button>}<small className="muted">Ảnh được cắt vuông và thu nhỏ trước khi lưu.</small></div></div>
      <Field label="Mã" hint={item ? '' : 'Bỏ trống để tự sinh'}><input value={form.code} onChange={on('code')} maxLength={40} /></Field>
      <Field label="Tên"><input value={form.name} onChange={on('name')} required maxLength={200} autoFocus /></Field>
      <Field label="Nhóm"><input list="category-list" value={form.category} onChange={on('category')} maxLength={80} />
        <datalist id="category-list">{categories?.map((c) => <option key={c} value={c} />)}</datalist></Field>
      <Field label="Đơn vị tính"><input list="unit-list" value={form.unit} onChange={on('unit')} required maxLength={30} />
        <datalist id="unit-list">{config.units.map((u) => <option key={u} value={u} />)}</datalist></Field>
      {!item && <Field label="Giá vốn ban đầu" hint="Tự cập nhật bình quân khi nhập hàng"><MoneyInput value={form.cost} onChange={on('cost')} /></Field>}
      <Field label="Giá bán"><MoneyInput value={form.price} onChange={on('price')} /></Field>
      <Field label="Định mức tồn tối thiểu"><input type="number" min="0" step={qtyStep()} value={form.min_stock} onChange={on('min_stock')} /></Field>
      <Field label="Mã vạch"><input value={form.barcode} onChange={on('barcode')} maxLength={60} /></Field>
      {config.itemFields.map((f) => <Field key={f.id} label={f.label}>
        <input value={form.fields[f.id] ?? ''} maxLength={200} onChange={(e) => set('fields', { ...form.fields, [f.id]: e.target.value })} /></Field>)}
      <Field label="Ghi chú" wide><textarea rows={2} value={form.note} onChange={on('note')} maxLength={1000} /></Field>
      {item && <label className="check wide"><input type="checkbox" checked={form.active} onChange={on('active')} /> Đang kinh doanh</label>}
      {error && <p className="form-error wide" role="alert">{error}</p>}
    </form>
  </Modal>;
}

const Level = ({ qty, min, unit, strong }: { qty: number; min: number; unit: string; strong?: boolean }) => <><span className={strong ? 'strong' : ''}>{fmtQty(qty)}</span> <span className="unit">{unit}</span>{qty <= 0 ? <small className="text-danger">hết hàng</small> : qty <= min && <small className="text-warn">dưới mức {fmtQty(min)}</small>}</>;

export default function Items({ config, toast }: PageProps) {
  const [shown, setShown] = useState(200);
  const { data, error, reload } = useApi(items);
  const { data: categories } = useApi(categoryList);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ category: '', unit: '', active: '', stock: '' });
  const [editing, setEditing] = useState<ItemView | SalesItemDetail | 'new' | null>(null); const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const units = useMemo(() => [...new Set((data ?? []).map((i) => i.unit))].sort(), [data]);
  const rows = (data ?? []).filter((i) => (!f.category || i.category === f.category) && (!f.unit || i.unit === f.unit)
    && (!f.active || String(i.active) === f.active)
    && (!f.stock || (f.stock === 'in' ? i.on_hand > 0 : f.stock === 'out' ? i.on_hand <= 0 : i.on_hand > 0 && i.on_hand <= i.min_stock))
    && normalize(i.code + ' ' + i.name + ' ' + i.barcode).includes(normalize(q)));
  return <>
    <PageHead title={config.labels.item}>
      {can('prices&stock') && <button className="button" onClick={() => setImporting(true)}>Nhập từ Excel</button>}
      {can('prices') && <button className="button primary" onClick={() => setEditing('new')}>Thêm {config.labels.itemShort}</button>}
    </PageHead>
    <List name="l-item" rows={data && rows.slice(0, shown)} error={error} onOpen={(i) => setViewing(i.id)} count={rows.length} onMore={() => setShown(shown + 300)}
      search={{ q, onQ: setQ, placeholder: 'Tìm tên, mã, mã vạch', values: f, onChange: setF, fields: [
      { key: 'category', label: 'Nhóm', type: 'select', options: (categories ?? []).map((c) => [c, c]) },
      { key: 'stock', label: 'Tồn kho', type: 'segmented', options: [['in', 'Còn hàng'], ['low', 'Dưới định mức'], ['out', 'Hết hàng']] },
      { key: 'active', label: 'Trạng thái', type: 'segmented', options: [['true', 'Đang kinh doanh'], ['false', 'Ngừng kinh doanh']] },
      { key: 'unit', label: 'Đơn vị tính', type: 'select', options: units.map((u) => [u, u]) },
    ] }}
      columns={[
        { key: 'item', title: config.labels.item, at: 'main', cell: (i) => <Product item={i} config={config} sub={i.code} tag={!i.active && <State>Ngừng bán</State>} /> },
        { key: 'category', title: 'Nhóm', cell: (i) => <span className="quiet">{i.category}</span> },
        { key: 'qty', title: 'Tồn kho', num: true, at: 'side', cell: (i) => <Level qty={i.on_hand} min={i.min_stock} unit={i.unit} /> },
        can('cost') && { key: 'cost', title: 'Giá vốn', num: true, cell: (i) => <Money value={i.cost} quiet /> },
        { key: 'price', title: 'Giá bán', num: true, at: 'end', cell: (i) => <Money value={i.price} /> },
      ]}
      foot={[`${rows.length.toLocaleString('vi-VN')} mã`]}
      none={{ icon: 'box', title: `Chưa có ${config.labels.itemShort} nào`, note: 'Nhập danh sách đang có trong Excel hoặc thêm từng món.', action: can('prices&stock') && <button className="button primary" onClick={() => setImporting(true)}>Nhập từ Excel</button> }} />
    {viewing && <ItemDetail id={viewing} config={config} onClose={() => setViewing(null)} onEdit={can('prices') ? (it) => { setViewing(null); setEditing(it); } : undefined} />}
    {importing && <Import kind="items" config={config} onClose={() => setImporting(false)} onDone={(text) => { setImporting(false); reload(); toast(text); }} />}
    {editing && <ItemForm item={editing === 'new' ? null : editing} config={config} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); reload(); toast('Đã lưu ' + config.labels.itemShort + '.'); }} />}
  </>;
}

export function Stock({ config, toast }: PageProps) {
  const [shown, setShown] = useState(200);
  const loc = useLocation();
  const initial = new URLSearchParams(loc.split('?')[1]).get('filter') ?? '';
  const { data: warehouses } = useApi(warehouseList);
  const { data: categories } = useApi(categoryList);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ warehouse: '', category: '', filter: initial });
  useEffect(() => setF((cur) => ({ ...cur, filter: initial })), [initial]);
  const wh = f.warehouse;
  const { data, error } = useApi(stock(f));
  const [viewing, setViewing] = useState<string | null>(null);
  const rows = (data ?? []).filter((i) => normalize(i.code + ' ' + i.name).includes(normalize(q)));
  const active = (warehouses ?? []).filter((w) => w.active);
  const total = rows.reduce((s, r) => s + r.value, 0);
  return <>
    <PageHead title="Tồn kho">
      {can('stock&cost') && <button className="button" onClick={() => void download(stockCsv(f), 'ton-kho.csv').catch((e: unknown) => toast(message(e), 'error'))}>Xuất Excel</button>}
      {config.warehousePages && can('stock') && <Link className="button primary" to="/kiem-kho/moi">Kiểm kho</Link>}
    </PageHead>
    <List name="l-stock" rows={data && rows.slice(0, shown)} error={error} onOpen={(r) => setViewing(r.id)} count={rows.length} onMore={() => setShown(shown + 300)}
      search={{ q, onQ: setQ, placeholder: 'Tìm tên, mã', values: f, onChange: setF, fields: [
      { key: 'warehouse', label: config.labels.warehouse, type: 'select', all: 'Tất cả ' + config.labels.warehouse.toLowerCase(), options: active.map((w) => [w.id, w.name]) },
      { key: 'filter', label: 'Trạng thái tồn', type: 'segmented', options: [['in', 'Còn hàng'], ['low', 'Sắp hết'], ['out', 'Hết hàng']] },
      { key: 'category', label: 'Nhóm', type: 'select', options: (categories ?? []).map((c) => [c, c]) },
    ] }}
      columns={[
        { key: 'item', title: config.labels.item, at: 'main', cell: (r) => <Product item={r} config={config} sub={r.code} /> },
        ...(!wh && active.length > 1 ? active.map((w) => ({ key: w.id, title: w.name, num: true, cell: (r: StockRow) => <span className="quiet">{fmtQty(r.per_warehouse[w.id] ?? 0)}</span> })) : []),
        { key: 'qty', title: wh ? 'Tồn' : 'Tổng tồn', num: true, at: 'end', cell: (r) => <Level qty={r.qty} min={r.min_stock} unit={r.unit} strong /> },
        ...(can('cost') ? [{ key: 'cost', title: 'Giá vốn', num: true, cell: (r: StockRow) => <Money value={r.cost} quiet /> }, { key: 'value', title: 'Giá trị tồn', num: true, at: 'side' as const, cell: (r: StockRow) => <Money value={r.value} quiet /> }] : []),
      ]}
      foot={[`${rows.length.toLocaleString('vi-VN')} mã`, rows.some((r) => r.low) && ['Cần nhập thêm', `${rows.filter((r) => r.low).length} mã`, 'text-warn'], can('cost') && ['Giá trị tồn', fmtMoney(total)]]}
      none={{ icon: 'box', title: 'Chưa có hàng trong kho', note: 'Nhập hàng hoặc kiểm kho để ghi số lượng đang có.' }} />
    {viewing && <ItemDetail id={viewing} config={config} onClose={() => setViewing(null)} />}
  </>;
}
