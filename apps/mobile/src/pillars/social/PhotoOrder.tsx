import { space, useTheme, StatusText } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

const THUMB = 96;

/**
 * Orden del carrusel (m-soc-editar-foto): tocar una foto la coge y tocar otro hueco la mueve allí;
 * tocarla otra vez la suelta.
 */
export function PhotoOrder<T>({
  items,
  keyOf,
  render,
  moving,
  onMoving,
  onChange,
}: {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  moving: number | null;
  onMoving: (index: number | null) => void;
  onChange: (items: T[]) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const drop = (target: number) => {
    if (moving === null) return onMoving(target);
    if (moving === target) return onMoving(null);
    const next = [...items];
    const [picked] = next.splice(moving, 1);
    next.splice(target, 0, picked!);
    onChange(next);
    onMoving(null);
  };
  return (
    <View style={{ gap: space[2] }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {items.map((item, i) => (
          <Pressable
            key={keyOf(item)}
            accessibilityRole="button"
            accessibilityLabel={t('social.photoOf', { index: i + 1, total: items.length })}
            accessibilityState={{ selected: moving === i }}
            onLongPress={() => onMoving(i)}
            onPress={() => drop(i)}
            style={{
              width: THUMB,
              height: THUMB,
              borderRadius: 12,
              overflow: 'hidden',
              borderWidth: moving === i ? 3 : 0,
              borderColor: colors.ink,
            }}
          >
            {render(item)}
          </Pressable>
        ))}
      </View>
      <StatusText
        variant="bodySm"
        tone="inkMuted"
        message={
          moving === null ? t('social.reorderHint') : t('social.moving', { index: moving + 1 })
        }
      />
    </View>
  );
}
