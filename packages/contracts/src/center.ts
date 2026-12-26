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
  'social.like',
  'social.comment',
  'social.mention',
  'social.follow',
  'social.collab',
  'social.event',
  'social.eventCancelled',
  'social.request',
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
  'trabajo.contract',
  'comida.table',
  'comida.denied',
  'tienda.shipped',
  'tienda.order',
  'tienda.return',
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
 * Las primeras versiones de la app rechazan la lista entera si trae un tipo que no conocen: a quien
 * no dice que los tolera no se le mandan los tipos añadidos después. Se puede quitar cuando ya no
 * quede ninguna instalada.
 */
export const NoticesQuerySchema = z.object({ tolerant: z.literal('1').optional() }).strict();
export type NoticesQuery = z.infer<typeof NoticesQuerySchema>;
export const LATER_NOTICE_KINDS: ReadonlySet<NoticeKind> = new Set<NoticeKind>([
  'banco.scheduledPaid',
  'banco.scheduledFailed',
  'banco.requestPaid',
  'banco.requestDeclined',
  'banco.budget',
  'banco.cardDeclined',
  'banco.newPayee',
  'banco.scheduled',
  'social.eventCancelled',
  'social.request',
  'trabajo.contract',
]);

/** Un aviso como lo entiende una app que no tolera los nuevos; `null` si no se le puede dar. */
export function noticeForOldApp(notice: Notice): Notice | null {
  // Que te paguen una petición es que te pagan: antes llegaba así.
  if (notice.kind === 'banco.requestPaid') return { ...notice, kind: 'banco.payment' };
  return LATER_NOTICE_KINDS.has(notice.kind) ? null : notice;
}

/** Los avisos como los lee la app: tolera tipos y campos que todavía no conoce. */
export const ReceivedNoticesSchema = z.object({
  notices: knownOnly(NoticeSchema),
  unread: NoticesSchema.shape.unread,
  failed: knownOnly(NoticeTopicSchema).optional(),
});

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
  .object({ items: z.array(HomeItemSchema), unread: z.number().int().min(0) })
  .strict();
export type Home = z.infer<typeof HomeSchema>;

/** Inicio como lo lee la app: tolera lo que todavía no conoce. */
export const ReceivedHomeSchema = z.object({
  items: knownOnly(HomeItemSchema),
  unread: HomeSchema.shape.unread,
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
