import type { z } from 'zod';
import {
  ERROR_MESSAGES,
  ERROR_STATUS,
  ErrorCodeSchema,
  type ErrorCode,
  type ErrorResponse,
} from './errors';

type Issue = z.core.$ZodIssue;

/** Las claves desconocidas que explican todo el fallo, o `null` si hay algo más que no cuadra. */
function unknownKeys(issues: readonly Issue[]): PropertyKey[][] | null {
  const found: PropertyKey[][] = [];
  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      found.push(...issue.keys.map((key) => [...issue.path, key]));
      continue;
    }
    if (issue.code !== 'invalid_union') return null;
    // Vale la primera variante a la que solo le sobran claves; sus rutas empiezan en la unión.
    const option = issue.errors.map(unknownKeys).find((keys) => keys !== null);
    if (!option) return null;
    found.push(...option.map((path) => [...issue.path, ...path]));
  }
  return found;
}

function without(value: unknown, paths: PropertyKey[][]): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as unknown;
  for (const path of paths) {
    const parent = path
      .slice(0, -1)
      .reduce((at, key) => (at as Record<PropertyKey, unknown>)[key], copy);
    delete (parent as Record<PropertyKey, unknown>)[path.at(-1)!];
  }
  return copy;
}

/**
 * Lee una respuesta JSON del servidor. El servidor se actualiza al momento y las apps cuando cada
 * persona quiere: lo que añade un servidor más nuevo se ignora; lo que falta o no cuadra sigue siendo
 * un error. Las entradas del servidor siguen siendo estrictas: esto es solo para quien lee.
 */
export function parseResponse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const first = schema.safeParse(value);
  if (first.success) return first.data;
  const extra = unknownKeys(first.error.issues);
  if (!extra) throw first.error;
  return schema.parse(without(value, extra));
}

/** Cabecera con la que la app dice qué contrato entiende. */
export const APP_CONTRACT_HEADER = 'X-Lumen-App';
/** Sube de uno en uno al repartir una app que ya no entiende el servidor de antes, o al revés. */
export const APP_CONTRACT = 1;
/** Las apps de antes de este contrato no pueden seguir: el servidor les contesta APP_OUTDATED. */
export const OLDEST_APP_CONTRACT = 1;

/** Cabecera con la que el panel interno dice qué contrato entiende. */
export const PANEL_CONTRACT_HEADER = 'X-Lumen-Panel';
/**
 * Sube de uno en uno al cambiar lo que mandan o reciben las rutas de `/v1/admin`. Panel y servidor se
 * despliegan juntos: si no coincide, se le contesta APP_OUTDATED en vez de un error en cada botón.
 */
export const PANEL_CONTRACT = 11;

/** El código más general de cada estado, para uno que esta versión no conoce. */
const GENERAL_CODES: ErrorCode[] = [
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
];

/** Lee el error de una respuesta: un código nuevo se entiende por su estado, no como un fallo nuestro. */
export function parseErrorResponse(
  value: unknown,
  status: number,
): { code: ErrorCode; message: string; requestId?: string } {
  const error = (value as Partial<ErrorResponse> | null)?.error;
  // Sin nuestro formato no lo ha escrito LUMEN (un proxy, la red de un hotel): el estado no dice nada.
  if (typeof error?.code !== 'string')
    return { code: 'INTERNAL', message: ERROR_MESSAGES.INTERNAL };
  const known = ErrorCodeSchema.safeParse(error.code);
  const code = known.success
    ? known.data
    : (GENERAL_CODES.find((general) => ERROR_STATUS[general] === status) ?? 'INTERNAL');
  return {
    code,
    message: typeof error.message === 'string' ? error.message : ERROR_MESSAGES[code],
    ...(typeof error.requestId === 'string' ? { requestId: error.requestId } : {}),
  };
}
