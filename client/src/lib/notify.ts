// Phone notifications for waiters. The phone asks the waiter once. After that, the server (server/src/push.ts)
// sends a notification for each call, bill request, QR order, unavailable item and ready dish, even when the screen
// is locked. client/public/sw.js shows them. They stop when the tablet is locked (the session ends on the server).
import { api } from './api';

/** on: notifications arrive. off: not asked yet, or turned off here. denied: blocked in the phone's settings.
 *  install: an iPhone that must first add the app to its home screen. unsupported: this browser cannot. */
export type PushState = 'on' | 'off' | 'denied' | 'install' | 'unsupported';

const iosBrowser = (): boolean => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches;
  return ios && !standalone;
};

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    await navigator.serviceWorker.register('/sw.js');
    return await navigator.serviceWorker.ready;
  } catch { return null; }
}

/** the server's public key, as the bytes the browser wants */
export function keyBytes(b64: string): Uint8Array {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return iosBrowser() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = reg && await reg.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

/** subscribes this phone and tells the server who is signed in on it; the key is checked so a new server key resubscribes */
async function subscribe(reg: ServiceWorkerRegistration): Promise<boolean> {
  const k = await api('GET', '/api/push/key');
  if (k.status !== 200 || !k.data?.key) return false;
  const key = keyBytes(k.data.key);
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options?.applicationServerKey;
  if (sub && old && !sameBytes(new Uint8Array(old), key)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  const r = await api('POST', '/api/push/sub', sub.toJSON());
  return r.status === 200;
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

const watchers = new Set<(s: PushState) => void>();
/** the cards on screen follow the state when it changes elsewhere (the automatic ask below) */
export function onPushChange(f: (s: PushState) => void): () => void { watchers.add(f); return () => { watchers.delete(f); }; }

/** asks the phone (call it from a tap: phones refuse to ask otherwise), then subscribes */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return pushState();
  // requestPermission must start inside the tap, before any other await
  const perm = await Notification.requestPermission();
  let s: PushState = perm === 'granted' ? 'on' : perm === 'denied' ? 'denied' : 'off';
  if (s === 'on') { const reg = await registration(); if (!reg || !(await subscribe(reg).catch(() => false))) s = 'off'; }
  watchers.forEach(f => f(s));
  return s;
}

let asked = false;
/** notifications are on by default: the waiter's first tap after the app opens asks the phone, once per opening.
 *  A phone never lets a page turn them on without asking. After « Autoriser », syncPush keeps them on at each sign-in. */
export function askOnTap(): void {
  if (asked || !pushSupported() || Notification.permission !== 'default') return;
  asked = true;
  void enablePush();
}

/** after a sign-in on a phone that already said yes: links its notifications to the person now signed in */
export async function syncPush(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const reg = await registration();
  if (reg) await subscribe(reg).catch(() => false);
}

/** the waiter saw the alert on screen: the same notifications leave the phone's list */
export async function clearNotices(): Promise<void> {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    for (const n of (await reg?.getNotifications()) || []) n.close();
  } catch { /* nothing to close */ }
}

/** the tablet's home-screen app (an iPhone needs it for notifications); only this screen offers it, not the customer pages */
export function tabletManifest(): void {
  if (document.querySelector('link[rel="manifest"]')) return;
  const l = document.createElement('link');
  l.rel = 'manifest'; l.href = '/tablette.webmanifest';
  document.head.appendChild(l);
}
