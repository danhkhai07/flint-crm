// Panels and dialogs open over any page, one above the other. This says which there are and what each of them needs; Desk.tsx draws them.
import { createContext, useContext } from 'react';
import type { Toast } from '../../kit/ui';
import type { App, CrmCustomerDetail, DealRow, Kind, TaskRow } from '../../shared/types.gen';

/** A customer as far as calling, writing and saving something about them goes. */
export interface CustomerRef { id: string; name: string; phone?: string; source?: string; owner_id?: string }
export interface DealRef { id: string; stage?: string; status?: string; customer_id?: string; customer_name?: string }
export interface Screens {
  deal: { id: string };
  customer: { id: string };
  /** What the customer owes, from the sales module. */
  ledger: { id: string };
  'deal-form': { deal?: DealRow; customer?: CustomerRef; stage?: string };
  'customer-form': { customer?: CrmCustomerDetail };
  task: { task?: TaskRow; customer?: CustomerRef; deal?: DealRow; day?: string };
  done: { task: TaskRow };
  note: { customer: CustomerRef; deal?: DealRef; kind?: Kind };
  message: { customer: CustomerRef; deal?: DealRef; task?: TaskRow };
  close: { deal: DealRow; to: 'won' | 'lost' };
  merge: { customer: CustomerRef };
  plan: { customer: CustomerRef };
}
export type ScreenName = keyof Screens;
/** What every screen gets besides its own things. */
export interface ScreenProps { config: App; onClose: () => void }
export interface DeskState {
  show: <K extends ScreenName>(type: K, ...props: object extends Screens[K] ? [props?: Screens[K]] : [props: Screens[K]]) => void;
  toast: Toast; config: App;
}
export const DeskContext = createContext<DeskState | null>(null);
export function useDesk() {
  const desk = useContext(DeskContext); if (!desk) throw Error('Desk is missing around this page.');
  return desk;
}
