import { Badge, Button, EmptyState, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { JobRows } from './JobRow';
import { ReportSheet } from './ReportSheet';
import { useResponds } from './texts';
import { VerifyWork } from './VerifyWork';

/** Página de empresa (m-tra-empresa; TRA-20, TRA-22): quién es, su insignia y sus ofertas. */
export default function Company() {
  const { t } = useTranslation();
  const responds = useResponds();
  const [reporting, setReporting] = useState(false);
  // Quien está en su equipo no la denuncia.
  const mine = useResource(trabajoApi.myCompanies);
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data: company,
    failed,
    missing,
    reload,
  } = useResource(useCallback(() => trabajoApi.company(id), [id]));
  const unverified = useNeedsVerification(missing);
  if (unverified) {
    return <VerifyWork title={t('trabajo.company')} back={`/trabajo/empresa/${id}`} />;
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !company}
      loading={!company && !failed}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.company')} leading={<BackButton />} />}
    >
      {company ? (
        <>
          <View style={{ gap: space[2] }}>
            <Text variant="titleLg" accessibilityRole="header">
              {company.name}
            </Text>
            <Text variant="bodySm" tone="inkMuted">
              {t(`trabajo.category.${company.sector}`)} · {company.city}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {company.verified ? (
                <Badge label={t('trabajo.verified')} tone="verified" icon="verificado" />
              ) : (
                <Badge label={t('trabajo.notVerified')} />
              )}
              {company.rating ? (
                <Badge label={t('trabajo.rate.summary', company.rating)} icon="estrella" />
              ) : null}
              {company.responseHours === null ? null : (
                <Badge label={responds(company.responseHours)} />
              )}
            </View>
            {company.description ? <Text>{company.description}</Text> : null}
          </View>
          {company.jobs.length ? (
            <ListSection title={t('trabajo.openJobs', { count: company.jobs.length })}>
              <JobRows jobs={company.jobs} />
            </ListSection>
          ) : (
            <EmptyState icon="trabajo" title={t('trabajo.noOpenJobs')} />
          )}
          {mine.data?.companies.some((own) => own.id === id) ? null : (
            <Button
              label={t('trabajo.reportCompany')}
              variant="ghost"
              icon="escudo-alerta"
              onPress={() => setReporting(true)}
            />
          )}
          {reporting ? (
            <ReportSheet
              title={t('trabajo.reportCompany')}
              onSend={(report) => trabajoApi.reportCompany(id, report)}
              onClose={() => setReporting(false)}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
