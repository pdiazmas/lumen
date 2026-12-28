import type { ModeRulesByMode } from '@/messaging/runtime';
import { chatRules as citas } from './citas/chatRules';
import { chatRules as social } from './social/chatRules';

/**
 * Reglas de chat de los pilares compilados (TRV-18). Si un pilar está apagado, metro sustituye su
 * módulo por disabled.tsx, que no aporta ninguna.
 */
export const pillarChatRules = (): ModeRulesByMode => ({ ...citas, ...social });
