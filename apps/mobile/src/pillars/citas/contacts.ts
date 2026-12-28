import { MAX_HIDDEN_CONTACTS } from '@lumen/contracts';
import { Contact, ContactField, requestPermissionsAsync } from 'expo-contacts';
import { getLocales } from 'expo-localization';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';

/** Teléfono en formato internacional (+34…), o null si no se puede leer como un número válido. */
export function toInternational(raw: string, region: string | null): string | null {
  const parsed = parsePhoneNumberFromString(raw, (region ?? undefined) as CountryCode | undefined);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * Teléfonos de la agenda en formato internacional, para ocultarse de esas personas (CIT-36). Solo se
 * leen los números, sin nombres, y null si no se da permiso.
 */
export async function agendaPhones(): Promise<string[] | null> {
  const { granted } = await requestPermissionsAsync();
  if (!granted) return null;
  const region = getLocales()[0]?.regionCode ?? null;
  const contacts = await Contact.getAllDetails([ContactField.PHONES]);
  const phones = contacts.flatMap((c) =>
    (c.phones ?? []).map((p) => (p.number ? toInternational(p.number, region) : null)),
  );
  return [...new Set(phones.filter((p): p is string => p !== null))].slice(0, MAX_HIDDEN_CONTACTS);
}
