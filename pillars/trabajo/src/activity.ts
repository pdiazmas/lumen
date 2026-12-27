import type { CompanyActivity, CompanyActivityList, JobChange } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { TrabajoContext, TrabajoDb } from './context';
import type { ProfileService } from './profiles';
import { activity } from './schema';

type Action = CompanyActivity['action'];

const ACTIVITY_SHOWN = 100;
/** Quien rechaza una invitación no recibe otra de la misma empresa en este tiempo. */
const REINVITE_DAYS = 30;
/** Invitaciones a la misma persona en un día: cancelar y repetir también es insistir. */
const INVITES_PER_DAY = 3;
const DAY_MS = 24 * 3_600_000;

/** Registro de quién hizo qué en cada empresa (EMP-08). */
export class ActivityLog {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly profiles: ProfileService,
  ) {}

  /**
   * Apunta quién hizo qué. Sin `actorId`, lo hizo alguien que no es del equipo o el propio LUMEN.
   * `about` es la persona de la que habla el apunte: al darse de baja, su nombre se borra de él.
   */
  async add(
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
  async list(companyId: string, after?: string): Promise<CompanyActivityList> {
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

  /** El usuario de quien no llegó a entrar sale de las invitaciones apuntadas. */
  async forgetInvites(db: TrabajoDb, companyId: string, accountId: string): Promise<void> {
    await db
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
  async insisted(db: TrabajoDb, companyId: string, accountId: string): Promise<boolean> {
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
}
