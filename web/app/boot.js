// Au Village · screen boot: sign-in gate, server snapshot, then the prototype runtime.
(function () {
  const me = document.currentScript;
  const screen = me.dataset.screen;
  const station = /[?&]station=bar/.test(location.search) ? 'bar' : 'cuisine';
  const need = { tablette: 'tablette', cuisine: station, caisse: 'caisse', manager: 'admin' }[screen];
  const label = { tablette: 'la tablette serveur', cuisine: station === 'bar' ? 'l’écran bar' : 'l’écran cuisine', caisse: 'la caisse', manager: 'le back-office' }[screen];

  // React and Babel come from this server, never from a CDN.
  window.__resources = Object.assign(window.__resources || {}, {
    'https://unpkg.com/react@18.3.1/umd/react.production.min.js': '/vendor/react.production.min.js',
    'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js': '/vendor/react-dom.production.min.js',
    'https://unpkg.com/@babel/standalone@7.29.0/babel.min.js': '/vendor/babel.min.js'
  });

  // Hide the raw template (<x-dc>) at once: support.js hides it too, but only once it runs, which is last.
  // Until the runtime swaps <x-dc> for the real screen, show a plain loading line on the app's background.
  const early = document.createElement('style');
  early.textContent = 'x-dc{display:none!important}body:has(x-dc){background:#E7E5E1}' +
    "body:has(x-dc)::before{content:'Chargement…';position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font:500 16px/1 Geist,system-ui,sans-serif;color:#8E918D}";
  document.head.appendChild(early);

  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/app/boot.css'; document.head.appendChild(css);
  const fonts = document.createElement('link'); fonts.rel = 'stylesheet'; fonts.href = '/vendor/fonts.css'; document.head.appendChild(fonts);

  // Start every download now, side by side with the sign-in check. Without this each file waits for the one
  // before it (state, data, bus, support, React, fonts): on a slow connection that is one round trip per file.
  // The scripts still run in order below; they are just already downloaded by then.
  [['/au-village-data.js', 'script'], ['/au-village-bus.js', 'script'], ['/support.js', 'script'],
   ['/vendor/react.production.min.js', 'script'], ['/vendor/react-dom.production.min.js', 'script'],
   ['/vendor/geist-latin.woff2', 'font'], ['/vendor/material-symbols-rounded.woff2', 'font']].forEach(([href, as]) => {
    const l = document.createElement('link'); l.rel = 'preload'; l.as = as; l.href = href;
    if (as === 'font') { l.type = 'font/woff2'; l.crossOrigin = 'anonymous'; }
    document.head.appendChild(l);
  });

  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('chargement ' + src)); document.head.appendChild(s); });
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await r.json(); } catch (e) { /* empty */ }
    return { status: r.status, data };
  };
  window.AVApi = api;

  function panel(html) {
    let el = document.getElementById('av-login');
    if (!el) { el = document.createElement('div'); el.id = 'av-login'; document.body.appendChild(el); }
    el.innerHTML = '<div class="av-card"><div class="av-brand">Au Village</div>' + html + '</div>';
    return el;
  }

  function showLogin(msg) {
    const el = panel('<div class="av-sub">Connexion à ' + label + '</div>' +
      '<label>Identifiant<input id="av-login-user" autocomplete="username" autocapitalize="none"></label>' +
      '<label>Mot de passe<input id="av-login-pass" type="password" autocomplete="current-password"></label>' +
      '<div id="av-login-err">' + (msg || '') + '</div>' +
      '<button id="av-login-go">Se connecter</button>' +
      '<div class="av-hint">Mot de passe oublié ? Adressez-vous au manager.</div>');
    const go = async () => {
      const err = el.querySelector('#av-login-err'); err.textContent = '';
      const r = await api('POST', '/api/auth/login', { user: el.querySelector('#av-login-user').value, password: el.querySelector('#av-login-pass').value }).catch(() => ({ status: 0, data: null }));
      if (r.status === 200) { el.remove(); start(); return; }
      err.textContent = (r.data && r.data.error) || 'Serveur injoignable, vérifiez le réseau';
    };
    el.querySelector('#av-login-go').onclick = go;
    el.querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    el.querySelector('#av-login-user').focus();
  }

  function showDenied(user) {
    const el = panel('<div class="av-sub">' + user.name + ' n’a pas accès à ' + label + '.</div>' +
      '<div id="av-login-err">Accès non autorisé à cet écran</div><button id="av-login-go">Changer de compte</button>');
    el.querySelector('#av-login-go').onclick = async () => { await api('POST', '/api/auth/logout'); showLogin(); };
  }

  function showDown() {
    const el = panel('<div class="av-sub">Le serveur ne répond pas.</div><div id="av-login-err">Vérifiez le Wi-Fi et Internet, puis réessayez.</div><button id="av-login-go">Réessayer</button>');
    el.querySelector('#av-login-go').onclick = () => { el.remove(); start(); };
  }

  async function start() {
    let r;
    try { r = await api('GET', '/api/state'); } catch (e) { return showDown(); }
    if (r.status === 401) {
      // the tablet has its own sign-in screen; it boots with an empty service until someone signs in
      if (screen === 'tablette') { window.__AV_SNAPSHOT = null; return boot(); }
      return showLogin();
    }
    if (r.status !== 200) return showDown();
    if (!r.data.me.access.includes(need)) return showDenied(r.data.me);
    window.__AV_SNAPSHOT = r.data;
    boot();
  }

  let booted = false;
  async function boot() {
    if (booted) return location.reload();
    booted = true;
    window.AV_SCREEN = screen;
    await loadScript('/au-village-data.js');
    await loadScript('/au-village-bus.js');
    await loadScript('/support.js');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
