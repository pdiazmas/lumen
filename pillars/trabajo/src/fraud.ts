import { LumenError } from '@lumen/contracts';

/** Letras cirílicas y griegas que se dibujan igual que una latina. */
const LOOKALIKES: Record<string, string> = Object.fromEntries(
  [...'аеорсухіјѕοαεικν'].map((letter, i) => [letter, [...'aeopcyxijsoaeikv'][i]!]),
);

/** El texto como se lee: sin tildes, caracteres invisibles, letras imitadas ni saltos de línea. */
export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .toLowerCase()
    .replace(/[\u0370-\u03ff\u0400-\u04ff]/g, (letter) => LOOKALIKES[letter] ?? letter)
    .replace(/\s+/g, ' ');

const MONEY = String.raw`(\d+ ?(€|euros?|eur\b)|\beuros?\b|\bbizum\b)`;
const EXCUSES = String.raw`\b(curso|formacion|material|uniforme|kit|reserva|tasa|inscripcion|gestion)`;
const PAY = String.raw`\b(pag(ar|as|a|ues)|abon(a|as|ar|es)|ingres(a|as|ar)|transf(iere|ieres|erir)|adelantar?|adelantas|bizum)\b`;

/**
 * Señales de oferta fraudulenta (TRA-36): un empleo de verdad no pide dinero por adelantado ni
 * datos bancarios o documentos antes de contratar. La lista es corta a propósito: frena lo
 * evidente al publicar; lo demás llega por las denuncias. Se comparan con el texto ya simplificado.
 */
const FRAUD_SIGNALS = [
  new RegExp(`${PAY}.{0,70}${MONEY}.{0,60}${EXCUSES}`),
  /\b(cuota|tasa|fianza|deposito) de (inscripcion|alta|reserva|entrada)/,
  /\b(envia\w*|manda\w*|facilita\w*|indica\w*|necesitamos)\b.{0,30}\b(tu|tus|el|una? foto de|copia de)\b.{0,20}\b(iban|numero de cuenta|numero de tarjeta|pin|cvv|dni|nie|pasaporte|contrasena)\b/,
  /\b(whatsapp|telegram)\b.{0,30}(\+?\d[\d .-]{7,}\d|@\w+)|\bwa\.me\/|\bt\.me\//,
  /\bgana\w* \d[\d.]* ?(€|euros) (al dia|diarios) desde casa/,
];

/**
 * Preguntas que una empresa no puede hacer al seleccionar: embarazo, familia, salud, creencias,
 * afiliación o lo que cobraba antes.
 */
const FORBIDDEN_QUESTIONS = [
  /\b(embarazad[ao]|embarazo|quedarte en estado)\b/,
  /\b(tienes|tener|piensas tener|cuantos) hijos\b/,
  /\b(estado civil|estas casad[ao]|tienes pareja)\b/,
  /\b(que religion|tu religion|orientacion sexual|a quien votas|ideologia)\b/,
  /\b(afiliad[ao] a|perteneces a).{0,15}\bsindicato\b/,
  /\b(que enfermedad|alguna enfermedad|enfermedades tienes|baja medica)\b/,
  /\b(cuanto (cobras|cobrabas|ganas|ganabas)|(sueldo|salario|nomina) (actual|anterior))\b/,
];

export const looksFraudulent = (text: string) => {
  const read = plain(text);
  return FRAUD_SIGNALS.some((signal) => signal.test(read));
};

export const asksForbidden = (question: string) => {
  const read = plain(question);
  return FORBIDDEN_QUESTIONS.some((signal) => signal.test(read));
};

/** Rechaza el texto sin decir qué regla saltó, para no enseñar a esquivarla. */
export function assertLegitimate(...texts: string[]): void {
  if (texts.some(looksFraudulent)) throw new LumenError('CONTENT_REJECTED');
}

/**
 * Una empresa no se llama como LUMEN ni dice en su nombre que está verificada: «L U M E N» letra a
 * letra también cuenta, «Illumenia» no.
 */
export function assertCompanyName(name: string): void {
  const words = undisguised(name)
    .replace(/l·l/g, 'll')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const spelled = words.filter((word) => word.length === 1).join('');
  const posing = words.some((word) => word.startsWith('lumen') || /^verificad[ao]s?$/.test(word));
  if (posing || spelled.includes('lumen') || /[✓✔☑✅]/u.test(name)) {
    throw new LumenError('CONTENT_REJECTED');
  }
}

/** Cifras que hacen de letra: «C4n Segre», «LUM3N». */
const DIGITS: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's' };
const undisguised = (name: string) => plain(name).replace(/[01345]/g, (digit) => DIGITS[digit]!);

/** El nombre sin lo que no lo distingue: espacios, signos, cifras por letras ni forma jurídica. */
export const companyKey = (name: string): string =>
  undisguised(name)
    .replace(/[\s,]+(s\.? ?l\.? ?u?|s\.? ?a)\.?$/, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
