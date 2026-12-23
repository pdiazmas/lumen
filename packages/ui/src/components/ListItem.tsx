import type { ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme';
import { size, space } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { Text } from './Text';

export interface ListItemProps {
  title: string;
  subtitle?: string;
  icon?: AnyIconName;
  leading?: ReactNode;
  /** Importe a la derecha; positivo en verde con signo +. */
  amount?: string;
  incoming?: boolean;
  trailing?: ReactNode;
  chevron?: boolean;
  last?: boolean;
  /** Fila de selección única: se anuncia como opción marcada y muestra la marca. */
  selected?: boolean;
  /** Lo que lee el lector de pantalla si la fila dice algo más que título y subtítulo (una insignia). */
  accessibilityLabel?: string;
  onPress?: () => void;
}

/** Fila de lista de 64 px separada por una línea de 1 px. */
export function ListItem({
  title,
  subtitle,
  icon,
  leading,
  amount,
  incoming,
  trailing,
  chevron,
  last,
  selected,
  accessibilityLabel,
  onPress,
}: ListItemProps) {
  const { colors, skin, allowFontScaling } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  // Con la letra muy grande, el importe y el botón de la derecha dejarían el título en una columna
  // de una letra: pasan debajo del texto.
  const { fontScale } = useWindowDimensions();
  const stacked = allowFontScaling && fontScale > 1.5 && Boolean(amount || trailing);
  const side = (
    <>
      {amount ? (
        <Text variant="amount" tone={incoming ? 'success' : 'ink'} align="right">
          {amount}
        </Text>
      ) : null}
      {trailing}
    </>
  );
  const content = (
    <>
      {leading ??
        (icon ? (
          <View
            style={{
              width: size.avatarSm,
              height: size.avatarSm,
              borderRadius: 999,
              backgroundColor: colors.surface1,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name={icon} />
          </View>
        ) : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          variant="body"
          style={{ fontFamily: 'Geist_500Medium', lineHeight: 20 }}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="inkMuted" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {stacked ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>{side}</View>
        ) : null}
      </View>
      {stacked ? null : side}
      {selected ? <Icon name="confirmar" /> : null}
      {chevron ? <Icon name="siguiente" size={16} tone="inkSubtle" /> : null}
    </>
  );
  const style = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space[3],
    minHeight: 64,
    paddingVertical: space[3],
    // Con piel las filas no llevan línea entre ellas.
    borderBottomWidth: last || skin ? 0 : 1,
    borderBottomColor: colors.border,
  };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable
      // Una opción de una lista es un botón «seleccionado»: iOS lo dice en el idioma del teléfono;
      // el rasgo de botón de opción lo lee siempre en inglés.
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      // Con algo a la derecha (insignia, valor) no se fija etiqueta: el lector lee todo el texto
      // de la fila, también ese dato. Sin nada a la derecha, título y subtítulo con su pausa.
      accessibilityLabel={
        accessibilityLabel ??
        (trailing
          ? undefined
          : [title, subtitle, amount]
              .filter(Boolean)
              // Un texto que ya acaba en punto no suma otro: el lector no dice «punto punto».
              .map((part) => String(part).replace(/[.\s]+$/, ''))
              .join('. '))
      }
      onPress={onPress}
      {...focusProps}
      style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }, focusStyle]}
    >
      {content}
    </Pressable>
  );
}
