import { isValidElement, type ReactNode } from 'react';
import { Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useUiLabels } from '../labels';
import { useTheme } from '../theme';
import { size, space, type ColorToken } from '../tokens';
import { Avatar, type AvatarProps } from './Avatar';
import { useFocusRing } from './focus';
import { Icon, type AnyIconName } from './Icon';
import { useControlFill } from './surface';
import { Text } from './Text';

export interface ListItemProps {
  title: string;
  subtitle?: string;
  /** Color del subtítulo cuando hay que fijarse en él (una llamada perdida). */
  subtitleTone?: ColorToken;
  icon?: AnyIconName;
  leading?: ReactNode;
  /** Importe a la derecha; positivo en verde con signo +. */
  amount?: string;
  incoming?: boolean;
  trailing?: ReactNode;
  /**
   * Lo de la derecha es un control propio (un botón): la fila deja de ser un solo elemento para
   * que el lector de pantalla llegue a los dos. iOS no entra en los controles de una fila pulsable.
   */
  trailingControl?: boolean;
  chevron?: boolean;
  last?: boolean;
  /** Nunca corta el texto: lo que dice no se lee en ningún otro sitio. */
  fullText?: boolean;
  /** Fila de selección única: se anuncia como opción marcada y muestra la marca. */
  selected?: boolean;
  /** Fila que abre y cierra lo que lleva debajo: se anuncia y su flecha gira. */
  expanded?: boolean;
  /** Lo que lee el lector de pantalla si la fila dice algo más que título y subtítulo (una insignia). */
  accessibilityLabel?: string;
  onPress?: () => void;
}

/** Fila de lista de 64 px separada por una línea de 1 px. */
export function ListItem({
  title,
  subtitle,
  subtitleTone = 'inkMuted',
  icon,
  leading,
  amount,
  incoming,
  trailing,
  trailingControl,
  chevron,
  last,
  fullText,
  selected,
  expanded,
  accessibilityLabel,
  onPress,
}: ListItemProps) {
  const { colors, skin, allowFontScaling } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const { verified } = useUiLabels();
  // Con la letra muy grande, el importe y el botón de la derecha dejarían el título en una columna
  // de una letra: pasan debajo del texto.
  const { fontScale } = useWindowDimensions();
  const stacked = allowFontScaling && fontScale > 1.5 && Boolean(amount || trailing);
  // Dos líneas de letra grande son cuatro palabras: ahí no se corta.
  // Una fila que no se abre enseña todo su texto: no hay otro sitio donde leerlo.
  const lines = fullText || !onPress || (allowFontScaling && fontScale > 1.3) ? undefined : 2;
  const price = amount ? (
    <Text variant="amount" tone={incoming ? 'success' : 'ink'} align="right">
      {amount}
    </Text>
  ) : null;
  // Uno al lado del otro dejarían el título sin sitio: la insignia o el botón va bajo el importe.
  const side =
    price && trailing && !stacked ? (
      <View style={{ alignItems: 'flex-end', gap: space[1] }}>
        {price}
        {trailing}
      </View>
    ) : (
      <>
        {price}
        {/* Un botón suelto se pegaría arriba de la fila. */}
        {trailing ? <View style={{ alignSelf: 'center' }}>{trailing}</View> : null}
      </>
    );
  const sideRow = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>{side}</View>
  );
  const iconFill = useControlFill();
  const main = (
    <>
      {leading ??
        (icon ? (
          <View
            style={{
              width: size.avatarSm,
              height: size.avatarSm,
              borderRadius: 999,
              backgroundColor: iconFill,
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
          numberOfLines={lines}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone={subtitleTone} numberOfLines={lines}>
            {subtitle}
          </Text>
        ) : null}
        {stacked && !(trailingControl && onPress) ? sideRow : null}
      </View>
    </>
  );
  const marks = (
    <>
      {selected ? <Icon name="confirmar" /> : null}
      {chevron || expanded !== undefined ? (
        <View
          style={
            expanded === undefined
              ? null
              : { transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }
          }
        >
          <Icon name="siguiente" size={16} tone="inkSubtle" />
        </View>
      ) : null}
    </>
  );
  const content = (
    <>
      {main}
      {stacked ? null : side}
      {marks}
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
  if (!onPress) {
    // Con su propia etiqueta y sin controles dentro, la fila entera se lee de una vez.
    const read =
      accessibilityLabel && !trailingControl ? { accessible: true, accessibilityLabel } : {};
    return (
      <View {...read} style={style}>
        {content}
      </View>
    );
  }
  // La etiqueta de la fila tapa la del avatar, que es quien dice que la cuenta está verificada.
  const badge =
    isValidElement<AvatarProps>(leading) && leading.type === Avatar && leading.props.verified;
  const spoken = [badge ? `${title}, ${verified}` : title, subtitle, amount]
    .filter(Boolean)
    // Un texto que ya acaba en punto no suma otro: el lector no dice «punto punto».
    .map((part) => String(part).replace(/[.\s]+$/, ''))
    .join('. ');
  if (trailingControl) {
    return (
      <View style={[style, stacked && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? spoken}
          onPress={onPress}
          {...focusProps}
          style={({ pressed }) => [
            { flexDirection: 'row', alignItems: 'center', gap: space[3] },
            { flex: stacked ? undefined : 1, minHeight: size.touch, opacity: pressed ? 0.7 : 1 },
            focusStyle,
          ]}
        >
          {main}
        </Pressable>
        {stacked ? sideRow : side}
        {marks}
      </View>
    );
  }
  return (
    <Pressable
      // Una opción de una lista es un botón «seleccionado»: iOS lo dice en el idioma del teléfono;
      // el rasgo de botón de opción lo lee siempre en inglés.
      accessibilityRole="button"
      accessibilityState={
        selected === undefined && expanded === undefined ? undefined : { selected, expanded }
      }
      // La web no pasa ese estado a un botón: allí se dice como botón pulsado.
      {...(Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : null)}
      // Con algo a la derecha (insignia, valor) no se fija etiqueta: el lector lee todo el texto
      // de la fila, también ese dato. Sin nada a la derecha, título y subtítulo con su pausa.
      accessibilityLabel={accessibilityLabel ?? (trailing ? undefined : spoken)}
      onPress={onPress}
      {...focusProps}
      style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }, focusStyle]}
    >
      {content}
    </Pressable>
  );
}
