// Au Village · shared state backed by the server.
// Screens keep the prototype API (read / update / sub ...). Every update(fn) is turned into a changeset:
// the records the action touched, each with the revision it was based on. The server checks and stores it,
// then pushes it to every screen over the WebSocket. Unsent changes survive a dropped connection.
window.AVBus = (function () {
  const snap = window.__AV_SNAPSHOT;
  const anon = !snap;
  const clone = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const EMPTY = () => ({ orders: {}, inbox: [], menu: {}, carte: { cats: [], items: [] }, carteRev: 0, floor: { zones: [], tables: [] }, settings: {}, staff: [], paid: [], shift: null, log: [] });

  let me = snap ? snap.me : null;
  let server = Object.assign(EMPTY(), snap ? snap.data : {});   // confirmed by the server
  let revs = Object.assign({}, snap ? snap.revs : {});
  let S = clone(server);                                        // what screens see: server + pending changes
  let localRev = 1;
  const subs = [];

  // ---------- records <-> snapshot ----------
  function entities(d) {
    const out = {};
    Object.keys(d.orders || {}).forEach(k => { out['order:' + k] = d.orders[k]; });
    (d.inbox || []).forEach(x => { if (x && x.id != null) out['alert:' + x.id] = x; });
    Object.keys(d.menu || {}).forEach(k => { out['soldout:' + k] = d.menu[k]; });
    if (d.carte) out.carte = { cats: d.carte.cats || [], items: d.carte.items || [] };
    if (d.floor) out.floor = d.floor;
    if (d.settings) out.settings = d.settings;
    if (d.shift) out.shift = d.shift;
    (d.staff || []).forEach(x => { if (x && x.id) out['staff:' + x.id] = x; });
    (d.paid || []).forEach(x => { if (x && x.id) out['paid:' + x.id] = x; });
    return out;
  }
  function setKey(d, key, v) {
    const i = key.indexOf(':'), kind = i < 0 ? key : key.slice(0, i), id = i < 0 ? '' : key.slice(i + 1);
    const arr = (field, match) => { const a = d[field] || (d[field] = []), j = a.findIndex(match); if (v === undefined) { if (j >= 0) a.splice(j, 1); } else if (j >= 0) a[j] = v; else a.push(v); };
    if (kind === 'order') { if (v === undefined) delete d.orders[id]; else d.orders[id] = v; }
    else if (kind === 'soldout') { if (v === undefined) delete d.menu[id]; else d.menu[id] = v; }
    else if (kind === 'alert') arr('inbox', x => String(x.id) === id);
    else if (kind === 'staff') { if (v) { delete v.pw; delete v.pin; } arr('staff', x => x.id === id); } // codes are never kept on screen
    else if (kind === 'paid') arr('paid', x => x.id === id);
    else if (kind === 'carte') { d.carte = v || { cats: [], items: [] }; d.carteRev = (d.carteRev || 0) + 1; }
    else if (kind === 'floor') d.floor = v || { zones: [], tables: [] };
    else if (kind === 'settings') d.settings = v || {};
    else if (kind === 'shift') d.shift = v || null;
  }
  function diff(a, b) {
    const ea = entities(a), eb = entities(b), set = {}, del = [];
    Object.keys(eb).forEach(k => { if (JSON.stringify(ea[k]) !== JSON.stringify(eb[k])) set[k] = eb[k]; });
    Object.keys(ea).forEach(k => { if (!(k in eb)) del.push(k); });
    // a menu edit only counts when the menu itself changed, not its local counter
    return { set, del };
  }
  const touched = ch => Object.keys(ch.set).concat(ch.del);

  // ---------- reference data the screens read from window.AV ----------
  function applyCarte(s) {
    const AV = window.AV; if (!AV || !s || !s.carte || AV._carteRev === s.carteRev) return;
    AV._carteRev = s.carteRev;
    AV.cats.length = 0; s.carte.cats.forEach(c => AV.cats.push(c));
    AV.items.length = 0; s.carte.items.filter(i => i.active !== false).forEach(i => AV.items.push(Object.assign({ groups: [] }, i)));
    AV.allItems = s.carte.items;
    Object.keys(AV.byId).forEach(k => { delete AV.byId[k]; }); s.carte.items.forEach(i => { AV.byId[i.id] = Object.assign({ groups: [] }, i); });
    Object.keys(AV.destByCat).forEach(k => { delete AV.destByCat[k]; }); s.carte.cats.forEach(c => { AV.destByCat[c.id] = c.dest; });
    window.AV_PHOTOS = window.AV_PHOTOS || {}; s.carte.items.forEach(i => { if (i.photo) window.AV_PHOTOS[i.id] = { u: i.photo }; });
  }
  let floorSeen = null, staffSeen = null;
  function applyRefs(s) {
    const AV = window.AV; if (!AV || !s) return;
    applyCarte(s);
    const fj = JSON.stringify(s.floor || null);
    if (fj !== floorSeen) {
      floorSeen = fj; const fl = AV.layout(s.floor);
      AV.zones.length = 0; fl.zones.forEach(z => AV.zones.push(z));
      AV.tables.length = 0; fl.tables.forEach(t => AV.tables.push(t));
    }
    const sj = JSON.stringify(s.staff || []);
    if (sj !== staffSeen) {
      staffSeen = sj;
      AV.team.length = 0; (s.staff || []).forEach(m => AV.team.push(m));
      AV.staff.length = 0; (s.staff || []).filter(m => (m.access || []).includes('tablette')).forEach(m => AV.staff.push(m));
    }
  }

  // ---------- what screens see ----------
  function view() { const v = clone(S); v.v = 5; v.rev = localRev; return v; }
  function notify() {
    localRev += 1; applyRefs(S);
    const v = view();
    subs.slice().forEach(f => { try { f(clone(v)); } catch (e) { console.error(e); } });
  }
  // screens see the server's state with every unsent action played again on top of it, so an edit
  // that arrives from another screen is kept under them; the action being sent shows its frozen changeset
  function rebuild() {
    S = clone(server);
    queue.forEach(q => {
      let done = false;
      if (q.fn && !q.frozen) { const d = clone(S); try { q.fn(d); S = d; done = true; } catch (e) { console.error(e); } }
      if (!done) { Object.keys(q.ch.set).forEach(k => setKey(S, k, clone(q.ch.set[k]))); q.ch.del.forEach(k => setKey(S, k, undefined)); }
      if (q.events) S.log = (S.log || []).concat(q.events);
    });
  }

  // ---------- messages ----------
  let toastEl = null, toastT = null;
  function toast(msg, err) {
    if (!document.body) return;
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'av-toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.className = 'on' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.className = ''; }, 4500);
  }
  let bannerEl = null, online = !anon, statusSubs = [];
  function setOnline(v) {
    if (online === v) return; online = v;
    if (!bannerEl && document.body) { bannerEl = document.createElement('div'); bannerEl.id = 'av-offline'; bannerEl.textContent = 'Hors ligne · les commandes partent dès le retour du réseau'; document.body.appendChild(bannerEl); }
    if (bannerEl) bannerEl.className = v ? '' : 'on';
    statusSubs.forEach(f => { try { f(v); } catch (e) { console.error(e); } });
  }

  // ---------- outbox: one changeset at a time, kept across reloads ----------
  const OUT = 'av-outbox-v1';
  let queue = [];
  const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  // the device's outbox may also hold another person's unsent actions (shared tablet): they are kept for them
  let others = [];
  function persist() {
    try { localStorage.setItem(OUT, JSON.stringify(others.concat(queue.map(q => ({ id: q.id, ch: q.ch, base: q.base, events: q.events, user: q.user }))))); } catch (e) { /* storage full or blocked */ }
  }
  function restore() {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(OUT) || '[]'); } catch (e) { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    queue = saved.filter(q => me && q.user === me.id);
    others = saved.filter(q => !me || q.user !== me.id);
  }
  function enqueue(ch, events, fn, auth) {
    const base = {};
    touched(ch).forEach(k => { base[k] = queue.some(q => touched(q.ch).includes(k)) ? 'chain' : (revs[k] ?? null); });
    queue.push({ id: uid(), ch, base, events, fn, auth, tries: 0, user: me && me.id, hadKeys: touched(ch).length > 0 });
    persist(); pump();
  }
  let sending = false, retryT = null;
  async function pump() {
    if (sending || !queue.length || anon) return;
    sending = true;
    const q = queue[0];
    // the action is played again on the server's latest state right before it leaves, and its changeset is
    // then frozen: retries after a network error resend exactly the same thing (the server ignores a repeat)
    if (q.fn && !q.frozen) {
      const draft = clone(server); let ok = true;
      try { q.fn(draft); } catch (e) { ok = false; console.error(e); }
      if (ok) { q.ch = diff(server, draft); q.base = Object.fromEntries(touched(q.ch).map(k => [k, revs[k] ?? null])); }
      q.frozen = true; persist();
      if (q.hadKeys && !touched(q.ch).length) {
        // nothing left to do: another screen already did it, or the table is gone
        queue.shift(); persist(); sending = false;
        if (q.tries) { const msg = 'Cette table a été modifiée sur un autre écran : vérifiez et recommencez'; toast(msg, true); if (q.onError) q.onError(msg); }
        rebuild(); notify(); pump(); return;
      }
    }
    const base = {};
    Object.keys(q.base).forEach(k => { base[k] = q.base[k] === 'chain' ? (revs[k] ?? null) : q.base[k]; });
    const body = { id: q.id, base, set: q.ch.set, del: q.ch.del, events: q.events || [] };
    if (q.auth) body.auth = q.auth;
    let r = null, data = null;
    try {
      r = await fetch('/api/changes', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      try { data = await r.json(); } catch (e) { data = null; }
    } catch (e) { r = null; }
    sending = false;
    if (!r || r.status >= 500) { setOnline(false); clearTimeout(retryT); retryT = setTimeout(pump, 3000); return; }
    if (r.status === 401) { toast('Session expirée, reconnectez-vous', true); setTimeout(() => location.reload(), 1500); return; }
    if (r.status === 200 && (!data || typeof data.revs !== 'object' || !data.revs)) {
      // not the server's answer (a proxy page, a cut connection): keep the action and try again
      setOnline(false); clearTimeout(retryT); retryT = setTimeout(pump, 3000); return;
    }
    if (r.status === 200) {
      if (ws && ws.readyState === 1) setOnline(true);
      queue.shift(); persist();
      Object.keys(data.revs || {}).forEach(k => {
        if ((revs[k] ?? -1) >= data.revs[k]) return; // the live message already brought the server's version
        revs[k] = data.revs[k];
        const v = clone(q.ch.set[k]); if (v && data.assigned && data.assigned[k]) Object.assign(v, data.assigned[k]);
        setKey(server, k, v);
      });
      q.ch.del.forEach(k => { if (!(k in (data.revs || {}))) { delete revs[k]; setKey(server, k, undefined); } });
      if (q.events) server.log = (server.log || []).concat(q.events).slice(-300);
      if (q.onDone) q.onDone(data);
      rebuild(); notify(); pump();
      return;
    }
    // refused: start again from the server's truth; nothing else leaves until this action is settled
    queue.shift(); persist();
    sending = true;
    await refetch();
    sending = false;
    if (r.status === 409 && q.fn && q.tries < 3) {
      queue.unshift(Object.assign({}, q, { id: uid(), frozen: false, tries: q.tries + 1 }));
      persist(); rebuild(); notify(); pump(); return;
    }
    const msg = r.status === 409 ? ((data && data.error && data.error !== 'Données modifiées ailleurs') ? data.error : 'Cette table a été modifiée sur un autre écran : vérifiez et recommencez') : ((data && data.error) || 'Action refusée');
    toast(msg, true);
    if (q.onError) q.onError(msg);
    pump();
  }
  // live messages that arrive while the snapshot is loading are held, then played on top of it
  let refetching = 0, held = [];
  async function refetch() {
    refetching += 1;
    try {
      const r = await fetch('/api/state', { credentials: 'same-origin' });
      if (r.status === 401) { location.reload(); return; }
      if (!r.ok) return;
      const st = await r.json();
      me = st.me; server = Object.assign(EMPTY(), st.data); revs = Object.assign({}, st.revs);
    } catch (e) { setOnline(false); }
    finally {
      refetching -= 1;
      if (!refetching) { const h = held; held = []; h.forEach(applyLive); rebuild(); notify(); }
    }
  }
  function applyLive(m) {
    let changed = false;
    Object.keys(m.set || {}).forEach(k => {
      const x = m.set[k]; if ((revs[k] ?? -1) >= x.rev) return;
      revs[k] = x.rev; setKey(server, k, clone(x.value)); changed = true;
    });
    (m.del || []).forEach(k => { if (k in revs || k.startsWith('order:')) { delete revs[k]; setKey(server, k, undefined); changed = true; } });
    return changed;
  }

  // ---------- live updates ----------
  let ws = null, wsDelay = 1000, everOpen = false, lastMsg = Date.now(), offT = null;
  function connect() {
    if (anon) return;
    const sock = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live');
    lastMsg = Date.now();
    sock.onmessage = e => {
      lastMsg = Date.now();
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      // the page's snapshot is older than this connection: reload it so nothing sent in between is missed
      if (m.type === 'hello') { wsDelay = 1000; setOnline(true); refetch(); everOpen = true; pump(); return; }
      if (m.type !== 'changes') return;
      if (refetching) { held.push(m); return; }
      if (applyLive(m)) { rebuild(); notify(); }
    };
    sock.onclose = ev => {
      if (ws !== sock) return;
      if (ev.code === 4401) { location.reload(); return; }
      lost();
    };
    sock.onerror = () => { /* onclose follows */ };
  }
  function lost() {
    ws = null;
    clearTimeout(offT); offT = setTimeout(() => { if (!ws || ws.readyState !== 1) setOnline(false); }, 1500);
    setTimeout(connect, wsDelay); wsDelay = Math.min(10000, wsDelay * 2);
  }
  // the server pings every 20 s: a connection silent for 45 s is dead even if the browser has not noticed
  setInterval(() => {
    if (!ws || ws.readyState !== 1 || Date.now() - lastMsg < 45000) return;
    const dead = ws; dead.onmessage = dead.onclose = null; try { dead.close(); } catch (e) { /* already gone */ }
    lost();
  }, 5000);

  // ---------- prototype API ----------
  function read() { return view(); }
  function ensure() { applyRefs(S); return view(); }
  function update(fn, opts) {
    const before = clone(S), draft = clone(S);
    const ev = fn(draft);
    const events = ev ? (Array.isArray(ev) ? ev : [ev]).map(x => Object.assign({ at: Date.now() }, x, me ? { who: me.short } : {})) : [];
    const ch = diff(before, draft);
    if (!touched(ch).length && !events.length) return view();
    if (anon) { toast('Connectez-vous d’abord', true); return view(); }
    // local display at once
    S = draft; S.log = (before.log || []).concat(events).slice(-300);
    if (touched(ch).length || events.length) {
      enqueue(ch, events, fn, opts && opts.auth);
      if (opts && (opts.onDone || opts.onError)) Object.assign(queue[queue.length - 1], { onDone: opts.onDone, onError: opts.onError });
    }
    notify();
    return view();
  }
  function sub(f) { subs.push(f); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
  async function call(method, url, body) { return window.AVApi(method, url, body); }
  async function login(user, password) {
    const r = await call('POST', '/api/auth/login', { user, password });
    if (r.status === 200) { location.reload(); return { ok: true }; }
    return { ok: false, error: (r.data && r.data.error) || 'Serveur injoignable, vérifiez le réseau' };
  }
  async function logout() { await call('POST', '/api/auth/logout'); location.reload(); }

  // ---------- stock helpers kept for the screens; there is no stock module yet ----------
  const r3 = n => Math.round(n * 1000) / 1000;
  function recipeOf(item, detail) {
    const r = item && item.recipe; if (!r) return null;
    const v = (detail || '').split(' · ')[0];
    return (r.v && r.v[v]) || (r.base && r.base.length ? r.base : null);
  }
  function toStock(a, q) { return a.use ? q / a.use.n : q; }
  function deplete() { return []; }
  const PL = { 'pièce': 'pièces', botte: 'bottes', brique: 'briques', bouteille: 'bouteilles', sac: 'sacs', casier: 'casiers', carton: 'cartons', pack: 'packs', bidon: 'bidons' };
  const unitPl = (u, v) => v >= 2 && PL[u] ? PL[u] : u;
  function fmtN(n) { const x = Math.round(Math.abs(n) * 100) / 100; return String(x).replace('.', ','); }
  function qtyText(a, q) { return (q < 0 ? '−' : '') + fmtN(Math.abs(q)) + ' ' + unitPl(a.unit, Math.abs(q)); }
  const embed = true;
  const param = k => { const m = location.search.match(new RegExp('[?&]' + k + '=([^&]+)')); return m ? decodeURIComponent(m[1]) : null; };

  restore(); rebuild(); applyRefs(S);
  if (!anon) { connect(); pump(); }
  return {
    read, update, ensure, reset: read, sub, beat() {}, alive() { return true; }, embed, param,
    recipeOf, toStock, deplete, qtyText, fmtN, r3, unitPl,
    me: () => me, online: () => online, onStatus: f => { statusSubs.push(f); }, call, login, logout, toast, refetch,
    pending: () => queue.length
  };
})();
