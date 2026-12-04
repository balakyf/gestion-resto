// Shared state backed by the server.
//
// Every action is a function that changes a draft of the state (`update(fn)`). The store turns it into a
// changeset: the records the action touched, each with the revision it was based on. The server checks and
// stores it, then pushes it to every screen over the WebSocket. Unsent actions survive a dropped connection
// and a page reload, and each is played again on the server's latest state right before it leaves, so an
// edit made meanwhile on another screen is kept.
import { emptyState } from './types';
import { api } from './api';
const OUTBOX = 'av-outbox-v1';
const CONFLICT = 'Cette table a été modifiée sur un autre écran : vérifiez et recommencez';
const clone = (x) => (x === undefined ? x : structuredClone(x));
function deepFreeze(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
        Object.freeze(o);
        for (const v of Object.values(o))
            deepFreeze(v);
    }
    return o;
}
/** The menu can weigh megabytes (photos): it is shared, frozen, between copies and replaced as a whole when edited. */
export function cloneState(s) {
    const { carte, ...rest } = s;
    const c = structuredClone(rest);
    c.carte = carte;
    return c;
}
// ---------- records <-> state ----------
export function entities(d) {
    const out = {};
    for (const k of Object.keys(d.orders || {}))
        out['order:' + k] = d.orders[k];
    for (const x of d.inbox || [])
        if (x && x.id != null)
            out['alert:' + x.id] = x;
    for (const k of Object.keys(d.menu || {}))
        out['soldout:' + k] = d.menu[k];
    if (d.carte)
        out.carte = d.carte;
    if (d.floor)
        out.floor = d.floor;
    if (d.settings)
        out.settings = d.settings;
    if (d.shift)
        out.shift = d.shift;
    for (const x of d.staff || [])
        if (x && x.id)
            out['staff:' + x.id] = x;
    for (const x of d.paid || [])
        if (x && x.id)
            out['paid:' + x.id] = x;
    return out;
}
export function setKey(d, key, v) {
    const i = key.indexOf(':'), kind = i < 0 ? key : key.slice(0, i), id = i < 0 ? '' : key.slice(i + 1);
    const arr = (field, match) => {
        const a = (d[field] || (d[field] = [])), j = a.findIndex(match);
        if (v === undefined) {
            if (j >= 0)
                a.splice(j, 1);
        }
        else if (j >= 0)
            a[j] = v;
        else
            a.push(v);
    };
    if (kind === 'order') {
        if (v === undefined)
            delete d.orders[id];
        else
            d.orders[id] = v;
    }
    else if (kind === 'soldout') {
        if (v === undefined)
            delete d.menu[id];
        else
            d.menu[id] = v;
    }
    else if (kind === 'alert')
        arr('inbox', x => String(x.id) === id);
    else if (kind === 'staff') {
        if (v) {
            delete v.pw;
            delete v.pin;
        }
        arr('staff', x => x.id === id);
    } // codes are never kept on screen
    else if (kind === 'paid')
        arr('paid', x => x.id === id);
    else if (kind === 'carte') {
        d.carte = deepFreeze(v || { cats: [], items: [] });
        d.carteRev = (d.carteRev || 0) + 1;
    }
    else if (kind === 'floor')
        d.floor = v || { zones: [], tables: [] };
    else if (kind === 'settings')
        d.settings = v || {};
    else if (kind === 'shift')
        d.shift = v || null;
}
export function diff(a, b) {
    const ea = entities(a), eb = entities(b), set = {}, del = [];
    for (const k of Object.keys(eb))
        if (ea[k] !== eb[k] && JSON.stringify(ea[k]) !== JSON.stringify(eb[k]))
            set[k] = eb[k];
    for (const k of Object.keys(ea))
        if (!(k in eb))
            del.push(k);
    return { set, del };
}
const touched = (ch) => Object.keys(ch.set).concat(ch.del);
const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
export class Store {
    me;
    anon;
    server;
    revs;
    S;
    queue = [];
    others = [];
    subs = new Set();
    statusSubs = new Set();
    _online;
    sending = false;
    retryT;
    refetching = 0;
    held = [];
    ws = null;
    wsDelay = 1000;
    lastMsg = Date.now();
    offT;
    watchdog;
    stopped = false;
    toast = () => { };
    constructor(snap) {
        this.anon = !snap;
        this.me = snap ? snap.me : null;
        this.server = this.fromSnapshot(snap);
        this.revs = { ...(snap ? snap.revs : {}) };
        this._online = !this.anon;
        this.S = cloneState(this.server);
        this.restore();
        this.rebuild();
    }
    fromSnapshot(snap) {
        const s = Object.assign(emptyState(), snap ? snap.data : {});
        deepFreeze(s.carte);
        return s;
    }
    start() {
        if (this.anon)
            return;
        this.connect();
        this.pump();
        // the server pings every 20 s: a connection silent for 45 s is dead even if the browser has not noticed
        this.watchdog = setInterval(() => {
            const ws = this.ws;
            if (!ws || ws.readyState !== 1 || Date.now() - this.lastMsg < 45000)
                return;
            ws.onmessage = ws.onclose = null;
            try {
                ws.close();
            }
            catch { /* already gone */ }
            this.lost();
        }, 5000);
    }
    stop() {
        this.stopped = true;
        clearInterval(this.watchdog);
        clearTimeout(this.retryT);
        clearTimeout(this.offT);
        if (this.ws) {
            this.ws.onclose = null;
            this.ws.close();
        }
    }
    // ---------- reading ----------
    get state() { return this.S; }
    get online() { return this._online; }
    pending() { return this.queue.length; }
    subscribe = (f) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
    onStatus(f) { this.statusSubs.add(f); return () => { this.statusSubs.delete(f); }; }
    getState = () => this.S;
    notify() { for (const f of [...this.subs]) {
        try {
            f();
        }
        catch (e) {
            console.error(e);
        }
    } }
    /** screens see the server's state with every unsent action played again on top of it */
    rebuild() {
        let S = cloneState(this.server);
        for (const q of this.queue) {
            let done = false;
            if (q.fn && !q.frozen) {
                const d = cloneState(S);
                try {
                    q.fn(d);
                    S = d;
                    done = true;
                }
                catch (e) {
                    console.error(e);
                }
            }
            if (!done) {
                for (const k of Object.keys(q.ch.set))
                    setKey(S, k, clone(q.ch.set[k]));
                for (const k of q.ch.del)
                    setKey(S, k, undefined);
            }
            if (q.events.length)
                S.log = (S.log || []).concat(q.events);
        }
        this.S = S;
    }
    setOnline(v) {
        if (this._online === v)
            return;
        this._online = v;
        for (const f of this.statusSubs) {
            try {
                f(v);
            }
            catch (e) {
                console.error(e);
            }
        }
    }
    // ---------- outbox ----------
    persist() {
        try {
            const mine = this.queue.map(q => ({ id: q.id, ch: q.ch, base: q.base, events: q.events, user: q.user }));
            localStorage.setItem(OUTBOX, JSON.stringify(this.others.concat(mine)));
        }
        catch { /* storage full or blocked */ }
    }
    restore() {
        let saved = [];
        try {
            saved = JSON.parse(localStorage.getItem(OUTBOX) || '[]');
        }
        catch {
            saved = [];
        }
        if (!Array.isArray(saved))
            saved = [];
        const me = this.me;
        // the device's outbox may also hold another person's unsent actions (shared tablet): they are kept for them
        this.queue = saved.filter(q => me && q.user === me.id).map(q => ({ ...q, tries: 0, hadKeys: touched(q.ch).length > 0, frozen: true }));
        this.others = saved.filter(q => !me || q.user !== me.id);
    }
    enqueue(ch, events, fn, opts) {
        const base = {};
        for (const k of touched(ch))
            base[k] = this.queue.some(q => touched(q.ch).includes(k)) ? 'chain' : (this.revs[k] ?? null);
        this.queue.push({ id: uid(), ch, base, events, fn, auth: opts?.auth, tries: 0, user: this.me && this.me.id, hadKeys: touched(ch).length > 0, onDone: opts?.onDone, onError: opts?.onError });
        this.persist();
        void this.pump();
    }
    async pump() {
        if (this.sending || !this.queue.length || this.anon || this.stopped)
            return;
        this.sending = true;
        const q = this.queue[0];
        // the action is played again on the server's latest state right before it leaves, and its changeset is
        // then frozen: retries after a network error resend exactly the same thing (the server ignores a repeat)
        if (q.fn && !q.frozen) {
            const draft = cloneState(this.server);
            let ok = true;
            try {
                q.fn(draft);
            }
            catch (e) {
                ok = false;
                console.error(e);
            }
            if (ok) {
                q.ch = diff(this.server, draft);
                q.base = Object.fromEntries(touched(q.ch).map(k => [k, this.revs[k] ?? null]));
            }
            q.frozen = true;
            this.persist();
            if (q.hadKeys && !touched(q.ch).length) {
                // nothing left to do: another screen already did it, or the table is gone
                this.queue.shift();
                this.persist();
                this.sending = false;
                if (q.tries) {
                    this.toast(CONFLICT, true);
                    q.onError?.(CONFLICT);
                }
                this.rebuild();
                this.notify();
                void this.pump();
                return;
            }
        }
        const base = {};
        for (const k of Object.keys(q.base))
            base[k] = q.base[k] === 'chain' ? (this.revs[k] ?? null) : q.base[k];
        const body = { id: q.id, base, set: q.ch.set, del: q.ch.del, events: q.events };
        if (q.auth)
            body.auth = q.auth;
        let status = 0, data = null;
        try {
            const r = await fetch('/api/changes', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
            status = r.status;
            try {
                data = await r.json();
            }
            catch {
                data = null;
            }
        }
        catch {
            status = 0;
        }
        this.sending = false;
        if (this.stopped)
            return;
        const retry = () => { this.setOnline(false); clearTimeout(this.retryT); this.retryT = setTimeout(() => void this.pump(), 3000); };
        if (!status || status >= 500)
            return retry();
        if (status === 401) {
            this.toast('Session expirée, reconnectez-vous', true);
            setTimeout(() => location.reload(), 1500);
            return;
        }
        // not the server's answer (a proxy page, a cut connection): keep the action and try again
        if (status === 200 && (!data || typeof data.revs !== 'object' || !data.revs))
            return retry();
        if (status === 200) {
            if (this.ws && this.ws.readyState === 1)
                this.setOnline(true);
            this.queue.shift();
            this.persist();
            for (const k of Object.keys(data.revs)) {
                if ((this.revs[k] ?? -1) >= data.revs[k])
                    continue; // the live message already brought the server's version
                this.revs[k] = data.revs[k];
                const v = clone(q.ch.set[k]);
                if (v && data.assigned && data.assigned[k])
                    Object.assign(v, data.assigned[k]);
                setKey(this.server, k, v);
            }
            for (const k of q.ch.del)
                if (!(k in data.revs)) {
                    delete this.revs[k];
                    setKey(this.server, k, undefined);
                }
            if (q.events.length)
                this.server.log = (this.server.log || []).concat(q.events).slice(-300);
            q.onDone?.(data);
            this.rebuild();
            this.notify();
            void this.pump();
            return;
        }
        // refused: start again from the server's truth; nothing else leaves until this action is settled
        this.queue.shift();
        this.persist();
        this.sending = true;
        await this.refetch();
        this.sending = false;
        if (status === 409 && q.fn && q.tries < 3) {
            this.queue.unshift({ ...q, id: uid(), frozen: false, tries: q.tries + 1 });
            this.persist();
            this.rebuild();
            this.notify();
            void this.pump();
            return;
        }
        const msg = status === 409
            ? ((data && data.error && data.error !== 'Données modifiées ailleurs') ? data.error : CONFLICT)
            : ((data && data.error) || 'Action refusée');
        this.toast(msg, true);
        q.onError?.(msg);
        void this.pump();
    }
    // live messages that arrive while the snapshot is loading are held, then played on top of it
    async refetch() {
        this.refetching += 1;
        try {
            const r = await fetch('/api/state', { credentials: 'same-origin' });
            if (r.status === 401) {
                location.reload();
                return;
            }
            if (!r.ok)
                return;
            const st = await r.json();
            this.me = st.me;
            this.server = this.fromSnapshot(st);
            this.revs = { ...st.revs };
        }
        catch {
            this.setOnline(false);
        }
        finally {
            this.refetching -= 1;
            if (!this.refetching) {
                const h = this.held;
                this.held = [];
                h.forEach(m => this.applyLive(m));
                this.rebuild();
                this.notify();
            }
        }
    }
    applyLive(m) {
        let changed = false;
        for (const k of Object.keys(m.set || {})) {
            const x = m.set[k];
            if ((this.revs[k] ?? -1) >= x.rev)
                continue;
            this.revs[k] = x.rev;
            setKey(this.server, k, clone(x.value));
            changed = true;
        }
        for (const k of m.del || []) {
            if (k in this.revs || k.startsWith('order:')) {
                delete this.revs[k];
                setKey(this.server, k, undefined);
                changed = true;
            }
        }
        return changed;
    }
    // ---------- live updates ----------
    connect() {
        if (this.anon || this.stopped)
            return;
        const sock = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live');
        this.lastMsg = Date.now();
        sock.onmessage = e => {
            this.lastMsg = Date.now();
            let m;
            try {
                m = JSON.parse(e.data);
            }
            catch {
                return;
            }
            // the page's snapshot is older than this connection: reload it so nothing sent in between is missed
            if (m.type === 'hello') {
                this.wsDelay = 1000;
                this.setOnline(true);
                void this.refetch();
                void this.pump();
                return;
            }
            if (m.type !== 'changes')
                return;
            if (this.refetching) {
                this.held.push(m);
                return;
            }
            if (this.applyLive(m)) {
                this.rebuild();
                this.notify();
            }
        };
        sock.onclose = ev => {
            if (this.ws !== sock)
                return;
            if (ev.code === 4401) {
                location.reload();
                return;
            }
            this.lost();
        };
        sock.onerror = () => { };
    }
    lost() {
        this.ws = null;
        clearTimeout(this.offT);
        this.offT = setTimeout(() => { if (!this.ws || this.ws.readyState !== 1)
            this.setOnline(false); }, 1500);
        setTimeout(() => this.connect(), this.wsDelay);
        this.wsDelay = Math.min(10000, this.wsDelay * 2);
    }
    // ---------- writing ----------
    /** Applies an action at once on screen and sends it. The function may return log events. */
    update(fn, opts) {
        const before = this.S, draft = cloneState(this.S);
        const ev = fn(draft);
        const me = this.me;
        const events = ev ? (Array.isArray(ev) ? ev : [ev]).map(x => ({ at: Date.now(), ...x, ...(me ? { who: me.short } : {}) })) : [];
        const ch = diff(before, draft);
        if (!touched(ch).length && !events.length)
            return this.S;
        if (this.anon) {
            this.toast('Connectez-vous d’abord', true);
            return this.S;
        }
        draft.log = (before.log || []).concat(events).slice(-300);
        this.S = draft;
        this.enqueue(ch, events, fn, opts);
        this.notify();
        return this.S;
    }
}
// ---------- the one store of this page ----------
let current = null;
export const getStore = () => { if (!current)
    throw new Error('store not started'); return current; };
export function startStore(snap, toast) {
    current?.stop();
    const s = new Store(snap);
    s.toast = toast;
    current = s;
    s.start();
    return s;
}
export async function login(user, password) {
    const r = await api('POST', '/api/auth/login', { user, password });
    if (r.status === 200)
        return { ok: true };
    return { ok: false, error: (r.data && r.data.error) || 'Serveur injoignable, vérifiez le réseau' };
}
export async function logout() {
    await api('POST', '/api/auth/logout').catch(() => null);
    location.reload();
}
