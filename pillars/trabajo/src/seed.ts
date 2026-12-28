import type { JobCreate, JobCategory } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, isNull, notInArray } from 'drizzle-orm';
import type { TrabajoContext } from './context';
import { companies, jobs, members } from './schema';

type SeedJob = Omit<JobCreate, 'questions' | 'salary'> & {
  /** Banda `[mínimo, máximo]` en euros brutos, al año o por hora según `hourly`. */
  euros: [number, number];
  hourly?: boolean;
  agreement: string;
  questions?: JobCreate['questions'];
};

interface SeedCompany {
  name: string;
  sector: JobCategory;
  city: string;
  description: string;
  verified: boolean;
  responseHours: number | null;
  jobs: SeedJob[];
}

const HOSTELERIA = 'Convenio de hostelería de Cataluña';

/**
 * Empresas y ofertas inventadas para desarrollo y pruebas (datos sintéticos, AGENTS.md). Las de
 * verdad las publican las empresas desde su panel (TRA-16).
 */
const DEMO: SeedCompany[] = [
  {
    name: 'Can Segre',
    sector: 'hosteleria',
    city: 'Lleida',
    description: 'Restaurante de cocina catalana de mercado. Equipo de doce personas.',
    verified: true,
    responseHours: 6,
    jobs: [
      {
        title: 'Camarero o camarera de sala',
        description:
          'Servicio de comidas y cenas en sala de 60 comensales. Turno partido, dos días de descanso seguidos.',
        category: 'hosteleria',
        province: 'lleida',
        schedule: 'completa',
        contract: 'indefinido',
        euros: [19_500, 21_500],
        agreement: HOSTELERIA,
        skills: ['sala', 'atención al cliente', 'catalán'],
        questions: [
          { text: '¿Tienes experiencia en sala?', options: ['Sí', 'No'] },
          { text: '¿Qué días puedes empezar?', options: null },
        ],
      },
      {
        title: 'Refuerzo de sala, sábado noche',
        description: 'Turno suelto de 20:00 a 01:00 para un banquete. Se paga al acabar el turno.',
        category: 'hosteleria',
        province: 'lleida',
        schedule: 'horas',
        contract: 'turno',
        euros: [11, 11],
        hourly: true,
        agreement: HOSTELERIA,
        skills: ['sala', 'bandeja'],
      },
    ],
  },
  {
    name: 'Nòmada Tech',
    sector: 'tecnologia',
    city: 'Barcelona',
    description: 'Estudio de producto digital. Trabajo en remoto con un día al mes en la oficina.',
    verified: true,
    responseHours: 24,
    jobs: [
      {
        title: 'Desarrollador o desarrolladora móvil',
        description:
          'React Native y TypeScript en apps de salud. Equipo de seis, revisiones entre pares.',
        category: 'tecnologia',
        province: 'remoto',
        schedule: 'completa',
        contract: 'indefinido',
        euros: [38_000, 48_000],
        agreement: 'Convenio estatal de consultoría (TIC)',
        skills: ['react native', 'typescript', 'pruebas'],
        questions: [{ text: '¿Cuántos años llevas con React Native?', options: null }],
      },
      {
        title: 'Diseñador o diseñadora de producto',
        description: 'Diseño de interfaz e investigación con usuarios. Sistema de diseño propio.',
        category: 'tecnologia',
        province: 'barcelona',
        schedule: 'completa',
        contract: 'indefinido',
        euros: [34_000, 42_000],
        agreement: 'Convenio estatal de consultoría (TIC)',
        skills: ['figma', 'investigación', 'accesibilidad'],
      },
    ],
  },
  {
    name: 'Mercat Verd',
    sector: 'comercio',
    city: 'Girona',
    description: 'Cadena de tiendas de alimentación de proximidad.',
    verified: true,
    responseHours: 48,
    jobs: [
      {
        title: 'Dependiente o dependienta de tienda',
        description:
          'Atención al público, caja y reposición. Jornada de 25 horas en turno de mañana.',
        category: 'comercio',
        province: 'girona',
        schedule: 'parcial',
        contract: 'temporal',
        euros: [11_800, 12_600],
        agreement: 'Convenio de comercio de alimentación de Girona',
        skills: ['caja', 'atención al cliente', 'catalán'],
      },
      {
        title: 'Mozo o moza de almacén',
        description: 'Recepción de mercancía y preparación de pedidos. Carretilla valorable.',
        category: 'logistica',
        province: 'girona',
        schedule: 'completa',
        contract: 'temporal',
        euros: [18_200, 19_400],
        agreement: 'Convenio de comercio de alimentación de Girona',
        skills: ['almacén', 'carretilla'],
      },
    ],
  },
  {
    name: 'Clínica Ponent',
    sector: 'salud',
    city: 'Lleida',
    description: 'Centro médico de especialidades con consultas externas.',
    verified: false,
    responseHours: null,
    jobs: [
      {
        title: 'Auxiliar administrativo de recepción',
        description: 'Citas, facturación a mutuas y atención en mostrador. Turno de tarde.',
        category: 'administracion',
        province: 'lleida',
        schedule: 'parcial',
        contract: 'indefinido',
        euros: [12_500, 13_500],
        agreement: 'Convenio de establecimientos sanitarios de Cataluña',
        skills: ['ofimática', 'atención al cliente'],
      },
    ],
  },
  {
    name: 'Fira Events',
    sector: 'eventos',
    city: 'Barcelona',
    description: 'Montaje y personal para ferias y congresos.',
    verified: true,
    responseHours: 3,
    jobs: [
      {
        title: 'Azafato o azafata de congreso',
        description: 'Acreditaciones y acompañamiento de asistentes. Turno de 08:00 a 15:00.',
        category: 'eventos',
        province: 'barcelona',
        schedule: 'horas',
        contract: 'turno',
        euros: [12, 14],
        hourly: true,
        agreement: 'Convenio de azafatos y promotores de Cataluña',
        skills: ['inglés', 'atención al cliente'],
        questions: [{ text: '¿Qué nivel de inglés tienes?', options: ['Básico', 'Medio', 'Alto'] }],
      },
    ],
  },
];

const HOUR_MS = 3_600_000;

/** Siembra las empresas de prueba una sola vez; las ofertas salen escalonadas en el tiempo. */
export async function seedDemo(ctx: TrabajoContext): Promise<void> {
  const [existing] = await ctx.db.select({ id: companies.id }).from(companies).limit(1);
  const now = ctx.clock.now();
  if (existing) {
    // Las de prueba no tienen a nadie que las renueve: se renuevan solas al arrancar.
    const withTeam = ctx.db.select({ id: members.companyId }).from(members);
    await ctx.db
      .update(jobs)
      .set({ renewedAt: now })
      .where(and(isNull(jobs.shiftDay), notInArray(jobs.companyId, withTeam)));
    return;
  }
  let age = 0;
  for (const { jobs: openings, ...company } of DEMO) {
    const companyId = uuidv7();
    await ctx.db.insert(companies).values({ id: companyId, ...company, createdAt: now });
    await ctx.db.insert(jobs).values(
      openings.map(({ euros, hourly, agreement, questions = [], ...job }) => {
        age += 1;
        return {
          id: uuidv7(),
          companyId,
          ...job,
          salaryMinCents: euros[0] * 100,
          salaryMaxCents: euros[1] * 100,
          salaryPeriod: hourly ? ('hora' as const) : ('anual' as const),
          agreement,
          questions: questions.map((question) => ({ id: uuidv7(), ...question })),
          // Los turnos sueltos de prueba caen pasado mañana.
          shiftDay:
            job.contract === 'turno'
              ? new Date(now.getTime() + 48 * HOUR_MS).toISOString().slice(0, 10)
              : null,
          shiftPlan: job.contract === 'turno' ? { startsAt: '19:00', hours: 5, place: '' } : null,
          publishedAt: new Date(now.getTime() - age * 5 * HOUR_MS),
        };
      }),
    );
  }
}

/**
 * La empresa de prueba con ese nombre pasa a ser la de un restaurante de Comida (TRA-29). Las de
 * prueba no tienen miembros: una empresa real con el mismo nombre no se toca.
 */
export async function linkDemoVenue(
  ctx: TrabajoContext,
  name: string,
  restaurantId: string,
): Promise<void> {
  await ctx.db
    .update(companies)
    .set({ restaurantId })
    .where(
      and(
        eq(companies.name, name),
        isNull(companies.restaurantId),
        notInArray(companies.id, ctx.db.select({ id: members.companyId }).from(members)),
      ),
    );
}
