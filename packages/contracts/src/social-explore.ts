import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { SocialCardSchema } from './social';
import { LOCATION_MAX, LumenTagRefSchema, PostSchema } from './social-posts';

/** Intereses de Explorar (m-soc-explorar): cada uno reúne unas etiquetas (SOC-12). */
export const INTERESTS = {
  comida: ['comida', 'receta', 'recetas', 'restaurante', 'cocina', 'brunch', 'cafe'],
  musica: ['musica', 'concierto', 'festival', 'directo', 'vinilo'],
  deporte: ['deporte', 'running', 'futbol', 'bici', 'gym', 'yoga', 'surf'],
  viajes: ['viajes', 'viaje', 'playa', 'montaña', 'travel', 'escapada'],
  arte: ['arte', 'ilustracion', 'fotografia', 'museo', 'diseño', 'pintura'],
} as const;
export type Interest = keyof typeof INTERESTS;
export const InterestSchema = z.enum(Object.keys(INTERESTS) as [Interest, ...Interest[]]);

export const ExploreQuerySchema = z
  .object({ interest: InterestSchema.optional(), cursor: z.string().max(120).optional() })
  .strict();
export type ExploreQuery = z.infer<typeof ExploreQuerySchema>;

export const ExploreSearchQuerySchema = z
  .object({ q: z.string().trim().min(1).max(LOCATION_MAX) })
  .strict();
export type ExploreSearchQuery = z.infer<typeof ExploreSearchQuerySchema>;

export const ExploreSearchSchema = z
  .object({
    accounts: z.array(SocialCardSchema),
    tags: z.array(z.object({ tag: z.string(), posts: z.number().int() }).strict()),
    places: z.array(z.object({ name: z.string(), posts: z.number().int() }).strict()),
  })
  .strict();
export type ExploreSearch = z.infer<typeof ExploreSearchSchema>;

export const PlaceQuerySchema = z
  .object({
    name: z.string().trim().min(1).max(LOCATION_MAX),
    cursor: z.string().max(120).optional(),
  })
  .strict();
export type PlaceQuery = z.infer<typeof PlaceQuerySchema>;

/** Publicaciones que etiquetan un restaurante o una oferta (SOC-21, SOC-23). */
export const TaggedQuerySchema = LumenTagRefSchema.extend({
  cursor: z.string().max(120).optional(),
}).strict();
export type TaggedQuery = z.infer<typeof TaggedQuerySchema>;

/** Repost con una nota opcional (SOC-14): sale en el perfil con crédito al autor. */
export const REPOST_NOTE_MAX = 150;
export const RepostCreateSchema = z
  .object({ note: z.string().trim().max(REPOST_NOTE_MAX).nullable() })
  .strict();
export type RepostCreate = z.infer<typeof RepostCreateSchema>;

export const RepostSchema = z
  .object({ post: PostSchema, note: z.string().nullable(), at: IsoDateTimeSchema })
  .strict();
export type Repost = z.infer<typeof RepostSchema>;

export const RepostPageSchema = z
  .object({ reposts: z.array(RepostSchema), next: z.string().nullable() })
  .strict();
export type RepostPage = z.infer<typeof RepostPageSchema>;

/** Colaboraciones (SOC-16): hasta 5 coautores invitados que aceptan. */
export const COLLABORATORS_MAX = 5;
export const CollaboratorsRequestSchema = z
  .object({
    accountIds: z
      .array(IdSchema)
      .max(COLLABORATORS_MAX)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
export type CollaboratorsRequest = z.infer<typeof CollaboratorsRequestSchema>;

export const CollaborationAnswerSchema = z.object({ accept: z.boolean() }).strict();
export type CollaborationAnswer = z.infer<typeof CollaborationAnswerSchema>;

export const ArchiveRequestSchema = z.object({ archived: z.boolean() }).strict();
export type ArchiveRequest = z.infer<typeof ArchiveRequestSchema>;
