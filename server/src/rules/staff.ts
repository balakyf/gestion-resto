import { HttpError, has, type Rule } from './types.js';
import { forbid } from './basic.js';
import { hashSecret, publicRecord, MIN_PASSWORD } from '../auth.js';
import { newStaffCode } from '../codes.js';

export const staffRule: Rule = {
  prefix: 'staff:',
  async load(c, key) {
    const r = await c.query('SELECT record, status, rev FROM staff WHERE id = $1 FOR UPDATE', [key.slice(6)]);
    return r.rows[0] ? { value: publicRecord(r.rows[0].record, r.rows[0].status), rev: r.rows[0].rev } : undefined;
  },
  async check(ctx, key, _before, after) {
    if (!has(ctx.user, 'admin')) forbid();
    if (after === undefined) throw new HttpError(403, 'Un compte ne se supprime pas : suspendez-le');
    if (!after || !String(after.name || '').trim() || !String(after.user || '').trim()) throw new HttpError(400, 'Nom et identifiant obligatoires');
    if (after.id && after.id !== key.slice(6)) throw new HttpError(400, 'Compte invalide');
    if (after.pin && !/^\d{4}$/.test(String(after.pin))) throw new HttpError(400, 'Le code PIN doit contenir exactement 4 chiffres');
    if (after.pw && String(after.pw).length < MIN_PASSWORD) throw new HttpError(400, 'Le mot de passe doit contenir au moins ' + MIN_PASSWORD + ' caractères');
  },
  async save(ctx, key, v, before) {
    const id = key.slice(6), username = String(v.user).trim().toLowerCase();
    const dupe = await ctx.c.query('SELECT 1 FROM staff WHERE username = $1 AND id <> $2', [username, id]);
    if (dupe.rows[0]) throw new HttpError(400, 'Identifiant déjà utilisé');
    const status = v.status === 'suspended' ? 'suspended' : 'active';
    // the receipt code is the server's: kept for life, never taken from the screen
    const code = String(before?.value?.code || '') || await newStaffCode(ctx.c);
    ctx.assigned[key] = { code };
    const pub = publicRecord({ ...v, id, user: username, code }, status);
    const pw = v.pw ? await hashSecret(String(v.pw)) : null, pin = v.pin ? await hashSecret(String(v.pin)) : null;
    if (!before) {
      if (!pw) throw new HttpError(400, 'Mot de passe obligatoire');
      await ctx.c.query('INSERT INTO staff(id, username, password_hash, pin_hash, record, status, rev) VALUES ($1,$2,$3,$4,$5,$6,1)', [id, username, pw, pin, pub, status]);
      return { value: pub, rev: 1 };
    }
    const rev = before.rev + 1;
    await ctx.c.query(`UPDATE staff SET username=$2, record=$3, status=$4, rev=$5, password_hash=COALESCE($6, password_hash), pin_hash=COALESCE($7, pin_hash) WHERE id=$1`, [id, username, pub, status, rev, pw, pin]);
    if (status !== 'active' || pw) await ctx.c.query('DELETE FROM sessions WHERE staff_id = $1', [id]);
    return { value: pub, rev };
  },
};
