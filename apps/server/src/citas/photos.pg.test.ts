import { CITAS_MIGRATIONS, citasSchema, createCitas, deriveCitasKeys } from '@lumen/citas';
import { createDatingProfile, FakeIdentity, PEOPLE, uploadDatingPhoto } from '@lumen/citas/testing';
import { FakeStoreBilling } from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import { MemoryBlobStore } from '@lumen/messaging';
import { setTimeout } from 'node:timers/promises';
import { openDatabase } from '../database';
import { freshDatabase } from '../testing/postgres';

test('la limpieza espera a quien está poniendo una foto, y no se la lleva (VOL-03)', async () => {
  await initCrypto();
  const { db, close } = await openDatabase(
    await freshDatabase('lumen_fotos'),
    citasSchema,
    CITAS_MIGRATIONS,
  );
  const { marta } = PEOPLE;
  const identity = new FakeIdentity();
  identity.add(marta, 'martasoler', 'Marta Soler');
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const citas = createCitas({
    db,
    identity,
    blobs: new MemoryBlobStore(),
    clock,
    keys: deriveCitasKeys(generateKey()),
    billing: new FakeStoreBilling(),
  });
  await createDatingProfile(citas, marta);
  const { id } = await uploadDatingPhoto(citas, marta);
  // Lleva dos días subida sin usar: la siguiente limpieza se la llevaría.
  clock.offsetMs = 2 * 24 * 3600_000;

  let cleaning: Promise<number> | undefined;
  await db.transaction(async (tx) => {
    await citas.media.owned(tx, marta, [id], 'foto');
    cleaning = citas.purgeOrphans();
    await setTimeout(300);
    await tx.update(citasSchema.profiles).set({ photoIds: [id] });
  });
  await cleaning;
  await expect(citas.openMedia(marta, id)).resolves.toBeDefined();
  await close();
  await freshDatabase('lumen_fotos');
});
