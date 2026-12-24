import { Text, radius, space, useTheme } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/shell/BackButton';
import { ScreenHeader } from '@/shell/Screen';
import { StepDots } from '@/shell/StepDots';

export const KYC_STEPS = 3;

/**
 * Captura a pantalla completa (lx-media--fill) para el documento y el selfie.
 * El marco guía al usuario; la imagen la toma y la cifra el proveedor de verificación,
 * nunca la app ni el servidor de LUMEN.
 */
export function CaptureScreen({
  title,
  hint,
  step,
  busy,
  error,
  onCapture,
  children,
}: {
  title: string;
  hint: string;
  step: number;
  busy?: boolean;
  error?: string | null;
  onCapture: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0, paddingTop: insets.top }}>
      <ScreenHeader title={title} leading={<BackButton />} />
      <View
        accessibilityLabel={hint}
        style={{
          flex: 1,
          margin: space[5],
          borderRadius: radius.lg,
          backgroundColor: colors.surface1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: space[6],
        }}
      >
        <Text tone="inkMuted" align="center">
          {hint}
        </Text>
      </View>
      <View
        style={{
          gap: space[4],
          paddingHorizontal: space[5],
          paddingBottom: insets.bottom + space[4],
        }}
      >
        <StepDots current={step} total={KYC_STEPS} />
        {children}
        {error ? (
          <Text variant="bodySm" tone="danger" align="center">
            {error}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('kyc.capture')}
          accessibilityState={{ busy: !!busy, disabled: !!busy }}
          disabled={busy}
          onPress={onCapture}
          style={{
            alignSelf: 'center',
            width: 72,
            height: 72,
            borderRadius: radius.full,
            backgroundColor: colors.ink,
            borderWidth: 4,
            borderColor: colors.surface2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {busy ? <ActivityIndicator color={colors.inkInverse} /> : null}
        </Pressable>
      </View>
    </View>
  );
}
