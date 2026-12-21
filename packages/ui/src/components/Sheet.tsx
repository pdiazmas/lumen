import type { ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, View } from 'react-native';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Text } from './Text';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Hoja modal inferior: la única superficie de LUMEN con sombra. El teclado la empuja hacia arriba
 * para que los campos y los botones de dentro sigan a la vista, y si no cabe, se desplaza.
 */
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
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Tocar fuera cierra; con lector de pantalla se cierra con el gesto de escape. */}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onStartShouldSetResponder={() => true}
          onResponderRelease={onClose}
          style={{ flex: 1, backgroundColor: colors.scrim }}
        />
        <View
          onAccessibilityEscape={onClose}
          accessibilityRole="none"
          style={{
            backgroundColor: colors.surface1,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            paddingTop: space[3],
            paddingHorizontal: space[5],
            paddingBottom: space[6],
            gap: space[4],
            maxHeight: '90%',
            boxShadow: shadowSheet,
          }}
        >
          {/* Con el teclado abierto casi no queda fondo que tocar: la cabecera lo baja y, sin él, se
              puede cerrar la hoja tocando fuera. Arrastrar el contenido también lo baja. */}
          <View
            onStartShouldSetResponder={() => true}
            onResponderRelease={Keyboard.dismiss}
            style={{ gap: space[4] }}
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
          </View>
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            contentContainerStyle={{ gap: space[4] }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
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
