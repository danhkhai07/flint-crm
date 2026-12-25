// The day of a salesperson: who is waiting, what was promised for today, which deals nobody is moving.
import { useState, type MouseEvent } from 'react';
import { Icon } from '../../kit/icons';
import { useRows } from '../../kit/motion';
import { PageHead, Tabs, type PageProps, type Tab } from '../../kit/ui';
import { useApi } from '../../shared/api';
import { fmtMoney } from '../../shared/format';
import { Link } from '../../shared/router';
import { can } from '../../shared/session';
import type { App, DealRow } from '../../shared/types.gen';
import { today as todayView } from './api';
import { dueText, heat, short, since, weekday } from './labels';
import { OwnerSelect, Reach, Source } from './parts';
import { useDesk } from './screens';
import { TaskLine } from './sheets';

function DealLine({ deal: d, note, tone = '' }: { deal: DealRow; note: string; tone?: string }) {
  const desk = useDesk();
  return <li data-key={d.id} className="deal-line"><button type="button" className="task-body" onClick={() => desk.show('deal', { id: d.id })}><b>{d.customer_name}</b><small><span>{d.title}</span>{d.source && <span><Source name={d.source} /></span>}</small></button>
    <span className={'task-when ' + tone}>{note}</span><Reach compact customer={{ id: d.customer_id, name: d.customer_name, phone: d.customer_phone }} deal={d} /></li>;
}

// A shop without a single customer sees what to do first.
function Start({ config }: { config: App }) {
  const desk = useDesk(); const step = (title: string, note: string) => <><b>{title}</b><span className="muted">{note}</span></>;
  const first = (e: MouseEvent) => { e.preventDefault(); desk.show('deal-form'); };
  return <><PageHead title="Bắt đầu" /><ol className="start">
    <li><a href="#them" onClick={first}>{step('Thêm cơ hội đầu tiên', 'Một khách đang hỏi mua, họ cần gì và lúc nào gọi lại.')}</a></li>
    {can('customers') && <li><Link to="/khach-hang">{step('Nhập danh sách khách', 'Chọn file Excel đang dùng, ở trang Khách hàng.')}</Link></li>}
    {can('users') && config.auth.mode === 'own' && <li><Link to="/tai-khoan">{step('Thêm nhân viên', 'Mỗi người một tài khoản, chỉ thấy khách của mình.')}</Link></li>}
    {can('settings') && <li><Link to="/cau-hinh">{step('Xem lại quy trình bán hàng', 'Các bước, nguồn khách và lịch chăm sóc của cửa hàng.')}</Link></li>}</ol></>;
}

const waited = (at: string) => { const t = since(at); return t === 'vừa xong' ? 'Vừa vào' : 'Chờ ' + (t === 'hôm qua' ? 'từ hôm qua' : t.replace(' trước', '')); };
function closing(day: string, today: string) { const n = Math.round((new Date(day).getTime() - new Date(today).getTime()) / 864e5); return n < 0 ? `Quá ngày chốt ${-n} ngày` : n === 0 ? 'Chốt hôm nay' : n === 1 ? 'Chốt ngày mai' : `Chốt sau ${n} ngày`; }

type Look = 'closing' | 'idle' | 'stuck';
const NOTHING: Record<Look, string> = { closing: 'Tuần này không có cơ hội nào hẹn chốt.', idle: 'Cơ hội nào cũng đã có hẹn tiếp.', stuck: 'Không có cơ hội nào nằm quá lâu.' };
export default function Today({ config }: PageProps) {
  const [owner, setOwner] = useState(''); const { data: d, error } = useApi(todayView(owner)); const [look, setLook] = useState<Look | null>(null); const desk = useDesk(); const box = useRows<HTMLUListElement>(); const waiting = useRows<HTMLUListElement>();
  if (error && !d) return <p className="form-error">{error}</p>; if (!d) return <div className="home-wait" data-wait aria-label="Đang tải"><i /><i /><i /></div>; if (d.unused) return <Start config={config} />;
  const now = new Date(); const lower = config.labels.deal.toLowerCase(); const above = new Set(d.fresh.map((x) => x.id)); const todo = d.tasks.filter((t) => !t.deal_id || !above.has(t.deal_id)); // the first call to a new customer already stands in the list above
  const team = config.seesAll && !owner; const best = Math.max(1, ...d.pipeline.map((s) => s.amount));
  const looks: Tab<Look>[] = [['closing', 'Sắp chốt', d.closing.length], ['idle', 'Chưa có hẹn', d.idle_count], ['stuck', 'Nằm lâu', d.stuck_count]]; const tab = look ?? looks.find(([, , n]) => n)?.[0] ?? 'closing';
  const about = (x: DealRow) => tab === 'closing' ? closing(x.expected_day, d.today) : tab === 'idle' ? short(x.amount) : `${x.days} ngày ở bước này`; const all = tab === 'idle' ? d.idle_count : tab === 'stuck' ? d.stuck_count : 0;
  const hints = ([[d.unowned, 'khách tiềm năng chưa ai phụ trách', '/khach-hang?segment=lead&owner=none'], [d.sleeping, 'khách lâu chưa mua lại', '/khach-hang?segment=sleeping']] satisfies [number, string, string][]).filter(([n]) => n > 0);
  return <>
    <PageHead title="Tổng quan" sub={`${weekday(now)}, ngày ${now.getDate()} tháng ${now.getMonth() + 1}`}>{config.seesAll && <OwnerSelect config={config} value={owner} onChange={setOwner} all="Cả nhóm" />}</PageHead>
    <div className="day">
      <div className="day-top">
        <section className="card day-won"><header><h2>Đã chốt trong tháng {now.getMonth() + 1}</h2>{can('reports') && <Link to="/bao-cao" className="linkish">Báo cáo</Link>}</header><strong>{fmtMoney(d.won_amount)}<small>{config.currency.symbol}</small></strong><p>{d.won_count} {lower} thành công{d.won_before > 0 && <span>Cả tháng trước {short(d.won_before)}</span>}</p></section>
        <section className="card day-open"><dl><div><dt>Đang theo</dt><dd>{short(d.open_amount)}</dd><small>{d.open_count} {lower}</small></div><div><dt>Khả năng thu về</dt><dd>{short(d.weighted)}</dd><small>tính theo từng bước</small></div></dl>
          <ul className="pipe">{d.pipeline.map((s) => <li key={s.id}><span>{s.label}</span><b>{short(s.amount)}</b><i><span style={{ width: Math.max(s.amount ? 2 : 0, s.amount / best * 100) + '%' }} /></i><small>{s.count}</small></li>)}</ul><Link to="/co-hoi" className="linkish">Mở bảng {lower}</Link></section>
      </div>
      <div className="day-work">
        {d.fresh.length > 0 && <section className="card waiting"><header><h2>Khách mới đang chờ gọi</h2><span className="muted">{d.fresh_count}</span></header><ul className="tasks" ref={waiting}>{d.fresh.map((x) => <DealLine key={x.id} deal={x} tone={heat(x.created_at)} note={waited(x.created_at)} />)}</ul></section>}
        <section className="card"><header><h2>Việc hôm nay</h2><span className="muted">{d.done > 0 && `đã xong ${d.done}, `}còn {todo.length}</span><button type="button" className="linkish" onClick={() => desk.show('task')}>Đặt lịch hẹn</button></header>
          {todo.length ? <ul className="tasks" ref={box}>{todo.map((t) => <TaskLine key={t.id} task={t} owner={team} />)}</ul> : <p className="day-clear"><Icon name="check" size={22} />{d.done ? 'Xong hết việc hôm nay.' : 'Hôm nay chưa có hẹn nào.'}</p>}
          {d.soon.length > 0 && <><h3>Mấy ngày tới</h3><ul className="soon">{d.soon.map((t) => <li key={t.id}><button type="button" onClick={() => t.deal_id ? desk.show('deal', { id: t.deal_id }) : desk.show('customer', { id: t.customer_id })}><span>{dueText(t)}</span><b>{t.customer_name}</b><small>{t.title}</small></button></li>)}</ul></>}</section>
      </div>
      <div className="day-rest">
        <section className="card"><header><h2>{config.labels.deal} cần để ý</h2></header><Tabs label="Cần để ý" value={tab} onChange={setLook} tabs={looks} />
          {d[tab].length ? <ul className="tasks">{d[tab].map((x) => <DealLine key={x.id} deal={x} tone={tab === 'closing' ? x.overdue_close ? 'red' : 'now' : ''} note={about(x)} />)}</ul> : <p className="muted day-none">{NOTHING[tab]}</p>}
          {all > d[tab].length && <Link className="linkish" to={'/co-hoi?need=' + tab}>Xem cả {all}</Link>}</section>
        {d.birthdays.length > 0 && <section className="card"><header><h2>Sinh nhật khách</h2></header><ul className="soon">{d.birthdays.map((c) => <li key={c.id}><button type="button" onClick={() => desk.show('customer', { id: c.id })}><span>{c.in_days === 0 ? 'Hôm nay' : c.in_days === 1 ? 'Ngày mai' : `Còn ${c.in_days} ngày`}</span><b>{c.name}</b></button></li>)}</ul></section>}
        {hints.length > 0 && <section className="card"><ul className="top-todo">{hints.map(([n, text, to]) => <li key={to}><Link to={to}><b>{n}</b><span>{text}</span><Icon name="next" size={16} /></Link></li>)}</ul></section>}
      </div></div></>;
}
