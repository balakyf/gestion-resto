// In-memory limits on wrong passwords: per username (stops guessing one account) and per address (stops trying many).
const WINDOW = 10 * 60 * 1000;
const PER_USER = 5, PER_IP = 30;
const fails = new Map<string, number[]>();

const recent = (key: string, now = Date.now()) => {
  const list = (fails.get(key) || []).filter(t => now - t < WINDOW);
  if (list.length) fails.set(key, list); else fails.delete(key);
  return list;
};

export const TOO_MANY = 'Trop d’essais. Réessayez dans quelques minutes.';

export function isLocked(user: string, ip?: string): boolean {
  if (recent('u:' + user.trim().toLowerCase()).length >= PER_USER) return true;
  return !!ip && recent('ip:' + ip).length >= PER_IP;
}

export function recordFailure(user: string, ip?: string): void {
  const now = Date.now();
  for (const k of ['u:' + user.trim().toLowerCase(), ip ? 'ip:' + ip : '']) if (k) fails.set(k, [...recent(k, now), now]);
  if (fails.size > 10000) fails.clear();
}

export function recordSuccess(user: string): void { fails.delete('u:' + user.trim().toLowerCase()); }

export function resetThrottle(): void { fails.clear(); }
