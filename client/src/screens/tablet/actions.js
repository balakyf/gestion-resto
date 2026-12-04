let seq = 0;
const prefix = Math.random().toString(36).slice(2, 6);
export const newUid = () => prefix + Date.now().toString(36).slice(-4) + (++seq);
export function makeLine(it, dest, qty, detail, unit, note) {
    return { uid: newUid(), id: it.id, name: it.name, qty, status: 'draft', detail: detail || '', unit: unit || it.price, note: note || '', dest };
}
/** a free table: the waiter takes it with the number of guests */
export const openTable = (tid, w, g) => (d) => {
    if (d.orders[tid])
        return;
    d.orders[tid] = { w, g, at: Date.now(), ready: false, bill: null, lines: [] };
};
/** a takeaway or delivery order gets the next number of its kind (A-001, L-001) */
export function nextOrderId(st, kind) {
    const pre = kind === 'take' ? 'A-' : 'L-';
    const used = Object.keys(st.orders || {}).concat((st.paid || []).map(b => b.src || '')).filter(x => x.indexOf(pre) === 0).map(x => parseInt(x.slice(2), 10) || 0);
    return pre + String(Math.max(0, ...used) + 1).padStart(3, '0');
}
export const createTakeaway = (id, w, cust, kind = 'take', fee = 0) => (d) => {
    if (d.orders[id])
        return;
    d.orders[id] = { w, g: 1, at: Date.now(), ready: false, bill: null, lines: [], kind, cust, fee };
};
const withOrder = (tid, fn) => (d) => { const o = d.orders[tid]; if (o)
    fn(o, d); };
/** seen by the waiter: the "Prêt" flag on the floor plan goes away */
export const markSeen = (tid) => withOrder(tid, o => { if (o.ready)
    o.ready = false; });
export const setGuests = (tid, g) => withOrder(tid, o => { o.g = g; });
/** adds to a draft line with the same item, options and note, or adds a new line */
export const addLine = (tid, line) => withOrder(tid, o => {
    const same = o.lines.find(l => l.status === 'draft' && l.id === line.id && l.detail === line.detail && l.note === line.note && l.unit === line.unit);
    if (same)
        same.qty += line.qty;
    else
        o.lines.push({ ...line });
});
export const bumpLine = (tid, uid, delta) => withOrder(tid, o => {
    const l = o.lines.find(x => x.uid === uid);
    if (!l || l.status !== 'draft')
        return;
    l.qty += delta;
    if (l.qty <= 0)
        o.lines = o.lines.filter(x => x.uid !== uid);
});
export const setLineNote = (tid, uid, note) => withOrder(tid, o => {
    const l = o.lines.find(x => x.uid === uid);
    if (l && l.status === 'draft')
        l.note = note;
});
export const removeLine = (tid, uid) => withOrder(tid, o => {
    o.lines = o.lines.filter(x => !(x.uid === uid && x.status === 'draft'));
});
/** one send splits the order to the kitchen and the bar screens */
export const sendDrafts = (tid, uids, title) => (d) => {
    const o = d.orders[tid];
    if (!o)
        return;
    const rnd = 'r' + Date.now(), now = Date.now();
    let n = 0;
    for (const l of o.lines)
        if (l.status === 'draft' && uids.includes(l.uid)) {
            l.status = 'sent';
            l.round = rnd;
            l.sentAt = now;
            n += l.qty;
        }
    if (!n)
        return;
    if (o.bill)
        o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + n };
    return { kind: 'send', tid, text: 'Commande envoyée · ' + title };
};
export const markServed = (tid) => withOrder(tid, o => {
    for (const l of o.lines)
        if (l.status === 'ready')
            l.status = 'served';
    o.ready = false;
});
export const requestCancel = (tid, uid, reason) => withOrder(tid, o => {
    const l = o.lines.find(x => x.uid === uid);
    if (!l || ['draft', 'cancelled', 'cancelReq'].includes(l.status))
        return;
    l.prev = l.status;
    l.status = 'cancelReq';
    l.reason = reason;
    l.reqAt = Date.now();
});
export const askBill = (tid, mode) => withOrder(tid, o => {
    if (o.lines.some(l => l.status === 'draft'))
        return;
    o.bill = { mode, at: Date.now() };
});
/** leaving a table that never got an item frees it again */
export const dropIfEmpty = (tid, w) => (d) => {
    const o = d.orders[tid];
    if (o && o.w === w && !o.lines.length)
        delete d.orders[tid];
};
export const alertDone = (id, by, tid) => (d) => {
    const e = (d.inbox || []).find(y => y.id === id);
    if (!e || e.status !== 'new')
        return;
    e.status = 'done';
    e.doneBy = by;
    return { kind: 'call', tid, text: 'Client prévenu · article indisponible · Table ' + tid };
};
