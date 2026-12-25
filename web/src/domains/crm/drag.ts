// Dragging a card with a mouse, a pen or a finger. A drop target is any element with data-drop="key"; the card keeps its place until it is let go.
// On a touch screen the card is lifted by holding it for a moment, so that a swipe still scrolls.
import type { PointerEvent as Press } from 'react';

const HOLD = 220; const SLIP = 8;
type Point = [x: number, y: number];
interface Lift {
  /** Returns false when the card may not stay there: it then glides back. */
  onDrop: (key: string, from: DOMRect) => boolean;
  onStart?: () => void; onEnd?: () => void;
  /** What scrolls sideways when the card comes near its edge. */
  scroller?: () => HTMLElement | null;
}

export function lift(event: Press<HTMLElement>, { onDrop, onStart, onEnd, scroller }: Lift) {
  if (event.button !== 0 || (event.target as Element).closest('button, a, input, select')) return;
  const el = event.currentTarget; const touch = event.pointerType === 'touch'; const from: Point = [event.clientX, event.clientY]; const id = event.pointerId;
  let copy: HTMLElement | null = null; let over: HTMLElement | null = null; let at = from; let frame = 0;
  const timer = touch ? window.setTimeout(start, HOLD) : 0;

  function start() {
    const box = el.getBoundingClientRect(); copy = el.cloneNode(true) as HTMLElement; copy.setAttribute('aria-hidden', 'true'); copy.classList.add('lifted'); copy.removeAttribute('data-card');
    Object.assign(copy.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' }); document.body.append(copy);
    el.classList.add('hole'); document.documentElement.classList.add('dragging'); onStart?.(); if (touch) navigator.vibrate?.(12); frame = requestAnimationFrame(edge); place();
  }
  function place() {
    if (!copy) return;
    copy.style.transform = `translate(${at[0] - from[0]}px, ${at[1] - from[1]}px) rotate(1.4deg)`;
    const next = document.elementsFromPoint(...at).map((x) => x.closest<HTMLElement>('[data-drop]')).find((x) => x !== null) ?? null;
    if (next !== over) { over?.removeAttribute('data-over'); over = next; over?.setAttribute('data-over', ''); }
  }
  // Near the edge of the board or of a column the content moves along.
  function edge() {
    const push = (x: number, a: number, b: number) => x < a + 56 ? -(a + 56 - x) / 5 : x > b - 56 ? (x - b + 56) / 5 : 0;
    const wide = scroller?.(); if (wide) { const r = wide.getBoundingClientRect(); const was = wide.scrollLeft; wide.scrollLeft += push(at[0], Math.max(0, r.left), Math.min(innerWidth, r.right)); if (wide.scrollLeft !== was) place(); }
    const tall = over?.querySelector('[data-tall]') ?? over; if (tall && tall.scrollHeight > tall.clientHeight + 2) { const r = tall.getBoundingClientRect(); tall.scrollTop += push(at[1], r.top, r.bottom); }
    frame = requestAnimationFrame(edge);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== id) return; at = [e.clientX, e.clientY]; const far = Math.hypot(at[0] - from[0], at[1] - from[1]);
    if (copy) { place(); return; }
    if (touch ? far > SLIP : far > 5) { if (touch) stop(); else start(); }
  }
  function stop() {
    clearTimeout(timer); cancelAnimationFrame(frame); over?.removeAttribute('data-over'); document.documentElement.classList.remove('dragging'); el.classList.remove('hole');
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', esc, true); window.removeEventListener('touchmove', still); window.removeEventListener('contextmenu', still);
  }
  function still(e: globalThis.Event) { if (copy) e.preventDefault(); }
  function up(e: PointerEvent) {
    if (e.pointerId !== id) return; if (!copy) { stop(); return; }
    const swallow = (x: globalThis.Event) => { x.stopPropagation(); x.preventDefault(); }; window.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', swallow, true), 50); // letting go is not a click on the card
    const key = over?.dataset.drop; const rect = copy.getBoundingClientRect(); stop(); onEnd?.();
    if (key !== undefined && onDrop(key, rect)) copy.remove(); else back(copy);
  }
  function back(last: HTMLElement) { const run = last.animate([{ transform: last.style.transform }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.16, 1, .3, 1)' }); run.onfinish = run.oncancel = () => last.remove(); }
  function cancel() { stop(); if (copy) { onEnd?.(); back(copy); } }
  function esc(e: KeyboardEvent) { if (e.key === 'Escape' && copy) { e.stopPropagation(); cancel(); } }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', esc, true); window.addEventListener('touchmove', still, { passive: false }); window.addEventListener('contextmenu', still);
}
