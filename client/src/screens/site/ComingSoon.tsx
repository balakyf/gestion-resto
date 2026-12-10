// The page shown at the main address while the website is not finished. The real website stays reachable at
// /apercu so the owner can keep checking it. To open the website to everyone, change the '/' line in app/App.tsx.
import { useEffect } from 'react';
import { PLACE } from './content';

const FONTS = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Kaushan+Script&family=Figtree:wght@400;500&display=swap';

const CSS = `
.soon { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 32px 20px; box-sizing: border-box;
  background: #fbf6ec; color: #1b231d; font-family: 'Figtree', system-ui, sans-serif; text-align: center; -webkit-font-smoothing: antialiased; }
.soon-box { max-width: 520px; display: flex; flex-direction: column; align-items: center; gap: 18px; }
.soon-logo { width: 112px; height: 112px; border-radius: 50%; object-fit: cover; box-shadow: 0 6px 24px #1b231d22; }
.soon-script { font-family: 'Kaushan Script', cursive; color: #c0561f; font-size: 22px; }
.soon h1 { margin: 0; font-family: 'Cormorant Garamond', Georgia, serif; font-weight: 700; font-size: clamp(40px, 9vw, 64px); line-height: 1; color: #1f4a2b; }
.soon p { margin: 0; font-size: 17px; line-height: 1.55; color: #5b625c; }
.soon-line { width: 56px; height: 3px; border-radius: 2px; background: #d9a43a; }
.soon-addr { font-size: 15px; color: #1b231d; }
`;

export default function ComingSoon() {
  useEffect(() => {
    document.title = 'Au Village · Bientôt en ligne';
    if (!document.querySelector('link[data-soon-fonts]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = FONTS;
      l.dataset.soonFonts = '1';
      document.head.appendChild(l);
    }
  }, []);
  return (
    <main className="soon">
      <style>{CSS}</style>
      <div className="soon-box">
        <img className="soon-logo" src="/logo.jpg" alt="Au Village" />
        <span className="soon-script">Le goût authentique</span>
        <h1>Bientôt en ligne</h1>
        <div className="soon-line" />
        <p>Notre site arrive très bientôt : la carte, la commande en livraison et les réservations.</p>
        <p>En attendant, nous vous accueillons avec plaisir au restaurant.</p>
        <span className="soon-addr">Au Village · {PLACE.address.join(', ')}</span>
      </div>
    </main>
  );
}
