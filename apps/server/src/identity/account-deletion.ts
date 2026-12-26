import type { Identity } from '@lumen/identity';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { safeError } from '../security/logging';
import { ACCOUNT_PURGERS, ACCOUNT_SETTLERS, IDENTITY, type AccountPurger } from './tokens';

/** Borrar una cuenta: lo de cada módulo y, al final, la cuenta. */
@Injectable()
export class AccountDeletion {
  private readonly logger = new Logger(AccountDeletion.name);

  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(ACCOUNT_SETTLERS) private readonly settlers: AccountPurger[],
    @Inject(ACCOUNT_PURGERS) private readonly purgers: AccountPurger[],
  ) {}

  /** `allowed`: lo que se hace cuando ya nadie la puede negar, antes de vaciarla. */
  async run(accountId: string, allowed?: () => Promise<unknown>): Promise<void> {
    const { privacy } = this.identity;
    // Solo consta la que ya no se puede negar: si no, se cumpliría sola el día que gaste su dinero
    // (RED10-02).
    for (const settle of this.settlers) await settle(accountId);
    await allowed?.();
    await privacy.deletionStarted(accountId);
    // Si algo falla a medias, la marca se queda y la tarea de cada hora la acaba.
    await this.erase(accountId);
    await privacy.deletionEnded(accountId);
  }

  private async erase(accountId: string): Promise<void> {
    // Primero los datos de los demás módulos; la cuenta, al final, para poder reintentar.
    for (const purge of this.purgers) await purge(accountId);
    await this.identity.privacy.deleteAccount(accountId);
    // Y otra vez, por lo que estuviera a medias o hayan escrito otras personas sobre ella (CAR-03).
    for (const purge of this.purgers)
      await purge(accountId).catch((error: unknown) =>
        this.logger.error({ error: safeError(error) }, 'Ha quedado algo tras una baja'),
      );
  }

  /**
   * Las bajas que se quedaron a medias al pararse el servidor y las que una copia restaurada deshizo,
   * cuando el equipo pide repetirlas (SIM-09). La que no se puede hacer, por ejemplo porque ha vuelto
   * con dinero, no frena a las demás.
   */
  async repeat(): Promise<void> {
    const left: string[] = [];
    for (const accountId of await this.identity.privacy.deletionsToRepeat()) {
      try {
        for (const settle of this.settlers) await settle(accountId);
        await this.erase(accountId);
        await this.identity.privacy.deletionEnded(accountId);
      } catch (error) {
        left.push(accountId);
        this.logger.error(
          { accountId, error: safeError(error) },
          'Baja que no se ha podido repetir',
        );
      }
    }
    if (left.length) throw new Error(`Quedan ${left.length} bajas por repetir`);
  }
}
