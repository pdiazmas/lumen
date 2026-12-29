/** Utilidades de prueba: Citas sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import {
  DATING_PRODUCTS,
  FakeStoreBilling,
  simulatedReceipt,
  type DatingPlan,
  type DatingPreferences,
  type DatingVisibility,
  type LikeRequest,
  type PlanChange,
  type DatingProfileInput,
  type PlusTier,
  type PublicProfile,
} from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import { MemoryBlobStore } from '@lumen/messaging';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import {
  CITAS_MIGRATIONS,
  createCitas,
  deriveCitasKeys,
  type CitasDb,
  type IdentityPort,
} from './index';
import * as schema from './schema';

const pair = (a: string, b: string) => [a, b].sort().join(':');

/** Identidad simulada: cuentas, verificación y bloqueos en memoria. */
export class FakeIdentity implements IdentityPort {
  readonly accounts = new Map<string, PublicProfile>();
  readonly blocks = new Set<string>();
  /** Teléfono → cuenta. */
  readonly phones = new Map<string, string>();
  /** Cuenta → huellas de sus contactos. */
  readonly digests = new Map<string, string[]>();
  /** Cuenta → nivel de LUMEN Plus. */
  readonly plus = new Map<string, PlusTier>();
  /** Con una medida de moderación: solo se ven a sí mismas. */
  readonly restricted = new Set<string>();

  add(accountId: string, username: string, displayName: string | null = null, verified = true) {
    this.accounts.set(accountId, { accountId, username, displayName, verified });
  }
  /** El bloqueo vale en los dos sentidos: se guarda la pareja ordenada. */
  block(a: string, b: string) {
    this.blocks.add(pair(a, b));
  }
  async profiles(ids: string[], viewerId?: string) {
    const visible = ids.filter((id) => id === viewerId || !this.restricted.has(id));
    return visible.flatMap((id) => this.accounts.get(id) ?? []);
  }
  async anyProfiles(ids: string[]) {
    return ids.flatMap((id) => this.accounts.get(id) ?? []);
  }
  async isBlockedBetween(a: string, b: string) {
    return this.blocks.has(pair(a, b));
  }
  async blockedIds(accountId: string) {
    return [...this.blocks].flatMap((key) => {
      const ids = key.split(':');
      return ids.includes(accountId) ? ids.filter((id) => id !== accountId) : [];
    });
  }
  async accountsByPhones(phones: string[]) {
    return phones.flatMap((phone) => this.phones.get(phone) ?? []);
  }

  async contactDigests(ids: string[]) {
    return new Map(ids.map((id) => [id, this.digests.get(id) ?? []]));
  }
  async accountsByDigests(digests: string[]) {
    const owned = [...this.digests].flatMap(([id, own]) =>
      this.accounts.has(id) ? own.map((digest): [string, string] => [digest, id]) : [],
    );
    return new Map(owned.filter(([digest]) => digests.includes(digest)));
  }
  async plusTiers(ids: string[]) {
    return Object.fromEntries([...this.plus].filter(([id]) => ids.includes(id)));
  }
}

/** La base recién migrada: se copia para cada prueba, que es mucho más rápido que migrar otra vez. */
let template: ReturnType<typeof migrated> | undefined;
async function migrated() {
  const client = new PGlite();
  await migrate(drizzle({ client, schema }), { migrationsFolder: CITAS_MIGRATIONS });
  const copy = await client.dumpDataDir('none');
  await client.close();
  return copy;
}

/**
 * Citas sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). Sin `sells`,
 * como en la edición pública, que no vende planes.
 */
export async function createTestCitas(identity: IdentityPort, sells = true) {
  const client = new PGlite({ loadDataDir: await (template ??= migrated()) });
  const db = drizzle({ client, schema });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const blobs = new MemoryBlobStore();
  await initCrypto();
  const keys = deriveCitasKeys(generateKey());
  const warnings: string[] = [];
  const citas = createCitas({
    db: db as unknown as CitasDb,
    identity,
    blobs,
    clock,
    keys,
    billing: sells ? new FakeStoreBilling() : null,
    warn: (message) => warnings.push(message),
  });
  return { citas, clock, blobs, db, keys, warnings, close: () => client.close() };
}

/** Ningún caso necesita ya las pruebas de sus denuncias. */
export const noneHeld = async () => new Set<string>();

/** Cuentas sintéticas para las pruebas del pilar. */
export const PEOPLE = {
  marta: '01900000-0000-7000-8000-000000000001',
  laia: '01900000-0000-7000-8000-000000000002',
  jordi: '01900000-0000-7000-8000-000000000003',
  aina: '01900000-0000-7000-8000-000000000004',
} as const;

/** Marta, Laia y Jordi con identidad verificada; Aina sin verificar. */
export async function setupCitasWithPeople(sells = true) {
  const identity = new FakeIdentity();
  identity.add(PEOPLE.marta, 'martasoler', 'Marta Soler');
  identity.add(PEOPLE.laia, 'laiagiro', 'Laia Giró');
  identity.add(PEOPLE.jordi, 'jordimas', 'Jordi Mas');
  identity.add(PEOPLE.aina, 'ainapons', 'Aina Pons', false);
  return { ...(await createTestCitas(identity, sells)), identity };
}

type Citas = ReturnType<typeof createCitas>;

/** El id con el que ve su perfil quien no tiene match, o el de la cuenta si no tiene perfil. */
export const profileIdOf = async (citas: Citas, accountId: string) =>
  (await citas.profiles.row(accountId))?.id ?? accountId;

/** Las cuentas de quienes salen en Descubrir, en orden. */
export async function discoveredBy(citas: Citas, viewer: string): Promise<(string | null)[]> {
  const { cards } = await citas.discovery.discover(viewer);
  return Promise.all(cards.map((c) => citas.profiles.accountOf(viewer, c.profile.accountId)));
}

/** Foto sintética con ubicación y autor en sus metadatos, para comprobar que se limpian. */
const syntheticPhoto = () =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: '#a0a0a0' } })
    .jpeg()
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 37/1 0/1' } })
    .toBuffer();

export const uploadDatingPhoto = async (citas: Citas, owner: string) =>
  citas.media.uploadPhoto(owner, Readable.from([await syntheticPhoto()]));

/** Crea el perfil de `owner` con tres fotos sintéticas y una respuesta en texto. */
export async function createDatingProfile(
  citas: Citas,
  owner: string,
  change: Partial<DatingProfileInput> = {},
) {
  const photoIds = [];
  for (let i = 0; i < 3; i++) photoIds.push((await uploadDatingPhoto(citas, owner)).id);
  return citas.profiles.save(owner, {
    birthDate: '1999-05-14',
    gender: 'mujer',
    intention: 'pareja',
    job: '',
    city: '',
    photoIds,
    answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta' }],
    opener: null,
    sensitiveConsent: true,
    ...change,
  });
}

/** Cambio de plan con su compra simulada, como lo manda el móvil. */
export const buyPlan = (plan: DatingPlan): PlanChange =>
  plan === 'gratis'
    ? { plan }
    : { plan, purchase: { platform: 'ios', receipt: simulatedReceipt(DATING_PRODUCTS[plan]) } };

const ANY: DatingPreferences = {
  interestedIn: ['mujer', 'hombre', 'no-binario'],
  ageMin: 18,
  ageMax: 99,
  maxDistanceKm: 160,
  expandRange: false,
  intentions: [],
};

/** Dos personas con perfil se gustan: hay match. */
export async function matchDaters(citas: Citas, first: string, second: string) {
  const like = { item: null, comment: null, superlike: false };
  for (const [from, to] of [
    [first, second],
    [second, first],
  ] as const)
    await citas.likes.like(from, { targetId: await profileIdOf(citas, to), ...like });
}

/** Marta (27), Laia (28) y Jordi (29) con perfil el 20-12-2026, y lo que hacen en las pruebas. */
export async function setupDaters(sells = true) {
  const env = await setupCitasWithPeople(sells);
  const { citas, clock } = env;
  clock.offsetMs = Date.UTC(2026, 11, 20) - Date.now();
  await createDatingProfile(citas, PEOPLE.marta);
  await createDatingProfile(citas, PEOPLE.laia, { birthDate: '1998-02-01' });
  await createDatingProfile(citas, PEOPLE.jordi, { gender: 'hombre', birthDate: '1997-07-07' });
  const like = async (from: string, to: string, change: Partial<LikeRequest> = {}) =>
    citas.likes.like(from, {
      targetId: await profileIdOf(citas, to),
      item: null,
      comment: null,
      superlike: false,
      ...change,
    });
  return {
    ...env,
    like,
    async match(a: string, b: string) {
      await like(a, b);
      await like(b, a);
    },
    idOf: (accountId: string) => profileIdOf(citas, accountId),
    discovered: (viewer: string) => discoveredBy(citas, viewer),
    prefs: (owner: string, change: Partial<DatingPreferences>) =>
      citas.setPreferences(owner, { ...ANY, ...change }),
    visibility: (owner: string, change: Partial<DatingVisibility> = {}) =>
      citas.profiles.setVisibility(owner, { paused: false, incognito: false, ...change }),
  };
}
