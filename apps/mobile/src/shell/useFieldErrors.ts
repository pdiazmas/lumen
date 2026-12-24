import { useState } from 'react';

/**
 * Los fallos de un formulario, campo a campo. Un campo se marca al salir de él y no antes: al
 * abrirlo vacío no sale todo en rojo. `issues` son los de `safeParse`.
 */
export function useFieldErrors(issues: readonly { path: readonly PropertyKey[] }[] = []) {
  const [visited, setVisited] = useState<readonly string[]>([]);
  const wrong = new Set(issues.map(({ path }) => path[0]));
  return (field: string, message: string) => ({
    onBlur: () => setVisited((seen) => (seen.includes(field) ? seen : [...seen, field])),
    error: visited.includes(field) && wrong.has(field) ? message : undefined,
  });
}
