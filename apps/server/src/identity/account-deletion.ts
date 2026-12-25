import type { Identity } from '@lumen/identity';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { safeError } from '../security/logging';
import { ACCOUNT_PURGERS, IDENTITY, type AccountPurger } from './tokens';

/** Borrar una cuenta: lo de cada módulo y, al final, la cuenta. */
@Injectable()
export class AccountDeletion {
  private readonly logger = new Logger(AccountDeletion.name);

  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(ACCOUNT_PURGERS) private readonly purgers: AccountPurger[],
  ) {}

  async run(accountId: string): Promise<void> {
    // Primero los datos de los demás módulos; la cuenta, al final, para poder reintentar.
    for (const purge of this.purgers) await purge(accountId);
    await this.identity.privacy.deleteAccount(accountId);
    // Y otra vez, por lo que estuviera a medias o hayan escrito otras personas sobre ella (CAR-03).
    for (const purge of this.purgers)
      await purge(accountId).catch((error: unknown) =>
        this.logger.error({ error: safeError(error) }, 'Ha quedado algo tras una baja'),
      );
  }

  /** Las bajas que una copia restaurada deshizo, cuando el equipo pide repetirlas (SIM-09). */
  async repeat(): Promise<void> {
    for (const accountId of await this.identity.privacy.deletionsToRepeat())
      await this.run(accountId);
  }
}
