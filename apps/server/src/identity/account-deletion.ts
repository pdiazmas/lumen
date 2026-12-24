import type { Identity } from '@lumen/identity';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ACCOUNT_GATES, ACCOUNT_PURGERS, IDENTITY, type AccountPurger } from './tokens';

/**
 * Baja de la cuenta (NUC-17), coordinada entre módulos con bases distintas. Primero lo que puede
 * negarla; después la cuenta queda cerrada para todos y se borran sus datos. Si un módulo falla, la
 * baja sigue en marcha y `resume` la termina en la siguiente pasada.
 */
@Injectable()
export class AccountDeletion {
  private readonly logger = new Logger(AccountDeletion.name);

  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(ACCOUNT_GATES) private readonly gates: AccountPurger[],
    @Inject(ACCOUNT_PURGERS) private readonly purgers: AccountPurger[],
  ) {}

  async request(accountId: string): Promise<void> {
    for (const gate of this.gates) await gate(accountId);
    await this.identity.privacy.beginDeletion(accountId);
    await this.finish(accountId);
  }

  /** Termina las bajas que se quedaron a medias. */
  async resume(): Promise<void> {
    for (const accountId of await this.identity.privacy.pendingDeletions())
      await this.finish(accountId);
  }

  /** La cuenta, al final: mientras exista, la baja se puede reintentar. */
  private async finish(accountId: string): Promise<void> {
    try {
      for (const purge of this.purgers) await purge(accountId);
      await this.identity.privacy.deleteAccount(accountId);
    } catch (error) {
      this.logger.error(`Baja a medias; se reintentará. ${(error as Error).name}`);
    }
  }
}
