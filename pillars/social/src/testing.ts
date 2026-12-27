/** Utilidades de prueba: Social sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import type { PostCreate, PublicProfile } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import { MemoryBlobStore } from '@lumen/messaging';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { createSocial, SOCIAL_MIGRATIONS, type IdentityPort, type SocialDb } from './index';
import * as schema from './schema';

/** Identidad simulada: cuentas y bloqueos en memoria. */
export class FakeIdentity implements IdentityPort {
  readonly accounts = new Map<string, PublicProfile>();
  readonly frozen = new Set<string>();
  readonly blocks = new Set<string>();

  add(accountId: string, username: string, displayName: string | null = null, verified = false) {
    this.accounts.set(accountId, { accountId, username, displayName, verified });
  }
  block(a: string, b: string) {
    this.blocks.add(`${a}:${b}`);
  }
  async profiles(ids: string[], viewerId?: string) {
    return ids.flatMap((id) =>
      this.frozen.has(id) && id !== viewerId ? [] : (this.accounts.get(id) ?? []),
    );
  }
  async assertModeOn() {}
  async byUsername(username: string) {
    const found = [...this.accounts.values()].find((p) => p.username === username);
    return found && !this.frozen.has(found.accountId) ? found : null;
  }
  async search(viewerId: string, query: string) {
    const prefix = query.replace(/^@/, '');
    const unseen = await this.unseenIds(viewerId);
    return [...this.accounts.values()].filter(
      (p) =>
        p.username.startsWith(prefix) && p.accountId !== viewerId && !unseen.includes(p.accountId),
    );
  }
  async isBlockedBetween(a: string, b: string) {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
  async unseenIds(viewerId: string) {
    const blocked = [...this.blocks].flatMap((pair) => {
      const [a, b] = pair.split(':') as [string, string];
      return a === viewerId ? [b] : b === viewerId ? [a] : [];
    });
    return [...blocked, ...this.frozen].filter((id) => id !== viewerId);
  }
  async setDisplayName(accountId: string, displayName: string | null) {
    const account = this.accounts.get(accountId);
    if (account) this.accounts.set(accountId, { ...account, displayName });
  }
}

/** Social sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). */
export async function createTestSocial(identity: IdentityPort) {
  await initCrypto();
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: SOCIAL_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const blobs = new MemoryBlobStore();
  const social = createSocial({ db: db as unknown as SocialDb, identity, blobs, clock });
  return { social, clock, blobs, close: () => client.close() };
}

export async function setupSocial() {
  const identity = new FakeIdentity();
  return { ...(await createTestSocial(identity)), identity };
}

/** Cuentas sintéticas para las pruebas del pilar. */
export const PEOPLE = {
  marta: '01900000-0000-7000-8000-000000000001',
  laia: '01900000-0000-7000-8000-000000000002',
  jordi: '01900000-0000-7000-8000-000000000003',
  aina: '01900000-0000-7000-8000-000000000004',
} as const;

export async function setupSocialWithPeople() {
  const env = await setupSocial();
  env.identity.add(PEOPLE.marta, 'martasoler', 'Marta Soler');
  env.identity.add(PEOPLE.laia, 'laiagiro', 'Laia Giró', true);
  env.identity.add(PEOPLE.jordi, 'jordimas', 'Jordi Mas');
  env.identity.add(PEOPLE.aina, 'ainapons', 'Aina Pons');
  return env;
}

/** Foto sintética con ubicación y autor en sus metadatos, para comprobar que se limpian. */
export const syntheticPhoto = (width = 3000, height = 2000) =>
  sharp({ create: { width, height, channels: 3, background: '#808080' } })
    .jpeg()
    .withExif({
      IFD0: { Artist: 'Marta Soler', Copyright: 'Marta' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 37/1 0/1' },
    })
    .toBuffer();

/** Sube una foto sintética como `owner`. */
export const uploadPhoto = async (social: ReturnType<typeof createSocial>, owner: string) =>
  social.media.upload(owner, Readable.from([await syntheticPhoto()]));

/** Publica `photos` fotos sintéticas como `author`, con los campos que se cambien. */
export async function publishPost(
  social: ReturnType<typeof createSocial>,
  author: string,
  change: Partial<PostCreate> = {},
  photos = 1,
) {
  const mediaIds = [];
  for (let i = 0; i < photos; i++) mediaIds.push((await uploadPhoto(social, author)).id);
  return social.posts.create(author, {
    mediaIds,
    caption: '',
    location: null,
    hideLikes: false,
    aiGenerated: false,
    music: null,
    ...change,
  });
}

/** Vídeo sintético (barras de color y un tono) con ubicación en sus metadatos. Necesita ffmpeg. */
export async function syntheticVideo(seconds = 4): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-prueba-'));
  const path = join(dir, 'prueba.mp4');
  try {
    await promisify(execFile)('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=1280x720:rate=24:duration=${seconds}`],
      ...['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
      ...['-metadata', 'location=+41.6176+000.6200/', '-metadata', 'artist=Marta Soler'],
      ...['-y', path],
    ]);
    return await readFile(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
