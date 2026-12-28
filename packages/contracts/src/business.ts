import { z } from 'zod';
import { visibleText } from './common';
import { EmailSchema } from './identity';

/**
 * Quién vende (NUC-06): lo que un negocio tiene que decir de sí mismo antes de que alguien le compre.
 * Lo comparten la Tienda y Comida; un restaurante añade su registro sanitario.
 */
export const LEGAL_NAME_MAX = 100;
export const TAX_ID_MAX = 15;
export const HEALTH_REGISTRY_MAX = 40;

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const NIE_PREFIX = 'XYZ';
const COMPANY_LETTERS = 'JABCDEFGHI';

/** Un NIF español bien formado, de persona (DNI o NIE) o de empresa, con su control. */
export function isTaxId(id: string): boolean {
  const person = /^(\d{8}|[XYZ]\d{7})([A-Z])$/.exec(id);
  if (person) {
    const digits = person[1]!.replace(/^[XYZ]/, (letter) => String(NIE_PREFIX.indexOf(letter)));
    return DNI_LETTERS[Number(digits) % DNI_LETTERS.length] === person[2];
  }
  const company = /^[ABCDEFGHJNPQRSUVW](\d{7})([\dA-J])$/.exec(id);
  if (!company) return false;
  const sum = [...company[1]!].reduce((total, digit, i) => {
    const value = Number(digit) * (i % 2 ? 1 : 2);
    return total + Math.floor(value / 10) + (value % 10);
  }, 0);
  const control = (10 - (sum % 10)) % 10;
  return company[2] === String(control) || company[2] === COMPANY_LETTERS[control];
}

/** Se escribe con espacios, puntos o guiones; se guarda sin ellos y en mayúsculas. */
const TaxIdInputSchema = z
  .string()
  .max(TAX_ID_MAX)
  .transform((id) => id.toUpperCase().replace(/[\s.-]/g, ''))
  .refine(isTaxId);

export const BusinessInputSchema = z
  .object({
    /** La razón social o, si es una persona, su nombre y apellidos. */
    legalName: visibleText(LEGAL_NAME_MAX, 3),
    taxId: TaxIdInputSchema,
    /** Donde le escribe quien le ha comprado. */
    email: EmailSchema,
  })
  .strict();
export type BusinessInput = z.infer<typeof BusinessInputSchema>;

export const FoodBusinessInputSchema = BusinessInputSchema.extend({
  /** Su número en el registro sanitario, del Estado o de su comunidad. */
  healthRegistry: visibleText(HEALTH_REGISTRY_MAX, 4),
}).strict();
export type FoodBusinessInput = z.infer<typeof FoodBusinessInputSchema>;

/** Los mismos datos ya guardados, como los lee quien va a comprar. */
export const BusinessSchema = z
  .object({
    legalName: z.string(),
    taxId: z.string(),
    email: z.string(),
    healthRegistry: z.string().optional(),
  })
  .strict();
export type Business = z.infer<typeof BusinessSchema>;

/** Nulo si abrió antes de que se pidieran y aún no los ha puesto. */
export const SellerIdentitySchema = z.object({ business: BusinessSchema.nullable() }).strict();
export type SellerIdentity = z.infer<typeof SellerIdentitySchema>;
