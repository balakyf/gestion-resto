/** lines the customer pays for: sent, not cancelled */
export const billedLines = (o) => (o.lines || []).filter(l => l.status !== 'draft' && l.status !== 'cancelled');
export const discountOf = (o) => (o && o.discount && o.discount.amount) || 0;
/** what the customer pays for an order: lines sent, delivery fee, minus the discount (same rule as the server) */
export const billTotal = (o) => !o ? 0 : Math.max(0, billedLines(o).reduce((a, l) => a + l.qty * l.unit, 0) + (o.fee || 0) - discountOf(o));
/** the running total a waiter sees: everything not cancelled, drafts included */
export const tableTotal = (o) => Math.max(0, o.lines.reduce((s, l) => s + (l.status === 'cancelled' ? 0 : l.qty * l.unit), 0) + (o.fee || 0) - discountOf(o));
export const vatOf = (ttc) => Math.round(ttc * 18 / 118);
/** price and label of an item for the chosen options: a variant sets the price, add-ons add to it */
export function unitFor(it, sel) {
    let unit = it.price;
    const parts = [];
    it.groups.forEach((g, gi) => { if (g.variant && (sel[gi] || []).length)
        unit = g.choices[sel[gi][0]][1]; });
    it.groups.forEach((g, gi) => (sel[gi] || []).forEach(ci => { const c = g.choices[ci]; parts.push(c[0]); if (!g.variant)
        unit += c[1]; }));
    return { unit, detail: parts.join(' · ') };
}
export const hasVariant = (it) => it.groups.some(g => g.variant);
