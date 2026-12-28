import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '@/state/session';
import { Screen, ScreenHeader } from './Screen';

/** Lo que pide la identidad verificada (NUC-06): se dice antes y se lleva a verificarla. `back`, adónde volver. */
export function VerifyFirst({ text, back }: { text: string; back: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="verificado"
      title={t('kyc.title')}
      text={text}
      action={
        <Button
          label={t('kyc.verify')}
          onPress={() => router.push({ pathname: '/verificacion', params: { volver: back } })}
        />
      }
    />
  );
}

/** Si lo que ha contestado que no es por falta de verificación, y no por otra cosa. */
export function useNeedsVerification(missing: boolean): boolean {
  const verified = useSession((s) => s.account?.verified);
  return missing && !verified;
}

/** Una pantalla entera que pide la identidad verificada: reintentar no serviría de nada. */
export function VerifyScreen({
  title,
  leading,
  ...ask
}: { title: string; leading?: ReactNode } & ComponentProps<typeof VerifyFirst>) {
  return (
    <Screen header={<ScreenHeader title={title} leading={leading} />}>
      <VerifyFirst {...ask} />
    </Screen>
  );
}
