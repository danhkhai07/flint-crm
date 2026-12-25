// Small pieces every CRM screen uses: who, from where, a choice as buttons, the next follow-up, buttons to reach a customer.
import { useState, type MouseEvent } from 'react';
import { Icon } from '../../kit/icons';
import { can } from '../../shared/session';
import type { App, Carer, Kind, TaskInput, TaskRow } from '../../shared/types.gen';
import { useDesk, type CustomerRef, type DealRef } from './screens';
import { digits, plusDays } from './labels';

const initials = (name: string) => { const w = name.trim().split(/\s+/).filter(Boolean); const last = w.at(-1) ?? ''; const before = w.at(-2); return (before ? before.charAt(0) + last.charAt(0) : last.slice(0, 2)).toUpperCase() || '?'; };
// Each member of the team keeps one colour, by their place in the list of people. No red or amber: those mean someone has to act.
const TINTS: [background: string, color: string][] = [['#dcebff', '#1b4f9c'], ['#e9e1fb', '#5b3aa6'], ['#d5f0ea', '#0c6055'], ['#fbdff0', '#992668'], ['#e3efcf', '#46651a'], ['#d6eef8', '#125d7d'], ['#e6e2dc', '#5d5040'], ['#dfe3fa', '#3a439c']];
let seats = new Map<string, { background: string; color: string }>();
export const seat = (people: Carer[]) => { seats = new Map(people.map((p, i) => { const [background, color] = TINTS[i % TINTS.length]!; return [p.name, { background, color }]; })); };
export const Who = ({ name }: { name: string }) => <i style={seats.get(name)} className={'who-dot' + (name ? '' : ' none')} title={name || 'Chưa giao cho ai'}>{name ? initials(name) : '?'}</i>;
export const Owner = ({ name }: { name: string }) => <span className="owner"><Who name={name} /><span className={name ? 'quiet' : 'muted'}>{name || 'Chưa giao ai'}</span></span>;

// Where a customer came from. The places everybody knows have a mark: a letter on its colour, or an icon. Any other source is shown by its name.
const MARKS: Record<string, [sign: string, tint?: string]> = { facebook: ['f', '#1877f2'], zalo: ['Z', '#0068ff'], google: ['G', '#ea4335'], website: ['globe'], 'giới thiệu': ['users'], 'khách cũ': ['repeat'], 'đến cửa hàng': ['pin'] };
export function Source({ name, bare }: { name: string; bare?: boolean }) {
  const mark = MARKS[name.trim().toLowerCase()]; if (!name || (bare && !mark)) return null; const [sign, tint] = mark ?? [];
  return <span className="source" title={'Đến từ ' + name}>{mark && <i className={tint ? 'brand' : ''} style={tint ? { background: tint } : undefined} aria-hidden="true">{tint ? sign : <Icon name={sign} size={15} />}</i>}<span className={bare ? 'sr-only' : 'quiet'}>{name}</span></span>;
}

// ---------- choices as buttons ----------
export function Chips<K extends string>({ label, options, value, onChange, none }: { label: string; options: [value: K, label: string][]; value: K | ''; onChange: (value: K) => void; none?: false } | { label: string; options: [value: K, label: string][]; value: K | ''; onChange: (value: K | '') => void; none: true }) {
  return <div className="pills" role="group" aria-label={label}>{options.map(([k, text]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => none && value === k ? onChange('') : onChange(k)}>{text}</button>)}</div>;
}
/** The same words as value and label. */
export const plain = (words: string[]) => words.map((w): [string, string] => [w, w]);

/** When to come back to a customer: { in_minutes } or { day, time }. */
export type WhenValue = Pick<TaskInput, 'in_minutes' | 'day' | 'time'>;
const morning = (days: number): WhenValue => ({ day: plusDays(days), time: '09:00' });
const GAPS: [key: string, label: string, value: () => WhenValue][] = [['30', '30 phút nữa', () => ({ in_minutes: 30 })], ['60', '1 giờ nữa', () => ({ in_minutes: 60 })], ['180', '3 giờ nữa', () => ({ in_minutes: 180 })], ['d1', 'Sáng mai', () => morning(1)], ['d3', '3 ngày nữa', () => morning(3)], ['d7', 'Tuần sau', () => morning(7)]];
const GAP_CHIPS: [string, string][] = [...GAPS.map(([k, l]): [string, string] => [k, l]), ['own', 'Chọn ngày giờ']];
// A few usual gaps, or a day and an hour.
export function When({ value, onChange, none }: { value: WhenValue | null; onChange: (value: WhenValue | null) => void; none?: boolean }) {
  const [pick, setPick] = useState(!value ? '' : value.in_minutes ? String(value.in_minutes) : 'own');
  const take = (k: string) => {
    if (pick === k && none) { setPick(''); onChange(null); return; }
    setPick(k); onChange(GAPS.find((g) => g[0] === k)?.[2]() ?? { day: value?.day ?? plusDays(1), time: value?.time ?? '09:00' });
  };
  return <div className="when"><Chips label="Hẹn lúc" value={pick} onChange={take} options={GAP_CHIPS} />
    {pick === 'own' && <div className="when-own"><input type="date" aria-label="Ngày hẹn" required value={value?.day ?? ''} onChange={(e) => onChange({ ...value, day: e.target.value })} /><input type="time" aria-label="Giờ hẹn, bỏ trống là cả ngày" value={value?.time ?? ''} onChange={(e) => onChange({ ...value, time: e.target.value })} /></div>}</div>;
}

// ---------- reaching a customer ----------
// Calling opens the place to write down what came of it, so that nobody has to look for it after the call.
export function Reach({ customer, deal, task, compact }: { customer: CustomerRef; deal?: DealRef; task?: TaskRow; compact?: boolean }) {
  const desk = useDesk(); const stop = (e: MouseEvent) => e.stopPropagation(); if (!customer.phone) return compact ? null : <span className="muted">Chưa có số điện thoại</span>;
  const cls = 'button' + (compact ? ' compact icon-only' : ''); const called = () => { if (can('crm')) setTimeout(() => task ? desk.show('done', { task }) : desk.show('note', { customer, deal, kind: 'call' }), 400); };
  return <span className="reach" onClick={stop}><a className={cls} href={'tel:' + digits(customer.phone)} title={'Gọi ' + customer.phone} aria-label={`Gọi ${customer.name}`} onClick={called}><Icon name="phone" size={17} />{!compact && 'Gọi'}</a>
    <button type="button" className={cls} title="Nhắn Zalo" aria-label={`Nhắn ${customer.name}`} onClick={() => desk.show('message', { customer, deal, task })}><Icon name="chat" size={17} />{!compact && 'Nhắn Zalo'}</button></span>;
}
export const ownerChoices = (config: App): [string, string][] => [['none', 'Chưa giao ai'], ...config.people.map((p): [string, string] => [p.id, p.name])];
export function OwnerSelect({ config, value, onChange, all }: { config: App; value: string; onChange: (value: string) => void; all?: string }) {
  return <select aria-label="Người phụ trách" value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all ?? 'Chưa giao ai'}</option>{config.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
}
/** The signed-in person when they look after customers themselves. */
export const myself = (config: App) => config.people.some((p) => p.id === config.user?.id) ? config.user?.id ?? '' : '';
/** The contact kinds of a note: a plain note instead of "something else". */
export const noteKind = (kind: Kind): Kind => kind === 'other' ? 'note' : kind;
