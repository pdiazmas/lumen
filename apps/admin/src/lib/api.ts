import type { ErrorResponse } from '@lumen/contracts';
import type { z } from 'zod';
import { staffToken } from './session';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

type Method = 'GET' | 'POST' | 'DELETE';

/** Llamada al servidor con la sesión del personal. Sin sesión válida, vuelve a la entrada. */
export async function api<T = void>(method: Method, path: string, body?: unknown): Promise<T> {
  const token = staffToken.get();
  const response = await fetch(`${API_URL}/v1/admin/${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
  });
  if (response.status === 401) {
    staffToken.clear();
    window.location.assign('/entrar');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as Partial<ErrorResponse>;
    throw new ApiError(response.status, body.error?.code ?? 'INTERNAL');
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** Valida en el navegador lo mismo que valida el servidor antes de enviar un formulario. */
export function firstIssue(schema: z.ZodType, value: unknown): string | null {
  const result = schema.safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Revisa el formulario');
}
