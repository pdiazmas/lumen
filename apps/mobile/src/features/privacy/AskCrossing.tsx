import { type CROSSING_PURPOSES } from '@lumen/contracts';
import { Button, Card, StatusText, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';

/**
 * Pide un cruce donde se nota, no solo en Ajustes (NUC-10). Una vez contestado, sí o no, no se
 * vuelve a preguntar: se cambia en Modos y privacidad.
 */
export function AskCrossing({
  purpose,
  onGranted,
}: {
  purpose: (typeof CROSSING_PURPOSES)[number];
  onGranted: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const { data, reload } = useResource(privacyApi.consents);
  const { run, busy, error } = useAction(async (granted: boolean) => {
    await privacyApi.decide({ decisions: [{ purpose, granted }] });
    await reload();
    if (granted) await onGranted();
  });
  const consent = data?.find((c) => c.purpose === purpose);
  if (!consent || consent.decidedAt) return null;
  return (
    <Card
      title={t(`modes.crossing.${purpose}.ask`)}
      description={t(`modes.crossing.${purpose}.text`)}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button
          label={t('modes.allow')}
          variant="secondary"
          small
          disabled={busy}
          onPress={() => void run(true)}
        />
        <Button
          label={t('modes.deny')}
          variant="secondary"
          small
          disabled={busy}
          onPress={() => void run(false)}
        />
      </View>
      <StatusText variant="bodySm" message={error} />
    </Card>
  );
}
