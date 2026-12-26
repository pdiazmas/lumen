import {
  eachOrFail,
  LumenError,
  MAX_DEVICES,
  type AccountBundles,
  type AccountDevices,
  type DeviceBundleDto,
  type SignedKey,
  type RegisterDeviceRequest,
  type UploadKeysRequest,
} from '@lumen/contracts';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import { devices, oneTimeKeys } from './schema';
import { Pace } from './pace';

/** A una misma persona: con sus claves gastadas, los chats nuevos con ella se protegen algo menos. */
const BUNDLES_PER_MINUTE = 10;

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64');
const MAX_DEVICE_ID = 127;
/** Claves sin usar que conserva cada móvil: el motor no guarda más, las otras no se abrirían. */
const MAX_ONE_TIME_KEYS = 100;

export type DeviceRow = typeof devices.$inferSelect;

/**
 * Directorio de claves públicas de Olm. Cada sesión de identidad es un dispositivo con su propia
 * cuenta Olm; las claves privadas nunca salen del móvil.
 */
export class DeviceService {
  private readonly bundlePace = new Pace(BUNDLES_PER_MINUTE);

  constructor(private readonly ctx: MessagingContext) {}

  /** Da de alta (o vuelve a dar de alta) el dispositivo de esta sesión. */
  async register(caller: Caller, req: RegisterDeviceRequest): Promise<number> {
    return this.ctx.db.transaction(async (tx) => {
      // De una en una por cuenta: dos altas a la vez elegían el mismo número (DAT-12).
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`devices:${caller.accountId}`}))`,
      );
      const [previous] = await tx
        .select({ deviceId: devices.deviceId })
        .from(devices)
        .where(eq(devices.sessionId, caller.sessionId));
      // Una identidad nueva invalida las claves y los sobres pendientes del dispositivo anterior.
      if (previous) {
        await tx
          .delete(devices)
          .where(
            and(eq(devices.accountId, caller.accountId), eq(devices.deviceId, previous.deviceId)),
          );
      }
      if (!previous) await this.makeRoom(tx, caller.accountId);
      const deviceId = previous?.deviceId ?? (await this.freeDeviceId(tx, caller.accountId));
      await tx.insert(devices).values({
        accountId: caller.accountId,
        deviceId,
        sessionId: caller.sessionId,
        identityKey: bytes(req.identityKey),
        signingKey: bytes(req.signingKey),
        ...fallbackColumns(req.fallbackKey),
        createdAt: this.ctx.clock.now(),
      });
      await this.insertOneTimeKeys(tx, caller.accountId, deviceId, req.oneTimeKeys);
      return deviceId;
    });
  }

  async uploadKeys(caller: Caller, req: UploadKeysRequest): Promise<void> {
    const device = await this.requireOwn(caller);
    if (req.fallbackKey) {
      await this.ctx.db
        .update(devices)
        .set(fallbackColumns(req.fallbackKey))
        .where(and(eq(devices.accountId, device.accountId), eq(devices.deviceId, device.deviceId)));
    }
    await this.insertOneTimeKeys(this.ctx.db, device.accountId, device.deviceId, req.oneTimeKeys);
  }

  async keyCount(caller: Caller) {
    const device = await this.requireOwn(caller);
    const [row] = await this.ctx.db
      .select({ n: count() })
      .from(oneTimeKeys)
      .where(
        and(eq(oneTimeKeys.accountId, device.accountId), eq(oneTimeKeys.deviceId, device.deviceId)),
      );
    return { oneTimeKeys: row?.n ?? 0 };
  }

  /**
   * Paquetes de todos los dispositivos de una cuenta para abrir sesión con ellos. Gasta una clave
   * de un solo uso por dispositivo; si se han agotado, el paquete lleva solo la de reserva.
   */
  async bundles(caller: Caller, accountId: string): Promise<AccountBundles> {
    // Lo que se frena es vaciar las claves de una persona, no hablar con muchas (R5B-05).
    this.bundlePace.take(`${caller.accountId}:${accountId}`, this.ctx.clock.now());
    const result: DeviceBundleDto[] = [];
    for (const device of await this.reachable(caller, accountId)) {
      result.push(await this.takeBundle(device));
    }
    return { accountId, devices: result };
  }

  /**
   * Dispositivos de una cuenta con su identidad, sin gastar ninguna clave (EST-22): quien ya tiene
   * sesión con todos no necesita más para cifrar.
   */
  async list(caller: Caller, accountId: string): Promise<AccountDevices> {
    const found = await this.reachable(caller, accountId);
    return {
      accountId,
      devices: found.map((d) => ({ deviceId: d.deviceId, identityKey: b64(d.identityKey) })),
    };
  }

  /** Los dispositivos a los que quien llama puede cifrar: todos menos el suyo propio. */
  private async reachable(caller: Caller, accountId: string): Promise<DeviceRow[]> {
    await this.assertCanContact(caller.accountId, accountId);
    const mine = (d: DeviceRow) =>
      accountId === caller.accountId && d.sessionId === caller.sessionId;
    return (await this.activeDevices(accountId)).filter((d) => !mine(d));
  }

  /** El dispositivo de esta sesión; sin alta no se puede enviar ni recibir. */
  async requireOwn(caller: Caller): Promise<DeviceRow> {
    const [device] = await this.ctx.db
      .select()
      .from(devices)
      .where(and(eq(devices.accountId, caller.accountId), eq(devices.sessionId, caller.sessionId)));
    if (!device)
      throw new LumenError('NOT_FOUND', 'Este dispositivo no tiene claves de mensajería.');
    return device;
  }

  /**
   * Dispositivos con sesión abierta. Los de sesiones cerradas se borran al pasar. Se leen antes que
   * las sesiones: uno dado de alta entre las dos lecturas no se borra (DAT-12).
   */
  async activeDevices(accountId: string): Promise<DeviceRow[]> {
    const found = await this.ctx.db
      .select()
      .from(devices)
      .where(eq(devices.accountId, accountId))
      .orderBy(devices.deviceId);
    const open = new Set(await this.ctx.identity.openSessionIds(accountId));
    const closed = found.filter((d) => !open.has(d.sessionId)).map((d) => d.sessionId);
    if (closed.length) await this.ctx.db.delete(devices).where(inArray(devices.sessionId, closed));
    return found.filter((d) => open.has(d.sessionId));
  }

  /** Borra los móviles, claves y sobres de sesiones cerradas a los que ya no escribe nadie. */
  async purgeClosed(): Promise<void> {
    const accounts = await this.ctx.db.selectDistinct({ id: devices.accountId }).from(devices);
    await eachOrFail(accounts, ({ id }) => this.activeDevices(id));
  }

  /**
   * Quien escribe manda un sobre por móvil y caben `MAX_DEVICES`: con más, a esa cuenta no le podría
   * escribir nadie. Se retira el que lleva más tiempo dado de alta (SRV-10).
   */
  private async makeRoom(db: MessagingContext['db'], accountId: string) {
    const rows = await db
      .select({ sessionId: devices.sessionId })
      .from(devices)
      .where(eq(devices.accountId, accountId))
      .orderBy(desc(devices.createdAt))
      .offset(MAX_DEVICES - 1);
    if (rows.length)
      await db.delete(devices).where(
        inArray(
          devices.sessionId,
          rows.map((r) => r.sessionId),
        ),
      );
  }

  /**
   * No se puede escribir a una cuenta inexistente, congelada o con bloqueo entre ambas, ni desde una
   * con una medida: la otra persona no podría contestarle (MED-03).
   */
  async assertCanContact(from: string, to: string): Promise<void> {
    if (from === to) return;
    const [reads, writes, blocked] = await Promise.all([
      this.ctx.identity.isActive(to),
      this.ctx.identity.isActive(from),
      this.ctx.identity.isBlockedBetween(from, to),
    ]);
    // La misma respuesta en todos los casos: no se revela quién ha bloqueado a quién.
    if (!reads || !writes || blocked) throw new LumenError('NOT_FOUND');
  }

  /** Números de dispositivo del 1 al 127; se reutiliza el primer hueco. */
  private async freeDeviceId(db: MessagingContext['db'], accountId: string): Promise<number> {
    const used = new Set(
      (
        await db
          .select({ id: devices.deviceId })
          .from(devices)
          .where(eq(devices.accountId, accountId))
      ).map((r) => r.id),
    );
    for (let id = 1; id <= MAX_DEVICE_ID; id++) if (!used.has(id)) return id;
    throw new LumenError('CONFLICT', 'Demasiados dispositivos.');
  }

  private async takeBundle(device: DeviceRow): Promise<DeviceBundleDto> {
    const [oneTime] = await this.ctx.db
      .delete(oneTimeKeys)
      .where(
        sql`(${oneTimeKeys.accountId}, ${oneTimeKeys.deviceId}, ${oneTimeKeys.keyId}) in (
          select ${oneTimeKeys.accountId}, ${oneTimeKeys.deviceId}, ${oneTimeKeys.keyId}
          from ${oneTimeKeys}
          where ${oneTimeKeys.accountId} = ${device.accountId}
            and ${oneTimeKeys.deviceId} = ${device.deviceId}
          order by ${oneTimeKeys.createdAt}, ${oneTimeKeys.keyId} limit 1 for update skip locked)`,
      )
      .returning();
    return {
      deviceId: device.deviceId,
      identityKey: b64(device.identityKey),
      signingKey: b64(device.signingKey),
      fallbackKey: {
        keyId: device.fallbackKeyId,
        publicKey: b64(device.fallbackKey),
        signature: b64(device.fallbackKeySignature),
      },
      ...(oneTime ? { oneTimeKey: signedKey(oneTime) } : {}),
    };
  }

  private async insertOneTimeKeys(
    db: MessagingContext['db'],
    accountId: string,
    deviceId: number,
    keys: SignedKey[],
  ) {
    if (!keys.length) return;
    const createdAt = this.ctx.clock.now();
    await db
      .insert(oneTimeKeys)
      .values(
        keys.map((k) => ({
          accountId,
          deviceId,
          keyId: k.keyId,
          publicKey: bytes(k.publicKey),
          signature: bytes(k.signature),
          createdAt,
        })),
      )
      .onConflictDoNothing();
    const ofDevice = and(eq(oneTimeKeys.accountId, accountId), eq(oneTimeKeys.deviceId, deviceId));
    const spare = db
      .select({ keyId: oneTimeKeys.keyId })
      .from(oneTimeKeys)
      .where(ofDevice)
      .orderBy(desc(oneTimeKeys.createdAt), oneTimeKeys.keyId)
      .offset(MAX_ONE_TIME_KEYS);
    await db.delete(oneTimeKeys).where(and(ofDevice, inArray(oneTimeKeys.keyId, spare)));
  }
}

const fallbackColumns = (key: SignedKey) => ({
  fallbackKeyId: key.keyId,
  fallbackKey: bytes(key.publicKey),
  fallbackKeySignature: bytes(key.signature),
});

const signedKey = (row: { keyId: string; publicKey: Uint8Array; signature: Uint8Array }) => ({
  keyId: row.keyId,
  publicKey: b64(row.publicKey),
  signature: b64(row.signature),
});
