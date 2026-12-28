import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import type { PublicProfile } from '@lumen/contracts';
import { useCallback } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { DATE_CHECK_ID } from '@/shell/comeBack';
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
  /** Cuándo pidió ayuda por última vez, para que lo siga viendo al volver a la pantalla. */
  helpedAt?: string;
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
/** Dónde y con quién es la cita: en el llavero, como todo lo sensible del móvil (SEC-05). */
const stored = secureValue<DatePlan & { accountId?: string }>('lumen.citas.cita');
/** A quién se avisó la última vez: suele ser la misma persona, y así no hay que buscarla. */
const trusted = secureValue<{ accountId?: string; contact: PublicProfile }>('lumen.citas.contacto');
// Si la sesión la cierra el servidor en plena cita, siguen aquí para cuando esa persona vuelva a entrar.
onSignOut(() => {
  if (useSession.getState().expelled) return;
  for (const value of [stored, trusted]) void value.clear().catch(() => undefined);
});

/** Pasado este tiempo ya no está en curso, y más tarde deja de guardarse con quién y dónde fue. */
const OVER_MS = 12 * 3600_000;
const FORGET_MS = 3 * 24 * 3600_000;

export type DatePhase = 'planned' | 'inProgress' | 'over';

/** Avisada, en curso o ya pasada, si nadie la ha terminado. */
export function datePhase({ startsAt }: DatePlan): DatePhase {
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
  await silence();
  return null;
}

/** Cambia algo de la cita guardada, si sigue ahí. */
async function change(values: Partial<DatePlan>): Promise<void> {
  const saved = await stored.load();
  if (saved) await stored.save({ ...saved, ...values });
}

const isAllowed = () =>
  Notifications.getPermissionsAsync().then(
    ({ granted }) => granted,
    () => true,
  );

/** Se pidió sin permiso y ya lo hay: se programa como si lo hubiera habido desde el principio. */
async function askAfterAll(plan: DatePlan, body: string): Promise<DatePlan> {
  if (!(await isAllowed())) return plan;
  const first = Date.parse(plan.startsAt) + CHECK_AFTER_MS;
  const now = Date.now();
  const checkAt = new Date(first > now ? first : now + CHECK_AFTER_MS).toISOString();
  if (!(await scheduleCheck(checkAt, body))) return plan;
  const asked = { checkAt, checkDenied: false };
  await change(asked);
  return { ...plan, ...asked };
}

/**
 * La cita y qué pasa ahora con la pregunta, que no se promete si se ha quitado el permiso. `asked`: ya
 * se ha preguntado. `next`: cuándo se va a preguntar.
 */
export async function currentDate(
  body: string,
): Promise<{ plan: DatePlan | null; asked: boolean; next: string | null }> {
  const saved = await activeDate();
  const plan = saved?.checkDenied ? await askAfterAll(saved, body) : saved;
  if (!plan?.checkAt) return { plan, asked: false, next: null };
  // Cuenta desde que se pregunta: en una cita larga, la segunda pregunta llega pasadas las doce horas.
  const elapsed = Date.now() - Date.parse(plan.checkAt);
  if (elapsed >= 0) return { plan, asked: elapsed < OVER_MS, next: null };
  if (await isAllowed()) return { plan, asked: false, next: plan.checkAt };
  return { plan: { ...plan, checkDenied: true }, asked: false, next: null };
}

/** Ha pedido ayuda ahora. */
export const noteHelp = () => change({ helpedAt: new Date().toISOString() });

export async function lastContact(): Promise<PublicProfile | null> {
  const saved = await trusted.load();
  return saved && saved.accountId === useSession.getState().account?.id ? saved.contact : null;
}

/**
 * Si esa persona te ha escrito alguna vez en LUMEN. Si no, tu mensaje le llega como solicitud, sin
 * aviso, o no le llega: no se puede contar con que lo vea.
 */
export function useHasWritten(contactId: string | undefined): boolean {
  const read = useCallback(
    async (runtime: MessagingRuntime) =>
      !contactId || (await runtime.thread('social', contactId)).some(({ mine }) => !mine),
    [contactId],
  );
  return useMessagingData(read) ?? true;
}

/** Quita la pregunta, la programada y la que ya se está enseñando. */
async function silence(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(DATE_CHECK_ID).catch(() => undefined);
  await Notifications.dismissNotificationAsync(DATE_CHECK_ID).catch(() => undefined);
}

/** Programa la pregunta y dice si ha podido: sin permiso o con un fallo del sistema, no. */
async function scheduleCheck(at: string, body: string): Promise<boolean> {
  try {
    if (!(await Notifications.requestPermissionsAsync()).granted) return false;
    await Notifications.scheduleNotificationAsync({
      identifier: DATE_CHECK_ID,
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
  contact?: PublicProfile,
): Promise<void> {
  await runtime.sendText(plan.contactId, 'social', texts.share);
  const accountId = useSession.getState().account?.id;
  await stored.save({ ...plan, accountId, checkAt: null, checkDenied: plan.checkAt !== null });
  // La de una cita anterior, aunque para esta no se pida.
  await silence();
  if (plan.checkAt && (await scheduleCheck(plan.checkAt, texts.check)))
    await stored.save({ ...plan, accountId });
  if (contact) await trusted.save({ accountId, contact }).catch(() => undefined);
}

/** «Todo bien, seguimos»: se vuelve a preguntar dentro de otras dos horas. */
export async function askAgain(body: string): Promise<void> {
  const checkAt = new Date(Date.now() + CHECK_AFTER_MS).toISOString();
  await silence();
  const asked = await scheduleCheck(checkAt, body);
  await change({ checkAt: asked ? checkAt : null, checkDenied: !asked });
}

/** Termina o cancela la cita. Con `text`, antes le dice al contacto cómo ha quedado; si eso falla, no termina. */
export async function endDate(runtime: MessagingRuntime, plan: DatePlan, text: string | null) {
  if (text) await runtime.sendText(plan.contactId, 'social', text);
  await stored.clear();
  await silence();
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
