import { useAnnounce } from '../announce';
import { Text, type LmTextProps } from './Text';

/** Error de una acción: se ve en rojo y el lector de pantalla lo dice en cuanto aparece. */
export function ErrorText({
  children,
  ...rest
}: Omit<LmTextProps, 'children' | 'tone'> & { children: string }) {
  useAnnounce(children);
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="assertive" {...rest}>
      {children}
    </Text>
  );
}
