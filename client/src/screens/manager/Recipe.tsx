// Fiche technique: what one sale of a dish or drink takes from stock, per size when the size sets the price.
import { fmt } from '../../lib/format';
import { recipeCost, useStock, type Ing } from '../../lib/stock';
import { ArtSelect } from '../stock/Stock';
import { Btn, Icon, TextInput } from '../../ui/ui';
import type { Dest } from '../../lib/types';

export type RecipeRow = { art: string; q: string };
/** rows for the base recipe ('base') or for each choice of the size group (under the choice's key) */
export type RecipeDraft = Record<string, RecipeRow[]>;

const toNum = (s: string) => { const v = parseFloat(String(s || '').replace(',', '.')); return Number.isFinite(v) ? v : 0; };
export const rowsToIngs = (rows: RecipeRow[] | undefined): Ing[] => (rows || []).filter(r => r.art && toNum(r.q) > 0).map(r => [r.art, Math.round(toNum(r.q) * 1000) / 1000]);
export const ingsToRows = (ings: Ing[] | undefined): RecipeRow[] => (ings || []).map(([art, q]) => ({ art, q: String(q).replace('.', ',') }));

export function RecipeEditor({ variants, base, value, onChange, dest }: { variants: { key: string; label: string; price: number }[] | null; base: number; value: RecipeDraft; onChange: (v: RecipeDraft) => void; dest: Dest }) {
  const { data, error } = useStock();
  const arts = data?.arts || [];
  const blocks: [string, string, number][] = variants ? variants.map((v, i) => [v.key, v.label || 'Choix ' + (i + 1), v.price || 0]) : [['base', 'Pour une vente', base]];
  const where = dest === 'bar' ? 'du bar' : 'de la cuisine';
  const set = (k: string, rows: RecipeRow[]) => onChange({ ...value, [k]: rows });

  return (
    <div className="dish-groups recipe">
      <div className="kv"><span className="section-label">Fiche technique · stock</span><span className="faint small">Sort du stock {where} quand c’est prêt</span></div>
      {!data && <span className="faint small">{error || 'Chargement du stock…'}</span>}
      {data && !arts.some(a => a.active) && (
        <div className="recipe-empty"><Icon name="inventory_2" /><span>Créez d’abord vos articles dans <b>Stock</b> (bières, poulets, spiritueux…) : vous pourrez ensuite dire ici ce que chaque vente consomme.</span></div>
      )}
      {data && arts.some(a => a.active) && blocks.map(([k, label, price]) => {
        const rows = value[k] || [];
        const cost = recipeCost(rowsToIngs(rows), arts);
        return (
          <div key={k} className="dish-group recipe-block">
            <div className="recipe-head">
              <b>{label}</b>
              {cost > 0 && <span className="muted small tnum">Coût matière {fmt(cost)} F{price ? ' · ' + Math.round((cost / price) * 100) + ' % du prix' : ''}</span>}
            </div>
            {rows.map((r, i) => {
              const a = arts.find(x => x.id === r.art);
              return (
                <div key={i} className="recipe-row">
                  <ArtSelect size="sm" label="Article du stock" value={r.art} onChange={id => set(k, rows.map((x, j) => (j === i ? { ...x, art: id } : x)))} />
                  <div className="input-suffix sm recipe-q"><TextInput size="sm" inputMode="decimal" value={r.q} placeholder="Qté" onChange={e => { const v = e.target.value.replace(/[^\d.,]/g, ''); set(k, rows.map((x, j) => (j === i ? { ...x, q: v } : x))); }} /><span>{a ? (a.use ? 'cl' : a.unit) : ''}</span></div>
                  <button type="button" className="icon-btn plain" aria-label="Retirer l’ingrédient" onClick={() => set(k, rows.filter((_, j) => j !== i))}><Icon name="close" /></button>
                </div>
              );
            })}
            <Btn variant="ghost" size="sm" icon="add" onClick={() => set(k, rows.concat([{ art: '', q: '' }]))}>{rows.length ? 'Ajouter un ingrédient' : 'Relier au stock'}</Btn>
          </div>
        );
      })}
      {data && arts.some(a => a.active) && <span className="faint small">Quantités en cl pour ce qui se sert au verre (4 pour un verre de whisky), sinon dans l’unité de l’article (0,5 pour un demi-poulet). Les articles « compté à l’inventaire » ne sortent qu’au comptage.</span>}
    </div>
  );
}
