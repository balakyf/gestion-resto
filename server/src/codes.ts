// Random numbers printed on receipts: the ticket number and each person's staff code.
// Random so a customer cannot count the day's sales from the ticket, or read a waiter's name.
/** a transaction client or the pool: both run queries */
type Q = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> };

const pick = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

/** a 6-digit ticket number no other ticket has (unique index payments_ticket_no, migration 010) */
export async function newTicketNo(c: Q): Promise<number> {
  for (;;) {
    const n = pick(100000, 999999);
    if (!(await c.query('SELECT 1 FROM payments WHERE ticket_no = $1', [n])).rows[0]) return n;
  }
}

/** a 3-digit staff code no colleague has, printed on the receipt instead of the waiter's name */
export async function newStaffCode(c: Q): Promise<string> {
  for (;;) {
    const n = String(pick(100, 999));
    if (!(await c.query(`SELECT 1 FROM staff WHERE record->>'code' = $1`, [n])).rows[0]) return n;
  }
}
