// The dialogs of the CRM: opportunity, customer, follow-up, contact result, message, won and lost.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../../kit/icons';
import { Drop, Field, Modal, MoneyInput } from '../../kit/ui';
import { message as say, useApi } from '../../shared/api';
import { fmtMoney, normalize } from '../../shared/format';
import { can } from '../../shared/session';
import type { App, ContactInput, CrmCustomerInput, CrmCustomerRow, DoneInput, Kind } from '../../shared/types.gen';
import { deleteTask, finishTask, merge, moveDeal, openDeals, people, saveDeal, savePerson, saveTask, startPlan, writeNote } from './api';
import { useDesk, type CustomerRef, type DealRef, type Screens, type ScreenProps } from './screens';
import { dayOf, digits, KINDS, SEGMENTS, time, WAYS } from './labels';
import { Chips, myself, noteKind, OwnerSelect, plain, When, type WhenValue } from './parts';

/** Saves once, shows what went wrong inside the dialog and closes when it went well. */
export function useSave(onClose: () => void) {
  const desk = useDesk(); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const live = useRef(true); useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  async function save<T>(fn: () => Promise<T>, text: string | ((out: T) => string), done?: (out: T) => void) {
    setBusy(true); setError('');
    try { const out = await fn(); desk.toast(typeof text === 'function' ? text(out) : text); done?.(out); onClose(); }
    catch (e) { if (live.current) setError(say(e)); } finally { if (live.current) setBusy(false); }
  }
  return { error, busy, save, note: error && <p className="form-error wide" role="alert" ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>{error}</p> };
}
const Foot = ({ form, busy, onClose, children, label = 'Lưu', disabled }: { form: string; busy: boolean; onClose: () => void; children?: ReactNode; label?: string; disabled?: boolean }) => <>{children}<button type="button" className="button" onClick={onClose}>Bỏ qua</button><button className="button primary" form={form} disabled={busy || disabled}>{label}</button></>;
const submitTo = (fn: () => void) => (e: FormEvent) => { e.preventDefault(); fn(); };
const About = ({ customer }: { customer: CustomerRef }) => <span className="muted">{customer.name}{customer.phone && ` · ${customer.phone}`}</span>;

// ---------- who it is about ----------
type Fresh = { name: string; phone: string };
// Finds a customer by name or number; what is not found becomes a new customer with what was typed.
export function CustomerPick({ value, onPick, onNew, autoFocus }: { value: CustomerRef | null; onPick: (customer: CrmCustomerRow | null) => void; onNew: (customer: Fresh) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState(value?.name ?? ''); const [open, setOpen] = useState(false); const [active, setActive] = useState(0); const [asked, setAsked] = useState('');
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 160); return () => clearTimeout(t); }, [q]);
  const { data } = useApi(open ? people({ limit: 8, q: asked }) : null); const rows = data?.rows ?? []; const add = q.trim() !== '' && !rows.some((c) => normalize(c.name) === normalize(q.trim())); const count = rows.length + (add ? 1 : 0);
  const pick = (c: CrmCustomerRow) => { setQ(c.name); setOpen(false); onPick(c); };
  const fresh = () => { setOpen(false); const isPhone = digits(q).length > 7 && !/[a-zà-ỹ]/i.test(q); onNew(isPhone ? { name: '', phone: q.trim() } : { name: q.trim(), phone: '' }); };
  function keys(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(active + 1, count - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
    if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
    if (e.key === 'Enter' && open) { e.preventDefault(); const c = rows[active]; if (c) pick(c); else if (add) fresh(); }
  }
  return <div className="combo customer-pick"><input role="combobox" aria-expanded={open} aria-label="Khách hàng" value={q} autoFocus={autoFocus} placeholder="Gõ tên hoặc số điện thoại" onFocus={(e) => { setOpen(true); e.target.select(); }} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); if (value) onPick(null); }} onKeyDown={keys} />
    {open && count > 0 && <Drop as="ul" className="picker-list choices" role="listbox">{rows.map((c, i) => <li key={c.id} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); pick(c); }}><span>{c.name}</span><span className="muted">{[c.phone, c.owner].filter(Boolean).join(' · ') || SEGMENTS[c.segment]}</span></li>)}
      {add && <li role="option" aria-selected={active === rows.length} className={'add' + (active === rows.length ? ' active' : '')} onMouseDown={(e) => { e.preventDefault(); fresh(); }}><span><Icon name="plus" size={16} />Thêm khách mới “{q.trim()}”</span></li>}</Drop>}</div>;
}
const Sources = ({ config, value, onChange }: { config: App; value: string; onChange: (value: string) => void }) => <div className="field wide"><span>Khách đến từ</span><Chips label="Nguồn" none value={value} onChange={onChange} options={plain([...new Set([...config.sources, value].filter(Boolean))])} /></div>;

// ---------- opportunity ----------
export function DealForm({ deal, customer, stage, config, onClose }: Screens['deal-form'] & ScreenProps) {
  const { busy, save, note } = useSave(onClose); const [who, setWho] = useState<CustomerRef | null>(customer ?? (deal ? { id: deal.customer_id, name: deal.customer_name } : null)); const [fresh, setFresh] = useState<Fresh | null>(null);
  const [form, setForm] = useState({ title: deal?.title ?? '', amount: deal?.amount ?? 0, source: deal?.source ?? customer?.source ?? '', expected_day: deal?.expected_day ?? '', note: deal?.note ?? '', owner_id: deal ? deal.owner_id : customer?.owner_id || myself(config), stage: stage ?? config.pipeline[0]?.id ?? '' });
  const [next, setNext] = useState<WhenValue | null>(deal ? null : { in_minutes: 30 });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const submit = submitTo(() => {
    const body = { ...form, ...(fresh ? { customer: fresh } : { customer_id: who?.id }) };
    if (deal) void save(() => saveDeal(deal.id, { ...body, rev: deal.rev }), 'Đã lưu cơ hội.');
    else void save(() => saveDeal(undefined, { ...body, ...(next && { next: { kind: 'call', title: 'Gọi tư vấn', ...next } }) }), (d) => `Đã thêm ${d.number}.`);
  });
  const pick = (c: CrmCustomerRow | null) => { setWho(c); if (c) setForm((f) => ({ ...f, source: f.source || c.source, owner_id: c.owner_id && config.seesAll ? c.owner_id : f.owner_id })); };
  return <Modal title={deal ? 'Sửa cơ hội' : 'Thêm cơ hội'} onClose={onClose} footer={<Foot form="deal-form" busy={busy} onClose={onClose} disabled={!who && !(fresh?.name || fresh?.phone)} />}>
    <form id="deal-form" className="form-grid" onSubmit={submit}>
      <div className="field wide"><span>{config.labels.customer}</span>{fresh ? <div className="new-customer"><input aria-label="Tên khách" placeholder="Tên khách" value={fresh.name} autoFocus={!fresh.name} maxLength={200} required onChange={(e) => setFresh({ ...fresh, name: e.target.value })} /><input aria-label="Số điện thoại" placeholder="Số điện thoại" inputMode="tel" value={fresh.phone} autoFocus={Boolean(fresh.name)} maxLength={60} onChange={(e) => setFresh({ ...fresh, phone: e.target.value })} /><button type="button" className="linkish" onClick={() => setFresh(null)}>Chọn khách đã có</button></div>
        : <CustomerPick value={who} autoFocus={!who} onPick={pick} onNew={(c) => { setWho(null); setFresh(c); }} />}</div>
      <Field label="Khách cần gì" wide><input value={form.title} maxLength={160} placeholder="Ví dụ: Dây điện cho nhà 3 tầng" onChange={(e) => set('title', e.target.value)} /></Field>
      <Field label="Giá trị dự kiến"><MoneyInput value={form.amount} onChange={(v) => set('amount', v)} placeholder="0" /></Field><Field label="Dự kiến chốt"><input type="date" value={form.expected_day} onChange={(e) => set('expected_day', e.target.value)} /></Field>
      <Sources config={config} value={form.source} onChange={(v) => set('source', v)} />
      {!deal && <div className="field wide"><span>Hẹn liên hệ</span><When value={next} none onChange={setNext} /></div>}
      {config.seesAll && <Field label="Người phụ trách"><OwnerSelect config={config} value={form.owner_id} onChange={(v) => set('owner_id', v)} /></Field>}
      <Field label="Ghi chú" wide><textarea rows={3} maxLength={2000} value={form.note} onChange={(e) => set('note', e.target.value)} /></Field>{note}</form></Modal>;
}

// ---------- customer ----------
const PERSON = ['name', 'phone', 'email', 'address', 'tax_code', 'note', 'source', 'birthday', 'group_id', 'owner_id'] as const;
type PersonFields = Record<(typeof PERSON)[number], string>;
export function CustomerForm({ customer, config, onClose }: Screens['customer-form'] & ScreenProps) {
  const desk = useDesk(); const { busy, save, note, error } = useSave(onClose); const [same, setSame] = useState(false);
  const [form, setForm] = useState<PersonFields>(() => Object.fromEntries(PERSON.map((k) => [k, customer ? customer[k] : k === 'group_id' ? config.customerGroups[0]?.id ?? '' : k === 'owner_id' ? myself(config) : ''])) as PersonFields);
  const [tags, setTags] = useState(customer?.tags ?? []); const [contacts, setContacts] = useState<Required<ContactInput>[]>(() => customer?.contacts.map(({ name, role, phone }) => ({ name, role, phone })) ?? []);
  const set = (k: keyof PersonFields) => (e: string | { target: { value: string } }) => setForm((f) => ({ ...f, [k]: typeof e === 'string' ? e : e.target.value }));
  const line = (i: number, v: ContactInput) => setContacts(contacts.map((c, j) => j === i ? { ...c, ...v } : c)); const twin = error.includes('đã có trong danh sách');
  const submit = submitTo(() => {
    const body: CrmCustomerInput = { ...form, tags, contacts: contacts.filter((c) => c.name.trim()), ...(same && { same_phone: true }) };
    void save(() => savePerson(customer?.id, body), 'Đã lưu khách.', (out) => { if (!customer) desk.show('customer', { id: out.id }); });
  });
  return <Modal title={(customer ? 'Sửa ' : 'Thêm ') + config.labels.customer.toLowerCase()} onClose={onClose} footer={<Foot form="crm-customer" busy={busy} onClose={onClose} />}>
    <form id="crm-customer" className="form-grid" onSubmit={submit}><Field label="Tên"><input value={form.name} required autoFocus maxLength={200} onChange={set('name')} /></Field><Field label="Điện thoại"><input value={form.phone} inputMode="tel" maxLength={60} onChange={(e) => { setSame(false); set('phone')(e); }} /></Field>
      <Sources config={config} value={form.source} onChange={set('source')} />
      <div className="field wide"><span>Nhãn</span><div className="pills" role="group" aria-label="Nhãn">{[...new Set([...config.tags, ...tags])].map((t) => <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>)}</div></div>
      <Field label="Địa chỉ" wide><input value={form.address} maxLength={300} onChange={set('address')} /></Field>
      {config.seesAll && <Field label="Người phụ trách"><OwnerSelect config={config} value={form.owner_id} onChange={set('owner_id')} /></Field>}
      {can('customers') && <Field label="Nhóm khách"><select value={form.group_id} onChange={set('group_id')}><option value="">Không phân nhóm</option>{config.customerGroups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></Field>}
      <Field label="Email"><input type="email" value={form.email} maxLength={160} onChange={set('email')} /></Field><Field label="Ngày sinh"><input type="date" value={form.birthday} onChange={set('birthday')} /></Field><Field label="Mã số thuế"><input value={form.tax_code} maxLength={40} onChange={set('tax_code')} /></Field>
      <div className="field wide"><span>Người liên hệ khác</span><div className="contact-lines">{contacts.map((c, i) => <div key={i}><input aria-label="Tên" placeholder="Tên" value={c.name} maxLength={120} onChange={(e) => line(i, { name: e.target.value })} /><input aria-label="Vai trò" placeholder="Vai trò" value={c.role} maxLength={80} onChange={(e) => line(i, { name: c.name, role: e.target.value })} /><input aria-label="Điện thoại" placeholder="Điện thoại" inputMode="tel" value={c.phone} maxLength={60} onChange={(e) => line(i, { name: c.name, phone: e.target.value })} /><button type="button" className="icon-btn" aria-label="Bỏ người này" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button></div>)}
        <button type="button" className="linkish" onClick={() => setContacts([...contacts, { name: '', role: '', phone: '' }])}>Thêm người liên hệ</button></div></div>
      <Field label="Ghi chú" wide><textarea rows={3} maxLength={1000} value={form.note} onChange={set('note')} /></Field>{note}
      {twin && <label className="check wide"><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />Vẫn lưu, hai khách dùng chung một số</label>}</form></Modal>;
}

// ---------- follow-up ----------
const TITLES: Record<Kind, string> = { call: 'Gọi lại', message: 'Nhắn tin', meeting: 'Gặp khách', email: 'Gửi email', other: 'Chăm sóc', note: '' };
export function TaskForm({ task, customer, deal, day, config, onClose }: Screens['task'] & ScreenProps) {
  const about = deal ?? task; const known: CustomerRef | null = customer ?? (about ? { id: about.customer_id, name: about.customer_name } : null);
  const { busy, save, note } = useSave(onClose); const [who, setWho] = useState(known); const { data: deals } = useApi(who && !deal ? openDeals(who.id) : null);
  const [form, setForm] = useState({ kind: task?.kind ?? 'call', title: task?.title ?? '', note: task?.note ?? '', deal_id: task?.deal_id ?? deal?.id ?? '', repeat_days: task?.repeat_days ?? 0, owner_id: task?.owner_id });
  const [when, setWhen] = useState<WhenValue | null>(task ? { day: dayOf(new Date(task.due_at)), time: task.all_day ? '' : time(task.due_at) } : day ? { day, time: '09:00' } : null); const [error, setError] = useState('');
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const submit = submitTo(() => {
    if (!when && !task) { setError('Chọn lúc cần liên hệ.'); return; }
    const { owner_id: owner, ...rest } = form; const body = { ...rest, customer_id: who?.id, ...when, ...(owner !== undefined && { owner_id: owner }) };
    void save(() => saveTask(task?.id, body), task ? 'Đã đổi lịch hẹn.' : 'Đã đặt lịch hẹn.');
  });
  return <Modal title={task ? 'Sửa việc hẹn' : 'Đặt lịch hẹn'} onClose={onClose} footer={<Foot form="task-form" busy={busy} onClose={onClose} disabled={!who}>{task && <button type="button" className="button danger foot-left" onClick={() => void save(() => deleteTask(task.id), 'Đã bỏ việc hẹn.')}>Bỏ việc này</button>}</Foot>}>
    <form id="task-form" className="form-grid" onSubmit={submit}>
      <div className="field wide"><span>{config.labels.customer}</span>{known ? <b>{known.name}</b> : <CustomerPick value={who} autoFocus onPick={setWho} onNew={() => setError('Khách này chưa có trong danh sách. Thêm cơ hội hoặc thêm khách trước.')} />}</div>
      <div className="field wide"><span>Lúc nào</span><When value={when} onChange={(v) => { setError(''); setWhen(v); }} /></div>
      <div className="field wide"><span>Cách liên hệ</span><Chips label="Cách liên hệ" value={form.kind} onChange={(v) => set('kind', v)} options={WAYS} /></div>
      <Field label="Nội dung" wide><input value={form.title} maxLength={200} placeholder={TITLES[form.kind]} onChange={(e) => set('title', e.target.value)} /></Field>
      {deals && deals.length > 0 && <Field label={config.labels.deal}><select value={form.deal_id} onChange={(e) => set('deal_id', e.target.value)}><option value="">Không gắn cơ hội</option>{deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select></Field>}
      <Field label="Lặp lại"><select value={form.repeat_days} onChange={(e) => set('repeat_days', Number(e.target.value))}>{[...new Set([0, 7, 14, 30, 60, 90, form.repeat_days])].map((n) => <option key={n} value={n}>{n ? `Mỗi ${n} ngày` : 'Không lặp'}</option>)}</select></Field>
      {config.seesAll && <Field label="Người làm"><select value={form.owner_id ?? '-'} onChange={(e) => set('owner_id', e.target.value === '-' ? undefined : e.target.value)}>{!task && <option value="-">Người phụ trách khách</option>}{task && !form.owner_id && <option value="">Chưa giao ai</option>}{config.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
      <Field label="Ghi chú" wide><textarea rows={2} maxLength={1000} value={form.note} onChange={(e) => set('note', e.target.value)} /></Field>{error ? <p className="form-error wide" role="alert">{error}</p> : note}</form></Modal>;
}

// ---------- what came of a contact ----------
export interface Result { kind: Kind; outcome: string; body: string; next: WhenValue | null; stage: string }
export const noResult = (kind: Kind): Result => ({ kind, outcome: '', body: '', next: null, stage: '' });
const NOTE_KINDS = (['call', 'message', 'meeting', 'email', 'note'] as const).map((k): [Kind, string] => [k, KINDS[k][0]]);
// Used for a follow-up that is done and for a contact nobody planned: how, the result, a line of text, when to come back, and the step the deal is in now.
export function Contact({ value, onChange, config, deal, kinds, autoFocus }: { value: Result; onChange: (value: Result) => void; config: App; deal: DealRef | null; kinds?: boolean; autoFocus?: boolean }) {
  const set = (v: Partial<Result>) => onChange({ ...value, ...v }); const step = config.pipeline.find((s) => s.id === deal?.stage)?.id;
  return <>{kinds && <div className="field wide"><span>Cách liên hệ</span><Chips label="Cách liên hệ" value={value.kind} onChange={(kind) => set({ kind })} options={NOTE_KINDS} /></div>}
    {value.kind !== 'note' && <div className="field wide"><span>Kết quả</span><Chips label="Kết quả" none value={value.outcome} onChange={(outcome) => set({ outcome })} options={plain(config.outcomes)} /></div>}
    <Field label="Nội dung" wide><textarea rows={3} maxLength={4000} autoFocus={autoFocus} value={value.body} placeholder="Khách nói gì, cần gì thêm" onChange={(e) => set({ body: e.target.value })} /></Field>
    <div className="field wide"><span>Lần tới liên hệ</span><When none value={value.next} onChange={(next) => set({ next })} /></div>
    {step && <div className="field wide"><span>Cơ hội đang ở bước</span><Chips label="Bước" value={value.stage || step} onChange={(stage) => set({ stage })} options={config.pipeline.map((s): [string, string] => [s.id, s.label])} /></div>}</>;
}
export const resultBody = (v: Result, deal: DealRef | null): DoneInput => ({ outcome: v.outcome, body: v.body, ...(v.next && { next: v.next }), ...(v.stage && v.stage !== deal?.stage && { stage: v.stage }) });
export const saveContact = (v: Result, customer: string, deal: DealRef | undefined, open: DealRef | null) => writeNote({ customer_id: customer, deal_id: deal?.id, kind: v.kind, ...resultBody(v, open) });
export const saysNothing = (v: Result) => !v.body.trim() && !v.outcome;

export function DoneForm({ task, config, onClose }: Screens['done'] & ScreenProps) {
  const { busy, save, note } = useSave(onClose); const [v, setV] = useState(() => noResult(noteKind(task.kind)));
  const deal = task.deal_id && task.deal_status !== 'won' && task.deal_status !== 'lost' ? { id: task.deal_id, stage: task.deal_stage ?? '' } : null;
  return <Modal title={task.title} sub={<About customer={{ id: task.customer_id, name: task.customer_name, phone: task.customer_phone }} />} onClose={onClose} footer={<Foot form="done-form" busy={busy} onClose={onClose} label="Xong việc" />}>
    <form id="done-form" className="form-grid" onSubmit={submitTo(() => void save(() => finishTask(task.id, resultBody(v, deal)), v.next ? 'Đã xong và đặt lịch lần tới.' : task.repeat_days ? `Đã xong, lần tới sau ${task.repeat_days} ngày.` : 'Đã xong.'))}><Contact value={v} onChange={setV} config={config} deal={deal} />{note}</form></Modal>;
}
export function NoteForm({ customer, deal, kind = 'note', config, onClose }: Screens['note'] & ScreenProps) {
  const { busy, save, note } = useSave(onClose); const [v, setV] = useState(() => noResult(kind)); const open = deal?.status === 'open' ? deal : null;
  return <Modal title="Ghi lại lần liên hệ" sub={<About customer={customer} />} onClose={onClose} footer={<Foot form="note-form" busy={busy} onClose={onClose} disabled={saysNothing(v)} />}>
    <form id="note-form" className="form-grid" onSubmit={submitTo(() => void save(() => saveContact(v, customer.id, deal, open), 'Đã ghi lại.'))}><Contact kinds value={v} onChange={setV} config={config} deal={open} />{note}</form></Modal>;
}

// ---------- message ----------
const toClipboard = (text: string) => navigator.clipboard ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false); // missing on plain http in a shop's own network
export function MessageForm({ customer, deal, task, config, onClose }: Screens['message'] & ScreenProps) {
  const desk = useDesk(); const { busy, save, note } = useSave(onClose); const fill = (text = '') => text.replaceAll('{khach}', customer.name).replaceAll('{nhanvien}', config.user?.name ?? '').replaceAll('{congty}', config.company.name);
  const [pick, setPick] = useState(config.templates[0]?.id ?? ''); const [text, setText] = useState(() => fill(config.templates[0]?.body));
  async function send() {
    const copied = toClipboard(text); window.open('https://zalo.me/' + digits(customer.phone).replace(/^\+?84/, '0'), '_blank', 'noopener'); // both must start inside the click
    const ok = await copied;
    void save<unknown>(() => task ? finishTask(task.id, { body: text }) : writeNote({ customer_id: customer.id, deal_id: deal?.id, kind: 'message', body: text || 'Nhắn Zalo' }), ok ? 'Đã chép tin, dán vào Zalo rồi gửi.' : 'Đã mở Zalo.');
  }
  const copy = async () => await toClipboard(text) ? desk.toast('Đã chép tin nhắn.') : desk.toast('Trình duyệt không cho chép, hãy bôi đen rồi chép tay.', 'error');
  return <Modal title={`Nhắn ${customer.name}`} sub={<span className="muted">{customer.phone}</span>} onClose={onClose} footer={<><button type="button" className="button" disabled={!text} onClick={() => void copy()}><Icon name="copy" size={17} />Chép tin</button><button type="button" className="button primary" disabled={busy} onClick={() => void send()}><Icon name="chat" size={17} />Chép và mở Zalo</button></>}>
    <div className="form-grid">{config.templates.length > 0 && <div className="field wide"><span>Tin mẫu</span><Chips label="Tin mẫu" value={pick} onChange={(k) => { setPick(k); setText(fill(config.templates.find((t) => t.id === k)?.body)); }} options={config.templates.map((t): [string, string] => [t.id, t.label])} /></div>}<Field label="Nội dung" wide><textarea rows={6} maxLength={4000} value={text} onChange={(e) => { setText(e.target.value); setPick(''); }} /></Field><p className="muted wide">Zalo không cho gửi sẵn nội dung từ web. Phần mềm chép tin, bạn dán vào khung chat rồi gửi. Lần nhắn này được ghi vào lịch sử khách.</p>{note}</div></Modal>;
}

// ---------- closing ----------
export function CloseForm({ deal, to, config, onClose }: Screens['close'] & ScreenProps) {
  const { busy, save, note } = useSave(onClose); const won = to === 'won'; const [amount, setAmount] = useState(deal.amount); const [reason, setReason] = useState(''); const [text, setText] = useState(''); const plan = config.carePlans.find((p) => p.when === 'won');
  const submit = submitTo(() => void save(() => moveDeal(deal.id, { stage: to, note: text, rev: deal.rev, ...(won ? { amount } : { lost_reason: reason }) }), won ? `Đã chốt ${fmtMoney(amount)} với ${deal.customer_name}.` : 'Đã đóng cơ hội.'));
  return <Modal title={won ? 'Chốt thành công' : 'Không thành'} sub={<span className="muted">{deal.customer_name} · {deal.title}</span>} onClose={onClose} footer={<Foot form="close-form" busy={busy} onClose={onClose} label={won ? 'Chốt thành công' : 'Đóng cơ hội'} disabled={!won && !reason} />}>
    <form id="close-form" className="form-grid" onSubmit={submit}>
      {won ? <Field label="Giá trị chốt" wide><MoneyInput value={amount} autoFocus onChange={setAmount} /></Field> : <div className="field wide"><span>Vì sao khách không mua</span><Chips label="Lý do" value={reason} onChange={setReason} options={plain(config.lostReasons)} /></div>}
      <Field label="Ghi chú" wide><textarea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <p className="muted wide">{won ? plan ? `Lịch “${plan.label}” với ${plan.steps.length} việc sẽ tự được đặt cho khách này.` : 'Các việc hẹn còn mở của cơ hội sẽ được dọn.' : 'Các việc hẹn còn mở của cơ hội sẽ được dọn. Mở lại lúc nào cũng được.'}</p>{note}</form></Modal>;
}

// ---------- one customer entered twice ----------
export function MergeForm({ customer, config, onClose }: Screens['merge'] & ScreenProps) {
  const desk = useDesk(); const { busy, save, note } = useSave(onClose); const [other, setOther] = useState<CrmCustomerRow | null>(null);
  return <Modal title={`Gộp vào ${customer.name}`} onClose={onClose} footer={<Foot form="merge-form" busy={busy} onClose={onClose} label="Gộp hai khách" disabled={!other || other.id === customer.id} />}>
    <form id="merge-form" className="form-grid" onSubmit={submitTo(() => { if (other) void save(() => merge({ keep: customer.id, drop: other.id }), 'Đã gộp hai khách.'); })}><div className="field wide"><span>Khách bị trùng</span><CustomerPick value={other} autoFocus onPick={setOther} onNew={() => desk.toast('Chọn một khách có trong danh sách.', 'error')} /></div>
      <p className="muted wide">{config.salesPages ? 'Đơn hàng, tiền' : 'Báo giá'}, cơ hội, việc hẹn và lịch sử của khách bị trùng chuyển hết sang {customer.name}. Sau khi gộp thì không tách lại được.</p>{note}</form></Modal>;
}
export function PlanForm({ customer, config, onClose }: Screens['plan'] & ScreenProps) {
  const { busy, save, note } = useSave(onClose); const [plan, setPlan] = useState(config.carePlans[0]?.id ?? ''); const chosen = config.carePlans.find((p) => p.id === plan);
  return <Modal title="Đặt lịch chăm sóc" sub={<span className="muted">{customer.name}</span>} onClose={onClose} footer={<Foot form="plan-form" busy={busy} onClose={onClose} label="Đặt lịch" disabled={!chosen} />}><form id="plan-form" className="form-grid" onSubmit={submitTo(() => void save(() => startPlan(customer.id, { plan }), (o) => `Đã đặt ${o.count} việc hẹn.`))}>
    {config.carePlans.length ? <><div className="field wide"><Chips label="Lịch chăm sóc" value={plan} onChange={setPlan} options={config.carePlans.map((p): [string, string] => [p.id, p.label])} /></div>{chosen && <ol className="plan-steps wide">{chosen.steps.map((s, i) => <li key={i}><b>{s.days ? `Sau ${s.days} ngày` : 'Hôm nay'}</b><span>{s.title}</span></li>)}</ol>}</> : <p className="muted wide">Chưa có lịch chăm sóc mẫu. Thêm trong Cấu hình.</p>}{note}</form></Modal>;
}
