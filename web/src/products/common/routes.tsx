import Audit from '../../domains/access/Audit';
import Users from '../../domains/access/Users';
import Shipments from '../../domains/delivery/Shipments';
import { DocumentForm, DocumentList } from '../../domains/inventory/kit/Documents';
import Items, { Stock } from '../../domains/inventory/kit/Items';
import Warehouses from '../../domains/inventory/kit/Warehouses';
import { DOC_TYPES } from '../../domains/inventory/labels';
import PriceBooks from '../../domains/pricing/PriceBooks';
import Suppliers from '../../domains/purchasing/kit/Suppliers';
import Debts from '../../domains/sales/Debts';
import type { DocKind } from '../../domains/sales/labels';
import Receipts from '../../domains/sales/Receipts';
import Returns from '../../domains/sales/Returns';
import { SalesForm, SalesList } from '../../domains/sales/Sales';
import Shifts from '../../domains/shifts/Shifts';
import type { MenuLink } from '../../kit/ui';
import type { App, DocumentType } from '../../shared/types.gen';
import type { RouteProps } from './sections';

const PAPERS = Object.entries(DOC_TYPES) as [DocumentType, (typeof DOC_TYPES)[DocumentType]][];
/** The warehouse documents in the menu; a shop without warehouse pages still sees what went out. */
export const paperLinks = (config: App) => PAPERS.filter(([type]) => config.warehousePages || type === 'issue').map(([, t]): MenuLink => [t.path, t.short, 'stock']);

/** The pages of selling and of the warehouse, for every product that has them. */
export function shopRoute(path: string, props: RouteProps) {
  for (const [kind, base] of [['order', '/don-hang'], ['quote', '/bao-gia']] satisfies [DocKind, string][]) {
    if (path === base) return <SalesList key={kind} kind={kind} {...props} />;
    if (path === base + '/moi') return <SalesForm key={kind + 'new'} kind={kind} {...props} />;
    const m = new RegExp('^' + base + '/([\\w-]+)/sua$').exec(path);
    if (m) return <SalesForm key={m[1]} kind={kind} id={m[1]} {...props} />;
  }
  if (path === '/tra-hang') return <Returns {...props} />;
  if (path === '/giao-hang') return <Shipments {...props} />;
  if (path === '/bang-gia') return <PriceBooks {...props} />;
  if (path === '/thu-tien') return <Receipts {...props} />;
  if (path === '/cong-no') return <Debts {...props} />;
  if (path === '/ton-kho') return <Stock {...props} />;
  if (path === '/hang-hoa') return <Items {...props} />;
  if (path === '/nha-cung-cap') return <Suppliers {...props} />;
  if (path === '/kho') return <Warehouses {...props} />;
  if (path === '/tai-khoan') return <Users {...props} />;
  if (path === '/nhat-ky') return <Audit />;
  if (path === '/chot-ca') return <Shifts {...props} />;
  for (const [type, t] of PAPERS) {
    if (path === t.path) return <DocumentList key={type} type={type} {...props} />;
    if (path === t.path + '/moi') return <DocumentForm key={type + 'new'} type={type} {...props} />;
    const m = new RegExp('^' + t.path + '/([\\w-]+)/sua$').exec(path);
    if (m) return <DocumentForm key={m[1]} type={type} id={m[1]} {...props} />;
  }
  return null;
}
