window.AV = (function () {
  const staff = [
    { id: 'kossi', user: 'kossi.a', name: 'Kossi Amegah', short: 'Kossi A.', ini: 'KA' },
    { id: 'afi', user: 'afi.d', name: 'Afi Dossou', short: 'Afi D.', ini: 'AD' },
    { id: 'komla', user: 'komla.m', name: 'Komla Mensah', short: 'Komla M.', ini: 'KM' },
    { id: 'yawa', user: 'yawa.k', name: 'Yawa Kpodar', short: 'Yawa K.', ini: 'YK' }
  ];
  const zones = [
    { id: 'esplanade', name: 'Esplanade' },
    { id: 'terrasse', name: 'Terrasse' },
    { id: 'paillote', name: 'Paillote' }
  ];
  const S = { round: [92, 92], square: [104, 104], rect: [156, 100], big: [150, 150] };
  const raw = [
    ['E1', 'esplanade', 2, 'round', 100, 96], ['E2', 'esplanade', 4, 'square', 270, 96], ['E3', 'esplanade', 4, 'square', 446, 96], ['E4', 'esplanade', 4, 'square', 622, 96], ['E5', 'esplanade', 2, 'round', 792, 96],
    ['E6', 'esplanade', 6, 'rect', 100, 286], ['E7', 'esplanade', 4, 'square', 270, 286], ['E8', 'esplanade', 6, 'rect', 446, 286], ['E9', 'esplanade', 4, 'square', 622, 286], ['E10', 'esplanade', 6, 'rect', 792, 286],
    ['E11', 'esplanade', 2, 'round', 100, 476], ['E12', 'esplanade', 4, 'square', 270, 476], ['E13', 'esplanade', 4, 'square', 446, 476], ['E14', 'esplanade', 4, 'square', 622, 476], ['E15', 'esplanade', 2, 'round', 792, 476],
    ['T1', 'terrasse', 4, 'square', 100, 170], ['T2', 'terrasse', 4, 'square', 270, 170], ['T3', 'terrasse', 6, 'rect', 446, 170], ['T4', 'terrasse', 4, 'square', 622, 170], ['T5', 'terrasse', 4, 'square', 792, 170],
    ['T6', 'terrasse', 2, 'round', 100, 400], ['T7', 'terrasse', 2, 'round', 270, 400], ['T8', 'terrasse', 4, 'square', 446, 400], ['T9', 'terrasse', 2, 'round', 622, 400], ['T10', 'terrasse', 2, 'round', 792, 400],
    ['P1', 'paillote', 8, 'big', 180, 160], ['P2', 'paillote', 8, 'big', 446, 160], ['P3', 'paillote', 6, 'big', 712, 160], ['P4', 'paillote', 8, 'big', 313, 400], ['P5', 'paillote', 6, 'big', 579, 400]
  ];
  const tables = raw.map(([id, zone, seats, shape, cx, cy]) => {
    const [w, h] = S[shape];
    return { id, zone, seats, shape, w, h, x: cx - w / 2, y: cy - h / 2 };
  });

  const cats = [
    { id: 'entrees', name: 'Entrées', dest: 'cuisine' },
    { id: 'plats', name: 'Plats du pays', dest: 'cuisine' },
    { id: 'grillades', name: 'Grillades', dest: 'cuisine' },
    { id: 'accomp', name: 'Accompagnements', dest: 'cuisine' },
    { id: 'desserts', name: 'Desserts', dest: 'cuisine' },
    { id: 'bieres', name: 'Bières', dest: 'bar' },
    { id: 'sucreries', name: 'Sucreries & eaux', dest: 'bar' },
    { id: 'spiritueux', name: 'Spiritueux', dest: 'bar' },
    { id: 'vins', name: 'Vins', dest: 'bar' },
    { id: 'cocktails', name: 'Cocktails', dest: 'bar' }
  ];

  // groups: variant = choice price replaces the item price; others add to it
  const G = {
    portionPoulet: { label: 'Portion', req: true, variant: true, choices: [['Demi', 4000], ['Entier', 7500]] },
    portionPintade: { label: 'Portion', req: true, variant: true, choices: [['Demie', 3500], ['Entière', 6500]] },
    taillePoisson: { label: 'Taille', req: true, variant: true, choices: [['Petit', 5000], ['Moyen', 6500], ['Grand', 8000]] },
    accomp: { label: 'Accompagnement', req: true, choices: [['Attiéké', 0], ['Alloco', 0], ['Frites', 0], ['Riz', 0], ['Akoumé', 0]] },
    viande: { label: 'Viande', req: true, choices: [['Poulet', 0], ['Bœuf', 0], ['Poisson fumé', 500]] },
    brochette: { label: 'Viande', req: true, choices: [['Bœuf', 0], ['Chèvre', 0], ['Mixte', 0]] },
    piment: { label: 'Piment', choices: [['Sans piment', 0], ['Piment doux', 0], ['Piment fort', 0]] },
    supp: { label: 'Suppléments', multi: true, choices: [['+ Alloco', 1000], ['+ Frites', 1000], ['+ Œuf', 300], ['+ Sauce oignon', 500]] },
    parfum: { label: 'Parfum', req: true, choices: [['Vanille', 0], ['Chocolat', 0], ['Coco', 0]] },
    mixer: { label: 'Servir avec', multi: true, choices: [['Glaçons', 0], ['+ Coca-Cola', 600], ['+ Eau gazeuse', 500], ['+ Tonic', 700]] },
    vin: { label: 'Format', req: true, variant: true, choices: [['Verre', 2000], ['Bouteille', 10000]] }
  };
  const taille = (g, m, p) => ({ label: 'Taille', req: true, variant: true, choices: [['Grand 65 cl', g], ['Moyen 50 cl', m], ['Petit 33 cl', p]] });
  const spirit = (a, b, c) => ({ label: 'Format', req: true, variant: true, choices: [['Verre 4 cl', a], ['Double 8 cl', b], ['Bouteille', c]] });

  const items = [
    { id: 'salade', cat: 'entrees', name: 'Salade composée', price: 2500 },
    { id: 'soupe', cat: 'entrees', name: 'Soupe de poisson', price: 3000, groups: ['piment'] },
    { id: 'avocat', cat: 'entrees', name: 'Avocat crevettes', price: 3500 },
    { id: 'samoussa', cat: 'entrees', name: 'Samoussas (6)', price: 2000 },
    { id: 'fufu', cat: 'plats', name: 'Foufou sauce arachide', price: 3500, groups: ['viande', 'piment'] },
    { id: 'akoume', cat: 'plats', name: 'Akoumé sauce adémè', price: 3000, groups: ['viande', 'piment'] },
    { id: 'pate_rouge', cat: 'plats', name: 'Pâte rouge au poulet', price: 3500, groups: ['piment'] },
    { id: 'ablo', cat: 'plats', name: 'Ablo poisson frit', price: 3500, groups: ['piment'] },
    { id: 'riz_gras', cat: 'plats', name: 'Riz gras au poulet', price: 3000, groups: ['piment'] },
    { id: 'gboma', cat: 'plats', name: 'Gboma dessi', price: 3000, groups: ['viande', 'piment'] },
    { id: 'poulet', cat: 'grillades', name: 'Poulet braisé', price: 4000, groups: ['portionPoulet', 'accomp', 'piment', 'supp'] },
    { id: 'poisson', cat: 'grillades', name: 'Poisson braisé (tilapia)', price: 5000, groups: ['taillePoisson', 'accomp', 'piment', 'supp'] },
    { id: 'pintade', cat: 'grillades', name: 'Pintade braisée', price: 3500, groups: ['portionPintade', 'accomp', 'piment'] },
    { id: 'brochettes', cat: 'grillades', name: 'Brochettes ×3', price: 2000, groups: ['brochette', 'piment'] },
    { id: 'porc', cat: 'grillades', name: 'Côtes de porc grillées', price: 4500, groups: ['accomp', 'piment'] },
    { id: 'attieke', cat: 'accomp', name: 'Attiéké', price: 1000 },
    { id: 'alloco', cat: 'accomp', name: 'Alloco', price: 1000 },
    { id: 'frites', cat: 'accomp', name: 'Frites', price: 1000 },
    { id: 'riz', cat: 'accomp', name: 'Riz blanc', price: 800 },
    { id: 'akoume_s', cat: 'accomp', name: 'Akoumé', price: 500 },
    { id: 'koliko', cat: 'accomp', name: 'Koliko', price: 1000 },
    { id: 'fruits', cat: 'desserts', name: 'Salade de fruits', price: 1500 },
    { id: 'glace', cat: 'desserts', name: 'Glace 2 boules', price: 2000, groups: ['parfum'] },
    { id: 'degue', cat: 'desserts', name: 'Dèguè', price: 1000 },
    { id: 'ananas', cat: 'desserts', name: 'Ananas frais', price: 1000 },
    { id: 'pils', cat: 'bieres', name: 'Pils', price: 600, groups: [taille(1000, 800, 600)] },
    { id: 'flag', cat: 'bieres', name: 'Flag', price: 600, groups: [taille(1000, 800, 600)] },
    { id: 'castel', cat: 'bieres', name: 'Castel', price: 600, groups: [taille(1000, 800, 600)] },
    { id: 'awooyo', cat: 'bieres', name: 'Awooyo', price: 700, groups: [taille(1200, 1000, 700)] },
    { id: 'guinness', cat: 'bieres', name: 'Guinness', price: 1000, groups: [taille(1500, 1200, 1000)] },
    { id: 'heineken', cat: 'bieres', name: 'Heineken 33 cl', price: 1500 },
    { id: 'coca', cat: 'sucreries', name: 'Coca-Cola', price: 600, groups: [taille(900, 700, 600)] },
    { id: 'fanta', cat: 'sucreries', name: 'Fanta', price: 600, groups: [taille(900, 700, 600)] },
    { id: 'sprite', cat: 'sucreries', name: 'Sprite', price: 600, groups: [taille(900, 700, 600)] },
    { id: 'youki_c', cat: 'sucreries', name: 'Youki Cocktail', price: 700, groups: [taille(1000, 800, 700)] },
    { id: 'youki_t', cat: 'sucreries', name: 'Youki Tonic', price: 700, groups: [taille(1000, 800, 700)] },
    { id: 'malta', cat: 'sucreries', name: 'Malta Guinness 33 cl', price: 800 },
    { id: 'bissap', cat: 'sucreries', name: 'Bissap maison', price: 800 },
    { id: 'gingembre', cat: 'sucreries', name: 'Gingembre maison', price: 800 },
    { id: 'eau50', cat: 'sucreries', name: 'Eau minérale 0,5 L', price: 500 },
    { id: 'eau150', cat: 'sucreries', name: 'Eau minérale 1,5 L', price: 1000 },
    { id: 'jw', cat: 'spiritueux', name: 'Johnnie Walker Black', price: 3500, groups: [spirit(3500, 6500, 45000), 'mixer'] },
    { id: 'jameson', cat: 'spiritueux', name: 'Jameson', price: 2500, groups: [spirit(2500, 4500, 30000), 'mixer'] },
    { id: 'chivas', cat: 'spiritueux', name: 'Chivas 12 ans', price: 4000, groups: [spirit(4000, 7500, 50000), 'mixer'] },
    { id: 'hennessy', cat: 'spiritueux', name: 'Hennessy VS', price: 4000, groups: [spirit(4000, 7500, 55000), 'mixer'] },
    { id: 'martell', cat: 'spiritueux', name: 'Martell VS', price: 3500, groups: [spirit(3500, 6500, 48000), 'mixer'] },
    { id: 'sodabi', cat: 'spiritueux', name: 'Sodabi', price: 500, groups: [{ label: 'Format', req: true, variant: true, choices: [['Verre', 500], ['Bouteille 50 cl', 3000]] }] },
    { id: 'rouge', cat: 'vins', name: 'Vin rouge maison', price: 2000, groups: ['vin'] },
    { id: 'blanc', cat: 'vins', name: 'Vin blanc maison', price: 2000, groups: ['vin'] },
    { id: 'rose', cat: 'vins', name: 'Rosé maison', price: 2000, groups: ['vin'] },
    { id: 'moet', cat: 'vins', name: 'Moët & Chandon 75 cl', price: 75000 },
    { id: 'mojito', cat: 'cocktails', name: 'Mojito', price: 4000 },
    { id: 'pina', cat: 'cocktails', name: 'Piña colada', price: 4500 },
    { id: 'caipi', cat: 'cocktails', name: 'Caïpirinha', price: 4000 },
    { id: 'village', cat: 'cocktails', name: 'Cocktail du Village', price: 4500 },
    { id: 'virgin', cat: 'cocktails', name: 'Virgin mojito', price: 3000 },
    { id: 'bissap_r', cat: 'cocktails', name: 'Bissap royal', price: 4000 }
  ];
  items.forEach(it => {
    it.groups = (it.groups || []).map(g => typeof g === 'string' ? G[g] : g);
  });

  const notes = {
    cuisine: ['Sans piment', 'Piment à part', 'Bien cuit', 'Peu de sel', 'Sans oignon', 'Sauce à part'],
    bar: ['Bien glacé', 'Pas glacé', 'Sans glaçons', 'Avec paille']
  };

  // demo service: [itemId, qty, status, detail, unit, note]
  const initial = {
    E2: { w: 'kossi', g: 4, ago: 38, ready: true, lines: [['poulet', 1, 'ready', 'Entier · Attiéké · Piment doux', 7500], ['brochettes', 2, 'ready', 'Bœuf'], ['pils', 3, 'served'], ['coca', 1, 'served']] },
    E7: { w: 'kossi', g: 2, ago: 14, lines: [['poisson', 1, 'prep', 'Moyen · Alloco · Piment fort', 6500, 'Bien cuit'], ['fufu', 1, 'cancelReq', 'Poulet', 0, '', 'Le client a changé d’avis'], ['flag', 2, 'served'], ['youki_c', 1, 'served']] },
    T3: { w: 'kossi', g: 6, ago: 72, bill: 'print', billAgo: 6, lines: [['poulet', 2, 'served', 'Entier · Frites', 7500], ['poisson', 1, 'served', 'Grand · Attiéké', 8000], ['pils', 6, 'served'], ['coca', 2, 'served'], ['jw', 2, 'served', 'Verre 4 cl · Glaçons', 3500]] },
    P4: { w: 'kossi', g: 7, ago: 51, lines: [['fufu', 3, 'served', 'Bœuf'], ['riz_gras', 2, 'served'], ['castel', 4, 'served'], ['malta', 3, 'served'], ['eau150', 1, 'served']] },
    E9: { w: 'afi', g: 4, ago: 25, lines: [['pintade', 1, 'prep', 'Entière · Alloco', 6500], ['guinness', 3, 'served'], ['fanta', 1, 'served'], ['malta', 2, 'sent']] },
    E4: { w: 'kossi', g: 2, ago: 55, bill: 'print', billAgo: 12, lines: [['ablo', 1, 'served'], ['gboma', 1, 'served', 'Bœuf'], ['flag', 2, 'served'], ['bissap', 1, 'served']] },
    'A-013': { w: null, g: 1, ago: 4, kind: 'take', cust: { name: 'Mme Koudawo', tel: '', when: 'dès que possible' }, bill: 'counter', billAgo: 4, lines: [['riz_gras', 2, 'served'], ['coca', 2, 'served']] },
    E12: { w: 'komla', g: 3, ago: 9, lines: [['akoume', 2, 'sent', 'Poisson fumé', 3500], ['awooyo', 3, 'cancelReq', '', 0, '', 'Erreur de saisie']] },
    E6: { w: 'yawa', g: 5, ago: 40, bill: 'print', billAgo: 1, lines: [['brochettes', 4, 'served', 'Mixte'], ['heineken', 5, 'served'], ['frites', 2, 'served']] },
    T1: { w: 'afi', g: 2, ago: 20, lines: [['mojito', 2, 'prep'], ['samoussa', 1, 'served'], ['caipi', 1, 'sent']] },
    T8: { w: 'yawa', g: 4, ago: 33, lines: [['porc', 2, 'prep', 'Alloco'], ['pils', 4, 'served']] },
    P1: { w: 'komla', g: 8, ago: 64, bill: 'tablet', billAgo: 3, lines: [['poulet', 3, 'served', 'Entier · Attiéké', 7500], ['hennessy', 1, 'served', 'Bouteille', 55000], ['coca', 6, 'served']] }
  };
  Object.keys(initial).forEach(k => initial[k].lines.forEach(l => {
    const it = items.find(i => i.id === l[0]), g = it && it.groups.find(x => x.label === 'Taille');
    if (g && !l[3]) { const c = it.cat === 'bieres' ? g.choices[0] : g.choices[2]; l[3] = c[0]; l[4] = c[1]; }
  }));
  const resa = {
    P2: { at: '20:30', name: 'Famille Agbeko', n: 8, tel: '90 12 34 56' },
    E14: { at: '21:00', name: 'M. Lawson', n: 4, tel: '91 45 78 02' }
  };
  function rng(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hash = s => s.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const destOf = id => cats.find(c => c.id === id).dest;
  const DAY = 86400000, H = 3600000, MIN = 60000;
  function mkOrder(r, start) {
    const t = pick(r, tables), g = 1 + Math.floor(r() * Math.min(8, t.seats + 1)), n = 2 + Math.floor(r() * 5), lines = [];
    for (let k = 0; k < n; k++) {
      const it = pick(r, items), d = destOf(it.cat); let unit = it.price, detail = '';
      const v = it.groups.find(x => x.variant);
      if (v) { const c = pick(r, v.choices); unit = c[1]; detail = c[0]; }
      lines.push({ name: it.name, detail, qty: 1 + Math.floor(r() * (d === 'bar' ? 4 : 2)), unit, dest: d, status: 'served' });
    }
    if (r() < 0.14) { const l = pick(r, lines); l.status = 'cancelled'; l.reason = pick(r, ['Erreur de saisie', 'Le client a changé d’avis', 'Article indisponible']); }
    return { table: t.id, zone: t.zone, g, at: start, end: start + (35 + Math.floor(r() * 80)) * MIN, lines };
  }
  function history(userId, now) {
    const r = rng(hash(userId)), days = [], today = new Date(now); today.setHours(0, 0, 0, 0);
    for (let d = 1; d < 30; d++) {
      const day = today.getTime() - d * DAY;
      if (new Date(day).getDay() === 1) continue;
      const n = 6 + Math.floor(r() * 7), orders = []; let t = day + 17.5 * H;
      for (let k = 0; k < n; k++) { t += (10 + Math.floor(r() * 30)) * MIN; orders.push(mkOrder(r, t)); }
      days.push({ date: day, orders });
    }
    return days;
  }
  function todayClosed(userId, now) {
    const r = rng(hash(userId) + 99), out = [];
    for (let k = 0; k < 5; k++) { const o = mkOrder(r, now - (300 - k * 42) * MIN); o.end = Math.min(o.end, now - (12 + k) * MIN); out.push(o); }
    return out;
  }
  function schedule(userId, now) {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const t0 = today.getTime(), dow = (today.getDay() + 6) % 7, monday = t0 - dow * DAY, r = rng(hash(userId) + 7), week = [], next = [];
    const zoneFor = () => pick(r, ['Esplanade', 'Terrasse', 'Paillote']);
    for (let i = 0; i < 7; i++) {
      const day = monday + i * DAY, off = new Date(day).getDay() === 1;
      const plan = off ? null : { start: day + 17 * H, end: day + 25 * H, zone: zoneFor() };
      let actual = null;
      if (plan && day < t0) actual = { in: plan.start - (2 + Math.floor(r() * 12)) * MIN, out: plan.end + Math.floor(r() * 25) * MIN };
      if (plan && day === t0 && now > plan.start - 6 * MIN) actual = { in: plan.start - 6 * MIN, out: null };
      week.push({ day, off, plan, actual });
    }
    for (let d = 1; next.length < 5 && d < 14; d++) {
      const day = t0 + d * DAY;
      if (new Date(day).getDay() === 1) continue;
      next.push({ day, start: day + 17 * H, end: day + 25 * H, zone: zoneFor() });
    }
    return { week, next };
  }
  // full team = accounts managed in the back office (seeded into the shared state)
  const access = { tablette: 'Tablette serveur', cuisine: 'Écran cuisine', bar: 'Écran bar', caisse: 'Caisse', stock: 'Stock', admin: 'Back-office' };
  const perms = { remise: 'Accorder remises et offerts', annul: 'Annuler un article sans validation', modif: 'Modifier la commande d’un autre serveur', tiroir: 'Faire une sortie de caisse', rapports: 'Voir ventes et rapports', stockAdj: 'Ajuster le stock et valider les inventaires' };
  const roles = { 'Serveur': [['tablette'], []], 'Serveuse': [['tablette'], []], 'Barman': [['bar'], []], 'Responsable bar': [['bar', 'stock'], ['stockAdj']], 'Cuisinier': [['cuisine'], []], 'Aide-cuisinière': [['cuisine'], []],
    'Responsable cuisine': [['cuisine', 'stock'], ['stockAdj']], 'Caissière': [['caisse'], ['tiroir']], 'Magasinier': [['stock'], ['stockAdj']], 'Livreur': [[], []], 'Gérant': [Object.keys(access), Object.keys(perms)] };
  const short = n => { const p = n.split(' '); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); }, ini = n => n.split(' ').slice(0, 2).map(x => x[0]).join('').toUpperCase();
  const team = [
    ['selom', 'selom.a', 'Sélom Adjo', 'Gérant', '90 00 11 22', '2019-06-01', 0], ['kossi', 'kossi.a', 'Kossi Amegah', 'Serveur', '90 21 33 45', '2022-02-14', 65000],
    ['afi', 'afi.d', 'Afi Dossou', 'Serveuse', '91 08 72 19', '2021-09-01', 65000], ['komla', 'komla.m', 'Komla Mensah', 'Serveur', '92 64 10 58', '2023-05-02', 65000],
    ['yawa', 'yawa.k', 'Yawa Kpodar', 'Serveuse', '93 47 25 61', '2024-01-08', 65000], ['ama', 'ama.k', 'Ama Kodjo', 'Responsable cuisine', '90 33 84 07', '2019-06-01', 120000],
    ['mawuli', 'mawuli.t', 'Mawuli Tete', 'Cuisinier', '99 12 45 30', '2022-11-15', 80000], ['esi', 'esi.a', 'Esi Amouzou', 'Aide-cuisinière', '98 20 31 66', '2024-03-04', 55000],
    ['edem', 'edem.a', 'Edem Afeli', 'Responsable bar', '90 77 52 13', '2020-04-20', 110000], ['akossiwa', 'akossiwa.m', 'Akossiwa Mensah', 'Caissière', '91 35 60 84', '2021-01-11', 90000],
    ['kodjo', 'kodjo.a', 'Kodjo Agbeko', 'Magasinier', '92 18 93 40', '2020-08-03', 85000], ['yao', 'yao.k', 'Yao Kossi', 'Livreur', '97 66 02 75', '2024-06-17', 55000]
  ].map(([id, user, name, role, tel, since, base]) => ({ id, user, name, short: short(name), ini: ini(name), role, tel, since, base, access: roles[role][0].slice(), perms: roles[role][1].slice(), status: 'active' }));
  // ---- stock: articles (what we buy and store), linked to the menu by recipes (fiches techniques)
  const locs = [{ id: 'mag', name: 'Magasin' }, { id: 'bar', name: 'Bar' }, { id: 'cui', name: 'Cuisine' }];
  const stockCats = [{ id: 'bieres', name: 'Bières' }, { id: 'sucreries', name: 'Sucreries & eaux' }, { id: 'spiritueux', name: 'Spiritueux & vins' }, { id: 'bar_ing', name: 'Ingrédients bar' },
    { id: 'viandes', name: 'Viandes & poissons' }, { id: 'epicerie', name: 'Épicerie' }, { id: 'frais', name: 'Fruits & légumes' }, { id: 'energie', name: 'Gaz & charbon' }];
  const suppliers = [{ id: 'bb', name: 'Brasserie BB Lomé', tel: '22 21 40 00' }, { id: 'soto', name: 'SOTOBOIS Distribution', tel: '90 11 23 45' }, { id: 'cave', name: 'Cave du Golfe', tel: '91 60 70 80' },
    { id: 'ferme', name: 'Ferme d’Agoè · volailles', tel: '93 25 14 70' }, { id: 'marche', name: 'Marché · achats directs', tel: '' }];
  // [id, name, cat, stock unit, purchase 'unit:n', usage 'unit:n', cost per stock unit, supplier, [mag, bar, cui], [min mag, bar, cui], track v=at sale / i=by count, deposit 'unit:F']
  const artRaw = [
    ['heineken33', 'Heineken 33 cl', 'bieres', 'btl', 'carton:24', '', 1000, 'soto', [36, 12, 0], [24, 12, 0], 'v', ''], ['malta33', 'Malta Guinness 33 cl', 'sucreries', 'btl', 'casier:24', '', 500, 'bb', [48, 16, 0], [48, 12, 0], 'v', 'casier:3000'],
    ['eau50', 'Eau minérale 0,5 L', 'sucreries', 'btl', 'pack:12', '', 250, 'soto', [96, 30, 0], [48, 24, 0], 'v', ''], ['eau150', 'Eau minérale 1,5 L', 'sucreries', 'btl', 'pack:6', '', 500, 'soto', [40, 12, 0], [24, 12, 0], 'v', ''],
    ['jw', 'Johnnie Walker Black 70 cl', 'spiritueux', 'btl', '', 'cl:70', 28000, 'cave', [6, 3.657, 0], [2, 2, 0], 'v', ''], ['jameson', 'Jameson 70 cl', 'spiritueux', 'btl', '', 'cl:70', 19000, 'cave', [4, 2.257, 0], [2, 2, 0], 'v', ''],
    ['chivas', 'Chivas 12 ans 70 cl', 'spiritueux', 'btl', '', 'cl:70', 32000, 'cave', [2, 1.886, 0], [1, 1, 0], 'v', ''], ['hennessy', 'Hennessy VS 70 cl', 'spiritueux', 'btl', '', 'cl:70', 36000, 'cave', [5, 2.429, 0], [2, 2, 0], 'v', ''],
    ['martell', 'Martell VS 70 cl', 'spiritueux', 'btl', '', 'cl:70', 31000, 'cave', [0, 1.114, 0], [1, 1, 0], 'v', ''], ['sodabi', 'Sodabi 1 L', 'spiritueux', 'btl', '', 'cl:100', 1500, 'marche', [10, 4.35, 0], [4, 2, 0], 'v', ''],
    ['rouge', 'Vin rouge maison 75 cl', 'spiritueux', 'btl', 'carton:6', 'cl:75', 4500, 'cave', [18, 6.667, 0], [6, 4, 0], 'v', ''], ['blanc', 'Vin blanc maison 75 cl', 'spiritueux', 'btl', 'carton:6', 'cl:75', 4500, 'cave', [12, 4.333, 0], [6, 4, 0], 'v', ''],
    ['rose', 'Rosé maison 75 cl', 'spiritueux', 'btl', 'carton:6', 'cl:75', 4500, 'cave', [6, 3, 0], [6, 3, 0], 'v', ''], ['moet', 'Moët & Chandon 75 cl', 'spiritueux', 'btl', '', '', 48000, 'cave', [4, 2, 0], [1, 1, 0], 'v', ''],
    ['rhum', 'Rhum blanc 70 cl', 'bar_ing', 'btl', '', 'cl:70', 9000, 'cave', [3, 1.571, 0], [1, 1, 0], 'v', ''], ['gin', 'Gin 70 cl', 'bar_ing', 'btl', '', 'cl:70', 11000, 'cave', [2, 1.786, 0], [1, 1, 0], 'v', ''],
    ['cachaca', 'Cachaça 70 cl', 'bar_ing', 'btl', '', 'cl:70', 12000, 'cave', [2, 1.286, 0], [1, 1, 0], 'v', ''], ['sirop', 'Sirop de sucre 1 L', 'bar_ing', 'btl', '', 'cl:100', 2500, 'marche', [4, 1.6, 0], [1, 1, 0], 'v', ''],
    ['coco', 'Lait de coco 40 cl', 'bar_ing', 'brique', 'carton:12', 'cl:40', 900, 'soto', [12, 4, 0], [4, 4, 0], 'v', ''], ['ananas_j', 'Jus d’ananas 1 L', 'bar_ing', 'brique', 'carton:12', 'cl:100', 1200, 'soto', [10, 3, 0], [4, 3, 0], 'v', ''],
    ['menthe', 'Menthe fraîche', 'bar_ing', 'botte', '', '', 300, 'marche', [0, 6, 0], [0, 4, 0], 'v', ''], ['citron', 'Citron vert', 'bar_ing', 'pièce', '', '', 75, 'marche', [80, 25, 0], [30, 30, 0], 'v', ''],
    ['gazeuse', 'Eau gazeuse 1 L', 'bar_ing', 'btl', 'pack:6', 'cl:100', 600, 'soto', [12, 4, 0], [4, 4, 0], 'v', ''],
    ['poulet', 'Poulet bicyclette', 'viandes', 'pièce', '', '', 3500, 'ferme', [0, 0, 18], [0, 0, 10], 'v', ''], ['pintade', 'Pintade', 'viandes', 'pièce', '', '', 3000, 'ferme', [0, 0, 9], [0, 0, 6], 'v', ''],
    ['tilapia', 'Tilapia frais', 'viandes', 'kg', '', '', 3500, 'marche', [0, 0, 8.5], [0, 0, 5], 'v', ''], ['boeuf', 'Viande de bœuf', 'viandes', 'kg', '', '', 4000, 'marche', [0, 0, 6], [0, 0, 4], 'v', ''],
    ['chevre', 'Viande de chèvre', 'viandes', 'kg', '', '', 4500, 'marche', [0, 0, 3], [0, 0, 2], 'v', ''], ['porc', 'Côtes de porc', 'viandes', 'kg', '', '', 3500, 'marche', [0, 0, 4.2], [0, 0, 3], 'v', ''],
    ['poisson_f', 'Poisson fumé', 'viandes', 'kg', '', '', 3000, 'marche', [0, 0, 2], [0, 0, 1], 'i', ''],
    ['riz', 'Riz parfumé', 'epicerie', 'kg', 'sac:25', '', 700, 'marche', [50, 0, 12], [25, 0, 5], 'i', ''], ['huile', 'Huile végétale', 'epicerie', 'L', 'bidon:20', '', 1200, 'soto', [40, 0, 8], [20, 0, 5], 'i', ''],
    ['farine', 'Farine de maïs', 'epicerie', 'kg', 'sac:25', '', 450, 'marche', [25, 0, 6], [25, 0, 5], 'i', ''], ['arachide', 'Pâte d’arachide', 'epicerie', 'kg', '', '', 1500, 'marche', [5, 0, 2], [2, 0, 1], 'i', ''],
    ['attieke', 'Attiéké', 'epicerie', 'kg', '', '', 600, 'marche', [0, 0, 10], [0, 0, 5], 'i', ''],
    ['plantain', 'Banane plantain', 'frais', 'pièce', 'régime:30', '', 150, 'marche', [0, 0, 40], [0, 0, 20], 'i', ''], ['tomate', 'Tomates', 'frais', 'kg', '', '', 800, 'marche', [0, 0, 6], [0, 0, 3], 'i', ''],
    ['oignon', 'Oignons', 'frais', 'kg', 'sac:25', '', 600, 'marche', [10, 0, 4], [5, 0, 2], 'i', ''], ['piment', 'Piment frais', 'frais', 'kg', '', '', 1500, 'marche', [0, 0, 1.5], [0, 0, 1], 'i', ''],
    ['gaz', 'Gaz butane 12,5 kg', 'energie', 'bouteille', '', '', 9000, 'soto', [2, 0, 1], [1, 0, 1], 'i', ''], ['charbon', 'Charbon de bois', 'energie', 'sac', '', '', 3500, 'marche', [4, 0, 2], [2, 0, 1], 'i', '']
  ];
  // sized drinks: [id, name, cat, supplier, cost 65 cl, crate deposit F, crates in store [65,50,33], bottles at bar [65,50,33], min at bar [65,50,33]]
  const sizes = [['65', 12, 1], ['50', 20, 0.8], ['33', 24, 0.62]];
  const drinks = [
    ['pils', 'Pils', 'bieres', 'bb', 650, 3000, [15, 6, 4], [34, 26, 30], [24, 20, 24]], ['flag', 'Flag', 'bieres', 'bb', 650, 3000, [8, 4, 2], [28, 22, 26], [24, 20, 24]],
    ['castel', 'Castel', 'bieres', 'bb', 650, 3000, [1, 2, 2], [6, 24, 28], [24, 20, 24]], ['awooyo', 'Awooyo', 'bieres', 'bb', 800, 3000, [4, 2, 2], [18, 14, 16], [12, 10, 12]],
    ['guinness', 'Guinness', 'bieres', 'bb', 1000, 3000, [2, 2, 3], [16, 12, 22], [12, 10, 12]], ['coca', 'Coca-Cola', 'sucreries', 'soto', 550, 2500, [2, 3, 5], [14, 16, 40], [12, 10, 24]],
    ['fanta', 'Fanta', 'sucreries', 'soto', 550, 2500, [2, 2, 2], [14, 12, 26], [12, 10, 24]], ['sprite', 'Sprite', 'sucreries', 'soto', 550, 2500, [2, 2, 2], [13, 11, 26], [12, 10, 24]],
    ['youki_c', 'Youki Cocktail', 'sucreries', 'bb', 600, 2500, [2, 2, 3], [15, 12, 28], [12, 10, 24]], ['youki_t', 'Youki Tonic', 'sucreries', 'bb', 600, 2500, [0, 1, 0], [13, 11, 3], [12, 10, 24]]
  ];
  const drinkArts = () => [].concat.apply([], drinks.map(([id, name, cat, sup, c65, dep, mag, bar, minBar]) => sizes.map(([cl, n, k], i) => ({
    id: id + cl, name: name + ' ' + cl + ' cl', cat, unit: 'btl', buy: { unit: 'casier', n }, use: null, cost: Math.round(c65 * k / 10) * 10, sup,
    qty: { mag: mag[i] * n, bar: bar[i], cui: 0 }, min: { mag: 2 * n, bar: minBar[i], cui: 0 }, track: 'v', dep: { unit: 'casier', n: dep }, active: true }))));
  const pair = s => { if (!s) return null; const [u, n] = s.split(':'); return { unit: u, n: +n }; };
  function stockSeed() {
    return drinkArts().concat(artRaw.map(([id, name, cat, unit, buy, use, cost, sup, q, m, track, dep]) => ({ id, name, cat, unit, buy: pair(buy), use: pair(use), cost, sup, qty: { mag: q[0], bar: q[1], cui: q[2] }, min: { mag: m[0], bar: m[1], cui: m[2] }, track, dep: pair(dep), active: true })));
  }
  // recipes: base = consumption of one sale; v = per choice of the variant group (replaces base). Quantities in usage unit (cl) when the article has one, else in stock unit.
  const recipes = {};
  drinks.forEach(([id]) => { recipes[id] = { base: [], v: { 'Grand 65 cl': [[id + '65', 1]], 'Moyen 50 cl': [[id + '50', 1]], 'Petit 33 cl': [[id + '33', 1]] } }; });
  ['eau50', 'eau150', 'moet'].forEach(id => { recipes[id] = { base: [[id, 1]] }; });
  recipes.heineken = { base: [['heineken33', 1]] }; recipes.malta = { base: [['malta33', 1]] };
  ['jw', 'jameson', 'chivas', 'hennessy', 'martell'].forEach(id => { recipes[id] = { base: [], v: { 'Verre 4 cl': [[id, 4]], 'Double 8 cl': [[id, 8]], 'Bouteille': [[id, 70]] } }; });
  recipes.sodabi = { base: [], v: { 'Verre': [['sodabi', 4]], 'Bouteille 50 cl': [['sodabi', 50]] } };
  ['rouge', 'blanc', 'rose'].forEach(id => { recipes[id] = { base: [], v: { 'Verre': [[id, 12]], 'Bouteille': [[id, 75]] } }; });
  Object.assign(recipes, {
    mojito: { base: [['rhum', 5], ['menthe', 0.1], ['citron', 0.5], ['sirop', 2], ['gazeuse', 10]] }, pina: { base: [['rhum', 5], ['coco', 6], ['ananas_j', 12]] },
    caipi: { base: [['cachaca', 5], ['citron', 1], ['sirop', 2]] }, village: { base: [['sodabi', 4], ['citron', 0.5], ['sirop', 1], ['gazeuse', 8]] },
    virgin: { base: [['menthe', 0.1], ['citron', 0.5], ['sirop', 2], ['gazeuse', 15]] }, bissap_r: { base: [['gin', 4], ['citron', 0.5]] },
    poulet: { base: [], v: { 'Demi': [['poulet', 0.5]], 'Entier': [['poulet', 1]] } }, pintade: { base: [], v: { 'Demie': [['pintade', 0.5]], 'Entière': [['pintade', 1]] } },
    poisson: { base: [], v: { 'Petit': [['tilapia', 0.4]], 'Moyen': [['tilapia', 0.55]], 'Grand': [['tilapia', 0.75]] } },
    brochettes: { base: [['boeuf', 0.15]] }, porc: { base: [['porc', 0.35]] }, riz_gras: { base: [['poulet', 0.25]] }, pate_rouge: { base: [['poulet', 0.25]] }, ablo: { base: [['tilapia', 0.3]] }
  });
  items.forEach(it => { it.recipe = recipes[it.id] || null; it.active = true; });
  const pristine = JSON.stringify({ cats, items }), carteSeed = () => JSON.parse(pristine);
  const byId = {}, destByCat = {};
  items.forEach(i => { byId[i.id] = i; }); cats.forEach(c => { destByCat[c.id] = c.dest; });
  return { staff, zones, tables, cats, items, notes, initial, resa, history, todayClosed, schedule, team, roles, access, perms, short, ini, locs, stockCats, suppliers, stockSeed, carteSeed, byId, destByCat };
})();
