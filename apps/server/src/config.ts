import { parsePillarList, type Pillar } from '@lumen/contracts';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LUMEN_PILLARS: z.string().optional(),
  /** Peticiones por minuto y por cliente (SEC-12). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  /** Tamaño máximo del cuerpo JSON (SEC-12). */
  BODY_LIMIT: z
    .string()
    .regex(/^\d+(kb|mb)$/)
    .default('100kb'),
  /** Orígenes web permitidos, separados por comas. Vacío = ninguno (la app móvil no usa CORS). */
  CORS_ORIGINS: z.string().default(''),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  host: string;
  logLevel: string;
  pillars: Pillar[];
  rateLimitPerMinute: number;
  bodyLimit: string;
  corsOrigins: string[];
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const e = EnvSchema.parse(env);
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    host: e.HOST,
    logLevel: e.LOG_LEVEL,
    pillars: parsePillarList(e.LUMEN_PILLARS),
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    bodyLimit: e.BODY_LIMIT,
    corsOrigins: e.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
