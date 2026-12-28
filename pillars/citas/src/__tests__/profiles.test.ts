import { DATING_CONSENT_VERSION, LumenError } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { citasSchema } from '../index';
import { profiles as profileRows } from '../schema';
import {
  createDatingProfile,
  PEOPLE,
  setupCitasWithPeople,
  uploadDatingPhoto,
  profileIdOf,
} from '../testing';

const { marta, laia, jordi, aina } = PEOPLE;
const NOT_FOUND = new LumenError('NOT_FOUND');
const INVALID = new LumenError('VALIDATION_FAILED');

/** Nota de voz sintética de `seconds` segundos. Necesita ffmpeg. */
async function syntheticVoice(seconds: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-prueba-'));
  const path = join(dir, 'voz.m4a');
  try {
    await promisify(execFile)('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=300:duration=${seconds}`],
      ...['-c:a', 'aac', '-y', path],
    ]);
    return await readFile(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const readAll = async (stream: Readable) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

let env: Awaited<ReturnType<typeof setupCitasWithPeople>>;
const idOf = (accountId: string) => profileIdOf(env.citas, accountId);
beforeEach(async () => {
  env = await setupCitasWithPeople();
});
afterEach(() => env.close());

describe('perfil de Citas', () => {
  it('sin perfil, la portada pide el alta y propone preferencias por defecto', async () => {
    const status = await env.citas.profiles.status(marta);
    expect(status).toEqual({
      verified: true,
      removed: false,
      removedBefore: false,
      profile: null,
      preferences: {
        interestedIn: ['mujer', 'hombre', 'no-binario'],
        ageMin: 18,
        ageMax: 99,
        maxDistanceKm: 50,
        expandRange: true,
        intentions: [],
      },
      visibility: { paused: false, incognito: false },
      located: false,
      plan: 'gratis',
      planFromPlus: false,
      ownPlan: 'gratis',
      restricted: false,
      former: null,
      consentPending: false,
    });
  });

  it('solo se crea con la identidad verificada (CIT-03)', async () => {
    await expect(createDatingProfile(env.citas, aina)).rejects.toEqual(new LumenError('FORBIDDEN'));
    expect((await env.citas.profiles.status(aina)).verified).toBe(false);
  });

  it('crea el perfil con fotos, intención y respuestas, y calcula edad y lo completo que está', async () => {
    env.clock.offsetMs = Date.UTC(2026, 11, 20) - Date.now();
    const profile = await createDatingProfile(env.citas, marta, { job: 'Enfermera' });
    expect(profile).toMatchObject({
      accountId: marta,
      displayName: 'Marta Soler',
      verified: true,
      age: 27,
      birthDate: '1999-05-14',
      intention: 'pareja',
      job: 'Enfermera',
      own: true,
      answers: [
        { prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta', media: null },
      ],
    });
    expect(profile.photos).toHaveLength(3);
    expect(profile.completeness).toBe(20 + 10 + 15);
    const status = await env.citas.profiles.status(marta);
    expect(status.preferences).toMatchObject({ ageMin: 22, ageMax: 35 });
  });

  it('rechaza menores, fotos ajenas, repetidas o de otro tipo', async () => {
    await expect(
      createDatingProfile(env.citas, marta, { birthDate: '2015-01-01' }),
    ).rejects.toEqual(INVALID);
    const foreign = await uploadDatingPhoto(env.citas, laia);
    const own = await Promise.all([1, 2].map(() => uploadDatingPhoto(env.citas, marta)));
    const ids = own.map((m) => m.id);
    await expect(
      createDatingProfile(env.citas, marta, { photoIds: [...ids, foreign.id] }),
    ).rejects.toEqual(INVALID);
    await expect(
      createDatingProfile(env.citas, marta, {
        answers: [{ prompt: 'viaje', kind: 'voz', mediaId: ids[0]! }],
      }),
    ).rejects.toEqual(INVALID);
  });

  it('acepta respuestas de voz limpias y de como máximo 30 segundos', async () => {
    const voice = await env.citas.media.uploadVoice(
      marta,
      Readable.from([await syntheticVoice(2)]),
    );
    expect(voice.kind).toBe('voz');
    expect(voice.durationMs).toBeGreaterThan(1500);
    const profile = await createDatingProfile(env.citas, marta, {
      answers: [
        { prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta' },
        { prompt: 'peor-cita', kind: 'voz', mediaId: voice.id },
      ],
    });
    expect(profile.answers[1]?.media).toEqual(voice);
    await expect(
      env.citas.media.uploadVoice(marta, Readable.from([await syntheticVoice(32)])),
    ).rejects.toEqual(INVALID);
  });

  it('las fotos se guardan sin ubicación', async () => {
    const photo = await uploadDatingPhoto(env.citas, marta);
    const opened = await env.citas.openMedia(marta, photo.id);
    const meta = await sharp(await readAll(opened.stream)).metadata();
    expect(opened.contentType).toBe('image/jpeg');
    expect(meta.exif).toBeUndefined();
  });

  it('al cambiar las fotos se borran las que ya no se usan', async () => {
    const first = await createDatingProfile(env.citas, marta);
    const second = await createDatingProfile(env.citas, marta);
    // El borrado va por su cuenta: la limpieza acaba lo que esté marcado.
    await env.citas.purgeOrphans();
    expect(env.blobs.objects.size).toBe(3);
    await expect(env.citas.openMedia(marta, first.photos[0]!)).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.openMedia(marta, second.photos[0]!)).resolves.toBeDefined();
  });
});

describe('ver otros perfiles', () => {
  beforeEach(async () => {
    await createDatingProfile(env.citas, marta);
    await createDatingProfile(env.citas, laia);
  });

  it('se ve el perfil y las fotos de otra persona desde un perfil propio, sin la fecha de nacimiento', async () => {
    const profile = await env.citas.profiles.view(marta, await idOf(laia));
    expect(profile).toMatchObject({
      ...{ accountId: await idOf(laia), username: '', displayName: 'Laia' },
      ...{ own: false, birthDate: null },
    });
    await expect(env.citas.openMedia(marta, profile.photos[0]!)).resolves.toBeDefined();
  });

  it('sin perfil propio, con bloqueo o si la otra cuenta pierde la verificación, no se ve', async () => {
    const { photos } = await env.citas.profiles.view(marta, await idOf(laia));
    await expect(env.citas.profiles.view(jordi, await idOf(laia))).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.openMedia(jordi, photos[0]!)).rejects.toEqual(NOT_FOUND);
    env.identity.block(laia, marta);
    await expect(env.citas.profiles.view(marta, await idOf(laia))).rejects.toEqual(NOT_FOUND);
    await expect(env.citas.openMedia(marta, photos[0]!)).rejects.toEqual(NOT_FOUND);
    env.identity.blocks.clear();
    env.identity.add(laia, 'laiagiro', 'Laia Giró', false);
    await expect(env.citas.profiles.view(marta, await idOf(laia))).rejects.toEqual(NOT_FOUND);
  });
});

describe('preferencias y borrado', () => {
  it('guarda las preferencias solo con perfil propio (CIT-34)', async () => {
    const change = {
      interestedIn: ['mujer' as const],
      ageMin: 25,
      ageMax: 34,
      maxDistanceKm: 30,
      expandRange: false,
      intentions: [],
    };
    await expect(env.citas.setPreferences(marta, change)).rejects.toEqual(NOT_FOUND);
    await createDatingProfile(env.citas, marta);
    await env.citas.setPreferences(marta, change);
    expect((await env.citas.profiles.status(marta)).preferences).toEqual(change);
  });

  it('borra subidas huérfanas pasado un día y todo al borrar la cuenta', async () => {
    await createDatingProfile(env.citas, marta);
    await uploadDatingPhoto(env.citas, marta);
    expect(await env.citas.purgeOrphans()).toBe(0);
    env.clock.offsetMs = 25 * 3600_000;
    // No hace falta descifrar perfiles: uno ilegible no impide limpiar los demás (GRA-02).
    await env.db.update(profileRows).set({ sensitive: 'ilegible' });
    expect(await env.citas.purgeOrphans()).toBe(1);
    expect(env.blobs.objects.size).toBe(3);
    await env.citas.purgeAccount(marta);
    expect(env.blobs.objects.size).toBe(0);
    expect((await env.citas.profiles.status(marta)).profile).toBeNull();
  });
});

describe('cifrado a nivel de campo (SEC-15)', () => {
  it('crear el perfil exige el consentimiento explícito; cambiarlo, no (RGPD art. 9.2.a)', async () => {
    await expect(
      createDatingProfile(env.citas, marta, { sensitiveConsent: undefined }),
    ).rejects.toEqual(INVALID);
    await createDatingProfile(env.citas, marta);
    const [row] = await env.db.select().from(citasSchema.profiles);
    expect(row).toMatchObject({ consentVersion: DATING_CONSENT_VERSION });
    expect(row!.consentedAt).toBeInstanceOf(Date);
    const changed = await createDatingProfile(env.citas, marta, {
      sensitiveConsent: undefined,
      job: 'Enfermera',
    });
    expect(changed.job).toBe('Enfermera');
  });

  it('a quien aceptó un texto anterior se le pide el de ahora, una vez (NUC-23)', async () => {
    const pending = async () => (await env.citas.profiles.status(marta)).consentPending;
    expect(await pending()).toBe(false);
    await createDatingProfile(env.citas, marta);
    expect(await pending()).toBe(false);
    const past = { consentVersion: '2026-12-21', consentedAt: new Date('2026-12-21') };
    await env.db.update(profileRows).set(past).where(eq(profileRows.accountId, marta));
    expect(await pending()).toBe(true);
    await env.citas.profiles.consent(marta, { version: DATING_CONSENT_VERSION });
    expect(await pending()).toBe(false);
    const [row] = await env.db.select().from(citasSchema.profiles);
    expect(row!.consentedAt.getTime()).toBeGreaterThan(past.consentedAt.getTime());
  });

  it('guarda cifrados la orientación, la intención y las preferencias', async () => {
    await createDatingProfile(env.citas, marta, { gender: 'no-binario', intention: 'amistad' });
    await env.citas.setPreferences(marta, {
      interestedIn: ['no-binario'],
      ageMin: 25,
      ageMax: 34,
      maxDistanceKm: 30,
      expandRange: false,
      intentions: ['amistad'],
    });
    const [profile] = await env.db.select().from(citasSchema.profiles);
    const [prefs] = await env.db.select().from(citasSchema.preferences);
    const stored = JSON.stringify([profile, prefs]);
    expect(stored).not.toMatch(/no-binario|amistad/);
    expect((await env.citas.profiles.view(marta, await idOf(marta))).gender).toBe('no-binario');
  });

  it('un campo cifrado no sirve en la fila de otra persona', async () => {
    await createDatingProfile(env.citas, marta);
    await createDatingProfile(env.citas, laia);
    const [martaRow] = await env.db
      .select()
      .from(citasSchema.profiles)
      .where(eq(citasSchema.profiles.accountId, marta));
    await env.db
      .update(citasSchema.profiles)
      .set({ sensitive: martaRow!.sensitive })
      .where(eq(citasSchema.profiles.accountId, laia));
    await expect(env.citas.profiles.view(laia, laia)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('guarda las fotos cifradas y las sirve descifradas, también por trozos', async () => {
    const photo = await uploadDatingPhoto(env.citas, marta);
    const [object] = [...env.blobs.objects.values()];
    const opened = await env.citas.openMedia(marta, photo.id);
    const clear = await readAll(opened.stream);
    expect(clear.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(object!.includes(clear.subarray(0, 64))).toBe(false);
    expect(object!.length).toBe(clear.length + 40);
    const part = await env.citas.openMedia(marta, photo.id, { start: 2, end: 9 });
    expect(await readAll(part.stream)).toEqual(clear.subarray(2, 10));
  });
});
