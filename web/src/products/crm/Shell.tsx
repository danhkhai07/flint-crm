import AppShell, { when, type Product } from '../common/AppShell';
import type { MenuSection } from '../common/sections';
import '../../kit/css/crm.css';
import { paperLinks, shopRoute } from '../common/routes';
import Settings from '../common/Settings';
import Care from '../../domains/crm/Care';
import CrmSettings from '../../domains/crm/CrmSettings';
import { dealOfPaper } from '../../domains/crm/dealOfPaper';
import Deals from '../../domains/crm/Deals';
import Desk, { LateCount } from '../../domains/crm/Desk';
import People from '../../domains/crm/People';
import Products from '../../domains/crm/Products';
import Reports from '../../domains/crm/Reports';
import { useDesk } from '../../domains/crm/screens';
import Today from '../../domains/crm/Today';
import Customers from '../../domains/sales/Customers';
import Overview from '../../domains/sales/Overview';
import { PaperLinks } from '../../domains/sales/Sales';
import { Icon } from '../../kit/icons';
import { Link } from '../../shared/router';
import { can } from '../../shared/session';
import type { App } from '../../shared/types.gen';

// The CRM alone: customers, opportunities, follow-ups, quotes and a plain list of what is offered.
// With the sales module ("modules": ["crm", "banhang"]) the pages of orders, money and goods join in.
const sections = (config: App): MenuSection[] => {
  const l = config.labels; const papers = 'sell|money|stock|reports'; const money = 'sell|money|reports'; const goods = 'sell|stock|prices|reports';
  return [
    { label: 'Tổng quan', icon: 'home', links: [['/', 'Tổng quan', 'crm']] },
    { label: l.deal, icon: 'target', links: [['/co-hoi', l.deal, 'crm']] },
    { label: 'Lịch chăm sóc', icon: 'calendar', links: [['/cham-soc', 'Lịch chăm sóc', 'crm']] },
    { label: l.customer, icon: 'users', links: [['/khach-hang', l.customer, 'crm|sell|money|reports']] },
    ...(config.salesPages ? [] : [{ label: l.quote, icon: 'quote', links: [['/bao-gia', l.quote, 'sell|reports']] }, { label: l.item, icon: 'box', links: [['/san-pham', l.item, 'sell|prices|reports']] }] satisfies MenuSection[]),
    { label: 'Báo cáo', icon: 'chart', links: [['/bao-cao', 'Báo cáo', 'crm&reports'], ...when(config.salesPages, '/doanh-thu', 'Doanh thu', 'reports')] },
    ...(config.salesPages ? [
      { label: 'Bán hàng', icon: 'order', links: [['/bao-gia', l.quote, 'sell|reports'], ['/don-hang', l.order, papers], ['/giao-hang', l.shipment, papers], ['/tra-hang', l.return, papers], ['/cong-no', 'Công nợ', money], ['/thu-tien', 'Thu chi', money], ...when(config.pos && config.shifts !== 'off', '/chot-ca', 'Chốt ca', 'reports')] },
      { label: l.item, icon: 'box', links: [['/hang-hoa', l.item, goods], ['/ton-kho', 'Tồn kho', goods], ['/bang-gia', l.priceBook, 'prices']] }] satisfies MenuSection[] : []),
    ...(config.warehousePages ? [{ label: l.warehouse, icon: 'doc', links: [...paperLinks(config), ['/nha-cung-cap', l.supplier, 'stock']] }] satisfies MenuSection[] : []),
    { label: 'Cấu hình', icon: 'gear', links: [['/cau-hinh', 'Cấu hình', 'settings'], ['/tai-khoan', 'Tài khoản', 'users'], ['/nhat-ky', 'Nhật ký', 'settings'], ...when(config.warehousePages, '/kho', 'Danh sách ' + l.warehouse.toLowerCase(), 'stock')] },
  ];
};

const crm: Product = {
  sections, till: (config) => config.pos, order: ['home', 'target', 'calendar', 'users', 'quote', 'box', 'chart', 'order', 'doc'],
  visitors: (config) => ['owner', 'manager', 'sales', ...(config.pos ? ['cashier'] : []), ...(config.warehousePages ? ['stock'] : [])],
  route(path, props) {
    if (path === '/') return <Today {...props} />;
    if (path === '/co-hoi') return <Deals {...props} />;
    if (path === '/cham-soc') return <Care {...props} />;
    if (path === '/khach-hang') return can('crm') ? <People {...props} /> : <Customers {...props} />;
    if (path === '/san-pham') return <Products {...props} />;
    if (path === '/bao-cao') return <Reports {...props} />;
    if (path === '/doanh-thu') return <Overview {...props} />;
    if (path === '/cau-hinh') return <Settings {...props} more={(common) => <CrmSettings {...common} />} />;
    return shopRoute(path, props);
  },
  // A customer is asking for something, or, when the shop also sells here, the till.
  Primary({ config, className }) {
    const desk = useDesk(); if (config.pos && can('sell')) return <Link to="/pos" className={className}><Icon name="pos" size={18} />Bán tại quầy</Link>;
    return can('crm') && <button type="button" className={className} onClick={() => desk.show('deal-form')}><Icon name="plus" size={18} />Thêm {config.labels.deal.toLowerCase()}</button>;
  },
  Mark: ({ section }) => section.icon === 'calendar' && <LateCount />,
  Around: (props) => <PaperLinks.Provider value={dealOfPaper}><Desk {...props} /></PaperLinks.Provider>,
};
export default function Shell({ first }: { first: App }) { return <AppShell first={first} product={crm} />; }
