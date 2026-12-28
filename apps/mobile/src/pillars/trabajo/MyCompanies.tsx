import type { MyCompany } from '@lumen/contracts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ListItem,
  Sheet,
  Text,
  StatusText,
  announce,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { CompanySheet } from './CompanySheet';
import { NeedProfile } from './NeedProfile';
import { VerifyWork } from './VerifyWork';

/** Una empresa que espera un sí o un no. Los botones van debajo: al lado, en un móvil estrecho no cabían. */
function Proposal({
  company,
  subtitle,
  acceptLabel,
  declineLabel,
  onAnswer,
}: {
  company: MyCompany;
  subtitle: string;
  acceptLabel: string;
  declineLabel: string;
  onAnswer: (accept: boolean) => void;
}) {
  const { t } = useTranslation();
  const { name } = company;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading title={name} subtitle={subtitle} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button
            label={t('trabajo.invitations.accept')}
            accessibilityLabel={t(acceptLabel, { name })}
            variant="secondary"
            small
            onPress={() => onAnswer(true)}
          />
          <Button
            label={t('trabajo.invitations.decline')}
            accessibilityLabel={t(declineLabel, { name })}
            variant="ghost"
            small
            onPress={() => onAnswer(false)}
          />
        </View>
      </View>
    </Card>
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
      return { companies, invitations: invited?.companies ?? null };
    }, []),
  );
  const [sheet, setSheet] = useState<'company' | 'profile' | 'joining' | null>(null);
  const close = () => setSheet(null);
  const answer = useAction(async (companyId: string, accept: boolean) => {
    // Puede que ya no esté: con lista nueva se ve cómo ha quedado.
    try {
      await trabajoApi.answerInvitation(companyId, accept);
    } catch (error) {
      // En el equipo se figura con el nombre del perfil: sin él, primero se crea.
      if (!(error instanceof ApiError) || error.code !== 'PROFILE_REQUIRED') throw error;
      setSheet('joining');
      return;
    } finally {
      void reload();
    }
    announce(t(accept ? 'trabajo.said.joined' : 'trabajo.said.declined'));
  });
  const respond = useAction(
    async (companyId: string, accept: boolean) => {
      await trabajoApi.answerOffer(companyId, accept).finally(() => void reload());
      announce(t(accept ? 'trabajo.said.owned' : 'trabajo.said.offerDeclined'));
    },
    { LIMIT_REACHED: 'trabajo.offers.limit', SHIFTS_UNPAID: 'trabajo.offers.unpaid' },
  );
  // La empresa la firma alguien con perfil: se mira antes de rellenar el formulario.
  const start = useAction(async () =>
    setSheet((await trabajoApi.hasProfile()) ? 'company' : 'profile'),
  );
  /** Llegando desde el panel de un restaurante, tocar una empresa la enlaza con él (TRA-29). */
  const venue = useLocalSearchParams<{ restaurante?: string; nombre?: string }>();
  const link = useAction(async (companyId: string, linked: boolean) => {
    await trabajoApi.setRestaurant(companyId, linked ? null : venue.restaurante!);
    await reload();
  });
  /** La empresa que ya está con otro local: enlazarla con este la quita de aquel. */
  const [moving, setMoving] = useState<{ id: string; name: string } | null>(null);
  const companies = data?.companies ?? [];
  const offers = companies.filter((company) => company.offered);
  const invitations = data?.invitations ?? [];
  const unknown = data?.invitations === null;
  const unverified = useNeedsVerification(missing);
  if (unverified) {
    return <VerifyWork title={t('trabajo.myCompanies')} back="/trabajo/empresas" />;
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && Boolean(data)}
      loading={!data && !failed}
      header={<ScreenHeader title={t('trabajo.myCompanies')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('trabajo.newCompany')}
          icon="anadir"
          block
          loading={start.busy}
          onPress={() => void start.run()}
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
              <Proposal
                key={company.id}
                company={company}
                subtitle={`${t(`trabajo.role.${company.role}`)} · ${company.city}`}
                acceptLabel="trabajo.invitations.acceptName"
                declineLabel="trabajo.invitations.declineName"
                onAnswer={(accept) => void answer.run(company.id, accept)}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {offers.length ? (
        // Tampoco responde nadie de una empresa sin decir que sí (EMP-01).
        <ListSection title={t('trabajo.offers.title')}>
          <Text tone="inkMuted">{t('trabajo.offers.text')}</Text>
          <StatusText message={respond.error} />
          <View style={{ gap: space[3] }}>
            {offers.map((company) => (
              <Proposal
                key={company.id}
                company={company}
                subtitle={company.city}
                acceptLabel="trabajo.offers.acceptName"
                declineLabel="trabajo.offers.declineName"
                onAnswer={(accept) => void respond.run(company.id, accept)}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {unknown ? (
        // Que no carguen no puede parecer que no hay ninguna.
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Text tone="danger" style={{ flex: 1 }}>
            {t('trabajo.invitations.notLoaded')}
          </Text>
          <Button
            label={t('common.retry')}
            variant="secondary"
            small
            onPress={() => void reload()}
          />
        </View>
      ) : null}
      {data && !unknown && !companies.length && !invitations.length ? (
        <EmptyState
          icon="trabajo"
          title={t('trabajo.noCompanies')}
          text={t('trabajo.noCompaniesText')}
        />
      ) : null}
      <View>
        {companies.map((company, i) => {
          const linked = Boolean(venue.restaurante) && company.restaurantId === venue.restaurante;
          const elsewhere = Boolean(venue.restaurante) && !linked && Boolean(company.restaurantId);
          const { pending } = company;
          const place = [
            `${t(`trabajo.role.${company.role}`)} · ${company.city}`,
            elsewhere ? t('trabajo.venue.elsewhere') : null,
            pending?.unpaid ? t('trabajo.pendingUnpaid', { count: pending.unpaid }) : null,
            pending?.applicants ? t('trabajo.pendingNew', { count: pending.applicants }) : null,
          ]
            .filter(Boolean)
            .join(' · ');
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
                elsewhere
                  ? setMoving(company)
                  : venue.restaurante
                    ? void link.run(company.id, linked)
                    : router.push({
                        pathname: '/trabajo/empresas/[id]',
                        params: { id: company.id },
                      })
              }
            />
          );
        })}
      </View>
      {moving ? (
        <ConfirmSheet
          title={t('trabajo.venue.move')}
          text={t('trabajo.venue.moveText', { company: moving.name, name: venue.nombre ?? '' })}
          onConfirm={async () => {
            setMoving(null);
            await link.run(moving.id, false);
          }}
          onClose={() => setMoving(null)}
        />
      ) : null}
      {data ? (
        <CompanySheet
          // Al crear una, la siguiente empieza en blanco.
          key={data.companies.length}
          visible={sheet === 'company'}
          onClose={close}
          onSaved={() => {
            close();
            void reload();
          }}
        />
      ) : null}
      {sheet === 'profile' || sheet === 'joining' ? (
        <Sheet
          visible
          title={t(sheet === 'profile' ? 'trabajo.newCompany' : 'trabajo.invitations.title')}
          onClose={close}
        >
          <NeedProfile
            text={t(
              sheet === 'profile'
                ? 'trabajo.needProfileCompany'
                : 'trabajo.invitations.needProfile',
            )}
            onGo={close}
          />
        </Sheet>
      ) : null}
    </Screen>
  );
}
