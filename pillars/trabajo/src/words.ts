import { JOB_CATEGORIES, JOB_CONTRACTS, JOB_SCHEDULES } from '@lumen/contracts';
import { plain } from './fraud';

/** Lo que no dice nada de una oferta: «trabajo en hostelería» busca hostelería. */
const FILLERS = new Set(
  'a i o y e de del la el los las en con por para per amb al and the for in of un una jornada trabajo trabajos empleo empleos feina feines job jobs work'.split(
    ' ',
  ),
);

/** La misma cosa dicha de otra forma o en otro idioma, ya recortada como la escribe `stem`. */
export const SAME: Record<string, readonly string[]> = {
  camarer: ['cambrer'],
  cambrer: ['camarer'],
  waiter: ['camarer', 'cambrer'],
  waitress: ['camarer', 'cambrer'],
  cociner: ['cuiner'],
  cuiner: ['cociner'],
  cook: ['cociner', 'cuiner'],
  dependent: ['dependient'],
  dependient: ['dependent'],
  vendedor: ['dependient'],
  venedor: ['dependient'],
  infermer: ['enfermer'],
  enfermer: ['infermer'],
  nurse: ['enfermer', 'infermer'],
  netej: ['limpiez'],
  limpiez: ['netej'],
  cleaning: ['limpiez', 'netej'],
  teletrabaj: ['remot'],
  teletreball: ['remot'],
  lerid: ['lleid'],
  geron: ['giron'],
  hostaleri: ['hosteleri'],
  hospitality: ['hosteleri'],
  salut: ['salud'],
  sanidad: ['salud'],
  health: ['salud'],
  esdeveniment: ['event'],
  comerc: ['comerci'],
  media: ['parcial'],
  mitja: ['parcial'],
  permanent: ['indefinid'],
  torn: ['turno'],
  shift: ['turno'],
};

/** Lo que dice el rango y no el oficio: un auxiliar de clínica no es un auxiliar administrativo. */
const RANKS = new Set(
  'auxiliar auxiliares tecnico tecnica ayudante responsable encargado encargada jefe jefa oficial experiencia busco turno noche ajudant encarregat encarregada cap assistant manager'
    .split(' ')
    .map(stem),
);

/** Más corta que esto, una palabra se busca entera: «bar» no es «Barcelona» ni «moto», «remoto». */
const WHOLE_BELOW = 5;
/** Desde aquí, el principio de una palabra ya dice de qué sector, jornada o contrato se habla. */
const PREFIX_MIN = 6;

/** Sin plural ni género: «camareros», «camarera» y «camarero» empiezan todas por «camarer». */
export function stem(word: string): string {
  const singular =
    (word.length >= 7 && /[^aeiou]es$/.test(word)) || (word.length >= 5 && /[nlrd]es$/.test(word))
      ? word.slice(0, -2)
      : word.length >= 5 && /[^s]s$/.test(word)
        ? word.slice(0, -1)
        : word;
  return singular.length >= 6 && /[aeiou]$/.test(singular) ? singular.slice(0, -1) : singular;
}

/** Sin los signos que la rodean: «¿camarera?» es «camarera», y «c++» y «.net» se quedan como están. */
const bare = (word: string) => word.replace(/^[^\p{L}\p{N}.]+|[^\p{L}\p{N}+#]+$/gu, '');

/** Las palabras de un texto que dicen algo, recortadas. De «trabajo» a secas no queda ninguna. */
export const stemsOf = (text: string): string[] =>
  plain(text)
    .split(/[\s,;/()]+/)
    .map(bare)
    .filter((word) => word && !FILLERS.has(word))
    .map(stem);

/** La expresión de Postgres que encuentra esa palabra ya recortada al principio de otra, o entera. */
export function wordPattern(form: string): string {
  const literal = form.replace(/[^\p{L}\p{N}]/gu, '\\$&');
  const rest = form.length < WHOLE_BELOW ? '(e|es|s)?(?![[:alnum:]])' : '';
  return `(?<![[:alnum:]])${literal}${rest}`;
}

/** Una palabra buscada y lo que también vale por ella (TRA-05). */
export interface SearchWord {
  /** Cómo puede estar escrita en la oferta: con una basta. */
  forms: string[];
  categories: (typeof JOB_CATEGORIES)[number][];
  schedules: (typeof JOB_SCHEDULES)[number][];
  contracts: (typeof JOB_CONTRACTS)[number][];
}

export const searchWords = (text: string): SearchWord[] =>
  stemsOf(text).map((word) => {
    const forms = [word, ...(Object.hasOwn(SAME, word) ? SAME[word]! : [])];
    const named = <T extends string>(options: readonly T[]) =>
      options.filter((option) =>
        forms.some(
          (form) => stem(option) === form || (form.length >= PREFIX_MIN && option.startsWith(form)),
        ),
      );
    return {
      forms,
      categories: named(JOB_CATEGORIES),
      schedules: named(JOB_SCHEDULES),
      contracts: named(JOB_CONTRACTS),
    };
  });

/** Si un puesto y lo que alguien dice de sí mismo hablan del mismo oficio. */
export function sameTrade(title: string, about: string[]): boolean {
  const trade = new Set(stemsOf(title).filter((word) => !RANKS.has(word)));
  return about.flatMap(searchWords).some(({ forms }) => forms.some((form) => trade.has(form)));
}

/** Una habilidad sin tildes, mayúsculas ni signos: «Excel.» es «excel». */
export const skillKey = (skill: string) => plain(skill).replace(/[^\p{L}\p{N}+#]+/gu, '');
