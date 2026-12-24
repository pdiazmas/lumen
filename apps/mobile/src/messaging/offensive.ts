/**
 * Detección de lenguaje ofensivo en el propio móvil: el texto cifrado nunca sale para analizarlo.
 * Lista corta de insultos y frases de acoso en castellano, catalán e inglés, comparada sin tildes,
 * sin mayúsculas, sin letras repetidas y con los cambios típicos de letras por números.
 * Es una primera barrera; un modelo en el dispositivo la sustituirá (D-82).
 */
const TERMS = [
  // Castellano
  'puta',
  'puto',
  'zorra',
  'guarra',
  'gilipollas',
  'imbecil',
  'subnormal',
  'retrasado',
  'maricon',
  'bollera',
  'cabron',
  'hijo de puta',
  'hija de puta',
  'gorda asquerosa',
  'te voy a matar',
  'mandame fotos',
  'ensename las tetas',
  // Català
  'fill de puta',
  'filla de puta',
  'idiota',
  'marica',
  'et matare',
  // English
  'bitch',
  'slut',
  'whore',
  'cunt',
  'fuck you',
  'faggot',
  'retard',
  'kill yourself',
  'send nudes',
];

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

/** Minúsculas, sin tildes, sin signos, sin letras repetidas y con los números leídos como letras. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[01345@$7]/g, (c) => LEET[c] ?? c)
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/(\p{L})\1+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const PATTERNS = [...new Set(TERMS.map(normalize))].map(
  (term) => new RegExp(`(^| )${term}( |$)`, 'u'),
);

/** ¿El texto parece ofensivo? Solo palabras o frases enteras, para no marcar «computadora». */
export const isOffensive = (text: string) => {
  const clean = normalize(text);
  return PATTERNS.some((pattern) => pattern.test(clean));
};
