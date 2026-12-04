import type { Client } from '../db.js';
import type { User } from '../auth.js';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

export type Changeset = {
  id: string;
  base: Record<string, number | null>;
  set: Record<string, unknown>;
  del: string[];
  events: { kind?: string; text?: string; tid?: string }[];
  auth?: { user?: string; password?: string };
};

export type Current = { value: any; rev: number } | undefined;

export type Ctx = {
  c: Client;
  user: User;
  cs: Changeset;
  /** credentials sent with the changeset, verified lazily */
  authUser: (perm?: string) => Promise<User | null>;
  assigned: Record<string, unknown>;
  /** keys this changeset sets or deletes */
  touched: Set<string>;
  next: Record<string, { value: any; deleted: boolean }>;
  /** server values of every touched key, before this changeset */
  current: Record<string, Current>;
  /** run once the changeset is committed */
  after: (() => void)[];
};

export interface Rule {
  /** key prefix ('order:') or exact key ('carte') */
  prefix: string;
  /** called with (before, after); after undefined = delete. Throw HttpError to refuse; may return a replacement value. */
  check(ctx: Ctx, key: string, before: Current, after: any | undefined): Promise<any | void>;
  /** custom storage (staff, payments, shift); default is the entities table */
  load?(c: Client, key: string): Promise<Current>;
  save?(ctx: Ctx, key: string, value: any | undefined, before: Current): Promise<{ value: any; rev: number } | null>;
}

export const has = (u: User, ...access: string[]) => access.some(a => u.access.includes(a));
