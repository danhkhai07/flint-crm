// Overview for the layout with the menu on top: today first, then the month, with a column of things to do on the right.
import { fmtMoney, fmtQty } from '../../shared/format';
import { can } from '../../shared/session';
import { Link } from '../../shared/router';
import { Photo } from '../../kit/ui';
import { ago, clock } from '../../kit/list';
import { Icon } from '../../kit/icons';
import { RevenueChart } from './Overview';
import type { App, SalesOverview } from '../../shared/types.gen';

const NOTHING = { revenue: 0, collected: 0 };
export default function HomeTop({ data, config }: { data: SalesOverview; config: App }) {
  const l = config.labels; const [before = NOTHING, now = NOTHING] = data.flows.slice(-2); const change = before.revenue ? Math.round((now.revenue / before.revenue - 1) * 100) : null;
  const best = Math.max(1, ...data.top_customers.map((c) => c.revenue)); const late = data.to_deliver.filter((o) => o.expected_at && o.expected_at < data.today).length;
  const todo = ([[late, 'đơn trễ hẹn giao', '/don-hang?stage=open', 'red'], [data.to_deliver.length - late, 'đơn chờ giao', '/don-hang?stage=open', ''], [data.shipping.length, 'vận đơn đang giao', '/giao-hang', ''], [data.late.length, 'khách nợ quá hạn', '/cong-no', 'red'], [data.open_quotes, 'báo giá chờ khách trả lời', '/bao-gia', '']] satisfies [number, string, string, string][]).filter(([n]) => n > 0);
  return <><h1 className="sr-only">Tổng quan</h1><div className="top-home">
    <div className="top-home-main">
      <section className="card"><h2>Kết quả bán hàng hôm nay</h2><div className="top-figures">
        <div><i className="blue"><Icon name="money" /></i><span>Doanh thu</span><strong>{fmtMoney(now.revenue)}</strong><small>{change === null ? 'hôm qua chưa bán' : `${change >= 0 ? 'tăng' : 'giảm'} ${Math.abs(change)}% so với hôm qua`}</small></div>
        <div><i className="green"><Icon name="check" /></i><span>Tiền thu về</span><strong>{fmtMoney(now.collected)}</strong><small>hôm qua {fmtMoney(before.collected)}</small></div>
        <div><i className="amber"><Icon name="users" /></i><span>Khách đang nợ</span><strong>{fmtMoney(data.receivable)}</strong><small className={data.overdue ? 'text-danger' : ''}>{data.overdue ? `quá hạn ${fmtMoney(data.overdue)}` : 'không có nợ quá hạn'}</small></div></div></section>
      <section className="card"><header><h2>Doanh thu tháng này</h2><strong>{fmtMoney(data.revenue)}</strong><span>{config.showProfit && can('cost') ? `lãi gộp ${fmtMoney(data.profit)}` : ''}</span><small>30 ngày gần nhất</small></header><RevenueChart flows={data.flows} /></section>
      <div className="top-pair">
        <section className="card"><h2>{l.item} bán chạy</h2><ul className="rows">{data.top_items.map((t) => <li key={t.code}><div className="row"><Photo item={t} config={config} /><div><b>{t.name}</b><small>{t.code}</small></div><span className="num">{fmtQty(t.qty)} {t.unit}</span></div></li>)}</ul>{!data.top_items.length && <p className="muted">Chưa bán hàng trong 30 ngày.</p>}</section>
        <section className="card"><h2>{l.customer} mua nhiều</h2><ul className="top-ranks">{data.top_customers.map((c) => <li key={c.id}><Link to={'/khach-hang?open=' + c.id}><span>{c.name}</span><b>{fmtMoney(c.revenue)}</b><i><span style={{ width: c.revenue / best * 100 + '%' }} /></i></Link></li>)}</ul>{!data.top_customers.length && <p className="muted">Chưa bán hàng trong 30 ngày.</p>}</section>
      </div>
    </div>
    <aside className="top-home-side">
      <section className="card"><h2>Việc cần làm</h2><ul className="top-todo">{todo.map(([n, text, to, tone]) => <li key={text}><Link to={to}><b className={tone}>{n}</b><span>{text}</span><Icon name="next" size={16} /></Link></li>)}</ul>{!todo.length && <p className="muted">Không còn việc nào.</p>}</section>
      <section className="card"><h2>{l.order} mới nhất</h2><ul className="top-feed">{data.recent.map((o) => <li key={o.id}><Link to={'/don-hang?open=' + o.id}><i><Icon name="order" size={16} /></i><span><b>{o.customer_name}</b> {o.stage === 'draft' ? 'lưu nháp' : o.stage === 'cancelled' ? 'đã hủy' : 'mua'} <strong>{fmtMoney(o.net)}</strong><small>{o.number}, {ago(o.occurred_at).toLowerCase()} {clock(o.occurred_at)}</small></span></Link></li>)}</ul></section>
    </aside></div></>;
}
