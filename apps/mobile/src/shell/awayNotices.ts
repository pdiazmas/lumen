import { LocaleSchema } from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { API_URL } from '@/api/client';
import { safetyApi } from '@/api/safety';
import { useSession } from '@/state/session';
import { noticeCollector } from '../../modules/lumen-notices';
import { i18n } from './i18n';

/** Lo piden a la vez la app y sus ajustes: dos buzones seguidos dejarían la llave del que ya no vale. */
let starting: Promise<void> | null = null;
/** La dirección ya dicha al servidor en esta apertura. */
let told: string | null = null;

/** Con la cuenta de desarrollador, Apple avisa al iPhone; sin ella no le da dirección. */
const appleAddress = () =>
  Notifications.getDevicePushTokenAsync().then(
    ({ data }) => String(data).toLowerCase(),
    () => null,
  );

/**
 * Pone en marcha los avisos con la app cerrada en este iPhone (NUC-16). No pide permiso: solo si ya
 * está dado. Si Apple no le da dirección, abre un buzón que el propio iPhone consulta (D-293).
 */
export function startAwayNotices(): Promise<void> {
  starting ??= start().finally(() => {
    starting = null;
  });
  return starting;
}

async function start(): Promise<void> {
  const account = useSession.getState().account?.id;
  if (Platform.OS !== 'ios' || !account) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  const language = LocaleSchema.catch('es').parse(i18n.language);
  const token = await appleAddress();
  const collector = noticeCollector();
  if (token) {
    if (`${token}:${language}` === told) return;
    await safetyApi.setPushToken({ token, language });
    told = `${token}:${language}`;
    collector?.close();
    return;
  }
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
  noticeCollector()?.close();
}

export function useAwayNotices() {
  const { i18n: current } = useTranslation();
  useEffect(() => {
    const attempt = () => void startAwayNotices().catch(() => undefined);
    attempt();
    // El permiso puede darse en los ajustes del móvil y volver.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') attempt();
    });
    return () => listener.remove();
  }, [current.language]);
}
