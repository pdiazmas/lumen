import { VENUE_DESCRIPTION_MAX, VenueDetailsSchema, type VenueDetails } from '@lumen/contracts';
import { Button, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { SectionTitle } from '@/shell/ListSection';

/** La ficha del local en el panel (AUD-05): descripción y plazas de comedor, y guardar. */
export function VenueDetailsEditor({
  details,
  onSave,
}: {
  details: VenueDetails;
  onSave: (details: VenueDetails) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [description, setDescription] = useState(details.description);
  const [seats, setSeats] = useState(String(details.seats));
  const next = VenueDetailsSchema.safeParse({ description, seats: Number(seats || '0') });
  const changed = description.trim() !== details.description || seats !== String(details.seats);
  const save = useAction(async () => {
    if (next.success) await onSave(next.data);
  });
  return (
    <View style={{ gap: space[3] }}>
      <SectionTitle>{t('comida.owner.details')}</SectionTitle>
      <TextField
        label={t('comida.owner.description')}
        value={description}
        onChangeText={setDescription}
        maxLength={VENUE_DESCRIPTION_MAX}
        multiline
      />
      <TextField
        label={t('comida.owner.seats')}
        help={t('comida.owner.seatsHelp')}
        value={seats}
        onChangeText={(text) => setSeats(text.replace(/\D/g, ''))}
        keyboardType="number-pad"
        maxLength={3}
      />
      {save.error ? <Text tone="danger">{save.error}</Text> : null}
      {changed ? (
        <Button
          label={t('comida.owner.saveDetails')}
          variant="secondary"
          loading={save.busy}
          onPress={next.success ? () => void save.run() : undefined}
        />
      ) : null}
    </View>
  );
}
