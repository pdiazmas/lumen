import { isDeepStrictEqual } from 'node:util';
import {
  COMPANY_MEMBERS_MAX,
  COMPANY_ROLES,
  LumenError,
  type CompanyActivity,
  type CompanyActivityList,
  type CompanyCard,
  type CompanyCreate,
  type CompanyMember,
  type CompanyMemberAdd,
  type CompanyRole,
  type JobChange,
  type MyCompany,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { exclusively, type TrabajoContext, type TrabajoDb } from './context';
import { hasUnpaid } from './debts';
import { assertCompanyName, assertLegitimate, companyKey } from './fraud';
import { workDay } from './localtime';
import type { ProfileService } from './profiles';
import { activity, applications, companies, contracts, jobs, members } from './schema';

export type CompanyRow = typeof companies.$inferSelect;
type Action = CompanyActivity['action'];

/** Empresas por cuenta: basta para probar sin dejar que alguien llene el directorio. */
const COMPANIES_PER_ACCOUNT = 3;
const ACTIVITY_SHOWN = 100;
/** Quien rechaza una invitación no recibe otra de la misma empresa en este tiempo. */
const REINVITE_DAYS = 30;
/** Invitaciones a la misma persona en un día: cancelar y repetir también es insistir. */
const INVITES_PER_DAY = 3;
const DAY_MS = 24 * 3_600_000;
/** Respuestas que cuentan para el tiempo de respuesta: las de los últimos meses. */
const RESPONSES_DAYS = 90;
/** Roles que publican ofertas y mueven candidaturas; «empleado» solo consulta (EMP-01). */
export const MANAGERS: CompanyRole[] = ['propietario', 'gestor'];

/** Un contrato que aún se puede rechazar o anular. */
export const unsigned = and(isNull(contracts.workerSignedAt), isNull(contracts.cancelledAt));

/**
 * Un contrato firmado del que aún no se ha trabajado nada. Incluye los de hoy: quien se va paga antes
 * los turnos de hoy, así que solo queda alguno si se firmó mientras se borraba la cuenta.
 */
export const notWorked = (today: string) =>
  and(
    isNotNull(contracts.workerSignedAt),
    isNull(contracts.cancelledAt),
    isNull(contracts.paidAt),
    gte(contracts.startsOn, today),
  );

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
    const unseen = await this.unattended(own.map((company) => company.id));
    return own.map((company) => ({
      ...company,
      ...(unseen.has(company.id) ? { unseen: true as const } : {}),
    }));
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
      .select({ company: companies, role: members.role })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(and(eq(members.accountId, accountId), eq(members.pending, pending)))
      .orderBy(companies.id);
    return rows.map(({ company, role }) => ({
      ...companyCard(company, this.ctx.clock.now()),
      description: company.description,
      restaurantId: company.restaurantId,
      role,
    }));
  }

  /** Quien crea la empresa es su propietario. Hace falta el perfil profesional: da el nombre. */
  async create(accountId: string, input: CompanyCreate): Promise<MyCompany> {
    const owner = await this.profiles.get(accountId);
    if (!owner) throw new LumenError('PROFILE_REQUIRED');
    await this.assertPasskey(accountId);
    assertLegitimate(input.name, input.city, input.description);
    assertCompanyName(input.name);
    await this.assertNotVerified(input.name);
    const row: CompanyRow = {
      id: uuidv7(),
      ...input,
      verified: false,
      responseHours: null,
      answeredAt: null,
      restaurantId: null,
      createdAt: this.ctx.clock.now(),
      closedAt: null,
    };
    await exclusively(this.ctx, `companies:${accountId}`, async (tx) => {
      // Solo cuentan las propias: que otra empresa te invite no te quita sitio para la tuya.
      if ((await this.owned(tx, accountId)) >= COMPANIES_PER_ACCOUNT) {
        throw new LumenError('LIMIT_REACHED');
      }
      await tx.insert(companies).values(row);
      await tx.insert(members).values({ companyId: row.id, accountId, role: 'propietario' });
      await this.log(row.id, accountId, 'empresa-creada', row.name, { db: tx });
    });
    return {
      ...companyCard(row, this.ctx.clock.now()),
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
      await this.ctx.db.update(companies).set(input).where(eq(companies.id, companyId));
      const subject = input.name === name ? name : `${name} → ${input.name}`;
      await this.log(companyId, accountId, 'empresa-editada', subject);
    }
    return (await this.mine(accountId)).find((company) => company.id === companyId)!;
  }

  /**
   * La empresa pasa a otra persona del equipo que ya la gestiona; quien la tenía se queda de gestor y
   * ya puede irse. El restaurante enlazado era suyo, no de la empresa. Los turnos que debe los paga
   * antes: nadie recibe una deuda que no ha contraído.
   */
  async transfer(ownerId: string, companyId: string, accountId: string): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    if (ownerId === accountId) throw new LumenError('CONFLICT');
    if (!MANAGERS.includes(await this.role(accountId, companyId))) throw new LumenError('CONFLICT');
    // Sin decir por qué: a una cuenta congelada o con una medida no se le puede pasar nada.
    if (!(await this.ctx.identity.activeAmong([accountId])).has(accountId)) {
      throw new LumenError('CONFLICT');
    }
    if (await hasUnpaid(this.ctx, [companyId])) throw new LumenError('SHIFTS_UNPAID');
    const name = (await this.profiles.get(accountId))?.name ?? '';
    await exclusively(this.ctx, `companies:${accountId}`, async (tx) => {
      if ((await this.owned(tx, accountId)) >= COMPANIES_PER_ACCOUNT) {
        throw new LumenError('LIMIT_REACHED');
      }
      const change = (id: string, from: CompanyRole, to: CompanyRole) =>
        tx
          .update(members)
          .set({ role: to })
          .where(
            and(
              eq(members.companyId, companyId),
              eq(members.accountId, id),
              eq(members.role, from),
              eq(members.pending, false),
            ),
          )
          .returning({ role: members.role });
      // Las dos a la vez o ninguna: si alguien salió del equipo mientras tanto, no se mueve nada.
      const left = await change(ownerId, 'propietario', 'gestor');
      const taken = await change(accountId, 'gestor', 'propietario');
      if (!left.length || !taken.length) throw new LumenError('CONFLICT');
      await tx.update(companies).set({ restaurantId: null }).where(eq(companies.id, companyId));
      await this.log(companyId, ownerId, 'propiedad-traspasada', name, {
        db: tx,
        about: accountId,
      });
    });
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
    const seen = new Set([
      ...owners.filter((owner) => active.has(owner.accountId)).map((owner) => owner.id),
      ...managers.filter((m) => active.has(m.accountId) && !banned.has(m.id)).map((m) => m.id),
      ...team.filter((member) => member.accountId === viewerId).map((member) => member.id),
    ]);
    return new Set([...away.map((owner) => owner.id), ...gone].filter((id) => !seen.has(id)));
  }

  /** Publicar o contratar en nombre de una empresa que nadie ve engaña a las dos partes. */
  async assertSeen(companyId: string): Promise<void> {
    if ((await this.unattended([companyId])).size) throw new LumenError('COMPANY_UNSEEN');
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
    await this.ctx.db.update(companies).set({ restaurantId }).where(eq(companies.id, companyId));
    const action = restaurantId ? 'restaurante-enlazado' : 'restaurante-desenlazado';
    await this.log(companyId, accountId, action, name);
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
      }))
      .sort((a, b) => COMPANY_ROLES.indexOf(a.role) - COMPANY_ROLES.indexOf(b.role));
  }

  /**
   * Invita a alguien al equipo (EMP-01). Solo el propietario, y solo a quien ya tiene perfil
   * profesional: es su identidad verificada en Trabajo y de donde sale el nombre que se enseña.
   * La persona no entra hasta que acepta: nadie figura en una empresa sin quererlo (SEG-36).
   */
  async addMember(ownerId: string, companyId: string, input: CompanyMemberAdd): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    const accountId = await this.ctx.identity.accountByUsername(input.username);
    // Con bloqueo entre las dos personas, para quien invita esa cuenta no existe (SEG-43).
    const reachable =
      accountId &&
      (await this.profiles.get(accountId)) &&
      !(await this.ctx.identity.isBlockedBetween(ownerId, accountId));
    if (!reachable) throw new LumenError('NOT_FOUND');
    const { username, role } = input;
    await exclusively(this.ctx, `members:${companyId}`, async (tx) => {
      const rows = await tx.select().from(members).where(eq(members.companyId, companyId));
      if (rows.some((row) => row.accountId === accountId)) throw new LumenError('CONFLICT');
      if (rows.length >= COMPANY_MEMBERS_MAX) throw new LumenError('LIMIT_REACHED');
      if (await this.insisted(tx, companyId, accountId)) throw new LumenError('CONFLICT');
      await tx.insert(members).values({
        companyId,
        accountId,
        role,
        pending: true,
        username,
      });
      await this.log(companyId, ownerId, 'miembro-invitado', `@${username}`, {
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
    const rows = accept
      ? await this.ctx.db
          .update(members)
          .set({ pending: false, username: null })
          .where(invited)
          .returning()
      : await this.ctx.db.delete(members).where(invited).returning({ username: members.username });
    const [row] = rows;
    if (!row) throw new LumenError('NOT_FOUND');
    if (!accept) {
      // Quien rechaza no deja su nombre en el registro de una empresa a la que ha dicho que no.
      await this.forgetInvites(companyId, accountId);
      await this.log(companyId, null, 'invitacion-rechazada', '', { about: accountId });
      return;
    }
    const name = (await this.profiles.get(accountId))?.name ?? '';
    await this.log(companyId, accountId, 'miembro-anadido', name, { about: accountId });
  }

  /** El usuario de quien no llegó a entrar sale de las invitaciones apuntadas. */
  private async forgetInvites(companyId: string, accountId: string): Promise<void> {
    await this.ctx.db
      .update(activity)
      .set({ subject: '' })
      .where(
        and(
          eq(activity.companyId, companyId),
          eq(activity.subjectId, accountId),
          eq(activity.action, 'miembro-invitado'),
        ),
      );
  }

  /** Si dijo que no hace poco o ya se le ha invitado varias veces hoy: insistir es molestar. */
  private async insisted(db: TrabajoDb, companyId: string, accountId: string): Promise<boolean> {
    const lately = (action: Action, days: number) =>
      db.$count(
        activity,
        and(
          eq(activity.companyId, companyId),
          eq(activity.subjectId, accountId),
          eq(activity.action, action),
          gte(activity.at, new Date(this.ctx.clock.now().getTime() - days * DAY_MS)),
        ),
      );
    if (await lately('invitacion-rechazada', REINVITE_DAYS)) return true;
    return (await lately('miembro-invitado', 1)) >= INVITES_PER_DAY;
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
    const [removed] = await this.ctx.db
      .delete(members)
      .where(and(eq(members.companyId, companyId), eq(members.accountId, accountId)))
      .returning();
    if (!removed) throw new LumenError('NOT_FOUND');
    if (removed.pending) {
      await this.forgetInvites(companyId, accountId);
      await this.log(companyId, actorId, 'invitacion-cancelada', '', { about: accountId });
      return;
    }
    const name = (await this.profiles.get(accountId))?.name ?? '';
    await this.log(companyId, actorId, 'miembro-quitado', name, { about: accountId });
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
   * Acceso seguro de empresa (EMP-09): una cuenta que solo entra con código no crea ni gestiona
   * empresas, porque quien la robe podría publicar ofertas falsas y ver candidaturas.
   */
  private async assertPasskey(accountId: string): Promise<void> {
    if (!(await this.ctx.identity.hasPasskey(accountId))) throw new LumenError('PASSKEY_REQUIRED');
  }

  /**
   * Apunta quién hizo qué. Sin `actorId`, lo hizo alguien que no es del equipo o el propio LUMEN.
   * `about` es la persona de la que habla el apunte: al darse de baja, su nombre se borra de él.
   */
  async log(
    companyId: string,
    actorId: string | null,
    action: Action,
    subject: string,
    {
      db = this.ctx.db,
      about,
      changed,
    }: { db?: TrabajoDb; about?: string; changed?: JobChange[] } = {},
  ): Promise<void> {
    const actorName = (actorId && (await this.profiles.get(actorId, db))?.name) || '';
    await db.insert(activity).values({
      id: uuidv7(),
      companyId,
      actorId,
      actorName,
      action,
      subject,
      subjectId: about,
      changed,
      at: this.ctx.clock.now(),
    });
  }

  /** El registro, de lo último a lo primero; `after` es el último apunte de la página anterior. */
  async activity(
    accountId: string,
    companyId: string,
    after?: string,
  ): Promise<CompanyActivityList> {
    await this.assertManager(accountId, companyId);
    const rows = await this.ctx.db
      .select()
      .from(activity)
      .where(and(eq(activity.companyId, companyId), after ? lt(activity.id, after) : undefined))
      .orderBy(desc(activity.id))
      .limit(ACTIVITY_SHOWN + 1);
    const page = rows.slice(0, ACTIVITY_SHOWN);
    return {
      activity: page.map((row) => ({
        id: row.id,
        action: row.action as Action,
        actorName: row.actorName,
        subject: row.subject,
        ...(row.changed ? { changed: row.changed } : {}),
        at: row.at.toISOString(),
      })),
      ...(rows.length > page.length ? { next: page.at(-1)!.id } : {}),
    };
  }

  /**
   * Lo que suele tardar la empresa en decidir sobre una candidatura (TRA-20): la mediana de los
   * últimos meses. Abrir la lista no cuenta: quien espera no ha recibido ninguna respuesta.
   */
  async refreshResponseTime(companyId: string): Promise<void> {
    const since = new Date(this.ctx.clock.now().getTime() - RESPONSES_DAYS * DAY_MS);
    const hours = sql`extract(epoch from (${applications.respondedAt} - ${applications.createdAt})) / 3600`;
    const [row] = await this.ctx.db
      .select({
        median: sql<string | null>`percentile_cont(0.5) within group (order by ${hours})`,
      })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(and(eq(jobs.companyId, companyId), gte(applications.respondedAt, since)));
    const responseHours = row?.median ? Math.max(1, Math.round(Number(row.median))) : null;
    await this.ctx.db
      .update(companies)
      .set({ responseHours, answeredAt: this.ctx.clock.now() })
      .where(eq(companies.id, companyId));
  }

  /** Quien heredaría cada empresa: un gestor con la cuenta activa, o no la atendería nadie. */
  private async heirs(db: TrabajoDb, companyIds: string[]): Promise<Map<string, string>> {
    const managers = await db
      .select({ companyId: members.companyId, accountId: members.accountId })
      .from(members)
      .where(
        and(
          inArray(members.companyId, companyIds),
          eq(members.pending, false),
          eq(members.role, 'gestor'),
        ),
      )
      .orderBy(desc(members.accountId));
    const active = await this.ctx.identity.activeAmong(managers.map((m) => m.accountId));
    return new Map(
      managers.filter((m) => active.has(m.accountId)).map((m) => [m.companyId, m.accountId]),
    );
  }

  /**
   * Una empresa no se queda sin dueño: la hereda quien ya la gestionaba. Un empleado no: pasaría a
   * ver candidaturas que nadie le confió. Sin heredero, la empresa se cierra: ni ofertas abiertas,
   * ni invitaciones, ni contratos por firmar o por empezar a los que nadie va a atender. Lo que
   * escribió quien se va deja de verse, y las candidaturas acaban sin lo que cada persona mandó.
   */
  private async inherit(tx: TrabajoDb, companyId: string): Promise<void> {
    // El restaurante enlazado era de quien se va, no de la empresa.
    await tx.update(companies).set({ restaurantId: null }).where(eq(companies.id, companyId));
    const heir = (await this.heirs(tx, [companyId])).get(companyId);
    if (heir) {
      await tx
        .update(members)
        .set({ role: 'propietario' })
        .where(and(eq(members.companyId, companyId), eq(members.accountId, heir)));
      const name = (await this.profiles.get(heir, tx))?.name ?? '';
      await this.log(companyId, null, 'propiedad-heredada', name, {
        db: tx,
        about: heir,
      });
      return;
    }
    const now = this.ctx.clock.now();
    await tx
      .update(companies)
      .set({ closedAt: now, description: '', city: '' })
      .where(eq(companies.id, companyId));
    await tx
      .update(jobs)
      .set({ closedAt: now })
      .where(and(eq(jobs.companyId, companyId), isNull(jobs.closedAt)));
    await tx
      .update(contracts)
      .set({ cancelledAt: now, cancelledBy: 'empresa' })
      .where(and(eq(contracts.companyId, companyId), or(unsigned, notWorked(workDay(now)))));
    const theirs = inArray(
      applications.jobId,
      tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.companyId, companyId)),
    );
    await tx.update(applications).set({ coverLetter: '', answers: [] }).where(theirs);
    await tx
      .update(applications)
      .set({ status: 'descartada', updatedAt: now })
      .where(
        and(
          theirs,
          ne(applications.status, 'descartada'),
          // Quien llegó a firmar no fue descartado: de su contrato ya se le avisa.
          notExists(
            tx
              .select({ id: contracts.id })
              .from(contracts)
              .where(
                and(
                  eq(contracts.applicationId, applications.id),
                  isNotNull(contracts.workerSignedAt),
                ),
              ),
          ),
        ),
      );
    await tx
      .delete(members)
      .where(and(eq(members.companyId, companyId), eq(members.pending, true)));
  }

  /** Empresas de las que responde la cuenta. */
  async ownedIds(accountId: string): Promise<string[]> {
    const owned = await this.ctx.db
      .select({ companyId: members.companyId })
      .from(members)
      .where(and(eq(members.accountId, accountId), eq(members.role, 'propietario')));
    return owned.map((row) => row.companyId);
  }

  /**
   * Baja de la cuenta: deja de ser miembro, su nombre sale del registro de actividad y las
   * empresas que eran suyas pasan a quien las gestionaba. Todo o nada.
   */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const gone = await tx
        .delete(members)
        .where(eq(members.accountId, accountId))
        .returning({ companyId: members.companyId, role: members.role });
      for (const { companyId, role } of gone) {
        if (role === 'propietario') await this.inherit(tx, companyId);
      }
      await tx
        .update(activity)
        .set({ actorId: null, actorName: '' })
        .where(eq(activity.actorId, accountId));
      await tx
        .update(activity)
        .set({ subject: '', subjectId: null })
        .where(eq(activity.subjectId, accountId));
    });
  }
}
