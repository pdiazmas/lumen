import type { ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Text } from './Text';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Hoja modal inferior: la única superficie de LUMEN con sombra. */
export function Sheet({ visible, title, onClose, children }: SheetProps) {
  const { colors, shadowSheet, reduceMotion } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <Pressable
        accessibilityLabel="Cerrar"
        accessibilityRole="button"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: colors.scrim }}
      />
      <View
        accessibilityRole="none"
        style={{
          backgroundColor: colors.surface1,
          borderTopLeftRadius: radius.xl,
          borderTopRightRadius: radius.xl,
          paddingTop: space[3],
          paddingHorizontal: space[5],
          paddingBottom: space[6],
          gap: space[4],
          boxShadow: shadowSheet,
        }}
      >
        <View
          style={{
            alignSelf: 'center',
            width: 36,
            height: 4,
            borderRadius: radius.full,
            backgroundColor: colors.borderStrong,
          }}
        />
        <Text variant="titleMd" accessibilityRole="header">
          {title}
        </Text>
        {children}
      </View>
    </Modal>
  );
}

/** Fila clave-valor de las hojas: quién, qué, cuánto y a quién. */
export function KeyValue({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: space[4],
        paddingVertical: space[3],
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <Text tone="inkMuted">{label}</Text>
      <Text align="right" style={{ flexShrink: 1 }}>
        {value}
      </Text>
    </View>
  );
}
