import { z } from 'zod';
import { MusicSchema, SubtitleCueSchema } from './social-video';
import { IdSchema, IsoDateTimeSchema, visibleText } from './common';
import { USERNAME_PATTERN } from './identity';
import { SocialCardSchema, SocialPersonSchema } from './social';

/** Pie de foto y comentarios, con los mismos límites que la app de referencia (SOC-04, SOC-17). */
export const CAPTION_MAX = 2200;
export const COMMENT_MAX = 500;
/** Fotos de un carrusel (SOC-04). */
export const POST_MEDIA_MAX = 10;
export const LOCATION_MAX = 60;
/** Descripción de una foto para quien no la ve. */
export const ALT_MAX = 500;
export const COLLECTION_NAME_MAX = 40;
export const HASHTAG_MAX = 50;
/** Menciones y etiquetas que cuentan en un texto; las que pasen de ahí se quedan en texto (EST-20). */
export const MENTIONS_MAX = 20;
export const HASHTAGS_MAX = 30;
/** Una foto original antes de que el servidor la vuelva a codificar sin metadatos (SEC-31). */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const HASHTAG = String.raw`(?<![\p{L}\p{N}_&#])#([\p{L}\p{N}_]{1,${HASHTAG_MAX}})`;
const MENTION = String.raw`(?<![\p{L}\p{N}_@.])@([a-z0-9](?:[a-z0-9._]{0,33}[a-z0-9])?)`;
const RICH_TEXT = new RegExp(`${HASHTAG}|${MENTION}`, 'giu');

export type RichSegment =
  | { kind: 'text'; value: string }
  | { kind: 'hashtag'; value: string }
  | { kind: 'mention'; value: string };

/** Parte un texto en trozos de texto, #etiquetas y @menciones (SOC-30). */
export function splitRichText(text: string): RichSegment[] {
  // «é» escrita con acento combinado es la misma letra: sin unir, cortaría la etiqueta ahí.
  text = text.normalize('NFC');
  const segments: RichSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(RICH_TEXT)) {
    const [whole, tag, user] = match;
    const mention = user?.toLowerCase();
    if (mention !== undefined && !USERNAME_PATTERN.test(mention)) continue;
    if (match.index > last) segments.push({ kind: 'text', value: text.slice(last, match.index) });
    segments.push(
      tag !== undefined ? { kind: 'hashtag', value: tag } : { kind: 'mention', value: mention! },
    );
    last = match.index + whole.length;
  }
  if (last < text.length) segments.push({ kind: 'text', value: text.slice(last) });
  return segments;
}

/** Etiquetas (en minúsculas) y @usuarios de un texto, sin repetir y con tope. */
export function extractTags(text: string): { hashtags: string[]; mentions: string[] } {
  const hashtags = new Set<string>();
  const mentions = new Set<string>();
  for (const segment of splitRichText(text)) {
    if (segment.kind === 'hashtag') hashtags.add(segment.value.toLowerCase());
    if (segment.kind === 'mention') mentions.add(segment.value);
  }
  return {
    hashtags: [...hashtags].slice(0, HASHTAGS_MAX),
    mentions: [...mentions].slice(0, MENTIONS_MAX),
  };
}

export const HashtagSchema = z
  .string()
  .regex(new RegExp(`^[\\p{L}\\p{N}_]{1,${HASHTAG_MAX}}$`, 'u'))
  .transform((tag) => tag.toLowerCase());

const CaptionSchema = z.string().trim().max(CAPTION_MAX);
const LocationSchema = z.string().trim().min(1).max(LOCATION_MAX).nullable();
const MediaIdsSchema = z
  .array(IdSchema)
  .min(1)
  .max(POST_MEDIA_MAX)
  .refine((ids) => new Set(ids).size === ids.length);

/** Foto subida: el servidor la devuelve sin metadatos y con su tamaño. */
export const MediaSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(['foto', 'video']),
    width: z.number().int(),
    height: z.number().int(),
    /** Solo vídeos. */
    durationMs: z.number().int().nullable(),
    subtitles: z.array(SubtitleCueSchema),
    overlay: z.string().nullable(),
    /** Descripción escrita por quien publica; solo viene si la hay. */
    alt: z.string().optional(),
  })
  .strict();
export type Media = z.infer<typeof MediaSchema>;

/** Lo que una publicación puede etiquetar de otros pilares (SOC-21). */
export const LUMEN_TAG_KINDS = ['restaurante', 'oferta'] as const;
export const LumenTagRefSchema = z.object({ kind: z.enum(LUMEN_TAG_KINDS), id: IdSchema }).strict();
export type LumenTagRef = z.infer<typeof LumenTagRefSchema>;
/** La etiqueta ya publicada: el nombre lo pone el servidor al crearla, no quien publica. */
export const LumenTagSchema = LumenTagRefSchema.extend({ label: z.string() }).strict();
export type LumenTag = z.infer<typeof LumenTagSchema>;

export const PostCreateSchema = z
  .object({
    mediaIds: MediaIdsSchema,
    caption: CaptionSchema,
    location: LocationSchema,
    hideLikes: z.boolean(),
    /** Etiqueta visible de contenido creado con IA. */
    aiGenerated: z.boolean(),
    music: MusicSchema.nullable(),
    /** Descripción de cada foto, por su id; vacía la borra y la que no viene no cambia. */
    alts: z.record(IdSchema, z.string().trim().max(ALT_MAX)).optional(),
    /** Restaurante de Comida u oferta de Trabajo que se etiqueta; no se cambia al editar. */
    lumenTag: LumenTagRefSchema.nullable().optional(),
  })
  .strict();
export type PostCreate = z.infer<typeof PostCreateSchema>;

/** Editar tras publicar: texto, ubicación, recuento y orden de las fotos (las mismas). */
export const PostUpdateSchema = PostCreateSchema.omit({
  aiGenerated: true,
  lumenTag: true,
}).strict();
export type PostUpdate = z.infer<typeof PostUpdateSchema>;

export const PostSchema = z
  .object({
    id: IdSchema,
    author: SocialCardSchema,
    /** Coautores que han aceptado la invitación (SOC-16). */
    collaborators: z.array(SocialCardSchema),
    media: z.array(MediaSchema),
    caption: z.string(),
    location: z.string().nullable(),
    aiGenerated: z.boolean(),
    hideLikes: z.boolean(),
    /** Un solo vídeo: se ve también en Reels (SOC-05). */
    reel: z.boolean(),
    music: MusicSchema.nullable(),
    lumenTag: LumenTagSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    /** Nulo si el autor oculta el recuento y no eres tú. */
    likes: z.number().int().nullable(),
    comments: z.number().int(),
    liked: z.boolean(),
    saved: z.boolean(),
    reposted: z.boolean(),
    /** Solo lo ve su autor, en el archivo (SOC-33). */
    archived: z.boolean(),
    /** La retiró moderación: solo viene, y solo a su autora, cuando es así. */
    removed: z.literal(true).optional(),
    own: z.boolean(),
  })
  .strict();
export type Post = z.infer<typeof PostSchema>;

export const PostPageSchema = z
  .object({ posts: z.array(PostSchema), next: z.string().nullable() })
  .strict();
export type PostPage = z.infer<typeof PostPageSchema>;

/** Para ti: seguidos y recomendadas; Siguiendo: solo seguidos, por fecha; Amigos: mejores amigos. */
export const FeedModeSchema = z.enum(['para-ti', 'siguiendo', 'amigos']);
export type FeedMode = z.infer<typeof FeedModeSchema>;

export const FEED_PAGE_MAX = 20;
export const FeedQuerySchema = z
  .object({
    mode: FeedModeSchema.default('para-ti'),
    cursor: z.string().max(120).optional(),
    /** Cuántas publicaciones por página; Inicio solo enseña unas pocas. */
    limit: z.coerce.number().int().min(1).max(FEED_PAGE_MAX).default(FEED_PAGE_MAX),
  })
  .strict();
export type FeedQuery = z.infer<typeof FeedQuerySchema>;

/** Portada en pequeño, para cuadrículas y caras, o a su tamaño. */
export const MediaPosterQuerySchema = z
  .object({ tamano: z.enum(['mini', 'completa']).default('mini') })
  .strict();
export type MediaPosterQuery = z.infer<typeof MediaPosterQuerySchema>;

/** Tope de lo que cuenta un visionado: más tiempo no dice más. */
export const VIEW_DWELL_MAX_MS = 600_000;
export const VIEWS_BATCH_MAX = 50;

/**
 * Cuánto se ha mirado una publicación en el feed (SOC-11): alimenta las recomendaciones de
 * «Para ti» de esa persona y nada más. No se enseña a nadie.
 */
export const PostViewSchema = z
  .object({
    postId: IdSchema,
    dwellMs: z.number().int().min(0).max(VIEW_DWELL_MAX_MS),
    /** El vídeo se vio hasta el final. */
    completed: z.boolean(),
  })
  .strict();
export type PostView = z.infer<typeof PostViewSchema>;

export const PostViewsSchema = z
  .object({ views: z.array(PostViewSchema).min(1).max(VIEWS_BATCH_MAX) })
  .strict();
export type PostViews = z.infer<typeof PostViewsSchema>;

export const CommentCreateSchema = z.object({ body: visibleText(COMMENT_MAX) }).strict();
export type CommentCreate = z.infer<typeof CommentCreateSchema>;

export const CommentSchema = z
  .object({
    id: IdSchema,
    author: SocialCardSchema,
    body: z.string(),
    createdAt: IsoDateTimeSchema,
    likes: z.number().int(),
    liked: z.boolean(),
    /** Lo puede borrar quien lo escribió y el autor de la publicación. */
    canDelete: z.boolean(),
    /** Cuenta restringida o palabra oculta: solo lo ven quien lo escribió y el autor (SOC-24). */
    hidden: z.boolean(),
  })
  .strict();
export type Comment = z.infer<typeof CommentSchema>;

export const CommentPageSchema = z
  .object({ comments: z.array(CommentSchema), next: z.string().nullable() })
  .strict();
export type CommentPage = z.infer<typeof CommentPageSchema>;

export const LikeResponseSchema = z
  .object({ liked: z.boolean(), likes: z.number().int().nullable() })
  .strict();
export type LikeResponse = z.infer<typeof LikeResponseSchema>;

const CollectionNameSchema = z.string().trim().min(1).max(COLLECTION_NAME_MAX);

export const CollectionCreateSchema = z.object({ name: CollectionNameSchema }).strict();
export type CollectionCreate = z.infer<typeof CollectionCreateSchema>;

export const CollectionSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    count: z.number().int(),
    cover: IdSchema.nullable(),
  })
  .strict();
export type Collection = z.infer<typeof CollectionSchema>;

/** «Todo» y las colecciones propias (m-soc-guardados). */
export const SavedOverviewSchema = z
  .object({
    all: z.object({ count: z.number().int(), cover: IdSchema.nullable() }).strict(),
    collections: z.array(CollectionSchema),
  })
  .strict();
export type SavedOverview = z.infer<typeof SavedOverviewSchema>;

/** Guardar en «Todo» (null) o en una colección. */
export const SaveRequestSchema = z.object({ collectionId: IdSchema.nullable() }).strict();
export type SaveRequest = z.infer<typeof SaveRequestSchema>;

export const SavedQuerySchema = z
  .object({ collectionId: IdSchema.optional(), cursor: z.string().max(120).optional() })
  .strict();
export type SavedQuery = z.infer<typeof SavedQuerySchema>;

export const HashtagInfoSchema = z
  .object({ tag: z.string(), posts: z.number().int(), following: z.boolean() })
  .strict();
export type HashtagInfo = z.infer<typeof HashtagInfoSchema>;

export const HashtagQuerySchema = z
  .object({
    order: z.enum(['destacadas', 'recientes']).default('destacadas'),
    cursor: z.string().max(120).optional(),
  })
  .strict();
export type HashtagQuery = z.infer<typeof HashtagQuerySchema>;

export const ProfilePhotoSchema = z.object({ mediaId: IdSchema.nullable() }).strict();
export type ProfilePhoto = z.infer<typeof ProfilePhotoSchema>;

const ActivityBase = { at: IsoDateTimeSchema };
/** Lo que ha pasado con tus publicaciones y tu perfil (m-soc-actividad). */
export const ActivityItemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('like'),
      postId: IdSchema,
      cover: IdSchema.nullable(),
      actors: z.array(SocialCardSchema),
      others: z.number().int(),
      ...ActivityBase,
    })
    .strict(),
  z
    .object({
      kind: z.literal('comment'),
      postId: IdSchema,
      /** Foto de la publicación; se añadió después, y por eso no se llama `cover`. */
      preview: IdSchema.nullable().optional(),
      actor: SocialCardSchema,
      text: z.string(),
      ...ActivityBase,
    })
    .strict(),
  /** Mención en una publicación, en un comentario o en una historia (SOC-30). */
  z
    .object({
      kind: z.literal('mention'),
      postId: IdSchema.nullable(),
      storyId: IdSchema.nullable(),
      /** Foto de la publicación; se añadió después, y por eso no se llama `cover`. */
      preview: IdSchema.nullable().optional(),
      actor: SocialCardSchema,
      text: z.string(),
      ...ActivityBase,
    })
    .strict(),
  z.object({ kind: z.literal('follow'), actor: SocialPersonSchema, ...ActivityBase }).strict(),
  /** Invitación a ser coautor de una publicación (SOC-16). */
  z
    .object({
      kind: z.literal('collab'),
      postId: IdSchema,
      cover: IdSchema.nullable(),
      actor: SocialCardSchema,
      ...ActivityBase,
    })
    .strict(),
]);
export type ActivityItem = z.infer<typeof ActivityItemSchema>;

export const ActivitySchema = z
  .object({
    requests: z.array(SocialPersonSchema),
    items: z.array(ActivityItemSchema),
    /** Cuentas privadas que han aceptado tu solicitud. */
    accepted: z.array(z.object({ actor: SocialPersonSchema, ...ActivityBase }).strict()).optional(),
  })
  .strict();
export type Activity = z.infer<typeof ActivitySchema>;
