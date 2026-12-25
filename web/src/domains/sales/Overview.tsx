import { useState } from 'react';
import { SHIP, SHIP_TONES } from '../delivery/labels';
import { ORDER_STAGES, TONES } from './labels';
import { topMenu } from '../../kit/layout';
import { useApi } from '../../shared/api';
import { fmtDay, fmtMoney, fmtQty } from '../../shared/format';
import { can } from '../../shared/session';
import { Link } from '../../shared/router';
import { PageHead, Badge, Empty, Photo, Tabs } from '../../kit/ui';
import HomeTop from './HomeTop';
import type { PageProps } from '../../kit/ui';
import type { App, DayFlow } from '../../shared/types.gen';
import { overview } from './api';

const short = (n: number) => n >= 1e9 ? (n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tỷ' : n >= 1e6 ? (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n);
const niceMax = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((m) => m >= v) ?? v; };

export function RevenueChart({ flows }: { flows: DayFlow[] }) {
  const [at, setAt] = useState<number | null>(null);
  const max = niceMax(Math.max(...flows.map((d) => d.revenue))); const d = at === null ? undefined : flows[at];
  return <figure className="rev" onMouseLeave={() => setAt(null)}>
    {!topMenu() && <figcaption>Doanh thu theo ngày, 30 ngày gần nhất</figcaption>}
    <div className="rev-plot" role="img" aria-label={`Doanh thu 30 ngày gần nhất, cao nhất ${fmtMoney(Math.max(...flows.map((x) => x.revenue)))}`}>
      {[1, 0.5, 0].map((t) => <span key={t} className="rev-grid" style={{ bottom: t * 100 + '%' }}><i>{short(max * t)}</i></span>)}
      <div className="rev-bars">{flows.map((x, i) => <button type="button" key={x.day} tabIndex={-1} aria-label={`${fmtDay(x.day)}: ${fmtMoney(x.revenue)}`} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}><span style={{ height: x.revenue / max * 100 + '%' }} /></button>)}</div>
      {d && <div className="rev-tip" style={{ left: `clamp(70px, ${((at ?? 0) + 0.5) / flows.length * 100}%, calc(100% - 70px))` }}><b>{fmtDay(d.day)}</b><span>Doanh thu <b>{fmtMoney(d.revenue)}</b></span><span>Thu về <b>{fmtMoney(d.collected)}</b></span></div>}
    </div>
    <div className="rev-axis">{[0, 10, 20, 29].map((i) => <span key={i}>{flows[i]?.day.slice(8)}/{flows[i]?.day.slice(5, 7)}</span>)}</div>
  </figure>;
}

// A new shop has no figures yet: show what to do first instead.
function Start({ config, hasItems }: { config: App; hasItems: boolean }) {
  const steps = ([can('settings') && ['/cau-hinh', 'Điền thông tin cửa hàng', 'Tên, logo và địa chỉ in trên phiếu, tài khoản nhận chuyển khoản.'], can('prices&stock') && ['/hang-hoa', hasItems ? 'Xem lại hàng hóa' : 'Nhập danh sách hàng', 'Chọn file Excel đang dùng hoặc thêm từng món.'],
    can('users') && config.auth.mode === 'own' && ['/tai-khoan', 'Thêm nhân viên', 'Mỗi người một tài khoản, chọn vai trò thu ngân, thủ kho hay quản lý.'], can('sell') && hasItems && ['/pos', 'Bán đơn đầu tiên', 'Gõ tên hoặc quét mã vạch, rồi bấm Thanh toán.']] satisfies ([string, string, string] | false)[]).filter((x) => x !== false);
  return <><PageHead title="Bắt đầu" /><ol className="start">{steps.map(([to, title, note]) => <li key={to}><Link to={to}><b>{title}</b><span className="muted">{note}</span></Link></li>)}</ol></>;
}

export default function Overview({ config }: Pick<PageProps, 'config'>) {
  const { data, error } = useApi(overview);
  const [tab, setTab] = useState('deliver'); const [rank, setRank] = useState('items');
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <div className="home-wait" data-wait aria-label="Đang tải"><i /><i /><i /></div>;
  if (data.unused) return <Start config={config} hasItems={data.has_items} />;
  if (topMenu()) return <HomeTop data={data} config={config} />;
  const change = data.revenue_before ? Math.round((data.revenue / data.revenue_before - 1) * 100) : null;
  const best = Math.max(1, ...data.top_customers.map((c) => c.revenue));
  return <>
    <PageHead title="Tổng quan">{can('sell') && <Link className="button primary" to="/don-hang/moi">Tạo {config.labels.order.toLowerCase()}</Link>}</PageHead>
    <section className="card hero">
      <div className="hero-main"><span>Doanh thu tháng này</span><strong>{fmtMoney(data.revenue)}<small> {config.currency.symbol}</small></strong>
        <p>{[config.showProfit && `Lãi gộp ${fmtMoney(data.profit)}`, change !== null && `${change >= 0 ? 'tăng' : 'giảm'} ${Math.abs(change)}% so với cùng kỳ tháng trước`].filter(Boolean).join(', ')}</p>
        <dl><div><dt>Tiền thu về</dt><dd><Link to="/thu-tien">{fmtMoney(data.collected)}</Link></dd></div>
          <div><dt>Khách đang nợ</dt><dd><Link to="/cong-no">{fmtMoney(data.receivable)}</Link></dd></div>
          <div><dt>Trong đó quá hạn</dt><dd><Link to="/cong-no" className={data.overdue ? 'text-danger' : ''}>{fmtMoney(data.overdue)}</Link></dd></div></dl></div>
      <RevenueChart flows={data.flows} />
    </section>
    <div className="home-grid">
      <section className="card"><Tabs label="Việc cần làm" value={tab} onChange={setTab} tabs={[['deliver', 'Đơn cần giao', data.to_deliver.length], ['ship', 'Đang giao', data.shipping.length], ['late', 'Nợ quá hạn', data.late.length]]} />
        {tab === 'ship' && (data.shipping.length ? <ul className="rows">{data.shipping.map((h) => <li key={h.id}><Link to={'/giao-hang?open=' + h.id}><div><b>{h.recipient}</b><small>{h.number}{h.carrier && ' · ' + h.carrier}</small></div><Badge tone={SHIP_TONES[h.status]}>{SHIP[h.status]}</Badge><span className="num">{h.cod ? fmtMoney(h.cod) : ''}</span></Link></li>)}</ul> : <Empty>Không có vận đơn đang giao.</Empty>)}
        {tab === 'deliver' && (data.to_deliver.length ? <ul className="rows">{data.to_deliver.slice(0, 6).map((o) => { const late = o.expected_at && o.expected_at < data.today; return <li key={o.id}><Link to={'/don-hang?open=' + o.id}>
          <div><b>{o.customer_name}</b><small className={late ? 'text-danger' : ''}>{o.number} · {o.expected_at ? (late ? 'trễ hẹn ' : 'hẹn ') + fmtDay(o.expected_at) : 'chưa hẹn ngày'}</small></div><Badge tone={TONES[o.stage]}>{ORDER_STAGES[o.stage]}</Badge><span className="num">{fmtMoney(o.total)}</span></Link></li>; })}</ul> : <Empty>Đã giao hết các đơn.</Empty>)}
        {tab === 'late' && (data.late.length ? <ul className="rows">{data.late.map((c) => <li key={c.id}><Link to={'/khach-hang?open=' + c.id}><div><b>{c.name}</b><small>trễ {c.late_days} ngày</small></div><span className="num text-danger">{fmtMoney(c.overdue)}</span></Link></li>)}</ul> : <Empty>Không có khách nợ quá hạn.</Empty>)}
      </section>
      <section className="card"><Tabs label="Xếp hạng 30 ngày" value={rank} onChange={setRank} tabs={[['items', 'Hàng bán chạy'], ['customers', 'Khách mua nhiều']]} />
        {rank === 'items' ? <ul className="rows">{data.top_items.map((t) => <li key={t.code}><div className="row"><Photo item={t} config={config} /><div><b>{t.name}</b><small>{t.code}</small></div><span className="num">{fmtQty(t.qty)} {t.unit}</span></div></li>)}</ul>
          : <ul className="rows">{data.top_customers.map((c) => <li key={c.id}><Link to={'/khach-hang?open=' + c.id}><div><b>{c.name}</b><span className="rank-bar"><span style={{ width: c.revenue / best * 100 + '%' }} /></span></div><span className="num">{fmtMoney(c.revenue)}</span></Link></li>)}</ul>}
        {!data.top_items.length && <Empty>Chưa bán hàng trong 30 ngày.</Empty>}</section>
    </div>
  </>;
}
