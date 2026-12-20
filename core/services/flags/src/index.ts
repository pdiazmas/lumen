import { parsePillarList, PILLARS, type Pillar } from '@lumen/contracts';

/**
 * Interruptores de LUMEN (TRV-18) en dos niveles:
 *  - Compilación: LUMEN_PILLARS decide qué pilares existen en el binario y en el servidor.
 *    Un pilar no compilado no se puede encender en ejecución.
 *  - Ejecución: reglas por ciudad o grupo, con apagado inmediato (killSwitch).
 * Toda función nueva empieza apagada (regla de código 12): un interruptor desconocido vale false.
 */

export interface EvaluationContext {
  userId?: string;
  city?: string;
  groups?: string[];
}

export interface FlagRule {
  enabled: boolean;
  /** Si hay ciudades, solo se enciende en ellas. */
  cities?: string[];
  /** Si hay grupos, solo para usuarios de esos grupos (probadores, personal…). */
  groups?: string[];
  /** Apagado inmediato ante un incidente: gana a todo lo demás. */
  killSwitch?: boolean;
}

export type FlagRules = Record<string, FlagRule>;

export const pillarFlag = (p: Pillar) => `pillar.${p}`;

export function compiledPillarsFromEnv(
  env: Record<string, string | undefined> = process.env,
): Pillar[] {
  return parsePillarList(env.LUMEN_PILLARS);
}

export class FlagService {
  private rules: FlagRules;

  constructor(
    readonly compiledPillars: readonly Pillar[],
    rules: FlagRules = {},
  ) {
    this.rules = { ...defaultPillarRules(compiledPillars), ...rules };
  }

  /** Sustituye las reglas de ejecución (por ejemplo, al recargar desde la base de datos). */
  setRules(rules: FlagRules): void {
    this.rules = { ...defaultPillarRules(this.compiledPillars), ...rules };
  }

  /** Apaga un interruptor al instante. */
  kill(flag: string): void {
    this.rules[flag] = { ...(this.rules[flag] ?? { enabled: false }), killSwitch: true };
  }

  isCompiled(pillar: Pillar): boolean {
    return this.compiledPillars.includes(pillar);
  }

  isEnabled(flag: string, ctx: EvaluationContext = {}): boolean {
    const pillar = flag.startsWith('pillar.') ? (flag.slice(7) as Pillar) : null;
    if (pillar && !this.isCompiled(pillar)) return false;
    const rule = this.rules[flag];
    if (!rule || rule.killSwitch || !rule.enabled) return false;
    if (rule.cities?.length && !(ctx.city && rule.cities.includes(ctx.city))) return false;
    if (rule.groups?.length && !ctx.groups?.some((g) => rule.groups!.includes(g))) return false;
    return true;
  }

  isPillarEnabled(pillar: Pillar, ctx: EvaluationContext = {}): boolean {
    return this.isEnabled(pillarFlag(pillar), ctx);
  }

  enabledPillars(ctx: EvaluationContext = {}): Pillar[] {
    return PILLARS.filter((p) => this.isPillarEnabled(p, ctx));
  }

  /** Proveedor compatible con OpenFeature (resolución booleana). */
  asOpenFeatureProvider() {
    return {
      metadata: { name: 'lumen-flags' },
      runsOn: 'server' as const,
      resolveBooleanEvaluation: async (
        flagKey: string,
        _default: boolean,
        context: EvaluationContext & { targetingKey?: string },
      ) => {
        const value = this.isEnabled(flagKey, {
          ...context,
          userId: context.targetingKey ?? context.userId,
        });
        return { value, reason: value ? 'TARGETING_MATCH' : 'DISABLED' };
      },
      resolveStringEvaluation: async (_k: string, defaultValue: string) => ({
        value: defaultValue,
        reason: 'DEFAULT',
      }),
      resolveNumberEvaluation: async (_k: string, defaultValue: number) => ({
        value: defaultValue,
        reason: 'DEFAULT',
      }),
      resolveObjectEvaluation: async <T>(_k: string, defaultValue: T) => ({
        value: defaultValue,
        reason: 'DEFAULT',
      }),
    };
  }
}

function defaultPillarRules(compiled: readonly Pillar[]): FlagRules {
  return Object.fromEntries(compiled.map((p) => [pillarFlag(p), { enabled: true }]));
}
