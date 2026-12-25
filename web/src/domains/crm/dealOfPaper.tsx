// What the quote and order pages show of the CRM: which opportunity a paper belongs to.
import { Field } from '../../kit/ui';
import { useApi } from '../../shared/api';
import { Link } from '../../shared/router';
import { can } from '../../shared/session';
import type { App, DocView } from '../../shared/types.gen';
import type { PaperLink } from '../sales/Sales';
import { openDeals } from './api';

type Paper = DocView & { deal_id?: string; deal_title?: string }; // the CRM adds these to the paper of the sales module
function Pick({ doc, customerId, value, onChange, config }: { doc: Paper | null; customerId: string; value: Record<string, string>; onChange: (value: Record<string, string>) => void; config: App }) {
  const { data } = useApi(can('crm') && customerId ? openDeals(customerId) : null); const list = customerId ? data ?? [] : []; const chosen = value.deal_id ?? ''; const label = config.labels.deal;
  const closed = chosen && doc?.deal_title && !list.some((d) => d.id === chosen) ? [{ id: chosen, title: doc.deal_title }] : [];
  return list.length + closed.length > 0 && <Field label={label}><select value={chosen} onChange={(e) => onChange({ deal_id: e.target.value })}><option value="">Không gắn {label.toLowerCase()}</option>{[...closed, ...list].map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select></Field>;
}
export const dealOfPaper: PaperLink = {
  start: (address) => ({ deal_id: address?.get('deal') ?? '' }), of: (doc: Paper) => ({ deal_id: doc.deal_id ?? '' }),
  Shown: ({ doc, config }: { doc: Paper; config: App }) => can('crm') && doc.deal_id && <p className="deal-of">{config.labels.deal}: <Link to={'/co-hoi?open=' + doc.deal_id}>{doc.deal_title}</Link></p>,
  Field: Pick, seller: (config) => config.user && config.salespeople.includes(config.user.name) ? config.user.name : '',
};
