import { Button, EmptyState, useAnnouncement } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEffect, type ReactNode } from 'react';
import { haptic } from '@/shell/haptics';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Resultado de una operación (m-ban-enviado): qué ha pasado y un único botón para volver a Banco. */
export function Done({
  title,
  headline,
  text,
  children,
}: {
  title: string;
  headline: string;
  text: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  useEffect(() => haptic.success(), []);
  useAnnouncement(`${headline}. ${text}`);
  return (
    <Screen
      header={<ScreenHeader title={title} />}
      footer={<Button label={t('banco.done')} block onPress={() => router.dismissTo('/banco')} />}
    >
      <EmptyState icon="confirmar" title={headline} text={text} />
      {children}
    </Screen>
  );
}
