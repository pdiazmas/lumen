import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { reminderChannel } from './reminderChannel';

/** Hora local del recordatorio: por la tarde, nunca de noche. */
const HOUR = 19;
const MINUTE = 30;

/** Como mucho, tantos días seguidos: después LUMEN deja de insistir. */
export const MAX_DAYS = 4;

const identifier = (day: number) => `volver-${day}`;

/** Las 19:30 de dentro de `day` días. */
function reminderDate(now: Date, day: number): Date {
  const date = new Date(now);
  date.setDate(date.getDate() + day);
  date.setHours(HOUR, MINUTE, 0, 0);
  return date;
}

/**
 * En iOS se programa por el calendario y no por un instante: de viaje suena a las 19:30 de donde se
 * esté. Android solo admite el instante; se corrige al volver a abrir la app.
 */
function triggerFor(
  date: Date,
  channelId: string,
): Notifications.SchedulableNotificationTriggerInput {
  if (Platform.OS !== 'ios') {
    return { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId };
  }
  return {
    type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: HOUR,
    minute: MINUTE,
    repeats: false,
  };
}

let queue: Promise<unknown> = Promise.resolve();

/** Una petición detrás de otra: apagar los recordatorios mientras se programaban no deja ninguno. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

/** La pregunta de si todo va bien en una cita (CIT-23). */
export const DATE_CHECK_ID = 'citas-comprobacion';

/** Al cerrar la sesión: todo lo programado (también eventos y citas) era de quien se va. */
export const cancelEveryReminder = () =>
  inTurn(() => Notifications.cancelAllScheduledNotificationsAsync());

/** Lo mismo cuando la cierra el servidor, sin quitar la de una cita que puede estar pasando ahora. */
export const cancelMostReminders = () =>
  inTurn(async () => {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter(({ identifier: id }) => id !== DATE_CHECK_ID)
        .map(({ identifier: id }) => Notifications.cancelScheduledNotificationAsync(id)),
    );
  });

/**
 * Recordatorios para volver a LUMEN: uno por día durante los próximos días, cada uno sobre un
 * apartado. Se reprograman cada vez que se abre la app, así que solo suenan si llevas al menos un
 * día sin entrar. El texto es genérico: se ve con el móvil bloqueado y no cuenta nada tuyo (SEC-05).
 * No pide permiso: solo se programan si las notificaciones ya están permitidas.
 */
export const scheduleComeBack = (texts: string[], enabled: boolean, now = new Date()) =>
  inTurn(async () => {
    await Promise.all(
      Array.from({ length: MAX_DAYS }, (_, day) =>
        Notifications.cancelScheduledNotificationAsync(identifier(day)),
      ),
    );
    if (!enabled) return;
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) return;
    const channelId = await reminderChannel('volver');
    for (const [day, body] of texts.slice(0, MAX_DAYS).entries()) {
      await Notifications.scheduleNotificationAsync({
        identifier: identifier(day),
        content: { title: 'LUMEN', body, sound: true },
        trigger: triggerFor(reminderDate(now, day + 1), channelId),
      });
    }
  });
