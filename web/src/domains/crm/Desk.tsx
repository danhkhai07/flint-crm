// Holds whatever is open over the page, so that a customer or a deal opens the same way from everywhere. Also rings when a follow-up is due.
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../kit/icons';
import { Drop, type PageProps } from '../../kit/ui';
import { message, read, refresh, useApi } from '../../shared/api';
import { navigateSoft, replaceUrl } from '../../shared/router';
import { can } from '../../shared/session';
import type { TaskRow } from '../../shared/types.gen';
import { CustomerDetail } from '../sales/Customers';
import { badge, saveTask, tasks } from './api';
import { DeskContext, useDesk, type DeskState, type ScreenName, type ScreenProps, type Screens } from './screens';
import { CloseForm, CustomerForm, DealForm, DoneForm, MergeForm, MessageForm, NoteForm, PlanForm, TaskForm } from './forms';
import { digits } from './labels';
import { seat } from './parts';
import { CustomerSheet, DealSheet } from './sheets';

const Ledger = (props: { id: string } & ScreenProps) => <CustomerDetail toast={useDesk().toast} {...props} />;
const SCREENS: { [K in ScreenName]: ComponentType<Screens[K] & ScreenProps> } = { deal: DealSheet, customer: CustomerSheet, ledger: Ledger, 'deal-form': DealForm, 'customer-form': CustomerForm, task: TaskForm, done: DoneForm, note: NoteForm, message: MessageForm, close: CloseForm, merge: MergeForm, plan: PlanForm };
interface Opened { type: ScreenName; props: { id?: string; [other: string]: unknown }; key: number }
/** Pages whose address can name something to open: /co-hoi?open=... */
const OPENS: Record<string, ScreenName> = { '/co-hoi': 'deal', '/khach-hang': 'customer' };

export default function Desk({ config, toast, path, loc, children }: PageProps & { path: string; loc: string; children: ReactNode }) {
  const [stack, setStack] = useState<Opened[]>([]); const last = useRef(0); const asked = new URLSearchParams(loc.split('?')[1]).get('open'); const named = asked && can('crm') ? OPENS[path] : undefined;
  useMemo(() => seat(config.people), [config]);
  useEffect(() => { setStack(named && asked ? [{ type: named, props: { id: asked }, key: ++last.current }] : []); }, [path, named && asked]);
  const show: DeskState['show'] = (type, ...[props]) => setStack((s) => { // going back to something that is already open closes what lies above it
    const next: Opened['props'] = { ...props }; const at = type === 'deal' || type === 'customer' ? s.findIndex((x) => x.type === type && x.props.id === next.id) : -1;
    return at >= 0 ? s.slice(0, at + 1) : [...s, { type, props: next, key: ++last.current }];
  });
  const close = (key: number) => { setStack((s) => s.filter((x) => x.key !== key)); if (named && stack[0]?.key === key) { replaceUrl(path); navigateSoft(); } };
  const desk = useMemo((): DeskState => ({ show, toast, config }), [config]);
  return <DeskContext.Provider value={desk}>{children}
    {stack.map(({ type, props, key }) => { const Screen = SCREENS[type] as ComponentType<object & ScreenProps>; return <Screen key={key} {...props} config={config} onClose={() => close(key)} />; })}{can('crm') && <Ringing />}</DeskContext.Provider>;
}

/** How many follow-ups are late. Asked again every minute, and at once after every change and when the tab comes back into view. */
export function LateCount() { const { data } = useApi(can('crm') ? badge : null); const n = data?.late ?? 0; return n > 0 && <i className="late-count" title={`${n} việc trễ hẹn`}>{n}</i>; }
function Ringing() {
  const desk = useDesk(); const { data } = useApi(badge); const [quiet, setQuiet] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { const again = () => { if (document.visibilityState === 'visible') refresh(); }; const t = setInterval(again, 60000); document.addEventListener('visibilitychange', again); return () => { clearInterval(t); document.removeEventListener('visibilitychange', again); }; }, []);
  const t = data?.ring.find((x) => !quiet.has(x.id)); if (!t) return null; const hush = () => setQuiet((s) => new Set(s).add(t.id));
  const full = async (then: (task: TaskRow) => void) => { try { const { rows } = await read(tasks({ state: 'open' })); const task = rows.find((x) => x.id === t.id); if (task) then(task); } catch (e) { desk.toast(message(e), 'error'); } };
  const finish = () => { hush(); void full((task) => desk.show('done', { task })); };
  async function later(id: string) { hush(); try { await saveTask(id, { in_minutes: 10 }); desk.toast('Sẽ nhắc lại sau 10 phút.'); setQuiet((s) => new Set([...s].filter((x) => x !== id))); } catch (e) { desk.toast(message(e), 'error'); } }
  return createPortal(<Drop key={t.id} className="ring" role="alertdialog" aria-label="Đến giờ hẹn"><header><i><Icon name="clock" size={18} /></i><div><small>Đến giờ hẹn</small><b>{t.customer_name}</b><span>{t.title}</span></div><button type="button" className="icon-btn" aria-label="Đóng nhắc" onClick={hush}><Icon name="close" size={16} /></button></header>
    <div><button type="button" className="button compact" onClick={() => void later(t.id)}>Nhắc sau 10 phút</button>
      {t.customer_phone ? <a className="button compact primary" href={'tel:' + digits(t.customer_phone)} onClick={finish}><Icon name="phone" size={16} />Gọi {t.customer_phone}</a> : <button type="button" className="button compact primary" onClick={finish}>Xong việc</button>}</div></Drop>, document.body);
}
