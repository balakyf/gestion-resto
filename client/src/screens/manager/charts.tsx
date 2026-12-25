// Stacked columns, kitchen at the base and bar on top: sales per hour on the dashboard, per day in the reports.
// MinuteChart: average waiting time of one station (page « Temps de service »).
import { useState } from 'react';
import { fmt, money } from '../../lib/format';
import { fmtMin } from '../../lib/times';
import { cx } from '../../ui/ui';

export interface StackCol { key: string | number; x: string; tip: string; cui: number; bar: number }

/** one column per entry, a tooltip per column and a table for screen readers; with many columns, every few x labels */
export function StackChart({ cols, caption, colLabel, empty }: { cols: StackCol[]; caption: string; colLabel: string; empty: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...cols.map(h => h.cui + h.bar));
  const step = niceStep(max);
  const top = max ? Math.ceil(max / step) * step : 3 * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const H = 190, gap = 2;
  const label = (n: number) => (n >= 1e6 ? String(Math.round(n / 1e5) / 10).replace('.', ',') + ' M' : n >= 1000 ? String(Math.round(n / 100) / 10).replace('.', ',') + ' k' : fmt(n));
  const peak = max ? cols.findIndex(h => h.cui + h.bar === max) : -1;
  const every = Math.max(1, Math.ceil(cols.length / 14));
  return (
    <div className={cx('hc', cols.length > 31 && 'dense')}>
      <div className="hc-plot" style={{ height: H + 24 }}>
        <div className="hc-axis">{ticks.slice().reverse().map(t => <span key={t} className="tnum">{label(t)}</span>)}</div>
        <div className="hc-area">
          <div className="hc-cols" style={{ height: H }}>
            {ticks.map(t => <i key={t} className="hc-grid" style={{ bottom: (t / top) * H }} />)}
            {cols.map((h, i) => {
              const tot = h.cui + h.bar, hc = (h.cui / top) * H, hb = (h.bar / top) * H;
              return (
                <div key={h.key} className={cx('hc-col', hover === i && 'on')} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={tot ? 0 : -1} aria-label={h.tip + ' : ' + money(tot)}>
                  {i === peak && tot > 0 && <span className="hc-val tnum" style={{ bottom: hc + hb + (h.bar && h.cui ? gap : 0) + 4 }}>{label(tot)}</span>}
                  <div className="hc-stack">
                    {h.bar > 0 && <i className={cx('bar', 'end')} style={{ height: Math.max(2, hb) }} />}
                    {h.bar > 0 && h.cui > 0 && <i className="gap" style={{ height: gap }} />}
                    {h.cui > 0 && <i className={cx('cui', !h.bar && 'end')} style={{ height: Math.max(2, hc) }} />}
                  </div>
                  {hover === i && tot > 0 && (
                    <div className={cx('hc-tip', i > cols.length / 2 && 'left')}>
                      <b>{h.tip}</b>
                      <span><i className="dot cui" />Cuisine<em className="tnum">{money(h.cui)}</em></span>
                      <span><i className="dot bar" />Bar<em className="tnum">{money(h.bar)}</em></span>
                      <span className="tot">Total<em className="tnum">{money(tot)}</em></span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="hc-x">{cols.map((h, i) => <span key={h.key} className="tnum">{i % every === 0 ? h.x : ''}</span>)}</div>
        </div>
      </div>
      {!max && <p className="hc-empty faint">{empty}</p>}
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead><tr><th>{colLabel}</th><th>Cuisine</th><th>Bar</th><th>Total</th></tr></thead>
        <tbody>{cols.map(h => <tr key={h.key}><td>{h.tip}</td><td>{money(h.cui)}</td><td>{money(h.bar)}</td><td>{money(h.cui + h.bar)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/** `avg` is null when nothing was measured: the place stays empty */
export interface MinuteCol { key: string | number; x: string; tip: string; avg: number | null; n: number; late: number }

/** average minutes of one station, one column per hour, weekday or date */
export function MinuteChart({ cols, dest, caption, colLabel }: { cols: MinuteCol[]; dest: 'cuisine' | 'bar'; caption: string; colLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...cols.map(c => c.avg || 0));
  const step = Math.max(1, niceStep(max)), top = Math.ceil(max / step) * step, H = 190;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const peak = cols.reduce((b, c, i) => (c.avg != null && (b < 0 || c.avg > (cols[b].avg || 0)) ? i : b), -1);
  const every = Math.max(1, Math.ceil(cols.length / 14));
  return (
    <div className={cx('hc', cols.length > 31 && 'dense')}>
      <div className="hc-plot" style={{ height: H + 24 }}>
        <div className="hc-axis">{ticks.slice().reverse().map(t => <span key={t} className="tnum">{String(t).replace('.', ',') + (t === top ? ' min' : '')}</span>)}</div>
        <div className="hc-area">
          <div className="hc-cols" style={{ height: H }}>
            {ticks.map(t => <i key={t} className="hc-grid" style={{ bottom: (t / top) * H }} />)}
            {cols.map((c, i) => {
              const h = ((c.avg || 0) / top) * H;
              return (
                <div key={c.key} className={cx('hc-col', hover === i && 'on')} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={c.avg != null ? 0 : -1} aria-label={c.tip + ' : ' + fmtMin(c.avg)}>
                  {i === peak && <span className="hc-val tnum" style={{ bottom: h + 4 }}>{fmtMin(c.avg)}</span>}
                  {c.avg != null && <div className="hc-stack"><i className={cx(dest === 'bar' ? 'bar' : 'cui', 'end')} style={{ height: Math.max(2, h) }} /></div>}
                  {hover === i && c.avg != null && (
                    <div className={cx('hc-tip', i > cols.length / 2 && 'left')}>
                      <b>{c.tip}</b>
                      <span>Temps moyen<em className="tnum">{fmtMin(c.avg)}</em></span>
                      <span>{dest === 'bar' ? 'Boissons' : 'Plats'}<em className="tnum">{c.n}</em></span>
                      <span>En retard<em className="tnum">{c.late}</em></span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className={cx('hc-x', cols.length > 8 && 'many')}>{cols.map((c, i) => <span key={c.key} className="tnum">{i % every === 0 ? c.x : ''}</span>)}</div>
        </div>
      </div>
      {/* the box is hidden, not the table: a table keeps its width and would widen a phone page */}
      <div className="sr-only"><table>
        <caption>{caption}</caption>
        <thead><tr><th>{colLabel}</th><th>Temps moyen</th><th>Nombre</th><th>En retard</th></tr></thead>
        <tbody>{cols.map(c => <tr key={c.key}><td>{c.tip}</td><td>{fmtMin(c.avg)}</td><td>{c.n}</td><td>{c.late}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

function niceStep(max: number): number {
  if (!max) return 10000;
  const raw = max / 3, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
