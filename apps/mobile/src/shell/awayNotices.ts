import { LocaleSchema, type Locale, type PushToken } from '@lumen/contracts';
import Constants from 'expo-constants';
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
import { reminderChannel } from './reminderChannel';

/**
 * Lo piden a la vez la app y sus ajustes, y va de uno en uno: dos buzones seguidos dejarían la llave
 * del que ya no vale, y lo que se cambia mientras tanto también cuenta.
 */
let starting: Promise<void> = Promise.resolve();
/** La dirección ya dicha al servidor en esta apertura. */
let told: string | null = null;

/** Lo que se espera a Apple o a Google: pueden no contestar, ni siquiera que no. */
const ANSWERS_WITHIN = 10_000;

/**
 * Un Android solo recibe avisos con la app cerrada si se compiló con el proyecto de Firebase (D-301):
 * sin él no hay a quién dar una dirección, y la app no ofrece lo que no puede cumplir.
 */
const reachesGoogle = () =>
  Platform.OS === 'android' && Boolean(Constants.expoConfig?.android?.googleServicesFile);

/** Si en este móvil puede haber avisos de mensajes con la app cerrada. */
export const canBeTold = () => Platform.OS === 'ios' || reachesGoogle();

/** La dirección de este móvil en Apple o en Google. Sin la cuenta de Apple, el iPhone no suele darla. */
async function deviceAddress(): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ANSWERS_WITHIN);
  });
  const address = Notifications.getDevicePushTokenAsync().then(
    ({ data }) => String(data),
    () => null,
  );
  return Promise.race([address, late]).finally(() => clearTimeout(timer));
}

/** Si los avisos de Apple dicen quién escribe y qué: la app lo sabe hacer y la persona lo quiere (D-299). */
export const noticesSayWho = () =>
  useNotificationPrefs.getState().prefs?.lockScreenContent === true &&
  noticeCollector()?.canPreview() === true;

/** Los avisos llegan al momento, por Apple o por Google, desde esta apertura. */
export const toldAtOnce = () => told !== null;

/** Da la dirección al servidor, si no la tiene ya. Sin quien los reparta, el servidor no la admite. */
async function tell(address: PushToken): Promise<boolean> {
  const saying = JSON.stringify(address);
  if (saying === told) return true;
  const sent = safetyApi.setPushToken(address).then(() => true);
  if (!(await unlessGone(sent))) return false;
  told = saying;
  return true;
}

/** Si los avisos le llegan por Apple: hace falta su dirección y que el servidor pueda usarla. */
async function reachedByApple(language: Locale): Promise<boolean> {
  const token = (await deviceAddress())?.toLowerCase();
  if (!token) return false;
  const collector = noticesSayWho() ? noticeCollector() : null;
  // Sin la clave, el servidor deja de mandar el mensaje en el aviso.
  if (!collector) noticeCollector()?.dropVault();
  return tell({ token, language, previewKey: collector?.previewKey() });
}

/** En Android los reparte Google, siempre con el texto genérico (D-301). */
async function reachByGoogle(language: Locale): Promise<void> {
  // Android enseña cada aviso en un canal, y ha de existir antes de que llegue el primero.
  await reminderChannel('avisos');
  const token = await deviceAddress();
  if (token) await tell({ token, via: 'google', language });
}

/**
 * Pone en marcha los avisos con la app cerrada en este móvil (NUC-16). No pide permiso: solo si ya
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
  if (!canBeTold() || !(await Notifications.getPermissionsAsync()).granted) return;
  const language = LocaleSchema.catch('es').parse(i18n.language);
  if (reachesGoogle()) return reachByGoogle(language);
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
