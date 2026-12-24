import type { OpeningHours } from '@lumen/contracts';
import { Button, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { SectionTitle } from '@/shell/ListSection';
import { HourFields } from './HourFields';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horario del restaurante en el panel (COM-28): dos horas en 24 h y guardar. */
export function HoursEditor({
  hours,
  onSave,
}: {
  hours: OpeningHours;
  onSave: (hours: OpeningHours) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [opensAt, setOpensAt] = useState(hours.opensAt);
  const [closesAt, setClosesAt] = useState(hours.closesAt);
  const save = useAction(() => onSave({ opensAt, closesAt }));
  const changed = opensAt !== hours.opensAt || closesAt !== hours.closesAt;
  const valid = TIME.test(opensAt) && TIME.test(closesAt);
  return (
    <View style={{ gap: space[3] }}>
      <SectionTitle>{t('comida.owner.hours')}</SectionTitle>
      <HourFields
        opensAt={opensAt}
        closesAt={closesAt}
        onOpensAt={setOpensAt}
        onClosesAt={setClosesAt}
      />
      {save.error ? <Text tone="danger">{save.error}</Text> : null}
      {changed ? (
        <Button
          label={t('comida.owner.saveHours')}
          variant="secondary"
          loading={save.busy}
          onPress={valid ? () => void save.run() : undefined}
        />
      ) : null}
    </View>
  );
}
