import { CROSSING_PURPOSES, type Consent } from '@lumen/contracts';
import { ConsentSheet, StatusText, Switch, Text } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { privacyApi } from '@/api/privacy';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { compiledCrossings } from '@/pillars/registry';
import { ListSection } from '@/shell/ListSection';

type Crossing = (typeof CROSSING_PURPOSES)[number];

/**
 * Cruces entre modos (m-nuc-privacidad-modos, m-nuc-cruce-datos). Activar uno pide permiso
 * explícito con qué dato se usa y quién lo usa; retirarlo es un solo toque (NUC-10).
 */
export function CrossingConsents() {
  const { t } = useTranslation();
  const crossings = compiledCrossings();
  const load = useCallback(() => privacyApi.consents(), []);
  const { data, reload } = useResource<Consent[]>(load);
  const [asking, setAsking] = useState<Crossing | null>(null);
  const granted = (purpose: Crossing) => !!data?.find((c) => c.purpose === purpose)?.granted;

  const {
    run: decide,
    error,
    busy,
  } = useAction(async (purpose: Crossing, value: boolean) => {
    setAsking(null);
    await privacyApi.decide({ decisions: [{ purpose, granted: value }] }).finally(reload);
  });

  if (!crossings.length) return null;
  return (
    <ListSection title={t('modes.crossings')}>
      {crossings.map((purpose, i) => (
        <Switch
          key={purpose}
          label={t(`modes.crossing.${purpose}.title`)}
          description={t(`modes.crossing.${purpose}.sub`)}
          value={granted(purpose)}
          disabled={!data || busy}
          last={i === crossings.length - 1}
          onChange={(value) => (value ? setAsking(purpose) : void decide(purpose, false))}
        />
      ))}
      <StatusText variant="bodySm" message={error} />
      <Text variant="bodySm" tone="inkMuted" style={{ marginTop: 8 }}>
        {t('modes.crossingsNote')}
      </Text>
      {asking ? (
        <ConsentSheet
          visible
          title={t(`modes.crossing.${asking}.ask`)}
          text={t(`modes.crossing.${asking}.text`)}
          details={[
            { label: t('modes.kvData'), value: t(`modes.crossing.${asking}.data`) },
            { label: t('modes.kvUser'), value: t(`modes.crossing.${asking}.user`) },
            { label: t('modes.kvRevoke'), value: t('modes.whenever') },
          ]}
          acceptLabel={t('modes.allow')}
          declineLabel={t('modes.deny')}
          onAccept={() => void decide(asking, true)}
          onDecline={() => setAsking(null)}
        />
      ) : null}
    </ListSection>
  );
}
