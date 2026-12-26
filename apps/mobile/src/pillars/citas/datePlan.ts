import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import type { MessagingRuntime } from '@/messaging/runtime';
import { reminderChannel } from '@/shell/reminderChannel';
import { secureValue } from '@/state/secureValue';
import { onSignOut, useSession } from '@/state/session';

/** Cita compartida con un contacto de confianza (CIT-23). Solo vive en este móvil. */
export interface DatePlan {
  matchId: string;
  matchName: string;
  contactId: string;
  contactName: string;
  place: string;
  startsAt: string;
  /** Cuándo preguntar si todo va bien, o null. */
  checkAt: string | null;
}

/** A qué hora se pregunta si todo va bien: dos horas después de empezar. */
export const CHECK_AFTER_MS = 2 * 3600_000;
const CHECK_ID = 'citas-comprobacion';
/** Dónde y con quién es la cita: en el llavero, como todo lo sensible del móvil (SEC-05). */
const stored = secureValue<DatePlan & { accountId?: string }>('lumen.citas.cita');
onSignOut(() => void stored.clear().catch(() => undefined));

/**
 * La cita en curso de quien tiene la sesión abierta. La de otra cuenta que usó este móvil se borra:
 * ni se enseña ni se puede escribir a su contacto de confianza.
 */
export async function activeDate(): Promise<DatePlan | null> {
  const saved = await stored.load();
  const me = useSession.getState().account?.id;
  // Sin saber todavía de quién es la sesión (abierta sin conexión), ni se enseña ni se borra.
  if (!saved || !me) return null;
  const { accountId, ...plan } = saved;
  if (accountId === me) return plan;
  await stored.clear();
  return null;
}

/**
 * Avisa al contacto por el chat cifrado (nunca por el servidor) y programa la pregunta. El aviso
 * de la notificación es genérico: no dice con quién ni dónde (SEC-05).
 */
export async function startDate(
  runtime: MessagingRuntime,
  plan: DatePlan,
  texts: { share: string; check: string },
): Promise<void> {
  await runtime.sendText(plan.contactId, 'social', texts.share);
  await Notifications.cancelScheduledNotificationAsync(CHECK_ID);
  if (plan.checkAt && (await Notifications.requestPermissionsAsync()).granted) {
    await Notifications.scheduleNotificationAsync({
      identifier: CHECK_ID,
      content: { title: 'LUMEN', body: texts.check },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(plan.checkAt),
        channelId: await reminderChannel('pedidos'),
      },
    });
  }
  await stored.save({ ...plan, accountId: useSession.getState().account?.id });
}

/** Termina la cita y le dice al contacto que todo va bien. */
export async function endDate(runtime: MessagingRuntime, plan: DatePlan, text: string) {
  await runtime.sendText(plan.contactId, 'social', text);
  await Notifications.cancelScheduledNotificationAsync(CHECK_ID);
  await stored.clear();
}

/** Ubicación exacta para pedir ayuda, solo si se da permiso; enlace a un mapa libre. */
export async function helpLocation(): Promise<string | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const { coords } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });
  const lat = coords.latitude.toFixed(5);
  const lon = coords.longitude.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}
