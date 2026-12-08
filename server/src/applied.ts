// Records committed by a changeset (or written by a REST route), pushed to every screen by live.ts.
/** prev: what the touched records held before a changeset (phone notifications compare the two); never sent to screens */
export type Applied = { set: Record<string, { value: unknown; rev: number }>; del: string[]; prev?: Record<string, unknown> };
type Listener = (a: Applied) => void;
export const listeners: Listener[] = [];
export const onApplied = (fn: Listener) => { listeners.push(fn); };
/** pushes records written outside a changeset (by a REST route) to every screen, once committed */
export function announce(a: Applied): void { for (const l of listeners) { try { l(a); } catch (e) { console.error(e); } } }
