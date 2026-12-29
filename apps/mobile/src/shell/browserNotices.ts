import { LocaleSchema, WebPushSubscriptionSchema } from '@lumen/contracts';
import { safetyApi } from '@/api/safety';
import { i18n } from './i18n';

/** Avisos del navegador con la pestaña cerrada (NUC-16, D-294). Todo esto solo se llama en la web. */
const WORKER = '/avisos.js';

/** En el iPhone, Safari no los tiene en una pestaña. */
export const browserCanNotify = () =>
  'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis;

let on = false;
/** Si este navegador recibe avisos: entonces, una pestaña que no se ve puede colgar su canal. */
export const browserNoticesOn = () => on;

async function subscription(): Promise<PushSubscription | null> {
  if (!browserCanNotify()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function tell(current: PushSubscription): Promise<void> {
  const { endpoint, keys } = current.toJSON();
  await safetyApi.setPushSubscription({
    subscription: WebPushSubscriptionSchema.parse({ endpoint, keys }),
    language: LocaleSchema.catch('es').parse(i18n.language),
  });
  on = true;
}

/** Al abrir la web: si ya se activaron aquí, el servidor ha de saber a qué sesión van. */
export async function resumeBrowserNotices(): Promise<boolean> {
  const current = await subscription();
  if (current) await tell(current);
  return current !== null;
}

/** Pide el permiso del navegador y se apunta. Falso si la persona, o antes el navegador, dice que no. */
export async function turnOnBrowserNotices(): Promise<boolean> {
  // Lo primero: el navegador solo lo pregunta justo después de tocar.
  if ((await Notification.requestPermission()) !== 'granted') return false;
  await navigator.serviceWorker.register(WORKER);
  const { pushManager } = await navigator.serviceWorker.ready;
  const { key: applicationServerKey } = await safetyApi.pushKey();
  await tell(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }));
  return true;
}

/** Deja de recibirlos. El servidor se entera solo: su próximo aviso ya no tiene a dónde ir. */
export async function turnOffBrowserNotices(): Promise<void> {
  on = false;
  await (await subscription())?.unsubscribe();
}

/** Se ha tocado un aviso con la web abierta: lo cuenta el que los enseña (`public/avisos.js`). */
export function onBrowserNotice(open: (notice: { href: string }) => void): () => void {
  if (!browserCanNotify()) return () => undefined;
  const hear = ({ data }: MessageEvent<{ href?: unknown } | null>) => {
    if (typeof data?.href === 'string' && data.href.startsWith('/')) open({ href: data.href });
  };
  navigator.serviceWorker.addEventListener('message', hear);
  return () => navigator.serviceWorker.removeEventListener('message', hear);
}
