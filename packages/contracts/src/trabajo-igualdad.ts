import type { JobCreate } from './trabajo';

/** Como se lee: en minúsculas y sin tildes. */
const read = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');

/**
 * Frases de una oferta que suelen dejar fuera a alguien por su sexo, edad, origen, aspecto o familia,
 * en castellano, catalán e inglés. Hay excepciones lícitas (plazas reservadas, acción positiva), así
 * que se avisa a quien la escribe y la mira una persona, pero no se impide publicarla.
 */
const EXCLUDING = [
  /\b(solo|solamente|unicamente|preferiblemente|preferentemente|nomes|preferiblement|only|preferably) (mujeres|hombres|chicas|chicos|dones|homes|noies|nois|women|men|females?|males?|espanoles|catalans|nativos|natives?)\b/,
  /\b(mujeres|hombres|chicas|chicos|dones|homes|women|men) (solo|solamente|unicamente|nomes|only)\b/,
  /\b(chica|chico|senorita|noia|noi|girl|boy) (joven|jove|guap[ao]|atractiv[ao]|young)\b|\byoung (girl|boy|woman|man)\b/,
  /\b(se busca|buscamos|se necesita|busquem|looking for a) (chica|chico|senorita|noia|noi|girl|boy|woman|man)\b/,
  /\b(menor(es)? de|hasta|maximo|menys de|menors de|fins a|under|maximum|up to) (los |els )?[2-6]\d( anos| anys| years?| y\.?o)?\b(?! ?(€|euros?|horas?|hores|hours?|h\b|%|personas|persones|people|dias?|dies|days?|minutos|minuts|minutes|km|kg))/,
  /\b(buena presencia|bona presencia|good[- ]looking|good appearance|bon aspecte|buen aspecto)\b/,
  /\bsin (cargas( familiares)?|hijos)\b|\bsense (carregues|fills)\b|\b(no|without) (children|kids|family)\b/,
  /\babstenerse\b.{0,40}\b(embarazad\w*|extranjer\w*|mujeres|hombres|mayores)\b|\babstenir-se\b/,
];

export const mayExclude = (text: string): boolean => {
  const said = read(text);
  return EXCLUDING.some((phrase) => phrase.test(said));
};

/** Cada texto que una oferta enseña a quien la lee. */
export const offerTexts = (
  job: Pick<JobCreate, 'title' | 'description' | 'skills' | 'questions' | 'shiftPlan'>,
): string[] => [
  job.title,
  job.description,
  job.skills.join(' '),
  job.shiftPlan?.place ?? '',
  ...job.questions.flatMap(({ text, options }) => [text, ...(options ?? [])]),
];
