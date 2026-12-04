import { HttpError, has, type Rule } from './types.js';

const forbid = () => { throw new HttpError(403, 'Action non autorisée pour ce compte'); };

export const alertRule: Rule = {
  prefix: 'alert:',
  async check() { /* any signed-in user */ },
};

export const soldoutRule: Rule = {
  prefix: 'soldout:',
  async check(ctx) { if (!has(ctx.user, 'cuisine', 'bar', 'admin')) forbid(); },
};

const adminOnly = (prefix: string): Rule => ({
  prefix,
  async check(ctx) { if (!has(ctx.user, 'admin')) forbid(); },
});

export const carteRule = adminOnly('carte');
export const floorRule = adminOnly('floor');
export const settingsRule = adminOnly('settings');
export { forbid };
