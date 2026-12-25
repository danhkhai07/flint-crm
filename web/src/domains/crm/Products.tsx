// What the shop offers, for quotes to choose from: a name, a unit and a price. Stock and purchasing belong to other products.
import { useState, type FormEvent } from 'react';
import { Icon } from '../../kit/icons';
import { Lead, List, Money, State } from '../../kit/list';
import { Field, Modal, MoneyInput, PageHead, useForm, type PageProps } from '../../kit/ui';
import { message, useApi } from '../../shared/api';
import { normalize } from '../../shared/format';
import { can } from '../../shared/session';
import type { App, ItemView } from '../../shared/types.gen';
import { items, saveItem } from '../inventory/api';

function ProductForm({ item, config, onClose, onSaved }: { item: ItemView | null; config: App; onClose: () => void; onSaved: () => void }) {
  const { form, set, on } = useForm({ name: item?.name ?? '', unit: item?.unit ?? config.units[0] ?? '', price: item?.price ?? 0, active: item?.active ?? true }); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    // What this form does not show stays as it was.
    const kept = item && { code: item.code, category: item.category ?? '', barcode: item.barcode, min_stock: item.min_stock, note: item.note, fields: item.fields };
    try { await saveItem(item?.id, { ...kept, ...form }); onSaved(); } catch (x) { setError(message(x)); setBusy(false); }
  }
  return <Modal title={item ? 'Sửa sản phẩm, dịch vụ' : 'Thêm sản phẩm, dịch vụ'} onClose={onClose} footer={<><button type="button" className="button" onClick={onClose}>Bỏ qua</button><button className="button primary" form="product-form" disabled={busy}>Lưu</button></>}>
    <form id="product-form" className="form-grid" onSubmit={save}>
      <Field label="Tên" wide><input value={form.name} onChange={on('name')} required maxLength={200} autoFocus /></Field>
      <Field label="Giá"><MoneyInput value={form.price} onChange={on('price')} placeholder="0" /></Field>
      <Field label="Tính theo"><input list="unit-list" value={form.unit} onChange={on('unit')} required maxLength={30} /><datalist id="unit-list">{config.units.map((u) => <option key={u} value={u} />)}</datalist></Field>
      {item && <label className="check wide"><input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />Cho chọn khi lập báo giá</label>}
      {error && <p className="form-error wide" role="alert">{error}</p>}</form></Modal>;
}

export default function Products({ config, toast }: PageProps) {
  const { data, error, reload } = useApi(items); const [q, setQ] = useState(''); const [editing, setEditing] = useState<ItemView | 'new' | null>(null); const [shown, setShown] = useState(200); const may = can('prices');
  const rows = data?.filter((i) => normalize(i.code + ' ' + i.name).includes(normalize(q.trim())));
  const add = (look: string) => may && <button type="button" className={'button ' + look} onClick={() => setEditing('new')}><Icon name="plus" size={18} />Thêm sản phẩm, dịch vụ</button>;
  return <>
    <PageHead title={config.labels.item}>{add('primary')}</PageHead>
    <List name="l-product" rows={rows?.slice(0, shown)} error={error} count={rows?.length} onMore={() => setShown(shown + 300)} onOpen={may ? setEditing : undefined}
      search={{ q, onQ: setQ, placeholder: 'Tìm theo tên', values: {}, onChange: () => {}, fields: [] }}
      columns={[{ key: 'name', title: 'Tên', at: 'main', cell: (i) => <Lead title={i.name} tag={!i.active && <State>Đang ẩn</State>} /> },
        { key: 'unit', title: 'Tính theo', at: 'sub', width: '22%', cell: (i) => <span className="quiet">{i.unit}</span> },
        { key: 'price', title: 'Giá', num: true, at: 'end', width: '22%', cell: (i) => <Money value={i.price} /> }]}
      none={{ icon: 'box', title: 'Chưa có sản phẩm, dịch vụ nào', note: 'Ghi sẵn tên và giá để chọn nhanh khi lập báo giá.', action: add('') }} />
    {editing && <ProductForm item={editing === 'new' ? null : editing} config={config} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); toast('Đã lưu.'); }} />}
  </>;
}
