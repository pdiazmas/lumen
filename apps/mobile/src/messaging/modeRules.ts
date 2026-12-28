import { MODES, type ModeKey, type ModeSettings } from '@lumen/contracts';
import { privacyApi } from '@/api/privacy';
import { useSession } from '@/state/session';
import type { ModeRules, ModeRulesByMode } from './runtime';

/** Cada cuánto se vuelven a pedir los ajustes de los modos. */
const REFRESH_MS = 60_000;

let known: { accountId: string; modes: readonly ModeSettings[]; at: number } | null = null;

const currentAccount = () => useSession.getState().account?.id ?? null;

/** Guarda los ajustes de la cuenta abierta (al cargarlos o cambiarlos en Ajustes). */
export function rememberModes(modes: readonly ModeSettings[]) {
  const accountId = currentAccount();
  known = accountId ? { accountId, modes, at: Date.now() } : null;
}

/**
 * ¿Puede esta persona abrir un chat nuevo en este modo? Con «Nadie» en «Quién puede escribirte», no;
 * con «Seguidores», solo si te sigue en Social (NUC-10).
 */
async function isOpen(mode: ModeKey, peerId: string, follows: ModeRules['follows']) {
  if (known?.accountId !== currentAccount() || Date.now() - known.at > REFRESH_MS) {
    rememberModes(await privacyApi.modes());
  }
  const settings = known?.modes.find((m) => m.mode === mode);
  if (settings?.messages === 'followers' && follows) return follows(peerId);
  return settings?.messages !== 'nobody';
}

/**
 * Añade a las reglas de cada pilar lo que la persona ha elegido en «Modos y privacidad». Se aplica
 * en el móvil que recibe: el servidor no sabe a qué modo va un mensaje cifrado.
 */
export const withModeSettings = (rules: ModeRulesByMode): ModeRulesByMode =>
  Object.fromEntries(
    MODES.map((mode) => {
      const own = rules[mode];
      return [mode, { ...own, open: (peerId: string) => isOpen(mode, peerId, own?.follows) }];
    }),
  );
