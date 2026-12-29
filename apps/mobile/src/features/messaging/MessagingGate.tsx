import { Button, EmptyState, Text } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/**
 * Muestra el chat solo cuando el cifrado está listo. Donde no puede haberlo se explica, en lugar de
 * ofrecer un chat sin cifrar (D-288).
 */
export function MessagingGate({
  children,
}: {
  children: (runtime: MessagingRuntime) => ReactNode;
}) {
  const { t } = useTranslation();
  const { status, runtime, takeOver } = useMessaging();
  if (runtime) return children(runtime);
  if (status === 'unavailable')
    return (
      <EmptyState
        icon="candado"
        title={t('messages.unavailable')}
        text={t('messages.unavailableText')}
      />
    );
  if (status === 'elsewhere')
    return (
      <EmptyState
        icon="chat"
        title={t('messages.elsewhere')}
        text={t('messages.elsewhereText')}
        action={<Button label={t('messages.useHere')} small onPress={() => takeOver?.()} />}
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

/** Lo que se abre ya no está en este móvil: se borró, caducó o no era de aquí. */
export function MissingScreen({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
      <EmptyState icon="buscar" title={t('messages.goneHere')} />
    </Screen>
  );
}

/** Pantalla de espera para las rutas de chat mientras el cifrado no está listo. */
export function MessagingFallback({ title }: { title: string }) {
  return (
    <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
      <MessagingGate>{() => null}</MessagingGate>
    </Screen>
  );
}
