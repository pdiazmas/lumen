import { z } from 'zod';
import { IdSchema } from './common';
import { DisplayNameSchema, PublicProfileSchema } from './identity';

/** Biografía del perfil social: 150 caracteres como máximo (m-soc-editar-perfil, SOC-01). */
export const BIO_MAX = 150;
/** Mejores amigos: una lista reducida (SOC-03). */
export const BEST_FRIENDS_MAX = 100;

/**
 * Enlace público: solo https con dominio, sin usuario ni contraseña. Un dominio con letras de otro
 * alfabeto se guarda en su forma técnica (xn--…), para que no pase por otro que se le parece.
 */
export const LinkSchema = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .max(200)
  .refine(withoutCredentials)
  .transform((url) => (/^[\x21-\x7e]*$/.test(hostPart(url)) ? url : new URL(url).href));

/** Lo escrito entre `https://` y la ruta. */
function hostPart(url: string) {
  return url.replace(/^https:\/\//i, '').split(/[/?#]/)[0]!;
}

/** Zod sigue comprobando aunque el formato ya haya fallado: una URL inválida no debe lanzar. */
function withoutCredentials(url: string) {
  try {
    const { username, password } = new URL(url);
    return !username && !password;
  } catch {
    return false;
  }
}

/** Lo que se edita del perfil social. El nombre vive en la cuenta (identidad). */
export const SocialProfileUpdateSchema = z
  .object({
    displayName: DisplayNameSchema.nullable(),
    bio: z.string().trim().max(BIO_MAX),
    link: LinkSchema.nullable(),
    private: z.boolean(),
    showVerified: z.boolean(),
    /** Etiqueta de cuenta gestionada con IA (SOC-25). */
    aiAccount: z.boolean(),
  })
  .strict();
export type SocialProfileUpdate = z.infer<typeof SocialProfileUpdateSchema>;

/** Relación con quien mira: none, requested (solicitud pendiente) o following. */
export const FollowStateSchema = z.enum(['none', 'requested', 'following']);
export type FollowState = z.infer<typeof FollowStateSchema>;

export const SocialProfileSchema = PublicProfileSchema.extend({
  bio: z.string(),
  link: z.string().nullable(),
  /** Foto de perfil (SOC-01): una foto subida sin metadatos. */
  photo: IdSchema.nullable(),
  private: z.boolean(),
  showVerified: z.boolean(),
  aiAccount: z.boolean(),
  counts: z
    .object({ posts: z.number().int(), followers: z.number().int(), following: z.number().int() })
    .strict(),
  /** Vacío en el perfil propio. */
  relation: z.object({ following: FollowStateSchema, followsYou: z.boolean() }).strict(),
  /** Gente a la que sigues que sigue a este perfil: «Lo siguen Laia y 12 personas más». */
  mutuals: z.object({ names: z.array(z.string()), others: z.number().int() }).strict(),
  /** Cuenta privada que no sigues: no se ve su contenido ni sus listas. */
  locked: z.boolean(),
  own: z.boolean(),
}).strict();
export type SocialProfile = z.infer<typeof SocialProfileSchema>;

export const FollowResponseSchema = z.object({ following: FollowStateSchema }).strict();
export type FollowResponse = z.infer<typeof FollowResponseSchema>;

/** Una persona tal como se ve en Social: su perfil público con su foto de perfil (SOC-01). */
export const SocialCardSchema = PublicProfileSchema.extend({ photo: IdSchema.nullable() }).strict();
export type SocialCard = z.infer<typeof SocialCardSchema>;

/** Alguien en una lista de seguidores, seguidos o solicitudes, con tu relación con él. */
export const SocialPersonSchema = SocialCardSchema.extend({
  following: FollowStateSchema,
  /** Cuenta privada: dejar de seguirla obliga a pedir permiso otra vez. */
  private: z.boolean(),
}).strict();
export type SocialPerson = z.infer<typeof SocialPersonSchema>;

export const PeoplePageSchema = z
  .object({ people: z.array(SocialPersonSchema), next: z.string().nullable() })
  .strict();
export type PeoplePage = z.infer<typeof PeoplePageSchema>;

/** Paginación por cursor opaco (fecha e id del último). */
export const PageQuerySchema = z.object({ cursor: z.string().max(120).optional() }).strict();
export type PageQuery = z.infer<typeof PageQuerySchema>;

/** Seguidores o seguidos, con un texto para buscar entre ellos por nombre o @usuario. */
export const PeopleQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(40).optional(),
}).strict();
export type PeopleQuery = z.infer<typeof PeopleQuerySchema>;

/** Reels recomendados (`para-ti`) o solo de las cuentas que se siguen, del más reciente al más antiguo. */
export const ReelsQuerySchema = PageQuerySchema.extend({
  scope: z.enum(['para-ti', 'siguiendo']).default('para-ti'),
}).strict();
export type ReelsQuery = z.infer<typeof ReelsQuerySchema>;
export type ReelsScope = ReelsQuery['scope'];

export const BestFriendsRequestSchema = z
  .object({ accountIds: z.array(IdSchema).max(BEST_FRIENDS_MAX) })
  .strict();
export type BestFriendsRequest = z.infer<typeof BestFriendsRequestSchema>;

export const BestFriendsSchema = z
  .object({ friends: z.array(SocialCardSchema), suggestions: z.array(SocialCardSchema) })
  .strict();
export type BestFriends = z.infer<typeof BestFriendsSchema>;
