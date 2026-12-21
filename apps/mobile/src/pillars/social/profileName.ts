/** Nombre visible de una persona, o su usuario si no ha puesto nombre. */
export const nameOf = (p: { displayName: string | null; username: string }) =>
  p.displayName ?? `@${p.username}`;
