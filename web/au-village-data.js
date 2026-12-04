// Au Village · reference data for the screens, built from the server snapshot (no demo data).
window.AV = (function () {
  const snap = window.__AV_SNAPSHOT || { data: {} };
  const d = snap.data || {};

  const short = n => { const p = String(n || '').trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); };
  const ini = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();

  // table shapes and sizes from the prototype floor plan
  const S = { round: [92, 92], square: [104, 104], rect: [156, 100], big: [150, 150] };
  const COLS = 5, CX0 = 100, DX = 173, CY0 = 96, DY = 190;
  function layout(floor) {
    const zones = ((floor && floor.zones) || []).map(z => ({ id: z.id, name: z.name }));
    const all = (floor && floor.tables) || [], placed = {};
    const box = t => { const [w, h] = S[S[t.shape] ? t.shape : 'square']; return { w, h }; };
    // tables with a position keep it; the others take the first free slot of a 5-column grid in their zone
    all.forEach(t => { if (Number.isFinite(t.x) && Number.isFinite(t.y)) (placed[t.zone] = placed[t.zone] || []).push(Object.assign({ x: t.x, y: t.y }, box(t))); });
    const free = (zone, w, h) => {
      const taken = placed[zone] = placed[zone] || [];
      for (let i = 0; ; i++) {
        const x = CX0 + (i % COLS) * DX - w / 2, y = CY0 + Math.floor(i / COLS) * DY - h / 2;
        if (!taken.some(b => x < b.x + b.w + 12 && b.x < x + w + 12 && y < b.y + b.h + 12 && b.y < y + h + 12)) { const p = { x, y, w, h }; taken.push(p); return p; }
      }
    };
    const tables = all.map(t => {
      const shape = S[t.shape] ? t.shape : 'square', [w, h] = S[shape];
      const p = Number.isFinite(t.x) && Number.isFinite(t.y) ? { x: t.x, y: t.y } : free(t.zone, w, h);
      return { id: t.id, zone: t.zone, seats: Number(t.seats) || 2, shape, w, h, x: p.x, y: p.y };
    });
    return { zones, tables };
  }

  const access = { tablette: 'Tablette serveur', cuisine: 'Écran cuisine', bar: 'Écran bar', caisse: 'Caisse', stock: 'Stock', admin: 'Back-office' };
  const perms = { remise: 'Accorder remises et offerts', annul: 'Annuler un article sans validation', modif: 'Modifier la commande d’un autre serveur', tiroir: 'Faire une sortie de caisse', rapports: 'Voir ventes et rapports', stockAdj: 'Ajuster le stock et valider les inventaires' };
  const roles = { 'Serveur': [['tablette'], []], 'Serveuse': [['tablette'], []], 'Barman': [['bar'], []], 'Responsable bar': [['bar'], []], 'Cuisinier': [['cuisine'], []], 'Aide-cuisinière': [['cuisine'], []],
    'Responsable cuisine': [['cuisine'], []], 'Caissière': [['caisse'], ['tiroir']], 'Caissier': [['caisse'], ['tiroir']], 'Magasinier': [[], []], 'Livreur': [[], []], 'Gérant': [Object.keys(access), Object.keys(perms)] };
  const notes = {
    cuisine: ['Sans piment', 'Piment à part', 'Bien cuit', 'Peu de sel', 'Sans oignon', 'Sauce à part'],
    bar: ['Bien glacé', 'Pas glacé', 'Sans glaçons', 'Avec paille']
  };

  const carte = d.carte || { cats: [], items: [] };
  const cats = (carte.cats || []).map(c => Object.assign({}, c));
  const allItems = (carte.items || []).map(i => Object.assign({ groups: [] }, i));
  const items = allItems.filter(i => i.active !== false);
  const byId = {}, destByCat = {};
  allItems.forEach(i => { byId[i.id] = i; }); cats.forEach(c => { destByCat[c.id] = c.dest; });

  const team = (d.staff || []).map(m => Object.assign({}, m));
  // waiters shown on the tablet and in the cashier: everyone who can use the tablet
  const staff = team.filter(m => (m.access || []).includes('tablette'));
  const fl = layout(d.floor);
  // what the customer pays for an order: lines sent, delivery fee, minus the discount (same rule as the server)
  const discountOf = o => (o && o.discount && o.discount.amount) || 0;
  const billTotal = o => !o ? 0 : Math.max(0, (o.lines || []).filter(l => l.status !== 'draft' && l.status !== 'cancelled').reduce((a, l) => a + l.qty * l.unit, 0) + (o.fee || 0) - discountOf(o));

  return {
    staff, team, zones: fl.zones, tables: fl.tables, cats, items, allItems, notes, roles, access, perms, short, ini, layout,
    byId, destByCat, initial: {}, resa: {}, billTotal, discountOf,
    history: () => [], todayClosed: () => [], schedule: () => ({ week: [], next: [] }),
    locs: [{ id: 'mag', name: 'Magasin' }, { id: 'bar', name: 'Bar' }, { id: 'cui', name: 'Cuisine' }], stockCats: [], suppliers: [],
    stockSeed: () => [], carteSeed: () => JSON.parse(JSON.stringify(carte)),
    _carteRev: d.carteRev
  };
})();
