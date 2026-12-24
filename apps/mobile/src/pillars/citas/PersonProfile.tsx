import type { DatingProfile } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ErrorText } from '@/shell/ErrorText';
import { goBack } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { DatingReportSheet } from './DatingReportSheet';
import { Decision } from './Decision';
import { nameOf, ProfileView } from './ProfileView';
import { sendLike, sendPass } from './useDiscover';

const LIKES = '/citas/likes';

/** Contestar a quien te ha dado like, con su perfil delante. */
function Answer({ profile }: { profile: DatingProfile }) {
  const back = useAction(async (action: 'like' | 'pass') => {
    if (action === 'like') {
      const { outcome } = await sendLike(profile, { item: null, comment: null, superlike: false });
      if (outcome === 'match') return router.replace(`/citas/match/${profile.accountId}`);
    } else await sendPass(profile);
    goBack(LIKES);
  });
  return (
    <View>
      {back.error ? <ErrorText>{back.error}</ErrorText> : null}
      <Decision
        target={profile}
        onPass={() => void back.run('pass')}
        onLike={() => void back.run('like')}
      />
    </View>
  );
}

/**
 * El perfil de una persona concreta (m-cit-perfil-ajeno): el de un match, para repasarlo antes de
 * escribir o quedar, y el de quien te ha dado like, para contestar (CIT-09, CIT-10).
 */
export default function PersonProfile() {
  const { t } = useTranslation();
  const { id, responder } = useLocalSearchParams<{ id: string; responder?: string }>();
  const load = useCallback(() => citasApi.profile(id), [id]);
  const { data: profile, failed, missing, reload } = useFocusedResource(load);
  const [reporting, setReporting] = useState(false);
  const shown = missing ? null : profile;
  return (
    <Screen
      failed={failed && !missing && !profile}
      onRefresh={reload}
      header={
        <ScreenHeader title={shown ? nameOf(shown) : t('nav.citas')} leading={<BackButton />} />
      }
      footer={shown && responder ? <Answer profile={shown} /> : undefined}
    >
      {missing ? <EmptyState icon="citas" title={t('errors.notFound')} /> : null}
      {shown ? (
        <>
          <ProfileView profile={shown} />
          <Button
            label={t('citas.report', { name: nameOf(shown) })}
            variant="ghost"
            small
            onPress={() => setReporting(true)}
          />
        </>
      ) : null}
      {shown && reporting ? (
        <DatingReportSheet
          target={shown}
          onClose={() => setReporting(false)}
          onDone={() => router.dismissTo('/citas')}
        />
      ) : null}
    </Screen>
  );
}
