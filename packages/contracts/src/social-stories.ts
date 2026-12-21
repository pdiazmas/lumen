import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { PublicProfileSchema, UsernameSchema } from './identity';
import { LinkSchema } from './social';
import { MediaSchema } from './social-posts';

/** Una historia dura 24 horas (SOC-08). */
export const STORY_HOURS = 24;
export const STORY_STICKERS_MAX = 5;
export const POLL_OPTIONS = { min: 2, max: 4 } as const;
export const STORY_ANSWER_MAX = 200;
export const HIGHLIGHT_TITLE_MAX = 20;
export const HIGHLIGHT_STORIES_MAX = 100;

const short = (max: number) => z.string().trim().min(1).max(max);

/** Stickers de encuesta, pregunta, enlace, lugar, música y mención (m-soc-historia-crear). */
export const StickerSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('encuesta'),
      question: short(80),
      options: z.array(short(25)).min(POLL_OPTIONS.min).max(POLL_OPTIONS.max),
    })
    .strict(),
  z.object({ kind: z.literal('pregunta'), prompt: short(80) }).strict(),
  z.object({ kind: z.literal('enlace'), url: LinkSchema }).strict(),
  z.object({ kind: z.literal('lugar'), name: short(60) }).strict(),
  /** Solo título y artista: no hay catálogo de música con licencia (D-59). */
  z.object({ kind: z.literal('musica'), title: short(60), artist: short(60) }).strict(),
  z.object({ kind: z.literal('mencion'), username: UsernameSchema }).strict(),
]);
export type Sticker = z.infer<typeof StickerSchema>;

/** Para todos los que pueden verte o solo para tus mejores amigos (SOC-03). */
export const StoryAudienceSchema = z.enum(['todos', 'mejores-amigos']);
export type StoryAudience = z.infer<typeof StoryAudienceSchema>;

export const StoryCreateSchema = z
  .object({
    mediaId: IdSchema,
    audience: StoryAudienceSchema,
    stickers: z
      .array(StickerSchema)
      .max(STORY_STICKERS_MAX)
      .refine((list) => list.filter((s) => s.kind === 'encuesta').length <= 1)
      .refine((list) => list.filter((s) => s.kind === 'pregunta').length <= 1),
  })
  .strict();
export type StoryCreate = z.infer<typeof StoryCreateSchema>;

export const StorySchema = z
  .object({
    id: IdSchema,
    author: PublicProfileSchema,
    media: MediaSchema,
    audience: StoryAudienceSchema,
    stickers: z.array(StickerSchema),
    createdAt: IsoDateTimeSchema,
    expiresAt: IsoDateTimeSchema,
    seen: z.boolean(),
    own: z.boolean(),
    /** Votos por opción: solo los ve quien ha votado y la autora. */
    poll: z
      .object({ votes: z.array(z.number().int()).nullable(), voted: z.number().int().nullable() })
      .strict()
      .nullable(),
  })
  .strict();
export type Story = z.infer<typeof StorySchema>;

/** Historias activas de una cuenta en la fila del feed. */
export const StoryRingSchema = z
  .object({ author: PublicProfileSchema, stories: z.array(StorySchema), seen: z.boolean() })
  .strict();
export type StoryRing = z.infer<typeof StoryRingSchema>;

export const StoryTraySchema = z.object({ rings: z.array(StoryRingSchema) }).strict();
export type StoryTray = z.infer<typeof StoryTraySchema>;

export const StoryListSchema = z.object({ stories: z.array(StorySchema) }).strict();
export type StoryList = z.infer<typeof StoryListSchema>;

export const PollVoteSchema = z.object({ option: z.number().int().min(0) }).strict();
export type PollVote = z.infer<typeof PollVoteSchema>;

export const StoryAnswerSchema = z.object({ text: short(STORY_ANSWER_MAX) }).strict();
export type StoryAnswer = z.infer<typeof StoryAnswerSchema>;

/** Lo que solo ve la autora: quién la ha visto y las respuestas a su pregunta. */
export const StoryInsightsSchema = z
  .object({
    viewers: z.array(PublicProfileSchema),
    votes: z.array(z.number().int()).nullable(),
    answers: z.array(
      z.object({ author: PublicProfileSchema, text: z.string(), at: IsoDateTimeSchema }).strict(),
    ),
  })
  .strict();
export type StoryInsights = z.infer<typeof StoryInsightsSchema>;

/** Destacadas: historias guardadas en el perfil por temas (SOC-09). */
export const HighlightSaveSchema = z
  .object({
    title: short(HIGHLIGHT_TITLE_MAX),
    storyIds: z
      .array(IdSchema)
      .min(1)
      .max(HIGHLIGHT_STORIES_MAX)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
export type HighlightSave = z.infer<typeof HighlightSaveSchema>;

export const HighlightSchema = z
  .object({ id: IdSchema, title: z.string(), cover: IdSchema.nullable(), count: z.number().int() })
  .strict();
export type Highlight = z.infer<typeof HighlightSchema>;

export const HighlightListSchema = z.object({ highlights: z.array(HighlightSchema) }).strict();
export type HighlightList = z.infer<typeof HighlightListSchema>;

export const HighlightDetailSchema = HighlightSchema.extend({
  stories: z.array(StorySchema),
}).strict();
export type HighlightDetail = z.infer<typeof HighlightDetailSchema>;
