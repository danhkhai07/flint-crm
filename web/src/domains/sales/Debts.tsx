import { useState } from 'react';
import { useApi, download, message } from '../../shared/api';
import { fmtMoney, normalize } from '../../shared/format';
import { can } from '../../shared/session';
import { PageHead } from '../../kit/ui';
import { List, Person, State, Money } from '../../kit/list';
import { CustomerDetail } from './Customers';
import { ReceiptForm } from './Receipts';
import type { PageProps } from '../../kit/ui';
import type { Aging, CustomerRow } from '../../shared/types.gen';
import { customers } from './api';

const BUCKETS: [keyof Aging, string][] = [['opening', 'Nợ đầu kỳ'], ['current', 'Chưa đến hạn'], ['d30', 'Trễ 1–30 ngày'], ['d60', 'Trễ 31–60 ngày'], ['over', 'Trễ trên 60 ngày']];
function AgeBar({ aging, thin }: { aging: Aging; thin?: boolean }) {
  const total = BUCKETS.reduce((s, [k]) => s + aging[k], 0);
  return <div className={'age-bar' + (thin ? ' thin' : '')} role="img" aria-label={BUCKETS.filter(([k]) => aging[k]).map(([k, l]) => `${l} ${fmtMoney(aging[k])}`).join(', ')}>
    {BUCKETS.map(([k, l]) => aging[k] > 0 && <span key={k} className={'age-' + k} style={{ flexGrow: aging[k] / total }} title={`${l}: ${fmtMoney(aging[k])}`} />)}</div>;
}

export default function Debts({ config, toast }: PageProps) {
  const { data, error, reload } = useApi(customers);
  const [q, setQ] = useState(''); const [f, setF] = useState({ age: '', group: '', limit: false });
  const [viewing, setViewing] = useState<string | null>(null); const [pay, setPay] = useState<string | null>(null);
  const prepaid = (c: CustomerRow) => c.credit + c.deposits;
  const used = (c: CustomerRow) => prepaid(c) - Math.max(0, -c.receivable); // the part that already pays for something owed
  const rows = (data ?? []).filter((c) => (c.receivable !== 0 || c.overdue > 0) && (!f.age || (f.age === 'prepaid' ? prepaid(c) > 0 : c.aging[f.age as keyof Aging] > 0)) && (!f.group || c.group_id === f.group)
    && (!f.limit || (c.credit_limit > 0 && c.receivable > c.credit_limit)) && normalize(`${c.code} ${c.name} ${c.phone} ${c.phone.replace(/\s/g, '')}`).includes(normalize(q)))
    .sort((a, b) => b.overdue - a.overdue || b.receivable - a.receivable);
  const total = (fn: (c: CustomerRow) => number) => rows.reduce((s, c) => s + fn(c), 0);
  const part = (k: keyof Aging) => total((c) => c.aging[k]); const aging: Aging = { opening: part('opening'), current: part('current'), d30: part('d30'), d60: part('d60'), over: part('over') };
  return <>
    <PageHead title="Thu tiền và công nợ">
      {can('reports') && <button className="button" onClick={() => void download('/api/debts.csv', 'cong-no-khach.csv').catch((e: unknown) => toast(message(e), 'error'))}>Xuất Excel</button>}<button className="button primary" onClick={() => setPay('any')}>Thu tiền khách</button></PageHead>
    <List name="l-debt" rows={data && rows} error={error} onOpen={(c) => setViewing(c.id)}
      head={rows.length > 0 && <div className="debt-summary"><div className="debt-total"><span>Khách đang nợ</span><strong>{fmtMoney(total((c) => Math.max(0, c.receivable)))}<small> {config.currency.symbol}</small></strong>{total(used) > 0 && <small>đã trừ {fmtMoney(total(used))} khách trả trước</small>}</div>
        <div className="debt-ages"><AgeBar aging={aging} /><dl>{BUCKETS.map(([k, l]) => <div key={k} className={aging[k] ? '' : 'zero'}><dt><i className={'age-' + k} />{l}</dt><dd>{fmtMoney(aging[k])}</dd></div>)}</dl></div></div>}
      search={{ q, onQ: setQ, placeholder: 'Tìm tên, SĐT, mã', values: f, onChange: setF, fields: [
      { key: 'age', label: 'Tuổi nợ', type: 'segmented', options: [...BUCKETS, ['prepaid', 'Có tiền trả trước']] },
      { key: 'group', label: 'Nhóm khách', type: 'select', options: config.customerGroups.map((g) => [g.id, g.label]) },
      { key: 'limit', label: 'Chỉ khách vượt hạn mức nợ', type: 'check' },
    ] }}
      columns={[
        { key: 'who', title: config.labels.customer, at: 'main', cell: (c) => <Person name={c.name} sub={c.phone || c.code} tag={c.credit_limit > 0 && c.receivable > c.credit_limit && <State tone="red">Vượt hạn mức</State>} /> },
        { key: 'age', title: 'Tuổi nợ', at: 'more', width: '24%', cell: (c) => <AgeBar thin aging={c.aging} /> },
        { key: 'late', title: 'Quá hạn', num: true, at: 'sub', cell: (c) => c.overdue > 0 ? <Money value={c.overdue} quiet tone="text-danger" sub={`trễ ${c.late_days} ngày`} /> : <span className="muted">Trong hạn</span> },
        { key: 'total', title: 'Còn nợ', num: true, at: 'end', cell: (c) => c.receivable < 0 ? <><span className="text-green">{fmtMoney(-c.receivable)}</span><small>trả trước</small></> : <Money value={c.receivable} sub={prepaid(c) > 0 && `đã trừ ${fmtMoney(prepaid(c))}`} /> },
        can('money|sell') && { key: 'pay', title: '', num: true, at: 'side', cell: (c) => <button className="button compact" onClick={(e) => { e.stopPropagation(); setPay(c.id); }}>Thu tiền</button> },
      ]}
      none={{ icon: 'money', title: 'Không có khách nào đang nợ', note: 'Đơn bán ghi nợ sẽ hiện ở đây, kèm số ngày trễ hạn.' }} />
    {viewing && <CustomerDetail id={viewing} config={config} toast={toast} onChanged={reload} onClose={() => setViewing(null)} />}
    {pay && <ReceiptForm config={config} customerId={pay === 'any' ? '' : pay} onClose={() => setPay(null)} onSaved={(r) => { setPay(null); reload(); toast(`Đã lưu ${r.number}.`); }} />}
  </>;
}
