// Shared state backed by the server.
//
// Every action is a function that changes a draft of the state (`update(fn)`). The store turns it into a
// changeset: the records the action touched, each with the revision it was based on. The server checks and
// stores it, then pushes it to every screen over the WebSocket. Unsent actions survive a dropped connection
// and a page reload, and each is played again on the server's latest state right before it leaves, so an
// edit made meanwhile on another screen is kept.
import { emptyState, type Snapshot, type State, type User, type LogEvent } from './types';
import { api } from './api';

type Change = { set: Record<string, unknown>; del: string[] };
// 'chain': the revision an earlier queued action on the same record will produce (filled in when it is answered);
// 'stale': that earlier action was refused, so this one was built on a version that never existed
type Base = Record<string, number | null | 'chain' | 'stale'>;
type Done = (data: { revs: Record<string, number>; assigned: Record<string, any> }) => void;
type Mutator = (draft: State) => EventInput | EventInput[] | void | undefined | null;
export type EventInput = { kind: string; text: string; tid?: string; who?: string };

interface QItem {
  id: string;
  ch: Change;
  base: Base;
  events: LogEvent[];
  user: string | null;
  fn?: Mutator;
  auth?: { user: string; password: string };
  tries: number;
  hadKeys: boolean;
  frozen?: boolean;
  onDone?: Done;
  onError?: (msg: string) => void;
}
type Saved = Pick<QItem, 'id' | 'ch' | 'base' | 'events' | 'user'>;

export interface UpdateOpts { auth?: { user: string; password: string }; onDone?: Done; onError?: (msg: string) => void }

const OUTBOX = 'av-outbox-v1';
const CONFLICT = 'Cette table a été modifiée sur un autre écran : vérifiez et recommencez';

const clone = <T,>(x: T): T => (x === undefined ? x : structuredClone(x));

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

/** The menu can weigh megabytes (photos): it is shared, frozen, between copies and replaced as a whole when edited. */
export function cloneState(s: State): State {
  const { carte, ...rest } = s;
  const c = structuredClone(rest) as State;
  c.carte = carte;
  return c;
}

// ---------- records <-> state ----------
export function entities(d: State): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(d.orders || {})) out['order:' + k] = d.orders[k];
  for (const x of d.inbox || []) if (x && x.id != null) out['alert:' + x.id] = x;
  for (const k of Object.keys(d.menu || {})) out['soldout:' + k] = d.menu[k];
  for (const k of Object.keys(d.resa || {})) out['resa:' + k] = d.resa[k];
  for (const k of Object.keys(d.events || {})) out['event:' + k] = d.events[k];
  if (d.carte) out.carte = d.carte;
  if (d.floor) out.floor = d.floor;
  if (d.settings) out.settings = d.settings;
  if (d.online) out.online = d.online;
  if (d.shift) out.shift = d.shift;
  for (const x of d.staff || []) if (x && x.id) out['staff:' + x.id] = x;
  for (const x of d.paid || []) if (x && x.id) out['paid:' + x.id] = x;
  for (const x of d.moves || []) if (x && x.id) out['move:' + x.id] = x;
  for (const x of d.tabpays || []) if (x && x.id) out['tabpay:' + x.id] = x;
  for (const x of d.clients || []) if (x && x.id) out['client:' + x.id] = x;
  return out;
}

export function setKey(d: State, key: string, v: any): void {
  const i = key.indexOf(':'), kind = i < 0 ? key : key.slice(0, i), id = i < 0 ? '' : key.slice(i + 1);
  const arr = (field: 'inbox' | 'staff' | 'paid' | 'moves' | 'clients' | 'tabpays', match: (x: any) => boolean) => {
    const a = (d[field] || (d[field] = [])) as any[], j = a.findIndex(match);
    if (v === undefined) { if (j >= 0) a.splice(j, 1); } else if (j >= 0) a[j] = v; else a.push(v);
  };
  if (kind === 'order') { if (v === undefined) delete d.orders[id]; else d.orders[id] = v; }
  else if (kind === 'soldout') { if (v === undefined) delete d.menu[id]; else d.menu[id] = v; }
  else if (kind === 'resa') { d.resa ||= {}; if (v === undefined) delete d.resa[id]; else d.resa[id] = v; }
  else if (kind === 'event') { d.events ||= {}; if (v === undefined) delete d.events[id]; else d.events[id] = v; }
  else if (kind === 'alert') arr('inbox', x => String(x.id) === id);
  else if (kind === 'staff') { if (v) { delete v.pw; delete v.pin; } arr('staff', x => x.id === id); } // codes are never kept on screen
  else if (kind === 'paid') arr('paid', x => x.id === id);
  else if (kind === 'move') arr('moves', x => x.id === id);
  else if (kind === 'tabpay') arr('tabpays', x => x.id === id);
  else if (kind === 'client') arr('clients', x => x.id === id);
  else if (kind === 'carte') { d.carte = deepFreeze(v || { cats: [], items: [] }); d.carteRev = (d.carteRev || 0) + 1; }
  else if (kind === 'floor') d.floor = v || { zones: [], tables: [] };
  else if (kind === 'settings') d.settings = v || {};
  else if (kind === 'online') d.online = v || null;
  else if (kind === 'shift') d.shift = v || null;
}

/** staff passwords and PINs only travel in the changeset to the server: they are never kept on screen or on the device */
const hasCodes = (v: any): boolean => !!v && typeof v === 'object' && ('pw' in v || 'pin' in v);
function scrubCodes(d: State): void {
  if (d.staff) d.staff = d.staff.map(m => (hasCodes(m) ? (({ pw: _pw, pin: _pin, ...rest }: any) => rest)(m) : m));
}
const carriesCodes = (ch: Change): boolean => Object.keys(ch.set).some(k => k.startsWith('staff:') && hasCodes(ch.set[k]));

export function diff(a: State, b: State): Change {
  const ea = entities(a), eb = entities(b), set: Record<string, unknown> = {}, del: string[] = [];
  for (const k of Object.keys(eb)) if (ea[k] !== eb[k] && JSON.stringify(ea[k]) !== JSON.stringify(eb[k])) set[k] = eb[k];
  for (const k of Object.keys(ea)) if (!(k in eb)) del.push(k);
  return { set, del };
}
const touched = (ch: Change) => Object.keys(ch.set).concat(ch.del);

const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

export type ToastFn = (msg: string, err?: boolean) => void;

export class Store {
  me: User | null;
  readonly anon: boolean;
  private server: State;
  private revs: Record<string, number>;
  private S: State;
  private queue: QItem[] = [];
  /** ids of the actions this page put in the device's outbox: other pages (tabs, users) own the rest */
  private owned = new Set<string>();
  private subs = new Set<() => void>();
  private statusSubs = new Set<(on: boolean) => void>();
  private _online: boolean;
  private sending = false;
  private retryT: ReturnType<typeof setTimeout> | undefined;
  private refetching = 0;
  private held: any[] = [];
  private ws: WebSocket | null = null;
  private wsDelay = 1000;
  private lastMsg = Date.now();
  private offT: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private stopped = false;
  toast: ToastFn = () => {};

  constructor(snap: Snapshot | null) {
    this.anon = !snap;
    this.me = snap ? snap.me : null;
    this.server = this.fromSnapshot(snap);
    this.revs = { ...(snap ? snap.revs : {}) };
    this._online = !this.anon;
    this.S = cloneState(this.server);
    this.restore();
    this.rebuild();
  }

  private fromSnapshot(snap: Snapshot | null): State {
    const s = Object.assign(emptyState(), snap ? snap.data : {});
    deepFreeze(s.carte);
    return s;
  }

  start(): void {
    if (this.anon) return;
    this.connect();
    this.pump();
    // the server pings every 20 s: a connection silent for 45 s is dead even if the browser has not noticed
    this.watchdog = setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== 1 || Date.now() - this.lastMsg < 45000) return;
      ws.onmessage = ws.onclose = null;
      try { ws.close(); } catch { /* already gone */ }
      this.lost();
    }, 5000);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.watchdog); clearTimeout(this.retryT); clearTimeout(this.offT);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
  }

  // ---------- reading ----------
  get state(): State { return this.S; }
  get online(): boolean { return this._online; }
  pending(): number { return this.queue.length; }
  subscribe = (f: () => void): (() => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  onStatus(f: (on: boolean) => void): () => void { this.statusSubs.add(f); return () => { this.statusSubs.delete(f); }; }
  getState = (): State => this.S;

  private notify(): void { for (const f of [...this.subs]) { try { f(); } catch (e) { console.error(e); } } }

  /** screens see the server's state with every unsent action played again on top of it */
  private rebuild(): void {
    let S = cloneState(this.server);
    for (const q of this.queue) {
      let done = false;
      if (q.fn && !q.frozen) {
        const d = cloneState(S);
        try { q.fn(d); S = d; done = true; } catch (e) { console.error(e); }
      }
      if (!done) {
        for (const k of Object.keys(q.ch.set)) setKey(S, k, clone(q.ch.set[k]));
        for (const k of q.ch.del) setKey(S, k, undefined);
      }
      if (q.events.length) S.log = (S.log || []).concat(q.events);
    }
    scrubCodes(S);
    this.S = S;
  }

  private setOnline(v: boolean): void {
    if (this._online === v) return;
    this._online = v;
    for (const f of this.statusSubs) { try { f(v); } catch (e) { console.error(e); } }
  }

  // ---------- outbox ----------
  // One outbox per device, shared by every tab and every user who signs in on it. Each page rewrites only its own
  // entries (by id) and keeps the others as they are in storage at that moment, so two tabs never erase each
  // other's unsent actions.
  private readSaved(): Saved[] {
    let saved: unknown;
    try { saved = JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch { saved = []; }
    return Array.isArray(saved) ? (saved as Saved[]).filter(q => q && typeof q.id === 'string' && q.ch && q.ch.set && Array.isArray(q.ch.del)) : [];
  }
  private persist(): void {
    try {
      // an action that carries a new password or PIN is kept in memory only: after a reload it is gone, and the
      // manager, who sees the codes only once the server has them, simply makes them again
      for (const q of this.queue) this.owned.add(q.id);
      const theirs = this.readSaved().filter(q => !this.owned.has(q.id) && !carriesCodes(q.ch));
      const mine: Saved[] = this.queue.filter(q => !carriesCodes(q.ch)).map(q => ({ id: q.id, ch: q.ch, base: q.base, events: q.events, user: q.user }));
      localStorage.setItem(OUTBOX, JSON.stringify(theirs.concat(mine)));
    } catch { /* storage full or blocked */ }
  }
  private restore(): void {
    const me = this.me;
    // the device's outbox may also hold another person's unsent actions (shared tablet): they stay saved for them.
    // Codes never stay on the device, even in an outbox saved by an older version.
    const saved = this.readSaved().filter(q => !carriesCodes(q.ch));
    this.queue = saved.filter(q => me && q.user === me.id).map(q => ({ ...q, base: { ...q.base }, tries: 0, hadKeys: touched(q.ch).length > 0, frozen: true }));
    // a restored action chained on an earlier one that is no longer here (answered before an older version
    // saved it, or refused) cannot know which version it was built on: it must not overwrite what is there now
    const seen = new Set<string>();
    for (const q of this.queue) {
      for (const k of Object.keys(q.base)) if (q.base[k] === 'chain' && !seen.has(k)) q.base[k] = 'stale';
      touched(q.ch).forEach(k => seen.add(k));
      this.owned.add(q.id);
    }
  }

  /** an action has been answered (`revs`) or refused (null): the next queued action on each of its records now
   *  knows its base revision, or that it was built on a version that never reached the server */
  private settleChain(q: QItem, revs: Record<string, number> | null): void {
    for (const k of touched(q.ch)) {
      const next = this.queue.find(x => x !== q && k in x.base);
      if (next && next.base[k] === 'chain') next.base[k] = revs ? (revs[k] ?? null) : 'stale';
    }
  }

  private enqueue(ch: Change, events: LogEvent[], fn: Mutator, opts: UpdateOpts | undefined): void {
    const base: Base = {};
    for (const k of touched(ch)) base[k] = this.queue.some(q => touched(q.ch).includes(k)) ? 'chain' : (this.revs[k] ?? null);
    this.queue.push({ id: uid(), ch, base, events, fn, auth: opts?.auth, tries: 0, user: this.me && this.me.id, hadKeys: touched(ch).length > 0, onDone: opts?.onDone, onError: opts?.onError });
    this.persist();
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.sending || !this.queue.length || this.anon || this.stopped) return;
    this.sending = true;
    const q = this.queue[0];
    // the action is played again on the server's latest state right before it leaves, and its changeset is
    // then frozen: retries after a network error resend exactly the same thing (the server ignores a repeat)
    if (q.fn && !q.frozen) {
      const draft = cloneState(this.server);
      let ok = true;
      try { q.fn(draft); } catch (e) { ok = false; console.error(e); }
      if (ok) { q.ch = diff(this.server, draft); q.base = Object.fromEntries(touched(q.ch).map(k => [k, this.revs[k] ?? null])); }
      q.frozen = true; this.persist();
      if (q.hadKeys && !touched(q.ch).length) {
        // nothing left to do: another screen already did it, or the table is gone
        this.queue.shift(); this.settleChain(q, null); this.persist(); this.sending = false;
        if (q.tries) this.toast(CONFLICT, true);
        q.onError?.(CONFLICT);
        this.rebuild(); this.notify(); void this.pump();
        return;
      }
    }
    if (q.frozen && !q.fn && Object.values(q.base).includes('stale')) {
      // restored after a reload and built on an action that was refused: sending it would undo another screen's edit
      this.queue.shift(); this.settleChain(q, null); this.persist(); this.sending = false;
      this.toast(CONFLICT, true);
      q.onError?.(CONFLICT);
      this.rebuild(); this.notify(); void this.pump();
      return;
    }
    const base: Record<string, number | null> = {};
    for (const k of Object.keys(q.base)) {
      const v = q.base[k];
      // 'stale' left on an action that can be played again: the server refuses it and it is rebuilt on the latest state
      base[k] = v === 'chain' ? (this.revs[k] ?? null) : v === 'stale' ? -1 : v;
    }
    const body: Record<string, unknown> = { id: q.id, base, set: q.ch.set, del: q.ch.del, events: q.events };
    if (q.auth) body.auth = q.auth;
    let status = 0, data: any = null;
    try {
      const r = await fetch('/api/changes', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      status = r.status;
      try { data = await r.json(); } catch { data = null; }
    } catch { status = 0; }
    this.sending = false;
    if (this.stopped) return;
    const retry = () => { this.setOnline(false); clearTimeout(this.retryT); this.retryT = setTimeout(() => void this.pump(), 3000); };
    if (!status || status >= 500) return retry();
    if (status === 401) { this.toast('Session expirée, reconnectez-vous', true); setTimeout(() => location.reload(), 1500); return; }
    // not the server's answer (a proxy page, a cut connection): keep the action and try again
    if (status === 200 && (!data || typeof data.revs !== 'object' || !data.revs)) return retry();
    if (status === 200) {
      if (this.ws && this.ws.readyState === 1) this.setOnline(true);
      this.queue.shift(); this.settleChain(q, data.revs); this.persist();
      for (const k of Object.keys(data.revs)) {
        if ((this.revs[k] ?? -1) >= data.revs[k]) continue; // the live message already brought the server's version
        this.revs[k] = data.revs[k];
        const v: any = clone(q.ch.set[k]);
        if (v && data.assigned && data.assigned[k]) Object.assign(v, data.assigned[k]);
        setKey(this.server, k, v);
      }
      for (const k of q.ch.del) if (!(k in data.revs)) { delete this.revs[k]; setKey(this.server, k, undefined); }
      if (q.events.length) this.server.log = (this.server.log || []).concat(q.events).slice(-300);
      q.onDone?.(data);
      this.rebuild(); this.notify(); void this.pump();
      return;
    }
    // refused: start again from the server's truth; nothing else leaves until this action is settled.
    // It stays saved while the snapshot loads, so a reload in between does not lose it.
    this.sending = true;
    const fresh = await this.refetch();
    this.sending = false;
    // no fresh snapshot to replay it on: keep the action and try again later, as when the network is down
    if (!fresh) { if (q.fn) q.frozen = false; return retry(); }
    const at = this.queue.indexOf(q);
    if (at >= 0) this.queue.splice(at, 1);
    if (status === 409 && q.fn && q.tries < 3) {
      this.queue.unshift({ ...q, id: uid(), frozen: false, tries: q.tries + 1 });
      this.persist(); this.rebuild(); this.notify(); void this.pump();
      return;
    }
    this.settleChain(q, null);
    this.persist(); this.rebuild(); this.notify();
    const msg = status === 409
      ? ((data && data.error && data.error !== 'Données modifiées ailleurs') ? data.error : CONFLICT)
      : ((data && data.error) || 'Action refusée');
    this.toast(msg, true);
    q.onError?.(msg);
    void this.pump();
  }

  // live messages that arrive while the snapshot is loading are held, then played on top of it
  async refetch(): Promise<boolean> {
    this.refetching += 1;
    try {
      const r = await fetch('/api/state', { credentials: 'same-origin' });
      if (r.status === 401) { location.reload(); return false; }
      if (!r.ok) return false;
      const st: Snapshot = await r.json();
      this.me = st.me; this.server = this.fromSnapshot(st); this.revs = { ...st.revs };
      return true;
    } catch { this.setOnline(false); return false; }
    finally {
      this.refetching -= 1;
      if (!this.refetching) { const h = this.held; this.held = []; h.forEach(m => this.applyLive(m)); this.rebuild(); this.notify(); }
    }
  }

  private applyLive(m: { set?: Record<string, { value: unknown; rev: number }>; del?: string[] }): boolean {
    let changed = false;
    for (const k of Object.keys(m.set || {})) {
      const x = m.set![k];
      if ((this.revs[k] ?? -1) >= x.rev) continue;
      this.revs[k] = x.rev; setKey(this.server, k, clone(x.value)); changed = true;
    }
    for (const k of m.del || []) {
      if (k in this.revs || k.startsWith('order:')) { delete this.revs[k]; setKey(this.server, k, undefined); changed = true; }
    }
    return changed;
  }

  // ---------- live updates ----------
  private connect(): void {
    if (this.anon || this.stopped) return;
    const sock = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live');
    this.lastMsg = Date.now();
    sock.onmessage = e => {
      this.lastMsg = Date.now();
      let m: any; try { m = JSON.parse(e.data); } catch { return; }
      // the page's snapshot is older than this connection: reload it so nothing sent in between is missed
      if (m.type === 'hello') { this.wsDelay = 1000; this.setOnline(true); void this.refetch(); void this.pump(); liveSubs.forEach(f => f('hello')); return; }
      if (LIVE_TYPES.includes(m.type)) { liveSubs.forEach(f => f(m.type)); return; }
      if (m.type !== 'changes') return;
      if (this.refetching) { this.held.push(m); return; }
      if (this.applyLive(m)) { this.rebuild(); this.notify(); }
    };
    sock.onclose = ev => {
      if (this.ws !== sock) return;
      if (ev.code === 4401) { location.reload(); return; }
      this.lost();
    };
    sock.onerror = () => { /* onclose follows */ };
  }
  private lost(): void {
    this.ws = null;
    clearTimeout(this.offT);
    this.offT = setTimeout(() => { if (!this.ws || this.ws.readyState !== 1) this.setOnline(false); }, 1500);
    setTimeout(() => this.connect(), this.wsDelay);
    this.wsDelay = Math.min(10000, this.wsDelay * 2);
  }

  // ---------- writing ----------
  /** Applies an action at once on screen and sends it. The function may return log events. */
  update(fn: Mutator, opts?: UpdateOpts): State {
    const before = this.S, draft = cloneState(this.S);
    const ev = fn(draft);
    const me = this.me;
    const events: LogEvent[] = ev ? (Array.isArray(ev) ? ev : [ev]).map(x => ({ at: Date.now(), ...x, ...(me ? { who: me.short } : {}) })) : [];
    const ch = diff(before, draft);
    if (!touched(ch).length && !events.length) return this.S;
    if (this.anon) { this.toast('Connectez-vous d’abord', true); return this.S; }
    draft.log = (before.log || []).concat(events).slice(-300);
    scrubCodes(draft);
    this.S = draft;
    this.enqueue(ch, events, fn, opts);
    this.notify();
    return this.S;
  }
}

// ---------- other live messages ----------
/** data kept outside the shared state (the stock) reloads on these: 'stock' when it changed, 'hello' after a reconnection */
export type LiveType = 'stock' | 'hello' | 'people' | 'suppliers' | 'clients' | 'tabs';
/** 'people': planning, clock, payroll · 'suppliers': orders, debts, deposits · 'clients': campaigns, tickets of a client */
const LIVE_TYPES: string[] = ['stock', 'people', 'suppliers', 'clients', 'tabs'];
const liveSubs = new Set<(type: LiveType) => void>();
export const onLive = (fn: (type: LiveType) => void): (() => void) => { liveSubs.add(fn); return () => { liveSubs.delete(fn); }; };

// ---------- the one store of this page ----------
let current: Store | null = null;
export const getStore = (): Store => { if (!current) throw new Error('store not started'); return current; };
export function startStore(snap: Snapshot | null, toast: ToastFn): Store {
  current?.stop();
  const s = new Store(snap);
  s.toast = toast;
  current = s;
  s.start();
  return s;
}

/** signs in, then checks that the browser kept the session: a page opened with http:// drops the server's https-only
 *  cookie, and the screen would fall back to the sign-in form without a word */
export async function login(user: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await api('POST', '/api/auth/login', { user, password });
  if (r.status !== 200) return { ok: false, error: (r.data && r.data.error) || 'Serveur injoignable, vérifiez le réseau' };
  if ((await api('GET', '/api/auth/me')).status !== 401) return { ok: true };
  if (location.protocol === 'http:') {
    location.replace('https://' + location.host + location.pathname + location.search);
    return { ok: false, error: 'Adresse non sécurisée (http) : ouverture de l’adresse https…, puis reconnectez-vous.' };
  }
  return { ok: false, error: 'Le navigateur n’a pas gardé la connexion : autorisez les cookies pour ce site, puis réessayez.' };
}
export async function logout(): Promise<void> {
  await api('POST', '/api/auth/logout').catch(() => null);
  location.reload();
}
