import * as Notifications from 'expo-notifications';

/** Hora local del recordatorio: por la tarde, nunca de noche. */
const HOUR = 19;
const MINUTE = 30;

const identifier = (day: number) => `volver-${day}`;

async function cancel(count: number): Promise<void> {
  await Promise.all(
    Array.from({ length: count }, (_, day) =>
      Notifications.cancelScheduledNotificationAsync(identifier(day)),
    ),
  );
}

/**
 * Recordatorios para volver a LUMEN: uno por día durante los próximos días, cada uno sobre un
 * apartado. Se reprograman cada vez que se abre la app, así que solo suenan si llevas al menos un
 * día sin entrar. El texto es genérico: se ve con el móvil bloqueado y no cuenta nada tuyo (SEC-05).
 * No pide permiso: solo se programan si las notificaciones ya están permitidas.
 */
export async function scheduleComeBack(
  texts: string[],
  enabled: boolean,
  now = new Date(),
): Promise<void> {
  await cancel(Math.max(texts.length, MAX_DAYS));
  if (!enabled) return;
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return;
  for (const [day, body] of texts.slice(0, MAX_DAYS).entries()) {
    const date = new Date(now);
    date.setDate(date.getDate() + day + 1);
    date.setHours(HOUR, MINUTE, 0, 0);
    await Notifications.scheduleNotificationAsync({
      identifier: identifier(day),
      content: { title: 'LUMEN', body, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  }
}

/** Como mucho, tantos días seguidos: después LUMEN deja de insistir. */
export const MAX_DAYS = 4;
