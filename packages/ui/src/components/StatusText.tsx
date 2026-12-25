import { useAnnounce } from '../announce';
import { Text } from './Text';

export interface StatusTextProps {
  /** Lo que ha fallado. Tiene prioridad sobre `notice`. */
  error?: string | null;
  /** Lo que ha ido bien. */
  notice?: string | null;
}

/** Resultado de una acción, bajo los controles que la lanzan. El lector de pantalla lo lee solo. */
export function StatusText({ error, notice }: StatusTextProps) {
  const message = error ?? notice;
  useAnnounce(message);
  if (!message) return null;
  return (
    <Text variant="bodySm" tone={error ? 'danger' : 'inkMuted'} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}
