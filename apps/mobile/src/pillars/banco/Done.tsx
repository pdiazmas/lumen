import { Button, EmptyState, useAnnouncement } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEffect, type ReactNode } from 'react';
import { haptic } from '@/shell/haptics';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

/** Resultado de una operación (m-ban-enviado): qué ha pasado y un único botón para volver a Banco. */
export function Done({
  title,
  headline,
  text,
  repeated,
  children,
}: {
  title: string;
  headline: string;
  text: string;
  /** Ya estaba hecho de un intento anterior sin respuesta: se dice cuándo y se deja hacer otro. */
  repeated?: { at: string; onAgain: () => void } | false;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const time = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const shown = repeated
    ? {
        title: t('banco.repeated.title'),
        text: `${headline}. ${t('banco.repeated.text', { at: time(repeated.at) })}`,
      }
    : { title: headline, text };
  useEffect(() => haptic.success(), []);
  useAnnouncement(`${shown.title}. ${shown.text}`);
  return (
    <Screen
      header={<ScreenHeader title={title} />}
      footer={
        <>
          <Button label={t('banco.done')} block onPress={() => router.dismissTo('/banco')} />
          {repeated ? (
            <Button
              label={t('banco.repeated.again')}
              variant="ghost"
              block
              onPress={repeated.onAgain}
            />
          ) : null}
        </>
      }
    >
      <EmptyState icon="confirmar" title={shown.title} text={shown.text} />
      {children}
    </Screen>
  );
}
