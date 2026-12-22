import { COMPANY_NAME_MAX, JOB_CATEGORIES, type JobCategory } from '@lumen/contracts';
import { Badge, Button, Chip, EmptyState, ListItem, Sheet, Text, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { PasskeyNeeded } from './PasskeyNeeded';

function NewCompany({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [sector, setSector] = useState<JobCategory>('hosteleria');
  const save = useAction(async () => {
    await trabajoApi.createCompany({ name, city, description, sector });
    onSaved();
  });
  return (
    <Sheet visible title={t('trabajo.newCompany')} onClose={onClose}>
      <TextField
        label={t('trabajo.companyName')}
        value={name}
        onChangeText={setName}
        maxLength={COMPANY_NAME_MAX}
      />
      <TextField label={t('trabajo.city')} value={city} onChangeText={setCity} maxLength={60} />
      <HorizontalRow>
        {JOB_CATEGORIES.map((item) => (
          <Chip
            key={item}
            label={t(`trabajo.category.${item}`)}
            selected={sector === item}
            onPress={() => setSector(item)}
          />
        ))}
      </HorizontalRow>
      <TextField
        label={t('trabajo.companyAbout')}
        value={description}
        onChangeText={setDescription}
        maxLength={600}
        multiline
      />
      {save.errorCode === 'PASSKEY_REQUIRED' ? (
        <PasskeyNeeded onGo={onClose} />
      ) : save.error ? (
        <Text tone="danger">
          {save.errorCode === 'CONFLICT' ? t('trabajo.companyLimit') : save.error}
        </Text>
      ) : null}
      <Button
        label={t('trabajo.createCompany')}
        block
        loading={save.busy}
        onPress={name.trim() && city.trim() ? () => void save.run() : undefined}
      />
    </Sheet>
  );
}

/** Mis empresas (m-emp-cuentas; EMP-01): las que gestiono, con mi rol, y crear una nueva. */
export default function MyCompanies() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(trabajoApi.myCompanies);
  const [adding, setAdding] = useState(false);
  /** Llegando desde el panel de un restaurante, tocar una empresa la enlaza con él (TRA-29). */
  const venue = useLocalSearchParams<{ restaurante?: string; nombre?: string }>();
  const link = useAction(async (companyId: string, linked: boolean) => {
    await trabajoApi.setRestaurant(companyId, linked ? null : venue.restaurante!);
    await reload();
  });
  const companies = data?.companies ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('trabajo.myCompanies')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('trabajo.newCompany')}
          icon="anadir"
          block
          onPress={() => setAdding(true)}
        />
      }
    >
      {venue.restaurante ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('trabajo.venue.pick', { name: venue.nombre ?? '' })}
        </Text>
      ) : null}
      {link.error ? <Text tone="danger">{t('trabajo.venue.failed')}</Text> : null}
      {data && !companies.length ? (
        <EmptyState
          icon="trabajo"
          title={t('trabajo.noCompanies')}
          text={t('trabajo.noCompaniesText')}
        />
      ) : null}
      <View>
        {companies.map((company, i) => {
          const linked = Boolean(venue.restaurante) && company.restaurantId === venue.restaurante;
          const place = `${t(`trabajo.role.${company.role}`)} · ${company.city}`;
          return (
            <ListItem
              key={company.id}
              icon="trabajo"
              title={company.name}
              // La insignia no se lee sola: quien usa lector de pantalla oye que ya está enlazada.
              subtitle={place}
              accessibilityLabel={
                linked ? `${company.name}. ${place}. ${t('trabajo.venue.linked')}` : undefined
              }
              trailing={
                linked ? (
                  <Badge label={t('trabajo.venue.linked')} tone="success" icon="confirmar" />
                ) : company.verified ? (
                  <Badge label={t('trabajo.verified')} tone="verified" icon="verificado" />
                ) : undefined
              }
              chevron={!venue.restaurante}
              last={i === companies.length - 1}
              onPress={() =>
                venue.restaurante
                  ? void link.run(company.id, linked)
                  : router.push({ pathname: '/trabajo/empresas/[id]', params: { id: company.id } })
              }
            />
          );
        })}
      </View>
      {adding ? (
        <NewCompany
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
