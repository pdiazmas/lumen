import type { DatingProfile, Match as MatchView, ModeKey } from '@lumen/contracts';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Text,
  TextField,
  space,
  StatusText,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { noteMatch } from './chatRules';
import { CitasAvatar } from './CitasMedia';
import { MatchOptions } from './MatchOptions';
import { nameOf } from './ProfileView';
import { useLikedText } from './useLikedText';

const DATING: ModeKey = 'dating';

/** Abre el chat cifrado de Citas con un match. */
export const openDatingChat = (peerId: string) =>
  router.replace({ pathname: '/mensajes/[id]', params: { id: peerId, modo: DATING } });

/** Match (m-cit-match): os habéis gustado, qué le gustó y su pregunta para empezar (CIT-10, CIT-11). */
function Found({ match, me }: { match: MatchView; me: DatingProfile }) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const likedText = useLikedText();
  const [options, setOptions] = useState(false);
  const [answer, setAnswer] = useState('');
  const { profile } = match;
  const name = nameOf(profile);
  /** La respuesta a su pregunta es el primer mensaje del chat; sin ella, solo se abre. */
  const send = useAction(async () => {
    noteMatch(profile.accountId);
    if (runtime && profile.opener && answer.trim()) {
      const text = t('citas.openerReply', { question: profile.opener, answer: answer.trim() });
      await runtime.sendText(profile.accountId, DATING, text);
    }
    openDatingChat(profile.accountId);
  });
  return (
    <Screen
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={
            <IconButton
              icon="mas"
              label={t('citas.matchOptions', { name })}
              onPress={() => setOptions(true)}
            />
          }
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={send.error} />
          <Button
            label={t(profile.opener ? 'citas.replyTo' : 'citas.writeTo', { name })}
            block
            loading={send.busy}
            onPress={() => void send.run()}
          />
          <Button
            label={t('citas.keepDiscovering')}
            variant="ghost"
            centered
            onPress={() => router.dismissTo('/citas')}
          />
        </View>
      }
    >
      <View style={{ alignItems: 'center', gap: space[4] }}>
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <CitasAvatar profile={me} name={nameOf(me)} large />
          <CitasAvatar profile={profile} name={name} large />
        </View>
        <Text variant="displayXl" align="center" accessibilityRole="header">
          {t('citas.matchTitle')}
        </Text>
        <Text tone="inkMuted" align="center">
          {likedText(name, match.theirItem) ?? t('citas.likedYou', { name })}
        </Text>
        {match.theirComment ? (
          <Text variant="titleSm" align="center">
            {t('citas.quoted', { text: match.theirComment })}
          </Text>
        ) : null}
        {match.myComment ? (
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('citas.youSaid', { text: match.myComment })}
          </Text>
        ) : null}
        <Button
          label={t('citas.seeProfile', { name })}
          variant="secondary"
          small
          centered
          onPress={() => router.push(`/citas/persona/${profile.accountId}`)}
        />
      </View>
      {profile.opener ? (
        <Card>
          <Text variant="bodySm" tone="inkMuted">
            {t('citas.openerFrom', { name })}
          </Text>
          <Text variant="titleSm">{profile.opener}</Text>
        </Card>
      ) : null}
      {profile.opener && runtime ? (
        <TextField
          label={t('citas.openerAnswer')}
          value={answer}
          onChangeText={setAnswer}
          multiline
        />
      ) : null}
      {options ? (
        <MatchOptions
          target={profile}
          onClose={() => setOptions(false)}
          onDone={() => router.replace('/citas/matches')}
        />
      ) : null}
    </Screen>
  );
}

/** Ruta /citas/match/[id]: carga el match; distingue «ya no existe» de «no se ha podido cargar». */
export default function MatchScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [match, status] = await Promise.all([citasApi.match(id), citasApi.status()]);
    return { match, me: status.profile };
  }, [id]);
  const { data, failed, missing, reload } = useFocusedResource(load);
  if (data?.me && !missing) return <Found match={data.match} me={data.me} />;
  return (
    <Screen
      failed={failed && !missing}
      loading={!data && !failed && !missing}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.matchesTitle')} leading={<BackButton />} />}
    >
      {missing ? <EmptyState icon="citas" title={t('citas.matchGone')} /> : null}
    </Screen>
  );
}
