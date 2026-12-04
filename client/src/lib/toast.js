let cur = null, timer, seq = 0;
const subs = new Set();
export function toast(msg, err = false, ms = err ? 4500 : 3200) {
    cur = { msg, err, id: ++seq };
    subs.forEach(f => f());
    clearTimeout(timer);
    timer = setTimeout(() => { cur = null; subs.forEach(f => f()); }, ms);
}
export const getToast = () => cur;
export const subscribeToast = (f) => { subs.add(f); return () => { subs.delete(f); }; };
