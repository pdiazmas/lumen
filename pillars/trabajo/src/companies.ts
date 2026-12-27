import {
  COMPANY_MEMBERS_MAX,
  COMPANY_ROLES,
  LumenError,
  type CompanyActivity,
  type CompanyCard,
  type CompanyCreate,
  type CompanyMember,
  type CompanyMemberAdd,
  type CompanyRole,
  type MyCompany,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { exclusively, type TrabajoContext, type TrabajoDb } from './context';
import { assertCompanyName, assertLegitimate, plain } from './fraud';
import type { ProfileService } from './profiles';
import { activity, applications, companies, contracts, jobs, members } from './schema';

export type CompanyRow = typeof companies.$inferSelect;
type Action = CompanyActivity['action'];

/** Empresas por cuenta: basta para probar sin dejar que alguien llene el directorio. */
const COMPANIES_PER_ACCOUNT = 3;
const ACTIVITY_SHOWN = 100;
/** Respuestas que cuentan para el tiempo de respuesta: las de los últimos meses. */
const RESPONSES_DAYS = 90;
/** Roles que publican ofertas y mueven candidaturas; «empleado» solo consulta (EMP-01). */
export const MANAGERS: CompanyRole[] = ['propietario', 'gestor'];

/** Un contrato que aún se puede rechazar o anular. */
export const unsigned = and(isNull(contracts.workerSignedAt), isNull(contracts.cancelledAt));

export const companyCard = (row: CompanyRow): CompanyCard => ({
  id: row.id,
  name: row.name,
  sector: row.sector,
  city: row.city,
  verified: row.verified,
  responseHours: row.responseHours,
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

  mine = (accountId: string): Promise<MyCompany[]> => this.memberships(accountId, false);

  /** Empresas que han invitado a la cuenta y esperan su respuesta (SEG-36). */
  invitations = (accountId: string): Promise<MyCompany[]> => this.memberships(accountId, true);

  private async memberships(accountId: string, pending: boolean): Promise<MyCompany[]> {
    const rows = await this.ctx.db
      .select({ company: companies, role: members.role })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(and(eq(members.accountId, accountId), eq(members.pending, pending)))
      .orderBy(companies.id);
    return rows.map(({ company, role }) => ({
      ...companyCard(company),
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
      restaurantId: null,
      createdAt: this.ctx.clock.now(),
    };
    await exclusively(this.ctx, `companies:${accountId}`, async (tx) => {
      // Solo cuentan las propias: que otra empresa te invite no te quita sitio para la tuya.
      const [owned] = await tx
        .select({ total: count() })
        .from(members)
        .where(and(eq(members.accountId, accountId), eq(members.role, 'propietario')));
      if (owned!.total >= COMPANIES_PER_ACCOUNT) throw new LumenError('LIMIT_REACHED');
      await tx.insert(companies).values(row);
      await tx.insert(members).values({ companyId: row.id, accountId, role: 'propietario' });
      await this.log(row.id, accountId, 'empresa-creada', row.name, { db: tx });
    });
    return {
      ...companyCard(row),
      description: row.description,
      restaurantId: null,
      role: 'propietario',
    };
  }

  /** Nadie crea una empresa con el nombre de otra que LUMEN ya ha verificado. */
  private async assertNotVerified(name: string): Promise<void> {
    const verified = await this.ctx.db
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.verified, true));
    const wanted = plain(name);
    if (verified.some((row) => plain(row.name) === wanted)) {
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
   * De estas empresas, las que no puede atender nadie: todos sus propietarios tienen la cuenta
   * congelada o con una medida de moderación. Su equipo las sigue viendo.
   */
  async unattended(viewerId: string, companyIds: string[]): Promise<Set<string>> {
    if (!companyIds.length) return new Set();
    const team = await this.ctx.db
      .select({ id: members.companyId, accountId: members.accountId, role: members.role })
      .from(members)
      .where(and(inArray(members.companyId, companyIds), eq(members.pending, false)));
    const owners = team.filter((member) => member.role === 'propietario');
    const active = await this.ctx.identity.activeAmong([
      ...new Set(owners.map((o) => o.accountId)),
    ]);
    const seen = new Set([
      ...owners.filter((owner) => active.has(owner.accountId)).map((owner) => owner.id),
      ...team.filter((member) => member.accountId === viewerId).map((member) => member.id),
    ]);
    return new Set(owners.map((owner) => owner.id).filter((id) => !seen.has(id)));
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
      await this.log(companyId, null, 'invitacion-rechazada', `@${row.username ?? ''}`, {
        about: accountId,
      });
      return;
    }
    const name = (await this.profiles.get(accountId))?.name ?? '';
    await this.log(companyId, accountId, 'miembro-anadido', name, { about: accountId });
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
    const name = removed.pending
      ? `@${removed.username ?? ''}`
      : ((await this.profiles.get(accountId))?.name ?? '');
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
    { db = this.ctx.db, about }: { db?: TrabajoDb; about?: string } = {},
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
      at: this.ctx.clock.now(),
    });
  }

  async activity(accountId: string, companyId: string): Promise<CompanyActivity[]> {
    await this.assertManager(accountId, companyId);
    const rows = await this.ctx.db
      .select()
      .from(activity)
      .where(eq(activity.companyId, companyId))
      .orderBy(desc(activity.id))
      .limit(ACTIVITY_SHOWN);
    return rows.map((row) => ({
      id: row.id,
      action: row.action as Action,
      actorName: row.actorName,
      subject: row.subject,
      at: row.at.toISOString(),
    }));
  }

  /**
   * Lo que suele tardar la empresa en decidir sobre una candidatura (TRA-20): la mediana de los
   * últimos meses. Abrir la lista no cuenta: quien espera no ha recibido ninguna respuesta.
   */
  async refreshResponseTime(companyId: string): Promise<void> {
    const since = new Date(this.ctx.clock.now().getTime() - RESPONSES_DAYS * 24 * 3_600_000);
    const hours = sql`extract(epoch from (${applications.respondedAt} - ${applications.createdAt})) / 3600`;
    const [row] = await this.ctx.db
      .select({
        median: sql<string | null>`percentile_cont(0.5) within group (order by ${hours})`,
      })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(and(eq(jobs.companyId, companyId), gte(applications.respondedAt, since)));
    const responseHours = row?.median ? Math.max(1, Math.round(Number(row.median))) : null;
    await this.ctx.db.update(companies).set({ responseHours }).where(eq(companies.id, companyId));
  }

  /**
   * Una empresa no se queda sin dueño: la hereda quien ya la gestionaba. Un empleado no: pasaría a
   * ver candidaturas que nadie le confió. Sin heredero, la empresa se cierra: ni ofertas abiertas,
   * ni invitaciones, ni contratos por firmar a los que nadie va a contestar.
   */
  private async inherit(tx: TrabajoDb, companyId: string): Promise<void> {
    // El restaurante enlazado era de quien se va, no de la empresa.
    await tx.update(companies).set({ restaurantId: null }).where(eq(companies.id, companyId));
    const [heir] = await tx
      .select({ accountId: members.accountId })
      .from(members)
      .where(
        and(
          eq(members.companyId, companyId),
          eq(members.pending, false),
          eq(members.role, 'gestor'),
        ),
      )
      .orderBy(asc(members.accountId))
      .limit(1);
    if (heir) {
      await tx
        .update(members)
        .set({ role: 'propietario' })
        .where(and(eq(members.companyId, companyId), eq(members.accountId, heir.accountId)));
      const name = (await this.profiles.get(heir.accountId, tx))?.name ?? '';
      await this.log(companyId, null, 'propiedad-heredada', name, {
        db: tx,
        about: heir.accountId,
      });
      return;
    }
    const now = this.ctx.clock.now();
    await tx
      .update(jobs)
      .set({ closedAt: now })
      .where(and(eq(jobs.companyId, companyId), isNull(jobs.closedAt)));
    await tx
      .update(contracts)
      .set({ cancelledAt: now, cancelledBy: 'empresa' })
      .where(and(eq(contracts.companyId, companyId), unsigned));
    await tx
      .delete(members)
      .where(and(eq(members.companyId, companyId), eq(members.pending, true)));
  }

  /** Empresas de la cuenta que se quedarían sin nadie que las gestione si se fuera. */
  async soleOwned(accountId: string): Promise<string[]> {
    const owned = await this.ctx.db
      .select({ companyId: members.companyId })
      .from(members)
      .where(and(eq(members.accountId, accountId), eq(members.role, 'propietario')));
    if (!owned.length) return [];
    const ids = owned.map((row) => row.companyId);
    const heirs = await this.ctx.db
      .select({ companyId: members.companyId })
      .from(members)
      .where(
        and(
          inArray(members.companyId, ids),
          eq(members.role, 'gestor'),
          eq(members.pending, false),
        ),
      );
    const inherited = new Set(heirs.map((row) => row.companyId));
    return ids.filter((id) => !inherited.has(id));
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
