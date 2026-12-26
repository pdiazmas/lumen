import { DestinationSchema, type Destination } from '@lumen/contracts';
import { z } from 'zod';

/** Un formulario que pide un contacto: el que sale de `parseContact`. */
export const ContactEntrySchema = z.object({ contact: DestinationSchema });

/** Móvil español escrito sin prefijo: nueve cifras que empiezan por 6 o 7. */
const SPANISH_MOBILE = /^[67]\d{8}$/;

/** Número en formato internacional a partir de como lo escribe la gente: espacios, guiones, 0034… */
export function normalizePhone(typed: string): string {
  const digits = typed.replace(/[^\d+]/g, '').replace(/^00/, '+');
  return SPANISH_MOBILE.test(digits) ? `+34${digits}` : digits;
}

/** Contacto válido, o null si lo escrito aún no lo es. */
export function parseContact(channel: Destination['channel'], typed: string): Destination | null {
  const destination = channel === 'phone' ? normalizePhone(typed) : typed.replace(/\s/g, '');
  return DestinationSchema.safeParse({ channel, destination }).data ?? null;
}
