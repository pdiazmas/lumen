import { LumenError, type AccessGrant } from '@lumen/contracts';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Inject, Injectable } from '@nestjs/common';
import { STAFF } from '../moderation/tokens';

/** Quien decidió y quien lo aprobó, si hizo falta. */
export const decidersOf = (d: { staffId: string; approvedBy: string | null }): string[] =>
  d.approvedBy ? [d.staffId, d.approvedBy] : [d.staffId];

/**
 * Accesos del personal a los datos de una persona (SEC-21): cada lectura exige un acceso vigente
 * y queda en el registro con su caso y quién lo aprobó.
 */
@Injectable()
export class AdminAccess {
  /** Lo último que se anotó en cada petición, por si luego no se llega a hacer. */
  private readonly announced = new WeakMap<StaffPrincipal, Announced>();

  constructor(@Inject(STAFF) private readonly staff: Staff) {}

  /**
   * Acceso para trabajar este caso, no otro de la misma persona: así el registro dice en cuál se
   * hizo cada cosa. Si no lo tiene, se concede solo cuando el caso lo justifica (`justified`:
   * abierto o con una reclamación pendiente); si no, FORBIDDEN.
   */
  async forCase(
    who: StaffPrincipal,
    accountId: string,
    caseRef: string,
    justified: boolean,
  ): Promise<AccessGrant> {
    return (
      (await this.staff.grants.active(who.member.id, accountId, 'caso', caseRef)) ??
      this.staff.grants.request(
        who,
        { accountId, scope: 'caso', caseRef, justification: `Revisión del caso ${caseRef}` },
        justified,
      )
    );
  }

  /** Para saber si una cuenta es la suya, sin dejar rastro: en una lista no se ha intentado nada. */
  ownership(who: StaffPrincipal): Promise<(accountId: string) => boolean> {
    return this.staff.team.ownership(who.member.id);
  }

  /**
   * Nadie ve un caso que le afecta ni decide sobre su propia cuenta (PER-14); el intento queda
   * anotado. `accounts`: la persona afectada y, en una denuncia, también quien denunció o reclamó.
   */
  async assertNotOwn(
    who: StaffPrincipal,
    accounts: string[],
    caseRef: string | null = null,
  ): Promise<void> {
    if (!accounts.some(await this.ownership(who))) return;
    await this.record(who, 'Acceso denegado: le afecta a sí mismo', { accountId: null, caseRef });
    this.announced.delete(who);
    throw new LumenError('OWN_ACCOUNT');
  }

  /**
   * Anota una acción. Va siempre antes de hacerla: una línea de algo que luego falló es preferible
   * a un cambio del que no queda rastro. Si falla, `undone` lo dice en otra.
   */
  async record(
    who: StaffPrincipal,
    action: string,
    about: About | null,
    listed?: string[],
  ): Promise<void> {
    await this.staff.audit.record({
      memberId: who.member.id,
      action,
      accountId: about?.accountId,
      caseRef: about?.caseRef,
      approvedBy: about && 'scope' in about ? (about.approvedBy?.name ?? 'Automático') : null,
      listed,
    });
    this.announced.set(who, { action, about });
  }

  /** La petición ha fallado: lo que se anotó en ella no se hizo. */
  async undone(who: StaffPrincipal): Promise<void> {
    const last = this.announced.get(who);
    if (last) await this.record(who, `No se hizo: ${last.action}`, last.about);
  }
}

/** Sobre quién y qué caso es una acción: el acceso que la permite o, si no lo pide, los dos datos. */
interface Announced {
  action: string;
  about: About | null;
}

type About = AccessGrant | { accountId: string | null; caseRef: string | null };
