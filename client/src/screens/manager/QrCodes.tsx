// One QR code per table: the customer scans it to read the menu, order, call a waiter or ask for the bill.
// Each link carries a key signed by the server, so it only works for its own table.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../lib/api';
import { printHtml } from '../../lib/print';
import { Btn, Empty, Icon, Sheet } from '../../ui/ui';

interface Link { table: string; zone: string; path: string; url: string; svg: string }
const esc = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function QrCodesSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      const r = await api('GET', '/api/qr/links');
      if (r.status !== 200 || !r.data) { if (live) setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez'); return; }
      const out: Link[] = [];
      for (const l of r.data.links as Omit<Link, 'url' | 'svg'>[]) {
        const url = location.origin + l.path;
        out.push({ ...l, url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) });
      }
      if (live) setLinks(out);
    })();
    return () => { live = false; };
  }, []);
  const card = (l: Link) => '<div class="c b">' + esc(name.toUpperCase()) + '</div><div class="c huge">TABLE ' + esc(l.table) + '</div>' + (l.zone ? '<div class="c">' + esc(l.zone) + '</div>' : '')
    + '<div class="qr-img">' + l.svg + '</div><div class="c b">Scannez pour voir la carte et commander</div><div class="c">Appeler un serveur · Demander l’addition</div>';
  const print = (list: Link[]) => printHtml(list.map((l, i) => '<div' + (i < list.length - 1 ? ' class="pb"' : '') + '>' + card(l) + '</div>').join(''));
  return (
    <Sheet title="QR codes des tables" sub="À poser sur chaque table. Le client scanne le code avec son téléphone : il voit la carte, commande, appelle un serveur ou demande l’addition. Un serveur confirme chaque commande."
      onClose={onClose} width="xwide" foot={<><Btn variant="soft" size="lg" onClick={onClose}>Fermer</Btn><Btn variant="primary" size="lg" icon="print" disabled={!links?.length} onClick={() => links && print(links)}>Tout imprimer</Btn></>}>
      {err && <Empty icon="error" title="QR codes indisponibles">{err}</Empty>}
      {!err && !links && <div className="loading" style={{ minHeight: 200 }}><div className="spinner" /></div>}
      {links && !links.length && <Empty icon="table_restaurant" title="Aucune table">Ajoutez des tables : chacune reçoit son QR code.</Empty>}
      {links && links.length > 0 && (
        <div className="qr-codes">
          {links.map(l => (
            <div key={l.table} className="qr-code-card">
              <b>Table {l.table}</b><span className="faint">{l.zone}</span>
              <span className="qr-code-img" dangerouslySetInnerHTML={{ __html: l.svg }} />
              <div className="row-gap">
                <Btn variant="soft" size="sm" icon="print" onClick={() => print([l])}>Imprimer</Btn>
                <a className="btn soft sm" href={l.url} target="_blank" rel="noreferrer"><Icon name="open_in_new" size={18} />Ouvrir</a>
              </div>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
