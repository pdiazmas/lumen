import type { LumenTag } from '@lumen/contracts';
import { Icon, Text, space, useTheme, type IconName } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { isCompiled, type AppPillar } from '@/pillars/registry';

/** A qué pilar lleva cada etiqueta. Social solo conoce la ruta, no el código del otro pilar. */
export const TAG_TARGETS: Record<LumenTag['kind'], { pillar: AppPillar; icon: IconName }> = {
  restaurante: { pillar: 'comida', icon: 'comida' },
  oferta: { pillar: 'trabajo', icon: 'trabajo' },
};

function open({ kind, id }: LumenTag) {
  if (kind === 'restaurante') router.push({ pathname: '/comida/restaurante/[id]', params: { id } });
  else router.push({ pathname: '/trabajo/oferta/[id]', params: { id } });
}

/**
 * Restaurante u oferta etiquetados en una publicación (SOC-21): un toque lleva a su ficha. En una
 * versión sin ese pilar no se enseña.
 */
export function LumenTagLink({ tag }: { tag: LumenTag }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { pillar, icon } = TAG_TARGETS[tag.kind];
  if (!isCompiled(pillar)) return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t('social.lumenTag.open', { name: tag.label })}
      onPress={() => open(tag)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: space[2],
        paddingVertical: space[2],
        paddingHorizontal: space[3],
        borderRadius: 999,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name={icon} size={18} />
      <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
        {tag.label}
      </Text>
    </Pressable>
  );
}
