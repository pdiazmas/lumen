import { router } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, Text, useTheme, fontFamily } from '@lumen/ui';
import { Pressable, View } from 'react-native';
import { MediaImage } from './MediaImage';
import { storiesApi } from './api';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Destacadas bajo los botones del perfil (m-soc-perfil, SOC-09); en el propio, «Nueva». */
export function Highlights({ accountId, own }: { accountId: string; own?: boolean }) {
  const { t } = useTranslation();
  const load = useCallback(() => storiesApi.highlights(accountId), [accountId]);
  const { data } = useFocusedResource(load);
  const highlights = data?.highlights ?? [];
  if (!own && !highlights.length) return null;
  return (
    <HorizontalRow gap={16}>
      {own ? (
        <Highlight
          label={t('social.newHighlight')}
          onPress={() => router.push('/social/destacada')}
        >
          <Icon name="anadir" size={26} strokeWidth={1.4} />
        </Highlight>
      ) : null}
      {highlights.map((h) => (
        <Highlight
          key={h.id}
          label={h.title}
          onPress={() =>
            router.push({ pathname: '/social/historias', params: { destacada: h.id } })
          }
        >
          {h.cover ? (
            <MediaImage id={h.cover} poster style={{ width: 53, height: 53, borderRadius: 28 }} />
          ) : null}
        </Highlight>
      ))}
    </HorizontalRow>
  );
}

/** Círculo de una destacada, con borde fino y su título debajo (medidas de Órbita). */
function Highlight({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 66, alignItems: 'center', gap: 6 }}
    >
      <View
        style={{
          width: 62,
          height: 62,
          borderRadius: 31,
          borderWidth: 1.5,
          borderColor: colors.borderStrong,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
      <Text
        variant="caption"
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={{ fontFamily: fontFamily('sans', '400'), maxWidth: 66 }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
