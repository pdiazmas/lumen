import { useRef, useState } from 'react';
import type { z } from 'zod';

interface Focusable {
  focus: () => void;
}

/**
 * Un formulario que se comprueba al enviarlo: el botón siempre se puede tocar y, si falta algo, dice
 * en qué campos y lleva al primero. Con el botón apagado nadie sabe qué le falta por rellenar.
 */
export function useCheckedForm<T>(schema: z.ZodType<T>, value: unknown) {
  const [tried, setTried] = useState(false);
  /** En el orden en que se pintan. */
  const fields = useRef(new Map<string, Focusable>());
  const result = schema.safeParse(value);
  const failing = new Set(result.error?.issues.map((issue) => issue.path[0]));
  const failed = (field: keyof T & string) => tried && failing.has(field);
  return {
    /** Si un campo no vale y ya se ha intentado enviar. */
    failed,
    /** El mensaje de un campo, si ya se ha intentado enviar y no vale. */
    errorOf: (field: keyof T & string, message: string) => (failed(field) ? message : undefined),
    /** El `ref` de un campo de texto, para poder llevar a él. */
    refOf: (field: keyof T & string) => (input: Focusable | null) => {
      if (input) fields.current.set(field, input);
      else fields.current.delete(field);
    },
    /** Lo que hace el botón: enviar si todo vale; si no, marcar lo que falta. */
    submit: (send: (data: T) => void) => () => {
      setTried(true);
      if (result.success) return send(result.data);
      const [first] = [...fields.current].filter(([field]) => failing.has(field));
      first?.[1].focus();
    },
  };
}
