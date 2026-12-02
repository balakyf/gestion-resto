
window.AVBus = (function () {
  const KEY = 'au-village-live-v1', HB = 'au-village-hb-v1', V = 5, subs = [];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const notify = () => { const s = read(); if (s) { applyCarte(s); subs.forEach(f => { try { f(s); } catch (e) { console.error(e); } }); } };
  window.addEventListener('storage', e => { if (e.key === KEY) notify(); });
  function save(s) { s.rev = (s.rev || 0) + 1; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { console.error('Stockage plein', e); } applyCarte(s); return s; }
  // fn receives a fresh copy of the shared state; mutate it and optionally return log events
  function update(fn) {
    let s = read(); if (!s || s.v !== V) s = buildSeed();
    const ev = fn(s);
    if (ev) { s.log = (s.log || []).concat((Array.isArray(ev) ? ev : [ev]).map(x => Object.assign({ at: Date.now() }, x))).slice(-300); }
    return save(s);
  }
  // the menu lives in the shared state; every screen keeps reading window.AV.items / AV.byId, refreshed in place
  function applyCarte(s) {
    const AV = window.AV; if (!AV || !s || !s.carte || AV._carteRev === s.carteRev) return;
    AV._carteRev = s.carteRev;
    AV.cats.length = 0; s.carte.cats.forEach(c => AV.cats.push(c));
    AV.items.length = 0; s.carte.items.filter(i => i.active !== false).forEach(i => AV.items.push(i));
    AV.allItems = s.carte.items;
    Object.keys(AV.byId).forEach(k => { delete AV.byId[k]; }); s.carte.items.forEach(i => { AV.byId[i.id] = i; });
    Object.keys(AV.destByCat).forEach(k => { delete AV.destByCat[k]; }); s.carte.cats.forEach(c => { AV.destByCat[c.id] = c.dest; });
    window.AV_PHOTOS = window.AV_PHOTOS || {}; s.carte.items.forEach(i => { if (i.photo) window.AV_PHOTOS[i.id] = { u: i.photo }; });
  }
  function buildSeed() {
    const AV = window.AV, now = Date.now(), items = {}, dest = {}, orders = {}, M = 60000, carte = AV.carteSeed ? AV.carteSeed() : { cats: JSON.parse(JSON.stringify(AV.cats)), items: JSON.parse(JSON.stringify(AV.items)) };
    carte.items.forEach(i => { items[i.id] = i; }); carte.cats.forEach(c => { dest[c.id] = c.dest; });
    let u = 0;
    Object.keys(AV.initial).forEach(tid => {
      const o = AV.initial[tid], sentAt = now - Math.max(1, o.ago - 2) * M;
      orders[tid] = { w: o.w || null, g: o.g, at: now - o.ago * M, ready: !!o.ready, bill: o.bill ? { mode: o.bill, at: now - (o.billAgo || 5) * M } : null,
        kind: o.kind || null, cust: o.cust || null, fee: o.fee || 0,
        lines: o.lines.map(l => { const it = items[l[0]]; u += 1; const st = l[2], req = st === 'cancelReq';
          return { uid: 's' + u, id: l[0], name: it.name, qty: l[1], status: st, detail: l[3] || '', unit: l[4] || it.price, note: l[5] || '', dest: dest[it.cat], round: 'r0', sentAt,
            acceptedAt: st !== 'sent' ? sentAt + M : null, readyAt: st === 'ready' || st === 'served' ? now - 3 * M : null,
            prev: req ? 'prep' : undefined, reason: l[6] || '', reqAt: req ? now - 3 * M : undefined }; }) };
    });
    const mv = (ago, type, art, qty, loc, by, ref, extra) => Object.assign({ id: 'mv' + (u += 1), at: now - ago * M, type, art, qty, loc, by, ref: ref || '' }, extra || {});
    const stock = {
      arts: AV.stockSeed ? AV.stockSeed() : [],
      moves: [
        mv(790, 'reception', 'citron', 100, 'mag', 'Kodjo A.', 'Marché'), mv(788, 'reception', 'menthe', 10, 'bar', 'Kodjo A.', 'Marché'),
        mv(310, 'transfert', 'pils65', 24, 'bar', 'Edem A.', 'TR-029', { from: 'mag' }), mv(310, 'transfert', 'flag65', 24, 'bar', 'Edem A.', 'TR-029', { from: 'mag' }), mv(310, 'transfert', 'jw', 2, 'bar', 'Edem A.', 'TR-029', { from: 'mag' }),
        mv(309, 'ecart', 'pils65', -1, 'bar', 'Edem A.', 'TR-029 · 23 reçues sur 24'),
        mv(170, 'envoi', 'pils65', -48, 'mag', 'Kodjo A.', 'TR-030'), mv(170, 'envoi', 'coca33', -24, 'mag', 'Kodjo A.', 'TR-030'),
        mv(95, 'repas', 'riz', -1.5, 'cui', 'Ama K.', 'Repas du personnel'), mv(95, 'repas', 'poulet', -1, 'cui', 'Ama K.', 'Repas du personnel'),
        mv(72, 'casse', 'guinness33', -1, 'bar', 'Edem A.', 'Bouteille tombée')
      ],
      transfers: [
        { id: 'TR-031', status: 'requested', at: now - 25 * M, by: 'Edem A.', to: 'bar', lines: [{ art: 'castel65', ask: 24 }, { art: 'youki_t33', ask: 24 }, { art: 'martell', ask: 1 }] },
        { id: 'TR-030', status: 'sent', at: now - 190 * M, by: 'Edem A.', to: 'bar', sentBy: 'Kodjo A.', sentAt: now - 170 * M, lines: [{ art: 'pils65', ask: 48, sent: 48 }, { art: 'coca33', ask: 24, sent: 24 }, { art: 'menthe', ask: 6, sent: 0 }] },
        { id: 'TR-029', status: 'received', at: now - 330 * M, by: 'Edem A.', to: 'bar', sentBy: 'Kodjo A.', sentAt: now - 320 * M, recvBy: 'Edem A.', recvAt: now - 310 * M, lines: [{ art: 'pils65', ask: 24, sent: 24, recv: 23 }, { art: 'flag65', ask: 24, sent: 24, recv: 24 }, { art: 'jw', ask: 2, sent: 2, recv: 2 }] }
      ],
      counts: [{ id: 'INV-1118', loc: 'bar', at: now - 20 * 60 * M, by: 'Edem A.', n: 34, gaps: 3, value: -5750 }],
      seq: { tr: 31, inv: 1118 }
    };
    return { v: V, orders, inbox: [], paid: [], log: [], menu: {}, staff: (AV.team || []).map(m => Object.assign({}, m)), carte, carteRev: 1, stock, seededAt: now };
  }
  function ensure() { let s = read(); if (!s || s.v !== V) s = save(buildSeed()); else applyCarte(s); return s; }
  function reset() { return save(buildSeed()); }
  function sub(f) { subs.push(f); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
  function beat(role) { let h = {}; try { h = JSON.parse(localStorage.getItem(HB) || '{}'); } catch (e) {} h[role] = Date.now(); localStorage.setItem(HB, JSON.stringify(h)); }
  function alive(role, ms) { try { const h = JSON.parse(localStorage.getItem(HB) || '{}'); return !!h[role] && Date.now() - h[role] < (ms || 8000); } catch (e) { return false; } }
  // stock helpers
  const r3 = n => Math.round(n * 1000) / 1000;
  function recipeOf(item, detail) {
    const r = item && item.recipe; if (!r) return null;
    const v = (detail || '').split(' · ')[0];
    return (r.v && r.v[v]) || (r.base && r.base.length ? r.base : null);
  }
  function toStock(a, q) { return a.use ? q / a.use.n : q; }
  // sale: take each line's recipe out of the station's stock, log a movement per article
  function deplete(sh, lines, loc, who, ref) {
    const st = sh.stock; if (!st || !sh.carte) return [];
    const out = [], now = Date.now();
    lines.forEach(l => {
      const it = sh.carte.items.find(i => i.id === l.id), rec = recipeOf(it, l.detail); if (!rec) return;
      rec.forEach(([aid, q]) => {
        const a = st.arts.find(x => x.id === aid); if (!a) return;
        const n = r3(toStock(a, q) * l.qty); a.qty[loc] = r3((a.qty[loc] || 0) - n);
        st.moves.push({ id: 'mv' + now + Math.random().toString(36).slice(2, 6), at: now, type: 'vente', art: aid, qty: -n, loc, by: who, ref });
        out.push({ art: a, n });
      });
    });
    st.moves = st.moves.slice(-600);
    return out;
  }
  const PL = { 'pièce': 'pièces', botte: 'bottes', brique: 'briques', bouteille: 'bouteilles', sac: 'sacs', casier: 'casiers', carton: 'cartons', pack: 'packs', bidon: 'bidons' };
  const unitPl = (u, v) => v >= 2 && PL[u] ? PL[u] : u;
  function fmtN(n) { const x = Math.round(Math.abs(n) * 100) / 100; return String(x).replace('.', ','); }
  function qtyText(a, q) {
    const neg = q < -1e-6, v = Math.abs(q);
    if (a.use && a.use.unit === 'cl') { const b = Math.floor(v + 1e-6), r = Math.round((v - b) * a.use.n); return (neg ? '−' : '') + (b || !r ? b + ' ' + unitPl(a.unit, b) : '') + (r ? (b ? ' + ' : '') + r + ' cl' : ''); }
    if (a.buy && a.buy.unit === 'casier' && a.buy.n > 1 && Math.abs(v - Math.round(v)) < 1e-6) { const c = Math.floor(v / a.buy.n), r = Math.round(v - c * a.buy.n); return (neg ? '−' : '') + (c ? c + ' ' + unitPl('casier', c) : '') + (c && r ? ' + ' : '') + (r || !c ? r + ' ' + a.unit : ''); }
    return (neg ? '−' : '') + fmtN(v) + ' ' + unitPl(a.unit, v);
  }
  const embed = /[?&]embed=1/.test(location.search);
  const param = k => { const m = location.search.match(new RegExp('[?&]' + k + '=([^&]+)')); return m ? decodeURIComponent(m[1]) : null; };
  return { read, update, ensure, reset, sub, beat, alive, embed, param, recipeOf, toStock, deplete, qtyText, fmtN, r3, unitPl };
})();
