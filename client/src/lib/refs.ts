// Reference data every screen reads, derived from the shared state: menu, floor plan, team.
import type { Category, Dest, Floor, Item, Shape, Staff, State, TableDef } from './types';

export interface PlacedTable { id: string; zone: string; seats: number; shape: Shape; w: number; h: number; x: number; y: number }

// table shapes and sizes from the prototype floor plan
export const SHAPES: Record<Shape, [number, number]> = { round: [92, 92], square: [104, 104], rect: [156, 100], big: [150, 150] };
const COLS = 5, CX0 = 100, DX = 173, CY0 = 96, DY = 190;

/** tables with a position keep it; the others take the first free slot of a 5-column grid in their zone */
export function layout(floor: Floor | null | undefined): { zones: { id: string; name: string }[]; tables: PlacedTable[] } {
  const zones = (floor?.zones || []).map(z => ({ id: z.id, name: z.name }));
  const all: TableDef[] = floor?.tables || [];
  const placed: Record<string, { x: number; y: number; w: number; h: number }[]> = {};
  const shapeOf = (t: TableDef): Shape => (t.shape && SHAPES[t.shape] ? t.shape : 'square');
  for (const t of all) {
    if (Number.isFinite(t.x) && Number.isFinite(t.y)) {
      const [w, h] = SHAPES[shapeOf(t)];
      (placed[t.zone] ||= []).push({ x: t.x!, y: t.y!, w, h });
    }
  }
  const free = (zone: string, w: number, h: number) => {
    const taken = (placed[zone] ||= []);
    for (let i = 0; ; i++) {
      const x = CX0 + (i % COLS) * DX - w / 2, y = CY0 + Math.floor(i / COLS) * DY - h / 2;
      if (!taken.some(b => x < b.x + b.w + 12 && b.x < x + w + 12 && y < b.y + b.h + 12 && b.y < y + h + 12)) { const p = { x, y, w, h }; taken.push(p); return p; }
    }
  };
  const tables = all.map(t => {
    const shape = shapeOf(t), [w, h] = SHAPES[shape];
    const p = Number.isFinite(t.x) && Number.isFinite(t.y) ? { x: t.x!, y: t.y! } : free(t.zone, w, h);
    return { id: t.id, zone: t.zone, seats: Number(t.seats) || 2, shape, w, h, x: p.x, y: p.y };
  });
  return { zones, tables };
}

export const ACCESS: Record<string, string> = { tablette: 'Tablette serveur', cuisine: 'Écran cuisine', bar: 'Écran bar', caisse: 'Caisse', stock: 'Stock', admin: 'Back-office' };
export const PERMS: Record<string, string> = {
  remise: 'Accorder remises et offerts', annul: 'Annuler un article sans validation', modif: 'Modifier la commande d’un autre serveur',
  tiroir: 'Faire une sortie de caisse', rapports: 'Voir ventes et rapports', stockAdj: 'Ajuster le stock et valider les inventaires',
};
/** what the back-office offers today: reports and cash-outs come later, so their switches are not shown (values are kept) */
export const SHOWN_ACCESS = ['tablette', 'cuisine', 'bar', 'caisse', 'stock', 'admin'];
export const SHOWN_PERMS = ['remise', 'annul', 'modif', 'stockAdj'];
export const ROLES: Record<string, [string[], string[]]> = {
  'Serveur': [['tablette'], []], 'Serveuse': [['tablette'], []], 'Barman': [['bar'], []], 'Responsable bar': [['bar'], []],
  'Cuisinier': [['cuisine'], []], 'Aide-cuisinière': [['cuisine'], []], 'Responsable cuisine': [['cuisine'], []],
  'Caissière': [['caisse'], ['tiroir']], 'Caissier': [['caisse'], ['tiroir']], 'Magasinier': [['stock'], ['stockAdj']], 'Livreur': [[], []],
  'Gérant': [Object.keys(ACCESS), Object.keys(PERMS)],
};
export const NOTES: Record<Dest, string[]> = {
  cuisine: ['Sans piment', 'Piment à part', 'Bien cuit', 'Peu de sel', 'Sans oignon', 'Sauce à part'],
  bar: ['Bien glacé', 'Pas glacé', 'Sans glaçons', 'Avec paille'],
};

export interface Refs {
  cats: Category[];
  /** items on sale */
  items: Item[];
  /** every item, hidden ones included */
  allItems: Item[];
  byId: Record<string, Item>;
  destOf: (catId: string) => Dest;
  zones: { id: string; name: string }[];
  tables: PlacedTable[];
  team: Staff[];
  /** everyone who can use the tablet */
  waiters: Staff[];
  person: (id: string | null | undefined) => Staff | null;
  zoneOfTable: (tid: string) => string;
}

let memo: { carte: unknown; floorJ: string; staffJ: string; refs: Refs } | null = null;

export function refsOf(s: State): Refs {
  const floorJ = JSON.stringify(s.floor || null), staffJ = JSON.stringify(s.staff || []);
  if (memo && memo.carte === s.carte && memo.floorJ === floorJ && memo.staffJ === staffJ) return memo.refs;
  const cats = (s.carte?.cats || []).map(c => ({ ...c, dest: c.dest === 'bar' ? 'bar' as const : 'cuisine' as const }));
  const allItems = (s.carte?.items || []).filter(i => !i.removed).map(i => ({ ...i, groups: i.groups || [] }));
  const items = allItems.filter(i => i.active !== false);
  const byId: Record<string, Item> = {};
  for (const i of s.carte?.items || []) byId[i.id] = { ...i, groups: i.groups || [] };
  const destByCat: Record<string, Dest> = {};
  for (const c of cats) destByCat[c.id] = c.dest;
  const fl = layout(s.floor);
  const team = (s.staff || []).slice();
  const waiters = team.filter(m => (m.access || []).includes('tablette'));
  const refs: Refs = {
    cats, items, allItems, byId, destOf: id => destByCat[id] || 'cuisine', zones: fl.zones, tables: fl.tables, team, waiters,
    person: id => (id ? team.find(p => p.id === id) || null : null),
    zoneOfTable: tid => { const t = fl.tables.find(x => x.id === tid) || fl.tables.find(x => x.id === tid.replace(/-[B-Z]$/, '')); const z = t && fl.zones.find(z => z.id === t.zone); return z ? z.name : ''; },
  };
  memo = { carte: s.carte, floorJ, staffJ, refs };
  return refs;
}

/** the label of an order everywhere: "Table E4", "À emporter A-003" */
export const orderTitle = (tid: string, o?: { kind?: string } | null): string =>
  o && o.kind === 'take' ? 'À emporter ' + tid : o && o.kind === 'deliv' ? 'Livraison ' + tid : 'Table ' + tid;
