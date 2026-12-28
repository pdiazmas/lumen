import { isDeepStrictEqual } from 'node:util';
import {
  COMPANY_MEMBERS_MAX,
  COMPANY_ROLES,
  LumenError,
  type CompanyActivityList,
  type CompanyCard,
  type CompanyCreate,
  type CompanyMember,
  type CompanyMemberAdd,
  type CompanyMemberRole,
  type CompanyRole,
  type MyCompany,
  workDay,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { ActivityLog } from './activity';
import {
  atomically,
  exclusively,
  retriedSince,
  type TrabajoContext,
  type TrabajoDb,
} from './context';
import { owedBy, splitByAccount } from './debts';
import { assertCompanyName, assertLegitimate, companyKey } from './fraud';
import { overdue } from './contract-state';
import { notPast } from './open-jobs';
import type { ProfileService } from './profiles';
import { applications, companies, contracts, jobs, members } from './schema';

/** `searchName` la calcula la base de datos y solo la mira la búsqueda. */
export type CompanyRow = Omit<typeof companies.$inferSelect, 'searchName'>;

/** Empresas por cuenta: basta para probar sin dejar que alguien llene el directorio. */
const COMPANIES_PER_ACCOUNT = 3;
const DAY_MS = 24 * 3_600_000;
/** Respuestas que cuentan para el tiempo de respuesta: las de los últimos meses. */
const RESPONSES_DAYS = 90;
/** Cuántas hacen falta para decir cuánto tarda una empresa. */
const RESPONSES_MIN = 5;
/** Desde aquí, una candidatura sin contestar cuenta por lo que lleva esperando. */
const UNANSWERED_DAYS = 7;
/** Roles que publican ofertas y mueven candidaturas; «empleado» solo consulta (EMP-01). */
export const MANAGERS: CompanyRole[] = ['propietario', 'gestor'];

/** Quien entra, sale o hereda en una empresa espera a que acabe lo que se estuviera haciendo. */
export const teamKey = (companyId: string) => `members:${companyId}`;

export const companyCard = (row: CompanyRow, now: Date): CompanyCard => ({
  id: row.id,
  name: row.name,
  sector: row.sector,
  city: row.city,
  verified: row.verified,
  // Lo que tardaba hace meses no dice lo que tarda ahora.
  responseHours:
    row.answeredAt && row.answeredAt.getTime() < now.getTime() - RESPONSES_DAYS * DAY_MS
      ? null
      : row.responseHours,
});

/** Empresas, sus miembros con rol y el registro de actividad (TRA-22, EMP-01, EMP-08). */
export class CompanyService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly profiles: ProfileService,
    /** Donde se apunta todo lo que se hace en nombre de una empresa. */
    readonly records: ActivityLog,
  ) {}

  async row(id: string): Promise<CompanyRow> {
    const [row] = await this.ctx.db.select().from(companies).where(eq(companies.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  async rows(ids: string[]): Promise<Map<string, CompanyRow>> {
    if (!ids.length) return new Map();
    const rows = await this.ctx.db.select().from(companies).where(inArray(companies.id, ids));
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Mis empresas; las que nadie de fuera ve ahora lo dicen. */
  async mine(accountId: string): Promise<MyCompany[]> {
    const own = await this.memberships(accountId, false);
    const managed = own.filter((company) => MANAGERS.includes(company.role));
    const [unseen, unpaid, applicants] = await Promise.all([
      this.unattended(own.map((company) => company.id)),
      this.unpaid(managed.map((company) => company.id)),
      this.unopened(managed.map((company) => company.id)),
    ]);
    return own.map(({ id, ...company }) => ({
      id,
      ...company,
      ...(unseen.has(id) ? { unseen: true as const } : {}),
      ...(unpaid.has(id) || applicants.has(id)
        ? { pending: { unpaid: unpaid.get(id) ?? 0, applicants: applicants.get(id) ?? 0 } }
        : {}),
    }));
  }

  /** Turnos ya pasados que cada empresa debe. */
  private async unpaid(companyIds: string[]): Promise<Map<string, number>> {
    if (!companyIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: contracts.companyId, total: count() })
      .from(contracts)
      .where(and(inArray(contracts.companyId, companyIds), overdue(workDay(this.ctx.clock.now()))))
      .groupBy(contracts.companyId);
    return new Map(rows.map((row) => [row.id, row.total]));
  }

  /** Candidaturas que nadie de cada empresa ha abierto aún. */
  private async unopened(companyIds: string[]): Promise<Map<string, number>> {
    if (!companyIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: jobs.companyId, total: count() })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(
        and(
          inArray(jobs.companyId, companyIds),
          eq(applications.status, 'enviada'),
          // En un turno pasado ya no hay nada que decidir.
          notPast(this.ctx.clock.now()),
        ),
      )
      .groupBy(jobs.companyId);
    return new Map(rows.map((row) => [row.id, row.total]));
  }

  /** Empresas que han invitado a la cuenta y esperan su respuesta (SEG-36). */
  async invitations(accountId: string): Promise<MyCompany[]> {
    const pending = await this.memberships(accountId, true);
    const blocked = await this.blockedWith(
      accountId,
      pending.map((company) => company.id),
    );
    return pending.filter((company) => !blocked.has(company.id));
  }

  /** De estas empresas, las que tienen de propietario a alguien con quien hay bloqueo (SEG-43). */
  async blockedWith(accountId: string, companyIds: string[]): Promise<Set<string>> {
    if (!companyIds.length) return new Set();
    const owners = await this.ctx.db
      .select({ id: members.companyId, accountId: members.accountId })
      .from(members)
      .where(and(inArray(members.companyId, companyIds), eq(members.role, 'propietario')));
    const blocked = await this.ctx.identity.blockedAmong(
      accountId,
      owners.map((owner) => owner.accountId),
    );
    return new Set(owners.filter((o) => blocked.has(o.accountId)).map((owner) => owner.id));
  }

  private async memberships(accountId: string, pending: boolean): Promise<MyCompany[]> {
    const rows = await this.ctx.db
      .select({ company: companies, role: members.role, offeredAt: members.offeredAt })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(and(eq(members.accountId, accountId), eq(members.pending, pending)))
      .orderBy(companies.id);
    return rows.map(({ company, role, offeredAt }) => ({
      ...companyCard(company, this.ctx.clock.now()),
      description: company.description,
      restaurantId: company.restaurantId,
      role,
      ...(offeredAt ? { offered: true as const } : {}),
    }));
  }

  /** Quien crea la empresa es su propietario. Hace falta el perfil profesional: da el nombre. */
  async create(accountId: string, input: CompanyCreate): Promise<MyCompany> {
    await this.assertFree(accountId);
    const owner = await this.profiles.get(accountId);
    if (!owner) throw new LumenError('PROFILE_REQUIRED');
    await this.assertPasskey(accountId);
    assertLegitimate(input.name, input.city, input.description);
    assertCompanyName(input.name);
    await this.assertNotVerified(input.name);
    const now = this.ctx.clock.now();
    const fresh: CompanyRow = {
      id: uuidv7(),
      ...input,
      verified: false,
      responseHours: null,
      answeredAt: null,
      restaurantId: null,
      createdAt: now,
      closedAt: null,
    };
    const row = await exclusively(this.ctx, `companies:${accountId}`, async (tx) => {
      // La misma empresa enviada otra vez es un reintento: la copia ocuparía una plaza para siempre.
      const recent = await tx
        .select({ company: companies })
        .from(companies)
        .innerJoin(members, eq(members.companyId, companies.id))
        .where(
          and(
            eq(members.accountId, accountId),
            eq(members.role, 'propietario'),
            gte(companies.createdAt, retriedSince(now)),
          ),
        );
      const twin = recent.find(({ company }) =>
        isDeepStrictEqual({ ...company, ...input }, company),
      );
      if (twin) return twin.company;
      // Solo cuentan las propias: que otra empresa te invite no te quita sitio para la tuya.
      if ((await this.owned(tx, accountId)) >= COMPANIES_PER_ACCOUNT) {
        throw new LumenError('LIMIT_REACHED');
      }
      await tx.insert(companies).values(fresh);
      await tx.insert(members).values({ companyId: fresh.id, accountId, role: 'propietario' });
      await this.records.add(fresh.id, accountId, 'empresa-creada', fresh.name, { db: tx });
      return fresh;
    });
    return {
      ...companyCard(row, now),
      description: row.description,
      restaurantId: null,
      role: 'propietario',
    };
  }

  /** Los datos públicos de la empresa los cambia su propietario. */
  async update(accountId: string, companyId: string, input: CompanyCreate): Promise<MyCompany> {
    await this.assertOwner(accountId, companyId);
    const row = await this.row(companyId);
    assertLegitimate(input.name, input.city, input.description);
    if (input.name !== row.name) {
      // LUMEN verificó ese nombre: con otro, la insignia mentiría.
      if (row.verified) throw new LumenError('CONTENT_REJECTED');
      assertCompanyName(input.name);
      await this.assertNotVerified(input.name);
    }
    const { name, sector, city, description } = row;
    if (!isDeepStrictEqual(input, { name, sector, city, description })) {
      const subject = input.name === name ? name : `${name} → ${input.name}`;
      await atomically(this.ctx, async (tx) => {
        await tx.update(companies).set(input).where(eq(companies.id, companyId));
        await this.records.add(companyId, accountId, 'empresa-editada', subject, { db: tx });
      });
    }
    return (await this.mine(accountId)).find((company) => company.id === companyId)!;
  }

  /**
   * Ofrece la empresa a otra persona del equipo que ya la gestiona. No pasa nada hasta que acepta:
   * nadie responde de una empresa sin quererlo. Solo hay un ofrecimiento a la vez, el último.
   */
  async offer(ownerId: string, companyId: string, accountId: string): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    if (ownerId === accountId) throw new LumenError('CONFLICT');
    await this.assertTransferable(ownerId, companyId, accountId);
    if ((await this.owned(this.ctx.db, accountId)) >= COMPANIES_PER_ACCOUNT)
      throw new LumenError('LIMIT_REACHED');
    await exclusively(this.ctx, teamKey(companyId), async (tx) => {
      await tx
        .update(members)
        .set({ offeredAt: null })
        .where(and(eq(members.companyId, companyId), ne(members.accountId, accountId)));
      await tx
        .update(members)
        .set({ offeredAt: this.ctx.clock.now() })
        // Repetirlo es un reintento: sigue siendo de cuando se ofreció.
        .where(and(...this.accepted(accountId, companyId), isNull(members.offeredAt)));
    });
  }

  /** Quien la ofreció se lo piensa mejor, o quien debía recibirla dice que no. */
  async dropOffer(actorId: string, companyId: string): Promise<void> {
    const owner = (await this.role(actorId, companyId)) === 'propietario';
    await this.ctx.db
      .update(members)
      .set({ offeredAt: null })
      .where(
        and(
          eq(members.companyId, companyId),
          owner ? undefined : eq(members.accountId, actorId),
          isNotNull(members.offeredAt),
        ),
      );
  }

  /**
   * Quien recibe la empresa acepta, y desde ahí responde de ella; quien la tenía se queda de gestor y
   * ya puede irse. El restaurante enlazado era suyo, no de la empresa.
   */
  async acceptOffer(accountId: string, companyId: string): Promise<void> {
    await this.assertRecruiter(accountId, companyId);
    if ((await this.role(accountId, companyId)) === 'propietario') return;
    const [owner] = await this.ctx.db
      .select({ id: members.accountId })
      .from(members)
      .where(and(eq(members.companyId, companyId), eq(members.role, 'propietario')));
    if (!owner) throw new LumenError('NOT_FOUND');
    await this.assertTransferable(owner.id, companyId, accountId);
    const name = (await this.profiles.get(accountId))?.name ?? '';
    await exclusively(this.ctx, `companies:${accountId}`, async (tx) => {
      if ((await this.owned(tx, accountId)) >= COMPANIES_PER_ACCOUNT) {
        throw new LumenError('LIMIT_REACHED');
      }
      const change = (id: string, from: CompanyRole, to: CompanyRole, extra?: SQL) =>
        tx
          .update(members)
          .set({ role: to, offeredAt: null })
          .where(and(...this.accepted(id, companyId), eq(members.role, from), extra))
          .returning({ role: members.role });
      // Las dos a la vez o ninguna: si alguien salió del equipo o se retiró la oferta, no se mueve nada.
      const taken = await change(accountId, 'gestor', 'propietario', isNotNull(members.offeredAt));
      if (!taken.length) throw new LumenError('NOT_FOUND');
      const left = await change(owner.id, 'propietario', 'gestor');
      if (!left.length) throw new LumenError('CONFLICT');
      await tx.update(companies).set({ restaurantId: null }).where(eq(companies.id, companyId));
      await this.records.add(companyId, owner.id, 'propiedad-traspasada', name, {
        db: tx,
        about: accountId,
      });
    });
  }

  /**
   * Con una medida, traspasarla sería la forma de que la empresa volviera a verse, y a una cuenta
   * congelada o con una medida no se le pasa nada, sin decir por qué. Los turnos que debe los paga
   * antes quien la tiene: nadie recibe una deuda que no ha contraído.
   */
  private async assertTransferable(ownerId: string, companyId: string, heirId: string) {
    await this.assertFree(ownerId);
    if (!MANAGERS.includes(await this.role(heirId, companyId))) throw new LumenError('CONFLICT');
    if (!(await this.ctx.identity.activeAmong([heirId])).has(heirId)) {
      throw new LumenError('CONFLICT');
    }
    if ((await splitByAccount(this.ctx, await owedBy(this.ctx, [companyId]))).payable.length)
      throw new LumenError('SHIFTS_UNPAID');
  }

  private async owned(db: TrabajoDb, accountId: string): Promise<number> {
    return db.$count(
      members,
      and(eq(members.accountId, accountId), eq(members.role, 'propietario')),
    );
  }

  /** Nadie crea una empresa con el nombre de otra que LUMEN ya ha verificado. */
  private async assertNotVerified(name: string): Promise<void> {
    const verified = await this.ctx.db
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.verified, true));
    const wanted = companyKey(name);
    if (verified.some((row) => companyKey(row.name) === wanted)) {
      throw new LumenError('CONTENT_REJECTED');
    }
  }

  /** Si la cuenta forma parte del equipo de la empresa, con cualquier rol. */
  async isMember(accountId: string, companyId: string): Promise<boolean> {
    const [member] = await this.ctx.db
      .select({ accountId: members.accountId })
      .from(members)
      .where(and(...this.accepted(accountId, companyId)));
    return Boolean(member);
  }

  /**
   * De estas empresas, las que nadie de fuera ve: ninguno de sus propietarios está activo. Si solo ha
   * congelado su cuenta y hay un gestor activo que atienda, la empresa sigue abierta; con una medida
   * de moderación, no. Con `viewerId`, las de su equipo no cuentan: él las sigue viendo.
   */
  async unattended(companyIds: string[], viewerId?: string): Promise<Set<string>> {
    if (!companyIds.length) return new Set();
    const [team, closed] = await Promise.all([
      this.ctx.db
        .select({ id: members.companyId, accountId: members.accountId, role: members.role })
        .from(members)
        .where(and(inArray(members.companyId, companyIds), eq(members.pending, false))),
      this.ctx.db
        .select({ id: companies.id })
        .from(companies)
        .where(and(inArray(companies.id, companyIds), isNotNull(companies.closedAt))),
    ]);
    const owners = team.filter((member) => member.role === 'propietario');
    const managers = team.filter((member) => member.role === 'gestor');
    const active = await this.ctx.identity.activeAmong([
      ...new Set([...owners, ...managers].map((member) => member.accountId)),
    ]);
    const away = owners.filter((owner) => !active.has(owner.accountId));
    const gone = closed.map((company) => company.id);
    if (!away.length && !gone.length) return new Set();
    const restricted = await this.ctx.identity.restrictedAmong(away.map((o) => o.accountId));
    const banned = new Set(away.filter((o) => restricted.has(o.accountId)).map((o) => o.id));
    const mine = new Set(team.filter((m) => m.accountId === viewerId).map((m) => m.id));
    const attended = new Set([
      ...owners.filter((owner) => active.has(owner.accountId)).map((owner) => owner.id),
      ...managers.filter((m) => active.has(m.accountId) && !banned.has(m.id)).map((m) => m.id),
    ]);
    const unseen = away.map((owner) => owner.id).filter((id) => !attended.has(id));
    // Cerrada lo está aunque quede alguien en el equipo.
    return new Set([...unseen, ...gone].filter((id) => !mine.has(id)));
  }

  /** Publicar o contratar en nombre de una empresa que nadie ve engaña a las dos partes. */
  async assertSeen(companyId: string): Promise<void> {
    if ((await this.unattended([companyId])).size) throw new LumenError('COMPANY_UNSEEN');
  }

  /**
   * Que la empresa no se cierre mientras se publica o se contrata en su nombre: quien borra la cuenta
   * a la vez espera, y si llegó antes, ya no se puede.
   */
  async assertOpen(tx: TrabajoDb, companyId: string): Promise<CompanyRow> {
    const [row] = await tx.select().from(companies).where(eq(companies.id, companyId)).for('share');
    if (!row || row.closedAt) throw new LumenError('COMPANY_UNSEEN');
    return row;
  }

  /** El rol de la cuenta en la empresa; para quien no es miembro, la empresa no existe. */
  async role(accountId: string, companyId: string): Promise<CompanyRole> {
    const [member] = await this.ctx.db
      .select()
      .from(members)
      .where(and(...this.accepted(accountId, companyId)));
    if (!member) throw new LumenError('NOT_FOUND');
    return member.role;
  }

  /** Una invitación sin aceptar no da ningún acceso: para todo lo demás no es del equipo. */
  private accepted = (accountId: string, companyId: string) => [
    eq(members.companyId, companyId),
    eq(members.accountId, accountId),
    eq(members.pending, false),
  ];

  /**
   * Enlaza la empresa con un restaurante de Comida (TRA-29). Solo su propietario, y solo después
   * de que el servidor haya comprobado en Comida que el restaurante es de esa misma cuenta.
   */
  async setRestaurant(
    accountId: string,
    companyId: string,
    restaurantId: string | null,
  ): Promise<void> {
    await this.assertOwner(accountId, companyId);
    const { name } = await this.row(companyId);
    const action = restaurantId ? 'restaurante-enlazado' : 'restaurante-desenlazado';
    await atomically(this.ctx, async (tx) => {
      await tx.update(companies).set({ restaurantId }).where(eq(companies.id, companyId));
      await this.records.add(companyId, accountId, action, name, { db: tx });
    });
  }

  /** Empresas enlazadas con un restaurante. */
  async idsOfRestaurant(restaurantId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.restaurantId, restaurantId));
    return rows.map((row) => row.id);
  }

  /** El equipo de la empresa, con el propietario primero. Lo ve quien la gestiona. */
  async team(accountId: string, companyId: string): Promise<CompanyMember[]> {
    await this.assertManager(accountId, companyId);
    const rows = await this.ctx.db.select().from(members).where(eq(members.companyId, companyId));
    const names = await this.profiles.byAccount(rows.map((row) => row.accountId));
    return rows
      .map((row) => ({
        accountId: row.accountId,
        name: row.pending ? `@${row.username ?? ''}` : (names.get(row.accountId)?.name ?? ''),
        role: row.role,
        ...(row.pending ? { pending: true as const } : {}),
        ...(row.offeredAt ? { offered: true as const } : {}),
      }))
      .sort((a, b) => COMPANY_ROLES.indexOf(a.role) - COMPANY_ROLES.indexOf(b.role));
  }

  /**
   * Invita a alguien al equipo (EMP-01). Solo el propietario. Para aceptar hace falta el perfil
   * profesional: de ahí sale el nombre que se enseña.
   * La persona no entra hasta que acepta: nadie figura en una empresa sin quererlo (SEG-36).
   */
  async addMember(ownerId: string, companyId: string, input: CompanyMemberAdd): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    const accountId = await this.ctx.identity.accountByUsername(input.username);
    // Con bloqueo entre las dos personas, para quien invita esa cuenta no existe (SEG-43).
    const reachable =
      accountId &&
      // Sin decir si tiene perfil en Trabajo: podría estar buscando empleo a escondidas de quien invita.
      (await this.ctx.identity.isVerified(accountId)) &&
      !(await this.ctx.identity.isBlockedBetween(ownerId, accountId));
    if (!reachable) throw new LumenError('NOT_FOUND');
    const { username, role } = input;
    await exclusively(this.ctx, teamKey(companyId), async (tx) => {
      const rows = await tx.select().from(members).where(eq(members.companyId, companyId));
      const known = rows.find((row) => row.accountId === accountId);
      // Ya estaba invitada con ese rol: es un reintento.
      if (known?.pending && known.role === role) return;
      if (known) throw new LumenError('CONFLICT');
      if (rows.length >= COMPANY_MEMBERS_MAX) throw new LumenError('LIMIT_REACHED');
      if (await this.records.insisted(tx, companyId, accountId)) throw new LumenError('CONFLICT');
      await tx.insert(members).values({
        companyId,
        accountId,
        role,
        pending: true,
        username,
      });
      await this.records.add(companyId, ownerId, 'miembro-invitado', `@${username}`, {
        db: tx,
        about: accountId,
      });
    });
  }

  /** La persona invitada acepta, y entra con el rol ofrecido, o rechaza, y la invitación se borra. */
  async answerInvitation(accountId: string, companyId: string, accept: boolean): Promise<void> {
    const invited = and(
      eq(members.companyId, companyId),
      eq(members.accountId, accountId),
      eq(members.pending, true),
    );
    // Con bloqueo de por medio la invitación ya no se enseña: tampoco se acepta.
    if (accept && (await this.blockedWith(accountId, [companyId])).size) {
      throw new LumenError('NOT_FOUND');
    }
    await exclusively(this.ctx, teamKey(companyId), async (tx) => {
      const [answered] = accept
        ? await tx
            .update(members)
            .set({ pending: false, username: null })
            .where(invited)
            .returning()
        : await tx.delete(members).where(invited).returning();
      if (!answered) {
        // Ya la había aceptado: es un reintento.
        const joined = and(...this.accepted(accountId, companyId));
        if (accept && (await tx.$count(members, joined))) return;
        throw new LumenError('NOT_FOUND');
      }
      if (!accept) {
        // Quien rechaza no deja su nombre en el registro de una empresa a la que ha dicho que no.
        await this.records.forgetInvites(tx, companyId, accountId);
        await this.records.add(companyId, null, 'invitacion-rechazada', '', {
          db: tx,
          about: accountId,
        });
        return;
      }
      const profile = await this.profiles.get(accountId, tx);
      if (!profile) throw new LumenError('PROFILE_REQUIRED');
      await this.records.add(companyId, accountId, 'miembro-anadido', profile.name, {
        db: tx,
        about: accountId,
      });
    });
  }

  /** Cambia lo que alguien del equipo puede hacer. Solo la propietaria, y nunca su propio rol. */
  async setRole(
    ownerId: string,
    companyId: string,
    accountId: string,
    { role }: CompanyMemberRole,
  ): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    await exclusively(this.ctx, teamKey(companyId), async (tx) => {
      const [member] = await tx
        .select()
        .from(members)
        .where(and(eq(members.companyId, companyId), eq(members.accountId, accountId)));
      if (!member || member.role === 'propietario') throw new LumenError('NOT_FOUND');
      if (member.role === role) return;
      await tx
        .update(members)
        .set({ role, offeredAt: null })
        .where(and(eq(members.companyId, companyId), eq(members.accountId, accountId)));
      const name = member.pending
        ? `@${member.username ?? ''}`
        : ((await this.profiles.get(accountId, tx))?.name ?? '');
      await this.records.add(companyId, ownerId, `rol-${role}`, name, { db: tx, about: accountId });
    });
  }

  /**
   * Quita a alguien del equipo, o se va uno mismo. Echar a otra persona es cosa del propietario, que
   * no puede irse: la empresa se quedaría sin dueño.
   */
  async removeMember(actorId: string, companyId: string, accountId: string): Promise<void> {
    if (actorId !== accountId) await this.assertOwner(actorId, companyId);
    else if ((await this.role(actorId, companyId)) === 'propietario') {
      throw new LumenError('CONFLICT');
    }
    await exclusively(this.ctx, teamKey(companyId), async (tx) => {
      const [removed] = await tx
        .delete(members)
        .where(
          and(
            eq(members.companyId, companyId),
            eq(members.accountId, accountId),
            // Si mientras tanto le han pasado la empresa, ya no puede salir.
            ne(members.role, 'propietario'),
          ),
        )
        .returning();
      if (!removed) throw new LumenError('NOT_FOUND');
      const about = { db: tx, about: accountId };
      if (removed.pending) {
        await this.records.forgetInvites(tx, companyId, accountId);
        await this.records.add(companyId, actorId, 'invitacion-cancelada', '', about);
        return;
      }
      const name = (await this.profiles.get(accountId, tx))?.name ?? '';
      await this.records.add(companyId, actorId, 'miembro-quitado', name, about);
    });
  }

  private async assertOwner(accountId: string, companyId: string): Promise<void> {
    if ((await this.role(accountId, companyId)) !== 'propietario')
      throw new LumenError('FORBIDDEN');
    await this.assertPasskey(accountId);
  }

  /** Si la cuenta puede actuar por la empresa, sin mirar cómo ha entrado. */
  async manages(accountId: string, companyId: string): Promise<boolean> {
    const [member] = await this.ctx.db
      .select({ role: members.role })
      .from(members)
      .where(and(...this.accepted(accountId, companyId)));
    return Boolean(member && MANAGERS.includes(member.role));
  }

  /** Empresas que la cuenta gestiona. */
  async managedIds(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: members.companyId })
      .from(members)
      .where(
        and(
          eq(members.accountId, accountId),
          eq(members.pending, false),
          inArray(members.role, MANAGERS),
        ),
      );
    return rows.map((row) => row.id);
  }

  /** Gestionar exige ser propietario o gestor y, además, entrar con passkey (EMP-09). */
  async assertManager(accountId: string, companyId: string): Promise<void> {
    if (!MANAGERS.includes(await this.role(accountId, companyId))) {
      throw new LumenError('FORBIDDEN');
    }
    await this.assertPasskey(accountId);
  }

  /**
   * Quien tiene una medida de moderación no empieza nada nuevo en Trabajo, tampoco desde la empresa
   * de otra persona (D-188). Lo que ya debe, sí: pagar, dejar sin efecto o irse.
   */
  async assertFree(accountId: string): Promise<void> {
    if ((await this.ctx.identity.restrictedAmong([accountId])).size) {
      throw new LumenError('FORBIDDEN');
    }
  }

  /**
   * Quien paga un turno o deja un contrato sin efecto. Con una medida, solo quien responde de la
   * empresa, que es quien lo debe: en la de otra persona se siguen firmando contratos, y serían una
   * salida para su dinero.
   */
  async assertDebtor(accountId: string, companyId: string): Promise<void> {
    await this.assertManager(accountId, companyId);
    if ((await this.role(accountId, companyId)) !== 'propietario') await this.assertFree(accountId);
  }

  /** Publicar, mirar candidaturas y contratar en nombre de la empresa. */
  async assertRecruiter(accountId: string, companyId: string): Promise<void> {
    await this.assertManager(accountId, companyId);
    await this.assertFree(accountId);
  }

  /**
   * Acceso seguro de empresa (EMP-09): una cuenta que solo entra con código no crea ni gestiona
   * empresas, porque quien la robe podría publicar ofertas falsas y ver candidaturas.
   */
  private async assertPasskey(accountId: string): Promise<void> {
    if (!(await this.ctx.identity.hasPasskey(accountId))) throw new LumenError('PASSKEY_REQUIRED');
  }

  /** Lo que se ha hecho en la empresa, para quien la gestiona. */
  async activity(
    accountId: string,
    companyId: string,
    after?: string,
  ): Promise<CompanyActivityList> {
    await this.assertManager(accountId, companyId);
    return this.records.list(companyId, after);
  }

  /**
   * Lo que suele tardar la empresa en decidir sobre una candidatura (TRA-20): la mediana de los
   * últimos meses. Abrir la lista no cuenta: quien espera no ha recibido ninguna respuesta. Las que
   * llevan más de una semana sin contestar cuentan por lo que llevan esperando, y con pocas no se
   * dice nada: contestar una al momento y callar las demás no es ser rápida.
   */
  async refreshResponseTime(companyId: string, answered = false): Promise<void> {
    const now = this.ctx.clock.now();
    const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const until = sql`coalesce(${applications.respondedAt}, ${now.toISOString()}::timestamptz)`;
    const hours = sql`extract(epoch from (${until} - ${applications.createdAt})) / 3600`;
    const [row] = await this.ctx.db
      .select({
        total: count(),
        median: sql<string | null>`percentile_cont(0.5) within group (order by ${hours})`,
      })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(
        and(
          eq(jobs.companyId, companyId),
          or(
            gte(applications.respondedAt, ago(RESPONSES_DAYS)),
            and(
              isNull(applications.respondedAt),
              isNull(applications.withdrawnAt),
              gte(applications.createdAt, ago(RESPONSES_DAYS)),
              lt(applications.createdAt, ago(UNANSWERED_DAYS)),
            ),
          ),
        ),
      );
    const responseHours =
      row?.median && row.total >= RESPONSES_MIN
        ? Math.max(1, Math.round(Number(row.median)))
        : null;
    await this.ctx.db
      .update(companies)
      .set({ responseHours, ...(answered ? { answeredAt: now } : {}) })
      .where(eq(companies.id, companyId));
  }

  /** Empresas de las que responde la cuenta. */
  async ownedIds(accountId: string): Promise<string[]> {
    const owned = await this.ctx.db
      .select({ companyId: members.companyId })
      .from(members)
      .where(and(eq(members.accountId, accountId), eq(members.role, 'propietario')));
    return owned.map((row) => row.companyId);
  }
}
