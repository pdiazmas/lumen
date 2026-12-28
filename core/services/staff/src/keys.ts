import {
  LumenError,
  STAFF_KEYS_MAX,
  type StaffInviteCreated,
  type StaffInviteRequest,
  type StaffKey,
  type StaffPendingInvite,
} from '@lumen/contracts';
import { keyedDigest, randomToken, uuidv7 } from '@lumen/crypto';
import { assertionCredentialId, verifyAssertion, verifyRegistration } from '@lumen/crypto/webauthn';
import { generateAuthenticationOptions, generateRegistrationOptions } from '@simplewebauthn/server';
import { and, count, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { AuditService } from './audit';
import { addMinutes, assertSeasoned, type StaffContext } from './context';
import { challenges, invites, members, securityKeys, sessions } from './schema';

const INVITE_TTL_MINUTES = 24 * 60;
/** Registrar otra llave propia es cosa de un momento: las dos están en la mano. */
const OWN_KEY_TTL_MINUTES = 10;
const CHALLENGE_TTL_MINUTES = 5;
const encoder = new TextEncoder();

export type WebAuthnOptions = Record<string, unknown>;

/**
 * Alta y uso de llaves físicas (SEC-21). Una passkey sincronizada en la nube no vale: la llave
 * tiene que estar ligada a un solo aparato y pedir el PIN o la huella cada vez.
 */
export class SecurityKeyService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  /** Invitación de un miembro de seguridad. Devuelve el token, que no se vuelve a ver. */
  async invite(byMemberId: string, request: StaffInviteRequest): Promise<string> {
    return (await this.inviteWithApproval(byMemberId, request)).invite;
  }

  /** Como `invite`, diciendo además si hace falta que otra persona de seguridad la apruebe. */
  async inviteWithApproval(
    byMemberId: string,
    request: StaffInviteRequest,
  ): Promise<StaffInviteCreated> {
    const { token, id } = await this.createInvite(byMemberId, request);
    return { invite: token, id, needsApproval: await this.needsApproval(byMemberId) };
  }

  /**
   * Aprueba una invitación otra persona de seguridad, nunca quien la creó (SEG-52). Mientras solo ha
   * habido una persona de seguridad no hay a quién pedírselo y las invitaciones valen sin aprobar.
   */
  async approveInvite(approverId: string, inviteId: string): Promise<void> {
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(invites)
        .where(and(eq(invites.id, inviteId), isNull(invites.usedAt), gt(invites.expiresAt, now)))
        .for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      if (row.createdBy === approverId) throw new LumenError('FORBIDDEN');
      if (row.approvedBy) throw new LumenError('CONFLICT');
      const [approver] = await tx.select().from(members).where(eq(members.id, approverId));
      if (!approver) throw new LumenError('FORBIDDEN');
      assertSeasoned(this.ctx, approver);
      await tx
        .update(invites)
        .set({ approvedBy: approverId })
        .where(eq(invites.digest, row.digest));
      await this.audit.record(
        { memberId: approverId, action: `Invitación aprobada (${row.role}): ${row.name}` },
        tx,
      );
    });
  }

  /** Anula una invitación sin usar: el código perdido o el que ya no hace falta deja de valer. */
  async cancelInvite(memberId: string, inviteId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(invites)
        .where(and(eq(invites.id, inviteId), isNull(invites.usedAt), isNull(invites.memberId)))
        .returning();
      if (!row) throw new LumenError('NOT_FOUND');
      await this.audit.record(
        { memberId, action: `Invitación anulada (${row.role}): ${row.name}` },
        tx,
      );
    });
  }

  /** Invitaciones sin usar y sin caducar, para aprobarlas. */
  async pendingInvites(viewerId: string): Promise<StaffPendingInvite[]> {
    const rows = await this.ctx.db
      .select({ invite: invites, by: members })
      .from(invites)
      .leftJoin(members, eq(members.id, invites.createdBy))
      .where(
        and(
          isNull(invites.usedAt),
          isNull(invites.memberId),
          gt(invites.expiresAt, this.ctx.clock.now()),
        ),
      )
      .orderBy(invites.expiresAt);
    const free = new Map<string | null, boolean>();
    for (const { invite } of rows)
      if (!free.has(invite.createdBy))
        free.set(invite.createdBy, !(await this.needsApproval(invite.createdBy)));
    return rows
      .filter(({ invite }) => invite.id)
      .map(({ invite, by }) => ({
        id: invite.id!,
        name: invite.name,
        role: invite.role,
        invitedBy: by?.name ?? null,
        expiresAt: invite.expiresAt.toISOString(),
        approved: !!invite.approvedBy || free.get(invite.createdBy)!,
        canApprove:
          !invite.approvedBy && !free.get(invite.createdBy) && invite.createdBy !== viewerId,
      }));
  }

  /**
   * Con doble control, la invitación de `createdBy` espera a otra persona en cuanto ha habido una
   * segunda en seguridad. Las que están de baja cuentan: dar de baja a quien aprueba no abre la mano.
   */
  private async needsApproval(createdBy: string | null): Promise<boolean> {
    if (!this.ctx.dualControl || !createdBy) return false;
    const others = and(eq(members.role, 'seguridad'), ne(members.id, createdBy));
    return (await this.ctx.db.$count(members, others)) > 0;
  }

  /**
   * Desde la consola del servidor: la primera invitación, o el rescate cuando ya no queda nadie de
   * seguridad en activo (todas las llaves perdidas). Con doble control vale también si solo queda
   * una persona: no tiene a nadie que apruebe sus invitaciones. Queda en el registro.
   *
   * Quien pierde su única llave sigue en activo sin poder entrar: con `rescue` se da de baja a todo
   * seguridad y se cierran sus sesiones (SIM-01). Quien puede hacerlo ya tiene la base y la clave.
   */
  async bootstrapInvite(name: string, { rescue = false } = {}): Promise<string> {
    if (rescue) await this.dismissSecurity();
    const [security] = await this.ctx.db
      .select({
        ever: count(),
        active: sql<number>`count(*) filter (where ${members.active})::int`,
      })
      .from(members)
      .where(eq(members.role, 'seguridad'));
    const alone = this.ctx.dualControl && security!.ever > 1 ? 1 : 0;
    if (security!.active > alone) throw new LumenError('CONFLICT');
    return (await this.createInvite(null, { name, role: 'seguridad' })).token;
  }

  private async dismissSecurity(): Promise<void> {
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const gone = await tx
        .update(members)
        .set({ active: false })
        .where(and(eq(members.role, 'seguridad'), eq(members.active, true)))
        .returning();
      const ids = gone.map(({ id }) => id);
      await tx.delete(securityKeys).where(inArray(securityKeys.memberId, ids));
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(inArray(sessions.memberId, ids), isNull(sessions.revokedAt)));
      // Las que dejaron hechas, y las de otro rescate a medias.
      await tx
        .update(invites)
        .set({ expiresAt: now })
        .where(
          and(
            or(inArray(invites.createdBy, ids), eq(invites.role, 'seguridad')),
            isNull(invites.usedAt),
            gt(invites.expiresAt, now),
          ),
        );
      const names = gone.map((member) => member.name).join(', ');
      if (names)
        await this.audit.record({ memberId: null, action: `Rescate: baja de ${names}` }, tx);
    });
  }

  /** Las llaves de una persona, de la más antigua a la más nueva. */
  async list(memberId: string): Promise<StaffKey[]> {
    const rows = await this.keysOf(memberId);
    return rows.map((key) => ({
      id: key.id,
      createdAt: key.createdAt.toISOString(),
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    }));
  }

  /**
   * Otra llave para quien ya tiene una (PER-13): sin la de reserva, perder la única deja fuera. Se
   * confirma tocando una propia y devuelve un código corto que se usa como el de una invitación. No
   * pide aprobación: no entra nadie nuevo.
   */
  async addOwn(memberId: string, challengeId: string, response: unknown) {
    await this.assertOwnTouch(memberId, challengeId, response);
    if ((await this.keysOf(memberId)).length >= STAFF_KEYS_MAX) throw new LumenError('CONFLICT');
    const [me] = await this.ctx.db.select().from(members).where(eq(members.id, memberId));
    const { token, id } = await this.createInvite(memberId, me!, memberId);
    return { invite: token, id, needsApproval: false };
  }

  /**
   * Retira una llave propia (perdida o vieja), tocando una de las que ya valen: con una sesión
   * abierta no basta para dejar fuera a su dueño. La última no se retira. Cierra las demás sesiones,
   * que pueden ser de quien tenga la llave perdida; `token` es la que se conserva.
   */
  async removeOwn(
    memberId: string,
    keyId: string,
    { token, challengeId, response }: { token: string; challengeId: string; response: unknown },
  ): Promise<void> {
    await this.assertOwnTouch(memberId, challengeId, response);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      // Con la fila bloqueada, dos retiradas a la vez no pueden dejar a alguien sin ninguna.
      await tx.select().from(members).where(eq(members.id, memberId)).for('update');
      const own = eq(securityKeys.memberId, memberId);
      const mine = await tx.select({ id: securityKeys.id }).from(securityKeys).where(own);
      if (!mine.some(({ id }) => id === keyId)) throw new LumenError('NOT_FOUND');
      if (mine.length === 1) throw new LumenError('CONFLICT', 'Es tu única llave');
      await tx.delete(securityKeys).where(eq(securityKeys.id, keyId));
      await tx.delete(invites).where(and(eq(invites.memberId, memberId), isNull(invites.usedAt)));
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.memberId, memberId),
            isNull(sessions.revokedAt),
            ne(sessions.digest, keyedDigest(token, this.ctx.keys.tokens)),
          ),
        );
      await this.audit.record({ memberId, action: 'Llave propia retirada' }, tx);
    });
  }

  private async assertOwnTouch(memberId: string, challengeId: string, response: unknown) {
    if ((await this.verifyLogin(challengeId, response)) !== memberId)
      throw new LumenError('FORBIDDEN', 'Esa llave es de otra persona');
  }

  private keysOf(memberId: string) {
    return this.ctx.db
      .select()
      .from(securityKeys)
      .where(eq(securityKeys.memberId, memberId))
      .orderBy(securityKeys.createdAt);
  }

  async enrollOptions(invite: string): Promise<{ challengeId: string; options: WebAuthnOptions }> {
    const pending = await this.pendingInvite(invite);
    const registered = pending.memberId ? await this.keysOf(pending.memberId) : [];
    const options = await generateRegistrationOptions({
      rpName: this.ctx.webauthn.rpName,
      rpID: this.ctx.webauthn.rpId,
      userID: encoder.encode(pending.digest.slice(0, 32)),
      userName: pending.name,
      attestationType: 'none',
      excludeCredentials: registered.map(({ id }) => ({ id })),
      authenticatorSelection: {
        authenticatorAttachment: 'cross-platform',
        residentKey: 'required',
        userVerification: 'required',
      },
    });
    const challengeId = await this.saveChallenge('enroll', options.challenge, pending.digest);
    return { challengeId, options: options as unknown as WebAuthnOptions };
  }

  async enroll(invite: string, challengeId: string, response: unknown): Promise<string> {
    const pending = await this.pendingInvite(invite);
    const challenge = await this.takeChallenge(challengeId, 'enroll', pending.digest);
    const info = await verifyRegistration(this.ctx.webauthn, challenge, response);
    if (!info) throw new LumenError('INVALID_CREDENTIALS');
    const { credential, credentialDeviceType, credentialBackedUp } = info;
    if (credentialDeviceType !== 'singleDevice' || credentialBackedUp)
      throw new LumenError(
        'INVALID_CREDENTIALS',
        'Usa una llave física, no una passkey sincronizada',
      );

    const memberId = pending.memberId ?? uuidv7();
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const used = await tx
        .update(invites)
        .set({ usedAt: now })
        .where(and(eq(invites.digest, pending.digest), isNull(invites.usedAt)))
        .returning({ digest: invites.digest });
      if (used.length === 0) throw new LumenError('CONFLICT');
      if (pending.memberId) {
        // Se vuelve a contar con la fila bloqueada: se pueden pedir varios códigos antes de usarlos.
        await tx.select().from(members).where(eq(members.id, memberId)).for('update');
        const mine = await tx.$count(securityKeys, eq(securityKeys.memberId, memberId));
        if (mine >= STAFF_KEYS_MAX) throw new LumenError('CONFLICT', 'Ya tienes todas las llaves');
      } else
        await tx.insert(members).values({
          id: memberId,
          name: pending.name,
          role: pending.role,
          createdAt: now,
          invitedBy: pending.createdBy,
        });
      const added = await tx
        .insert(securityKeys)
        .values({
          id: credential.id,
          memberId,
          publicKey: credential.publicKey,
          counter: credential.counter,
          transports: credential.transports ?? [],
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: securityKeys.id });
      if (added.length === 0) throw new LumenError('CONFLICT', 'Esa llave ya está registrada');
      await this.audit.record(
        pending.memberId
          ? { memberId, action: 'Otra llave propia registrada', approvedBy: 'Llave anterior' }
          : {
              memberId,
              action: `Alta en el personal (${pending.role})`,
              approvedBy: pending.createdBy ? 'Invitación' : 'Arranque',
            },
        tx,
      );
    });
    return memberId;
  }

  async loginOptions(): Promise<{ challengeId: string; options: WebAuthnOptions }> {
    const options = await generateAuthenticationOptions({
      rpID: this.ctx.webauthn.rpId,
      userVerification: 'required',
    });
    const challengeId = await this.saveChallenge('login', options.challenge, null);
    return { challengeId, options: options as unknown as WebAuthnOptions };
  }

  /** Comprueba la firma de la llave y devuelve el miembro activo dueño de ella. */
  async verifyLogin(challengeId: string, response: unknown): Promise<string> {
    const challenge = await this.takeChallenge(challengeId, 'login', null);
    const [found] = await this.ctx.db
      .select({ key: securityKeys, member: members })
      .from(securityKeys)
      .innerJoin(members, eq(members.id, securityKeys.memberId))
      .where(and(eq(securityKeys.id, assertionCredentialId(response)), eq(members.active, true)));
    if (!found) throw new LumenError('INVALID_CREDENTIALS');
    const { key } = found;
    const counter = await verifyAssertion(this.ctx.webauthn, challenge, response, key);
    if (counter === null) throw new LumenError('INVALID_CREDENTIALS');
    await this.ctx.db
      .update(securityKeys)
      .set({ counter, lastUsedAt: this.ctx.clock.now() })
      .where(eq(securityKeys.id, key.id));
    return key.memberId;
  }

  private async createInvite(
    createdBy: string | null,
    { name, role }: StaffInviteRequest,
    memberId?: string,
  ) {
    const token = randomToken(32);
    const id = uuidv7();
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(invites).values({
        id,
        digest: keyedDigest(token, this.ctx.keys.tokens),
        name,
        role,
        createdBy,
        memberId,
        expiresAt: addMinutes(
          this.ctx.clock.now(),
          memberId ? OWN_KEY_TTL_MINUTES : INVITE_TTL_MINUTES,
        ),
      });
      if (!memberId)
        await this.audit.record(
          { memberId: createdBy, action: `Invitación (${role}): ${name}` },
          tx,
        );
    });
    return { token, id };
  }

  private async pendingInvite(token: string) {
    const [row] = await this.ctx.db
      .select()
      .from(invites)
      .where(
        and(
          eq(invites.digest, keyedDigest(token, this.ctx.keys.tokens)),
          isNull(invites.usedAt),
          gt(invites.expiresAt, this.ctx.clock.now()),
        ),
      );
    if (!row) throw new LumenError('NOT_FOUND');
    if (!row.memberId && !row.approvedBy && (await this.needsApproval(row.createdBy))) {
      throw new LumenError(
        'FORBIDDEN',
        'Falta que otra persona de seguridad apruebe la invitación',
      );
    }
    return row;
  }

  private async saveChallenge(kind: 'enroll' | 'login', challenge: string, invite: string | null) {
    const id = uuidv7();
    await this.ctx.db.insert(challenges).values({
      id,
      kind,
      invite,
      challenge,
      expiresAt: addMinutes(this.ctx.clock.now(), CHALLENGE_TTL_MINUTES),
    });
    return id;
  }

  /** Los retos se usan una sola vez: se borran al leerlos. */
  private async takeChallenge(id: string, kind: 'enroll' | 'login', invite: string | null) {
    const [row] = await this.ctx.db
      .delete(challenges)
      .where(
        and(
          eq(challenges.id, id),
          eq(challenges.kind, kind),
          gt(challenges.expiresAt, this.ctx.clock.now()),
        ),
      )
      .returning();
    if (!row || row.invite !== invite) throw new LumenError('CHALLENGE_EXPIRED');
    return row.challenge;
  }
}
