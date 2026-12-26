import { View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type BadgeTone = 'neutral' | 'verified' | 'success' | 'warning' | 'danger';

/** Insignia de 24 px. La de verificado usa el color info (NUC-07). */
export function Badge({
  label,
  tone = 'neutral',
  icon,
  align = 'flex-start',
}: {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
  /** Dónde se coloca en una columna: al centro en una ficha, al final junto a una hora. */
  align?: 'flex-start' | 'center' | 'flex-end';
}) {
  const { colors } = useTheme();
  const bg = {
    neutral: colors.surface2,
    verified: colors.surface2,
    success: colors.successSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
  }[tone];
  const iconTone = {
    neutral: 'ink',
    verified: 'verified',
    success: 'success',
    warning: 'warning',
    danger: 'danger',
  } as const;
  const name: IconName | undefined = icon ?? (tone === 'verified' ? 'verificado' : undefined);
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[1],
        // Altura mínima, no fija: con la letra del sistema muy grande la etiqueta crece.
        minHeight: 24,
        paddingHorizontal: space[2],
        borderRadius: radius.sm,
        backgroundColor: bg,
        alignSelf: align,
      }}
    >
      {name ? <Icon name={name} size={16} tone={iconTone[tone]} /> : null}
      <Text variant="caption">{label}</Text>
    </View>
  );
}
