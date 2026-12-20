import {
  INBOX_PAGE_SIZE,
  LumenError,
  type IncomingEnvelope,
  type SendMessageRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import type { DeviceService } from './devices';
import { envelopes } from './schema';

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

  async inbox(caller: Caller): Promise<{ envelopes: IncomingEnvelope[]; more: boolean }> {
    const device = await this.devices.requireOwn(caller);
    const rows = await this.ctx.db
      .select()
      .from(envelopes)
      .where(
        and(
          eq(envelopes.recipientId, device.accountId),
          eq(envelopes.recipientDeviceId, device.deviceId),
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
   * Un sobre por dispositivo, con el número de registro vigente. Si no cuadra, el remitente tiene
   * una lista vieja y debe pedir los paquetes otra vez.
   */
  private assertCoversExactly(
    targets: { deviceId: number; registrationId: number }[],
    req: SendMessageRequest,
  ) {
    const expected = new Map(targets.map((d) => [d.deviceId, d.registrationId]));
    const given = new Set(req.envelopes.map((e) => e.deviceId));
    const matches =
      given.size === req.envelopes.length &&
      given.size === expected.size &&
      req.envelopes.every((e) => expected.get(e.deviceId) === e.registrationId);
    if (!matches) throw new LumenError('DEVICES_CHANGED');
  }
}
