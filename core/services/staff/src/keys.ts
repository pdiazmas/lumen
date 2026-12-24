import {
  LumenError,
  type StaffInviteCreated,
  type StaffInviteRequest,
  type StaffPendingInvite,
} from '@lumen/contracts';
import { keyedDigest, randomToken, uuidv7 } from '@lumen/crypto';
import { assertionCredentialId, verifyAssertion, verifyRegistration } from '@lumen/crypto/webauthn';
import { generateAuthenticationOptions, generateRegistrationOptions } from '@simplewebauthn/server';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import type { AuditService } from './audit';
import { addMinutes, type StaffContext } from './context';
import { challenges, invites, members, securityKeys } from './schema';

const INVITE_TTL_MINUTES = 24 * 60;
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
    return { invite: token, id, needsApproval: await this.hasSecondApprover(byMemberId) };
  }

  /**
   * Aprueba una invitación otra persona de seguridad, nunca quien la creó (SEG-52). Mientras solo
   * hay una persona de seguridad no hay a quién pedírselo y las invitaciones valen sin aprobar.
   */
  async approveInvite(approverId: string, inviteId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const [row] = await this.ctx.db
      .select()
      .from(invites)
      .where(and(eq(invites.id, inviteId), isNull(invites.usedAt), gt(invites.expiresAt, now)));
    if (!row) throw new LumenError('NOT_FOUND');
    if (row.createdBy === approverId) throw new LumenError('FORBIDDEN');
    if (row.approvedBy) throw new LumenError('CONFLICT');
    await this.ctx.db
      .update(invites)
      .set({ approvedBy: approverId })
      .where(eq(invites.digest, row.digest));
    await this.audit.record({ memberId: approverId, action: `Invitación aprobada (${row.role})` });
  }

  /** Invitaciones sin usar y sin caducar, para aprobarlas. */
  async pendingInvites(viewerId: string): Promise<StaffPendingInvite[]> {
    const rows = await this.ctx.db
      .select({ invite: invites, by: members })
      .from(invites)
      .leftJoin(members, eq(members.id, invites.createdBy))
      .where(and(isNull(invites.usedAt), gt(invites.expiresAt, this.ctx.clock.now())))
      .orderBy(invites.expiresAt);
    return rows
      .filter(({ invite }) => invite.id)
      .map(({ invite, by }) => ({
        id: invite.id!,
        name: invite.name,
        role: invite.role,
        invitedBy: by?.name ?? null,
        expiresAt: invite.expiresAt.toISOString(),
        approved: !!invite.approvedBy,
        canApprove: !invite.approvedBy && invite.createdBy !== viewerId,
      }));
  }

  /** ¿Hay otra persona de seguridad en activo, además de `memberId`, que pueda aprobar? */
  private async hasSecondApprover(memberId: string | null): Promise<boolean> {
    if (!this.ctx.dualControl) return false;
    const security = await this.ctx.db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.role, 'seguridad'), eq(members.active, true)));
    return security.some((member) => member.id !== memberId);
  }

  /** Solo para arrancar: la primera invitación, cuando aún no hay nadie en el personal. */
  async bootstrapInvite(name: string): Promise<string> {
    const [row] = await this.ctx.db.select({ n: count() }).from(members);
    if ((row?.n ?? 0) > 0) throw new LumenError('CONFLICT');
    return (await this.createInvite(null, { name, role: 'seguridad' })).token;
  }

  async enrollOptions(invite: string): Promise<{ challengeId: string; options: WebAuthnOptions }> {
    const pending = await this.pendingInvite(invite);
    const options = await generateRegistrationOptions({
      rpName: this.ctx.webauthn.rpName,
      rpID: this.ctx.webauthn.rpId,
      userID: encoder.encode(pending.digest.slice(0, 32)),
      userName: pending.name,
      attestationType: 'none',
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

    const memberId = uuidv7();
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const used = await tx
        .update(invites)
        .set({ usedAt: now })
        .where(and(eq(invites.digest, pending.digest), isNull(invites.usedAt)))
        .returning({ digest: invites.digest });
      if (used.length === 0) throw new LumenError('CONFLICT');
      await tx.insert(members).values({
        id: memberId,
        name: pending.name,
        role: pending.role,
        createdAt: now,
        invitedBy: pending.createdBy,
      });
      await tx.insert(securityKeys).values({
        id: credential.id,
        memberId,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports ?? [],
        createdAt: now,
      });
    });
    await this.audit.record({
      memberId,
      action: 'Alta en el personal',
      approvedBy: pending.createdBy ? 'Invitación' : 'Arranque',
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

  private async createInvite(createdBy: string | null, { name, role }: StaffInviteRequest) {
    const token = randomToken(32);
    const id = uuidv7();
    await this.ctx.db.insert(invites).values({
      id,
      digest: keyedDigest(token, this.ctx.keys.tokens),
      name,
      role,
      createdBy,
      expiresAt: addMinutes(this.ctx.clock.now(), INVITE_TTL_MINUTES),
    });
    await this.audit.record({ memberId: createdBy, action: `Invitación (${role})` });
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
    // Con una segunda persona de seguridad, la invitación no sirve hasta que la aprueba.
    if (row.createdBy && !row.approvedBy && (await this.hasSecondApprover(row.createdBy))) {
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
