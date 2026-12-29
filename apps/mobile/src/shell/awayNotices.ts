import { LocaleSchema, type Locale } from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { API_URL } from '@/api/client';
import { safetyApi } from '@/api/safety';
import { unlessGone } from '@/api/unlessGone';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { useSession } from '@/state/session';
import { noticeCollector } from '../../modules/lumen-notices';
import { resumeBrowserNotices, turnOffBrowserNotices } from './browserNotices';
import { i18n } from './i18n';

/**
 * Lo piden a la vez la app y sus ajustes, y va de uno en uno: dos buzones seguidos dejarían la llave
 * del que ya no vale, y lo que se cambia mientras tanto también cuenta.
 */
let starting: Promise<void> = Promise.resolve();
/** La dirección ya dicha al servidor en esta apertura. */
let told: string | null = null;

/** Lo que se espera a Apple: puede no contestar, ni siquiera que no. */
const APPLE_ANSWERS_WITHIN = 10_000;

/** La dirección de este iPhone en Apple. Sin la cuenta de desarrollador no suele darla. */
async function appleAddress(): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), APPLE_ANSWERS_WITHIN);
  });
  const address = Notifications.getDevicePushTokenAsync().then(
    ({ data }) => String(data).toLowerCase(),
    () => null,
  );
  return Promise.race([address, late]).finally(() => clearTimeout(timer));
}

/** Si los avisos de Apple dicen quién escribe y qué: la app lo sabe hacer y la persona lo quiere (D-298). */
export const noticesSayWho = () =>
  useNotificationPrefs.getState().prefs?.lockScreenContent === true &&
  noticeCollector()?.canPreview() === true;

/** Los avisos llegan por Apple desde esta apertura. */
export const reachesApple = () => told !== null;

/** Si los avisos le llegan por Apple: hace falta su dirección y que el servidor pueda usarla. */
async function reachedByApple(language: Locale): Promise<boolean> {
  const token = await appleAddress();
  if (!token) return false;
  const collector = noticesSayWho() ? noticeCollector() : null;
  // Sin la clave, el servidor deja de mandar el mensaje en el aviso.
  if (!collector) noticeCollector()?.dropVault();
  const address = { token, language, previewKey: collector?.previewKey() };
  const saying = JSON.stringify(address);
  if (saying === told) return true;
  const sent = safetyApi.setPushToken(address).then(() => true);
  if (!(await unlessGone(sent))) return false;
  told = saying;
  return true;
}

/**
 * Pone en marcha los avisos con la app cerrada en este iPhone (NUC-16). No pide permiso: solo si ya
 * está dado. Si por Apple no le llegan, abre un buzón que el propio iPhone consulta (D-293).
 */
export function startAwayNotices(): Promise<void> {
  starting = starting.catch(() => undefined).then(start);
  return starting;
}

async function start(): Promise<void> {
  const account = useSession.getState().account?.id;
  if (!account) return;
  if (Platform.OS === 'web') return void (await resumeBrowserNotices());
  if (Platform.OS !== 'ios') return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  const language = LocaleSchema.catch('es').parse(i18n.language);
  const collector = noticeCollector();
  // Sin saber aún si quiere que digan quién escribe, se espera: al saberlo se vuelve por aquí.
  if (collector?.canPreview() && !useNotificationPrefs.getState().prefs) return;
  if (await reachedByApple(language)) return collector?.close();
  const owner = `${account}:${language}`;
  if (!collector || collector.owner() === owner) return;
  const { key } = await safetyApi.openNoticeMailbox({ language });
  // Ha salido de la cuenta mientras se esperaba: el buzón no se queda en el móvil.
  if (useSession.getState().account?.id === account)
    collector.open(`${API_URL}/v1/notice-mailbox`, key, owner);
}

/** Al salir de la cuenta, el móvil deja de preguntar por ella. */
export function stopAwayNotices(): void {
  told = null;
  if (Platform.OS === 'web') void turnOffBrowserNotices().catch(() => undefined);
  const collector = noticeCollector();
  collector?.close();
  collector?.dropVault();
}

export function useAwayNotices() {
  const { i18n: current } = useTranslation();
  const sayWho = useNotificationPrefs((state) => state.prefs?.lockScreenContent);
  useEffect(() => {
    const attempt = () => void startAwayNotices().catch(() => undefined);
    attempt();
    // El permiso puede darse en los ajustes del móvil y volver.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') attempt();
    });
    return () => listener.remove();
  }, [current.language, sayWho]);
}
