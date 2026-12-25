// The menu as two bars above the page. Phones keep the drawer of the other layout.
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { asset } from '../../shared/site';
import { Link } from '../../shared/router';
import { Drop } from '../../kit/ui';
import { Icon } from '../../kit/icons';
import type { App } from '../../shared/types.gen';
import type { MenuSection } from './sections';

interface Bar { within: (path: string) => boolean; open: string; setOpen: (label: string) => void; Mark?: ComponentType<{ section: MenuSection }> }
function Entry({ section, on, within, open, setOpen, right, Mark }: Bar & { section: MenuSection; on: boolean; right?: boolean }) {
  const label = <><Icon name={section.icon} size={18} /><span>{section.label}</span>{Mark && <Mark section={section} />}</>;
  const [only, more] = section.links;
  if (only && !more) return <li><Link to={only[0]} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{label}</Link></li>;
  // Closed after the link has done its work: closing on the way down removes the link first, and the browser then loads the whole app again.
  const close = () => setOpen(''); const shown = open === section.label;
  return <li onMouseEnter={() => setOpen(section.label)} onMouseLeave={close}>
    <button type="button" className={on ? 'on' : ''} aria-expanded={shown} aria-haspopup="true" onClick={() => setOpen(section.label)}>{label}</button>
    {shown && <Drop className={'top-drop' + (right ? ' right' : '')}><ul onClick={close}>{section.links.map(([to, text]) => <li key={to}><Link to={to} aria-current={within(to) ? 'page' : undefined}>{text}</Link></li>)}</ul></Drop>}
  </li>;
}

export default function TopMenu({ config, sections, current, within, me, order, action, Mark }: { config: App; sections: MenuSection[]; current: MenuSection | undefined; me: ReactNode; order: string[]; action: ReactNode } & Pick<Bar, 'within' | 'Mark'>) {
  const [open, setOpen] = useState(''); const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(''); }; const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen('');
    document.addEventListener('mousedown', away); document.addEventListener('focusin', away); window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('focusin', away); window.removeEventListener('keydown', esc); };
  }, [open]);
  const entry = (x: MenuSection, right = false) => <Entry key={x.label} section={x} on={x === current} {...{ within, open, setOpen, right, Mark }} />;
  const main = order.map((icon) => sections.find((x) => x.icon === icon)).filter((x) => x !== undefined); const setup = sections.find((x) => x.icon === 'gear');
  return <header className="topmenu" ref={box}>
    <div className="top-line"><Link to="/" className="top-brand" aria-label={config.brand.name}>{config.brand.logo && <img src={asset(config.brand.logo)} alt="" />}<b>{config.brand.name.replace(/^Flint /, '')}</b></Link>
      <div className="top-tools">{setup && <ul>{entry(setup, true)}</ul>}<div className="top-me">{me}</div></div></div>
    <nav className="top-bar" aria-label="Menu chính"><ul>{main.map((x) => entry(x))}</ul>
      {action}</nav>
  </header>;
}
