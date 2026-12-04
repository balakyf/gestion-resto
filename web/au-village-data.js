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
    const perZone = {};
    const tables = ((floor && floor.tables) || []).map(t => {
      const shape = S[t.shape] ? t.shape : 'square', [w, h] = S[shape], i = (perZone[t.zone] = (perZone[t.zone] || 0) + 1) - 1;
      const cx = Number.isFinite(t.x) ? t.x + w / 2 : CX0 + (i % COLS) * DX, cy = Number.isFinite(t.y) ? t.y + h / 2 : CY0 + Math.floor(i / COLS) * DY;
      return { id: t.id, zone: t.zone, seats: Number(t.seats) || 2, shape, w, h, x: cx - w / 2, y: cy - h / 2 };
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

  return {
    staff, team, zones: fl.zones, tables: fl.tables, cats, items, allItems, notes, roles, access, perms, short, ini, layout,
    byId, destByCat, initial: {}, resa: {},
    history: () => [], todayClosed: () => [], schedule: () => ({ week: [], next: [] }),
    locs: [{ id: 'mag', name: 'Magasin' }, { id: 'bar', name: 'Bar' }, { id: 'cui', name: 'Cuisine' }], stockCats: [], suppliers: [],
    stockSeed: () => [], carteSeed: () => JSON.parse(JSON.stringify(carte)),
    _carteRev: d.carteRev
  };
})();
