import { z } from 'zod';
import { IsoDateTimeSchema, knownOnly } from './common';
import { PublicProfileSchema } from './identity';

/**
 * Centro transversal del Núcleo: avisos de todos los pilares (TRV-04) y lo destacado de cada uno
 * en Inicio (TRV-02). El Núcleo no guarda nada de los pilares: cada uno aporta sus avisos al
 * pedirlos, y el Núcleo solo los junta y recuerda cuándo se vieron por última vez (D-93).
 */
export const NOTICE_TOPICS = [
  'seguridad',
  'social',
  'citas',
  'banco',
  'trabajo',
  'comida',
  'tienda',
] as const;
export const NoticeTopicSchema = z.enum(NOTICE_TOPICS);
export type NoticeTopic = z.infer<typeof NoticeTopicSchema>;

export const NOTICE_KINDS = [
  'seguridad.session',
  'seguridad.decision',
  'seguridad.measure',
  'seguridad.appeal',
  'seguridad.soporte',
  'seguridad.verificacion',
  'seguridad.approval',
  'social.like',
  'social.comment',
  'social.mention',
  'social.follow',
  'social.collab',
  'social.event',
  'social.eventCancelled',
  'social.request',
  'social.accepted',
  'citas.match',
  'citas.like',
  'banco.payment',
  'banco.request',
  'banco.charge',
  'banco.income',
  'banco.hold',
  'banco.scheduledPaid',
  'banco.scheduledFailed',
  'banco.requestPaid',
  'banco.requestDeclined',
  'banco.budget',
  'banco.cardDeclined',
  'banco.newPayee',
  'banco.scheduled',
  'trabajo.status',
  'trabajo.closed',
  'trabajo.owner',
  'trabajo.collect',
  'trabajo.unpaid',
  'trabajo.contract',
  'trabajo.invite',
  'trabajo.applicants',
  'trabajo.signed',
  'trabajo.voided',
  'trabajo.hidden',
  'trabajo.owed',
  'comida.table',
  'comida.denied',
  'comida.rejected',
  'comida.tableCancelled',
  'comida.order',
  'comida.booking',
  'comida.bookingGone',
  'comida.claim',
  'comida.verdict',
  'tienda.shipped',
  'tienda.order',
  'tienda.return',
  'tienda.claim',
  'tienda.disputed',
  'tienda.cancelled',
  'tienda.refunded',
  'tienda.paid',
  'tienda.delivered',
  'tienda.verdict',
  'tienda.review',
  'tienda.returnReady',
  'tienda.returnAsked',
  'tienda.returnComing',
  'tienda.returnEnding',
  'tienda.returnLapsed',
  'tienda.recalled',
  'tienda.dispatch',
] as const;
export const NoticeKindSchema = z.enum(NOTICE_KINDS);
export type NoticeKind = z.infer<typeof NoticeKindSchema>;

/** Un aviso. El texto lo pone el móvil según `kind`; aquí no viaja contenido de los pilares. */
export const NoticeSchema = z
  .object({
    /** Estable entre peticiones: `kind:ref`. */
    id: z.string().max(200),
    topic: NoticeTopicSchema,
    kind: NoticeKindSchema,
    /** Quién lo ha hecho, si se puede decir (un like de Citas sin plan no lo dice). */
    actors: z.array(PublicProfileSchema).max(3),
    /** Cuántas personas más, además de `actors`. */
    others: z.number().int().min(0),
    /** A qué lleva: publicación, cuenta, historia o sesión, según `kind`. */
    ref: z.string().max(100).nullable(),
    /** Dato corto sin contenido privado, como el nombre del aparato de una sesión nueva. */
    detail: z.string().max(100).nullable(),
    at: IsoDateTimeSchema,
  })
  .strict();
export type Notice = z.infer<typeof NoticeSchema>;

/** Un aviso sin personas: `key` lo distingue de los demás de su tipo. */
export const noticeOf = (
  kind: NoticeKind,
  key: string,
  { at, ...rest }: { at: Date } & Partial<Pick<Notice, 'ref' | 'detail' | 'others'>>,
): Notice => ({
  id: `${kind}:${key}`,
  topic: NoticeTopicSchema.parse(kind.split('.')[0]),
  kind,
  actors: [],
  others: 0,
  ref: null,
  detail: null,
  at: at.toISOString(),
  ...rest,
});

/** Un aviso por cada `ref` con lo que tiene esperando; `rows`, de lo más reciente a lo más viejo. */
export function noticePerRef(
  kind: NoticeKind,
  rows: { id: string; ref: string; at: Date }[],
): Notice[] {
  const latest = new Map<string, Notice>();
  for (const { id, ref, at } of rows) {
    const known = latest.get(ref);
    if (known) known.others += 1;
    else latest.set(ref, noticeOf(kind, id, { ref, at }));
  }
  return [...latest.values()];
}

export const NoticesSchema = z
  .object({
    notices: z.array(NoticeSchema),
    /** Avisos posteriores a la última vez que se abrió el centro. */
    unread: z.number().int().min(0),
    /** Temas que no han contestado: sus avisos no van en la lista, pero puede haberlos. */
    failed: z.array(NoticeTopicSchema).optional(),
  })
  .strict();
export type Notices = z.infer<typeof NoticesSchema>;

/**
 * La primera app repartida (2cb7d19) rechaza la lista entera si trae un tipo que no conoce: a quien no
 * dice que los tolera se le mandan solo los que ella conoce. Se puede quitar todo esto cuando ya no
 * quede ninguna instalada.
 */
export const NoticesQuerySchema = z.object({ tolerant: z.literal('1').optional() }).strict();
export type NoticesQuery = z.infer<typeof NoticesQuerySchema>;
const FIRST_APP_KINDS: ReadonlySet<NoticeKind> = new Set<NoticeKind>([
  'seguridad.session',
  'seguridad.decision',
  'seguridad.soporte',
  'social.like',
  'social.comment',
  'social.mention',
  'social.follow',
  'social.collab',
  'social.event',
  'citas.match',
  'citas.like',
  'banco.payment',
  'banco.request',
  'banco.charge',
  'banco.income',
  'banco.hold',
  'trabajo.status',
  'comida.table',
  'tienda.shipped',
  'tienda.order',
  'tienda.return',
]);

/** Un aviso como lo entiende la primera app; `null` si no se le puede dar. */
export function noticeForOldApp(notice: Notice): Notice | null {
  // Que te paguen una petición es que te pagan: antes llegaba así.
  if (notice.kind === 'banco.requestPaid') return { ...notice, kind: 'banco.payment' };
  // Que venga de vuelta llegaba con el mismo aviso que al pedirlo.
  if (notice.kind === 'tienda.returnComing') return { ...notice, kind: 'tienda.return' };
  // Abriría la historia como si fuera una publicación.
  if (notice.detail === STORY_MENTION) return { ...notice, ref: null, detail: null };
  return FIRST_APP_KINDS.has(notice.kind) ? notice : null;
}

/** `detail` de una mención en una historia: `ref` es la historia y no una publicación. */
export const STORY_MENTION = 'historia';

const DatedSchema = z.object({ at: IsoDateTimeSchema });

/** Los avisos como los lee la app: tolera tipos y campos que todavía no conoce. */
export const ReceivedNoticesSchema = z
  .object({
    notices: z.array(z.unknown()),
    unread: NoticesSchema.shape.unread,
    failed: knownOnly(NoticeTopicSchema).optional(),
  })
  .transform(({ notices, ...rest }) => ({
    ...rest,
    notices: knownOnly(NoticeSchema).parse(notices),
    /** Fecha del más reciente, también si es de los que esta app no sabe enseñar: hasta ahí se ve. */
    newest: knownOnly(DatedSchema)
      .parse(notices)
      .reduce<string | null>((max, { at }) => (max && max > at ? max : at), null),
  }));

/** Hasta dónde se ha visto el centro: la fecha del aviso más reciente que se enseñó. */
export const NoticesSeenSchema = z.object({ until: IsoDateTimeSchema.optional() }).strict();
export type NoticesSeen = z.infer<typeof NoticesSeenSchema>;

export const HOME_ITEM_KINDS = [
  'citas.matches',
  'citas.likes',
  'social.posts',
  'banco.requests',
] as const;
export const HomeItemKindSchema = z.enum(HOME_ITEM_KINDS);

/** Lo relevante de un pilar para «Para ti» en Inicio (m-trv-inicio). */
export const HomeItemSchema = z
  .object({
    topic: NoticeTopicSchema,
    kind: HomeItemKindSchema,
    actors: z.array(PublicProfileSchema).max(3),
    count: z.number().int().min(1),
    at: IsoDateTimeSchema,
  })
  .strict();
export type HomeItem = z.infer<typeof HomeItemSchema>;

export const HomeSchema = z
  .object({
    items: z.array(HomeItemSchema),
    unread: z.number().int().min(0),
    /** Pilares que no han contestado: ni sus tarjetas ni sus avisos están contados. */
    failed: z.array(NoticeTopicSchema).optional(),
  })
  .strict();
export type Home = z.infer<typeof HomeSchema>;

/** Inicio como lo lee la app: tolera lo que todavía no conoce. */
export const ReceivedHomeSchema = z.object({
  items: knownOnly(HomeItemSchema),
  unread: HomeSchema.shape.unread,
  failed: knownOnly(NoticeTopicSchema).optional(),
});

/** Quién pide: su cuenta y su sesión (para no avisarle de la sesión que está usando). */
export interface CenterViewer {
  accountId: string;
  sessionId: string;
}

/** Lo que cada pilar o módulo aporta al centro. Cada uno filtra bloqueos y visibilidad. */
export interface CenterSource {
  topic: NoticeTopic;
  notices?(viewer: CenterViewer): Promise<Notice[]>;
  homeItems?(viewer: CenterViewer): Promise<HomeItem[]>;
}
