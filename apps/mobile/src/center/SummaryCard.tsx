import { Icon, Text, radius, size, space, useTheme, type IconName } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Photo } from '@/shell/Photo';

/** Franja de foto de una tarjeta de Inicio: da ambiente sin quitarle el sitio al contenido. */
const COVER_HEIGHT = 96;

/**
 * Marco de una tarjeta de Inicio (m-trv-inicio, TRV-02): de qué pilar es, lo más importante de él
 * y a dónde lleva. Grande, para que se lea antes que las publicaciones.
 */
export function SummaryCard({
  icon,
  label,
  href,
  photo,
  action,
  accessibilityLabel,
  children,
}: {
  icon: IconName;
  /** Nombre del pilar, en la cabecera de la tarjeta. */
  label: string;
  href: Href;
  /** Botón propio de la tarjeta, junto a la cabecera (ocultar el saldo). */
  action?: ReactNode;
  /** Foto de ambiente del pilar, como franja de portada (`shell/photos`). */
  photo?: number;
  accessibilityLabel: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  // Un doble toque no abre la pantalla dos veces.
  const open = () => router.navigate(href);
  // El nombre empieza por lo que se lee, el pilar: así responde a «Toca Banco» (Control por voz).
  const spoken = `${label}. ${accessibilityLabel}`;
  return (
    <View style={{ borderRadius: radius.xl, backgroundColor: colors.surface1, overflow: 'hidden' }}>
      {photo ? <Photo source={photo} height={COVER_HEIGHT} rounded="none" /> : null}
      {/* La cabecera es el enlace que oye el lector de pantalla; el cuerpo también se puede tocar,
          pero sus botones (enviar, repetir…) siguen siendo botones aparte. */}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={spoken}
          onPress={open}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            padding: space[5],
            paddingBottom: space[3],
          }}
        >
          <View
            style={{
              width: size.avatarSm,
              height: size.avatarSm,
              borderRadius: radius.full,
              backgroundColor: colors.ink,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name={icon} size={16} tone="inkInverse" />
          </View>
          <Text variant="titleSm" style={{ flex: 1 }}>
            {label}
          </Text>
          <Icon name="siguiente" size={16} tone="inkSubtle" />
        </Pressable>
        {action ? (
          <View style={{ paddingRight: space[3], paddingTop: space[2] }}>{action}</View>
        ) : null}
      </View>
      <Pressable
        accessible={false}
        accessibilityRole="none"
        // Con teclado basta con pararse en la cabecera, que lleva al mismo sitio.
        focusable={false}
        tabIndex={-1}
        accessibilityLabel={spoken}
        onPress={open}
        style={({ pressed }) => ({
          gap: space[4],
          padding: space[5],
          paddingTop: space[1],
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {children}
      </Pressable>
    </View>
  );
}

/** Lo principal de la tarjeta: un titular y una línea que lo explica. */
export function SummaryLines({ title, text }: { title: string; text: string }) {
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="titleMd">{title}</Text>
      <Text tone="inkMuted">{text}</Text>
    </View>
  );
}
