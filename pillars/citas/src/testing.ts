/** Utilidades de prueba: Citas sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import {
  DATING_PRODUCTS,
  FakeStoreBilling,
  simulatedReceipt,
  type DatingPlan,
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
  /** Cuenta → nivel de LUMEN Plus. */
  readonly plus = new Map<string, PlusTier>();

  add(accountId: string, username: string, displayName: string | null = null, verified = true) {
    this.accounts.set(accountId, { accountId, username, displayName, verified });
  }
  /** El bloqueo vale en los dos sentidos: se guarda la pareja ordenada. */
  block(a: string, b: string) {
    this.blocks.add(pair(a, b));
  }
  async profiles(ids: string[]) {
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
  async plusTiers(ids: string[]) {
    return Object.fromEntries([...this.plus].filter(([id]) => ids.includes(id)));
  }
}

/** Citas sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). */
export async function createTestCitas(identity: IdentityPort) {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: CITAS_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const blobs = new MemoryBlobStore();
  await initCrypto();
  const keys = deriveCitasKeys(generateKey());
  const billing = new FakeStoreBilling();
  const citas = createCitas({
    db: db as unknown as CitasDb,
    identity,
    blobs,
    clock,
    keys,
    billing,
  });
  return { citas, clock, blobs, db, close: () => client.close() };
}

/** Cuentas sintéticas para las pruebas del pilar. */
export const PEOPLE = {
  marta: '01900000-0000-7000-8000-000000000001',
  laia: '01900000-0000-7000-8000-000000000002',
  jordi: '01900000-0000-7000-8000-000000000003',
  aina: '01900000-0000-7000-8000-000000000004',
} as const;

/** Marta, Laia y Jordi con identidad verificada; Aina sin verificar. */
export async function setupCitasWithPeople() {
  const identity = new FakeIdentity();
  identity.add(PEOPLE.marta, 'martasoler', 'Marta Soler');
  identity.add(PEOPLE.laia, 'laiagiro', 'Laia Giró');
  identity.add(PEOPLE.jordi, 'jordimas', 'Jordi Mas');
  identity.add(PEOPLE.aina, 'ainapons', 'Aina Pons', false);
  return { ...(await createTestCitas(identity)), identity };
}

type Citas = ReturnType<typeof createCitas>;

/** Foto sintética con ubicación y autor en sus metadatos, para comprobar que se limpian. */
const syntheticPhoto = () =>
  sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#a0a0a0' } })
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
