import { Button, Checkbox, EmptyState, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { DateNotice } from './DateNotice';
import { RemoveProfile } from './RemoveProfile';

/**
 * El consentimiento de datos sensibles ha cambiado desde que lo aceptó: se pide el de ahora al abrir
 * Citas (NUC-23). Quien no quiera puede borrar su perfil, que es como se retira.
 */
export function Consent({ onAnswered }: { onAnswered: () => void }) {
  const { t } = useTranslation();
  const [accepted, setAccepted] = useState(false);
  const { busy, error, run } = useAction(async () => {
    await citasApi.consent();
    onAnswered();
  });
  return (
    <Screen
      header={<ScreenHeader big title={t('nav.citas')} />}
      footer={
        <Button
          label={t('common.continue')}
          block
          loading={busy}
          disabled={!accepted}
          onPress={() => void run()}
        />
      }
    >
      <DateNotice />
      <EmptyState
        icon="verificado"
        title={t('citas.consentChangedTitle')}
        text={t('citas.consentChangedText')}
      />
      <Checkbox label={t('citas.sensitiveConsent')} value={accepted} onChange={setAccepted} />
      {error ? <StatusText message={error} /> : null}
      <RemoveProfile onRemoved={onAnswered} />
    </Screen>
  );
}
