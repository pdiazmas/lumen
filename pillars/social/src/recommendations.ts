import { VIEW_DWELL_MAX_MS, type PostView } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type { SocialContext } from './context';
import { comments, likes, postTags, posts, postViews, profiles, saves } from './schema';
import type { Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** Los gustos se aprenden de lo reciente: lo de hace meses ya no dice qué apetece hoy. */
const SIGNAL_WINDOW_MS = 60 * DAY_MS;
export const VIEW_RETENTION_DAYS = 90;
const SIGNAL_ROWS = 2000;

/** Qué dice cada gesto sobre el interés: guardar y comentar pesan más que un me gusta. */
const WEIGHT = { like: 3, comment: 4, save: 5 } as const;
/** Mirar: pasar de largo resta, quedarse suma y ver hasta el final o un buen rato suma más. */
const SKIP_MS = 1500;
const WATCH_MS = 4000;
const LONG_WATCH_MS = 12_000;

const AFFINITY_MIN = -4;
const AFFINITY_MAX = 12;
const AUTHOR_WEIGHT = 0.25;
const TAG_WEIGHT = 0.15;
const FOLLOWED_BOOST = 1.6;
const FOLLOWED_TAG_BOOST = 1.25;
const SEEN_PENALTY = 0.04;
/** Margen de azar: da sitio a cuentas y temas nuevos sin tapar lo que ya gusta. */
const EXPLORATION = 0.3;

export function viewWeight(view: { dwellMs: number; completed: boolean }): number {
  if (view.completed || view.dwellMs >= LONG_WATCH_MS) return 2;
  if (view.dwellMs >= WATCH_MS) return 1;
  return view.dwellMs < SKIP_MS ? -1 : 0;
}

/** Lo que se sabe de los gustos de una persona: cuánto le interesan cada autora y cada etiqueta. */
export interface Taste {
  authors: Map<string, number>;
  tags: Map<string, number>;
  /** Publicaciones ya vistas. */
  seen: Set<string>;
}

export const NO_TASTE: Taste = { authors: new Map(), tags: new Map(), seen: new Set() };

export interface Candidate {
  id: string;
  authorId: string;
  ageHours: number;
  likes: number;
  comments: number;
  saves: number;
  tags: string[];
  followed: boolean;
  followedTag: boolean;
}

const clamp = (value: number) => Math.min(Math.max(value, AFFINITY_MIN), AFFINITY_MAX);

/** Número entre 0 y 1 fijo para cada persona, publicación y día (FNV-1a): azar que no baila. */
export function jitter(viewerId: string, postId: string, day: number): number {
  let hash = 0x811c9dc5;
  for (const char of `${viewerId}:${postId}:${day}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0xffffffff;
}

/** Cuánto encaja algo con los gustos de una persona: 1 es neutro. */
export function affinityOf(post: Pick<Candidate, 'authorId' | 'tags'>, taste: Taste): number {
  const author = clamp(taste.authors.get(post.authorId) ?? 0);
  const tags = clamp(post.tags.reduce((sum, tag) => sum + (taste.tags.get(tag) ?? 0), 0));
  return Math.max(0.2, 1 + AUTHOR_WEIGHT * author + TAG_WEIGHT * tags);
}

/** Margen de azar alrededor de 1: da sitio a lo nuevo sin tapar lo que ya gusta. */
export const exploration = (chance: number) => 1 - EXPLORATION / 2 + EXPLORATION * chance;

/**
 * Puntuación de una publicación para una persona (SOC-11). Explicable a propósito (DSA art. 27):
 * calidad (me gusta, comentarios y guardados), afinidad con la autora y con las etiquetas según
 * lo que esa persona mira y hace, lo que sigue, frescura, un margen de azar para descubrir y casi
 * nada para lo ya visto.
 */
export function scoreOf(post: Candidate, taste: Taste, chance: number): number {
  const quality = 1 + post.likes + 2 * post.comments + 3 * post.saves;
  const affinity = affinityOf(post, taste);
  const boost = (post.followed ? FOLLOWED_BOOST : 1) * (post.followedTag ? FOLLOWED_TAG_BOOST : 1);
  const freshness = 1 / Math.pow(post.ageHours + 2, 1.1);
  const seen = taste.seen.has(post.id) ? SEEN_PENALTY : 1;
  return Math.sqrt(quality) * affinity * boost * freshness * exploration(chance) * seen;
}

/** Que no salgan seguidas dos publicaciones de la misma cuenta si hay otra que poner. */
export function spread<T extends { authorId: string }>(ranked: T[]): T[] {
  const pending = [...ranked];
  const result: T[] = [];
  while (pending.length) {
    const previous = result.at(-1)?.authorId;
    const index = pending.findIndex((item) => item.authorId !== previous);
    result.push(...pending.splice(Math.max(index, 0), 1));
  }
  return result;
}

/**
 * Recomendaciones por persona (SOC-11): guarda cuánto mira cada publicación y saca de ahí, y de
 * sus me gusta, comentarios y guardados, con qué cuentas y etiquetas tiene afinidad.
 */
export class RecommendationService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  /** Apunta lo mirado. Solo cuenta lo que esa persona puede ver; lo demás se ignora sin avisar. */
  async record(viewerId: string, views: PostView[]): Promise<void> {
    const byPost = new Map(views.map((view) => [view.postId, view]));
    const visible = await this.ctx.db
      .select({ id: posts.id })
      .from(posts)
      .where(
        and(inArray(posts.id, [...byPost.keys()]), await this.visibility.postFilter(viewerId)),
      );
    if (!visible.length) return;
    const now = this.ctx.clock.now();
    await this.ctx.db
      .insert(postViews)
      .values(
        visible.map(({ id }) => {
          const { dwellMs, completed } = byPost.get(id)!;
          return { viewerId, postId: id, dwellMs, completed, views: 1, lastAt: now };
        }),
      )
      .onConflictDoUpdate({
        target: [postViews.viewerId, postViews.postId],
        set: {
          dwellMs: sql`least(${postViews.dwellMs} + excluded.dwell_ms, ${VIEW_DWELL_MAX_MS})`,
          views: sql`${postViews.views} + 1`,
          completed: sql`${postViews.completed} or excluded.completed`,
          lastAt: now,
        },
      });
  }

  /** Los gustos de una persona a partir de lo que ha hecho y mirado en las últimas semanas. */
  async taste(viewerId: string): Promise<Taste> {
    const now = this.ctx.clock.now().getTime();
    const db = this.ctx.db;
    const [settings] = await db
      .select({ resetAt: profiles.tasteResetAt })
      .from(profiles)
      .where(eq(profiles.accountId, viewerId));
    const since = new Date(Math.max(now - SIGNAL_WINDOW_MS, settings?.resetAt?.getTime() ?? 0));
    const [viewed, liked, commented, saved] = await Promise.all([
      db
        .select()
        .from(postViews)
        .where(and(eq(postViews.viewerId, viewerId), gt(postViews.lastAt, since)))
        .orderBy(desc(postViews.lastAt))
        .limit(SIGNAL_ROWS),
      db
        .select({ postId: likes.postId })
        .from(likes)
        .where(and(eq(likes.accountId, viewerId), gt(likes.createdAt, since)))
        .orderBy(desc(likes.createdAt))
        .limit(SIGNAL_ROWS),
      db
        .select({ postId: comments.postId })
        .from(comments)
        .where(and(eq(comments.authorId, viewerId), gt(comments.createdAt, since)))
        .orderBy(desc(comments.createdAt))
        .limit(SIGNAL_ROWS),
      db
        .select({ postId: saves.postId })
        .from(saves)
        .where(and(eq(saves.accountId, viewerId), gt(saves.createdAt, since)))
        .orderBy(desc(saves.createdAt))
        .limit(SIGNAL_ROWS),
    ]);
    const interest = new Map<string, number>();
    const add = (postId: string, weight: number) =>
      interest.set(postId, (interest.get(postId) ?? 0) + weight);
    for (const view of viewed) {
      // Pasar tres veces de largo no es quedarse mirando: cuenta la media de cada vez.
      const { dwellMs, views, completed } = view;
      add(view.postId, viewWeight({ dwellMs: dwellMs / views, completed }));
    }
    for (const row of liked) add(row.postId, WEIGHT.like);
    for (const row of commented) add(row.postId, WEIGHT.comment);
    for (const row of saved) add(row.postId, WEIGHT.save);
    const seen = new Set(viewed.map((view) => view.postId));
    const ids = [...interest.keys()];
    if (!ids.length) return { authors: new Map(), tags: new Map(), seen };
    const [authorRows, tagRows] = await Promise.all([
      db
        .select({ id: posts.id, authorId: posts.authorId })
        .from(posts)
        .where(inArray(posts.id, ids)),
      db.select().from(postTags).where(inArray(postTags.postId, ids)),
    ]);
    const authors = new Map<string, number>();
    const tags = new Map<string, number>();
    // Lo propio no enseña gustos, ni por la cuenta ni por sus etiquetas.
    const own = new Set(authorRows.filter((r) => r.authorId === viewerId).map((r) => r.id));
    for (const row of authorRows) {
      if (own.has(row.id)) continue;
      authors.set(row.authorId, (authors.get(row.authorId) ?? 0) + interest.get(row.id)!);
    }
    for (const row of tagRows) {
      if (own.has(row.postId)) continue;
      tags.set(row.tag, (tags.get(row.tag) ?? 0) + interest.get(row.postId)!);
    }
    return { authors, tags, seen };
  }

  /** Etiquetas de cada publicación candidata. */
  async tagsOf(postIds: string[]): Promise<Map<string, string[]>> {
    const rows = postIds.length
      ? await this.ctx.db.select().from(postTags).where(inArray(postTags.postId, postIds))
      : [];
    const byPost = new Map<string, string[]>();
    for (const row of rows) byPost.set(row.postId, [...(byPost.get(row.postId) ?? []), row.tag]);
    return byPost;
  }

  /** Reiniciar las recomendaciones: se olvida lo mirado y lo hecho hasta ahora deja de contar. */
  async reset(viewerId: string): Promise<void> {
    await this.purge(viewerId);
    const now = this.ctx.clock.now();
    await this.ctx.db
      .insert(profiles)
      .values({ accountId: viewerId, tasteResetAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: profiles.accountId, set: { tasteResetAt: now } });
  }

  /** Baja de la cuenta: se olvida lo mirado. */
  async purge(viewerId: string): Promise<void> {
    await this.ctx.db.delete(postViews).where(eq(postViews.viewerId, viewerId));
  }

  async purgeExpired(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - VIEW_RETENTION_DAYS * DAY_MS);
    await this.ctx.db.delete(postViews).where(lt(postViews.lastAt, before));
  }
}
