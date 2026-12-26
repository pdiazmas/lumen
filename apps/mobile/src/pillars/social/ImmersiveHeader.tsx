import { Text, onMedia, size, space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/shell/BackButton';
import { HEADER_MIN_HEIGHT, ICON_HANG } from '@/shell/Screen';
import { useIsSectionRoot } from '@/shell/useIsSectionRoot';

/** Tope de letra grande en la cabecera con pestañas: por encima, el título pisa las pestañas. */
const HEADER_FONT_SCALE_MAX = 1.3;
/** Pestañas de texto junto al título (Reels: Para ti y Siguiendo). */
export interface HeaderTabs {
  items: { key: string; label: string }[];
  active: string;
  onChange: (key: string) => void;
}

/** Cabecera sobre el vídeo: volver, título, pestañas y acciones. */
export function ImmersiveHeader({
  title,
  tabs,
  actions,
}: {
  title: string;
  tabs?: HeaderTabs;
  actions?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { skin } = useTheme();
  const root = useIsSectionRoot();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: insets.top,
        left: 0,
        right: 0,
        minHeight: HEADER_MIN_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space[4],
      }}
    >
      {root ? null : (
        <View style={{ marginLeft: -ICON_HANG }}>
          <BackButton />
        </View>
      )}
      <Text
        variant={root ? 'titleLg' : 'titleSm'}
        accessibilityRole="header"
        // Con pestañas al lado, el título y ellas comparten una fila: crecen hasta donde caben.
        maxFontSizeMultiplier={tabs ? HEADER_FONT_SCALE_MAX : undefined}
        numberOfLines={1}
        style={[
          onMedia,
          tabs ? null : { flex: 1 },
          // Órbita: el título de la sección va en la letra de titulares, a 22.
          root && skin ? { fontFamily: skin.display, fontSize: 22, lineHeight: 28 } : null,
        ]}
      >
        {title}
      </Text>
      {tabs ? (
        <View
          accessibilityRole="tablist"
          style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', gap: space[1] }}
        >
          {tabs.items.map((tab) => {
            const selected = tab.key === tabs.active;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected }}
                onPress={() => tabs.onChange(tab.key)}
                style={{
                  minHeight: size.touch,
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                  opacity: selected ? 1 : 0.75,
                  borderBottomWidth: 2,
                  borderBottomColor: selected ? onMedia.color : 'transparent',
                }}
              >
                <Text
                  variant="label"
                  maxFontSizeMultiplier={HEADER_FONT_SCALE_MAX}
                  numberOfLines={1}
                  style={onMedia}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {actions ? <View style={{ marginRight: -ICON_HANG }}>{actions}</View> : null}
    </View>
  );
}
