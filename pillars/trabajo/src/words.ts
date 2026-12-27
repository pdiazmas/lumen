import { JOB_CATEGORIES, JOB_CONTRACTS, JOB_SCHEDULES } from '@lumen/contracts';
import { plain } from './fraud';

/** Lo que no dice nada de una oferta: «trabajo en hostelería» busca hostelería. */
const FILLERS = new Set(
  'a i o y e de del la el los las en con por para per amb al and the for in of un una jornada trabajo trabajos empleo empleos feina feines job jobs work'.split(
    ' ',
  ),
);

/** La misma cosa dicha de otra forma o en otro idioma, ya recortada como la escribe `stem`. */
const SAME: Record<string, readonly string[]> = {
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
  neteja: ['limpiez'],
  netej: ['limpiez'],
  limpiez: ['netej'],
  cleaning: ['limpiez', 'netej'],
  teletrabaj: ['remoto'],
  teletreball: ['remoto'],
  remote: ['remoto'],
  lerid: ['lleida'],
  geron: ['girona'],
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

/** Desde aquí, el principio de una palabra ya dice de qué sector, jornada o contrato se habla. */
const PREFIX_MIN = 4;

/** Sin plural ni género: «camareros», «camarera» y «camarero» empiezan todas por «camarer». */
export function stem(word: string): string {
  const singular =
    word.length >= 7 && /[^aeiou]es$/.test(word)
      ? word.slice(0, -2)
      : word.length >= 5 && word.endsWith('s')
        ? word.slice(0, -1)
        : word;
  return singular.length >= 6 && /[aeiou]$/.test(singular) ? singular.slice(0, -1) : singular;
}

/** Las palabras de un texto que dicen algo, recortadas. Si todas son de relleno, tal cual. */
export function stemsOf(text: string): string[] {
  const words = plain(text)
    .split(/[\s,;/()]+/)
    .filter(Boolean);
  const telling = words.filter((word) => !FILLERS.has(word));
  return (telling.length ? telling : words).map(stem);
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
    const forms = [word, ...(SAME[word] ?? [])];
    const named = <T extends string>(options: readonly T[]) =>
      options.filter((option) =>
        forms.some((form) => form.length >= PREFIX_MIN && option.startsWith(form)),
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
  const written = plain(title);
  return about
    .flatMap(searchWords)
    .some(({ forms }) => forms.some((form) => form.length >= PREFIX_MIN && written.includes(form)));
}

/** Una habilidad sin tildes, mayúsculas ni signos: «Excel.» es «excel». */
export const skillKey = (skill: string) => plain(skill).replace(/[^\p{L}\p{N}+#]+/gu, '');
