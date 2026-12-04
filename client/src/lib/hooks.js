import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getStore } from './store';
import { refsOf } from './refs';
/** the shared state; the component renders again whenever it changes */
export function useAppState() {
    const s = getStore();
    return useSyncExternalStore(s.subscribe, s.getState);
}
export function useRefs() {
    const st = useAppState();
    return useMemo(() => refsOf(st), [st]);
}
/** the current time, refreshed every `ms` */
export function useNow(ms = 10000) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
    return now;
}
export function useOnline() {
    const s = getStore();
    const [on, setOn] = useState(s.online);
    useEffect(() => s.onStatus(setOn), [s]);
    return on;
}
/** Escape closes the top sheet */
export function useEscape(fn) {
    useEffect(() => {
        if (!fn)
            return;
        const h = (e) => { if (e.key === 'Escape')
            fn(); };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    }, [fn]);
}
