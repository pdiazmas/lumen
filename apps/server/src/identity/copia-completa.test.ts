import { CITAS_COPY, citasSchema } from '@lumen/citas';
import { COMIDA_COPY, comidaSchema } from '@lumen/comida';
import type { CopyCoverage } from '@lumen/contracts';
import { IDENTITY_COPY, identitySchema } from '@lumen/identity';
import { MESSAGING_COPY, messagingSchema } from '@lumen/messaging';
import { SOCIAL_COPY, socialSchema } from '@lumen/social';
import { TIENDA_COPY, tiendaSchema } from '@lumen/tienda';
import { TRABAJO_COPY, trabajoSchema } from '@lumen/trabajo';
import { WALLET_COPY, walletSchema } from '@lumen/wallet';
import { getTableName, isTable } from 'drizzle-orm';

const MODULES: [string, object, CopyCoverage][] = [
  ['identidad', identitySchema, IDENTITY_COPY],
  ['mensajería', messagingSchema, MESSAGING_COPY],
  ['cartera', walletSchema, WALLET_COPY],
  ['Social', socialSchema, SOCIAL_COPY],
  ['Citas', citasSchema, CITAS_COPY],
  ['Comida', comidaSchema, COMIDA_COPY],
  ['Tienda', tiendaSchema, TIENDA_COPY],
  ['Trabajo', trabajoSchema, TRABAJO_COPY],
];

/**
 * La copia de los datos es completa (NUC-17, RGPD art. 15 y 20). Si falla al añadir una tabla, llévala
 * a la copia de su módulo o apúntala en `omitted` con el motivo.
 */
test.each(MODULES)('cada tabla de %s va en la copia o dice por qué no', (_, schema, copy) => {
  const tables = Object.values(schema).filter(isTable).map(getTableName);
  const known = new Set([...copy.included, ...Object.keys(copy.omitted)]);
  expect([...known].sort()).toEqual([...new Set(tables)].sort());
});
