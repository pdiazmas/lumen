import { useState } from 'react';
import type { z } from 'zod';

/**
 * Un formulario que se comprueba al enviarlo: el botón siempre se puede tocar y, si falta algo, dice
 * en qué campos. Con el botón apagado nadie sabe qué le falta por rellenar.
 */
export function useCheckedForm<T>(schema: z.ZodType<T>, value: unknown) {
  const [tried, setTried] = useState(false);
  const result = schema.safeParse(value);
  const failing = new Set(result.error?.issues.map((issue) => issue.path[0]));
  return {
    /** El mensaje de un campo, si ya se ha intentado enviar y no vale. */
    errorOf: (field: keyof T & string, message: string) =>
      tried && failing.has(field) ? message : undefined,
    /** Lo que hace el botón: enviar si todo vale; si no, marcar lo que falta. */
    submit: (send: (data: T) => void) => () => {
      setTried(true);
      if (result.success) send(result.data);
    },
  };
}
