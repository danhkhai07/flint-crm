// The settings of the CRM: steps of selling, words, follow-up plans, messages, and customers that come in by themselves.
import { Icon } from '../../kit/icons';
import { Field, type Toast } from '../../kit/ui';
import { message, uid, useApi } from '../../shared/api';
import { BASE } from '../../shared/site';
import type { CarePlan, CareStep, ConfigStage, Template } from '../../shared/types.gen';
import { Section, Words, type SectionBase } from '../access/Section';
import { INTAKE, intakeKey, newIntakeKey } from './api';
import { WAYS } from './labels';

interface Edits<T> { value: T[]; onChange: (value: T[]) => void }
const newId = () => uid().slice(0, 8);
const changed = <T,>(list: T[], i: number, v: Partial<T>) => list.map((x, j) => j === i ? { ...x, ...v } : x);
const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i);
const Drop = ({ onClick, label }: { onClick: () => void; label: string }) => <button type="button" className="icon-btn" aria-label={label} title={label} onClick={onClick}><Icon name="close" size={16} /></button>;

function Stages({ value, onChange }: Edits<ConfigStage>) {
  const change = (i: number, v: Partial<ConfigStage>) => onChange(changed(value, i, v)); const up = (i: number) => onChange(value.map((s, j) => (j === i ? value[i - 1] : j === i - 1 ? value[i] : s) ?? s));
  return <div className="field wide"><div className="stage-list"><div className="stage-names" aria-hidden="true"><span /><span>Tên bước</span><span>Khả năng chốt %</span><span>Nhắc sau (ngày)</span><span /></div>{value.map((s, i) => <div key={s.id}><button type="button" className="icon-btn stage-up" aria-label={`Đưa ${s.label} lên trước`} disabled={i === 0} onClick={() => up(i)}><Icon name="back" size={16} /></button>
    <input aria-label="Tên bước" value={s.label} maxLength={40} onChange={(e) => change(i, { label: e.target.value })} /><input type="number" min="0" max="100" aria-label={'Khả năng chốt, ' + s.label} value={s.chance} onChange={(e) => change(i, { chance: Number(e.target.value) })} /><input type="number" min="0" max="365" aria-label={'Nhắc sau số ngày, ' + s.label} value={s.days} onChange={(e) => change(i, { days: Number(e.target.value) })} />{value.length > 1 ? <Drop label={'Bỏ bước ' + s.label} onClick={() => onChange(without(value, i))} /> : <span />}</div>)}
    <button type="button" className="linkish" onClick={() => onChange([...value, { id: newId(), label: 'Bước mới', chance: 50, days: 7, auto: '' }])}>Thêm bước</button></div>
    <label className="field stage-auto"><span>Gửi báo giá thì tự chuyển sang</span><select value={value.find((s) => s.auto === 'quote')?.id ?? ''} onChange={(e) => onChange(value.map((s) => ({ ...s, auto: s.id === e.target.value ? 'quote' : '' })))}><option value="">Không tự chuyển</option>{value.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label></div>;
}
function Plans({ value, onChange }: Edits<CarePlan>) {
  const change = (i: number, v: Partial<CarePlan>) => onChange(changed(value, i, v)); const step = (i: number, p: CarePlan, k: number, v: Partial<CareStep>) => change(i, { steps: changed(p.steps, k, v) });
  return <div className="field wide plan-list">{value.map((p, i) => <div key={p.id} className="plan"><div className="plan-head"><input aria-label="Tên lịch" value={p.label} maxLength={60} onChange={(e) => change(i, { label: e.target.value })} /><select aria-label={'Khi nào đặt, ' + p.label} value={p.when} onChange={(e) => change(i, { when: e.target.value })}><option value="manual">Đặt bằng tay</option><option value="new">Tự đặt khi có cơ hội mới</option><option value="won">Tự đặt khi chốt</option></select><Drop label={'Bỏ lịch ' + p.label} onClick={() => onChange(without(value, i))} /></div>
    {p.steps.map((s, k) => <div key={k} className="plan-step"><label>Sau <input type="number" min="0" max="3650" aria-label="Số ngày" value={s.days} onChange={(e) => step(i, p, k, { days: Number(e.target.value) })} /> ngày</label><select aria-label="Cách liên hệ" value={s.kind} onChange={(e) => step(i, p, k, { kind: e.target.value })}>{WAYS.map(([x, label]) => <option key={x} value={x}>{label}</option>)}</select><input aria-label="Nội dung" value={s.title} maxLength={200} onChange={(e) => step(i, p, k, { title: e.target.value })} />{p.steps.length > 1 ? <Drop label="Bỏ việc này" onClick={() => change(i, { steps: without(p.steps, k) })} /> : <span />}</div>)}
    <button type="button" className="linkish" onClick={() => change(i, { steps: [...p.steps, { days: (p.steps.at(-1)?.days ?? 0) + 7, kind: 'call', title: 'Gọi hỏi thăm' }] })}>Thêm việc</button></div>)}<button type="button" className="button" onClick={() => onChange([...value, { id: newId(), label: 'Lịch mới', when: 'manual', steps: [{ days: 1, kind: 'call', title: 'Gọi hỏi thăm' }] }])}>Thêm lịch chăm sóc</button></div>;
}
function Templates({ value, onChange }: Edits<Template>) {
  return <div className="field wide plan-list">{value.map((t, i) => <div key={t.id} className="plan"><div className="plan-head two"><input aria-label="Tên tin mẫu" value={t.label} maxLength={60} onChange={(e) => onChange(changed(value, i, { label: e.target.value }))} /><Drop label={'Bỏ tin ' + t.label} onClick={() => onChange(without(value, i))} /></div><textarea rows={3} aria-label={'Nội dung ' + t.label} maxLength={2000} value={t.body} onChange={(e) => onChange(changed(value, i, { body: e.target.value }))} /></div>)}<button type="button" className="button" onClick={() => onChange([...value, { id: newId(), label: 'Tin mới', body: 'Chào {khach}, ' }])}>Thêm tin mẫu</button></div>;
}
const SAMPLE = JSON.stringify({ name: 'Nguyễn Văn A', phone: '0900000000', need: 'Cần tư vấn', source: 'Website', external_id: 'ma-rieng-cua-form' }, null, 2);
function Intake({ toast }: { toast: Toast }) {
  const { data, reload } = useApi(intakeKey); const url = `${window.location.origin}${BASE}${INTAKE}`; const key = data?.key;
  const copy = (text: string) => void (navigator.clipboard?.writeText(text) ?? Promise.reject(Error())).then(() => toast('Đã chép.'), () => toast('Trình duyệt không cho chép.', 'error'));
  async function make() {
    if (key && !window.confirm('Đổi mã? Các form đang dùng mã cũ sẽ ngừng gửi khách về.')) return;
    try { await newIntakeKey(); reload(); toast(key ? 'Đã đổi mã.' : 'Đã tạo mã.'); } catch (e) { toast(message(e), 'error'); }
  }
  return <div className="field wide"><p className="muted">Form trên website, quảng cáo hay bảng tính gửi tên và số điện thoại tới địa chỉ này thì khách tự vào "Khách mới đang chờ gọi".</p>{key && <div className="copy-lines"><div><code>{url}</code><button type="button" className="icon-btn" aria-label="Chép địa chỉ" onClick={() => copy(url)}><Icon name="copy" size={16} /></button></div><div><code>x-intake-key: {key}</code><button type="button" className="icon-btn" aria-label="Chép mã" onClick={() => copy(key)}><Icon name="copy" size={16} /></button></div></div>}
    <div className="page-actions intake-acts">{key && <button type="button" className="button" onClick={() => copy(SAMPLE)}>Chép dữ liệu mẫu</button>}<button type="button" className="button" onClick={() => void make()}>{key ? 'Đổi mã' : 'Tạo mã nhận khách'}</button></div></div>;
}

export default function CrmSettings(common: SectionBase) {
  const { config, toast } = common;
  return <>
    <Section title="Các bước bán hàng" keys={['pipeline']} {...common}>{(f, set) => <Stages value={f.pipeline} onChange={(v) => set('pipeline', v)} />}</Section>
    <Section title="Khách hàng và chăm sóc" keys={['sources', 'lostReasons', 'outcomes', 'tags', 'sleepDays']} {...common}>{(f, set) => <><Words label="Khách đến từ" value={f.sources} onChange={(v) => set('sources', v)} /><Words label="Kết quả liên hệ" value={f.outcomes} onChange={(v) => set('outcomes', v)} /><Words label="Lý do không thành" value={f.lostReasons} onChange={(v) => set('lostReasons', v)} /><Words label="Nhãn khách" value={f.tags} onChange={(v) => set('tags', v)} />
      <Field label="Coi là lâu chưa mua sau (ngày)"><input type="number" min="7" max="3650" value={f.sleepDays} onChange={(e) => set('sleepDays', Number(e.target.value))} /></Field></>}</Section>
    <Section title="Lịch chăm sóc mẫu" keys={['carePlans']} {...common}>{(f, set) => <Plans value={f.carePlans} onChange={(v) => set('carePlans', v)} />}</Section>
    <Section title="Tin nhắn mẫu" keys={['templates']} {...common}>{(f, set) => <><p className="muted wide">Viết {'{khach}'}, {'{nhanvien}'}, {'{congty}'} ở chỗ cần điền tên.</p><Templates value={f.templates} onChange={(v) => set('templates', v)} /></>}</Section>
    <Section title="Nhận khách tự động" keys={['intake']} {...common}>{(f, _, sub) => <><Field label="Giao khách mới cho"><select value={f.intake.assign} onChange={(e) => sub('intake', { assign: e.target.value })}><option value="rotate">Chia đều lần lượt</option><option value="none">Chưa giao ai</option></select></Field><Field label="Nhắc gọi sau (phút)" hint="0 là không nhắc"><input type="number" min="0" max="1440" value={f.intake.callMinutes} onChange={(e) => sub('intake', { callMinutes: Number(e.target.value) })} /></Field><Field label="Nguồn nếu form không ghi"><select value={f.intake.source} onChange={(e) => sub('intake', { source: e.target.value })}><option value="">Không rõ</option>{f.sources.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
      {config.demo.local ? <p className="muted wide">Bản demo chạy trong trình duyệt nên chưa nhận khách từ ngoài được. Bản cài trên máy chủ sẽ có địa chỉ và mã để gắn vào form.</p> : <Intake toast={toast} />}</>}</Section></>;
}
