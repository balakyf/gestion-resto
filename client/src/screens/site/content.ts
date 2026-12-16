// The website's fixed words and big photos (the owner chose to keep them in the code). To change a text or swap a
// stock photo for a real one, edit this file only: put the photo in client/public/site/ and set its `src` to
// '/site/<file>' with an empty credit. Prices, dishes, hours and the phone come from the real data, not from here.

export interface Photo { src: string; credit: string; href: string }

/** stock photos from Unsplash until the owner sends real ones; the credit line stays under each */
export const PHOTOS: Record<string, Photo> = {
  "party": {
    "src": "https://images.unsplash.com/photo-1681657687044-9bde75edb38e?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8YmlydGhkYXklMjBwYXJ0eSUyMGRpbm5lciUyMG91dGRvb3J8ZW58MHwwfHx8MTc5Njc1MDk1NHww&ixlib=rb-4.1.0&w=1400&q=75&auto=format&fit=crop",
    "credit": "Photo : Bohdan / Unsplash",
    "href": "https://unsplash.com/@undiabler"
  },
  "dot": {
    "src": "https://images.unsplash.com/photo-1660675133902-acd1b057f75d?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8YWZyaWNhbiUyMHdlZGRpbmclMjBjZWxlYnJhdGlvbnxlbnwwfDB8fHwxNzk2NzUwOTUzfDA&ixlib=rb-4.1.0&w=1400&q=75&auto=format&fit=crop",
    "credit": "Photo : Emmanuel Yeboah Okine / Unsplash",
    "href": "https://unsplash.com/@emmanuel_okine"
  },
  "lounge": {
    "src": "https://images.unsplash.com/photo-1621275471769-e6aa344546d5?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8bG91bmdlJTIwYmFyJTIwbmlnaHQlMjBjb2NrdGFpbHN8ZW58MHwwfHx8MTc5Njc1MDk1MXww&ixlib=rb-4.1.0&w=1400&q=75&auto=format&fit=crop",
    "credit": "Photo : Brands&People / Unsplash",
    "href": "https://unsplash.com/@brandsandpeople"
  },
  "corporate": {
    "src": "https://images.unsplash.com/photo-1414235077428-338989a2e8c0?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8YnVzaW5lc3MlMjBkaW5uZXIlMjBiYW5xdWV0fGVufDB8MHx8fDE3OTY3NDk0MTF8MA&ixlib=rb-4.1.0&w=1200&q=80&auto=format&fit=crop",
    "credit": "Photo : Jay Wennington / Unsplash",
    "href": "https://unsplash.com/@jaywennington"
  },
  "paillote": {
    "src": "https://images.unsplash.com/photo-1728436505243-94c6a789ab0f?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8dGhhdGNoZWQlMjByb29mJTIwaHV0JTIwcmVzdGF1cmFudHxlbnwwfDB8fHwxNzk2NzUwOTUwfDA&ixlib=rb-4.1.0&w=1400&q=75&auto=format&fit=crop",
    "credit": "Photo : su kadi / Unsplash",
    "href": "https://unsplash.com/@dikadi16"
  },
  "esplanade": {
    "src": "https://images.unsplash.com/photo-1786468539777-fa9c5eae293d?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8b3V0ZG9vciUyMHJlc3RhdXJhbnQlMjBjb3VydHlhcmQlMjBldmVuaW5nfGVufDB8MHx8fDE3OTY3NTA5NTF8MA&ixlib=rb-4.1.0&w=1400&q=75&auto=format&fit=crop",
    "credit": "Photo : Thilina Alagiyawanna / Unsplash",
    "href": "https://unsplash.com/@thilinaalagiyawanna"
  },
  "delivery": {
    "src": "https://images.unsplash.com/photo-1600728619239-d2a73f7aa541?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8Zm9vZCUyMGRlbGl2ZXJ5JTIwYmFnfGVufDB8MHx8fDE3OTY3NDk0MDB8MA&ixlib=rb-4.1.0&w=1200&q=80&auto=format&fit=crop",
    "credit": "Photo : Jon Tyson / Unsplash",
    "href": "https://unsplash.com/@jontyson"
  },
  "terrace": {
    "src": "https://images.unsplash.com/photo-1759050475187-674550fa911e?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8cmVzdGF1cmFudCUyMHRlcnJhY2UlMjBvdXRkb29yJTIwZGluaW5nfGVufDB8MHx8fDE3OTY3NDk0MDB8MA&ixlib=rb-4.1.0&w=1200&q=80&auto=format&fit=crop",
    "credit": "Photo : Johan Mouchet / Unsplash",
    "href": "https://unsplash.com/@johanmouchet"
  },
  "room": {
    "src": "https://images.unsplash.com/photo-1667388969250-1c7220bf3f37?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8cmVzdGF1cmFudCUyMGludGVyaW9yJTIwd2FybXxlbnwwfDB8fHwxNzk2NzQ5NDAwfDA&ixlib=rb-4.1.0&w=1200&q=80&auto=format&fit=crop",
    "credit": "Photo : Glenov Brankovic / Unsplash",
    "href": "https://unsplash.com/@glenovbrankovic"
  },
  "cocktail": {
    "src": "https://images.unsplash.com/photo-1702156557080-e94a068f17b2?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8NXx8Y29ja3RhaWwlMjBnbGFzc3xlbnwxfDB8fHwxNzk1MDkzOTEyfDA&ixlib=rb-4.1.0&w=480&h=320&fit=crop&crop=entropy&q=70&auto=format",
    "credit": "Photo : Michael Kahn / Unsplash",
    "href": "https://unsplash.com/@mklibrary?utm_source=au_village_prototype&utm_medium=referral"
  },
  "beer": {
    "src": "https://images.unsplash.com/photo-1436076863939-06870fe779c2?ixid=M3wxMDU0NjI5fDB8MXxzZWFyY2h8MXx8YmVlciUyMGJvdHRsZXxlbnwxfDB8fHwxNzk1MDkzODkwfDA&ixlib=rb-4.1.0&w=480&h=320&fit=crop&crop=entropy&q=70&auto=format",
    "credit": "Photo : Wil Stewart / Unsplash",
    "href": "https://unsplash.com/@wilstewart3?utm_source=au_village_prototype&utm_medium=referral"
  }
};

export const HERO = {
  kicker: 'Restaurant',
  intro: 'Banku tilapia, poulet local braisé, fufu du village, sifion royal… Les recettes du pays, servies sur l’esplanade, en terrasse ou sous la paillote — ou livrées chez vous à Lomé.',
  atouts: [{ n: '01', l1: 'Recettes', l2: 'du pays' }, { n: '02', l1: 'Grillades au', l2: 'charbon de bois' }, { n: '03', l1: 'Paiement à', l2: 'la livraison' }],
  slides: [
    { photo: 'party', caption: 'Anniversaires' }, { photo: 'dot', caption: 'Dots & mariages' }, { photo: 'lounge', caption: 'Soirées lounge' },
    { photo: 'corporate', caption: 'Repas d’entreprise' }, { photo: 'paillote', caption: 'Fêtes de famille' },
  ],
  under: 'Esplanade, terrasse & paillote',
};

export const SERVICES = [
  { photo: 'esplanade', title: 'Sur place', text: 'Esplanade, terrasse et paillote.', href: '#reserver' },
  { photo: 'delivery', title: 'Livraison à domicile', text: 'Toute la carte, partout à Lomé.', href: '#carte' },
  { photo: 'lounge', title: 'Bar & lounge', text: 'Bières, cocktails et spiritueux.', href: '#bar' },
  { photo: 'dot', title: 'Événements privés', text: 'Anniversaires, dots, entreprises.', href: '#evenements' },
];

export const MAISON = {
  badge: ['Nouveau', 'à Djidjolé depuis', 'décembre 2026'],
  photo: 'esplanade',
  text: 'Au Village, c’est la cuisine qu’on mange à la maison : des sauces qui mijotent, des grillades au charbon de bois et des boissons bien fraîches. Un restaurant le midi, un bar et lounge le soir, et des tables pour toute la famille.',
  values: [
    { t: 'Les plats de la maison', d: 'Banku tilapia, sifion royal, fufu du village, sauces adémè, gboma, gombo…' },
    { t: 'Braisés au charbon de bois', d: 'Poulet local, poulet bicyclette, pintade et tilapia.' },
    { t: 'Volailles et produits du marché', d: 'Achetés frais, cuisinés le jour même.' },
  ],
};

/** categories shown as one on the website only (by category id, so renaming them in the back office keeps it) */
export const SITE_MERGED_CATS = [{ name: 'Poulet & Pintade braisés', ids: ['poulet', 'pintade'] }];

export const ORDER = {
  kicker: 'La carte · commande en ligne',
  text: 'Nous vous appelons pour confirmer la commande et les frais de livraison. Paiement en espèces au livreur.',
};

export const BAR = {
  kicker: 'Bar & lounge',
  text: 'Bières locales en 33, 50 ou 65 cl, jus maison, cocktails et une belle sélection de spiritueux — au bar, en lounge, ou livrés avec votre repas.',
  photos: ['lounge', 'cocktail', 'beer'],
};

export const SPACES = [
  { name: 'Paillote', photo: 'paillote', desc: 'Des tables de 6 à 8 sous le toit de paille : parfait pour les familles et les groupes.' },
  { name: 'Esplanade', photo: 'esplanade', desc: 'Le cœur du village, à ciel ouvert. Tables de 2 à 6, l’endroit idéal pour dîner entre amis.' },
  { name: 'Terrasse', photo: 'terrace', desc: 'Plus calme, pour un déjeuner ou un tête-à-tête, avec le bar à deux pas.' },
];

export const BOOKING = { photo: 'room', text: 'Nous vous rappelons pour confirmer.' };

export const EVENTS = {
  text: 'Anniversaire, dot, mariage, baptême ou repas d’entreprise : réservez une paillote, la terrasse ou tout le village. Menu sur mesure et devis sous 24 h.',
  types: [
    { name: 'Anniversaire', note: 'Gâteau, musique & menu partagé', photo: 'party' },
    { name: 'Dot & mariage', note: 'Réception, dîner, privatisation', photo: 'dot' },
    { name: 'Entreprise', note: 'Repas d’équipe, séminaires', photo: 'corporate' },
    { name: 'Baptême & famille', note: 'Grandes tablées sous la paillote', photo: 'paillote' },
  ],
};

export const HOW = [
  { n: '1', t: 'Choisissez vos plats', d: 'Portion, accompagnement, piment : composez comme au restaurant.' },
  { n: '2', t: 'On vous appelle', d: 'La caisse confirme la commande et les frais de livraison au téléphone.' },
  { n: '3', t: 'Suivez la commande', d: 'Confirmée, en préparation, prête, en route : tout s’affiche sur cette page.' },
  { n: '4', t: 'Payez au livreur', d: 'En espèces, à la réception. Pas de compte, pas de carte.' },
];

export const PLACE = {
  address: ['Quartier Djidjolé', 'Lomé, Togo'],
  map: 'https://www.google.com/maps/search/?api=1&query=Djidjol%C3%A9%20Lom%C3%A9',
  payment: ['Espèces, sur place', 'ou à la livraison'],
  footer: 'Le goût authentique. Cuisine africaine, bar & lounge à Djidjolé, Lomé.',
  site: 'restaurant-auvillage.com',
};
