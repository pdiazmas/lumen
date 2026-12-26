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
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { TrabajoContext } from './context';
import type { ProfileService } from './profiles';
import { activity, companies, jobs, members } from './schema';

export type CompanyRow = typeof companies.$inferSelect;
type Action = CompanyActivity['action'];

/** Empresas por cuenta: basta para probar sin dejar que alguien llene el directorio. */
const COMPANIES_PER_ACCOUNT = 3;
const ACTIVITY_SHOWN = 100;
/** Roles que publican ofertas y mueven candidaturas; «empleado» solo consulta (EMP-01). */
export const MANAGERS: CompanyRole[] = ['propietario', 'gestor'];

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
    if (!(await this.profiles.get(accountId))) throw new LumenError('CONFLICT');
    await this.assertPasskey(accountId);
    if ((await this.mine(accountId)).length >= COMPANIES_PER_ACCOUNT) {
      throw new LumenError('CONFLICT');
    }
    const row: CompanyRow = {
      id: uuidv7(),
      ...input,
      verified: false,
      responseHours: null,
      restaurantId: null,
      createdAt: this.ctx.clock.now(),
    };
    await this.ctx.db.insert(companies).values(row);
    await this.ctx.db.insert(members).values({ companyId: row.id, accountId, role: 'propietario' });
    await this.log(row.id, accountId, 'empresa-creada', row.name);
    return {
      ...companyCard(row),
      description: row.description,
      restaurantId: null,
      role: 'propietario',
    };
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
    if ((await this.role(accountId, companyId)) !== 'propietario')
      throw new LumenError('FORBIDDEN');
    await this.ctx.db.update(companies).set({ restaurantId }).where(eq(companies.id, companyId));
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
        name: names.get(row.accountId)?.name ?? '',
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
    const profile = accountId ? await this.profiles.get(accountId) : null;
    if (!accountId || !profile) throw new LumenError('NOT_FOUND');
    const rows = await this.ctx.db.select().from(members).where(eq(members.companyId, companyId));
    if (rows.some((row) => row.accountId === accountId)) throw new LumenError('CONFLICT');
    if (rows.length >= COMPANY_MEMBERS_MAX) throw new LumenError('CONFLICT');
    await this.ctx.db
      .insert(members)
      .values({ companyId, accountId, role: input.role, pending: true });
    await this.log(companyId, ownerId, 'miembro-invitado', profile.name, accountId);
  }

  /** La persona invitada acepta, y entra con el rol ofrecido, o rechaza, y la invitación se borra. */
  async answerInvitation(accountId: string, companyId: string, accept: boolean): Promise<void> {
    const invited = and(
      eq(members.companyId, companyId),
      eq(members.accountId, accountId),
      eq(members.pending, true),
    );
    const rows = accept
      ? await this.ctx.db.update(members).set({ pending: false }).where(invited).returning()
      : await this.ctx.db.delete(members).where(invited).returning();
    if (!rows.length) throw new LumenError('NOT_FOUND');
    const name = (await this.profiles.get(accountId))?.name ?? '';
    const action = accept ? 'miembro-anadido' : 'invitacion-rechazada';
    await this.log(companyId, accountId, action, name, accountId);
  }

  /** Quita a alguien del equipo. Al propietario no se le puede quitar. */
  async removeMember(ownerId: string, companyId: string, accountId: string): Promise<void> {
    await this.assertOwner(ownerId, companyId);
    if (accountId === ownerId) throw new LumenError('CONFLICT');
    const removed = await this.ctx.db
      .delete(members)
      .where(and(eq(members.companyId, companyId), eq(members.accountId, accountId)))
      .returning();
    if (!removed.length) throw new LumenError('NOT_FOUND');
    await this.log(
      companyId,
      ownerId,
      'miembro-quitado',
      (await this.profiles.get(accountId))?.name ?? '',
      accountId,
    );
  }

  private async assertOwner(accountId: string, companyId: string): Promise<void> {
    if ((await this.role(accountId, companyId)) !== 'propietario')
      throw new LumenError('FORBIDDEN');
    await this.assertPasskey(accountId);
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

  /** `subjectId`: la persona de la que habla, si `subject` es su nombre. */
  async log(
    companyId: string,
    actorId: string,
    action: Action,
    subject: string,
    subjectId: string | null = null,
  ): Promise<void> {
    const actorName = (await this.profiles.get(actorId))?.name ?? '';
    await this.ctx.db.insert(activity).values({
      id: uuidv7(),
      companyId,
      actorId,
      actorName,
      action,
      subject,
      subjectId,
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

  /** Media móvil de lo que tarda la empresa en contestar una candidatura (TRA-20). */
  async recordResponse(companyId: string, hours: number): Promise<void> {
    const { responseHours } = await this.row(companyId);
    const next = responseHours === null ? hours : Math.round((responseHours + hours) / 2);
    await this.ctx.db
      .update(companies)
      .set({ responseHours: next })
      .where(eq(companies.id, companyId));
  }

  /**
   * Una empresa no se queda sin dueño: la hereda alguien del equipo y, si no queda nadie, sus
   * ofertas se cierran para que nadie se inscriba donde ya no hay quien conteste.
   */
  private async inherit(companyId: string): Promise<void> {
    const [heir] = await this.ctx.db
      .select({ accountId: members.accountId })
      .from(members)
      .where(and(eq(members.companyId, companyId), eq(members.pending, false)))
      // Antes quien ya la gestiona que un empleado.
      .orderBy(desc(eq(members.role, 'gestor')), members.accountId)
      .limit(1);
    if (!heir) {
      const open = and(eq(jobs.companyId, companyId), isNull(jobs.closedAt));
      await this.ctx.db.update(jobs).set({ closedAt: this.ctx.clock.now() }).where(open);
      return;
    }
    await this.ctx.db
      .update(members)
      .set({ role: 'propietario' })
      .where(and(eq(members.companyId, companyId), eq(members.accountId, heir.accountId)));
  }

  /**
   * Baja de la cuenta: deja de ser miembro, su nombre sale del registro de actividad y las
   * empresas que eran suyas pasan a otra persona del equipo.
   */
  async purge(accountId: string): Promise<void> {
    const owned = await this.ctx.db
      .select({ companyId: members.companyId })
      .from(members)
      .where(and(eq(members.accountId, accountId), eq(members.role, 'propietario')));
    await this.ctx.db.delete(members).where(eq(members.accountId, accountId));
    for (const { companyId } of owned) await this.inherit(companyId);
    await this.ctx.db
      .update(activity)
      .set({ actorId: null, actorName: '' })
      .where(eq(activity.actorId, accountId));
    await this.ctx.db
      .update(activity)
      .set({ subject: '', subjectId: null })
      .where(eq(activity.subjectId, accountId));
  }
}
