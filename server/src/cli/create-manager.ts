import { createStaff } from '../auth.js';
import { pool, migrate } from '../db.js';

export const ALL_ACCESS = ['tablette', 'cuisine', 'bar', 'caisse', 'admin'];
export const ALL_PERMS = ['remise', 'annul', 'modif', 'tiroir', 'rapports', 'stockAdj'];

export async function createManager(o: { user: string; name: string; password: string }) {
  const id = o.user.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return createStaff({ id, user: o.user, name: o.name, role: 'Gérant', access: ALL_ACCESS, perms: ALL_PERMS, since: new Date().toISOString().slice(0, 10), base: 0 }, o.password);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!);
if (isMain) {
  const [user, password, ...nameParts] = process.argv.slice(2);
  if (!user || !password || password.length < 8 || !nameParts.length) {
    console.error('Usage: npm run create-manager -- <identifiant> <mot-de-passe (8+ caractères)> <Prénom Nom>');
    process.exit(1);
  }
  await migrate();
  const m = await createManager({ user, password, name: nameParts.join(' ') });
  console.log(`Compte gérant créé : ${m.user} (${m.name})`);
  await pool.end();
}
