// One toast at a time, for every screen.
type Toast = { msg: string; err: boolean; id: number } | null;
let cur: Toast = null, timer: ReturnType<typeof setTimeout> | undefined, seq = 0;
const subs = new Set<() => void>();
export function toast(msg: string, err = false, ms = err ? 4500 : 3200): void {
  cur = { msg, err, id: ++seq };
  subs.forEach(f => f());
  clearTimeout(timer);
  timer = setTimeout(() => { cur = null; subs.forEach(f => f()); }, ms);
}
export const getToast = (): Toast => cur;
export const subscribeToast = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };
