// Shapes of the records the server stores and sends (see server/src/rules and snapshot.ts).

export type Dest = 'cuisine' | 'bar';
export type LineStatus = 'draft' | 'sent' | 'prep' | 'ready' | 'served' | 'cancelReq' | 'cancelled';

export interface Line {
  uid: string;
  id: string;
  name: string;
  qty: number;
  unit: number;
  status: LineStatus;
  detail: string;
  /** the chosen « fixe le prix » choice, so the stock takes its fiche technique */
  variant?: string;
  note: string;
  dest: Dest;
  round?: string;
  sentAt?: number;
  acceptedAt?: number | null;
  readyAt?: number | null;
  /** status before a cancellation request, to put back if the manager refuses */
  prev?: LineStatus;
  reason?: string;
  reqAt?: number;
  by?: string;
  cancelledAt?: number;
  unavail?: boolean;
  refused?: boolean;
  mgrAdd?: boolean;
  mgrEdit?: boolean;
  /** the last change by hand came from the till, not from the manager */
  till?: boolean;
  qr?: string | null;
  /** « à emporter »: a dish at a table that the kitchen or bar packs to go */
  take?: boolean;
}

export interface Discount { label: string; amount: number; reason: string; by: string }
export interface BillRequest { mode: 'print' | 'tablet' | 'counter'; at: number; outdated?: number; reopened?: number }
/** `note`: what an online customer wrote for the order (« appeler en arrivant ») */
export interface Customer { name: string; tel?: string; when?: string; addr?: string; landmark?: string; note?: string }

export interface Order {
  /** waiter id */
  w: string | null;
  /** guests */
  g: number;
  at: number;
  ready: boolean;
  bill: BillRequest | null;
  lines: Line[];
  discount?: Discount | null;
  kind?: 'take' | 'deliv';
  cust?: Customer;
  fee?: number;
  /** an online order: the alert it came from, and when it left with the rider */
  web?: string;
  out?: number;
  mgrAt?: number;
  /** the change at mgrAt came from the till */
  mgrTill?: boolean;
  movedFrom?: string;
  movedAt?: number;
  /** names the tablet action that created a takeaway, so a replay recognises its own order */
  ref?: string;
  /** the number this takeaway was created with, taken meanwhile by another tablet */
  renumFrom?: string;
  renumAt?: number;
  /** the waiter who moved the table (absent when the manager did) */
  movedBy?: string;
  /** handed over by this waiter, at this time */
  passBy?: string;
  passAt?: number;
}

export interface Group {
  label: string;
  req?: boolean;
  multi?: boolean;
  /** this group's choice sets the price (a size) */
  variant?: boolean;
  choices: [string, number][];
}
export interface Item {
  id: string;
  name: string;
  cat: string;
  price: number;
  groups: Group[];
  active?: boolean;
  removed?: boolean;
  photo?: string;
  /** a short line shown under the dish on the website */
  desc?: string;
  recipe?: unknown;
}
/** `late`: minutes after which its dishes are late on the kitchen or bar timers (lib/times.ts has the default) */
export interface Category { id: string; name: string; dest: Dest; late?: number }
export interface Carte { cats: Category[]; items: Item[] }

export interface Zone { id: string; name: string }
export type Shape = 'round' | 'square' | 'rect' | 'big';
export interface TableDef { id: string; zone: string; seats: number; shape?: Shape; x?: number; y?: number }
export interface Floor { zones: Zone[]; tables: TableDef[] }

/** online ordering hours: 'HH:MM', and the days open (0 = Sunday). A closing time before the opening time closes after midnight. */
export interface Hours { from: string; to: string; days: number[] }
export interface Settings { name?: string; address?: string; phone?: string; website?: string; nif?: string; rccm?: string; footer?: string; online?: Hours }
/** the till's switch that pauses online orders */
export interface OnlineSwitch { paused: boolean; by: string; at: number }

export interface Staff {
  id: string;
  user: string;
  name: string;
  short: string;
  ini: string;
  role: string;
  access: string[];
  perms: string[];
  status?: 'active' | 'suspended';
  /** 3-digit code printed on the receipt instead of the waiter's name; the server makes it (codes.ts) */
  code?: string;
  tel?: string;
  since?: string;
  base?: number;
  /** only sent when creating an account or resetting its codes; never kept on screen */
  pw?: string;
  pin?: string;
}

export interface PaidLine { uid?: string; id?: string; dest?: Dest; name: string; qty: number; detail: string; variant?: string; unit: number }
export interface Paid {
  id: string;
  src: string;
  zone?: string;
  w: string | null;
  g?: number;
  at?: number;
  mode?: string;
  lines: PaidLine[];
  discount: Discount | null;
  status: 'paid' | 'cancelled';
  paidAt: number;
  recv: number;
  total: number;
  change: number;
  doc: 'ticket' | 'invoice';
  invName?: string;
  invNif?: string;
  ticket?: number;
  shiftId?: number;
  cashier?: string;
  cancelReason?: string;
  cancelledBy?: string;
  /** typed in afterwards by the manager (server/src/lateSales.ts) */
  late?: { by: string; at: number; note?: string };
  cancelledAt?: number;
}

/** cash taken out of the drawer or put in while the till is open */
export interface CashMove {
  id: string;
  shiftId?: number;
  kind: 'in' | 'out';
  reason: string;
  label: string;
  amount: number;
  who?: string;
  approvedBy?: string;
  at?: number;
  status: 'ok' | 'cancelled';
  cancelReason?: string;
  cancelledBy?: string;
  cancelledAt?: number | null;
  expenseId?: string;
}

export interface CountedDenom { value: number; kind: string; n: number }
export interface Shift {
  id?: number;
  openedAt?: number;
  openedBy?: string;
  float: number;
  closed: boolean;
  closedAt?: number;
  closedBy?: string;
  counted?: number;
  countedDetail?: CountedDenom[];
  expected?: number;
  gap?: number;
  /** set at closing: what the expected amount is made of */
  cashSales?: number;
  movesIn?: number;
  movesOut?: number;
}

export interface Alert {
  id: string;
  /** void: a whole order cancelled by the till or the manager (never waits for anything: its status is 'done') */
  kind: 'unavail' | 'qr' | 'call' | 'bill' | 'web' | 'void';
  /** empty for an online order ('web'): it has no table */
  table: string;
  to?: string | null;
  at: number;
  status: 'new' | 'done' | 'confirmed' | 'refused';
  station?: Dest;
  by?: string;
  doneBy?: string;
  /** void: who acted (the till, or the manager), and the order's label */
  till?: boolean;
  title?: string;
  /** QR order: the customer's first name, and the lines the waiter left out (by position) */
  name?: string;
  skip?: number[];
  /** online order: who to deliver to, the customer's note; once accepted, the delivery order and its fee */
  cust?: Customer;
  note?: string;
  order?: string;
  fee?: number;
  lines: { id: string; qty: number; name: string; detail?: string; unit?: number; note?: string; dest?: Dest; variant?: string; todo?: boolean }[];
}

/** `until`: « pas encore prêt », on sale again at that time. `opt`: a supplement (key `opt~name`), not an item. */
/** stock: set by the server when a drink is at 0 in the store and at the bar; it goes away when stock comes in */
export interface SoldOut { stock?: boolean; out: boolean; at: number; by: string; station: Dest; name: string; until?: number; opt?: boolean }

/** request: sent from the website, waiting for the till's call; refused: the till could not take it */
export type ResaStatus = 'request' | 'upcoming' | 'seated' | 'noshow' | 'cancelled' | 'refused';
/** a table booked for a day and time; `day` is AAAA-MM-JJ */
export interface Resa {
  id: string; day: string; at: string; name: string; n: number; tel: string; table: string; note: string; status: ResaStatus;
  by?: string; createdAt?: number; doneBy?: string; doneAt?: number;
  /** the area the customer wished for (website) */
  zone?: string;
  /** sent from the website */
  web?: boolean;
}

export type EventStatus = 'request' | 'confirmed' | 'refused';
/** a private event asked for on the website (event:<id>); `staffNote`: what was agreed on the phone */
export interface EventReq {
  id: string; type: string; day: string; space: string; guests: number; name: string; tel: string; notes: string;
  status: EventStatus; staffNote: string; by?: string; createdAt?: number; doneBy?: string; doneAt?: number;
}

export interface LogEvent { at: number; who?: string; kind: string; text: string; tid?: string }

/** a customer of the directory (client:<id>): kept by the back-office and the till */
export interface Client {
  id: string;
  name: string;
  /** digits only, without +228 */
  tel: string;
  /** reachable on WhatsApp */
  wa: boolean;
  /** agreed to receive messages */
  optin: boolean;
  tags: string[];
  /** MM-DD */
  birthday: string;
  note: string;
  since?: number;
}

export interface State {
  orders: Record<string, Order>;
  inbox: Alert[];
  menu: Record<string, SoldOut>;
  carte: Carte;
  carteRev: number;
  floor: Floor;
  settings: Settings;
  /** online orders paused at the till */
  online?: OnlineSwitch | null;
  staff: Staff[];
  paid: Paid[];
  moves: CashMove[];
  shift: Shift | null;
  log: LogEvent[];
  /** reservations from yesterday on, by id */
  resa: Record<string, Resa>;
  /** event requests from today on, and every one still waiting for a call */
  events: Record<string, EventReq>;
  /** customers: only the back-office and the till receive them */
  clients: Client[];
}

export interface User { id: string; user: string; name: string; short: string; ini: string; role: string; access: string[]; perms: string[] }

export interface Snapshot { me: User; revs: Record<string, number>; data: Partial<State> }

export const emptyState = (): State => ({
  orders: {}, inbox: [], menu: {}, carte: { cats: [], items: [] }, carteRev: 0, floor: { zones: [], tables: [] },
  settings: {}, staff: [], paid: [], moves: [], shift: null, log: [], resa: {}, events: {}, clients: [],
});
