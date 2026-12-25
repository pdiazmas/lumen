import { OPTIONAL_PURPOSES, type Consent } from '@lumen/contracts';
import { Switch, Text } from '@lumen/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { forgetAnalyticsConsent } from '@/analytics/track';
import { privacyApi } from '@/api/privacy';
import { useResource } from '@/api/useResource';

type Optional = (typeof OPTIONAL_PURPOSES)[number];
type Choices = Record<Optional, boolean>;
const NONE = Object.fromEntries(OPTIONAL_PURPOSES.map((p) => [p, false])) as Choices;

/** Respuestas a lo opcional, empezando por lo guardado; si nunca se respondió, todo en «no» (NUC-24). */
export function useConsentChoices() {
  const load = useCallback(() => privacyApi.consents(), []);
  const { data, failed, reload } = useResource<Consent[]>(load);
  const [choices, setChoices] = useState<Choices>(NONE);
  /** Lo que tiene el servidor: a eso se vuelve si algo no se puede guardar. */
  const stored = useRef<Choices>(NONE);
  useEffect(() => {
    if (!data) return;
    stored.current = Object.fromEntries(
      OPTIONAL_PURPOSES.map((p) => [p, !!data.find((c) => c.purpose === p)?.granted]),
    ) as Choices;
    setChoices(stored.current);
  }, [data]);

  const save = async (values: Choices = choices) => {
    const saved = await privacyApi.decide({
      decisions: OPTIONAL_PURPOSES.map((purpose) => ({ purpose, granted: values[purpose] })),
    });
    forgetAnalyticsConsent();
    return saved;
  };
  const set = (purpose: Optional, value: boolean) =>
    setChoices((c) => ({ ...c, [purpose]: value }));
  /** Guarda uno al momento; si no se puede, el interruptor vuelve a como está guardado. */
  const decide = async (purpose: Optional, granted: boolean) => {
    set(purpose, granted);
    try {
      await privacyApi.decide({ decisions: [{ purpose, granted }] });
    } catch (error) {
      set(purpose, stored.current[purpose]);
      throw error;
    }
    stored.current = { ...stored.current, [purpose]: granted };
    forgetAnalyticsConsent();
  };
  return {
    choices,
    set,
    decide,
    save,
    saveNone: () => save(NONE),
    loaded: !!data,
    failed: failed && !data,
    reload,
  };
}

/** Interruptores de m-nuc-consentimientos: lo necesario fijo y lo opcional a elección. */
export function ConsentChoices({
  choices,
  set,
  onboarding = false,
}: {
  choices: Choices;
  set: (purpose: Optional, value: boolean) => void;
  /** En el alta se dice dónde cambiarlo luego; dentro del centro de privacidad sobra. */
  onboarding?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Text tone="inkMuted">
        {t(onboarding ? 'privacy.consentsIntro' : 'privacy.consentsEditIntro')}
      </Text>
      <View>
        <Switch
          label={t('privacy.essential')}
          description={t('privacy.essentialSub')}
          value
          disabled
          onChange={() => undefined}
        />
        {OPTIONAL_PURPOSES.map((purpose, i) => (
          <Switch
            key={purpose}
            label={t(`privacy.purpose.${purpose}`)}
            description={t(`privacy.${purpose}Sub`)}
            value={choices[purpose]}
            onChange={(value) => set(purpose, value)}
            last={i === OPTIONAL_PURPOSES.length - 1}
          />
        ))}
      </View>
      <Text variant="bodySm" tone="inkMuted">
        {onboarding
          ? `${t('privacy.consentsWhere')} ${t('privacy.consentsNote')}`
          : t('privacy.consentsNote')}
      </Text>
    </>
  );
}
