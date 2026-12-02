window.AVS = (function () {
  // [id, name, cat, unit, cost, store, bar, minBar, openCl, sizeCl]
  const raw = [
    ['pils', 'Pils 65 cl', 'bieres', 'btl', 650, 180, 34, 24], ['flag', 'Flag 65 cl', 'bieres', 'btl', 650, 96, 28, 24],
    ['castel', 'Castel 65 cl', 'bieres', 'btl', 650, 12, 6, 24], ['awooyo', 'Awooyo 65 cl', 'bieres', 'btl', 800, 48, 18, 12],
    ['guinness', 'Guinness 33 cl', 'bieres', 'btl', 1000, 60, 22, 12], ['heineken', 'Heineken 33 cl', 'bieres', 'btl', 1000, 36, 12, 12],
    ['coca', 'Coca-Cola 30 cl', 'sucreries', 'btl', 350, 120, 40, 24], ['fanta', 'Fanta 30 cl', 'sucreries', 'btl', 350, 24, 9, 24],
    ['sprite', 'Sprite 30 cl', 'sucreries', 'btl', 350, 48, 14, 24], ['youki_c', 'Youki Cocktail 30 cl', 'sucreries', 'btl', 400, 72, 20, 24],
    ['youki_t', 'Youki Tonic 30 cl', 'sucreries', 'btl', 400, 0, 3, 12], ['malta', 'Malta Guinness 33 cl', 'sucreries', 'btl', 500, 48, 16, 12],
    ['eau50', 'Eau minérale 0,5 L', 'sucreries', 'btl', 250, 96, 30, 24], ['eau150', 'Eau minérale 1,5 L', 'sucreries', 'btl', 500, 40, 12, 12],
    ['jw', 'Johnnie Walker Black 70 cl', 'spiritueux', 'btl', 28000, 6, 3, 2, 46, 70], ['jameson', 'Jameson 70 cl', 'spiritueux', 'btl', 19000, 4, 2, 2, 18, 70],
    ['chivas', 'Chivas 12 ans 70 cl', 'spiritueux', 'btl', 32000, 2, 1, 1, 62, 70], ['hennessy', 'Hennessy VS 70 cl', 'spiritueux', 'btl', 36000, 5, 2, 2, 30, 70],
    ['martell', 'Martell VS 70 cl', 'spiritueux', 'btl', 31000, 0, 1, 1, 8, 70], ['sodabi', 'Sodabi 1 L', 'spiritueux', 'btl', 1500, 10, 4, 2, 35, 100],
    ['rouge', 'Vin rouge maison 75 cl', 'vins', 'btl', 4500, 18, 6, 4, 50, 75], ['blanc', 'Vin blanc maison 75 cl', 'vins', 'btl', 4500, 12, 4, 4, 25, 75],
    ['rose', 'Rosé maison 75 cl', 'vins', 'btl', 4500, 6, 3, 3, 0, 75], ['moet', 'Moët & Chandon 75 cl', 'vins', 'btl', 48000, 4, 2, 1],
    ['rhum', 'Rhum blanc 70 cl', 'ingredients', 'btl', 9000, 3, 1, 1, 40, 70], ['gin', 'Gin 70 cl', 'ingredients', 'btl', 11000, 2, 1, 1, 55, 70],
    ['cachaca', 'Cachaça 70 cl', 'ingredients', 'btl', 12000, 2, 1, 1, 20, 70], ['sirop', 'Sirop de sucre 1 L', 'ingredients', 'btl', 2500, 4, 1, 1, 60, 100],
    ['coco', 'Lait de coco 40 cl', 'ingredients', 'brique', 900, 12, 4, 4, 0, 40], ['ananas_j', 'Jus d’ananas 1 L', 'ingredients', 'brique', 1200, 10, 3, 3, 0, 100],
    ['menthe', 'Menthe fraîche', 'ingredients', 'botte', 300, 0, 6, 4], ['citron', 'Citron vert', 'ingredients', 'pièce', 75, 80, 25, 30],
    ['gazeuse', 'Eau gazeuse 1 L', 'ingredients', 'btl', 600, 12, 4, 4, 0, 100]
  ];
  const items = raw.map(([id, name, cat, unit, cost, store, bar, min, open, size]) => ({ id, name, cat, unit, cost, store, bar, min, open: open || 0, size: size || 0 }));
  const cats = [
    { id: 'bieres', name: 'Bières' }, { id: 'sucreries', name: 'Sucreries & eaux' }, { id: 'spiritueux', name: 'Spiritueux' },
    { id: 'vins', name: 'Vins' }, { id: 'ingredients', name: 'Ingrédients cocktails' }
  ];
  const suppliers = [
    { id: 'bb', name: 'Brasserie BB Lomé', what: 'Bières, Youki', tel: '22 21 40 00', terms: 'Paiement à la livraison' },
    { id: 'soto', name: 'SOTOBOIS Distribution', what: 'Sucreries, eaux', tel: '90 11 23 45', terms: '30 jours' },
    { id: 'cave', name: 'Cave du Golfe', what: 'Spiritueux, vins', tel: '91 60 70 80', terms: '15 jours' },
    { id: 'marche', name: 'Marché · achats directs', what: 'Menthe, citrons, fruits', tel: '—', terms: 'Comptant' }
  ];
  // lines: [itemId, ordered, unitCost, received]
  const pos = [
    { id: 'BC-0112', sup: 'bb', date: 'Aujourd’hui 10:20', due: 'Demain matin', status: 'sent', lines: [['pils', 120, 650, 0], ['flag', 72, 650, 0], ['castel', 72, 650, 0]] },
    { id: 'BC-0111', sup: 'cave', date: '17 nov.', due: 'Reste à livrer', status: 'partial', lines: [['jw', 6, 28000, 4], ['hennessy', 4, 36000, 4], ['martell', 3, 31000, 0]] },
    { id: 'BC-0110', sup: 'soto', date: '15 nov.', due: 'Échéance 15 déc.', status: 'received', lines: [['coca', 96, 350, 96], ['youki_t', 48, 400, 48], ['eau50', 96, 250, 96]] },
    { id: 'BC-0109', sup: 'marche', date: 'Aujourd’hui 08:05', due: '—', status: 'paid', lines: [['menthe', 10, 300, 10], ['citron', 100, 75, 100]] }
  ];
  // lines: [itemId, sent, received]
  const transfers = [
    { id: 'TR-031', status: 'requested', at: '21:02', by: 'Edem A. · bar', lines: [['castel', 24], ['youki_t', 12], ['martell', 1]] },
    { id: 'TR-030', status: 'sent', at: '18:40', by: 'Kodjo A. · magasin', lines: [['pils', 48], ['coca', 24], ['menthe', 6]] },
    { id: 'TR-029', status: 'received', at: '16:10', by: 'Kodjo A. · magasin', recvBy: 'Edem A.', lines: [['pils', 24, 23], ['flag', 24, 24], ['jw', 2, 2]] }
  ];
  // bar inventory of last close: [itemId, opening, transfersIn, sold, declaredLoss, counted]  (spirits in cl)
  const inventory = {
    label: 'Service du mercredi 18 nov. · compté par Edem A. à 01:20',
    rows: [['pils', 30, 72, 64, 0, 35], ['flag', 24, 24, 22, 0, 26], ['castel', 12, 0, 6, 0, 6], ['heineken', 14, 0, 3, 0, 10], ['guinness', 22, 0, 4, 1, 17],
      ['coca', 30, 24, 16, 0, 38], ['youki_c', 20, 0, 5, 0, 15], ['jw', 256, 140, 88, 0, 300], ['hennessy', 170, 0, 32, 0, 138], ['rouge', 500, 0, 96, 0, 380]]
  };
  const nonBilled = [
    { at: '20:02', item: 'Guinness 33 cl', qty: 1, value: 1500, table: 'T6', waiter: 'Afi D.', flag: true, note: 'Table encaissée sans cette ligne' },
    { at: '20:47', item: 'Pils 65 cl', qty: 2, value: 2000, table: 'E10', waiter: 'Komla M.', flag: true, note: 'Servi par le bar, absent de l’addition' },
    { at: '21:15', item: 'Flag 65 cl', qty: 2, value: 2000, table: 'E7', waiter: 'Kossi A.', flag: false, note: 'Table encore ouverte' }
  ];
  const comps = [
    { at: '19:40', what: 'Remise 10 % · Table T3', value: 3720, by: 'Sélom A.', reason: 'Client fidèle', waiter: 'Kossi A.' },
    { at: '20:55', what: 'Offert · 2 Pils · Table P1', value: 2000, by: 'Sélom A.', reason: 'Attente trop longue', waiter: 'Komla M.' }
  ];
  // [stockItemId, qty, unit] ; qty in cl for liquids measured by size, pieces otherwise
  const recipes = [
    { id: 'mojito', name: 'Mojito', price: 4000, ing: [['rhum', 5, 'cl'], ['menthe', 0.1, 'botte'], ['citron', 0.5, 'pièce'], ['sirop', 2, 'cl'], ['gazeuse', 10, 'cl']] },
    { id: 'pina', name: 'Piña colada', price: 4500, ing: [['rhum', 5, 'cl'], ['coco', 6, 'cl'], ['ananas_j', 12, 'cl']] },
    { id: 'caipi', name: 'Caïpirinha', price: 4000, ing: [['cachaca', 5, 'cl'], ['citron', 1, 'pièce'], ['sirop', 2, 'cl']] },
    { id: 'village', name: 'Cocktail du Village', price: 4500, ing: [['sodabi', 4, 'cl'], ['citron', 0.5, 'pièce'], ['sirop', 1, 'cl'], ['gazeuse', 8, 'cl']], extra: 'Bissap maison 10 cl (préparé sur place)' },
    { id: 'virgin', name: 'Virgin mojito', price: 3000, ing: [['menthe', 0.1, 'botte'], ['citron', 0.5, 'pièce'], ['sirop', 2, 'cl'], ['gazeuse', 15, 'cl']] },
    { id: 'bissap_r', name: 'Bissap royal', price: 4000, ing: [['gin', 4, 'cl'], ['citron', 0.5, 'pièce']], extra: 'Bissap maison 12 cl (préparé sur place)' }
  ];
  return { items, cats, suppliers, pos, transfers, inventory, nonBilled, comps, recipes };
})();
