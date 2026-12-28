import type { Locale, WorkProfile } from '@lumen/contracts';
import { textPdf, type PdfLine } from './pdf';

/** Títulos del CV en cada idioma. Son parte del documento, no de la interfaz. */
const LABELS: Record<
  Locale,
  {
    about: string;
    experience: string;
    education: string;
    skills: string;
    languages: string;
    today: string;
    remote: string;
    levels: Record<WorkProfile['languages'][number]['level'], string>;
  }
> = {
  es: {
    about: 'Sobre mí',
    experience: 'Experiencia',
    education: 'Formación',
    skills: 'Habilidades',
    languages: 'Idiomas',
    today: 'hoy',
    remote: 'En remoto',
    levels: { basico: 'básico', intermedio: 'intermedio', avanzado: 'avanzado', nativo: 'nativo' },
  },
  ca: {
    about: 'Sobre mi',
    experience: 'Experiència',
    education: 'Formació',
    skills: 'Habilitats',
    languages: 'Idiomes',
    today: 'avui',
    remote: 'En remot',
    levels: { basico: 'bàsic', intermedio: 'intermedi', avanzado: 'avançat', nativo: 'natiu' },
  },
  en: {
    about: 'About me',
    experience: 'Experience',
    education: 'Education',
    skills: 'Skills',
    languages: 'Languages',
    today: 'present',
    remote: 'Remote',
    levels: { basico: 'basic', intermedio: 'intermediate', avanzado: 'advanced', nativo: 'native' },
  },
};

const BODY = 11;
/** La provincia se guarda como clave («santa-cruz»); en el CV va como nombre. */
const placeName = (slug: string) =>
  slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
const heading = (text: string): PdfLine => ({ text, size: 13, bold: true, gap: 14 });

/**
 * CV en PDF a partir del perfil profesional (TRA-02). Solo lleva lo que la persona puso en su
 * perfil de Trabajo: ni teléfono, ni correo, ni nada de otros modos de LUMEN.
 */
export function cvPdf(profile: WorkProfile, lang: Locale): Uint8Array {
  const labels = LABELS[lang];
  const period = (from: number, to: number | null) => `${from} - ${to ?? labels.today}`;
  const section = (title: string, rows: PdfLine[]) =>
    rows.length ? [heading(title), ...rows] : [];
  const entries = (
    items: { title: string; place: string; fromYear: number; toYear: number | null }[],
  ) =>
    items.flatMap((item): PdfLine[] => [
      { text: item.title, size: BODY, bold: true, gap: 4 },
      { text: `${item.place} · ${period(item.fromYear, item.toYear)}`, size: BODY },
    ]);
  return textPdf([
    { text: profile.name, size: 22, bold: true },
    { text: profile.headline, size: 13, gap: 2 },
    {
      text: profile.province === 'remoto' ? labels.remote : placeName(profile.province),
      size: BODY,
    },
    ...section(labels.about, profile.about ? [{ text: profile.about, size: BODY }] : []),
    ...section(
      labels.experience,
      entries(profile.experience.map((e) => ({ ...e, title: e.role, place: e.company }))),
    ),
    ...section(
      labels.education,
      entries(profile.education.map((e) => ({ ...e, place: e.school }))),
    ),
    ...section(
      labels.skills,
      profile.skills.length ? [{ text: profile.skills.join(', '), size: BODY }] : [],
    ),
    ...section(
      labels.languages,
      profile.languages.map((l) => ({ text: `${l.name}: ${labels.levels[l.level]}`, size: BODY })),
    ),
  ]);
}

/** Nombre del archivo: solo letras sin acentos, números y guiones. */
export const cvFileName = (profile: WorkProfile) =>
  `cv-${
    profile.name
      .normalize('NFD')
      // Las tildes van sueltas tras separar: se quitan antes, o «José» quedaría «jose-».
      .replace(/\p{M}/gu, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'lumen'
  }.pdf`;
