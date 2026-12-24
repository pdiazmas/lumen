import {
  ATTACHMENT_RETENTION_DAYS,
  INBOX_PAGE_SIZE,
  LumenError,
  type IncomingEnvelope,
  type SendMessageRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, inArray, lt } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import type { DeviceService } from './devices';
import { envelopes } from './schema';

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
  ) {}

  async send(caller: Caller, req: SendMessageRequest): Promise<Date> {
    const sender = await this.devices.requireOwn(caller);
    await this.devices.assertCanContact(caller.accountId, req.recipientId);
    const targets = (await this.devices.activeDevices(req.recipientId)).filter(
      (d) => d.sessionId !== caller.sessionId,
    );
    this.assertCoversExactly(targets, req);

    const now = this.ctx.clock.now();
    await this.ctx.db.insert(envelopes).values(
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
