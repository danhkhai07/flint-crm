// The two panels that open over any page: one opportunity, one customer. Both read top down: what to do next, write something down, what happened before.
import { Fragment, useState, type ReactNode } from 'react';
import { Icon } from '../../kit/icons';
import { Info, State } from '../../kit/list';
import { useRows } from '../../kit/motion';
import { Menu, Modal, Tabs, type Tab } from '../../kit/ui';
import { message, useApi } from '../../shared/api';
import { fmtDate, fmtDay, fmtMoney } from '../../shared/format';
import { Link, navigate } from '../../shared/router';
import { can } from '../../shared/session';
import type { App, DealRow, Moment, TaskRow } from '../../shared/types.gen';
import { claim, deal as dealView, deleteDeal, deleteNote, moveDeal, person, reopenTask } from './api';
import { useDesk, type CustomerRef, type DealRef, type DeskState, type ScreenProps } from './screens';
import { Contact, noResult, saveContact, saysNothing, useSave, type Result } from './forms';
import { dayOf, digits, dueText, heat, KINDS, kindOf, need, SEGMENTS, shortDay, since, time } from './labels';
import { Owner, Reach, Source, Who } from './parts';

/** Does one thing at once, without a dialog. True when it went well. */
export async function act(desk: DeskState, fn: () => Promise<unknown>, text = '') {
  try { await fn(); if (text) desk.toast(text); return true; } catch (e) { desk.toast(message(e), 'error'); return false; }
}

// ---------- follow-ups in a panel and on the day page ----------
// On the day page a line is about the customer; inside the panel of that customer it is about what to do.
export function TaskLine({ task: t, owner, inside }: { task: TaskRow; owner?: boolean; inside?: boolean }) {
  const desk = useDesk(); const today = !t.late && t.day === dayOf(new Date());
  const open = () => t.done_at ? desk.show('customer', { id: t.customer_id }) : inside ? desk.show('task', { task: t }) : t.deal_id ? desk.show('deal', { id: t.deal_id }) : desk.show('customer', { id: t.customer_id });
  return <li data-key={t.id} className={'task' + (t.done_at ? ' done' : '')}>
    {t.done_at ? <button type="button" className="tick on" title="Mở lại việc này" aria-label={'Mở lại ' + t.title} onClick={() => void act(desk, () => reopenTask(t.id), 'Đã mở lại.')}><Icon name="check" size={15} /></button>
      : <button type="button" className="tick" title="Xong việc" aria-label={'Xong ' + t.title} onClick={() => desk.show('done', { task: t })}><Icon name="check" size={15} /></button>}
    <button type="button" className="task-body" onClick={open}>
      <b>{inside ? t.title : t.customer_name}</b><small>{!inside && <span>{t.title}</span>}{!inside && t.deal_title && <span>{t.deal_title}</span>}{inside && t.note && <span>{t.note}</span>}{t.done_at && (t.outcome || t.result) && <span>{[t.outcome, t.result].filter(Boolean).join('. ')}</span>}{owner && t.owner && <span>{t.owner}</span>}</small></button>
    <span className={'task-when' + (t.late ? ' ' + heat(t.due_at, true) : today ? ' now' : '')}>{t.repeat_days > 0 && <Icon name="repeat" size={14} />}{t.done_at ? since(t.done_at) : dueText(t)}</span>
    {!inside && !t.done_at && <span className="task-reach"><Reach compact customer={{ id: t.customer_id, name: t.customer_name, phone: t.customer_phone }} task={t} /><button type="button" className="button compact icon-only" title="Đổi giờ hẹn" aria-label={'Đổi giờ hẹn ' + t.title} onClick={() => desk.show('task', { task: t })}><Icon name="clock" size={17} /></button></span>}
  </li>;
}
function Tasks({ rows, onAdd }: { rows: TaskRow[]; onAdd: () => void }) {
  const box = useRows<HTMLUListElement>();
  return <section className="sheet-part"><header><h3>Việc hẹn</h3><button type="button" className="linkish" onClick={onAdd}>Đặt lịch hẹn</button></header>{rows.length ? <ul className="tasks" ref={box}>{rows.map((t) => <TaskLine key={t.id} task={t} inside />)}</ul> : <p className="muted">Chưa có hẹn nào.</p>}</section>;
}

// ---------- writing something down ----------
function Composer({ customer, deal, config }: { customer: string; deal?: DealRef; config: App }) {
  const [v, setV] = useState<Result | null>(null); const { busy, save, note } = useSave(() => setV(null)); const open = deal?.status === 'open' ? deal : null;
  if (!v) return <div className="compose-start"><button type="button" className="compose-text" onClick={() => setV(noResult('note'))}>Ghi lại điều vừa trao đổi…</button>{(['call', 'message', 'meeting'] as const).map((k) => <button key={k} type="button" className="button compact" onClick={() => setV(noResult(k))}><Icon name={KINDS[k][1]} size={16} />{KINDS[k][0]}</button>)}</div>;
  return <form className="compose form-grid" onSubmit={(e) => { e.preventDefault(); void save(() => saveContact(v, customer, deal, open), 'Đã ghi lại.'); }}><Contact kinds autoFocus value={v} onChange={setV} config={config} deal={open} />{note}
    <div className="page-actions wide"><button type="button" className="button" onClick={() => setV(null)}>Bỏ qua</button><button className="button primary" disabled={busy || saysNothing(v)}>Lưu</button></div></form>;
}

// ---------- what happened ----------
const PAPER: Record<string, [name: string, path: string, icon: string]> = { quote: ['Báo giá', '/bao-gia', 'quote'], order: ['Đơn hàng', '/don-hang', 'order'], receipt: ['Thu tiền', '/thu-tien', 'money'] };
function Timeline({ rows, showDeal, config }: { rows: Moment[]; showDeal?: boolean; config: App }) {
  const [all, setAll] = useState(false); if (!rows.length) return <p className="muted">Chưa có gì.</p>; const shown = all ? rows : rows.slice(0, 12);
  return <><ol className="timeline">{shown.map((r, i) => { const day = shortDay(r.at); const before = shown[i - 1]; return <Fragment key={r.key}>{(!before || shortDay(before.at) !== day) && <li className="timeline-day">{day}</li>}<Event r={r} showDeal={showDeal} config={config} /></Fragment>; })}</ol>{rows.length > shown.length && <button type="button" className="linkish" onClick={() => setAll(true)}>Xem thêm {rows.length - shown.length} mục cũ hơn</button>}</>;
}
function Event({ r, showDeal, config }: { r: Moment; showDeal?: boolean; config: App }) {
  const desk = useDesk(); const mine = r.type === 'note' && (config.seesAll || r.user_id === config.user?.id); const paper = PAPER[r.type]; const kind = kindOf(r.kind); const end = r.to === 'won' || r.to === 'lost' ? r.to : '';
  const drop = () => { if (window.confirm('Xóa ghi chú này?')) void act(desk, () => deleteNote(r.id ?? ''), 'Đã xóa ghi chú.'); };
  return <li className={'moment ' + (r.type === 'stage' ? 'step ' + end : r.type)}><i><Icon name={paper ? paper[2] : r.type === 'stage' ? (end === 'won' ? 'check' : end === 'lost' ? 'close' : 'target') : kind?.[1]} size={15} /></i><div>
    {r.type === 'note' && <p><b>{kind?.[0]}</b>{r.outcome && <span className="outcome">{r.outcome}</span>}</p>}{r.type === 'stage' && <p>{r.from ? <>Chuyển sang <b>{r.title}</b></> : <b>{r.title}</b>}</p>}
    {paper && <p><Link to={`${paper[1]}?open=${r.id}`}><b>{r.kind === 'refund' ? 'Hoàn tiền' : paper[0]} {r.number}</b></Link> <span className="num">{fmtMoney(r.amount)}</span></p>}
    {r.body && <p className="moment-text">{r.body}</p>}<small>{[time(r.at), r.user, showDeal && r.deal].filter(Boolean).join(' · ')}</small></div>
    {mine && <button type="button" className="icon-btn moment-drop" aria-label="Xóa ghi chú này" title="Xóa" onClick={drop}><Icon name="trash" size={15} /></button>}</li>;
}
const Wait = () => <div className="list-wait" data-wait aria-label="Đang tải">{[1, 2, 3, 4].map((i) => <i key={i} />)}</div>;
const Loading = ({ error, onClose }: { error: string; onClose: () => void }) => <Modal sheet title={error || 'Đang tải…'} onClose={onClose}>{error ? <p className="form-error">{error}</p> : <Wait />}</Modal>;
const Pre = ({ children }: { children: ReactNode }) => <span className="pre">{children}</span>;
/** The list of facts, or nothing when there are none. */
const Facts = ({ rows }: { rows: [string, ReactNode][] }) => rows.some(([, v]) => v || v === 0) && <Info rows={rows} />;

// ---------- opportunity ----------
export function DealSheet({ id, config, onClose }: { id: string } & ScreenProps) {
  const { data: d, error } = useApi(dealView(id)); const desk = useDesk(); const [moving, setMoving] = useState(''); if (!d) return <Loading error={error} onClose={onClose} />;
  const open = d.status === 'open'; const at = config.pipeline.findIndex((s) => s.id === (moving || d.stage)); const c = d.customer; const alert = need(d); const l = config.labels; const sells = can('sell') && open; const paper = (path: string) => navigate(`${path}/moi?customer=${d.customer_id}&deal=${id}`);
  const step = async (stage: string) => { if (stage === d.stage && open) return; setMoving(stage); await act(desk, () => moveDeal(id, { stage, rev: d.rev }), open ? '' : 'Đã mở lại cơ hội.'); setMoving(''); };
  const drop = async () => { if (window.confirm('Xóa cơ hội này cùng lịch hẹn của nó?') && await act(desk, () => deleteDeal(id), 'Đã xóa cơ hội.')) onClose(); };
  return <Modal sheet title={d.title} sub={<span className="muted">{d.number}, tạo {fmtDate(d.created_at)}</span>} onClose={onClose} footer={<>
    <Menu label="Khác" items={[{ label: 'Sửa cơ hội', onClick: () => desk.show('deal-form', { deal: d }) }, sells && config.salesPages && { label: 'Tạo ' + l.order.toLowerCase(), onClick: () => paper('/don-hang') }, !d.docs.length && { label: 'Xóa cơ hội', danger: true, onClick: () => void drop() }]} />
    {open ? <>{sells && <button type="button" className="button" onClick={() => paper('/bao-gia')}>Tạo {l.quote.toLowerCase()}</button>}<button type="button" className="button" onClick={() => desk.show('close', { deal: d, to: 'lost' })}>Không thành</button><button type="button" className="button primary" onClick={() => desk.show('close', { deal: d, to: 'won' })}>Chốt thành công</button></> : <button type="button" className="button" onClick={() => void step(d.stage)}>Mở lại</button>}</>}>
    <div className="deal-top"><div><strong>{d.amount ? fmtMoney(d.amount) : 'Chưa có giá trị'}</strong>{d.status === 'won' ? <State tone="green">Thành công {fmtDate(d.closed_at)}</State> : d.status === 'lost' ? <State>Không thành: {d.lost_reason}</State> : alert && <State tone={alert[0]}>{alert[1]}</State>}</div></div>
    <ol className={'path' + (open ? '' : ' shut ' + d.status)} aria-label="Các bước">{config.pipeline.map((s, i) => <li key={s.id} className={i < at || d.status === 'won' ? 'past' : i === at ? 'here' : ''}><button type="button" aria-current={i === at && open ? 'step' : undefined} disabled={!open || moving !== ''} onClick={() => void step(s.id)}>{s.label}</button></li>)}</ol>
    <div className="sheet-person"><Who name={c.name} /><button type="button" className="task-body" onClick={() => desk.show('customer', { id: d.customer_id })}><b>{c.name}</b><small><span>{c.phone || 'Chưa có số điện thoại'}</span></small></button><Reach compact customer={c} deal={d} /></div>
    <Tasks rows={d.tasks} onAdd={() => desk.show('task', { deal: d })} />
    <Composer customer={d.customer_id} deal={d} config={config} />
    <Facts rows={[['Người phụ trách', <Owner name={d.owner} />], ['Dự kiến chốt', d.expected_day && <span className={d.overdue_close ? 'text-danger' : ''}>{fmtDay(d.expected_day)}{d.overdue_close && ', đã qua'}</span>], ['Khách đến từ', d.source && <Source name={d.source} />], ['Ghi chú', d.note && <Pre>{d.note}</Pre>],
      ...d.docs.map((x): [string, ReactNode] => [x.kind === 'quote' ? l.quote : l.order, <Link to={`${x.kind === 'quote' ? '/bao-gia' : '/don-hang'}?open=${x.id}`}>{x.number}, {fmtMoney(x.total)}</Link>])]} />
    <section className="sheet-part"><header><h3>Đã trao đổi</h3></header><Timeline rows={d.timeline} config={config} /></section></Modal>;
}

// ---------- customer ----------
type Part = 'care' | 'deals' | 'about';
export function CustomerSheet({ id, config, onClose }: { id: string } & ScreenProps) {
  const { data: c, error } = useApi(person(id)); const desk = useDesk(); const [tab, setTab] = useState<Part>('care'); if (!c) return <Loading error={error} onClose={onClose} />;
  const l = config.labels; const me: CustomerRef = c; const free = !c.owner_id && config.people.some((p) => p.id === config.user?.id); const sales = can('sell'); const shop = config.salesPages; const late = c.overdue > 0;
  const deals = [...c.deals.filter((d) => d.status === 'open'), ...c.deals.filter((d) => d.status !== 'open')]; const place = (d: DealRow) => d.status === 'open' ? config.pipeline.find((s) => s.id === d.stage)?.label : d.status === 'won' ? `Thành công ${fmtDate(d.closed_at)}` : `Không thành: ${d.lost_reason}`;
  const tabs: Tab<Part>[] = [['care', 'Chăm sóc'], ['deals', l.deal, c.deals.length], ['about', 'Thông tin']];
  return <Modal sheet title={c.name} sub={<span className="muted">{c.code}{c.owner ? `, ${c.owner} phụ trách` : ', chưa ai phụ trách'}</span>} onClose={onClose} footer={<>
    <Menu label="Khác" items={[{ label: 'Sửa thông tin', onClick: () => desk.show('customer-form', { customer: c }) }, { label: 'Đặt lịch chăm sóc', onClick: () => desk.show('plan', { customer: me }) }, sales && { label: 'Tạo ' + l.quote.toLowerCase(), onClick: () => navigate('/bao-gia/moi?customer=' + id) }, config.salesPages && can('sell|money|reports') && { label: 'Xem công nợ', onClick: () => desk.show('ledger', { id }) }, can('customers') && { label: 'Gộp khách bị trùng', onClick: () => desk.show('merge', { customer: me }) }]} />
    {free && <button type="button" className="button" onClick={() => void act(desk, () => claim(id), 'Đã nhận khách.')}>Nhận khách này</button>}<button type="button" className="button primary" onClick={() => desk.show('deal-form', { customer: me })}>Thêm {l.deal.toLowerCase()}</button></>}>
    <div className="sheet-reach"><div>{c.phone && <strong>{c.phone}</strong>}<span className="muted">{SEGMENTS[c.segment]}{c.source && `, đến từ ${c.source}`}</span></div><Reach customer={me} /></div>
    {c.tags.length > 0 && <p className="tag-line">{c.tags.map((t) => <span key={t}>{t}</span>)}</p>}
    <dl className="figures"><div><dt>Đã mua</dt><dd>{fmtMoney(c.bought)}</dd></div><div><dt>Đang theo</dt><dd>{fmtMoney(c.open_amount)}</dd></div>{shop ? <div><dt>{late ? 'Nợ quá hạn' : 'Đang nợ'}</dt><dd className={late ? 'text-danger' : ''}>{fmtMoney(late ? c.overdue : Math.max(0, c.receivable))}</dd></div> : <div><dt>Số lần chốt</dt><dd>{c.order_count}</dd></div>}</dl>
    <Tabs label="Phần" value={tab} onChange={setTab} tabs={tabs} />
    {tab === 'care' && <><Tasks rows={c.tasks} onAdd={() => desk.show('task', { customer: me })} /><Composer customer={id} config={config} /><section className="sheet-part"><header><h3>Đã trao đổi</h3></header><Timeline rows={c.timeline} showDeal config={config} /></section></>}
    {tab === 'deals' && (deals.length ? <ul className="mini-deals">{deals.map((d) => <li key={d.id}><button type="button" onClick={() => desk.show('deal', { id: d.id })}><span><b>{d.title}</b><small>{place(d)}</small></span><span className={d.status === 'lost' ? 'muted' : 'strong'}>{fmtMoney(d.amount)}</span></button></li>)}</ul> : <p className="muted">Chưa có cơ hội nào.</p>)}
    {tab === 'about' && <><Facts rows={[['Nhóm khách', c.group], ['Mua gần nhất', c.last_order ? `${fmtDate(c.last_order)}, tất cả ${c.order_count} ${shop ? 'đơn' : 'lần'}` : 'Chưa mua'], ['Liên hệ gần nhất', c.last_contact ? since(c.last_contact) : 'Chưa liên hệ'], ['Email', c.email && <a href={'mailto:' + c.email}>{c.email}</a>], ['Địa chỉ', c.address], ['Ngày sinh', fmtDay(c.birthday)], ['Mã số thuế', c.tax_code], ['Người liên hệ', c.contact], ['Thêm vào', fmtDate(c.created_at)], ['Ghi chú', c.note && <Pre>{c.note}</Pre>]]} />
      {c.contacts.length > 0 && <section className="sheet-part"><header><h3>Người liên hệ khác</h3></header><ul className="mini-people">{c.contacts.map((p) => <li key={p.id}><Who name={p.name} /><div><b>{p.name}</b><small>{[p.role, p.phone].filter(Boolean).join(' · ')}</small></div>{p.phone && <a className="button compact icon-only" href={'tel:' + digits(p.phone)} aria-label={'Gọi ' + p.name}><Icon name="phone" size={17} /></a>}</li>)}</ul></section>}</>}
  </Modal>;
}
