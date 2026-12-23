import { Text, fontFamily, onMedia, useTheme } from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import type { AppPillar } from '@/pillars/registry';
import { haptic } from './haptics';
import { activeLink, PILLAR_BARS } from './pillarBars';

export const SECTION_TABS_HEIGHT = 44;

/**
 * Las secciones de un pilar, como pestañas bajo la cabecera de sus portadas. La barra inferior es
 * la misma en toda la app (los pilares); dentro de cada pilar se cambia de sección desde aquí.
 * `media`: sobre vídeo a pantalla completa, en claro.
 */
export function SectionTabs({ media }: { media?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const pathname = usePathname();
  // La ruta se mira al abrirse la pantalla: las de debajo de la pila no cambian con la de encima.
  const [path] = useState(pathname);
  const pillar = path.split('/')[1] as AppPillar;
  const links = PILLAR_BARS[pillar];
  if (!links) return null;
  const active = activeLink(links, path)?.href;
  const ink = media ? onMedia.color : colors.ink;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={t('nav.sections', { pillar: t(`nav.${pillar}`) })}
      style={{
        flexDirection: 'row',
        height: SECTION_TABS_HEIGHT,
        borderBottomWidth: media ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      }}
    >
      {links.map((link) => {
        const on = link.href === active;
        const label = t(`nav.bar.${pillar}.${link.key}`);
        return (
          <Pressable
            key={link.href}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            testID={`section-${link.key}`}
            onPress={() => {
              if (on) return;
              haptic.select();
              router.dismissTo(link.href as never);
            }}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text
              variant="label"
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[
                { fontSize: 13, color: on ? ink : media ? ink : colors.inkMuted },
                media ? onMedia : null,
                {
                  fontFamily: fontFamily('sans', on ? '700' : '500'),
                  opacity: on || !media ? 1 : 0.7,
                },
              ]}
            >
              {label}
            </Text>
            {on ? (
              <View
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 8,
                  right: 8,
                  height: 2,
                  borderRadius: 1,
                  backgroundColor: ink,
                }}
              />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
