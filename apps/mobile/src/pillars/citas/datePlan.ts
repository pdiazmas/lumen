import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import type { MessagingRuntime } from '@/messaging/runtime';
import { reminderChannel } from '@/shell/reminderChannel';
import { noticeLink } from '@/shell/useNotificationLinks';
import { secureValue } from '@/state/secureValue';
import { onSignOut, useSession } from '@/state/session';

/** Cita compartida con un contacto de confianza (CIT-23). Solo vive en este móvil. */
export interface DatePlan {
  matchId: string;
  matchName: string;
  /** Nombre completo y usuario, para que el contacto pueda decir quién es. Falta en las antiguas. */
  matchWho?: string;
  contactId: string;
  contactName: string;
  place: string;
  startsAt: string;
  /** Cuándo preguntar si todo va bien, o null si no se va a preguntar. */
  checkAt: string | null;
  /** Se pidió la pregunta y el móvil no deja programarla: la pantalla no puede prometerla. */
  checkDenied?: boolean;
}

/** Cuándo es la próxima cita: con dos semanas de margen, el día de la semana no basta. */
export const DATE_FORMAT = {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
} as const;

/** A qué hora se pregunta si todo va bien: dos horas después de empezar. */
export const CHECK_AFTER_MS = 2 * 3600_000;
/** Cuánto se espera a la ubicación exacta antes de mandar la última conocida. */
export const LOCATE_MS = 15_000;
const CHECK_ID = 'citas-comprobacion';
/** Dónde y con quién es la cita: en el llavero, como todo lo sensible del móvil (SEC-05). */
const stored = secureValue<DatePlan & { accountId?: string }>('lumen.citas.cita');
onSignOut(() => void stored.clear().catch(() => undefined));

/** Pasado este tiempo ya no está en curso, y más tarde deja de guardarse con quién y dónde fue. */
const OVER_MS = 12 * 3600_000;
const FORGET_MS = 3 * 24 * 3600_000;

/** Avisada, en curso o ya pasada, si nadie la ha terminado. */
export function datePhase({ startsAt }: DatePlan): 'planned' | 'inProgress' | 'over' {
  const elapsed = Date.now() - Date.parse(startsAt);
  if (elapsed < 0) return 'planned';
  return elapsed < OVER_MS ? 'inProgress' : 'over';
}

/**
 * La cita en curso de quien tiene la sesión abierta. La de otra cuenta que usó este móvil se borra, y
 * la de hace días también: ni se enseña ni se puede escribir a su contacto de confianza.
 */
export async function activeDate(): Promise<DatePlan | null> {
  const saved = await stored.load();
  const me = useSession.getState().account?.id;
  // Sin saber todavía de quién es la sesión (abierta sin conexión), ni se enseña ni se borra.
  if (!saved || !me) return null;
  const { accountId, ...plan } = saved;
  if (accountId === me && Date.now() - Date.parse(plan.startsAt) < FORGET_MS) return plan;
  await stored.clear();
  return null;
}

/** Programa la pregunta y dice si ha podido: sin permiso o con un fallo del sistema, no. */
async function scheduleCheck(at: string, body: string): Promise<boolean> {
  try {
    await Notifications.cancelScheduledNotificationAsync(CHECK_ID);
    if (!(await Notifications.requestPermissionsAsync()).granted) return false;
    await Notifications.scheduleNotificationAsync({
      identifier: CHECK_ID,
      content: { title: 'LUMEN', body, data: noticeLink('/citas/cita-en-curso') },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(at),
        channelId: await reminderChannel('pedidos'),
      },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Avisa al contacto por el chat cifrado (nunca por el servidor) y programa la pregunta. La cita se
 * guarda en cuanto sale el aviso: si falla lo demás, «Necesito ayuda» ya está a mano. El texto de la
 * notificación es genérico: no dice con quién ni dónde (SEC-05).
 */
export async function startDate(
  runtime: MessagingRuntime,
  plan: DatePlan,
  texts: { share: string; check: string },
): Promise<void> {
  await runtime.sendText(plan.contactId, 'social', texts.share);
  const accountId = useSession.getState().account?.id;
  await stored.save({ ...plan, accountId, checkAt: null, checkDenied: plan.checkAt !== null });
  if (plan.checkAt && (await scheduleCheck(plan.checkAt, texts.check)))
    await stored.save({ ...plan, accountId });
}

/** Termina o cancela la cita. Con `text`, antes le dice al contacto cómo ha quedado; si eso falla, no termina. */
export async function endDate(runtime: MessagingRuntime, plan: DatePlan, text: string | null) {
  if (text) await runtime.sendText(plan.contactId, 'social', text);
  await stored.clear();
  await Notifications.cancelScheduledNotificationAsync(CHECK_ID).catch(() => undefined);
}

/** La ubicación exacta, o la última conocida si el GPS no contesta a tiempo. */
async function position() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOCATE_MS);
  });
  try {
    const exact = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return (
      (await Promise.race([exact.catch(() => null), late])) ??
      (await Location.getLastKnownPositionAsync())
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Ubicación exacta para pedir ayuda, solo si se da permiso; enlace a un mapa libre. */
export async function helpLocation(): Promise<string | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const found = await position();
  if (!found) return null;
  const { coords } = found;
  const lat = coords.latitude.toFixed(5);
  const lon = coords.longitude.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}
