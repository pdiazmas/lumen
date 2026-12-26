import { EmptyState, Text } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/**
 * Muestra el chat solo cuando el cifrado está listo. En el navegador aún no hay núcleo
 * criptográfico: se explica en lugar de ofrecer un chat sin cifrar (D-29).
 */
export function MessagingGate({
  children,
}: {
  children: (runtime: MessagingRuntime) => ReactNode;
}) {
  const { t } = useTranslation();
  const { status, runtime } = useMessaging();
  if (runtime) return children(runtime);
  if (status === 'unavailable')
    return (
      <EmptyState
        icon="candado"
        title={t('messages.unavailable')}
        text={t('messages.unavailableText')}
      />
    );
  if (status === 'outdated')
    return (
      <EmptyState
        icon="descargar"
        title={t('messages.outdated')}
        text={t('messages.outdatedText')}
      />
    );
  if (status === 'failed') return <EmptyState icon="sin-conexion" title={t('messages.failed')} />;
  return <Text tone="inkMuted">{t('messages.starting')}</Text>;
}

/** Pantalla de espera para las rutas de chat mientras el cifrado no está listo. */
export function MessagingFallback({ title }: { title: string }) {
  return (
    <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
      <MessagingGate>{() => null}</MessagingGate>
    </Screen>
  );
}
