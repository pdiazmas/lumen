const built = process.env.EXPO_PUBLIC_LUMEN_PILLARS;

/**
 * La prueba corre como si la app llevara estos pilares (sin nada, todos), aunque el CI pruebe la
 * versión pública (TRV-18). Al acabar, `setupTests` deja los que había.
 */
export function compileWith(pillars?: string): void {
  if (pillars === undefined) delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
  else process.env.EXPO_PUBLIC_LUMEN_PILLARS = pillars;
}

export const restorePillars = () => compileWith(built);
