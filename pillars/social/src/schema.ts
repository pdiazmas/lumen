import { isNotNull } from 'drizzle-orm';
import {
  boolean,
  jsonb,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type {
  AudienceSetting,
  EventAnswer,
  LumenTag,
  Music,
  ReportReason,
  SensitiveLevel,
  Sticker,
  SubtitleCue,
} from '@lumen/contracts';

/** Esquema del pilar Social. Nombre, usuario y verificación viven en la identidad (regla global 2). */
export const social = pgSchema('social');

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Lo propio del perfil social (SOC-01, SOC-02). Sin fila, valores por defecto: público y sin biografía. */
export const profiles = social.table(
  'profiles',
  {
    accountId: uuid('account_id').primaryKey(),
    bio: text('bio').notNull().default(''),
    link: text('link'),
    photoMediaId: uuid('photo_media_id'),
    private: boolean('private').notNull().default(false),
    showVerified: boolean('show_verified').notNull().default(true),
    aiAccount: boolean('ai_account').notNull().default(false),
    /** Reinicio de las recomendaciones: lo hecho antes ya no cuenta para «Para ti». */
    tasteResetAt: ts('taste_reset_at'),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [index('profiles_photo').on(t.photoMediaId).where(isNotNull(t.photoMediaId))],
);

/** Seguir: `requested` hasta que una cuenta privada acepta (SOC-02). */
export const follows = social.table(
  'follows',
  {
    followerId: uuid('follower_id').notNull(),
    followeeId: uuid('followee_id').notNull(),
    status: text('status', { enum: ['requested', 'following'] }).notNull(),
    createdAt: ts('created_at').notNull(),
    /** Cuándo aceptó una cuenta privada la solicitud, para decírselo a quien la envió. */
    acceptedAt: ts('accepted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followeeId] }),
    index('follows_followee').on(t.followeeId, t.status, t.createdAt),
    index('follows_follower').on(t.followerId, t.status, t.createdAt),
  ],
);

/** Mejores amigos (SOC-03): solo los ve su dueño; nadie sabe en qué listas está. */
export const bestFriends = social.table(
  'best_friends',
  {
    ownerId: uuid('owner_id').notNull(),
    friendId: uuid('friend_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.friendId] }),
    index('best_friends_friend').on(t.friendId),
  ],
);

/**
 * Fotos ya limpias: el servidor las vuelve a codificar sin metadatos (SEC-31). Sin publicación ni
 * perfil que las use, se borran al día siguiente.
 */
export const media = social.table(
  'media',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    objectKey: text('object_key').notNull(),
    kind: text('kind', { enum: ['foto', 'video'] })
      .notNull()
      .default('foto'),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull().default(0),
    /** Vídeos: duración, fotograma de portada, subtítulos y texto encima (SOC-06). */
    durationMs: integer('duration_ms'),
    posterKey: text('poster_key'),
    /** Miniatura para cuadrículas y caras; se crea la primera vez que alguien la pide. */
    thumbKey: text('thumb_key'),
    subtitles: jsonb('subtitles').$type<SubtitleCue[]>().notNull().default([]),
    overlay: text('overlay'),
    /** Descripción que escribe quien publica, para quien no ve la foto (SOC-04, NFR-13). */
    alt: text('alt'),
    postId: uuid('post_id').references((): AnyPgColumn => posts.id, { onDelete: 'set null' }),
    storyId: uuid('story_id').references((): AnyPgColumn => stories.id, { onDelete: 'set null' }),
    position: integer('position').notNull().default(0),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('media_post').on(t.postId, t.position),
    index('media_owner').on(t.ownerId),
    index('media_story').on(t.storyId).where(isNotNull(t.storyId)),
  ],
);

/** Publicaciones y carruseles (SOC-04). */
export const posts = social.table(
  'posts',
  {
    id: uuid('id').primaryKey(),
    authorId: uuid('author_id').notNull(),
    caption: text('caption').notNull(),
    location: text('location'),
    hideLikes: boolean('hide_likes').notNull(),
    aiGenerated: boolean('ai_generated').notNull(),
    reel: boolean('reel').notNull().default(false),
    music: jsonb('music').$type<Music>(),
    /** Restaurante u oferta etiquetados (SOC-21), con el nombre que tenían al publicar. */
    lumenTag: jsonb('lumen_tag').$type<LumenTag>(),
    /** Archivada (SOC-33): solo la ve su autor. */
    archived: boolean('archived').notNull().default(false),
    /** Retirada por moderación (TRV-07): solo la ve su autor, que no la puede volver a mostrar. */
    removedAt: ts('removed_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('posts_reels').on(t.reel, t.createdAt),
    index('posts_author').on(t.authorId, t.createdAt),
    index('posts_recent').on(t.createdAt),
    index('posts_lumen_tag').using('gin', t.lumenTag),
    index('posts_location').on(t.location, t.createdAt).where(isNotNull(t.location)),
  ],
);

const postRef = () =>
  uuid('post_id')
    .notNull()
    .references(() => posts.id, { onDelete: 'cascade' });

/** Etiquetas de cada publicación, en minúsculas (SOC-30). */
export const postTags = social.table(
  'post_tags',
  { postId: postRef(), tag: text('tag').notNull() },
  (t) => [primaryKey({ columns: [t.postId, t.tag] }), index('post_tags_tag').on(t.tag)],
);

export const likes = social.table(
  'likes',
  {
    postId: postRef(),
    accountId: uuid('account_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.accountId] }), index('likes_account').on(t.accountId)],
);

export const comments = social.table(
  'comments',
  {
    id: uuid('id').primaryKey(),
    postId: postRef(),
    authorId: uuid('author_id').notNull(),
    body: text('body').notNull(),
    /** De una cuenta restringida o con una palabra oculta (SOC-24). */
    hidden: boolean('hidden').notNull().default(false),
    /** Retirado por moderación (TRV-07): lo ven quien lo escribió y quien publicó, como lo oculto. */
    removedAt: ts('removed_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('comments_post').on(t.postId, t.createdAt),
    index('comments_author').on(t.authorId),
  ],
);

export const commentLikes = social.table(
  'comment_likes',
  {
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.commentId, t.accountId] }),
    index('comment_likes_account').on(t.accountId),
  ],
);

/** Menciones en publicaciones y comentarios, para avisar a la cuenta mencionada (SOC-30). */
export const mentions = social.table(
  'mentions',
  {
    postId: uuid('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    storyId: uuid('story_id').references((): AnyPgColumn => stories.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    createdAt: ts('created_at').notNull(),
    /** La persona se ha quitado de la publicación: ya no sale en sus etiquetas ni en su actividad. */
    untagged: boolean('untagged').notNull().default(false),
  },
  (t) => [
    index('mentions_account').on(t.accountId, t.createdAt),
    index('mentions_post').on(t.postId),
    index('mentions_comment').on(t.commentId).where(isNotNull(t.commentId)),
    index('mentions_story').on(t.storyId).where(isNotNull(t.storyId)),
  ],
);

/** Colecciones de guardados (SOC-17). */
export const collections = social.table(
  'collections',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('collections_owner').on(t.ownerId)],
);

/**
 * Lo que cada persona ha mirado en el feed y cuánto (SOC-11). Solo sirve para ordenar su
 * «Para ti»; se borra a los 90 días, al reiniciar las recomendaciones y con la cuenta.
 */
export const postViews = social.table(
  'post_views',
  {
    viewerId: uuid('viewer_id').notNull(),
    postId: postRef(),
    dwellMs: integer('dwell_ms').notNull(),
    views: integer('views').notNull(),
    completed: boolean('completed').notNull(),
    lastAt: ts('last_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.viewerId, t.postId] }),
    index('post_views_viewer').on(t.viewerId, t.lastAt),
    index('post_views_post').on(t.postId),
  ],
);

/**
 * Anuncios en Reels (EMP-06): un reel propio y el producto que vende. El producto es de otro pilar:
 * aquí solo se guarda su identificador, y nombre y precio se piden al enseñarlo.
 */
export const ads = social.table(
  'ads',
  {
    id: uuid('id').primaryKey(),
    /** Nulo si el reel se ha borrado: el anuncio ya no sale, pero sus ventas siguen contando. */
    postId: uuid('post_id').references(() => posts.id, { onDelete: 'set null' }),
    ownerId: uuid('owner_id').notNull(),
    venueId: uuid('venue_id').notNull(),
    productId: uuid('product_id').notNull(),
    active: boolean('active').notNull().default(true),
    /** Quitado por el negocio: no se borra, para que quitarlo no evite su comisión. */
    removedAt: ts('removed_at'),
    /** Las vistas y aperturas que ya se han borrado de `ad_views` por antiguas. */
    pastViews: integer('past_views').notNull().default(0),
    pastOpens: integer('past_opens').notNull().default(0),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('ads_product').on(t.productId),
    uniqueIndex('ads_post_product').on(t.postId, t.productId),
    index('ads_owner').on(t.ownerId, t.venueId),
    index('ads_active').on(t.active, t.createdAt),
  ],
);

/**
 * Qué anuncios ha visto cada persona: para no repetirlos, no volver a enseñar los que oculta y
 * contarle al negocio cuántas veces se han visto. Se borra a los 90 días y con la cuenta.
 */
export const adViews = social.table(
  'ad_views',
  {
    viewerId: uuid('viewer_id').notNull(),
    adId: uuid('ad_id')
      .notNull()
      .references(() => ads.id, { onDelete: 'cascade' }),
    views: integer('views').notNull().default(0),
    opens: integer('opens').notNull().default(0),
    hidden: boolean('hidden').notNull().default(false),
    /** La última vez que contó como visto y la última que se abrió su producto. */
    seenAt: ts('seen_at'),
    openedAt: ts('opened_at'),
    lastAt: ts('last_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.viewerId, t.adId] }),
    index('ad_views_ad').on(t.adId),
    index('ad_views_last').on(t.lastAt),
  ],
);

/** Guardar: siempre en «Todo» y, si se elige, en una colección. */
export const saves = social.table(
  'saves',
  {
    accountId: uuid('account_id').notNull(),
    postId: postRef(),
    collectionId: uuid('collection_id').references(() => collections.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.postId] }),
    index('saves_account').on(t.accountId, t.createdAt),
    index('saves_post').on(t.postId),
    index('saves_collection').on(t.collectionId).where(isNotNull(t.collectionId)),
  ],
);

/** Etiquetas que sigue cada cuenta: sus publicaciones entran en «Para ti» (SOC-30). */
export const hashtagFollows = social.table(
  'hashtag_follows',
  {
    accountId: uuid('account_id').notNull(),
    tag: text('tag').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.tag] })],
);

/**
 * Historias (SOC-08): se ven 24 horas; después solo las ve su autora (archivo) y, si están en una
 * destacada, quien puede ver el perfil.
 */
export const stories = social.table(
  'stories',
  {
    id: uuid('id').primaryKey(),
    authorId: uuid('author_id').notNull(),
    audience: text('audience', { enum: ['todos', 'mejores-amigos'] }).notNull(),
    stickers: jsonb('stickers').$type<Sticker[]>().notNull(),
    /** Retirada por moderación (TRV-07): solo la ve su autora. */
    removedAt: ts('removed_at'),
    createdAt: ts('created_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('stories_author').on(t.authorId, t.expiresAt)],
);

const storyRef = () =>
  uuid('story_id')
    .notNull()
    .references(() => stories.id, { onDelete: 'cascade' });

export const storyViews = social.table(
  'story_views',
  {
    storyId: storyRef(),
    viewerId: uuid('viewer_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.storyId, t.viewerId] }),
    index('story_views_viewer').on(t.viewerId),
  ],
);

export const pollVotes = social.table(
  'poll_votes',
  {
    storyId: storyRef(),
    voterId: uuid('voter_id').notNull(),
    option: integer('option').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.voterId] }), index('poll_votes_voter').on(t.voterId)],
);

/** Respuestas al sticker de pregunta: solo las lee la autora. */
export const storyAnswers = social.table(
  'story_answers',
  {
    id: uuid('id').primaryKey(),
    storyId: storyRef(),
    authorId: uuid('author_id').notNull(),
    text: text('text').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('story_answers_story').on(t.storyId), index('story_answers_author').on(t.authorId)],
);

/** Destacadas del perfil (SOC-09). */
export const highlights = social.table(
  'highlights',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    title: text('title').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('highlights_owner').on(t.ownerId, t.createdAt)],
);

export const highlightStories = social.table(
  'highlight_stories',
  {
    highlightId: uuid('highlight_id')
      .notNull()
      .references(() => highlights.id, { onDelete: 'cascade' }),
    storyId: storyRef(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.highlightId, t.storyId] }),
    index('highlight_stories_story').on(t.storyId),
  ],
);

/** Coautores de una publicación (SOC-16): invitados hasta que aceptan. */
export const postCollaborators = social.table(
  'post_collaborators',
  {
    postId: postRef(),
    accountId: uuid('account_id').notNull(),
    /** `rechazada` se conserva para no poder insistir con la misma invitación. */
    status: text('status', { enum: ['invitada', 'aceptada', 'rechazada'] }).notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.accountId] }),
    index('post_collaborators_account').on(t.accountId, t.status),
  ],
);

/** Reposts con nota (SOC-14). */
export const reposts = social.table(
  'reposts',
  {
    accountId: uuid('account_id').notNull(),
    postId: postRef(),
    note: text('note'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.postId] }),
    index('reposts_account').on(t.accountId, t.createdAt),
    index('reposts_post').on(t.postId),
  ],
);

const audience = (name: string) =>
  text(name, { enum: ['todos', 'seguidores', 'nadie'] })
    .$type<AudienceSetting>()
    .notNull()
    .default('todos');

/** Controles de seguridad de cada cuenta (SOC-24, SOC-36). Sin fila, los valores por defecto. */
export const safety = social.table('safety', {
  accountId: uuid('account_id').primaryKey(),
  hiddenWords: jsonb('hidden_words').$type<string[]>().notNull().default([]),
  comments: audience('comments'),
  tags: audience('tags'),
  reposts: audience('reposts'),
  sensitive: text('sensitive', { enum: ['menos', 'estandar', 'mas'] })
    .$type<SensitiveLevel>()
    .notNull()
    .default('estandar'),
  hideLikeCounts: boolean('hide_like_counts').notNull().default(false),
  limitUntil: ts('limit_until'),
  updatedAt: ts('updated_at').notNull(),
});

/** Lista privada de cuentas que lleva cada persona. */
const accountList = <Name extends string>(name: Name) =>
  social.table(
    name,
    {
      ownerId: uuid('owner_id').notNull(),
      accountId: uuid('account_id').notNull(),
      createdAt: ts('created_at').notNull(),
    },
    (t) => [primaryKey({ columns: [t.ownerId, t.accountId] })],
  );

/** Cuentas restringidas: sus comentarios solo los ven ellas (SOC-24). */
export const restricted = accountList('restricted');

/** Cuentas silenciadas: se siguen, pero lo suyo no sale en el feed ni en la fila de historias. */
export const mutes = accountList('mutes');

/** «No me interesa»: publicaciones que no se le vuelven a recomendar a esa persona (SOC-11). */
export const notInterested = social.table(
  'not_interested',
  {
    accountId: uuid('account_id').notNull(),
    postId: postRef(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.postId] }),
    index('not_interested_post').on(t.postId),
  ],
);

/** Denuncias para la cola de moderación (SOC-24, TRV-22). */
export const reports = social.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    /** Vacío si esa persona borró su cuenta: la foto denunciada dura lo que haga falta al caso. */
    reporterId: uuid('reporter_id'),
    kind: text('kind', {
      enum: ['publicacion', 'comentario', 'historia', 'evento', 'cuenta'],
    }).notNull(),
    targetId: uuid('target_id').notNull(),
    /** Cuenta denunciada: autora del contenido o la propia cuenta. */
    accountId: uuid('account_id').notNull(),
    reason: text('reason').$type<ReportReason>().notNull(),
    /** Las fotos y vídeos que enseñaba al denunciarlo: no se borran mientras consten aquí. */
    mediaIds: uuid('media_ids').array().notNull().default([]),
    /** Moderación devolvió el contenido: la denuncia ya no lo aparta de Explorar y Reels. */
    dismissedAt: ts('dismissed_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('reports_once').on(t.reporterId, t.kind, t.targetId),
    index('reports_target').on(t.kind, t.targetId),
    index('reports_account').on(t.accountId, t.createdAt),
    index('reports_media').using('gin', t.mediaIds),
  ],
);

/** Eventos con invitados (SOC-22). El dinero del bote vive en la Cartera; aquí solo consta. */
export const events = social.table(
  'events',
  {
    id: uuid('id').primaryKey(),
    hostId: uuid('host_id').notNull(),
    title: text('title').notNull(),
    place: text('place').notNull(),
    description: text('description').notNull(),
    startsAt: ts('starts_at').notNull(),
    pot: boolean('pot').notNull(),
    cancelledAt: ts('cancelled_at'),
    /** Lo retiró moderación: ya solo lo ve quien lo organiza. */
    removedAt: ts('removed_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('events_host').on(t.hostId, t.startsAt)],
);

const eventRef = () =>
  uuid('event_id')
    .notNull()
    .references(() => events.id, { onDelete: 'cascade' });

export const eventGuests = social.table(
  'event_guests',
  {
    eventId: eventRef(),
    accountId: uuid('account_id').notNull(),
    /** Sin fecha, se invitó al crear el evento. */
    invitedAt: ts('invited_at'),
    answer: text('answer').$type<EventAnswer>(),
    answeredAt: ts('answered_at'),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.accountId] }),
    index('event_guests_account').on(t.accountId),
  ],
);

/** Aportaciones al bote: una por pago de la Cartera, así repetir el pago no la duplica. */
export const eventContributions = social.table(
  'event_contributions',
  {
    paymentId: uuid('payment_id').primaryKey(),
    eventId: eventRef(),
    /** Nadie, si quien aportó borró su cuenta. */
    accountId: uuid('account_id'),
    amountCents: integer('amount_cents').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('event_contributions_event').on(t.eventId, t.accountId)],
);
