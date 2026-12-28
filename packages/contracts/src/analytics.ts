import { z } from 'zod';

/**
 * Eventos de uso (TRV-12): una lista cerrada, sin texto libre ni identificadores. Se cuentan por día,
 * pilar y recorrido; nunca se guarda quién los hizo.
 */
export const ANALYTICS_EVENTS = [
  'pilar.abierto',
  'social.publicado',
  'citas.like',
  'citas.match',
  'mensajes.chat-abierto',
  'soporte.caso-abierto',
  'plus.suscrito',
  'invitacion.compartida',
  /** Paso de un pilar a otro desde un acceso directo (TRV-06). */
  'recorrido.cruzado',
  /** Primera pantalla en menos o más de 2 s desde que carga la app (NFR-04). */
  'app.arranque-rapido',
  'app.arranque-lento',
] as const;
export const AnalyticsEventNameSchema = z.enum(ANALYTICS_EVENTS);
export type AnalyticsEventName = z.infer<typeof AnalyticsEventNameSchema>;

export const ANALYTICS_AREAS = [
  'nucleo',
  'social',
  'banco',
  'trabajo',
  'citas',
  'comida',
  'tienda',
] as const;
export const AnalyticsAreaSchema = z.enum(ANALYTICS_AREAS);
export type AnalyticsArea = z.infer<typeof AnalyticsAreaSchema>;

export const AnalyticsEventSchema = z
  .object({
    name: AnalyticsEventNameSchema,
    area: AnalyticsAreaSchema,
    /** Solo en `recorrido.cruzado`: el pilar de destino. */
    to: AnalyticsAreaSchema.optional(),
  })
  .strict();
export type AnalyticsEvent = z.infer<typeof AnalyticsEventSchema>;

export const ANALYTICS_BATCH_MAX = 50;
export const AnalyticsBatchSchema = z
  .object({ events: z.array(AnalyticsEventSchema).min(1).max(ANALYTICS_BATCH_MAX) })
  .strict();
export type AnalyticsBatch = z.infer<typeof AnalyticsBatchSchema>;

/** Recuento de un día para el panel interno. */
export const AnalyticsCountSchema = z
  .object({
    day: z.string(),
    name: AnalyticsEventNameSchema,
    area: AnalyticsAreaSchema,
    to: AnalyticsAreaSchema.nullable(),
    count: z.number().int(),
  })
  .strict();
export type AnalyticsCount = z.infer<typeof AnalyticsCountSchema>;
