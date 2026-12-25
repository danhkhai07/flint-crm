// What every product built from the sales pages has in common: signing in, the menu on the left or on top, the page, and what stands over it.
// A product says which sections it has, which pages they open and what its main button does.
import { Fragment, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '../../kit/css/styles.css';
import '../../kit/css/sales.css';
import '../../kit/css/pos.css';
import '../../kit/css/list.css';
import '../../kit/css/forms.css';
import '../../kit/css/top.css';
import '../../kit/css/motion.css';
import { appConfig, logout } from '../../domains/access/api';
import { Gatekeeper, Login, PasswordForm, Setup } from '../../domains/access/Access';
import Pos from '../../domains/sales/till/Till';
import { Icon } from '../../kit/icons';
import { setLayout, topMenu } from '../../kit/layout';
import { Page } from '../../kit/motion';
import { Menu, Section, useToast, type MenuLink, type PageProps } from '../../kit/ui';
import { hooks, message, read } from '../../shared/api';
import { setFormats } from '../../shared/format';
import { Link, Redirect, useLocation } from '../../shared/router';
import { can, demoRole, setDemoRole, setMe } from '../../shared/session';
import { asset } from '../../shared/site';
import type { App } from '../../shared/types.gen';
import TopMenu from './TopMenu';
import type { MenuSection, RouteProps } from './sections';

export interface Product {
  sections: (config: App) => MenuSection[];
  /** The page of an address, or nothing when the product has no such page. */
  route: (path: string, props: RouteProps) => ReactNode;
  /** Whether this shop sells at a till. */
  till: (config: App) => boolean;
  /** The icons of the sections in the order the bar on top shows them. */
  order: string[];
  /** The roles a visitor of the demo can try. */
  visitors: (config: App) => string[];
  /** The one button that is always in reach. */
  Primary: ComponentType<{ config: App; className: string; on: 'bar' | 'phone' | 'side' }>;
  /** A count beside a section. */
  Mark?: ComponentType<{ section: MenuSection }>;
  /** What stands around every page, such as panels that open from anywhere. */
  Around?: ComponentType<PageProps & { path: string; loc: string; children: ReactNode }>;
}
/** A link that a shop has only when a setting is on. */
export const when = (on: boolean, ...link: MenuLink): MenuLink[] => on ? [link] : [];
const openTo = (all: MenuSection[]) => all.map((x) => ({ ...x, links: x.links.filter(([, , need]) => can(need)) })).filter((x) => x.links.length);
const Bare = ({ children }: { children: ReactNode }) => children;

// What the rest of the app reads while drawing: formats, the menu's place and what this person may do.
function apply(config: App) {
  setFormats(config); setLayout(config); setMe(config.user);
  document.documentElement.style.setProperty('--accent', config.brand.accent);
  document.title = config.brand.name;
}

function Person({ config, onSignOut, onPassword, visitors }: { config: App; visitors: string[]; onSignOut: () => void; onPassword: () => void }) {
  const { auth, roles, user } = config;
  if (auth.mode === 'demo') return <label><span>Bản demo, xem với vai trò</span><select value={demoRole()} onChange={(e) => setDemoRole(e.target.value)}>{roles.filter((r) => visitors.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>;
  if (auth.mode !== 'own') return <b>{user?.name}</b>;
  return <><div><b>{user?.name}</b><small>{roles.find((r) => r.id === user?.role)?.label}</small></div><Menu label="⋯" items={[{ label: 'Đổi mật khẩu', onClick: onPassword }, { label: 'Đăng xuất', onClick: onSignOut }]} /></>;
}

export default function AppShell({ first: opened, product }: { first: App; product: Product }) {
  const { Around = Bare, Primary, Mark } = product;
  const [config, setConfig] = useState(() => { apply(opened); return opened; });
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false); const [password, setPassword] = useState(false);
  const loc = useLocation();
  const path = (loc.split('?')[0] ?? '').replace(/\/$/, '') || '/';
  const [toastEl, toast] = useToast();
  const load = () => read(appConfig).then((c) => { apply(c); setConfig(c); }).catch((e: unknown) => setError(message(e)));
  useEffect(() => { hooks.signedOut = () => void load(); }, []);
  useEffect(() => setMenu(false), [loc]);
  if (error) return <p className="empty">{error}</p>;
  if (!config.auth.signedIn) return config.auth.mode === 'host' ? <p className="empty">Đăng nhập ở trang chính rồi mở lại trang này.</p> : config.auth.setup ? <Setup config={config} onDone={() => void load()} /> : <Login config={config} onDone={() => void load()} />;
  if (path === '/pos' && product.till(config) && can('sell')) return <><Pos config={config} toast={toast} />{toastEl}<Gatekeeper config={config} /></>;
  const within = (to: string) => to === '/' ? path === '/' : path === to || path.startsWith(to + '/');
  const menuItems = openTo(product.sections(config)); const section = menuItems.find((x) => x.links.some(([to]) => within(to)));
  const first = menuItems[0]?.links[0]?.[0]; if (!section && first && (path === '/' || path === '/pos')) return <Redirect to={first} />;
  const me = <Person config={config} visitors={product.visitors(config)} onPassword={() => setPassword(true)} onSignOut={() => void logout().then(load)} />;
  return <Around config={config} toast={toast} path={path} loc={loc}><div className="app">
    {topMenu() && <TopMenu config={config} sections={menuItems} current={section} within={within} me={me} order={product.order} Mark={Mark} action={<Primary config={config} className="top-sell" on="bar" />} />}
    <header className="topbar"><button className="icon-btn" aria-label="Mở menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="menu" /></button><b>{config.brand.name}</b>
      <Primary config={config} className="button primary compact" on="phone" /></header>
    <nav className={'sidebar' + (menu ? ' open' : '')} aria-label="Điều hướng">
      <Link to="/" className="brand" aria-label={config.brand.name}>{config.brand.logo && <img src={asset(config.brand.logo)} alt="" />}<span>{config.brand.name.replace(/^Flint /, '')}</span></Link>
      <Primary config={config} className="pos-link" on="side" />
      {menuItems.map((x) => <Fragment key={x.label}><Link to={x.links[0]?.[0] ?? '/'} className={x === section ? 'active' : ''}><Icon name={x.icon} />{x.label}{Mark && <Mark section={x} />}</Link>
        {x === section && x.links.length > 1 && <div className="subnav">{x.links.map(([to, label]) => <Link key={to} to={to} className={within(to) ? 'here' : ''} aria-current={within(to) ? 'page' : undefined}>{label}</Link>)}</div>}</Fragment>)}
      <div className="me">{me}</div>
    </nav>
    {menu && <div className="scrim" onClick={() => setMenu(false)} />}
    <main className="content"><Page key={path} path={path}>
      <Section.Provider value={section && { ...section, path }}>{section || !first ? product.route(path, { config, toast, reloadConfig: load }) ?? <p className="empty">Không tìm thấy trang. <Link to="/">Về tổng quan</Link></p> : <p className="empty">Bạn không có quyền xem trang này.</p>}</Section.Provider></Page></main>
    {toastEl}{password && <PasswordForm toast={toast} onClose={() => setPassword(false)} />}<Gatekeeper config={config} />
  </div></Around>;
}
