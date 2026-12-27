import { COMPANY_NAME_MAX, JOB_CATEGORIES, type JobCategory } from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ListItem,
  Sheet,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { CardHeading } from '@/shell/CardHeading';
import { Choice } from '@/shell/Choice';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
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
      <Choice
        title={t('trabajo.categoryLabel')}
        options={JOB_CATEGORIES}
        value={sector}
        label={(item) => t(`trabajo.category.${item}`)}
        onChange={setSector}
      />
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
        <Text tone="danger" accessibilityLiveRegion="polite">
          {save.errorCode === 'LIMIT_REACHED' ? t('trabajo.companyLimit') : save.error}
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
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(async () => {
      const [{ companies }, invited] = await Promise.all([
        trabajoApi.myCompanies(),
        // Si las invitaciones no cargan, las empresas propias se ven igual.
        trabajoApi.invitations().catch(() => null),
      ]);
      return { companies, invitations: invited?.companies ?? [] };
    }, []),
  );
  const answer = useAction(async (companyId: string, accept: boolean) => {
    await trabajoApi.answerInvitation(companyId, accept);
    await reload();
  });
  const [adding, setAdding] = useState(false);
  /** Llegando desde el panel de un restaurante, tocar una empresa la enlaza con él (TRA-29). */
  const venue = useLocalSearchParams<{ restaurante?: string; nombre?: string }>();
  const link = useAction(async (companyId: string, linked: boolean) => {
    await trabajoApi.setRestaurant(companyId, linked ? null : venue.restaurante!);
    await reload();
  });
  const companies = data?.companies ?? [];
  const invitations = data?.invitations ?? [];
  const unverified = useNeedsVerification(missing);
  if (unverified) {
    return (
      <VerifyScreen
        title={t('trabajo.myCompanies')}
        leading={<BackButton />}
        text={t('trabajo.verifyFirstText')}
        back="/trabajo/empresas"
      />
    );
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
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
      {invitations.length ? (
        // Nadie entra en el equipo de una empresa sin decir que sí (SEG-36).
        <ListSection title={t('trabajo.invitations.title')}>
          {answer.error ? <Text tone="danger">{t('trabajo.invitations.failed')}</Text> : null}
          <View style={{ gap: space[3] }}>
            {invitations.map((company) => (
              // Los botones van debajo: al lado, en un móvil estrecho no se leía quién invita.
              <Card key={company.id}>
                <View style={{ gap: space[2] }}>
                  <CardHeading
                    title={company.name}
                    subtitle={`${t(`trabajo.role.${company.role}`)} · ${company.city}`}
                  />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                    <Button
                      label={t('trabajo.invitations.accept')}
                      accessibilityLabel={t('trabajo.invitations.acceptName', {
                        name: company.name,
                      })}
                      variant="secondary"
                      small
                      onPress={() => void answer.run(company.id, true)}
                    />
                    <Button
                      label={t('trabajo.invitations.decline')}
                      accessibilityLabel={t('trabajo.invitations.declineName', {
                        name: company.name,
                      })}
                      variant="ghost"
                      small
                      onPress={() => void answer.run(company.id, false)}
                    />
                  </View>
                </View>
              </Card>
            ))}
          </View>
        </ListSection>
      ) : null}
      {data && !companies.length && !invitations.length ? (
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
