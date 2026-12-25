import { fmtDate, fmtMoney } from '../../shared/format';
import type { DealRow, Kind, NextTask, Segment } from '../../shared/types.gen';

export const KINDS: Record<Kind, [name: string, icon: string]> = { call: ['Gọi điện', 'phone'], message: ['Nhắn tin', 'chat'], meeting: ['Gặp mặt', 'pin'], email: ['Email', 'mail'], other: ['Việc khác', 'check'], note: ['Ghi chú', 'note'] };
/** The name and icon of a kind that comes as plain text. */
export const kindOf = (kind: string | undefined) => (KINDS as Record<string, [name: string, icon: string] | undefined>)[kind ?? ''];
/** The ways to follow up on somebody, for a row of buttons. */
export const WAYS = (['call', 'message', 'meeting', 'email', 'other'] as const).map((k): [Kind, string] => [k, KINDS[k][0]]);
export const SEGMENTS: Record<Segment, string> = { lead: 'Tiềm năng', buying: 'Đang mua', sleeping: 'Lâu chưa mua' };

// ---------- days and times in words ----------
const DAY = 864e5; const pad = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const plusDays = (n: number, from: Date | string = new Date()) => { const d = typeof from === 'string' ? dateOf(from) : new Date(from); d.setDate(d.getDate() + n); return dayOf(d); };
export const dateOf = (day: string) => new Date(day + 'T00:00:00');
/** 2026-12-24 -> 24/12 */
export const dayMonth = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;
const gap = (iso: string) => Math.round((dateOf(dayOf(new Date(iso))).getTime() - dateOf(dayOf(new Date())).getTime()) / DAY);
const minutesSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60000;
export const time = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const WEEK = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export const weekday = (d: Date | string) => WEEKDAYS[(typeof d === 'string' ? dateOf(d) : d).getDay()] ?? '';
export const shortDay = (iso: string) => { const d = new Date(iso); return `${WEEK[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export function dueText({ due_at: due, all_day: allDay, late }: Pick<NextTask, 'due_at' | 'all_day' | 'late'>) {
  const n = gap(due); const minutes = Math.round(minutesSince(due));
  if (late) return n < 0 && minutes >= 720 ? `Trễ ${-n} ngày` : minutes < 60 ? `Trễ ${Math.max(1, minutes)} phút` : `Trễ ${Math.round(minutes / 60)} giờ`;
  const day = n === 0 ? 'hôm nay' : n === 1 ? 'ngày mai' : shortDay(due); return allDay ? capital(day) : n === 0 || n === 1 ? `${time(due)} ${day}` : `${time(due)}, ${day}`;
}
export function since(iso: string | null | undefined) {
  if (!iso) return ''; const m = Math.max(0, Math.round(minutesSince(iso))); const n = -gap(iso);
  return m < 1 ? 'vừa xong' : m < 60 ? `${m} phút trước` : m < 60 * 12 || n < 1 ? `${Math.round(m / 60)} giờ trước` : n === 1 ? 'hôm qua' : n < 31 ? `${n} ngày trước` : fmtDate(iso);
}
/** How much a delay matters: a few minutes is nothing, up to four hours is a warning, more is late. A promised hour warns from its first minute. */
export const heat = (iso: string, promised = false) => { const m = minutesSince(iso); return m >= 240 ? 'red' : m >= (promised ? 0 : 30) ? 'amber' : ''; };
const upTo = (n: number, decimals: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: decimals });
export const span = (m: number | null) => m === null ? 'Chưa có' : m < 60 ? `${m} phút` : m < 1440 ? `${upTo(m / 60, 1)} giờ` : `${upTo(m / 1440, 1)} ngày`;
export const short = (n: number) => n >= 1e9 ? upTo(n / 1e9, 2) + ' tỷ' : n >= 1e6 ? upTo(n / 1e6, 1) + ' tr' : fmtMoney(n);
export const digits = (phone: string | null | undefined) => (phone ?? '').replace(/[^\d+]/g, '');

/** What a deal needs, in words, with its colour. One thing at a time, the most urgent first; nothing when all is well. */
export function need(d: Pick<DealRow, 'fresh' | 'late' | 'idle' | 'stuck' | 'days' | 'created_at' | 'next'>): [tone: string, text: string] | null {
  if (d.fresh) { const ago = since(d.created_at); return [heat(d.created_at), ago === 'vừa xong' ? 'Khách mới, chưa liên hệ' : `Chưa liên hệ, ${ago.replace(' trước', '')}`]; }
  if (d.late && d.next) return [heat(d.next.due_at, true), dueText(d.next)];
  if (d.idle) return ['amber', 'Chưa có hẹn tiếp']; if (d.stuck) return ['amber', `${d.days} ngày ở bước này`]; return null;
}
