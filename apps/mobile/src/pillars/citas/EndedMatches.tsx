import type { EndedMatches as Ended } from '@lumen/contracts';
import { EmptyState, ListItem, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { citasApi } from './api';
import { DatingReportSheet } from './DatingReportSheet';

/**
 * Personas con las que hubo match hace menos de 30 días. Deshacerlo, bloquear o borrar el perfil no
 * libra a nadie de una denuncia (CIT-24).
 */
export default function EndedMatches() {
  const { t } = useTranslation();
  const ago = useTimeAgo();
  const { data, failed, reload } = useFocusedResource(citasApi.endedMatches);
  const [reporting, setReporting] = useState<Ended['people'][number] | null>(null);
  const people = data?.people ?? [];
  return (
    <Screen
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.endedTitle')} leading={<BackButton />} />}
    >
      {people.length ? (
        <View style={{ gap: space[4] }}>
          <Text tone="inkMuted">{t('citas.endedText')}</Text>
          <View>
            {people.map((person, i) => (
              <ListItem
                key={person.accountId}
                title={person.displayName ?? person.username}
                subtitle={
                  person.reported
                    ? t('citas.endedReported')
                    : person.paused
                      ? t('citas.matchPaused')
                      : t('citas.endedAt', { ago: ago(person.endedAt) })
                }
                chevron
                last={i === people.length - 1}
                onPress={() => setReporting(person)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {data && !people.length ? (
        <EmptyState
          icon="escudo-alerta"
          title={t('citas.endedEmpty')}
          text={t('citas.endedText')}
        />
      ) : null}
      {reporting ? (
        <DatingReportSheet
          target={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
