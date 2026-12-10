// The author the shared records name for what a customer sends from a public page (QR menu, website): no
// account, no access. Rules recognise it to let a customer create a request and nothing else.
import type { User } from './auth.js';

export const CUSTOMER: User = { id: 'qr', user: 'qr', name: 'Client', short: 'Client', ini: 'CL', role: 'Client', access: [], perms: [] };

/** the customer, and not a staff account that happens to have the same id */
export const isCustomer = (u: User): boolean => u.id === CUSTOMER.id && !u.access.length;
