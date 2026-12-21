import type { ModePolicies } from '@/messaging/runtime';
import { modePolicies as citas } from './citas/matchPolicy';

/**
 * Políticas de chat de los pilares compilados (TRV-18). Si un pilar está apagado, metro sustituye
 * su módulo por disabled.tsx, que no aporta ninguna.
 */
export const pillarModePolicies = (): ModePolicies => ({ ...citas });
