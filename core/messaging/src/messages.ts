import {
  ATTACHMENT_RETENTION_DAYS,
  INBOX_PAGE_SIZE,
  LumenError,
  type IncomingEnvelope,
  type SendMessageRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, eq, gt, inArray, lt, or } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import type { DeviceService } from './devices';
import { devices, envelopes } from './schema';

/** Sobres que una cuenta puede tener esperando a otra; a sus propios móviles, diez veces más. */
const MAX_WAITING = 1_000;
const OWN_WAITING_FACTOR = 10;

/**
 * Un sobre que nadie recoge se borra a los 30 días (SEC-32): como sus adjuntos, ya no se podría
 * abrir entero.
 */
const ENVELOPE_RETENTION_MS = ATTACHMENT_RETENTION_DAYS * 24 * 3600_000;

/**
 * Cola de sobres cifrados (MSG-01). El servidor reparte un sobre por dispositivo y lo borra en
 * cuanto el dispositivo confirma que lo tiene. No conoce el contenido ni el modo de la conversación.
 */
export class MessageService {
  constructor(
    private readonly ctx: MessagingContext,
    private readonly devices: DeviceService,
    private readonly maxWaiting = MAX_WAITING,
  ) {}

  async send(caller: Caller, req: SendMessageRequest): Promise<Date> {
    const sender = await this.devices.requireOwn(caller);
    await this.devices.assertCanContact(caller.accountId, req.recipientId);
    const targets = (await this.devices.activeDevices(req.recipientId)).filter(
      (d) => d.sessionId !== caller.sessionId,
    );
    this.assertCoversExactly(targets, req);
    await this.keepRoom(caller.accountId, req.recipientId);

    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      // Los móviles no cambian hasta guardar: un sobre para una identidad que se acaba de sustituir
      // constaba como enviado y no lo podía abrir nadie (SRV-05).
      const current = await tx
        .select()
        .from(devices)
        .where(
          inArray(
            devices.sessionId,
            targets.map((d) => d.sessionId),
          ),
        )
        .for('share');
      this.assertCoversExactly(current, req);
      await tx.insert(envelopes).values(
        req.envelopes.map((e) => ({
          id: uuidv7(now.getTime()),
          recipientId: req.recipientId,
          recipientDeviceId: e.deviceId,
          senderId: sender.accountId,
          senderDeviceId: sender.deviceId,
          type: e.type,
          body: new Uint8Array(Buffer.from(e.body, 'base64')),
          createdAt: now,
        })),
      );
    });
    for (const e of req.envelopes) this.ctx.notifier.notify(req.recipientId, e.deviceId);
    return now;
  }

  /**
   * Sobres pendientes, del más antiguo al más nuevo. Con `after` siguen a ese sobre: así quien
   * tiene sobres retenidos sin confirmar puede leer los que vienen detrás (ROB-27).
   */
  async inbox(
    caller: Caller,
    after?: string,
  ): Promise<{ envelopes: IncomingEnvelope[]; more: boolean }> {
    const device = await this.devices.requireOwn(caller);
    const rows = await this.ctx.db
      .select()
      .from(envelopes)
      .where(
        and(
          eq(envelopes.recipientId, device.accountId),
          eq(envelopes.recipientDeviceId, device.deviceId),
          after ? gt(envelopes.id, after) : undefined,
        ),
      )
      .orderBy(envelopes.id)
      .limit(INBOX_PAGE_SIZE + 1);
    return {
      envelopes: rows.slice(0, INBOX_PAGE_SIZE).map((r) => ({
        id: r.id,
        senderId: r.senderId,
        senderDeviceId: r.senderDeviceId,
        type: r.type,
        body: Buffer.from(r.body).toString('base64'),
        serverTimestamp: r.createdAt.toISOString(),
      })),
      more: rows.length > INBOX_PAGE_SIZE,
    };
  }

  /**
   * Lo que una cuenta tiene esperando a otra no crece sin fin (DAT-01): a un móvil apagado se le
   * podía llenar la bandeja, y con ella la base de todos. De lo propio, que es la copia para otro
   * móvil, sale lo más antiguo: no puede impedir que se escriba.
   */
  private async keepRoom(senderId: string, recipientId: string): Promise<void> {
    const pair = and(eq(envelopes.senderId, senderId), eq(envelopes.recipientId, recipientId));
    const [row] = await this.ctx.db.select({ n: count() }).from(envelopes).where(pair);
    const waiting = row?.n ?? 0;
    if (senderId !== recipientId) {
      if (waiting >= this.maxWaiting) throw new LumenError('RATE_LIMITED');
      return;
    }
    const spare = waiting - this.maxWaiting * OWN_WAITING_FACTOR;
    if (spare < 0) return;
    const oldest = this.ctx.db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(pair)
      .orderBy(envelopes.id)
      .limit(spare + 1);
    await this.ctx.db.delete(envelopes).where(inArray(envelopes.id, oldest));
  }

  /** Tras un bloqueo, lo que uno tenía esperando al otro ya no se entrega (SRV2-06). */
  async dropBetween(a: string, b: string): Promise<void> {
    const from = (x: string, y: string) =>
      and(eq(envelopes.senderId, x), eq(envelopes.recipientId, y));
    await this.ctx.db.delete(envelopes).where(or(from(a, b), from(b, a)));
  }

  /** Borra los sobres que ningún dispositivo ha recogido en su plazo. */
  async purgeUndelivered(): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - ENVELOPE_RETENTION_MS);
    await this.ctx.db.delete(envelopes).where(lt(envelopes.createdAt, before));
  }

  /** Borra los sobres recibidos. Solo los de este dispositivo, aunque lleguen otros ids. */
  async ack(caller: Caller, ids: string[]): Promise<void> {
    const device = await this.devices.requireOwn(caller);
    await this.ctx.db
      .delete(envelopes)
      .where(
        and(
          eq(envelopes.recipientId, device.accountId),
          eq(envelopes.recipientDeviceId, device.deviceId),
          inArray(envelopes.id, ids),
        ),
      );
  }

  /**
   * Un sobre por dispositivo, cifrado para su identidad vigente. Si no cuadra, el remitente tiene
   * una lista vieja y debe pedir los paquetes otra vez.
   */
  private assertCoversExactly(
    targets: { deviceId: number; identityKey: Uint8Array }[],
    req: SendMessageRequest,
  ) {
    const expected = new Map(
      targets.map((d) => [d.deviceId, Buffer.from(d.identityKey).toString('base64')]),
    );
    const given = new Set(req.envelopes.map((e) => e.deviceId));
    const matches =
      given.size === req.envelopes.length &&
      given.size === expected.size &&
      req.envelopes.every((e) => expected.get(e.deviceId) === e.identityKey);
    if (!matches) throw new LumenError('DEVICES_CHANGED');
  }
}
