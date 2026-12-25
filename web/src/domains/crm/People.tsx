// The customer list of the CRM: who they are to us, who looks after them, when we last spoke and what comes next.
import { useEffect, useState } from 'react';
import type { FilterField } from '../../kit/filters';
import { Icon } from '../../kit/icons';
import { List, Money, Person, State } from '../../kit/list';
import { Menu, Modal, PageHead, type PageProps, type Tab } from '../../kit/ui';
import { download, message, useApi } from '../../shared/api';
import { fmtMoney } from '../../shared/format';
import { useLocation } from '../../shared/router';
import { can } from '../../shared/session';
import type { App, CrmCustomerRow, Segment } from '../../shared/types.gen';
import Import from '../importing/Import';
import { assign, duplicates, merge as mergePeople, people, peopleCsv } from './api';
import { MergeForm, useSave } from './forms';
import { dueText, heat, SEGMENTS, since } from './labels';
import { Owner, ownerChoices, OwnerSelect, plain, Source } from './parts';
import { useDesk } from './screens';

function Assign({ ids, config, onClose, onDone }: { ids: string[]; config: App; onClose: () => void; onDone: () => void }) {
  const { busy, save, note } = useSave(onClose); const [owner, setOwner] = useState('');
  return <Modal title={`Giao ${ids.length} khách`} onClose={onClose} footer={<><button type="button" className="button" onClick={onClose}>Bỏ qua</button><button type="button" className="button primary" disabled={busy} onClick={() => void save(() => assign({ ids, owner_id: owner }), (o) => `Đã giao ${o.count} khách.`, onDone)}>Giao khách</button></>}>
    <div className="form-grid"><label className="field wide"><span>Giao cho</span><OwnerSelect config={config} value={owner} onChange={setOwner} /></label><p className="muted wide">Cơ hội đang mở và việc hẹn của các khách này cũng chuyển theo.</p>{note}</div></Modal>;
}
function Twins({ config, onClose }: { config: App; onClose: () => void }) {
  const { data, error } = useApi(duplicates); const [merge, setMerge] = useState<CrmCustomerRow | null>(null); const desk = useDesk();
  async function join(keep: CrmCustomerRow, drop: CrmCustomerRow) {
    if (!window.confirm(`Gộp ${drop.name} (${drop.code}) vào ${keep.name} (${keep.code})? Không tách lại được.`)) return;
    try { await mergePeople({ keep: keep.id, drop: drop.id }); desk.toast('Đã gộp hai khách.'); } catch (e) { desk.toast(message(e), 'error'); }
  }
  // Two of them: the other one goes. With more, the person says which.
  const keep = (c: CrmCustomerRow, rows: CrmCustomerRow[]) => { const [other, ...more] = rows.filter((x) => x.id !== c.id); if (other && !more.length) void join(c, other); else setMerge(c); };
  return <><Modal title="Khách bị trùng" onClose={onClose}>{error && <p className="form-error">{error}</p>}{data?.length === 0 && <p className="muted">Không có khách nào trùng số điện thoại hoặc email.</p>}
    {data?.map((g) => <section key={g.rows.map((r) => r.id).join()} className="twins"><p className="muted">Cùng {g.by === 'phone' ? 'số ' + g.rows[0]?.phone : 'email ' + g.rows[0]?.email}. Giữ lại:</p>{g.rows.map((c) => <button key={c.id} type="button" onClick={() => keep(c, g.rows)}><span><b>{c.name}</b><small>{c.code}, {c.order_count} {config.salesPages ? 'đơn' : 'lần mua'}, {c.owner || 'chưa ai phụ trách'}</small></span><span className="linkish">Giữ khách này</span></button>)}</section>)}</Modal>{merge && <MergeForm customer={merge} config={config} onClose={() => setMerge(null)} />}</>;
}

const CARE: [string, string][] = [['none', 'Chưa có hẹn'], ['14', '2 tuần chưa liên hệ'], ['30', '1 tháng chưa liên hệ']];
const isSegment = (s: string | null): s is Segment => s !== null && s in SEGMENTS;
export default function People({ config, toast }: PageProps) {
  const asked = new URLSearchParams(useLocation().split('?')[1]); const named = asked.get('segment'); const [segment, setSegment] = useState<Segment | ''>(isSegment(named) ? named : ''); const [q, setQ] = useState(''); const [typed, setTyped] = useState(''); const [shown, setShown] = useState(100); const desk = useDesk();
  const [f, setF] = useState({ owner: asked.get('owner') ?? '', care: '', source: '', tag: '', group: '' }); const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set()); const [dialog, setDialog] = useState<'' | 'import' | 'twins' | 'assign'>('');
  useEffect(() => { const t = setTimeout(() => setTyped(q.trim()), 180); return () => clearTimeout(t); }, [q]);
  const params = { segment, q: typed, ...f }; const { data, error } = useApi(people({ limit: shown, ...params })); const n = data?.segments; const rows = data?.rows; const label = config.labels.customer.toLowerCase(); const bulk = config.seesAll && can('crm');
  const flip = (id: string) => setChosen((s) => { const x = new Set(s); if (!x.delete(id)) x.add(id); return x; }); const every = rows !== undefined && rows.length > 0 && rows.every((c) => chosen.has(c.id));
  const tabs: Tab<Segment | ''>[] = [['', 'Tất cả', n?.all], ...(Object.entries(SEGMENTS) as [Segment, string][]).map(([k, l]): Tab<Segment> => [k, l, n?.[k]])];
  const fields: FilterField<typeof f>[] = [{ key: 'owner', label: 'Người phụ trách', type: 'select', options: ownerChoices(config) }, { key: 'care', label: 'Chăm sóc', type: 'segmented', options: CARE }, { key: 'source', label: 'Khách đến từ', type: 'select', options: plain(config.sources) }, { key: 'tag', label: 'Nhãn', type: 'select', options: plain(config.tags) }, { key: 'group', label: 'Nhóm khách', type: 'select', options: config.customerGroups.map((g): [string, string] => [g.id, g.label]) }];
  const excel = () => void download(peopleCsv(params), 'khach-hang.csv').catch((e: unknown) => toast(message(e), 'error')); const close = () => setDialog('');
  const next = ({ next: t }: CrmCustomerRow) => !t ? <span className="muted">Chưa hẹn</span> : t.late ? <State tone={heat(t.due_at, true)}>{dueText(t)}</State> : <span className="quiet">{dueText(t)}</span>;
  return <>
    <PageHead title={config.labels.customer}><Menu items={[can('customers') && { label: 'Nhập từ Excel', onClick: () => setDialog('import') }, can('crm&reports') && { label: 'Tải về Excel', onClick: excel }, can('customers') && { label: 'Tìm khách bị trùng', onClick: () => setDialog('twins') }]} />{can('crm') && <button type="button" className="button primary" onClick={() => desk.show('customer-form')}><Icon name="plus" size={18} />Thêm {label}</button>}</PageHead>
    <List name="l-people" rows={rows} error={error} count={data?.count} onMore={() => setShown(shown + 200)} onOpen={(c) => desk.show('customer', { id: c.id })}
      tabs={{ label: 'Nhóm', value: segment, onChange: setSegment, tabs }} search={{ q, onQ: setQ, placeholder: 'Tìm tên, SĐT, mã, địa chỉ', values: f, onChange: setF, fields }}
      columns={[bulk && { key: 'pick', className: 'pick', title: <input type="checkbox" aria-label="Chọn tất cả" checked={every} onChange={() => setChosen(new Set(every ? [] : rows?.map((c) => c.id)))} />, width: 44, cell: (c) => <input type="checkbox" aria-label={'Chọn ' + c.name} checked={chosen.has(c.id)} onClick={(e) => e.stopPropagation()} onChange={() => flip(c.id)} /> },
        { key: 'who', title: config.labels.customer, at: 'main', cell: (c) => <Person name={c.name} sub={[c.phone || c.code, c.tags.join(', ')].filter(Boolean).join(' · ')} /> },
        { key: 'owner', title: 'Phụ trách', cell: (c) => <Owner name={c.owner} /> }, { key: 'source', className: 'slack', title: 'Đến từ', cell: (c) => <Source name={c.source} /> },
        { key: 'last', className: 'slack', title: 'Liên hệ gần nhất', cell: (c) => <span className="quiet">{since(c.last_contact) || 'Chưa liên hệ'}</span> }, { key: 'next', title: 'Hẹn tiếp', at: 'sub', cell: next },
        { key: 'open', title: 'Đang theo', num: true, cell: (c) => c.open_deals > 0 ? <Money value={c.open_amount || 'Chưa có giá'} sub={c.open_deals > 1 && `${c.open_deals} cơ hội`} /> : <span className="muted">Không có</span> }, { key: 'bought', className: 'slack', title: 'Đã mua', num: true, at: 'end', cell: (c) => c.bought > 0 && <Money value={c.bought} quiet /> }]}
      foot={data && [`${data.count.toLocaleString('vi-VN')} ${label}`, ['Đang theo', fmtMoney(data.open_amount)], ['Đã mua', fmtMoney(data.bought)]]}
      none={{ icon: 'users', title: `Chưa có ${label} nào`, note: 'Thêm từng khách hoặc nhập danh sách đang có trong Excel.', action: can('customers') && <button type="button" className="button" onClick={() => setDialog('import')}>Nhập từ Excel</button> }} />
    {chosen.size > 0 && <div className="save-bar card"><span>Đã chọn {chosen.size} {label}</span><button type="button" className="button" onClick={() => setChosen(new Set())}>Bỏ chọn</button><button type="button" className="button primary" onClick={() => setDialog('assign')}>Giao cho nhân viên</button></div>}
    {dialog === 'assign' && <Assign ids={[...chosen]} config={config} onClose={close} onDone={() => setChosen(new Set())} />}{dialog === 'twins' && <Twins config={config} onClose={close} />}
    {dialog === 'import' && <Import kind="customers" config={config} onClose={close} onDone={(text) => { close(); toast(text); }} />}</>;
}
