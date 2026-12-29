import {
  ATTACHMENT_RETENTION_DAYS,
  INBOX_PAGE_SIZE,
  LumenError,
  type IncomingEnvelope,
  type SendMessageRequest,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import type { Caller, MessagingContext } from './context';
import type { DeviceService } from './devices';
import { devices, envelopes } from './schema';

/** Sobres que una cuenta puede tener esperando a otra; a sus propios móviles, diez veces más. */
const MAX_WAITING = 1_000;
const OWN_WAITING_FACTOR = 10;
/** Y lo que ocupan (R5B-02): un texto son menos de 2 kB, así que caben miles. */
const MAX_WAITING_BYTES = 10_000_000;
const OWN_WAITING_BYTES_FACTOR = 5;
/** Lo que una cuenta tiene esperando a todas las demás juntas. */
const MAX_SENDER_BYTES = 200_000_000;
/** Cada cuánto escrito se mira ese total: un texto normal no cuesta una suma. */
const QUOTA_CHECK_BYTES = 8_000;
/** Una página de la bandeja tiene que bajar entera con una red lenta (R5B-03). */
const PAGE_BYTES = 1_000_000;
const bytes = sql<number>`octet_length(${envelopes.body})`.mapWith(Number);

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
    private readonly limits = {
      waiting: MAX_WAITING,
      waitingBytes: MAX_WAITING_BYTES,
      senderBytes: MAX_SENDER_BYTES,
      pageBytes: PAGE_BYTES,
    },
  ) {}

  async send(caller: Caller, req: SendMessageRequest): Promise<Date> {
    const sender = await this.devices.requireOwn(caller);
    await this.devices.assertCanContact(caller.accountId, req.recipientId);
    const targets = (await this.devices.activeDevices(req.recipientId)).filter(
      (d) => d.sessionId !== caller.sessionId,
    );
    this.assertCoversExactly(targets, req);
    await this.assertQuota(caller.accountId, req);
    await this.keepRoom(
      caller.accountId,
      req.recipientId,
      targets.map((d) => d.deviceId),
    );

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
    const sessionOf = new Map(targets.map((d) => [d.deviceId, d.sessionId]));
    const { accountId: senderId, deviceId: senderDeviceId } = sender;
    for (const { deviceId, type, body } of req.envelopes) {
      const sessionId = req.alert ? sessionOf.get(deviceId) : undefined;
      const envelope = { senderId, senderDeviceId, type, body };
      this.ctx.notifier.notify(
        req.recipientId,
        deviceId,
        sessionId ? { sessionId, envelope } : undefined,
      );
    }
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
    const waiting = await this.ctx.db
      .select({ id: envelopes.id, bytes })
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
    let total = 0;
    // Al menos uno, pese lo que pese: si no, no se avanzaría nunca.
    const page = waiting
      .slice(0, INBOX_PAGE_SIZE)
      .filter((row, i) => (total += row.bytes) <= this.limits.pageBytes || i === 0);
    const rows = page.length
      ? await this.ctx.db
          .select()
          .from(envelopes)
          .where(
            inArray(
              envelopes.id,
              page.map((row) => row.id),
            ),
          )
          .orderBy(envelopes.id)
      : [];
    return {
      envelopes: rows.map((r) => ({
        id: r.id,
        senderId: r.senderId,
        senderDeviceId: r.senderDeviceId,
        type: r.type,
        body: Buffer.from(r.body).toString('base64'),
        serverTimestamp: r.createdAt.toISOString(),
      })),
      more: waiting.length > page.length,
    };
  }

  /**
   * Lo que una cuenta tiene esperando en un móvil de otra no crece sin fin (DAT-01): a uno apagado se
   * le podía llenar la bandeja, y con ella la base de todos. Sale lo más antiguo de quien escribe. No
   * se rechaza: un móvil olvidado dejaba a esa persona, y a sus grupos, sin poder recibir (R3A-01).
   */
  private async keepRoom(senderId: string, recipientId: string, deviceIds: number[]) {
    const own = senderId === recipientId;
    const room = this.limits.waiting * (own ? OWN_WAITING_FACTOR : 1);
    const roomBytes = this.limits.waitingBytes * (own ? OWN_WAITING_BYTES_FACTOR : 1);
    const newestFirst = sql`over (order by ${envelopes.id} desc)`;
    for (const deviceId of deviceIds) {
      const waiting = and(
        eq(envelopes.senderId, senderId),
        eq(envelopes.recipientId, recipientId),
        eq(envelopes.recipientDeviceId, deviceId),
      );
      const ranked = this.ctx.db
        .select({
          id: envelopes.id,
          place: sql<number>`row_number() ${newestFirst}`.as('place'),
          bytes: sql<number>`sum(${bytes}) ${newestFirst}`.as('bytes'),
        })
        .from(envelopes)
        .where(waiting)
        .as('ranked');
      const spare = this.ctx.db
        .select({ id: ranked.id })
        .from(ranked)
        .where(or(gt(ranked.place, room - 1), gt(ranked.bytes, roomBytes)));
      await this.ctx.db.delete(envelopes).where(inArray(envelopes.id, spare));
    }
  }

  /** Lo que ha escrito cada cuenta desde la última vez que se miró su total. */
  private readonly unchecked = new Map<string, number>();

  /** Repartido entre muchas personas, una sola cuenta tampoco llena la base de todos (R5B-02). */
  private async assertQuota(senderId: string, req: SendMessageRequest) {
    const size = req.envelopes.reduce((sum, e) => sum + e.body.length, 0);
    const unchecked = (this.unchecked.get(senderId) ?? 0) + size;
    this.unchecked.set(senderId, unchecked);
    if (unchecked < QUOTA_CHECK_BYTES) return;
    const [row] = await this.ctx.db
      .select({ total: sql<number>`coalesce(sum(${bytes}), 0)`.mapWith(Number) })
      .from(envelopes)
      .where(eq(envelopes.senderId, senderId));
    if (row!.total > this.limits.senderBytes) throw new LumenError('RATE_LIMITED');
    this.unchecked.delete(senderId);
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
