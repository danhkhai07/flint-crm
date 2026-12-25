// Follow-ups, as a list to work through or as a calendar to plan with.
import { useEffect, useState } from 'react';
import { FilterBar, type FilterField, type SearchOf } from '../../kit/filters';
import { Icon } from '../../kit/icons';
import { Thumb, useRows } from '../../kit/motion';
import { More, PageHead, Tabs, type PageProps, type Tab, type Toast } from '../../kit/ui';
import { message, useApi } from '../../shared/api';
import type { TaskRow } from '../../shared/types.gen';
import { saveTask, tasks } from './api';
import { lift } from './drag';
import { dateOf, dayMonth, dayOf, heat, plusDays, time, WAYS, WEEK, weekday } from './labels';
import { ownerChoices } from './parts';
import { useDesk } from './screens';
import { TaskLine } from './sheets';

type View = 'list' | 'week' | 'month';
const VIEWS: [View, string, string][] = [['list', 'Danh sách', 'list'], ['week', 'Tuần', 'board'], ['month', 'Tháng', 'calendar']];
type Filters = { owner: string; kind: string };
type Asked = Filters & { q: string };

export default function Care({ config, toast }: PageProps) {
  const desk = useDesk(); const [view, setView] = useState<View>('list'); const [q, setQ] = useState(''); const [typed, setTyped] = useState(''); const [f, setF] = useState<Filters>({ owner: '', kind: '' }); const [day, setDay] = useState(dayOf(new Date())); useEffect(() => { const t = setTimeout(() => setTyped(q.trim()), 180); return () => clearTimeout(t); }, [q]);
  const fields: FilterField<Filters>[] = [{ key: 'owner', label: 'Người làm', type: 'select', options: ownerChoices(config) }, { key: 'kind', label: 'Cách liên hệ', type: 'segmented', options: WAYS }]; const filter = { q: typed, ...f };
  const search: SearchOf<Filters> = { q, onQ: setQ, placeholder: 'Tìm khách, SĐT, nội dung', values: f, onChange: setF, fields };
  return <>
    <PageHead title="Lịch chăm sóc"><div className="view-pick" role="group" aria-label="Cách xem">{VIEWS.map(([k, text, icon]) => <button key={k} type="button" aria-pressed={view === k} title={text} onClick={() => setView(k)}><Icon name={icon} size={18} /><span>{text}</span></button>)}<Thumb /></div><button type="button" className="button primary" onClick={() => desk.show('task', view === 'list' ? {} : { day })}><Icon name="plus" size={18} />Đặt lịch hẹn</button></PageHead>
    {view === 'list' ? <Tasks filter={filter} search={search} team={config.seesAll && !f.owner} /> : <Calendar {...{ view, day, setDay, filter, search, toast }} onWeek={() => setView('week')} />}</>;
}

type Group = 'open' | 'late' | 'today' | 'later' | 'done';
const NOTHING: Record<Group, string> = { open: 'Chưa có việc nào', late: 'Không trễ hẹn nào', today: 'Hôm nay không còn việc', later: 'Chưa đặt lịch cho các ngày tới', done: 'Chưa có việc nào xong' };
// One heading for each day; what is late stands together above them.
function byDay(rows: TaskRow[], today: string, state: Group) {
  const out: { key: string; label: string; rows: TaskRow[] }[] = []; const near: Record<string, string> = { late: 'Trễ hẹn', [today]: 'Hôm nay', [plusDays(1, today)]: 'Ngày mai', [plusDays(-1, today)]: 'Hôm qua' };
  for (const t of rows) {
    const key = state === 'done' && t.done_at ? dayOf(new Date(t.done_at)) : t.late ? 'late' : t.day; const last = out.at(-1);
    if (last?.key === key) last.rows.push(t); else out.push({ key, label: near[key] ?? `${weekday(key)}, ${dayMonth(key)}`, rows: [t] });
  }
  return out;
}
function Tasks({ filter, search, team }: { filter: Asked; search: SearchOf<Filters>; team: boolean }) {
  const [state, setState] = useState<Group>('open'); const [limit, setLimit] = useState(200); const { data, error } = useApi(tasks({ state, limit, ...filter })); const n = data?.counts; const box = useRows<HTMLUListElement>(); const desk = useDesk();
  const tabs: Tab<Group>[] = [['open', 'Cần làm', n?.open], ['late', 'Trễ', n?.late], ['today', 'Hôm nay', n?.today], ['later', 'Sắp tới', n?.later], ['done', 'Đã xong', n?.done]];
  return <section className="list care"><div className="list-tools"><Tabs label="Việc" value={state} onChange={setState} tabs={tabs} /><FilterBar {...search} /></div>{error && <p className="form-error list-error">{error}</p>}
    {!data && !error && <div className="list-wait" data-wait aria-label="Đang tải">{[1, 2, 3, 4, 5].map((i) => <i key={i} />)}</div>}
    {data && data.rows.length > 0 && <ul className="tasks" ref={box}>{byDay(data.rows, data.today, state).flatMap((g) => [<li key={'g' + g.key} data-key={'g' + g.key} className="task-day"><b>{g.label}</b><small>{g.rows.length} việc</small></li>, ...g.rows.map((t) => <TaskLine key={t.id} task={t} owner={team} />)])}</ul>}
    {data && !data.rows.length && <div className="list-none"><span><Icon name="calendar" size={26} /></span><b>{NOTHING[state]}</b><p>{state === 'done' ? 'Việc đã xong sẽ nằm ở đây cùng kết quả.' : 'Mỗi lần nói chuyện với khách, đặt luôn lần tới để không quên.'}</p>{state !== 'done' && <button type="button" className="button" onClick={() => desk.show('task')}>Đặt lịch hẹn</button>}</div>}
    <More shown={data?.rows.length} count={data?.count} onMore={() => setLimit(limit + 300)} /></section>;
}

const monday = (day: string) => plusDays(-((dateOf(day).getDay() + 6) % 7), day);
const nextMonth = (month: string, n = 1) => { const d = dateOf(month + '-01'); d.setMonth(d.getMonth() + n); return dayOf(d); };
interface CalendarProps { view: 'week' | 'month'; day: string; setDay: (day: string) => void; onWeek: () => void; filter: Asked; search: SearchOf<Filters>; toast: Toast }
function Calendar({ view, day, setDay, onWeek, filter, search, toast }: CalendarProps) {
  const desk = useDesk(); const today = dayOf(new Date()); const month = day.slice(0, 7); const week = view === 'week'; const first = monday(week ? day : month + '-01');
  const count = week ? 7 : Math.ceil((dateOf(nextMonth(month)).getTime() - dateOf(first).getTime()) / 864e5 / 7 - .01) * 7; const days = Array.from({ length: count }, (_, i) => plusDays(i, first)); const end = plusDays(count - 1, first); const max = week ? 60 : 3;
  const { data, error } = useApi(tasks({ from: first, to: plusDays(count, first), ...filter })); const [moved, setMoved] = useState<Record<string, string>>({}); useEffect(() => setMoved({}), [data]);
  const rows = (data?.rows ?? []).map((t) => { const to = moved[t.id]; return to ? { ...t, day: to, late: false } : t; }); const go = (n: number) => setDay(week ? plusDays(n * 7, day) : nextMonth(month, n));
  const drop = (t: TaskRow) => (to: string) => { if (to === t.day) return false; setMoved((m) => ({ ...m, [t.id]: to })); saveTask(t.id, { day: to, time: t.all_day ? '' : time(t.due_at) }).then(() => toast(`Đã dời sang ${dayMonth(to)}.`), (e: unknown) => { setMoved({}); toast(message(e), 'error'); }); return true; };
  const open = (t: TaskRow) => t.done_at ? desk.show('customer', { id: t.customer_id }) : desk.show('done', { task: t }); const away = week ? !days.includes(today) : today.slice(0, 7) !== month; const chosen = rows.filter((t) => t.day === day);
  const colour = (t: TaskRow) => t.done_at ? 'done' : t.late ? heat(t.due_at, true) : '';
  return <section className="list calendar"><div className="list-tools"><div className="cal-move"><button type="button" className="icon-btn" aria-label="Trước" onClick={() => go(-1)}><Icon name="back" /></button><button type="button" className="icon-btn" aria-label="Sau" onClick={() => go(1)}><Icon name="next" /></button><h2>{week ? `${dayMonth(first)} đến ${dayMonth(end)}` : `Tháng ${Number(month.slice(5))}, ${month.slice(0, 4)}`}</h2>{away && <button type="button" className="button compact" onClick={() => setDay(today)}>Về hôm nay</button>}</div><FilterBar {...search} /></div>{error && <p className="form-error list-error">{error}</p>}
    <div className={'cal ' + view} data-wait={data ? undefined : ''}>{[...WEEK.slice(1), WEEK[0]].map((w) => <span key={w} className="cal-head">{w}</span>)}
      {days.map((d) => { const own = rows.filter((t) => t.day === d); const left = own.filter((t) => !t.done_at).length; const out = !week && d.slice(0, 7) !== month; return <div key={d} data-drop={d} className={'cal-day' + (d === today ? ' today' : '') + (out ? ' out' : '') + (d === day ? ' chosen' : '') + (own.length ? '' : ' free')}>
        <button type="button" className="cal-date" aria-label={`${weekday(d)} ${dayMonth(d)}, ${left} việc`} onClick={() => setDay(d)}><b>{Number(d.slice(8))}</b><span>{weekday(d)}, {dayMonth(d)}</span>{own.length > 0 && <i>{own.slice(0, 4).map((t) => <em key={t.id} className={colour(t)} />)}</i>}</button>
        <button type="button" className="cal-add" aria-label={`Đặt lịch ngày ${dayMonth(d)}`} onClick={() => desk.show('task', { day: d })}><Icon name="plus" size={15} /></button>
        <div className="cal-items">{own.slice(0, max).map((t) => <div key={t.id} role="button" tabIndex={0} className={('cal-item ' + colour(t)).trim()} title={`${t.customer_name}: ${t.title}`} onClick={() => open(t)} onKeyDown={(e) => { if (e.key === 'Enter') open(t); }} onPointerDown={t.done_at ? undefined : (e) => lift(e, { onDrop: drop(t) })}><span>{t.all_day ? 'Cả ngày' : time(t.due_at)}</span><b>{t.customer_name}</b><small>{t.title}</small></div>)}{own.length > max && <button type="button" className="linkish" onClick={() => { setDay(d); onWeek(); }}>và {own.length - max} việc nữa</button>}</div></div>; })}</div>
    {!week && <div className="cal-chosen"><h3>{weekday(day)}, {dayMonth(day)}</h3>{chosen.length > 0 ? <ul className="tasks">{chosen.map((t) => <TaskLine key={t.id} task={t} />)}</ul> : <p className="muted">Ngày này chưa có hẹn nào.</p>}</div>}</section>;
}
