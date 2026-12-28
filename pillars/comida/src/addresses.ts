import { ADDRESSES_MAX, LumenError, type Address, type AddressInput } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq } from 'drizzle-orm';
import { lockAccount, type ComidaContext } from './context';
import { addresses } from './schema';

/** Direcciones guardadas con sus instrucciones de entrega (COM-33). */
export class AddressService {
  constructor(private readonly ctx: ComidaContext) {}

  async list(ownerId: string): Promise<Address[]> {
    const rows = await this.ctx.db
      .select()
      .from(addresses)
      .where(eq(addresses.ownerId, ownerId))
      .orderBy(asc(addresses.id));
    return rows.map(({ ownerId: _owner, ...address }) => address);
  }

  async add(ownerId: string, input: AddressInput): Promise<Address> {
    return this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      // La misma dirección otra vez es un reintento: no se guarda repetida.
      const [same] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(
          and(
            eq(addresses.ownerId, ownerId),
            eq(addresses.label, input.label),
            eq(addresses.line, input.line),
            eq(addresses.instructions, input.instructions),
            eq(addresses.contactless, input.contactless),
          ),
        );
      if (same) return { id: same.id, ...input };
      const mine = await tx.$count(addresses, eq(addresses.ownerId, ownerId));
      if (mine >= ADDRESSES_MAX) throw new LumenError('CONFLICT');
      const address = { id: uuidv7(), ...input };
      await tx.insert(addresses).values({ ...address, ownerId });
      return address;
    });
  }

  /** Borrar una dirección ajena o que no existe no hace nada. */
  async remove(ownerId: string, id: string): Promise<void> {
    await this.ctx.db
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.ownerId, ownerId)));
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(addresses).where(eq(addresses.ownerId, ownerId));
  }
}
