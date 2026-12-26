import * as Notifications from 'expo-notifications';
import { reminderChannel } from '@/shell/reminderChannel';

/** Recordatorios de un evento (MSG-14): un día antes y una hora antes, programados en el móvil. */
const OFFSETS = [
  { ms: 24 * 3600_000, key: 'day' },
  { ms: 3600_000, key: 'hour' },
] as const;

type ReminderTexts = Record<(typeof OFFSETS)[number]['key'], string>;

const identifier = (eventId: string, key: string) => `evento-${eventId}-${key}`;

export async function cancelEventReminders(eventId: string): Promise<void> {
  await Promise.all(
    OFFSETS.map(({ key }) =>
      Notifications.cancelScheduledNotificationAsync(identifier(eventId, key)),
    ),
  );
}

/** Si el móvil deja avisar: sin permiso no hay recordatorio, y hay que decirlo. */
export const remindersAllowed = async (): Promise<boolean> =>
  (await Notifications.getPermissionsAsync()).granted;

/**
 * El texto del aviso es genérico: la notificación se ve con el móvil bloqueado y no debe enseñar
 * el contenido del chat (SEC-05).
 */
export async function scheduleEventReminders(
  eventId: string,
  startsAt: string,
  texts: ReminderTexts,
  now = Date.now(),
): Promise<void> {
  await cancelEventReminders(eventId);
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return;
  const channelId = await reminderChannel('pedidos');
  for (const { ms, key } of OFFSETS) {
    const date = new Date(Date.parse(startsAt) - ms);
    if (date.getTime() <= now) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: identifier(eventId, key),
      content: { title: 'LUMEN', body: texts[key] },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId },
    });
  }
}
