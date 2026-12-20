import { boolean, index, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Esquema del pilar Social. Nombre, usuario y verificación viven en la identidad (regla global 2). */
export const social = pgSchema('social');

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Lo propio del perfil social (SOC-01, SOC-02). Sin fila, valores por defecto: público y sin biografía. */
export const profiles = social.table('profiles', {
  accountId: uuid('account_id').primaryKey(),
  bio: text('bio').notNull().default(''),
  link: text('link'),
  private: boolean('private').notNull().default(false),
  showVerified: boolean('show_verified').notNull().default(true),
  updatedAt: ts('updated_at').notNull(),
});

/** Seguir: `requested` hasta que una cuenta privada acepta (SOC-02). */
export const follows = social.table(
  'follows',
  {
    followerId: uuid('follower_id').notNull(),
    followeeId: uuid('followee_id').notNull(),
    status: text('status', { enum: ['requested', 'following'] }).notNull(),
    createdAt: ts('created_at').notNull(),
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
