import type { Match as MatchView, ModeKey } from '@lumen/contracts';
import { Button, Card, EmptyState, IconButton, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useMessaging } from '@/messaging/state';
import { goBack } from '@/shell/navigation';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import { MatchOptions } from './MatchOptions';
import { nameOf } from './ProfileView';

const DATING: ModeKey = 'dating';

/** Abre el chat cifrado de Citas con un match. */
export const openDatingChat = (peerId: string) =>
  router.replace({ pathname: '/mensajes/[id]', params: { id: peerId, modo: DATING } });

/** Lo que le gustó de tu perfil, en una frase (m-cit-match). */
function useLikedText() {
  const { t } = useTranslation();
  return ({ theirItem, profile }: MatchView) => {
    const name = nameOf(profile);
    if (theirItem?.kind === 'respuesta') {
      return t('citas.likedAnswer', { name, prompt: t(`citas.prompts.${theirItem.prompt}`) });
    }
    return t(theirItem ? 'citas.likedPhoto' : 'citas.likedYou', { name });
  };
}

/** Responder a su pregunta para empezar (CIT-11): la respuesta es el primer mensaje del chat. */
function Opener({ match }: { match: MatchView }) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [answer, setAnswer] = useState('');
  const { profile } = match;
  const name = nameOf(profile);
  const send = useAction(async () => {
    if (runtime && profile.opener && answer.trim()) {
      const text = t('citas.openerReply', { question: profile.opener, answer: answer.trim() });
      await runtime.sendText(profile.accountId, DATING, text);
    }
    openDatingChat(profile.accountId);
  });
  return (
    <View style={{ gap: space[4] }}>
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
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t(profile.opener ? 'citas.replyTo' : 'citas.writeTo', { name })}
        block
        loading={send.busy}
        onPress={() => void send.run()}
      />
    </View>
  );
}

/** Match (m-cit-match): os habéis gustado, qué le gustó y su pregunta para empezar (CIT-10, CIT-11). */
export default function MatchScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(
    async () => ({ matches: await citasApi.matches(), status: await citasApi.status() }),
    [],
  );
  const { data, failed, reload } = useFocusedResource(load);
  const likedText = useLikedText();
  const [options, setOptions] = useState(false);
  const match = data?.matches.matches.find((m) => m.profile.accountId === id);
  const me = data?.status.profile;
  if (!match || !me) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed && !data}
        loading={!data && !failed}
        header={<ScreenHeader title={t('citas.matchesTitle')} leading={<BackButton />} />}
      >
        {data ? <EmptyState icon="citas" title={t('citas.matchGone')} /> : null}
      </Screen>
    );
  }
  const name = nameOf(match.profile);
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
        <Button
          label={t('citas.keepDiscovering')}
          variant="secondary"
          block
          onPress={() => goBack('/citas')}
        />
      }
    >
      <View style={{ alignItems: 'center', gap: space[4] }}>
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <CitasAvatar profile={me} name={nameOf(me)} large />
          <CitasAvatar profile={match.profile} name={name} large />
        </View>
        <Text variant="displayXl" align="center">
          {t('citas.matchTitle')}
        </Text>
        <Text tone="inkMuted" align="center">
          {likedText(match)}
        </Text>
        {match.theirComment ? (
          <Text variant="titleSm" align="center">
            {t('citas.quoted', { text: match.theirComment })}
          </Text>
        ) : null}
      </View>
      <Opener match={match} />
      {options ? (
        <MatchOptions
          target={match.profile}
          onClose={() => setOptions(false)}
          onDone={() => router.replace('/citas/matches')}
        />
      ) : null}
    </Screen>
  );
}
