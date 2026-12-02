window.AVM = (function () {
  function rng(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const r = rng(2026), DAY = 86400000, t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const W = [1.25, 0.7, 0.8, 0.85, 0.95, 1.4, 1.6];
  const days = [];
  for (let d = 89; d >= 0; d--) {
    const t = t0.getTime() - d * DAY, w = W[new Date(t).getDay()] * (d === 0 ? 0.62 : 1), j = () => 0.85 + 0.3 * r();
    days.push({ t, cuisine: Math.round(w * 420000 * j() / 100) * 100, bar: Math.round(w * 540000 * j() / 100) * 100, covers: Math.round(w * 150 * j()), comps: Math.round(w * 9000 * j() / 100) * 100 });
  }
  const hours = [['17h', 0.03], ['18h', 0.08], ['19h', 0.17], ['20h', 0.24], ['21h', 0.22], ['22h', 0.15], ['23h', 0.08], ['00h', 0.03]];
  const expCats = [
    { id: 'achats', name: 'Achats cuisine' }, { id: 'fournisseurs', name: 'Fournisseurs boissons' }, { id: 'factures', name: 'Électricité & eau' },
    { id: 'energie', name: 'Gaz & charbon' }, { id: 'transport', name: 'Transport' }, { id: 'entretien', name: 'Entretien' }, { id: 'salaires', name: 'Salaires & avances' }, { id: 'divers', name: 'Divers' }
  ];
  const expenses = [
    { d: 0, cat: 'achats', label: 'Marché · légumes, piment, oignons', amt: 38500, from: 'Caisse', by: 'Ama K.' },
    { d: 0, cat: 'achats', label: 'Poulets bicyclette ×20', amt: 70000, from: 'Caisse', by: 'Ama K.' },
    { d: 1, cat: 'energie', label: 'Gaz butane · 2 bouteilles', amt: 18000, from: 'Caisse', by: 'Sélom A.' },
    { d: 1, cat: 'salaires', label: 'Avance sur salaire · Komla M.', amt: 15000, from: 'Caisse', by: 'Sélom A.' },
    { d: 2, cat: 'transport', label: 'Taxi-moto · livraison boissons', amt: 3000, from: 'Caisse', by: 'Kodjo A.' },
    { d: 3, cat: 'entretien', label: 'Réparation congélateur', amt: 25000, from: 'Banque', by: 'Sélom A.' },
    { d: 4, cat: 'achats', label: 'Poissons tilapia · 15 kg', amt: 52500, from: 'Caisse', by: 'Ama K.' },
    { d: 5, cat: 'factures', label: 'CEET électricité · octobre', amt: 186000, from: 'Banque', by: 'Sélom A.' },
    { d: 6, cat: 'factures', label: 'TdE eau · octobre', amt: 42000, from: 'Banque', by: 'Sélom A.' },
    { d: 8, cat: 'achats', label: 'Viande de bœuf · 12 kg', amt: 48000, from: 'Caisse', by: 'Ama K.' },
    { d: 10, cat: 'divers', label: 'Glace pilée · 6 sacs', amt: 6000, from: 'Caisse', by: 'Edem A.' },
    { d: 12, cat: 'fournisseurs', label: 'SOTOBOIS · BC-0108', amt: 76800, from: 'Banque', by: 'Sélom A.' },
    { d: 15, cat: 'energie', label: 'Charbon de bois · 4 sacs', amt: 14000, from: 'Caisse', by: 'Ama K.' },
    { d: 18, cat: 'fournisseurs', label: 'Brasserie BB Lomé · BC-0105', amt: 187200, from: 'Banque', by: 'Sélom A.' },
    { d: 22, cat: 'achats', label: 'Marché · riz, huile, arachide', amt: 64000, from: 'Caisse', by: 'Ama K.' }
  ];
  // [id, name, role, base, planned, worked, advances, tab]
  const staff = [
    ['kossi', 'Kossi Amegah', 'Serveur', 65000, 26, 25, 0, 3500], ['afi', 'Afi Dossou', 'Serveuse', 65000, 26, 26, 0, 0],
    ['komla', 'Komla Mensah', 'Serveur', 65000, 26, 24, 15000, 6000], ['yawa', 'Yawa Kpodar', 'Serveuse', 65000, 26, 26, 0, 1200],
    ['ama', 'Ama Kodjo', 'Responsable cuisine', 120000, 26, 26, 0, 0], ['mawuli', 'Mawuli Tete', 'Cuisinier', 80000, 26, 23, 10000, 0],
    ['esi', 'Esi Amouzou', 'Aide-cuisinière', 55000, 26, 26, 0, 0], ['edem', 'Edem Afeli', 'Responsable bar', 110000, 26, 25, 0, 0],
    ['akossiwa', 'Akossiwa Mensah', 'Caissière', 90000, 26, 26, 0, 0], ['kodjo', 'Kodjo Agbeko', 'Magasinier', 85000, 26, 26, 0, 0],
    ['yao', 'Yao Kossi', 'Livreur', 55000, 26, 22, 5000, 2500]
  ].map(([id, name, role, base, planned, worked, adv, tab]) => ({ id, name, role, base, planned, worked, adv, tab }));
  // [staffId, planned, in, out]
  const clock = [['kodjo', '08:00', '07:55', '16:02'], ['ama', '15:00', '14:48', ''], ['esi', '15:00', '14:59', ''], ['mawuli', '15:00', '', ''], ['edem', '16:00', '16:10', ''], ['akossiwa', '16:30', '16:31', ''],
    ['kossi', '17:00', '16:52', ''], ['afi', '17:00', '17:05', ''], ['komla', '17:00', '17:24', ''], ['yawa', '17:00', '16:58', ''], ['yao', '18:00', '18:12', '']];
  // weekly plan per staff: 7 chars Mon..Sun, S = soir 17-01, M = matin 08-16, C = cuisine 15-23, - = repos
  const plan = { kossi: '-SSSSSS', afi: 'SS-SSSS', komla: 'SSS-SSS', yawa: 'SSSS-SS', ama: 'CC-CCCC', mawuli: '-CCCCCC', esi: 'CCCC-CC', edem: 'SSSSS-S', akossiwa: 'SS-SSSS', kodjo: 'MMMMMM-', yao: 'S-SSSSS' };
  const perf = [
    { id: 'kossi', ca: 2854000, tables: 312, covers: 905, serve: 6.5, cancels: 3, comps: 2 },
    { id: 'afi', ca: 3120500, tables: 336, covers: 978, serve: 5.8, cancels: 1, comps: 1 },
    { id: 'komla', ca: 2410000, tables: 271, covers: 820, serve: 9.2, cancels: 7, comps: 4 },
    { id: 'yawa', ca: 2689000, tables: 298, covers: 861, serve: 7.1, cancels: 2, comps: 1 }
  ];
  const customers = [
    { name: 'M. Lawson', tel: '91 45 78 02', visits: 14, spent: 386000, last: 2, tab: 12500, tags: ['Fidèle'], wa: true },
    { name: 'Société Agbo BTP', tel: '90 22 61 11', visits: 9, spent: 742000, last: 6, tab: 45000, tags: ['Entreprise'], wa: true },
    { name: 'Famille Agbeko', tel: '90 12 34 56', visits: 6, spent: 298500, last: 0, tab: 0, tags: ['Fidèle', 'Réservations'], wa: true },
    { name: 'Dr Amouzou', tel: '99 87 10 43', visits: 5, spent: 144000, last: 11, tab: 0, tags: ['Fidèle'], wa: false },
    { name: 'Mme Ayivi', tel: '92 33 41 07', visits: 3, spent: 61500, last: 19, tab: 0, tags: ['Anniversaire en novembre'], wa: true },
    { name: 'M. Tchalla', tel: '90 58 22 14', visits: 2, spent: 88000, last: 34, tab: 0, tags: ['Inactif'], wa: true },
    { name: 'Mme Koudawo', tel: '93 71 05 26', visits: 8, spent: 96000, last: 1, tab: 0, tags: ['À emporter'], wa: false },
    { name: 'M. Gbeassor', tel: '99 01 52 88', visits: 1, spent: 21000, last: 45, tab: 0, tags: ['Inactif'], wa: true },
    { name: 'M. Adjovi', tel: '90 64 19 73', visits: 4, spent: 54000, last: 8, tab: 0, tags: ['Livraison'], wa: true }
  ];
  const approvals = [
    { id: 'a1', at: '21:08', waiter: 'Kossi A.', table: 'E7', item: '1 × Foufou sauce arachide', reason: 'Le client a changé d’avis', value: 3500, state: 'En préparation en cuisine' },
    { id: 'a2', at: '21:12', waiter: 'Komla M.', table: 'E12', item: '3 × Awooyo 65 cl', reason: 'Erreur de saisie', value: 3600, state: 'Pas encore servi par le bar' }
  ];
  const alerts = [
    { icon: 'point_of_sale', tone: 'red', text: 'Écart de caisse de −500 F à la clôture d’hier', meta: 'Caisse · Akossiwa M.' },
    { icon: 'local_bar', tone: 'red', text: '2 boissons servies et non facturées · 3 500 F', meta: 'Bar · Afi D., Komla M.' },
    { icon: 'fact_check', tone: 'amber', text: 'Inventaire bar : 3 écarts · −5 750 F', meta: 'Compté par Edem A. à 01:20' },
    { icon: 'swap_horiz', tone: 'amber', text: 'TR-029 : 1 Pils manquante à la réception', meta: 'Magasin → bar' },
    { icon: 'schedule', tone: 'gray', text: 'Mawuli T. n’a pas pointé (prévu à 15:00)', meta: 'Cuisine' }
  ];
  return { days, hours, expCats, expenses, staff, clock, plan, perf, customers, approvals, alerts };
})();
