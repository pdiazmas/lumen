import { isOffensive } from './offensive';
import type { ModeRules } from './runtime';
import type { StoredMessage } from './store';

/**
 * Lo que las reglas del modo ocultan de un mensaje recibido hasta que se toca: textos que parecen
 * ofensivos (CIT-21) y fotos o vídeos (CIT-22).
 */
export function hiddenKind(rules: ModeRules, { mine, body }: StoredMessage) {
  if (mine) return null;
  if (rules.screenOffensive && body.kind === 'text' && isOffensive(body.text)) return 'offensive';
  const media = body.kind === 'attachment' && ['image', 'video'].includes(body.attachment.type);
  return rules.hideMedia && media ? 'media' : null;
}
