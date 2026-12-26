import { StatusText } from '@lumen/ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { ConsentChoices, useConsentChoices } from '@/features/privacy/ConsentChoices';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Cambiar los consentimientos opcionales desde el Centro de privacidad: se guardan al tocarlos (NUC-23, NUC-24). */
export default function EditarConsentimientos() {
  const { t } = useTranslation();
  const consent = useConsentChoices();
  // Dos toques seguidos con la red lenta: el segundo espera su turno en vez de perderse.
  const waiting = useRef<Parameters<typeof consent.decide>[]>([]);
  const { run, error } = useAction(async () => {
    let failure: unknown;
    for (let next = waiting.current.shift(); next; next = waiting.current.shift())
      await consent.decide(...next).catch((e: unknown) => {
        failure = e;
      });
    if (failure) throw failure;
  });
  const choose: typeof consent.set = (purpose, granted) => {
    consent.set(purpose, granted);
    waiting.current.push([purpose, granted]);
    void run();
  };
  return (
    <Screen
      failed={consent.failed}
      loading={!consent.loaded && !consent.failed}
      onRefresh={consent.reload}
      header={<ScreenHeader title={t('privacy.consents')} leading={<BackButton />} />}
    >
      {consent.loaded ? <ConsentChoices choices={consent.choices} set={choose} /> : null}
      <StatusText variant="bodySm" message={error} />
    </Screen>
  );
}
