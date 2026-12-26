import { Children, type ReactNode } from 'react';
import { Pressable, View, type AccessibilityActionEvent } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

/** Direcciones completas, de la web o de LUMEN (`lumen://…`). La puntuación del final es de la frase, no de la dirección. */
const LINK = /((?:https?|lumen):\/\/[^\s<>"]*[^\s<>".,;:!?)\]}'»…،؛؟。，])/i;

/** El texto partido en texto y direcciones, por turnos: las impares son direcciones. */
export function splitLinks(text: string): string[] {
  const parts = text.split(LINK);
  for (let i = 1; i < parts.length; i += 2) {
    // Un paréntesis que se abre dentro de la dirección es suyo: «…/Mercurio_(planeta)».
    while (parts[i + 1]!.startsWith(')') && count(parts[i]!, '(') > count(parts[i]!, ')')) {
      parts[i] += ')';
      parts[i + 1] = parts[i + 1]!.slice(1);
    }
  }
  return parts;
}
const count = (text: string, letter: string) => text.split(letter).length - 1;

/** Lo que ocupa una burbuja como mucho: el hueco del otro lado dice de quién es. */
const BUBBLE_MAX_WIDTH = '78%';

export interface ChatBubbleProps {
  text?: string;
  time: string;
  mine?: boolean;
  /** Burbuja de pago: importe destacado con borde (MSG-29). */
  amount?: string;
  /** Línea pequeña encima del contenido, como «Reenviado». */
  label?: string;
  /** Contenido antes del texto: cita, adjunto, contacto. */
  children?: ReactNode;
  /** Mantener pulsado abre las acciones del mensaje (MSG-10). */
  onLongPress?: () => void;
  /** Quién lo dice, para el lector de pantalla («Tú», el nombre…), en el idioma de la app. */
  speaker: string;
  /** Nombre de la acción de mantener pulsado para el lector de pantalla. */
  actionsLabel?: string;
  /** Mensaje borrado: burbuja sin relleno y texto atenuado en cursiva. */
  deleted?: boolean;
  /** Aún no ha salido (atenuada) o no ha podido salir (con aviso en rojo debajo). */
  status?: 'pending' | 'failed';
  onPress?: () => void;
  /** Con él, las direcciones del texto se subrayan y se pueden tocar. */
  onLink?: (url: string) => void;
  /** Nombre de la acción de abrir la dirección para el lector de pantalla. */
  linkLabel?: string;
  /** Lo que lee el lector de pantalla cuando el contenido no es texto («Foto»). */
  spoken?: string;
}

export function ChatBubble({
  text,
  time,
  mine,
  amount,
  label,
  children,
  onLongPress,
  speaker,
  actionsLabel,
  deleted,
  status,
  onPress,
  onLink,
  linkLabel,
  spoken,
}: ChatBubbleProps) {
  const { colors } = useTheme();
  const isPay = amount !== undefined;
  const outlined = isPay || deleted;
  const bg = deleted
    ? 'transparent'
    : isPay
      ? colors.surface1
      : mine
        ? colors.ink
        : colors.surface1;
  const fg = deleted ? colors.inkMuted : isPay ? colors.ink : mine ? colors.inkInverse : colors.ink;
  const failed = status === 'failed';
  const content = [label, amount, spoken, text].filter(Boolean).join('. ');
  // Al partir por un grupo capturado, las direcciones quedan en las posiciones impares.
  const parts = onLink && text ? splitLinks(text) : [text];
  const accessibilityActions = [
    ...(onLongPress && actionsLabel ? [{ name: 'longpress', label: actionsLabel }] : []),
    ...(parts.length > 1 && linkLabel ? [{ name: 'link', label: linkLabel }] : []),
  ];
  const accessibility = {
    accessible: true,
    accessibilityLabel: `${speaker}: ${content}, ${time}`,
    accessibilityRole: onPress ? ('button' as const) : undefined,
    accessibilityActions: accessibilityActions.length ? accessibilityActions : undefined,
    onAccessibilityAction: ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
      if (actionName === 'longpress') onLongPress?.();
      if (actionName === 'link') onLink?.(parts[1]!);
    },
  };
  // Con algo dentro que se toca (una encuesta, una nota de voz), la burbuja no puede ser un solo
  // elemento para el lector: lo que se dice de ella y sus acciones van en la línea de la hora.
  // `toArray` quita los huecos (`null`) que dejan los contenidos que este mensaje no lleva.
  const plain = Children.toArray(children).length === 0;
  const footer = (
    <Text
      variant="caption"
      align="right"
      style={{ color: fg, opacity: deleted || status === 'pending' ? 1 : 0.72, fontSize: 11.5 }}
    >
      {time}
    </Text>
  );
  const bubble = (
    <Pressable
      {...(plain ? accessibility : { accessible: false })}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{
        maxWidth: failed ? '100%' : BUBBLE_MAX_WIDTH,
        alignSelf: mine ? 'flex-end' : 'flex-start',
        opacity: status === 'pending' ? 0.6 : 1,
        paddingVertical: space[2],
        paddingHorizontal: space[3],
        borderRadius: radius.lg,
        backgroundColor: bg,
        borderWidth: outlined ? 1 : 0,
        borderColor: deleted ? colors.border : colors.borderStrong,
        gap: 2,
      }}
    >
      {label ? (
        <Text variant="caption" style={{ color: fg, opacity: 0.72 }}>
          {label}
        </Text>
      ) : null}
      {children}
      {isPay ? (
        <Text variant="titleLg" style={{ fontVariant: ['tabular-nums'], color: fg }}>
          {amount}
        </Text>
      ) : null}
      {text ? (
        <Text variant="body" style={{ color: fg, fontStyle: deleted ? 'italic' : 'normal' }}>
          {parts.map((part, i) =>
            i % 2 ? (
              <Text
                key={i}
                accessibilityRole="link"
                accessibilityLabel={part}
                onPress={() => onLink?.(part!)}
                onLongPress={onLongPress}
                style={{ color: fg, textDecorationLine: 'underline' }}
              >
                {part}
              </Text>
            ) : (
              part
            ),
          )}
        </Text>
      ) : null}
      {failed ? null : plain ? footer : <View {...accessibility}>{footer}</View>}
    </Pressable>
  );
  if (!failed) return bubble;
  return (
    <View
      style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: BUBBLE_MAX_WIDTH, gap: 2 }}
    >
      {bubble}
      <View
        {...(plain ? null : accessibility)}
        style={{ flexDirection: 'row', alignSelf: 'flex-end', gap: space[1] }}
      >
        <Icon name="alerta" size={16} tone="danger" />
        <Text variant="caption" tone="danger" style={{ flexShrink: 1 }}>
          {time}
        </Text>
      </View>
    </View>
  );
}

/** Aviso de cifrado de extremo a extremo al principio de cada chat (MSG-01). */
export function E2eNotice({ label = 'Cifrado de extremo a extremo' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        alignSelf: 'center',
        flexDirection: 'row',
        gap: space[1],
        alignItems: 'center',
        paddingVertical: space[1],
        paddingHorizontal: space[3],
        borderRadius: radius.full,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="candado" size={16} tone="inkMuted" />
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
    </View>
  );
}
