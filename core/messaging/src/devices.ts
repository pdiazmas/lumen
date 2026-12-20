import {
  LumenError,
  type AccountBundles,
  type DeviceBundleDto,
  type RegisterDeviceRequest,
  type UploadPreKeysRequest,
} from '@lumen/contracts';
import { and, count, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import { devices, kyberPreKeys, preKeys } from './schema';

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64');
const MAX_DEVICE_ID = 127;

export type DeviceRow = typeof devices.$inferSelect;

/**
 * Directorio de claves públicas (X3DH + PQXDH). Cada sesión de identidad es un dispositivo con su
 * propia identidad Signal; las claves privadas nunca salen del móvil.
 */
export class DeviceService {
  constructor(private readonly ctx: MessagingContext) {}

  /** Da de alta (o vuelve a dar de alta) el dispositivo de esta sesión. */
  async register(caller: Caller, req: RegisterDeviceRequest): Promise<number> {
    return this.ctx.db.transaction(async (tx) => {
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
      const deviceId = previous?.deviceId ?? (await this.freeDeviceId(tx, caller.accountId));
      await tx.insert(devices).values({
        accountId: caller.accountId,
        deviceId,
        sessionId: caller.sessionId,
        registrationId: req.registrationId,
        identityKey: bytes(req.identityKey),
        signedPreKeyId: req.signedPreKey.keyId,
        signedPreKey: bytes(req.signedPreKey.publicKey),
        signedPreKeySignature: bytes(req.signedPreKey.signature),
        lastResortKyberId: req.lastResortKyberPreKey.keyId,
        lastResortKyber: bytes(req.lastResortKyberPreKey.publicKey),
        lastResortKyberSignature: bytes(req.lastResortKyberPreKey.signature),
        createdAt: this.ctx.clock.now(),
      });
      await this.insertPreKeys(tx, caller.accountId, deviceId, req);
      return deviceId;
    });
  }

  async uploadPreKeys(caller: Caller, req: UploadPreKeysRequest): Promise<void> {
    const device = await this.requireOwn(caller);
    if (req.signedPreKey) {
      await this.ctx.db
        .update(devices)
        .set({
          signedPreKeyId: req.signedPreKey.keyId,
          signedPreKey: bytes(req.signedPreKey.publicKey),
          signedPreKeySignature: bytes(req.signedPreKey.signature),
        })
        .where(and(eq(devices.accountId, device.accountId), eq(devices.deviceId, device.deviceId)));
    }
    await this.insertPreKeys(this.ctx.db, device.accountId, device.deviceId, req);
  }

  async preKeyCount(caller: Caller) {
    const device = await this.requireOwn(caller);
    const where = <T extends typeof preKeys | typeof kyberPreKeys>(t: T) =>
      and(eq(t.accountId, device.accountId), eq(t.deviceId, device.deviceId));
    const [classic] = await this.ctx.db.select({ n: count() }).from(preKeys).where(where(preKeys));
    const [kyber] = await this.ctx.db
      .select({ n: count() })
      .from(kyberPreKeys)
      .where(where(kyberPreKeys));
    return { preKeys: classic?.n ?? 0, kyberPreKeys: kyber?.n ?? 0 };
  }

  /**
   * Paquetes de todos los dispositivos de una cuenta para abrir sesión con ellos. Gasta una prekey
   * de un solo uso por dispositivo; si se han agotado, se usa la poscuántica de último recurso.
   */
  async bundles(caller: Caller, accountId: string): Promise<AccountBundles> {
    await this.assertCanContact(caller.accountId, accountId);
    const list = await this.activeDevices(accountId);
    const result: DeviceBundleDto[] = [];
    for (const device of list) {
      if (accountId === caller.accountId && device.sessionId === caller.sessionId) continue;
      result.push(await this.takeBundle(device));
    }
    return { accountId, devices: result };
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

  /** Dispositivos con sesión abierta. Los de sesiones cerradas se borran al pasar. */
  async activeDevices(accountId: string): Promise<DeviceRow[]> {
    const open = await this.ctx.identity.openSessionIds(accountId);
    const stale = and(
      eq(devices.accountId, accountId),
      open.length ? notInArray(devices.sessionId, open) : undefined,
    );
    await this.ctx.db.delete(devices).where(stale);
    if (!open.length) return [];
    return this.ctx.db
      .select()
      .from(devices)
      .where(and(eq(devices.accountId, accountId), inArray(devices.sessionId, open)))
      .orderBy(devices.deviceId);
  }

  /** No se puede escribir a una cuenta inexistente, congelada o con bloqueo entre ambas. */
  async assertCanContact(from: string, to: string): Promise<void> {
    if (from === to) return;
    const [active, blocked] = await Promise.all([
      this.ctx.identity.isActive(to),
      this.ctx.identity.isBlockedBetween(from, to),
    ]);
    // La misma respuesta en los dos casos: no se revela quién ha bloqueado a quién.
    if (!active || blocked) throw new LumenError('NOT_FOUND');
  }

  /** libsignal admite los números 1 a 127; se reutiliza el primer hueco. */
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
    const ofDevice = <T extends typeof preKeys | typeof kyberPreKeys>(t: T) =>
      sql`${t.accountId} = ${device.accountId} and ${t.deviceId} = ${device.deviceId}`;
    const [pre] = await this.ctx.db
      .delete(preKeys)
      .where(
        sql`(${preKeys.accountId}, ${preKeys.deviceId}, ${preKeys.keyId}) in (
          select ${preKeys.accountId}, ${preKeys.deviceId}, ${preKeys.keyId} from ${preKeys}
          where ${ofDevice(preKeys)} order by ${preKeys.keyId} limit 1 for update skip locked)`,
      )
      .returning();
    const [kyber] = await this.ctx.db
      .delete(kyberPreKeys)
      .where(
        sql`(${kyberPreKeys.accountId}, ${kyberPreKeys.deviceId}, ${kyberPreKeys.keyId}) in (
          select ${kyberPreKeys.accountId}, ${kyberPreKeys.deviceId}, ${kyberPreKeys.keyId}
          from ${kyberPreKeys} where ${ofDevice(kyberPreKeys)}
          order by ${kyberPreKeys.keyId} limit 1 for update skip locked)`,
      )
      .returning();
    return {
      deviceId: device.deviceId,
      registrationId: device.registrationId,
      identityKey: b64(device.identityKey),
      signedPreKey: {
        keyId: device.signedPreKeyId,
        publicKey: b64(device.signedPreKey),
        signature: b64(device.signedPreKeySignature),
      },
      kyberPreKey: kyber
        ? { keyId: kyber.keyId, publicKey: b64(kyber.publicKey), signature: b64(kyber.signature) }
        : {
            keyId: device.lastResortKyberId,
            publicKey: b64(device.lastResortKyber),
            signature: b64(device.lastResortKyberSignature),
          },
      ...(pre ? { preKey: { keyId: pre.keyId, publicKey: b64(pre.publicKey) } } : {}),
    };
  }

  private async insertPreKeys(
    db: MessagingContext['db'],
    accountId: string,
    deviceId: number,
    req: Pick<UploadPreKeysRequest, 'preKeys' | 'kyberPreKeys'>,
  ) {
    if (req.preKeys.length) {
      await db
        .insert(preKeys)
        .values(
          req.preKeys.map((k) => ({
            accountId,
            deviceId,
            keyId: k.keyId,
            publicKey: bytes(k.publicKey),
          })),
        )
        .onConflictDoNothing();
    }
    if (req.kyberPreKeys.length) {
      await db
        .insert(kyberPreKeys)
        .values(
          req.kyberPreKeys.map((k) => ({
            accountId,
            deviceId,
            keyId: k.keyId,
            publicKey: bytes(k.publicKey),
            signature: bytes(k.signature),
          })),
        )
        .onConflictDoNothing();
    }
  }
}
