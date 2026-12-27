import {
  LumenError,
  type FollowState,
  type ModeSource,
  type PublicProfile,
  type SocialProfile,
  type SocialProfileUpdate,
} from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import type { MediaService } from './media';
import type { PostService } from './posts';
import { profiles } from './schema';

const NONE: FollowState = 'none';
const DEFAULTS = {
  bio: '',
  link: null,
  photoMediaId: null,
  private: false,
  showVerified: true,
  aiAccount: false,
};

/** Perfil social: biografía, enlace, privacidad y recuentos (SOC-01, SOC-02). */
export class ProfileService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
    private readonly posts: PostService,
    private readonly media: MediaService,
  ) {}

  async byUsername(viewerId: string, username: string): Promise<SocialProfile> {
    const account = await this.ctx.identity.byUsername(username, viewerId);
    if (!account) throw new LumenError('NOT_FOUND');
    return this.view(viewerId, await this.follows.visible(viewerId, account.accountId));
  }

  async own(accountId: string): Promise<SocialProfile> {
    const [account] = await this.ctx.identity.profiles([accountId], accountId);
    if (!account) throw new LumenError('NOT_FOUND');
    return this.view(accountId, account);
  }

  async update(accountId: string, change: SocialProfileUpdate): Promise<SocialProfile> {
    const { displayName, ...fields } = change;
    const before = await this.settings(accountId);
    await this.ctx.identity.setDisplayName(accountId, displayName);
    const values = { ...fields, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(profiles)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: profiles.accountId, set: values });
    if (before.private && !change.private) await this.follows.acceptAll(accountId);
    return this.own(accountId);
  }

  /** La cuenta privada es «Perfil: privado» en Modos y privacidad (NUC-10): se guarda solo aquí. */
  readonly mode: ModeSource = {
    read: async (accountId) => ({
      visibility: (await this.settings(accountId)).private ? 'private' : 'public',
    }),
    write: async (accountId, { visibility }) => {
      if (visibility) await this.setPrivate(accountId, visibility === 'private');
    },
  };

  private async setPrivate(accountId: string, isPrivate: boolean): Promise<void> {
    const before = await this.settings(accountId);
    if (before.private === isPrivate) return;
    const values = { private: isPrivate, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(profiles)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: profiles.accountId, set: values });
    if (!isPrivate) await this.follows.acceptAll(accountId);
  }

  /** Pone o quita la foto de perfil (SOC-01): una foto propia recién subida. */
  async setPhoto(accountId: string, mediaId: string | null): Promise<SocialProfile> {
    if (mediaId) await this.media.unused(accountId, [mediaId]);
    const updatedAt = this.ctx.clock.now();
    await this.ctx.db
      .insert(profiles)
      .values({ accountId, photoMediaId: mediaId, updatedAt })
      .onConflictDoUpdate({
        target: profiles.accountId,
        set: { photoMediaId: mediaId, updatedAt },
      });
    return this.own(accountId);
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(profiles).where(eq(profiles.accountId, accountId));
  }

  private async settings(accountId: string) {
    const [row] = await this.ctx.db
      .select()
      .from(profiles)
      .where(eq(profiles.accountId, accountId));
    return row ?? DEFAULTS;
  }

  private async view(viewerId: string, account: PublicProfile): Promise<SocialProfile> {
    const own = viewerId === account.accountId;
    const [settings, counts, posts, following, followsYou, mutuals, locked] = await Promise.all([
      this.settings(account.accountId),
      this.follows.counts(viewerId, account.accountId),
      this.posts.count(viewerId, account.accountId),
      own ? NONE : this.follows.state(viewerId, account.accountId),
      own ? NONE : this.follows.state(account.accountId, viewerId),
      this.follows.mutuals(viewerId, account.accountId),
      this.follows.locked(viewerId, account.accountId),
    ]);
    return {
      ...account,
      verified: account.verified && settings.showVerified,
      bio: settings.bio,
      link: settings.link,
      photo: settings.photoMediaId,
      private: settings.private,
      showVerified: settings.showVerified,
      aiAccount: settings.aiAccount,
      counts: { posts, ...counts },
      relation: { following, followsYou: followsYou === 'following' },
      mutuals,
      locked,
      own,
    };
  }
}
