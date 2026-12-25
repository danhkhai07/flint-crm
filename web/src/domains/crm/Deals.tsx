// Opportunities: a board to move them along, or a list to look things up.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type RefObject } from 'react';
import { dateRange, FilterBar, type DateRange, type FilterField } from '../../kit/filters';
import { Icon } from '../../kit/icons';
import { List, Money, Person, State } from '../../kit/list';
import { calm, Thumb } from '../../kit/motion';
import { Menu, PageHead, Tabs, type PageProps, type Tab } from '../../kit/ui';
import { download, message, useApi } from '../../shared/api';
import { fmtDate, fmtDay, fmtMoney } from '../../shared/format';
import { useLocation } from '../../shared/router';
import { can } from '../../shared/session';
import type { CrmStatus, DealList, DealRow } from '../../shared/types.gen';
import { deals, dealsCsv, moveDeal } from './api';
import { lift } from './drag';
import { dueText, KINDS, need, short, since } from './labels';
import { Owner, ownerChoices, plain, Source, Who } from './parts';
import { useDesk } from './screens';

const NEEDS: [string, string][] = [['fresh', 'Chưa liên hệ'], ['late', 'Trễ hẹn'], ['idle', 'Chưa có hẹn'], ['stuck', 'Nằm lâu'], ['overdue_close', 'Quá ngày chốt']];
const STATES: Tab<CrmStatus>[] = [['open', 'Đang theo'], ['won', 'Thành công'], ['lost', 'Không thành']];
type View = 'board' | 'list';
const VIEWS: [View, string, string][] = [['board', 'Bảng', 'board'], ['list', 'Danh sách', 'list']];
const VIEW = 'flint-crm-view'; const remember = (v: View) => { try { localStorage.setItem(VIEW, v); } catch { /* private window */ } }; const recall = () => { try { return localStorage.getItem(VIEW); } catch { return null; } };

export default function Deals({ config, toast }: PageProps) {
  const asked = new URLSearchParams(useLocation().split('?')[1]); const [view, setView] = useState<View>(() => (asked.get('view') ?? recall()) === 'list' ? 'list' : 'board'); const [state, setState] = useState<CrmStatus>('open'); const [q, setQ] = useState(''); const [late, setLate] = useState(''); const desk = useDesk(); const [shown, setShown] = useState(200);
  const [f, setF] = useState({ need: asked.get('need') ?? '', owner: asked.get('owner') ?? '', source: '', time: null as DateRange | null }); useEffect(() => { const t = setTimeout(() => setLate(q.trim()), 180); return () => clearTimeout(t); }, [q]);
  const isOpen = state === 'open'; const [from, to] = dateRange(f.time); const params = { state, q: late, need: isOpen && f.need, owner: f.owner, source: f.source, from, to };
  const { data, error } = useApi(deals(params)); const l = config.labels.deal; const lower = l.toLowerCase();
  const fields: FilterField<typeof f>[] = [...(isOpen ? [{ key: 'need' as const, label: 'Cần chú ý', type: 'segmented' as const, options: NEEDS }] : []), { key: 'owner', label: 'Người phụ trách', type: 'select', options: ownerChoices(config) }, { key: 'source', label: 'Khách đến từ', type: 'select', options: plain(config.sources) }, { key: 'time', label: isOpen ? 'Ngày tạo' : 'Ngày đóng', type: 'daterange' }];
  const search = { q, onQ: setQ, placeholder: `Tìm khách, SĐT, ${lower}`, values: f, onChange: setF, fields }; const tabs = { label: 'Tình trạng', value: state, onChange: setState, tabs: STATES };
  const excel = () => void download(dealsCsv(params), 'co-hoi.csv').catch((e: unknown) => toast(message(e), 'error'));
  const next = (d: DealRow) => { const n = need(d); return n ? <State tone={n[0]}>{n[1]}</State> : d.next && <span className="quiet">{dueText(d.next)}</span>; };
  return <>
    <PageHead title={l}>{isOpen && <div className="view-pick" role="group" aria-label="Cách xem">{VIEWS.map(([k, text, icon]) => <button key={k} type="button" aria-pressed={view === k} title={text} onClick={() => { setView(k); remember(k); }}><Icon name={icon} size={18} /><span>{text}</span></button>)}<Thumb /></div>}
      {can('crm&reports') && <Menu items={[{ label: 'Tải về Excel', onClick: excel }]} />}</PageHead>
    {isOpen && view === 'board' ? <><div className="board-tools"><Tabs {...tabs} /><FilterBar {...search} />{data && <p className="board-sum"><b>{fmtMoney(data.amount)}</b> trong {data.count} {lower}<span>, khả năng thu về {short(data.weighted)}</span></p>}</div>{error && <p className="form-error">{error}</p>}<Board data={data} config={config} toast={toast} /></>
      : <List key={state} name="l-deal" tabs={{ ...tabs, home: state }} search={search} rows={data?.rows.slice(0, shown)} count={data?.count} onMore={() => setShown(shown + 300)} error={error} onOpen={(d) => desk.show('deal', { id: d.id })}
        columns={[{ key: 'who', title: config.labels.customer, at: 'main', cell: (d) => <Person name={d.customer_name} sub={d.title} /> },
          { key: 'stage', title: state === 'lost' ? 'Lý do' : 'Bước', at: 'sub', cell: (d) => <span className="quiet">{state === 'lost' ? d.lost_reason : state === 'won' ? d.number : config.pipeline.find((s) => s.id === d.stage)?.label}</span> },
          isOpen ? { key: 'next', title: 'Hẹn tiếp', at: 'side', cell: next } : { key: 'closed', title: 'Ngày đóng', at: 'side', cell: (d) => <span className="quiet">{fmtDate(d.closed_at)}</span> },
          { key: 'owner', title: 'Phụ trách', cell: (d) => <Owner name={d.owner} /> }, { key: 'source', title: 'Đến từ', cell: (d) => <Source name={d.source} /> }, isOpen && { key: 'day', title: 'Dự kiến chốt', cell: (d) => <span className={d.overdue_close ? 'text-danger' : 'quiet'}>{fmtDay(d.expected_day)}</span> },
          { key: 'amount', title: 'Giá trị', num: true, at: 'end', cell: (d) => d.amount ? <Money value={d.amount} quiet={state === 'lost'} /> : <span className="muted">Chưa có giá</span> }]}
        foot={data && [`${data.count} ${lower}`, ['Tổng giá trị', fmtMoney(data.amount)], isOpen && ['Khả năng thu về', fmtMoney(data.weighted)]]}
        none={{ icon: 'target', title: isOpen ? `Chưa có ${lower} nào` : state === 'won' ? 'Chưa chốt được cơ hội nào' : 'Chưa có cơ hội nào không thành', note: isOpen ? 'Mỗi khách đang hỏi mua là một cơ hội. Thêm vào để không quên gọi lại.' : 'Khi đóng một cơ hội, nó sẽ nằm ở đây.', action: isOpen && can('crm') && <button type="button" className="button primary" onClick={() => desk.show('deal-form')}>Thêm {lower}</button> }} />}
  </>;
}

// Cards glide to where they belong whenever the board changes. A card that was dropped starts from the hand.
type Dropped = { id: string; rect: DOMRect } | null; const GLIDE = 'cubic-bezier(.16, 1, .3, 1)';
const cards = (box: HTMLElement | null) => [...box?.querySelectorAll<HTMLElement>('[data-card]') ?? []];
function useGlide(box: RefObject<HTMLDivElement | null>, rows: DealRow[] | undefined, dropped: RefObject<Dropped>) {
  const before = useRef<Map<string | undefined, DOMRect> | null>(null); const drawn = useRef<DealRow[] | undefined>(undefined);
  if (drawn.current !== rows && box.current) before.current = new Map(cards(box.current).map((el) => [el.dataset.card, el.getBoundingClientRect()]));
  useLayoutEffect(() => {
    const old = before.current; before.current = null; drawn.current = rows; const hand = dropped.current; dropped.current = null; if (!old?.size || calm()) return;
    for (const el of cards(box.current)) {
      const held = hand !== null && hand.id === el.dataset.card; const was = held ? hand.rect : old.get(el.dataset.card); const now = el.getBoundingClientRect();
      if (!was) { el.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: GLIDE }); continue; }
      const x = was.left - now.left; const y = was.top - now.top; if (Math.abs(x) + Math.abs(y) < 1) continue;
      el.animate([{ transform: `translate(${x}px, ${y}px)${held ? ' rotate(1.4deg)' : ''}`, zIndex: 5, position: 'relative' }, { transform: 'none', zIndex: 5, position: 'relative' }], { duration: held ? 260 : 320, easing: GLIDE });
    }
  }, [rows]);
}

function Board({ data, config, toast }: PageProps & { data: DealList | null }) {
  const desk = useDesk(); const box = useRef<HTMLDivElement>(null); const dropped = useRef<Dropped>(null); const [moved, setMoved] = useState<Record<string, string>>({}); const [held, setHeld] = useState(false); useEffect(() => setMoved({}), [data]);
  // The same rows stay the same list between drawings, so that the cards only glide when something changed.
  const cache = useRef<{ data: DealList | null; moved: Record<string, string>; rows?: DealRow[] }>({ data: null, moved: {} });
  if (cache.current.data !== data || cache.current.moved !== moved) cache.current = { data, moved, rows: data?.rows.map((d) => { const stage = moved[d.id]; return stage ? { ...d, stage, days: 0, stuck: false } : d; }) };
  const { rows } = cache.current; useGlide(box, rows, dropped);
  const back = (id: string) => setMoved((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)));
  const drop = (d: DealRow) => (key: string, rect: DOMRect) => {
    if (key === d.stage && !moved[d.id]) return false; if (key === 'won' || key === 'lost') { desk.show('close', { deal: d, to: key }); return false; }
    dropped.current = { id: d.id, rect }; setMoved((m) => ({ ...m, [d.id]: key }));
    moveDeal(d.id, { stage: key, rev: d.rev }).catch((e: unknown) => { back(d.id); toast(message(e), 'error'); }); return true;
  };
  const step = (i: number) => ({ '--step': (i + 1) / config.pipeline.length }) as CSSProperties;
  if (!rows) return <div className="board" data-wait aria-label="Đang tải">{config.pipeline.map((s, i) => <section key={s.id} className="lane" style={step(i)}><header><h2>{s.label}</h2></header></section>)}</div>;
  return <><div className="board" ref={box} style={{ '--lanes': config.pipeline.length } as CSSProperties}>{config.pipeline.map((s, i) => { const own = rows.filter((d) => d.stage === s.id); return <section key={s.id} className="lane" style={step(i)} data-drop={s.id} aria-label={s.label}>
    <header><h2>{s.label}</h2><span>{own.length}</span><b>{short(own.reduce((n, d) => n + d.amount, 0))}</b></header>
    <div className="lane-cards" data-tall>{own.map((d) => <Card key={d.id} deal={d} onOpen={() => desk.show('deal', { id: d.id })} onPointerDown={can('crm') ? (e) => lift(e, { onDrop: drop(d), onStart: () => setHeld(true), onEnd: () => setHeld(false), scroller: () => box.current }) : undefined} />)}
      {!own.length && <p className="lane-empty">Kéo {config.labels.deal.toLowerCase()} vào đây</p>}</div></section>; })}</div>
    <div className={'closers' + (held ? ' up' : '')} aria-hidden={!held}><div data-drop="lost"><Icon name="close" />Không thành</div><div data-drop="won"><Icon name="check" />Chốt thành công</div></div></>;
}
function Card({ deal: d, onOpen, ...rest }: { deal: DealRow; onOpen: () => void } & HTMLAttributes<HTMLElement>) {
  const n = need(d);
  return <article className="deal-card" data-card={d.id} tabIndex={0} role="button" aria-label={`${d.customer_name}, ${d.title}`} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }} {...rest}>
    <h3>{d.customer_name}</h3><p>{d.title}</p><div className="deal-money">{d.amount ? <b>{fmtMoney(d.amount)}</b> : <span className="muted">Chưa có giá</span>}<span className="deal-tags"><Source bare name={d.source} /><Who name={d.owner} /></span></div>
    <footer className={n?.[0] ?? ''}>{n ? <><Icon name="clock" size={15} />{n[1]}</> : d.next ? <><Icon name={KINDS[d.next.kind][1]} size={15} />{dueText(d.next)}</> : since(d.stage_at)}</footer></article>;
}
