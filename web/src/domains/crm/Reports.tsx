// What the work brings in: how far new opportunities get, who and which source close them, why others are lost.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { PageHead, type PageProps } from '../../kit/ui';
import { useApi } from '../../shared/api';
import { fmtDay, fmtMoney } from '../../shared/format';
import type { MonthLine } from '../../shared/types.gen';
import { report } from './api';
import { dayOf, plusDays, short, span } from './labels';
import { OwnerSelect } from './parts';

type Days = [from: string, to: string];
function periods(): Record<string, [label: string, days: Days]> {
  const now = new Date(); const year = now.getFullYear(); const month = now.getMonth(); const first = (m: number) => dayOf(new Date(year, m, 1)); const today = dayOf(now);
  return { month: ['Tháng này', [first(month), today]], last: ['Tháng trước', [first(month - 1), dayOf(new Date(year, month, 0))]], 30: ['30 ngày qua', [plusDays(-29), today]], quarter: ['Quý này', [first(Math.floor(month / 3) * 3), today]], year: ['Năm nay', [first(0), today]] };
}
const monthName = (m: string) => 'T' + Number(m.slice(5)); const pct = (a: number, b: number) => b ? Math.round(a / b * 100) + '%' : '';
const Bar = ({ part }: { part: number }) => <span style={{ width: part * 100 + '%' }} />;

function Columns({ rows }: { rows: MonthLine[] }) {
  const [at, setAt] = useState(-1); const max = Math.max(1, ...rows.map((r) => r.amount)); const d = rows[at];
  return <figure className="columns" onMouseLeave={() => setAt(-1)}><div role="img" aria-label={'Giá trị chốt theo tháng: ' + rows.map((r) => `${monthName(r.month)} ${fmtMoney(r.amount)}`).join(', ')}>
    {rows.map((r, i) => <button key={r.month} type="button" tabIndex={-1} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}><b>{r.amount ? short(r.amount) : ''}</b><span style={{ '--h': r.amount / max } as CSSProperties} /><small>{monthName(r.month)}</small></button>)}
    {d && <div className="rev-tip" style={{ left: `clamp(70px, ${(at + .5) / rows.length * 100}%, calc(100% - 70px))` }}><b>Tháng {Number(d.month.slice(5))}/{d.month.slice(0, 4)}</b><span>Đã chốt <b>{fmtMoney(d.amount)}</b></span><span>Số cơ hội <b>{d.count}</b></span></div>}</div></figure>;
}
const Figure = ({ name, value, note, late }: { name: string; value: ReactNode; note: ReactNode; late?: boolean }) => <div><dt>{name}</dt><dd>{value}</dd><small className={late ? 'text-danger' : ''}>{note}</small></div>;

export default function Reports({ config }: PageProps) {
  const PERIODS = periods(); const [period, setPeriod] = useState('month'); const [own, setOwn] = useState<Days>(() => periods().month?.[1] ?? ['', '']); const [owner, setOwner] = useState(''); const [from, to] = PERIODS[period]?.[1] ?? own; const label = config.labels.deal; const l = label.toLowerCase();
  const { data: d, error } = useApi(from && to && from <= to ? report({ from, to, owner }) : null);
  const head = <PageHead title="Báo cáo">{period === 'own' && <span className="date-pair report-days"><input type="date" aria-label="Từ ngày" value={own[0]} onChange={(e) => setOwn([e.target.value, own[1]])} /><span>đến</span><input type="date" aria-label="Đến ngày" value={own[1]} onChange={(e) => setOwn([own[0], e.target.value])} /></span>}
    <select aria-label="Khoảng thời gian" value={period} onChange={(e) => setPeriod(e.target.value)}>{['month', 'last', '30', 'quarter', 'year'].map((k) => <option key={k} value={k}>{PERIODS[k]?.[0]}</option>)}<option value="own">Chọn ngày</option></select>{config.seesAll && <OwnerSelect config={config} value={owner} onChange={setOwner} all="Cả nhóm" />}</PageHead>;
  if (!d) return <>{head}{error ? <p className="form-error">{error}</p> : <div className="home-wait" data-wait aria-label="Đang tải"><i /><i /><i /></div>}</>;
  const start = d.funnel[0]?.count ?? 0; const top = Math.max(1, start); const most = Math.max(1, ...d.reasons.map((r) => r.count)); const best = Math.max(1, ...d.sources.map((s) => s.won_amount));
  return <>{head}{error && <p className="form-error">{error}</p>}<div className="report">
    <section className="card report-top"><div className="report-lead"><span>Đã chốt</span><strong>{fmtMoney(d.won_amount)}</strong><small>{d.won} {l}, từ {fmtDay(d.from)} đến {fmtDay(d.to)}</small></div><dl>
      <Figure name={label + ' mới'} value={d.created} note={short(d.created_amount)} /><Figure name="Tỷ lệ chốt" value={d.rate === null ? 'Chưa có' : d.rate + '%'} note={`${d.won} được, ${d.lost} mất`} /><Figure name="Gọi khách mới sau" value={span(d.first_minutes)} note={d.waiting ? `${d.waiting} khách còn chờ` : 'không ai phải chờ'} late={d.waiting > 0} /><Figure name="Từ hỏi tới chốt" value={d.cycle === null ? 'Chưa có' : d.cycle + ' ngày'} note={`${d.contacts} lần liên hệ`} /></dl></section>
    <section className="card"><h2>{label} mới đi được tới đâu</h2>{d.created ? <table className="bars"><thead className="sr-only"><tr><th>Bước</th><th>Số {l}</th><th>Tỷ lệ</th></tr></thead><tbody>{d.funnel.map((s, i) => { const before = d.funnel[i - 1]; return <tr key={s.id} title={before && `${pct(s.count, before.count) || '0%'} đi tiếp từ bước trước`}><th>{s.label}</th><td className="bar"><Bar part={s.count / top} /></td><td className="num"><b>{s.count}</b></td><td className="num muted">{pct(s.count, start)}</td></tr>; })}</tbody></table> : <p className="muted">Khoảng này chưa có {l} mới.</p>}</section>
    <section className="card"><h2>Giá trị chốt 6 tháng gần nhất</h2><Columns rows={d.months} /></section>
    {d.owners.length > 0 && <section className="card wide"><h2>Theo nhân viên</h2><div className="table-wrap"><table className="table"><thead><tr><th>Nhân viên</th><th className="num">Đã chốt</th><th className="num">Tỷ lệ chốt</th><th className="num">{label} mới</th><th className="num">Đang theo</th><th className="num">Lần liên hệ</th><th className="num">Việc xong</th><th className="num">Trễ hẹn</th></tr></thead>
      <tbody>{d.owners.map((o) => <tr key={o.id || '-'}><td><b>{o.name}</b></td><td className="num"><b>{fmtMoney(o.won_amount)}</b></td><td className="num">{pct(o.won, o.won + o.lost)} <span className="muted">{o.won}/{o.won + o.lost}</span></td><td className="num">{o.created}</td><td className="num">{fmtMoney(o.open_amount)}</td><td className="num">{o.contacts}</td><td className="num">{o.done}</td><td className={'num ' + (o.late ? 'text-danger' : 'muted')}>{o.late}</td></tr>)}</tbody></table></div></section>}
    <section className="card"><h2>Khách đến từ đâu</h2>{d.sources.length ? <table className="bars sources"><thead><tr><th>Nguồn</th><th className="num">Mới</th><th className="num">Chốt</th><th colSpan={2}>Giá trị chốt</th></tr></thead><tbody>{d.sources.map((s) => <tr key={s.source}><th>{s.source}</th><td className="num">{s.created}</td><td className="num">{s.won}</td><td className="bar">{s.won_amount > 0 && <Bar part={s.won_amount / best} />}</td><td className="num"><b>{short(s.won_amount)}</b></td></tr>)}</tbody></table> : <p className="muted">Chưa có số liệu.</p>}</section>
    <section className="card"><h2>Vì sao mất khách</h2>{d.reasons.length ? <table className="bars"><thead className="sr-only"><tr><th>Lý do</th><th>Số {l}</th><th>Giá trị</th></tr></thead><tbody>{d.reasons.map((r) => <tr key={r.reason}><th>{r.reason}</th><td className="bar"><Bar part={r.count / most} /></td><td className="num"><b>{r.count}</b></td><td className="num muted">{short(r.amount)}</td></tr>)}</tbody></table> : <p className="muted">Khoảng này chưa mất khách nào.</p>}</section>
    <section className="card wide"><h2>Dự kiến thu về</h2><p className="muted">Theo ngày dự kiến chốt của các {l} đang mở, nhân với khả năng thành công của từng bước.{d.no_day > 0 && ` Còn ${d.no_day} ${l} chưa ghi ngày dự kiến.`}</p><dl className="ahead">{d.coming.map((m, i) => <Figure key={m.month} name={i === 0 ? 'Tháng này' : `Tháng ${Number(m.month.slice(5))}`} value={fmtMoney(m.weighted)} note={`trong tổng ${short(m.amount)}, ${m.count} ${l}`} />)}</dl></section>
  </div></>;
}
