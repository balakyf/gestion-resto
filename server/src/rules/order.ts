import { HttpError, has, type Rule } from './types.js';
import { forbid } from './basic.js';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export const orderRule: Rule = {
  prefix: 'order:',
  async check(ctx, key, before, after) {
    const u = ctx.user;
    if (!has(u, 'tablette', 'cuisine', 'bar', 'caisse', 'admin')) forbid();
    if (after === undefined) {
      if (has(u, 'caisse', 'admin')) return;
      const lines = (before?.value?.lines || []) as { status?: string }[];
      if (has(u, 'tablette') && lines.every(l => l.status === 'draft')) return;
      forbid();
    }
    if (!after || typeof after !== 'object' || !Array.isArray(after.lines)) throw new HttpError(400, 'Commande invalide');
    if (!same(before?.value?.discount, after.discount) && after.discount) {
      let by = u;
      if (!u.perms.includes('remise')) {
        if (!ctx.cs.auth?.user) throw new HttpError(403, 'Mot de passe du manager requis');
        const m = await ctx.authUser('remise');
        if (!m) throw new HttpError(403, 'Mot de passe du manager incorrect');
        by = m;
      }
      return { ...after, discount: { ...after.discount, by: by.short } };
    }
  },
};
