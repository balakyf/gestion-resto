// Shapes of the records the server stores and sends (see server/src/rules and snapshot.ts).
export const emptyState = () => ({
    orders: {}, inbox: [], menu: {}, carte: { cats: [], items: [] }, carteRev: 0, floor: { zones: [], tables: [] },
    settings: {}, staff: [], paid: [], shift: null, log: [],
});
